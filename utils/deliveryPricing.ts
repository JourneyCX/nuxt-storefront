// Decision Log #167: the browser never sets a delivery price. WooCommerce works out the price of its own options (flat rate,
// free delivery over an amount, collection, "Collect from us") on the server. A courier price (The Courier Guy, Bob Go) is
// known to this server only as what the browser sent, so courier options are SWITCHED OFF on the storefront until the server
// can ask the courier itself. Pure; used by the shipping routes and server/api/cart/checkout.post.ts.

/** The one provider whose price the server works out (WooCommerce itself). */
export const SERVER_PRICED_PROVIDER = 'woocommerce_native'

export const COURIER_OFF_MESSAGE = 'That delivery option is not available at the moment. Please go back to your cart and choose another. Nothing was ordered or charged.'

export function isServerPriced(rate: { provider?: string | null } | null | undefined): boolean {
  return rate?.provider === SERVER_PRICED_PROVIDER
}
