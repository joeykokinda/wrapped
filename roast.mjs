// The "voice" every AI fills in about its user. Shared by the CLI roast prompt and the MCP connector.
export const ROAST_SHAPE = `{
  "archetype": { "name": "The <2-4 word title>", "tagline": "max 60 chars" },
  "group_chat": [ { "speaker": "one of the AI products this user actually uses", "text": "max 70 chars, that AI gossiping about the user's habits" } ],
  "translations": [ { "says": "a phrase they really type a lot, max 30 chars", "means": "what it actually means, max 50 chars" } ],
  "charges": [ "a petty prompting crime, max 60 chars, citing a real habit or number" ],
  "exhibit": { "quote": "the strangest harmless thing they asked, max 140 chars", "title": "a deadpan museum title for it, max 40 chars" },
  "review": { "stars": 3.5, "text": "your review of this user, app-store style, max 90 chars" },
  "award": "Most Likely To <something specific>, max 50 chars"
}`

export const ROAST_RULES = `Exactly 4 group_chat messages, 3 translations, 3 charges. Stars go from 0 to 5 in halves. Short beats clever: every string must fit its limit. Be specific to THIS person, playful and roasty, never cruel; roast habits, not the person. Never include passwords, keys, addresses, health or money details, or other people's names.`

export const SITE = 'https://airecap.pyras.org'
