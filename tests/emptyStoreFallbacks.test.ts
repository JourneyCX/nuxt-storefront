// node --experimental-strip-types --test tests/emptyStoreFallbacks.test.ts   (Node 22+). What a brand-new store shows (Dana, 30 Dec 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { copyrightLine } from '../utils/footerCopyright.ts'
import { fallbackSlug } from '../utils/pageFallback.ts'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('footer: the merchant text wins, else "© year store name", never a made-up name', () => {
  assert.equal(copyrightLine('© 2024 Acme Ltd', 'Acme', 2026), '© 2024 Acme Ltd')
  assert.equal(copyrightLine('', 'Acme Trading', 2026), '© 2026 Acme Trading')
  assert.equal(copyrightLine(null, '  Acme Trading ', 2026), '© 2026 Acme Trading')
  assert.equal(copyrightLine(undefined, undefined, 2026), '© 2026')
  assert.equal(copyrightLine('   ', '', 2026), '© 2026')
  assert.ok(!copyrightLine('', '', 2026).includes('My Store'))
})

test('the footer component uses it and has no "My Store" default left', () => {
  const f = read('components/storefront/SiteFooter.vue')
  assert.ok(f.includes('copyrightLine('))
  assert.ok(!f.includes('My Store'))
})

test('/shop is served by the collection page, nothing else is redirected', () => {
  assert.equal(fallbackSlug('shop'), 'collection')
  for (const s of ['home', 'collection', 'shop/x', 'Shop', 'product', '']) assert.equal(fallbackSlug(s), null, s)
})

test('the page route tries its own page first, then the fallback', () => {
  const p = read('pages/[...slug].vue')
  const own = p.indexOf('const own = await one(slug.value)')
  const alt = p.indexOf('fallbackSlug(slug.value)')
  assert.ok(p.includes("own.state === 'missing' && alt"), 'only when the own page is missing, not when the call failed')
  assert.ok(own > 0 && alt > own)
})

test('ProductShowcase never shows invented products: no sample names or prices, an empty state instead', () => {
  const c = read('components/storefront/ProductShowcase.vue')
  for (const bad of ['Artisan Mug', 'Linen Tote', 'Bamboo Set', 'Glass Jar', 'Cotton Wrap', 'Ceramic Bowl', 'Woven Basket', 'Stone Vase', 'R 249', 'R 399']) {
    assert.ok(!c.includes(bad), bad)
  }
  assert.ok(!c.includes('ph('))
  assert.ok(c.includes('No products yet.'))
})
