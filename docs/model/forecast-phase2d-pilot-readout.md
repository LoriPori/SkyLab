# Phase 2d — GEFS pilot readout (development only)

**Date:** 2026-12-29 · **Status:** development only — not confirmatory, not frozen
**Protocol:** `docs/model/forecast-phase2d-protocol.md` (§2d.2 Option C pilot)
**Data:** NOAA GEFS `pgrb2ap5` 0.5°, 00Z cycle, 31 members (`gec00` + `gep01…gep30`),
8 steps (f030…f048 lead 1, f054…f072 lead 2), TMAX/TMIN 6-h windows fetched by
HTTP Range. 45 issue days (2026-11-06 → 2026-12-20), 11,160 requests, 5.34 GB.
**Artifacts:** `ml/artifacts_2d/spread.json`, `spread_scores.parquet`, plots P1/P2/P5/P6
(published to `gfs/ml/artifacts_2d/`, run artifact `phase2d-pilot`).

## 1. Headline

| Metric | Value |
|---|---|
| Scored rows (station × lead × valid date) | 1,188 |
| Valid dates with ≥1 row | 42 of 45 (2026-11-07 → 2026-12-21) |
| `corr(spread_sd, s)` Pearson | **−0.1459** |
| `corr(spread_sd, s)` Spearman | −0.1360 |
| Lead 1 / lead 2 Pearson | −0.1850 / −0.1587 |
| Mean `s` / mean `spread_sd` | 1.029 °C / 0.410 °C |

**Answer to P1 ("Does spread predict error magnitude at all?"): no — in this
pilot the relationship is slightly inverted.** Higher GEFS spread goes with
slightly *smaller* C0 daily-mean errors, not larger.

Coverage of the frozen 2c-A 80 % half-width by spread quintile (low → high):

| Spread quintile | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Coverage | 0.651 | 0.700 | 0.828 | 0.819 | 0.857 |
| n | 238 | 237 | 238 | 237 | 238 |

Misses concentrate in the **low-spread** quintile (coverage 65 % vs 86 % in the
top quintile) — the opposite of what a spread-scaling correction assumes.

## 2. Robustness checks (all run 2026-12-29 on the published `spread_scores.parquet`)

| Cut | n | Pearson r | Spearman ρ |
|---|---|---|---|
| All rows | 1,188 | −0.1459 | −0.1360 |
| Trim `s ≤ 3 °C` | 1,158 | −0.1256 | −0.1227 |
| Trim `s ≤ 2 °C` | 1,051 | −0.0540 | −0.0599 |
| Winsorise `s` at p99 (3.67 °C) | 1,188 | −0.1434 | — |
| Full-station days (≥15 stations, 27 days) | 970 | −0.0612 | −0.0398 |
| Sparse days (7–9 stations, 15 days) | 218 | −0.0150 | −0.0350 |
| Within-date (demeaned by date) | 1,188 | +0.036 | — |
| Within-station (demeaned by station) | 1,188 | −0.167 | — |
| Daily means, lead 1 (42 days) | 42 | −0.574 | — |
| Daily means, lead 2 (41 days) | 41 | −0.471 | — |
| Target `|y − ens_mean|` instead of `|y − C0|` | 1,188 | **+0.0506** | — |
| `spread_sd` vs `|ens_mean − C0|` | 1,188 | +0.0034 | — |
| Date-shift scan (spread at D−2…D+2 vs `s` at D) | — | max at lag 0 (+0.051 for `|y−ens_mean|`) | — |

Other spread definitions behave the same: `spread_iqr` −0.137, `spread_p90_p10`
−0.149, `spread_minmax` −0.141. The date-shift scan shows the alignment
(issue `t = D − 1`, 00Z, lead 1 → valid date `D`) is correct; there is no
one-day slip.

Observation-coverage subsets (recomputed from raw GHCNh, 2026-12-29): requiring
`n_obs ≥ 8` → r = −0.142; `≥ 10` → −0.133; `≥ 12` → −0.154; readings in both
halves of the day → −0.154. The sign does not depend on thin observation days.

## 3. Caveats

1. **Observation sparsity.** The 2026 GHCNh archive is thin for Nov–Dec: 15 of
   42 scored dates have only 7–9 stations with ≥6 valid hours (mean `s` 1.49 °C,
   mean `spread_sd` 0.26 °C) versus 27 full-station dates (mean `s` 0.93 °C,
   mean `spread_sd` 0.44 °C). That between-day contrast drives part of the
   overall −0.15, but on the clean full-station subset r is still −0.06.
   `n_obs` distribution across 1,188 rows: 6 → 38, 7 → 14, 8 → 30, 9 → 55,
   10 → 54, 11 → 84, 12 → 66, 13 → 68, 14 → 153, 15 → 141, 16 → 60, 17 → 20,
   18 → 4, 20 → 14, 21 → 4, 22 → 8, 23 → 52, 24 → 323.
2. **Spread proxy ≠ protocol §2d.3 definition.** The backfill fetches only
   TMAX/TMIN (0.47 MB per member/step instead of 14.85 MB for the full GRIB2
   file), so each member's "daily mean" is the mean of four 6-h
   `(TMAX + TMIN) / 2` windows, not the hourly 2 m daily mean with ≥18 valid
   hours. The two quantities differ: mean `|ens_mean − C0|` = 1.135 °C, while
   mean spread is 0.41 °C against mean `|y − C0|` = 1.03 °C (GEFS is strongly
   underdispersive on this metric). Part of the weak/negative signal may be
   proxy mismatch rather than a property of ensemble spread itself.
   *Bias check (2026-12-30):* `ens_mean` is offset per station by −2.15 …
   +3.49 °C (nearest 0.5° cell vs station elevation), which inflates
   `|y − ens_mean|` (1.39 °C). After removing the per-station offset,
   `|y − ens_corr|` = 0.957 °C (≈ `|y − C0|` = 1.029 °C) and
   `corr(spread_sd, |y − ens_corr|)` = **−0.19** (within-station −0.20) — the
   negative sign survives bias correction, so it is not a proxy-bias artifact.
3. **Small sample.** 45 days, 42 dates, 1,188 rows; a single season (late
   autumn / early winter).

## 4. Interpretation and options

With B4 spread features showing no positive relationship to the C0 daily-mean
error, the §2d.5 offline gates (D1–D5) are unlikely to clear on this data:
a spread-scaling oracle would have ≈ zero (or negative) gain, and the quantile
models would have to learn to ignore or invert the feature.

- **Option 1 — stop 2d here (recommended).** Write up the null per §2d.5
  ("If no block set clears D1–D5, the null is written up and 2d stops"), keep
  2c-A as the shipped interval. Cost: nothing further; no 20.6 GB backfill.
- **Option 2 — full 174-day GEFS backfill (2026-07-01 → 2026-12-21, 20.6 GB,
  ~30 min runner time).** Gives the full 2d-dev window and summer/autumn
  regimes; still uses the TMAX/TMIN proxy. Not recommended unless the null is
  to be documented on the full dev window: the pilot's r is ≈ 0 on the clean
  subset and only +0.05 even against the raw ensemble mean, so a sign flip is
  unlikely.
- **Option 3 — pivot to the protocol's original source (Option A,
  prospective).** Open-Meteo ECMWF ENS (`ecmwf_ifs025_ensemble`, 50 members,
  hourly `temperature_2m`) gives proper member daily means (≥18 valid hours)
  exactly as §2d.3 defines, but only ~3 days of history: start daily snapshots
  now, freeze after 90 days, score prospectively.

**Recommendation:** Option 1 now, with Option 3 as the only path worth funding
if 2d is to be pursued with the protocol's actual spread definition. Do not
spend the full GEFS backfill on the TMAX/TMIN proxy.

**Decision (2026-12-30): Option 2 — full 174-day GEFS backfill (protocol
Option B).** 2d-dev = 2026-07-01 → 2026-12-21 (174 issue days, 43,152 Range
requests, 20.64 GB, ~25–30 min), run via `phase2d-backfill.yml` `mode=full`.
The bias check in §3.2 is why the full run is still a fair test of the null:
the negative sign is not a proxy-bias artifact.

**Outcome (2026-12-30):** the full 2d-dev run completed — the pilot's −0.15 did
not hold: `corr(spread_sd, s) = +0.0476` over 5,927 rows / 171 dates, and no
block set passes D1–D5 (B4 fails D1/D3/D5; B1+B2+B3+B4 fails D5). 2d stops,
null recorded. Full readout: `docs/model/forecast-phase2d-readout.md`.
