// node --experimental-strip-types --test tests/tradeAccountRoutes.test.ts   (Node 22+)
//
// Why this file exists (1 Dec 2026): GET /api/trade/account/invoices, /statement and /statement.csv answered 500 (ERR_INVALID_URL) for every
// buyer since 25 Oct. They called h3's getQuery(), which runs `new URL(event.req.url)`; on this server the request URL is a bare path
// ("/api/..."), so it throws. server/utils/http-compat.ts has said so since July (getRawQuery()). Nothing ever called the routes with a
// request shaped like production, so no test noticed. Two guards:
//   TQ-01..02  no code under server/ may call h3's getQuery() / getValidatedQuery() again;
//   TQ-03..06  the real route files run against an event whose request URL is a bare path, as in production.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { register } from 'node:module'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(ts|mts|js|mjs|vue)$/.test(name)) out.push(p)
  }
  return out
}

/** The code part of each line: no // comment, nothing for a line inside a block comment. */
function codeOnly(src: string): string[] {
  let inBlock = false
  return src.split(/\r?\n/).map((line) => {
    let l = line
    if (inBlock) {
      const end = l.indexOf('*/')
      if (end === -1) return ''
      inBlock = false
      l = l.slice(end + 2)
    }
    l = l.replace(/\/\*.*?\*\//g, '')
    const open = l.indexOf('/*')
    if (open !== -1) { inBlock = true; l = l.slice(0, open) }
    return l.replace(/(^|[^:'"`])\/\/.*$/, '$1')
  })
}

const FORBIDDEN = /\b(getQuery|getValidatedQuery)\s*\(/

test('TQ-01 the guard sees a forbidden call (so it cannot pass by looking at nothing)', () => {
  const lines = codeOnly('const q = getQuery(event)\n// getQuery(event) in a comment is fine\nconst r = getRawQuery(event)\n/* getQuery(x)\n getQuery(y) */\nconst s = getValidatedQuery(event, v)')
  assert.equal(lines.filter(l => FORBIDDEN.test(l)).length, 2)
  assert.equal(lines.filter(l => /getRawQuery\(/.test(l)).length, 1)
})

test('TQ-02 nothing under server/ calls h3 getQuery() or getValidatedQuery(); use getRawQuery() from server/utils/http-compat.ts', () => {
  const files = sourceFiles(join(ROOT, 'server'))
  assert.ok(files.length > 20, `expected to scan the whole server/ folder, saw ${files.length} files`)
  const hits: string[] = []
  for (const f of files) {
    codeOnly(readFileSync(f, 'utf8')).forEach((line, i) => {
      if (FORBIDDEN.test(line)) hits.push(`${relative(ROOT, f).split('\\').join('/')}:${i + 1}`)
    })
  }
  assert.deepEqual(hits, [], 'h3 getQuery() throws ERR_INVALID_URL on this runtime (the request URL is a path). Use getRawQuery(event).')
})

// --- the real route files, run with `~/` resolved and the back-office call replaced by a recorder ---
const rootUrl = pathToFileURL(ROOT).href
const hooks = [
  `const ROOT = ${JSON.stringify(rootUrl)};`,
  'export async function resolve(specifier, context, next) {',
  "  if (specifier === '~/server/utils/tradeAccountApi') return { url: ROOT + 'tests/stubs/tradeAccountApi.stub.ts', shortCircuit: true };",
  "  if (specifier.startsWith('~/')) {",
  '    const p = specifier.slice(2);',
  "    return { url: ROOT + (/[.][a-z]+$/.test(p) ? p : p + '.ts'), shortCircuit: true };",
  '  }',
  '  return next(specifier, context);',
  '}',
].join('\n')
register('data:text/javascript,' + encodeURIComponent(hooks), import.meta.url)
;(globalThis as any).defineEventHandler = (fn: unknown) => fn

/** The request shape of production: a bare path, no `url` on the event, headers a plain object. */
function productionEvent(path: string) {
  const sent: Record<string, string> = {}
  return {
    node: { req: { url: path, headers: {} }, res: { setHeader: (k: string, v: string) => { sent[k.toLowerCase()] = v } } },
    req: { url: path },
    sent,
  }
}
const stub = await import(pathToFileURL(join(ROOT, 'tests/stubs/tradeAccountApi.stub.ts')).href)
const route = async (name: string) => (await import(pathToFileURL(join(ROOT, 'server/api/trade/account', name)).href)).default as (e: any) => Promise<any>

test('TQ-03 the failing shape is real: new URL() on a bare-path request URL throws ERR_INVALID_URL', () => {
  const e = productionEvent('/api/trade/account/invoices')
  assert.throws(() => new URL(e.req.url), (err: any) => err.code === 'ERR_INVALID_URL')
})

test('TQ-04 invoices route answers on a bare-path request URL and passes the filter on', async () => {
  stub.calls.length = 0
  const r = await (await route('invoices.get.ts'))(productionEvent('/api/trade/account/invoices?status=open&after=abc'))
  assert.equal(stub.calls.length, 1)
  assert.equal(stub.calls[0].action, 'account_invoices')
  assert.equal(stub.calls[0].body.status, 'open')
  assert.equal(r.status, 'open')
  stub.calls.length = 0
  await (await route('invoices.get.ts'))(productionEvent('/api/trade/account/invoices'))
  assert.equal(stub.calls[0].action, 'account_invoices', 'no query string at all must work too')
})

test('TQ-05 statement route answers on a bare-path request URL and passes the period on', async () => {
  stub.calls.length = 0
  const r = await (await route('statement.get.ts'))(productionEvent('/api/trade/account/statement?from=2026-11-01&to=2026-11-30'))
  assert.deepEqual([stub.calls[0].action, stub.calls[0].body.from, stub.calls[0].body.to], ['account_statement', '2026-11-01', '2026-11-30'])
  assert.equal(r.closing_minor, 0)
  assert.equal('success' in r, false)
  await (await route('statement.get.ts'))(productionEvent('/api/trade/account/statement'))
})

test('TQ-06 statement CSV route answers on a bare-path request URL and sends a CSV file', async () => {
  const e = productionEvent('/api/trade/account/statement.csv?from=2026-11-01&to=2026-11-30')
  const body = await (await route('statement.csv.get.ts'))(e)
  assert.equal(typeof body, 'string')
  assert.match(e.sent['content-type'], /^text\/csv/)
  assert.match(e.sent['content-disposition'], /statement-2026-11-01-to-2026-11-30[.]csv/)
})
