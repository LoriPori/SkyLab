# SkyLab Forecast — Phase 2a report

25 December 2026 · WP0–WP7 and WP9 complete; WP8 blocked on IPMA access.
Prepared before any Phase 2b computation: no 2b test (H2 2025) or live-window
(2026-12-26 →) scoring has been run, and no live pipeline file (`predict.py`,
`verify.py`, `fc/` payloads) was changed.

> **Addendum (same day, after the freeze):** §13 records D12–D15 — Lisboa
> Portela recovered from IEM ASOS as `IEMLPPT` (25th station, train-role), the
> dataset rebuilt (`00297ce7…`), the hourly IPMA archive and the weekly
> candidate refit workflow. C4 (`recipe_sha256 2122af6c…`) and every number in
> §1–§12 are unchanged.

## 1. Outcome

**C4 is frozen and passes the pre-declared gate on leave-one-station-out (LOSO)
evaluation over the 12 train-role stations (`train` + `select`, 270,288 rows).**

| Item | Value |
|---|---|
| Recipe | `ml/artifacts_2a/recipe.json` (`frozen: true`) |
| Recipe hash | `2122af6c01e9f285b42f17a4636cfad8293772141af1addc5a7c88ae87bed51b` |
| Target | `gfs_plus_bias`: `y = obs − (gfs + bias_30d_hour.fillna(0))`; prediction `(gfs + bias_30d_hour.fillna(0)) + model` |
| Features | 41 (WP5 block E5, cumulative; `region` categorical) |
| Models | LightGBM L1, one per lead; `c4_lead1.txt` / `c4_lead2.txt` (sha256 in recipe) |
| Lead 1 LOSO | MAE **0.8300 °C** vs C0 0.9795 → **skill +15.26 %** (95 % CI [13.79, 16.84] %) |
| Lead 2 LOSO | MAE **0.8745 °C** vs C0 1.0304 → **skill +15.14 %** (95 % CI [13.48, 16.92] %) |
| Mainland (7 stations) | +20.6 % / +21.2 % |
| Islands (5 stations) | +5.3 % / +3.5 % (mixed per station, see §7.3) |
| Gate | PASS: ≥ 10 % on one lead and ≥ 0 % on the other |
| Dataset | `ml/data/dataset_2a.parquet`, 526,016 rows; sha `4de70fad…` (file `b5c8026d…`) |
| Code | git HEAD `f52bccb8…`; sha256 of 2a source files in recipe |
| Predictor | `ml/phase2a_c4.py` (issue-time, deterministic; parity max diff 0.0 on real dev rows) |
| 2b protocol | `docs/model/forecast-phase2b-protocol.md` amended (Part I §3, §5, §12, §13) before any 2b computation; gates unchanged |

Tests: **122 passed** across `ml/` at the freeze (v1 tests + 2a tests: WP0
guards, WP1 registry, WP2 fetch/probe, WP3 dataset, WP4 normals/terrain, WP5
experiments, WP6 training, WP7 C4 predictor); **139 passed** after the post-2a
addendum (§13.4).

## 2. Decisions cleared by the owner (D1–D11)

| # | Decision | Cleared answer |
|---|---|---|
| D1 | Islands: train with a region flag or hold out? | Train with `region` flag; report mainland-only and all-station LOSO separately |
| D2 | Normals source | IPMA primary, ERA5-Land fallback, `source` recorded per station |
| D3 | Feature whitelist | Only variables confirmed in `availability.json` can be features |
| D4 | IPMA request scope | As drafted (Annex E); WP8 blocked until access granted |
| D5 | Ensemble spread | Deferred to 2c-B |
| D6 | Four charter mainland sites failing coverage | Dropped for 2a (Évora, Lisboa Portela 404; Sintra 6.3–6.7 h/day; Alverca 5.7–6.0 h/day) |
| D7 | Islands | Keep the 5 islands only (Horta and 2026-only islands excluded) |
| D8 | Training start vs ECMWF archive start (2024-02-04) | Drop pre-2024-02-04 rows from `train` |
| D9 | `icon_temp` mixes `icon_eu` (mainland/Madeira) and `icon_global` (Azores) | One `icon_temp` column plus `region` |
| D10 | Region encoding | 3-value `region` (mainland / azores / madeira) |
| D11 | Anomaly-lag timestamp vs GHCNh 3-day lag | `issue_cutoff`: `valid − (lead + 3) days` (same cutoff as `bias_30d`); literal `valid − 3 d` would leak unpublished observations |

Deviations recorded (details in the plan and in protocol §12):

- `relief_5km` measured on the 90 m DEM (`/v1/elevation`) rather than GFS grid
  heights, because GFS's ~13 km grid collapses a 5 km ring onto 1–3 cells
  (measured: 0.0 relief on Ponta Delgada, Porto Santo, Santa Maria).
- Normals: 2-harmonic Fourier fit per UTC hour over all years (non-leap
  reference grid, 29 Feb at phase 58.5), not a 31-day sliding window.
- **Santa Maria `POMU0068515` uses global ERA5 instead of ERA5-Land** — flag
  for owner confirmation: ERA5-Land returns 0 / 184,104 non-null hours at its
  coordinate (land-sea mask marks the cell as sea); global ERA5 returns
  184,104 / 184,104 and is recorded as `source = "era5"` for that station only.
  IPMA normals still override automatically if/when available (D2).

## 3. Stations and data (WP1–WP2)

- **24 stations** (`ml/stations_2a.csv`): 19 `pt_live` (7 train-role + 12
  test-role) + 5 island train-role (Lajes, Madeira, Ponta Delgada, Porto Santo,
  Santa Maria) = **12 train-role, 12 test-role**. The 12 test-role stations
  never enter training, early stopping or selection. (25 stations after D12:
  `IEMLPPT` is added as a 13th train-role station — see §13.1.)
- 52 exclusions in the registry artifact: 31 coverage, 17 duplicates, 4 foreign.
- **Open-Meteo previous-runs archive (2024-01-01 → 2026-12-22), 72 files
  (61.7 MB), verified (`ml/artifacts_2a/fetch_report.json`, `ok: true`):**
  - Archive starts: GFS/ICON **2024-01-19T12:00**, ECMWF **2024-02-04T00:00**.
  - 8 confirmed variables: `temperature_2m, relative_humidity_2m,
    wind_speed_10m, wind_direction_10m, cloud_cover, pressure_msl,
    shortwave_radiation, dew_point_2m`. GFS carries all 8; ECMWF and ICON carry
    2 m temperature only.
  - Excluded by measurement: `temperature_850hPa` has no `_previous_day`
    variant (HTTP 400); `cloud_cover_low/mid/high` and
    `soil_moisture_0_to_1cm` are day-0 only (all-null with `_previous_day`);
    `icon_eu` does not cover the Azores (HTTP 400) → `icon_global` there.
  - After-start null rate: GFS 0.0 %, ECMWF 0.0 %, ICON-EU 0.0 %, ICON-global
    0.3 %. GFS parity vs v1: **0 mismatches** across all 10 shared series on
    all 19 live stations; downscaling `elevation` identical to v1.
  - Quota facts measured: 5,000 units/h and 600 units/min; 3-model station ≈
    155 units (GFS 8 vars ≈ 103, ECMWF T ≈ 26, ICON T ≈ 26); 72-file fetch ≈
    3,720 units (one window, 20:01–20:06 UTC). `x-ratelimit-remaining` is a
    sliding ~1 h window; `archive-api` shares this pool, `api.open-meteo.com`
    does not.

## 4. Dataset (WP3)

`ml/data/dataset_2a.parquet` — **526,016 rows**, 24 stations, one row per
(station, valid_time, lead); checks in `ml/artifacts_2a/dataset_2a_checks.json`.

| Partition | Stations | Lead-1 rows | Notes |
|---|---|---|---|
| `train` | 12 train-role | 87,418 | local dates 2024-02-04..2024-12-31 (D8) |
| `select` | 12 train-role | 47,726 | H1 2025 |
| `dev` | 24 | 74,366 | H1 2026 (52,841 `pt_live` + 21,525 island) |
| `dev2` | 19 `pt_live` | 53,498 | 2026-07-01..2026-12-21 |

Lead 2 has equal row counts. H2 2025, pre-2024-02-04 and post-2026-12-21 rows
are absent and guarded by `assert_partitions` / `assert_trainable`.

- **v1 parity:** 308,412 overlapping rows, max |Δ`bias_30d`| = 0.0 °C and max
  |Δ`bias_30d_hour`| = 0.0 °C (exact).
- `model_n == 3` on 99.91 % of rows; mean `model_spread` 0.886 °C; `normal`
  0 nulls; `obs_anom_lag1` finite 94.8 %, `nbr_anom` 93.7 % (missing only at
  the start of each station's history); `elev_diff`/`relief_5km` 0 nulls.
- Leak check on real rows: 0 `train`/`select` rows whose anomaly-lag
  observation time falls in H2 2025 or after issue time.
- Findings carried forward: training stations report whole degrees (adds ≈
  0.29 °C rounding noise to targets/bias windows) while test stations report
  0.1 °C; test-role GHCNh files start Jan–Apr 2026 so `dev` is uneven across
  test stations (three start 2026-04-01).

## 5. Normals and terrain (WP4)

- `ml/data/normals.parquet`: **210,816 rows** (24 stations × 8,784), 0 NaNs,
  100 % non-null over 2000–2020 for every station. Sources: 23 `era5-land`,
  1 `era5` (Santa Maria, see §2). Spot checks: **Porto Pedras Rubras January
  8.97 °C** (plan ≈ 9 °C), **Faro July 23.40 °C** (plan ≈ 24 °C). Licence:
  Copernicus C3S ERA5-Land via Open-Meteo (CC BY 4.0), recorded in
  `ml/artifacts_2a/normals_2a.json`. Cost: 18.26 units per 7-year span
  (~55/station, ~1,315 total).
- Terrain in `stations_2a.csv` (`grid_elev`, `elev_diff`, `relief_5km`):
  GFS grid elevation via `elevation=nan`; relief via 90 m DEM ring. Examples:
  Serra da Estrela station `POM00008568` `elev_diff` +564 m, `relief_5km`
  271 m; Ponta Delgada `elev_diff` +78.9 m, `relief_5km` 114 m.

## 6. WP5 — experiment blocks (LOSO, `train` + `select`)

C0 baseline (`gfs + bias_30d_hour.fillna(0)`): lead 1 MAE **0.979 °C** (raw GFS
1.279; mainland 1.157, islands 0.761); lead 2 **1.030 °C** (raw GFS 1.326;
mainland 1.228, islands 0.788).

| Block | Adds | Lead 1 skill vs C0 | Lead 2 skill vs C0 | Mainland / Island (L1, L2) | Hypothesis |
|---|---|---|---|---|---|
| E0 | C0 baseline | — | — | — | baseline |
| E1 | multi-model (`ecmwf_temp, icon_temp, model_mean, model_spread, gfs_minus_*`) | **+11.9 %** [10.2, 13.7] | **+11.7 %** [9.7, 13.7] | +20.9 % / **−4.8 %**; +20.9 % / **−6.0 %** | confirmed on mainland, **not confirmed on islands** |
| E2 | + GFS wind u/v/dir, shortwave, dewpoint, dewpoint depression | **+13.1 %** [11.4, 14.8] | **+12.5 %** [10.6, 14.6] | +21.6 % / −2.8 %; +21.9 % / −5.5 % | confirmed (+1.2 pts over E1) |
| E3 | + station-anchored (`obs_anom_lag1, nbr_anom, jumpiness, bias_7d/90d, bias_missing, n_h`) | +12.5 % [10.9, 14.2] | +11.5 % [9.7, 13.4] | +21.4 % / −3.9 %; +20.4 % / −5.5 % | **not confirmed** (−0.5 / −1.1 pts vs E2) |
| E4 | + normals & anomaly-space target (`obs − normal`, `gfs_anom`) | +8.9 % [7.2, 10.8] | +9.6 % [7.7, 11.6] | +18.1 % / −8.1 %; +18.2 % / −7.0 % | **not confirmed** (−3.0 / −4.2 pts vs E3) |
| **E5** | + terrain & `region` (`elev_diff, relief_5km, region`) | **+14.8 %** [13.3, 16.3] | **+14.9 %** [13.2, 16.7] | +20.6 % / **+3.8 %**; +20.4 % / **+4.3 %** | **confirmed — best block** |
| E6 | procedure only (base features, grouped CV + caps) | +5.9 % [4.4, 7.6] | +5.9 % [4.0, 7.9] | +7.8 % / +2.4 %; +8.0 % / +1.9 % | isolates training procedure: +5.9 % alone |

Key findings: (1) multi-model and GFS extra fields deliver most of the gain on
mainland but **degrade island stations** until the `region`/terrain block is
added; (2) E5 is the best block on both leads and the only one positive on
islands; (3) station-anchored features (E3) and the anomaly-space target (E4)
did not improve over E2/E3 on this setup; (4) grouped CV + capacity caps alone
give +5.9 %, about half of the final gain. Artifact:
`ml/artifacts_2a/experiments.json` (bound to dataset sha `4de70fad…`).

## 7. WP6 — frozen C4 recipe

### 7.1 Target variant

Both WP6 target variants were run over the full 18-config capacity grid
(`num_leaves` {15, 31} × `min_data_in_leaf` {500, 1000, 2000} × `lambda_l2`
{0, 1, 10}), 5-fold GroupKFold-by-station early stopping, config selected by
LOSO MAE on `train + select`:

| Variant | Lead 1 best LOSO MAE | Lead 2 best LOSO MAE | Mean |
|---|---|---|---|
| **`gfs_plus_bias` (selected)** | **0.8300** (skill +15.26 %) | **0.8745** (+15.14 %) | **0.8522** |
| `anomaly` (`obs − normal`, `gfs − normal` feature) | 0.8509 (+13.13 %) | 0.8965 (+13.00 %) | 0.8737 |

### 7.2 Frozen parameters

| Lead | `num_leaves` | `min_data_in_leaf` | `lambda_l2` | Rounds | LOSO MAE | C0 MAE | Skill [95 % CI] |
|---|---|---|---|---|---|---|---|
| 1 | 31 | 500 | 10.0 | 319 | 0.8300 | 0.9795 | +15.26 % [13.79, 16.84] % |
| 2 | 31 | 500 | 0.0 | 537 | 0.8745 | 1.0304 | +15.14 % [13.48, 16.92] % |

Common: `objective=regression_l1`, `learning_rate=0.05`,
`feature_fraction=0.6`, `bagging_fraction=0.8`, `bagging_freq=1`, seed 42,
deterministic, 8 threads. Two full runs produce byte-identical model binaries
and identical `recipe_sha256` (`test_train_2a.py`).

### 7.3 Per-station LOSO (frozen C4)

| Station | Region | Lead 1 skill | Lead 2 skill |
|---|---|---|---|
| Monte Real | mainland | +28.4 % | +27.4 % |
| Beja | mainland | +19.3 % | +21.2 % |
| Montijo | mainland | +20.9 % | +20.9 % |
| Porto Pedras Rubras | mainland | +19.4 % | +19.9 % |
| Faro | mainland | +18.1 % | +19.3 % |
| Ovar | mainland | +18.8 % | +19.1 % |
| Cascais | mainland | +18.2 % | +20.3 % |
| Ponta Delgada | azores | +16.2 % | +20.7 % |
| Santa Maria | azores | +5.3 % | +4.4 % |
| Lajes | azores | +0.3 % | −1.5 % |
| Madeira | madeira | +7.9 % | −0.8 % |
| **Porto Santo** | madeira | **−6.2 %** | **−9.3 %** |

Caveat: C0 is already very accurate on the islands (MAE 0.62–0.81 °C vs
0.99–1.35 °C on mainland), so island headroom is small and only 5 island
stations are in LOSO; **Porto Santo loses to C0 on both leads** and Madeira /
Lajes are ~neutral at lead 2. The gate was on pooled LOSO, not per station.
Any island-specific claim must come from Phase 2b's historical/live windows.

### 7.4 Audit trail

`recipe.json` carries the full 18-config table per variant and lead
(`variants_audit`), per-set and per-station LOSO, bootstrap CIs, model file
sha256s, dataset sha (`4de70fad…`), dataset file sha (`b5c8026d…`), git head
(`f52bccb8…`) and source-file sha256s.

## 8. WP7 — C4 issue-time predictor and 2b amendment

- `ml/phase2a_c4.py`: `load_recipe` (refuses null recipe), `load_models`
  (verifies model sha256), `issue_features` (reuses
  `dataset_2a.build_station_2a` with `with_partition=False` → feature parity by
  construction), `slice_window` (past 100 days), `forecast_day` (lead 1 on UTC
  day+1, lead 2 on day+2; columns `valid_time, lead, gfs_temp, c0_temp,
  temp_hat, temp, fallback`), `live_request_params` (per-region previous-runs
  requests). Tests: feature parity window vs full history, prediction parity,
  determinism, C0 rule, per-region params, real-artifact check (max diff 0.0).
- `docs/model/forecast-phase2b-protocol.md`: Part I §3 addendum (C4 sources), §5 C4
  entry (features, params, rounds, hashes, LOSO skill), §12 deviation log,
  §13 decision record. Part II (2c) untouched. Gates H1–H4 and L1–L4 unchanged.
- Live pipeline untouched: `predict.py`, `verify.py`, `fc/` payloads unchanged.

## 9. What failed / did not confirm / caveats

- 4 charter mainland sites failed coverage → dropped (D6); mainland density
  waits for IPMA (WP8).
- 850 hPa temperature, low/mid/high cloud, soil moisture are not in the
  previous-runs archive → not features (D3); `icon_eu` absent over Azores.
- E3 (station-anchored) and E4 (anomaly-space target) did not confirm their
  hypotheses; E4 clearly worse than E2/E3; anomaly variant also lost in WP6.
- Islands: without `region`/terrain every block degrades island stations; with
  E5 the island set is positive but Porto Santo loses to C0 on both leads.
- Whole-degree quantisation of training stations (≈ 0.29 °C noise) vs 0.1 °C
  test labels is a known mismatch for 2b/2c metric choices.
- ERA5-Land land mask missing at Santa Maria → global ERA5 fallback (flagged
  in §2 for owner confirmation).
- `relief_5km` from GFS grid was degenerate → 90 m DEM used (deviation).

## 10. Deferred / next

- **WP8 IPMA adapter:** blocked on the owner's IPMA API request (D4). On
  arrival: rerun coverage, merge stations into `stations_2a.csv`, rerun
  WP3–WP6 with IPMA normals primary (`combine_sources` already supports it).
- **Phase 2b:** run C4 vs C0–C3 on the pre-registered historical test (H2 2025)
  and live confirmation window; `dev`/`dev2` were not used for selection and
  are untouched. Protocol already amended. **Done 26 Dec 2026:** C4 passed the
  historical gate H1–H4 (+24.72 % / +24.13 %); C1/C2 failed; C4 advances to the
  90-day live confirmation (cutoff 2027-03-28). See
  `docs/model/forecast-phase2b-report.md`.
- **Phase 2c-A:** implemented 26 Dec 2026 — rolling 30-day conformal intervals
  for the daily mean in `fc/latest.json` / `fc/scores.json`
  (`ml/phase2c_intervals.py`, `ml/artifacts_2c/static_q.json`; observed-hour
  amendment logged in the protocol §2c.14). See
  `docs/model/forecast-phase2c-report.md`.
- **Phase 2c-0 / 2c-B:** 2c-0 completed 26 Dec 2026 with a null result (G5
  flag lift 1.15× / 1.16× < 1.5×), so **2c-B stops**; ensemble spread deferred
  (D5) to a separate 2d decision. See `docs/model/forecast-phase2c-report.md` §6.
- `dev`/`dev2` descriptive evaluation of C4 is not reported here to keep
  selection strictly on `train + select` LOSO.

## 11. Reproduction

```bash
cd ml
uv run python probe_models_2a.py            # availability.json (quota-aware)
uv run python fetch_2a.py --wait            # 72 files -> data/raw_2a/openmeteo
uv run python terrain.py                    # grid_elev, elev_diff, relief_5km -> stations_2a.csv
uv run python normals.py --no-wait          # ERA5-Land (+ERA5 fallback) -> data/normals.parquet
uv run python dataset_2a.py                 # data/dataset_2a.parquet + artifacts_2a/config.json
uv run python phase2a_experiments.py        # WP5 experiments.json (~34 min, 8 threads)
# WP6 (parallel selection, 4 jobs x 4 threads, ~25-30 min; caches in data/wp6_progress/)
uv run python train_2a.py --select-only --variant gfs_plus_bias --lead 1 --threads 4
uv run python train_2a.py --select-only --variant gfs_plus_bias --lead 2 --threads 4
uv run python train_2a.py --select-only --variant anomaly --lead 1 --threads 4
uv run python train_2a.py --select-only --variant anomaly --lead 2 --threads 4
uv run python train_2a.py --threads 8       # assembles recipe.json + final models
uv run python verify_fetch_2a.py            # fetch_report.json
uv run pytest -q                            # 122 tests
```

## 12. Artifact inventory

| Path | Content |
|---|---|
| `ml/artifacts_2a/availability.json` | WP2 probe: coverage, archive starts, confirmed variables |
| `ml/artifacts_2a/fetch_report.json` | WP2 close-out: 72/72 files ok, parity 0, elevation match |
| `ml/artifacts_2a/stations_2a.json`, `ml/stations_2a.csv` | WP1 registry (24) + WP4 terrain columns |
| `ml/artifacts_2a/climate_2a.json` | Islands vs mainland climate support for D1 |
| `ml/artifacts_2a/obs_coverage_2a.json` | Observation hours per partition per station |
| `ml/artifacts_2a/dataset_2a.json`, `dataset_2a_checks.json`, `config.json` | WP3 hash + checks |
| `ml/artifacts_2a/normals_2a.json` | WP4 normals summary, sources, spot checks, licence |
| `ml/artifacts_2a/experiments.json` | WP5 E0–E6 LOSO tables with bootstrap CIs |
| `ml/artifacts_2a/recipe.json`, `c4_lead1.txt`, `c4_lead2.txt` | WP6 frozen C4 (models git-ignored) |
| `ml/artifacts_2a/iem_lppt.json` | D12 IEM ASOS provenance, conversions, coverage for `IEMLPPT` |
| `ml/data/dataset_2a.parquet`, `normals.parquet` | Built data (git-ignored under `ml/data/`) |

## 13. Post-2a addendum (25 December 2026, D12–D15)

Added after the report above and after C4 was frozen, at the owner's request
("build both A and B; weekly training through a workflow"). The frozen C4
recipe `2122af6c…` and boosters are **unchanged** and remain the model Phase 2b
evaluates; the new station and dataset feed only the weekly candidate.

### 13.1 LPPT (Lisboa Portela) from IEM ASOS — D12

- **Why another source:** GHCNh has no hourly parquet for Lisboa Portela
  (`POU00008536` is 404; `POM00008579` is a duplicate id), so the site was
  dropped in WP1 (D6). The Iowa Environmental Mesonet ASOS archive serves the
  NOAA/NWS routine hourly METARs (report_type=3) with 24.0 / 23.8 / 23.9 h/day
  in 2024–2026 (26,063 rows, 2024-01-01 00:00 → 2026-12-25 22:00 UTC).
- **New code/data:** `ml/iem_asos.py` (fetch, convert, per-year Parquet under
  `ml/data/raw_2a/iem/IEMLPPT_{2024,2025,2026}.parquet`, provenance and
  coverage in `ml/artifacts_2a/iem_lppt.json`). Registry: `IEMLPPT`, ICAO
  `LPPT`, 38.781 / −9.136, 123 m, coast 2.8 km, `role=train`, `set=pt_new`,
  `region=mainland`, `source=iem`. Terrain: grid_elev 120 m, elev_diff 3.0,
  relief_5km 48.3. Normals: ERA5-Land (Jan 10.5 °C, Jul 21.5 °C, 8,784 rows,
  0 NaN). Forecast inputs: GFS/ECMWF/ICON files, elevation 123 m, 26,088 h,
  `model_n=3` on 99.9 % of rows.
- **Caveat:** METAR temperatures are whole degrees Celsius (1 °C resolution,
  ±0.5 °C quantisation), unlike the 0.1 °C GHCNh stations. LPPT's own LOSO
  skill is therefore a conservative read of the signal at that site.
- **Dataset rebuilt:** 25 stations, 559,252 rows (+33,236: train 15,934,
  select 8,682, dev 8,620; no dev2 because `pt_new`), frame hash
  `00297ce78d90a0a9d44fec84702bfa36c4097ffc6ec8b6d7f44b10858355a418`, file sha
  `3f0a1d1f560495f6026ce907643da99bfe02804ba25c5079d977f8b3ce3238fd`.
  Core feature nulls on LPPT: 0 % (gfs/ecmwf/icon temp, bias_30d, bias_30d_hour,
  normal, elev_diff, relief_5km), 0.2 % obs_anom_lag1, 2.3 % nbr_anom.
  Because LPPT is ~7 km from Lisboa Geofísico, it enters the k=4 neighbour
  set of Cascais, Lisboa Geofísico, Monte Real, Montijo and Sines, so their
  `nbr_anom` changed slightly — the only non-additive change in the rebuild.
- **C4 stays frozen:** `ml/artifacts_2a/recipe.json` (`recipe_sha256 2122af6c…`,
  trained on the 24-station dataset `4de70fad…`) and `c4_lead{1,2}.txt` were
  not modified; `config.json` now records the new dataset hash. Recorded in
  the Phase 2b protocol deviation log (Part I) on the same day, before the
  live window opened.

### 13.2 Weekly candidate refit — D14/D15

- `train_2a.refit_recipe` / `--refit-from`: refits both leads with the frozen
  C4 features, target mode, params and rounds; the result is a candidate
  (`frozen=false`, `candidate_of=2122af6c…`) that `phase2a_c4.load_recipe()`
  refuses, so it can never be promoted silently.
- `ml/weekly_retrain.py` (`refresh`, `rebuild`, `publish`, `all`),
  `ml/sync_cache.py` (`push`/`pull` of `ml/cache/inputs.tar.gz`: GHCNh,
  previous-runs archive, IEM LPPT, normals, frozen boosters; plus
  `push-seed`/`pull-seed` of `ml/cache/seed_inputs.tar.gz`: bulky raw downloads
  including ERA5-Land spans) and `.github/workflows/train-weekly.yml` (Mondays
  03:15 UTC; `workflow_dispatch` with `refresh_observations`, `seed_cache` and
  `seed_and_retrain` inputs). `seed_cache` only seeds and intentionally skips
  the retrain job; `seed_and_retrain` seeds then publishes a candidate. The
  seed job checkpoints raw downloads even on failure and `normals.download_era5`
  retries transient TLS/timeouts, so a failed seed resumes instead of repeating
  a 25-minute quota wait. The retrain job pulls the cache, refreshes train-role
  observations, rebuilds the dataset, runs the tests (deselecting the
  frozen-artifact test, whose boosters are git-ignored) and publishes
  `ml/candidates/<UTC stamp>/candidate.json` + models plus `ml/latest.json` in
  the Supabase `gfs` bucket.
- Local end-to-end run on the 25-station dataset (66 s): gate pass, LOSO
  skill **+15.78 % / +15.37 %** vs C0 (L1/L2); LPPT held out **+19.7 % /
  +19.8 %**; candidate sha `7324df77…`. With the training window still closed
  by the guards (train 2024-02-04..12-31, select H1 2025), a weekly refit on
  unchanged data is byte-identical and acts as a determinism check until a
  future protocol opens new training data.

### 13.3 Hourly IPMA observations archive — D13

- `ml/ipma_archive.py` + `.github/workflows/ipma-archive.yml` (hourly at :17
  UTC): fetches the open `observations.json` (last 24 h, no key needed; only
  courtesy email to IPMA not sent, per the owner's constraint) and merges it
  into one Parquet per UTC day under `ipma/observations/<YYYY-MM-DD>.parquet`
  in the Supabase `gfs` bucket, with `ipma/stations.json` and
  `ipma/latest.json`. Sentinel −99.0 → NULL; de-duplicated on
  (station_id, time_utc), last write wins; attribution "Fonte: IPMA".
- Live smoke test: 24 timestamps, 197 stations, 4,682 rows (2 days), second
  run added 0 rows. The archive begins 2026-12-25 and accumulates hourly from
  then on (the API keeps only 24 h, so earlier hours cannot be recovered
  without IPMA).

### 13.4 Tests

`uv run pytest -q` in `ml/`: **141 passed** (was 122; new: `test_iem_asos.py`,
`test_ipma_archive.py`, `test_sync_cache.py`, refit and observation-path
tests; registry tests updated to 25 stations / 13 train-role; plus transport
retry and seed-resume cache tests added after the 26 Dec seed failure).

### 13.5 Reproduction (post-2a)

```bash
cd ml
# D12 — LPPT from IEM ASOS, in the order used
uv run python iem_asos.py                    # -> data/raw_2a/iem/IEMLPPT_{2024,2025,2026}.parquet
uv run python stations_2a.py                 # registry (25 stations) + coverage table
uv run python terrain.py                     # grid_elev, elev_diff, relief_5km for IEMLPPT
uv run python fetch_2a.py --wait             # LPPT Open-Meteo files (3)
uv run python normals.py                     # ERA5-Land normals for IEMLPPT
uv run python dataset_2a.py                  # dataset_2a.parquet (25 stations, 559,252 rows)
# D13–D15 — automation (need SUPABASE_URL + SUPABASE_SERVICE_KEY, or FC_LOCAL_DIR)
uv run python ipma_archive.py                # merge observations.json into ipma/observations/<date>.parquet
uv run python sync_cache.py push             # pack inputs -> ml/cache/inputs.tar.gz
uv run python sync_cache.py push-seed        # pack raw downloads -> ml/cache/seed_inputs.tar.gz
uv run python weekly_retrain.py all          # refresh + rebuild + refit candidate -> ml/candidates/<stamp>/
uv run pytest -q                             # 141 tests
```
