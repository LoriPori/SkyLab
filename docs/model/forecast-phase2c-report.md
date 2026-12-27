# SkyLab Forecast — Phase 2c report (intervals and ex-ante risk)

Protocol: `docs/model/forecast-phase2b-protocol.md`, Part II (pre-registered
2026-12-25). This report is updated as each 2c step completes; 2c-A is
implemented with its calibration history seeded (first live interval issue
2026-12-28), and 2c-0 is done.

| Step | Status | Gate |
|---|---|---|
| 2c-A intervals | **implemented 2026-12-26**, calibration seeded 2026-12-27; first live issue 2026-12-28 | A1–A3 on 90 days (cutoff 2027-03-30) |
| 2c-0 ceiling | **done 2026-12-26** — null result; 2c-B stops | G1–G5 on 2c-dev; G5 fails |
| 2c-B ex-ante risk | **stopped** by the pre-registered 2c-0 decision | — |
| 2c-C display | optional, after 2c-A passes | — |

## 1. What 2c-A ships

The shipped point forecast is unchanged: baseline 2 (C0) stays
`gfs + bias_30d_hour`. 2c-A adds an optional interval around the **daily mean**
of that point forecast, per station, lead and local day (`Europe/Lisbon`):

- `y` = daily mean of observed hourly temperatures on the valid date (≥ 6 valid
  hours, see §2);
- `ŷ` = daily mean of the 24 C0 hourly values for the same date and lead
  (≥ 18 valid hours);
- `e = y − ŷ`, `s = |e|`;
- at issue day `t`, take the 30 most recent verified local days (≤ `t − 3`)
  and pool their scores over the 19 stations (`n ≤ 570`); `q` is the
  `⌈(n+1)(1−α)⌉`-th smallest score; interval `[ŷ − q, ŷ + q]`; α = 0.2 primary
  and 0.1 secondary;
- if `n < 300`, no interval is published for that lead on that issue.

No station scaling, no recursion, no change to `temp`, `bias`, `gfs` or `v`.
The implementation is a pure function of verified history
(`ml/phase2c_intervals.py`): stored `fc/history/<day>.json` rows plus GHCNh
observations already downloaded by `predict.py`. No new API calls and no new
data source.

### Published contract (additive; `v` stays 1)

`fc/latest.json` gains an optional top-level `intervals`:

```json
{"station_id": "POI0000LPBJ", "lead": 1, "date": "2026-12-27",
 "mean": 8.8, "lo80": 7.36, "hi80": 10.24, "lo90": 6.96, "hi90": 10.64}
```

`fc/scores.json` gains an optional `intervals` keyed by `lead1` / `lead2`:

```
{n, days, cov, width, is, cov90, width90, is90, cov_day_q10, cov_day_q90,
 oi, cr, longest_run, longest_run_null95, start, end, by_station}
```

The required keys of §2c.8 are present; `cov90`/`width90`/`is90` are the
secondary α = 0.1 interval on the same rows, `by_station` is a map
`station_id → {n, cov, width}`. The worker (`/fc/latest`, `/fc/scores`) proxies
the whole JSON object, so **no worker change is needed**; the landing ignores
unknown keys (display is 2c-C).

## 2. Data findings and logged deviations

Two facts found while wiring 2c-A, both recorded in the protocol deviation log
(§2c.14) before any confirm data existed:

1. **GHCNh reporting frequency.** In the confirm window GHCNh 2026 has hourly
   reports (≈ 24 h/day) only for 5 of the 19 stations (Beja, Faro, Montijo,
   Monte Real, Porto Pedras Rubras); the other 14 report every three hours
   (≈ 8 h/day) and Cascais/Ovar 11–15 h/day. With the protocol's ≥ 18 valid
   hours for the observed daily mean only 5 stations qualify and the 30-day
   pooled `n` is 151 < 300 — no interval could ever be published. **Amendment:**
   the observed daily mean requires ≥ 6 valid hours (75 % of the 8 three-hourly
   reports); the forecast side stays ≥ 18 of 24. The 30-day pooled `n` becomes
   424 in the recent window (all 19 stations), comfortably above 300.
2. **Erratum on the §2c.2 exploratory table.** The exploratory numbers
   (static width 4.17 °C, rolling 4.08 °C, 80.0 % coverage, etc.) reproduce
   exactly on **hourly station-hours** (lead 1, α = 0.2: q = 2.083 °C, width
   4.17 °C, n = 53,481), not on the daily-mean target defined in §2c.4. The
   confirm target remains the daily mean (the quantity the landing shows, with
   independent units); the exploratory table is kept as exploratory context and
   is not used as the static reference.

## 3. Frozen 2c-dev reference (`ml/artifacts_2c/static_q.json`)

Computed on 2c-dev (2026-07-01 → 2026-12-21, 19 stations, daily mean, ≥ 6 obs
hours, ≥ 18 forecast hours) from `data/raw/openmeteo` + `data/raw/ghcnh`:

| Lead | n | α = 0.2 q80 | width | in-sample coverage | α = 0.1 q90 | width | coverage |
|---|---|---|---|---|---|---|---|
| 1 | 2,973 | 1.4667 °C | 2.93 °C | 80.05 % | 1.9366 °C | 3.87 °C | 90.04 % |
| 2 | 2,973 | 1.6186 °C | 3.24 °C | 80.05 % | 2.0653 °C | 4.13 °C | 90.04 % |

Rolling 30-day on 2c-dev (the primary rule, seeded only from 2c-dev days):
lead 1 coverage 80.34 %, width 2.91 °C, IS 4.18, mean half-width `q_ref` =
1.454 °C; lead 2 coverage 81.13 %, width 3.24 °C, IS 4.54, `q_ref` = 1.618 °C.
The static q values are the A2 width reference and the revert fallback; the
rolling `q_ref` values are the 2c-B working units (they replace the exploratory
≈ 2.0–2.1 °C figures, which were hourly).

## 4. Live scoring (`fc/scores.json`)

`verify.py` reads the published `intervals` from the stored history files and
scores them on the same 30-day window as the point metrics (`cutoff = today − 3`,
`window = 30 days`), on local dates. Definitions (protocol §2c.14):

- `cov` = share of station-days with `lo80 ≤ y ≤ hi80`; `width` = mean
  `hi80 − lo80`; `is` = mean interval score at α = 0.2
  (`width + 10·(lo−y)⁺ + 10·(y−hi)⁺`);
- `cov_day_q10` / `cov_day_q90` = 10th / 90th percentile of daily coverage;
- `oi` = `Var_day(cov_day) / (p(1−p)/N)` with `p = 0.8` and `N` = mean scored
  stations per day;
- `cr` = `Var_day(cov_day)` divided by the mean variance under 1,000
  within-station day shuffles (seed 42);
- `longest_run` = longest run of consecutive days with daily coverage below
  the nominal 0.8; `longest_run_null95` is the 95th percentile of the same
  statistic over 1,000 day-order shuffles;
- `by_station` reports `n`, `cov`, `width` per station (A3 diagnostic).

Local smoke test (reconstructed 2026-11-10 → 2026-12-26 history from the raw
archive, 19 stations, `FC_LOCAL_DIR`): issue 2026-12-26 produced 19 intervals
(local live cache had only lead 1), `n = 424` per lead, q80 = 1.44 / 1.54 °C;
`verify.py` scored the rolling window and wrote the `intervals` block without
errors. In production both leads are fetched fresh, so 38 interval rows are
expected per issue.

**Tripwire and revert.** Two consecutive 30-day blocks with coverage outside
`[0.72, 0.88]` (α = 0.2) trigger a report and review; if they occur after
shipping, the rule reverts to the frozen 2c-dev static q and the revert is
logged. The tripwire is read from `scores.json.intervals` (30-day window).

## 5. Confirm window and gates

- Confirm valid dates: 2026-12-26 → 2027-03-25, cutoff 2027-03-28, 19 stations,
  α = 0.2 primary. If the code is not serving at issue 2026-12-26, the window
  starts at the first issue whose stored history carries `intervals` and ends
  the same number of days later; at most 7 days may be lost before the protocol
  must be re-frozen (§2c.5, logged in §2c.14).
- **A1** coverage ∈ `[0.76, 0.84]` (α = 0.2) and `[0.86, 0.94]` (α = 0.1);
  **A2** mean width ≤ 1.05 × the frozen 2c-dev static q (≤ 1.540 °C lead 1,
  ≤ 1.700 °C lead 2, i.e. widths ≤ 3.08 / 3.40 °C); **A3** no station with
  ≥ 30 scored days below 0.65 coverage; **A4** IS reported against static,
  rolling (primary), ACI γ = 0.02 and PID η = 0.02 / η_I = 0.002 comparators,
  no gate.
- The 90-day read writes `docs/model/forecast-phase2c-live.md` and applies
  A1–A4; a 2b promotion mid-window restarts calibration under model key `C2@D`
  with a 30-day warm-up (§2c.9).

## 6. 2c-0 ceiling — null result (done 2026-12-26)

`ml/phase2c_ceiling.py` → `ml/artifacts_2c/ceiling.json` (offline on 2c-dev,
19 stations, daily mean, ≥ 6 observed hours, ≥ 18 forecast hours; verified
history seeded from 2026-04-01 for the 30-day warm-up; `q_ref` = 1.4535 /
1.6181 °C, lead 1 / lead 2; 7-day moving-block bootstrap, 4000 resamples,
seed 42). Implementation definitions logged in protocol §2c.14: B2 daily
features aggregated from `dataset_2a.parquet` `dev2`; LightGBM quantile
α = 0.8 targets `s / q_ref` with early stopping on one internal training
station; ridge on `log(s/q_ref + 0.05)` gets a single scalar 0.8-quantile
calibration factor fitted on the training stations only; `q̂` clipped to
`[0, 3] q_ref`.

**Oracle ceilings** (IS gain vs rolling-30d on identical rows):

| Lead | Rolling IS | Per-station-day oracle `q* = s` | Day-factor oracle `q*` = day mean `s` |
|---|---|---|---|
| 1 | 4.269 | 1.816 (**+57.47 %**) | 4.489 (−5.14 %) |
| 2 | 4.633 | 1.995 (**+56.94 %**) | 4.854 (−4.78 %) |

Knowing the day's shared error level is *worse* than rolling-30d; only perfect
per-station-day foresight gives a large gain, which is unreachable ex ante.

**B1–B3 cumulative LOSO** (19 folds, per lead; best model per block set chosen
by IS with ridge preferred if within 1 % of LightGBM):

| Block set | Chosen model | Pinball gain L1 / L2 | IS gain L1 / L2 | G1 | G2 | G3 | G4 | G5 |
|---|---|---|---|---|---|---|---|---|
| B1 (6) | ridge | +3.03 % / +2.93 % | +1.74 % / +1.67 % | ✓ | ✓ | ✗ | ✓ | ✗ |
| B1+B2 (15) | lgbm | +5.94 % / +5.60 % | +3.41 % / +3.19 % | ✓ | ✓ | ✓ | ✓ | ✗ |
| B1+B2+B3 (17) | lgbm | +5.94 % / +5.45 % | +3.41 % / +3.10 % | ✓ | ✓ | ✓ | ✓ | ✗ |

- G1: paired daily pinball difference CI excludes 0 for both leads (e.g.
  B1+B2: `[−0.0255, −0.0086]` L1, `[−0.0215, −0.0080]` L2).
- G4: 19/19 folds keep the pinball improvement > 0 when any one station is
  dropped from the evaluation.
- **G5 fails:** no regression on easy days (IS gain +3.32 % / +3.33 %), but
  flag lift is **1.15× / 1.16×** vs the required ≥ 1.5× (τ = 90th percentile
  of `q̂`, 1.205 / 1.141 in `q_ref` units). Coverage by predicted-risk decile
  is flat (0.74–0.84 across all deciles), so `q̂` carries no usable conditional
  width signal. MDE at 80 % power, α = 0.05: **2.71 % / 2.07 %** of baseline IS.

**Decision (pre-registered §2c.6):** no block set clears G1–G5, so **2c-B
stops**, `ml/artifacts_2c/scorecaster.json` and `ml/phase2c_risk.py` are not
created, no live risk issues are published, and **only 2c-A ships**. Revisiting
ex-ante risk needs a new protocol (e.g. 2d with ensemble spread, B4, which was
already excluded from 2c).

## 7. Next steps

1. **2c-A confirm read** after 2027-03-30 (A1–A4, `docs/model/forecast-phase2c-live.md`), alongside the 2b live readout L1–L4 on 2027-03-28. Evaluate only valid dates in the confirm window 2026-12-28 → 2027-03-27; seeded warm-up days are monitoring only.
2. **2c-C** (optional): display the 80 % interval in the landing Forecast section, after A1–A3 pass.
3. **2d** (separate terms/cost decision): ensemble spread (GEFS / ECMWF ENS) is the only input with a physical reason to predict error before it happens; deferred from 2c (B4).

### Calibration-history seed (2026-12-27)

`predict.py` began publishing `fc/history` on 2026-12-25, so the 30 verified
H2 2026 days required by §2c.4 were absent and `calibration_from_store`
returned `n < 300` (zero intervals on 12-25/12-26/12-27). `ml/seed_2c_history.py`
replays the exact shipping path `predict.station_forecast` over archived
Open-Meteo previous-runs and GHCNh observations and uploads 29 immutable
`history/<day>.json` files (2026-11-21 → 2026-12-19, 38 interval rows each,
`upsert=false`). Parity against the published `2026-12-25.json` is exact
(912 rows, max |temp diff| = 0.0000 °C). Existing files are untouched; the
first live issue carrying `intervals` is 2026-12-28, so the confirm window is
2026-12-28 → 2027-03-27, cutoff 2027-03-30 (2-day shift under §2c.5).

## 8. Reproduction

```bash
cd ml
uv run python phase2c_intervals.py freeze-static   # rewrite artifacts_2c/static_q.json
uv run python phase2c_ceiling.py                   # artifacts_2c/ceiling.json
uv run python -m pytest test_phase2c.py test_phase2c_ceiling.py -q
uv run python seed_2c_history.py --check-parity     # dry run; add --publish with SUPABASE_* env
uv run python predict.py                           # adds intervals to latest/history
uv run python verify.py                            # scores intervals into scores.json
uv run python phase2c_live.py --store --write-report # confirm-window A1-A4 + tripwire + 2b status
uv run python cutover_c4.py                        # dormant C4 cutover plan (needs --execute)
```

Static reference: `ml/artifacts_2c/static_q.json`. Ceiling:
`ml/artifacts_2c/ceiling.json`. Code: `ml/phase2c_intervals.py` (rule,
scoring, static freeze), `ml/phase2c_ceiling.py` (oracle ceilings, B1–B3 LOSO,
power), `ml/seed_2c_history.py` (deterministic §2c.4 history seed),
`ml/phase2c_live.py` (confirm-window A1–A4, tripwire, 2b status, report),
`ml/cutover_c4.py` (dormant C4 promotion cutover and revert check),
`ml/predict.py` (attach intervals), `ml/verify.py` (score intervals),
`ml/test_phase2c.py`, `ml/test_phase2c_ceiling.py`, `ml/test_phase2c_live.py`.
