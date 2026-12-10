// Decision Log #163 (2026-12-10): a delivery option showed as selected while the total did not include it. The rates come
// from a throwaway cart Stratum builds with the shopper's address; the rate was then selected on the shopper's REAL cart,
// which never got that address, so WooCommerce priced it for its default location (possibly no zone at all).
// A WooCommerce rate is therefore applied as: give the real cart the address, select the rate, then check the cart
// actually counts it. Only a counted rate is shown as selected, and checkout is refused when the order would not carry
// the chosen price. Pure functions over the cart (calls are passed in), used by pages/cart.vue, pages/checkout.vue and
// server/api/cart/checkout.post.ts; tested in tests/shippingChoice.test.ts.

export const RATE_NOT_APPLIED_MESSAGE = 'We could not add this delivery option to your total. Please choose it again, or check your delivery address.'
export const RATES_UNAVAILABLE_MESSAGE = "We couldn't get delivery options just now. Please try again in a few minutes."
export const PRICE_MISMATCH_MESSAGE = 'The delivery price on your order does not match the option you chose. Please go back to your cart and choose delivery again. Nothing was ordered or charged.'

export interface CartLike {
  shipping_rates?: { package_id: number; shipping_rates?: { rate_id: string; price: string; selected?: boolean }[] }[] | null
  totals?: { total_shipping?: string | null; currency_minor_unit?: number } | null
}

export function priceToMinor(price: number, minorUnit = 2): number {
  return Math.round((Number(price) || 0) * 10 ** minorUnit)
}

/** The packages that offer this rate; empty when any package of the cart does not offer it. */
export function packagesOffering(cart: CartLike | null | undefined, rateId: string): number[] {
  const packages = cart?.shipping_rates ?? []
  const offering = packages.filter(p => (p.shipping_rates ?? []).some(r => r.rate_id === rateId))
  return packages.length > 0 && offering.length === packages.length ? offering.map(p => p.package_id) : []
}

/**
 * What the cart really charges for this rate, in minor units: the rate is the selected one in every package AND the
 * cart's shipping total is that price. null = the cart does not count it (never show it as selected).
 */
export function countedPriceMinor(cart: CartLike | null | undefined, rateId: string): number | null {
  const packages = cart?.shipping_rates ?? []
  if (!packages.length) return null
  let sum = 0
  for (const p of packages) {
    const selected = (p.shipping_rates ?? []).find(r => r.selected === true)
    if (!selected || selected.rate_id !== rateId) return null
    sum += parseInt(selected.price, 10)
  }
  const total = parseInt(String(cart?.totals?.total_shipping ?? ''), 10)
  return Number.isFinite(sum) && total === sum ? sum : null
}

export interface CartRateCalls<C extends CartLike> {
  /** give the cart the delivery address (WooCommerce then recalculates its rates) */
  setAddress: () => Promise<C>
  select: (packageId: number, rateId: string) => Promise<C>
}

/** Address, then select, then verify. null when the cart does not end up counting the rate. A failed call throws. */
export async function applyCartRate<C extends CartLike>(rateId: string, calls: CartRateCalls<C>): Promise<{ cart: C; priceMinor: number } | null> {
  let cart = await calls.setAddress()
  const packages = packagesOffering(cart, rateId)
  if (!packages.length) return null
  for (const id of packages) cart = await calls.select(id, rateId)
  const priceMinor = countedPriceMinor(cart, rateId)
  return priceMinor === null ? null : { cart, priceMinor }
}
