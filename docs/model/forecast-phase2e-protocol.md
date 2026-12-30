# SkyLab Forecast — Phase 2e protocol (risk flag on the shipped 2c-A interval)

**Status:** **pre-registered 2026-12-30 — frozen.** No confirm data exists at
freeze time. The frozen flag (`ml/artifacts_2e/flag.json`, `flag_lead{1,2}.txt`)
was fitted on 2c-dev only; the confirm window is a shadow log from the first
live issue **2027-01-16** and the first read is at cutoff **2027-04-18**.

**Parent:** `docs/model/forecast-phase2c-report.md` §5 (2c-B stopped, 2c-A
shipped), `docs/model/forecast-phase2d-protocol.md` and
`docs/model/forecast-phase2d-readout.md` (2d closed COMPLETE — null).
Phase 2e is a **new, separate protocol** for the ex-ante risk question after
2c-B (G5 fail) and 2d (B4 null). It does not reopen, re-score or relax any 2c
or 2d gate.

---

## 2e.1 Why 2e exists, and how it differs from 2d

2c-B (2026-12-27) and 2d (2026-12-30) both failed the same gate: the risk flag
did not clear the required lift. The failure was partly a **measurement bug**,
not only a missing signal (§2e.2): both protocols measured a "miss" against the
model's own adaptive width `q̂ · q_ref` instead of the interval that actually
ships. For a calibrated conditional 0.8-quantile that miss rate is 0.20 by
construction, so the legacy lift is ≈ 1.0 for any well-calibrated model and can
only reach 1.5× by **under-covering** the flagged days — the opposite of a
useful flag. 2e fixes the metric and asks the narrower question that a flag
product actually needs to answer.

| | Phase 2d (closed, null) | Phase 2e (this protocol) |
|---|---|---|
| Question | Does ensemble spread predict error / improve width? | Does the verified-score + forecast-state model flag days when the **shipped** 2c-A 80 % interval is more likely to miss? |
| Inputs | B4 spread (GEFS), alone and with B1–B3 | **B1+B2+B3 only — no B4** (2d showed B4 adds −0.04/−0.01 pp) |
| Product | Adaptive half-width `q̂ · q_ref` (changes the interval) | **Display-only flag** `q̂ ≥ τ` beside the **unchanged** static 2c-A interval |
| Miss definition | `s > q̂ · q_ref` (legacy `flag_lift`; 1.0 by construction) | **`s > q80`** — the fixed 2c-A 80 % half-width (`flag_lift_vs`) |
| Primary gates | D1–D5: pinball CI, sign, IS gain, LOSO stability, easy-day IS + lift | **F1–F4: fixed-interval lift + CI, error ratio, flagged share, station stability** — no IS/pinball gate because the interval does not change |
| Safety gates | E1–E3 (coverage, width) because width changed | **None needed for width** — 2c-A's own A1–A4 still govern the interval; 2e cannot change coverage |
| Confirm window | 2d-A slot 2027-01-16 → 2027-04-15 (never opened) | Reuses the **same reserved slot**: 2027-01-16 → 2027-04-15, cutoff 2027-04-18 |
| Extension | one 180-day extension | up to **two** 90-day extensions (90 → 180 → 270 days) under a pre-registered condition (§2e.6) |
| Point forecast / contract | unchanged | unchanged (`temp`, `bias`, `gfs`, `v: 1`, `intervals` untouched) |

**Why the flag is a different product, not a rescue of 2d.** 2d tried to change
the interval width from verified-score features and failed; its D1–D5 verdict
stands. 2e does not touch the interval: the user sees the same 2c-A interval
and, only if the flag passes, one extra piece of information ("this day is at
elevated risk of exceeding it"). The product therefore has no coverage or width
risk by construction, and its gates are about the **flag's precision and
stability**, not about interval scores.

## 2e.2 Algorithm bugs fixed in this change

Both bugs were found while explaining the 2d null. They are fixed in code
**before** 2e was frozen; no 2c-0/2d artifact is rewritten with the fixed
metric (the published nulls keep the metric they were registered with).

1. **Flag lift measured against the wrong interval (D5 / G5).**
   `phase2c_ceiling.flag_lift` defined a miss as `s > q̂ · q_ref`. For a
   conditional 0.8-quantile `P(s > q̂) = 0.20` in every decile, so the ratio
   flagged/unflagged is ≈ 1.0 by construction — the gate asked the model to be
   **miscalibrated** on flagged days. It was kept only to reproduce the 2c-0
   and 2d artifacts and is marked `LEGACY` in the source. Fixed by
   `phase2c_ceiling.flag_lift_vs(s, q_miss, q_hat, tau)`: miss is `s > q_miss`,
   where `q_miss` is the **shipped static 2c-A half-width** (`q80` lead 1
   1.4667 °C, lead 2 1.6186 °C). Post-hoc diagnostic (not evidence, the 2d
   window is contaminated): the 2d B1+B2+B3+B4 `q̂` flags miss the fixed `q80`
   at **2.02× / 1.57×**, and the 2e frozen flag at **2.03× / 1.69×**, while the
   legacy metric reports 1.15× / 1.08× for the same model.
2. **"Same sign on both leads" (G2 / D2) was evaluated within one lead.**
   The original code set the gate from two quantities on the *same* lead
   (`pinball gain > 0` and `IS gain > 0` in 2d; `ridge` and `lgbm` on one lead
   in 2c), so a model could pass "same sign on both leads" with opposite signs
   across leads. Fixed in `phase2c_ceiling.run_ceiling` and
   `phase2d_gates.run_gates`: the gate now compares lead 1 vs lead 2 for the
   same model. Every published 2c-0/2d model had the same sign on both leads,
   so **no published gate value changes** (regenerated artifacts are identical
   except the `frozen` timestamp, which was restored to 2026-12-26).

## 2e.3 Frozen model, features and flag rule

- **Block set:** B1+B2+B3 (17 features), model **LightGBM quantile α = 0.8**
  (same caps as §2c.7: `num_leaves` 15, `min_data_in_leaf` 200, lr 0.05,
  `feature_fraction`/`bagging_fraction` 0.8, seed 42, deterministic), target
  `s / q_ref` where `q_ref` is the 2c-dev rolling-30d half-width (lead 1
  1.4535, lead 2 1.6181 °C). Boosters refit on all 19 stations at the mean
  LOSO rounds: **118 rounds (lead 1), 65 rounds (lead 2)**; files
  `ml/artifacts_2e/flag_lead{1,2}.txt`, sha256 recorded in `flag.json`.
- **Features (identical definitions to 2c-0, `phase2c_ceiling.build_features`):**
  - B1 verified-score memory (cutoff `t − ℓ − 3`): `b1_s_lag1`, `b1_s_lag2`,
    `b1_s_lag3`, `b1_s_7d`, `b1_pooled_last` (leave-one-station-out pooled
    score of the cutoff day), `b1_miss_run`;
  - B2 forecast state on the valid day: `b2_bias_abs`, `b2_n_h`,
    `b2_bias_missing`, `b2_wind`, `b2_cloud`, `b2_rh`, `b2_jumpiness`,
    `b2_doy_sin`, `b2_doy_cos`;
  - B3 cross-station day factor: `b3_loo_last`, `b3_loo_3d_change`.
- **Flag rule:** `q̂ = clip(booster.predict(features), 0, 3)` in `q_ref` units;
  **flagged ⇔ `q̂ ≥ τ`** with **τ = 1.2197 (lead 1), 1.1472 (lead 2)** — the
  90th percentile of the 2c-dev LOSO `q̂` per lead (nominal flagged share
  10 %).
- **Leakage rule (unchanged from §2c.4/§2c.7):** at issue `t` only verified
  observations at local date `≤ t − 3` and forecasts already issued enter the
  features; no station-specific scaling; no recursion; the booster and τ are
  frozen — no refit, no τ re-tuning, no model selection on confirm data.
- **Live shadow log (required before the window opens):** `q̂` must be computed
  **ex ante at issue** by the frozen booster and stored in the immutable
  history record (`fc/history/<day>.json`, additive key, `v` stays 1). The
  confirm parquet (`station_id, lead, date, s, q_hat`) is built from that log
  plus verified `s`. Retrospective recomputation of `q̂` from later verified
  data is **not** a valid confirm input. During the confirm window the flag is
  **not displayed** — shadow log only.

## 2e.4 Target, unit and windows

Identical to §2c.4 / §2d.3: station × lead × local day (`Europe/Lisbon`), 19 PT
stations, daily mean `y` (GHCNh, ≥ 6 valid hours), `ŷ` (24 C0 hourly values,
≥ 18 forecast hours), `s = |y − ŷ|`.

- **2e-dev:** 2c-dev, 2026-07-01 → 2026-12-21 (n = 2,973 per lead, 171 dates).
  Used **only** to fit the boosters and freeze τ. All 2e-dev numbers are
  **contaminated diagnostics** — the same window selected the block set, the
  model and τ — and are never evidence for the flag.
- **2e-A confirm (shadow):** first live issue **2027-01-16**, valid dates
  **2027-01-16 → 2027-04-15** (90 days), cutoff **2027-04-18** — the 2d-A slot
  already reserved in §2d.3, reused because the frozen flagger must be
  deployed before the window opens.
- **Looks:** look 1 = 90 days (end 2027-04-15, cutoff 2027-04-18); look 2 =
  180 days (end 2027-07-14, cutoff 2027-07-17); look 3 = 270 days (end
  2027-10-12, cutoff 2027-10-15). Cutoff = window end + 3-day GHCNh lag.
- **Inclusion:** same rules as 2c-A (a row is scored when the observation and
  the issued forecast exist). A look requires **≥ 80 % of expected rows**
  (expected = 19 stations × 2 leads × days); if fewer, the look is deferred by
  the missing days and the cutoff shifted by the same amount, recorded as a
  deviation. No row is dropped for being unfavourable.

## 2e.5 Pre-registered gates F1–F4 (per lead; both leads must pass all four)

| Gate | Definition | Threshold |
|---|---|---|
| **F1** | Fixed-interval flag lift = `P(s > q80 | flagged) / P(s > q80 | unflagged)`, 7-day moving-block bootstrap 95 % CI (4,000 resamples, seed 42) | lift **≥ 1.5** **and** CI lower bound **> 1.0** |
| **F2** | Error ratio = `mean(s | flagged) / mean(s | unflagged)` | **≥ 1.2** |
| **F3** | Flagged share = fraction of rows with `q̂ ≥ τ` | **∈ [0.05, 0.20]** |
| **F4** | Station stability: stations whose per-station fixed-interval lift > 1 | **≥ 12 of 19** |

- **Pass** = F1–F4 all true on **both** leads at a look.
- **Why these numbers.** F1 keeps the **unchanged** effect-size bar of
  2c-0/2d (≥ 1.5×): a flag that only raises the miss rate by less than 50 % is
  not worth displaying. F2 (1.2 instead of the 2d draft 1.3) and F4 (12/19
  instead of 14/19) are structural sanity checks ("flagged days are visibly
  worse", "the lift is not carried by a few stations"); the day-resampling
  power grid (§2e.7) showed F4 at 14/19 was the binding constraint on 90-day
  power (all-gate power 0.41 / 0.15 with 14/19 vs 0.70 / 0.40 with 12/19).
  These thresholds are fixed **before any confirm data exists**.
- **No interval-score gate.** The shipped interval is unchanged, so coverage,
  width and IS cannot move; 2c-A's A1–A4 continue to govern it.
- **No easy-day gate.** There is no width to protect on easy days; the flag is
  display-only and the interval behind it is the same on every day.

## 2e.6 Confirm read, sequential extension and promotion

**Read (at a look):** `ml/phase2e_flag.py eval --scores data/2e/confirm_scores.parquet --look k`
applies F1–F4 per lead and prints one of `pass` / `extend_to_180d` /
`extend_to_270d` / `stop_null` (`ml/artifacts_2e/confirm.json`).

1. **Look 1 (cutoff 2027-04-18).** All gates pass on both leads → `pass`.
   Otherwise extend to look 2 **iff** on both leads the F1 point estimate is
   **> 1.0** and the flagged share is inside `[0.05, 0.20]` (direction right,
   flag not empty/over-wide); otherwise **stop — null**.
2. **Look 2 (cutoff 2027-07-17).** Pass → `pass`. Otherwise extend to look 3
   under the same condition; otherwise stop — null.
3. **Look 3 (cutoff 2027-10-15).** Final: pass → `pass`; else stop — null.

**Sequential error control.** F1 requires the one-sided 95 % CI lower bound
above 1.0 at each look, so under a null flag (lift = 1) the per-look
false-pass probability is ≤ 2.5 %; over the three looks the union bound is
≤ ~7.5 % (lower because F2–F4 must also pass). This is stated up front and is
accepted for a display-only, instantly revertible flag; the final readout
reports the exact look at which the decision was taken.

**Promotion (owner decision, not automatic).** `eval` only reports the gate
result. A `pass` is a **proposal**: the owner decides, and only a separate PR
then adds the flag to `fc/latest.json` (`flags`: `station_id, lead, date,
q_hat, flagged`), the history record and the landing (`#lxForecast`), with the
interval and point forecast unchanged and `v` staying 1. The promotion decision
is not delegated to the script or to the assistant.

**Revert rule (if promoted).** Hide the flag and keep 2c-A if, on the rolling
30-day window, the fixed-interval lift < 1.0 for two consecutive blocks, or
the flagged share leaves `[0.05, 0.20]` for 14 consecutive days. The revert is
reported in the readout; the interval is never affected.

**What changes during the confirm window: nothing visible.** `fc/latest.json`,
`fc/scores.json`, the landing and the 2c-A interval are unchanged; only the
shadow `q̂` log accumulates.

## 2e.7 Power analysis (diagnostic, from 2c-dev, contaminated)

Day-resampling from 2c-dev (300 simulations, days drawn with replacement,
nested looks, 1,000 bootstrap resamples per metric, seed 42;
`ml/phase2e_flag.py power` → `ml/artifacts_2e/power.json`). It assumes the
**dev effect size is the true effect**; because dev is contaminated the real
power may be lower. It justifies the thresholds and the extension rule, not the
outcome.

| Lead | Look | F1 | F2 | F3 | F4 | all F1–F4 | sequential pass |
|---|---|---|---|---|---|---|---|
| 1 | 90 d | 0.827 | 0.997 | 1.000 | 0.773 | **0.697** | 0.990 (at 90 d 0.697; 180 d 0.267; 270 d 0.027) |
| 1 | 180 d | 0.970 | 1.000 | 1.000 | 0.960 | 0.943 | |
| 1 | 270 d | 0.993 | 1.000 | 1.000 | 0.983 | 0.980 | |
| 2 | 90 d | 0.733 | 0.793 | 1.000 | 0.447 | **0.400** | 0.787 (at 90 d 0.400; 180 d 0.237; 270 d 0.150) |
| 2 | 180 d | 0.810 | 0.877 | 1.000 | 0.633 | 0.577 | |
| 2 | 270 d | 0.907 | 0.947 | 1.000 | 0.727 | 0.687 | |

A single 90-day look has poor power, especially at lead 2 (0.40); the
pre-registered two-extension rule raises it to 0.99 (lead 1) / 0.79 (lead 2)
under the dev effect. Lead 2's binding constraints are F4 (per-station
stability) and F2.

**2e-dev diagnostic (B1+B2+B3, lgbm; contaminated — not evidence):** τ 1.2197 /
1.1472; flagged share 0.100; fixed-interval lift **2.025×** (CI [1.447, 2.668])
/ **1.694×** (CI [1.310, 2.109]); error ratio 1.478 / 1.325; Spearman( q̂, s )
0.185 / 0.135; stations with lift > 1: 16/19 and 15/19; legacy adaptive lift
1.145× / 1.075×. F1–F4 pass on both leads on dev — as expected for a model
fitted and thresholded on that same window.

Other block sets on dev (same diagnostic, for the record): B1 lgbm 1.688× /
1.883× (stations 10/19, 13/19); B1+B2 lgbm 1.883× / 1.752× (15/19, 13/19);
B1+B2+B3 ridge 1.694× / 1.377× (12/19, 12/19). The primary block set is
B1+B2+B3 lgbm because it has the best lead-1 lift and the best station
stability; the selection was made on dev only.

## 2e.8 Artifacts, code and reproduction

| Path | Content |
|---|---|
| `ml/phase2e_flag.py` | dev diagnostic + freeze (`dev`), power grid (`power`), confirm read (`eval`) |
| `ml/phase2e_shadow.py` | live shadow flag (`build_flags`, `b2_daily`, `b1_b3_features`), `confirm`, `monitor`, `parity`; called by `ml/predict.py` |
| `ml/test_phase2e_shadow.py` | 8 tests: feature parity, B2 parity, flag contract, confirm chain, local store, payload, archive parity |
| `.github/workflows/phase2e-read.yml` | manual confirm read (`workflow_dispatch`, input `look`), uploads `confirm.json` + parquet |
| `ml/artifacts_2e/flag.json` | frozen τ, `q_ref`, `q80_fixed`, model/features/params/rounds/sha256, gates, extension looks, dev diagnostic |
| `ml/artifacts_2e/flag_lead{1,2}.txt` | frozen LightGBM boosters (sha256 in `flag.json`) |
| `ml/artifacts_2e/power.json` | day-resampling power grid (§2e.7) |
| `ml/artifacts_2e/confirm.json` | written by `eval` at each look (not present at freeze) |
| `ml/test_phase2e_flag.py` | 8 tests: metric, gates, extension rule, look dates, frozen artifact, confirm filter, power |
| `ml/phase2c_ceiling.py` | `flag_lift` marked LEGACY, new `flag_lift_vs`, G2 fixed across leads |
| `ml/phase2d_gates.py` | D2 fixed across leads |

```powershell
# from ml/
.venv\Scripts\python.exe phase2e_flag.py dev       # ~20 s; rewrites flag.json + boosters
.venv\Scripts\python.exe phase2e_flag.py power     # ~95 s; power.json
.venv\Scripts\python.exe phase2e_shadow.py parity --issue 2026-12-01   # live vs dev features
.venv\Scripts\python.exe phase2e_shadow.py confirm --look 1            # shadow log + GHCNh -> parquet
.venv\Scripts\python.exe phase2e_flag.py eval --scores data/2e/confirm_scores.parquet --look 1
.venv\Scripts\python.exe -m pytest test_phase2e_flag.py test_phase2e_shadow.py -q
```

## 2e.9 Status

- **2026-12-30:** protocol written and frozen; bug fixes (§2e.2) merged into
  `phase2c_ceiling.py` / `phase2d_gates.py`; dev diagnostic + freeze run
  (`ml/artifacts_2e/flag.json`, boosters, τ 1.2197 / 1.1472, rounds 118 / 65);
  power grid written. **No confirm data exists**; the window opens 2027-01-16.
- **2026-12-30 (implementation, before the window opens):** the live shadow
  flagger is implemented in `ml/phase2e_shadow.py` and wired into the daily
  `ml/predict.py` (run 23:30 UTC): `station_hourly` keeps the B2 source
  columns (`n_h`, `bias_missing`, `gfs_wind_speed`, `gfs_cloud`, `gfs_rh`,
  `jumpiness`) next to the C0 bias, and `build_flags` computes the 17 B1–B3
  features from verified history (local dates ≤ issue − 3) and the valid
  day's forecast state, applies the frozen boosters and attaches `flags`
  (`station_id, lead, date, q_hat, flagged`) to the history payload — an
  additive key, not displayed; a failure in the shadow log is caught and
  never blocks the forecast. Parity on the 2c-dev archive
  (`phase2e_shadow.py parity --issue YYYY-MM-DD`, issue days 2026-09-15,
  2026-11-15, 2026-12-01): on the dev hour subset the 17 features match
  `build_features`/`daily_b2` to ≤ 4.4e-16 and `q̂` matches to 0.0.
  **Known train/serve skew (documented, not a bug):** dev B2 means were
  averaged over the hours that had an observation on the valid day (12–15
  h/day for 13 of the 19 stations; 24 h for 6), while the live path cannot
  know future observations and averages over all forecast hours of the local
  day. On the parity dates this shifts `q̂` by mean 0.013–0.030 (max 0.18,
  corr 0.94–0.98); on 48 dev days the all-hours variant keeps the lift
  (3.82× / 3.52× vs 3.84× / 3.96× on the same subset) and a flagged share of
  0.14 / 0.15 vs 0.16 / 0.15, so the frozen τ stays calibrated. The confirm
  read is against the live-logged `q̂` and is unaffected by this choice.
  Confirm read: `phase2e_shadow.py confirm --look k` builds
  `data/2e/confirm_scores.parquet` from the history `flags` + GHCNh, then
  `phase2e_flag.py eval --scores ... --look k` writes
  `ml/artifacts_2e/confirm.json`; `.github/workflows/phase2e-read.yml`
  (`workflow_dispatch`, input `look`) runs both and uploads the readout.
  A lead is logged only when its verified 30-day window at the cutoff has
  `n ≥ 300` scores (the 2c-A availability rule and the dev row-inclusion
  rule); with the live history starting 2026-12-25 the first logged issue is
  expected on **2027-01-13**, which still covers the whole confirm window
  (valid date 2027-01-16 needs issue days 2027-01-14/15). The confirm window
  still opens 2027-01-16 and only valid dates ≥ 2027-01-16 are scored.
