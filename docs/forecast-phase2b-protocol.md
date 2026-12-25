# SkyLab Forecast — Phase 2b protocol (pre-registered)

25 December 2026 · frozen before any fitting, selection or test computation · stations only

Phase 2's gate failed for one reason: M1 beat baseline 2 at the 7 training
stations (~14 %) and lost at the 12 unseen stations (~9–14 %), and the unseen
group dominated the pooled score. The 30-day same-hour correction (baseline 2)
therefore ships, and Phase 3 serves it. Phase 2b is a new, pre-registered
attempt to beat baseline 2 at stations. **The H2 2026 test set has been used
once and is closed**; nothing in this protocol may look at it again.

This document fixes the data, splits, challengers, metrics, gates and
decision rules *before* any of them are computed. Every deviation is logged in
§12 with date and reason; a deviation is a protocol breach, not an amendment.

## 1. What is closed, what is open

| Period | Rows | Status |
|---|---|---|
| 2024–2025 | 7 PT stations | Phase 2 training; development only |
| H1 2026 (Jan 1 – Jun 30) | 7 PT stations | Phase 2 tune; development only |
| **H2 2026 (Jul 1 – Dec 21, 172 days)** | 19 PT stations | **closed** — scored once in Phase 2, no further use |
| **H2 2025 (Jul 1 – Dec 31, 184 days)** | 7 PT + ES-test | new 2b test (see caveat) |
| **Live window (valid dates from 2026-12-26)** | 19 PT stations | pristine; confirmation gate |

**Caveat on H2 2025.** Those observations were inside Phase 2's training years,
so 2025 is not pristine with respect to decisions already taken (feature sets,
tune procedure). It is admissible only because (a) every 2b challenger is
trained on **2024 only**, (b) this protocol is frozen now, before any 2025
metric has been computed, and (c) the live window is the pristine confirmation.
If H2 2025 and the live window disagree, the live window wins.

## 2. Power: what each window can actually detect

Estimated from the Phase 2 daily paired MAE differences (M1 − baseline 2, 19
stations, 172 days, `ml/artifacts/predictions.parquet`): the daily difference
has sd ≈ 0.30–0.31 °C and lag-1 autocorrelation 0.78–0.80. Moving-block
bootstrap (7-day blocks, 4000 resamples) gives the standard error of the mean
difference for a window of W days, and the minimum detectable effect at 80 %
power and α = 0.05 (MDE = 2.8 × SE):

| Window | Lead 1 MDE | Lead 2 MDE | As % of baseline MAE (1.33 / 1.41 °C) |
|---|---|---|---|
| 30 days | 0.34 °C | 0.31 °C | 25.5 % / 22.1 % |
| 60 days | 0.24 °C | 0.22 °C | 18.2 % / 15.9 % |
| 90 days | 0.20 °C | 0.18 °C | 15.3 % / 13.0 % |
| 180 days | 0.14 °C | 0.13 °C | 10.6 % / 9.3 % |

Consequences, pre-registered:

- A **30-day** window can only confirm a very large effect (≥ ~25 %). It is
  **not** used as a gate; the 30-day live number is a progress report only.
- **H2 2025** (184 days, 7 PT stations) has MDE ≈ 10 %; adding ES-test stations
  lowers it somewhat. The historical gate threshold is set at **10 %**.
- **Live confirmation** uses a **90-day** window with a **15 %** threshold, and
  one pre-registered extension to 180 days with a 10 % threshold.
- An improvement below ~10 % is not claimable with one year of data. We will
  say so rather than promote on noise.

## 3. Stations and data

- **7 PT train stations, 12 PT test-only stations**: unchanged
  (`ml/stations.csv`). The 12 stay quarantined from training and selection.
- **Spanish GHCNh stations** (new): used for training and as the unseen-station
  group of the historical test. Selection rule, fixed now:
  - country `ES` in the GHCNh station list;
  - 2024 and 2025 both present, each with ≥ 18 h/day average temperature
    coverage (distinct hours with a valid temperature, same counting rule as
    `ml/check.py`);
  - within 300 km of the nearest of the 19 PT stations (haversine);
  - split 70/30 by station into **ES-train** and **ES-test**, random seed 42,
    stratified by elevation (≥ 600 m vs < 600 m) so mountain sites appear in
    both groups.
  - Frozen in `ml/stations_es.csv` (same columns as `stations.csv` plus
    `split`) before any model is fitted. ES-test stations are **never** trained
    on, in any year; they are evaluated only on H2 2025 and are not forecast
    live.
- Data rules are Phase 1's, unchanged: GHCNh parquet, Open-Meteo previous runs
  (`_previous_day1` / `_previous_day2`), `&elevation=`, nearest report within
  10 min of the hour, temperature −30…50 °C, 3-day lag, bias cutoff at
  `valid_time − (lead + 3) days`, 30-day same-hour mean, minimum 10 samples.
- **No IPMA** and no other new source. IPMA needs its terms confirmed first.

## 4. Splits for Phase 2b

| Split | Rows | Used for |
|---|---|---|
| 2b-train | 2024 rows of 7 PT + ES-train stations | fitting |
| 2b-select | H1 2025 rows, through leave-one-station-out only | hyperparameter selection |
| 2b-test | H2 2025 rows: 7 PT (seen group) + ES-test (unseen group) | scored once, after configs are frozen |
| Live | 19 PT stations, valid dates from 2026-12-26 | confirmation gate |

No 2026 row of any kind is used to fit or select a 2b challenger. The live
window may be back-computed (features are deterministic from final
observations and stored `gfs` values), which is a hindcast of forecasts that
were never used for any decision.

## 5. Challengers

All challengers must be computable from data available at issue time,
deterministic, and free of per-station hand tuning.

- **C0 — incumbent, baseline 2.** `bias_30d_hour` added to GFS; missing → raw
  GFS. What ships today.
- **C1 — shrinkage baseline (no model).** Where baseline 2 falls back to raw
  because a same-hour cell has fewer than 10 samples, shrink the same-hour mean
  towards the station's overall 30-day bias:

  ```
  bias = (n_h · mean_h + k · mean_all) / (n_h + k),   k = 10
  ```

  `n_h = 0` → `mean_all` (if the station has ≥ 10 samples in the 30-day
  window), otherwise raw GFS. `mean_all` uses the same cutoff rule. `k` is
  fixed at 10; `k ∈ {5, 20}` is reported as a sensitivity, not selectable.
- **C2 — residual model (LightGBM), on top of C1.** Target
  `y = obs − (gfs + C1 bias)`: the model only learns where the adaptive
  baseline is still wrong, which is the part that must generalise to unseen
  stations. Prediction `gfs + C1 bias + model`. Features (17, fixed):
  `gfs_temp, gfs_rh, gfs_wind, gfs_cloud, gfs_pressure, hour_sin, hour_cos,
  doy_sin, doy_cos, lat, lon, elevation, coast_km, bias_30d, bias_30d_hour,
  n_h, bias_missing`. Objective L1, lr 0.05, `feature_fraction` 0.8,
  `bagging_fraction` 0.8, `bagging_freq` 1, early stopping 100 rounds on the
  held-out fold, seed 42, one model per lead. Grid: `num_leaves` {15, 31, 63}
  × `min_data_in_leaf` {200, 500} × `lambda_l2` {0, 1} (12 configs × 2 leads).
  Selected by mean LOSO MAE across training stations on H1 2025; the final fit
  uses the 2b-train rows of all training stations with the mean of the fold
  best-iterations, rounded.
- **C3 — station-scoped M1 (diagnostic only).** Phase 2's M1 evaluated on the
  7 seen stations only. Reported, never promoted: it cannot serve the 12
  unseen stations.

## 6. Metrics

- **Primary:** pooled MAE over stations and hours, **per lead separately**
  (24 h and 48 h), on identical rows — the inner join of rows where C0 and the
  challenger both have a value. Coverage (share of scorable rows kept) is
  reported next to it.
- **Secondary:** seen vs unseen groups; per station; per local day
  (`Europe/Lisbon`); bias; RMSE; losing days (daily MAE worse than C0); skill
  = 1 − MAE_challenger / MAE_C0.
- **Uncertainty:** paired daily differences with a 7-day moving-block bootstrap
  (4000 resamples), 95 % interval, and an AR(1)-adjusted t for reference.
- Scoring code reuses `ml/metrics.py` where the function exists; new code lives
  in `ml/phase2b_*.py` with tests.

## 7. Gates

### Historical gate — 2b-test, H2 2025 (7 PT + ES-test stations, per challenger)

- **H1** pooled MAE < C0 on **both** leads.
- **H2** pooled improvement ≥ **10 %** on at least one lead and not worse than
  C0 on the other.
- **H3** unseen group (ES-test) pooled MAE ≤ C0 (both leads pooled).
- **H4** no single station worse than C0 by more than 10 % (both leads pooled).

Advance to the live confirmation only if **H1–H4 all pass**.

### Live confirmation — 90-day window, 19 PT stations

Valid local dates **2026-12-26 → 2027-03-25** (90 days; issue days 2026-12-25 →
2027-03-24), scored at cutoff **2027-03-28**.

- **L1** pooled MAE < C0 on both leads.
- **L2** pooled improvement ≥ **15 %** on at least one lead and ≥ 5 % on the
  other (90-day MDE ≈ 13–15 %).
- **L3** unseen-12 group pooled MAE ≤ C0 (both leads pooled).
- **L4** no single station worse than C0 by more than 10 % (both leads pooled).

**Extension rule (one only).** If at the 90-day look L1 and L3 pass and L2
fails with a positive point estimate on both leads, extend once to 180 days
(valid dates **2026-12-26 → 2027-06-23**, scored at cutoff **2027-06-26**) and
apply L2 with a **10 %** threshold. No other extension, no second re-look.

**Promotion** requires H1–H4 and L1–L4 (or the extended L2) to pass. On
promotion the challenger replaces baseline 2 in `predict.py` from a stated
cutover issue day; stored history before that day stays baseline 2, and the two
series are labelled by method. **Revert rule:** if the first 90 days after
cutover show pooled MAE worse than C0 on either lead by more than 2 %, revert
to baseline 2 and report it.

If no challenger passes H, Phase 2b stops: baseline 2 remains, and no further
attempt is made on H2 2026 or H2 2025.

## 8. Forbidden

- Any use of H2 2026 numbers in any decision.
- Selecting on pooled or seen-station metrics instead of LOSO.
- Changing thresholds, windows, challenger definitions, feature lists or `k`
  after seeing any 2025 or live result (log instead).
- Serving a challenger before both gates pass.
- Per-station overrides, hand-tuned blends, or manual weight picking.
- Adding IPMA or any new source without a terms check.
- Tuning on the live window.

## 9. Execution plan

1. Freeze this protocol (commit it; tag `forecast-phase2b-protocol`).
2. Build `ml/stations_es.csv` (rule in §3), fetch 2024–2025 ES data, test the
   split (no ES-test station in any training frame).
3. Build `ml/dataset_2b.py` → `ml/data/dataset_2b.parquet` with the §4 splits;
   tests for leakage and quarantine.
4. Fit and select C2 by LOSO on H1 2025 → `ml/artifacts_2b/config.json`
   (frozen, with dataset hash). C1 needs no fitting.
5. Score C0, C1, C2, C3 once on H2 2025 → `ml/artifacts_2b/scores_2b.json` and
   `docs/forecast-phase2b-report.md`. Apply the historical gate.
6. If H passes: refit C2 on 2024–2025 (all training stations), freeze the model
   hash, implement `ml/phase2b_shadow.py` (recomputes C1/C2 for the live
   window from GHCNh and the stored `gfs` rows, scores with `verify.py` rules)
   and run the 90-day window → `docs/forecast-phase2b-live.md`. Apply the live
   gate.
7. If L passes: a separate PR changes `predict.py`, with cutover date and the
   revert rule.

## 10. Compute and cost

- Open-Meteo: one-off archive fetch for the ES stations (history endpoint);
  the 19 calls/day of Phase 3 are unchanged. The shadow scorer needs no new API
  calls (GHCNh + stored `gfs`); if run daily it reuses `predict.py`'s fetch.
- No new secrets, services or buckets. Shadow outputs stay under the existing
  `fc/` prefix, unserved.

## 11. Risks and limitations

- **H2 2025 contamination** through Phase 2 knowledge; mitigated by freezing
  this protocol before computing anything and by the live window being the
  primary evidence.
- **ES station quality**: hourly coverage, airport vs synoptic siting, source
  mix. The coverage rule filters the worst; residual quality differences are a
  known limitation.
- **2024-only training** for the historical test understates C2 relative to a
  2024–2025 fit; the live window uses the refit.
- **Season mismatch**: H2 2025 and the live 90-day window (winter) are
  different seasons; each is reported on its own, never pooled for a gate.
- **Power**: effects below ~10 % cannot be claimed with these windows.
- **Baseline 2 is already adaptive**; C2 must show value on unseen stations,
  not only on the 7 seen ones.

## 12. Deviation log

| Date | Change | Reason | By |
|---|---|---|---|
| — | — | — | — |

## 13. Decision record

- Protocol frozen: 2026-12-25, before any Phase 2b computation.
