# SkyLab Forecast — Phase 2d protocol (ensemble spread, B4)

**Status:** **COMPLETE — null (closed 2026-12-30).** Option B (full 174-day NOAA
GEFS S3 backfill, 2d-dev 2026-07-01 → 2026-12-21) ran; gates D1–D5 were
evaluated and **no block set passed** (B4 alone fails D1/D3/D5; B1+B2+B3+B4
fails D5). Per §2d.5 the null is written up in
`docs/model/forecast-phase2d-readout.md` and **2d stops** — no live 2d-A
window, no risk product; 2c-A remains the shipped interval. The ex-ante risk
question moved to a separate protocol, `docs/model/forecast-phase2e-protocol.md`
(pre-registered 2026-12-30, frozen, no confirm data): a display-only flag on
the unchanged 2c-A interval with the corrected miss definition (§2e.2). 2d's
gates and verdict are not reopened or re-scored.

**Parent:** `docs/model/forecast-phase2b-protocol.md`, Part II (§2c.6, §2c.7,
§2c.10, §2c.13). Phase 2c explicitly excluded ensemble spread as block **B4**
and required a separate terms/cost decision before any 2d work. This document
is that pre-registered design.

---

## 2d.1 Scope and motivation

2c-0 (offline, 2c-dev) found no usable conditional width signal in verified
score memory (B1), forecast state (B2) or cross-station day factors (B3):
best block set B1+B2 LightGBM improved pinball +5.94 % / +5.60 % and IS
+3.41 % / +3.19 %, but **G5 failed** (flag lift 1.15× / 1.16× vs ≥ 1.5×;
decile coverage flat 0.74–0.84). That is consistent with the pre-registered
hypothesis: **ensemble spread is the only input with a physical reason to
predict error before it happens** (§2c.7, §2c.13).

2d tests B4 — ensemble spread — first **alone**, then **added to B1–B3**. It is
additive to 2c-A: the point forecast (`temp`) and contract version (`v: 1`)
never change; a passing 2d would add an optional width-adaptation or risk flag
in a later, separate shipping step. No 2c-A gate or threshold is altered.

## 2d.2 Data source and terms/cost decision (owner decision required)

Two viable sources, both already used elsewhere in SkyLab:

| Source | Members | Historical depth | Cost / terms | Engineering |
|---|---|---|---|---|
| **Open-Meteo Ensemble API** (`/v1/ensemble`, `ecmwf_ifs025_ensemble`) | 50 (control + 50 perturbed? API returns 50 member columns) | **~3 days of member history** (verified 2026-12-27: request for 2026-09-25 → 12-21 returns all-null members; range limited to 2026-09-25 → 2027-01-31) | Non-commercial, < 10,000 calls/day; 19 station calls per snapshot | Trivial: 19 HTTP GETs, ~0.6 MB/station |
| **NOAA GEFS S3 archive** (`noaa-gefs-pds.s3.amazonaws.com/gefs.YYYYMMDD/HH/atmos/pgrb2ap5/…`, already used by `PYTHON/gefs_tiles.py`) | 31 (`gec00` + `gep01…gep30`) | Multi-year | Public NOAA data; `eccodes` GRIB2 decoding (already in `PYTHON/requirements-gefs.txt`) | Heavy: 172 days × 2 cycles × 31 members × 32 steps to extract 2 m temperature at the 19 station coordinates |

**Decision (2026-12-30): Option B — full NOAA GEFS S3 backfill.** 2d-dev is
the full window 2026-07-01 → 2026-12-21 (174 issue days, 00Z, 31 members ×
8 steps, 43,152 Range requests ≈ 20.64 GB), run via
`.github/workflows/phase2d-backfill.yml` (`mode=full`, `threads=16`,
`publish=true`). The Option C pilot (45 days, 2026-11-06 → 2026-12-20, run
2026-12-29) was a pre-decision feasibility check only
(`docs/model/forecast-phase2d-pilot-readout.md`); the full window supersedes
it as 2d-dev.

Options considered (for the record):

- **Option A — prospective collection (recommended for a quick, honest start):**
  snapshot Open-Meteo ENS members daily from the first 2d issue; use only a
  short pilot (or no backtest) for design, freeze the config, and run the
  confirm window prospectively. Zero backfill cost; 90 days of live data needed.
- **Option B — NOAA GEFS S3 backfill:** reconstruct 2d-dev spread history from
  archived GEFS GRIB2 files, enabling the full offline LOSO study and power
  analysis before freezing. Higher engineering cost (~1–2 days of work and
  significant download volume), no new terms.
- **Option C — hybrid:** backfill a shorter 30–45 day GEFS pilot to check the
  spread–error relationship before committing to Option A or B.

No ensemble data may be substituted with deterministic GFS spread or invented
numbers. Every 2d plot must state its actual source and date range.

## 2d.3 Target, unit and windows

Identical to §2c.4 so 2c-A and 2d are directly comparable:

- **Unit:** station × lead × local day (`Europe/Lisbon`), 19 PT stations.
- `y`: daily mean of observed hourly temperatures (GHCNh, ≥ 6 valid hours —
  amendment §2c.14); `ŷ`: daily mean of 24 C0 hourly values (≥ 18 valid hours);
  `s = |y − ŷ|`.
- **B4 spread features** on the same local day and lead, computed from the
  ensemble member daily means (each member ≥ 18 valid hours):
  1. `spread_sd` — standard deviation across members (°C);
  2. `spread_iqr` — 75th − 25th percentile across members;
  3. `spread_p90_p10` — 90th − 10th percentile across members;
  4. `spread_minmax` — max − min across members;
  5. `ens_mean_minus_c0` — ensemble mean − `ŷ` (ensemble-vs-C0 displacement);
  6. `spread_change` — `spread_sd` at this valid date minus the previous
     issue's `spread_sd` for the same station and lead.
- **2d-dev:** development window fixed by the chosen source (Option B:
  2026-07-01 → 2026-12-21, matching 2c-dev; Option A/C: recorded at freeze).
  Development only; never confirmatory.
- **2d-A confirm (target, if frozen by 2027-01-10):** first live issue
  **2027-01-15**, valid dates **2027-01-16 → 2027-04-15** (90 days), cutoff
  **2027-04-18** — aligned with the original 2c-B slot. One 180-day extension
  to 2027-07-14 (cutoff 2027-07-17) if the safety gates pass but the flag lift
  is positive and below threshold.
- **Leakage rule:** at issue `t`, only ensemble forecasts issued at or before
  `t` and verified observations at local date `≤ t − 3` may enter features or
  calibration. No recursion; no station-specific scaling in the primary rule.

## 2d.4 Oracle ceilings and models

1. **Oracle ceilings** (IS gain vs rolling-30d, same rows, upper bounds):
   - *Perfect-spread oracle:* `q* = s`;
   - *Spread-scaling oracle:* `q* = a · spread_sd` with `a` fitted on 2d-dev
     (no future information), showing the maximum achievable gain from a
     single linear spread scale.
2. **Models per lead** (same capacity caps as §2c.7):
   - B4 alone and B1+B2+B3+B4 cumulative;
   - LightGBM quantile α = 0.8, `num_leaves ≤ 15`, `min_data_in_leaf 200`,
     lr 0.05, ≤ 400 rounds, early stop 50 on one internal training station,
     seed 42, target `s / q_ref` where `q_ref` is the 2c-dev rolling half-width;
   - ridge on `log(s / q_ref + 0.05)` with one scalar 0.8-quantile calibration
     factor fitted on training stations only; ship ridge if its IS is within
     1 % of the GBDT;
   - `q̂` clipped to `[0, 3] q_ref`; constant comparator = rolling-30d.
3. **Power:** 7-day moving-block bootstrap, 4000 resamples, seed 42, on paired
   daily differences of pinball loss and IS; 95 % CI; MDE at 80 % power,
   α = 0.05.

## 2d.5 Pre-registered gates

**Offline development gates D1–D5 (per lead, LOSO on 2d-dev; all five must
pass for a block set to advance):**

- **D1:** pinball loss of `q̂` < pinball loss of rolling-30d, with 95 %
  block-bootstrap CI of the paired daily difference excluding 0.
- **D2:** same sign on both leads.
- **D3:** IS point estimate ≥ 2 % better than rolling-30d.
- **D4:** LOSO stability ≥ 18/19 folds keep pinball improvement > 0.
- **D5:** no regression on easy days (bottom half of predicted risk: IS gain
  ≥ −1 %) **and** flag lift ≥ 1.5× (miss rate among flagged ≥ 1.5× miss rate
  among unflagged; τ = 90th percentile of `q̂` on 2d-dev).

**Live safety gates E1–E3 (90 days, per lead, after freeze):**

- **E1:** coverage ∈ `[0.76, 0.84]`;
- **E2:** mean width ≤ 1.02 × the 2c-A width on the same rows;
- **E3:** flag lift ≥ 1.3× (extension at 1.2× under the §2c.8 extension rule).

**Promotion/revert:** 2d only ships if D1–D5 and E1–E3 pass. Revert to 2c-A
if two consecutive 30-day blocks fall outside `[0.72, 0.88]` coverage or width
exceeds 1.02 × 2c-A. If no block set clears D1–D5, the null is written up and
2d stops (as 2c-B did).

## 2d.6 Required plots (`ml/artifacts_2d/plots/*.svg`)

Generated by `ml/phase2d_spread.py plots` as dependency-free SVG (viewable in
the browser and embeddable in reports/video):

| ID | Plot | Answers |
|---|---|---|
| P1 | Binned scatter: `spread_sd` vs `s = |y − ŷ|` with binned means and 95 % CI | Does spread predict error magnitude at all? |
| P2 | Coverage and IS by spread quintile (80 % nominal) | Is the spread signal monotone and usable? |
| P3 | Oracle ceilings vs B4 / B1–B3 / B1–B4 IS gain bars | How much of the ceiling does B4 recover? |
| P4 | LOSO per-station pinball improvement (19 stations × 2 leads) | Is the gain stable across stations (D4)? |
| P5 | 7-day block-bootstrap CI of paired daily IS difference | Is the gain significant (D1)? |
| P6 | Time series: daily mean `spread_sd` and `s` | Does spread track calm/stormy regimes visually? |

## 2d.7 Status

- **2026-12-27:** draft written. Data-source feasibility checked: Open-Meteo
  `ecmwf_ifs025_ensemble` returns 50 member columns for current + ~3 days only;
  historical member values for 2026-09-25 → 2026-12-21 are all null. Code
  `ml/phase2d_spread.py` implements snapshot fetch, daily spread features and
  P1/P2/P5/P6 SVG plotting; P3/P4 are added when 2d-dev data exists.
- **2026-12-29:** Option C pilot run (`phase2d-backfill.yml`, mode=pilot):
  45 issue days 2026-11-06 → 2026-12-20, 11,160 Range requests, 5.34 GB;
  1,188 scored rows over 42 dates. `corr(spread_sd, |y − C0|) = −0.1459`
  (lead 1 −0.185, lead 2 −0.159); coverage by spread quintile 0.651 / 0.700 /
  0.828 / 0.819 / 0.857 (low → high), i.e. misses concentrate in low-spread
  days. Robust to trimming, full-station subset (−0.06), within-date (+0.04)
  and stricter observation coverage (−0.13…−0.15); against the raw ensemble
  mean error r = +0.05. Full write-up:
  `docs/model/forecast-phase2d-pilot-readout.md`. Caveat: the backfill's
  member daily mean is a four-window TMAX/TMIN midrange proxy, not the §2d.3
  hourly daily mean (≥18 valid hours). No D1–D5 gate can pass on this signal;
  owner decision pending between stopping 2d (write up the null), the full
  174-day GEFS backfill, or pivoting to prospective ECMWF ENS (Option A).
- **2026-12-30:** owner decision — **Option B**, full 174-day GEFS backfill
  (2d-dev 2026-07-01 → 2026-12-21; 174 issue days, 43,152 Range requests,
  20.64 GB; ~25–30 min runner time). Pre-dispatch bias check on the pilot rows:
  the TMAX/TMIN proxy's `ens_mean` carries a large per-station offset vs obs
  (−2.15 … +3.49 °C, nearest 0.5° cell elevation), but removing it per station
  gives mean `|y − ens_corr|` = 0.957 °C vs `|y − C0|` = 1.029 °C and
  `corr(spread_sd, |y − ens_corr|) = −0.19` (within-station −0.20) — the
  negative sign is not a proxy-bias artifact, so the full run keeps the
  validated TMAX/TMIN extraction. After the backfill: LOSO gates D1–D5 on
  2d-dev for B4 alone and B1+B2+B3+B4 (`ml/phase2d_gates.py`), plus P3/P4.
- **2026-12-30 (later):** Option B full backfill completed — 174 days, 43,152
  Range requests, 20.64 GB, 5,927 scored rows over 171 dates.
  `corr(spread_sd, s) = +0.0476` (lead 1 −0.021, lead 2 +0.071); coverage by
  spread quintile 0.783 / 0.793 / 0.796 / 0.838 / 0.788. Oracles: perfect
  spread IS +57.5 / +56.9 %; spread-scaling oracle IS −21.4 / −14.9 % (worse
  than rolling-30d). Gates (`ml/phase2d_gates.py` → `ml/artifacts_2d/gates.json`,
  P3/P4/P5): **B4** (ridge) +0.47 / +1.51 % pinball, +0.27 / +0.86 % IS — D1,
  D3, D5 fail (flag lift 0.38× / 1.02×); **B1+B2+B3+B4** (lgbm) +5.90 / +5.66 %
  pinball, +3.39 / +3.22 % IS — D1–D4 pass, D5 fails (flag lift 1.09× / 0.85×
  vs ≥ 1.5×). Same-rows B1+B2+B3 (lgbm) = +5.94 / +5.67 % pinball, +3.41 /
  +3.23 % IS → adding B4 changes pinball by −0.04 / −0.01 pp: **B4 adds
  nothing**. MDE 2.67 / 2.76 % IS. **Decision: no block set passes D1–D5 → 2d
  stops, null written up in `docs/model/forecast-phase2d-readout.md`; 2c-A
  remains the shipped interval; no live 2d-A window is opened.**
- **2026-12-30 (close-out):** Phase 2d marked **COMPLETE — null**. Two algorithm
  bugs found while explaining the null were fixed in code after closure, with
  **no change to any 2d gate value** (§2e.2): (1) the legacy `flag_lift` used
  by D5 measured a miss against the model's own adaptive width `q̂ · q_ref`
  (≈ 1.0 by construction for a calibrated quantile); a corrected
  `flag_lift_vs` measures misses against the shipped fixed `q80` — kept for
  2e only, D5 is not re-scored; (2) D2/G2 ("same sign both leads") was computed
  within one lead and now compares lead 1 vs lead 2 per model (all published
  models had the same sign, so no gate value changed). The 2d artifacts
  (`ml/artifacts_2d/gates.json`) were regenerated after the D2 fix and are
  identical in value. Follow-up protocol for the flag question:
  `docs/model/forecast-phase2e-protocol.md`.
