# SkyLab Forecast — Phase 2c report (intervals and ex-ante risk)

Protocol: `docs/model/forecast-phase2b-protocol.md`, Part II (pre-registered
2026-12-25). This report is updated as each 2c step completes; 2c-A is done and
serving, 2c-0 is next.

| Step | Status | Gate |
|---|---|---|
| 2c-A intervals | **implemented 2026-12-26**, serving from the first shipped issue | A1–A3 on 90 days (cutoff 2027-03-28) |
| 2c-0 ceiling | pending (target freeze 2027-01-10) | G1–G5 on 2c-dev |
| 2c-B ex-ante risk | pending 2c-0 | G1–G5, B1–B4 |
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

## 6. Next steps

1. **2c-0 ceiling** (`ml/phase2c_ceiling.py` → `ml/artifacts_2c/ceiling.json`,
   target 2027-01-10) on 2c-dev: oracle ceilings, B1–B3 LOSO blocks, block
   bootstrap MDE; if G1–G5 clear, freeze `scorecaster.json` and implement
   `ml/phase2c_risk.py` (first live issue 2027-01-15); otherwise only 2c-A
   ships and the null is written up here.
2. **2c-A confirm read** after 2027-03-28.
3. **2c-C** (optional): display the 80 % interval and flag in the landing
   Forecast section, after A1–A3 pass.

## 7. Reproduction

```bash
cd ml
uv run python phase2c_intervals.py freeze-static   # rewrite artifacts_2c/static_q.json
uv run python -m pytest test_phase2c.py -q         # 12 tests
uv run python predict.py                           # adds intervals to latest/history
uv run python verify.py                            # scores intervals into scores.json
```

Static reference: `ml/artifacts_2c/static_q.json`. Code:
`ml/phase2c_intervals.py` (rule, scoring, static freeze), `ml/predict.py`
(attach intervals), `ml/verify.py` (score intervals), `ml/test_phase2c.py`.
