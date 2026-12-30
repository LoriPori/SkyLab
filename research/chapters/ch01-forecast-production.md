## Chapter 1 — Forecast Production and the Post-Processing Substrate: Assimilation, Ensembles, Reforecasts, Previous Runs, and Inter-Model Disagreement as an Input

**Thesis.** A statistical post-processor never sees the atmosphere; it sees the residue of a pipeline. Its ceiling is set by which error sources the pipeline leaves in the numbers it is handed, its training set by what the archive kept. This chapter maps that pipeline, frames inter-model disagreement as an input, records the search, then ends on two structural facts (bias is non-stationary; bias is persistent) and what they mean for SkyCAST.

### 1.1 From observations to an initial state

Data assimilation (DA) combines a short forecast — the *background* — with observations to produce the *analysis* every forecast starts from. ECMWF's medium-range system uses 4D-Var over a 12-hour window. Two details matter. First, in Cy49r1 only the first six hours of the 12-hour window were used for 2 m temperature (⚠️ [IFS Documentation §2.1.4.9, Cy49r1](https://confluence-stage.ecmwf.int/x/aA3zJQ) — staging mirror, confirm against live IFS documentation before publication; the live Cy50r1 page states no such limit). Second, screening is aggressive: only stations between 400 m below and 200 m above the model height enter, station temperatures are adjusted to model orography with a 5.5 K/km lapse rate, departures beyond 7.5 K are discarded, and **no bias correction is applied** — "in many cases the background biases are larger than observation biases" ([IFS Documentation §2A.1.4.9, Cy50r1](https://confluence.ecmwf.int/x/ypclK)).

### 1.2 Where the 2 m value actually comes from

At ECMWF, 2 m temperature is not a model level: it is interpolated between the lowest model level (level 137, ~10 m) and the skin temperature, with weights set by stability and wind speed ([IFS Documentation §2A.1.4.9](https://confluence.ecmwf.int/x/ypclK); [Newsletter 178](https://www.ecmwf.int/en/newsletter/178/earth-system-science/improved-two-metre-temperature-forecasts-2024-upgrade)). Two consequences: the 2 m number inherits the boundary-layer parametrisation's errors — the Cy49r1 documentation flags that "strong surface inversions, particularly over snow, may not be well modelled" (⚠️ Cy49r1 staging mirror) — and any change to the diagnostic is a change to the target variable itself. Cycle 49r1 introduced "a new interpolation method to diagnose 2 m temperatures" ([ECMWF Newsletter 181](https://www.ecmwf.int/node/29214)).

**What a statistical correction can and cannot touch.** Correctable by construction (systematic, state-independent error): mean and lead-dependent bias; seasonal and diurnal-cycle bias; mean station-versus-grid orography offset and mean representativeness offset. Not correctable from the post-processor's inputs: random analysis and observation error; sub-grid terrain, land-surface and coastal effects absent from the grid; stability-dependent 2 m diagnostic error when skin temperature, level-137 temperature, wind and stability are not supplied; and the random component of observation representativeness error.

One coastal caveat: the only coastal-resolution diagnostic we located is for 10 m **winds**, not temperature — normalised discrepancy between the T1279 analysis and ASCAT 12.5 km winds falls from 40 % at 50 km to 25 % at 200 km from the coast ([Zecchetto & Accadia 2014](https://doi.org/10.1002/qj.2315), ⚠️).

### 1.3 Ensemble perturbation, and what spread is

The medium-range ensemble runs 51 forecasts: one unperturbed control and 50 perturbed members, initialised from a 50-member Ensemble of Data Assimilations plus singular-vector perturbations and stochastic perturbations to the model physics during integration ([ECMWF fact sheet](https://www.ecmwf.int/en/about/media-centre/focus/2017/fact-sheet-ensemble-weather-forecasting); [A 50-member EDA](https://www.ecmwf.int/node/18809); [FUG §5.1](https://confluence-stage.ecmwf.int/display/FUG/Section+5.1+Generation+of+the+Ensemble), ⚠️ staging mirror). The design property that makes spread usable: in a perfect ensemble a single member's RMSE is √2 times the ensemble mean's ([FUG §5.1](https://confluence-stage.ecmwf.int/display/FUG/Section+5.1+Generation+of+the+Ensemble), ⚠️). Two corollaries: spread is computed as √(mean variance), not the mean of standard deviations, and finite ensembles need a √(N/(N+1)) correction ([Fortin et al. 2014](https://doi.org/10.1175/JHM-D-14-0008.1); [Leutbecher & Palmer 2008](https://doi.org/10.1016/j.jcp.2007.02.014)). Cycle 49r1 replaced SPPT with SPP, improving near-surface boundary-layer uncertainty and 2 m temperature CRPS by 11 % at day 1 and 2 % at day 10 (northern-hemisphere winter; [Newsletter 181](https://www.ecmwf.int/node/29214)).

### 1.4 The chain a forecast passes through

1. NWP (DA + forecast) — the raw deterministic value and ensemble members.
2. Statistical post-processing (MOS / EMOS / NGR / quantile regression) — a fitted correction, usually per station and lead time.
3. ML residual correction — leftover error conditional on covariates; in SkyCAST, C4 (built; live shadow evaluation, not shipped).
4. Interval calibration — conformal or distributional, turning point forecasts into coverage-targeted intervals, finite-sample guaranteed only under exchangeability; in SkyCAST, 2c-A, a rolling-30-day pooled conformal interval.
5. Presentation — rounding, risk flags, display thresholds (Chapter 5).

### 1.5 The calibration substrate: reforecasts

Any statistical correction needs a matched sample: same model cycle, resolution and lead times, verified against observations. ECMWF produces this by re-running the current model over the previous 20 years on fixed dates: for medium range, every fourth day (1st, 5th, 9th, …, 29th), i.e. about twice a week, 10 perturbed members plus a control ([Newsletter 181](https://www.ecmwf.int/node/29214); [49r1 implementation page](https://confluence.ecmwf.int/pages/viewpage.action?pageId=439585802)). MOS-type corrections are tied to a model cycle: change the cycle and the training distribution moves. In 49r1 the reforecast configuration was itself revised; the higher frequency, ECMWF notes, "benefits skill assessment and the calibration of real-time forecasts" (same source).

### 1.6 Previous runs, and the archive-depth asymmetry

Cheaper than reforecasts is the previous-runs archive: the same valid time forecast by an earlier cycle. Open-Meteo's Previous Runs API exposes `temperature_2m_previous_day1` … `_previous_day7`, i.e. "the value predicted 24 hours before valid time" ([Open-Meteo Previous Runs API](https://open-meteo.com/en/docs/previous-runs-api)) — a direct, zero-cost measure of forecast jumpiness. Depth is asymmetric, and the two archives are distinct: the Previous-Runs archive (most models from January 2024, some later in 2024–2025; GFS 2 m temperature back to March 2021; same source) and the Historical Forecast archive, whose ladder runs GFS 2 m T from 2021-03-23, ICON from 2022-11-24, IFS 0.4° from 2022-11-07, IFS 0.25° from 2024-02-03 ([Open-Meteo Historical Forecast API](https://open-meteo.com/en/docs/historical-forecast-api)). Publication latency — global-model runs typically appear 4–6 h after initialization — affects only the freshest days, not a fixed-offset archive.

The binding limit is SkyCAST's own roughly two-year history, shorter than every rung of the ladder. The shallowest rungs are IFS 0.25° (2024-02-03, ≈2.8 years) and the Previous-Runs archive (most models from January 2024, ≈2.9 years); GFS 2 m temperature (2021-03-23, ≈5.7 years) is the only genuinely long series.

### 1.7 Inter-model disagreement as an input

GFS, ECMWF IFS and ICON are semi-independent opinions — different DA, models, physics — exposed side by side by [Open-Meteo](https://open-meteo.com/en/docs/historical-forecast-api#api-documentation). SkyCAST's C4 already ingests `ecmwf_temp` and `icon_temp` alongside the GFS-derived C0 base [first-party, SkyCAST], so inter-model spread is a computable column today, not a research question. Spread–skill is settled, mature literature: spread is informative *after* calibration ([Fortin et al. 2014](https://doi.org/10.1175/JHM-D-14-0008.1); [Leutbecher & Palmer 2008](https://doi.org/10.1016/j.jcp.2007.02.014); [Roberts & Leutbecher 2024](https://arxiv.org/abs/2410.06162), ⚠️ arXiv preprint). What is not settled is whether multi-model spread at station scale, over a truncated archive, adds skill on top of a bias-corrected GFS base. We did not find a study that answers it (search record §1.8), and we say "not found", not "does not exist".

### 1.8 Search record for the inter-model-spread question

Representative query (WebSearch, search date 2026-12-30): "inter-model spread as calibrated uncertainty station temperature". Outcome: spread–skill theory and ensemble-spread verification are well covered; we located no study evaluating multi-model spread as a *calibrated* uncertainty proxy for station 2 m temperature over a ~2-year mixed-archive sample. Status: a limited search by us, not a literature gap.

### 1.9 Two structural facts

**(1) Bias is non-stationary.** In IFS Cycle 49r1, implemented 12 November 2024, "two-metre temperature is for the first time assimilated in the atmospheric component of the data assimilation system, 4D-Var" ([ECMWF 2024](https://www.ecmwf.int/node/29231); [pre-implementation note](https://www.ecmwf.int/node/29075)). A bias model fitted across that boundary spans a discontinuity in the target variable's own analysis. The AI side is the same: the implementation page is a schedule — joint with IFS Cycle 50r1, late April 2026 ([Implementation of AIFS Single v2](https://confluence.ecmwf.int/x/X9f6J)) — the model card a recorded date, 12 May 2026 ([AIFS Single v2 model card](https://huggingface.co/ecmwf/aifs-single-2.0)); we treat the latter as canonical. Either date leaves AIFS Single v2 a fourth, independent opinion whose own bias regime changed within the same year.

**(2) Bias is persistent in time and across lead times.** Li et al. (2026) report that "the GFS forecast bias is highly persistent over time", and that a model trained on 24 h forecasts can be applied at 120 h ([Li et al. 2026](https://doi.org/10.3390/meteorology5030026)). Hagedorn et al. (2008), over North America, found that "approximately 60 %–80 % of the improvement from calibration resulted from the simple correction of time-averaged bias", and that the past 30 days were adequate for short-lead forecasts while longer leads benefited from more training data ([Hagedorn et al. 2008](https://doi.org/10.1175/2007MWR2410.1)). So most achievable gain is a slow-moving mean bias — exactly what a rolling 30-day correction captures, and what a model-cycle change resets.

### 1.10 What this means for SkyCAST

C0 is the smallest possible instance of fact (2): GFS 2 m temperature plus a rolling 30-day same-hour mean bias, cutoff valid − lead − 3 days [first-party, SkyCAST]. Its benchmark — **+21.0 / +19.4 % skill** [first-party, dev-period, not yet confirmed on the full verification record] — is measured against raw GFS, so it prices in the cheap bias term only. Later chapters are judged against that number, not against persistence. Because C0's bias window is 30 days, it flushes the pre-change regime within ~30 days while mixing the two regimes during that month; C4's 7/30/90-day bias features [first-party, SkyCAST] straddle the discontinuity — a testable prediction for Chapter 5.

<!--
Review status: PASS at round 2/3 (2026-12-30). Non-blocking polish from the reviewer applied at
assembly: §1.2 "mean representativeness offset" / "random component of observation representativeness
error"; §1.6 "SkyCAST's own ~2-year history"; §1.3 restored "stochastic perturbations to the model
physics"; §1.7 added the Open-Meteo link; thesis roadmap wording; §1.8 queries compressed to one.
Open item for final assembly: print canonical full page URLs alongside the two confluence /x/ short
links (IFS §2A.1.4.9, AIFS Single v2).
-->
