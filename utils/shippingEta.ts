// The delivery estimate line of a courier rate: the merchant's own wording when the price rules set one for the service
// (`eta_text`), otherwise the courier's days. A service whose estimate the merchant hid arrives with neither.
export function rateEtaLabel(rate: { eta_days?: number | null; eta_text?: string | null } | null | undefined): string {
  if (!rate) return ''
  const text = typeof rate.eta_text === 'string' ? rate.eta_text.trim() : ''
  if (text) return text
  const d = Number(rate.eta_days)
  return Number.isFinite(d) && d > 0 ? `${d} day${d === 1 ? '' : 's'}` : ''
}
