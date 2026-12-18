// Decision Log Row 167: the price of a courier service comes from the quote STRATUM holds for this checkout session, never from the browser.
// Stratum's selected_rate answer carries `error` (and no rate) when a courier quote cannot be confirmed, or `code: 'price_changed'` when the
// courier now quotes another price than the one chosen. Either way the order must not be placed at a price nobody quoted.
//   node --experimental-strip-types --test tests/shippingQuote.test.ts

export interface SelectedRateAnswer {
  rate?:      { provider: string; courier_name?: string | null; service_name: string; price: number } | null
  error?:     string | null
  code?:      string | null
  new_price?: number | null
}

export type SelectedRateDecision =
  | { kind: 'none' }                                     // nothing selected: the order is placed with the store's own WooCommerce rate
  | { kind: 'native' }                                   // the store's own rate (flat rate, free delivery, collection): untouched
  | { kind: 'external'; rate: NonNullable<SelectedRateAnswer['rate']> }
  | { kind: 'refuse'; message: string }

export function decideSelectedRate(sel: SelectedRateAnswer | null | undefined): SelectedRateDecision {
  if (!sel) return { kind: 'none' }
  if (sel.error) {
    const changed = sel.code === 'price_changed' && typeof sel.new_price === 'number'
    return {
      kind: 'refuse',
      message: changed
        ? `The delivery price has changed to R${sel.new_price!.toFixed(2)}. Please choose your delivery option again to confirm it.`
        : (sel.error || 'Your delivery option could not be confirmed. Please choose it again.'),
    }
  }
  if (!sel.rate) return { kind: 'none' }
  if (sel.rate.provider === 'woocommerce_native') return { kind: 'native' }
  if (typeof sel.rate.price !== 'number' || !(sel.rate.price >= 0)) {
    return { kind: 'refuse', message: 'Your delivery option could not be confirmed. Please choose it again.' }
  }
  return { kind: 'external', rate: sel.rate }
}

/** What the shopper is told when Stratum refuses a choice (its 409 answer carries the plain message in `error`). */
export function selectRefusalMessage(err: unknown): string {
  const e = err as { data?: { error?: string }; statusMessage?: string } | null
  return e?.data?.error || 'That delivery option could not be confirmed. Please choose your delivery option again.'
}
