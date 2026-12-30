# SkyCAST v1 — technical model card

| | |
|---|---|
| **Model** | SkyCAST v1.0.0 — 30-day same-hour bias correction of GFS 2 m temperature |
| **Task** | 24 h and 48 h point forecast of hourly 2 m air temperature at 19 Portuguese stations |
| **Status** | released; serving daily since 2026-12-25 16:39 UTC. Phase 2b historical gate (H2 2025, 26 Dec 2026): C4 passes H1–H4 (+24.72 % / +24.13 %); C4 advances to the 90-day live confirmation (2026-12-26 → 2027-03-25, cutoff 2027-03-28; daily shadow workflow); v1 remains shipped. Phase 2c-A (26 Dec 2026): optional rolling 30-day conformal intervals added to `fc/latest.json` and `fc/scores.json` (daily mean, α = 0.2 / 0.1); point forecast unchanged. Phase 2c-0 (26 Dec 2026): G5 fails, 2c-B stopped; only 2c-A ships. Phase 2d (30 Dec 2026): **COMPLETE — null** (GEFS ensemble spread B4 adds nothing; no 2d-A window). Phase 2e (30 Dec 2026): pre-registered risk-flag protocol on the unchanged 2c-A interval (frozen, no confirm data; shadow window opens 2027-01-16; flag not shipped) |
| **Owner** | SkyLab (personal project, non-commercial) |
| **Card** | version 1.5 (technical revision), 30 December 2026 |
| **Source of truth** | this file, `docs/model/forecast-phase2a.md`, `docs/model/forecast-phase2a-plan.md`, `docs/model/forecast-phase2a-report.md`, `docs/model/forecast-phase2b-protocol.md`, `docs/model/forecast-phase2b-report.md`, `docs/model/forecast-phase2c-report.md`, `docs/model/forecast-phase2d-protocol.md`, `docs/model/forecast-phase2d-readout.md`, `docs/model/forecast-phase2e-protocol.md`, `docs/model/skycast-model-brief.md`, `docs/model/forecast-phase2-report.md`, `docs/model/forecast-phase3.md`, `docs/model/forecast-phase4.md`, and the `ml/` code |

**Abstract.** SkyCAST v1 is a location estimator: for a station *s*, lead *ℓ*
and UTC hour *h* it adds to the raw GFS 2 m temperature the mean error GFS
made at that station and that hour over the 30 verified days preceding the
issue, and falls back to raw GFS when that cell has fewer than 10 samples. It
has no learned parameters. On the single-shot test (2026-07-01 → 2026-12-21,
53,481 rows per lead) it reaches 1.308 °C MAE at 24 h and 1.393 °C at 48 h
against 1.655 / 1.728 °C for raw GFS (skill 21.0 % / 19.4 %). A LightGBM
challenger trained on the same rows was rejected by the pre-registered gate
because it lost to this rule at the 12 stations it had never seen. The card
specifies the estimator, the data lineage, the evaluation design, the failure
modes and the change-control rules; §4.6 and §4.7 report the two subgroups
where the rule does not win.

**Post-v1 note (25–26 December 2026).** Phase 2a finished on 25 December: its
frozen recipe **C4** (LightGBM on top of this rule, 41 features, 12 train-role
stations) beats C0 = v1 on leave-one-station-out dev by +15.26 % / +15.14 %
(lead 1 / lead 2). On 26 December the pre-registered Phase 2b historical gate
on H2 2025 was scored once: **C4 passed H1–H4** (+24.72 % / +24.13 % pooled,
+29.17 % seen, +14.39 % islands, every station better than C0), while C1 and C2
failed. C4 therefore advances to the **90-day live confirmation**
(2026-12-26 → 2027-03-25, cutoff 2027-03-28; daily shadow workflow
`.github/workflows/phase2b-shadow.yml`); it is **not** promoted yet. v1
remains the shipped model and every rule in this card is unchanged; C4, the
25th station (Lisboa Portela via IEM ASOS), the hourly IPMA observations archive
and the weekly candidate refit are recorded here only for lineage (§6.2,
Annex A). Also on 26 December **Phase 2c-A** shipped: an optional rolling
30-day conformal interval for the daily mean (`fc/latest.json` → `intervals`,
`fc/scores.json` → `intervals`; α = 0.2 / 0.1; additive, `v` stays 1; point
forecast unchanged; see §5.3 and Annex A/C). Full results:
`docs/model/forecast-phase2b-report.md` and
`docs/model/forecast-phase2c-report.md`.

---

## 0. Notation, definitions and conventions

### 0.1 Symbols

| Symbol | Meaning |
|---|---|
| `s` | station, `s ∈ S`, 19 stations |
| `ℓ` | lead in days, `ℓ ∈ {1, 2}` (24 h, 48 h) |
| `h` | UTC hour of day, `h ∈ {0, …, 23}` |
| `t` | valid date (local day, `Europe/Lisbon`) |
| `i` | issue day, `i = t − ℓ` |
| `y_{s,t,h}` | observed 2 m temperature, °C, GHCNh, after QC (§2.2) |
| `f^{(ℓ)}_{s,t,h}` | GFS 2 m temperature for valid time `(t,h)` at lead `ℓ` |
| `e^{(ℓ)}_{s,t,h}` | error `y − f` |
| `b̂^{(ℓ)}_{s,h}(t)` | the bias estimate used for valid day `t` |
| `ŷ^{(ℓ)}_{s,t,h}` | SkyCAST value `f + b̂` (or `f` on fallback) |
| `c` | cutoff day, `c = t − ℓ − 3` |
| `W(c)` | window, `{c − 29, …, c}`, 30 days |
| `n_{s,h}` | number of defined errors in the window at hour `h` |
| `m` | minimum cell size, `m = 10` |
| `L` | observation lag, `L = 3` days |
| `σ_e` | standard deviation of `e` |
| `ρ_1` | lag-1 autocorrelation of a daily series |

All temperatures are °C. Hours are UTC throughout; local days are used only
for daily aggregation and for the daily scoring table.

### 0.2 The estimator, formally

For station `s`, lead `ℓ`, valid day `t`, hour `h`:

```
e^{(ℓ)}_{s,d,h} = y_{s,d,h} − f^{(ℓ)}_{s,d,h}          for d ∈ W(c),  c = t − ℓ − 3
n_{s,h}(t)      = |{ d ∈ W(c) : e^{(ℓ)}_{s,d,h} is defined }|
b̂^{(ℓ)}_{s,h}(t) = (1 / n) · Σ_{d ∈ W(c)} e^{(ℓ)}_{s,d,h}      if n ≥ m, else undefined
ŷ^{(ℓ)}_{s,t,h}  = f^{(ℓ)}_{s,t,h} + b̂^{(ℓ)}_{s,h}(t)         if defined
                 = f^{(ℓ)}_{s,t,h}                             otherwise  (fallback)
```

Two details that matter:

- **The error series is lead-specific.** `e` is built per lead, and the cutoff
  moves with the lead (`c = t − ℓ − 3`), so the same valid day uses different
  history at 24 h and 48 h. The two leads never share a bias estimate.
- **The cell is a station-hour cell.** `b̂` is indexed by `h`; the 30-day
  window contributes at most one sample per day per hour, so `n ≤ 30`
  (in practice `n ≈ 30 · coverage`). The implementation is a 30-day rolling
  mean on the hourly series grouped by hour-of-day with `min_periods = 10`
  (`ml/dataset.py`, `recent_bias`).

### 0.3 Normative language

**MUST**, **MUST NOT**, **SHOULD** follow RFC 2119. Statements in §1.3, §5.5
and §5.6 are normative for any deployment of SkyCAST v1.

---

## 1. Purpose and intended use

### 1.1 Problem statement

Given `(s, ℓ, h, t)` and the issue-time information `I_i` (observations up to
`i − L`, forecasts issued at `i`), estimate the conditional location

```
m(s, ℓ, h, t) = E[ y_{s,t,h} | I_i ]
```

with the loss of interest being absolute error. v1 uses the decomposition

```
m ≈ f + b,     b = E[ y − f | s, h, ℓ, window ]
```

and estimates `b` by its window mean. It estimates a *location only*: the
conditional scale and shape of `y − f` are outside the v1 output (§5.3).

The design assumption is that GFS error at a fixed station and hour is
approximately stationary over a 30-day window and that the station's own
recent history is the cheapest unbiased estimate of it. This is a bias
correction, not a downscaling model: it cannot correct an error that is not
persistent at the station-hour scale.

### 1.2 Approved use cases

| Use | User | Constraint |
|---|---|---|
| Station forecast card on the SkyLab landing page (24 h / 48 h, daily mean of 24 hours, next to raw GFS and the correction) | site visitors | display only |
| Public accuracy record (`fc/scores.json`, 30-day rolling) | visitors, auditors | read-only, recomputed daily |
| Baseline and benchmark for Phase 2b challengers | developer | must be scored on identical rows |
| Teaching / research example of bias correction and pre-registered gates | anyone | attribution |

### 1.3 Out-of-scope scenarios

| Scenario | Why out of scope | What would be required |
|---|---|---|
| Severe-weather warnings, alerts, thresholds | no probabilistic output, no severity logic, 48 h horizon | a dedicated warning product with its own validation |
| Aviation, marine, road, agriculture, health, energy decisions | liability; error of ±2 °C is material; no interval | interval + decision-specific validation (Phase 2c and beyond) |
| The map / radar temperature layer | no corrected grid exists; the grid stays GFS-only (Phase 2 gate G3 flagged) | a pre-registered grid evaluation |
| Stations outside the 19 | no history, no metadata, no verification | onboarding + history |
| Horizons beyond 48 h, sub-hourly values, daily max/min | not estimated; the payload has hourly rows but the product is the daily mean | new model per target |
| Climate trends or attribution | a 30-day rolling correction is not a climate record | none — do not use |
| Commercial redistribution | licence is non-commercial (§5.5) | paid data plans and a terms review |

### 1.4 Target users

Site visitors in Portugal (PT/EN); the developer maintaining the pipeline;
auditors and reviewers checking the claims against the repository.

### 1.5 System context

```
GHCNh ──┐
        ├─► predict.py ──► fc/history/<date>.json (immutable) ──► fc/latest.json ──► worker /fc/latest ──► landing
Open-Meteo ─┘                    │
                                 └─► verify.py ◄── GHCNh ──► fc/scores.json ──► worker /fc/scores ──► landing
```

SkyCAST v1 is the point forecast inside a larger system. Phase 2a (completed
25 December 2026) produced the frozen recipe **C4** — `ml/artifacts_2a/recipe.json`,
`recipe_sha256 2122af6c…`, issue-time predictor `ml/phase2a_c4.py` — which
Phase 2b tests as a challenger under its own gates; the Phase 2b gate decides
promotion; the Phase 2c layer adds intervals and ex-ante risk. None of those
changes v1 until its own protocol passes. Two post-2a automations run beside
the daily job and never touch `fc/`: the hourly IPMA observations archive
(`.github/workflows/ipma-archive.yml`, Supabase prefix `ipma/`) and the weekly
candidate refit (`.github/workflows/train-weekly.yml`, prefix `ml/`), which
publishes `frozen=false` candidates that are never promoted automatically.

---

## 2. Data lineage

### 2.1 Sources

| Source | Product | Access | Licence | Latency | Period | Role |
|---|---|---|---|---|---|---|
| NOAA NCEI | GHCNh hourly, per station parquet | `ml/fetch.py`; live in `predict.py` / `verify.py` | public domain (US Government) | ~3–4 days at hour level | 2024–2026 | observations, verification |
| Open-Meteo | Previous Runs API, `temperature_2m_previous_day1/2` | `previous-runs-api.open-meteo.com` | non-commercial free tier, attribution | hours (runs at 00/06/12/18 UTC) | 2024-01-19 → present | the forecast being corrected |
| Natural Earth | 1:10m coastline | one-off (`ml/coast.py`) | public domain | static | — | `coast_km` (not used by v1; kept for v2) |
| SkyLab | `ml/stations.csv` | repository | — | static | — | station identity, geometry, role |
| Supabase Storage | bucket `gfs`, prefix `fc/` | `ml/publish.py` | — | write on issue | — | published payloads |
| Cloudflare Worker | `/fc/latest`, `/fc/scores` | `cloudflare/worker.js` | — | 5 min cache | — | read path |
| Iowa Environmental Mesonet | ASOS hourly METAR archive (`asos.py`, `report_type=3`) | `ml/iem_asos.py` | NOAA/NWS METAR, US Government public domain; cite NOAA/NWS and IEM | 2024-01-01 → present | 2024–2026 | **not used by v1** — observations for the 25th station `IEMLPPT` (Lisboa Portela) in the 2a registry and the weekly candidate (D12) |
| IPMA | open `observations.json` + `stations.json` | `ml/ipma_archive.py` (hourly workflow) | IPMA open data, non-commercial with attribution ("Fonte: IPMA") | last 24 h per call | from 2026-12-25 | **not used by v1** — hourly archive under `ipma/` for future work (D13) |
| Supabase Storage | bucket `gfs`, prefixes `ipma/`, `ml/` | `ml/ipma_archive.py`, `ml/sync_cache.py`, `ml/weekly_retrain.py` | — | hourly / weekly | — | IPMA archive, training-input cache, weekly candidates — **not read by v1** |

### 2.2 Observations: GHCNh

Parsing and QC, in order (`load_observations` in `ml/dataset.py`):

1. Read the per-station-year parquet files, union by name.
2. `ts = TRY_CAST("DATE" AS TIMESTAMP)`, `temp = TRY_CAST(temperature AS DOUBLE)`.
3. Keep `−30 ≤ temp ≤ 50`.
4. Bin each report to the hour: `hour = date_trunc('hour', ts + 30 min)`.
5. Keep reports with `|ts − hour| ≤ 600 s` (nearest report within 10 minutes
   of the hour).
6. If several reports fall in the same bin, keep the one closest to the hour,
   then the earliest.
7. Index by hour; the series is reindexed to a gap-free hourly index before
   any rolling computation.

Coverage (valid hours per station-year; 2024 has 8,784 hours, 2025–2026 have
8,760):

| Station | Role | 2024 | 2025 | 2026 | 2026 coverage |
|---|---|---|---|---|---|
| Beja | train | 8,660 | 8,687 | 8,392 | 95.8 % |
| Porto Pedras Rubras | train | 8,725 | 8,696 | 8,411 | 96.0 % |
| Faro | train | 8,718 | 8,632 | 8,402 | 95.9 % |
| Montijo | train | 8,394 | 8,330 | 7,858 | 89.7 % |
| Monte Real | train | 8,367 | 8,327 | 7,450 | 85.0 % |
| Cascais | train | 5,287 | 5,318 | 5,292 | 60.4 % (daytime only) |
| Ovar | train | 5,081 | 5,915 | 4,966 | 56.7 % (partial) |
| Coimbra Cernache | test | — | — | 4,304 | 49.1 % |
| Portalegre | test | — | — | 4,543 | 51.9 % |
| Porto Serra do Pilar | test | — | — | 5,536 | 63.2 % |
| Penhas Douradas | test | — | — | 5,141 | 58.7 % |
| Lisboa Geofísico | test | — | — | 4,638 | 52.9 % |
| Castelo Branco | test | — | — | 4,559 | 52.0 % |
| Bragança | test | — | — | 4,472 | 51.1 % |
| Vila Real | test | — | — | 4,599 | 52.5 % |
| Viana do Castelo | test | — | — | 4,640 | 53.0 % |
| Sagres | test | — | — | 4,263 | 48.7 % |
| Viseu | test | — | — | 4,252 | 48.5 % |
| Sines Montes Chaos | test | — | — | 4,661 | 53.2 % |

The 12 test-only stations have roughly half the hourly coverage of the train
stations, which is the operational form of "GHCNh source 412, irregular
reporting" reported in Phase 2. Consequence for the estimator: the same-hour
cell holds `n ≈ 30 · coverage`, i.e. ~29 samples at a dense train station but
~15 at a test station — see §3.2 for the standard error this implies.

### 2.3 Forecasts: GFS via Open-Meteo Previous Runs

Request (per station, per run):

```
past_days=35, forecast_days=3, timezone=UTC
hourly = temperature_2m_previous_day1, temperature_2m_previous_day2,
         relative_humidity_2m_previous_day1/2, wind_speed_10m_previous_day1/2,
         cloud_cover_previous_day1/2, pressure_msl_previous_day1/2
latitude, longitude = station coordinates;  elevation = station elevation
```

- `_previous_day1` is the value predicted 24 h before valid time,
  `_previous_day2` 48 h before — i.e. the run issued on day `t − ℓ` at the
  same UTC hour.
- The job runs at 23:30 UTC, when all of the day's GFS runs exist, so the
  `_previous_day1` value for tomorrow's hour *h* is the forecast issued today
  at hour *h*. That reproduces the issue-day mapping of the training rows
  exactly (Phase 3 validation).
- `elevation` asks the provider to downscale the model's 2 m temperature to the
  station elevation using a high-resolution DEM; the returned value is already
  adjusted, so `f` is "GFS at station height", not "GFS at grid height".
  Residual representativeness error (siting, local terrain, land use) remains
  and is part of what `b̂` absorbs.
- Only GFS is requested. ECMWF IFS, ICON-EU and ensemble members are Phase 2a
  inputs (C4 uses ECMWF IFS and ICON; ensemble members were deferred), not
  part of v1.

### 2.4 Station inventory

| GHCNh id | ICAO | Name | Lat | Lon | Elev (m) | coast_km | Role | Note |
|---|---|---|---|---|---|---|---|---|
| POI0000LPBJ | LPBJ | Beja | 38.079 | −7.932 | 193.9 | 70.2 | train | |
| POMU0068545 | LPPR | Porto Pedras Rubras | 41.230 | −8.680 | 79.0 | 3.3 | train | |
| POMU0068554 | LPFR | Faro | 37.020 | −7.920 | 37.0 | 1.3 | train | |
| POI0000LPMT | LPMT | Montijo | 38.704 | −9.036 | 14.0 | 0.8 | train | |
| POI0000LPMR | LPMR | Monte Real | 39.831 | −8.887 | 57.0 | 9.0 | train | |
| POI0000LPCS | LPCS | Cascais | 38.725 | −9.355 | 99.1 | 3.8 | train | daytime only |
| POI0000LPOV | LPOV | Ovar | 40.916 | −8.646 | 17.1 | 2.5 | train | partial |
| POM00008548 | LPCO | Coimbra Cernache | 40.150 | −8.467 | 179.0 | 27.2 | test | |
| POM00008571 | — | Portalegre | 39.283 | −7.417 | 590.0 | 118.0 | test | |
| POM00008546 | — | Porto Serra do Pilar | 41.133 | −8.600 | 100.0 | 4.3 | test | |
| POM00008568 | — | Penhas Douradas | 40.417 | −7.550 | 1388.0 | 94.5 | test | |
| POM00008535 | — | Lisboa Geofísico | 38.717 | −9.150 | 95.0 | 1.3 | test | |
| POM00008570 | — | Castelo Branco | 39.833 | −7.483 | 384.0 | 115.8 | test | |
| POMU0068575 | LPBG | Bragança | 41.820 | −6.670 | 718.0 | 168.4 | test | |
| POMU0068566 | LPVR | Vila Real | 41.320 | −7.730 | 479.0 | 79.0 | test | |
| POM00008551 | — | Viana do Castelo | 41.633 | −8.800 | 48.0 | 1.7 | test | |
| POM00008533 | — | Sagres | 37.000 | −8.950 | 26.0 | 0.9 | test | |
| POM00008560 | — | Viseu | 40.717 | −7.883 | 644.0 | 58.3 | test | |
| POM00008541 | — | Sines Montes Chaos | 37.950 | −8.867 | 103.0 | 1.1 | test | |

`coast_km` is the distance to the Natural Earth 1:10m coastline; it is a column
of `stations.csv` and a feature of the rejected challenger, not of v1.

### 2.5 Preprocessing, step by step

1. **Observation series** — §2.2, per station.
2. **Forecast frame** — long form: `valid_time`, `lead ∈ {1,2}`, `gfs_temp`,
   `gfs_rh`, `gfs_wind`, `gfs_cloud`, `gfs_pressure` (from the five hourly
   arrays; `pressure_msl` is published as `gfs_pressure`).
3. **Error series** — `error = obs_temp − gfs_temp`, reindexed to a gap-free
   hourly index from the first to the last valid time of the lead group.
4. **Cutoff** — `cutoff = valid_time − (lead + 3) days`; because it is a whole
   number of days, the cutoff falls on the same UTC hour of day.
5. **Bias** — `bias_30d` = 30-day rolling mean of `error` with
   `min_periods = 72` (hours); `bias_30d_hour` = 30-day rolling mean within
   each hour-of-day group with `min_periods = 10`. Both are read at the cutoff
   index and attached to the valid row.
6. **Features** (challenger only) — `hour_sin/cos = sin, cos(2π·hour/24)` in
   UTC; `doy_sin/cos = sin, cos(2π·doy/365.25)`; `lat`, `lon`, `elevation`,
   `coast_km`.
7. **Partition** — `train` if `valid_time < 2026-01-01`, `tune` if
   `< 2026-07-01`, otherwise `test`; test-only stations keep only `test` rows.
8. **Forbidden features** — `obs_temp`, `error`, `station_id`, `role`,
   `partition` (enforced by tests).
9. **Publish** — 2-decimal rounding; `temp = gfs + bias` computed on unrounded
   values then rounded.

### 2.6 Splits, partitions and leakage guards

| Split | Valid period | Stations | Rows | Use |
|---|---|---|---|---|
| train | 2024-01-19 → 2025-12-31 | 7 | — | challenger fitting only (not used by v1) |
| tune | 2026-01-01 → 2026-06-30 | 7 | — | challenger selection (not used by v1) |
| test | 2026-07-01 → 2026-12-21 | 7 seen + 12 unseen | 53,481 per lead | single-shot gate |
| live | from 2026-12-26 | 19 | 912 per issue | rolling 30-day score |

Guards: `load_training` / `load_test` refuse mixed partitions;
`evaluate.py` refuses to run if the dataset SHA-256 differs from the one in
`artifacts/config.json`; the test rows are read only by `evaluate.py`. v1
itself never reads a partition: its only data dependency is the last 30
verified days at issue time.

### 2.7 Dataset summary

`ml/data/dataset.parquet`: 367,888 rows (station × valid hour × lead), built
by `ml/dataset.py` from 19 stations. The test split has 53,481 rows per lead:
24,467 at the 7 seen stations and 29,014 at the 12 unseen stations.

### 2.8 Known biases and covariate shift

| Property | Train (7) | Unseen (12) | Consequence |
|---|---|---|---|
| Elevation, m: min / mean / max | 14 / 71.0 / 193.9 | 26 / 396.2 / 1,388.0 | the challenger extrapolates in elevation; v1 does not (it is per station) |
| Distance to coast, km: mean | 13.0 | 55.9 | the challenger learned coastal corrections; v1 is per station |
| 2026 hourly coverage | 85–96 % (Cascais 60 %, Ovar 57 %) | 48.5–63.2 % | smaller `n` per cell, noisier `b̂` at test stations |
| Source | — | GHCNh source 412 (new in 2026) | unseen group confounds new places with a new upstream source |
| Season | — | Jul–Dec 2026 only | no winter, no spring in the test |
| Hour convention | UTC | UTC | `hour_sin/cos` are UTC, not solar time; DST is absorbed by `doy` |

These are properties of the evaluation, not of v1's output: v1 has no
cross-station parameters, so the covariate shift cannot make it extrapolate.
It can only make its *bias estimate* noisier at sparse stations (§3.2) and its
*scores* less comparable across groups.

---

## 3. Architecture and training

### 3.1 Estimator

A per-(station, hour, lead) trailing sample mean of the forecast error,
computed at issue time from verified observations only (§0.2). No training
step exists: "fitting" is the 30-day window, recomputed every issue.

### 3.2 Statistical properties

Let `e_d` be the error at hour `h` on day `d`, and assume for the moment that
the `e_d` are independent with mean `β` and variance `σ²`.

- **Bias.** `E[b̂] = β` over the window; `Var(b̂) = σ² / n`. With `σ_e ≈ 2 °C`
  (Gaussian approximation `σ ≈ 1.25 · MAE` of raw GFS), the standard error is
  ≈ 0.37 °C at `n = 30`, ≈ 0.52 °C at `n = 15` (sparse test stations) and
  ≈ 0.63 °C at the threshold `n = 10`. The threshold `m = 10` is therefore
  aggressive: cells near it contribute corrections whose own noise is of the
  same order as the correction.
- **Efficiency.** The window mean is the least-squares constant correction; the
  metric of interest is L1, whose optimal constant is the window median. The
  median would be more robust to the heavy tails of `e`; it is a candidate for
  Phase 2a, not a v1 change.
- **Smoothness.** Consecutive days share 29 of 30 window days, so
  `b̂_t` and `b̂_{t+1}` are almost identical (the correction has a ~30-day
  time constant). This is a feature for stability and a defect for tracking:
  the effective sample size of any day-level comparison is far below the
  number of days (§4.2).
- **Step response.** If the true bias jumps by `Δ` on day `T`, then for
  `k = 1 … 30` days after the jump `b̂_{T+k} = Δ · k / 30` and the residual
  bias is `Δ · (1 − k/30)`; 90 % of the step is absorbed after 27 days.
- **Leads.** The two leads have separate error series and separate cutoffs;
  the 48 h bias is not a smoothed 24 h bias.

### 3.3 Parameters, state and storage

| Item | Count |
|---|---|
| Learned parameters | 0 |
| Rolling parameters recomputed per issue | 19 stations × 2 leads × 24 hours = 912 cells |
| Input rows per issue | 19 stations × 38 days × 24 h ≈ 17,300 hourly rows per variable |
| Output rows per issue | 912 (19 × 2 × 24) |
| Payload size | 145,714 bytes (issue 2026-12-25) |
| Persistent state | `fc/history/<date>.json` per issue day (immutable), `fc/latest.json`, `fc/scores.json` |

### 3.4 Considered and rejected: the learned challenger

Phase 2 fitted LightGBM (L1 objective) per lead on 2024–2025, tuned on H1 2026,
tested once on H2 2026. M1 (14 features: the five GFS fields, hour/doy
sin-cos, lat, lon, elevation, `bias_30d`, `bias_30d_hour`; `num_leaves` 63,
`min_data_in_leaf` 200/500, `lambda_l2` 0/1, lr 0.05, feature/bagging
fraction 0.8, early stopping 100) produced 295 trees / 18,585 leaves at 24 h
and 153 trees / 9,639 leaves at 48 h, depth 24–27. It beat raw GFS by 20.3 % /
20.9 % and beat v1 by ~14 % at the 7 stations it had seen, but lost to v1 by
9–14 % at the 12 unseen stations, failing gate G2 at 24 h by 0.011 °C. The
gate result stands; the challenger remains in the repository, unpromoted.

### 3.5 Algorithms

**predict.py (daily, 23:30 UTC)**

```
for each station s in stations.csv:
    obs   ← GHCNh parquet for the current year (and previous year if needed)
    fc    ← Open-Meteo previous runs (past_days=35, forecast_days=3)
    for lead in (1, 2):
        error ← obs − gfs on a gap-free hourly index
        cutoff ← valid_time − (lead + 3) days
        b̂ ← rolling_30d_mean_by_hour(error, min_periods=10) at cutoff
    emit 24 rows per lead: valid_time, gfs, bias (or null), temp = gfs + b̂, fallback flag
write history/<issue>.json once (never rewritten)
mirror it to latest.json
```

**verify.py (daily, after predict)**

```
read history/*.json for the last 34 issue days
fetch GHCNh; keep rows with valid_time ≤ now − 3 days
for each (station, lead, local day) with both forecast and observation:
    error = temp − obs
aggregate: overall{lead1, lead2}, daily[], stations[]
write scores.json
```

### 3.6 Complexity and runtime

Per issue: O(|S| · 38 · 24) row operations for the forecasts, plus one 30-day
rolling mean per station-hour-lead — linear in the number of input hours,
~17k rows per station. Memory: a few MB. Wall clock: seconds; the workflow
allows 20 minutes. Network: 19 Open-Meteo calls + 19 GHCNh parquet downloads
per run.

### 3.7 Compute environment and dependencies

| Item | Value |
|---|---|
| Scheduler | GitHub Actions, `cron: '30 23 * * *'`, `workflow_dispatch` |
| Runner | `ubuntu-latest`, `timeout-minutes: 20`, concurrency group `forecast` |
| Python | `>= 3.12`, `uv sync --frozen --no-dev` |
| Libraries | `duckdb >= 1.1`, `httpx >= 0.27`, `pandas >= 2.2`, `pyarrow >= 18`, `lightgbm >= 4.5` (challenger only) |
| Secrets | `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` |
| Permissions | `contents: read` |

### 3.8 Reproducibility and parity

- **Dataset hash** recorded in `ml/artifacts/config.json`; `evaluate.py`
  refuses to run on a changed dataset.
- **Live equals training**: `predict.py` calls `dataset.load_forecast`,
  `load_observations` and `recent_bias` verbatim; on issue day 2026-12-19 the
  live path reproduced `dataset.parquet`'s `bias_30d`, `bias_30d_hour` and
  `gfs_temp` exactly for Beja, Porto, Faro, Coimbra, Portalegre and Porto
  Serra do Pilar.
- **Tests**: `uv run pytest` → 27 passed at Phase 3 (dataset guards, metrics,
  determinism, payload, immutability, scoring); `node tools/test-forecast-ui.mjs`
  for the landing helpers.
- **Immutability**: `history/<date>.json` is written once and never rewritten;
  a re-run of the same issue day is refused.

---

## 4. Evaluation and performance

### 4.1 Metrics

For a set of rows `R` with forecast `ŷ` and observation `y`:

```
MAE    = (1/|R|) Σ |y − ŷ|
bias   = (1/|R|) Σ (ŷ − y)
skill  = 1 − MAE_model / MAE_GFS
losing days = # local days where MAE_model(day) > MAE_GFS(day)
```

`skill` is always computed against raw GFS on identical rows. Daily MAE uses
`Europe/Lisbon` dates. Coverage of rows (share of scorable rows kept) is
reported next to MAE wherever a filter applies.

### 4.2 Uncertainty of the metrics

- Daily paired differences are serially correlated: for the Phase 2
  challenger-minus-baseline series, sd ≈ 0.30–0.31 °C and lag-1
  autocorrelation 0.78–0.80. The effective sample size of a `W`-day window is
  therefore roughly `W · (1 − ρ) / (1 + ρ)`, not `W`.
- Inference uses a moving-block bootstrap with 7-day blocks and 4,000
  resamples, 95 % intervals; an AR(1)-adjusted t is reported for reference.
- Minimum detectable effect at 80 % power, α = 0.05, `MDE = 2.8 · SE`:

| Window | 24 h MDE | 48 h MDE | As % of v1 MAE (1.31 / 1.39 °C) |
|---|---|---|---|
| 30 days | 0.34 °C | 0.31 °C | 25.5 % / 22.1 % |
| 60 days | 0.24 °C | 0.22 °C | 18.2 % / 15.9 % |
| 90 days | 0.20 °C | 0.18 °C | 15.3 % / 13.0 % |
| 180 days | 0.14 °C | 0.13 °C | 10.6 % / 9.3 % |

A 30-day window is a progress report, not a verdict. The live gate (2b) uses
90 days at 15 % and one extension to 180 days at 10 %.

### 4.3 Experimental design and gates

Single-shot test on 2026-07-01 → 2026-12-21 (172 local days), 53,481 rows per
lead, one evaluation of the frozen config. Gates for the challenger (Phase 2):

| Gate | Rule | 24 h | 48 h |
|---|---|---|---|
| G1 | challenger MAE ≤ 0.90 × raw GFS | pass (20.3 % below) | pass (20.9 % below) |
| G2 | challenger MAE < baseline 2 | **fail** (0.9 % above) | pass (1.9 % below) |
| G3 | model beats raw with station history blanked | **fail** (1.933 vs 1.775) | pass (1.796 vs 1.848) |

Outcome: the challenger is not promoted; the simpler method that passes
(v1) ships.

### 4.4 Headline results

| Method | 24 h MAE | 48 h MAE | Skill 24 h | Skill 48 h |
|---|---|---|---|---|
| Raw GFS | 1.655 °C | 1.728 °C | — | — |
| **SkyCAST v1** | **1.308 °C** | **1.393 °C** | **21.0 %** | **19.4 %** |
| LightGBM M1 (rejected) | 1.319 °C | 1.366 °C | 20.3 % | 20.9 % |

By group (same test, identical rows):

| Group | Rows per lead | Raw 24 h | v1 24 h | Skill 24 h | Raw 48 h | v1 48 h | Skill 48 h |
|---|---|---|---|---|---|---|---|
| Seen (7) | 24,467 | 1.513 | 1.341 | 11.3 % | 1.585 | 1.418 | 10.5 % |
| Unseen (12) | 29,014 | 1.775 | 1.280 | 27.9 % | 1.848 | 1.371 | 25.8 % |
| Pooled (19) | 53,481 | 1.655 | 1.308 | 21.0 % | 1.728 | 1.393 | 19.4 % |

The pooled number is dominated by the unseen group (54 % of rows), where v1
gains most because raw GFS is worst there.

### 4.5 Subgroup breakdowns

- **Seen vs unseen** — §4.4. The gap (11 % vs 28 % skill) comes from the
  unseen stations' larger raw GFS error and their sparse reporting (48–63 %
  hourly coverage), not from a cross-station parameter in v1.
- **By station** — §4.6: skill from −3 % (Porto Serra do Pilar) to +44 %
  (Vila Real).
- **By month** — §4.7: positive in most month × group cells; November at the
  seen stations and September overall are the weak cells.
- **By lead** — 24 h has lower MAE than 48 h at every station; skill is lower
  at 48 h at 14 of 19 stations, equal at Sines, and higher at Cascais, Lisboa
  Geofísico, Viana do Castelo and Porto Serra do Pilar (less negative).

### 4.6 Per-station results (MAE °C, test split)

| Station | Group | Raw 24 h | v1 24 h | Skill 24 h | Raw 48 h | v1 48 h | Skill 48 h |
|---|---|---|---|---|---|---|---|
| Beja | seen | 1.438 | 1.153 | 19.8 % | 1.542 | 1.245 | 19.3 % |
| Cascais | seen | 1.241 | 1.140 | 8.1 % | 1.374 | 1.251 | 8.9 % |
| Faro | seen | 1.695 | 1.412 | 16.7 % | 1.772 | 1.480 | 16.5 % |
| Monte Real | seen | 1.658 | 1.421 | 14.3 % | 1.710 | 1.494 | 12.6 % |
| Montijo | seen | 1.371 | 1.258 | 8.2 % | 1.419 | 1.341 | 5.5 % |
| Ovar | seen | 1.661 | 1.608 | 3.2 % | 1.719 | 1.666 | 3.1 % |
| Porto Pedras Rubras | seen | 1.501 | 1.455 | 3.1 % | 1.548 | 1.514 | 2.2 % |
| Coimbra Cernache | unseen | 2.182 | 1.351 | 38.1 % | 2.229 | 1.448 | 35.0 % |
| Portalegre | unseen | 2.399 | 1.479 | 38.3 % | 2.466 | 1.615 | 34.5 % |
| Porto Serra do Pilar | unseen | 1.574 | 1.620 | **−2.9 %** | 1.667 | 1.697 | **−1.8 %** |
| Penhas Douradas | unseen | 2.715 | 1.539 | 43.3 % | 2.713 | 1.599 | 41.1 % |
| Lisboa Geofísico | unseen | 0.973 | 0.903 | 7.2 % | 1.086 | 0.998 | 8.1 % |
| Castelo Branco | unseen | 1.485 | 1.064 | 28.4 % | 1.574 | 1.189 | 24.5 % |
| Bragança | unseen | 1.647 | 1.328 | 19.4 % | 1.708 | 1.389 | 18.7 % |
| Vila Real | unseen | 2.331 | 1.298 | 44.3 % | 2.458 | 1.414 | 42.5 % |
| Viana do Castelo | unseen | 1.476 | 1.423 | 3.6 % | 1.543 | 1.480 | 4.1 % |
| Sagres | unseen | 1.165 | 1.032 | 11.4 % | 1.204 | 1.093 | 9.2 % |
| Viseu | unseen | 2.026 | 1.241 | 38.7 % | 2.093 | 1.366 | 34.7 % |
| Sines Montes Chaos | unseen | 1.316 | 1.129 | 14.2 % | 1.418 | 1.216 | 14.2 % |

**Edge case:** Porto Serra do Pilar is the only station where v1 is worse than
raw GFS at both leads (+2.9 % at 24 h, +1.8 % at 48 h). It is kept in the set
and reported per station in `fc/scores.json`.

### 4.7 Per-month results (MAE °C)

| Month | Seen raw 24 h | Seen v1 24 h | Seen raw 48 h | Seen v1 48 h | Unseen raw 24 h | Unseen v1 24 h | Unseen raw 48 h | Unseen v1 48 h |
|---|---|---|---|---|---|---|---|---|
| Jul | 1.727 | 1.353 | 1.849 | 1.440 | 2.062 | 1.288 | 2.180 | 1.419 |
| Aug | 1.428 | 1.117 | 1.460 | 1.184 | 1.693 | 1.211 | 1.725 | 1.271 |
| Sep | 1.726 | 1.583 | 1.830 | 1.679 | 1.876 | 1.352 | 1.933 | 1.444 |
| Oct | 1.407 | 1.227 | 1.469 | 1.306 | 1.632 | 1.208 | 1.676 | 1.287 |
| Nov | 1.246 | **1.375** | 1.316 | **1.458** | 1.421 | 1.246 | 1.537 | 1.340 |
| Dec | 1.522 | 1.426 | 1.557 | 1.467 | 1.561 | 1.493 | 1.621 | 1.557 |

November at the seen stations is the one month × group cell where v1 is worse
than raw GFS (1.375 vs 1.246 at 24 h; 1.458 vs 1.316 at 48 h). September is the
weakest month overall (8.3 % skill seen, 27.9 % unseen at 24 h).

### 4.8 Losing days

| Lead | Days | Lost | Share | Mean daily diff (v1 − raw) | Worst days (diff °C) |
|---|---|---|---|---|---|
| 24 h | 172 | 14 | 8.1 % | −0.337 | 8 Aug +0.359; 27 Sep +0.346; 20 Sep +0.271 |
| 48 h | 172 | 12 | 7.0 % | −0.359 | 20 Sep +0.305; 27 Sep +0.255; 8 Aug +0.207 |

Losing days cluster in mid-September and 8 August — unsettled episodes where
the 30-day bias over-corrects.

### 4.9 Edge-case testing

| Case | Behaviour | Evidence |
|---|---|---|
| Station-hour cell with < 10 samples | fallback to raw GFS, `bias: null`, `fallback: true` | 302 of 912 rows on issue 2026-12-25 (33.1 %): 5 train stations 0; Cascais 18; Ovar 24; 12 test stations 260 (20–22 each) |
| Station with no history at all | raw GFS | never corrected; G3 flagged the model that tried to correct without history |
| Stale issue (missed run) | GFS values only, correction "—", note "No fresh forecast today" | landing `data-state="stale"` |
| Empty scores (first days) | valid JSON, empty `overall` / `daily` / `stations` | landing shows "not scored yet"; first scored rows ~2026-12-29 |
| Endpoint failure | worker down and bucket unreachable → "Forecast unavailable" | landing `data-state="error"`; rest of site unaffected |
| Rounding | payload 2 decimals; metrics from rounded payload | backfill check differs by 0.0001 °C from the unrounded parquet |
| Re-run of the same issue day | refused (history is immutable) | test |

### 4.10 Live evaluation and backfill validation

- **Live**: `verify.py` reads the last 34 issue files, keeps rows valid ≥ 3 days
  ago inside the 30-day window, recomputes `scores.json` from scratch each
  run. On 2026-12-25 it is valid and empty (cutoff 2026-12-22, 1 issue).
- **Backfill check** (temporary fixture, never published): history backfilled
  from `artifacts/predictions.parquet`, real GHCNh observations, window ending
  2026-12-22 (scored through 2026-12-21, 30 issue days):

| Lead | n | MAE GFS | MAE SkyCAST | Skill | Losing days |
|---|---|---|---|---|---|
| 24 h | 7,131 | 1.4334 | 1.3288 | 7.3 % | 9 |
| 48 h | 7,131 | 1.5135 | 1.3969 | 7.7 % | 7 |

Phase 2's `predictions.parquet` on the same rows gives 1.4334 / 1.3288 and
1.5135 / 1.3970 — the 0.0001 °C is the payload rounding.

### 4.11 Threats to validity

- **Single season.** The test is Jul–Dec 2026; winter and spring are unmeasured.
- **Confounded unseen group.** The 12 unseen stations are interior/mountain
  *and* come from a new upstream source with ~50 % coverage; the 27.9 % skill
  mixes both effects.
- **Single shot, no multiplicity correction.** One test, one config, but the
  config was chosen by tuning on H1 2026 (7 stations), which biases the test
  slightly optimistic for the seen group only.
- **Rounding.** Published values are 2-decimal; metrics are computed from the
  payload.
- **Hour convention.** UTC hours do not align with solar time; the bias cells
  at 12 UTC mix solar hours across DST.
- **Interval status.** Since 26 December 2026 (Phase 2c-A) the forecast files
  carry an optional interval for the daily mean; the point accuracy numbers in
  this card remain point metrics and the interval gates A1–A3 are pending the
  90-day confirm window (cutoff 2027-03-28).

---

## 5. Limitations, risks and safety

### 5.1 Failure modes

| Failure | Mechanism | Detection | Mitigation | Residual risk |
|---|---|---|---|---|
| No recent history | cell `n < 10` | `fallback` flag in payload | raw GFS shown with correction "—" | forecast is uncorrected, 33 % of rows on day 1 |
| GFS upgrade / model change | error distribution shifts | 30-day skill falls | 30-day window re-estimates within ~30 days | transient error; GFS version not recorded in v1 |
| Regime absent from test | winter, heatwaves, cold snaps unmeasured | live 30-day score | public scoring; 2b live gate | unknown magnitude |
| Station move / siting change | `b̂` stale | 30-day skill falls | window turns over in 30 days | up to 30 days of degraded correction |
| Sparse station | `n ≈ 15`, SE(b̂) ≈ 0.52 °C | per-station score | none in v1 | correction noise comparable to correction |
| Mountain / interior | GFS grid elevation ≠ station elevation | large raw error | provider downscaling + `b̂` | residual representativeness error |
| Coastal fog, sea breeze | not in v1 inputs | — | 2a features (low cloud, wind direction, SST) | unmodelled |
| 48 h lead | larger error, same rule | per-lead score | shown separately | larger error by design |
| GHCNh lag or outage | scoring lags | `scored_until` | recomputed from scratch | delayed scores only |
| One station worse than raw | Porto Serra do Pilar | per-station score | reported | −2.9 % at 24 h |

### 5.2 Drift and shift

- **Slow drift** is tracked by construction with a ~30-day time constant; a
  step of `Δ` leaves `Δ(1 − k/30)` after `k` days (§3.2).
- **Seasonal drift** is attenuated by the same window: the correction lags the
  seasonal cycle by roughly half the window, which is part of the September
  and November weakness.
- **No detector.** v1 has no automatic drift alarm; drift is visible only as a
  falling 30-day skill. Phase 2c adds a coverage tripwire once intervals ship.

### 5.3 Uncertainty quantification

Since 26 December 2026 (Phase 2c-A) the forecast contract carries an **optional
central interval for the daily mean** (`fc/latest.json` top-level `intervals`):
a rolling 30-day conformal interval, pooled over the 19 stations, `q` = the
`⌈(n+1)(1−α)⌉`-th smallest `|y − ŷ|` of the 30 most recent verified days
(`n ≤ 570`; no interval if `n < 300`), α = 0.2 primary and 0.1 secondary. On
2c-dev (2026-07-01 → 2026-12-21, daily mean) the frozen static reference is
q80 = 1.467 / 1.619 °C and q90 = 1.937 / 2.065 °C (lead 1 / lead 2), i.e.
80 % widths of 2.93–3.24 °C; the rolling-30d 2c-dev coverage is 80.3 % / 81.1 %
with q_ref = 1.454 / 1.618 °C. Two caveats: the protocol's original ≥ 18 valid
observed hours was amended to ≥ 6 (14 of 19 stations report three-hourly in
2026), and the earlier exploratory figure of 2.08 °C half-width (width
4.17 °C) was computed on hourly station-hours, not on the daily mean. The
interval is a long-run coverage claim, not a per-day guarantee; the 90-day
gates A1–A3 (coverage 0.76–0.84 at α = 0.2, width ≤ 1.05 × static q, no
station below 0.65 coverage with ≥ 30 days) and the coverage tripwire are
pending. The interval is additive and does not change `temp`.

### 5.4 Statistical caveats

- The bias estimator's variance (§3.2) is not negligible: at `n = 10` the
  standard error is ~0.6 °C, comparable to the corrections being applied at
  weak stations.
- `min_periods = 10` was chosen for coverage, not for optimality; a shrinkage
  toward the station's overall bias (Phase 2b challenger C1) is the principled
  fix and is not in v1.
- The 30-day window overlaps across days, so daily scores are not independent
  (§4.2); pointwise confidence intervals on daily numbers would be too narrow.
- Skill is a ratio of MAEs on the same rows; it is not additive across
  stations and should not be averaged unweighted.

### 5.5 Legal, ethical and licence constraints

- **Non-commercial only.** Open-Meteo free tier: non-commercial use,
  < 10,000 weighted calls/day, attribution. The pipeline makes 19 calls/day.
  Commercial use requires a paid plan and a terms review of every source.
- GHCNh (NOAA) and Natural Earth are public domain. Supabase and Cloudflare
  are used within free tiers.
- No personal data is processed; station metadata is public.
- **MUST NOT** be presented as a warning, advisory or safety service. No
  liability is accepted.
- Accuracy claims are limited to the windows, stations and metrics in §4; the
  protocols forbid extrapolation to other seasons, stations or horizons.
- Attribution: Open-Meteo and NOAA GHCNh must be credited on any page that
  shows the forecast.

### 5.6 Misuse scenarios

| Misuse | Why it is wrong | Guard |
|---|---|---|
| Treating fallback rows as corrected | they are raw GFS | `fallback` flag; UI shows "—" |
| Quoting 30-day skill as the model's accuracy | MDE ≈ 25 % at 30 days | card §4.2; landing footnote |
| Using skill for climate claims | 30-day rolling correction is not a climate record | §1.3 |
| Reading the per-lead bias as a physical quantity | it is a residual statistic, not a model bias field | §0.2 |
| Extrapolating to unlisted stations | no history, no verification | §1.3 |

### 5.7 Mitigations summary

Pre-registered gates (2b), public daily scoring, fallback and stale flags,
empty/error states on the landing, immutable history, dataset hashes, deviation
logs, and the out-of-scope list in §1.3.

---

## 6. Deployment and change history

### 6.1 Versioning

`MAJOR.MINOR.PATCH`: MAJOR for a change of estimator or target (v2.0 = a 2b
challenger); MINOR for additive outputs (v1.1 = 2c-A intervals); PATCH for
fixes that do not change the numbers. Every version records its protocol,
gate result and cutover issue day.

### 6.2 Release record

| Date | Version | Change | Evidence |
|---|---|---|---|
| 2026-12-24 | — | Phase 2 report: challenger rejected; v1 rule selected | `docs/model/forecast-phase2-report.md` |
| 2026-12-25 | v1.0.0 | Phase 3: daily Action, `fc/latest.json`, `fc/scores.json` | `docs/model/forecast-phase3.md` |
| 2026-12-25 16:39 UTC | v1.0.0 | first live issue: 912 rows, 302 fallbacks, 145,714 bytes | `fc/latest.json` |
| 2026-12-25 | — | Phase 4: landing Forecast section | `docs/model/forecast-phase4.md` |
| 2026-12-25 | — | Protocols 2a, 2b, 2c frozen | `docs/model/forecast-phase2a.md`, `docs/model/forecast-phase2b-protocol.md` |
| 2026-12-25 | — | Phase 2a complete: C4 frozen (`recipe_sha256 2122af6c…`, 41 features, 12 train-role stations, dataset `4de70fad…`), LOSO skill +15.26 % / +15.14 % vs C0; 2b protocol Part I §3/§5/§12/§13 amended | `docs/model/forecast-phase2a-report.md`, `ml/artifacts_2a/recipe.json` |
| 2026-12-25 | — | Lisboa Portela (`IEMLPPT`) added from IEM ASOS as 25th station (train-role); `dataset_2a.parquet` rebuilt (`00297ce7…`, 559,252 rows); C4 and its boosters unchanged (D12) | `docs/model/forecast-phase2a-report.md` §13.1 |
| 2026-12-25 | — | Post-2a automation: hourly IPMA `observations.json` archive (`ipma/`, D13) and weekly candidate refit with frozen C4 hyperparameters (`ml/`, D14/D15) | `docs/model/forecast-phase2a-report.md` §13.2–13.3 |
| 2026-12-26 | — | Phase 2b historical gate on H2 2025 (one-shot): C1 and C2 fail H2/H3; **C4 passes H1–H4** (+24.72 % / +24.13 %, 12 stations, every station better than C0); C4 advances to the 90-day live confirmation (cutoff 2027-03-28) | `docs/model/forecast-phase2b-report.md`, `ml/artifacts_2b/scores_2b.json` |
| 2026-12-26 | — | Phase 2b live confirmation automated: daily shadow workflow `.github/workflows/phase2b-shadow.yml` → `ml/shadow_2b/{history,latest.json,live.json}` | `docs/model/forecast-phase2b-report.md` §5 |
| 2026-12-26 | v1.1 (additive) | Phase 2c-A: optional rolling 30-day conformal intervals for the daily mean in `fc/latest.json` and `fc/scores.json` (`v` stays 1, point model unchanged); frozen 2c-dev static q in `ml/artifacts_2c/static_q.json`; deviation ≥ 6 observed hours logged before the first confirm issue | `docs/model/forecast-phase2c-report.md`, `ml/phase2c_intervals.py`, `ml/test_phase2c.py` |
| 2026-12-26 | — | Phase 2c-0 ceiling on 2c-dev (`ml/phase2c_ceiling.py` → `artifacts_2c/ceiling.json`): G1–G4 pass for B1+B2 LightGBM but G5 fails (flag lift 1.15× / 1.16×); **2c-B stopped**, only 2c-A ships | `docs/model/forecast-phase2c-report.md` §6, `ml/test_phase2c_ceiling.py` |
| 2026-12-26 | — | `wrangler deploy` for `/fc/*` done (worker proxies the full JSON; no change needed for intervals) | — |

### 6.3 Runtime configuration

| Item | Value |
|---|---|
| Schedule | `30 23 * * *` UTC, `workflow_dispatch` |
| Storage | Supabase bucket `gfs`, prefix `fc/` (`FC_PREFIX`, `FC_LOCAL_DIR` overrides) |
| Keys | `fc/history/<YYYY-MM-DD>.json`, `fc/latest.json`, `fc/scores.json` |
| Read path | worker `/fc/latest`, `/fc/scores` (5 min cache); bucket fallback |
| Landing cache | `localStorage.lxFcCache`, 10 min TTL |
| Failure states | `loading`, `live`, `cached`, `stale`, `error` |

### 6.4 Retraining, recalibration, cutover and revert

- **No retraining.** Recalibration is the daily 30-day window.
- **Weekly candidate refits are not retraining.** Since 25 December 2026
  `.github/workflows/train-weekly.yml` (Mondays 03:15 UTC) rebuilds
  `dataset_2a.parquet` from cached inputs and refits both C4 leads with the
  frozen C4 hyperparameters (`train_2a.refit_recipe`). It publishes a
  candidate (`frozen=false`, `candidate_of=2122af6c…`) to `ml/candidates/<UTC
  stamp>/` + `ml/latest.json` and never modifies `artifacts_2a/recipe.json` or
  anything `predict.py` reads; `phase2a_c4.load_recipe()` refuses a
  non-frozen recipe. While the guards keep the training window closed (train
  2024-02-04..12-31, select H1 2025), an unchanged-data refit is byte-identical
  and acts as a determinism check. Promotion of any learned model still needs a
  protocol, a passing gate and a cutover issue day recorded here.
- **New version** requires: a protocol, a passing gate, and a cutover issue
  day recorded here. 2b revert rule: if the first 90 days after cutover are
  worse than v1 on either lead by more than 2 %, revert to v1 and report it.
  2c-A revert rule: if two consecutive 30-day blocks after shipping fall
  outside coverage `[0.72, 0.88]` (α = 0.2), revert to the frozen 2c-dev static
  q and log it.
- **Manual review triggers**: GFS upgrade, station move or closure, change of
  upstream source, two consecutive 30-day blocks outside the 2c coverage band
  once intervals ship.

### 6.5 Monitoring rules

| Signal | Source | Rule | Action |
|---|---|---|---|
| Daily Action | GitHub Actions | must succeed by 00:00 UTC | investigate; landing shows `stale` |
| Issue freshness | `latest.json.issue` | not older than yesterday | `stale` state |
| Fallback share | `latest.json` | reported (33.1 % on day 1) | investigate a jump |
| 30-day skill | `scores.json.overall` | reported daily, no gate | progress report only |
| Interval coverage / width | `scores.json.intervals` | rolling 30-day; tripwire: two consecutive blocks outside `[0.72, 0.88]` | report/review; revert to 2c-dev static q if after shipping |
| 90-day live gate | 2b | L1–L4 | promotion or stop |
| 90-day interval gate | 2c-A, `ml/phase2c_live.py --store --write-report` | A1–A3 at cutoff 2027-03-30 on confirm dates only; daily tripwire | ship/revert intervals; A4 IS vs comparators reported |
| Phase 2b shadow workflow | `.github/workflows/phase2b-shadow.yml`, `ml/shadow_2b/live.json` | must run daily; status `window_open` → `awaiting_observations` → `readout` | investigate a failure; `promotion_ready` only when L1–L4 pass |
| Worker routes | `/fc/latest`, `/fc/scores` | 200 | bucket fallback covers the landing |
| Scheduled workflow | GitHub | re-enable after 60 days without repo activity | commit or manual run |
| Weekly candidate workflow | `.github/workflows/train-weekly.yml`, `ml/latest.json` | must succeed weekly; candidate `frozen=false` | investigate a failure or a byte difference on unchanged data; never affects serving |
| IPMA hourly archive | `.github/workflows/ipma-archive.yml`, `ipma/latest.json` | must run hourly; one Parquet per UTC day | investigate gaps (a missed run is harmless while < 24 h); not a v1 input |

### 6.6 Audit trail and rollback

- `fc/history/<date>.json` — immutable forecast record, written before the
  outcome exists.
- `fc/scores.json` — recomputed each run from the history files.
- Git history; `ml/artifacts/config.json` (dataset hash); protocol files with
  deviation logs; `docs/agent.md`.
- **Rollback**: revert `predict.py` to emit raw GFS (method `"gfs"`) and
  redeploy; history files already written are not rewritten; the landing shows
  the correction as "—". Rollback is a new version, recorded here.

### 6.7 Known operational issues

- Worker `/fc/*` routes are deployed (26 Dec 2026) and proxy the whole JSON
  body, including the additive `intervals` objects; the landing still falls
  back to the public bucket if the worker is unavailable.
- GitHub disables scheduled workflows after 60 days without repository
  activity.
- GHCNh has been running ~3–4 days behind at hour level; the newest day of
  the scoring window arrives late and is picked up automatically.
- `scores.json` is valid but empty for the first ~4 days.
- The weekly candidate workflow needs its input cache seeded once: dispatch
  `train-weekly.yml` with `seed_cache=true` (seeds only, retrain intentionally
  skipped) or `seed_and_retrain=true` (seed then publish a candidate). Seeding
  downloads GHCNh, Open-Meteo previous runs with quota waiting, IEM LPPT and
  builds normals (~1–2 h; stores `ml/cache/inputs.tar.gz`). Raw downloads are
  checkpointed in `ml/cache/seed_inputs.tar.gz` even on failure, and
  `normals.download_era5` retries transient TLS/timeouts, so a failed seed
  resumes instead of repeating the quota wait. The frozen C4 boosters
  `ml/artifacts_2a/c4_lead{1,2}.txt` are tracked in git and sha256-pinned in
  `recipe.json` (previously git-ignored, which made CI seed overwrite the cache
  without them); `test_c4_2a.py::test_frozen_recipe_real_artifact_c4_predictions`
  now runs in CI too.
- The IPMA hourly archive begins 2026-12-25; earlier hours cannot be
  recovered (the open endpoint keeps only 24 h) and the courtesy email to
  `webmaster@ipma.pt` was not sent (owner constraint; WP8 remains blocked).
- Phase 2b live confirmation for C4: C4 passed the H2 2025 historical gate on
  26 Dec 2026 and is shadowed daily by `.github/workflows/phase2b-shadow.yml`
  (23:45 UTC; first pulls `ml/cache/inputs.tar.gz` for the git-ignored normals
  and raw inputs while the frozen boosters come from git, then
  `phase2b_shadow.py issue --date <day>
  --fetch --refresh --publish`, then `score --cutoff <day> --store --publish`)
  for issue days 2026-12-25 →
  2027-03-24, scored at cutoff 2027-03-28 (or the single 180-day extension to
  2027-06-26). Outputs: `ml/shadow_2b/{history/<date>.parquet, latest.json,
  live.json}`. Promotion needs L1–L4; until then baseline 2 stays shipped.
- Phase 2c-A intervals: GHCNh 2026 reports 14 of the 19 stations only every
  three hours (≈ 8 h/day) in the confirm window, so the observed daily mean
  requires ≥ 6 valid hours (protocol §2c.14 amendment; the literal ≥ 18 h gave
  `n = 151 < 300` and no interval). The §2c.4 calibration history was seeded
  on 2026-12-27 by deterministic replay (`ml/seed_2c_history.py`, 29 immutable
  `fc/history` files 2026-11-21 → 12-19, exact parity on 12-25), so the first
  live issue carrying `intervals` is 2026-12-28 and the confirm window is
  2026-12-28 → 2027-03-27, cutoff 2027-03-30 (2-day shift, inside the 7-day
  allowance). Static reference `ml/artifacts_2c/static_q.json`; tripwire and
  revert use `scores.json.intervals`.
- Dependabot flags `lightgbm 4.7.0` (CVE-2026-92786 / GHSA-fhjh-xqqj-cjf5,
  CVSS 8.5, no patched version as of 26 Dec 2026): crafted text models can
  cause out-of-bounds writes during SHAP prediction. SkyLab loads only its own
  SHA-256-pinned boosters, validates text-model topology in `ml/model_guard.py`
  before `lgb.Booster`, never uses SHAP, and does not ship LightGBM to the
  web app or worker. See `SECURITY.md`; re-evaluate when a patch is released.
- **CPU-only training is a closed decision (27 Dec 2026).** GPU LightGBM was
  evaluated and checked off: LightGBM 4.7.0's CUDA build (`device_type=cuda`)
  is Linux/WSL-only, the Windows wheel here is CPU-only, GitHub Actions runners
  have no GPU, weekly CPU refits take ~6 min (data download dominates), and
  GPU-trained boosters would have different hashes from the frozen C4 recipe.
  No `device_type` change to any pipeline; revisit only under a new protocol.

---

## Annex A — Protocols 2a / 2b / 2c

**2a — model and data improvements** (`docs/model/forecast-phase2a.md`,
`docs/model/forecast-phase2a-plan.md`, results `docs/model/forecast-phase2a-report.md`).
**Completed 25 December 2026**, no gate. Output: the frozen recipe **C4**.
Scope fixed by the owner on 2026-12-25: second and third NWP model (ECMWF IFS,
ICON-EU), IPMA stations via an API request made by the owner, island sites,
and four additional mainland sites (Évora, Lisboa LPPT, Sintra LPST, Alverca
LPAR). May use 2024, H1 2025, H1 2026 and H2 2026 as development; **must
not** use H2 2025, the live window, or the 12 quarantined test stations for
training. Delivered: 5 island GHCNh stations (Lajes, Madeira, Ponta Delgada,
Porto Santo, Santa Maria); the four charter mainland sites failed coverage
(D6) and Lisboa Portela was later recovered from the IEM ASOS archive as
`IEMLPPT` (D12). C4 = LightGBM L1 on the `gfs_temp + bias_30d_hour` residual,
41 features (block E5), 12 train-role stations, dataset `4de70fad…`,
`recipe_sha256 2122af6c…`, LOSO skill **+15.26 % / +15.14 %** vs C0; issue-time
predictor `ml/phase2a_c4.py`; 2b Part I §3/§5/§12/§13 amended before any 2b
computation. Deferred or rejected: ensemble mean/spread (D5), anomaly-space
target (rejected, mean LOSO MAE 0.8737 vs 0.8522), IPMA historical request
(WP8 blocked; hourly `observations.json` archive started 2026-12-25, D13).
Post-2a: weekly candidate refit (`train-weekly.yml`, D14/D15) — candidates
only (`frozen=false`), never promoted; dataset rebuilt with the 25th station
(`00297ce7…`) feeds only that candidate.

**2b — challenger gate** (`docs/model/forecast-phase2b-protocol.md`, Part I).
Challengers: C0 = v1; C1 = shrinkage baseline
`bias = (n_h · mean_h + k · mean_all) / (n_h + k)`, `k = 10`; C2 = residual
LightGBM on top of C1, 17 features, 12-config grid × 2 leads, selected by LOSO
on H1 2025; C3 = station-scoped diagnostic. Historical gate on H2 2025 (7 PT +
ES-test): H1 pooled MAE < C0 on both leads; H2 ≥ 10 % on one lead; H3 unseen
≤ C0; H4 no station > 10 % worse. Live gate on 90 days (2026-12-26 →
2027-03-25, cutoff 2027-03-28): L1–L4 with 15 % / 5 %, one extension to 180
days at 10 %. Revert rule: > 2 % worse on either lead in the first 90 days
after cutover.

**2c — intervals and ex-ante risk** (`docs/model/forecast-phase2b-protocol.md`,
Part II; results `docs/model/forecast-phase2c-report.md`). **2c-A implemented
26 Dec 2026**: pooled rolling 30-day conformal quantile of `s = |y − ŷ|` on the
daily mean, order statistic `⌈(n+1)(1−α)⌉`, `n ≤ 570`, α = 0.2 primary / 0.1
secondary, no interval if `n < 300`; additive `intervals` in `fc/latest.json`
and `fc/scores.json` (`v` stays 1); gates A1–A3 on the 90-day confirm window
(2026-12-28 → 2027-03-27, cutoff 2027-03-30). Two deviations logged before
the first confirm issue: observed daily mean requires ≥ 6 valid hours (GHCNh
2026 three-hourly reporting for 14 of 19 stations; literal ≥ 18 h gave
`n = 151 < 300`), and the §2c.2 exploratory table was hourly station-hours,
not the daily mean; frozen 2c-dev static q (daily mean) = 1.4667 / 1.6186 °C
(α = 0.2) and 1.9366 / 2.0653 °C (α = 0.1), rolling `q_ref` = 1.4535 / 1.6181
°C (`ml/artifacts_2c/static_q.json`). 2c-0: **done 26 Dec 2026** (`ml/phase2c_ceiling.py`,
`ml/artifacts_2c/ceiling.json`) — station-day oracle IS gain +57.47 % / +56.94 %,
day-factor oracle −5.14 % / −4.78 %; best B1+B2 LightGBM quantile pinball
+5.94 % / +5.60 % and IS +3.41 % / +3.19 % (G1–G4 pass), but flag lift
1.15× / 1.16× < 1.5× fails G5, so **2c-B stops** and only 2c-A ships. 2c-B:
scorecaster `q̂` from feature blocks B1–B3 plus trailing-window integrator
`q_t = q̂_t + clip(η · Σ(err_i − α), ±0.6)`, gates G1–G5 and B1–B4 — not
pursued. 2c-C: display, after 2c-A passes.

## Annex B — Roadmap to v2

| Step | What | Gate | Version if it passes |
|---|---|---|---|
| 2c-A — **implemented 26 Dec 2026, calibration seeded 27 Dec** | rolling 30-day conformal interval around v1 (daily mean; ≥ 6 observed hours amendment) | A1–A3 on 90 days (2026-12-28 → 2027-03-27, cutoff 2027-03-30) | v1.1 (additive) |
| 2a — **done 25 Dec 2026** | ECMWF IFS + ICON-EU, 5 islands (+ LPPT via IEM ASOS), new features, training changes; 4 mainland sites failed coverage, IPMA blocked | none (development) | recipe C4 frozen (`2122af6c…`); weekly candidate refits since 25 Dec |
| 2b — **H1–H4 passed by C4, 26 Dec 2026** | C4 vs v1; C1/C2 failed H | H1–H4 ✓ (+24.72 % / +24.13 %); live L1–L4 pending (2026-12-26 → 2027-03-25, cutoff 2027-03-28) | v2.0 |
| 2c-0 — **done 26 Dec 2026** | oracle ceilings, B1–B3 LOSO and block-bootstrap power on 2c-dev | G5 fails (flag lift 1.15× / 1.16× vs ≥ 1.5×); **2c-B stopped**, only 2c-A ships | — |
| 2c-B — **stopped** | ex-ante risk score and flag | pre-registered 2c-0 gate failed | none |
| 2c-C | display interval and flag | after 2c-A passes | UI change |

## Annex C — Data contract

`GET /fc/latest` → `fc/latest.json`:

```json
{"v": 1, "issue": "2026-12-25", "generated_at": "2026-12-25T16:39:15Z",
 "method": "bias_30d_hour", "leads": [1, 2],
 "stations": [{"id": "POI0000LPBJ", "name": "Beja", "lat": 38.079, "lon": -7.932,
   "lead": 1, "valid_time": "2026-12-26T00:00", "gfs": 8.7, "bias": -0.77,
   "temp": 7.93, "fallback": false}],
 "intervals": [{"station_id": "POI0000LPBJ", "lead": 1, "date": "2026-12-27",
   "mean": 8.8, "lo80": 7.36, "hi80": 10.24, "lo90": 6.96, "hi90": 10.64}]}
```

`intervals` is optional (2c-A): one row per station, lead and local date, with
the daily-mean point `mean` and the 80 % / 90 % central interval bounds; absent
when `n < 300` or before the first shipped issue.

`GET /fc/scores` → `fc/scores.json`: `v`, `updated`, `window_days`, `cutoff`,
`scored_until`, `overall{lead1, lead2}` (`n`, `mae_gfs`, `mae_skylab`,
`bias_gfs`, `bias_skylab`, `skill`, `days`, `losing_days`), `daily[]`
(`date`, `lead`, same metrics), `stations[]` (`id`, `name`, `lead`, `n`,
`mae_gfs`, `mae_skylab`, `skill`), `issues`, and optional
`intervals{lead1, lead2}`: `n`, `days`, `cov`, `width`, `is`,
`cov_day_q10`, `cov_day_q90`, `oi`, `cr`, `longest_run`,
`longest_run_null95`, `cov90`, `width90`, `is90`, `start`, `end`,
`by_station{id: {n, cov, width}}`. v1 readers ignore unknown fields.

## Annex D — Glossary

| Term | Definition |
|---|---|
| MAE | mean absolute error, °C |
| Bias | mean signed error `ŷ − y` |
| Skill | `1 − MAE_model / MAE_GFS` on identical rows |
| Lead | hours between issue and valid time (24 h, 48 h) |
| Cutoff | last verified day used by the window, `valid − (lead + 3)` |
| Cell | station × hour-of-day × lead bias estimate |
| Fallback | raw GFS used because the cell has < 10 samples |
| Losing day | local day where v1 is worse than raw GFS |
| MDE | minimum detectable effect at 80 % power, α = 0.05 |
| Interval score | proper score for an interval (width + tail penalties) |
| Coverage | share of outcomes inside an interval |

## Annex E — IPMA API request (draft, owner to send)

**Status (26 December 2026): not sent.** The owner cannot send this email.
Superseded for now by (a) Lisboa Portela recovered from the IEM ASOS archive
(`IEMLPPT`, D12) and (b) an hourly archive of the open IPMA `observations.json`
(last 24 h, no key) under `ipma/` from 2026-12-25 (D13). The request remains
the path to historical hourly IPMA data (WP8 blocked); the draft stands.

Request: hourly 2 m air temperature (and, if available, relative humidity,
10 m wind, surface pressure) for the IPMA automatic and synoptic network,
2024-01-01 → present, with station metadata (WMO id, name, lat, lon,
elevation, siting, start/end of record), update cadence and licence/attribution
terms. Stated use: non-commercial public research project; attribution as
required; no redistribution of raw data. Delivery: CSV/JSON or API endpoint.

## Annex F — Document control

| Item | Value |
|---|---|
| Card version | 1.4 (technical revision of 1.3, 26 Dec 2026: 2b live shadow automation, 2c-A intervals, worker deployed) |
| Model version | SkyCAST v1.0.0 (point); v1.1 adds 2c-A intervals (additive, `v` stays 1) |
| Owner | SkyLab |
| Review triggers | new model version; GFS upgrade; station set change; protocol amendment |
| Normative sections | §1.3, §5.5, §5.6 |
