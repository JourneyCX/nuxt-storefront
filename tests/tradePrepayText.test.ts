// node --experimental-strip-types --test tests/tradePrepayText.test.ts   (Node 22+). The prepay wording of a trade order (#153).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepayCase, prepayHeading, checkoutPrepayCase, checkoutPrepayLine } from '../utils/tradePrepayText.ts'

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

test('TPT-C1 checkout: the four cases come from the cart view (payment.online + bank details)', () => {
  assert.equal(checkoutPrepayCase({ online: true, bank_details: 'FNB' }), 'online_and_eft')
  assert.equal(checkoutPrepayCase({ online: true, bank_details: ' ' }), 'online')
  assert.equal(checkoutPrepayCase({ online: false, bank_details: 'FNB' }), 'eft')
  assert.equal(checkoutPrepayCase({ online: false, bank_details: '' }), 'details_pending')
})

test('TPT-C2 checkout: only a real true counts as online, so an older Stratum without the flag keeps the EFT wording', () => {
  assert.equal(checkoutPrepayCase({ bank_details: 'FNB' }), 'eft')
  assert.equal(checkoutPrepayCase({ online: 'true', bank_details: '' }), 'details_pending')
  assert.equal(checkoutPrepayCase({ online: 1 }), 'details_pending')
  assert.equal(checkoutPrepayCase(null), 'details_pending')
  assert.equal(checkoutPrepayCase(undefined), 'details_pending')
})

test('TPT-C3 cart line: online is mentioned only when it is on offer; nothing says "shortly"', () => {
  assert.match(checkoutPrepayLine('online_and_eft'), /online or by EFT/)
  assert.match(checkoutPrepayLine('online'), /online\./)
  assert.doesNotMatch(checkoutPrepayLine('online'), /EFT/)
  assert.equal(checkoutPrepayLine('eft'), 'Payment: prepayment. Your order is held until we receive payment.')
  assert.equal(checkoutPrepayLine('details_pending'), checkoutPrepayLine('eft'))
  for (const c of ['online_and_eft', 'online', 'eft', 'details_pending'] as const) assert.doesNotMatch(checkoutPrepayLine(c), /shortly/)
})

test('TPT-C4 checkout page: four branches, bank details only where filled in, "after you order" only when none', () => {
  const page = read('pages/trade/checkout.vue')
  assert.match(page, /const prepay = computed\(\(\) => checkoutPrepayCase\(view\.value\?\.payment\)\)/)
  assert.match(page, /v-else-if="prepay === 'online_and_eft'"[\s\S]*?pay online or by EFT[\s\S]*?view\.payment\.bank_details/)
  const online = page.slice(page.indexOf("v-else-if=\"prepay === 'online'\""), page.indexOf('<template v-else>', page.indexOf("v-else-if=\"prepay === 'online'\"")))
  assert.ok(online.includes('pay online') && !online.includes('bank_details') && !online.includes('bank details'))
  assert.match(page, /v-if="prepay === 'eft'"[^>]*>\{\{ view\.payment\.bank_details \}\}/)
  assert.match(page, /We will send you our bank details after you order\./)
})

test('TPT-C5 cart page uses the same decision', () => {
  assert.match(read('pages/trade/cart.vue'), /\{\{ checkoutPrepayLine\(checkoutPrepayCase\(view\.payment\)\) \}\}/)
})
