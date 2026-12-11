// node --experimental-strip-types --test tests/checkoutAddress.test.ts   (Node 22+).
// Decision Log #163 (point 2): delivery and billing addresses are separate, and the delivery address is the cart's.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { orderAddresses, addressComplete } from '../utils/checkoutAddress.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const delivery = { address_1: '29 Poplar Rd', city: 'Cape Town', state: 'WC', postcode: '8001', country: 'ZA' }
const office = { address_1: '15 8th Road', city: 'Johannesburg', state: 'GP', postcode: '2000', country: 'ZA' }
const who = { first_name: 'Jane', last_name: 'Smith', email: 'jane@example.com', phone: '0820000000' }

test('CA-01 different addresses: shipping is the cart address, billing is the one typed at checkout', () => {
  const { billing_address, shipping_address } = orderAddresses(who, delivery, office)
  assert.equal(shipping_address.address_1, '29 Poplar Rd')
  assert.equal(shipping_address.city, 'Cape Town')
  assert.equal(billing_address.address_1, '15 8th Road')
  assert.equal(billing_address.city, 'Johannesburg')
  assert.equal(billing_address.email, 'jane@example.com')
})

test('CA-02 "same as delivery": both are the cart address', () => {
  const { billing_address, shipping_address } = orderAddresses(who, delivery, null)
  assert.equal(billing_address.address_1, '29 Poplar Rd')
  assert.equal(shipping_address.address_1, '29 Poplar Rd')
})

test('CA-03 an incomplete address is not accepted', () => {
  assert.equal(addressComplete(delivery), true)
  for (const k of ['address_1', 'city', 'postcode', 'country'] as const) assert.equal(addressComplete({ ...delivery, [k]: '  ' }), false)
})

test('CA-04 checkout shows the delivery address in full, labelled, with Change; billing is its own set of fields', () => {
  const page = read('pages/checkout.vue')
  assert.ok(page.includes('Delivery address'))
  for (const f of ['address_1', 'city', 'postcode']) assert.ok(page.includes(`{{ quoteAddress.${f} }}`), f)
  assert.ok(page.includes('href="/cart"'))
  assert.ok(page.includes('Billing address'))
  assert.ok(page.includes('v-model="billing.address_1"'))
  assert.ok(!/v-model="quoteAddress\./.test(page))
  assert.ok(page.includes('...orderAddresses(form, quoteAddress, billingSame.value ? null : billing)'))
})

test('CA-05 no address field is pre-filled with, or hints at, a sample address', () => {
  for (const file of ['pages/cart.vue', 'pages/checkout.vue', 'components/storefront/DeliveryAddressForm.vue']) {
    const src = read(file)
    assert.ok(!/Poplar|Main Road|placeholder="Cape Town"|placeholder="8001"/.test(src), file)
    for (const hint of ['Street address', 'City', 'Postal code']) assert.ok(src.includes(`placeholder="${hint}"`), `${file}: ${hint}`)
  }
})
