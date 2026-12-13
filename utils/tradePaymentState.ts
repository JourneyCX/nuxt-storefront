// Is a trade order paid? (Decision Log Row 176.) Stratum reads this from the money received on the invoice and sends it as
// payment.state (paid | part | unpaid) with payment.paid / payment.due. The page used to ignore it and print the prepay "awaiting
// payment" text and the bank details for every prepay order, so a buyer who had paid online was told to pay again.
// An older Stratum that sends no state: only an order still waiting (awaiting_payment, held) counts as unpaid.
export type TradePayState = 'paid' | 'part' | 'unpaid'

export function tradePayState(order: { status?: unknown; payment?: { state?: unknown } | null } | null | undefined): TradePayState {
  const s = order?.payment?.state
  if (s === 'paid' || s === 'part' || s === 'unpaid') return s
  return order?.status === 'awaiting_payment' || order?.status === 'held' ? 'unpaid' : 'paid'
}

// The amount still to pay on a part-paid order, as sent (a plain decimal string); '' when there is nothing sensible to show.
export function tradeAmountDue(order: { payment?: { due?: unknown } | null } | null | undefined): number {
  const n = Number(order?.payment?.due)
  return Number.isFinite(n) && n > 0 ? n : 0
}
