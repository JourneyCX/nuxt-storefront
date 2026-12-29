// node --experimental-strip-types --test tests/tradeCollection.test.ts   (Node 22+).
// Trade collection (Decision Log #162): the buyer may collect instead of having the order delivered. Stratum decides everything
// (whether it is offered, the address, that there is no delivery fee); these pages only show the choice and send it back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('TCL-01 the cart call passes the choice on, and only "delivery" or "collect"', () => {
  const api = read('server/api/trade/cart.post.ts')
  assert.ok(api.includes("fulfilment: body.fulfilment === 'collect' || body.fulfilment === 'delivery' ? body.fulfilment : undefined"))
})

test('TCL-02 checkout shows the choice only when Stratum offers collection, with the address and no fee', () => {
  const page = read('pages/trade/checkout.vue')
  assert.ok(page.includes('v-if="view.collection"'))
  assert.ok(page.includes('How would you like to get your order?'))
  assert.ok(page.includes('Collect from us (no delivery fee)'))
  assert.ok(page.includes('Collect from:'))
  assert.ok(page.includes("action: 'details', fulfilment: choice"))
})

test('TCL-03 the cart no longer says delivery is arranged when the buyer collects, and the order page says collect', () => {
  assert.ok(read('pages/trade/cart.vue').includes('You will collect this order from us. No delivery fee.'))
  const order = read('pages/trade/order/[ref].vue')
  assert.ok(order.includes("o.fulfilment === 'collect'"))
  assert.ok(order.includes('This order is not delivered.'))
})

test('TCL-04 no price, fee or address is worked out in the browser', () => {
  const page = read('pages/trade/checkout.vue')
  assert.ok(!/fulfilment[^\n]*(fee|price)\s*[=*+-]/.test(page))
})
