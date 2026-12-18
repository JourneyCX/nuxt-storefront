import { getRawCookie, getRawBody } from '~/server/utils/http-compat'
import { selectShippingCheckoutRate } from '~/server/utils/stratum'
import type { ShippingCheckoutRate }  from '~/server/utils/stratum'
import { isServerPriced, SERVER_PRICED_PROVIDER, COURIER_OFF_MESSAGE } from '~/utils/deliveryPricing'
import { selectRefusalMessage } from '~/server/utils/shippingQuote'

// Persists the shopper's chosen Shipping_checkout rate (works for all
// providers -- The Courier Guy, Bob Go, WooCommerce-native alike). Separate
// from the WC-native-only shipping-rate.post.ts, which additionally mutates
// the shopper's real WC cart -- checkout.vue calls that one too, but only
// when rate.provider === 'woocommerce_native'.
export default defineEventHandler(async (event) => {
  const config     = useRuntimeConfig()
  const tenantId   = event.context.tenantId   as number
  const wooStoreId = event.context.wooStoreId as number | null
  const body       = await getRawBody<{ rate: ShippingCheckoutRate }>(event)

  if (!body?.rate) {
    throw createError({ statusCode: 400, statusMessage: 'rate is required.' })
  }
  // A courier rate is passed on to Stratum, which swaps in the price it holds or refuses; a WooCommerce rate is as before. The
  // browser's own `quoted` flag means nothing: with the courier switch off Stratum offers no courier rate and refuses this one.
  const isNative = body.rate.provider === SERVER_PRICED_PROVIDER
  if (!wooStoreId) {
    throw createError({ statusCode: 503, statusMessage: 'Shipping provider not resolvable for this store.' })
  }

  const sessionToken = getRawCookie(event, `shipping-session-${tenantId}`)
  if (!sessionToken) {
    throw createError({ statusCode: 400, statusMessage: 'No shipping session -- request rates first.' })
  }

  try {
    const res = await selectShippingCheckoutRate(config.stratumInternalUrl, wooStoreId, sessionToken, body.rate, tenantId)
    if (!isNative && !isServerPriced(res.rate)) throw createError({ statusCode: 409, statusMessage: COURIER_OFF_MESSAGE })
    return res
  } catch (err: unknown) {
    if (isNative) throw err
    const e = err as { statusCode?: number; statusMessage?: string }
    if (e?.statusCode === 409 && e?.statusMessage === COURIER_OFF_MESSAGE) throw err
    throw createError({ statusCode: 409, statusMessage: selectRefusalMessage(err) })
  }
})
