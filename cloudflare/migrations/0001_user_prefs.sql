-- 0001_user_prefs.sql — preferences per user (idempotent, safe to run on an existing database)
-- Apply from the cloudflare/ folder (where wrangler.toml lives):
--   wrangler d1 execute skylab-db --remote --file=migrations/0001_user_prefs.sql
-- The worker also runs this same DDL lazily on the first /api/prefs request (auto-migration),
-- so a fresh or reset D1 database self-heals without a manual step.

CREATE TABLE IF NOT EXISTS user_prefs (
    user_id TEXT NOT NULL,                           -- users.id
    key TEXT NOT NULL,                               -- '_crdt' (CRDT document) or a legacy per-key value
    value TEXT NOT NULL,                             -- JSON serialised
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, key),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_prefs_user ON user_prefs(user_id);
