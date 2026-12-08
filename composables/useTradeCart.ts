// B2B Session 5a: the trade cart as the trade pages use it. Everything shown comes from Stratum's answer (/api/trade/cart);
// this file only asks, sends the buyer's changes, and formats. A price, total or VAT figure is never computed here.

export interface TradeCartAnswer { status: number; data: any }

export function useTradeCart() {
  const view  = ref<any>(null)
  const busy  = ref(false)
  const notice = ref('')        // plain-words result of the last change ("Minimum order for X is 6.")
  const loadError = ref('')
  // True once the first load has RETURNED (with the cart or with an error). Until then a page shows "Loading", never "empty" or an
  // error (Decision Log #154). A bare $fetch during server rendering carries neither the host nor the buyer's cookie, so it was
  // answered "Not found" and the page printed that until the browser repeated the call: use the request's own fetch, and the trade
  // pages load in the browser.
  const loaded = ref(false)
  const rf = useRequestFetch()

  function symbol(): string {
    return String(view.value?.currency_symbol || (view.value?.currency === 'ZAR' ? 'R' : view.value?.currency || ''))
  }
  function money(v: string | number | null | undefined): string {
    const n = Number(v)
    return `${symbol()} ${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`
  }

  async function load(remember = false) {
    loadError.value = ''
    try {
      const res = await rf.raw<any>(`/api/trade/cart${remember ? '?remember=1' : ''}`, { ignoreResponseError: true })
      if (res.status === 200 && res._data?.success) { view.value = res._data; return true }
      loadError.value = String(res._data?.statusMessage || res._data?.message || 'Your cart could not be loaded.')
      return false
    } catch {
      loadError.value = 'Your cart could not be loaded. Please try again.'
      return false
    } finally {
      loaded.value = true
    }
  }

  /** One change. Returns Stratum's answer; on success the cart is replaced by the new one; on a refusal the notice says why. */
  async function act(body: Record<string, unknown>): Promise<TradeCartAnswer> {
    busy.value = true
    notice.value = ''
    try {
      const res = await rf.raw<any>('/api/trade/cart', { method: 'POST', body, ignoreResponseError: true })
      const data = res._data
      if (res.status === 200 && data?.success) {
        if (data.lines) view.value = data
      } else {
        notice.value = tradeErrorText(res.status, data)
        if (data?.cart?.lines) view.value = data.cart
      }
      return { status: res.status, data }
    } finally {
      busy.value = false
    }
  }

  return { view, busy, notice, loadError, loaded, load, act, money, symbol }
}
