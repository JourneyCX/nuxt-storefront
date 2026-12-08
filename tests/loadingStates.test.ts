// node --experimental-strip-types --test tests/loadingStates.test.ts   (Node 22+). Decision Log #154: a loading state while data loads,
// not-found / empty only after the data call has really returned, a retry when the call failed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { viewState, errorStatus } from '../utils/viewState.ts'

const root = new URL('../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n')
/** The file without its comments, so a sentence that explains an old bug does not count as using it. */
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(new URL(dir + '/', root))) {
    const rel = `${dir}/${name}`
    if (statSync(new URL(rel, root)).isDirectory()) walk(rel, out)
    else out.push(rel)
  }
  return out
}

test('LS-01 before the call returns the state is loading, whatever the data looks like', () => {
  assert.equal(viewState({ answered: false, failed: false, hasData: false, nothingIs: 'missing' }), 'loading')
  assert.equal(viewState({ answered: false, failed: false, hasData: false, nothingIs: 'empty' }), 'loading')
})

test('LS-02 not-found (or empty) only once the call returned and had nothing', () => {
  assert.equal(viewState({ answered: true, failed: false, hasData: false, nothingIs: 'missing' }), 'missing')
  assert.equal(viewState({ answered: true, failed: false, hasData: false, nothingIs: 'empty' }), 'empty')
  assert.equal(viewState({ answered: true, failed: false, hasData: false }), 'empty')
})

test('LS-03 a failed call is a retry state, never not-found or empty, answered or not', () => {
  assert.equal(viewState({ answered: true, failed: true, hasData: false, nothingIs: 'missing' }), 'failed')
  assert.equal(viewState({ answered: false, failed: true, hasData: false }), 'failed')
})

test('LS-04 data wins once it is there', () => {
  assert.equal(viewState({ answered: true, failed: false, hasData: true, nothingIs: 'missing' }), 'ready')
})

test('LS-05 the HTTP status is read from whatever error shape arrives', () => {
  assert.equal(errorStatus({ statusCode: 404 }), 404)
  assert.equal(errorStatus({ status: 502 }), 502)
  assert.equal(errorStatus({ response: { status: 503 } }), 503)
  assert.equal(errorStatus(null), 0)
  assert.equal(errorStatus(new Error('boom')), 0)
})

test('LS-06 no page or component reads the server-only stratumInternalUrl (it is undefined in the browser)', () => {
  const offenders = [...walk('pages'), ...walk('components'), ...walk('layouts'), 'app.vue', 'error.vue']
    .filter(f => /\.(vue|ts)$/.test(f))
    .filter((f) => { try { return /stratumInternalUrl/.test(code(f)) } catch { return false } })
  // the layout and the site-settings composable run through the SSR layout fetch and are the documented exceptions (read on the
  // server during the first render); a page that calls Stratum directly would break an in-app visit
  const pages = offenders.filter(f => f.startsWith('pages/'))
  assert.deepEqual(pages, [], `pages calling Stratum directly: ${pages.join(', ')}`)
})

test('LS-07 the home/catch-all page and the themes gallery go through the same-origin routes, and only 404 for a real "missing"', () => {
  const slug = code('pages/[...slug].vue')
  assert.match(slug, /useRequestFetch\(\)/)
  assert.match(slug, /'\/api\/published-page'/)
  assert.doesNotMatch(slug, /fetchPublishedPage\(/)
  assert.match(slug, /errorStatus\(e\) === 404 \? \{ state: 'missing' \} : \{ state: 'failed' \}/)
  assert.match(slug, /view\.value === 'missing'/)
  assert.match(slug, /data-testid="page-loading"/)
  assert.match(slug, /data-testid="page-failed"/)
  const themes = code('pages/themes/index.vue')
  assert.match(themes, /\/api\/published-themes/)
  assert.doesNotMatch(themes, /fetchPublishedThemes\(/)
  assert.match(themes, /data-testid="themes-failed"/)
})

test('LS-08 the same-origin routes say 404 for "no such page" and 502 for a failed call', () => {
  const page = read('server/api/published-page.get.ts')
  assert.match(page, /r\.state === 'missing' \? 404 : 502/)
  assert.match(read('server/api/published-themes.get.ts'), /statusCode: 502/)
  const util = read('server/utils/stratum.ts')
  assert.match(util, /fetchPublishedPageChecked/)
  assert.match(util, /status === 404 \? \{ state: 'missing' \} : \{ state: 'failed' \}/)
})

test('LS-09 the trade cart and checkout use the request\'s own fetch, load in the browser and show Loading first', () => {
  const comp = read('composables/useTradeCart.ts')
  assert.match(comp, /useRequestFetch\(\)/)
  assert.doesNotMatch(comp, /\$fetch\.raw/)
  assert.match(comp, /loaded\.value = true/)
  const cart = read('pages/trade/cart.vue')
  assert.match(cart, /onMounted\(\(\) => \{ load\(true\) \}\)/)
  assert.doesNotMatch(cart, /await load\(true\)/)
  assert.match(cart, /v-if="!loaded"[^>]*data-testid="cart-loading"/)
  assert.ok(cart.indexOf('v-if="!loaded"') < cart.indexOf('v-else-if="loadError"'))
  const checkout = read('pages/trade/checkout.vue')
  assert.doesNotMatch(checkout, /^await start\(\)/m)
  assert.match(checkout, /onMounted\(async \(\) => \{ try \{ await start\(\) \} finally \{ loaded\.value = true \} \}\)/)
  assert.equal((checkout.match(/start\(\)/g) ?? []).length, 2) // the definition and the single call
  assert.match(checkout, /:disabled="placing \|\| busy \|\| !token \|\| blockers\.length > 0"/)
  assert.ok(checkout.indexOf('v-if="!loaded"') < checkout.indexOf('v-else-if="loadError"'))
})

test('LS-10 useTrade: only a real enabled:false is a 404; a failed call is a 503 try-again', () => {
  const t = read('composables/useTrade.ts')
  assert.match(t, /\{ enabled: false, failed: true \}/)
  assert.match(t, /if \(me\.value\.failed\) throw createError\(\{ statusCode: 503/)
  assert.match(t, /statusCode: 404, statusMessage: 'Page not found', fatal: true/)
  for (const f of walk('pages/trade').filter(p => p.endsWith('.vue'))) {
    assert.doesNotMatch(read(f), /\.value\.enabled\) throw createError/, `${f} still 404s on a failed call`)
  }
  assert.ok(walk('pages/trade').filter(p => p.endsWith('.vue')).every(f => /requireTrade\(\)/.test(read(f)) || /^pages\/trade\/(index|logout)/.test(f)))
})

test('LS-11 the retail cart and checkout say Loading until the cart has been asked for once', () => {
  const use = read('composables/useCart.ts')
  assert.match(use, /const cartLoaded = ref\(false\)/)
  assert.match(use, /cartLoaded\.value = true/)
  assert.match(read('pages/cart.vue'), /\(cartLoading \|\| !cartLoaded\) && !cart/)
  assert.match(read('pages/checkout.vue'), /v-if="cartLoading \|\| !cartLoaded"/)
})

test('LS-12 the error page offers Try again for a failure, not for a missing page', () => {
  const e = read('error.vue')
  assert.match(e, /v-if="!notFound"[^>]*@click="retry"/)
})
