// node --experimental-strip-types --test tests/paymentAvailability.test.ts   (Node 22+).
// Decision Log Row 174 safety net: a store with no payment method on. The checkout page shows one clear sentence and
// disables Place Order (no Cash on delivery fallback); WooCommerce's refusal text reaches the shopper in full.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PAYMENT_UNAVAILABLE_MESSAGE,
  ORDER_FAILED_MESSAGE,
  usablePaymentMethods,
  noPaymentMethod,
  paymentChoiceValid,
  headerSafeStatusMessage,
  checkoutErrorText,
} from '../utils/paymentAvailability.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const KNOWN = ['cod', 'payfast']
const WC_REFUSAL = 'Cash on delivery is not available for this order—please choose a different payment method'

test('PA-01 the shopper sentence, word for word', () => {
  assert.equal(PAYMENT_UNAVAILABLE_MESSAGE, "This store isn't taking online payments yet. Please contact us.")
})

test('PA-02 a store that reports no payment method has none: nothing is added', () => {
  assert.deepEqual(usablePaymentMethods([], KNOWN), [])
  assert.deepEqual(usablePaymentMethods(undefined, KNOWN), [])
  assert.deepEqual(usablePaymentMethods(null, KNOWN), [])
  assert.deepEqual(usablePaymentMethods('cod', KNOWN), [])
})

test('PA-03 the store\'s methods are kept in its order, without repeats', () => {
  assert.deepEqual(usablePaymentMethods(['payfast', 'cod'], KNOWN), ['payfast', 'cod'])
  assert.deepEqual(usablePaymentMethods(['cod', 'cod'], KNOWN), ['cod'])
  assert.deepEqual(usablePaymentMethods(['cod'], KNOWN), ['cod'])
})

test('PA-04 a method the page has no copy for is not shown (a store with only bank transfer on has none)', () => {
  assert.deepEqual(usablePaymentMethods(['bacs', 'cheque'], KNOWN), [])
  assert.deepEqual(usablePaymentMethods(['bacs', 'payfast'], KNOWN), ['payfast'])
  assert.deepEqual(usablePaymentMethods([1, null, {}, 'cod'], KNOWN), ['cod'])
})

test('PA-05 the sentence shows only for a loaded cart with items and nothing to pay with', () => {
  assert.equal(noPaymentMethod(true, []), true)
  assert.equal(noPaymentMethod(true, ['cod']), false)
  assert.equal(noPaymentMethod(false, []), false, 'never while the cart is still loading or empty')
})

test('PA-06 Place Order needs a selected method the store offers', () => {
  assert.equal(paymentChoiceValid('', []), false)
  assert.equal(paymentChoiceValid('cod', []), false, 'a leftover selection is not enough')
  assert.equal(paymentChoiceValid('cod', ['payfast']), false)
  assert.equal(paymentChoiceValid('payfast', ['cod', 'payfast']), true)
})

test('PA-07 WooCommerce\'s text goes in the body in full; the status line gets a header-safe copy with the words apart', () => {
  const safe = headerSafeStatusMessage(WC_REFUSAL)
  assert.equal(safe, 'Cash on delivery is not available for this order - please choose a different payment method')
  assert.ok(!/[\u2013\u2014]/.test(safe))
  assert.ok(!safe.includes('orderplease'))
  assert.equal(headerSafeStatusMessage('Province is required'), 'Province is required')
  assert.equal(headerSafeStatusMessage('Price 😀 changed – refresh'), 'Price changed - refresh')
  assert.equal(headerSafeStatusMessage('Café — open'), 'Café - open', 'Latin-1 letters stay')
})

test('PA-08 the order error shows the body message in full', () => {
  assert.equal(checkoutErrorText({ data: { message: WC_REFUSAL, statusMessage: 'Cash on delivery is not available for this orderplease choose a different payment method' } }), WC_REFUSAL)
})

test('PA-09 the error falls back in order: status text, error message, then a plain sentence', () => {
  assert.equal(checkoutErrorText({ data: { statusMessage: 'Province is required' } }), 'Province is required')
  assert.equal(checkoutErrorText({ statusMessage: 'Please choose a delivery option in your cart before placing your order.' }), 'Please choose a delivery option in your cart before placing your order.')
  assert.equal(checkoutErrorText({ message: 'fetch failed' }), 'fetch failed')
  assert.equal(checkoutErrorText({ data: { message: '   ' } }), ORDER_FAILED_MESSAGE)
  assert.equal(checkoutErrorText(null), ORDER_FAILED_MESSAGE)
  assert.equal(checkoutErrorText(undefined), ORDER_FAILED_MESSAGE)
  assert.equal(checkoutErrorText('boom'), ORDER_FAILED_MESSAGE)
})

// ---- wiring --------------------------------------------------------------------------------------------------------
const page = read('pages/checkout.vue')
const route = read('server/api/cart/checkout.post.ts')

test('PA-10 the page has no Cash on delivery fallback and no default selection', () => {
  assert.ok(!page.includes("['cod']"), 'no ["cod"] fallback')
  assert.ok(!page.includes("?? 'cod'"), 'no ?? "cod" fallback')
  assert.ok(page.includes("const selectedPaymentMethod = ref('')"))
  assert.ok(page.includes("selectedPaymentMethod.value = methods[0] ?? ''"))
})

test('PA-11 the page builds its list from the store\'s reported methods only', () => {
  assert.ok(page.includes('usablePaymentMethods(cart.value?.payment_methods, Object.keys(paymentMethodMeta))'))
})

test('PA-12 the sentence is shown and Place Order is disabled while there is none', () => {
  assert.ok(page.includes('v-if="noPayment"') && page.includes('{{ PAYMENT_UNAVAILABLE_MESSAGE }}'))
  assert.ok(/:disabled="!canSubmit \|\| noPayment \|\|/.test(page), 'the button is disabled')
  assert.ok(/paymentChoiceValid\(selectedPaymentMethod\.value, availablePaymentMethods\.value\)/.test(page), 'canSubmit needs a valid choice')
})

test('PA-13 placing an order reads the error through the shared function', () => {
  assert.ok(page.includes('error.value = checkoutErrorText(err)'))
  assert.ok(!/e\?\.data\?\.statusMessage \?\? e\?\.statusMessage/.test(page), 'the old statusMessage-first chain is gone')
})

test('PA-14 the checkout route returns WooCommerce\'s message in the body and a header-safe status text', () => {
  assert.ok(route.includes("import { headerSafeStatusMessage } from '~/utils/paymentAvailability'"))
  assert.ok(route.includes('statusMessage: headerSafeStatusMessage(message), message })'))
})

test('PA-15 the trade checkout is untouched', () => {
  assert.ok(!read('pages/trade/checkout.vue').includes('paymentAvailability'))
})
