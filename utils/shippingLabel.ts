// What the shopper reads next to a delivery option. WooCommerce's own shipping method is not a courier, so it shows by its own name
// ("Flat rate"), never "WooCommerce — Flat rate". Courier quotes (Bob Go, The Courier Guy) keep their courier name.
export const NATIVE_PROVIDER = 'woocommerce_native'

interface RateLike {
  provider?: string | null
  courier_name?: string | null
  service_name?: string | null
}

/** The courier to show for a rate, or '' when there is none to show. */
export function courierToShow(rate: RateLike | null | undefined): string {
  if (!rate || rate.provider === NATIVE_PROVIDER) return ''
  return (rate.courier_name ?? '').trim()
}

/** "Courier — Service", or just "Service" when there is no courier to show. */
export function rateTitle(rate: RateLike | null | undefined): string {
  const service = (rate?.service_name ?? '').trim()
  const courier = courierToShow(rate)
  return courier ? `${courier} — ${service}` : service
}
