## Chapter 4 — What Is Actually New: A Partial-Pooled, Lead-Conditioned Bias State plus Delayed-Observation Online Conformal Calibration — Novelty Search, First-Party Prior, and Ranked Portfolio

### 4.1 What is actually new

The honest answer is a **combination, not a method**. Two components, deliberately decoupled from spread, are new *for this setting*: (i) a **delayed-observation, age-structured online conformal layer** that treats the ~3-day GHCNh verification lag as an explicit delayed-feedback process, following the update rule of [Asch et al. (2026)](https://arxiv.org/abs/2606.19642); and (ii) a **lead-conditioned state-space bias model with partial pooling across leads**, exponentially weighted and updated when verification arrives. The statistical interest is in (ii): a naive per-lead state halves an already small sample (≈30 observations per station–hour–lead), so hierarchical shrinkage across leads — not a per-lead regression — is the defensible estimator.

This must be stated against SkyCAST's own baselines, not against a straw man. **C0** already is a rolling 30-day same-hour mean-bias estimator pooled across leads with cutoff valid − lead − 3 and a minimum of 10 samples. **C4** already carries `bias_7d/30d/90d(_hour)`, lagged-score features (`s_lag1–3`, `s_7d`, `pooled_last`, `miss_run`) and ECMWF/ICON temperatures. **2c-A** already is a rolling-30-day pooled conformal over verified station-days. "Updated on the verification lag" is therefore a **constraint, not a novelty**, and "per station" is forced by the setup. What is new is the pairing: a partially pooled, lead-conditioned bias state instead of a per-lead or per-station estimate, plus an age-structured conformal layer whose calibration pool is explicitly indexed by observation age.

Plainly: **no feasible genuinely new method was found at 19 stations, ~2 years of history, CPU-only and a 3-day lag.** The contribution is a new-for-setting instantiation with pre-registered evidence, not a new estimator.

### 4.2 Documented novelty search

Searches were run on 2026-12-30 via WebSearch (indexing arXiv, Google Scholar and publisher pages). Query themes and outcomes:

| Query theme | Outcome | Closest retrieved source |
|---|---|---|
| Conformal prediction with delayed feedback for station temperature | Delayed-feedback online conformal **exists** for 2 m temperature and precipitation; update c_{t+τ} = c_{t+τ−1} + η(err_t − α), η = 0.01, τ = 5 d, coverage restored "within days or weeks", no CRPS loss; paper states it "only corrects the variance; correcting the bias in tandem could further improve performance" | [Asch et al. (2026), arXiv:2606.19642](https://arxiv.org/abs/2606.19642) (preprint, 2026) |
| Online conformal with delayed observations / multi-step | Delayed feedback treated explicitly; long-run coverage at every horizon and a finite-sample coverage-shortfall bound | [Wang & Hyndman (2024), arXiv:2410.13115](https://arxiv.org/abs/2410.13115) (preprint) |
| Non-exchangeable panel + delayed/missing feedback | Peer-pooled calibration with adaptive miscoverage updated only when target feedback arrives (W-TQA); closest statistical template to a 19-station pooled panel | [Tu & Giesecke (2026), arXiv:2605.17705](https://arxiv.org/abs/2605.17705) (preprint, 2026) |
| Delayed-feedback conformal, capacity-constrained | Risk bounds under arbitrary/stochastic delays | [Wang & Simeone (2026), arXiv:2611.17059](https://arxiv.org/abs/2611.17059) (preprint) |
| Pooled vs per-cell conformal for gridded 2 m temperature | Benchmarks pooled split conformal, per-cell, per-season, ACI and rolling windows **with realistic delayed feedback** at 6 h–10 d leads | [Mariya (2026), arXiv:2611.24329](https://arxiv.org/abs/2611.24329) (preprint) |
| Delayed-observation online calibration, station temperature/rainfall | Applied prior art: 10 stations in NW India, 1-day lag, separate lower/upper shifts after each verified day | "Reliable rainfall and temperature forecast ranges under delayed observations…" (journal article, ecoeet.com; venue/year not verified) |
| Partial pooling / hierarchical bias correction across leads | Hierarchical spatial pooling exists (stations/grid cells); **no source found** for partial pooling across forecast leads in an online bias state | [Siegert et al. (2022), arXiv:2209.00477](https://arxiv.org/abs/2209.00477); [Ertz & Friederichs (2026), arXiv:2612.16631](https://arxiv.org/abs/2612.16631) (preprints) |
| Exponentially weighted bias correction with verification delay | No relevant hit | — |

**Outcome and downgrade.** The individual mechanisms are not new: delayed-feedback online conformal exists for weather ([Asch et al., 2026](https://arxiv.org/abs/2606.19642)), for multi-step time series ([Wang & Hyndman, 2024](https://arxiv.org/abs/2410.13115)) and for non-exchangeable panels with delayed feedback ([Tu & Giesecke, 2026](https://arxiv.org/abs/2605.17705)); pooled and delayed ACI have been benchmarked on gridded 2 m temperature ([Mariya, 2026](https://arxiv.org/abs/2611.24329)). The specific combination — station-level, GHCNh-lagged, 19-station, lead-pooled bias state plus age-structured conformal — was not found. The claim is therefore **new-for-setting, not new method**, and most prior art is 2024–2026 preprint material.

### 4.3 The two components and the spread decoupling

**Delayed-observation, age-structured conformal.** Each verified station-day score enters the pool with an explicit age (days since its valid date) once GHCNh verification arrives; the pool covers the last 30 verified local days, uses k = ⌈(n+1)(1−α)⌉ with n < 300 → no interval, and updates on the verification lag rather than assuming immediate feedback. 2c-A's dev behaviour is the baseline: static q80 1.4667 / q90 1.9366; rolling-30-day dev coverage 0.8034 / 0.8113 at α = 0.2 / 0.1 with interval score 4.1803 / 4.5431 (SkyCAST first-party). Making age explicit is the proposed change; it is a bookkeeping/weighting refinement, not a new coverage theorem.

**Lead-conditioned bias state with partial pooling.** A state-space model of the station–hour–lead bias, with per-lead states shrunk toward a station–hour mean, exponential forgetting (rate fixed on dev), and updates only on verified observations. The rationale is statistical: partial pooling is the standard remedy when per-group samples are small, as shown for hierarchical post-processing parameters ([Siegert et al., 2022](https://arxiv.org/abs/2209.00477)) and spatially pooled quantile calibration ([Ertz & Friederichs, 2026](https://arxiv.org/abs/2612.16631)); autoregressive error models for station temperature already exist ([Möller & Groß, 2016](https://arxiv.org/abs/1508.01397)), and GFS 2 m temperature bias is reported to be highly persistent in time ([Li et al., 2026](https://doi.org/10.3390/meteorology5030026)). A CNN+Kalman-filter combination beat either component alone for JMA temperature forecasts ([Inoue et al., 2024](https://doi.org/10.2151/jmsj.2024-020)), and the need to retrain after model changes is documented ([Demaeyer & Vannitsem, 2020](https://doi.org/10.5194/npg-27-307-2020); [Marzban et al., 2006](https://doi.org/10.1175/MWR3088.1)).

**Spread is not in the core.** 2d's first-party null (GEFS spread adds nothing: corr(spread, s) = +0.0476; coverage flat across spread quintiles 0.783–0.838; mean s 0.954 °C vs mean spread 0.479 °C) applies to **raw, underdispersed GEFS TMAX/TMIN-proxy spread**. Raw spread-normalisation would therefore likely hurt unless the spread is recalibrated first (e.g., regress |e| on spread) or a calibrated ensemble is used; it does not cover ECMWF/ICON ensemble spread if Open-Meteo exposes it — untested, not proven useless. This is consistent with the literature: spread–error is heteroscedastic ([Van Schaeybroeck & Vannitsem, 2016](https://doi.org/10.1175/MWR-D-14-00312.1)), post-processing can consume spread information ([Hopson, 2014](https://doi.org/10.1175/MWR-D-12-00111.1)), and spread–RMSE equality holds only in variance terms for reliable ensembles ([Fortin et al., 2014](https://doi.org/10.1175/JHM-D-14-0008.1)).

### 4.4 Reconciliation with Chapter 3 — what the proposal does not fix

Conformal prediction fixes **marginal coverage under exchangeability**; it cannot fix a biased centre and cannot deliver conditional coverage. Under dependence or distribution shift, coverage can drift, with explicit bounds ([Barber et al., 2023](https://doi.org/10.1214/23-AOS2276)); weighted and adaptive variants are the response ([Gibbs & Candès, 2021](https://arxiv.org/abs/2106.00170); [Zaffran et al., 2022](https://proceedings.mlr.press/v162/zaffran22a.html)). Hence the conformal layer sits **on top of** the bias-state correction: the bias state addresses the centre, the conformal layer addresses the scale and marginal coverage — and [Asch et al. (2026)](https://arxiv.org/abs/2606.19642) explicitly note their layer "only corrects the variance". Evaluation should use proper scores ([Gneiting & Raftery, 2007](https://doi.org/10.1198/016214506000001437)). Explicitly, the proposal does **not** fix: conditional coverage per station or regime (only approached); extreme-tail coverage (remains uncertain); drift (bounded, not eliminated).

### 4.5 Ranked portfolio

| Rank | Idea | Novelty vs SkyCAST | Feasibility (19 stations / CPU / 3-day lag) | Expected gain | Verdict |
|---|---|---|---|---|---|
| 1 | Delayed-feedback, age-structured conformal + partial-pooled lead-conditioned bias state | New-for-setting combination; mechanisms known | High: small state, CPU-only, lag-aware | Modest; centre + marginal coverage | **Pick** |
| 2 | Regret-based online multi-model weighting over GFS/ECMWF/ICON | Capability gap: C4 has the temperatures as features but **no adaptive weights**; online weighting/hedging known ([Dhanuka et al., 2026](https://arxiv.org/abs/2606.02663), preprint; [Gibbs & Candès, 2021](https://arxiv.org/abs/2106.00170); [Zaffran et al., 2022](https://proceedings.mlr.press/v162/zaffran22a.html)) | High | Uncertain; small sample limits regret gains | Second |
| 3 | Spread-normalisation | Not novel; optional variant | High | ≈0 if corr(spread, \|e\|) ≈ 0; likely negative on raw GEFS spread | Optional, kill criterion: must beat pooled score on dev pinball/IS **and** pass its own confirm gate |
| 4 | Frozen foundation-model embeddings ([Sousa et al., 2026](https://arxiv.org/abs/2608.12271): CRPS +11.5 % for 2 m T vs a topography-only ConvCNP baseline, 9,176 stations, no fine-tuning) and spatially-aware MoE routing ([Almikaeel & WeatherGenerator, 2026](https://doi.org/10.5194/egusphere-egu26-14545): 2t RMSE −7 %, MAE −11 %) | High, but not transferable | **Low**: out of reach at this data volume and compute | Large in principle | Rejected on constraints, named so the reader knows it was considered |

### 4.6 Pre-registerable protocol for item 1

| Element | Specification (proposed; freeze before confirm) |
|---|---|
| State variables | Per station–hour–lead bias level; trend/decay term; age since last verified observation; lead-pooling weights |
| Update rule | Exponential forgetting with rate λ (or η), updated only when an observation is verified; features restricted to valid date ≤ cutoff − lead − 3 |
| Point forecast | C0 and C4 as centres, each corrected by the bias state |
| Interval | Delayed-feedback age-structured conformal over the last 30 verified local days; k = ⌈(n+1)(1−α)⌉; n < 300 → no interval; α = 0.2 and 0.1 |
| Baseline | C0 / C4 point forecasts + 2c-A interval |
| Primary metric | Interval score + empirical coverage (secondary: pinball loss) |
| Gates (explicit) | G1 marginal coverage within 0.80 ± 0.03 (α = 0.2) and 0.90 ± 0.03 (α = 0.1); G2 mean IS ≤ 0.98 × 2c-A IS; G3 ≥ 15/19 stations within ±0.10 of nominal and no station below 0.65; G4 top-decile \|e\| coverage ≥ 0.70 at α = 0.2; G5 no 30-day block straddling an NWP upgrade with IS worse than 2c-A by > 2 % |
| Look structure | Confirm window 2026-12-28 → 2027-03-27, cutoff 2027-03-30; 90-day looks with block bootstrap (10-day blocks, 2,000 resamples); all gates required at final look |
| Verification lag | 3 days, explicit in every cutoff and feature timestamp |

### 4.7 What it means for SkyCAST

The genuinely new-for-setting contribution is the pairing of a lead-pooled bias state with an age-structured delayed-feedback conformal layer at 19 Portuguese stations under a 3-day GHCNh lag — a modest, pre-registerable engineering contribution, not a new statistical method.

---

## Annex A — New sources (not in the brief's source list)

- Wang, X., & Hyndman, R. J. (2024). Online conformal inference for multi-step time series forecasting. arXiv:2410.13115. https://arxiv.org/abs/2410.13115 (preprint; AcMCP/MPID, delayed feedback h-step-ahead, finite-sample coverage-shortfall bound)
- Tu, D., & Giesecke, K. (2026). Online conformal prediction for non-exchangeable panel data. arXiv:2605.17705. https://arxiv.org/abs/2605.17705 (preprint; W-TQA, peer-pooled calibration + adaptive level under delayed/missing feedback)
- Mariya (2026). Distribution-free uncertainty quantification for weather forecasting: Conformal prediction under spatiotemporal dependence. arXiv:2611.24329. https://arxiv.org/abs/2611.24329 (preprint; pooled/per-cell/ACI/rolling conformal benchmark for gridded 2 m T with delayed feedback, 6 h–10 d)
- "Reliable rainfall and temperature forecast ranges under delayed observations for environmental and agricultural planning in North-West India." https://www.ecoeet.com/Reliable-rainfall-and-temperature-forecast-ranges-under-delayed-observations-for,246813,0,2.html (journal article; venue/year not displayed — verify before citing)
- Siegert, S., Hooper, B., Lovegrove, J., Thomson, T., & Hrafnkelsson, B. (2022). Spatial forecast postprocessing: The Max-and-Smooth approach. arXiv:2209.00477. https://arxiv.org/abs/2209.00477 (preprint)
- Ertz, P., & Friederichs, P. (2026). Spatial Bayesian quantile regression for post-processing decadal climate forecasts of extremes. arXiv:2612.16631. https://arxiv.org/abs/2612.16631 (preprint)
- Möller, A., & Groß, J. (2016). Probabilistic temperature forecasting based on an ensemble autoregressive modification. QJRMS 142; preprint arXiv:1508.01397. https://arxiv.org/abs/1508.01397

Also verified during the search (already in brief): Asch et al. arXiv:2606.19642 (update rule, η = 0.01, τ = 5 d, "only corrects the variance"), Dhanuka et al. arXiv:2606.02663 (logarithmic regret vs best static mixture; 2 m temperature over India), Wang & Simeone arXiv:2611.17059, Barber et al. DOI 10.1214/23-AOS2276, Inoue et al. DOI 10.2151/jmsj.2024-020, Li et al. DOI 10.3390/meteorology5030026, Sousa et al. arXiv:2608.12271, Almikaeel EGU26-14545.

## Annex B — Novelty-search record

Date: 2026-12-30. Tool: WebSearch (arXiv, Google Scholar, publisher pages via web index). 8 queries:

1. "conformal prediction delayed feedback weather station temperature verification lag online calibration" → Asch et al. 2026 (arXiv:2606.19642) details; ecoeet NW-India delayed-observation calibration; Wang & Hyndman 2024 (arXiv:2410.13115).
2. "online conformal calibration delayed observations non-exchangeable time series stale labels" → Tu & Giesecke 2026 (arXiv:2605.17705, panel data, delayed/missing feedback, peer pooling); non-X conformal risk control.
3. "partial pooling hierarchical bias correction forecast lead time weather stations temperature" → hierarchical spatial post-processing (Siegert et al. 2022; Ertz & Friederichs 2026); radar-rainfall Bayesian partial pooling (complete vs no vs partial pooling; rainfall, not temperature); no lead-pooling bias state found.
4. "lead-conditioned bias correction state-space model post-processing 2 m temperature stations" → no relevant hits.
5. "online learning multi-model weighting weather forecasts regret delayed verification AdaWeather" → Dhanuka et al. 2026 (arXiv:2606.02663): U-Net blend as expert in online aggregator, logarithmic regret vs best static mixture, 2 m temperature over India; "Online Learning with Optimism and Delay" (delayed feedback in subseasonal forecasting).
6. "exponentially weighted bias correction numerical weather prediction station temperature verification delay" → no relevant hits.
7. "hierarchical Bayesian partial pooling post-processing weather stations lead times temperature" → no lead-specific post-processing source; only hierarchical pooling in unrelated domains.
8. "conformal prediction pooled stations weather forecast calibration cross-sectional pooling" → Mariya 2026 (arXiv:2611.24329): pooled/per-cell/per-season/ACI/rolling conformal with delayed feedback for gridded 2 m temperature; confirms pooled split conformal and delayed ACI are already benchmarked for 2 m T.

Outcome: (a) delayed-feedback online conformal for weather 2 m temperature exists (preprint, 2026); (b) pooled/rolling/delayed-feedback conformal for gridded 2 m temperature exists (preprint, 2026); (c) panel-data online conformal with delayed feedback and peer pooling exists (preprint, 2026, non-weather); (d) station-level delayed-observation interval calibration for temperature exists in an applied journal article (NW India, 1-day lag, venue unverified); (e) no source combines a partial-pooled lead-conditioned bias state with an age-structured delayed-feedback conformal layer for station 2 m temperature under a 3-day verification lag; (f) no source found on partial pooling across forecast leads in an online bias state. Therefore the claim is **new-for-setting combination**, not a new method, and the draft says so explicitly.
