## Chapter 3 — Failure Atlas and Works-versus-Fails Ledger: Extreme Tails, Regime Shifts, Coverage Illusions, and SkyCAST's Own Negative Results

**Thesis.** Chapter 2 collected gains; this chapter losses, which teach more. Almost every "X fails" here is narrower than it sounds: one metric, one baseline, one variable, one region, one lead, one sample. §3.1–3.5 apply it to five failure families, §3.6 tabulates both, §3.7 turns the lens on SkyCAST's negatives. A proposal that cannot survive it is not yet a proposal.

### 3.1 Architecture ranking on tabular data

Grinsztajn, Oyallon & Varoquaux (2022) found tree ensembles ahead of deep networks on 45 medium-sized tabular datasets (~10,000 rows, no time series) ([Grinsztajn et al. 2022](https://arxiv.org/abs/2207.08815)). That supports one narrow claim — trees are a strong default for medium tabular data — and nothing about weather: no forecasts, no lead times, no verification. "Deep learning cannot do weather post-processing" is contradicted by the same literature (ledger row 1).

### 3.2 The tails: three mechanisms

**Loss-function smoothing.** MSE trains for the mean, so long tails blur: a standard U-Net "can successfully reduce the bulk systematic bias" yet the output "remains overly smoothed" — CAPE, not 2 m temperature ([Li et al. 2026](https://doi.org/10.3390/meteorology5030026)).

**Degradation in the tail.** In Stachura et al. (2024) — Poland, three limited-area models — every post-processor degrades below −5 °C: raw error rises to 3.85 °C (COSMO) and 4.54 °C (AROME), MLR to 2.92 °C, RF to 2.43 °C ([Stachura et al. 2024](https://doi.org/10.1002/qj.4613)). RF degrades least of the two statistical post-processors compared (MLR, RF); ANN's cold-tail behaviour was not in the retrieved numbers. Structural and older: MOS "maintain[s] reliability but loses sharpness and converges to climatology for longer forecast projections", and MOS-based ensemble systems fail "to adequately forecast rare events" ([Marzban et al. 2006](https://doi.org/10.1175/MWR3088.1)).

**Extrapolation beyond training.** Zhang et al. (2026) find HRES "still consistently outperforms" GraphCast, Pangu-Weather and FuXi on record-breaking heat, cold and wind at nearly all lead times, AI models underestimating the frequency and intensity of records ([Zhang et al. 2026](https://doi.org/10.1126/sciadv.aec1433); ⚠️ preprint [arXiv:2508.15724](https://arxiv.org/abs/2508.15724)). Scope: raw AI NWP — an AI *base*, not a residual model on a physics base.

Counter-evidence — Wessel et al. (2026, ⚠️ preprint) find *probabilistic* AI heat-extreme forecasts "clearly outperform the ECMWF IFS ensemble, both raw and post-processed, including for record-breaking events, in all regions and at all lead times considered", and argue that reported AI limitations "stem from unsuitable verification choices, specifically comparing deterministic forecasts that target different quantities" ([Wessel et al. 2026](https://arxiv.org/abs/2610.20519)). If so, part of that failure is a verification artefact — and SkyCAST scores an interval, so the question is tail *coverage*.

### 3.3 Model-upgrade brittleness: the failure with a measured size

Model changes "induce a considerable reforecasting effort" for most statistical postprocessing schemes ([Demaeyer & Vannitsem 2020](https://doi.org/10.5194/npg-27-307-2020)). Their idealised demonstration measures it: "even if the model change is small, the postprocessing using the past forecasts of model 0 … completely fails to correct model 1 forecasts", while a response-theory adaptation "produces valid corrections up to 4 d later" (same source; i.e. valid to a 4-day lead). The competing mitigation is time-adaptive training, blending old and new data ([Lang et al. 2020](https://doi.org/10.5194/npg-27-23-2020)).

What we did **not** find: a degradation curve for a gradient-boosted 2 m temperature post-processor after a GFS upgrade — SkyCAST's own upgrade exposure is an open measurement, not a literature number.

### 3.4 Coverage illusions

Conformal prediction guarantees *marginal* coverage under exchangeability and nothing more: it cannot repair a biased centre, and it does not deliver conditional coverage. Under shift the guarantee is bounded, not removed — weighted conformal bounds the coverage gap by a weighted total-variation term ([Barber et al. 2023](https://doi.org/10.1214/23-AOS2276)); adaptive/online variants target long-run coverage under dependence ([Gibbs & Candès 2021, NeurIPS](https://arxiv.org/abs/2106.00170); [Zaffran et al. 2022](https://proceedings.mlr.press/v162/zaffran22a.html)). Asch et al. (2026, ⚠️ preprint) show coverage of three leading probabilistic AI models "can struggle, especially on extreme events", that online conformal converges "within days or weeks", and concede of their own layer: "It only corrects the variance; correcting the bias in tandem could further improve performance." ([Asch et al. 2026](https://arxiv.org/abs/2606.19642)).

Cautions: skill–spread correlation is only a limited reliability diagnostic ([Hopson 2014](https://doi.org/10.1175/MWR-D-12-00111.1)), and the spread–error relation is strongly heteroscedastic — "even for perfectly reliable forecasts the error for a given spread varies considerably in amplitude" ([Van Schaeybroeck & Vannitsem 2016](https://doi.org/10.1175/MWR-D-14-00312.1)).

### 3.5 Geography and regime

ECMWF's guidance lists 2 m temperature error causes no single station's history can learn away: land–sea mask mismatch, radiation on a grid six times coarser applying ocean fluxes over adjacent land; Southern European coastal temperatures have been forecast too low in a Mediterranean heatwave, and the European summer diurnal range underestimated by about 2 °C ([ECMWF Forecast User Guide §9.2.1.1](https://confluence.ecmwf.int/display/FUG/Section+9.2.1.1+Causes+of+errors+in+2m+temperature)).

Regional verification: the largest ERA5 temperature RMSE and bias sit over Iberia, the Mediterranean and the Alps, elevation a leading control ([Velikou et al. 2022](https://doi.org/10.3390/w14040543)); the nearest Portuguese comparison uses NASA POWER *reanalysis*, not NWP, at 14 Alentejo stations ([Rodrigues & Braga 2021](https://doi.org/10.3390/agronomy11061207)).

Portuguese precedent is narrow: a Kalman filter on ECMWF 2 m temperature at 12 Portuguese synoptic stations drove bias to ~0 and improved RMSE "from 10 % up to over 70 %" against raw ECMWF — the paper's overall 2003 range at those 12 stations, not per lead, not multi-year; one heat-wave year, classical filter not machine learning, at 12–33 h ([Libonati et al. 2008](https://doi.org/10.1016/j.atmosres.2007.08.006)). IPMA post-processes operationally: its locality system (updated 7 January 2025) uses ECMWF and AROME forecasts "statistically post-processed, using observations from IPMA's network of surface meteorological stations" at 600+ mainland locations ([IPMA 2025](https://www.ipma.pt/en/media/noticias/news.detail.jsp?y=2025&f=Apps_novo_algoritmo_previsao_tempo.html)); verification is at district capitals against ±2 °C ([IPMA](https://www.ipma.pt/opencms/en/otempo/prev.localidade.hora/prev.verificacao/forecast-verification.jsp)). No peer-reviewed ML/DL post-processing study of short-range NWP 2 m temperature at Portuguese stations was found; the search was limited (three queries, one day), so absence claims are scoped to it. (The 40 % → 25 % coastal discrepancy sometimes quoted here is 10 m **wind**, not temperature ([Zecchetto & Accadia 2014](https://doi.org/10.1002/qj.2315)).)

### 3.6 Works-versus-fails ledger

| # | Claim | Study | Metric | Baseline | Variable | Region | Lead / sample | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | RF beats raw LAMs and MLR | Stachura 2024 | RMSE | raw LAMs, MLR | 2 m T | Poland | 1-yr; ANN 1.25, RF 1.28 °C | Works |
| 2 | Cold tail: all degrade | Stachura 2024 | RMSE | raw, MLR | 2 m T | Poland | T < −5 °C; RF lowest 2.43 | Mixed |
| 3 | MSE U-Net over-smooths | Li 2026 | sharpness | MSE U-Net | CAPE | — | 24 h → 120 h | Fails |
| 4 | HRES beats AI on record-breaking extremes | Zhang 2026 ⚠️ | error; record frequency | HRES | T, wind | global | nearly all leads | Fails (AI NWP) |
| 5 | Probabilistic AI beats IFS ENS, records included | Wessel 2026 ⚠️ | probabilistic | IFS ENS | heat extremes | global land | all leads | Contested |
| 6 | MOS: reliability kept, sharpness lost | Marzban 2006 | formal | perfect prog, RAN | — | — | long projections | Fails (structural) |
| 7 | Old-version training fails to correct | Demaeyer & Vannitsem 2020 | MSE | same-version EVMOS | — | idealised QG | valid to 4 d | Fails |
| 8 | Skill–spread correlation limited; spread–error heteroscedastic | Hopson 2014; Van Schaeybroeck & Vannitsem 2016 | diagnostic skill | ensemble spread | — | — | — | Caution |
| 9 | Coverage bounded; online variants target long-run coverage | Barber 2023; Asch 2026 ⚠️ | coverage | exchangeable | — | — | non-exchangeable | Bounded + works |
| 10 | Iberia/Med/Alps largest error; damped diurnal cycle | Velikou 2022; Lopes 2024 | RMSE, bias | ERA5; station obs | T | Iberia/Med/Alps; global | —; 29,884 GHCN | Works |
| 11 | Kalman filter, 12 Portuguese stations: RMSE reduction 10–70 % | Libonati 2008 | RMSE | raw ECMWF | 2 m T | Portugal | 2003 heat-wave year | Works (classical) |
| 12 | Coastal station lowest skill | Rodrigues & Braga 2021 | skill | NASA POWER reanalysis | T | Alentejo, PT (14 stations) | reanalysis, not NWP | Works (scope) |

### 3.7 SkyCAST's own negative results

**Method failure — overfitting that collapsed off-station (Phase 2, pre-2a).** A configuration at depth 24–27, num_leaves at the grid edge — ≈5.6 training rows per leaf (18.6k leaves on 104k rows; 55k parameters) — scored +14 % on stations it had seen and −9 % to −14 % on those it had not: it memorised stations. Fixed in 2a by station-grouped CV, station normals and the 41-feature set (C4) [first-party, SkyCAST].

**Data/method failure — the 2d null.** GEFS ensemble spread (B4) added nothing: corr(spread_sd, s) = +0.0476 (lead 1 −0.021, lead 2 +0.071); mean s 0.954 °C against mean spread 0.479 °C; coverage by spread quintile 0.783 / 0.793 / 0.796 / 0.838 / 0.788, flat; B1+B2+B3+B4 pinball +5.90 / +5.66 % against the same rows without B4 at +5.94 / +5.67 %, so B4 contributes −0.04 / −0.01 pp. Gate D5 fails; oracles bound the headroom (perfect spread +57.5 / +56.9 %, spread-scaling −21.4 / −14.9 %, worse than rolling-30-day). Phase 2d is complete — a null with no live window, and the counterweight to any spread-based proposal in Chapter 4 [first-party, SkyCAST].

**Evaluation failure — the legacy flag-lift metric.** The old `flag_lift` scored a miss as s > q̂·q_ref, ≈1.0 by construction for a calibrated 0.8-quantile: it measured its own definition. It was replaced by `phase2c_ceiling.flag_lift_vs(s, q_miss, q_hat, tau)`, measuring misses against the fixed q80 baseline (1.4667 / 1.6186, lead 1 / lead 2); on that definition the post-hoc fixed-interval lift for 2d B1+B2+B3+B4 was 2.02× / 1.57×, not a re-score of the old number.

### 3.8 What it means for SkyCAST

The taxonomy — method, data, evaluation, implementation — is the checklist any Chapter 4 proposal must survive; the 2c-B interval variant's G5 stop is an implementation failure, and 2d's null constrains every spread-based idea.

<!--
Round-1 REVISE fixes + fact-check batches 2-3 + judge's Portuguese correction, applied 2026-12-30.
Body word count (incl. tables, "## Chapter 3" through §3.8): 1,500.
Ledger: 12 rows. Merged: Stachura 3->2; geography 3->2; Hopson+Van Schaeybroeck; Barber+Asch.
Dropped: Hemri preface row; Grinsztajn row (kept as §3.1 prose); ECMWF FUG row (kept as §3.5 prose).
Added: Libonati 2008 (row 11). Prose de-duplicated against ledger; §3.7 tightened; every first-party number kept.
§3.7 arithmetic: "~5.6 training rows per leaf (18.6k leaves on 104k rows; 55k parameters)".
Fact-check: Marzban "exceedingly large training sets" quote removed (not in text); Hopson recast as
"skill-spread correlation is only a limited reliability diagnostic"; Lang et al. (2020, NPG 27(1):23-34)
cited for time-adaptive training; Demaeyer & Vannitsem quoted from the paper body, EGU blog dropped;
Zhang = Science Advances 12(18) 2026 eaec1433 primary, arXiv:2508.15724 only as preprint marker;
Wessel scoped to heat extremes; Asch limitation quoted whole as their own layer's limitation;
conformal wording: marginal coverage under exchangeability, gap bounded (not removed) under shift,
adaptive/online variants target long-run coverage under dependence; Van Schaeybroeck & Vannitsem
quoted verbatim; Li et al. scoped to CAPE throughout.
Portuguese: Libonati, Trigo & DaCamara (2008), Atmospheric Research 87(2), 183-197,
doi:10.1016/j.atmosres.2007.08.006 - 12 synoptic stations, 1 Jan-31 Dec 2003, steps 12-33 h,
RMSE 10 % to over 70 % vs raw ECMWF (overall 2003 range, no per-lead breakdown), single heat-wave year,
classical filter not ML. IPMA operational post-processing now cited to the IPMA news item of 20 Jan 2025
(locality system updated 7 Jan 2025; ECMWF + AROME "statistically post-processed, using observations from
IPMA's network of surface meteorological stations"; 600+ mainland locations; method not named);
verification at district capitals against +/-2 C. Marujo (2009) MSc noted but not cited (grey, abstract-only).
Absence claim narrowed to "no peer-reviewed ML/DL post-processing study of short-range NWP 2 m temperature
at Portuguese stations" and scoped to a limited search (three queries, one day).
Not used: Wilson & Vallee (2002/2003) UMOS - the DOI contains unescaped parentheses and angle brackets
that break Markdown link syntax; the mitigation point is already carried by Lang et al. (2020).
Open items: (a) FUG §9.2.1.1 canonical display URL could not be re-resolved (confluence returned
"Service not available", 2026-12-30); fallback is the percent-encoded page-id URL
.../spaces/FUG/pages/673551653/...; (b) ledger cells carry author-year only, no hyperlinks - the links
live in the prose.
-->
