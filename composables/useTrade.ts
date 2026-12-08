// B2B Session 4: what the storefront needs to know about the visitor's trade state, for the header indicator and the
// price / buy-button blocks. The answer comes from /api/trade/me, which reflects a LIVE check with Stratum made by
// server/middleware/trade.ts for that same request (company on hold, contact deactivated ... take effect at once).
// A retail tenant (B2B off) gets { enabled: false } and nothing in the UI changes.

export interface TradeMe {
  enabled:      boolean
  mode?:        'open' | 'shop_window' | 'hybrid' | 'closed'
  windowPrice?: 'hidden' | 'retail'
  signedIn?:    boolean
  onHold?:      boolean
  creditHold?:  boolean
  checkout?:    boolean   // Session 5a: this buyer can order (cart and checkout are open)
  account?:     boolean   // false when the merchant's back office has no buyer account area: the "My account" link is hidden
  failed?:      boolean   // the /api/trade/me call itself failed: unknown, which is NOT the same as "trade is off" (Decision Log #154)
  company?:     string | null
  name?:        string | null
}

export async function useTrade() {
  const requestFetch = useRequestFetch()
  const route = useRoute()
  const { data, refresh } = await useAsyncData<TradeMe>(
    'trade-me',
    () => requestFetch<TradeMe>('/api/trade/me').catch(() => ({ enabled: false, failed: true } as TradeMe)),
    { server: true },
  )
  const me = computed<TradeMe>(() => data.value ?? { enabled: false })

  // Client-side navigation does not reload the page: ask again so a hold or sign-out shows up on the next click.
  if (import.meta.client) watch(() => route.fullPath, () => { refresh() })

  async function signOut() {
    try { await $fetch('/api/trade/logout', { method: 'POST', body: {} }) } catch { /* the cookie is cleared server-side either way */ }
    window.location.assign('/')
  }

  /**
   * For a trade PAGE: a real "trade is off" answer is a 404, exactly as before; a call that FAILED is a 503 ("try again"), never a
   * not-found for a page that exists.
   */
  function requireTrade() {
    if (me.value.enabled) return
    if (me.value.failed) throw createError({ statusCode: 503, statusMessage: 'Please try again in a moment.', fatal: true })
    throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
  }

  return { me, signOut, requireTrade }
}
