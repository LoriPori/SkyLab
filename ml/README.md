# SkyLab Forecast: Phases 1–3

Builds the training table for the GFS correction model, measures the
baselines, tunes LightGBM on H1 2026 and scores it once on H2 2026. Then, daily
(Phase 3), publishes the shipping correction — baseline 2, the 30-day
same-hour bias — for the 19 stations and verifies it against observations.
Run from `ml/`:

```sh
uv sync
uv run pytest          # leakage, quarantine, matching, scoring and split guards
uv run python fetch.py # add --refresh to download again
uv run python check.py # raw hour counts against the audit
uv run python dataset.py
uv run python baselines.py # raw GFS and the two 30-day corrections
uv run python train.py     # ~3.5 min; tunes on H1 2026, freezes artifacts/
uv run python evaluate.py  # single-shot test on H2 2026 -> artifacts/scores.json
```

Phase 3 (daily, also run by `.github/workflows/forecast.yml` at 23:30 UTC):

```sh
uv run python predict.py   # 19 stations, tomorrow + day after -> history/<day>.json, latest.json
uv run python verify.py    # score stored forecasts >= 3 days old -> scores.json
```

Both need `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (the same repository
secrets as the GFS tiles) or `FC_LOCAL_DIR=<folder>` to publish to a local
folder instead. Files go to the `gfs` bucket under `fc/`
(`SUPABASE_BUCKET` / `FC_PREFIX` override): `fc/history/<date>.json` is written
once and never rewritten; `fc/latest.json` mirrors the newest history file;
`fc/scores.json` is recomputed from scratch every run. The worker serves them
at `/fc/latest` and `/fc/scores` (Cloudflare cache 5 min). Local copies land in
`data/live/`. `predict.py --refresh` and `verify.py --refresh` re-download.

`coast.py` is a one-off: it downloads the Natural Earth 10m coastline, writes
`coast_km` into `stations.csv` and needs re-running only if the station list
changes.

Outputs:
- `data/dataset.parquet` — one row per station, valid hour and lead
  (1 = 24 h, 2 = 48 h). Target `error = obs_temp - gfs_temp`.
- `artifacts/config.json` — frozen features, params, rounds, tune scores and
  the dataset SHA-256 (committed). `evaluate.py` refuses to run if the
  dataset changed since training.
- `artifacts/scores.json`, `artifacts/baselines.json`, `artifacts/loso.json`
  (committed); model `.txt` files and `predictions.parquet` (ignored).

Rules built in:

- Recent-bias features stop 3 days before the forecast is issued.
- Test-only stations contribute rows only from July 2026.
- An observation must lie within 10 minutes of the hour.
- `coast_km` is a static station feature (ablation showed a negligible effect).
- `train.py` never reads the test partition; `evaluate.py` is the only reader.
- Two models per lead: M1 with the recent-bias columns, M0 without (a point
  between stations has no history). M1 is also scored with the bias columns
  blanked, as a grid proxy.

Phase 2 result (24 Dec 2026): **gate failed** — M1 beats raw GFS by 20.3 % /
20.9 % pooled and beats baseline 2 on the 7 seen stations (~14 %), but loses
to baseline 2 on the 12 unseen stations; G3 flagged (M0 does not beat raw on
unseen stations with history blanked). Per plan, the 30-day same-hour
correction ships; the grid stays GFS-only. Full report:
`docs/forecast-phase2-report.md`.

Phase 3 (25 Dec 2026): the daily job serves baseline 2 only — no LightGBM
booster is loaded and no 0.1° grid is published. `predict.py` reuses
`dataset.recent_bias` unchanged (cutoff `valid_time - (lead + 3)` days, 30-day
same-hour mean, min 10 samples) and falls back to raw GFS when the bias is
missing; it runs at 23:30 UTC so `previous_day1/2` for tomorrow and the day
after come from the same issue day as the training rows. History files are
immutable and `verify.py` only scores valid hours at least 3 days old. Notes:
`docs/forecast-phase3.md`.

Data: NOAA NCEI GHCNh; weather data by Open-Meteo.com (CC BY 4.0).

<!--
"But if we are to give everything its due, twice two makes five
is sometimes a very charming thing too."
— Fyodor Dostoevsky, Notes from Underground, trans. Constance Garnett
-->
