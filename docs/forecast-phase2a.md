# SkyLab Forecast — Phase 2a: model and data improvements (development)

25 December 2026 · open phase, no gate · stations only

Implementation plan (work packages WP0–WP9, tests, budget, decisions):
`docs/forecast-phase2a-plan.md`.

Phase 2a is the research phase that feeds Phase 2b. It has no pass/fail and
ships nothing: its output is a frozen recipe that 2b then tests under its own
gates. 2b's challengers (C0–C3) are unchanged; 2a's recipe enters 2b as **C4**
through one logged amendment made before any 2b computation (2b execution has
not started).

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

## 2. Diagnosis — what is missing today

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

| Source | What it gives | Status | Cost | Expected value |
|---|---|---|---|---|
| Open-Meteo Previous Runs — GFS | `temperature_2m_previous_day1/2` **from March 2021**; all other GFS variables from January 2024 | available now | none (same calls) | history depth for temp-only experiments |
| Open-Meteo Previous Runs — **ECMWF IFS** (0.25° and 9 km Europe) | second model at the same valid times, from 2024-01 | available now | same call, `models=` list | **high** — multi-model is the classic post-processing win |
| Open-Meteo Previous Runs — **ICON-EU** 6.5 km, ICON global | third model, from 2024-01 | available now | same call | medium |
| Open-Meteo **Ensemble Mean API** — GEFS 31, ECMWF ENS 51, ICON-EU-EPS 40 | ensemble mean and spread | needs archive-depth check (member retention is only ~3 days; the mean/spread endpoint is longer) | new endpoint, extra calls | high for 2c-B, medium for 2a |
| ERA5-Land (9 km) / CERRA (5.5 km) | normals, terrain, SST, soil-moisture climatology | available | offline download | medium |
| **IPMA** network (~120 automatic + ~30 synoptic) | dense hourly observations | **gated on terms** — `api.ipma.pt` is forecast/warnings only; hourly observations are not openly published | a data request, not scraping | **highest if granted** |
| AEMET OpenData | hourly observations are **real-time only, no backfill**; historical climatology is daily only | not usable for hourly training | — | skip; Spanish SYNOP already arrives through GHCNh |
| ISD / GHCNh extra PT stations | 4 new mainland sites, ~15 island sites | available now | none | medium |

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

## 9. Order of work (expected value / effort)

1. Training-procedure fix — grouped CV, capacity caps (no new data).
2. Multi-model inputs — ECMWF IFS + ICON-EU.
3. Unused GFS fields — wind u/v, low cloud, radiation, 850 hPa, dewpoint, soil.
4. Normals, anomaly space, station metadata, hierarchical bias.
5. Extra mainland stations — Évora, LPPT, Sintra, Alverca.
6. Ensemble mean and spread — check archive depth first.
7. Temp-only longer history 2021–2023.
8. IPMA — only if terms arrive.

## 10. Cost and licence

- Open-Meteo free tier: non-commercial, < 10,000 weighted calls/day. Today the
  pipeline makes 19 calls/day. A `models=` list and the ensemble endpoint raise
  the weight per call; still far inside the limit.
- No new secrets, services or buckets. Offline downloads (ERA5-Land, DEM, SST)
  stay in `ml/data/raw/`.
- If the site ever becomes commercial, the Open-Meteo licence must be revisited.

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
