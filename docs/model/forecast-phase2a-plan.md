# SkyLab Forecast — Phase 2a implementation plan

25 December 2026 · companion to `docs/model/forecast-phase2a.md` (charter) and
`docs/model/skycast-v1.md` (technical model card)

This plan turns the 2a charter into work packages: what is built, in which
order, with which acceptance checks. 2a is a development phase — it ships
nothing. Its output is a frozen recipe, **C4**, that Phase 2b tests under its
own gates.

## 1. Invariants (hold for every work package)

1. **No H2 2025 rows.** 2b's historical test is untouched.
2. **No live-window rows** (valid dates from 2026-12-26).
3. **No training on the 12 quarantined PT test stations** (`role = test` in
   `ml/stations.csv`). They are 2b's unseen-12 group.
4. **Issue-time parity.** A feature may be used only if the same value is
   available at issue time in the live path. Anything that exists only in a
   reanalysis or a forecast archive that does not reach back to 2024 is out.
5. **No new source without a licence check** (Open-Meteo non-commercial,
   Copernicus attribution, IPMA terms).
6. **Determinism.** Seed 42, fixed threads, dataset hash in the recipe.
7. **Freeze before 2b.** C4 is frozen and 2b is amended before any 2b
   computation starts.

## 2. Candidate station pool

Source: the GHCNh station list
(`ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh-station-list.csv`,
columns `GHCN_ID, LATITUDE, LONGITUDE, ELEVATION, STATE, NAME, GSN, HCN,
WMO_ID, ICAO, ISO_CODE`). `ISO_CODE = PT` returns 76 rows; after removing
foreign stations mislabelled PT (A Caiza, El Granado, O Rosal, Hook Reef) and
duplicate sites under a second id, the pool is:

**Confirmed sites named in the charter (4):**

| GHCNh id | ICAO | Name | Lat | Lon | Elev | Note |
|---|---|---|---|---|---|---|
| POMU0068557 | — | Évora | 38.57 | −7.90 | 321 | inland Alentejo |
| POU00008536 | — | Lisboa (Portela) | 38.77 | −9.13 | 106 | Lisbon airport |
| POI0000LPST | LPST | Sintra | 38.8311 | −9.3396 | 134.1 | coastal hill |
| POI0000LPAR | LPAR | Alverca | 38.8833 | −9.0301 | 3.3 | Tagus estuary |

**Additional mainland candidates in the same list (coverage to be verified):**
Cabo Carvoeiro (POM00008530), Coruche (POM00008550), Ota (POI0000LPOT),
Tancos (POI0000LPTN), Campo Maior (POU74-00004), Guarda (POU74-00011,
1,039 m), Moncorvo (POU74-00017), Montalegre (POU74-00019, 1,027 m), Serra da
Estrela (POU74-00030, 1,450 m), Vila Fernando (POU74-00031), Coimbra city
(POM00008549), Faro city (POM00008555), Porto city (POU00038381), Lisboa city
(POU00038384).

**Islands (~19 ids):** LPCR Corvo, LPFL Flores, LPGR Graciosa, LPHR Horta,
LPLA Lajes, LPMA Madeira, LPPD Ponta Delgada, LPPI Pico, LPSJ São Jorge, LPAZ
Santa Maria, LPPS Porto Santo, Angra (POM00008511), Funchal (POU00008521),
Funchal/S. Catarina (POM00008521), Horta (POM00008506), Ponta Delgada/Obs
(POM00008513), Lajes/Santa Rita (POM00008508), Selvagem Grande (POM00008520).

**Duplicates to exclude:** Beja PORTUGAL, Portalegre PORTUGAL, Sagres (Cabo S.
Vicente), Viseu (POU74-00032), Faro/Cidade, Coimbra city if it duplicates
Coimbra Cernache, the three Cabo Carvoeiro ids, the Funchal/Horta/Ponta
Delgada id families, Lisboa Gago Coutinho and Lisboa Geofísico (already in the
19).

Selection rule (same as Phase 1): ≥ 18 valid hours/day on average in 2024,
2025 and 2026; the coverage table is written to
`ml/artifacts_2a/stations_2a.json` before any model is fitted.

> **WP1 result.** The pool above was the candidate list, not a promise. The
> four charter mainland sites and every other mainland candidate fail the
> coverage rule (see D6); the five island sites pass. The registry is
> therefore 19 `pt_live` + 5 island `train` = 24 stations. §3 WP1 and §8
> record the measured numbers. **Later (D12):** Lisboa Portela is added from
> the IEM ASOS archive as `IEMLPPT` (train-role) → 25 stations; C4 was frozen
> before that and still uses the 24-station dataset.

## 3. Work packages

### WP0 — Guards and scaffolding (0.5 day)

- `ml/guards_2a.py`: `FORBIDDEN_STATIONS` (12 ids), `FORBIDDEN_PERIODS`
  (`2025-07-01 → 2025-12-31`, `≥ 2026-12-26`), `assert_trainable(frame)`.
- `ml/test_phase2a.py`: a frame with a forbidden station or date raises; a
  clean frame passes.
- Acceptance: `uv run pytest` green; no change to any Phase 1–3 module.

### WP1 — Station registry (0.5 day)

- `ml/stations_2a.py` reads the GHCNh station list, filters `ISO_CODE = PT`,
  drops the foreign mislabels and duplicates in §2, and for each candidate
  downloads the 2024–2026 parquet to count valid hours per day.
- Output `ml/stations_2a.csv` with the `stations.csv` columns plus `set`
  (`pt_live`, `pt_new`, `island`), `region` (`mainland`, `azores`, `madeira`),
  `source` (`ghcnh`, later `ipma`), and `coast_km` computed with `ml/coast.py`.
- Acceptance: every kept station has a GHCNh id that returns 2024–2026 data;
  the coverage table shows ≥ 18 h/day; exclusions are listed with their
  reason.
- **Status: done (D6 cleared: drop the four mainland sites; later D12 adds
  `IEMLPPT` → 25 stations).** Output: 24 stations in
  `ml/stations_2a.csv` (19 `pt_live` + 5 island `train`: Lajes `POI0000LPLA`,
  Madeira `POI0000LPMA`, Ponta Delgada `POI0000LPPD`, Porto Santo
  `POMU0068524`, Santa Maria `POMU0068515`; 23.5–23.9 h/day in all three
  years), 52 excluded with reason in `ml/artifacts_2a/stations_2a.json`
  (31 coverage — 25 of them at ≈0 h/day in 2024, i.e. silent stations, and 6
  between 0.01 and 15.5 h/day; 17 duplicate ids; 4 foreign mislabels). The
  charter's four mainland sites fail the rule
  (see D6). Islands carry `region` = `azores` | `madeira`, mainland
  `mainland` (D1). Tests: `test_phase2a.py` WP1 block (9 tests).

### WP2 — Fetch layer and feature-availability probe (1 day)

- `ml/probe_models_2a.py` → `ml/artifacts_2a/availability.json`. Two separate
  questions: **coverage** (is the model defined at the location? 2-day request
  per region) and **variables** (one full-window request per model at the
  mainland station, `_previous_day1/2`, 2024-01-01 → archive end). Availability
  is a property of the model, not of the station, so the full probe runs once
  per model; `--derive-only` recomputes the feature block from the saved
  measurements without a request.
- `ml/fetch_2a.py` → `ml/data/raw_2a/openmeteo/<ghcn_id>_<model>.json` (72
  files: 24 stations × 3 models; 75 with `IEMLPPT` after D12) and
  `ml/data/raw/ghcnh/` (already there from
  WP1/Phase 1; the script fills any gap). Variables come from the probe
  whitelist: GFS carries the 8 confirmed fields, ECMWF and ICON carry 2 m
  temperature only (charter §5). The fetch is quota-aware and resumable.
- **Findings (measured 2026-12-25, window 2024-01-01 → 2026-12-22):**

| Finding | Detail |
|---|---|
| Archive start | `gfs_global` and ICON 2024-01-19T12:00; `ecmwf_ifs025` 2024-02-04T00:00; ECMWF `shortwave_radiation` 2024-03-06. The GFS archive also has an isolated 2023-12-01→12-29 segment, irrelevant here. |
| `icon_eu` and the Azores | HTTP 400 "No data is available for this location" at Lajes and Ponta Delgada: the 6.5 km domain does not reach the archipelago. ICON = `icon_eu` for mainland and Madeira, `icon_global` (13 km) for the three Azores stations. |
| Day-0-only variables | `cloud_cover_low/mid/high` and `soil_moisture_0_to_1cm` return values with the bare name but are **all-null with a `_previous_day` suffix in every model**. Not archived → not features. |
| Pressure levels | `temperature_850hPa` has no `_previous_day` variant (HTTP 400 in all four models); only the day-0 field exists → not a feature. |
| Usable features (8) | `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `wind_direction_10m`, `cloud_cover`, `pressure_msl`, `shortwave_radiation`, `dew_point_2m`. |
| Archive gaps | usable variables lose 0.3–0.5 % of hours after their start (77–131 h of ~25.6k); the whitelist allows ≤ 1 % (`MAX_GAP_RATE`). |
| Quota | 5,000 units/hour and **600 units/min minutely**. Measured 3-model station cost = **~155 units total** (GFS 8 vars × 2 leads ≈ 103, ECMWF T ≈ 26, ICON T ≈ 26) → full 72-file fetch ≈ **3,720 units**, fitting in ONE hourly window. Also measured: `x-ratelimit-remaining` is a **sliding ~1-hour window** (still 0 at 20:00:56 after a nominal 20:00:02 reset timestamp), and `archive-api.open-meteo.com` shares this exact pool (whereas `api.open-meteo.com` forecast/elevation APIs are separate). |
| **WP2 close-out (25 Dec, 20:07 UTC)** | **Done and verified (`ml/verify_fetch_2a.py` → `ml/artifacts_2a/fetch_report.json`, `ok: true`):** 72/72 files present and valid (61.7 MB), no missing series, timestamps sorted and unique, test-role files start `2026-01-01`. **Max after-start null rate:** GFS 0.0 %, ECMWF 0.0 %, ICON-EU 0.0 %, ICON-global 0.3 % (all well below `MAX_GAP_RATE` 1 %). **GFS parity vs v1:** 0 mismatches across all 10 shared series (5 vars × 2 leads) on all 19 live stations; response `elevation` matches v1 on every station. Model mapping by region: `icon_eu` on mainland/Madeira, `icon_global` on the 3 Azores stations. Fetch self-paced through minutely 429s (`retry 1..2` then success on 20:01–20:06 UTC); `fetch_2a.py` was subsequently hardened to pause on minutely 429s without consuming retry attempts and pace 4 s between model calls. 86 tests green (0 skipped). |

- The probe result **defines the feature set**: a variable not available in
  the previous-runs archive for 2024→ is not a feature (invariant 4). The
  charter's 850 hPa, low/mid/high cloud and soil-moisture ideas are out; wind
  direction (u/v), total cloud, shortwave and dewpoint survive for GFS.
- Acceptance: every station-model file present; null rate per variable
  reported; model slugs and archive start dates recorded.

### WP3 — Dataset builder (2 days)

- `ml/dataset_2a.py` → `ml/data/dataset_2a.parquet`, one row per
  (station, valid_time, lead), partitioned `train` = 2024-02-04..12-31 (D8), `select` = H1 2025,
  `dev` = H1 2026, `dev2` = H2 2026.
- Column groups:
  - keys: `station_id, set, region, valid_time, lead, partition`
  - targets: `obs_temp, normal, obs_anom = obs − normal`
  - NWP: `gfs_temp, ecmwf_temp, icon_temp, model_mean, model_spread`, GFS
    fields (`rh, wind_u, wind_v, cloud, pressure`), plus whatever WP2's probe
    confirms
  - bias: `bias_30d, bias_30d_hour, bias_7d_hour, bias_90d_hour, n_h,
    bias_missing`
  - station-anchored: `obs_anom_lag1`, `nbr_anom` (anomaly of station / k
    nearest stations at `issue − LAG_DAYS`, per cleared D11), `jumpiness` =
    abs(gfs(issue) − gfs(issue − 1)) for the same valid time
  - static: `lat, lon, elevation, elev_diff` (station − model grid elevation),
    `coast_km, relief_5km`, region flags
  - calendar: `hour_sin/cos, doy_sin/cos`
- Guards from WP0 run on every partition; `dev2` is built only for
  `pt_live` stations.
- **Parity test:** for the 19 live stations, `bias_30d_hour` must equal
  `dataset.parquet` exactly on 2026 rows — a regression check that the new
  builder has not changed the v1 rule.
- Acceptance: row counts per partition/set/lead; null report; parity test
  passes; dataset hash in `ml/artifacts_2a/config.json`.
- **Core built and tested offline (25 Dec, `ml/dataset_2a.py`, 15 tests in
  `ml/test_dataset_2a.py`):** loader, model merging, mean/spread, wind `u`/`v`,
  bias windows with the v1 cutoff, partitions by local date, guards, neighbour
  lookup. Normal-dependent columns are `NaN` until WP4 supplies normals.
  - **Parity test passes on local files:** `bias_30d` and `bias_30d_hour` match
    `dataset.parquet` on every 2026 row of all 19 live stations (>50k rows per
    column, max difference < 1e-9 °C). Note: v1 computes test-role stations'
    bias on their full 2026 history and only then keeps H2 rows; the builder
    must do the same (it does).
  - `obs_anom_lag1` keeps the plan's name; it is the anomaly at **t − 3 days**
    (same hour), not t − 1. `jumpiness` for lead 1 is `abs(day1 − day2)`; for
    lead 2 it needs `previous_day3`, which is not downloaded → `NaN`.
  - **Observation coverage (local, `ml/artifacts_2a/obs_coverage_2a.json`):**
    `dev` (H1 2026) on test-role stations is not uniform: Bragança, Portalegre
    and Sagres only start **2026-04-01** (~1.9–2.1k hours), the other nine start
    2026-01-06 to 02-05 (~2.1k; Porto Serra do Pilar 3.5k). `dev2` on `pt_live`
    is complete (~2.05–4.1k hours). WP5 must weight or stratify dev by station,
    not treat dev as a clean half-year.
  - **Observation quantisation (`ml/climate_2a.json`):** all **12 train-role**
    stations report **whole degrees** (≥76 % exact integers; 8 of 12 at 100 %),
    all **12 test-role** stations report **0.1 °C**. Whole-degree rounding adds
    uniform noise of sd ≈ 0.29 °C to training targets and to bias windows, and
    the model is evaluated on finer labels than it is trained on. Keep it in
    mind for loss/metric choices in WP5–WP6 (no decision taken).
- **WP3 done (25 Dec, 20:20 UTC):** `ml/data/dataset_2a.parquet` built by
  `ml/dataset_2a.py` with per-station normals and terrain columns; checks in
  `ml/artifacts_2a/dataset_2a_checks.json` and hash in `config.json`
  (`dataset_2a_sha256 = 4de70fad214e02c3c28d23984a3a4c5bf3ce762bd8333cb3daa0533e002ddec5`,
  round-trip verified on read-back).
  - **526,016 rows**, 24 stations. Partitions: `train` 12 stations (87,418 lead-1
    rows, local dates 2024-02-04..12-31 per D8), `select` 12 (47,726), `dev` 24
    (74,366: 52,841 pt_live + 21,525 island), `dev2` 19 `pt_live` only (53,498);
    equal row counts for lead 2. H2 2025, pre-2024-02-04 and post-2026-12-21
    rows absent (`assert_partitions` + `assert_trainable` pass).
  - **Parity with v1: 308,412 overlapping (station, valid_time, lead) rows,
    max |Δbias_30d| = 0.0 °C and max |Δbias_30d_hour| = 0.0 °C** (exact).
  - `model_n == 3` on **99.91 %** of rows (mean spread 0.886 °C); `normal` has
    **0 nulls**; `obs_anom_lag1` finite on 94.8 % and `nbr_anom` on 93.7 % of
    rows (missing only at the first days of each station's history);
    `elev_diff`/`relief_5km` 0 nulls; regions 19 mainland / 3 azores / 2 madeira.
  - **Leak check on real rows:** 0 training/select rows whose anomaly-lag
    observation timestamp falls in H2 2025 or after forecast issue time
    (D11 `issue_cutoff` verified). `dev` rows have `bias_30d_hour` missing on
    6.2 % (test-role stations whose GHCNh files start Jan–Apr 2026; trees
    handle NaN and `bias_missing` flags it).
  - Per-station normals confirmed distinct on real rows (Porto Jan normal
    8.97 °C vs Faro Jan 12.89 °C); a duplicate-timestamp bug from stacking both
    leads in the normal-series index was found on real data and fixed with
    `.unique()` + regression check.
  - Note: WP3's test suite grew to 21 tests in `test_dataset_2a.py` (incl.
    `after-start null rate > 1%` check for the verifier and D8 boundary).

### WP4 — Normals and terrain (1 day)

- `ml/normals.py`: hourly 2 m temperature 2000–2020 at the station
  coordinates (ERA5-Land via the Open-Meteo archive API, or the equivalent
  Copernicus download), smoothed per station × hour × day-of-year (31-day
  centred window, two harmonics) → `ml/data/normals.parquet`.
- `ml/terrain.py`: one call per station with `elevation=nan` to read the
  model grid elevation; eight points at 5 km for `relief_5km`; store
  `elev_diff` and `relief_5km` in `stations_2a.csv`.
- Acceptance: normals cover every station × 24 hours × 366 days with no NaNs;
  spot checks (Porto January ≈ 9 °C, Faro July ≈ 24 °C); licence/attribution
  recorded.
- **Offline parts done (25 Dec, `ml/normals.py`, `ml/terrain.py`, 13 new tests
  in `ml/test_normals_2a.py`):**
  - Terrain **downloaded and written** to `stations_2a.csv` (`grid_elev`,
    `elev_diff`, `relief_5km`). Two measured API facts: multi-location calls
    reject a scalar `elevation=nan` ("must have the same number of elements as
    coordinates" — pass `nan,nan,...`), and omitting `elevation` downscales to
    the 90 m DEM instead of returning grid height.
  - **`relief_5km` deviation:** computed on the 90 m DEM (`/v1/elevation`) of
    the 8 ring points rather than GFS grid heights, because GFS's ~13 km grid
    collapses a 5 km ring onto 1–3 cells (measured: all 8 ring points of Ponta
    Delgada, Porto Santo and Santa Maria snapped to one sea cell → `0.0`
    relief). On DEM, sea pixels are 0 m so island ring sd reflects coastal
    exposure (Ponta Delgada 114 m, Porto Santo 58 m, Santa Maria 74 m; Serra da
    Estrela test station `POM00008568` `elev_diff` +564 m and `relief_5km`
    271 m). Endpoints used: `api.open-meteo.com/v1/forecast` and `/v1/elevation`
    — they do **not** consume previous-runs quota.
  - **Normals fitting deviation:** two-harmonic Fourier series fitted per hour
    of day over all years (period 365.0 on a non-leap reference grid, 29 Feb at
    phase 58.5), not a 31-day sliding window; periodic with no 31 Dec/1 Jan
    seam. Rows keyed by `(month, day, hour_of_day)` with canonical `doy` 1–366
    (`Feb 28 = 59, Feb 29 = 60, Mar 1 = 61`) — raw `day_of_year` would shift
    Mar–Dec by one day in leap year 2024 (bug caught and fixed before use).
  - ERA5-Land download (2000–2020, 3 × 7-year chunks per station, downscaled to
    station elevation so normals and GFS 2 m T share an elevation reference,
    licence: Copernicus ERA5-Land attribution) is coded and tested offline
    (`era5_params`, `parse_era5_chunks`); it runs **after** WP2's download
    finishes. Measured 19:59 UTC: `archive-api.open-meteo.com` returns
    `x-ratelimit-limit: 5000.0` with `remaining: 0` during previous-runs
    exhaustion — **ERA5-Land shares the exact same 5,000/h hourly pool as
    previous-runs**. By contrast `api.open-meteo.com` (forecast and elevation
    APIs, used by `terrain.py`) is on a separate pool and returned HTTP 200
    throughout previous-runs exhaustion. IPMA normals still slot in per station
    via `combine_sources` (`source` column) if IPMA access is granted (D2).
  - **Bugs fixed in `dataset_2a.py` while wiring normals:**
    - `build_dataset` previously passed one shared timestamp-indexed normal
      series to all stations and `main()` read a `doy` table's `normal` column
      straight into a timestamp index. Now `build_dataset` takes the long
      normals table and builds each station's own normal series via
      `normal_for_timestamps` (and raises if a station lacks rows).
    - `obs_anom_lag1` / `nbr_anom` at literal `valid − 3 days` are **leaked**
      w.r.t. GHCNh's 3-day publication lag (Phase 0 audit: freshest observation
      at issue time `T0` is `T0 − 3 d`). At lead 1 that is `T0 − 2 d`, at lead 2
      `T0 − 1 d` — observations not yet published when the forecast is issued.
      Added `anom_mode="issue_cutoff"` (uses `valid − (lead + LAG_DAYS)` days =
      `issue − 3 d`, the same cutoff as `bias_30d`) and kept `"t_minus_3"`
      selectable for comparison only; cleared as default by D11 (25 Dec).
- **WP4 done (25 Dec, 20:10 UTC):** `ml/data/normals.parquet` built from
  `ml/data/raw_2a/era5_land/` span cache (71 ERA5-Land + 3 global-ERA5 span
  JSONs, 2000–2020) and `ml/artifacts_2a/normals_2a.json` written.
  - **24 stations × 8,784 rows = 210,816 rows, 0 NaNs**, every station 100 %
    non-null over all 184,104 hours of 2000–2020 (`era5_nonnull_min = 1.0`).
  - **Spot checks pass:** Porto Pedras Rubras January mean **8.97 °C** (plan
    ≈ 9 °C); Faro July mean **23.40 °C** (plan ≈ 24 °C).
  - **Source per station (D2):** 23 stations `era5-land`; **1 station `era5`** —
    **Santa Maria `POMU0068515`** (`stations_on_era5_fallback`). Deviation to
    flag: ERA5-Land (land-only 9 km reanalysis) returns **0 / 184,104 non-null
    hours** at `(36.97, -25.17)` even without `elevation` (its land-sea mask
    marks that cell as sea); global ERA5 (0.25°, same family, same station
    elevation downscaling) returns 184,104 / 184,104. Fallback is per-station,
    cached in separate `POMU0068515_era5_*.json` files, recorded in the
    `source` column and summary JSON. IPMA normals still override automatically
    via `combine_sources` (D2 primary) when/if available. Cost: 18.26 units per
    7-year span (~55/station, ~1,315 total); `archive-api` shares the 5,000/h
    previous-runs pool.
  - Licence/attribution recorded in `normals_2a.json` (Copernicus C3S ERA5-Land
    via Open-Meteo, CC BY 4.0).
  - **Terrain written to `stations_2a.csv`** (`grid_elev`, `elev_diff`,
    `relief_5km`), 24 rows; see WP4 offline block above for the DEM deviation.

### WP5 — Experiment harness (1 day)

- `ml/phase2a_experiments.py`: leave-one-station-out over the training
  stations; MAE per lead; skill against C0 recomputed on the same rows; per
  set (mainland / island) and per station; 7-day block bootstrap CI (4,000
  resamples).
- Pre-declared blocks, each with its hypothesis:

| Block | Adds | Hypothesis |
|---|---|---|
| E0 | C0 (v1 rule) recomputed on the new rows | baseline |
| E1 | `ecmwf_temp, icon_temp, model_mean, model_spread` | multi-model reduces MAE at unseen stations |
| E2 | GFS fields (wind u/v, cloud layers, whatever the probe allows) | sea-breeze and radiation regimes |
| E3 | station-anchored (anomaly lag, neighbour anomaly, jumpiness, bias at 7/90 days) | initial condition and regime context |
| E4 | normals + anomaly-space target | station-agnostic representation |
| E5 | static terrain and region flags | orography and island regime |
| E6 | capacity/cv fix only (grouped CV, caps) | isolates the training-procedure effect |

- Acceptance: `ml/artifacts_2a/experiments.json` reproducible; each block's
  result reported whether positive or null.
- **WP5 done (25 Dec, 20:45 UTC, 2,008 s):** `ml/phase2a_experiments.py` (+12
  offline tests in `test_experiments_2a.py`) ran E0 + E1–E6 on the 12 train-role
  stations' `train + select` rows (270,288 rows; 135,144 per lead), LOSO, C0
  recomputed on the same rows, 7-day block bootstrap (4,000 resamples, seed 42),
  per-set (mainland / island) and per-station; artifact
  `ml/artifacts_2a/experiments.json` bound to dataset sha `4de70fad…`.
  - **Method:** cumulative blocks (E1 = base + E1 adds, …, E5 = E4 + E5 adds;
    E6 = v1-style base features only with the WP6 procedure); target
    `gfs_plus_bias` for E1–E3/E5/E6 and `anomaly` for E4; per-block-lead
    hyperparameters selected by 5-fold GroupKFold-by-station early stopping on
    `train + select` (18 configs), then LOSO with fixed `(params, rounds)` —
    held-out station labels never used for fitting or early stopping.
  - **E0 C0 baseline (v1 rule `gfs + bias_30d_hour.fillna(0)`):** lead 1 MAE
    **0.979 °C** (raw GFS 1.279; mainland 1.157, islands 0.761), lead 2 MAE
    **1.030 °C** (raw GFS 1.326; mainland 1.228, islands 0.788).
  - **LOSO results (skill vs C0, 95 % CI; mainland / island split):**

| Block | Lead | MAE (°C) | Skill vs C0 | 95 % CI | Mainland skill | Island skill | Selected params / rounds |
|---|---|---|---|---|---|---|---|
| E1 multi-model | 1 | 0.863 | **+11.9 %** | [10.2, 13.7] % | +20.9 % | **−4.8 %** | leaves 31, min_leaf 1000, L2 10 / 436 |
| | 2 | 0.910 | **+11.7 %** | [9.7, 13.7] % | +20.9 % | **−6.0 %** | leaves 31, min_leaf 500, L2 1 / 559 |
| E2 + GFS wind/radiation/dewpoint | 1 | 0.851 | **+13.1 %** | [11.4, 14.8] % | +21.6 % | −2.8 % | leaves 31, min_leaf 500, L2 1 / 404 |
| | 2 | 0.901 | **+12.5 %** | [10.6, 14.6] % | +21.9 % | −5.5 % | leaves 31, min_leaf 500, L2 10 / 818 |
| E3 + station-anchored | 1 | 0.857 | +12.5 % | [10.9, 14.2] % | +21.4 % | −3.9 % | leaves 31, min_leaf 500, L2 1 / 574 |
| | 2 | 0.912 | +11.5 % | [9.7, 13.4] % | +20.4 % | −5.5 % | leaves 15, min_leaf 1000, L2 0 / 576 |
| E4 normals + anomaly target | 1 | 0.892 | +8.9 % | [7.2, 10.8] % | +18.1 % | −8.1 % | leaves 15, min_leaf 500, L2 0 / 708 |
| | 2 | 0.932 | +9.6 % | [7.7, 11.6] % | +18.2 % | −7.0 % | leaves 31, min_leaf 500, L2 1 / 579 |
| **E5 + terrain & region** | 1 | **0.835** | **+14.8 %** | [13.3, 16.3] % | +20.6 % | **+3.8 %** | leaves 31, min_leaf 500, L2 1 / 366 |
| | 2 | **0.877** | **+14.9 %** | [13.2, 16.7] % | +20.4 % | **+4.3 %** | leaves 15, min_leaf 500, L2 0 / 694 |
| E6 procedure only (base features) | 1 | 0.921 | +5.9 % | [4.4, 7.6] % | +7.8 % | +2.4 % | leaves 15, min_leaf 500, L2 0 / 412 |
| | 2 | 0.970 | +5.9 % | [4.0, 7.9] % | +8.0 % | +1.9 % | leaves 31, min_leaf 500, L2 10 / 564 |

  - **Findings:** (1) **E5 is the best block** (+14.8 % / +14.9 % vs C0, CI
    excludes 0 on both leads) and is the only block that makes the **island
    set positive** (+3.8 % / +4.3 %); without the `region`/terrain block, every
    feature block E1–E3/E6 **degrades island stations by 2.4–6.0 %** while
    helping mainland by ~20 %. (2) **E2 (wind direction/u-v, shortwave,
    dewpoint) adds ~1.2 pts over E1** on both leads. (3) **E3 adds nothing over
    E2** (slightly negative: −0.5 / −1.1 pts) — station-anchored lag/jumpiness
    features did not confirm their hypothesis on top of E2. (4) **E4 anomaly
    target is clearly worse** (−3.0 / −4.2 pts vs E3; −4.9 pts vs E5) — the
    hypothesis "anomaly space is a more station-agnostic representation" is
    **not confirmed** with this fit. (5) **E6 procedure-only gain is 5.9 %** on
    both leads, so grouped CV + caps alone recovers about half of C0's error
    reduction; the rest comes from the new feature families. (6) **Gate status
    (LOSO ≥ +10 % on one lead, ≥ 0 % on the other): E1, E2, E3, E5 pass; E4 and
    E6 do not.** A bug in the gate-flag lookup (read `overall` instead of
    `loso.overall`) was fixed and `experiments.json` corrected in place (no
    refit needed).

### WP6 — Training with the fixes (2 days)

- `ml/train_2a.py`: LightGBM, L1 objective, one model per lead, **GroupKFold
  by station** for early stopping, capacity caps (`num_leaves` 15/31,
  `min_data_in_leaf` 500/1000/2000, `lambda_l2` 0/1/10, `feature_fraction`
  0.6, `bagging_fraction` 0.8, seed 42).
- Two target variants: residual on `gfs + bias` (current) and anomaly space
  (`obs − normal`, with `gfs − normal` as a feature).
- Selection: mean LOSO MAE on `train` + `select`; final fit on all training
  stations.
- Acceptance: `ml/artifacts_2a/recipe.json` frozen with features, params,
  rounds, dataset hash, code version; LOSO table; beats C0 on unseen stations
  by ≥ 10 % on one lead and not worse on the other, else the recipe is
  reported as a null and 2a stops.
- **WP6 done (25 Dec, 21:52 UTC):** `ml/train_2a.py` (+3 offline tests in
  `ml/test_train_2a.py`: gate rule, fingerprint stability, two-run determinism
  with byte-identical model binaries) selected and froze **C4**. The 4
  variant×lead selection jobs ran in parallel (4 threads each; per-(variant,
  lead) cache in `ml/data/wp6_progress/`, ~23–32 min wall). Each job: 18-config
  capacity grid × (5-fold GroupKFold-by-station early-stopped rounds + 12-fold
  LOSO) on the 12 train-role stations' `train + select` rows (270,288 rows);
  `dev`/`dev2`/test-role rows never touched.
  - **Target variant:** `gfs_plus_bias` (residual on `gfs + bias_30d_hour`) mean
    LOSO MAE **0.8522 °C** vs `anomaly` (`obs − normal`, `gfs − normal`
    feature) **0.8737 °C** → `gfs_plus_bias` frozen; anomaly variant recorded
    as rejected (consistent with WP5 E4).
  - **Frozen C4:** 41 features (WP5 E5 block; `region` categorical),
    `y = obs − (gfs + bias_30d_hour.fillna(0))`, prediction `gfs + bias + model`.
    Lead 1: `num_leaves` 31, `min_data_in_leaf` 500, `lambda_l2` 10, **319
    rounds** → LOSO MAE **0.8300** vs C0 0.9795, **skill +15.26 %** (95 % CI
    [13.79, 16.84] %; mainland +20.6 %, islands +5.3 %). Lead 2: `num_leaves`
    31, `min_data_in_leaf` 500, `lambda_l2` 0, **537 rounds** → LOSO MAE
    **0.8745** vs C0 1.0304, **skill +15.14 %** (CI [13.48, 16.92] %; mainland
    +21.2 %, islands +3.5 %).
  - **Gate passed** (`frozen=true`): ≥ 10 % on one lead and ≥ 0 % on the other.
  - **Frozen hashes:** `recipe_sha256 2122af6c01e9f285b42f17a4636cfad8293772141af1addc5a7c88ae87bed51b`,
    dataset `4de70fad…`, dataset file `b5c8026d…`, git head `f52bccb8…`;
    models `ml/artifacts_2a/c4_lead1.txt` (sha256 `4e4cbd22…`) and
    `c4_lead2.txt` (`3d7d9350…`), git-ignored via `.gitignore`
    (`ml/artifacts_2a/*.txt`). Full 18-config audit tables for both variants
    are in `recipe.json` under `variants_audit`.

### WP7 — Freeze C4 and amend 2b (0.5 day)

- `ml/phase2a_c4.py`: issue-time predictor for C4 (same inputs as `predict.py`
  plus the new feeds), deterministic; tests for parity and determinism.
- `docs/model/forecast-phase2b-protocol.md`: C4 added to Part I §5, the new sources
  to §3, entry in the deviation log; gates H1–H4 and L1–L4 unchanged.
- Acceptance: recipe hash; 2b amended before any 2b computation.
- **WP7 done (25 Dec, 21:55 UTC):** `ml/phase2a_c4.py` (+4 tests in
  `ml/test_c4_2a.py`) is the deterministic issue-time predictor for C4:
  - `load_recipe` refuses a null recipe; `load_models` verifies each model's
    sha256 against `recipe.json`; `issue_features` calls the **same**
    `dataset_2a.build_station_2a` feature path with `with_partition=False`, so
    feature parity is by construction; `slice_window` limits live inputs to the
    past 100 days (90-day bias window + lag + leads + buffer); `forecast_day`
    returns lead 1 rows for UTC day+1 and lead 2 rows for day+2 with `gfs_temp`,
    `c0_temp` (v1 rule), `temp` (rounded 2 dp) and `fallback`;
    `live_request_params` builds per-region previous-runs requests (GFS 16
    series, ECMWF/ICON 2 each).
  - **Parity/determinism tests:** 100-day-window vs full-history feature matrix
    identical on every column; two calls produce identical predictions;
    predictions equal applying the frozen booster directly on full-history
    features; on real `dataset_2a.parquet` dev rows max |C4 − direct| = **0.0**
    and all finite.
  - **`docs/model/forecast-phase2b-protocol.md` amended (Part I only, Part II
    untouched):** §3 Phase 2a sources addendum (12 train-role stations incl. 5
    islands, multi-model previous-runs, ERA5-Land/ERA5 normals, 90 m DEM
    terrain, GHCNh lag/D11), §5 **C4** added with features/params/rounds/
    hashes/LOSO skill, §12 deviation log entries, §13 decision record line.
    Gates H1–H4 and L1–L4 unchanged.
  - Live pipeline untouched: `predict.py`, `verify.py` and `fc/` payloads
    unchanged (plan §9 DoD).

### WP8 — IPMA adapter (blocked on the owner's API request)

- `ml/ipma.py`: normalises the IPMA response to the GHCNh schema (station,
  timestamp, temperature) and merges the stations into `stations_2a.csv` with
  `source = ipma`.
- On arrival: rerun WP1 coverage check, WP3–WP6 with the added stations.
- Acceptance: coverage table; no change to existing stations.

### WP9 — Report (0.5 day)

- `docs/model/forecast-phase2a-report.md`: experiment table, ablation, LOSO results,
  what was frozen, what failed, what is deferred.
- **WP9 done (25 Dec):** report written (`docs/model/forecast-phase2a-report.md`):
  outcome and frozen recipe hashes, D1–D11, data/feature whitelist findings,
  dataset checks, normals/terrain, WP5 E0–E6 table with hypothesis verdicts,
  WP6 variant comparison and per-station LOSO (incl. Porto Santo −6.2 %/−9.3 %
  caveat), WP7 predictor/protocol amendment, failures/deferred items,
  reproduction commands and artifact inventory.
- **Definition of done (§9):** `recipe.json` frozen ✓; report written ✓; 2b
  protocol amended before any 2b computation ✓; live pipeline unchanged
  (`predict.py`, `verify.py`, `fc/` payloads) ✓. WP8 remains blocked on IPMA
  access.

## 4. Sequencing and effort

| Order | WP | Days | Depends on |
|---|---|---|---|
| 1 | WP0 | 0.5 | — |
| 2 | WP1 | 0.5 | WP0 |
| 3 | WP2 | 1 | WP1 |
| 4 | WP3 | 2 | WP2 |
| 5 | WP4 | 1 | WP1 |
| 6 | WP5 | 1 | WP3, WP4 |
| 7 | WP6 | 2 | WP5 |
| 8 | WP7 | 0.5 | WP6 |
| 9 | WP8 | 1 | IPMA data |
| 10 | WP9 | 0.5 | WP7 |

Total ≈ 10 working days on the critical path; WP4 and WP8 can run in parallel.

Progress: WP0–WP9 done (C4 frozen: recipe sha `2122af6c…`, LOSO skill +15.26 % /
+15.14 % vs C0; 2b protocol amended before any 2b computation; all tests
green; report `docs/model/forecast-phase2a-report.md`). WP8 blocked on IPMA access.
Decisions D1–D11 cleared by the owner. **Post-2a addendum (25 Dec 2026,
D12–D15):** Lisboa Portela recovered from IEM ASOS as the 25th station
(`IEMLPPT`, train-role) and the dataset rebuilt (`00297ce7…`) with C4 left
frozen for Phase 2b; hourly IPMA `observations.json` archive and weekly
candidate refit workflows added (see §"Post-2a addendum" below).

## 5. Test plan

- Unit: guards, coverage rule, normals smoothing, feature formulas.
- Regression: `bias_30d_hour` parity on the 19 live stations (WP3).
- Leakage: forbidden station / period frames raise; no `obs_temp`-derived
  feature at valid time except the lagged anomaly (t − 3).
- Determinism: two runs of `train_2a.py` produce identical models; two runs of
  `dataset_2a.py` produce the same hash.
- Interface: `phase2a_c4.py` produces the same values as the training frame
  for a sample issue day.

## 6. Budget

- Open-Meteo: one-off historical fetch, ~40 stations × 3 models ≈ 120 calls;
  the daily 19 calls of Phase 3 are unchanged. Well inside 10k/day.
- GHCNh and the station list: free.
- ERA5-Land normals: one-off download, attribution required.
- No new secrets or buckets; `ml/artifacts_2a/` is committed except model
  binaries (git-ignored as today).

## 7. Risks

| Risk | Mitigation |
|---|---|
| Probe shows ECMWF/ICON or extra variables are not in the previous-runs archive | feature set is whatever the probe confirms; record it in `availability.json` |
| New stations fail coverage | **materialised (D6):** the four charter mainland sites are in the GHCNh list but report 0–6.7 h/day; only the five island sites pass. 2a trains on 19 + 5; mainland density waits for IPMA (WP8) |
| Islands degrade the mainland model | region flag first; separate island model only if the flag is not enough |
| 2a overfits `dev` again | grouped CV, capacity caps, LOSO as the primary metric |
| IPMA delayed | WP8 is off the critical path; 2a completes without it |
| Normals licence | ERA5-Land attribution recorded; fall back to IPMA normals if terms differ |

## 8. Decisions cleared before WP1

All five were answered by the owner before WP1 started; the default column is
kept for the record.

| # | Decision | Default | Owner's answer (cleared) |
|---|---|---|---|
| D1 | Islands: train with a region flag, or hold out as an unseen group? | train with flag; report mainland-only and all-station LOSO separately | **train with a `region` flag** — island climate is more humid and behaves differently from the mainland. Report mainland-only and all-station LOSO separately. |
| D2 | Normals source: ERA5-Land (Copernicus, attribution) or IPMA normals? | ERA5-Land hourly | **IPMA normals primary, ERA5-Land fallback.** A station without IPMA normals uses ERA5-Land; the source is recorded per station (`normals_source`). |
| D3 | Hard rule that only variables present in the previous-runs archive can be features? | yes (issue-time parity) | **yes** — `availability.json` (WP2) is the feature whitelist; a variable not confirmed there cannot be a feature. |
| D4 | IPMA request scope (stations, years, variables) — owner sends | hourly 2 m T + metadata, 2024 → present | **yes, as drafted** (Annex E of the model card). WP8 stays blocked until the owner's request is granted. |
| D5 | Ensemble mean/spread in 2a or deferred to 2c-B? | deferred (member retention is ~3 days; mean/spread archive to verify) | **deferred to 2c-B.** 2a uses deterministic runs only. |

### Decisions raised by WP1 and cleared

D6 — the four mainland sites named in the charter (Évora, Lisboa Portela,
Sintra, Alverca) cannot be used from GHCNh at the frozen ≥ 18 h/day rule:

| Site | GHCNh 2024 / 2025 / 2026 h/day | ISD 2024 / 2025 hours |
|---|---|---|
| Évora POMU0068557 | 0 / 0 / 0 (no file, 404) | 1 h in 2024 |
| Lisboa (Portela) POU00008536 | 0 / 0 / 0 (no file, 404) | — (085360: 8,419 / 5,593 h) |
| Sintra POI0000LPST | 6.73 / 6.58 / 6.33 | 2,400 / 1,537 h |
| Alverca POI0000LPAR | 5.82 / 5.96 / 5.74 | 2,073 / 1,365 h |
| Ota POI0000LPOT (extra) | 0.00 / 0.00 / 0.01 | — |

No threshold relaxation helps: the best mainland candidate reports 6.7 h/day
(~06–13 UTC, daytime only), which cannot support a 24-hour bias profile, and
the ISD bucket has no 2026 partition.

- **D6 answer: drop the four sites for 2a.** The registry stays at 19 live +
  5 island stations. Mainland density is deferred to IPMA (WP8); 2a does not
  wait for it.
  - *Reopened for Lisboa Portela only (25 Dec 2026, D12):* the site is recovered
    from the IEM ASOS archive (NOAA/NWS routine hourly METARs, 24.0 / 23.8 /
    23.9 h/day in 2024–2026) as `IEMLPPT`, train-role mainland. Sintra,
    Alverca, Ota and Évora remain dropped.
- **D7 answer: keep the five islands only.** Horta (15.46 / 17.48 / 20.52
  h/day) is not admitted by exception; Corvo, Graciosa, São Jorge, Pico and
  Angra (2026-only, 13–17 h/day) are not used, not even as dev sites.

**Measured support for D1 (island region flag).** From local GHCNh observations
(`ml/climate_2a.py` → `ml/artifacts_2a/climate_2a.json`), islands minus the 7
mainland train-role stations (2024–2026, UTC days, ≥20 h/day for diurnal range):

| Metric | Islands | Mainland train | Difference |
|---|---|---|---|
| Diurnal temperature range | 4.34 °C | 8.85 °C | **−4.51 °C** |
| Seasonal amplitude (Jul − Jan mean) | 5.34 °C | 10.41 °C | **−5.07 °C** |
| Temperature standard deviation | 3.35 °C | 5.43 °C | −2.08 °C |
| Mean RH | 76.4 % | 75.0 % | +1.37 points |
| Hours with RH ≥ 90 % | 11.4 % | 23.0 % | −11.6 points |
| Dew-point depression (T − Td) | 4.42 °C | 5.09 °C | −0.67 °C |

The islands are **far more thermally oceanic**, but **not more humid on
average** than the mainland training sites — Azores stations are humid (79.4 %
RH, T − Td 3.79 °C), Madeira is not (72.0 %, 5.37 °C). The island group also
mixes two archipelagos whose humidity differs by 7 points. Whether `region` is
enough or `archipelago` (mainland/azores/madeira) is better is open (D10).

### Decisions for WP3 raised by WP2 — cleared (25 Dec 2026)

All four were answered by the owner on 25 Dec 2026 with the recommended option
and are applied as defaults in `ml/dataset_2a.py` (with tests):

| # | Decision | Cleared answer (applied) |
|---|---|---|
| D8 | Training start given ECMWF's archive starts 2024-02-04 (GFS/ICON 2024-01-19) | **Drop pre-2024-02-04 rows from `train`** (`TRAIN_START_2A = 2024-02-04`, enforced by `assert_partitions`); all `train` rows have GFS, ECMWF and ICON present. Costs 34 days of 366. |
| D9 | `icon_temp` mixes `icon_eu` (mainland, Madeira) and `icon_global` (Azores) | **One `icon_temp` column plus the `region` column** — every row has GFS/ECMWF/ICON temperatures and `model_mean`/`model_spread` are well defined on all rows; Azores rows identifiable by `region == "azores"`. |
| D10 | Region encoding: 3-value `region` or binary island flag? | **3-value `region` (`mainland`, `azores`, `madeira`)** — separates the two archipelagos (which our climate check showed differ by ~7 RH points on average); encode as a categorical feature in training. |
| D11 | Anomaly-lag timestamp vs GHCNh's 3-day observation lag | **`issue_cutoff` (`valid − (lead + 3) d` = `issue − LAG_DAYS`)** for `obs_anom_lag1` and `nbr_anom` — the freshest observation published at issue time, identical cutoff to `bias_30d`. Literal `t − 3 d` would read observations 1–2 days newer than available at issue time. Leak-free default (`anom_mode="issue_cutoff"`); `"t_minus_3"` kept only for diagnostic comparison. |

### Post-2a addendum — cleared 25 Dec 2026 (D12–D15)

Raised by the owner after WP9 ("build both A and B; weekly training through a
workflow"), cleared before implementation:

| # | Decision | Cleared answer (applied) |
|---|---|---|
| D12 | Add Lisboa Portela from IEM ASOS as the 25th station, but C4 was frozen for Phase 2b the same day (live window opens 2026-12-26 00:00 UTC) | **Keep C4 frozen; train candidates.** `IEMLPPT` joins the registry (train-role, `pt_new`, mainland, `source=iem`); `dataset_2a.parquet` is rebuilt (new hash `00297ce7…`) and documented as a deviation. The frozen recipe `2122af6c…` and its boosters are untouched and remain the C4 evaluated by 2b; the 25-station dataset feeds only the weekly candidate. |
| D13 | Where the hourly IPMA archive and weekly training outputs live | **Supabase bucket `gfs`**, prefixes `ipma/` and `ml/` (existing `SUPABASE_URL` / `SUPABASE_SERVICE_KEY`; same public bucket as `fc/`). |
| D14 | What the weekly workflow runs | **Refit with frozen hyperparameters**: tests, rebuild dataset, refit both leads with the frozen C4 params/rounds (`train_2a.refit_recipe`), publish candidate recipe + LOSO metrics. No grid re-selection; candidate is never promoted automatically (`frozen=false`, `candidate_of=2122af6c…`). |
| D15 | How CI gets the git-ignored training inputs | **Cache in Supabase**: `ml/cache/inputs.tar.gz` (GHCNh, Open-Meteo previous-runs, IEM LPPT, normals, frozen boosters) via `sync_cache.py`; seeded once by dispatching the workflow with `seed_cache=true` (or `seed_and_retrain=true`). Bulky raw downloads are checkpointed separately in `ml/cache/seed_inputs.tar.gz`, saved even on seed failure, so retries resume. |

Delivered with D12–D15:

- `ml/iem_asos.py` → `ml/data/raw_2a/iem/IEMLPPT_{2024,2025,2026}.parquet` +
  `artifacts_2a/iem_lppt.json` (provenance, coverage, 1 °C METAR resolution
  caveat). `stations_2a.py` adds the `IEM_STATIONS` row and the recovery note
  on the GHCNh exclusion (`POU00008536`); `fetch_2a.ensure_ghcnh` skips
  `source=iem`; `dataset_2a.observation_paths` routes observations by source.
  LPPT inputs: 3 Open-Meteo files (elevation 123 m, 26,088 h), ERA5-Land
  normals (Jan 10.5 °C, Jul 21.5 °C), terrain grid_elev 120 m, elev_diff 3.0,
  relief_5km 48.3. Dataset: 559,252 rows (+33,236 LPPT; train 15,934,
  select 8,682, dev 8,620; no dev2), 0 nulls in core features; the k=4
  neighbour anomaly of 5 Lisbon-area stations now includes LPPT (documented
  in the report). `dataset_2a_sha256 00297ce7…`, file sha `3f0a1d1f…`.
- `ml/ipma_archive.py` + `.github/workflows/ipma-archive.yml` (hourly at :17):
  `observations.json` → one Parquet per UTC day under `ipma/observations/`,
  `ipma/stations.json`, `ipma/latest.json`; −99.0 → NULL; idempotent
  (de-dup on station × hour); attribution "Fonte: IPMA".
- `ml/train_2a.py --refit-from` / `refit_recipe`; `ml/weekly_retrain.py`
  (`refresh` / `rebuild` / `publish` / `all`); `ml/sync_cache.py` (`push` /
  `pull` / `push-seed` / `pull-seed`); `.github/workflows/train-weekly.yml`
  (Mondays 03:15 UTC + `workflow_dispatch` with `refresh_observations`,
  `seed_cache` and `seed_and_retrain` inputs).
  Candidate published to `ml/candidates/<UTC stamp>/` + `ml/latest.json`.
  Local end-to-end refit on the 25-station dataset: gate pass, LOSO skill
  +15.78 % / +15.37 % (LPPT held out: +19.7 % / +19.8 %), 66 s; candidate sha
  `7324df77…`.

## 9. Definition of done for 2a

- `ml/artifacts_2a/recipe.json` frozen (or a documented null).
- `docs/model/forecast-phase2a-report.md` written with every block's result.
- 2b amended with C4 and the new sources, before any 2b computation.
- No change to the live pipeline (`predict.py`, `verify.py`, `fc/` payloads).
