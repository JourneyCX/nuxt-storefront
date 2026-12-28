// node --experimental-strip-types --test tests/tradeLanding.test.ts   (Node 22+). Where a trade buyer lands after signing in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideLanding, safeNext, TRADE_ACCOUNT_PATH } from '../utils/tradeLanding.ts'

test('a store with a home page: the buyer lands on it', () => {
  assert.equal(decideLanding(undefined, true), '/')
  assert.equal(decideLanding('', true), '/')
  assert.equal(decideLanding('/', true), '/')
})

test('a store with no home page: the trade account, never a 404', () => {
  assert.equal(TRADE_ACCOUNT_PATH, '/trade/account')
  for (const n of [undefined, '', '/', null]) assert.equal(decideLanding(n, false), '/trade/account', String(n))
})

test('a page the buyer was sent from wins either way', () => {
  assert.equal(decideLanding('/product/blue-mug', true), '/product/blue-mug')
  assert.equal(decideLanding('/product/blue-mug', false), '/product/blue-mug')
  assert.equal(decideLanding('/trade/cart', false), '/trade/cart')
})

test('an unsafe "next" is ignored: other sites, protocol-relative, scripts, odd characters', () => {
  for (const bad of ['https://evil.example/', '//evil.example', 'javascript:alert(1)', '/a b', '/x<script>', { a: 1 }]) {
    assert.equal(safeNext(bad), '', JSON.stringify(bad))
    assert.equal(decideLanding(bad, false), '/trade/account', JSON.stringify(bad))
    assert.equal(decideLanding(bad, true), '/', JSON.stringify(bad))
  }
})

test('safeNext keeps a real path with a query', () => {
  assert.equal(safeNext('/shop?sort=price&page=2'), '/shop?sort=price&page=2')
})
