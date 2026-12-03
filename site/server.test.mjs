// node site/server.test.mjs: boots the real server on a scratch database and walks the whole connect flow.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const databasePath = join(mkdtempSync(join(tmpdir(), 'airecap-')), 'test.db')
process.env.AIRECAP_DB = databasePath
process.env.PORT = '18630'
await import('./server.mjs')
const site = 'http://127.0.0.1:18630'
const token = 'test_token_abcdefghijklmnopqrstuv'
const id = createHash('sha256').update(token).digest('hex').slice(0, 16)
const mcp = async (method, params) =>
  (await (await fetch(`${site}/mcp/${token}`, { method: 'POST', headers: { 'user-agent': 'test-agent' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result

assert.match(await (await fetch(site)).text(), /AI Recap/)
assert.equal((await fetch(`${site}/stats.mjs`)).status, 200)
assert.match(await (await fetch(`${site}/leaderboard`)).text(), /Leaderboard/)
assert.deepEqual((await (await fetch(`${site}/api/status/${id}?ref=https%3A%2F%2Fx.com%2F`)).json()).parts, [])
assert.match(await (await fetch(`${site}/go/${token}`)).text(), new RegExp(`--session ${token}`))

assert.equal((await mcp('initialize', { clientInfo: { name: 'claude-ai', version: '1' } })).serverInfo.name, 'ai-recap')
assert.equal((await mcp('tools/list')).tools.length, 2)
assert.match((await mcp('tools/call', { name: 'start_wrapped', arguments: {} })).content[0].text, new RegExp(`/w/${id}`))
// Either roast shape must save: only the archetype is required.
const saved = await mcp('tools/call', { name: 'submit_wrapped', arguments: { platform: 'Claude', archetype: { name: 'The Tester', tagline: 'x' }, charges: ['a'] } })
assert.equal(saved.isError, false)

const upload = await fetch(`${site}/api/submit/${token}`, { method: 'POST', body: JSON.stringify({ year: 2026, history: { prompts: 5, sources: [{ name: 'Claude Code', count: 5 }] } }) })
assert.equal((await upload.json()).url, `${site}/w/${id}`)
assert.equal((await fetch(`${site}/api/card/${token}`, { method: 'PUT', body: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]) })).status, 200)
assert.equal((await (await fetch(`${site}/card/${id}.jpg`)).arrayBuffer()).byteLength, 5)
assert.match(await (await fetch(`${site}/w/${id}`)).text(), /The Tester/)
assert.deepEqual((await (await fetch(`${site}/api/status/${id}`)).json()).parts.sort(), ['Claude', 'Claude Code'])

const database = new DatabaseSync(databasePath)
const events = database.prepare('SELECT kind, detail, agent, referrer FROM events WHERE id = ? ORDER BY rowid').all(id)
assert.deepEqual(events.map((event) => event.kind), ['landing', 'go', 'mcp_connect', 'mcp_start_wrapped', 'mcp_submit_wrapped', 'submit', 'card', 'view'])
assert.equal(events[0].referrer, 'https://x.com/')
assert.equal(events[2].detail, 'claude-ai 1')
assert.equal(events[2].agent, 'test-agent')
assert.equal(events[5].detail, 'Claude Code')

await fetch(`${site}/api/wrapped/${token}`, { method: 'DELETE' })
assert.equal(database.prepare('SELECT count(*) AS total FROM wrapped').get().total, 0)
assert.deepEqual(database.prepare('SELECT id, kind FROM events').all().map((event) => ({ ...event })), [{ id: '', kind: 'delete' }])
console.log('server ok')
process.exit(0)
