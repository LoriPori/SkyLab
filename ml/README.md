# SkyLab Forecast: `ml/` pipeline

Everything the forecast model does, in one folder: Phase 1–2 research
(baselines, LightGBM, single-shot test on H2 2026), Phase 3 daily publishing
(the 30-day same-hour correction that ships), Phase 2a (C4 — the frozen
candidate for Phase 2b), the post-2a automation (hourly IPMA observations
archive, weekly candidate refit), Phase 2b (historical gate and live shadow)
and Phase 2c-A (rolling conformal intervals).

Docs: `docs/model/forecast-phase2-report.md` (Phase 2), `docs/model/forecast-phase3.md`
(daily job), `docs/model/forecast-phase2a.md` (2a charter),
`docs/model/forecast-phase2a-plan.md` (2a plan, decisions D1–D15),
`docs/model/forecast-phase2a-report.md` (2a results, incl. §13 addendum),
`docs/model/forecast-phase2b-protocol.md` (2b/2c gates; C4 entry in §5),
`docs/model/forecast-phase2b-report.md` (2b historical gate and live shadow),
`docs/model/forecast-phase2c-report.md` (2c-A intervals and 2c-0/2c-B status),
`docs/model/skycast-v1.md` (model card for the shipping v1 rule).

## Phases 1–2 — research (shipping model is v1, baseline 2)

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

Phase 2 result (24 Dec 2026): **gate failed** — M1 beats raw GFS by 20.3 % /
20.9 % pooled and beats baseline 2 on the 7 seen stations (~14 %), but loses
to baseline 2 on the 12 unseen stations; G3 flagged (M0 does not beat raw on
unseen stations with history blanked). Per plan, the 30-day same-hour
correction ships; the grid stays GFS-only. Full report:
`docs/model/forecast-phase2-report.md`.

## Phase 3 — daily shipping job (v1, baseline 2 only)

Daily, also run by `.github/workflows/forecast.yml` at 23:30 UTC:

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

Phase 3 (25 Dec 2026): the daily job serves baseline 2 only — no LightGBM
booster is loaded and no 0.1° grid is published. `predict.py` reuses
`dataset.recent_bias` unchanged (cutoff `valid_time - (lead + 3)` days, 30-day
same-hour mean, min 10 samples) and falls back to raw GFS when the bias is
missing; it runs at 23:30 UTC so `previous_day1/2` for tomorrow and the day
after come from the same issue day as the training rows. History files are
immutable and `verify.py` only scores valid hours at least 3 days old. Notes:
`docs/model/forecast-phase3.md`.

## Phase 2a — C4 (frozen 25 Dec 2026; candidate for Phase 2b)

2a is research only: nothing in it is served. Its output is **C4**, a LightGBM
model on top of the v1 baseline (`y = obs − (gfs_temp + bias_30d_hour.fillna(0))`,
prediction `(gfs + bias_30d_hour.fillna(0)) + model`), one booster per lead,
41 features (WP5 block E5: multi-model, GFS fields, station-anchored, normals,
terrain, region). C4 is frozen in `artifacts_2a/recipe.json`
(`frozen: true`, `recipe_sha256 2122af6c…`, dataset `4de70fad…`, 24 stations,
LOSO skill **+15.26 % / +15.14 %** vs C0 on lead 1 / lead 2) and is what
Phase 2b §5 tests. Full numbers and caveats:
`docs/model/forecast-phase2a-report.md`.

Pipeline, in order (all from `ml/`):

```sh
uv run python stations_2a.py      # registry -> stations_2a.csv (25 stations) + artifacts_2a/stations_2a.json
uv run python probe_models_2a.py  # feature availability -> artifacts_2a/availability.json (--derive-only skips requests)
uv run python iem_asos.py         # LPPT via IEM ASOS -> data/raw_2a/iem/IEMLPPT_{2024,2025,2026}.parquet (--refresh)
uv run python fetch_2a.py         # Open-Meteo previous runs -> data/raw_2a/openmeteo/<id>_<model>.json (--wait on quota)
uv run python verify_fetch_2a.py  # fetch_report.json: parity, nulls, elevation
uv run python normals.py          # ERA5-Land/ERA5 hourly normals -> data/normals.parquet (--refresh, --no-wait)
uv run python terrain.py          # grid elevation, elev_diff, relief_5km -> stations_2a.csv
uv run python dataset_2a.py       # -> data/dataset_2a.parquet + artifacts_2a/dataset_2a.json (--normals, --anom-mode)
uv run python phase2a_experiments.py  # WP5 blocks E0-E6 LOSO (~33 min) -> artifacts_2a/experiments.json
uv run python train_2a.py         # WP6 grid selection + freeze (~30 min; --threads, --feature-block E5)
```

Re-fitting the frozen recipe with its own hyperparameters (no grid search,
~1 min):

```sh
uv run python train_2a.py --refit-from artifacts_2a/recipe.json --out-dir artifacts_2a/candidate
```

or the full local weekly pipeline (refresh → rebuild → publish):

```sh
uv run python weekly_retrain.py all            # needs Supabase env or FC_LOCAL_DIR
uv run python weekly_retrain.py publish        # refit only, from the current dataset
```

### Stations (`stations_2a.csv`)

25 rows: 19 `pt_live` (7 `role=train`, 12 `role=test` — the quarantined
unseen-12), 5 island `train` sites (Lajes `POI0000LPLA`, Madeira
`POI0000LPMA`, Ponta Delgada `POI0000LPPD`, Porto Santo `POMU0068524`, Santa
Maria `POMU0068515`; `region` azores/madeira) and `IEMLPPT` — Lisboa Portela,
recovered from the IEM ASOS archive (D12) because GHCNh has no usable hourly
parquet for it. So 13 train-role, 12 test-role. The four charter mainland
sites (Évora, Sintra, Alverca, Lisboa GHCNh) fail the ≥ 18 h/day rule and are
dropped (D6); LPPT was later added through IEM (24.0 / 23.8 / 23.9 h/day).

Caveat: IEM ASOS temperatures are whole-degree METAR values (±0.5 °C
quantisation), unlike the 0.1 °C GHCNh stations. `iem_asos.py` spaces requests
7 s apart (IEM rate limit), converts °F→°C, knots→m/s, inHg→hPa and derives RH
from T/Td; provenance and coverage go to `artifacts_2a/iem_lppt.json`.

### Dataset (`data/dataset_2a.parquet`)

- Current: 25 stations, **559,252 rows**, frame sha
  `00297ce78d90a0a9d44fec84702bfa36c4097ffc6ec8b6d7f44b10858355a418`, file sha
  `3f0a1d1f…`. Partitions: train 2024-02-04 → 12-31 (D8; ECMWF archive starts
  2024-02-04), select H1 2025, dev H2 2025 + 2026. H2 2025 and valid dates
  ≥ 2026-12-26 never enter training (`guards_2a.py`).
- The frozen C4 recipe was trained on the previous 24-station build
  (`4de70fad…`, 526,016 rows) and is unchanged by the rebuild (D12); the
  25-station dataset feeds only the weekly candidate.
- `anom_mode="issue_cutoff"` (D11): `obs_anom_lag1` / `nbr_anom` use
  `valid_time − (lead + 3) days`, the freshest observation published at issue
  time. `t_minus_3` is diagnostic only.
- Core features have no nulls; `obs_anom_lag1` ~0.2 % null on LPPT (finite
  94.8 % on the 24-station set), `nbr_anom` ~2.3 %.

### Normals and terrain

- `normals.py`: hourly 2 m T 2000–2020 at station coordinates from ERA5-Land
  (Open-Meteo archive API, downscaled to station elevation), 2-harmonic
  Fourier fit per UTC hour on a non-leap calendar (366 × 24 rows per station);
  210,816 rows total, 0 NaN. Global ERA5 is the per-station fallback where
  ERA5-Land's land mask is empty (Santa Maria `POMU0068515` only, `source="era5"`).
  Spot checks: Porto Jan 8.97 °C, Faro Jul 23.40 °C.
- `terrain.py`: `grid_elev` from the GFS grid (`elevation=nan` in the forecast
  API), `elev_diff = station − grid`, `relief_5km` = population sd of the
  90 m DEM on an 8-point 5 km ring (the 13 km GFS grid collapses the ring to
  one cell on islands).

### Artifacts (`artifacts_2a/`, committed except `*.txt` and `candidate/`)

| File | Content |
|---|---|
| `stations_2a.json` | registry coverage table, kept/excluded with reasons, IEM entry |
| `availability.json` | feature whitelist (probe output) — D3 |
| `iem_lppt.json` | IEM ASOS provenance, conversions, per-year coverage |
| `fetch_report.json` | per-file checks, null rates after start, parity vs v1 |
| `normals_2a.json` | sources per station, spot checks, licence, fallback |
| `dataset_2a.json`, `config.json` | row counts, dataset hash, anom mode |
| `experiments.json` | WP5 blocks E0–E6 (LOSO, CIs, per-set, gate flags) |
| `recipe.json` | **frozen C4**: features, params, rounds, hashes, audit tables |
| `c4_lead1.txt`, `c4_lead2.txt` | frozen boosters (tracked in git; sha in recipe) |

`phase2a_c4.py` is the issue-time predictor: it rebuilds features with the
same code path as training (`build_station_2a(..., with_partition=False)`),
verifies booster hashes, and refuses any recipe whose `frozen` is not true.
Tests: `test_phase2a.py` (guards/registry), `test_fetch_2a.py`,
`test_normals_2a.py`, `test_dataset_2a.py`, `test_experiments_2a.py`,
`test_train_2a.py`, `test_c4_2a.py`, `test_iem_asos.py`,
`test_ipma_archive.py`, `test_sync_cache.py`.

## Post-2a automation (added 25 Dec 2026, D12–D15)

Both workflows write to the Supabase `gfs` bucket with the existing
`SUPABASE_URL` / `SUPABASE_SERVICE_KEY` secrets (or `FC_LOCAL_DIR` locally).
Neither touches `fc/` (the shipping v1 payloads) or the frozen C4 recipe.

### Hourly IPMA observations archive (`.github/workflows/ipma-archive.yml`)

Runs at :17 UTC every hour (`workflow_dispatch` too):

```sh
uv run python ipma_archive.py   # fetch observations.json + stations.json, merge into ipma/
```

`api.ipma.pt/open-data/observation/meteorology/stations/observations.json` is
open (no key) but carries only the last 24 h; the job merges each payload into
one Parquet per UTC day so the window accumulates into a continuous archive:

```
ipma/observations/<YYYY-MM-DD>.parquet   one row per (station, UTC hour)
ipma/stations.json                       station metadata snapshot
ipma/latest.json                         last run, row counts, attribution
```

Fields: `temperatura_c`, `humidade_pct`, `vento_ms`, `vento_kmh`,
`id_direccao_vento`, `precipitacao_mm`, `pressao_hpa`, `radiacao`. The −99.0
sentinel becomes NULL; re-runs are idempotent (de-duplicated on
`station_id, time_utc`, last write wins). Attribution "Fonte: IPMA"; free for
non-commercial use with attribution. The archive starts 2026-12-25 (earlier
hours cannot be recovered). It is not yet a model input.

### Weekly candidate refit (`.github/workflows/train-weekly.yml`)

Mondays 03:15 UTC; manual dispatch with `refresh_observations` (default true)
and one-off `seed_cache` / `seed_and_retrain` inputs (`seed_cache` only seeds and
intentionally skips the retrain job; `seed_and_retrain` seeds then immediately
publishes a candidate). Flow: pull `ml/cache/inputs.tar.gz` → refresh
train-role observations → rebuild `dataset_2a.parquet` → run the test suite
(including `test_c4_2a.py::test_frozen_recipe_real_artifact_c4_predictions`,
which verifies the tracked frozen boosters against the recipe sha256) → refit both leads with the frozen C4
hyperparameters (`train_2a.refit_recipe`) → publish.

```
ml/candidates/<UTC stamp>/candidate.json   frozen=false, candidate_of=2122af6c…
ml/candidates/<UTC stamp>/c4_lead{1,2}.txt
ml/latest.json                             newest candidate summary
```

The candidate is never promoted: `phase2a_c4.load_recipe()` only accepts a
frozen recipe, and `artifacts_2a/recipe.json` is never modified by the job.
While the guards keep the training window closed (train 2024, select H1 2025),
a refit on unchanged data is byte-identical and acts as a determinism check.

Inputs cache (`sync_cache.py`, prefix `ml/` in the `gfs` bucket):

```sh
uv run python sync_cache.py push   # pack working tree -> ml/cache/inputs.tar.gz
uv run python sync_cache.py pull   # unpack ml/cache/inputs.tar.gz into ml/
```

The tarball holds `data/raw/ghcnh`, `data/raw_2a/openmeteo`,
`data/raw_2a/iem`, `data/normals.parquet`, `artifacts_2a/c4_lead{1,2}.txt`.
Seed it once by dispatching the workflow with `seed_cache=true` (downloads
GHCNh, Open-Meteo previous runs with quota waiting, IEM LPPT, builds normals;
~1–2 h); weekly runs pull it from then on. The bulky pre-normals downloads
(especially the 78 ERA5-Land span JSONs, ~110 MB) live in a separate
`ml/cache/seed_inputs.tar.gz` (`push-seed` / `pull-seed`), saved even if the
seed job fails, so a retry resumes instead of re-waiting on the hourly quota.
`normals.download_era5` also retries transient TLS/timeout errors with backoff.

Local end-to-end check on the 25-station dataset: 66 s, gate pass, LOSO skill
**+15.78 % / +15.37 %** vs C0 (L1/L2), LPPT held out +19.7 % / +19.8 %,
candidate sha `7324df77…`. With C4 frozen the shipped model does not change
until Phase 2b promotes a challenger.

## Phase 2b — historical gate and live confirmation (26 Dec 2026)

Executed the pre-registered protocol `docs/model/forecast-phase2b-protocol.md`
Part I. Full report: `docs/model/forecast-phase2b-report.md`; machine-readable
results: `artifacts_2b/scores_2b.json`.

**Outcome (H2 2025, scored once):** **C4 passes H1–H4** and advances to the
90-day live confirmation (valid 2026-12-26 → 2027-03-25, cutoff 2027-03-28).
C1 fails H2/H3; C2 fails H2 (9.31 % / 8.08 % vs 10 %); C3 is diagnostic only.
**Nothing changes in production**: baseline 2 (C0) stays shipped; `predict.py`
and `fc/` are untouched.

Files and commands:

```bash
uv run python stations_es.py          # 419 ES candidates -> 26 (18 es_train / 8 es_test)
uv run python fetch_2b.py --wait      # GFS previous-runs 2024-2025 for the 26 ES stations
uv run python dataset_2b.py           # data/dataset_2b.parquet (717,724 rows, 33 stations)
uv run python train_2b.py --threads 8 # C2 LOSO on H1 2025 -> artifacts_2b/config.json
uv run python dataset_2b_c4.py        # C4 H2 2025 rows (12 registered 2a stations)
uv run python phase2b_eval.py         # one-shot H2 2025 scoring -> scores_2b.json
uv run python phase2b_shadow.py issue --date 2026-12-25 --fetch
uv run python phase2b_shadow.py issue --date 2026-12-25 --fetch --publish
uv run python phase2b_shadow.py score --cutoff 2027-03-28 --store --publish
```

- `artifacts_2b/dataset_2b.json` (sha `a8d980fb…`), `config.json`
  (`c2_lead{1,2}.txt` shas `0a25c0d3…` / `4c00ae76…`), `loso_2b.json`,
  `scores_2b.json`, `daily_2b.parquet`, `dataset_2b_c4.json` (sha `d75fa89b…`),
  `stations_es.json`.
- C4 test rows: 7 PT `pt_seen` + 5 islands `island_unseen`; ES-test has no 2a
  features and the 12 PT test-only stations have almost no hourly GHCNh data
  before 2026, so neither can be scored by C4 on H2 2025 (interpretation logged
  in the protocol deviation log).
- `phase2b_shadow.py` computes C4/C0 for the 19 PT stations per issue day
  (parity exact: max diff 0.0 on the 2025-12-30 check day) and scores L1–L4.
  `.github/workflows/phase2b-shadow.yml` runs it daily at 23:45 UTC and
  publishes `ml/shadow_2b/{history/<date>.parquet,latest.json,live.json}`
  (`--publish`/`--store` for local runs with `FC_LOCAL_DIR`); it never touches
  `fc/`. The remaining 2b step is the 90-day read (cutoff 2027-03-28; one
  180-day extension possible under the protocol).

## Phase 2c-A — rolling conformal intervals (26 Dec 2026)

`ml/phase2c_intervals.py` implements the §2c.5 rule as a pure function of
verified history: daily mean `y` (≥ 6 observed hours, amendment logged in the
protocol §2c.14) and `ŷ` (24 C0 hours, ≥ 18 valid), `s = |y − ŷ|`, pooled
`q = ⌈(n+1)(1−α)⌉`-th smallest score of the 30 most recent verified days over
the 19 stations (`n ≤ 570`), interval `[ŷ − q, ŷ + q]`, no interval when
`n < 300`; α = 0.2 primary, 0.1 secondary. `predict.py` attaches an optional
top-level `intervals` array to `fc/latest.json`; `verify.py` scores published
intervals into an optional `intervals` block keyed by lead in
`fc/scores.json` (`n, cov, width, is, cov_day_q10, cov_day_q90, oi, cr,
longest_run, by_station`, plus 90 % metrics). `v` stays 1 and the worker needs
no change. Full report: `docs/model/forecast-phase2c-report.md`.

```bash
uv run python phase2c_intervals.py freeze-static   # artifacts_2c/static_q.json
uv run pytest test_phase2c.py -q                   # 12 tests
uv run python predict.py                           # latest/history gain intervals
uv run python verify.py                            # scores.json gains intervals
```

- `artifacts_2c/static_q.json` (frozen 2026-12-26, 2c-dev 2026-07-01 →
  2026-12-21, 19 stations, daily mean): α = 0.2 q80 = 1.4667 / 1.6186 °C and
  α = 0.1 q90 = 1.9366 / 2.0653 °C (lead 1 / lead 2); rolling-30d 2c-dev
  `q_ref` = 1.4535 / 1.6181 °C. This is the A2 width reference and the revert
  fallback.
- Deviation (2026-12-26, before any confirm issue): GHCNh 2026 reports 14 of
  the 19 stations only every 3 hours (≈ 8 h/day), so the protocol's ≥ 18 valid
  observed hours left 5 stations and `n = 151 < 300`; the observed daily mean
  now requires ≥ 6 valid hours. The §2c.2 exploratory table (width 4.17 °C)
  was computed on hourly station-hours, not the daily mean; the static
  reference above is recomputed on the daily target. Both logged in protocol
  §2c.14.
- Calibration history seeded 2026-12-27 (`seed_2c_history.py --check-parity
  --publish`): 29 deterministic replay issues 2026-11-21 → 12-19 uploaded with
  `upsert=false`, exact parity on 12-25 (912 rows, 0.0000 °C). First live issue
  with `intervals` is 2026-12-28; confirm window 2026-12-28 → 2027-03-27,
  cutoff 2027-03-30 (2-day shift under §2c.5).
- Confirm window: 2026-12-28 → 2027-03-27 (cutoff 2027-03-30). Gates A1–A3
  (coverage bands, width ≤ 1.05 × static q, no station < 0.65 with ≥ 30 days);
  A4 IS vs static/rolling/ACI/PID reported at the 90-day read. Tripwire: two
  consecutive 30-day blocks outside [0.72, 0.88] → report/review; revert to
  the 2c-dev static q.
- Readout tooling: `phase2c_live.py --store --write-report` evaluates A1–A4
  strictly on confirm-window dates (never on seeded warm-up days), runs the
  tripwire block check, prints 2b L1–L4 status and writes
  `docs/model/forecast-phase2c-live.md`; `cutover_c4.py` is a dormant C4
  promotion script (inert until `promotion_ready: true` **and** `--execute`),
  tagging the first C4 issue `C2@D` with a 30-day interval warm-up (§2c.9).

## Rules built in

- Recent-bias features stop 3 days before the forecast is issued
  (`valid_time − (lead + 3)`); anomaly-lag features use the same cutoff (D11).
- 2a guards (`guards_2a.py`): the 12 `role=test` stations, H2 2025 and valid
  dates ≥ 2026-12-26 are forbidden in any training frame; `assert_trainable`
  raises on them. Train starts 2024-02-04 (D8).
- Test-only stations contribute rows only from July 2026 in the Phase 1–3
  dataset; in 2a they never enter training at all.
- An observation must lie within 10 minutes of the hour.
- `coast_km` is a static station feature (ablation showed a negligible effect).
- Determinism: seed 42, fixed threads; two runs of `dataset_2a.py` give the
  same hash, two runs of `train_2a.py` give byte-identical models.
- `train.py` never reads the test partition; `evaluate.py` is the only reader.
- Two Phase 2 models per lead: M1 with the recent-bias columns, M0 without (a
  point between stations has no history). M1 is also scored with the bias
  columns blanked, as a grid proxy.
- 2a feature whitelist: only variables confirmed in `availability.json` (D3);
  8 GFS fields, 2 m T from ECMWF IFS 0.025° and ICON (EU on mainland/Madeira,
  global on Azores). 850 hPa, low/mid/high cloud and soil moisture are not
  features.
- Model-file integrity (`model_guard.py`): before `lgb.Booster(model_file=...)`,
  verify the pinned SHA-256 when present and validate all tree child/split
  arrays and topology (CVE-2026-92786 has no patched LightGBM release; SHAP /
  `pred_contrib=True` is never used). See `SECURITY.md`.

## Data and licences

NOAA NCEI GHCNh (public domain); Open-Meteo previous-runs and archive APIs
(CC BY 4.0, non-commercial free tier; weather data by Open-Meteo.com);
Copernicus ERA5-Land / ERA5 via Open-Meteo (attribution required); Iowa
Environmental Mesonet ASOS archive — NOAA/NWS routine METARs, US Government
public domain, cite NOAA/NWS and IEM; IPMA open observations — "Fonte: IPMA",
free for non-commercial use with attribution, no raw redistribution. The site
is non-commercial; revisit the Open-Meteo licence if that changes.

Data: NOAA NCEI GHCNh; weather data by Open-Meteo.com (CC BY 4.0).

<!--
"But if we are to give everything its due, twice two makes five
is sometimes a very charming thing too."
— Fyodor Dostoevsky, Notes from Underground, trans. Constance Garnett
-->
