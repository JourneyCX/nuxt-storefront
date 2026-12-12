// Decision Log Row 174 safety net (2026-12-12): a store with no payment method switched on cannot take an order.
// WooCommerce refuses every payment method ("Cash on delivery is not available for this order"), and checkout used to
// offer Cash on delivery anyway when the store reported none. The checkout page now shows one clear sentence and
// disables Place Order; WooCommerce's own refusal text, if it ever happens, reaches the shopper in full.
// Pure functions, shared by pages/checkout.vue and server/api/cart/checkout.post.ts, tested in tests/paymentAvailability.test.ts.

export const PAYMENT_UNAVAILABLE_MESSAGE = "This store isn't taking online payments yet. Please contact us."
export const ORDER_FAILED_MESSAGE = 'Order failed. Please try again.'

/**
 * The payment methods this checkout can use: what the store reports as available (the Store API cart's
 * payment_methods), limited to the ones the page has copy for (unknown gateway ids are not shown with a blank label),
 * in the store's order, without repeats. Nothing is ever added: a store that reports none has none.
 */
export function usablePaymentMethods(offered: unknown, known: readonly string[]): string[] {
  if (!Array.isArray(offered)) return []
  const out: string[] = []
  for (const m of offered) {
    if (typeof m === 'string' && known.includes(m) && !out.includes(m)) out.push(m)
  }
  return out
}

/**
 * True when the cart is loaded and has something in it, yet nothing can be paid with. Before the cart has loaded (or
 * when it is empty) the answer is false, so the sentence never flashes while the page is still loading.
 */
export function noPaymentMethod(cartReady: boolean, usable: readonly string[]): boolean {
  return cartReady && usable.length === 0
}

/** The method the shopper has selected is one the store offers. */
export function paymentChoiceValid(selected: string, usable: readonly string[]): boolean {
  return selected !== '' && usable.includes(selected)
}

/**
 * What an HTTP status line may carry (Node and h3 drop characters outside tab, printable ASCII and Latin-1): the
 * text as it is, with dashes written as " - " so "order—please" does not become "orderplease", and anything else
 * outside that range removed. Only for the status line; the full text goes in the response body (message).
 */
export function headerSafeStatusMessage(text: string): string {
  return text
    .replace(/\s*[–—]\s*/g, ' - ')
    .replace(/[^\t -~\u0080-ÿ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

type FetchErrorLike = {
  data?: { message?: unknown; statusMessage?: unknown } | null
  statusMessage?: unknown
  message?: unknown
}

const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/**
 * The sentence to show for a failed order. The response body's `message` carries WooCommerce's text in full (the status
 * line cannot, see headerSafeStatusMessage); then the status text, then the error's own message, then a plain default.
 */
export function checkoutErrorText(err: unknown): string {
  const e = (err ?? {}) as FetchErrorLike
  return asText(e.data?.message) || asText(e.data?.statusMessage) || asText(e.statusMessage) || asText(e.message) || ORDER_FAILED_MESSAGE
}
