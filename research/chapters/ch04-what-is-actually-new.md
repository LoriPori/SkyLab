## Chapter 4 — What Is Actually New: A Partial-Pooled, Lead-Conditioned Bias State plus Delayed-Observation Online Conformal Calibration — Novelty Search, First-Party Prior, and Ranked Portfolio

### 4.1 What is actually new

The honest answer is a **combination, not a method**. Two components, decoupled from spread, are new *for this setting*: (i) a **delayed-observation, age-structured online conformal layer** treating the ~3-day GHCNh lag as an explicit delayed-feedback process, following the update rule of [Asch et al. (2026)](https://arxiv.org/abs/2606.19642) (⚠️ preprint); (ii) a **lead-conditioned state-space bias model with partial pooling across leads**, exponentially weighted, updated on verification. SkyCAST has two leads, so ≈30 verified observations per station–hour–lead over the 30-day pool (≈60 pooled across the two leads); a per-lead state has only those 30, so shrinkage across leads — not a per-lead regression — is the defensible estimator.

**C0** already is a rolling 30-day same-hour mean-bias estimator pooled across leads (cutoff valid − lead − 3); **C4** already carries 7/30/90-day and hour-of-day bias and lagged-score features plus ECMWF/ICON temperatures; **2c-A** already is a rolling-30-day pooled conformal over verified station-days. "Updated on the verification lag" is a **constraint, not a novelty**, "per station" is forced by the setup, and Kalman bias correction of ECMWF 2 m temperature at Portuguese stations already exists ([Libonati et al., 2008](https://doi.org/10.1016/j.atmosres.2007.08.006)). What is new is the pairing: partial pooling across leads rather than a per-lead state, plus an age-structured conformal layer indexed by observation age.

**No feasible genuinely new method was found at 19 stations, ~2 years of history, CPU-only and a 3-day lag**; the contribution is a new-for-setting instantiation with pre-registered evidence, not a new estimator.

### 4.2 Documented novelty search

Searches ran 2026-12-30; the Kalman row came from fact-check. Detail in Annex B.

| Query theme | Outcome | Closest retrieved source |
|---|---|---|
| Conformal, delayed feedback | Delayed-feedback online conformal **exists** for 2 m temperature and precipitation (η = 0.01, τ = 5 d; coverage restored "within days or weeks"); the layer "only corrects the variance" (§4.4) | [Asch et al. (2026)](https://arxiv.org/abs/2606.19642) ⚠️ preprint |
| Conformal variants, non-weather | Delayed feedback explicit; peer-pooled W-TQA (closest template to a 19-station panel); all **non-weather** | [Wang & Hyndman (2024)](https://arxiv.org/abs/2410.13115); [Tu & Giesecke (2026)](https://arxiv.org/abs/2605.17705) ⚠️ preprints |
| Pooled vs per-cell conformal | Pooled, per-cell and ACI conformal at eight leads (6 h–10 d); per-cell near nominal marginally, but the covered-cell fraction's day-to-day variance is ~3–10× the independent-cells expectation, misses clustering in time | [Mariya (2026)](https://arxiv.org/abs/2611.24329) ⚠️ preprint |
| Delayed-observation calibration | Applied prior art, **not** NWP post-processing: 10 NW-India stations, 2016–2025, one-day lag, both interval ends shifted separately; ML ranges 1–3 days ahead; low-tier journal | [Sharma & Asopa (2027)](https://www.ecoeet.com/Reliable-rainfall-and-temperature-forecast-ranges-under-delayed-observations-for,246813,0,2.html) |
| Kalman filtering | Kalman bias correction of ECMWF 2 m temperature, 12 Portuguese stations, 2003 only (heat-wave year), steps 12–33 h, RMSE "from 10 % up to over 70 %" vs raw ECMWF — one year, classical KF, not ML; CNN + operational KF: "the combination outperformed both CNNs and the KF alone" | [Libonati et al. (2008)](https://doi.org/10.1016/j.atmosres.2007.08.006); [Inoue et al. (2024)](https://doi.org/10.2151/jmsj.2024-020) |
| Partial pooling across leads | Hierarchical spatial pooling exists; **no source found** for partial pooling across leads in an online bias state, nor for exponentially weighted bias correction under verification delay | [Siegert et al. (2022)](https://arxiv.org/abs/2209.00477) ⚠️ preprint, unpublished; [Ertz & Friederichs (2026)](https://arxiv.org/abs/2612.16631) ⚠️ preprint, submitted |

**Outcome.** Mechanisms are known — delayed-feedback online conformal, hybrid CNN+Kalman correction, Kalman bias correction at 12 Portuguese stations; Asch et al. themselves suggest the bias-plus-conformal pairing. Only the instantiation survives: **new-for-setting, not new method**.

### 4.3 The two components and the spread decoupling

**Delayed-observation, age-structured conformal.** Each verified station-day score enters the pool with an explicit age (days since valid date); the pool covers the last 30 verified local days, n = pooled station-days over those 30 days (19 × 30 ≈ 570), k = ⌈(n+1)(1−α)⌉ with floor n < 300 → no interval, leads 1 and 2, updated on the verification lag. Baseline, 2c-A dev behaviour: static q80 1.4667 / 1.6186 °C (lead 1 / lead 2), q90 1.9366 / 2.0653 °C; rolling-30-day dev coverage 0.8034 (α = 0.2) / 0.8113 (α = 0.1), interval score 4.1803 / 4.5431 (SkyCAST first-party). Making age explicit is a bookkeeping refinement, not a new coverage theorem.

**Lead-conditioned bias state with partial pooling.** A state-space model of the station–hour–lead bias, per-lead states shrunk toward a station–hour mean, exponential forgetting, updates only on verified observations. Partial pooling is the standard remedy when per-group samples are small ([Siegert et al., 2022](https://arxiv.org/abs/2209.00477), ⚠️ preprint; see §4.2); autoregressive error models for station temperature exist ([Möller & Groß, 2016](https://doi.org/10.1002/qj.2741), ⚠️ preprint arXiv:1508.01397); GFS forecast bias (CAPE) is reported highly persistent in time ([Li et al., 2026](https://doi.org/10.3390/meteorology5030026)).

**Spread is not in the core.** 2d's first-party null (GEFS spread adds nothing: corr(spread, s) = +0.0476; coverage flat across spread quintiles 0.783–0.838; mean s 0.954 °C vs mean spread 0.479 °C) applies to **raw, underdispersed GEFS TMAX/TMIN-proxy spread**, so raw spread-normalisation would likely hurt unless the spread is recalibrated or a calibrated ensemble is used; ECMWF/ICON ensemble spread is untested, not disproven.

### 4.4 Reconciliation with Chapter 3 — what the proposal does not fix

Conformal prediction fixes **marginal coverage under exchangeability**; it cannot fix a biased centre and cannot deliver conditional coverage. Under shift, weighted conformal bounds the coverage gap by a weighted total-variation term — bounded, not removed ([Barber et al., 2023](https://doi.org/10.1214/23-AOS2276)); adaptive/online conformal targets long-run coverage under dependent series ([Gibbs & Candès, 2021](https://arxiv.org/abs/2106.00170), ⚠️ arXiv version; [Zaffran et al., 2022](https://proceedings.mlr.press/v162/zaffran22a.html)). The conformal layer therefore sits **on top of** the bias-state correction, and [Asch et al. (2026)](https://arxiv.org/abs/2606.19642), ⚠️ preprint, state their own limitation: "It only corrects the variance; correcting the bias in tandem could further improve performance." The proposal does **not** fix: conditional coverage per station or regime (only approached); extreme-tail coverage (remains uncertain); drift (bounded, not eliminated).

### 4.5 Ranked portfolio

| Rank | Idea | Novelty vs SkyCAST | Feasibility (19 stations / CPU / 3-day lag) | Expected gain | Verdict |
|---|---|---|---|---|---|
| 1 | Delayed-feedback age-structured conformal + partial-pooled lead-conditioned bias state | New-for-setting combination; mechanisms known | High: small state, CPU-only, lag-aware | Modest; centre + marginal coverage | **Pick** |
| 2 | Regret-based online multi-model weighting over GFS/ECMWF/ICON | Capability gap: C4 has the temperatures as features but **no adaptive weights**; online weighting/hedging known ([Dhanuka et al., 2026](https://arxiv.org/abs/2606.02663), ⚠️ preprint, NeurIPS 2026 submission: logarithmic regret vs best static mixture, 2 m T over India; [Gibbs & Candès, 2021](https://arxiv.org/abs/2106.00170), ⚠️ arXiv version) | High: ECMWF/ICON Previous Runs from January 2024 (~3 y; GFS 2 m T from March 2021) — ~2 years of training with warm-up; fixed-offset archive, so latency touches only the freshest days (published 4–6 h after init) | Uncertain; small sample limits regret gains | Second |
| 3 | Spread-normalisation | Not novel; optional variant | High | ≈0 if corr(spread, \|e\|) ≈ 0; likely negative on raw GEFS spread | Optional, kill criterion: must beat pooled dev interval score by ≥ 2 % at matched coverage and pass its own confirm gate |
| 4 | Frozen foundation-model embeddings ([Sousa et al., 2026](https://arxiv.org/abs/2608.12271), ⚠️ preprint: CRPS +11.5 % for 2 m T vs a topography-only ConvCNP baseline, 9,176 stations, no fine-tuning) and spatially-aware MoE routing ([Almikaeel & WeatherGenerator, 2026](https://doi.org/10.5194/egusphere-egu26-14545), EGU26-14545 conference abstract, not a paper: 7 % RMSE / 11 % MAE gain, first forecast step only) | High, but not transferable | **Low**: out of reach at this data volume and compute | Large in principle | Rejected on constraints, named for transparency |

### 4.6 Pre-registerable protocol for item 1

| Element | Specification (proposed; freeze before confirm) |
|---|---|
| State variables | Per station–hour–lead bias level (≈30 verified observations per station–hour–lead, ≈60 pooled across leads); trend/decay; age since last verification; lead-pooling weights |
| Update rule | Exponential forgetting, rate λ (or η), verified observations only; features restricted to valid date ≤ cutoff − lead − 3; 3-day lag explicit in every cutoff and timestamp |
| Point forecast | C0 and C4 as centres, each corrected by the bias state |
| Interval | Age-structured delayed-feedback conformal over the last 30 verified local days; n = pooled station-days (19 × 30 ≈ 570); k = ⌈(n+1)(1−α)⌉; floor n < 300 → no interval; leads 1, 2; α = 0.2, 0.1 |
| Baseline / metric | C0 / C4 point forecasts + 2c-A interval; interval score + empirical coverage |
| Gates (explicit) | G1 marginal coverage 0.80 ± 0.03 (α = 0.2), 0.90 ± 0.03 (α = 0.1 — a stretch target: 2c-A's dev coverage there is 0.8113); G2 mean IS ≤ 0.98 × 2c-A IS, α = 0.2 only (the α = 0.1 arm rests on G1/G3/G4); G3 ≥ 15/19 stations within ±0.10 of nominal, none below 0.65 — marginal tight, per-station loose, not a conditional-coverage promise; G4 top-decile \|e\| coverage ≥ 0.70, a tolerance floor, not a claim tail coverage is fixed; G5 no 30-day block straddling an NWP upgrade with IS worse than 2c-A by > 2 % |
| Look structure | Confirm window (illustrative, proposed — not the frozen 2b/2e schedule): 2027-04-19 → 2027-07-17, cutoff 2027-07-20 (window end + 3-day lag); 90-day looks with block bootstrap (10-day blocks, 2,000 resamples); all gates required at final look. Not to be confused with frozen dates: 2b live confirm read 2027-03-28; 2e confirm 2027-01-16 → 2027-04-18, cutoff 2027-04-18. Dates are illustrative; the owner fixes the actual window before confirm data is scored. |

### 4.7 What it means for SkyCAST

The new-for-setting contribution is the pairing of a lead-pooled bias state with an age-structured delayed-feedback conformal layer at 19 Portuguese stations under a 3-day GHCNh lag — a modest, pre-registerable engineering contribution, not a new statistical method.
