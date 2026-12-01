// node --experimental-strip-types --test tests/accountAvailable.test.ts   (Node 22+). Whether "My account" is shown: hidden only when CI3 answers the tenant.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { accountAvailable } from '../utils/tradeAccount.ts'

test('AA-01 the CI3 answer (account: false) hides the area; the platform answer (no key) and an explicit true show it', () => {
  assert.equal(accountAvailable({ success: true, account: false }), false)
  assert.equal(accountAvailable({ success: true }), true)
  assert.equal(accountAvailable({ success: true, account: true }), true)
})

test('AA-02 a missing or odd answer never hides the area by accident', () => {
  for (const v of [null, undefined, 'x', 0, [], { account: 'false' }, { account: null }]) assert.equal(accountAvailable(v), true, String(JSON.stringify(v)))
})

test('AA-03 the header link, the menu state and the middleware all use the flag', () => {
  assert.match(readFileSync(new URL('../components/storefront/SiteHeader.vue', import.meta.url), 'utf8'), /trade\.signedIn && trade\.account !== false/)
  assert.match(readFileSync(new URL('../server/utils/tradeContext.ts', import.meta.url), 'utf8'), /state\.account = accountAvailable\(res\.data\)/)
  assert.match(readFileSync(new URL('../server/middleware/trade.ts', import.meta.url), 'utf8'), /!state\.account\) return redirect\('\/'\)/)
})
