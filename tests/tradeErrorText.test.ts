// node --experimental-strip-types --test tests/tradeErrorText.test.ts   (Node 22+)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tradeErrorText } from '../utils/tradeErrorText.ts'

const DOWN = 'We could not place your order. Nothing was ordered; please try again.'

test('TEX-01 Nitro error JSON (error: true) is never shown as "true"', () => {
  assert.equal(tradeErrorText(502, { error: true, statusCode: 502, statusMessage: 'Bad Gateway' }), DOWN)
  assert.equal(tradeErrorText(409, { error: true, statusMessage: 'Trade ordering is not open yet.' }), 'Trade ordering is not open yet.')
})
test('TEX-02 a server failure (5xx or no answer) always gets the plain words, even with a string error', () => {
  assert.equal(tradeErrorText(503, { success: false, error: 'Service unavailable.' }), DOWN)
  assert.equal(tradeErrorText(500, null), DOWN)
  assert.equal(tradeErrorText(0, undefined), DOWN)
})
test('TEX-03 a refusal in words from Stratum (422, 409, 403) is shown as written', () => {
  assert.equal(tradeErrorText(422, { success: false, error: 'Minimum order for Gold Watch is 6.' }), 'Minimum order for Gold Watch is 6.')
  assert.equal(tradeErrorText(403, { error: '  Your account is on hold.  ' }), 'Your account is on hold.')
})
test('TEX-04 nothing usable falls back to a generic sentence, never an empty banner', () => {
  assert.equal(tradeErrorText(400, {}), 'That did not work. Please try again.')
  assert.equal(tradeErrorText(400, 'oops'), 'That did not work. Please try again.')
  assert.equal(tradeErrorText(400, { error: '' , statusMessage: '' }), 'That did not work. Please try again.')
})
