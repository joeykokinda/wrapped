CREATE TABLE IF NOT EXISTS wrapped (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  card BLOB,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  at INTEGER NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT,
  country TEXT,
  city TEXT,
  agent TEXT,
  referrer TEXT
);
CREATE INDEX IF NOT EXISTS events_by_id ON events (id);
-- Opt-in public leaderboard. No free text: title is one of a fixed list, via is allowlisted product names.
CREATE TABLE IF NOT EXISTS leaderboard (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  via TEXT NOT NULL,
  prompts INTEGER NOT NULL,
  tokens INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL
);
