// #159 safety net (2026-12-08): a store on Store Native with no delivery zone offering an option, and no active
// courier, cannot deliver to anyone. Stratum's shipping_checkout/rates marks that answer (delivery_unavailable,
// code NO_DELIVERY_OPTIONS); the cart shows one clear sentence instead of the address-specific one, and the server
// refuses a checkout that has no delivery choice at all. Pure functions, shared by pages/cart.vue and
// server/api/cart/checkout.post.ts, tested in tests/deliveryAvailability.test.ts.

export const DELIVERY_UNAVAILABLE_MESSAGE = "This store isn't taking delivery orders yet. Please contact us."
export const NO_RATE_FOR_ADDRESS_MESSAGE = "We don't currently ship to this address. Please contact us or try a different address."
export const CHOOSE_DELIVERY_MESSAGE = 'Please choose a delivery option in your cart before placing your order.'

export interface RatesAnswer {
  rates?: unknown[] | null
  delivery_unavailable?: boolean
  code?: string | null
}

/** True when Stratum says the store has no delivery option at all (not just none for this address). */
export function isDeliveryUnavailable(res: RatesAnswer | null | undefined): boolean {
  if (!res) return false
  const none = !Array.isArray(res.rates) || res.rates.length === 0
  return none && (res.delivery_unavailable === true || res.code === 'NO_DELIVERY_OPTIONS')
}

/** The sentence the cart shows when no rate came back. */
export function emptyRatesMessage(storeHasNoDelivery: boolean): string {
  return storeHasNoDelivery ? DELIVERY_UNAVAILABLE_MESSAGE : NO_RATE_FOR_ADDRESS_MESSAGE
}

interface WcPackageLike { shipping_rates?: { selected?: boolean }[] | null }

/**
 * Server-side stop for checkout: every cart with items needs a delivery choice (the cart page treats it the same way).
 * A choice is either the shopper's selection kept by Stratum, or a rate selected on WooCommerce's own cart. With
 * neither, WooCommerce would still create an order (a store with no zones reports needs_shipping = false), so the
 * order is refused before it exists. Returns the refusal message, or null to go ahead.
 */
export function checkoutDeliveryRefusal(input: {
  itemCount: number
  hasStratumSelection: boolean
  wcPackages?: WcPackageLike[] | null
}): string | null {
  if (input.itemCount <= 0) return null
  if (input.hasStratumSelection) return null
  const wcSelected = (input.wcPackages ?? []).some(p => (p.shipping_rates ?? []).some(r => r?.selected === true))
  return wcSelected ? null : CHOOSE_DELIVERY_MESSAGE
}
