// node --experimental-strip-types --test tests/shippingEta.test.ts   (Node 22+).
// The delivery estimate under a courier rate: the merchant's own wording wins, a hidden estimate shows nothing,
// and the four places that print it all use the one function.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { rateEtaLabel } from '../utils/shippingEta.ts'

test("the courier's days are shown when the merchant set nothing", () => {
  assert.equal(rateEtaLabel({ eta_days: 7 }), '7 days')
  assert.equal(rateEtaLabel({ eta_days: 1 }), '1 day')
})
test("the merchant's own text replaces the days", () => {
  assert.equal(rateEtaLabel({ eta_days: null, eta_text: ' Next working day ' }), 'Next working day')
  assert.equal(rateEtaLabel({ eta_days: 7, eta_text: '3 to 5 working days' }), '3 to 5 working days')
})
test('a hidden estimate (no days, no text) shows nothing', () => {
  assert.equal(rateEtaLabel({ eta_days: null, eta_text: null }), '')
  assert.equal(rateEtaLabel({ eta_days: 0 }), '')
  assert.equal(rateEtaLabel({ eta_text: '   ' }), '')
  assert.equal(rateEtaLabel(null), '')
})
test('options, summary, cart and checkout all print it through rateEtaLabel', () => {
  for (const f of ['components/storefront/ShippingOptions.vue', 'components/storefront/ShippingSummary.vue', 'pages/cart.vue', 'pages/checkout.vue']) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8')
    assert.ok(src.includes("import { rateEtaLabel } from '~/utils/shippingEta'"), f + ' imports it')
    assert.ok(src.includes('rateEtaLabel('), f + ' uses it')
    assert.ok(!/eta_days\s*\}\}\s*day/.test(src) && !/\$\{rate\.(value\.)?eta_days\} day/.test(src), f + ' no longer builds its own days text')
  }
})
