# SkyLab Forecast — Phase 2b report

26 December 2026 · Historical gate on H2 2025 (one-shot, pre-registered).
Every number below was produced by the scripts in `ml/` from
`ml/data/dataset_2b.parquet` (`sha256 a8d980fb…`, 717,724 rows, 33 stations)
and `ml/data/dataset_2b_c4.parquet` (`sha256 d75fa89b…`, 98,506 rows, 12
stations), with `ml/artifacts_2b/config.json` frozen before the test was read.
Full machine-readable results: `ml/artifacts_2b/scores_2b.json`.

## 0. Verdict

**Historical gate: C4 passes H1–H4; C1 and C2 fail.**

| Challenger | L1 skill | L2 skill | H1 | H2 (≥10 % one lead) | H3 (unseen ≤ C0) | H4 (no station >10 % worse) | Result |
|---|---|---|---|---|---|---|---|
| C1 shrinkage | +0.23 % | +0.13 % | pass | **fail** | **fail** (−0.45 % ES-test) | pass | eliminated |
| C2 residual GBM | +9.31 % | +8.08 % | pass | **fail** (0.69 pp short) | pass (+5.99 %) | pass (+1.79 % worst) | eliminated |
| **C4 frozen 2a** | **+24.72 %** | **+24.13 %** | pass | pass | pass (+14.39 % islands) | pass (−10.6 % worst) | **advances to live confirmation** |
| C3 (diagnostic) | +33.16 % | +25.29 % | — | — | — | — | never promoted |

Per protocol §7, **C4 advances to the 90-day live confirmation** (valid local
dates 2026-12-26 → 2027-03-25, scored at cutoff 2027-03-28, gates L1–L4).
**Nothing changes in production today:** baseline 2 (C0) remains the shipped
forecast; `predict.py` and the `fc/` contract are untouched. C4 can only replace
C0 after L1–L4 (or the single 180-day extension) pass, through a separate PR
with a stated cutover day and the revert rule.

---

## 1. What was built

| File | Role |
|---|---|
| `ml/stations_es.py` → `ml/stations_es.csv`, `ml/artifacts_2b/stations_es.json` | §3 ES station selection and 70/30 elevation-stratified split (seed 42) |
| `ml/fetch_2b.py` | Open-Meteo previous-runs GFS 2024–2025 for the 26 ES stations (`data/raw_2b/openmeteo`, 29.1 MB) |
| `ml/dataset_2b.py` → `ml/data/dataset_2b.parquet`, `artifacts_2b/dataset_2b.json` | §4 splits, Phase 1 features, `n_h` / `hour_mean_30d` / `bias_missing`, leakage guards |
| `ml/phase2b_models.py` | C0, C1 shrinkage (`k = 10`), C2 features and residual target |
| `ml/train_2b.py` → `artifacts_2b/config.json`, `loso_2b.json`, `c2_lead{1,2}.txt` | C2 LOSO selection on H1 2025 (12 configs × 2 leads × 25 stations) and frozen final fit |
| `ml/dataset_2b_c4.py` → `ml/data/dataset_2b_c4.parquet`, `artifacts_2b/dataset_2b_c4.json` | C4 H2 2025 feature rows for its 12 registered stations, built with the exact 2a feature path |
| `ml/phase2b_eval.py` → `artifacts_2b/scores_2b.json`, `daily_2b.parquet` | One-shot scoring of C0–C4, block bootstrap, AR(1) t, gates H1–H4 |
| `ml/phase2b_shadow.py` → `ml/data/shadow_2b/`, `artifacts_2b/live_2b.json` | Live-confirmation shadow for C4 (`issue` / `score` / `gates`), parity-tested against the frozen recipe; `--publish`/`--store` write `ml/shadow_2b/` |
| `.github/workflows/phase2b-shadow.yml` | Daily 23:45 UTC shadow issue + live scoring, publishes `shadow_2b/{history,latest.json,live.json}` under `ml/` |
| `ml/test_2b.py` | Offline tests for ES selection, splits, C1 shrinkage, bootstrap and gate logic |

### 1.1 ES station selection (§3)

- GHCNh station list filtered to `ISO_CODE = ES`, with coordinates/elevation,
  within 300 km (haversine) of the nearest of the 19 PT stations: **419
  candidates**.
- Both 2024 and 2025 present, each with ≥ 18 h/day average temperature coverage
  (distinct hours with a valid temperature, `check.py` rule): **26 stations**.
- 70/30 split stratified at 600 m elevation, seed 42: **18 ES-train, 8
  ES-test**; high-elevation (≥ 600 m) 6 train / 3 test. Frozen in
  `stations_es.csv` before any model was fitted.

### 1.2 Splits (§4)

| Split | Rows | Stations |
|---|---|---|
| `2b-train` (2024) | 390,044 | 7 PT train + 18 ES-train |
| `2b-select` (H1 2025, LOSO only) | 203,936 | 7 PT train + 18 ES-train |
| `2b-test` (H2 2025, 184 days) | 123,744 | 7 PT seen + 8 ES-test unseen |

No 2026 row and none of the 12 PT test-only stations appear in
`dataset_2b.parquet`. `dataset_2b.json` records the hash, counts and bias
coverage (`bias_30d` missing 1.2 %, `bias_30d_hour` missing 2.4 %).

### 1.3 C2 selection (H1 2025 LOSO, before the test)

25 training stations, 12 configs × 2 leads × 25 folds = 600 early-stopped fits
(100-round patience, ≤ 4,000 rounds). Selected by mean LOSO MAE across
stations:

| Lead | `num_leaves` | `min_data_in_leaf` | `lambda_l2` | Rounds | Mean LOSO MAE |
|---|---|---|---|---|---|
| 1 | 63 | 200 | 0.0 | 230 | 1.1554 °C |
| 2 | 63 | 500 | 1.0 | 163 | 1.2395 °C |

Final models: `c2_lead1.txt` (`0a25c0d3…`), `c2_lead2.txt` (`4c00ae76…`), fitted
on all 2b-train rows with the mean fold best-iteration, rounded.

---

## 2. Method, as executed

- **Test rows.** C0–C3 are scored on the 19-station 2b-test (123,744 rows,
  184 local days, 61,872 rows per lead): 7 PT seen + 8 ES-test unseen.
- **C4 test rows.** C4 is scored on its 12 registered 2a train-role stations on
  H2 2025 (`dataset_2b_c4.parquet`, 98,506 rows): 7 PT seen + 5 islands. ES-test
  stations have no 2a features (no ECMWF/ICON archive, normals or terrain in its
  registry), and the 12 PT test-only stations have almost no hourly GHCNh data
  before 2026 (Phase 0 audit; their 2024–2025 files contain only a few dozen
  hourly rows), so neither can be scored by C4 on H2 2025. H3 for C4 therefore
  uses the 5-island group (`island_unseen`). This is an interpretation of §4/§5
  for C4, recorded before the test was run; thresholds and gates are unchanged.
- **Metrics.** Pooled MAE per lead on identical rows; skill = 1 − MAE/MAE_C0;
  seen/unseen groups; per station (both leads pooled); local days in
  `Europe/Lisbon`; losing days; paired daily differences with a 7-day
  moving-block bootstrap (4,000 resamples) and an AR(1)-adjusted t for
  reference.
- **Gates.** H1 pooled MAE < C0 on both leads; H2 ≥ 10 % on at least one lead
  and not worse than C0 on the other; H3 unseen group pooled MAE ≤ C0; H4 no
  station worse than C0 by more than 10 %.

---

## 3. Results

### 3.1 Pooled, per lead

| Method | Lead 1 MAE | L1 skill | L1 daily-diff 95 % CI (°C) | Lead 2 MAE | L2 skill | L2 daily-diff 95 % CI (°C) | Losing days (L1 / L2) |
|---|---|---|---|---|---|---|---|
| C0 baseline 2 | 1.2957 °C | — | — | 1.3570 °C | — | — | — |
| C1 shrinkage | 1.2928 °C | +0.23 % | [−0.0193, +0.0065] | 1.3553 °C | +0.13 % | [−0.0178, +0.0073] | 73 / 184, 78 / 184 |
| C2 residual GBM | 1.1751 °C | +9.31 % | [−0.1722, −0.0884] | 1.2474 °C | +8.08 % | [−0.1579, −0.0786] | 34 / 184, 39 / 184 |
| C3 M1 (diagnostic) | 0.8936 °C | +33.16 % | — (7 PT seen only) | 1.0335 °C | +25.29 % | — | — |

C2's improvement is clearly real (AR(1) t = −4.66 / −4.71, p < 0.001) but falls
below the pre-registered 10 % H2 threshold on both leads; no threshold change
is allowed.

### 3.2 C4 on its 12 registered stations

| Group | Rows (both leads) | C0 MAE | C4 MAE | Skill |
|---|---|---|---|---|
| PT seen (7) | 55,060 | 1.3601 °C | 0.9634 °C | +29.17 % |
| Islands (5) | 43,446 | 0.8158 °C | 0.6984 °C | +14.39 % |
| **Pooled** | **98,506** | **1.1011 / 1.1390 °C** (L1/L2) | **0.8290 / 0.8641 °C** | **+24.72 % / +24.13 %** |

- Lead 1: daily diff −0.2719 °C, 95 % CI [−0.3118, −0.2408]; AR(1) t = −13.90;
  1 losing day in 184.
- Lead 2: daily diff −0.2755 °C, 95 % CI [−0.3177, −0.2432]; AR(1) t = −14.32;
  5 losing days in 184.
- Every one of the 12 stations beats C0: the worst is Lajes at −10.6 % (i.e.
  10.6 % lower MAE than C0), the best Monte Real at −32.8 %; coverage 100 %.

### 3.3 C1 shrinkage sensitivity (`k`, reported only)

| `k` | L1 MAE | L2 MAE |
|---|---|---|
| 5 | 1.2909 °C | 1.3541 °C |
| 10 (fixed) | 1.2928 °C | 1.3553 °C |
| 20 | 1.3035 °C | 1.3656 °C |

The gain over C0 is at most 0.4 % even at the best `k`; C1 is not a viable
challenger.

### 3.4 C3 diagnostic

Phase 2's M1 on the 7 PT seen stations only: 0.8936 / 1.0335 °C
(+33.16 % / +25.29 % vs C0). It cannot serve the 12 unseen stations and is
reported for reference only, never promoted.

---

## 4. Gate outcomes and decision

| Gate | C1 | C2 | C4 |
|---|---|---|---|
| H1 pooled MAE < C0 both leads | pass | pass | pass |
| H2 ≥ 10 % one lead, not worse other | fail | fail (9.31 % / 8.08 %) | pass |
| H3 unseen group ≤ C0 | fail (ES-test −0.45 %) | pass (+5.99 %) | pass (islands +14.39 %) |
| H4 no station > 10 % worse | pass (+2.37 %) | pass (+1.79 %) | pass (−10.6 %) |
| **Passes all** | no | no | **yes** |

- **C1 and C2 are closed.** They failed the historical gate; no further attempt
  may be made on H2 2026 or H2 2025.
- **C4 advances to the live confirmation.** The live window is valid local
  dates **2026-12-26 → 2027-03-25** (issue days 2026-12-25 → 2027-03-24),
  scored at cutoff **2027-03-28**:
  - **L1** pooled MAE < C0 on both leads;
  - **L2** ≥ 15 % on at least one lead and ≥ 5 % on the other;
  - **L3** unseen-12 group pooled MAE ≤ C0;
  - **L4** no station worse than C0 by more than 10 %.
  - **Extension rule (one only):** if at the 90-day look L1 and L3 pass and L2
    fails with a positive point estimate on both leads, extend once to 180 days
    (valid 2026-12-26 → 2027-06-23, cutoff 2027-06-26) with a 10 % L2 threshold.
  - **Promotion** requires L1–L4 (or the extended L2) to pass; only then does a
    separate PR change `predict.py` on a stated cutover issue day. Revert rule:
    if the first 90 days after cutover are worse than C0 by > 2 % on either
    lead, revert to baseline 2 and report it.

**What changes today: nothing in production.** The app continues to serve
baseline 2 (v1.0.0); the `fc/` payload, landing page, scores and the frozen C4
recipe are unchanged. Phase 2b's remaining work is the live confirmation window.

---

## 5. Live confirmation setup

`ml/phase2b_shadow.py` computes C4 and C0 for the 19 PT stations of
`stations_2a.csv` (7 seen + 12 unseen-12) on issue days and stores them in
`ml/data/shadow_2b/history/<issue>.parquet`; `score --cutoff 2027-03-28`
attaches GHCNh observations (final after the 3-day lag), applies L1–L4 and
writes `ml/artifacts_2b/live_2b.json`.

- **Automation (26 Dec 2026):** `.github/workflows/phase2b-shadow.yml` runs
  daily at 23:45 UTC (`workflow_dispatch` accepts `issue_date` and
  `backfill_days`). It first pulls `ml/cache/inputs.tar.gz` (`sync_cache.py
  pull`) to restore the git-ignored `data/normals.parquet` and raw inputs (the
  frozen C4 boosters are tracked in git), then issues the C4/C0 shadow for today with fresh GHCNh and
  Open-Meteo previous-runs, publishes `shadow_2b/history/<date>.parquet` and
  `shadow_2b/latest.json` under the Supabase bucket prefix `ml/`, then scores
  the window at cutoff today and publishes `shadow_2b/live.json`. The workflow
  never touches `fc/`; statuses are `window_open`, `awaiting_observations`
  (once the window has ended) and `readout`; `promotion_ready` is true only
  when L1–L4 pass (or after the single 180-day extension). Local dry runs use
  `FC_LOCAL_DIR`; storage layout `<root>/ml/shadow_2b/...`.
- Parity: on issue day 2025-12-30 the shadow C4 predictions match the frozen
  recipe path exactly (max |diff| 0.0 on 146 rows, 7 PT train stations).
- Issue day 2026-12-25 was run with fresh GHCNh and Open-Meteo previous-runs
  (`--fetch`); the workflow now covers each issue day through 2027-03-24 (or
  2027-06-23 under the extension) until the cutoff.
- Protocol §9 step 6 mentions refitting C2; C2 failed H2, so the advancing
  challenger is C4, whose recipe is already frozen — no refit is done.
- The first scorable valid date is 2026-12-26; the 90-day gate is evaluated at
  cutoff 2027-03-28.

---

## 6. Caveats and interpretation notes

- **C4 test set interpretation:** as above (§2). C4's unseen group is the 5
  islands; ES-test stations and the 12 PT test-only stations cannot be scored by
  C4 on H2 2025. Islands were in C4's training set, so H3 is a weaker
  generalisation check than ES-test is for C1/C2; this is stated, not hidden.
- **ES station near-duplicates:** the frozen §3 rule selected 26 stations
  including close pairs (e.g. Santander `SPI0000LEXJ` / `SPM0098023`, A Coruña
  `SPI0000LECO` / `SPM00008001`, Valladolid `SPI0000LEVD` / `SPM00008141`).
  The rule was frozen before selection and was applied literally; this may
  flatter the ES-test group slightly.
- **Portalegre `POM00008571`** has no 2025 GHCNh by-year file (404; full-history
  PSV also has no 2025 rows). It is one of the 12 PT test-only stations and is
  not part of the C0–C3 2b-test or C4's 12-station test.
- **C2 H2 miss:** 9.31 % / 8.08 % is a genuine near-miss; no post-hoc
  reconfiguration was done and none is permitted on H2 2025.
- **C1/C2/C4 all use identical rows per lead** (coverage 100 %); no inner-join
  attrition.
- **No 2026 row** was used to fit or select any challenger; C4's recipe was
  frozen on 25 December and its boosters and `recipe_sha256 2122af6c…` are
  unchanged.

---

## 7. Reproduction

```bash
cd ml
uv run python stations_es.py          # 419 candidates -> 26 ES stations, stations_es.csv
uv run python fetch_2b.py --wait      # GFS 2024-2025 for the 26 ES stations
uv run python dataset_2b.py           # dataset_2b.parquet (717,724 rows)
uv run python train_2b.py --threads 8 # C2 LOSO selection + frozen config.json (13 min)
uv run python dataset_2b_c4.py        # C4 H2 2025 rows for its 12 registered stations
uv run python phase2b_eval.py         # one-shot H2 2025 scoring -> scores_2b.json
uv run python phase2b_shadow.py issue --date 2026-12-25 --fetch
uv run python phase2b_shadow.py score --cutoff 2027-03-28
uv run pytest -q test_2b.py           # 2b tests
```
