// node --experimental-strip-types --test tests/shopperAccounts.test.ts   (Node 22+). Decision Log 165: shopper sign-up and sign-in are off at launch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shopperAccountRoute, SHOPPER_ACCOUNTS_ENABLED } from '../utils/shopperAccounts.ts'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('SA-01 shopper accounts are switched off', () => {
  assert.equal(SHOPPER_ACCOUNTS_ENABLED, false)
})

test('SA-02 the shopper pages go to the home page, with or without a query or trailing slash', () => {
  for (const p of ['/login', '/register', '/account', '/account/orders', '/login/', '/login?next=/cart', '/account/orders?page=2']) assert.equal(shopperAccountRoute(p), 'page', p)
})

test('SA-03 the shopper sign-in, sign-up, address and orders endpoints answer 404', () => {
  for (const p of ['/api/account/login', '/api/account/register', '/api/account/address', '/api/account/orders']) assert.equal(shopperAccountRoute(p), 'api', p)
})

test('SA-04 trade buyers, guest checkout, the shop and look-alike paths are never touched', () => {
  for (const p of ['/', '/trade/login', '/trade/account', '/trade/account/invoices', '/trade/forgot', '/trade/set-password', '/api/trade/login', '/checkout', '/cart', '/order-confirmation', '/accounts-payable', '/loginx', '/product/login', '/api/cart/checkout', '/api/account/logout', '/api/account/me', '']) assert.equal(shopperAccountRoute(p), null, p)
})

test('SA-05 the header icon is hidden by the flag, and the middleware enforces it on the server', () => {
  assert.match(read('../components/storefront/SiteHeader.vue'), /v-if="SHOPPER_ACCOUNTS_ENABLED"\s+:href="account \? '\/account' : '\/login'"/)
  const mw = read('../server/middleware/shopper-accounts.ts')
  assert.match(mw, /SHOPPER_ACCOUNTS_ENABLED/)
  assert.match(mw, /statusCode: 404/)
  assert.match(mw, /Location', '\/'/)
})
