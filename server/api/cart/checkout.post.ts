import { createWcClient, createWcStoreClient, attachOrderCustomer, attachOrderLineItemsMeta, attachOrderShippingLine, cancelOrderAndReleaseHold, getSupplierNetworkMerchantProductId } from '~/server/utils/woocommerce'
import { fetchWooCredentials, fetchSelectedShippingCheckoutRate }  from '~/server/utils/stratum'
import type { WcCheckoutPayload } from '~/server/utils/woocommerce'
import { getRawCookie, setRawCookie, deleteRawCookie, getRawBody } from '~/server/utils/http-compat'
import { getAccountSession } from '~/server/utils/accountSession'
import { reserveSupplierNetworkStock, SupplierNetworkReservationError } from '~/server/utils/supplierNetwork'
import { randomUUID } from 'node:crypto'
import { checkoutDeliveryRefusal } from '~/utils/deliveryAvailability'
import { applyCartRate, priceToMinor, PRICE_MISMATCH_MESSAGE } from '~/utils/shippingChoice'

export default defineEventHandler(async (event) => {
  const config   = useRuntimeConfig()
  const tenantId = event.context.tenantId as number
  const body     = await getRawBody<WcCheckoutPayload>(event)

  if (!body?.billing_address?.email) {
    throw createError({ statusCode: 400, statusMessage: 'billing_address.email is required.' })
  }
  if (!body?.payment_method) {
    throw createError({ statusCode: 400, statusMessage: 'payment_method is required.' })
  }

  const creds = await fetchWooCredentials(config.stratumInternalUrl, tenantId)
  if (!creds) {
    throw createError({ statusCode: 503, statusMessage: 'WooCommerce not provisioned.' })
  }

  let wcSession   = getRawCookie(event, `wc-session-${tenantId}`) ?? undefined
  const store     = createWcStoreClient(creds.url)

  // The shopper's delivery choice as Stratum kept it (any provider). Used for the #159 check just below and for the
  // F12 external-rate handling further down.
  const wooStoreId      = event.context.wooStoreId as number | null
  const shippingSession = getRawCookie(event, `shipping-session-${tenantId}`)
  let externalRate: { provider: string; courier_name?: string | null; service_name: string; price: number } | null = null
  let hasStratumSelection = false
  let nativeRate: { service_code: string; price: number } | null = null
  if (wooStoreId && shippingSession) {
    const sel = await fetchSelectedShippingCheckoutRate(config.stratumInternalUrl, wooStoreId, shippingSession, tenantId).catch(() => ({ rate: null }))
    hasStratumSelection = !!sel.rate
    if (sel.rate && sel.rate.provider !== 'woocommerce_native') externalRate = sel.rate as typeof externalRate
    else if (sel.rate) nativeRate = sel.rate
  }

  // #159 safety net: no delivery choice = no order. A store with no delivery option gives the cart no rate to choose,
  // and WooCommerce itself would still create the order (with no zones it reports needs_shipping = false), so the
  // refusal happens here, before anything is reserved or created. If the cart cannot be read, WooCommerce decides.
  if (!hasStratumSelection) {
    const wcCart = await store.getCart(wcSession).then(r => r.data).catch(() => null)
    const refusal = wcCart
      ? checkoutDeliveryRefusal({ itemCount: wcCart.items_count ?? wcCart.items?.length ?? 0, hasStratumSelection, wcPackages: wcCart.shipping_rates })
      : null
    if (refusal) {
      throw createError({ statusCode: 409, statusMessage: refusal })
    }
  }

  // #163: the order must carry the delivery price the shopper chose. The cart gets this order's address and that rate,
  // then must count exactly that price; if it does not, or cannot be checked, nothing is ordered.
  if (nativeRate) {
    const keep = (session: string | null) => {
      if (!session) return
      wcSession = session
      setRawCookie(event, `wc-session-${tenantId}`, session, { httpOnly: true, sameSite: 'lax', path: '/' })
    }
    const applied = await applyCartRate(nativeRate.service_code, {
      setAddress: async () => {
        const r = await store.updateCustomer({ shipping_address: body.shipping_address ?? body.billing_address }, wcSession)
        keep(r.session)
        return r.data
      },
      select: async (packageId, rateId) => {
        const r = await store.selectShippingRate(packageId, rateId, wcSession)
        keep(r.session)
        return r.data
      },
    }).catch(() => null)
    if (!applied || applied.priceMinor !== priceToMinor(nativeRate.price, applied.cart.totals.currency_minor_unit ?? 2)) {
      throw createError({ statusCode: 409, statusMessage: PRICE_MISMATCH_MESSAGE })
    }
  }

  // ── Supplier Network: checkout-time stock reservation ─────────────────────
  // Must happen BEFORE store.checkout() creates the real WooCommerce order —
  // a Supplier Network line that can't actually be fulfilled (out of stock,
  // listing paused, price drifted since the shopper last saw it) must never
  // become a paid order in the first place. Reservation ids collected here
  // are stamped onto the real order's line items further down, once it
  // exists (see attachOrderLineItemsMeta's own docblock for why that can only
  // happen after the fact, not in this same payload).
  //
  // config.supplierNetworkCheckoutUrl unset (not deployed/configured for this
  // environment yet) is treated as "no Supplier Network integration here" —
  // every cart proceeds as an ordinary merchant-inventory checkout, not a
  // hard failure. creds.slug missing (WC credentials exist but no matching
  // companies row) is the same: Supplier Network simply can't be reached for
  // this tenant, so it's skipped rather than blocking checkout entirely for a
  // storefront that never had Supplier Network products to begin with.
  const snReservations: { productId: number; reservationId: string }[] = []

  if (config.supplierNetworkCheckoutUrl && creds.slug) {
    const { data: cart } = await store.getCart(wcSession)

    if (cart.items.length > 0) {
      const wc = createWcClient(creds.url, creds.key, creds.secret)
      const products = await wc.getProducts({ include: cart.items.map(i => i.id) })
      const productById = new Map(products.map(p => [p.id, p]))

      const snLines = cart.items
        .map(item => {
          const product = productById.get(item.id)
          const merchantNetworkProductId = product ? getSupplierNetworkMerchantProductId(product) : null
          return merchantNetworkProductId ? { item, merchantNetworkProductId } : null
        })
        .filter((l): l is { item: typeof cart.items[number]; merchantNetworkProductId: string } => l !== null)

      if (snLines.length > 0) {
        // One id ties every line in this checkout attempt together as
        // customer_order_ref on the Laravel side (diagnostic/traceability
        // only -- matching a later payment confirmation back to a
        // reservation goes through the reservation id itself, round-tripped
        // via WC order line meta, not this ref).
        const checkoutAttemptId = randomUUID()

        try {
          const results = await Promise.all(snLines.map(({ item, merchantNetworkProductId }) =>
            reserveSupplierNetworkStock(
              config.supplierNetworkCheckoutUrl,
              config.supplierNetworkCheckoutSecret,
              creds.slug!,
              {
                merchantNetworkProductId,
                productId:            item.id,
                quantity:             item.quantity,
                // Store API's prices.price is already an integer STRING in
                // the currency's minor units (e.g. "49900" for R499.00) --
                // the exact same convention Laravel's own *_minor fields use,
                // confirmed against this file's own documented convention on
                // WcCartItem.prices above. Direct pass-through, no scaling.
                expectedPriceMinor:   parseInt(item.prices.price, 10),
                // Both are separate varchar(64) columns on the Laravel side --
                // passed as distinct fields (see SupplierNetworkReservationLine)
                // rather than packed into one and split back apart, which
                // previously overflowed 64 chars and threw a raw DB error.
                customerOrderRef:     checkoutAttemptId,
                customerOrderLineRef: item.key,
              },
            ).then(reservation => ({ productId: item.id, reservationId: reservation.reservationId })),
          ))
          snReservations.push(...results)
        } catch (err: unknown) {
          // Fail the whole checkout before any WooCommerce order exists --
          // partial success (some lines reserved, one failed) is deliberately
          // not surfaced as a partial order; the shopper retries the whole
          // cart. Reservations already made for OTHER lines in this same
          // failed attempt are left to expire via the existing TTL worker
          // (sn:expire-reservations) rather than explicitly released here --
          // no cancel/release endpoint exists yet, and a short-lived orphaned
          // hold on an abandoned checkout is the same outcome an ordinary
          // cart abandonment already produces.
          const e = err as SupplierNetworkReservationError
          const reason = e?.reason ?? ''
          const message = reason === 'insufficient_stock'
            ? 'One or more items in your cart are no longer available in the requested quantity.'
            : reason.includes('price has changed')
              ? 'The price of one or more items has changed. Please refresh your cart and try again.'
              : reason === 'unknown_merchant_network_product' || reason === 'unknown_network_product'
                ? 'One or more items in your cart are no longer available.'
                : 'One or more items in your cart could not be reserved. Please try again.'
          throw createError({ statusCode: 409, statusMessage: message })
        }
      }
    }
  }

  // WooCommerce Store API validation failures (e.g. a missing required
  // address field) throw a FetchError here whose own .data carries the real
  // { code, message, data } WooCommerce sent -- confirmed live via a real
  // "Province is required" rejection. Re-thrown via createError with that
  // real message promoted to statusMessage -- confirmed live (see
  // coupon.post.ts) that a custom `data` property set here does NOT survive
  // Nitro's error response across the real browser->server HTTP boundary
  // (only statusCode/statusMessage/message/url do), so statusMessage is the
  // only field this can rely on; placeOrder()'s catch reads it accordingly.
  // F12 (2026-10-15): an EXTERNAL shipping rate (Bob Go / Courier Guy) is not a WooCommerce rate, so WooCommerce creates the
  // order with its own native rate and the real courier price has to be written onto the order afterwards. Stratum imports an
  // order from the plugin's first event, so that event must not fire until the final shipping is on the order. We therefore
  // (1) look up the persisted selection BEFORE checkout and tell the plugin to hold the order event
  // (X-Stratum-Shipping-Pending), (2) attach the rate on the server, in this request, and verify it, writing the hold release
  // in the same save, and (3) only then return -- so PayFast is opened (redirect_url) only after the attach succeeded.
  // If the attach fails the order is cancelled and the shopper is told; nothing is charged at a total they were not shown.
  // (The selection itself is looked up above, before the Supplier Network reservation, for the #159 delivery check.)
  let expectedTotal: string | null = null
  if (externalRate) {
    // The total the shopper was shown: cart total with WooCommerce's native shipping swapped for the courier price.
    try {
      const { data: c } = await store.getCart(wcSession)
      const t     = c.totals as unknown as Record<string, string | number>
      const minor = Number(t.currency_minor_unit ?? 2)
      const sum   = parseInt(String(t.total_price), 10) - parseInt(String(t.total_shipping ?? 0), 10) - parseInt(String(t.total_shipping_tax ?? 0), 10) + Math.round(externalRate.price * 10 ** minor)
      expectedTotal = (sum / 10 ** minor).toFixed(minor)
    } catch { /* the expected total is only a cross-check; its absence never blocks an order */ }
  }

  let checkoutResult: Awaited<ReturnType<typeof store.checkout>>
  try {
    checkoutResult = await store.checkout(body, wcSession, externalRate ? { 'X-Stratum-Shipping-Pending': '1' } : undefined)
  } catch (err: unknown) {
    const e = err as { statusCode?: number; data?: { message?: string } }
    const message = e?.data?.message ?? 'Checkout failed. Please check your details and try again.'
    throw createError({ statusCode: e?.statusCode ?? 400, statusMessage: message })
  }
  const { data, session } = checkoutResult

  // Clear the cart session cookie on successful order
  deleteRawCookie(event, `wc-session-${tenantId}`)
  if (session) setRawCookie(event, `wc-session-${tenantId}`, session, { httpOnly: true, sameSite: 'lax', path: '/' })

  if (externalRate && data?.order_id) {
    const methodId = `external_${externalRate.provider}`
    const title    = `${externalRate.courier_name ?? externalRate.provider} - ${externalRate.service_name}`
    // The release (stratum_hold_until = 0) rides in the SAME save as the shipping line, so the plugin posts one event with the
    // final total. stratum_expected_total is the figure the shopper saw; Stratum cross-checks it at import.
    const meta = [{ key: 'stratum_hold_until', value: '0' }, ...(expectedTotal ? [{ key: 'stratum_expected_total', value: expectedTotal }] : [])]
    let attached = false
    for (let attempt = 0; attempt < 2 && !attached; attempt++) {
      try {
        const upd  = await attachOrderShippingLine(creds.url, creds.key, creds.secret, data.order_id, methodId, title, externalRate.price, meta)
        const line = (upd.shipping_lines ?? []).find(l => l.method_id === methodId)
        attached   = !!line && Math.abs(parseFloat(line.total) - externalRate.price) < 0.005
      } catch (e) {
        console.error('[checkout] shipping attach attempt', attempt + 1, 'failed for order', data.order_id, e)
      }
    }
    if (!attached) {
      console.error('[checkout] F12: external shipping could not be attached to order', data.order_id, '-- cancelling it')
      await cancelOrderAndReleaseHold(creds.url, creds.key, creds.secret, data.order_id)
        .catch(e => console.error('[checkout] F12: cancel failed for order', data.order_id, '(the plugin hold expires by itself)', e))
      throw createError({ statusCode: 502, statusMessage: 'We could not confirm the delivery cost for your order, so it was not placed and nothing was charged. Your basket was cleared; please add your items again and try once more.' })
    }
  }

  // The Store API checkout call above has no idea about this app's own
  // account-session cookie -- it only knows its own anonymous cart-token
  // session, so every order comes back customer_id: 0 regardless of whether
  // the shopper is logged in. Patch it in here, server-side (not left to a
  // client-triggered follow-up call, unlike shipping-attach.post.ts, so a
  // dropped request can't silently leave a logged-in shopper's order
  // unattributed) whenever an account session is present. Best-effort: a
  // failure here must never fail the order itself, which has already been
  // placed successfully on WooCommerce's side.
  const accountSession = getAccountSession(event, tenantId)
  if (accountSession && data?.order_id) {
    await attachOrderCustomer(creds.url, creds.key, creds.secret, data.order_id, accountSession.customerId)
      .catch((e) => {
        console.error('[checkout] attachOrderCustomer failed for order', data.order_id, e)
      })
  }

  // Stamp each Supplier Network reservation onto its real order line item now
  // that the order (and its real line_items[].id values) exists — see
  // attachOrderLineItemsMeta's own docblock for why this is the earliest
  // possible point. Best-effort, same risk posture as attachOrderCustomer
  // just above: a failure here must never fail the order response, which has
  // already been placed successfully. Logged LOUDLY (not just console.error)
  // because unlike a missing customer_id, a failure here is load-bearing —
  // it silently breaks the entire downstream payment-confirmation chain for
  // this order's Supplier Network line(s) (CI3's payment_added_action has no
  // reservation_ref to read, so the order pays but its Supplier Network
  // line(s) never generate a FulfilmentOrder).
  if (snReservations.length > 0 && data?.order_id) {
    await attachOrderLineItemsMeta(creds.url, creds.key, creds.secret, data.order_id, snReservations)
      .catch((e) => {
        console.error('[checkout] SUPPLIER NETWORK: attachOrderLineItemsMeta failed for order', data.order_id, '-- reservations exist but are not linked to this order:', snReservations, e)
      })
  }

  // Off-site gateways (PayFast today) hand back a redirect_url on the
  // internal WooCommerce host -- tenant-N.wc.stratumengage.com, which has no
  // public DNS record at all (confirmed live) and was never meant to be
  // reached by a browser. Rewrite it to go through the /wc-pay proxy on
  // THIS same public storefront domain instead -- see server/routes/wc-pay/
  // [...slug].ts for why that proxy exists. COD's redirect_url is left
  // untouched (checkout.vue never navigates to it), and this only rewrites
  // when the host actually matches the tenant's own WC install, so a
  // gateway that already returns a real public redirect (a future provider)
  // passes through unmodified.
  const redirectUrl = data?.payment_result?.redirect_url
  if (redirectUrl) {
    try {
      const wcHost = new URL(creds.url).hostname
      const rrUrl  = new URL(redirectUrl)
      if (rrUrl.hostname === wcHost) {
        const rawHeaders = event.node.req.headers
        const hostHeader = (rawHeaders['x-forwarded-host'] as string) || (rawHeaders['host'] as string) || wcHost
        const proto       = (rawHeaders['x-forwarded-proto'] as string) || 'https'
        data.payment_result.redirect_url = `${proto}://${hostHeader}/wc-pay${rrUrl.pathname}${rrUrl.search}`
      }
    } catch { /* not a parseable URL -- leave redirect_url as-is */ }
  }

  return data
})
