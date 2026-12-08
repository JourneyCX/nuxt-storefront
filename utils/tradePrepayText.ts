// The payment wording of a PREPAY trade order (Decision Log #153). Which of four texts the order page shows, from two facts Stratum
// sends: is an online payment on offer (pay_now), and has the merchant filled in their bank details (B2B > Trade ordering).
//
//   online_and_eft    pay online (button), or pay by EFT with the details and the reference
//   online            pay online (button); no bank details to show and nothing is "coming shortly"
//   eft               prepayment by EFT, details and reference (as before)
//   details_pending   prepayment by EFT, "we will send you our bank details shortly" (as before)
export type PrepayCase = 'online_and_eft' | 'online' | 'eft' | 'details_pending'

export function prepayCase(order: { payment?: { bank_details?: unknown } | null } | null | undefined, payNow: boolean): PrepayCase {
  const bank = typeof order?.payment?.bank_details === 'string' && order.payment.bank_details.trim() !== ''
  if (payNow) return bank ? 'online_and_eft' : 'online'
  return bank ? 'eft' : 'details_pending'
}

export function prepayHeading(c: PrepayCase): string {
  switch (c) {
    case 'online_and_eft': return 'Payment: pay online or by EFT.'
    case 'online': return 'Payment: pay online.'
    default: return 'Payment: prepayment (EFT).'
  }
}

// Before the order exists (cart and checkout) there is no invoice and no Pay now link yet. Stratum's cart view says whether an online
// gateway is active for the shop's currency (payment.online, CI3 #197); only a real `true` counts, so an older Stratum that does not
// send the flag keeps today's EFT wording.
export function checkoutPrepayCase(payment: { online?: unknown, bank_details?: unknown } | null | undefined): PrepayCase {
  return prepayCase({ payment }, payment?.online === true)
}

export function checkoutPrepayLine(c: PrepayCase): string {
  switch (c) {
    case 'online_and_eft': return 'Payment: before delivery, online or by EFT. Your order is held until we receive payment.'
    case 'online': return 'Payment: before delivery, online. Your order is held until we receive payment.'
    default: return 'Payment: prepayment. Your order is held until we receive payment.'
  }
}
