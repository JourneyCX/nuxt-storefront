// node --experimental-strip-types --test tests/tradeInvoiceLink.test.ts   (Node 22+). The invoice link with Pay now on a trade order (#137).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tradeInvoiceLink } from '../utils/tradeInvoiceLink.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const URL_OK = 'https://shop.example.com/founders/ps/invoice/77/abc123XYZ'

test('TIL-01 an unpaid order with a gateway shows Pay now, linking to the invoice', () => {
  const l = tradeInvoiceLink({ invoice_url: URL_OK, pay_now: true, status: 'awaiting_payment' })
  assert.deepEqual(l, { href: URL_OK, label: 'Pay now', payNow: true })
})

test('TIL-02 without a gateway (or already paid) it is a plain View your invoice link', () => {
  assert.deepEqual(tradeInvoiceLink({ invoice_url: URL_OK, pay_now: false, status: 'placed' }), { href: URL_OK, label: 'View your invoice', payNow: false })
  assert.equal(tradeInvoiceLink({ invoice_url: URL_OK, status: 'placed' })?.payNow, false)
})

test('TIL-03 only a plain https link is ever shown', () => {
  for (const bad of [undefined, null, '', 'javascript:alert(1)', 'http://shop.example.com/invoice/1/a', 'https://x.example/"onmouseover="x', 'https://x.example/a b', 'data:text/html,x', 42]) {
    assert.equal(tradeInvoiceLink({ invoice_url: bad as any, pay_now: true, status: 'placed' }), null, String(bad))
  }
})

test('TIL-04 a cancelled or expired order shows no link, and a missing order none either', () => {
  assert.equal(tradeInvoiceLink({ invoice_url: URL_OK, pay_now: true, status: 'cancelled' }), null)
  assert.equal(tradeInvoiceLink({ invoice_url: URL_OK, pay_now: true, status: 'expired' }), null)
  assert.equal(tradeInvoiceLink(null), null)
  assert.equal(tradeInvoiceLink(undefined), null)
})

test('TIL-05 pay_now must be exactly true (a string "false" is not a yes)', () => {
  assert.equal(tradeInvoiceLink({ invoice_url: URL_OK, pay_now: 'false' as any, status: 'placed' })?.payNow, false)
})

test('TIL-06 the order page uses it, and the order API passes the order through untouched', () => {
  const page = read('pages/trade/order/[ref].vue')
  assert.match(page, /tradeInvoiceLink\(o\.value\)/)
  assert.match(page, /data-testid="order-invoice-link"/)
  assert.match(page, /v-if="invoiceLink && !prepayWaiting"/)
  assert.match(read('server/api/trade/order/[ref].get.ts'), /return r\.data\.order/)
})
