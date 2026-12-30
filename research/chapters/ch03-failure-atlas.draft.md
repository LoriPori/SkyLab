<!-- Pre-revision draft, round 1 (as delivered in the Phase 3.1 message, 2026-12-30).
     Saved verbatim for the record before applying the round-1 REVISE fixes.
     Chapter body is verbatim; the reference list and coverage check that accompanied
     it in the message are appended below the horizontal rule. -->

## Chapter 3 — Failure Atlas and Works-versus-Fails Ledger: Extreme Tails, Regime Shifts, Coverage Illusions, and SkyCAST's Own Negative Results

**Thesis.** Chapter 2 collected the gains; this chapter collects the losses, and the losses teach more. Almost every "X fails" in this literature is narrower than it sounds — one metric, one baseline, one variable, one region, one lead, one sample. §3.1–3.5 apply that naming rule to five failure families: architecture ranking, extreme tails, model-upgrade brittleness, coverage illusions, and geography. §3.6 puts both directions in one table. §3.7 turns the same lens on SkyCAST's own three negatives. The purpose is not pessimism: it is that a proposal which cannot survive this taxonomy is not yet a proposal.

### 3.1 Architecture ranking on medium tabular data

Grinsztajn, Oyallon & Varoquaux (2022) compared tree ensembles against deep networks on 45 medium-sized tabular datasets (~10,000 rows each, no time-series structure) and found trees ahead on the majority, attributing the gap to neural networks' difficulty with uninformative features and with data that is not rotationally invariant ([Grinsztajn et al. 2022](https://arxiv.org/abs/2207.08815)). Read correctly this says: trees are a strong default for medium tabular data, and deep-learning advantages appear with categorical embeddings, very large samples, or rotation-sensitive structure. It contains no forecasts, no lead times and no verification, so it is not evidence about weather post-processing — and the inference "deep learning cannot do weather post-processing" is contradicted by the same literature: on Polish synoptic stations, a small ANN reached 1.25 °C RMSE against 1.28 °C for random forests ([Stachura et al. 2024](https://doi.org/10.1002/qj.4613)).

### 3.2 The tails: three mechanisms, usually conflated

**Loss-function smoothing.** MSE trains for the conditional mean, so long-tailed targets get blurred. Li et al. (2026) report that "a standard U-Net can successfully reduce the bulk systematic bias, the generated output remains overly smoothed" — for CAPE, not 2 m temperature, and their remedy is a two-step regression-then-diffusion model ([Li et al. 2026](https://doi.org/10.3390/meteorology5030026)).

**Post-processor degradation in the tail.** Stachura et al. (2024) verified RF, MLR and ANN post-processing of ALARO/AROME/COSMO at Polish synoptic stations on a one-year test set: overall RMSE 1.25 °C (ANN), 1.28 °C (RF), 1.43 °C (MLR) against 1.74–1.98 °C for the raw models. Below −5 °C the error "surges to 3.85 °C and 4.54 °C" for COSMO and AROME, 2.92 °C for MLR, and 2.43 °C for RF ([Stachura et al. 2024](https://doi.org/10.1002/qj.4613)). The ordering survives the tail — RF degrades least among post-processors — but every method degrades. "RF fails at extremes" is the wrong reading; "all post-processors lose accuracy in the cold tail, and RF loses least" is the right one. The structural version of this failure is older than any of these papers: MOS "maintain[s] reliability but loses sharpness and converges to climatology for longer forecast projections", which Marzban, Sandgathe & Kalnay (2006) call "disadvantageous" in ensemble systems "because an MOS-based ensemble forecast system fails to adequately forecast rare events" ([Marzban et al. 2006](https://doi.org/10.1175/MWR3088.1)).

**Extrapolation beyond the training distribution.** Zhang et al. (2025, preprint) find that ECMWF HRES "still consistently outperforms" GraphCast, Pangu-Weather and FuXi on record-breaking heat, cold and wind at nearly all lead times; the AI models underestimate both the frequency and the intensity of records, underpredict hot records and overestimate cold records, "with growing errors for larger record exceedance" ([Zhang et al. 2025](https://arxiv.org/abs/2508.15724)). Scope matters: this is raw AI NWP, so it bounds what an AI *base* can do, not what a residual model on a physics base can do.

And the counter-evidence, which is why this must be a ledger and not a verdict: Wessel et al. (2026, preprint) evaluate *probabilistic* AI forecasts of heat extremes and find they "clearly outperform the ECMWF IFS ensemble, both raw and post-processed, including for record-breaking events, in all regions and at all lead times considered", arguing that many reported AI limitations "stem from unsuitable verification choices, specifically comparing deterministic forecasts that target different quantities" ([Wessel et al. 2026](https://arxiv.org/abs/2610.20519)). If that holds, part of the "AI fails at extremes" result is a verification-construction failure. For SkyCAST the object being scored is an interval, so the question is tail *coverage*, not whether a deterministic mean hits the record.

### 3.3 Model-upgrade brittleness: the one failure with a measured size

The cost is stated plainly: "For most statistical postprocessing schemes used to correct weather forecasts, changes to the forecast model induce a considerable reforecasting effort", and there is "a continuous need to recompute forecasts starting from past initial conditions with the latest model version to avoid a degradation of the postprocessing schemes due to model change" ([Demaeyer & Vannitsem 2020](https://doi.org/10.5194/npg-27-307-2020)). Their idealised demonstration gives the magnitude: an EVMOS trained on the previous model version and applied to the new one loses its benefit entirely — "the benefit of using the EVMOS is lost, and the forecasts are not corrected" ([EGU NPG division summary](https://blogs.egu.eu/divisions/np?p=866)) — while a response-theory correction recovers it. The mitigation catalogue includes time-adaptive sliding-window training, which progressively mixes old forecasts with new ones ([Hemri et al. 2020](https://doi.org/10.5194/npg-27-519-2020)) — structurally what SkyCAST's rolling windows already do. Marzban et al. (2006) add the small-sample twist: after a model change, rare phenomena would need "exceedingly large training sets mapping the 'new' model to the observations" ([Marzban et al. 2006](https://doi.org/10.1175/MWR3088.1)).

What we did **not** find: a published degradation curve for a gradient-boosted 2 m temperature post-processor after a GFS upgrade. The nearest quantitative evidence is Demaeyer & Vannitsem's idealised result. SkyCAST's own upgrade exposure is therefore an open measurement, not a literature number.

### 3.4 Coverage illusions

Conformal prediction guarantees *marginal* coverage under exchangeability and nothing more: it cannot repair a biased centre, and it does not deliver conditional coverage. When calibration and test data are dependent or the distribution shifts, coverage can drift — Barber, Candès, Ramdas & Tibshirani (2023) bound how much, as a function of the shift ([Barber et al. 2023](https://doi.org/10.1214/23-AOS2276)). The response in the literature is weighted and adaptive variants ([Gibbs & Candès 2021](https://arxiv.org/abs/2106.00170); [Zaffran et al. 2022](https://proceedings.mlr.press/v162/zaffran22a.html)) and online updates with delayed feedback: Asch et al. (2026, preprint) report convergence "within days or weeks" and argue that correcting the bias in tandem "could further improve performance" ([Asch et al. 2026](https://arxiv.org/abs/2606.19642)).

Two further illusions. A reliability fix can cost information: Hopson (2014) shows post-processing can drive spread–error reliability close to perfect while making the spread itself less informative about the error ([Hopson 2014](https://doi.org/10.1175/MWR-D-12-00111.1)). And spread–error is heteroscedastic, so no single slope holds across the year or the lead range ([Van Schaeybroeck & Vannitsem 2016](https://doi.org/10.1175/MWR-D-14-00312.1)). The score that exposes all of this is a proper one — CRPS or the log score, not RMSE plus a coverage percentage ([Gneiting & Raftery 2007](https://doi.org/10.1198/016214506000001437)).

### 3.5 Geography and regime

ECMWF's own guidance lists 2 m temperature error causes that no single station's history can teach away: land–sea mask mismatch, radiation computed on a grid six times coarser applying ocean fluxes over adjacent land, slope aspect and cold overnight errors in rugged terrain; it records that "forecast Southern European coastal temperatures have been observed, at times, to be too low during a Mediterranean heatwave" and that the European summer diurnal range is underestimated by about 2 °C ([ECMWF Forecast User Guide §9.2.1.1](https://confluence.ecmwf.int/spaces/FUG/pages/673551653/Section%2B9.2.1.1%2BCauses%2Bof%2Berrors%2Bin%2B2m%2Btemperature)).

Regional verification agrees on where the error concentrates: the largest ERA5 temperature RMSE and bias sit over Iberia, the Mediterranean and the Alps, with elevation a leading control ([Velikou et al. 2022](https://doi.org/10.3390/w14040543)); a 29,884-station GHCN verification finds a damped diurnal cycle, TMAX underestimated and TMIN overestimated ([Lopes et al. 2024](https://doi.org/10.3390/atmos15010093)) — a global, Europe-weighted station study, not a Portuguese one. The nearest Portuguese evidence compares NASA POWER *reanalysis* (not NWP forecasts) with 14 Alentejo stations and finds the most coastal station has the lowest skill, with distance to sea controlling diurnal amplitude ([Rodrigues & Braga 2021](https://doi.org/10.3390/agronomy11061207)). The only local forecast benchmark we located is IPMA's district-capital verification, which scores against a ±2 °C tolerance ([IPMA](https://www.ipma.pt/opencms/en/otempo/prev.localidade.hora/prev.verificacao/forecast-verification.jsp)). No Portuguese-station 2 m temperature forecast-verification or post-processing study was found; Iberian and coastal statements in this report are therefore mechanism-based expectations, not replicated local results. (The 40 % → 25 % coastal discrepancy often quoted in this context is 10 m **wind**, not temperature ([Zecchetto & Accadia 2014](https://doi.org/10.1002/qj.2315)).)

### 3.6 Works-versus-fails ledger

| # | Claim | Study | Metric | Baseline | Variable | Region | Lead / sample | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | Trees beat deep nets on medium tabular data | Grinsztajn et al. 2022 | accuracy | deep networks | generic tabular | — | 45 datasets, ~10k rows, no time series | Works (not weather) |
| 2 | RF post-processing beats raw LAMs and MLR | Stachura et al. 2024 | RMSE | raw ALARO/AROME/COSMO, MLR | 2 m T | Poland, synoptic | 1-year test set | Works |
| 3 | A neural net slightly beats RF | Stachura et al. 2024 | RMSE | RF | 2 m T | Poland | 1-year test set | Mixed (1.25 vs 1.28 °C) |
| 4 | Every post-processor degrades in the cold tail | Stachura et al. 2024 | RMSE | raw, MLR, ANN | 2 m T | Poland | T < −5 °C | Mixed (RF worst 2.43 °C) |
| 5 | MSE-trained U-Net over-smooths | Li et al. 2026 | MSE / sharpness | CorrDiff | CAPE | — | trained 24 h → applied 120 h | Fails (deterministic baseline) |
| 6 | HRES beats AI on record-breaking extremes | Zhang et al. 2025 | error; record freq. & intensity | ECMWF HRES | T, wind | global | nearly all leads | Fails (raw AI NWP) |
| 7 | Probabilistic AI beats IFS ENS, records included | Wessel et al. 2026 | probabilistic | IFS ENS, raw + post-processed | heat extremes | global land | all leads | Contested (preprint) |
| 8 | MOS keeps reliability, loses sharpness, fails rare events | Marzban et al. 2006 | formal analysis | perfect prog, RAN | — | — | long projections | Fails (structural) |
| 9 | Post-processor trained on the old version loses its benefit | Demaeyer & Vannitsem 2020 | MSE | same-version-trained EVMOS | — | idealised QG | effective to 3–4 d | Fails |
| 10 | Time-adaptive training mitigates the shift | Hemri et al. 2020 | — | static training | — | — | — | Works (mitigation) |
| 11 | Perfect reliability can flatten spread's information | Hopson 2014 | reliability, spread–error | raw ensemble | — | — | — | Mixed |
| 12 | Spread–error relation is heteroscedastic | Van Schaeybroeck & Vannitsem 2016 | — | constant-slope assumption | — | — | — | Fails (assumption) |
| 13 | Conformal coverage drifts under shift, with bounds | Barber et al. 2023 | coverage | exchangeable case | — | — | non-exchangeable data | Bounds, not "fails" |
| 14 | Online conformal adapts within days–weeks | Asch et al. 2026 | coverage | static conformal | — | — | — | Works (preprint) |
| 15 | S. European coastal T too low during a Med heatwave | ECMWF FUG §9.2.1.1 | — | observations | 2 m T | Mediterranean coast | — | Hypothesis (mechanism) |
| 16 | Iberia / Med / Alps carry the largest error | Velikou et al. 2022 | RMSE, bias | ERA5 vs stations | T | Iberia, Med, Alps | — | Works |
| 17 | Damped diurnal cycle (TMAX low, TMIN high) | Lopes et al. 2024 | TMAX/TMIN bias | 29,884 GHCN stations | T | global, Europe-weighted | — | Works |
| 18 | Coastal station has the lowest skill | Rodrigues & Braga 2021 | skill | 14 Alentejo stations | T | Alentejo, PT | reanalysis, not NWP | Works (scope-limited) |

" — " = not applicable or not stated in the source as we read it.

### 3.7 SkyCAST's own negative results

**Method failure — overfitting that collapsed off-station (Phase 2, pre-2a).** A configuration with 18.6k leaves and 55k parameters on 104k rows (~0.18 parameters per row), depth 24–27, num_leaves at the edge of the grid, scored +14 % on stations it had seen and −9 % to −14 % on stations it had not: the model memorised stations. Fixed in 2a by grouped cross-validation by station for early stopping and config selection, station normals, and the 41-feature set that became C4 [first-party, SkyCAST].

**Data/method failure — the 2d null.** GEFS ensemble spread (B4) added nothing: corr(spread_sd, s) = +0.0476 (lead 1 −0.021, lead 2 +0.071); mean s 0.954 °C against mean spread 0.479 °C (underdispersed); coverage by spread quintile 0.783 / 0.793 / 0.796 / 0.838 / 0.788, i.e. flat; B1+B2+B3+B4 pinball +5.90 / +5.66 % against the same rows without B4 at +5.94 / +5.67 %, so B4 contributes −0.04 / −0.01 pp. Gate D5 fails; the oracles bound the headroom (perfect spread +57.5 / +56.9 %, spread-scaling −21.4 / −14.9 %, worse than the rolling 30-day baseline). Phase 2d is complete: a null with no live window [first-party, SkyCAST]. This is the honest counterweight to any spread-based proposal in Chapter 4.

**Evaluation failure — the legacy flag-lift metric.** The old `flag_lift` scored a miss as s > q̂·q_ref, which is ≈1.0 by construction for a calibrated 0.8-quantile: it was measuring its own definition. It was replaced by `phase2c_ceiling.flag_lift_vs(s, q_miss, q_hat, tau)`, which measures misses against the shipped fixed q80 (1.4667 / 1.6186); on that definition the post-hoc fixed-interval lift for 2d B1+B2+B3+B4 was 2.02× / 1.57×, and this is not a re-score of the old number [first-party, SkyCAST]. Separately, 2c-B, the alternative interval variant, was stopped by a G5 failure; only 2c-A proceeds [first-party, SkyCAST].

### 3.8 What it means for SkyCAST

The taxonomy — method, data, evaluation, implementation — is the checklist any Chapter 4 proposal must survive, and 2d's null specifically constrains every spread-based idea.

---

## New sources (as delivered)

1. Stachura, G., Ustrnul, Z., Sekuła, P., Bochenek, B., Kolonko, M. & Szczęch-Gajewska, M. (2024). Machine learning based post-processing of model-derived near-surface air temperature – A multimodel approach. *QJRMS* 150(759), 618–631. https://doi.org/10.1002/qj.4613 — Poland; ALARO/AROME/COSMO; RF vs MLR vs ANN; 1-year test set.
2. Grinsztajn, L., Oyallon, E. & Varoquaux, G. (2022). Why do tree-based models still outperform deep learning on typical tabular data? arXiv:2207.08815 — general tabular only.
3. Zhang, Z., Fischer, E., Zscheischler, J. & Engelke, S. (2025). Numerical models outperform AI weather forecasts of record-breaking extremes. arXiv:2508.15724 — preprint; journal version Science Advances, doi:10.1126/sciadv.aec1433.
4. Wessel, J. B., Spuler, F., Ferro, C. A. T., Kretschmer, M. & Sippel, S. (2026). Probabilistic AI models outperform numerical weather prediction models on record breaking heat extremes. arXiv:2610.20519 — preprint, 14 Oct 2026.
5. Hemri, S., Lerch, S., Taillardat, M., Vannitsem, S. & Wilks, D. S. (2020). Preface: Advances in post-processing and blending of deterministic and ensemble forecasts. *Nonlin. Processes Geophys.* 27, 519–521. https://doi.org/10.5194/npg-27-519-2020
6. Demaeyer, J. & Vannitsem, S. (2020). NPG Paper of the Month summary (EGU Nonlinear Processes blog). https://blogs.egu.eu/divisions/np?p=866

Correction recorded: Marzban, Sandgathe & Kalnay (2006) is "MOS, Perfect Prog, and Reanalysis", *Mon. Wea. Rev.* 134(2), 657–663, https://doi.org/10.1175/MWR3088.1.

## Ledger coverage check (as delivered)

18 literature claims: Works 7 (rows 1, 2, 10, 14, 16, 17, 18) · Fails 5 (5, 6, 8, 9, 12) · Mixed 3 (3, 4, 11) · Contested 1 (7) · Bounds-not-fails 1 (13) · Hypothesis 1 (15). Plus 3 first-party negatives.

## Sourcing notes (as delivered)

1. One brief quote (Stachura, "poor performance of RF for extreme temperature ranges…") could not be verified and was replaced with the cold-tail RMSE sentence.
2. Lopes et al. (2024) scoped as global, Europe-weighted; the "~1 °C overestimate" sentence not used.
3. Zecchetto & Accadia (2014) appears only as an explicit wind-not-temperature disclaimer.
4. Zhu 2025 thesis omitted; no architecture-ranking-flips claim.
5. Conformal wording follows the judge's ruling.
6. Two "we did not find" claims (LightGBM upgrade degradation curve; Portuguese-station forecast verification).
7. First-party numbers labelled `[first-party, SkyCAST]`, never described as shipped or live.
