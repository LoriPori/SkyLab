# SkyCAST / SkyLab Forecast — handoff brief for another AI

**As of:** 2026-12-30 · **Purpose:** a self-contained, accurate description of
the forecast system, the shipped model, what is pending and what is closed, so
another AI (or a new session) can pick it up without re-reading everything.
**Source of truth:** `docs/model/skycast-v1.md` (model card) and the phase
protocols/reports listed in §10. If this brief disagrees with a protocol or
report, the protocol/report wins.

---

## 1. Copy-paste summary (≈ 180 words)

> SkyLab Forecast ("SkyCAST") is a personal, non-commercial weather project
> that issues 24 h and 48 h point forecasts of hourly 2 m temperature at 19
> Portuguese stations, plus a daily-mean 80 %/90 % interval and public
> verification. The shipped point model is **C0 = SkyCAST v1.0.0** (baseline
> 2): it adds to raw GFS the mean GFS error at the same station and UTC hour
> over the 30 verified days before the issue (minimum 10 samples, else raw
> GFS). It has no learned parameters; on the 2026-07-01 → 2026-12-21 test it
> reaches 1.308 °C MAE at 24 h and 1.393 °C at 48 h vs 1.655 / 1.728 °C for
> raw GFS (skill 21.0 % / 19.4 %). A LightGBM challenger **C4** (41 features)
> passed its historical gate (+24.7 % / +24.1 %) and is in a 90-day live
> shadow (confirm read 2027-03-28) but is **not** shipped. The shipped
> interval **2c-A** is a rolling 30-day pooled conformal half-width on the
> daily mean (static reference q80 = 1.4667 / 1.6186 °C; first live issue
> 2026-12-28, confirm read 2027-03-30). Ensemble spread (Phase 2d) was
> **null**; a display-only risk flag on the unchanged interval (Phase 2e) is
> pre-registered and frozen, with its confirm window opening 2027-01-16.
> Forecasts are immutable once issued (`fc/history/<date>.json`), scored
> against GHCNh observations (~3–4 day lag), and served through a Cloudflare
> worker from the Supabase `gfs` bucket.

---

## 2. The system in one screen

- **SkyLab** is a personal, non-commercial weather web app: vanilla JS static
  site, Cloudflare Worker, Supabase `gfs` bucket, GitHub Actions, and a Python
  `ml/` pipeline (LightGBM + pandas/numpy).
- **Forecast product ("SkyLab Forecast", model brand "SkyCAST"):**
  - point forecast: 24 h (lead 1) and 48 h (lead 2) hourly 2 m temperature at
    **19 Portuguese stations**, issued once a day;
  - daily-mean **intervals** (80 % and 90 %) per station × lead × local day;
  - **public verification** (daily MAE vs raw GFS, 30-day skill);
  - landing section `#lxForecast` (`js/forecast.js`), added by `js/landing.js`.
- **Daily flow (23:30 UTC, `.github/workflows/forecast.yml`):**
  1. `ml/predict.py` — GHCNh observations + Open-Meteo previous runs →
     `bias_30d_hour` → `fc/history/<date>.json` (written once, never
     rewritten) and `fc/latest.json` (mirror of the newest history file);
     attaches 2c-A `intervals` when verified history is available;
  2. `ml/verify.py` — reads stored history, attaches GHCNh observations with
     a **3-day lag** (valid dates ≤ today − 3), writes `fc/scores.json`
     (overall, per station, per local day, intervals);
  3. `ml/publish.py` — publishes to the Supabase `gfs` bucket.
- **Serving:** Cloudflare worker routes `/fc/latest` and `/fc/scores` proxy
  the whole JSON body; the landing falls back to the public bucket if the
  worker is unavailable. No worker change is needed for additive fields.
- **Contract:** `v: 1` stays 1 for additive fields (`intervals`, and a future
  `flags`); `temp`, `bias`, `gfs` and the Phase 3 fields are unchanged.
- **Observations:** NOAA GHCNh only (no IPMA); ~3–4 day verification lag, so
  every learned feature and every calibration uses verified days ≤ t − 3.

## 3. Shipped point model — C0 = SkyCAST v1.0.0 ("baseline 2")

- **Estimator:** for station *s*, lead *ℓ* (1 or 2 days), UTC hour *h*:
  `ŷ = f + b̂`, where `f` is the raw GFS 2 m temperature and `b̂` is the mean
  GFS error `y − f` at that station and that UTC hour over the 30 verified
  days preceding the issue (cell cutoff `c = t − ℓ − 3`). If that
  station × hour cell has **< 10 samples**, `b̂ = 0` (raw GFS fallback).
- **No learned parameters.** Retraining is not part of the daily job; the
  daily Action is deterministic arithmetic.
- **Test result** (single-shot, 2026-07-01 → 2026-12-21, 53,481 rows per
  lead): MAE **1.308 °C / 1.393 °C** vs raw GFS **1.655 / 1.728 °C** → skill
  **21.0 % / 19.4 %**.
- **Why not ML:** a LightGBM challenger trained on the same rows was rejected
  in Phase 2a because it lost to this rule at the 12 stations it had never
  seen. v1 is unchanged since release (serving since 2026-12-25 16:39 UTC).

## 4. Shipped intervals — Phase 2c-A (live since 2026-12-28)

- **What ships:** an optional interval around the **daily mean** of the C0
  point forecast, per station × lead × local day (`Europe/Lisbon`), additive
  to `fc/latest.json` (`intervals`: `station_id, lead, date, mean, lo80,
  hi80, lo90, hi90`) and scored in `fc/scores.json`.
- **Rule:** at issue day *t*, pool the verified scores of the 30 most recent
  verified local days (≤ `t − 3`) over the 19 stations; `q` is the
  `⌈(n+1)(1−α)⌉`-th smallest score; interval `[mean − q, mean + q]`;
  α = 0.2 (80 %) primary, 0.1 (90 %) secondary; no interval when `n < 300`.
  No station scaling, no change to `temp`, `bias`, `gfs` or `v`.
- **Reference numbers (frozen 2c-dev static q, the A2 width reference and
  revert fallback):** q80 = **1.4667 °C** (lead 1) / **1.6186 °C** (lead 2);
  q90 = **1.9366 / 2.0653 °C**. Rolling-30d dev: coverage 0.8034 / 0.8113,
  IS 4.1803 / 4.5431.
- **Confirm:** first live issue 2026-12-28; confirm valid dates
  **2026-12-28 → 2027-03-27**, cutoff **2027-03-30**, gates **A1–A4**
  (A1 coverage ∈ [0.76, 0.84] for α = 0.2 and [0.86, 0.94] for α = 0.1;
  A2 mean width ≤ 1.05 × static q; A3 no station with ≥ 30 scored days below
  0.65 coverage; A4 IS reported against static). Readout:
  `docs/model/forecast-phase2c-live.md` (not yet written — window still open).
- **Not shipped:** 2c-B adaptive risk / 2c-C display (see §6).

## 5. Challenger — C4 (pending live confirmation, not shipped)

- **What:** LightGBM on top of C0, 41 features, trained on 12 train-role
  stations; frozen in `ml/artifacts_2a/recipe.json` (`recipe_sha256 2122af6c…`).
- **Dev (LOSO):** +15.26 % / +15.14 % vs C0 (lead 1 / lead 2).
- **Historical gate (H2 2025, scored once 2026-12-26):** passed H1–H4 —
  pooled **+24.72 % / +24.13 %**, seen +29.17 %, islands +14.39 %, worst
  station −10.6 %; C1 and C2 failed and are closed.
- **Live confirmation:** valid dates **2026-12-26 → 2027-03-25**, cutoff
  **2027-03-28**, gates **L1–L4** (pooled MAE < C0 both leads; ≥ 15 % one
  lead and ≥ 5 % the other; unseen-12 ≤ C0; no station > 10 % worse), one
  180-day extension if L1 and L3 pass and L2 fails with positive point
  estimate. Daily shadow workflow `phase2b-shadow.yml` (23:45 UTC),
  `ml/phase2b_shadow.py`. **Promotion requires L1–L4; v1 remains shipped.**
- **Also in the 2b record:** 25th train-role station Lisboa Portela
  (`IEMLPPT`, IEM ASOS), hourly IPMA archive, weekly candidate refit — none
  of these touch `fc/`.

## 6. Closed and open research tracks

| Track | Status | One-line result |
|---|---|---|
| 2a | closed | C0 (v1) shipped; ML challenger rejected at unseen stations; C4 frozen |
| 2b | pending read | C4 passed H2 2025 gate; live confirm read 2027-03-28 |
| 2c-A | live, pending read | static/rolling conformal intervals shipped; read 2027-03-30 |
| 2c-0 / 2c-B | **stopped 2026-12-26** | B1+B2 lgbm +5.94 % / +5.60 % pinball, IS +3.41 % / +3.19 %, but G5 failed (flag lift 1.15× / 1.16× on the legacy metric) |
| **2d** | **COMPLETE — null (2026-12-30)** | GEFS spread B4 adds nothing: B4 alone +0.47 % / +1.51 % pinball (fails D1/D3/D5); B1+B2+B3+B4 +5.90 % / +5.66 % pinball, IS +3.39 % / +3.22 %, D1–D4 pass, D5 fails; same-rows B1+B2+B3 → B4 adds −0.04 / −0.01 pp. `corr(spread_sd, s) = +0.0476`; oracle ceilings: perfect spread +57.5 % / +56.9 % IS, spread-scaling −21.4 % / −14.9 %. No live 2d-A window. |
| **2e** | **pre-registered & frozen 2026-12-30; no confirm data** | display-only flag `q̂ ≥ τ` on the **unchanged** 2c-A interval, B1+B2+B3 lgbm, τ 1.2197 / 1.1472, fixed-interval lift on 2c-dev 2.025× / 1.694×; gates F1–F4; shadow log from 2027-01-16; first look cutoff 2027-04-18 |

### 2e in more detail (the current active question)

- **Product:** a flag ("elevated miss risk") shown beside the unchanged 2c-A
  interval — **no adaptive width, no point change, no B4**. If promoted, it
  only adds `flags` to `fc/latest.json`; `v` stays 1.
- **Frozen model:** B1+B2+B3 (17 features: verified-score lags, forecast
  state, cross-station day factor), LightGBM quantile α = 0.8, rounds 118
  (lead 1) / 65 (lead 2), boosters `ml/artifacts_2e/flag_lead{1,2}.txt`,
  sha256 in `ml/artifacts_2e/flag.json`. `q̂ = clip(pred, 0, 3)` in `q_ref`
  units (q_ref = 1.4535 / 1.6181); **τ = 1.2197 / 1.1472** (90th percentile
  of 2c-dev LOSO `q̂`).
- **Corrected miss definition (bug fix):** a miss is `s > q80` — the
  **shipped fixed 2c-A 80 % half-width** (1.4667 / 1.6186 °C) — **not**
  `s > q̂ · q_ref`. The old definition (legacy `flag_lift`) is 1.0 by
  construction for a calibrated 0.8-quantile and was the reason 2c-B and 2d
  both "failed" their flag gate. 2d's D5 verdict is not re-scored.
- **Gates (both leads, all four):** F1 fixed-interval lift ≥ 1.5 with 7-day
  block-bootstrap 95 % CI lower bound > 1.0; F2 mean-error ratio
  flagged/unflagged ≥ 1.2; F3 flagged share ∈ [5 %, 20 %]; F4 ≥ 12/19
  stations with per-station lift > 1.
- **Confirm:** shadow `q̂` logged ex ante from the first live issue
  **2027-01-16**; window **2027-01-16 → 2027-04-15** (90 days), cutoff
  **2027-04-18**; up to two pre-registered 90-day extensions (to 2027-07-14
  / cutoff 2027-07-17, then 2027-10-12 / cutoff 2027-10-15) if lift point
  estimate > 1.0 on both leads and share in band. `ml/phase2e_flag.py eval
  --look k` reports `pass` / `extend_to_180d` / `extend_to_270d` /
  `stop_null`; **promotion is the owner's decision, not automatic**.
  Implementation (2026-12-30): `ml/phase2e_shadow.py` is called by
  `ml/predict.py` and logs `flags` in each history payload (additive, not
  displayed); the confirm read is `phase2e_shadow.py confirm --look k` then
  `phase2e_flag.py eval --look k` (or the manual `phase2e-read` workflow).
- **Dev diagnostic (contaminated, not evidence):** lift 2.025× (CI [1.447,
  2.668]) / 1.694× (CI [1.310, 2.109]); ratio 1.478 / 1.325; stations 16/19,
  15/19; F1–F4 pass on dev.
- **Power (day-resampling from dev, diagnostic):** all-gate pass 0.70 / 0.40
  at 90 d, 0.94 / 0.58 at 180 d, 0.98 / 0.69 at 270 d; sequential rule 0.99
  / 0.79 (lead 1 / lead 2).

## 7. Model-development conventions (important if you continue the work)

1. **Pre-registration.** A protocol fixes windows, models, gates, thresholds
   and the decision rule **before** confirm data exists; results are read once
   at the stated cutoff. No gate is loosened or re-scored after the fact
   (corrections go into a new protocol, as 2e did).
2. **Dev vs confirm.** 2c-dev / 2d-dev (2026-07-01 → 2026-12-21) is for
   fitting and diagnostics only; numbers from it are always labelled
   contaminated. Confirm windows are fresh, dated and scored once.
3. **Leakage rule.** At issue *t*, only verified observations at local date
   ≤ `t − 3` and already-issued forecasts may enter features or calibration.
   No recursion; no station-specific scaling; LOSO for dev gates; early
   stopping only on an internal training station.
4. **Units.** station × lead × local day; `y` = daily mean (≥ 6 valid hours);
   `ŷ` = daily mean of 24 hourly C0 values (≥ 18 forecast hours);
   `e = y − ŷ`, `s = |e|`; 19 stations; `Europe/Lisbon` days.
5. **Gates are named by phase** (H in 2b, G in 2c-0, A in 2c-A live, D in 2d,
   F in 2e, L in 2b live) and reported per lead; both leads must pass unless
   stated. Bootstrap = 7-day moving-block, 4,000 resamples, seed 42.
6. **Owner approval.** The assistant computes and reports; the owner decides
   promotion/cutover. A `pass` is a proposal, and shipping is a separate PR on
   a stated cutover day. Nothing in `fc/` is changed by research code.
7. **Artifacts are frozen** (`ml/artifacts_*/`, sha256 where it matters) and
   `.gitattributes -text` keeps LightGBM boosters byte-exact in git.

## 8. Numbers cheat sheet

| Quantity | Value |
|---|---|
| Shipped point model | C0 / SkyCAST v1.0.0, `gfs + bias_30d_hour`, 30 verified days, min 10 samples |
| C0 test MAE (L1 / L2) | 1.308 / 1.393 °C vs GFS 1.655 / 1.728 °C (skill 21.0 % / 19.4 %) |
| C4 historical gate | +24.72 % / +24.13 %; live read 2027-03-28 |
| 2c-A q80 / q90 (static) | 1.4667 / 1.6186 °C and 1.9366 / 2.0653 °C |
| 2c-A live confirm | 2026-12-28 → 2027-03-27, cutoff 2027-03-30, A1–A4 |
| 2c-0 B1+B2 (lgbm) | pinball +5.94 % / +5.60 %, IS +3.41 % / +3.19 %; G5 fail |
| 2d B1+B2+B3+B4 (lgbm) | pinball +5.90 % / +5.66 %, IS +3.39 % / +3.22 %; D5 fail; B4 adds nothing |
| 2d `corr(spread_sd, s)` | +0.0476 |
| 2e frozen flag | B1+B2+B3 lgbm, τ 1.2197 / 1.1472, dev lift 2.025× / 1.694× |
| 2e confirm | shadow from 2027-01-16; look 1 cutoff 2027-04-18; max 270 d (cutoff 2027-10-15) |
| Baseline / contract | baseline 2; `v: 1`; additive fields only |

## 9. File map

- **Model card:** `docs/model/skycast-v1.md`
- **Protocols / reports:** `forecast-phase0-audit.md`, `forecast-phase2-report.md`,
  `forecast-phase2a*.md`, `forecast-phase2b-protocol.md`,
  `forecast-phase2b-report.md`, `forecast-phase2c-report.md`,
  `forecast-phase2d-protocol.md`, `forecast-phase2d-pilot-readout.md`,
  `forecast-phase2d-readout.md`, `forecast-phase2e-protocol.md`,
  `forecast-phase3.md`, `forecast-phase4.md`
- **Pipeline code (`ml/`):** `predict.py`, `verify.py`, `publish.py` (daily);
  `phase2c_intervals.py`, `phase2c_live.py` (2c-A); `phase2c_ceiling.py`
  (2c-0 / shared features); `phase2b_shadow.py` (C4 shadow);
  `phase2d_spread.py`, `phase2d_gates.py`, `backfill_2d_gefs.py` (2d);
  `phase2e_flag.py` (2e); `phase2a_c4.py`, `phase2a_experiments.py` (C4);
  `test_*.py` (pytest suites); `artifacts_2a/`, `artifacts_2b/`,
  `artifacts_2c/`, `artifacts_2d/`, `artifacts_2e/`
- **Workflows (`.github/workflows/`):** `forecast.yml` (23:30 UTC daily),
  `phase2b-shadow.yml` (23:45 UTC), `phase2d-backfill.yml` (2d backfill),
  `train-weekly.yml`, `ipma-archive.yml`
- **Front end:** `js/forecast.js` (landing section `#lxForecast`),
  `js/landing.js` (mounts it)
- **Published data:** `fc/history/<date>.json` (immutable),
  `fc/latest.json`, `fc/scores.json` → Supabase `gfs` bucket → worker
  `/fc/latest`, `/fc/scores`

## 10. Common misstatements to avoid

- Do **not** say C4 is shipped: it is a shadow challenger pending the
  2027-03-28 read; v1 (C0) serves the point forecast.
- Do **not** say the 2e flag is live or passed: it is frozen and pre-registered,
  with no confirm data yet; the window opens 2027-01-16.
- Do **not** say 2d "proved spread is useless" in general — it showed GEFS
  spread (TMAX/TMIN proxy, 00Z, Jul–Dec 2026) adds nothing to the 2c-A
  interval, and the ensemble is underdispersed (mean spread 0.48 °C vs mean
  error 0.95 °C).
- Do **not** quote dev numbers (2c-dev / 2d-dev / 2e-dev) as live evidence.
- Do **not** compare a flag lift computed against `q̂ · q_ref` with one
  computed against `q80`; they are different metrics (that was the bug).
- Intervals apply to the **daily mean**, not to hourly temperatures.
- The observation lag is real: at issue time, verified data ends at
  `t − 3`; anything newer is not available to the model.

## 11. What happens next (calendar)

| Date | Event |
|---|---|
| 2027-01-16 | 2e shadow flag logging starts (window opens) |
| 2027-03-28 | 2b live confirm read: C4 vs C0 (L1–L4) |
| 2027-03-30 | 2c-A live confirm read: intervals (A1–A4) |
| 2027-04-18 | 2e look 1 (90 days) — pass / extend / stop |
| 2027-07-17 | 2e look 2 (180 days, if extended) |
| 2027-10-15 | 2e look 3 (270 days, if extended) — final |
