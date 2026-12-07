// node --experimental-strip-types --test tests/shippingLabel.test.ts   (Node 22+). Delivery options show WooCommerce's own method by its own name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { courierToShow, rateTitle } from '../utils/shippingLabel.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('SL-01 WooCommerce\'s own method shows by its own name, whatever courier name arrives with it', () => {
  for (const courier_name of ['WooCommerce', null, undefined, '']) {
    const rate = { provider: 'woocommerce_native', courier_name, service_name: 'Flat rate' }
    assert.equal(courierToShow(rate), '')
    assert.equal(rateTitle(rate), 'Flat rate')
  }
})

test('SL-02 a courier quote keeps its courier name', () => {
  const rate = { provider: 'courier_guy', courier_name: 'The Courier Guy', service_name: 'Overnight' }
  assert.equal(courierToShow(rate), 'The Courier Guy')
  assert.equal(rateTitle(rate), 'The Courier Guy — Overnight')
})

test('SL-03 a courier quote with no courier name shows the service alone', () => {
  assert.equal(rateTitle({ provider: 'bobgo', courier_name: null, service_name: 'Economy' }), 'Economy')
  assert.equal(rateTitle({ provider: 'bobgo', courier_name: '  ', service_name: 'Economy' }), 'Economy')
})

test('SL-04 odd input never throws', () => {
  assert.equal(courierToShow(null), '')
  assert.equal(courierToShow(undefined), '')
  assert.equal(rateTitle(null), '')
  assert.equal(rateTitle({}), '')
})

test('SL-05 the checkout page, the cart, the delivery options and the summary all use it', () => {
  assert.match(read('pages/checkout.vue'), /\{\{ rateTitle\(selectedRate\) \}\}/)
  assert.doesNotMatch(read('pages/checkout.vue'), /selectedRate\.courier_name/)
  assert.match(read('pages/cart.vue'), /courierToShow\(rate\)/)
  assert.doesNotMatch(read('pages/cart.vue'), /rate\.courier_name/)
  assert.match(read('components/storefront/ShippingOptions.vue'), /courierToShow\(rate\)/)
  assert.doesNotMatch(read('components/storefront/ShippingOptions.vue'), /rate\.courier_name/)
  assert.match(read('components/storefront/ShippingSummary.vue'), /courierToShow\(rate\.value\)/)
  assert.doesNotMatch(read('components/storefront/ShippingSummary.vue'), /rate\.value\?\.courier_name/)
})
