## Chapter 5 — Prior-AI Advice versus the Evidence, and What It Means for SkyCAST: Iberian, Coastal and Island Regime plus Owner Decision Roadmap

**Thesis.** A second AI, briefed without C4's feature list or history length, gave advice. Against the literature and repository: most warnings are right, much of the build list is already built, and one promise — that pooled conformal "directly addresses heteroscedasticity across seasons" — outruns the theory.

### 5.1 What the prior AI got right

**Rolling bias correction.** A 30-day mean error by station and UTC hour "captures diurnal and seasonal boundary-layer biases … without needing learned weights", for "~20 % MAE reduction over raw GFS". [Hagedorn et al. (2008)](https://doi.org/10.1175/2007MWR2410.1) attributed "approximately 60 %–80 % of the improvement from calibration" to time-averaged bias correction (CRPSS, ECMWF 2 m T, 439 North American stations, 0.5–10 d; less for GFS); the rest from NGR's regression, spread correction and parametric fit, not ML. C0 (SkyCAST v1.0.0, shipped) reaches +21.0 % / +19.4 % over raw GFS (dev; not yet confirmed) [SkyCAST first-party].

**Shadow-test the tree model.** Tree models "often show strong offline gains … by memorizing synoptic setups, only to degrade when operational NWP physics update". SkyCAST's pre-2a record agrees: 18.6k leaves, 55k parameters, 104k rows; +14 % on seen stations, −9 % to −14 % on unseen — "the model memorises stations" [SkyCAST first-party]. A post-processor trained on the old version "completely fails to correct" the new one ([Demaeyer & Vannitsem, 2020](https://doi.org/10.5194/npg-27-307-2020)). C4 is in the test: shadow, **not shipped**, read 2027-03-28 (L1–L4); latency parity already holds (GHCNh only, 3-day cutoff, availability guard).

**Tails.** "LightGBM cannot extrapolate beyond the target residuals seen in its training set" is structural. In [Stachura et al. (2024)](https://doi.org/10.1002/qj.4613; Poland, three LAMs), all post-processors degraded below −5 °C — RMSE 3.85 / 4.54 °C raw, 2.92 °C MLR, 2.43 °C RF; deterministic AI NWP underestimates record-breaking heat and cold, HRES beating GraphCast, Pangu-Weather and FuXi ([Zhang et al., 2026](https://doi.org/10.1126/sciadv.aec1433); global). Against: probabilistic AI ensembles "clearly outperform the ECMWF IFS ensemble … including for record-breaking events" ([Wessel et al., 2026](https://arxiv.org/abs/2610.20519), ⚠️ preprint; global land, heat extremes only). C4 uses L1 and no `linear_tree`; Ch4 G4 is the tail test.

**Coast.** ECMWF guidance documents the mechanism — Southern European coastal temperatures "too low during a Mediterranean heatwave", summer diurnal range underestimated by about 2 °C ([ECMWF Forecast User Guide §9.2.1.1](https://confluence.ecmwf.int/display/FUG/Section+9.2.1.1+Causes+of+errors+in+2m+temperature); guidance, not peer-reviewed) — and a global study (29,884 stations, not Portuguese) finds TMAX underestimated, TMIN overestimated ([Lopes et al., 2024](https://doi.org/10.3390/atmos15010093)). Whether 2c-A over-covers the coast and under-covers interior basins is untested (Ch3 §3.5).

### 5.2 Where the advice was already implemented or overstated

**Already in C4.** C4 is "LightGBM on top of C0", so "predict the residual over C0 (y − C0)" is implemented. Its 41 features include ECMWF and ICON temperatures (`ecmwf_temp`, `icon_temp`), model mean/spread, pairwise differences (`gfs_minus_ecmwf`, `gfs_minus_icon`), 10 m wind, hour and day-of-year sine/cosine [SkyCAST first-party]. The ECMWF feed is `ecmwf_ifs025` (0.25°), not 9 km IFS; mainland `icon_eu` (6.5 km), as advised. Unbuilt: pressure-level lapse rate, downward longwave, coastline-relative wind, 3 h/6 h tendencies, pressure gradient.

**Already shipped.** 2c-A went live 2026-12-28 (confirm read 2027-03-30): rolling 30-day pooled conformal, static q80 1.4667 / 1.6186 °C, q90 1.9366 / 2.0653 °C, dev coverage 0.8034 / 0.8113, IS 4.1803 / 4.5431 [SkyCAST first-party]. 2e is already decoupled, display-only and frozen (τ 1.2197 / 1.1472; confirm from 2027-01-16): coverage untouched.

**Overstated.** "Directly addresses heteroscedasticity across seasons" overclaims: conformal prediction gives marginal coverage under exchangeability, not conditional coverage; under shift the gap is bounded ([Barber et al., 2023](https://doi.org/10.1214/23-AOS2276)), and weighted/adaptive variants target long-run coverage ([Gibbs & Candès, 2021](https://arxiv.org/abs/2106.00170); [Zaffran et al., 2022](https://proceedings.mlr.press/v162/zaffran22a.html)). It tracks the average scale of the last 30 verified days, not coverage conditional on station, regime or season; [Asch et al. (2026)](https://arxiv.org/abs/2606.19642) (⚠️ preprint) state the limitation of their layer: it "only corrects the variance".

**"Highest accuracy gain" for blending is unsupported.** Mixed EMOS beat single-model EMOS by 8 %–12 % for hourly 2 m temperature at 290 Swiss stations ([Keller et al., 2021](https://doi.org/10.1175/WAF-D-20-0141.1)). Once the best model is calibrated, extra models add little: a nine-model TIGGE multimodel did not improve on the best single model ([Hagedorn et al., 2012](https://doi.org/10.1002/qj.1895)), and multi-model gains arise mainly when single-model ensembles are overconfident ([Weigel et al., 2008](https://doi.org/10.1002/qj.210)); Hagedorn et al. (2008) found a GFS/ECMWF multimodel only "slightly more skillful".

### 5.3 Verdict table

| Prior-AI claim | Verdict | Evidence | SkyCAST status | Action |
|---|---|---|---|---|
| C0 rolling bias correction | supported | Hagedorn 2008: 60 %–80 % of NGR CRPSS gain from time-averaged bias (2 m T, N. America, 439 stations, raw-ensemble baseline); C0 +21.0 / +19.4 % vs raw GFS (dev) | shipped | keep |
| Shadow-test tree model | supported | pre-2a +14 % seen / −9…−14 % unseen [first-party]; Demaeyer & Vannitsem 2020 | C4 shadow, not shipped | keep; L1–L4 first |
| Pooled conformal fixes seasonal heteroscedasticity | overstated | marginal, not conditional, coverage; Barber 2023; Gibbs & Candès 2021; Zaffran 2022; Asch 2026 | 2c-A live 2026-12-28 | reword; A1 |
| Keep 2e decoupled, display-only | already implemented | flag on unchanged interval; τ 1.2197 / 1.1472 | 2e frozen, not live | none |
| Coast over-covered, interior basins under-covered | hypothesis | FUG §9.2.1.1; Lopes 2024 (29,884 stations, not PT); Ch3 §3.5 | 19 stations pooled | audit (A1) |
| Tree residuals saturate in tails | supported | Stachura 2024 cold-tail RMSE 3.85 / 4.54 raw, 2.92 MLR, 2.43 RF °C; Zhang 2026; Wessel 2026 ⚠️ | C4 L1, no linear_tree | tail gate G4; B |
| Missing-run and delayed-report handling identical | already implemented | GHCNh only; 3-day cutoff; immutable history | live | none |
| Add ECMWF/ICON-EU T and pairwise differences | already implemented | `ecmwf_temp`, `icon_temp`, `gfs_minus_ecmwf`, `gfs_minus_icon`; Keller 2021; Hagedorn 2008 | in C4 | none; "highest gain" overstated |
| Lapse rate, 10 m wind, downward longwave | partly supported | FUG §9.2.1.1: inversions, cold calm nights lead 2 m T errors | wind only | B |
| Onshore/offshore wind relative to coastline | partly supported | FUG §9.2.1.1: land/sea source air; "10° shift" unsupported | u, v, dir only | B |
| sin/cos of hour, day-of-year; 3 h/6 h tendencies | partly supported | — | sin/cos only; tendencies absent | B |
| Residual over C0 (y − C0) | already implemented | C4 target = obs − (gfs + bias_30d_hour) | in C4 | none |
| 3×3 GFS T and pressure mean/gradient | hypothesis | no evidence retrieved; neighbour-station observed anomaly only | `nbr_anom` only | B |
| Huber + `linear_tree` for tails | hypothesis | no test retrieved; Stachura 2024 advise training on error (C4 does) | L1, no linear_tree | B, gate G4 |
| Blending adds little once the best model is calibrated | partly supported (hypothesis) | Hagedorn 2008 "slightly more skillful"; Hagedorn 2012 (nine-model TIGGE ≤ best single); Weigel 2008 (overconfident ensembles) | two extra models in C4 | none |

### 5.4 Iberian, coastal and island regime

The live product covers 19 mainland stations and issues no island forecast. Five island stations (Azores, Madeira) exist only in the C4 research panel, the H2 2025 unseen group (+14.39 % over C0; PT seen +29.17 %) [SkyCAST first-party]. An island claim is out of scope without extending the live set.

For the mainland, the nearest Portuguese precedent is [Libonati et al. (2008)](https://doi.org/10.1016/j.atmosres.2007.08.006): Kalman-filter correction of ECMWF 2 m temperature at 12 Portuguese synoptic stations, 2003, steps 12–33 h — bias to near zero, RMSE "from 10 % up to over 70 %" better than raw ECMWF (overall range; one anomalous year). IPMA's operational locality forecast also statistically post-processes ECMWF and AROME (>600 mainland locations; method unnamed; [IPMA, 2025](https://www.ipma.pt/en/media/noticias/news.detail.jsp?y=2025&f=Apps_novo_algoritmo_previsao_tempo.html), not peer-reviewed). The coastal mechanism is documented (FUG §9.2.1.1), but no Portuguese-station gradient-boosting or coastal-regime verification study was found: the regime claim is a per-station hypothesis to audit, not a result.

### 5.5 Owner decision roadmap

**(A) Do first — no new data.**
1. **Audit 2c-A coverage per station and regime** — coverage and interval score by station, `coast_km`, elevation, season, from published scores; read-only.
2. **Pre-register Ch4 item 1** — age-structured delayed-feedback conformal plus partial-pooled lead-conditioned bias state; dev-first, gates G1–G5; illustrative confirm window 2027-04-19 → 2027-07-17, cutoff 2027-07-20 (Ch4 §4.6; not the frozen 2b/2e schedule).

**(B) Do next — new fetch or protocol (C5, after the 2027-03-28 read; frozen artifacts untouched).**
- Pressure-level lapse rate / T925 − T2m, downward longwave, coastline-relative wind component, 3 h/6 h tendencies, MSLP gradient — only if Open-Meteo exposes them; otherwise drop, do not proxy. Depth is not the constraint: ECMWF/ICON Previous Runs start January 2024 (≈3 years), GFS March 2021 ([Open-Meteo](https://open-meteo.com/en/docs/previous-runs-api)).
- Huber + `linear_tree` as a variant in the same C5 protocol, with the Ch4 G4 tail gate.

**(C) Kill / do not run.**
- Raw-GEFS spread normalisation — 2d complete null (corr(spread_sd, s) = +0.0476; coverage flat 0.783–0.838) [SkyCAST first-party].
- 2c-B — stopped by G5 failure.
- Foundation-model embeddings, GPU methods — [Sousa et al. (2026)](https://arxiv.org/abs/2608.12271), ⚠️ preprint: CRPS +11.5 % for 2 m T, 9,176 stations; out of reach here.
- Any change to 2e — frozen, display-only, confirm from 2027-01-16.

**(D) Out of reach with current data and compute.** Reforecast archives; 20-year training; island stations; deep models.

**What it means for SkyCAST:** the prior AI's diagnosis was right, most of its build list is already built; next come an audit and a pre-registered protocol, not a rebuild.

<!--
Draft: research-assistant-2, 2026-12-30 (batch-3 facts folded in). Word count: body incl. tables and heading, link anchors counted as one word: 1,497 tokens (1,401 alphanumeric words).
Verification: FUG §9.2.1.1 text via search index (direct fetch "Service not available"); Zhang et al. 2026 doi:10.1126/sciadv.aec1433 and Wessel et al. 2026 arXiv:2610.20519 confirmed by search; IPMA 2025 news item URL confirmed by search. Libonati 2008, Hagedorn 2012, Weigel 2008 DOIs as supplied in batch 3 (not re-searched).
Corrections to brief: stations_2a.csv = 19 pt_live mainland + 5 island (3 Azores, 2 Madeira) + 1 pt_new (Lisboa Portela); islands are in the C4 research panel (H3 unseen group, +14.39 %), not the live product. gfs_pressure (single-point MSLP) is already a C4 feature; no gradient. C4 already includes gfs_minus_ecmwf and gfs_minus_icon, uses icon_eu on the mainland, icon_global on Azores, ecmwf_ifs025 for ECMWF. Ch3 §3.5's "no Portuguese-station post-processing study found" is superseded by Libonati et al. (2008) and should be amended there.
-->
