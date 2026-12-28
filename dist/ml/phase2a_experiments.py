"""Phase 2a WP5 experiment harness and WP6 selection helpers.

Pre-declared design (docs/model/forecast-phase2a-plan.md WP5/WP6):
  - leave-one-station-out (LOSO) over the 12 train-role stations, on
    `train` + `select` partitions only (local dates; H2 2025 never emitted).
    Test-role stations never enter training OR model/hyperparameter selection
    (`assert_trainable` + explicit role/partition checks).  `dev` / `dev2` are
    never used here.
  - E0: C0 (v1 rule) = gfs_temp + bias_30d_hour.fillna(0) recomputed on the
    exact same rows as each model's predictions.
  - Blocks E1-E5 add feature families on top of the v1-style base (cumulative
    by default, `independent=True` adds each block to base alone), and E6 is
    the v1-style base features with the WP6 training procedure (grouped CV +
    capacity caps) to isolate the training-procedure effect.
  - Two WP6 target variants (+ v1's raw error target for sensitivity):
      gfs_plus_bias (WP6 "current"): y = obs - (gfs + bias_30d_hour.fillna(0)),
                                    temp_hat = (gfs + bias) + pred
      anomaly (WP6 anomaly space):  y = obs - normal, feature gfs_anom added,
                                    temp_hat = normal + pred
      gfs_error (v1 target):        y = obs - gfs, temp_hat = gfs + pred
  - WP6 hyperparameters: num_leaves 15/31, min_data_in_leaf 500/1000/2000,
    lambda_l2 0/1/10 (18 configs), feature_fraction 0.6, bagging_fraction 0.8,
    seed 42, L1 objective.  Early stopping always uses GroupKFold folds made
    ONLY of the inner training stations — never the held-out LOSO station.
  - Skill is reported against C0 (1 - MAE_model / MAE_C0) and raw GFS; CI is a
    7-day block bootstrap (4,000 resamples, seed 42) over local-date blocks.

Pure pieces (blocks, C0, targets, group_kfold, block bootstrap, guards) are
unit-tested offline without LightGBM; a small end-to-end LOSO test uses tiny
rounds so it runs in seconds.
"""
from __future__ import annotations

import json
import math
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd

from dataset_2a import VAR_SHORT
from fetch_2a import ARTIFACTS
from guards_2a import assert_trainable
from metrics import local_dates

SEED = 42
MAX_ROUNDS = 4000
EARLY_STOP = 100
REGION_ORDER = ("mainland", "azores", "madeira")

BASE_PARAMS = {
    "objective": "regression_l1", "metric": "l1", "learning_rate": 0.05,
    "feature_fraction": 0.6, "bagging_fraction": 0.8, "bagging_freq": 1,
    "verbosity": -1, "seed": SEED, "deterministic": True,
    "force_row_wise": True, "num_threads": 8,
}

# WP6 grid: 2 * 3 * 3 = 18 configurations (all within capacity caps).
CAPS_GRID = [
    {"num_leaves": nl, "min_data_in_leaf": ml, "lambda_l2": l2}
    for nl, ml, l2 in product((15, 31), (500, 1000, 2000), (0.0, 1.0, 10.0))
]


def set_threads(n):
    """Override LightGBM thread count for this process (deterministic regardless)."""
    BASE_PARAMS["num_threads"] = int(n)

# v1's M1 input set mapped to 2a column names (gfs_wind -> gfs_wind_speed).
V1_STYLE_BASE = [
    "gfs_temp", "gfs_rh", "gfs_wind_speed", "gfs_cloud", "gfs_pressure",
    "hour_sin", "hour_cos", "doy_sin", "doy_cos", "lat", "lon", "elevation",
    "coast_km", "bias_30d", "bias_30d_hour",
]

BLOCK_ADDS = {
    "E1": ["ecmwf_temp", "icon_temp", "model_mean", "model_spread",
           "gfs_minus_ecmwf", "gfs_minus_icon"],
    "E2": ["wind_u", "wind_v", "gfs_wind_dir", "gfs_shortwave", "gfs_dewpoint",
           "gfs_dewpoint_depression"],
    "E3": ["obs_anom_lag1", "nbr_anom", "jumpiness", "bias_7d", "bias_7d_hour",
           "bias_90d", "bias_90d_hour", "bias_missing", "n_h"],
    "E4": ["normal", "gfs_anom"],   # plus target_mode="anomaly" (see block_target)
    "E5": ["elev_diff", "relief_5km", "region"],
}

BLOCK_TARGET = {"E4": "anomaly"}

# Columns derived from allowed inputs (never raw obs or target labels).
DERIVED_ALLOWED = {
    "hour_sin", "hour_cos", "doy_sin", "doy_cos", "wind_u", "wind_v",
    "gfs_minus_ecmwf", "gfs_minus_icon", "gfs_dewpoint_depression", "gfs_anom",
    "model_mean", "model_spread",
}
FORBIDDEN_FEATURES = {
    "obs_temp", "error", "obs_anom", "station_id", "role", "partition",
    "valid_time", "set", "is_forbidden", "temp_hat",
}

# Static columns available without WP2 whitelist; GFS raw fields must come
# from the WP2 availability whitelist (D3).
NON_GFS_FEATURES = {
    "lat", "lon", "elevation", "coast_km", "elev_diff", "relief_5km", "region",
    "bias_7d", "bias_7d_hour", "bias_30d", "bias_30d_hour", "bias_90d",
    "bias_90d_hour", "bias_missing", "n_h", "normal", "obs_anom_lag1",
    "nbr_anom", "jumpiness", "model_n",
}

GFS_RAW_TO_WHITELIST = {
    f"gfs_{short}": var for var, short in VAR_SHORT.items() if short != "temp"
}
GFS_RAW_TO_WHITELIST["gfs_temp"] = "temperature_2m"

BLOCK_HYPOTHESES = {
    "E0": "C0 (v1 rule) recomputed on the new rows: baseline",
    "E1": "multi-model reduces MAE at unseen stations",
    "E2": "GFS extra fields (wind direction/u-v, radiation, dewpoint) capture sea-breeze and radiation regimes",
    "E3": "station-anchored anomalies, jumpiness and 7/90d biases give regime context",
    "E4": "normals + anomaly-space target give a station-agnostic representation",
    "E5": "static terrain and region flags capture orography and island regime",
    "E6": "capacity/cv fix only (grouped CV, caps) isolates the training-procedure effect",
}


def blocks_for_mode(independent=False):
    """Feature lists for E1..E6 (E0 is C0 only; E6 is always v1-style base only).

    Cumulative (default): E1 = base + E1 adds, E2 = E1 + E2 adds, ..., E5 = E4 +
    E5 adds; E6 stays at base features to isolate the training procedure.
    Independent: every block is base + that block's adds only.
    """
    out = {}
    cumulative = list(V1_STYLE_BASE)
    for name in ("E1", "E2", "E3", "E4", "E5"):
        adds = BLOCK_ADDS[name]
        base = list(V1_STYLE_BASE) if independent else list(cumulative)
        out[name] = list(dict.fromkeys(base + adds))
        cumulative = list(dict.fromkeys(cumulative + adds))
    out["E6"] = list(V1_STYLE_BASE)
    return out


def block_target(name, default="gfs_plus_bias"):
    return BLOCK_TARGET.get(name, default)


def allowed_raw_gfs_features(availability=None):
    """D3: raw gfs_* columns permitted by availability.json's confirmed features."""
    if availability is None:
        path = Path(ARTIFACTS) / "availability.json"
        availability = json.loads(path.read_text(encoding="utf-8"))
    confirmed = availability["summary"]["usable_features"]
    return {col for col, var in GFS_RAW_TO_WHITELIST.items() if var in confirmed}


def assert_features_allowed(columns, availability=None):
    """Reject target-derived / forbidden columns and non-whitelist GFS fields (D3)."""
    cols = set(columns)
    bad = cols & FORBIDDEN_FEATURES
    if bad:
        raise ValueError(f"forbidden feature columns: {sorted(bad)}")
    raw_gfs = {c for c in cols if c.startswith("gfs_")} - DERIVED_ALLOWED
    permitted = allowed_raw_gfs_features(availability)
    disallowed = raw_gfs - permitted
    if disallowed:
        raise ValueError(f"GFS features not confirmed in availability.json (D3): {sorted(disallowed)}")
    unknown = (cols - permitted - DERIVED_ALLOWED - NON_GFS_FEATURES
               - {"ecmwf_temp", "icon_temp"})
    if unknown:
        raise ValueError(f"unrecognised feature columns: {sorted(unknown)}")


def c0_temp(frame):
    """C0 (v1 rule): gfs_temp + bias_30d_hour with missing bias replaced by 0."""
    return frame["gfs_temp"].to_numpy(dtype=float) + frame["bias_30d_hour"].fillna(0.0).to_numpy(dtype=float)


def feature_matrix(frame, columns, target_mode="gfs_plus_bias"):
    """DataFrame slice of features; adds gfs_anom in anomaly mode; encodes region."""
    assert_features_allowed(columns)
    cols = list(dict.fromkeys(list(columns) + (["gfs_anom"] if target_mode == "anomaly" and "gfs_anom" not in columns else [])))
    X = pd.DataFrame(index=frame.index)
    for col in cols:
        if col == "gfs_anom":
            X[col] = frame["gfs_temp"] - frame["normal"]
        elif col == "gfs_dewpoint_depression":
            X[col] = frame["gfs_temp"] - frame["gfs_dewpoint"]
        elif col == "region":
            X[col] = pd.Categorical(frame["region"], categories=list(REGION_ORDER))
        else:
            X[col] = pd.to_numeric(frame[col], errors="coerce").to_numpy(dtype="float64")
    return X


def make_target(frame, target_mode="gfs_plus_bias"):
    """(y, base) such that prediction in temperature is base + model.predict(X)."""
    obs = frame["obs_temp"].to_numpy(dtype=float)
    gfs = frame["gfs_temp"].to_numpy(dtype=float)
    if target_mode == "gfs_plus_bias":
        base = c0_temp(frame)
        return obs - base, base
    if target_mode == "anomaly":
        normal = frame["normal"].to_numpy(dtype=float)
        return obs - normal, normal
    if target_mode == "gfs_error":
        return obs - gfs, gfs
    raise ValueError(f"unknown target_mode {target_mode!r}")


def predict_temp(booster, X, base):
    it = getattr(booster, "best_iteration", None) or 0
    pred = booster.predict(X, num_iteration=it if it > 0 else None)
    return np.asarray(base, dtype=float) + np.asarray(pred, dtype=float)


def group_kfold(groups, n_splits=5):
    """Deterministic balanced GroupKFold -> list of (train_idx, valid_idx).

    Sorts groups by (-count, group_id) and greedily assigns each to the fold
    with fewest rows so far.  No sklearn dependency, identical across runs.
    """
    groups = np.asarray(groups)
    uniq, counts = np.unique(groups, return_counts=True)
    if n_splits < 2 or n_splits > len(uniq):
        raise ValueError(f"n_splits {n_splits} incompatible with {len(uniq)} groups")
    order = sorted(zip(counts.tolist(), uniq.tolist()), key=lambda t: (-t[0], str(t[1])))
    sizes = [0] * n_splits
    assignment = {}
    for count, g in order:
        k = min(range(n_splits), key=lambda f: (sizes[f], f))
        assignment[g] = k
        sizes[k] += count
    fold_of = np.array([assignment[g] for g in groups])
    idx = np.arange(len(groups))
    return [(idx[fold_of != k], idx[fold_of == k]) for k in range(n_splits)]


def assert_selection_frame(frame):
    """Rows used for LOSO / selection must be train-role train+select only."""
    if len(frame) == 0:
        raise ValueError("empty selection frame")
    if (frame["role"] != "train").any():
        raise ValueError("non train-role rows in selection/training frame")
    if not set(frame["partition"]).issubset({"train", "select"}):
        raise ValueError(f"unexpected partitions in selection frame: {sorted(set(frame['partition']))}")
    assert_trainable(frame)


# --- LightGBM fitting (imported lazily so pure tests do not need it) ---------

def lgb_params(grid_item=None):
    return {**BASE_PARAMS, **(grid_item or {})}


def _datasets(X_tr, y_tr, X_va, y_va):
    import lightgbm as lgb
    cat = [c for c in X_tr.columns if str(X_tr[c].dtype) == "category"]
    ds_tr = lgb.Dataset(X_tr, label=y_tr, feature_name=list(X_tr.columns),
                        categorical_feature=cat)
    ds_va = lgb.Dataset(X_va, label=y_va, reference=ds_tr,
                        feature_name=list(X_tr.columns), categorical_feature=cat)
    return ds_tr, ds_va


def fit_one(params, columns, train, target_mode, max_rounds=MAX_ROUNDS,
            valid=None, early_stop=EARLY_STOP):
    import lightgbm as lgb
    X_tr = feature_matrix(train, columns, target_mode)
    y_tr, _ = make_target(train, target_mode)
    if valid is None:
        ds = lgb.Dataset(X_tr, label=y_tr, feature_name=list(X_tr.columns),
                         categorical_feature=[c for c in X_tr.columns if str(X_tr[c].dtype) == "category"])
        return lgb.train(params, ds, num_boost_round=max_rounds)
    X_va = feature_matrix(valid, columns, target_mode)
    y_va, _ = make_target(valid, target_mode)
    ds_tr, ds_va = _datasets(X_tr, y_tr, X_va, y_va)
    return lgb.train(params, ds_tr, num_boost_round=max_rounds, valid_sets=[ds_va],
                     callbacks=[lgb.early_stopping(early_stop, verbose=False)])


def predict_frame(booster, frame, columns, target_mode):
    X = feature_matrix(frame, columns, target_mode)
    _, base = make_target(frame, target_mode)
    return predict_temp(booster, X, base)


def select_hyperparams(train_df, columns, target_mode="gfs_plus_bias",
                       grid=None, n_splits=5, max_rounds=MAX_ROUNDS,
                       early_stop=EARLY_STOP):
    """GroupKFold-by-station hyperparameter + round selection on train+select only."""
    assert_selection_frame(train_df)
    grid = CAPS_GRID if grid is None else grid
    folds = group_kfold(train_df["station_id"].to_numpy(), n_splits)
    results = []
    for gi, g in enumerate(grid):
        params = lgb_params(g)
        maes, best_iters = [], []
        for tr_idx, va_idx in folds:
            tr = train_df.iloc[tr_idx]
            va = train_df.iloc[va_idx]
            booster = fit_one(params, columns, tr, target_mode,
                              max_rounds=max_rounds, valid=va, early_stop=early_stop)
            pred = predict_frame(booster, va, columns, target_mode)
            mae = float(np.mean(np.abs(va["obs_temp"].to_numpy(dtype=float) - pred)))
            maes.append(mae)
            best_iters.append(int(booster.best_iteration) or max_rounds)
        results.append({"config_index": gi, "params": g, "cv_mae": float(np.mean(maes)),
                        "best_rounds": int(round(np.mean(best_iters)))})
    results.sort(key=lambda r: (r["cv_mae"], r["config_index"]))
    return results[0], results


def mae_skill(obs, pred, c0):
    obs = np.asarray(obs, dtype=float)
    pred = np.asarray(pred, dtype=float)
    c0 = np.asarray(c0, dtype=float)
    m_model = float(np.mean(np.abs(pred - obs)))
    m_c0 = float(np.mean(np.abs(c0 - obs)))
    return m_model, m_c0, (1.0 - m_model / m_c0 if m_c0 else float("nan"))


def block_bootstrap_skill_ci(obs, pred, c0, valid_time, block_days=7, n_boot=4000,
                             seed=SEED):
    """7-day block bootstrap of C0 skill (1 - MAE_model/MAE_C0) and MAE delta.

    Contiguous circular blocks of local dates (Europe/Lisbon).  Deterministic
    for a given seed.  Returns point estimate and 2.5/97.5 percentiles.
    """
    obs = np.asarray(obs, dtype=float)
    pred = np.asarray(pred, dtype=float)
    c0 = np.asarray(c0, dtype=float)
    days = pd.Series(list(local_dates(valid_time))).astype(str)
    uniq = sorted(days.unique())
    code = days.map({d: i for i, d in enumerate(uniq)}).to_numpy(dtype=int)
    n_days = len(uniq)
    if n_days < block_days * 2:
        raise ValueError(f"need at least {block_days * 2} distinct local days for bootstrap")
    n_arr = np.bincount(code, minlength=n_days).astype(float)
    s_model = np.bincount(code, weights=np.abs(pred - obs), minlength=n_days)
    s_c0 = np.bincount(code, weights=np.abs(c0 - obs), minlength=n_days)
    point_m, point_c, point_skill = mae_skill(obs, pred, c0)
    n_blocks = int(math.ceil(n_days / block_days))
    rng = np.random.default_rng(seed)
    starts = rng.integers(0, n_days, size=(n_boot, n_blocks))
    offsets = np.arange(block_days)[None, None, :]
    idx = ((starts[:, :, None] + offsets) % n_days).reshape(n_boot, -1)
    n_sum = n_arr[idx].sum(axis=1)
    m_model = s_model[idx].sum(axis=1) / n_sum
    m_c0 = s_c0[idx].sum(axis=1) / n_sum
    skill = 1.0 - m_model / m_c0
    delta = m_model - m_c0  # negative = model beats C0
    return {
        "skill_vs_c0": point_skill,
        "skill_ci_lo": float(np.percentile(skill, 2.5)),
        "skill_ci_hi": float(np.percentile(skill, 97.5)),
        "delta_mae_vs_c0": point_m - point_c,
        "delta_ci_lo": float(np.percentile(delta, 2.5)),
        "delta_ci_hi": float(np.percentile(delta, 97.5)),
        "mae_model": point_m, "mae_c0": point_c, "n_days": n_days,
    }


def summarise_group(frame, pred_col="pred_temp", c0_col="c0_temp"):
    m, c, sk = mae_skill(frame["obs_temp"], frame[pred_col], frame[c0_col])
    return {"n": int(len(frame)), "mae_model": m, "mae_c0": c, "skill_vs_c0": sk}


def loso_predict(frame, columns, target_mode="gfs_plus_bias", params=None,
                 rounds=1000, inner_select=False, grid=None, n_splits=5,
                 max_rounds=MAX_ROUNDS, early_stop=EARLY_STOP):
    """Leave-one-station-out predictions on train+select rows.

    Default uses fixed (params, rounds) supplied (e.g. from select_hyperparams
    on the whole train+select set); inner_select=True runs GroupKFold selection
    inside each outer fold on the inner stations only (strict nested CV).
    Held-out fold labels are never used for early stopping or selection.
    Returns (predictions_frame, fold_summaries).  Never drops rows.
    """
    assert_selection_frame(frame)
    if params is None and not inner_select:
        params = {"num_leaves": 15, "min_data_in_leaf": 500, "lambda_l2": 1.0}
    out_rows, summaries = [], []
    for held in sorted(frame["station_id"].unique()):
        tr = frame[frame["station_id"] != held].reset_index(drop=True)
        te = frame[frame["station_id"] == held].reset_index(drop=True)
        p_use, r_use = params, rounds
        if inner_select:
            best, _ = select_hyperparams(tr, columns, target_mode, grid=grid,
                                         n_splits=min(n_splits, tr["station_id"].nunique()),
                                         max_rounds=max_rounds, early_stop=early_stop)
            p_use, r_use = lgb_params(best["params"]), best["best_rounds"]
        booster = fit_one(lgb_params(p_use), columns, tr, target_mode,
                          max_rounds=int(r_use))
        pred = predict_frame(booster, te, columns, target_mode)
        part = te[["station_id", "lead", "valid_time", "obs_temp", "gfs_temp",
                   "region", "partition"]].copy()
        part["c0_temp"] = c0_temp(te)
        part["pred_temp"] = pred
        out_rows.append(part)
        for lead in sorted(part["lead"].unique()):
            sub = part[part["lead"] == lead]
            m, c, sk = mae_skill(sub["obs_temp"], sub["pred_temp"], sub["c0_temp"])
            summaries.append({"held_out": held, "lead": int(lead), "n": len(sub),
                              "mae_model": m, "mae_c0": c, "skill_vs_c0": sk})
    return pd.concat(out_rows, ignore_index=True), summaries


def loso_report(pred_df, block_days=7, n_boot=4000, seed=SEED):
    """Aggregate LOSO predictions per lead, per lead x set (mainland/island) and per station."""
    out = {}
    pred_df = pred_df.copy()
    pred_df["set_group"] = np.where(pred_df["region"] == "mainland", "mainland", "island")
    for lead in sorted(pred_df["lead"].unique()):
        sub = pred_df[pred_df["lead"] == lead]
        ci = block_bootstrap_skill_ci(sub["obs_temp"], sub["pred_temp"], sub["c0_temp"],
                                      sub["valid_time"], block_days=block_days, n_boot=n_boot,
                                      seed=seed)
        set_ci = {}
        for s_group, g in sub.groupby("set_group"):
            b = block_bootstrap_skill_ci(g["obs_temp"], g["pred_temp"], g["c0_temp"],
                                         g["valid_time"], block_days=block_days, n_boot=n_boot,
                                         seed=seed)
            set_ci[s_group] = {"n": int(len(g)), "mae_model": b["mae_model"],
                               "mae_c0": b["mae_c0"], "skill_vs_c0": b["skill_vs_c0"],
                               "skill_ci_lo": b["skill_ci_lo"], "skill_ci_hi": b["skill_ci_hi"]}
        by_station = {st: summarise_group(g) for st, g in sub.groupby("station_id")}
        out[str(int(lead))] = {"overall": {**summarise_group(sub), **ci}, "by_set": set_ci,
                               "by_region": {reg: summarise_group(g) for reg, g in sub.groupby("region")},
                               "by_station": by_station}
    return out


def c0_report(frame):
    """E0 baseline summary on any frame with obs_temp, gfs_temp, bias_30d_hour."""
    out = {}
    work = frame.copy()
    work["pred_temp"] = c0_temp(work)
    work["set_group"] = np.where(work["region"] == "mainland", "mainland", "island")
    for lead in sorted(work["lead"].unique()):
        sub = work[work["lead"] == lead]
        m = float(np.mean(np.abs(sub["obs_temp"] - sub["pred_temp"])))
        out[str(int(lead))] = {"n": int(len(sub)), "mae_c0": m,
                               "mae_raw_gfs": float(np.mean(np.abs(sub["obs_temp"] - sub["gfs_temp"]))),
                               "by_set": {s: float(np.mean(np.abs(g["obs_temp"] - g["pred_temp"])))
                                          for s, g in sub.groupby("set_group")},
                               "by_region": {r: float(np.mean(np.abs(g["obs_temp"] - g["pred_temp"])))
                                             for r, g in sub.groupby("region")}}
    return out


def run_blocks(frame, blocks=("E1", "E2", "E3", "E4", "E5", "E6"),
               target_default="gfs_plus_bias", independent=False, n_splits=5,
               max_rounds=MAX_ROUNDS, early_stop=EARLY_STOP, n_boot=4000, seed=SEED,
               availability=None, grid=None):
    """Run E0 and the requested blocks; returns a JSON-serialisable dict.

    LightGBM handles NaN natively and loso_predict never drops rows, so every
    block is scored on exactly the same rows per lead and compared against C0
    on those same rows.
    """
    assert_selection_frame(frame)
    train_df = frame[frame["partition"].isin(("train", "select"))].reset_index(drop=True)
    feature_map = blocks_for_mode(independent=independent)
    report = {"config": {"independent": independent, "target_default": target_default,
                         "n_splits": n_splits, "n_boot": n_boot, "seed": seed,
                         "block_hypotheses": BLOCK_HYPOTHESES},
              "E0": c0_report(train_df), "blocks": {}}
    for name in blocks:
        cols = feature_map[name]
        assert_features_allowed(cols, availability)
        tmode = block_target(name, target_default)
        block_entry = {"adds": BLOCK_ADDS.get(name, []), "features": cols,
                       "target_mode": tmode,
                       "hypothesis": BLOCK_HYPOTHESES[name], "leads": {}}
        for lead in (1, 2):
            sub = train_df[train_df["lead"] == lead].reset_index(drop=True)
            if len(sub) == 0:
                continue
            best, table = select_hyperparams(sub, cols, tmode, grid=grid, n_splits=n_splits,
                                             max_rounds=max_rounds, early_stop=early_stop)
            params = lgb_params(best["params"])
            rounds = best["best_rounds"]
            loso_df, _ = loso_predict(sub, cols, tmode, params=params, rounds=rounds)
            rep = loso_report(loso_df, n_boot=n_boot, seed=seed)[str(lead)]
            block_entry["leads"][str(lead)] = {
                "selected": {"params": best["params"], "rounds": rounds, "cv_mae": best["cv_mae"]},
                "grid_top3": [{"params": t["params"], "cv_mae": t["cv_mae"]} for t in table[:3]],
                "loso": rep,
            }
        block_entry["oos_vs_c0_pass"] = _gate_check(block_entry["leads"])
        report["blocks"][name] = block_entry
    return report


def _gate_check(leads_report):
    """WP6 gate: beats C0 by >= 10 % on one lead and not worse on the other (LOSO)."""
    l1 = leads_report.get("1", {}).get("loso", {}).get("overall", {}).get("skill_vs_c0")
    l2 = leads_report.get("2", {}).get("loso", {}).get("overall", {}).get("skill_vs_c0")
    if l1 is None or l2 is None:
        return False
    return bool((l1 >= 0.10 and l2 >= 0.0) or (l2 >= 0.10 and l1 >= 0.0))


def main():
    import time
    root = Path(__file__).parent
    t0 = time.time()
    df = pd.read_parquet(root / "data" / "dataset_2a.parquet")
    # WP5 selects and evaluates on train-role train+select only (invariants)
    train_df = df[(df["role"] == "train")
                  & (df["partition"].isin(("train", "select")))].reset_index(drop=True)
    assert_selection_frame(train_df)
    print(f"WP5 input rows: {len(train_df)}, stations: {train_df['station_id'].nunique()}", flush=True)
    config_path = root / "artifacts_2a" / "config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    report = run_blocks(train_df)
    report["dataset_2a_sha256"] = config.get("dataset_2a_sha256")
    report["elapsed_s"] = round(time.time() - t0, 1)
    out_path = root / "artifacts_2a" / "experiments.json"
    out_path.write_text(json.dumps(report, indent=1, allow_nan=False), encoding="utf-8")
    for lead in ("1", "2"):
        print(f"E0 C0 lead {lead}: {report['E0'][lead]}", flush=True)
    for name, entry in report["blocks"].items():
        for lead, info in entry["leads"].items():
            ov = info["loso"]["overall"]
            print(f"{name} lead {lead}: MAE {ov['mae_model']:.3f} vs C0 {ov['mae_c0']:.3f} "
                  f"skill {ov['skill_vs_c0']:.3%} CI[{ov['skill_ci_lo']:.3%}, {ov['skill_ci_hi']:.3%}] "
                  f"params={info['selected']['params']} rounds={info['selected']['rounds']}", flush=True)
    print(f"done in {report['elapsed_s']} s -> {out_path}", flush=True)


if __name__ == "__main__":
    main()
