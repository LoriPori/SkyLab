"""Phase 2c-0 — offline ceiling and feature-block power study on 2c-dev.

Protocol: docs/model/forecast-phase2b-protocol.md §2c.6, §2c.7, §2c.8.
No live data; 2c-dev (2026-07-01 -> 2026-12-21, 19 stations, daily mean,
observed >= 6 h, forecast >= 18 h) is a contaminated development set used
only to decide whether 2c-B is worth a live window.

For a symmetric central interval [y_hat - q, y_hat + q] with s = |y - y_hat|:
    IS_alpha = 2 q + (2 / alpha) * max(s - q, 0)
    pinball_0.8(s, q) = 0.8 (s - q) if s >= q else 0.2 (q - s)
so both scores depend only on s and q.

Outputs: ml/artifacts_2c/ceiling.json and a section in
docs/model/forecast-phase2c-report.md.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from fetch import LAG_DAYS
from phase2c_intervals import (ALPHA_PRIMARY, DEV_END, DEV_START,
                               MIN_SCORES, STATIC_Q, WINDOW_DAYS,
                               dev_scores, order_statistic)

ROOT = Path(__file__).parent
DATASET_2A = ROOT / "data" / "dataset_2a.parquet"
ARTIFACTS = ROOT / "artifacts_2c"
CEILING = ARTIFACTS / "ceiling.json"
SEED = 42
N_BOOT = 4000
BLOCK = 7
ALPHA_PINBALL = 0.8
SIGNIFICANCE = 0.05
POWER = 0.80
SEED_START = date(2026, 4, 1)   # verified history before 2c-dev, for warm-up

B1 = ["b1_s_lag1", "b1_s_lag2", "b1_s_lag3", "b1_s_7d",
      "b1_pooled_last", "b1_miss_run"]
B2 = ["b2_bias_abs", "b2_n_h", "b2_bias_missing", "b2_wind", "b2_cloud",
      "b2_rh", "b2_jumpiness", "b2_doy_sin", "b2_doy_cos"]
B3 = ["b3_loo_last", "b3_loo_3d_change"]
BLOCKS = {"B1": B1, "B1+B2": B1 + B2, "B1+B2+B3": B1 + B2 + B3}
LGBM_PARAMS = {
    "objective": "quantile", "alpha": ALPHA_PINBALL,
    "num_leaves": 15, "min_data_in_leaf": 200, "learning_rate": 0.05,
    "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1,
    "seed": SEED, "deterministic": True, "num_threads": 4, "verbosity": -1,
}
MAX_ROUNDS = 400
EARLY_STOP = 50


def pinball(s, q, alpha=ALPHA_PINBALL):
    """Pinball loss of the upper alpha-quantile of the absolute score s."""
    diff = np.asarray(s, dtype="float64") - np.asarray(q, dtype="float64")
    return np.where(diff >= 0, alpha * diff, (alpha - 1.0) * diff)


def interval_score(s, q, alpha=ALPHA_PRIMARY):
    """IS of the symmetric interval [y_hat - q, y_hat + q]."""
    diff = np.asarray(s, dtype="float64") - np.asarray(q, dtype="float64")
    return 2.0 * np.asarray(q, dtype="float64") + (2.0 / alpha) * np.maximum(diff, 0.0)


def moving_block_ci(daily_diff, n_boot=N_BOOT, block=BLOCK, seed=SEED):
    """7-day moving-block bootstrap CI and sd of the mean paired daily diff."""
    values = np.asarray(daily_diff, dtype="float64")
    n = len(values)
    if n == 0:
        return {"lo": None, "hi": None, "sd": None}
    rng = np.random.default_rng(seed)
    starts = rng.integers(0, max(1, n - block + 1), size=(n_boot, math.ceil(n / block) + 1))
    means = np.empty(n_boot)
    for i in range(n_boot):
        idx = (starts[i, :, None] + np.arange(block)[None, :]).ravel()
        means[i] = values[idx % n].mean()
    return {
        "lo": round(float(np.quantile(means, 0.025)), 5),
        "hi": round(float(np.quantile(means, 0.975)), 5),
        "sd": round(float(np.std(means)), 5),
    }


def mde_pct(baseline_daily, diff_daily, n_boot=N_BOOT):
    """Minimum detectable effect at 80 % power, alpha = 0.05, as % of baseline."""
    boot = moving_block_ci(diff_daily, n_boot=n_boot)
    if not boot["sd"]:
        return None
    z = 1.9599639845 + 0.8416212336   # 97.5 % + 80 % power
    return round(100.0 * z * boot["sd"] / float(np.mean(baseline_daily)), 2)


def ridge_predict(X_train, y_train, X_pred, lam=1.0):
    """Standardised ridge on log(s/q_ref + 0.05) -> q̂ in q_ref units."""
    X = np.asarray(X_train, dtype="float64")
    X = np.nan_to_num(X, nan=0.0, posinf=0.0, neginf=0.0)
    mean = X.mean(axis=0)
    std = np.maximum(X.std(axis=0), 1e-6)
    Z = np.column_stack([np.ones(len(X)), (X - mean) / std])
    penalty = lam * len(X) * np.eye(Z.shape[1])
    penalty[0, 0] = 0.0
    weights = np.linalg.solve(Z.T @ Z + penalty, Z.T @ np.asarray(y_train, dtype="float64"))
    P = np.asarray(X_pred, dtype="float64")
    P = np.nan_to_num(P, nan=0.0, posinf=0.0, neginf=0.0)
    W = np.column_stack([np.ones(len(P)), (P - mean) / std])
    return np.exp(np.clip(W @ weights, -10.0, 10.0))


def ridge_calibrated(X_train, target_train, X_pred):
    """Ridge + one scalar factor to turn the log-mean into the 0.8 quantile.

    The factor is the 0.8 quantile of s / q̂ on the training stations only, so
    the held-out station never influences the calibration (§2c.7 leakage rule).
    """
    y = np.log(np.asarray(target_train, dtype="float64") + 0.05)
    fit = ridge_predict(X_train, y, X_train)
    ratio = np.asarray(target_train, dtype="float64") / np.maximum(fit, 1e-3)
    factor = order_statistic(ratio, 1.0 - ALPHA_PINBALL) or 1.0
    pred = ridge_predict(X_train, y, X_pred)
    return np.clip(pred * factor, 0.0, 3.0), factor


def lgbm_predict(X_train, y_train, X_pred, eval_x=None, eval_y=None):
    """LightGBM quantile alpha=0.8 with early stopping on a station fold."""
    data = lgb.Dataset(np.asarray(X_train, dtype="float64"), label=np.asarray(y_train, dtype="float64"),
                       free_raw_data=False)
    valid = (lgb.Dataset(np.asarray(eval_x, dtype="float64"),
                         label=np.asarray(eval_y, dtype="float64"), reference=data)
             if eval_x is not None and len(eval_x) else None)
    booster = lgb.train(LGBM_PARAMS, data, num_boost_round=MAX_ROUNDS,
                        valid_sets=[valid] if valid is not None else None,
                        callbacks=[lgb.early_stopping(EARLY_STOP, verbose=False)] if valid is not None else None)
    rounds = booster.best_iteration if valid is not None else MAX_ROUNDS
    return np.clip(booster.predict(np.asarray(X_pred, dtype="float64"),
                                   num_iteration=rounds), 0.0, 3.0), rounds


def daily_b2(start=DEV_START, end=DEV_END):
    """Aggregate forecast-state features from dataset_2a dev2 to local days."""
    from phase2c_intervals import local_day
    frame = pd.read_parquet(DATASET_2A, columns=[
        "station_id", "lead", "valid_time", "partition", "bias_30d_hour",
        "n_h", "bias_missing", "gfs_wind_speed", "gfs_cloud", "gfs_rh",
        "jumpiness"])
    frame = frame[frame["partition"] == "dev2"].copy()
    frame["date"] = local_day(frame["valid_time"])
    frame = frame[(frame["date"] >= start) & (frame["date"] <= end)]
    frame["bias_abs"] = frame["bias_30d_hour"].abs()
    frame["bias_missing"] = frame["bias_missing"].astype("float64")
    agg = frame.groupby(["station_id", "lead", "date"]).agg(
        n=("gfs_rh", "count"),
        b2_bias_abs=("bias_abs", "mean"),
        b2_n_h=("n_h", "mean"),
        b2_bias_missing=("bias_missing", "mean"),
        b2_wind=("gfs_wind_speed", "mean"),
        b2_cloud=("gfs_cloud", "mean"),
        b2_rh=("gfs_rh", "mean"),
        b2_jumpiness=("jumpiness", "mean"),
    ).reset_index()
    agg = agg[agg["n"] >= 6].drop(columns="n")
    doy = pd.to_datetime(agg["date"]).dt.day_of_year.to_numpy()
    agg["b2_doy_sin"] = np.sin(2.0 * math.pi * doy / 365.25)
    agg["b2_doy_cos"] = np.cos(2.0 * math.pi * doy / 365.25)
    return agg


def rolling_q_for_day(day_map, cutoff, window=WINDOW_DAYS, exclude=None):
    """Pooled 30-day conformal q for a valid day, using scores <= cutoff."""
    pool = []
    dates = sorted(d for d in day_map if d <= cutoff)[-window:]
    for current in dates:
        for sid, value in day_map[current].items():
            if sid != exclude:
                pool.append(value)
    n = len(pool)
    if n < MIN_SCORES:
        return None, n
    return order_statistic(pool, ALPHA_PRIMARY), n


def build_features(scores, b2, q_ref, start=DEV_START, end=DEV_END):
    """One row per station x lead x local day, with B1/B2/B3 and rolling q."""
    day_scores = {lead: scores[scores["lead"] == lead] for lead in (1, 2)}
    stations = sorted(scores["station_id"].unique())
    by_day = {lead: {d: dict(zip(g["station_id"], g["s"]))
                     for d, g in day_scores[lead].groupby("date")}
              for lead in (1, 2)}
    by_station = {(lead, sid): dict(zip(g["date"], g["s"]))
                  for lead in (1, 2)
                  for sid, g in day_scores[lead].groupby("station_id")}
    b2_map = {(int(r.lead), r.station_id, r.date): r
              for r in b2.itertuples(index=False)}
    rows = []
    for lead in (1, 2):
        q0 = q_ref[lead]
        for current in sorted(d for d in by_day[lead] if start <= d <= end):
            cutoff = current - timedelta(days=lead + LAG_DAYS)
            q_day, n_win = rolling_q_for_day(by_day[lead], cutoff)
            if q_day is None:
                continue
            pooled_last = by_day[lead].get(cutoff, {})
            loo3 = cutoff - timedelta(days=3)
            for sid in stations:
                day_vals = by_day[lead].get(current, {})
                if sid not in day_vals:
                    continue
                s = day_vals[sid]
                hist = by_station[(lead, sid)]
                recent = sorted(d for d in hist if d <= cutoff)
                lag = [hist.get(cutoff - timedelta(days=k), q0) for k in (0, 1, 2)]
                last7 = [hist[d] for d in recent[-7:]]
                miss_run = 0
                for k in range(3):
                    value = hist.get(cutoff - timedelta(days=k))
                    if value is not None and value > q0:
                        miss_run += 1
                    else:
                        break
                others = [v for k, v in pooled_last.items() if k != sid]
                others3 = [v for k, v in by_day[lead].get(loo3, {}).items() if k != sid]
                loo_last = float(np.mean(others)) if others else float(np.mean(list(pooled_last.values()) or [q0]))
                loo_change = loo_last - (float(np.mean(others3)) if others3 else loo_last)
                row = {
                    "date": current, "station_id": sid, "lead": lead,
                    "s": float(s), "q_ref": float(q0), "q_rolling": float(q_day),
                    "n_window": int(n_win), "target": float(s / q0),
                    "b1_s_lag1": float(lag[0]), "b1_s_lag2": float(lag[1]),
                    "b1_s_lag3": float(lag[2]),
                    "b1_s_7d": float(np.mean(last7)) if last7 else q0,
                    "b1_pooled_last": loo_last, "b1_miss_run": float(miss_run),
                    "b3_loo_last": loo_last, "b3_loo_3d_change": loo_change,
                }
                b2_row = b2_map.get((lead, sid, current))
                for name in B2:
                    row[name] = (float(getattr(b2_row, name))
                                 if b2_row is not None and not pd.isna(getattr(b2_row, name))
                                 else np.nan)
                rows.append(row)
    return pd.DataFrame(rows)


def fit_predict_fold(frame, held_out, columns, model):
    """LOSO fit on 18 stations, predict the 19th; ridge or lgbm."""
    train = frame[frame["station_id"] != held_out]
    test = frame[frame["station_id"] == held_out]
    X_train = train[columns].to_numpy(dtype="float64")
    X_test = test[columns].to_numpy(dtype="float64")
    target = train["target"].to_numpy(dtype="float64")
    if model == "ridge":
        return ridge_calibrated(X_train, target, X_test)
    # LightGBM quantile targets s/q_ref directly (linear, not log).
    # Early stopping on one internal training station (no held-out leakage).
    val_station = sorted(train["station_id"].unique())[0]
    val_mask = train["station_id"].to_numpy() == val_station
    fit_mask = ~val_mask
    pred, rounds = lgbm_predict(
        X_train[fit_mask], target[fit_mask], X_test,
        eval_x=X_train[val_mask], eval_y=target[val_mask])
    return pred, rounds


def decile_coverage(frame, q_hat):
    """Coverage by predicted-risk decile of q_hat (q_ref units)."""
    s = frame["s"].to_numpy(dtype="float64")
    q = np.asarray(q_hat, dtype="float64") * frame["q_ref"].to_numpy(dtype="float64")
    covered = (s <= q).astype("float64")
    ranks = pd.qcut(pd.Series(q).rank(method="first"), 10, labels=False)
    out = {}
    for decile in range(10):
        mask = (ranks.to_numpy() == decile)
        if mask.any():
            out[str(decile)] = round(float(covered[mask].mean()), 4)
    return out


def flag_lift(frame, q_hat, tau):
    """LEGACY (2c-0/2d only): miss rate among flagged vs unflagged against q_hat itself.

    Kept only to reproduce the 2c-0 and 2d artifacts. A miss is s > q_hat*q_ref
    (the model's own adaptive width), so a calibrated conditional 0.8-quantile
    has P(s > q_hat) = 0.20 in every decile and the lift is 1.0 by construction
    — it can only exceed 1.5 by under-covering the flagged days. Fixed in 2e
    by `flag_lift_vs` (protocol §2e.2).
    """
    s = frame["s"].to_numpy(dtype="float64")
    q = np.asarray(q_hat, dtype="float64") * frame["q_ref"].to_numpy(dtype="float64")
    miss = s > q
    flag = np.asarray(q_hat, dtype="float64") >= tau
    hit = float(miss[flag].mean()) if flag.any() else 0.0
    rest = float(miss[~flag].mean()) if (~flag).any() else 0.0
    return round(hit / rest, 3) if rest > 0 else None


def flag_lift_vs(s, q_miss, q_hat, tau):
    """Corrected flag lift (2e, §2e.2): miss = s > q_miss, the SHIPPED interval.

    Miss rate among flagged (q_hat >= tau) / miss rate among unflagged, where
    the interval that can miss is `q_miss` (the static 2c-A 80 % half-width),
    not the model's own adaptive width.
    """
    s = np.asarray(s, dtype="float64")
    miss = s > np.asarray(q_miss, dtype="float64")
    flag = np.asarray(q_hat, dtype="float64") >= tau
    hit = float(miss[flag].mean()) if flag.any() else 0.0
    rest = float(miss[~flag].mean()) if (~flag).any() else 0.0
    return round(hit / rest, 3) if rest > 0 else None


def evaluate_lead(frame, lead, columns, model, q_ref):
    """LOSO predictions + G1-G5 for one lead, block set and model."""
    stations = sorted(frame["station_id"].unique())
    frames, preds, rounds = [], [], []
    for sid in stations:
        part = frame[frame["station_id"] == sid].copy()
        pred, r = fit_predict_fold(frame, sid, columns, model)
        part["q_hat"] = np.clip(pred, 0.0, 3.0)
        frames.append(part)
        if model == "lgbm":
            rounds.append(r)
    pred = pd.concat(frames, ignore_index=True)
    q = np.clip(pred["q_hat"].to_numpy(dtype="float64") * q_ref, 0.0, 3.0 * q_ref)
    rolling = pred["q_rolling"].to_numpy(dtype="float64")
    s = pred["s"].to_numpy(dtype="float64")
    pin = pinball(s, q)
    pin_base = pinball(s, rolling)
    is_ = interval_score(s, q)
    is_base = interval_score(s, rolling)
    daily = pd.DataFrame({"date": pred["date"], "pin": pin, "pin_base": pin_base,
                          "is": is_, "is_base": is_base, "q_hat": pred["q_hat"],
                          "s": s, "q": q})
    daily_mean = daily.groupby("date").mean(numeric_only=True).sort_index()
    pin_diff = (daily_mean["pin"] - daily_mean["pin_base"]).to_numpy()
    is_diff = (daily_mean["is"] - daily_mean["is_base"]).to_numpy()
    boot = moving_block_ci(pin_diff)
    tau = round(float(np.quantile(pred["q_hat"], 0.90)), 4)
    # G4: dropping any one station keeps the pinball improvement > 0
    stab = []
    for sid in stations:
        mask = pred["station_id"].to_numpy() != sid
        stab.append(float(pinball(s[mask], q[mask]).mean() - pinball(s[mask], rolling[mask]).mean()))
    g4_failures = sum(1 for value in stab if value >= 0)
    g4_stable = g4_failures <= 1
    # G5: easy days = bottom half of predicted risk (q_hat); IS gain >= -1 %
    median = float(np.median(pred["q_hat"]))
    easy = pred["q_hat"].to_numpy() <= median
    easy_gain = 100.0 * (1.0 - is_[easy].mean() / is_base[easy].mean())
    lift = flag_lift(pred, pred["q_hat"].to_numpy(), tau)
    gates = {
        "G1_pinball_ci_excludes_zero": bool(boot["hi"] is not None and boot["hi"] < 0),
        "G2_same_sign_both_leads": None,   # filled in run_ceiling
        "G3_is_gain_ge_2pct": bool(100.0 * (1.0 - is_.mean() / is_base.mean()) >= 2.0),
        "G4_loso_stability_18_of_19": bool(g4_stable),
        "G5_easy_days_and_flag_lift": bool(easy_gain >= -1.0 and lift is not None and lift >= 1.5),
    }
    return {
        "n": int(len(pred)), "days": int(len(daily_mean)),
        "pinball": round(float(pin.mean()), 5),
        "pinball_rolling": round(float(pin_base.mean()), 5),
        "pinball_improvement_pct": round(100.0 * (1.0 - pin.mean() / pin_base.mean()), 2),
        "is": round(float(is_.mean()), 5),
        "is_rolling": round(float(is_base.mean()), 5),
        "is_gain_pct": round(100.0 * (1.0 - is_.mean() / is_base.mean()), 2),
        "pinball_daily_diff_ci": boot,
        "is_daily_diff_ci": moving_block_ci(is_diff),
        "mde_is_pct": mde_pct(daily_mean["is_base"].to_numpy(), is_diff),
        "coverage_by_decile": decile_coverage(pred, pred["q_hat"].to_numpy()),
        "tau": tau, "flag_lift": lift, "easy_day_is_gain_pct": round(float(easy_gain), 2),
        "g4_loso_stable_folds": int(19 - g4_failures),
        "mean_lgbm_rounds": round(float(np.mean([r for r in rounds if r])), 1)
        if any(rounds) else None,
        "gates": gates,
    }


def run_ceiling(path=CEILING):
    """Compute oracles, B1-B3 LOSO ceiling and the 2c-B go/no-go decision."""
    static = json.loads(STATIC_Q.read_text(encoding="utf-8"))
    q_ref = {lead: float(static["rolling_30d"][f"lead{lead}"]["q_ref"])
             for lead in (1, 2)}
    scores = dev_scores(SEED_START, DEV_END)
    b2 = daily_b2(DEV_START, DEV_END)
    frame = build_features(scores, b2, q_ref)
    artifact = {
        "frozen": date.today().isoformat(),
        "protocol": "docs/model/forecast-phase2b-protocol.md Part II (2c.6, 2c.7, 2c.8)",
        "window": {"start": DEV_START.isoformat(), "end": DEV_END.isoformat(),
                   "stations": 19, "seed_start": SEED_START.isoformat()},
        "target": "daily mean, station x lead x local day; s = |y - y_hat|",
        "min_obs_hours": 6, "min_forecast_hours": 18,
        "q_ref": {f"lead{k}": v for k, v in q_ref.items()},
        "bootstrap": {"block": BLOCK, "n_boot": N_BOOT, "seed": SEED,
                      "alpha": SIGNIFICANCE, "power": POWER},
        "feature_blocks": BLOCKS,
        "oracles": {}, "rolling": {}, "blocks": {}, "power": {},
        "decision": {},
    }
    oracles = {}
    for lead in (1, 2):
        part = frame[(frame["lead"] == lead)].reset_index(drop=True)
        s = part["s"].to_numpy(dtype="float64")
        rolling = part["q_rolling"].to_numpy(dtype="float64")
        oracle_day = part.groupby("date")["s"].transform("mean").to_numpy(dtype="float64")
        is_base = interval_score(s, rolling)
        pin_base = pinball(s, rolling)
        artifact["rolling"][f"lead{lead}"] = {
            "n": int(len(part)), "days": int(part["date"].nunique()),
            "pinball": round(float(pin_base.mean()), 5),
            "is": round(float(is_base.mean()), 5),
            "q_mean": round(float(rolling.mean()), 4),
        }
        oracles[lead] = {
            "station_day": {
                "is": round(float(interval_score(s, s).mean()), 5),
                "is_gain_pct": round(100.0 * (1.0 - interval_score(s, s).mean() / is_base.mean()), 2),
                "pinball": round(float(pinball(s, s).mean()), 5),
            },
            "day_factor": {
                "is": round(float(interval_score(s, oracle_day).mean()), 5),
                "is_gain_pct": round(100.0 * (1.0 - interval_score(s, oracle_day).mean() / is_base.mean()), 2),
                "pinball": round(float(pinball(s, oracle_day).mean()), 5),
            },
        }
        artifact["oracles"][f"lead{lead}"] = oracles[lead]
    for block_name, columns in BLOCKS.items():
        artifact["blocks"][block_name] = {}
        for lead in (1, 2):
            part = frame[(frame["lead"] == lead)].reset_index(drop=True)
            artifact["blocks"][block_name][f"lead{lead}"] = {}
            for model in ("ridge", "lgbm"):
                artifact["blocks"][block_name][f"lead{lead}"][model] = evaluate_lead(
                    part, lead, columns, model, q_ref[lead])
    # G2 and the model choice (ridge if within 1 % of lgbm IS) for each block set
    for block_name in BLOCKS:
        chosen = {}
        all_gates = True
        for lead in (1, 2):
            results = artifact["blocks"][block_name][f"lead{lead}"]
            ridge, lgbm = results["ridge"], results["lgbm"]
            model = "ridge" if ridge["is"] <= lgbm["is"] * 1.01 else "lgbm"
            results["chosen_model"] = model
            chosen[f"lead{lead}"] = model
        # G2 = same sign on both leads, per model (fixed 2026-12-30: the old
        # code compared ridge vs lgbm on one lead instead of lead 1 vs lead 2)
        for key in ("ridge", "lgbm"):
            signs = [artifact["blocks"][block_name][f"lead{lead}"][key]["pinball_improvement_pct"]
                     for lead in (1, 2)]
            for lead in (1, 2):
                artifact["blocks"][block_name][f"lead{lead}"][key]["gates"][
                    "G2_same_sign_both_leads"] = bool(signs[0] > 0 and signs[1] > 0)
        for lead in (1, 2):
            gates = artifact["blocks"][block_name][f"lead{lead}"][chosen[f"lead{lead}"]]["gates"]
            all_gates = all_gates and all(value is True for value in gates.values())
        artifact["blocks"][block_name]["decision"] = {
            "chosen_model": chosen, "passes_G1_G5_both_leads": bool(all_gates)
        }
    for lead in (1, 2):
        best = artifact["blocks"]["B1+B2+B3"]
        model = best["decision"]["chosen_model"][f"lead{lead}"]
        result = best[f"lead{lead}"][model]
        artifact["power"][f"lead{lead}"] = {
            "mde_is_pct": result["mde_is_pct"],
            "basis": f"B1+B2+B3 {model} vs rolling-30d",
            "sd_daily_is_diff": result["is_daily_diff_ci"]["sd"],
        }
    passing = [name for name in BLOCKS
               if artifact["blocks"][name]["decision"]["passes_G1_G5_both_leads"]]
    artifact["decision"] = {
        "proceed_2c_b": bool(passing),
        "passing_block_sets": passing,
        "recommended_block_set": passing[-1] if passing else None,
        "note": ("2c-B proceeds only if G1-G5 pass on 2c-dev LOSO for both "
                 "leads; freeze ml/artifacts_2c/scorecaster.json before the "
                 "first live issue (2027-01-15). Otherwise only 2c-A ships.")
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(artifact, indent=1) + "\n", encoding="utf-8")
    return artifact


def main():
    artifact = run_ceiling()
    print("oracles:", json.dumps(artifact["oracles"], indent=1))
    for name, block in artifact["blocks"].items():
        print(name, "decision:", block["decision"])
        for lead in ("lead1", "lead2"):
            chosen = block[lead][block["decision"]["chosen_model"][lead]]
            print(" ", lead, block["decision"]["chosen_model"][lead],
                  "pinball_gain%", chosen["pinball_improvement_pct"],
                  "IS_gain%", chosen["is_gain_pct"],
                  "CI", chosen["pinball_daily_diff_ci"],
                  "gates", chosen["gates"])
    print("decision:", json.dumps(artifact["decision"], indent=1))


if __name__ == "__main__":
    main()

# "We must accept finite disappointment, but never lose infinite hope."
# — Martin Luther King, Jr.
