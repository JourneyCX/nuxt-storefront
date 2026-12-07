// The invoice link, with Pay now, on a trade order (Decision Log #137). Stratum sends invoice_url (Perfex's own invoice page on the
// merchant's tenant address) and pay_now (an online gateway is on offer). Anything that is not a plain https link is never shown.
export type TradeInvoiceLink = { href: string; label: string; payNow: boolean }

export function tradeInvoiceLink(order: { invoice_url?: unknown; pay_now?: unknown; status?: unknown } | null | undefined): TradeInvoiceLink | null {
  if (!order) return null
  if (order.status === 'cancelled' || order.status === 'expired') return null
  const url = typeof order.invoice_url === 'string' ? order.invoice_url.trim() : ''
  if (!/^https:\/\/[^\s"'<>]+$/.test(url)) return null
  const payNow = order.pay_now === true
  return { href: url, label: payNow ? 'Pay now' : 'View your invoice', payNow }
}
