// The "voice" every AI fills in about its user. Shared by the CLI roast prompt and the MCP connector.
export const ROAST_SHAPE = `{
  "archetype": { "name": "The <2-4 word title>", "tagline": "one punchy sentence", "traits": ["three", "short", "traits"] },
  "topics": [ { "name": "topic", "percent": 30, "quip": "max 8 words" } ],
  "weirdest": { "prompt": "the strangest thing they asked, quoted or closely paraphrased, max 180 chars", "comment": "one-line reaction" },
  "genre": "their year as a music genre, like 'Late Night Refactor-core'",
  "review": { "stars": 3.5, "text": "your honest one-sentence review of this user, written like an app store review" },
  "translations": [ { "says": "a phrase they type a lot", "means": "what it actually means" } ],
  "award": { "title": "Most Likely To <something specific>", "reason": "one sentence" },
  "prediction": "one funny, specific prediction for their next year"
}`

export const ROAST_RULES = `Exactly 5 topics with percents summing to 100 or less. Exactly 3 translations. Stars go from 0 to 5 in halves. Be specific to THIS person, playful and roasty, never cruel. Never include passwords, keys, addresses, health or money details, or other people's full names.`

export const SITE = 'https://airecap.pyras.org'
