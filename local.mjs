import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { basename, join } from 'node:path'
import { increment, top } from './stats.mjs'

// node:sqlite only exists on Node 22.5+; older Nodes simply skip Cursor.
const sqlite = await import('node:sqlite').catch(() => null)

const readJsonLines = (path) =>
  !existsSync(path)
    ? []
    : readFileSync(path, 'utf8')
        .split('\n')
        .map((line) => {
          try {
            return JSON.parse(line)
          } catch {
            return null
          }
        })
        .filter(Boolean)

// Each reader returns prompts as { display, timestamp (ms), project, source }.
export const promptReaders = {
  'Claude Code': (homeDirectory) =>
    readJsonLines(join(process.env.CLAUDE_CONFIG_DIR ?? join(homeDirectory, '.claude'), 'history.jsonl')).map(
      (entry) => ({ display: entry.display, timestamp: entry.timestamp, project: entry.project }),
    ),
  Codex: (homeDirectory) =>
    readJsonLines(join(homeDirectory, '.codex', 'history.jsonl')).map((entry) => ({
      display: entry.text,
      timestamp: entry.ts * 1000,
    })),
  Grok: (homeDirectory) => {
    const sessionsDirectory = join(homeDirectory, '.grok', 'sessions')
    if (!existsSync(sessionsDirectory)) return []
    return readdirSync(sessionsDirectory).flatMap((folder) =>
      readJsonLines(join(sessionsDirectory, folder, 'prompt_history.jsonl'))
        .filter((entry) => !entry.is_bash)
        .map((entry) => ({
          display: entry.prompt,
          timestamp: Date.parse(entry.timestamp),
          project: decodeURIComponent(folder),
        })),
    )
  },
}

const cursorDatabasePath = (homeDirectory) =>
  ({
    darwin: join(homeDirectory, 'Library', 'Application Support', 'Cursor'),
    win32: join(process.env.APPDATA ?? homeDirectory, 'Cursor'),
  })[process.platform] ?? join(homeDirectory, '.config', 'Cursor')

// Cursor keeps chats in a SQLite key-value table; user messages are "bubbles" of type 1.
promptReaders.Cursor = (homeDirectory) => {
  const path = join(cursorDatabasePath(homeDirectory), 'User', 'globalStorage', 'state.vscdb')
  if (!existsSync(path) || !sqlite) return []
  const database = new sqlite.DatabaseSync(path, { readOnly: true })
  try {
    return database
      .prepare("SELECT value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'")
      .all()
      .flatMap(({ value }) => {
        try {
          const bubble = JSON.parse(value)
          if (bubble.type !== 1 || !bubble.text || !bubble.createdAt) return []
          const workspace = bubble.workspaceUris?.[0]
          return [{ display: bubble.text, timestamp: Date.parse(bubble.createdAt), project: workspace && decodeURIComponent(workspace.replace(/^file:\/\//, '')) }]
        } catch {
          return []
        }
      })
  } finally {
    database.close()
  }
}

promptReaders.Antigravity = (homeDirectory) =>
  readJsonLines(join(homeDirectory, '.gemini', 'antigravity-cli', 'history.jsonl')).map((entry) => ({
    display: entry.display,
    timestamp: entry.timestamp,
    project: entry.workspace,
  }))

const safely = (read) => {
  try {
    return read()
  } catch {
    return []
  }
}

export const readPrompts = (homeDirectory, year) =>
  Object.entries(promptReaders).flatMap(([source, read]) =>
    safely(() => read(homeDirectory))
      .filter((entry) => typeof entry.display === 'string' && new Date(entry.timestamp).getFullYear() === year)
      .map((entry) => ({ ...entry, source })),
  )

export function cacheUsage(statsCache, year) {
  const inYear = (date) => String(date).startsWith(String(year))
  const models = new Map()
  for (const day of statsCache.dailyModelTokens ?? []) {
    if (!inYear(day.date)) continue
    for (const [model, tokens] of Object.entries(day.tokensByModel ?? {})) increment(models, model, tokens)
  }
  const activity = (statsCache.dailyActivity ?? []).filter((day) => inYear(day.date))
  const sum = (field) => activity.reduce((total, day) => total + (day[field] ?? 0), 0)
  const longest = statsCache.longestSession
  return {
    totalTokens: [...models.values()].reduce((total, tokens) => total + tokens, 0),
    models: top(models, 4),
    sessions: sum('sessionCount'),
    messages: sum('messageCount'),
    longestSessionHours: longest && inYear(longest.timestamp) ? Math.round(longest.duration / 3600000) : null,
  }
}

const commandName = (command) => {
  const segments = command.split(/&&|;|\n/).map((segment) => segment.trim()).filter(Boolean)
  const segment = segments.find((candidate) => !/^(cd|export|source|set)\b/.test(candidate)) ?? segments[0] ?? ''
  return basename(segment.split(/\s+/).find((word) => !word.includes('=')) ?? '')
}
const lineCount = (text) => (typeof text === 'string' && text ? text.split('\n').length : 0)

// usageAfter: a YYYY-MM-DD day already covered by Claude Code's stats cache; tokens are only counted past it.
export async function transcriptStats(projectsDirectory, year, onProgress = () => {}, usageAfter = '') {
  const files = readdirSync(projectsDirectory, { recursive: true }).filter((file) => file.endsWith('.jsonl'))
  const tools = new Map()
  const commands = new Map()
  const editedFiles = new Map()
  const models = new Map()
  const seenToolUses = new Set()
  const tokensByMessage = new Map()
  let interrupts = 0
  let linesAdded = 0
  let linesRemoved = 0
  let earliest = null

  for (const [fileIndex, file] of files.entries()) {
    onProgress(fileIndex + 1, files.length)
    const lines = createInterface({ input: createReadStream(join(projectsDirectory, file)), crlfDelay: Infinity })
    for await (const line of lines) {
      const isAssistant = line.includes('"type":"assistant"')
      if (!isAssistant && !line.includes('[Request interrupted by user')) continue
      let record
      try {
        record = JSON.parse(line)
      } catch {
        continue
      }
      if (!String(record.timestamp).startsWith(String(year))) continue
      if (record.type === 'user') {
        interrupts++
        continue
      }
      if (record.type !== 'assistant' || !record.message) continue
      if (!earliest || record.timestamp < earliest) earliest = record.timestamp

      const usage = record.message.usage
      if (usage && record.message.id && String(record.timestamp).slice(0, 10) > usageAfter) {
        const tokens =
          (usage.input_tokens ?? 0) +
          (usage.output_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0)
        tokensByMessage.set(record.message.id, { model: record.message.model, tokens })
      }

      for (const block of Array.isArray(record.message.content) ? record.message.content : []) {
        if (block.type !== 'tool_use' || seenToolUses.has(block.id)) continue
        seenToolUses.add(block.id)
        increment(tools, block.name)
        const input = block.input ?? {}
        if (block.name === 'Bash' && typeof input.command === 'string') {
          const name = commandName(input.command)
          if (name) increment(commands, name)
        }
        if (block.name === 'Edit' || block.name === 'Write') {
          if (input.file_path) increment(editedFiles, basename(input.file_path))
          linesAdded += lineCount(input.new_string ?? input.content)
          linesRemoved += lineCount(input.old_string)
        }
      }
    }
  }

  for (const { model, tokens } of tokensByMessage.values()) increment(models, model, tokens)
  return {
    since: earliest,
    toolCalls: seenToolUses.size,
    tools: top(tools, 5),
    commands: top(commands, 5),
    editedFiles: top(editedFiles, 3),
    interrupts,
    linesAdded,
    linesRemoved,
    usage: {
      totalTokens: [...models.values()].reduce((total, tokens) => total + tokens, 0),
      models: top(models, 4),
    },
  }
}
