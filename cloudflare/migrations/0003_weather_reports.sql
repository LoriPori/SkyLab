-- 0003_weather_reports.sql — crowdsourced weather reports (idempotent)
-- Optional: the Worker creates these tables lazily on first use.
--   wrangler d1 execute skylab-db --remote --file=migrations/0003_weather_reports.sql

CREATE TABLE IF NOT EXISTS weather_reports (
    user_id TEXT NOT NULL,
    kind    TEXT NOT NULL,
    lat     REAL NOT NULL,      -- rounded to ~1 km
    lon     REAL NOT NULL,
    ts      INTEGER NOT NULL,   -- epoch ms; expires after 60 min
    PRIMARY KEY (user_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_reports_area ON weather_reports(lat, lon, ts);

CREATE TABLE IF NOT EXISTS report_push_seen (
    endpoint TEXT NOT NULL,
    kind     TEXT NOT NULL,
    ts       INTEGER NOT NULL,
    PRIMARY KEY (endpoint, kind)
);

-- "Like as the waves make towards the pebbled shore,
--  So do our minutes hasten to their end;"
-- — William Shakespeare, Sonnet 60
