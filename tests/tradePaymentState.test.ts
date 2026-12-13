// node --experimental-strip-types --test tests/tradePaymentState.test.ts   (Node 22+). Decision Log Row 176: a paid trade order says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tradePayState, tradeAmountDue } from '../utils/tradePaymentState.ts'

const page = readFileSync(new URL('../pages/trade/order/[ref].vue', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('TPS-01 Stratum says paid: paid, whatever the status or payment method', () => {
  assert.equal(tradePayState({ status: 'placed', payment: { state: 'paid' } }), 'paid')
  assert.equal(tradePayState({ status: 'awaiting_payment', payment: { state: 'paid' } }), 'paid')
})

test('TPS-02 part payment and unpaid come through as sent', () => {
  assert.equal(tradePayState({ status: 'awaiting_payment', payment: { state: 'part' } }), 'part')
  assert.equal(tradePayState({ status: 'awaiting_payment', payment: { state: 'unpaid' } }), 'unpaid')
})

test('TPS-03 an older Stratum with no state: only a waiting order is unpaid, a ready one is paid', () => {
  assert.equal(tradePayState({ status: 'awaiting_payment', payment: {} }), 'unpaid')
  assert.equal(tradePayState({ status: 'held' }), 'unpaid')
  assert.equal(tradePayState({ status: 'placed', payment: {} }), 'paid')
  assert.equal(tradePayState(null), 'paid')
  assert.equal(tradePayState({ status: 'placed', payment: { state: 'nonsense' } }), 'paid')
})

test('TPS-04 amount due: a positive number only', () => {
  assert.equal(tradeAmountDue({ payment: { due: '60.00' } }), 60)
  assert.equal(tradeAmountDue({ payment: { due: '0.00' } }), 0)
  assert.equal(tradeAmountDue({ payment: { due: 'x' } }), 0)
  assert.equal(tradeAmountDue(null), 0)
})

test('TPS-05 the page: a paid order says so and shows no bank details or Pay now', () => {
  assert.match(page, /v-else-if="payState === 'paid'"/)
  assert.match(page, /Paid &mdash; thank you\.<\/strong> Your order is being prepared\./)
  // the bank details, the Pay now button and the proof-of-payment upload all sit in the template branch AFTER the paid branch
  const paidAt = page.indexOf(`v-else-if="payState === 'paid'"`)
  assert.ok(paidAt > 0)
  for (const marker of ['data-testid="order-bank-details"', 'data-pay-now="yes"', 'data-testid="order-pop"']) {
    assert.ok(page.indexOf(marker) > paidAt, `${marker} must come after the paid branch`)
  }
  assert.match(page, /payNow: false, label: 'View your invoice'/)
  assert.match(page, /payState\.value !== 'paid'/)
})

test('TPS-06 the page: a part payment shows the amount still due', () => {
  assert.match(page, /payState === 'part' && amountDue > 0/)
  assert.match(page, /is still due\./)
  assert.match(page, /\{\{ money\(amountDue\) \}\}/)
})
