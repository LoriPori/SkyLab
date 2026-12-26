# SkyLab Forecast — Phase 2a: model and data improvements (development)

25 December 2026 · completed the same day: C4 frozen · no gate · stations only

Implementation plan (work packages WP0–WP9, tests, budget, decisions D1–D15):
`docs/model/forecast-phase2a-plan.md`. Results and numbers:
`docs/model/forecast-phase2a-report.md` (addendum §13 covers the post-2a work).

Phase 2a is the research phase that feeds Phase 2b. It has no pass/fail and
ships nothing: its output is a frozen recipe that 2b then tests under its own
gates. 2b's challengers (C0–C3) are unchanged; 2a's recipe enters 2b as **C4**
through one logged amendment made before any 2b computation (2b execution has
not started).

## Outcome (25 December 2026)

| Item | Result |
|---|---|
| Recipe | `ml/artifacts_2a/recipe.json` (`frozen: true`, `recipe_sha256 2122af6c…`, created 21:53 UTC) |
| Target | `gfs_plus_bias`: `y = obs − (gfs_temp + bias_30d_hour.fillna(0))`; prediction `(gfs + bias_30d_hour.fillna(0)) + model` |
| Features | 41 (WP5 block E5; `region` categorical) |
| Models | LightGBM L1, one per lead (`c4_lead1.txt`, `c4_lead2.txt`; sha256 in recipe). Lead 1: `num_leaves` 31, `min_data_in_leaf` 500, `lambda_l2` 10, 319 rounds. Lead 2: `num_leaves` 31, `min_data_in_leaf` 500, `lambda_l2` 0, 537 rounds |
| LOSO skill vs C0 | **+15.26 %** lead 1 (95 % CI [13.79, 16.84] %), **+15.14 %** lead 2 ([13.48, 16.92] %); mainland +20.6 % / +21.2 %, islands +5.3 % / +3.5 % |
| Training data | 12 train-role stations (7 `pt_live` train + 5 islands); 24-station dataset `4de70fad…`, 526,016 rows; train 2024-02-04..12-31 + select H1 2025 |
| Stations | 5 island GHCNh sites added (Lajes, Madeira, Ponta Delgada, Porto Santo, Santa Maria). Lisboa Portela added after the freeze from the IEM ASOS archive (`IEMLPPT`, D12) as the 25th station; dataset rebuilt `00297ce7…`, 559,252 rows; C4 unchanged |
| Not done | Évora, Sintra, Alverca (coverage, D6); ensemble mean/spread (D5, deferred to 2c); IPMA historical request (not sent — owner constraint; WP8 blocked); 850 hPa, cloud layers, soil moisture (not in the archive, D3); temp-only 2021–2023 history |
| Deliverables | `docs/model/forecast-phase2a-plan.md`, `docs/model/forecast-phase2a-report.md`, `ml/` code, `ml/artifacts_2a/`, 2b protocol amended (Part I §3, §5, §12, §13), 139 tests |
| Post-2a | Hourly IPMA `observations.json` archive (`ipma-archive.yml`, `ipma/`) and weekly candidate refit (`train-weekly.yml`, `ml/`) — candidates only, never promoted; C4 stays the recipe 2b evaluates |

Sections 1–12 below are the charter as written before work began. The tables
and lists carry a **Result** note where the measured outcome differs from the
plan.

## 1. Boundary — what 2a may touch

| Rows | Use in 2a |
|---|---|
| 2024 | train / select |
| H1 2025 | select (development) |
| H1 2026 | development (already Phase 2's tune set) |
| H2 2026 (172 days) | development (already contaminated by Phase 2) |
| **H2 2025** | **forbidden** — 2b's historical test |
| **Live window (from 2026-12-26)** | **forbidden** — 2b/2c confirmation |
| **12 quarantined PT test stations** | **forbidden for training** — they are 2b's unseen-12 group |

2a may not train on the 12 test stations. New stations (§3) are what replace
them as a training set and as an unseen group.

## 2. Diagnosis — what was missing before 2a

- One NWP model (GFS), 14 features, 2 years of history, 7 training stations,
  104k rows.
- M1: 18.6k leaves / 55k numbers on 104k rows (~0.18 numbers per row), depth
  24–27, `num_leaves` at the grid edge. Result: **+14 % on seen stations,
  −9…−14 % on unseen** — the model memorises stations.
- No station normals, so "what is normal here" must be learned from lat/lon and
  elevation with seven sites.
- No second model, no ensemble, no wind direction, no radiation, no soil
  moisture, no 850 hPa temperature, no run-to-run change, no neighbour
  observations, no sea-surface temperature.
- Bias only at 30 days; no 7-day or 90-day horizon.

## 3. Data sources we can add

| Source | What it gives | Status | Cost | Expected value | Result (25 Dec 2026) |
|---|---|---|---|---|---|
| Open-Meteo Previous Runs — GFS | `temperature_2m_previous_day1/2` **from March 2021**; all other GFS variables from January 2024 | available now | none (same calls) | history depth for temp-only experiments | **Used.** `gfs_global`, 8 fields, archive 2024-01-19T12 → 2026-12-22; train starts 2024-02-04 (D8) |
| Open-Meteo Previous Runs — **ECMWF IFS** (0.25° and 9 km Europe) | second model at the same valid times, from 2024-01 | available now | same call, `models=` list | **high** — multi-model is the classic post-processing win | **Used.** `ecmwf_ifs025` 2 m T only; archive starts 2024-02-04 |
| Open-Meteo Previous Runs — **ICON-EU** 6.5 km, ICON global | third model, from 2024-01 | available now | same call | medium | **Used.** `icon_eu` on mainland/Madeira, `icon_global` on Azores (`icon_eu` has no Azores); one `icon_temp` column + `region` (D9) |
| Open-Meteo **Ensemble Mean API** — GEFS 31, ECMWF ENS 51, ICON-EU-EPS 40 | ensemble mean and spread | needs archive-depth check (member retention is only ~3 days; the mean/spread endpoint is longer) | new endpoint, extra calls | high for 2c-B, medium for 2a | **Not used** — deferred to 2c (D5) |
| ERA5-Land (9 km) / CERRA (5.5 km) | normals, terrain, SST, soil-moisture climatology | available | offline download | medium | **Used for normals** (ERA5-Land, global ERA5 fallback on Santa Maria; D2) and **terrain** (GFS grid elevation + 90 m DEM 5 km relief) |
| **IPMA** network (~120 automatic + ~30 synoptic) | dense hourly observations | **gated on terms** — `api.ipma.pt` is forecast/warnings only; hourly observations are not openly published | a data request, not scraping | **highest if granted** | **Not granted.** Request not sent (owner cannot send it); WP8 blocked. Open `observations.json` (last 24 h) archived hourly from 2026-12-25 (`ipma-archive.yml`, D13) — not a model input yet |
| AEMET OpenData | hourly observations are **real-time only, no backfill**; historical climatology is daily only | not usable for hourly training | — | skip; Spanish SYNOP already arrives through GHCNh | **Skipped** |
| ISD / GHCNh extra PT stations | 4 new mainland sites, ~15 island sites | available now | none | medium | **5 islands used; mainland none.** All 4 charter sites and the other mainland candidates fail the ≥ 18 h/day rule (D6). Lisboa Portela recovered later via **IEM ASOS** (D12, `IEMLPPT`, 24.0/23.8/23.9 h/day) |

## 4. Stations

From the ISD catalogue, 39 Portuguese stations reported in 2025. 19 are already
in use. Of the rest, six are duplicate sites under a second ID (Beja/B. Aérea,
Ovar/Maceda, Porto 085450, Vila Real 550 m, Bragança 690 m, Lisboa/Gago
Coutinho, Funchal/LPFU/LPMA, Horta ×2, Ponta Delgada ×2) and must not be added
as independent stations.

**New mainland sites (add):**

| Site | ID | Lat | Lon | Elev | Why |
|---|---|---|---|---|---|
| Évora | 085580 | 38.533 | −7.900 | 246 m | inland Alentejo, hot-summer regime not represented among the 7 train stations |
| Lisboa (LPPT) | 085360 | 38.781 | −9.136 | 114 m | Lisbon airport, distinct from Geofísico (95 m) and Montijo (14 m) |
| Sintra (LPST) | 085320 | 38.831 | −9.340 | 134 m | coastal-hill site, fills the Lisbon–Cascais gap |
| Alverca (LPAR) | 085370 | 38.883 | −9.030 | 3 m | Tagus estuary, lowest site in the set |

**Island sites (~15, add with a `region` flag):** Lajes, Horta (×2), Ponta
Delgada (×2), Santa Maria, Flores, Corvo, Graciosa, São Jorge, Pico, Angra do
Heroísmo (Azores); Funchal, LPFU, LPMA, Porto Santo (Madeira). Subtropical
oceanic regime — they add volume and a genuinely different climate, but they
must carry a region flag or be modelled separately; they are not served live
(the live product is the 19 mainland stations).

**Quarantine stays:** the 12 PT test stations remain out of every 2a training
frame.

**IPMA** is the only source that would materially increase density on the
mainland. It needs a written data request and terms confirmation; 2a can open
that in parallel and must not depend on it.

**Result (25 Dec 2026):** none of the four mainland sites passes the coverage
rule (Évora, Sintra, Alverca and Lisboa GHCNh report 0–6.7 h/day in 2024–2026;
17 other mainland candidates also fail — D6). The five island sites pass at
23.5–23.9 h/day and are added as train-role with `region` (Lajes `POI0000LPLA`,
Madeira `POI0000LPMA`, Ponta Delgada `POI0000LPPD`, Porto Santo `POMU0068524`,
Santa Maria `POMU0068515`). Lisboa Portela was later recovered from the Iowa
Environmental Mesonet ASOS archive as `IEMLPPT` (train-role, `pt_new`, mainland,
24.0 / 23.8 / 23.9 h/day, 1 °C METAR resolution; D12) — the 25th station,
added after C4 was frozen. Registry: `ml/stations_2a.csv`; coverage table and
exclusions in `ml/artifacts_2a/stations_2a.json`.

## 5. Features to add

| Group | Features | Why (Portugal-specific) | Cost |
|---|---|---|---|
| **Multi-model** | ECMWF IFS 2 m temp, ICON-EU 2 m temp, and the differences `gfs − ecmwf`, `gfs − icon`, model-mean | independent NWP errors; inter-model spread is an uncertainty/regime proxy | free (same call) |
| **Ensemble** | GEFS / ECMWF ENS mean 2 m temp, spread | the only forward-looking uncertainty signal (2c-B) | new endpoint |
| **Unused GFS fields** | wind `u`/`v` (direction, not only speed), cloud low/mid/high, shortwave radiation, dewpoint depression, 850 hPa temperature, soil moisture and temperature, CAPE, freezing level, visibility | sea breeze and "terral" need direction; radiation drives max temp; 850 hPa captures decoupling in mountain and valley sites; soil moisture drives summer maxima; visibility/low cloud proxy fog | free (same call, more variables) |
| **Station-anchored** | observed anomaly at the station 1–3 days back; neighbour-station anomalies; run-to-run change `abs(fc(issue) − fc(issue−1))` for the same valid time; bias at 7/30/90 days | initial condition and spatial context the GFS fields do not carry; jumpiness is an operational uncertainty proxy | free (stored history) |
| **Geography / terrain** | station elevation − GFS grid elevation; local relief (sd of DEM within 10 km); slope/aspect; distance to the 500 m contour; distance to coast (have); SST at the nearest coast point | orographic and coastal representativeness: Serra da Estrela, Douro and Tejo valleys, west-coast upwelling | offline DEM/SST |
| **Climatology** | normals per station × hour × day-of-year (ERA5-Land or IPMA 1991–2020) | lets the model work in anomaly space — the single most portable feature across stations | offline |
| **Station metadata** | type (airport/synoptic/automatic), daytime-only, hourly coverage | Cascais and Ovar are partial; siting differs systematically | table |

**Result (25 Dec 2026):** the 41 features of C4 (WP5 block E5) are the
multi-model block (ECMWF and ICON 2 m T, mean, spread, two differences), the
unused GFS fields the archive actually confirms (wind `u`/`v`, wind direction,
shortwave radiation, dewpoint and dewpoint depression — no 850 hPa, cloud
layers or soil moisture, D3), the station-anchored block (`obs_anom_lag1`,
`nbr_anom`, `jumpiness`, bias 7/30/90 d and same-hour variants, `bias_missing`,
`n_h`), climatology (`normal`, `gfs_anom`), geography (`coast_km`, `elev_diff`,
`relief_5km`, `region`). Not built: ensemble mean/spread (D5), slope/aspect,
distance to the 500 m contour, SST, station-metadata features. WP5 block LOSO
skill vs C0: E1 multi-model +11.9 / +11.7 %, E2 GFS fields +13.1 / +12.5 %,
E3 station-anchored +12.5 / +11.5 %, E4 normals/anomaly +8.9 / +9.6 %,
**E5 all groups +14.8 / +14.9 % (chosen)**, E6 Phase-2 features only
+5.9 / +5.9 %.

## 6. Model and training changes

1. **Grouped cross-validation by station** for early stopping and selection.
   Early stopping on a random or time fold lets the model memorise stations;
   every fold must hold out whole stations. This alone may close most of the
   seen/unseen gap.
2. **Capacity caps.** `num_leaves` 15–31, `min_data_in_leaf` 500–2000, L2 > 0,
   `feature_fraction` 0.6. 63 leaves at the grid edge is a red flag, not a
   tuning result.
3. **Anomaly space.** Predict `obs − normal(station, hour, doy)` or add the
   normal as a feature, so the pooled model is station-agnostic.
4. **Hierarchical bias.** National → station → station-hour shrinkage as a
   feature and as a baseline (C1 already shrinks station-hour → station; add
   the national level).
5. **Partial-coverage stations.** Either metadata features or exclusion from
   training; they bias the pooled loss toward daytime.
6. **Per-lead models** stay separate; lead is not a feature.
7. **Loss** stays L1. Quantile heads belong to 2c, not 2a.

**Result (25 Dec 2026):**

| Change | Outcome |
|---|---|
| 1. Grouped CV by station | **Done** — 5-fold GroupKFold by station for early stopping (rounds) and LOSO MAE for config selection; the seen/unseen gap that sank Phase 2 M1 closed (mainland +20.6 / +21.2 %, islands positive) |
| 2. Capacity caps | **Done** — 18-config grid (18 configs × 2 leads) selected `num_leaves` 31, `min_data_in_leaf` 500, `lambda_l2` 10 (lead 1) / 0 (lead 2); `feature_fraction` 0.6, `bagging_fraction` 0.8, lr 0.05 |
| 3. Anomaly space | **Tested, rejected** — `gfs_plus_bias` mean LOSO MAE 0.8522 beat `anomaly` 0.8737 across both leads; `normal` stays as a feature and `gfs_anom` as a derived one |
| 4. Hierarchical bias | **Not built** — the C0 bias features (`bias_30d`, `bias_30d_hour`, 7/90 d) stay; no national shrinkage level |
| 5. Partial-coverage stations | **Not added as metadata** — Cascais and Ovar remain train-role (they are `pt_live`); the station-anchored block carries the effective coverage (`n_h`, `bias_missing`) |
| 6. Per-lead models | **Done** — two boosters, lead not a feature |
| 7. Loss L1 | **Done** — `objective=regression_l1`, `metric=l1` |

## 7. "Trained for Portugal's climate" — operational definition

It means the inputs carry the local climate: normals, coast distance, terrain
representativeness, SST, soil moisture, low cloud/fog, wind direction, and a
region flag for the islands. It does **not** mean a country flag, per-region
models with a handful of stations each, or per-station hand tuning — those
would rebuild the Phase 2 failure.

## 8. How 2a judges itself

- **Primary dev metric:** leave-one-station-out MAE on 2024 + H1 2025 (all
  training stations), per lead, against baseline 2 — the unseen-station number,
  not the seen-station one.
- **Secondary:** time-held-out H1 2026 and H2 2026 (dev only), per station,
  losing days, bias.
- **Freeze rule:** a recipe is handed to 2b as C4 only if, on dev, it beats C0
  on unseen stations by ≥ 10 % on at least one lead and is not worse on the
  other, with no station-specific tuning. Everything else is reported as a
  null.
- **No 2a result is evidence.** The only clean evidence is 2b's H2 2025 and the
  live window.

**Result (25 Dec 2026):** C4 passes the freeze rule on the dev LOSO metric —
**+15.26 % / +15.14 %** vs C0 on lead 1 / lead 2 (≥ 10 % on both), no
station-specific tuning, and the per-station breakdown is reported in
`docs/model/forecast-phase2a-report.md` §7.3 (two island stations are negative or
flat on one lead: Lajes +0.3 / −1.5 %, Porto Santo −6.2 / −9.3 %).

## 9. Order of work (expected value / effort)

1. Training-procedure fix — grouped CV, capacity caps (no new data). **Done**
   (WP5/WP6).
2. Multi-model inputs — ECMWF IFS + ICON-EU. **Done** (ECMWF IFS 0.25° +
   ICON-EU/global).
3. Unused GFS fields — wind u/v, low cloud, radiation, 850 hPa, dewpoint, soil.
   **Partly** — wind u/v and direction, shortwave, dewpoint, dewpoint
   depression; 850 hPa, cloud layers and soil moisture are not in the archive
   (D3).
4. Normals, anomaly space, station metadata, hierarchical bias. **Partly** —
   normals, `region` and the station-anchored block built; anomaly-space
   target tested and rejected; station metadata and hierarchical bias not
   built.
5. Extra mainland stations — Évora, LPPT, Sintra, Alverca. **Partly** — all
   four fail GHCNh coverage (D6); five islands added instead; LPPT recovered
   from IEM ASOS after the freeze (D12).
6. Ensemble mean and spread — check archive depth first. **Not done** (D5,
   deferred to 2c).
7. Temp-only longer history 2021–2023. **Not done**.
8. IPMA — only if terms arrive. **Not done** — request not sent (WP8
   blocked); open hourly `observations.json` archived from 2026-12-25 instead
   (D13), not a model input yet.

## 10. Cost and licence

- Open-Meteo free tier: non-commercial, < 10,000 weighted calls/day. Today the
  pipeline makes 19 calls/day. A `models=` list and the ensemble endpoint raise
  the weight per call; still far inside the limit.
- No new secrets, services or buckets. Offline downloads (ERA5-Land, DEM, SST)
  stay in `ml/data/raw/`.
- If the site ever becomes commercial, the Open-Meteo licence must be revisited.

**Measured (25 Dec 2026):** the previous-runs archive costs ~155 quota units
per 3-model station (GFS ≈ 103, ECMWF ≈ 26, ICON ≈ 26); the 72 files of the
24-station fetch were ≈ 3,720 units and fit one hourly window. ERA5-Land
normals are ≈ 18.3 units per 7-year span per station (≈ 1,315 units for 24
stations). Limits: 5,000 units/h in a sliding ~1 h window plus 600/min;
`archive-api.open-meteo.com` shares that pool, `api.open-meteo.com`
(forecast/elevation) is separate. Post-2a, the Supabase `gfs` bucket holds two
more prefixes (`ipma/` for the hourly IPMA archive, `ml/` for the cache tarball
and weekly candidates) with the existing secrets — no new credentials (D13).

## 11. Risks

- **Overfitting the dev set again** — more features and few stations; grouped
  CV and capacity caps are not optional.
- **Leakage** — ERA5 or ensemble values at valid time are not available at
  issue time; only issue-time values may enter.
- **Islands** may hurt a pooled mainland model; region flag first, separate
  model only if the flag is not enough.
- **IPMA timing** — may take weeks; 2a must not block on it.
- **2026 contamination** — dev evidence is weak; do not read 2a numbers as
  confirmation.
- **Station quality** — airport vs automatic siting differences are real;
  coverage and metadata features are the mitigation.

## 12. Handoff to 2b

- C4 = the frozen 2a recipe: same rules as C2 (computable at issue time,
  deterministic, no per-station hand tuning), its own feature list, trained on
  2024 only for the H2 2025 test and refit on 2024–2025 for the live window.
- One amendment to 2b before any 2b computation: add C4 to §5 and its data
  sources to §3; gates H1–H4 and L1–L4 unchanged; H2 2025 remains untouched.

**Done (25 Dec 2026):** C4 is frozen — `ml/artifacts_2a/recipe.json`
(`recipe_sha256 2122af6c…`), trained on the 12 train-role stations of the
24-station dataset `4de70fad…` (train 2024-02-04..12-31 + select H1 2025;
H2 2025 and all 2026 rows never used), issue-time predictor
`ml/phase2a_c4.py` (parity test max diff 0.0, deterministic). The 2b protocol
was amended before any 2b computation: Part I §3 addendum (C4 sources), §5 C4
entry, §12 deviation log, §13 decision record; gates H1–H4 and L1–L4 unchanged.
After the freeze, `IEMLPPT` was added and `dataset_2a.parquet` rebuilt
(`00297ce7…`); C4 and its boosters were not modified and the 25-station
dataset feeds only the weekly candidate refit (D12–D15), never 2b directly.
