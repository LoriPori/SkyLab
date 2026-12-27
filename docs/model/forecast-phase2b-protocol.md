# SkyLab Forecast — Phase 2b + 2c protocol (pre-registered)

25 December 2026 · frozen before any fitting, selection or test computation · stations only

**Two parts, one file.** Part I is Phase 2b (point forecast: beat baseline 2 at
stations). Part II is Phase 2c (uncertainty: intervals around the shipped
point forecast, plus an ex-ante risk score). Part I is reproduced verbatim as
frozen earlier today; its closure of H2 2026 binds Phase 2b challengers only
(see §2c.1). Part II was added the same day, before any 2c computation.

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
- **Phase 2a addendum — sources used by C4 (added 2026-12-25, before any 2b
  computation; D1–D11 cleared by the owner):**
  - Stations: `ml/stations_2a.csv` = the 7 PT train stations + 5 island GHCNh
    stations (Lajes `POI0000LPLA`, Madeira `POI0000LPMA`, Ponta Delgada
    `POI0000LPPD`, Porto Santo `POMU0068524`, Santa Maria `POMU0068515`), all
    train-role (12). The 12 PT test-only stations stay quarantined and never
    enter C4 training, early stopping or selection.
  - Forecasts: Open-Meteo previous-runs archive 2024-01-01 → 2026-12-22,
    `_previous_day1/2`: GFS global (`gfs_global`, 8 fields: 2 m T, RH, wind
    speed, wind direction, total cloud, MSL pressure, shortwave radiation,
    dewpoint); ECMWF IFS 0.25° (`ecmwf_ifs025`, 2 m T only); ICON 2 m T only —
    `icon_eu` (6.5 km) on mainland/Madeira, `icon_global` on the Azores
    (`icon_eu` does not cover the Azores). Archive starts 2024-01-19T12:00
    (GFS/ICON) and 2024-02-04T00:00 (ECMWF); `train` starts 2024-02-04 (D8).
    Variables not confirmed in `ml/artifacts_2a/availability.json` (850 hPa,
    low/mid/high cloud, soil moisture) are not features (D3).
  - Normals: hourly 2 m T 2000–2020 at station coordinates, ERA5-Land via the
    Open-Meteo archive API (downscaled to station elevation; Copernicus C3S
    attribution), 2-harmonic Fourier fit per UTC hour on a non-leap calendar;
    global ERA5 is the per-station fallback where ERA5-Land's land mask has no
    data (Santa Maria only; `source` recorded per station) (D2).
  - Terrain: GFS grid elevation (`elevation=nan`), `elev_diff`, and `relief_5km`
    from the 90 m DEM on an 8-point 5 km ring; `region` = mainland / azores /
    madeira (D10).
  - Observations: GHCNh as Phase 1, 3-day publication lag; anomaly-lag features
    use the freshest observation published at issue time
    (`valid_time − (lead + 3) days`, D11).
  - Not a C4 input: the hourly IPMA `observations.json` archive
    (`ipma/observations/<date>.parquet`, D13), collected from 2026-12-25, is
    for future work (WP8) and is not used by C4 or by the weekly candidate,
    whose observations remain GHCNh + IEM ASOS (`IEMLPPT`, D12).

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
- **C4 — Phase 2a frozen recipe (added 2026-12-25 before any 2b computation).**
  LightGBM L1, one model per lead, trained on the 12 train-role stations of
  `ml/stations_2a.csv` (`train` 2024-02-04..2024-12-31 + `select` H1 2025;
  H2 2025 and all 2026 rows never used for fitting, early stopping or
  selection). Target: residual on the C0 baseline,
  `y = obs − (gfs_temp + bias_30d_hour.fillna(0))`, prediction
  `(gfs_temp + bias_30d_hour.fillna(0)) + model`. Features (41, from WP5 block
  E5): `gfs_temp, gfs_rh, gfs_wind_speed, gfs_cloud, gfs_pressure, hour_sin,
  hour_cos, doy_sin, doy_cos, lat, lon, elevation, coast_km, bias_30d,
  bias_30d_hour, ecmwf_temp, icon_temp, model_mean, model_spread,
  gfs_minus_ecmwf, gfs_minus_icon, wind_u, wind_v, gfs_wind_dir,
  gfs_shortwave, gfs_dewpoint, gfs_dewpoint_depression, obs_anom_lag1,
  nbr_anom, jumpiness, bias_7d, bias_7d_hour, bias_90d, bias_90d_hour,
  bias_missing, n_h, normal, gfs_anom, elev_diff, relief_5km, region`
  (`region` categorical: mainland / azores / madeira; all GFS fields confirmed
  in `availability.json`, D3). Hyperparameters: capacity caps `num_leaves`
  {15, 31} × `min_data_in_leaf` {500, 1000, 2000} × `lambda_l2` {0, 1, 10}
  (18 configs × 2 leads), `feature_fraction` 0.6, `bagging_fraction` 0.8,
  `bagging_freq` 1, learning rate 0.05, L1 objective, seed 42, deterministic.
  Rounds by 5-fold GroupKFold by station early stopping (100 rounds) on
  train+select; config selected by LOSO MAE on train+select; one target
  variant chosen across both leads — `gfs_plus_bias` (mean LOSO MAE 0.8522)
  beat anomaly space `obs − normal` with `gfs − normal` feature (0.8737), so
  the anomaly variant is recorded as rejected. Frozen recipe
  `ml/artifacts_2a/recipe.json` (`recipe_sha256 2122af6c…`, dataset sha
  `4de70fad…`, code git head `f52bccb8…`): lead 1 `num_leaves` 31,
  `min_data_in_leaf` 500, `lambda_l2` 10, 319 rounds; lead 2 `num_leaves` 31,
  `min_data_in_leaf` 500, `lambda_l2` 0, 537 rounds. LOSO skill vs C0:
  **+15.26 %** lead 1 (95 % 7-day block-bootstrap CI [13.79, 16.84] %) and
  **+15.14 %** lead 2 ([13.48, 16.92] %); mainland +20.6 % / +21.2 %, islands
  +5.3 % / +3.5 %. Issue-time predictor `ml/phase2a_c4.py` reuses the training
  feature path (parity test: max diff 0.0 on real dev rows; deterministic).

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
   `docs/model/forecast-phase2b-report.md`. Apply the historical gate.
6. If H passes: refit C2 on 2024–2025 (all training stations), freeze the model
   hash, implement `ml/phase2b_shadow.py` (recomputes C1/C2 for the live
   window from GHCNh and the stored `gfs` rows, scores with `verify.py` rules)
   and run the 90-day window → `docs/model/forecast-phase2b-live.md`. Apply the live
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
| 2026-12-25 | §3 Phase 2a addendum (C4 sources: 12 train-role stations incl. 5 islands, multi-model previous-runs, ERA5-Land/ERA5 normals, 90 m DEM terrain); §5 C4 added; §13 decision record line. Gates H1–H4 and L1–L4 unchanged. | Phase 2a frozen recipe (D1–D11 cleared); added before any Phase 2b computation. | 2a plan WP7 |
| 2026-12-25 | 2a deviations recorded in `docs/model/forecast-phase2a-plan.md`: D8 train starts 2024-02-04; D9 one `icon_temp`; D10 3-value `region`; D11 issue-time anomaly lag; `relief_5km` on 90 m DEM (GFS 13 km grid collapses 5 km rings); global ERA5 normals fallback for Santa Maria (ERA5-Land cell sea-masked); anomaly-space target tested and rejected in favour of `gfs + bias` residual. | Measured in WP2/WP4/WP5/WP6. | 2a plan |
| 2026-12-25 | Deviation log only (no change to C4, gates, windows or stations of this protocol): `ml/data/dataset_2a.parquet` rebuilt with a 25th train-role station `IEMLPPT` (Lisboa Portela, IEM ASOS; D12) after C4 was frozen. C4 recipe `recipe_sha256 2122af6c…` and its boosters are unchanged and were trained on the 24-station dataset `4de70fad…`; the rebuilt dataset is `00297ce7…`. The 25-station dataset is used only by the weekly candidate pipeline (D14/D15), which publishes candidates under `ml/` and never promotes them. | Owner cleared D12–D15 after WP9; recorded before the live window (2026-12-26 00:00 UTC) and before any Phase 2b computation. | 2a addendum |
| 2026-12-26 | Interpretation only (no change to thresholds, windows or challengers): C4's H2 2025 test rows are its 12 registered train-role stations (7 PT `pt_seen` + 5 islands `island_unseen`). ES-test stations have no 2a features (no ECMWF/ICON archive, normals or terrain in its registry), and the 12 PT test-only stations have almost no hourly GHCNh data before 2026, so neither can be scored by C4 on H2 2025. C4's H3 uses the 5-island group. Decided before any C4 H2 2025 metric was computed. | Protocol §4/§5 define 2b-test as 7 PT + ES-test and add C4 on the 12 2a train-role stations without spelling out C4's test rows. | 2b run |

## 13. Decision record

- Protocol frozen: 2026-12-25, before any Phase 2b computation.
- C4 (Phase 2a frozen recipe, `recipe_sha256 2122af6c…`) added to §5 on
  2026-12-25, before any Phase 2b computation; gates unchanged.
- 2026-12-25 (after C4 freeze, before the live window): D12–D15 cleared —
  `IEMLPPT` added to the 2a registry/dataset (dataset `00297ce7…`), C4 and its
  boosters unchanged (`2122af6c…`); hourly IPMA archive (`ipma/`) and weekly
  candidate refit (`ml/`) added; no candidate is promoted automatically.
- 2026-12-26: one-shot H2 2025 historical gate computed
  (`docs/model/forecast-phase2b-report.md`, `ml/artifacts_2b/scores_2b.json`).
  C1 fails H2 and H3; C2 fails H2 (9.31 % / 8.08 % vs the 10 % threshold);
  C3 diagnostic only. **C4 passes H1–H4** (+24.72 % / +24.13 % pooled,
  +29.17 % seen, +14.39 % islands, every station better than C0) and advances
  to the 90-day live confirmation (valid 2026-12-26 → 2027-03-25, cutoff
  2027-03-28). C1 and C2 are closed; no challenger is promoted yet. Because C2
  failed H2 and C4 passed, §9 step 6's shadow scorer computes C4 (frozen
  recipe, no refit) rather than refitting C2; `ml/phase2b_shadow.py` implements
  it.

---

# Part II — Phase 2c: intervals and ex-ante risk

25 December 2026 · frozen before any 2c computation · same stations, same live
window

2c answers a different question from 2b. 2b asks whether a challenger can lower
the point error. 2c asks two things: how uncertain the shipped point forecast
is (an interval), and whether that uncertainty can be known *before* the
outcome is — a risk score computed at issue time. 2c never changes the point
forecast.

## 2c.1 Scope and relationship to 2b

- 2c adds two things to the shipped point forecast C0 (baseline 2):
  - **2c-A** a central interval for the daily mean temperature, per station and
    lead, published in the `fc/` contract;
  - **2c-B** an ex-ante risk score `q̂` for the same station-day, and a flag
    when it falls in the top decile — the "before" mechanism.
- 2c and 2b run in parallel on the same live window and interact only through
  §2c.9 (a 2b promotion restarts 2c calibration).
- **Editorial, not a reopening of Part I.** Part I §8 closes H2 2026 for Phase
  2b challengers. Part II uses H2 2026 as a *contaminated development set*
  (`2c-dev`) — it was scored in Phase 2 and explored for conformal behaviour —
  and never as confirmatory evidence. No 2b challenger is re-scored on it.

## 2c.2 What the literature fixes and what it does not

| Paper | Usable | Does not transfer |
|---|---|---|
| Gibbs & Candès 2106.00170 | ACI `α_{t+1} = α_t + γ(α − err_t)`; Prop. 4.1: `abs(mean err − α) ≤ (max(α₁, 1−α₁) + γ) / (Tγ)`, no assumptions on the data | needs immediate feedback (delayed/batched is an open problem, §7); long-run only, no conditional coverage; γ trades adaptation against oscillation |
| Angelopoulos, Candès, Tibshirani 2307.16895 | PID form `q_{t+1} = q̂_{t+1} + r_t(Σ(err_i − α))`; Thm 1: **any bounded scorecaster keeps long-run coverage**; Eq. 13 trailing-window ("local") integrator; P control alone often beats ACI | the D term is outside the theory — it helps only if scores carry predictable structure, otherwise it adds variance and hurts width; their wins came from cross-series spillover and intraday seasonality |
| Romano, Patterson, Candès 1905.03222 | CQR score `E = max(q_lo − y, y − q_hi)` (signed, so over-coverage is penalised too); pinball loss; width adapts to heteroscedasticity (length 1.99 vs 2.91 fixed-width at equal coverage) | exchangeability (dead for time series); marginal only; needs a trained quantile model |
| Asch et al. 2606.19642 | delayed rule `c_{t+τ} = c_{t+τ−1} + η(err_t − α)`, η = 0.01, separate per lead; coverage to 0.01 within days, 0.001 in ~a month; CRPS flat, SSR up | per-grid-point calibration (we have 19 stations); breaks spatial covariance; conditional coverage not guaranteed |
| Stanley 2611.24329 | the evaluation kit: overdispersion, daily-coverage quantiles, miss persistence vs a shuffled-days null; day-scale oracle removes 81–92 % (CNN) / 93–98 % (HRES) of excess dispersion | their best ex-ante day-scale (seasonal + already-verified errors) gains **≤ 0.6 %** in interval score and does not shrink width; ACI/season-conditional win on IS but not dispersion — no method wins both |

**What the exploration already established** (19 stations, H2 2026, 172 days,
3-day lag, baseline 2, day level, α = 0.2, lead 1; exploratory, not
confirmatory — it fixes the design, not the conclusion):

| Rule | Coverage | Mean width |
|---|---|---|
| Static (frozen over the 172 days) | 80.0 % | 4.17 °C |
| Rolling 30 d | 79.1 % | 4.08 °C |
| ACI, γ = 0.02 | 79.9 % | 4.18 °C |
| P/PI, η = 0.02, η_I = 0.002 | 79.4 % | 4.11 °C |
| In-sample oracle | 80.0 % | 4.18 °C |

Lead 2: static 81.6 %, rolling 79.5 %, ACI 80.0 %. α = 0.1: static 90.3 %,
width 5.69 °C, daily coverage 77–97 %. Per-day coverage at α = 0.2 spans 62–91 %
(10–90 pct). Per-station static under-covers at 76.1 % (rolling 78.9 %, width
4.16 °C; oracle 80.0 %, 4.22 °C). Seen vs unseen stations: 79.3 / 80.3 %.

Three consequences, pre-registered:

1. **Marginal calibration is solved.** Static already matches the oracle, and
   every adaptive rule lands within ±1 pt. Rolling-30d won on width and is
   exactly the Eq. 13 trailing-window integrator; it is the primary rule.
2. **The only winnable thing is conditional width.** Daily coverage still
   swings by ~30 points and misses cluster; per-station calibration is out
   (172 days/station under-covers), per-station scaling gave no width gain.
3. **An 80 % interval of ±2.1 °C is honest and nearly useless as a message.**
   Which station-days are the ±3–4 °C ones is the only product worth shipping,
   and that is what 2c-B exists for.

## 2c.3 Assumptions (with falsifiers)

| # | Assumption | Falsified if |
|---|---|---|
| A1 | Feedback lag is 3 days and roughly constant (`predict.py` cutoff) | median verification lag on the live window differs by > 1 day |
| A2 | GHCNh revisions after first verification are < 0.1 °C and do not move coverage | revisions move the 30-day rolling `q` by > 2 % |
| A3 | Long-run coverage is the right target; per-day coverage is reported, never promised | — (design choice; no method in the literature promises per-day coverage) |
| A4 | The interval target is the daily mean, matching what the landing shows | — (design choice; hourly is a secondary, attempted only if 2c-A passes) |
| A5 | Baseline 2 stays the point forecast through the window | 2b promotes mid-window → §2c.9 |
| A6 | Station set fixed at 19; new stations get the pooled `q` and are excluded from gates | stations added or removed |
| A7 | Shift is slow enough for a 30-day window to track; a GFS version change is a context event | coverage leaves the band in two consecutive 30-day blocks |
| A8 | Dispersion is judged against a day-shuffled null, not against binomial | — (method) |
| A9 | `q̂` is bounded and leak-free: every feature is available at issue time | any feature correlates with the future outcome beyond the forecast |
| A10 | `2c-dev` contamination does not reach the confirm window | a `2c-dev` number appears in any ship decision other than 2c-B block selection |

## 2c.4 Target, unit and windows

- **Unit:** station × lead × local day (`Europe/Lisbon`). `y` = daily mean of
  the observed hourly temperatures on the valid date, kept only with ≥ 18 valid
  hours; `ŷ` = daily mean of the 24 C0 hourly values for the same date and lead
  (`gfs + bias_30d_hour`, fallback → `gfs`), also ≥ 18 valid hours. `e = y − ŷ`,
  `s = |e|`. Leads 1 and 2 separately. α = 0.2 primary, 0.1 secondary.
- **Why the daily mean:** it is the quantity the landing displays, and hourly
  rows within a day are not independent — scoring them would inflate `n`.
- **`2c-dev`:** 2026-07-01 → 2026-12-21 (172 days), 19 stations. Development
  only; never confirmatory.
- **`2c-A` confirm:** valid dates 2026-12-26 → 2027-03-25 (90 days), 19
  stations, cutoff 2027-03-28 — aligned with Part I's live window.
- **`2c-B` confirm:** valid dates 2027-01-16 → 2027-04-15 (90 days), cutoff
  2027-04-18 — starts on the first issue after its config is frozen (target
  freeze 2027-01-10, target first issue 2027-01-15). One extension to 180 days
  (→ 2027-07-14, cutoff 2027-07-17) under §2c.8.
- **Calibration window:** at issue `t` only verified days are used; the most
  recent is `≤ t − 3` (the `predict.py` cutoff rule). The window is seeded from
  the verified H2 2026 days, which are past data available at issue time.

## 2c.5 Phase 2c-A — intervals (ships)

- **Rule.** `q_{t,lead}` = the `⌈(n+1)(1−α)⌉`-th smallest of the `n` scores in
  the 30 most recent *verified* days at issue time, pooled over the 19 stations
  (`n ≤ 570`). Interval `[ŷ − q, ŷ + q]`. If `n < 300`, no interval is
  published. The finite-sample order statistic is used as in split conformal.
- **No station scaling in the primary.** The exploration showed no width gain
  and per-station static under-covers. A station-scaled variant (`s` divided by
  the station's 30-day mean `s`, floored at 0.5) is a reported comparator only.
- **No recursion.** The rule is a re-estimation from verified history at issue
  time, so the 3-day lag is handled by construction. The recursive ACI/PID
  forms are comparators, not the shipped rule, and their delayed-feedback
  theory is not relied on.
- **Comparators, all reported on the same rows:** static (`q` frozen from
  `2c-dev`), rolling-30d (primary), ACI γ = 0.02, PID η = 0.02 / η_I = 0.002
  (tan integrator).
- **Published contract (additive, `v` stays 1; the worker proxies the bucket,
  so no worker change):**
  - `fc/latest.json` → optional top-level `intervals`:
    `[{station_id, lead, date, mean, lo80, hi80, lo90, hi90}]`;
  - `fc/scores.json` → optional `intervals` keyed by lead:
    `{n, cov, width, is, cov_day_q10, cov_day_q90, oi, cr, longest_run, by_station}`.
- **Tripwire.** Two consecutive 30-day blocks with coverage outside
  `[0.72, 0.88]` → report and review; the rule is not changed without a
  deviation entry.
- **Contingency.** If the code is not serving by issue 2026-12-26, the window
  start moves to the first shipped issue and the end moves by the same number
  of days; earlier station-days are not scored. At most 7 days may be lost this
  way; beyond that the protocol is re-frozen.

## 2c.6 Phase 2c-0 — the ceiling (offline, before 2c-B)

Purpose: measure how much of the error is predictable before it happens, before
spending a live window on it. Computed on `2c-dev` only; no live data.

1. **Oracle ceilings.** (a) per-station-day oracle `q* = s` (perfect
   foresight); (b) day-factor oracle `q*` = the day's mean `s` across the 19
   stations (Stanley's day-scale oracle). Report IS gain vs rolling-30d for both.
2. **Feature blocks** B1, B2, B3 (§2c.7), cumulative, leave-one-station-out:
   pinball loss (α = 0.8) and IS vs rolling-30d; coverage by predicted-risk
   decile.
3. **Power.** 7-day moving-block bootstrap (4000 resamples) on the paired daily
   differences in pinball loss and IS; MDE at 80 % power, α = 0.05.
   Indicative scale: daily mean IS sd of order 1–2 °C → MDE roughly 15–20 % of
   IS on 172 days, so only a large effect is detectable.

**Decision (pre-registered).** 2c-B proceeds only if some block set clears
G1–G5 in §2c.8 on `2c-dev`. Otherwise 2c-B stops, the null is written up in
`docs/model/forecast-phase2c-report.md`, and only 2c-A ships. The block set that
clears is frozen in `ml/artifacts_2c/scorecaster.json` before any live issue.

## 2c.7 Phase 2c-B — ex-ante risk (gated)

- **Working units.** `q_ref` = the `2c-dev` rolling-30d half-width per lead,
  frozen (≈ 2.0–2.1 °C). Every quantity below is in units of `q_ref`.
- **Recursion** (day level; `err_t` = share of the 19 stations whose `s > q` on
  verified day `t`; `W_t` = the 30 most recent verified days):

  ```
  q_t = q̂_t + clip( η · Σ_{i ∈ W_t} (err_i − α), −0.6, +0.6 )      η = 0.02
  ```

  This is Angelopoulos' Eq. 5/13: a scorecaster plus a trailing-window
  integrator. Theorem 1 gives long-run coverage for any bounded `q̂`; the
  trailing window stops stale errors from accumulating. Sensitivity
  `η ∈ {0.01, 0.04}` is reported, not selectable.
- **`q̂` model** (per lead, target `s / q_ref`): (a) LightGBM quantile,
  α = 0.8, `num_leaves` ≤ 15, `min_data_in_leaf` 200, lr 0.05, ≤ 400 rounds,
  early stopping 50 on the held-out station fold, seed 42; (b) ridge on
  `log(s/q_ref + 0.05)` → `q̂ = q_ref · exp(pred)`; (c) constant comparator =
  rolling-30d. If the ridge's IS is within 1 % of the GBDT's, ship the ridge.
  Fit on `2c-dev`; the gate is LOSO (fit on 18 stations, predict the 19th); the
  shipped model is refit on all 19. `q̂` clipped to `[0, 3]`.
- **Feature blocks, cumulative:**
  - **B1 — verified-score memory (6):** `s` at the station and lead for the
    three most recent verified days (`t−3, t−4, t−5`); 7-day mean `s` at the
    station; pooled day-mean `s` on the last verified day; miss-run length
    (0–3).
  - **B2 — forecast state (9):** `|bias_30d_hour|`, `n_h`, `bias_missing`,
    `gfs_wind`, `gfs_cloud`, `gfs_rh`, jumpiness
    `|gfs_temp(issue) − gfs_temp(issue−1)|` for the same valid time (from
    `fc/history/<date>.json`), `doy_sin`, `doy_cos`.
  - **B3 — cross-station day factor (2):** leave-one-out mean `s` across the
    other 18 stations on the last verified day, and its 3-day change.
  - **B4 — ensemble spread:** **not in 2c.** It is the only input with a
    physical reason to predict the error before it happens, but it needs a new
    feed (GEFS / ECMWF ENS) and its own calibration; deferred to 2d with a
    separate terms and cost decision.
- **Risk score and flag.** `q̂` itself is the score; the flag is `q̂ ≥ τ`,
  `τ` = the 90th percentile of `q̂` over `2c-dev`, frozen.
- **Leakage rule.** Every feature is computed from data available at issue
  time: verified history `≤ t − 3`, stored `gfs` rows, `fc/history`. No future
  observation enters.

## 2c.8 Metrics and gates

**Metrics** (per lead, on identical station-days):
marginal coverage; mean width; interval score
`IS_α = (u−l) + (2/α)(l−y)⁺ + (2/α)(y−u)⁺`; per-day coverage q10/q90;
overdispersion `oi` = Var_day(cov_day) / (p(1−p)/N) and clustering ratio
`cr` = Var_day(cov_day) / Var_day under a day-shuffled null (1000 draws);
longest miss run vs the shuffled-null 95th percentile; per-station coverage
(diagnostic); for 2c-B also pinball loss (α = 0.8) of `q̂`, coverage and width
by predicted-risk decile, and the flag miss-rate lift. Uncertainty: 7-day
moving-block bootstrap, 4000 resamples, paired daily differences, 95 % CI.

**2c-A live gates** (90 days, per lead, on `2c-A` confirm):

- **A1** coverage ∈ `[0.76, 0.84]` for α = 0.2 and `[0.86, 0.94]` for α = 0.1.
- **A2** mean width ≤ 1.05 × the `2c-dev` static `q`.
- **A3** no station with ≥ 30 scored days below 0.65 coverage.
- **A4** IS reported against the three comparators; **no gate** (90 days has no
  power for IS differences).

**2c-B gates** (`2c-dev`, LOSO, per lead, on the same rows):

- **G1** pinball loss of `q̂` < pinball loss of the constant rolling `q`, with
  the 95 % block-bootstrap CI of the paired daily difference excluding 0.
- **G2** same sign on both leads.
- **G3** IS point estimate ≥ 2 % better than rolling-30d.
- **G4** leave-one-station-out stability: dropping any one station keeps the
  pinball improvement > 0 (≥ 18/19).
- **G5** no regression on easy days (bottom half of predicted risk: IS gain
  ≥ −1 %) and flag lift: miss rate among flagged ≥ 1.5 × miss rate among
  unflagged.

All five must pass. Three cumulative block sets mean three chances to pass by
luck; the 95 % CI is per block set, so G2–G5 and the G3 point estimate carry
the burden of proof.

**2c-B live gates** (90 days, per lead, safety only):

- **B1** coverage ∈ `[0.76, 0.84]`;
- **B2** mean width ≤ 1.02 × the 2c-A width on the same rows;
- **B3** flag lift ≥ 1.3×;
- **B4** G1 re-evaluated on live, reported only (no power to gate on it).

**Extension rule (2c-B only, one only).** If at 90 days B1 and B2 pass and B3
is positive but below 1.3, extend once to 180 days and apply B3 with a 1.2×
threshold.

**Promotion and revert.** 2c-A is shipped when A1–A3 pass. 2c-B is shipped when
G1–G5 and B1–B4 pass. **Revert:** if two consecutive 30-day blocks after
shipping fall outside `[0.72, 0.88]`, revert to the `2c-dev` static `q` and log
it.

## 2c.9 Interaction with 2b promotion

If a 2b challenger is promoted at issue day `D`: intervals restart under model
key `C2@D` with a 30-day warm-up on the new residuals; scores before `D` stay
keyed `C0`. The 2c-A live gate is evaluated on the `C0` period only unless the
`C2` period reaches 90 days. 2c-B is suspended on promotion (its `q̂` was fit on
C0 residuals) and may be re-run only as a new protocol `2c-B'`.

## 2c.10 Forbidden

- Using `2c` confirm-window numbers for any selection.
- Changing α, window length, η, τ, `q_ref` or feature blocks after seeing live
  data (log instead).
- Reopening H2 2026 for 2b; using `2c-dev` as confirmatory evidence.
- Any point-forecast change inside 2c.
- Per-station hand tuning or manual width overrides.
- Adding a data feed (e.g. GEFS) inside 2c without a terms and cost check.
- Presenting the interval as a guarantee of per-day coverage.

## 2c.11 Execution plan

1. Freeze this document (commit; tag `forecast-phase2c-protocol`).
2. 2c-A: `ml/phase2c_intervals.py` (pure function of verified history) →
   `intervals` in `fc/latest.json` and `fc/scores.json`; tests; confirm the
   worker needs no change.
3. 2c-0: `ml/phase2c_ceiling.py` on `2c-dev` → `ml/artifacts_2c/ceiling.json`
   and a section in `docs/model/forecast-phase2c-report.md`. Target 2027-01-10.
4. If 2c-0 clears: freeze `ml/artifacts_2c/scorecaster.json` (block set, model,
   τ, `q_ref`), implement `ml/phase2c_risk.py`, first live issue 2027-01-15.
5. 90-day reads → `docs/model/forecast-phase2c-live.md`; apply the A and B gates.
6. 2c-C (optional, after A1–A3 pass): display the 80 % interval and the flag in
   the landing Forecast section; separate change.

## 2c.12 Compute and cost

- No new API calls: 2c-A and B1–B3 use the stored `gfs` rows, GHCNh and
  `fc/history`.
- 2c-B adds one small model per lead (≤ 15 leaves, ≤ 400 trees).
- B4 (GEFS) would need a new feed; not costed here — a separate 2d decision.

## 2c.13 Risks and limitations

- **`2c-dev` is contaminated** (Phase 2 test plus the exploration): fine for
  design, fatal as evidence; the live window is the only confirmation.
- **90-day power:** coverage is confirmable; IS gains are not (MDE ~15–20 %).
- **Daily-mean target:** hourly intervals would be wider and more dependent;
  not attempted.
- **Width:** ±2.1 °C at 80 % is honest but weak; the flag is likely the more
  useful output.
- **Scorecaster variance** (Angelopoulos' warning): an uninformative `q̂` adds
  width variance; G1–G5 exist to catch it.
- **Multiple blocks:** three cumulative block sets → three chances to pass by
  luck at 95 %; mitigated by G2–G5.
- **GFS version changes** mid-window are recorded as context events; a change
  resets nothing but is noted in the report.
- **Station set** fixed at 19.

## 2c.14 Deviation log

| Date | Change | Reason | By |
|---|---|---|---|
| 2026-12-26 | Observed daily mean requires ≥ 6 valid hours (was ≥ 18); forecast daily mean stays ≥ 18 of 24 (`ml/phase2c_intervals.py`, `MIN_OBS_HOURS = 6`). | GHCNh 2026 reports 14 of the 19 stations only every 3 hours (≈ 8 h/day) in the confirm window; with ≥ 18 h only 5 stations qualify and the 30-day pooled n is 151 < 300, so no interval could be published. Logged before the first confirm issue; no confirm data scored. | developer (owner to confirm before commit) |
| 2026-12-26 | Erratum: the §2c.2 exploratory table was computed on hourly station-hours (n = 53,481 per lead; lead 1, α = 0.2: q = 2.083 °C, width 4.17 °C, coverage 80.0 %), not on the daily-mean target of §2c.4. The confirm target stays the daily mean; the frozen 2c-dev static q is recomputed on the daily target under the ≥ 6 h rule: q80 = 1.467 / 1.619 °C, q90 = 1.937 / 2.065 °C (lead 1 / lead 2); rolling-30d 2c-dev `q_ref` = 1.454 / 1.618 °C. | The two targets are not interchangeable (daily-mean width 2.93–3.24 °C vs hourly 4.17–4.43 °C); A2 and the revert rule need a static q on the shipped target. 2c-dev only; no confirm data. | developer |
| 2026-12-26 | Metric definitions fixed where §2c.8 was not explicit: `oi` uses `N` = mean scored stations per day; `cr` null shuffles coverage indicators across days within each station (1000 draws, seed 42); `longest_run` counts consecutive days with daily coverage < nominal 0.8, with the shuffled-day null 95th percentile reported alongside; `is` is the α = 0.2 interval score; 90 % coverage/width/IS reported alongside. | Reproducible definitions for `fc/scores.json`; no gate changed. | developer |
| 2026-12-26 | 2c-A confirm window start: issue 2026-12-26 if the code is serving then, otherwise the first issue day whose stored `history/<day>.json` carries `intervals`; the end moves by the same number of days; at most 7 days may be lost, beyond that the protocol is re-frozen (§2c.5). | Code not yet serving at issue 2026-12-26 (uncommitted at freeze time); contingency §2c.5. | developer |
| 2026-12-26 | 2c-0 implementation definitions (no gate changed): B2 daily features aggregated from `dataset_2a.parquet` `dev2` (≥ 6 valid hours); verified history seeded from 2026-04-01 for the 30-day warm-up; LightGBM quantile α = 0.8 targets `s / q_ref` with early stopping on one internal training station (no held-out leakage); ridge on `log(s/q_ref + 0.05)` gets one scalar 0.8-quantile calibration factor fitted on the training stations only; `q̂` clipped to `[0, 3] q_ref`; G4 counts folds where dropping a station leaves pinball improvement ≤ 0 (pass ≤ 1/19). | Fully specified offline reproduction of §2c.6–2c.8; 2c-dev only, no confirm data. | developer |
| 2026-12-27 | Calibration history seeded per §2c.4 (no gate, target or rule changed): `ml/seed_2c_history.py --check-parity --publish` replayed the deterministic shipping path `predict.station_forecast` on archived Open-Meteo previous-runs + GHCNh for 29 full-coverage issue days 2026-11-21 → 2026-12-19, uploading immutable `fc/history/<day>.json` (`upsert=false`) with 38 interval rows each. Parity against the published `2026-12-25.json`: 912 rows, max abs `temp` diff 0.0000 °C. Existing 12-25/12-26/12-27 files untouched. First live issue carrying `intervals` is therefore **2026-12-28**; the 2c-A confirm window becomes **2026-12-28 → 2027-03-27, cutoff 2027-03-30** (2-day shift under §2c.5, within the 7-day allowance). 2c-A gates are scored only on confirm-window valid dates; the 30-day `scores.json` interval block also displays seeded warm-up days for monitoring but they are not confirmatory. | `predict.py` began publishing on 2026-12-25, so `fc/history` lacked the 30 verified H2 2026 days that §2c.4 explicitly seeds the calibration window from (`n < 300`, zero intervals). Replay is exact, not fabricated; logged before any confirm-window station-day was scored. | developer |

## 2c.15 Decision record

- Protocol frozen: 2026-12-25, before any 2c computation.
- 2c-A live from the first shipped issue (target 2026-12-26); 2c-B live target
  2027-01-15 after the 2c-0 freeze.
- 2c-A implemented 2026-12-26: `ml/phase2c_intervals.py` (pure function of
  verified history) adds optional top-level `intervals` to `fc/latest.json` and
  optional `intervals` keyed by lead to `fc/scores.json`; `v` stays 1 and the
  worker proxies the whole JSON unchanged. Static reference frozen in
  `ml/artifacts_2c/static_q.json` (α = 0.2: q80 = 1.4667 / 1.6186 °C; α = 0.1:
  q90 = 1.9366 / 2.0653 °C; rolling-30d 2c-dev q_ref = 1.4535 / 1.6181 °C;
  lead 1 / lead 2). Tests: `ml/test_phase2c.py` (full suite 169 passed).
  Confirm window: 2026-12-28 → 2027-03-27, cutoff 2027-03-30 (first shipped
  issue after the §2c.4 calibration-history seed; see §2c.14).
- 2c-0 computed 2026-12-26 (`ml/phase2c_ceiling.py` →
  `ml/artifacts_2c/ceiling.json`, 2c-dev only): station-day oracle IS gain
  +57.47 % / +56.94 %, day-factor oracle −5.14 % / −4.78 %; best block set
  B1+B2 (LightGBM quantile) pinball +5.94 % / +5.60 %, IS +3.41 % / +3.19 %,
  G1–G4 pass, **G5 fails** (flag lift 1.15× / 1.16× vs ≥ 1.5×, decile
  coverage flat 0.74–0.84; MDE 2.71 % / 2.07 % of IS). **2c-B stops** by the
  §2c.6 decision; only 2c-A ships. Write-up:
  `docs/model/forecast-phase2c-report.md` §6.
