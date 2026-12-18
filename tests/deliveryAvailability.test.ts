// node --experimental-strip-types --test tests/deliveryAvailability.test.ts   (Node 22+).
// #159 safety net: a store with no delivery option. The cart shows one clear sentence; the server refuses a checkout
// with no delivery choice before any order exists.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DELIVERY_UNAVAILABLE_MESSAGE,
  NO_RATE_FOR_ADDRESS_MESSAGE,
  CHOOSE_DELIVERY_MESSAGE,
  isDeliveryUnavailable,
  emptyRatesMessage,
  checkoutDeliveryRefusal,
} from '../utils/deliveryAvailability.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('DA-01 the shopper sentence, word for word', () => {
  assert.equal(DELIVERY_UNAVAILABLE_MESSAGE, "This store isn't taking delivery orders yet. Please contact us.")
})

test('DA-02 Stratum\'s flag or code means the store has no delivery option', () => {
  assert.equal(isDeliveryUnavailable({ rates: [], delivery_unavailable: true, code: 'NO_DELIVERY_OPTIONS' }), true)
  assert.equal(isDeliveryUnavailable({ rates: [], delivery_unavailable: true }), true)
  assert.equal(isDeliveryUnavailable({ rates: [], code: 'NO_DELIVERY_OPTIONS' }), true)
})

test('DA-03 an empty answer without the flag is "not for this address", not "no delivery at all"', () => {
  assert.equal(isDeliveryUnavailable({ rates: [] }), false)
  assert.equal(isDeliveryUnavailable({ rates: [], delivery_unavailable: false, code: null }), false)
  assert.equal(isDeliveryUnavailable(null), false)
  assert.equal(isDeliveryUnavailable(undefined), false)
})

test('DA-04 a flag never hides a rate that did come back', () => {
  assert.equal(isDeliveryUnavailable({ rates: [{ price: 60 }], delivery_unavailable: true }), false)
})

test('DA-05 the cart message: no delivery at all vs not to this address', () => {
  assert.equal(emptyRatesMessage(true), DELIVERY_UNAVAILABLE_MESSAGE)
  assert.equal(emptyRatesMessage(false), NO_RATE_FOR_ADDRESS_MESSAGE)
})

test('DA-06 checkout: a cart with items and no delivery choice anywhere is refused', () => {
  assert.equal(checkoutDeliveryRefusal({ itemCount: 2, hasStratumSelection: false, wcPackages: [] }), CHOOSE_DELIVERY_MESSAGE)
  assert.equal(checkoutDeliveryRefusal({ itemCount: 1, hasStratumSelection: false, wcPackages: null }), CHOOSE_DELIVERY_MESSAGE)
  assert.equal(checkoutDeliveryRefusal({ itemCount: 1, hasStratumSelection: false, wcPackages: [{ shipping_rates: [] }] }), CHOOSE_DELIVERY_MESSAGE)
  assert.equal(checkoutDeliveryRefusal({ itemCount: 1, hasStratumSelection: false, wcPackages: [{ shipping_rates: [{ selected: false }] }] }), CHOOSE_DELIVERY_MESSAGE)
})

test('DA-07 checkout: a choice kept by Stratum goes ahead (courier or WooCommerce rate)', () => {
  assert.equal(checkoutDeliveryRefusal({ itemCount: 1, hasStratumSelection: true, wcPackages: [] }), null)
})

test('DA-08 checkout: a rate selected on WooCommerce\'s own cart goes ahead even if Stratum lost the selection', () => {
  assert.equal(checkoutDeliveryRefusal({ itemCount: 1, hasStratumSelection: false, wcPackages: [{ shipping_rates: [{ selected: false }, { selected: true }] }] }), null)
})

test('DA-09 checkout: an empty cart is not this check\'s business', () => {
  assert.equal(checkoutDeliveryRefusal({ itemCount: 0, hasStratumSelection: false, wcPackages: [] }), null)
})

test('DA-10 cart page shows the message from the flag, not the old fixed sentence', () => {
  const vue = read('pages/cart.vue')
  assert.match(vue, /deliveryUnavailable\.value = isDeliveryUnavailable\(result\)/)
  assert.match(vue, /\{\{ emptyRatesMessage\(deliveryUnavailable\) \}\}/)
  assert.doesNotMatch(vue, /We don't currently ship to this address/)
  // proceeding still needs a chosen rate, so the button stays off with no delivery option
  assert.match(vue, /const canProceed = computed\(\(\) => itemCount\.value > 0 && shippingResolved\.value\)/)
  assert.match(vue, /shippingChecked\.value && !!selectedRate\.value/)
})

test('DA-11 checkout handler refuses with 409 before the Supplier Network reservation and before WooCommerce checkout', () => {
  const src = read('server/api/cart/checkout.post.ts')
  const guard = src.indexOf('checkoutDeliveryRefusal({')
  const refuse = src.indexOf('throw createError({ statusCode: 409, statusMessage: refusal })')
  const reserve = src.indexOf('reserveSupplierNetworkStock(')
  const checkout = src.indexOf('await store.checkout(')
  assert.ok(guard > 0 && refuse > guard, 'guard and refusal present')
  assert.ok(refuse < reserve, 'refused before any reservation')
  assert.ok(refuse < checkout, 'refused before WooCommerce creates the order')
  assert.match(src, /if \(!hasStratumSelection\) \{/)
  assert.match(src, /hasStratumSelection = true/)
})

test('DA-12 the selection is looked up once, and a courier choice is ordered only at the quote Stratum holds (#167, Row 167)', () => {
  const src = read('server/api/cart/checkout.post.ts')
  assert.equal((src.match(/fetchSelectedShippingCheckoutRate\(/g) ?? []).length, 1)
  assert.match(src, /if \(!isServerPriced\(sel\.rate\)\) \{\s+throw createError/)
  // Row 167: the only price put on an order is the one in Stratum's own answer for a rate it flagged `quoted`, never the browser's
  assert.doesNotMatch(src, /sel\.rate\.price|body\.rate|body\?\.rate/)
})

test('DA-13 the rates response type carries Stratum\'s flag', () => {
  const src = read('server/utils/stratum.ts')
  assert.match(src, /delivery_unavailable\?: boolean/)
})
