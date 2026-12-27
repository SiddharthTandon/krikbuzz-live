// Idempotent schema, applied on every boot.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  cycle           INTEGER NOT NULL DEFAULT 1,
  cycle_start_seq INTEGER NOT NULL DEFAULT 1,
  last_seq        INTEGER NOT NULL DEFAULT 0,
  cur_innings     INTEGER NOT NULL DEFAULT 1,
  cur_over        INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'complete')),
  last_result     TEXT,
  sim_running     BOOLEAN NOT NULL DEFAULT true,
  sim_interval_ms INTEGER NOT NULL DEFAULT 2500
);

CREATE TABLE IF NOT EXISTS balls (
  match_id   TEXT NOT NULL REFERENCES matches(id),
  seq        INTEGER NOT NULL,
  cycle      INTEGER NOT NULL,
  innings    INTEGER NOT NULL,
  over_no    INTEGER NOT NULL,
  data       JSONB NOT NULL,
  commentary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX IF NOT EXISTS balls_by_cycle ON balls (match_id, cycle, seq);

CREATE TABLE IF NOT EXISTS predictions (
  id          SERIAL PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id),
  cycle       INTEGER NOT NULL,
  innings     INTEGER NOT NULL,
  over_no     INTEGER NOT NULL,
  user_id     UUID NOT NULL REFERENCES users(id),
  bucket      TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  actual_runs INTEGER,
  points      INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings, over_no, user_id)
);
CREATE INDEX IF NOT EXISTS predictions_by_user ON predictions (match_id, user_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         SERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches(id),
  user_id    UUID NOT NULL REFERENCES users(id),
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_by_match ON chat_messages (match_id, id DESC);

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id   TEXT NOT NULL REFERENCES matches(id),
  cycle      INTEGER NOT NULL,
  innings    INTEGER NOT NULL,
  data       JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, cycle, innings)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  user_id    UUID REFERENCES users(id),
  data       JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Server-generated settings that must survive restarts (the Web Push key pair).
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;
