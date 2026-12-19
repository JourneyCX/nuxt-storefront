// node --experimental-strip-types --test tests/shippingQuote.test.ts   (Node 22+). Courier prices come from Stratum's stored quote (Row 167).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decideSelectedRate, selectRefusalMessage, quoteIdMeta } from '../server/utils/shippingQuote.ts'

const courier = { provider: 'courier_guy', courier_name: 'The Courier Guy', service_name: 'Economy', price: 95 }

test('a confirmed courier rate is attached at the SERVER price', () => {
  const d = decideSelectedRate({ rate: courier })
  assert.equal(d.kind, 'external')
  if (d.kind === 'external') assert.equal(d.rate.price, 95)
})

test('flat rate, free delivery and collection (the store\'s own rates) are untouched', () => {
  assert.equal(decideSelectedRate({ rate: { provider: 'woocommerce_native', service_name: 'Flat rate', price: 60 } }).kind, 'native')
  assert.equal(decideSelectedRate({ rate: { provider: 'woocommerce_native', service_name: 'Collect from us', price: 0 } }).kind, 'native')
  assert.equal(decideSelectedRate({ rate: null }).kind, 'none')
  assert.equal(decideSelectedRate(null).kind, 'none')
})

test('a quote Stratum could not confirm (unknown or expired) refuses the order with Stratum\'s message', () => {
  const d = decideSelectedRate({ rate: null, error: 'The delivery price has expired and could not be refreshed. Please choose your delivery option again.', code: 'quote_expired' })
  assert.equal(d.kind, 'refuse')
  if (d.kind === 'refuse') assert.match(d.message, /expired/)
})

test('a price that moved since the shopper chose is not charged silently: the order is refused and the new price named', () => {
  const d = decideSelectedRate({ rate: null, error: 'The delivery price has changed.', code: 'price_changed', new_price: 99 })
  assert.equal(d.kind, 'refuse')
  if (d.kind === 'refuse') assert.match(d.message, /R99\.00/)
})

test('a courier rate with no usable price is refused, never charged', () => {
  assert.equal(decideSelectedRate({ rate: { ...courier, price: -5 } }).kind, 'refuse')
  assert.equal(decideSelectedRate({ rate: { ...courier, price: Number.NaN } }).kind, 'refuse')
})

test('a refused choice tells the shopper in plain words', () => {
  assert.equal(selectRefusalMessage({ data: { error: 'This delivery option is no longer on offer. Please choose your delivery option again.' } }), 'This delivery option is no longer on offer. Please choose your delivery option again.')
  assert.match(selectRefusalMessage(new Error('x')), /choose your delivery option again/)
})

test('the checkout route decides through decideSelectedRate and refuses BEFORE any order exists', () => {
  const src = readFileSync(new URL('../server/api/cart/checkout.post.ts', import.meta.url), 'utf8')
  assert.match(src, /decideSelectedRate\(sel\)/)
  const refuse = src.indexOf("decision.kind === 'refuse'")
  assert.ok(refuse > 0 && refuse < src.indexOf('store.checkout(body'), 'the refusal comes before the order is created')
  assert.doesNotMatch(src, /body\.rate|body\?\.rate|shipping_price|shipping_total|body\.shipping_rate/, 'the checkout never reads a price from the browser')
})

test('choosing a service refuses with Stratum\'s message and the cart page uses the server\'s rate', () => {
  const sel  = readFileSync(new URL('../server/api/cart/shipping-select.post.ts', import.meta.url), 'utf8')
  assert.match(sel, /selectRefusalMessage\(err\)/)
  const cart = readFileSync(new URL('../pages/cart.vue', import.meta.url), 'utf8')
  assert.match(cart, /saved\?\.rate/)
})

test('a courier rate counts as offerable only when Stratum flagged it quoted; the store\'s own rates always do', async () => {
  const { isServerPriced } = await import('../utils/deliveryPricing.ts')
  assert.equal(isServerPriced({ provider: 'woocommerce_native' }), true)
  assert.equal(isServerPriced({ provider: 'courier_guy' }), false)
  assert.equal(isServerPriced({ provider: 'courier_guy', quoted: false }), false)
  assert.equal(isServerPriced({ provider: 'courier_guy', quoted: true }), true)
  assert.equal(isServerPriced(null), false)
})

test('the checkout puts a courier price on the order only from the selection it read from Stratum', () => {
  const src = readFileSync(new URL('../server/api/cart/checkout.post.ts', import.meta.url), 'utf8')
  assert.match(src, /courierRate = decision\.rate/)
  assert.match(src, /attachOrderShippingLine\([^)]*courierRate\.price/)
  assert.doesNotMatch(src, /body\.rate|body\?\.rate|body\.shipping_price/)
})

test('the quote id from Stratum is written onto the order as meta, and only a real id is', () => {
  assert.deepEqual(quoteIdMeta({ quote_id: 812 }), [{ key: 'stratum_quote_id', value: '812' }])
  for (const bad of [null, undefined, 0, -3, 1.5, '12', NaN, {}, [], true]) assert.deepEqual(quoteIdMeta({ quote_id: bad }), [])
  assert.deepEqual(quoteIdMeta(null), [])
  assert.deepEqual(quoteIdMeta({}), [])
})

test('the checkout writes the quote id with the courier shipping line, taken from Stratum\'s answer only', () => {
  const src = readFileSync(new URL('../server/api/cart/checkout.post.ts', import.meta.url), 'utf8')
  assert.match(src, /quoteMeta = quoteIdMeta\(sel\)/)
  assert.match(src, /\.\.\.quoteMeta/)
  assert.ok(!/body\??\.quote/i.test(src), 'nothing about the quote is read from the browser')
})
