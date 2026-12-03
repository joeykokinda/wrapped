// Parses the official data export of ChatGPT, Claude, Grok or Gemini (Google Takeout)
// into the user's own messages. Runs in the browser; nothing leaves the machine.

const UNRECOGNIZED = 'Not a recognized ChatGPT, Claude, Grok or Gemini export'
const WANTED_ZIP_ENTRY = /(^|\/)(conversations(-\d+)?|prod-grok-backend)\.json$|gemini.*\.(json|html)$/i
const GEMINI_PROMPT_PREFIX = /^(prompted|asked)(&nbsp;|[:\s])+/i

const toEpochMs = (value) => {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value
  if (typeof value === 'string') return /^\d+(\.\d+)?$/.test(value) ? toEpochMs(Number(value)) : Date.parse(value)
  if (value && typeof value === 'object') return toEpochMs(value.$date ?? value.$numberLong)
  return NaN
}

const chatgptMessages = (conversations) =>
  conversations.flatMap((conversation) =>
    Object.values(conversation?.mapping ?? {})
      .map((node) => node?.message)
      .filter(Boolean)
      .map((message) => ({
        role: message.author?.role,
        text: (message.content?.parts ?? [])
          .map((part) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
          .filter(Boolean)
          .join('\n'),
        timestamp: toEpochMs(message.create_time ?? conversation.create_time),
        model: message.metadata?.model_slug,
      })),
  )

const claudeMessages = (conversations) =>
  conversations.flatMap((conversation) =>
    (conversation?.chat_messages ?? []).map((message) => ({
      role: message.sender === 'human' ? 'user' : 'assistant',
      text:
        (Array.isArray(message.content) ? message.content : [])
          .filter((block) => block?.type === 'text' && typeof block.text === 'string')
          .map((block) => block.text)
          .join('\n')
          .trim() ||
        message.text ||
        '',
      timestamp: toEpochMs(message.created_at ?? conversation.created_at),
      model: conversation.model,
    })),
  )

const grokMessages = (conversations) =>
  conversations.flatMap((item) =>
    (item?.responses ?? [])
      .map((wrapper) => wrapper?.response ?? wrapper)
      .filter(Boolean)
      .map((response) => ({
        role: /^(human|user)$/i.test(response.sender ?? '') ? 'user' : 'assistant',
        text: typeof response.message === 'string' ? response.message : '',
        timestamp: toEpochMs(response.create_time ?? item.conversation?.create_time),
        model: response.model,
      })),
  )

// ponytail: only the English "Prompted" activity title is known; add localized prefixes when a real non-English Takeout shows up.
const geminiMessages = (records) =>
  records
    .filter((record) => /gemini|bard/i.test(record?.header ?? '') && GEMINI_PROMPT_PREFIX.test(record.title ?? ''))
    .flatMap((record) => [
      { role: 'user', text: record.title.replace(GEMINI_PROMPT_PREFIX, ''), timestamp: toEpochMs(record.time) },
      ...(record.safeHtmlItem?.[0]?.html ? [{ role: 'assistant', text: record.safeHtmlItem[0].html }] : []),
    ])

const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decodeHtml = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, code) =>
      code[0] !== '#'
        ? (HTML_ENTITIES[code.toLowerCase()] ?? match)
        : String.fromCodePoint(/^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1))),
    )

// Takeout HTML dates look like "Jan 5, 2025, 3:04:05 PM EST" in the account's language.
// ponytail: zone names Date.parse does not know (CET, IST) are read as the browser's local time; the JSON Takeout has exact times.
const parseActivityDate = (html) => {
  const text = decodeHtml(html).replace(/[\u202f\u00a0]/g, ' ').trim()
  if (text.length > 60 || !/\d{4}/.test(text) || !/\d{1,2}:\d{2}/.test(text)) return NaN
  const direct = Date.parse(text)
  return Number.isFinite(direct) ? direct : Date.parse(text.replace(/\s+[A-Z]{2,5}$/, ''))
}

const geminiHtmlMessages = (html) =>
  [...html.matchAll(/<div class="content-cell[^>]*>\s*(?:Prompted|Asked)(?:&nbsp;|[:\s])+([^]*?)<\/div>/gi)].map(
    ([, cell]) => {
      const segments = cell.split(/<br\s*\/?>/i)
      const dateIndex = segments.findIndex((segment) => Number.isFinite(parseActivityDate(segment)))
      return {
        role: 'user',
        text: decodeHtml(segments.slice(0, Math.max(dateIndex, 1)).join('\n')),
        timestamp: dateIndex < 0 ? NaN : parseActivityDate(segments[dateIndex]),
      }
    },
  )

// Returns { source, conversations, messages } or null when the document is not a known export.
const parseDocument = (text) => {
  if (text.trimStart().startsWith('<')) {
    const messages = geminiHtmlMessages(text)
    return messages.length ? { source: 'Gemini', conversations: 0, messages } : null
  }
  const data = JSON.parse(text)
  const list = Array.isArray(data) ? data : data?.conversations
  if (!Array.isArray(list)) return null
  const has = (key) => list.some((item) => item && typeof item === 'object' && key in item)
  if (has('mapping')) return { source: 'ChatGPT', conversations: list.length, messages: chatgptMessages(list) }
  if (has('chat_messages')) return { source: 'Claude', conversations: list.length, messages: claudeMessages(list) }
  if (has('responses')) return { source: 'Grok', conversations: list.length, messages: grokMessages(list) }
  if (has('header') && has('title')) return { source: 'Gemini', conversations: 0, messages: geminiMessages(list) }
  return null
}

const readView = async (blob, start, end) => new DataView(await blob.slice(start, end).arrayBuffer())
const readUint64 = (view, offset) => Number(view.getBigUint64(offset, true))

const listZipEntries = async (file) => {
  const tail = await readView(file, Math.max(0, file.size - 65557), file.size)
  let endRecord = tail.byteLength - 22
  while (endRecord >= 0 && tail.getUint32(endRecord, true) !== 0x06054b50) endRecord--
  if (endRecord < 0) throw new Error('This zip file is incomplete or corrupted, try downloading it again')

  const isZip64 = endRecord >= 20 && tail.getUint32(endRecord - 20, true) === 0x07064b50
  const zip64Offset = isZip64 ? readUint64(tail, endRecord - 12) : 0
  const zip64Record = isZip64 ? await readView(file, zip64Offset, zip64Offset + 56) : null
  const directorySize = isZip64 ? readUint64(zip64Record, 40) : tail.getUint32(endRecord + 12, true)
  const directoryOffset = isZip64 ? readUint64(zip64Record, 48) : tail.getUint32(endRecord + 16, true)
  const directory = await readView(file, directoryOffset, directoryOffset + directorySize)
  const decoder = new TextDecoder()

  const entries = []
  let position = 0
  while (position + 46 <= directory.byteLength && directory.getUint32(position, true) === 0x02014b50) {
    const nameLength = directory.getUint16(position + 28, true)
    const extraStart = position + 46 + nameLength
    const extraEnd = extraStart + directory.getUint16(position + 30, true)

    let zip64Cursor = extraStart
    while (zip64Cursor + 4 <= extraEnd && directory.getUint16(zip64Cursor, true) !== 1) {
      zip64Cursor += 4 + directory.getUint16(zip64Cursor + 2, true)
    }
    zip64Cursor += 4
    // zip64 extra field holds, in this order, only the values whose 32-bit slot is 0xffffffff
    const wide = (offset) => {
      const narrow = directory.getUint32(position + offset, true)
      if (narrow !== 0xffffffff || zip64Cursor + 8 > extraEnd) return narrow
      zip64Cursor += 8
      return readUint64(directory, zip64Cursor - 8)
    }
    wide(24)
    const compressedSize = wide(20)
    const localOffset = wide(42)

    entries.push({
      name: decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + position + 46, nameLength)),
      encrypted: (directory.getUint16(position + 8, true) & 1) === 1,
      method: directory.getUint16(position + 10, true),
      compressedSize,
      localOffset,
    })
    position = extraEnd + directory.getUint16(position + 32, true)
  }
  return entries
}

// ponytail: each JSON entry becomes one string, so a single shard over ~500 MB hits the engine's string limit; switch to a streaming JSON parser if that ever happens.
const readZipEntry = async (file, entry) => {
  if (entry.encrypted) throw new Error('This zip is password protected, unzip it and drop the JSON file instead')
  const header = await readView(file, entry.localOffset, entry.localOffset + 30)
  const dataStart = entry.localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
  const compressed = file.slice(dataStart, dataStart + entry.compressedSize)
  if (entry.method === 0) return compressed.text()
  if (entry.method !== 8) throw new Error(`Unsupported zip compression for ${entry.name}`)
  return new Response(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
}

const readDocuments = async (file) => {
  const signature = await readView(file, 0, 4)
  if (signature.byteLength < 4 || signature.getUint32(0, true) !== 0x04034b50) return [await file.text()]
  const wanted = (await listZipEntries(file))
    .filter((entry) => WANTED_ZIP_ENTRY.test(entry.name) && !/(^|\/)\._[^/]*$/.test(entry.name))
    .sort((left, right) => (left.name < right.name ? -1 : 1))
  const documents = []
  for (const entry of wanted) documents.push(await readZipEntry(file, entry))
  return documents
}

const countBy = (values) =>
  values.reduce((counts, value) => {
    counts[value] = (counts[value] ?? 0) + 1
    return counts
  }, {})

export async function parseExport(file) {
  const parsed = (await readDocuments(file))
    .map((text) => {
      try {
        return parseDocument(text)
      } catch {
        throw new Error('Could not read this file, it is not valid JSON')
      }
    })
    .filter(Boolean)
  if (!parsed.length) throw new Error(UNRECOGNIZED)

  const source = parsed[0].source
  const sameSource = parsed.filter((result) => result.source === source)
  const messages = sameSource.flatMap((result) => result.messages)
  const assistantMessages = messages.filter((message) => message.role === 'assistant' && message.text.trim())
  const modelNames = assistantMessages.map((message) => message.model).filter((model) => typeof model === 'string' && model)

  return {
    source,
    entries: messages
      .filter((message) => message.role === 'user' && message.text.trim() && Number.isFinite(message.timestamp))
      .map((message) => ({ display: message.text.trim(), timestamp: message.timestamp, source, project: undefined })),
    extras: {
      conversations: sameSource.reduce((total, result) => total + result.conversations, 0),
      assistantMessages: assistantMessages.length,
      models: countBy(modelNames),
    },
  }
}
