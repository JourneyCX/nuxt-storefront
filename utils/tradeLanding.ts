// Where a trade buyer goes after signing in (step 1d+, Dana 29 Dec 2026).
// An explicit, valid "next" (they were sent to sign in from a page) always wins. Otherwise the shop's home page, unless the store
// has none published (a store made before it got a default home page): then the trade account, which always exists.
export const TRADE_ACCOUNT_PATH = '/trade/account'

/** Only ever a path on this site, never an address elsewhere. '' when there is no usable one. */
export function safeNext(raw: unknown): string {
  const n = String(raw ?? '')
  return /^\/(?!\/)[A-Za-z0-9\-_/.?=&%]*$/.test(n) ? n : ''
}

export function decideLanding(rawNext: unknown, hasHome: boolean): string {
  const n = safeNext(rawNext)
  if (n !== '' && n !== '/') return n
  return hasHome ? '/' : TRADE_ACCOUNT_PATH
}
