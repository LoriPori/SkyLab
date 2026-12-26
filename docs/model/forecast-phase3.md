# SkyLab Forecast — Phase 3 (automation)

25 December 2026. Status: live — first issue 2026-12-25 16:39 UTC (912 rows,
302 fallbacks, `fc/latest.json`). The worker `/fc/*` routes were deployed on
26 December 2026 and proxy the whole JSON body (the landing still falls back
to the public bucket if the worker is unavailable). Phase 2c-A (26 Dec 2026)
adds optional `intervals` objects to `latest.json` and `scores.json`; `v`
stays 1 and the Phase 3 fields are unchanged.

## What Phase 3 is

The plan's Phase 3: a daily Action predicts for the stations, scores earlier
forecasts once observations arrive, and saves every forecast before its outcome
is known. Phase 2 narrowed what the job may serve:

- **Stations only, baseline 2 only.** The 30-day same-hour bias
  (`bias_30d_hour`) is added to raw GFS; when it is missing the forecast is raw
  GFS. No LightGBM booster is loaded. No 0.1° grid is published (G3 flagged).
- **No fitting anywhere.** The job is deterministic arithmetic; retraining
  stays manual (`ml/train.py`) and the H2 2026 test set is not touched.
- **No IPMA.** Observations come from NOAA GHCNh, whose ~3–4 day lag the rule
  already assumes.

## Daily flow

```
23:30 UTC, GitHub Actions (.github/workflows/forecast.yml)
  predict.py
    GHCNh 2026 parquet (per station)  +  Open-Meteo previous runs
    (past_days=35, forecast_days=3, previous_day1/2, &elevation=)
      -> dataset.recent_bias() unchanged
      -> tomorrow (lead 1) and the day after (lead 2), 24 h each
      -> history/<date>.json  (written once, never rewritten)
      -> latest.json          (mirror of the newest history file)
  verify.py
    reads history/*.json (last 34 issue days) from storage
    fetches GHCNh, keeps rows valid >= 3 days ago inside the 30-day window
      -> scores.json  (overall, per station, per local day; recomputed each run)
```

Running at 23:30 UTC means all of the day's GFS runs exist, so
`_previous_day1` for tomorrow's hour *h* is the forecast issued today at hour
*h* (24 h lead) and `_previous_day2` for the day after is 48 h — the same
issue-day mapping as the training rows. `predict.py` reuses
`dataset.load_forecast`, `dataset.load_observations` and `dataset.recent_bias`
verbatim, so the live path cannot drift from the evaluated one.

## Storage and endpoints

Same public Supabase bucket as the GFS tiles (`gfs`), prefix `fc/`
(`SUPABASE_BUCKET`, `FC_PREFIX` override; `FC_LOCAL_DIR` swaps the store for a
folder). The worker derives the base from `GFS_BASE + "/fc"`; `FC_BASE`
overrides it. No new secret or Cloudflare variable is required.

| Key | Written | Worker route | Cache |
|---|---|---|---|
| `fc/history/<YYYY-MM-DD>.json` | once per issue day | — | immutable |
| `fc/latest.json` | every predict run | `GET /fc/latest` | 5 min |
| `fc/scores.json` | every verify run | `GET /fc/scores` | 5 min |

`latest.json` (145 KB for a full day):

```json
{"v":1,"issue":"2026-12-25","generated_at":"2026-12-25T23:32:10Z",
 "method":"bias_30d_hour","leads":[1,2],
 "stations":[{"id":"POI0000LPBJ","name":"Beja","lat":38.079,"lon":-7.932,
   "lead":1,"valid_time":"2026-12-26T00:00","gfs":8.7,"bias":-0.77,
   "temp":7.93,"fallback":false}, ...]}
```

912 rows = 19 stations × 2 leads × 24 hours. `bias: null` and `fallback: true`
mean raw GFS was used. `scores.json` carries `cutoff`, `scored_until`,
`overall.lead1` / `overall.lead2` (`n`, `mae_gfs`, `mae_skylab`, `bias_gfs`,
`bias_skylab`, `skill`, `days`, `losing_days`), `daily` (`date`, `lead`, same
metrics — the landing chart series) and `stations` (`id`, `name`, `lead`,
`n`, `mae_gfs`, `mae_skylab`, `skill`). Until observations exist both are
valid JSON with empty `overall` / `daily` / `stations`, so the app can treat
"not yet scored" as a normal state.

**2c-A addendum (26 Dec 2026).** `latest.json` gains an optional top-level
`intervals` array (`station_id`, `lead`, `date`, `mean`, `lo80`, `hi80`,
`lo90`, `hi90`) and `scores.json` gains an optional `intervals` object keyed
by `lead1` / `lead2` (`n`, `days`, `cov`, `width`, `is`, `cov_day_q10`,
`cov_day_q90`, `oi`, `cr`, `longest_run`, `longest_run_null95`, `cov90`,
`width90`, `is90`, `start`, `end`, `by_station`). Both are written by
`ml/predict.py` and `ml/verify.py` through `ml/phase2c_intervals.py`; the
Phase 3 fields and `v = 1` do not change. Details:
`docs/model/forecast-phase2c-report.md`.

## Files

| File | Change |
|---|---|
| `ml/publish.py` | new — Supabase Storage client + `LocalStore`, same pattern as `PYTHON/gfs_tiles.py` |
| `ml/predict.py` | new — daily baseline-2 forecast, immutable history, `latest.json` |
| `ml/verify.py` | new — 30-day verification → `scores.json` |
| `ml/test_phase3.py` | new — 7 tests (bias rule parity, fallback, payload, immutability, scoring, empty store) |
| `.github/workflows/forecast.yml` | new — daily 23:30 UTC, `contents: read`, uv, predict then verify |
| `cloudflare/worker.js` | `/fc/latest` and `/fc/scores` → `forecastRoute()` |
| `ml/README.md` | Phase 3 run order, rules and storage notes |

## Validation (25 Dec 2026, real data)

- `uv run pytest -q` → **27 passed** (20 Phase 1–2 + 7 Phase 3).
- `predict.py --refresh` into a local store: all 19 stations fetched, **912
  rows**, 145,714 bytes, issue 2026-12-25, valid hours 2026-12-26 00:00 →
  2026-12-27 23:00. 302 rows fell back to raw GFS: Beja, Porto, Faro, Montijo
  and Monte Real had none; Cascais (daytime only, 18) and Ovar (partial, 24)
  and the 12 test-only stations (GHCNh source 412, irregular reporting, 20–22
  each) had hours whose hour-of-day had fewer than 10 samples in the last 30
  days — exactly the training rule's `min_periods=10` behaviour, and the same
  fallback the Phase 2 baseline was scored with.
- **Live math equals training math on real data:** `station_forecast` on the
  training fetch (issue day 2026-12-19) reproduced `dataset.parquet`'s
  `bias_30d`, `bias_30d_hour` and `gfs_temp` exactly for Beja, Porto, Faro,
  Coimbra, Portalegre and Porto Serra do Pilar.
- **`verify.py` equals Phase 2 scoring:** with a temporary history backfilled
  from `artifacts/predictions.parquet` and real GHCNh observations, the 30-day
  window ending 2026-12-22 (scored through 2026-12-21, 30 issue days) gave
  lead 1 `n=7131`, MAE GFS 1.4334 / SkyLab 1.3288 (skill 7.3 %, 9 losing days)
  and lead 2 `n=7131`, 1.5135 / 1.3969 (7.7 %, 7 losing days). Phase 2's
  `predictions.parquet` on the same rows gives 1.4334 / 1.3288 and
  1.5135 / 1.3970 (the 0.0001 is the payload's 2-decimal rounding).
- `node --check cloudflare/worker.js` passes.
- The backfill was a test fixture only; nothing backfilled is published. The
  live `scores.json` starts empty and fills as observations arrive.

## To go live

1. Commit `ml/publish.py`, `ml/predict.py`, `ml/verify.py`,
   `ml/test_phase3.py`, `ml/README.md`, `docs/model/forecast-phase3.md`,
   `.github/workflows/forecast.yml` and `cloudflare/worker.js`; push.
2. Run **Forecast — daily predict and score** once via *workflow_dispatch*
   (or wait for 23:30 UTC). Check the run log and
   `curl https://<worker>/fc/latest`.
3. Deploy the worker (`wrangler deploy` in `cloudflare/`) so `/fc/latest` and
   `/fc/scores` exist; no new variables needed. **Done 26 December 2026**; the
   worker proxies the whole JSON body (including the additive 2c-A `intervals`).
4. After ~4 days `scores.json` has its first rows; after 30 days it covers the
   full window.

## Open points

- The scheduled workflow is disabled by GitHub after 60 days without repo
  activity, like the other cron jobs; a commit or manual run re-enables it.
- GHCNh has been running ~4 days behind at hour level (newest report 2026-12-21
  19:00 on 25 Dec), so the newest day of the window scores a day or two late;
  `verify.py` recomputes from scratch and picks it up automatically.
- Phase 4 (landing section) is implemented (`docs/model/forecast-phase4.md`);
  the worker `/fc/*` routes were deployed on 26 December 2026.
- Phase 2c-A (26 Dec 2026) adds optional `intervals` to `latest.json` and
  `scores.json` through `ml/phase2c_intervals.py`; the confirm window and
  gates are in `docs/model/forecast-phase2c-report.md`.

## Related automation (25 December 2026)

Phase 2a and its post-2a workflows run beside this daily job and do not change
what it serves:

- **C4** (`ml/artifacts_2a/recipe.json`, `recipe_sha256 2122af6c…`) is the
  frozen Phase 2a challenger for Phase 2b; `predict.py` does not load any
  LightGBM booster and serves baseline 2 only.
- `.github/workflows/train-weekly.yml` (Mondays 03:15 UTC) rebuilds
  `dataset_2a.parquet` from cached inputs and refits C4 with frozen
  hyperparameters, publishing a candidate (`frozen=false`) under `ml/` in the
  `gfs` bucket; it never modifies `recipe.json` or anything under `fc/`.
- `.github/workflows/ipma-archive.yml` (hourly at :17 UTC) archives the open
  IPMA `observations.json` (last 24 h) under `ipma/`; `verify.py` still scores
  against GHCNh only.

Details: `docs/model/forecast-phase2a-report.md` §13 and `ml/README.md`.

<!--
"Delay is the deadliest form of denial."
— C. Northcote Parkinson
-->
