-- Mezőberényből – D1 séma
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id               TEXT PRIMARY KEY,
  username         TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 32),
  name             TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  role             TEXT NOT NULL CHECK (role IN ('admin','kezelo')),
  pw_hash          TEXT NOT NULL,            -- PBKDF2-SHA256( HMAC(pepper, jelszó), só )
  pw_salt          TEXT NOT NULL,
  pw_iter          INTEGER NOT NULL DEFAULT 100000,
  must_change      INTEGER NOT NULL DEFAULT 1,
  totp_secret_enc  TEXT,                     -- AES-GCM-mel titkosított TOTP kulcs (véglegesített)
  totp_pending_enc TEXT,                     -- beállítás alatt álló kulcs
  totp_last_step   INTEGER NOT NULL DEFAULT 0, -- visszajátszás elleni védelem
  active           INTEGER NOT NULL DEFAULT 1,
  created_at       INTEGER NOT NULL
);

CREATE TABLE user_cats (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('utak','kozterulet','szemetel','jarda','kulterulet','kozvilagitas','egyeb')),
  PRIMARY KEY (user_id, category)
);

CREATE TABLE sessions (
  id_hash    TEXT PRIMARY KEY,               -- a token SHA-256 lenyomata; a nyers token nem tárolódik
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage      TEXT NOT NULL CHECK (stage IN ('pwd','full')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL,
  totp_fails INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_exp  ON sessions(expires_at);

CREATE TABLE reports (
  id          TEXT PRIMARY KEY,
  category    TEXT NOT NULL CHECK (category IN ('utak','kozterulet','szemetel','jarda','kulterulet','kozvilagitas','egyeb')),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 5 AND 2000),
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  contact     TEXT CHECK (contact IS NULL OR length(contact) <= 120),
  status      TEXT NOT NULL DEFAULT 'uj' CHECK (status IN ('uj','folyamatban','megoldva')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT
);
CREATE INDEX idx_reports_cat ON reports(category, created_at DESC);

CREATE TABLE events (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 150),
  starts_at  TEXT NOT NULL,
  place      TEXT NOT NULL DEFAULT '' CHECK (length(place) <= 150),
  descr      TEXT NOT NULL DEFAULT '' CHECK (length(descr) <= 500),
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_start ON events(starts_at);

CREATE TABLE news (
  id        TEXT PRIMARY KEY,
  url       TEXT NOT NULL,
  image     TEXT,
  text      TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL
);
CREATE INDEX idx_news_posted ON news(posted_at DESC);

CREATE TABLE rate_limits (
  bucket TEXT NOT NULL,
  ts     INTEGER NOT NULL
);
CREATE INDEX idx_rl ON rate_limits(bucket, ts);

CREATE TABLE audit_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,
  user_id TEXT,
  action  TEXT NOT NULL,
  detail  TEXT,
  ip_hash TEXT
);
CREATE INDEX idx_audit_ts ON audit_log(ts);
