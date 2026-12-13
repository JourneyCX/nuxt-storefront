// Launch (Decision Log 165): a shopper can create an account but cannot reset a forgotten password, so shopper
// sign-up and sign-in are switched off. Guest checkout is unaffected. Trade buyers (/trade/*) are unaffected.
// To switch accounts back on, set this to true once a password reset exists.
export const SHOPPER_ACCOUNTS_ENABLED = false

const PAGES = ['/login', '/register', '/account']
const API = ['/api/account/login', '/api/account/register', '/api/account/address', '/api/account/orders']

function under(path: string, base: string): boolean {
  return path === base || path.startsWith(base + '/')
}

/** 'page' = send the visitor to the home page, 'api' = answer 404, null = not a shopper-account route. */
export function shopperAccountRoute(path: string): 'page' | 'api' | null {
  const p = (path || '').split('?')[0].replace(/\/+$/, '') || '/'
  if (PAGES.some(b => under(p, b))) return 'page'
  if (API.some(b => under(p, b))) return 'api'
  return null
}
