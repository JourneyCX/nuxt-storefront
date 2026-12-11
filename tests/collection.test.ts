// node --experimental-strip-types --test tests/collection.test.ts   (Node 22+).
// Decision Log #164: "Collect from us — Free" with the collection address, and the cash wording (#163).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isCollectionRate, collectionInfo, codDescription } from '../utils/collection.ts'
import { applyCartRate, type CartLike } from '../utils/shippingChoice.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const collect = { service_code: 'stratum_collect', is_collection: true, collection_info: '29 Poplar Rd\nWeekdays 9-5' }
const delivery = { service_code: 'flat_rate:3' }

test('CL-01 a collection rate is recognised and carries the address', () => {
  assert.equal(isCollectionRate(collect), true)
  assert.equal(collectionInfo(collect), '29 Poplar Rd\nWeekdays 9-5')
  assert.equal(isCollectionRate(delivery), false)
  assert.equal(collectionInfo({ ...delivery, collection_info: 'x' }), '')
  assert.equal(isCollectionRate(null), false)
})

test('CL-02 cash wording: no extra-fees line, and no "delivered" for a collection', () => {
  assert.equal(codDescription(delivery), 'Pay in cash when your order is delivered.')
  assert.equal(codDescription(collect), 'Pay in cash when you collect your order.')
  assert.ok(!read('pages/checkout.vue').includes('Additional delivery fees'))
})

test('CL-03 a free collection rate is counted by the cart like any other choice', async () => {
  const cart: CartLike = {
    shipping_rates: [{ package_id: 0, shipping_rates: [{ rate_id: 'stratum_collect', price: '0', selected: true }] }],
    totals: { total_shipping: '0', currency_minor_unit: 2 },
  }
  const applied = await applyCartRate('stratum_collect', { setAddress: async () => cart, select: async () => cart })
  assert.equal(applied?.priceMinor, 0)
})

test('CL-04 cart and checkout show "<name> — Free" and the address', () => {
  assert.ok(read('pages/cart.vue').includes('{{ selectedRate.service_name }} — Free'))
  assert.ok(read('pages/cart.vue').includes('collectionInfo(rate)'))
  const checkout = read('pages/checkout.vue')
  assert.ok(checkout.includes('{{ selectedRate.service_name }} — Free'))
  assert.ok(checkout.includes('Collect your order from:'))
})
