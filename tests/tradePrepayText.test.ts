// node --experimental-strip-types --test tests/tradePrepayText.test.ts   (Node 22+). The prepay wording of a trade order (#153).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepayCase, prepayHeading } from '../utils/tradePrepayText.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const withBank = { payment: { bank_details: 'FNB\nAcc 123' } }
const noBank = { payment: { bank_details: '' } }

test('TPT-01 online payment and bank details: both are offered', () => {
  assert.equal(prepayCase(withBank, true), 'online_and_eft')
  assert.equal(prepayHeading('online_and_eft'), 'Payment: pay online or by EFT.')
})

test('TPT-02 online payment and no bank details: online only, and nothing "shortly"', () => {
  assert.equal(prepayCase(noBank, true), 'online')
  assert.equal(prepayHeading('online'), 'Payment: pay online.')
})

test('TPT-03 no online payment, bank details filled in: EFT with the details (as before)', () => {
  assert.equal(prepayCase(withBank, false), 'eft')
  assert.equal(prepayHeading('eft'), 'Payment: prepayment (EFT).')
})

test('TPT-04 neither: the details are still to come (as before)', () => {
  assert.equal(prepayCase(noBank, false), 'details_pending')
  assert.equal(prepayHeading('details_pending'), 'Payment: prepayment (EFT).')
})

test('TPT-05 blank, whitespace-only, missing or odd bank details count as not filled in', () => {
  for (const bank of ['', '   ', '\n', null, undefined, 0, {}]) {
    assert.equal(prepayCase({ payment: { bank_details: bank } }, false), 'details_pending', String(bank))
  }
  assert.equal(prepayCase(null, false), 'details_pending')
  assert.equal(prepayCase({}, true), 'online')
})

test('TPT-06 the order page uses the four cases: the details only when filled, "shortly" only when neither, Pay now inside the box', () => {
  const page = read('pages/trade/order/[ref].vue')
  assert.match(page, /prepayCase\(o\.value, invoiceLink\.value\?\.payNow === true\)/)
  assert.match(page, /v-if="prepay === 'online_and_eft' \|\| prepay === 'eft'"/)
  assert.match(page, /v-else-if="prepay === 'details_pending'"/)
  assert.match(page, /We will send you our bank details shortly\./)
  assert.equal((page.match(/We will send you our bank details shortly\./g) ?? []).length, 1)
  assert.match(page, /v-if="invoiceLink && !prepayWaiting"/)
  assert.match(page, /data-pay-now="yes"[^>]*\n[^>]*>Pay now</)
})
