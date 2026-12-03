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
