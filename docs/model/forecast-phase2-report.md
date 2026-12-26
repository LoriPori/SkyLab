# SkyLab Forecast — Phase 2 report

24 December 2026 · Baselines, LightGBM, single-shot test on July–December 2026.
Every number below was produced by the scripts in `ml/` on the dataset built in
Phase 1 (`ml/data/dataset.parquet`, 367,888 rows).

> **Subsequent work (25 December 2026).** Phase 2a froze **C4** — LightGBM on
> top of the shipping baseline (`gfs_temp + bias_30d_hour`), 41 features, 12
> train-role stations (7 `pt_live` + 5 islands; Lisboa Portela added later via
> IEM ASOS, D12) — at LOSO skill **+15.26 % / +15.14 %** vs baseline 2
> (`recipe_sha256 2122af6c…`). C4 is a Phase 2b challenger, not a v2: the
> shipping model is still baseline 2 and every number in this report is
> unchanged. Full results: `docs/model/forecast-phase2a-report.md`; post-2a hourly
> IPMA archive and weekly candidate refit: §13 there.

---

## 0. Verdict

**Gate: FAIL.** G1 passes for both leads; G2 fails for lead 1 by 0.011 °C
(0.9 %). **G3: flagged** (the no-bias model does not beat raw GFS on unseen
stations without history).

Per the pre-registered plan, **the simpler method ships**: the 30-day
same-hour correction (`bias_30d_hour`). LightGBM is not promoted to
production, although it clearly wins at the 7 stations it was trained on.

| Gate (pooled test rows, 53,481 per lead) | Lead 1 (24 h) | Lead 2 (48 h) |
|---|---|---|
| Raw GFS MAE | 1.655 °C | 1.728 °C |
| Baseline 2: 30-day same-hour MAE | **1.308 °C** | 1.393 °C |
| LightGBM M1 MAE | 1.319 °C | **1.366 °C** |
| G1: M1 ≤ 0.90 × raw | pass (20.3 % below) | pass (20.9 % below) |
| G2: M1 < baseline 2 | **fail** (0.9 % above) | pass (1.9 % below) |
| G3: M0 beats raw with history blanked | **fail** (1.933 vs 1.775) | pass (1.796 vs 1.848) |

The whole result turns on one distinction: the model is much better than the
30-day baseline **where it has seen the station** (23.6 % below raw, ~14 %
better than baseline 2) and worse than the baseline **at unseen stations**
(18–19 % below raw, but 9–14 % worse than baseline 2). Pooled, the two
effects nearly cancel and baseline 2 edges lead 1 by 0.8 %.

---

## 1. What was built

| File | Role |
|---|---|
| `ml/coast.py` | one-off: distance to the Natural Earth 1:10m coastline, adds `coast_km` to `stations.csv` |
| `ml/features.py` | feature sets (`BASE`, `COAST`, `BIAS`), `load_training` / `load_test` split guards, `blank_bias`, `matrix` |
| `ml/metrics.py` | MAE/RMSE/bias/skill, grouped scoring tables, losing days on `Europe/Lisbon` dates, gate rule |
| `ml/baselines.py` | raw GFS and both 30-day corrections on every split → `artifacts/baselines.json` |
| `ml/train.py` | grid search on tune, LOSO diagnostic, frozen `config.json`, refit sensitivity |
| `ml/evaluate.py` | single-shot test evaluation → `artifacts/scores.json`, `artifacts/predictions.parquet` |
| `ml/test_phase2.py` | 15 tests for the above (guards, metrics, determinism, dataset integrity) |
| `ml/dataset.py` | now carries `coast_km` per row |
| `ml/pyproject.toml` | added `lightgbm>=4.5`, `pyarrow>=18` |
| `.gitignore` | model `.txt` and `predictions.parquet` ignored; `config.json`, `scores.json`, `baselines.json`, `loso.json` committed |

`uv run pytest` → **20 passed** (5 Phase 1 + 15 Phase 2).

### `coast_km` (decision 1)

Static column in `stations.csv`, measured once from the Natural Earth 10m
coastline (public domain), no runtime dependency. Range: Montijo 0.8 km,
Faro 1.3 km, Lisboa 1.3 km, Cascais 3.8 km, Porto 3.3 km, Ovar 2.5 km, Beja
70.2 km, Penhas Douradas 94.5 km, Bragança 168.4 km.

**Ablation:** the tune grid toggled it per model. It was selected for only
one of four models (M0, lead 2) and the tune MAE gain was at most 0.002 °C.
Verdict: harmless, retained as a feature for Phase 3's grid, but with seven
training stations it carries almost no signal.

---

## 2. Method, as executed

- **Splits:** train 2024-01-19 → 2025-12-31 (7 stations), tune 2026-01-01 →
  2026-06-30 (7 stations), test 2026-07-01 → 2026-12-21 (7 seen + 12 unseen
  stations, 53,481 rows per lead). Test rows are read only by `evaluate.py`.
- **Target:** `error = obs_temp − gfs_temp`; corrected forecast = `gfs_temp + predicted error`.
- **Features:** `gfs_temp, gfs_rh, gfs_wind, gfs_cloud, gfs_pressure`,
  `hour_sin/cos`, `doy_sin/cos`, `lat, lon, elevation`, optional `coast_km`,
  plus `bias_30d` and `bias_30d_hour` for M1. `obs_temp`, `error`,
  `station_id`, `role`, `partition` are forbidden as features (tested).
- **Models:** one per lead (24 h, 48 h); **M1** with the two bias columns,
  **M0** without (map-point proxy). Seed 42, deterministic, 4 threads.
- **Tuning (tune only):** `num_leaves` 15/31/63 × `min_data_in_leaf` 200/500 ×
  `lambda_l2` 0/1 × `coast_km` on/off = 24 fits per model and lead; learning
  rate 0.05, feature/bagging fraction 0.8, l1 metric, early stopping 100
  rounds, max 4000.
- **Freeze:** `artifacts/config.json` stores features, params, rounds, tune
  scores and the dataset SHA-256. `evaluate.py` refuses to run if the dataset
  hash changed.
- **Sensitivity (pre-registered, not used for the gate):** M1 refit on
  train + tune with the frozen round count.
- **Diagnostic:** leave-one-station-out on the 7 train stations (train on 6,
  score the held-out station's tune rows).
- **Single-shot discipline:** the test was scored once on the frozen config.
  Afterwards `train.py` was re-run once to add a missing `lead` field to the
  LOSO log; all six model files came out byte-identical (SHA-256 checked) and
  `evaluate.py` reproduced the same gate and scores.

---

## 3. Baselines (the bar)

MAE of the corrected forecast, °C; skill vs raw GFS in brackets.

| Split | Lead | Raw GFS | 30-day overall | 30-day same-hour |
|---|---|---|---|---|
| Train (7) | 24 h / 48 h | 1.381 / 1.437 | 1.331 / 1.392 | 1.209 / 1.273 |
| Tune (7) | 24 h / 48 h | 1.361 / 1.403 | 1.276 / 1.321 | 1.177 / 1.229 (13.5 / 12.4 %) |
| Test seen (7) | 24 h / 48 h | 1.513 / 1.585 | 1.506 / 1.589 | 1.341 / 1.418 (11.3 / 10.5 %) |
| Test unseen (12) | 24 h / 48 h | 1.775 / 1.848 | 1.656 / 1.738 | 1.280 / 1.371 (27.9 / 25.8 %) |

Baseline 2 (`bias_30d_hour`, the same-hour 30-day mean) is the one to beat
(decision 2). It already clears the 10 % target on every test group that has
station history.

---

## 4. Tuning on H1 2026

| Model | Lead | Selected params | Coast | Rounds | Tune MAE | Skill vs raw | Skill vs baseline 2 |
|---|---|---|---|---|---|---|---|
| M1 | 24 h | 63 leaves, min leaf 200, l2 0 | no | 295 | 1.042 | 23.4 % | 11.5 % |
| M1 | 48 h | 63 leaves, min leaf 500, l2 0 | no | 153 | 1.103 | 21.4 % | 10.2 % |
| M0 | 24 h | 63 leaves, min leaf 200, l2 1 | no | 241 | 1.042 | 23.4 % | 11.5 % |
| M0 | 48 h | 63 leaves, min leaf 200, l2 0 | yes | 119 | 1.099 | 21.7 % | 10.6 % |

Notes: `num_leaves = 63` (the grid maximum) was chosen by all four models —
the grid edge; a wider grid is a candidate for a future retrain. On the tune
stations M1 and M0 are indistinguishable, because `lat/lon/elevation` plus
`hour`/`doy` already reconstruct what the bias columns carry. The gap
appears on unseen stations (§5).

**LOSO diagnostic** (held-out train station, mean over 7 folds):

| Model | Lead | MAE | Raw | Baseline 2 |
|---|---|---|---|---|
| M1 | 24 h | 1.154 | 1.352 | 1.180 |
| M1 | 48 h | 1.202 | 1.398 | 1.232 |
| M0 | 24 h | 1.273 | 1.352 | 1.180 |
| M0 | 48 h | 1.304 | 1.398 | 1.232 |

M1 generalises to a held-out station about 2 % better than baseline 2; M0
is worse than baseline 2 even there. That was the early warning for the
unseen-station result.

**Feature importance (gain %, M1):** `bias_30d_hour` 30.5 / 32.5, `gfs_temp`
12.8 / 15.0, `gfs_rh` 9.8 / 9.8, `gfs_wind` 7.8 / 6.9, `doy_sin` 7.4 / 6.4,
`lat` 5.5 / 5.1, `bias_30d` 5.0 / 3.8 (lead 1 / lead 2). For M0 the top
features are `gfs_temp`, `lat`, `gfs_rh`, `hour`/`doy` — coordinates carry a
lot of weight, which is exactly what does not transfer to new stations.

---

## 5. Test results (single shot)

### 5.1 History present (S1 seen, S2 unseen with own history)

MAE °C, skill vs raw GFS in brackets.

| Lead | Method | Seen (7 stations) | Unseen (12 stations) | Pooled (19) |
|---|---|---|---|---|
| 24 h | Raw GFS | 1.513 | 1.775 | 1.655 |
| 24 h | 30-day overall | 1.506 (0.4 %) | 1.656 (6.7 %) | 1.588 (4.1 %) |
| 24 h | **30-day same-hour** | 1.341 (11.3 %) | **1.280 (27.9 %)** | **1.308 (21.0 %)** |
| 24 h | LightGBM M1 | **1.156 (23.6 %)** | 1.456 (18.0 %) | 1.319 (20.3 %) |
| 24 h | M1 refit train+tune | 1.148 (24.1 %) | 1.459 (17.8 %) | 1.317 (20.4 %) |
| 24 h | LightGBM M0 (no bias) | 1.163 (23.1 %) | 1.933 (−8.9 %) | 1.580 (4.5 %) |
| 48 h | Raw GFS | 1.585 | 1.848 | 1.728 |
| 48 h | 30-day overall | 1.589 (−0.3 %) | 1.738 (6.0 %) | 1.670 (3.3 %) |
| 48 h | **30-day same-hour** | 1.418 (10.5 %) | 1.371 (25.8 %) | 1.393 (19.4 %) |
| 48 h | LightGBM M1 | **1.211 (23.6 %)** | 1.497 (19.0 %) | **1.366 (20.9 %)** |
| 48 h | M1 refit train+tune | 1.207 (23.8 %) | 1.470 (20.5 %) | 1.350 (21.9 %) |
| 48 h | LightGBM M0 (no bias) | 1.213 (23.5 %) | 1.796 (2.8 %) | 1.529 (11.5 %) |

### 5.2 History blanked (S3, grid proxy — 12 unseen stations)

| Method | Lead 24 h | Lead 48 h |
|---|---|---|
| Raw GFS | 1.775 | 1.848 |
| 30-day baselines (blanked → raw) | 1.775 | 1.848 |
| LightGBM M1, bias blanked | 1.909 (−7.5 %) | 1.894 (−2.5 %) |
| M1 refit, bias blanked | 1.910 (−7.6 %) | 1.851 (−0.2 %) |
| LightGBM M0 (no bias) | 1.933 (−8.9 %) | 1.796 (2.8 %) |

With no station history, none of the models beats raw GFS by a useful margin;
lead 1 is worse than raw for all of them. **G3 flag is set: the grid must not
use the model.**

### 5.3 Per station (M1 vs baseline 2 vs raw)

| Station | Scenario | Raw 24h | Base 24h | M1 24h | Raw 48h | Base 48h | M1 48h |
|---|---|---|---|---|---|---|---|
| Beja | seen | 1.438 | 1.153 | **0.999** | 1.542 | 1.245 | **1.081** |
| Cascais | seen | 1.241 | 1.140 | **1.065** | 1.374 | 1.251 | **1.138** |
| Monte Real | seen | 1.658 | 1.421 | **1.217** | 1.710 | 1.494 | **1.272** |
| Montijo | seen | 1.371 | 1.258 | **1.114** | 1.419 | 1.341 | **1.171** |
| Ovar | seen | 1.661 | 1.608 | **1.361** | 1.719 | 1.666 | **1.416** |
| Porto Pedras Rubras | seen | 1.501 | 1.455 | **1.212** | 1.548 | 1.514 | **1.253** |
| Faro | seen | 1.695 | 1.412 | **1.195** | 1.772 | 1.480 | **1.225** |
| Sagres | unseen | 1.165 | **1.032** | 1.199 | 1.204 | **1.093** | 1.224 |
| Lisboa Geofisico | unseen | 0.973 | **0.903** | 1.047 | 1.086 | **0.998** | 1.086 |
| Sines Montes Chaos | unseen | 1.316 | 1.129 | **1.124** | 1.418 | 1.216 | **1.142** |
| Porto Serra do Pilar | unseen | 1.574 | 1.620 | **1.286** | 1.667 | 1.697 | **1.333** |
| Coimbra Cernache | unseen | 2.182 | **1.351** | 1.452 | 2.229 | **1.448** | 1.519 |
| Viana do Castelo | unseen | 1.476 | 1.423 | **1.322** | 1.543 | 1.480 | **1.345** |
| Viseu | unseen | 2.026 | **1.241** | 1.615 | 2.093 | **1.366** | 1.664 |
| Penhas Douradas | unseen | 2.715 | **1.539** | 2.338 | 2.713 | **1.599** | 2.293 |
| Castelo Branco | unseen | 1.485 | **1.064** | 1.440 | 1.574 | **1.189** | 1.495 |
| Portalegre | unseen | 2.399 | **1.479** | 1.954 | 2.466 | **1.615** | 2.048 |
| Vila Real | unseen | 2.331 | 1.298 | **1.222** | 2.458 | 1.414 | **1.286** |
| Braganca | unseen | 1.647 | **1.328** | 1.460 | 1.708 | **1.389** | 1.505 |

M1 wins on all 7 seen stations at both leads. On unseen stations it wins on
the coastal/lowland ones (Sines, Porto Serra do Pilar, Viana, Vila Real) and
loses badly on the interior and mountain sites — Penhas Douradas (2.34 vs
1.54), Portalegre (1.95 vs 1.48), Viseu (1.62 vs 1.24), Castelo Branco
(1.44 vs 1.06) — where six coastal training stations give it no analogue.

### 5.4 Per month (M1 vs baseline 2 vs raw)

| Month | Seen raw | Seen base | Seen M1 | Unseen raw | Unseen base | Unseen M1 |
|---|---|---|---|---|---|---|
| Jul (24 h) | 1.727 | 1.353 | 1.240 | 2.062 | 1.288 | 1.473 |
| Aug | 1.428 | 1.117 | 1.047 | 1.693 | 1.211 | 1.369 |
| Sep | 1.726 | 1.583 | 1.395 | 1.876 | 1.352 | 1.718 |
| Oct | 1.407 | 1.227 | 1.134 | 1.632 | 1.208 | 1.400 |
| Nov | 1.246 | 1.375 | 1.009 | 1.421 | 1.246 | 1.218 |
| Dec | 1.522 | 1.426 | 1.071 | 1.561 | 1.493 | 1.383 |
| Jul (48 h) | 1.849 | 1.440 | 1.296 | 2.180 | 1.419 | 1.555 |
| Aug | 1.460 | 1.184 | 1.050 | 1.725 | 1.271 | 1.415 |
| Sep | 1.830 | 1.679 | 1.451 | 1.933 | 1.444 | 1.728 |
| Oct | 1.469 | 1.306 | 1.199 | 1.676 | 1.287 | 1.392 |
| Nov | 1.316 | 1.458 | 1.086 | 1.537 | 1.340 | 1.281 |
| Dec | 1.557 | 1.467 | 1.159 | 1.621 | 1.557 | 1.408 |

### 5.5 Days the model loses (M1, all 19 stations, local days)

| Lead | Days | Lost | Share | Mean daily diff (model − raw) | Worst days (diff °C) |
|---|---|---|---|---|---|
| 24 h | 172 | 14 | 8.1 % | −0.337 | 8 Aug +0.359 (2.21 vs 1.86), 27 Sep +0.346 (2.06 vs 1.72), 20 Sep +0.271 (1.89 vs 1.62) |
| 48 h | 172 | 12 | 7.0 % | −0.359 | 20 Sep +0.305 (1.90 vs 1.59), 27 Sep +0.255 (2.01 vs 1.75), 8 Aug +0.207 (2.03 vs 1.83) |

The losing days cluster in mid-September and 8 August — unsettled episodes
where the model over-corrects. Useful for the "days it loses" section of
Phase 4.

---

## 6. Why the gate failed

1. **The bar is baseline 2, not raw GFS.** The same-hour 30-day correction is
   already a strong, cheap model: 11 % on seen stations, 26–28 % on unseen
   stations using only their own past. Beating raw by 10 % was never in doubt
   for M1 (20.3 % / 20.9 % pooled); beating the baseline was.
2. **Pooling weights the unseen stations slightly more** (29,014 vs 24,467
   rows per lead). M1 beats the baseline by 14 % on the 7 seen stations and
   loses to it by 9–14 % on the 12 unseen stations, so lead 1 lands 0.011 °C
   behind and lead 2 lands 0.027 °C ahead.
3. **The unseen stations are harder and different.** They are interior or
   mountain sites (Penhas Douradas 1,388 m, Bragança 718 m, Viseu 644 m,
   Portalegre 590 m) and come from GHCNh source 412, while 6 of the 7
   training stations are coastal or estuary airports. The model's extra
   inputs (`lat/lon/elevation`, GFS state) learned coastal corrections that
   misfire inland; baseline 2 carries no such baggage.
4. **Refitting on train+tune does not fix it** — it only adds 2026 rows from
   the same 7 seen stations. Pooled 1.317 / 1.350 °C; still 0.009 °C behind
   baseline 2 at lead 1.
5. **Without history the model is worse than raw** (M0 at lead 1: 1.933 vs
   1.775). With no bias columns the trees fall back on coordinates and
   station-specific patterns; on unseen coordinates those are wrong. This is
   the G3 flag.

---

## 7. What ships, and what I would do next

**Ships now (per plan):**
- Station forecasts corrected with **baseline 2, the 30-day same-hour mean**
  (`bias_30d_hour`, missing → raw GFS). It beats raw on every test group
  with history: seen 11.3 % / 10.5 %, unseen 27.9 % / 25.8 %, pooled
  21.0 % / 19.4 % (lead 1 / 2) — above the 10 % target.
- **No corrected grid.** G3 is flagged and the gate failed: the 0.1° grid
  stays GFS-only for now. Nearest-station bias interpolation is an idea,
  not a tested result; it would need its own pre-registered evaluation.
- LightGBM stays in the repository, reproducible, not promoted.

**If you want LightGBM later, it needs a new pre-registered experiment**
(the H2 2026 test has now been used once and must not be tuned against):
- Phase 2b candidates: select by LOSO rather than tune MAE; train with
  station/coordinate dropout so the model leans on the bias features; add a
  source-412 or report-type feature; widen the grid (63 leaves was the edge);
  or restrict the model to the 7 stations it has seen and keep baseline 2 for
  the rest.
- A station-scoped model would already show ~14 % over baseline 2 on the 7
  seen stations, but the product should decide whether a 7-station model is
  worth it when baseline 2 covers all 19.

---

## 8. Limitations

- 7 training stations, 6 coastal/estuary; Cascais daytime-only, Ovar ~⅓
  hours missing; no mountain or north-east interior station in training.
- 12 unseen stations all come from GHCNh source 412 (new in 2026), so the
  unseen test mixes new places with a new upstream source.
- One test season (Jul–Dec 2026, 172 local days); summer/autumn weather only.
- `hour_sin/cos` use UTC, not local solar time; DST is absorbed by `doy`.
- `coast_km` had a negligible tune effect; kept for the grid, not for skill.
- `num_leaves = 63` was selected at the grid boundary in all four models.
- Hyperparameters were selected on seen stations only; the LOSO diagnostic
  was reported but, per the pre-registered plan, not used for selection.

---

## 9. Reproduce

```sh
cd ml
uv sync
uv run pytest
uv run python baselines.py   # artifacts/baselines.json
uv run python train.py       # ~3.5 min; artifacts/config.json, models, loso.json
uv run python evaluate.py    # artifacts/scores.json, predictions.parquet
```

`coast.py` and `dataset.py` only need re-running if `stations.csv` or the raw
data change (`coast_km` is already in `stations.csv` and `dataset.parquet`).

<!--
"Truth is truth to the end of reckoning."
— William Shakespeare, Measure for Measure, Act V, Scene 1
-->
