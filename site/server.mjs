// Runs the fetch handler in worker.mjs as a plain Node server on brach, with SQLite on disk.
// node site/server.mjs   (PORT, AIRECAP_DB)
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'

// worker.mjs imports story.html and demo.json the bundler way; teach Node the same trick.
registerHooks({
  load: (url, context, nextLoad) =>
    /\.(html|json)$/.test(url)
      ? { format: 'module', shortCircuit: true, source: `export default ${url.endsWith('.json') ? readFileSync(new URL(url), 'utf8') : JSON.stringify(readFileSync(new URL(url), 'utf8'))}` }
      : nextLoad(url, context),
})
const { default: worker } = await import('./worker.mjs')

const database = new DatabaseSync(process.env.AIRECAP_DB ?? new URL('./airecap.db', import.meta.url).pathname)
database.exec('PRAGMA journal_mode = WAL')
database.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))

// The slice of the D1 API that worker.mjs uses.
const statement = (sql, values = []) => {
  const prepared = database.prepare(sql)
  const bound = values.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : (value ?? null)))
  return {
    bind: (...next) => statement(sql, next),
    first: async () => prepared.get(...bound) ?? null,
    run: async () => prepared.run(...bound),
    all: async () => ({ results: prepared.all(...bound) }),
  }
}

// ponytail: in-memory fixed window, resets on restart; fine for one process.
const limiter = (most, windowMilliseconds) => {
  const hits = new Map()
  setInterval(() => hits.clear(), windowMilliseconds).unref()
  return { limit: async ({ key }) => ({ success: hits.set(key, (hits.get(key) ?? 0) + 1).get(key) <= most }) }
}
const env = {
  DB: { prepare: (sql) => statement(sql) },
  WRITE_LIMIT: limiter(40, 60_000),
  JOIN_LIMIT: limiter(5, 3_600_000),
  EVENT_LIMIT: limiter(120, 60_000),
  GLOBAL_LIMIT: limiter(30_000, 86_400_000),
}

const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/leaderboard': ['public/leaderboard.html', 'text/html; charset=utf-8'],
  '/import.mjs': ['public/import.mjs', 'text/javascript; charset=utf-8'],
  '/cli.tgz': ['cli.tgz', 'application/gzip'],
  '/stats.mjs': ['../stats.mjs', 'text/javascript; charset=utf-8'],
}

createServer(async (incoming, outgoing) => {
  try {
    // The origin ends up in the install script, share links and redirects, so it is never taken from the path:
    // "//evil.com/go" resolved against a base would become evil.com's origin. Concatenation keeps ours.
    const host = /^[a-z0-9.-]+(:\d+)?$/i.test(incoming.headers.host ?? '') ? incoming.headers.host : 'localhost'
    if (!incoming.url.startsWith('/')) return outgoing.writeHead(400).end('Bad request')
    const url = new URL(`${incoming.headers['cf-connecting-ip'] ? 'https' : 'http'}://${host}${incoming.url}`)
    const asset = incoming.method === 'GET' && STATIC[url.pathname]
    if (asset) {
      outgoing.writeHead(200, { 'content-type': asset[1], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'none'" })
      return outgoing.end(readFileSync(new URL(asset[0], import.meta.url)))
    }
    const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD'
    const response = await worker.fetch(
      new Request(url, { method: incoming.method, headers: incoming.headers, body: hasBody ? Readable.toWeb(incoming) : undefined, duplex: 'half' }),
      env,
    )
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error(error)
    if (!outgoing.headersSent) outgoing.writeHead(500)
    outgoing.end('Server error')
  }
}).listen(Number(process.env.PORT ?? 8630), '127.0.0.1', function () {
  console.log(`AI Wrapped on http://127.0.0.1:${this.address().port}`)
})
