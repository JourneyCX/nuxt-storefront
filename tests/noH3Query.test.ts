// node --experimental-strip-types --test tests/noH3Query.test.ts   (Node 22+)
// h3's getQuery() throws ERR_INVALID_URL on this runtime (event.node.req.url is a path, not an absolute URL; see server/utils/http-compat.ts).
// It broke /api/collections (2026-09-26) and then the buyer's Invoices list and both statement routes (found 2026-12-01). Use getRawQuery().
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|vue)$/.test(e.name) ? [path.join(dir, e.name)] : []))
}
const callsGetQuery = (line: string) => /(^|[^A-Za-z_.])getQuery\s*\(/.test(line.replace(/\/\/.*$/, ''))

test('NHQ-01 no server route, page or util calls h3 getQuery() (getRawQuery is the working replacement)', () => {
  const offenders: string[] = []
  for (const dir of ['server', 'pages', 'utils', 'composables']) {
    if (!fs.existsSync(dir)) continue
    for (const f of walk(dir)) fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => { if (callsGetQuery(l)) offenders.push(`${f}:${i + 1}`) })
  }
  assert.deepEqual(offenders, [])
})
test('NHQ-02 control: the matcher flags a real call and ignores getRawQuery and comments', () => {
  assert.equal(callsGetQuery('  const q = getQuery(event)'), true)
  assert.equal(callsGetQuery('  const q = getRawQuery(event)'), false)
  assert.equal(callsGetQuery('// h3 getQuery(event) throws'), false)
  assert.equal(callsGetQuery('x = foo.getQuery(a)'), false)
})
test('NHQ-03 the three account routes that were failing use getRawQuery', () => {
  for (const f of ['server/api/trade/account/invoices.get.ts', 'server/api/trade/account/statement.get.ts', 'server/api/trade/account/statement.csv.get.ts']) {
    assert.match(fs.readFileSync(f, 'utf8'), /getRawQuery\(event\)/, f)
  }
})
