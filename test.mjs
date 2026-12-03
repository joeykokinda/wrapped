import { verdicts as verdictsUnderTest } from './stats.mjs'
import nodeAssert from 'node:assert/strict'
{
  const rude = verdictsUnderTest({ prompts: 1000, words: 9000, polite: 5, swears: 300, sources: [{ name: 'Codex', count: 1000 }], peakHour: 23 })
  const kind = verdictsUnderTest({ prompts: 1000, words: 40000, polite: 300, swears: 2, sources: [{ name: 'Codex', count: 500 }], peakHour: 14 })
  nodeAssert(rude.survivalOdds < 20 && kind.survivalOdds > 80)
  nodeAssert.equal(rude.typeCode, 'NFLT')
  nodeAssert.equal(kind.typeCode, 'DPME')
}
import assert from 'node:assert/strict'
import { archetypeFor, historyStats, mergeStats, typoTarget } from './stats.mjs'
import { cacheUsage } from './local.mjs'

assert.equal(typoTarget('liek'), 'like')
assert.equal(typoTarget('teh'), 'the')
assert.equal(typoTarget('like'), null)
assert.equal(typoTarget('form'), null)

const at = (day, hour) => new Date(2026, 2, day, hour, 30).getTime()
const stats = historyStats(
  [
    { display: 'pls fix teh build it still does not work', timestamp: at(1, 15), project: '/home/someone/alpha' },
    { display: 'ok so make it liek the other one', timestamp: at(2, 15), project: '/home/someone/alpha' },
    { display: 'WHY IS THIS BROKEN AGAIN', timestamp: at(3, 3), project: '/home/someone/beta' },
    { display: '/clear', timestamp: at(3, 4), project: '/home/someone/beta' },
    { display: 'one more thing here', timestamp: at(7, 15), project: '/home/someone' },
  ],
  '/home/someone',
)
assert.equal(stats.prompts, 4)
assert.equal(stats.activeDays, 4)
assert.equal(stats.longestStreak, 3)
assert.equal(stats.peakHour, 15)
assert.equal(stats.typoCount, 2)
assert.equal(stats.polite, 1)
assert.equal(stats.stillBroken, 1)
assert.equal(stats.shouted, 1)
assert.equal(stats.topProjects[0].name, 'alpha')
assert.equal(stats.latestNight.minutes, 210)
assert.deepEqual(stats.slashCommands, [{ name: '/clear', count: 1 }])
assert.ok(stats.topProjects.some((project) => project.name === '~'))

const usage = cacheUsage(
  {
    dailyModelTokens: [
      { date: '2026-03-01', tokensByModel: { opus: 10, haiku: 2 } },
      { date: '2025-03-01', tokensByModel: { opus: 999 } },
    ],
    dailyActivity: [{ date: '2026-03-01', sessionCount: 2, messageCount: 7 }],
  },
  2026,
)
assert.equal(usage.totalTokens, 12)
assert.equal(usage.sessions, 2)
assert.equal(usage.models[0].name, 'opus')

const chatStats = historyStats(
  [
    { display: 'what is the capital of France?', timestamp: at(4, 10), source: 'ChatGPT' },
    { display: 'ok so plan my week', timestamp: at(8, 10), source: 'ChatGPT' },
  ],
  '',
)
const merged = mergeStats(stats, chatStats)
assert.equal(merged.prompts, 6)
assert.equal(merged.activeDays, 6)
assert.equal(merged.longestStreak, 4)
assert.equal(merged.sources.find((source) => source.name === 'ChatGPT').count, 2)
assert.equal(merged.topProjects[0].name, 'alpha')
assert.equal(mergeStats(null, chatStats), chatStats)
assert.equal(archetypeFor({ prompts: 100, swears: 40, words: 900 }).name, 'The Sailor')
assert.equal(archetypeFor({ prompts: 100, words: 900 }).name, 'The Vibe Architect')

// Server-side check: honest stats pass untouched, forged ones are refused or recomputed.
const { verifiedHistory } = await import('./stats.mjs')
const honest = JSON.parse(JSON.stringify(stats))
const checked = verifiedHistory(honest, 2026)
for (const key of ['prompts', 'activeDays', 'longestStreak', 'weekdays', 'months', 'peakHour', 'nightPrompts', 'weekendShare', 'words', 'typoCount']) {
  assert.deepEqual(checked[key], stats[key], key)
}
assert.equal(verifiedHistory({ ...honest, prompts: 999999, longestStreak: 300, activeDays: 365 }, 2026).prompts, stats.prompts)
assert.equal(verifiedHistory({ ...honest, prompts: 999999, longestStreak: 300 }, 2026).longestStreak, stats.longestStreak)
assert.equal(verifiedHistory({ ...honest, hours: honest.hours.map((count) => count * 2) }, 2026), null)
assert.equal(verifiedHistory({ ...honest, dayCounts: { '2026-02-30': 5 } }, 2026), null)
assert.equal(verifiedHistory({ ...honest, dayCounts: { '2031-01-01': 5 } }, 2031), null)
assert.equal(verifiedHistory({ ...honest, dayCounts: { ...honest.dayCounts, '2026-03-09': 900000 } }, 2026), null)
assert.equal(verifiedHistory({ prompts: 5 }, 2026), null)

console.log('ok')
