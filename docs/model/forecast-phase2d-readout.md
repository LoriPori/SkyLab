# Phase 2d — 2d-dev readout (full GEFS backfill, development only)

**Date:** 2026-12-30 · **Status:** **COMPLETE — null** (development only, not
confirmatory, not frozen; Phase 2d closed 2026-12-30)
**Protocol:** `docs/model/forecast-phase2d-protocol.md` (§2d.4 models, §2d.5 gates; Option B)
**Data:** NOAA GEFS `pgrb2ap5` 0.5°, 00Z cycle, 31 members (`gec00` + `gep01…gep30`),
8 steps (f030…f048 lead 1, f054…f072 lead 2), TMAX/TMIN 6-h windows via HTTP Range.
174 issue days (2026-06-30 → 2026-12-20), 43,152 requests, 20.64 GB.
**Artifacts:** `ml/artifacts_2d/gates.json`, `spread.json`, `spread_scores.parquet`,
plots P1–P6 (`ml/artifacts_2d/plots/`; published to `gfs/ml/artifacts_2d/`, run
artifact `phase2d-full`).
**Follow-up:** `docs/model/forecast-phase2e-protocol.md` — separate pre-registered
protocol for the risk-flag question (display-only flag on the unchanged 2c-A
interval, corrected miss definition vs fixed `q80`). 2d's gates and verdict are
not reopened or re-scored.

## 1. Headline

| Metric | Value |
|---|---|
| Scored rows (station × lead × valid date) | 5,927 |
| Valid dates | 171 of 174 (2026-07-01 → 2026-12-21) |
| Stations | 19 (median 19 per date) |
| `corr(spread_sd, s)` Pearson | **+0.0476** |
| `corr(spread_sd, s)` Spearman | +0.0094 |
| Lead 1 / lead 2 Pearson | −0.0214 / +0.0713 |
| Mean `s` / mean `spread_sd` | 0.954 °C / 0.479 °C |
| Coverage by spread quintile (low → high) | 0.783 / 0.793 / 0.796 / 0.838 / 0.788 |

**Answer to P1 ("Does spread predict error magnitude at all?"): no.** On the full
2d-dev window the relationship is ≈ zero (r = +0.05, ρ = +0.01); the negative
−0.15 seen in the 45-day pilot (`forecast-phase2d-pilot-readout.md`) did not hold
and was small-sample / seasonal noise. Coverage is flat across spread quintiles
(no monotone signal), and the ensemble is strongly underdispersive (mean spread
0.48 °C vs mean error 0.95 °C).

## 2. Oracle ceilings (§2d.4)

| Oracle | Lead 1 | Lead 2 |
|---|---|---|
| Perfect spread (`q* = s`) IS gain | +57.47 % | +56.92 % |
| Perfect spread pinball improvement | +100 % | +100 % |
| Spread-scaling (`q* = a · spread_sd`, a = 4.55 / 3.53) IS gain | **−21.37 %** | **−14.94 %** |
| Spread-scaling pinball improvement | −37.19 % | −26.25 % |
| Spread-scaling coverage | 0.8005 | 0.8003 |

The perfect-spread oracle confirms the metric can be improved a lot if error were
known. The spread-scaling oracle — the best single linear scale on `spread_sd`
that still hits 80 % coverage — is **worse than rolling-30d** on both leads. A
useful spread signal would have to beat this ceiling; there is none.

## 3. Pre-registered gates D1–D5 (19-station LOSO, per lead)

Model choice rule (§2d.4): ridge if its IS is within 1 % of LightGBM's IS,
otherwise LightGBM. Gate definitions mirror G1–G5 (§2c.8); D5 requires easy-day
IS gain ≥ −1 % **and** flag lift ≥ 1.5× (τ = 90th percentile of `q̂`).

| Block set | Lead | Model | Pinball gain | IS gain | Pinball diff 95 % CI | Flag lift | Easy-day IS gain | D1 | D2 | D3 | D4 | D5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **B4** | 1 | ridge | +0.47 % | +0.27 % | [−0.0034, +0.0029] | 0.38× | +0.97 % | ✗ | ✓ | ✗ | ✓ (19/19) | ✗ |
| **B4** | 2 | ridge | +1.51 % | +0.86 % | [−0.0087, +0.0034] | 1.02× | +0.39 % | ✗ | ✓ | ✗ | ✓ (19/19) | ✗ |
| **B1+B2+B3+B4** | 1 | lgbm | +5.90 % | +3.39 % | [−0.0254, −0.0090] | 1.09× | +3.21 % | ✓ | ✓ | ✓ | ✓ (19/19) | ✗ |
| **B1+B2+B3+B4** | 2 | lgbm | +5.66 % | +3.22 % | [−0.0242, −0.0059] | 0.85× | +2.50 % | ✓ | ✓ | ✓ | ✓ (19/19) | ✗ |

Other model on the same rows: B4 LightGBM −0.21 % / +1.80 % pinball (lead 1
G4 3/19 folds, fails); B1+B2+B3+B4 ridge +3.33 % / +2.85 % pinball, IS +1.91 % /
+1.62 % (D3 fails). MDE at 80 % power (B1+B2+B3+B4 lgbm): **2.67 % / 2.76 %** IS.

No block set passes D1–D5 on both leads: **B4 alone fails D1, D3 and D5** (no
detectable gain, lift 0.38×/1.02× — spread flags nothing); **B1+B2+B3+B4 passes
D1–D4 but fails D5** (flag lift 1.09×/0.85× vs ≥ 1.5×), exactly as B1+B2+B3 did
in 2c-0 (G5 failure).

## 4. Does B4 add anything to B1+B2+B3? (same rows, 5,927)

| Block set (lgbm, same 5,927 rows) | Lead 1 pinball / IS / lift | Lead 2 pinball / IS / lift |
|---|---|---|
| B1+B2+B3 | +5.94 % / +3.41 % / 1.145× | +5.67 % / +3.23 % / 0.948× |
| B1+B2+B3+B4 | +5.90 % / +3.39 % / 1.087× | +5.66 % / +3.22 % / 0.846× |
| Δ (adding B4) | **−0.04 pp / −0.02 pp / −0.06×** | **−0.01 pp / −0.01 pp / −0.10×** |

Adding ensemble spread changes the 2c-0 result by hundredths of a percentage
point — i.e. **B4 contributes nothing**; the +5.9 % / +3.4 % comes entirely from
B1–B3. Per-station B1+B2+B3+B4 pinball gain is positive on 16/19 stations
(lead 1, median +5.3 %) and 15/19 (lead 2, median +5.7 %); B4 alone is positive
on 10/19 and 12/19 with medians ≈ 0.

## 5. Decision

Per §2d.5: *"If no block set clears D1–D5, the null is written up and 2d stops."*

- **2d stops. The null is recorded.** No live 2d-A window is opened; no 2d risk
  product or width adaptation ships.
- **2c-A remains the shipped interval** (unchanged; `v: 1` point forecast untouched).
- 2c-B stays stopped (G5 failure, 2026-12-27). The B4 block was the last
  pre-registered conditional-width candidate; all four blocks (B1, B2, B3, B4)
  now have a documented null on 2c-dev/2d-dev.
- The study had the power to detect the D3 threshold (MDE 2.7 % IS vs 2 %
  threshold) — the null is not a power failure for B1+B2+B3+B4; B4 alone is
  null even at a ~1 % level.

## 6. Caveats

1. **Spread proxy ≠ §2d.3 hourly daily mean.** The backfill fetches only
   TMAX/TMIN 6-h windows (0.47 MB per member/step), so each member's daily mean
   is the mean of four 6-h `(TMAX+TMIN)/2` values on the nearest 0.5° grid cell,
   not an hourly 2 m daily mean. Per-station `ens_mean` offsets vs obs range
   −2.15 … +3.49 °C (elevation / grid-cell mismatch); after removing the
   per-station offset the pilot rows still gave a null
   (`corr(spread_sd, |y − ens_corr|) = −0.19`), so the proxy is not the reason
   for the null. Spread itself is scale-invariant to a constant offset.
2. **Underdispersion.** Mean spread 0.48 °C vs mean error 0.95 °C — GEFS
   members are much closer to each other than to the observations, which caps
   what spread can say about C0 error.
3. **Single year, single cycle.** 00Z only, 171 dates (Jul–Dec 2026), 19
   stations; no 12Z cycle, no multi-year regime check.
4. **The +3.4 % IS gain from B1–B3** is real on dev but already failed its live
   gate (2c-B G5, 2026-12-27) and does not ship; the 2c-A interval stays.

## 7. Plots (`ml/artifacts_2d/plots/`)

| ID | File | What it shows |
|---|---|---|
| P1 | `P1_spread_vs_error.svg` | binned spread vs \|error\| — flat, no slope |
| P2 | `P2_coverage_by_spread.svg` | coverage by spread quintile — flat 0.78–0.84 |
| P3 | `P3_oracles_vs_blocks.svg` | oracle ceilings vs block IS gains — perfect +57 %, scaling negative |
| P4 | `P4_loso_per_station.svg` | per-station LOSO pinball improvement (B1+B2+B3+B4) |
| P5 | `P5_bootstrap_ci.svg` | block-bootstrap paired daily pinball difference (B1+B2+B3+B4, lead 1) |
| P6 | `P6_spread_error_timeseries.svg` | daily spread vs error time series |

## 8. Reproduction

```powershell
# backfill (GitHub Actions, mode=full): 174 days, 43,152 Range requests, 20.64 GB
#   Actions -> Forecast — Phase 2d GEFS spread backfill -> Run workflow (mode=full, threads=16, publish=true)
# gates locally (from ml/, ~12 s):
.venv\Scripts\python.exe phase2d_gates.py --spread data/2d/spread_scores.parquet
#   -> ml/artifacts_2d/gates.json + P3/P4/P5
```

## 9. Close-out note (2026-12-30) — bugs fixed after closure, verdict unchanged

While explaining the null, two algorithm bugs were found and fixed in code.
**No 2d gate value or artifact conclusion changes**; 2d stays COMPLETE — null.

1. **D5's flag lift used the wrong miss definition.** `phase2c_ceiling.flag_lift`
   (now marked `LEGACY`, kept to reproduce the 2c-0/2d artifacts) measured a
   miss as `s > q̂ · q_ref` — the model's own adaptive width. For a calibrated
   conditional 0.8-quantile `P(s > q̂) = 0.20` in every decile, so the lift is
   ≈ 1.0 by construction; it can only reach 1.5× by under-covering the flagged
   days. The corrected metric `flag_lift_vs(s, q_miss, q_hat, tau)` measures a
   miss against the **shipped fixed 2c-A half-width** (`q80` = 1.4667 / 1.6186 °C).
   Post-hoc diagnostic on the 2d rows (contaminated, **not** a re-score of D5):
   the B1+B2+B3+B4 `q̂` flags miss the fixed `q80` at 2.02× / 1.57× (lead 1 /
   lead 2) versus 1.09× / 0.85× on the legacy definition; the B1+B2+B3 `q̂`
   flags at 2.03× / 1.69×. D5 as registered still failed and is not re-scored.
2. **D2 / G2 ("same sign on both leads") was computed within one lead.** The
   original code set the gate from `pinball gain > 0` and `IS gain > 0` on the
   same lead. It now compares lead 1 vs lead 2 per model
   (`phase2d_gates.run_gates`, `phase2c_ceiling.run_ceiling`). All published 2d
   models had the same sign on both leads, so `gates.json` regenerated
   identically.

The flag question continues in `docs/model/forecast-phase2e-protocol.md`: a
display-only flag (`q̂ ≥ τ`) beside the **unchanged** 2c-A interval, gates
F1–F4 (fixed-interval lift + CI, error ratio, flagged share, station
stability), confirm window 2027-01-16 → 2027-04-15, cutoff 2027-04-18, up to
two pre-registered 90-day extensions.
