// node --experimental-strip-types --test tests/deliveryPrice.test.ts   (Node 22+).
// Decision Log #167: a tampered delivery price never reaches an order. This runs the REAL checkout, rate-choice and
// rate-list handlers (and the real WooCommerce client) against a fake Stratum and a fake WooCommerce that, like the real
// one, prices delivery itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { Readable } from 'node:stream'

// Resolve Nuxt's "~/" imports to this repo. Supplier Network is not configured here (and Node cannot strip its types), so it
// is replaced by a stub.
const root = new URL('../', import.meta.url).href
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (specifier === '~/server/utils/supplierNetwork') return { url: 'data:text/javascript,export const reserveSupplierNetworkStock = null; export class SupplierNetworkReservationError {}', shortCircuit: true }
    return specifier.startsWith('~/') ? next(${JSON.stringify(root)} + specifier.slice(2) + '.ts', context) : next(specifier, context)
  }
`)}`)

// The store's own prices, in cents: what WooCommerce charges whatever anybody sends.
const PRICES: Record<string, number> = { 'flat_rate:1': 9000, 'free_shipping:2': 0, 'stratum_collect': 0 }
const GOODS = 15000

let selection: Record<string, unknown> | null = null
let offered: string[] = []
let chosen = ''
let order: { shipping: number; total: number; headers: Record<string, string> } | null = null
let stratumRates: Record<string, unknown>[] = []

function cart() {
  const price = PRICES[chosen] ?? 0
  return {
    items: [], items_count: 1,
    shipping_rates: [{ package_id: 0, shipping_rates: offered.map(id => ({ rate_id: id, price: String(PRICES[id]), selected: id === chosen })) }],
    totals: { total_shipping: String(price), total_price: String(GOODS + price), currency_minor_unit: 2 },
  }
}

const respond = (data: unknown) => ({ headers: new Headers({ 'Cart-Token': 't', Nonce: 'n' }), _data: data })
const fetchFake = Object.assign(
  async (url: string) => {
    if (url.includes('selected_rate')) return { rate: selection }
    if (url.includes('select_rate')) return { success: true }
    if (url.includes('shipping_checkout/rates')) return { rates: stratumRates, error: null, session_token: 's' }
    if (url.includes('store_builder_api')) return { url: 'http://wc.test', key: 'k', secret: 's' }
    throw new Error(`unexpected call: ${url}`)
  },
  {
    raw: async (url: string, opts: { body?: string; headers: Record<string, string> }) => {
      const body = opts.body ? JSON.parse(opts.body) : {}
      if (url.endsWith('/cart/select-shipping-rate')) chosen = body.rate_id
      if (url.endsWith('/checkout')) {
        const shipping = PRICES[chosen] ?? 0
        order = { shipping, total: GOODS + shipping, headers: opts.headers }
        return respond({ order_id: 1, order_key: 'k', status: 'processing' })
      }
      return respond(cart())
    },
  },
)

Object.assign(globalThis, {
  $fetch: fetchFake,
  defineEventHandler: (handler: unknown) => handler,
  useRuntimeConfig: () => ({ stratumInternalUrl: 'http://stratum.test', accountSessionSecret: 'x' }),
  createError: (e: { statusCode: number; statusMessage: string }) => Object.assign(new Error(e.statusMessage), e),
})

const handler = async (path: string) => (await import(new URL(path, import.meta.url).href)).default as (e: unknown) => Promise<any>

function event(body: unknown) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { headers: { cookie: 'shipping-session-1=abc; wc-session-1={}' }, url: '/' })
  const set: unknown[] = []
  return { context: { tenantId: 1, wooStoreId: 5 }, node: { req, res: { getHeader: () => set, setHeader: () => {} } } }
}

const address = { first_name: 'A', last_name: 'B', address_1: '1 Test', city: 'C', postcode: '0001', country: 'ZA' }
const place = async (extra: Record<string, unknown> = {}) =>
  (await handler('../server/api/cart/checkout.post.ts'))(event({ billing_address: { ...address, email: 'a@b.test', phone: '1' }, shipping_address: address, payment_method: 'cod', ...extra }))

const reset = (rate: Record<string, unknown> | null, rates: string[]) => { selection = rate; offered = rates; chosen = rates[0] ?? ''; order = null }

test('DP-01 flat rate: a tampered price is ignored and the order carries the store price', async () => {
  reset({ provider: 'woocommerce_native', service_code: 'flat_rate:1', price: 0.01 }, ['flat_rate:1'])
  await place({ price: 0.01, shipping_lines: [{ total: '0.01' }] })
  assert.equal(order!.shipping, 9000)
  assert.equal(order!.total, 24000)
})

test('DP-02 free delivery and Collect from us: a tampered price changes nothing', async () => {
  for (const id of ['free_shipping:2', 'stratum_collect']) {
    reset({ provider: 'woocommerce_native', service_code: id, price: -500 }, ['flat_rate:1', id])
    await place()
    assert.equal(order!.shipping, 0, id)
    assert.equal(order!.total, GOODS, id)
  }
})

test('DP-03 free delivery the cart has not earned is not offered by the store, so nothing is ordered', async () => {
  reset({ provider: 'woocommerce_native', service_code: 'free_shipping:2', price: 0 }, ['flat_rate:1'])
  await assert.rejects(place(), { statusCode: 409 })
  assert.equal(order, null)
})

test('DP-04 a choice passed off as a courier rate is refused: no order, no price written', async () => {
  for (const provider of ['courier_guy', 'bobgo', 'made_up', '']) {
    reset({ provider, service_code: 'flat_rate:1', service_name: 'x', price: 0.01 }, ['flat_rate:1'])
    await assert.rejects(place(), { statusCode: 409 })
    assert.equal(order, null, provider)
  }
})

test('DP-05 courier options are neither listed nor accepted as a choice', async () => {
  stratumRates = [
    { provider: 'courier_guy', service_code: 'ECO', price: 120 },
    { provider: 'bobgo', service_code: 'B', price: 99 },
    { provider: 'woocommerce_native', service_code: 'stratum_collect', price: 0 },
  ]
  const list = await (await handler('../server/api/cart/shipping-rates.post.ts'))(event({ shipping_address: address, cart_items: [{ productId: 1, quantity: 1 }] }))
  assert.deepEqual(list.rates.map((r: { service_code: string }) => r.service_code), ['stratum_collect'])
  const select = await handler('../server/api/cart/shipping-select.post.ts')
  await assert.rejects(select(event({ rate: stratumRates[0] })), { statusCode: 409 })
})
