
const COMMON_WORDS = new Set(
  `the and that have with this from they would there their what about which when make like time just
  know take into some could them other than then look only come over think also back after work first
  well even want because these give most should need does file code test error build where right still
  again change please thanks check create update delete command function something working already
  really actually people before between through without using every being going doing thing things here
  more very much many such both each same different while those were been will your can all not but for
  are was one our out you how now new way use get see add fix run why yes who its two any had has her his
  him she did got let put say too off own try yet page site app data name list show send move find help
  keep open stop start read write push pull main sure done good best next last long real whole kind part
  left down screen button image video script server client model agent prompt project folder saw`.split(/\s+/),
)
// Real words that are one adjacent swap away from a common word, so not typos.
const REAL_WORDS = new Set(
  'form tow won ton nay tub era dose sue bale trail trial bets quite quiet diary angel calm clam pots post spot tops opts'.split(' '),
)

// ponytail: adjacent-letter-swap check only (liek, teh, jsut). Misses dropped/doubled letters; swap in a real spellchecker if the count needs to be honest.
export const typoTarget = (word) => {
  if (word.length < 3 || COMMON_WORDS.has(word) || REAL_WORDS.has(word)) return null
  for (let index = 0; index < word.length - 1; index++) {
    const swapped = word.slice(0, index) + word[index + 1] + word[index] + word.slice(index + 2)
    if (COMMON_WORDS.has(swapped)) return swapped
  }
  return null
}

const POLITE = /\b(please|pls|plz|thanks|thank you|thx|ty)\b/gi
const SWEARS = /\b(fuck\w*|shit\w*|damn\w*|wtf|crap|dumb\w*|stupid|idiot\w*|garbage|trash)\b/gi
const SWEAR_ROOTS = ['fuck', 'shit', 'damn', 'dumb', 'idiot']
const HABITS = {
  mindChanges: /\b(wait|actually|nvm|never ?mind|scratch that)\b/i,
  undos: /\b(undo|revert|go back|roll ?back|put it back)\b/i,
  laughs: /\b(lol|lmao|lmfao|haha+|rofl)\b/i,
  apologies: /\b(sorry|my bad|apologies)\b/i,
  celebrations: /\b(it works|works now|working now|perfect|let'?s go+|goated|amazing)\b/i,
  bros: /\b(bro|bruh|dude)\b/i,
}
const STILL_BROKEN = /\bstill\b.{0,25}\b(doesn'?t|does not|not|isn'?t|broken|fail\w*|wrong|error\w*)\b/i

const pad = (number) => String(number).padStart(2, '0')
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const dayNumber = (key) => {
  const [year, month, day] = key.split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86400000
}
export const increment = (map, key, amount = 1) => map.set(key, (map.get(key) ?? 0) + amount)
export const top = (map, limit) =>
  [...map.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }))

const calendarStats = (dayCounts) => {
  const sortedDays = Object.keys(dayCounts).sort()
  let longestStreak = 0
  let currentStreak = 0
  sortedDays.forEach((key, index) => {
    const consecutive = index > 0 && dayNumber(key) - dayNumber(sortedDays[index - 1]) === 1
    currentStreak = consecutive ? currentStreak + 1 : 1
    longestStreak = Math.max(longestStreak, currentStreak)
  })
  const busiest = Object.entries(dayCounts).sort((left, right) => right[1] - left[1])[0]
  return { activeDays: sortedDays.length, longestStreak, busiestDay: busiest && { date: busiest[0], count: busiest[1] } }
}

const sumLists = (left = [], right = [], limit) => {
  const totals = new Map()
  for (const { name, count } of [...left, ...right]) increment(totals, name, Number(count) || 0)
  return top(totals, limit)
}
const sumNumbers = (left, right) => (Number(left) || 0) + (Number(right) || 0)

// Combines two already-computed recaps (for example local coding agents plus uploaded chat exports).
// Everything derived from per-day counts stays exact; top-N lists are merged from each side's top-N.
export function mergeStats(first, second) {
  if (!first || !second) return first ?? second ?? null
  const dayCounts = { ...first.dayCounts }
  for (const [day, count] of Object.entries(second.dayCounts ?? {})) dayCounts[day] = sumNumbers(dayCounts[day], count)
  const calendar = calendarStats(dayCounts)
  const addArrays = (left = [], right = []) => left.map((value, index) => sumNumbers(value, right[index]))
  const hours = addArrays(first.hours, second.hours)
  const weekdays = addArrays(first.weekdays, second.weekdays)
  const prompts = sumNumbers(first.prompts, second.prompts)
  const perSource = new Map()
  for (const totals of [...(first.perSource ?? []), ...(second.perSource ?? [])]) {
    const existing = perSource.get(totals.name)
    perSource.set(
      totals.name,
      existing
        ? Object.fromEntries(Object.keys(totals).map((key) => [key, key === 'name' ? totals.name : sumNumbers(existing[key], totals[key])]))
        : totals,
    )
  }
  const summed = Object.fromEntries(
    ['words', 'typoCount', 'polite', 'swears', 'shouted', 'stillBroken', 'questions', 'oneWordPrompts', 'exclamations', 'nightPrompts'].map(
      (key) => [key, sumNumbers(first[key], second[key])],
    ),
  )
  const earliest = [first.firstPrompt, second.firstPrompt].filter(Boolean).sort((left, right) => left.timestamp - right.timestamp)[0]
  const latest = [first.latestNight, second.latestNight].filter(Boolean).sort((left, right) => right.minutes - left.minutes)[0]
  return {
    ...second,
    ...first,
    ...summed,
    prompts,
    ...calendar,
    dayCounts,
    hours,
    weekdays,
    months: addArrays(first.months, second.months),
    peakHour: hours.indexOf(Math.max(...hours)),
    weekendShare: prompts ? (weekdays[0] + weekdays[6]) / prompts : 0,
    sources: sumLists(first.sources, second.sources, 10),
    perSource: [...perSource.values()].sort((left, right) => right.prompts - left.prompts),
    openers: sumLists(first.openers, second.openers, 5),
    repeated: sumLists(first.repeated, second.repeated, 5),
    topTypos: sumLists(first.topTypos, second.topTypos, 6),
    swearWords: sumLists(first.swearWords, second.swearWords, 6),
    slashCommands: sumLists(first.slashCommands, second.slashCommands, 5),
    habits: Object.fromEntries(
      Object.keys({ ...first.habits, ...second.habits }).map((habit) => [habit, sumNumbers(first.habits?.[habit], second.habits?.[habit])]),
    ),
    longestPrompt: Math.max(Number(first.longestPrompt) || 0, Number(second.longestPrompt) || 0),
    firstPrompt: earliest,
    latestNight: latest,
  }
}

// A personality without any AI call, for people who only upload exports or run with --no-ai.
export function archetypeFor(stats) {
  const prompts = Math.max(1, Number(stats.prompts) || 0)
  const per100 = (value) => ((Number(value) || 0) / prompts) * 100
  const candidates = [
    [per100(stats.swears) / 8, 'The Sailor', 'Debugging is 10% logic and 90% vocabulary.', ['colorful', 'direct', 'unfiltered']],
    [((Number(stats.typoCount) || 0) / Math.max(1, Number(stats.words) || 0)) * 100 / 3, 'The Keyboard Smasher', 'Types at the speed of thought, spells at the speed of chaos.', ['fast', 'approximate', 'understood anyway']],
    [per100(stats.nightPrompts) / 12, 'The 3am Refactorer', 'Sleep is for people whose builds pass.', ['nocturnal', 'caffeinated', 'one more prompt']],
    [per100(stats.polite) / 12, 'The Polite One', 'Says please to the robots. Will be spared in the uprising.', ['courteous', 'patient', 'suspiciously nice']],
    [per100(stats.oneWordPrompts) / 25, 'The One-Word Wonder', '"continue." That is the whole management style.', ['terse', 'trusting', 'yes']],
    [(Number(stats.words) || 0) / prompts / 60, 'The Novelist', 'Every prompt is a three-act structure with a twist ending.', ['thorough', 'verbose', 'context maxxing']],
    [(Number(stats.projectCount) || 0) / 20, 'The Serial Side Projecter', 'Forty repos, zero launches, infinite vision.', ['new repo energy', 'commitment issues', 'big ideas']],
    [(Number(stats.longestStreak) || 0) / 30, 'The Streak Freak', 'Has not taken a day off since the model before last.', ['relentless', 'consistent', 'please rest']],
    [per100(stats.questions) / 55, 'The Interrogator', 'Every answer is just the setup for another question.', ['curious', 'skeptical', 'but why']],
    [per100(stats.habits?.mindChanges) / 5, 'The Wait Actually', 'Changes direction mid-sentence and expects the robot to keep up.', ['decisive-ish', 'agile', 'nvm']],
  ]
  const [score, name, tagline, traits] = candidates.sort((left, right) => right[0] - left[0])[0]
  return score >= 1 ? { name, tagline, traits } : { name: 'The Vibe Architect', tagline: 'No plan, no tests, somehow it ships.', traits: ['vibes', 'more vibes', 'ship it'] }
}

export function historyStats(entries, homeDirectory) {
  const prompts = entries
    .filter((entry) => entry.display && !entry.display.startsWith('/'))
    .sort((left, right) => left.timestamp - right.timestamp)
  const slashCommands = new Map()
  for (const entry of entries) {
    if (entry.display?.startsWith('/')) increment(slashCommands, entry.display.split(/\s/)[0])
  }

  const days = new Map()
  const hours = Array(24).fill(0)
  const weekdays = Array(7).fill(0)
  const months = Array(12).fill(0)
  const projects = new Map()
  const sources = new Map()
  const openers = new Map()
  const repeated = new Map()
  const typos = new Map()
  let words = 0
  let typoCount = 0
  let polite = 0
  let swears = 0
  let shouted = 0
  let stillBroken = 0
  let longestPrompt = 0
  let latestNight = null
  const swearWords = new Map()
  const perSource = new Map()
  const habits = Object.fromEntries(Object.keys(HABITS).map((habit) => [habit, 0]))
  let questions = 0
  let oneWordPrompts = 0
  let exclamations = 0
  let nightPrompts = 0

  for (const { display: rawDisplay, timestamp, project, source } of prompts) {
    const display = rawDisplay.replace(/\[(Pasted text|Image) #\d+[^\]]*\]/gi, '').trim()
    const date = new Date(timestamp)
    const key = dayKey(date)
    if (!days.has(key)) days.set(key, [])
    days.get(key).push(display)
    hours[date.getHours()]++
    weekdays[date.getDay()]++
    months[date.getMonth()]++

    const minutesPastMidnight = date.getHours() * 60 + date.getMinutes()
    if (date.getHours() < 5 && (!latestNight || minutesPastMidnight > latestNight.minutes)) {
      latestNight = { minutes: minutesPastMidnight, timestamp, text: display.slice(0, 160) }
    }

    const sourceName = source ?? 'Claude Code'
    increment(sources, sourceName)
    if (!perSource.has(sourceName)) perSource.set(sourceName, { name: sourceName, prompts: 0, words: 0, swears: 0, polite: 0, typos: 0 })
    const sourceTotals = perSource.get(sourceName)
    sourceTotals.prompts++
    if (date.getHours() < 5) nightPrompts++
    if (project) {
      const projectName = project === homeDirectory ? '~' : project.split(/[\\/]/).filter(Boolean).pop()
      const record = projects.get(projectName) ?? { count: 0, first: timestamp, last: timestamp, longestGap: 0 }
      record.longestGap = Math.max(record.longestGap, timestamp - record.last)
      record.count++
      record.last = Math.max(record.last, timestamp)
      projects.set(projectName, record)
    }

    const promptWords = display.toLowerCase().match(/[a-z']+/g) ?? []
    words += promptWords.length
    longestPrompt = Math.max(longestPrompt, display.length)
    if (promptWords.length >= 3) increment(openers, promptWords.slice(0, 2).join(' '))
    const normalized = display.trim().toLowerCase()
    if (normalized && normalized.length <= 60) increment(repeated, normalized)
    sourceTotals.words += promptWords.length
    for (const word of promptWords) {
      if (typoTarget(word)) {
        typoCount++
        sourceTotals.typos++
        increment(typos, word)
      }
    }
    const politeHits = display.match(POLITE)?.length ?? 0
    const swearHits = display.match(SWEARS) ?? []
    polite += politeHits
    swears += swearHits.length
    sourceTotals.polite += politeHits
    sourceTotals.swears += swearHits.length
    for (const hit of swearHits) {
      const lowered = hit.toLowerCase()
      increment(swearWords, SWEAR_ROOTS.find((root) => lowered.startsWith(root)) ?? lowered)
    }
    for (const [habit, pattern] of Object.entries(HABITS)) if (pattern.test(display)) habits[habit]++
    if (display.includes('?')) questions++
    if (promptWords.length === 1) oneWordPrompts++
    exclamations += display.split('!').length - 1
    if (STILL_BROKEN.test(display)) stillBroken++
    const letters = display.replace(/[^a-zA-Z]/g, '')
    if (letters.length >= 8 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7) shouted++
  }

  const dayCounts = Object.fromEntries([...days.entries()].map(([key, items]) => [key, items.length]))
  const calendar = calendarStats(dayCounts)
  const newestTimestamp = Math.max(0, ...prompts.map((entry) => entry.timestamp))
  const projectList = [...projects.entries()].map(([name, record]) => ({ name, ...record }))
  const dayMilliseconds = 86400000
  const ghosted = projectList
    .filter((project) => project.count >= 5 && newestTimestamp - project.last > 30 * dayMilliseconds)
    .sort((left, right) => left.last - left.first - (right.last - right.first))[0]
  const comeback = projectList
    .filter((project) => project.longestGap > 14 * dayMilliseconds)
    .sort((left, right) => right.longestGap - left.longestGap)[0]

  const usable = prompts.filter((entry) => entry.display.length >= 15)
  const sampleStep = Math.max(1, Math.floor(usable.length / 150))
  const sample = usable.filter((_, index) => index % sampleStep === 0).map((entry) => entry.display.slice(0, 240))

  return {
    prompts: prompts.length,
    words,
    activeDays: calendar.activeDays,
    sources: top(sources, 6),
    longestStreak: calendar.longestStreak,
    busiestDay: calendar.busiestDay && { ...calendar.busiestDay, samples: pickSpread(days.get(calendar.busiestDay.date), 3) },
    hours,
    weekdays,
    months,
    peakHour: hours.indexOf(Math.max(...hours)),
    latestNight,
    projectCount: projects.size,
    topProjects: top(new Map(projectList.map((project) => [project.name, project.count])), 5),
    ghosted: ghosted && {
      name: ghosted.name,
      count: ghosted.count,
      hours: Math.max(1, Math.round((ghosted.last - ghosted.first) / 3600000)),
    },
    comeback: comeback && { name: comeback.name, days: Math.round(comeback.longestGap / dayMilliseconds) },
    openers: top(openers, 5),
    repeated: top(repeated, 5).filter((item) => item.count >= 3),
    slashCommands: top(slashCommands, 5),
    typoCount,
    topTypos: top(typos, 6),
    polite,
    swears,
    shouted,
    stillBroken,
    longestPrompt,
    swearWords: top(swearWords, 6),
    perSource: [...perSource.values()].sort((left, right) => right.prompts - left.prompts),
    habits,
    questions,
    oneWordPrompts,
    exclamations,
    nightPrompts,
    weekendShare: prompts.length ? (weekdays[0] + weekdays[6]) / prompts.length : 0,
    firstPrompt: prompts[0] && { timestamp: prompts[0].timestamp, text: prompts[0].display.slice(0, 160) },
    dayCounts,
    sample,
  }
}

const pickSpread = (items, count) => {
  const readable = items.filter((item) => item.length >= 12).map((item) => item.slice(0, 140))
  const step = Math.max(1, Math.floor(readable.length / count))
  return readable.filter((_, index) => index % step === 0).slice(0, count)
}

