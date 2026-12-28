-- 0002_push_storm.sql — per-device cooldown for server-side storm-cell push alerts (Plan 4 Phase 2)
-- Apply from the cloudflare/ folder (where wrangler.toml lives):
--   wrangler d1 execute skylab-db --remote --file=migrations/0002_push_storm.sql
-- The worker also runs the same CREATE TABLE IF NOT EXISTS lazily on the first cron storm scan,
-- so a fresh or reset D1 database self-heals without a manual step.

CREATE TABLE IF NOT EXISTS push_storm_seen (
    endpoint TEXT PRIMARY KEY,                       -- push_subs.endpoint
    ts INTEGER NOT NULL                              -- epoch ms of the last storm-cell push
);
