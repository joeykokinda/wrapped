import assert from 'node:assert'
import { crc32, deflateRawSync } from 'node:zlib'
import { parseExport } from './public/import.mjs'

const WIDE = 0xffffffff

// Minimal zip writer for fixtures. zip64: true forces zip64 extra fields and end records.
const makeZip = (files, { compress = true, zip64 = false } = {}) => {
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name)
    const raw = Buffer.from(content)
    const data = compress ? deflateRawSync(raw) : raw
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(zip64 ? 45 : 20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(compress ? 8 : 0, 8)
    local.writeUInt32LE(crc32(raw), 14)
    local.writeUInt32LE(zip64 ? WIDE : data.length, 18)
    local.writeUInt32LE(zip64 ? WIDE : raw.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const localExtra = Buffer.alloc(zip64 ? 20 : 0)
    if (zip64) {
      localExtra.writeUInt16LE(1, 0)
      localExtra.writeUInt16LE(16, 2)
      localExtra.writeBigUInt64LE(BigInt(raw.length), 4)
      localExtra.writeBigUInt64LE(BigInt(data.length), 12)
    }
    local.writeUInt16LE(localExtra.length, 28)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(45, 4)
    central.writeUInt16LE(zip64 ? 45 : 20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(compress ? 8 : 0, 10)
    central.writeUInt32LE(crc32(raw), 16)
    central.writeUInt32LE(zip64 ? WIDE : data.length, 20)
    central.writeUInt32LE(zip64 ? WIDE : raw.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(zip64 ? WIDE : offset, 42)
    const centralExtra = Buffer.alloc(zip64 ? 28 : 0)
    if (zip64) {
      centralExtra.writeUInt16LE(1, 0)
      centralExtra.writeUInt16LE(24, 2)
      centralExtra.writeBigUInt64LE(BigInt(raw.length), 4)
      centralExtra.writeBigUInt64LE(BigInt(data.length), 12)
      centralExtra.writeBigUInt64LE(BigInt(offset), 20)
    }
    central.writeUInt16LE(centralExtra.length, 30)

    localParts.push(local, nameBytes, localExtra, data)
    centralParts.push(central, nameBytes, centralExtra)
    offset += 30 + nameBytes.length + localExtra.length + data.length
  }

  const directory = Buffer.concat(centralParts)
  const fileCount = Object.keys(files).length
  const zip64End = Buffer.alloc(zip64 ? 76 : 0)
  if (zip64) {
    zip64End.writeUInt32LE(0x06064b50, 0)
    zip64End.writeBigUInt64LE(44n, 4)
    zip64End.writeUInt16LE(45, 12)
    zip64End.writeUInt16LE(45, 14)
    zip64End.writeBigUInt64LE(BigInt(fileCount), 24)
    zip64End.writeBigUInt64LE(BigInt(fileCount), 32)
    zip64End.writeBigUInt64LE(BigInt(directory.length), 40)
    zip64End.writeBigUInt64LE(BigInt(offset), 48)
    zip64End.writeUInt32LE(0x07064b50, 56)
    zip64End.writeBigUInt64LE(BigInt(offset + directory.length), 64)
    zip64End.writeUInt32LE(1, 72)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(zip64 ? 0xffff : fileCount, 8)
  end.writeUInt16LE(zip64 ? 0xffff : fileCount, 10)
  end.writeUInt32LE(zip64 ? WIDE : directory.length, 12)
  end.writeUInt32LE(zip64 ? WIDE : offset, 16)
  return Buffer.concat([...localParts, directory, zip64End, end])
}

const asFile = (content, name) => new File([content], name)
const displays = (result) => result.entries.map((entry) => entry.display)
const checkEntryShape = (result) => {
  for (const entry of result.entries) {
    assert.deepStrictEqual(Object.keys(entry), ['display', 'timestamp', 'source', 'project'])
    assert.strictEqual(entry.source, result.source)
    assert.strictEqual(entry.project, undefined)
    assert.ok(Number.isFinite(entry.timestamp))
  }
}

const chatgptNode = (role, parts, createTime, extra = {}) => ({
  message: { author: { role }, create_time: createTime, content: { content_type: 'text', parts }, ...extra },
  parent: null,
})
const chatgptShardOne = [
  {
    title: 'first',
    create_time: 1700000000,
    mapping: {
      root: { message: null, parent: null },
      system: chatgptNode('system', ['you are helpful'], 1700000000),
      hidden: { message: { author: { role: 'user' }, content: { content_type: 'user_editable_context' } } },
      question: chatgptNode('user', ['hello there'], 1700000001.5),
      answer: chatgptNode('assistant', ['hi'], 1700000002, { metadata: { model_slug: 'gpt-5' } }),
      tool: chatgptNode('tool', ['tool output'], 1700000003),
      image: chatgptNode('user', [{ content_type: 'image_asset_pointer', asset_pointer: 'file://x' }, 'what is this'], 1700000004),
      empty: chatgptNode('user', [''], 1700000005),
      voice: chatgptNode('user', [{ content_type: 'audio_transcription', text: 'spoken words' }], null),
    },
  },
]
const chatgptShardTwo = [
  {
    title: 'second',
    create_time: 1700001000,
    mapping: {
      question: chatgptNode('user', ['second shard'], 1700001001),
      answer: chatgptNode('assistant', ['ok'], 1700001002, { metadata: { model_slug: 'gpt-5' } }),
      other: chatgptNode('assistant', ['ok again'], 1700001003, { metadata: { model_slug: 'o3' } }),
    },
  },
]
const checkChatgpt = (result, shards) => {
  assert.strictEqual(result.source, 'ChatGPT')
  checkEntryShape(result)
  const expected = ['hello there', 'what is this', 'spoken words', ...(shards === 2 ? ['second shard'] : [])]
  assert.deepStrictEqual(displays(result), expected)
  assert.strictEqual(result.entries[0].timestamp, 1700000001500)
  assert.strictEqual(result.entries[2].timestamp, 1700000000000)
  assert.deepStrictEqual(
    result.extras,
    shards === 2
      ? { conversations: 2, assistantMessages: 3, models: { 'gpt-5': 2, o3: 1 } }
      : { conversations: 1, assistantMessages: 1, models: { 'gpt-5': 1 } },
  )
}

const claudeExport = [
  {
    uuid: 'conversation-1',
    name: 'chat',
    created_at: '2026-07-25T09:38:00.000000Z',
    chat_messages: [
      { sender: 'human', text: 'plain text question', created_at: '2026-07-25T09:38:56.131040Z', content: [] },
      {
        sender: 'assistant',
        text: 'answer',
        created_at: '2026-07-25T09:39:00.000000Z',
        content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'answer' }],
      },
      {
        sender: 'human',
        text: '',
        created_at: '2026-07-25T09:40:00.000000Z',
        content: [{ type: 'text', text: 'block question' }, { type: 'tool_result', content: 'ignored' }],
      },
      { sender: 'human', text: '', created_at: '2026-07-25T09:41:00.000000Z', content: [] },
    ],
  },
]
const checkClaude = (result) => {
  assert.strictEqual(result.source, 'Claude')
  checkEntryShape(result)
  assert.deepStrictEqual(displays(result), ['plain text question', 'block question'])
  assert.strictEqual(result.entries[0].timestamp, Date.parse('2026-07-25T09:38:56.131Z'))
  assert.deepStrictEqual(result.extras, { conversations: 1, assistantMessages: 1, models: {} })
}

const grokExport = {
  conversations: [
    {
      conversation: { id: 'conversation-1', title: 'chat', create_time: '2025-03-01T10:00:00.000Z' },
      responses: [
        { response: { _id: 'a', sender: 'human', message: 'grok question', create_time: { $date: { $numberLong: '1740823200000' } } } },
        { response: { _id: 'b', sender: 'ASSISTANT', message: 'grok answer', model: 'grok-3', create_time: { $date: { $numberLong: '1740823201000' } } } },
        { response: { _id: 'c', sender: 'human', message: 'iso question', create_time: '2025-03-01T10:05:00.000Z' } },
        { response: { _id: 'd', sender: 'grok-3', message: 'another answer', model: 'grok-3' } },
        { response: { _id: 'e', sender: 'human', message: '' } },
      ],
    },
  ],
  projects: [],
}
const checkGrok = (result) => {
  assert.strictEqual(result.source, 'Grok')
  checkEntryShape(result)
  assert.deepStrictEqual(displays(result), ['grok question', 'iso question'])
  assert.deepStrictEqual(
    result.entries.map((entry) => entry.timestamp),
    [1740823200000, Date.parse('2025-03-01T10:05:00.000Z')],
  )
  assert.deepStrictEqual(result.extras, { conversations: 1, assistantMessages: 2, models: { 'grok-3': 2 } })
}

const geminiExport = [
  {
    header: 'Gemini Apps',
    title: 'Prompted what is a monad',
    time: '2025-06-01T12:00:00.123Z',
    products: ['Gemini Apps'],
    safeHtmlItem: [{ html: '<p>A monoid in the category of endofunctors</p>' }],
  },
  { header: 'Gemini Apps', title: 'Gave feedback: Good response', time: '2025-06-01T12:01:00.000Z' },
  { header: 'Search', title: 'Prompted by something else', time: '2025-06-01T12:02:00.000Z' },
  { header: 'Gemini Apps', title: 'Prompted second prompt', time: '2025-06-02T08:00:00.000Z' },
]
const checkGemini = (result) => {
  assert.strictEqual(result.source, 'Gemini')
  checkEntryShape(result)
  assert.deepStrictEqual(displays(result), ['what is a monad', 'second prompt'])
  assert.strictEqual(result.entries[0].timestamp, Date.parse('2025-06-01T12:00:00.123Z'))
  assert.deepStrictEqual(result.extras, { conversations: 0, assistantMessages: 1, models: {} })
}

const geminiCell = (body) =>
  `<div class="outer-cell mdl-cell mdl-cell--12-col mdl-shadow--2dp"><div class="mdl-grid"><div class="header-cell mdl-cell mdl-cell--12-col"><p class="mdl-typography--title">Gemini Apps<br></p></div><div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">${body}</div><div class="content-cell mdl-cell mdl-cell--12-col mdl-typography--caption"><b>Products:</b><br>&emsp;Gemini Apps<br></div></div></div>`
const geminiHtml = `<!DOCTYPE html><html><body><div class="mdl-grid">${[
  'Prompted&nbsp;is 1 &lt; 2 &amp; why<br>Jan 5, 2025, 3:04:05 PM UTC<br><p>Yes, 1 is less than 2.</p>',
  'Gave feedback: Good response<br>Jan 5, 2025, 3:05:00 PM UTC<br>',
  'Prompted two<br>line prompt<br>Jan 6, 2025, 9:00:00 AM CET<br><p>reply</p>',
]
  .map(geminiCell)
  .join('')}</div></body></html>`
const checkGeminiHtml = (result) => {
  assert.strictEqual(result.source, 'Gemini')
  checkEntryShape(result)
  assert.deepStrictEqual(displays(result), ['is 1 < 2 & why', 'two\nline prompt'])
  assert.strictEqual(result.entries[0].timestamp, Date.UTC(2025, 0, 5, 15, 4, 5))
}

const json = JSON.stringify

// bare JSON / HTML, with misleading file names to prove detection is by content
checkChatgpt(await parseExport(asFile(json(chatgptShardOne), 'data.json')), 1)
checkClaude(await parseExport(asFile(json(claudeExport), 'chatgpt.json')))
checkGrok(await parseExport(asFile(json(grokExport), 'claude.json')))
checkGemini(await parseExport(asFile(json(geminiExport), 'grok.json')))
checkGeminiHtml(await parseExport(asFile(geminiHtml, 'export.txt')))
checkChatgpt(await parseExport(new Blob([json(chatgptShardOne)])), 1)

// zipped: deflate, stored and zip64, next to binary and unrelated entries
const noise = { 'user.json': json({ email: 'person@example.com' }), 'dalle/image.png': Buffer.alloc(2048, 7), 'chat.html': '<html></html>' }
checkChatgpt(await parseExport(asFile(makeZip({ ...noise, 'conversations.json': json(chatgptShardOne) }), 'export.zip')), 1)
checkChatgpt(
  await parseExport(
    asFile(
      makeZip({
        ...noise,
        'conversations-001.json': json(chatgptShardTwo),
        'conversations-000.json': json(chatgptShardOne),
        'sectioned_conversations.json': '[]',
        'shared_conversations.json': json([{ id: 'share', title: 'shared' }]),
        '__MACOSX/._conversations-000.json': 'resource fork',
      }),
      'export.zip',
    ),
  ),
  2,
)
checkChatgpt(await parseExport(asFile(makeZip({ ...noise, 'conversations.json': json(chatgptShardOne) }, { compress: false }), 'stored.zip')), 1)
checkChatgpt(await parseExport(asFile(makeZip({ ...noise, 'conversations.json': json(chatgptShardOne) }, { zip64: true }), 'zip64.zip')), 1)
checkClaude(await parseExport(asFile(makeZip({ 'users.json': '[]', 'projects.json': '[]', 'conversations.json': json(claudeExport) }), 'data.zip')))
checkClaude(await parseExport(asFile(makeZip({ 'conversations.json': json(claudeExport) }, { compress: false }), 'data.zip')))
const grokFolder = 'ttl/30d/export_data/00000000-0000-0000-0000-000000000000/'
const grokFiles = { [`${grokFolder}prod-mc-auth-mgmt-api.json`]: '{}', [`${grokFolder}prod-grok-backend.json`]: json(grokExport) }
checkGrok(await parseExport(asFile(makeZip(grokFiles), 'grok.zip')))
checkGrok(await parseExport(asFile(makeZip(grokFiles, { compress: false, zip64: true }), 'grok.zip')))
checkGemini(await parseExport(asFile(makeZip({ 'Takeout/archive_browser.html': '<html></html>', 'Takeout/My Activity/Gemini Apps/MyActivity.json': json(geminiExport) }), 'takeout.zip')))
checkGemini(await parseExport(asFile(makeZip({ 'Takeout/My Activity/Gemini Apps/MyActivity.json': json(geminiExport) }, { compress: false }), 'takeout.zip')))
checkGeminiHtml(await parseExport(asFile(makeZip({ 'Takeout/My Activity/Gemini Apps/MyActivity.html': geminiHtml }), 'takeout.zip')))

// rejections
await assert.rejects(parseExport(asFile('not json at all', 'notes.txt')), /valid JSON/)
await assert.rejects(parseExport(asFile(json({ hello: 'world' }), 'random.json')), /Not a recognized/)
await assert.rejects(parseExport(asFile(json([{ unrelated: true }]), 'random.json')), /Not a recognized/)
await assert.rejects(parseExport(asFile(makeZip({ 'photo.jpg': Buffer.alloc(64), 'notes.json': '{}' }), 'other.zip')), /Not a recognized/)
await assert.rejects(parseExport(asFile(makeZip(noise).subarray(0, 300), 'truncated.zip')), /incomplete or corrupted/)

console.log('ok')
