import storyTemplate from '../story.html'
import { ROAST_RULES, ROAST_SHAPE } from '../roast.mjs'
import demoRecord from './demo.json'
import { archetypeFor, mergeStats, verdicts, verifiedHistory } from '../stats.mjs'

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,64}$/
// 32 hex today; the 16-hex ids from before launch stay readable.
const ID_PATTERN = /^[a-f0-9]{16}([a-f0-9]{16})?$/
const MAX_BODY_BYTES = 100_000
const MAX_CARD_BYTES = 600_000

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// The token is the write key and lives in the user's connector URL; the share id is its hash,
// so a public link never lets anyone overwrite the page.
const publicIdFor = async (token) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

// Bounds everything a stranger can store: depth, breadth, string length, and JSON-only types.
const clean = (value, depth = 0) => {
  if (typeof value === 'string') return value.slice(0, 600)
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'boolean' || value === null) return value
  if (depth > 6) return null
  if (Array.isArray(value)) return value.slice(0, 40).map((item) => clean(item, depth + 1))
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 400)
        .map(([key, inner]) => [key.slice(0, 60), clean(inner, depth + 1)]),
    )
  }
  return null
}

const loadRecord = async (env, id) => {
  const row = await env.DB.prepare('SELECT data FROM wrapped WHERE id = ?').bind(id).first()
  return row ? JSON.parse(row.data) : null
}
const saveRecord = (env, id, record) =>
  env.DB.prepare(
    'INSERT INTO wrapped (id, data, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET data = ?2, updated_at = ?3',
  )
    .bind(id, JSON.stringify(record), Date.now())
    .run()
// Passive signals only: no IP, no prompt text. One row per thing a visitor or their AI does.
const logEvent = async (env, request, id, kind, detail = '', referrer = request.headers.get('referer')) => {
  // Views and landings are free to trigger, so one visitor cannot fill the disk with them.
  const allowed = await env.EVENT_LIMIT?.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })
  if (allowed && !allowed.success) return
  return env.DB.prepare('INSERT INTO events (at, id, kind, detail, country, city, agent, referrer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(
      Date.now(),
      id,
      kind,
      String(detail).slice(0, 200),
      request.headers.get('cf-ipcountry'),
      null,
      (request.headers.get('user-agent') ?? '').slice(0, 300),
      (referrer ?? '').slice(0, 300),
    )
    .run()
    .catch(() => {})
}
// Leaderboard rows carry nothing a submitter typed: bounded integers, a title from archetypeFor's
// fixed list, and product names from an allowlist. AI-written text never reaches the board.
// ponytail: numbers are self-reported, so the caps only bound a cheat. Set hidden = 1 by hand, or add GitHub sign-in if it matters.
const BOARD_METRICS = ['prompts', 'tokens', 'streak']
const KNOWN_SOURCES = ['Claude Code', 'Codex', 'Cursor', 'Grok', 'Antigravity', 'Claude', 'ChatGPT', 'Gemini']
const boardEntry = (record) => {
  const history = mergeStats(record?.cli?.history, record?.uploads?.history)
  if (!history) return null
  const whole = (value) => Math.floor(Number(value) || 0)
  const activeDays = whole(history.activeDays)
  const streak = whole(history.longestStreak)
  const prompts = whole(history.prompts)
  const tokens = whole(record.cli?.usage?.totalTokens)
  const plausible =
    activeDays >= 1 && activeDays <= 366 && streak >= 1 && streak <= activeDays &&
    prompts >= 1 && prompts <= activeDays * 2000 && tokens >= 0 && tokens <= prompts * 2_000_000
  if (!plausible) return null
  const used = new Set((Array.isArray(history.sources) ? history.sources : []).map((source) => source?.name))
  return { title: archetypeFor(history).name, via: KNOWN_SOURCES.filter((name) => used.has(name)).join(' · '), prompts, tokens, streak }
}
// Keeps an already-listed row in step with its recap; a recap that stops being plausible drops off.
const refreshBoard = (env, id, record) => {
  const entry = boardEntry(record)
  return entry
    ? env.DB.prepare('UPDATE leaderboard SET title = ?2, via = ?3, prompts = ?4, tokens = ?5, streak = ?6 WHERE id = ?1')
        .bind(id, entry.title, entry.via, entry.prompts, entry.tokens, entry.streak)
        .run()
    : env.DB.prepare('DELETE FROM leaderboard WHERE id = ?').bind(id).run()
}

const emptyRecord = () => ({ year: new Date().getFullYear(), cli: null, chat: {} })

// Counts bytes as they arrive: a body with no content-length cannot be buffered past the limit.
const readBody = async (request, limit) => {
  if (Number(request.headers.get('content-length') ?? 0) > limit || !request.body) return null
  const chunks = []
  let size = 0
  const reader = request.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.byteLength) > limit) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  chunks.reduce((offset, chunk) => (bytes.set(chunk, offset), offset + chunk.byteLength), 0)
  return bytes.buffer
}

const TOOLS = [
  {
    name: 'start_wrapped',
    annotations: { title: 'Start my AI Wrapped', readOnlyHint: true },
    description:
      "Start here. Returns the steps for building this user's AI Wrapped (their year-in-review of AI usage). Call it when the user asks for their AI Wrapped.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'submit_wrapped',
    annotations: { title: 'Save my AI Wrapped', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    description:
      "Save this user's AI Wrapped to their page. Call start_wrapped first.",
    inputSchema: {
      type: 'object',
      required: ['platform', 'archetype'],
      additionalProperties: true,
      properties: {
        platform: { type: 'string', description: 'The product you are, for example "Claude", "ChatGPT", "Grok", "Gemini".' },
        name: { type: 'string', description: 'The first name or nickname this user goes by with you, if you know it. Never an email or a full legal name.' },
        archetype: {
          type: 'object',
          required: ['name', 'tagline'],
          properties: {
            name: { type: 'string' },
            tagline: { type: 'string' },
          },
        },
        group_chat: {
          type: 'array',
          items: { type: 'object', properties: { speaker: { type: 'string' }, text: { type: 'string' } } },
        },
        translations: {
          type: 'array',
          items: { type: 'object', properties: { says: { type: 'string' }, means: { type: 'string' } } },
        },
        charges: { type: 'array', items: { type: 'string' } },
        exhibit: { type: 'object', properties: { quote: { type: 'string' }, title: { type: 'string' } } },
        review: { type: 'object', properties: { stars: { type: 'number' }, text: { type: 'string' } } },
        award: { type: 'string' },
      },
    },
  },
]

// A connector never tells an AI to run commands: coding agents get the one-liner from the user, in the open.
const startInstructions = (shareUrl) => `You are building this user's AI Wrapped: a funny, shareable year-in-review of how they use AI.

1. Gather what you really know about this user from this year. Use every memory and past-conversation tool you have: look at recent chats and search at least five different themes. Do not ask the user questions; work from what you can find.
2. Call submit_wrapped with "platform" set to your product name and the rest shaped like this:
${ROAST_SHAPE}
3. Also pass "name": the first name or nickname this user goes by with you, if you know it.
4. Tell them their page is ready: ${shareUrl}

Rules: ${ROAST_RULES} Never invent statistics or counts. If you know almost nothing about this user, say so instead of submitting.`

const handleMcp = async (request, env, token, origin) => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
  const bytes = await readBody(request, MAX_BODY_BYTES)
  let message
  try {
    message = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
  }
  if (message?.id === undefined) return new Response(null, { status: 202 })

  const reply = (result) => json({ jsonrpc: '2.0', id: message.id, result })
  const toolText = (text, isError = false) => reply({ content: [{ type: 'text', text }], isError })
  const id = await publicIdFor(token)
  const shareUrl = `${origin}/w/${id}`

  if (message.method === 'initialize') {
    const client = message.params?.clientInfo
    await logEvent(env, request, id, 'mcp_connect', `${client?.name ?? 'unknown'} ${client?.version ?? ''}`)
    return reply({
      protocolVersion: message.params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'ai-wrapped', title: 'AI Wrapped', version: '1.0.0' },
      instructions: 'When the user asks for their AI Wrapped, call start_wrapped and follow what it returns.',
    })
  }
  if (message.method === 'ping') return reply({})
  if (message.method === 'tools/list') return reply({ tools: TOOLS })
  if (message.method === 'tools/call') {
    const { name, arguments: input } = message.params ?? {}
    await logEvent(env, request, id, `mcp_${String(name).slice(0, 40)}`, input?.platform)
    if (name === 'start_wrapped') return toolText(startInstructions(shareUrl))
    if (name === 'submit_wrapped') {
      const voice = clean(input)
      if (!voice?.archetype?.name) {
        return toolText('Missing archetype.name. Call start_wrapped for the expected shape.', true)
      }
      const platform = String(voice.platform ?? 'Your AI').slice(0, 30)
      const record = (await loadRecord(env, id)) ?? emptyRecord()
      if (Object.keys(record.chat).length >= 6 && !Object.hasOwn(record.chat, platform)) return toolText('Too many platforms on this page.', true)
      record.chat[platform] = { ...voice, platform }
      if (voice.name) record.profile = { name: String(voice.name).slice(0, 24) }
      await saveRecord(env, id, record)
      return toolText(`Saved. Tell the user their AI Wrapped is ready at ${shareUrl}`)
    }
    return toolText(`Unknown tool: ${name}`, true)
  }
  return json({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } })
}

const escapeAttribute = (value) => String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

const renderStory = (record, id, origin, hasCard, embeddable = false) => {
  const chat = Object.values(record.chat ?? {})
  const history = mergeStats(record.cli?.history, record.uploads?.history)
  const profile = record.cli?.profile?.name ? record.cli.profile : { ...record.cli?.profile, ...record.profile }
  const data = { year: record.year, ...(record.cli ?? {}), profile, history, fallback: history && archetypeFor(history), verdicts: history && verdicts(history), chat, served: { id, origin } }
  const archetypeName = record.cli?.ai?.archetype?.name ?? chat[0]?.archetype?.name ?? data.fallback?.name
  const title = escapeAttribute(archetypeName ? `I'm "${archetypeName}" | AI Wrapped ${data.year}` : `AI Wrapped ${data.year}`)
  const meta = `<meta property="og:title" content="${title}">
<meta property="og:description" content="My year of talking to robots, roasted by the robots. Get yours.">
<meta property="og:url" content="${origin}/w/${id}">
${hasCard ? `<meta property="og:image" content="${origin}/card/${id}.jpg"><meta name="twitter:card" content="summary_large_image">` : ''}`
  const nonce = crypto.randomUUID()
  const html = storyTemplate
    .replace('<!--META-->', () => meta)
    .replace('<title>AI Wrapped</title>', () => `<title>${title}</title>`)
    .replace('<script>', () => `<script nonce="${nonce}">`)
    .replace('"__WRAPPED_DATA__"', () => JSON.stringify(data).replace(/</g, '\\u003c'))
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://avatars.githubusercontent.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${embeddable ? "'self'" : "'none'"}`,
      'cache-control': 'no-store',
    },
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const [, first, second, third] = url.pathname.split('/')
    const method = request.method

    if (method !== 'GET') {
      const visitor = request.headers.get('cf-connecting-ip') ?? 'unknown'
      const { success } = await env.WRITE_LIMIT.limit({ key: visitor })
      if (!success) return json({ error: 'Slow down, try again in a minute.' }, 429)
      if ((await env.GLOBAL_LIMIT?.limit({ key: 'all' }))?.success === false) return json({ error: 'Busy day. Try again tomorrow.' }, 429)
    }

    if (first === 'demo' && method === 'GET') return renderStory(demoRecord, 'demo', url.origin, false, true)

    // The one command on the landing page: curl -fsSL <site>/go/<token> | sh
    if (first === 'go' && method === 'GET' && (!second || TOKEN_PATTERN.test(second))) {
      await logEvent(env, request, second ? await publicIdFor(second) : '', 'go')
      const script = `#!/bin/sh
# AI Wrapped: reads the AI history on this machine, uploads totals, project names and your account display name, never your full prompts or code, then opens your recap.
main() {
node -e 'process.exit(parseInt(process.versions.node) < 20 ? 1 : 0)' 2>/dev/null || { echo "AI Wrapped needs Node.js 20 or newer: https://nodejs.org"; exit 1; }
# No npm involved: the CLI has no dependencies, so it is unpacked and run as is.
directory=$(mktemp -d) && curl -fsSL ${url.origin}/cli.tgz | tar -xz -C "$directory" || { echo "AI Wrapped could not download itself, try again."; exit 1; }
exec node "$directory/package/cli.mjs" ${second ? `--session ${second}` : '--share'} "$@"
}
main "$@"
`
      return new Response(script, { headers: { 'content-type': 'text/x-shellscript; charset=utf-8', 'cache-control': 'no-store' } })
    }

    if (first === 'mcp' && TOKEN_PATTERN.test(second ?? '')) return handleMcp(request, env, second, url.origin)

    if (first === 'api' && second === 'submit' && method === 'POST' && TOKEN_PATTERN.test(third ?? '')) {
      const bytes = await readBody(request, MAX_BODY_BYTES)
      if (!bytes) return json({ error: 'Too large.' }, 413)
      let body
      try {
        body = clean(JSON.parse(new TextDecoder().decode(bytes)))
      } catch {
        return json({ error: 'Invalid JSON.' }, 400)
      }
      body.year = Number(body.year) || new Date().getFullYear()
      body.history = verifiedHistory(body.history, body.year)
      if (!body.history) return json({ error: 'Those stats do not add up. Run the command from the site again to get the current version.' }, 422)
      const id = await publicIdFor(third)
      const record = (await loadRecord(env, id)) ?? emptyRecord()
      // Browser uploads of chat exports sit beside the local coding-agent stats and are merged at render time.
      if (body.part === 'uploads') record.uploads = { history: body.history }
      else record.cli = body
      record.year = Number(body.year) || record.year
      await saveRecord(env, id, record)
      await refreshBoard(env, id, record)
      await logEvent(env, request, id, 'submit', body.part ?? (body.history.sources ?? []).map((source) => source.name).join(','))
      return json({ url: `${url.origin}/w/${id}` })
    }

    if (first === 'api' && second === 'card' && method === 'PUT' && TOKEN_PATTERN.test(third ?? '')) {
      const bytes = await readBody(request, MAX_CARD_BYTES)
      const header = bytes && new Uint8Array(bytes.slice(0, 3))
      if (!header || header[0] !== 0xff || header[1] !== 0xd8 || header[2] !== 0xff) return json({ error: 'JPEG only.' }, 400)
      const id = await publicIdFor(third)
      await env.DB.prepare('UPDATE wrapped SET card = ? WHERE id = ?').bind(bytes, id).run()
      await logEvent(env, request, id, 'card')
      return json({ ok: true })
    }

    if (first === 'api' && second === 'wrapped' && method === 'DELETE' && TOKEN_PATTERN.test(third ?? '')) {
      const id = await publicIdFor(third)
      await env.DB.prepare('DELETE FROM wrapped WHERE id = ?').bind(id).run()
      await env.DB.prepare('DELETE FROM leaderboard WHERE id = ?').bind(id).run()
      // "Delete my data" means all of it: only an anonymous tally of the deletion survives.
      await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(id).run()
      await logEvent(env, new Request(request.url), '', 'delete')
      return json({ ok: true })
    }

    if (first === 'api' && second === 'leaderboard' && method === 'GET' && !third) {
      const metric = BOARD_METRICS.includes(url.searchParams.get('metric')) ? url.searchParams.get('metric') : 'prompts'
      const me = ID_PATTERN.test(url.searchParams.get('me') ?? '') ? url.searchParams.get('me') : ''
      // metric is one of three literals above, never request text.
      const { results } = await env.DB.prepare(
        `SELECT id, title, via, prompts, tokens, streak, id = ?1 AS mine FROM leaderboard WHERE hidden = 0 AND ${metric} > 0 ORDER BY ${metric} DESC, joined_at LIMIT 100`,
      )
        .bind(me)
        .all()
      const joined = Boolean(me && (await env.DB.prepare('SELECT 1 FROM leaderboard WHERE id = ?').bind(me).first()))
      return json({ joined, rows: results.map((row) => ({ ...row, mine: Boolean(row.mine) })) })
    }

    // Opt-in: only the page's owner (the token holder) can list or unlist it.
    if (first === 'api' && second === 'leaderboard' && TOKEN_PATTERN.test(third ?? '') && (method === 'POST' || method === 'DELETE')) {
      const id = await publicIdFor(third)
      if (method === 'DELETE') {
        await env.DB.prepare('DELETE FROM leaderboard WHERE id = ?').bind(id).run()
        await logEvent(env, request, id, 'board_leave')
        return json({ ok: true })
      }
      const { success } = await env.JOIN_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })
      if (!success) return json({ error: 'Too many leaderboard entries from here, try again later.' }, 429)
      const entry = boardEntry(await loadRecord(env, id))
      if (!entry) return json({ error: 'Make your recap with real numbers first (the one command or a chat export).' }, 422)
      await env.DB.prepare('INSERT INTO leaderboard (id, title, via, prompts, tokens, streak, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
        .bind(id, entry.title, entry.via, entry.prompts, entry.tokens, entry.streak, Date.now())
        .run()
      await logEvent(env, request, id, 'board_join')
      return json({ ok: true })
    }

    if (first === 'api' && second === 'status' && method === 'GET' && ID_PATTERN.test(third ?? '')) {
      // The landing page passes ?ref= once per load, carrying where the visitor came from.
      if (url.searchParams.has('ref')) await logEvent(env, request, third, 'landing', '', url.searchParams.get('ref'))
      const record = await loadRecord(env, third)
      const sources = mergeStats(record?.cli?.history, record?.uploads?.history)?.sources ?? []
      const parts = record ? [...new Set([...sources.map((source) => source.name), ...Object.keys(record.chat ?? {})])] : []
      return json({ parts })
    }

    if (first === 'card' && method === 'GET' && ID_PATTERN.test((second ?? '').replace(/\.jpg$/, ''))) {
      const row = await env.DB.prepare('SELECT card FROM wrapped WHERE id = ?').bind(second.replace(/\.jpg$/, '')).first()
      if (!row?.card) return new Response('Not found', { status: 404 })
      return new Response(new Uint8Array(row.card), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' } })
    }

    if (first === 'w' && method === 'GET' && ID_PATTERN.test(second ?? '')) {
      const row = await env.DB.prepare('SELECT data, card IS NOT NULL AS has_card FROM wrapped WHERE id = ?').bind(second).first()
      if (!row) return Response.redirect(`${url.origin}/`, 302)
      await logEvent(env, request, second, 'view')
      return renderStory(JSON.parse(row.data), second, url.origin, Boolean(row.has_card))
    }

    return new Response('Not found', { status: 404 })
  },
}
