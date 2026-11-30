// What a trade buyer reads when a cart call fails. Nitro's own error JSON carries `error: true` (a boolean), and the cart used to
// show String(data.error), so a platform outage put the word "true" on the checkout page (found in the 2026-11-30 platform-down test).
// Only a string is ever shown as text; a server failure (5xx, or no answer at all) always gets the plain "nothing was ordered" words.
export function tradeErrorText(status: number, data: unknown): string {
  if (!status || status >= 500) return 'We could not place your order. Nothing was ordered; please try again.'
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const own = typeof d.error === 'string' ? d.error.trim() : ''
  if (own) return own
  const sm = typeof d.statusMessage === 'string' ? d.statusMessage.trim() : ''
  return sm || 'That did not work. Please try again.'
}
