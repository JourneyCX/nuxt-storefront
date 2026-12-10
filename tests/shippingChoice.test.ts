// node --experimental-strip-types --test tests/shippingChoice.test.ts   (Node 22+).
// Decision Log #163: the delivery option shown as selected is the one the total includes, and checkout refuses a
// different price. The fake cart below behaves like WooCommerce on a new store: it offers no rate until it has an
// address, so selecting a rate quoted elsewhere changes nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyCartRate, countedPriceMinor, packagesOffering, priceToMinor, type CartLike } from '../utils/shippingChoice.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

interface Zone { rate_id: string; price: string }
function fakeWoo(zoneRates: Zone[], opts: { ignoreSelect?: boolean } = {}) {
  let address = false
  let chosen: string | null = null
  const calls: string[] = []
  const cart = (): CartLike => {
    const offered = address ? zoneRates : []
    const pick = offered.find(r => r.rate_id === chosen) ?? offered[0]
    return {
      shipping_rates: [{ package_id: 0, shipping_rates: offered.map(r => ({ ...r, selected: r === pick })) }],
      totals: { total_shipping: pick ? pick.price : '0', currency_minor_unit: 2 },
    }
  }
  return {
    calls,
    cart,
    setAddress: async () => { calls.push('address'); address = true; return cart() },
    select: async (pkg: number, rateId: string) => { calls.push(`select:${pkg}:${rateId}`); if (!opts.ignoreSelect) chosen = rateId; return cart() },
  }
}
const delivery = { rate_id: 'flat_rate:3', price: '9000' }
const collect = { rate_id: 'local_pickup:4', price: '0' }

test('SC-01 the #163 case: a cart without the address does not count the quoted rate', async () => {
  const woo = fakeWoo([delivery])
  await woo.select(0, 'flat_rate:3')
  assert.equal(countedPriceMinor(woo.cart(), 'flat_rate:3'), null)
})

test('SC-02 address first, then select: the R90 is counted', async () => {
  const woo = fakeWoo([delivery])
  const applied = await applyCartRate('flat_rate:3', woo)
  assert.equal(applied?.priceMinor, 9000)
  assert.equal(applied?.cart.totals?.total_shipping, '9000')
  assert.deepEqual(woo.calls, ['address', 'select:0:flat_rate:3'])
})

test('SC-03 a free option (collection) is counted at 0, which is not the same as not counted', async () => {
  const applied = await applyCartRate('local_pickup:4', fakeWoo([delivery, collect]))
  assert.equal(applied?.priceMinor, 0)
})

test('SC-04 a rate the cart does not offer for this address: not counted, nothing is selected', async () => {
  const woo = fakeWoo([collect])
  assert.equal(await applyCartRate('flat_rate:3', woo), null)
  assert.deepEqual(woo.calls, ['address'])
})

test('SC-05 the cart keeps another option: not counted', async () => {
  assert.equal(await applyCartRate('local_pickup:4', fakeWoo([delivery, collect], { ignoreSelect: true })), null)
})

test('SC-06 the right option selected but a total without it: not counted', () => {
  const cart = (total: string | null): CartLike => ({ shipping_rates: [{ package_id: 0, shipping_rates: [{ ...delivery, selected: true }] }], totals: { total_shipping: total } })
  assert.equal(countedPriceMinor(cart('0'), 'flat_rate:3'), null)
  assert.equal(countedPriceMinor(cart(null), 'flat_rate:3'), null)
  assert.equal(countedPriceMinor(cart('9000'), 'flat_rate:3'), 9000)
  assert.equal(countedPriceMinor(null, 'flat_rate:3'), null)
  assert.equal(countedPriceMinor({ shipping_rates: [] }, 'flat_rate:3'), null)
})

test('SC-07 two packages: the rate must be in both, and the total is the sum', () => {
  const pack = (id: number, selected: boolean) => ({ package_id: id, shipping_rates: [{ ...delivery, selected }] })
  assert.equal(countedPriceMinor({ shipping_rates: [pack(0, true), pack(1, true)], totals: { total_shipping: '18000' } }, 'flat_rate:3'), 18000)
  assert.equal(countedPriceMinor({ shipping_rates: [pack(0, true), pack(1, false)], totals: { total_shipping: '9000' } }, 'flat_rate:3'), null)
  assert.deepEqual(packagesOffering({ shipping_rates: [pack(0, false), pack(1, false)] }, 'flat_rate:3'), [0, 1])
  assert.deepEqual(packagesOffering({ shipping_rates: [pack(0, false), { package_id: 1, shipping_rates: [] }] }, 'flat_rate:3'), [])
})

test('SC-08 a failed call is a failure, not a silent selection', async () => {
  await assert.rejects(applyCartRate('flat_rate:3', { setAddress: async () => { throw new Error('400') }, select: async () => ({}) }))
})

test('SC-09 rand to cents', () => {
  assert.equal(priceToMinor(90), 9000)
  assert.equal(priceToMinor(89.99), 8999)
  assert.equal(priceToMinor(0), 0)
})

test('SC-10 cart page: address before select, selected only after it is counted and kept', () => {
  const vue = read('pages/cart.vue')
  const fn = vue.slice(vue.indexOf('async function onSelectRate'), vue.indexOf('// A changed quantity'))
  assert.ok(fn.indexOf('/api/cart/shipping-address') > 0)
  assert.ok(fn.indexOf('applyCartRate') < fn.indexOf('/api/cart/shipping-select'))
  assert.ok(fn.indexOf('/api/cart/shipping-select') < fn.indexOf('selectRate(chosen)'))
  assert.doesNotMatch(fn, /shipping-select[^\n]*\.catch/, 'a choice Stratum did not keep is not shown as selected')
  assert.match(fn, /catch \{\s+selectRate\(null\)/)
  assert.match(vue, /return countedPriceMinor\(cart\.value, rate\.service_code\)/)
  assert.match(vue, /shippingDisplayMinor\.value !== null/)
  assert.match(vue, /\(cart\.value\?\.items \?\? \[\]\)\.map\(i => `\$\{i\.key\}:\$\{i\.quantity\}`\)/, 'a cart change re-prices delivery')
})

test('SC-11 checkout page: no quoted price in place of a counted one; an uncounted choice goes back to the cart', () => {
  const vue = read('pages/checkout.vue')
  assert.doesNotMatch(vue, /inCart > 0 \? inCart : quoted/)
  assert.match(vue, /countedPriceMinor\(cart\.value, rate\.service_code\) \?\? 0/)
  assert.match(vue, /!selectedRate\.value \|\| !shippingCounted\.value/)
})

test('SC-12 checkout handler: a different price is refused before anything is reserved or created', () => {
  const src = read('server/api/cart/checkout.post.ts')
  const apply = src.indexOf('applyCartRate(nativeRate.service_code')
  const refuse = src.indexOf('statusMessage: PRICE_MISMATCH_MESSAGE')
  assert.ok(apply > 0 && refuse > apply)
  assert.ok(refuse < src.indexOf('reserveSupplierNetworkStock('))
  assert.ok(refuse < src.indexOf('await store.checkout('))
  assert.match(src, /applied\.priceMinor !== priceToMinor\(nativeRate\.price/)
  assert.match(src, /\}\)\.catch\(\(\) => null\)\s+if \(!applied \|\|/, 'cannot be checked = refused')
})
