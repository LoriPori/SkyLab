"""WP7: issue-time predictor for C4 (frozen 2a recipe), deterministic.

C4 applies the frozen `ml/artifacts_2a/recipe.json` models to features built
with the EXACT same code path as training (`dataset_2a.build_station_2a` with
`with_partition=False`), so feature parity is by construction:
  - inputs at issue time T0: hourly GHCNh observations for the station and its
    k nearest neighbours over the past ~100 days, Open-Meteo previous-runs
    forecast for the region's models (GFS 8 fields; ECMWF and ICON 2 m T),
    per-station normals (ml/data/normals.parquet), terrain columns and `region`
    from stations_2a.csv.
  - outputs for day D: lead 1 rows valid on UTC date D+1 and lead 2 rows valid
    on D+2, with `gfs_temp`, `c0_temp` (v1 rule for reference), `temp` (C4,
    rounded to 2 decimals like predict.py) and `fallback` (C0 bias missing).
  - live pipeline files (predict.py, verify.py, fc/ payloads) are NOT touched
    by Phase 2a (plan section 9, definition of done).
"""
from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from dataset_2a import (LIVE_END, build_station_2a, nearest_neighbours)
from fetch import LAG_DAYS
from fetch_2a import (ARTIFACTS, CORE_VARIABLE, PRIMARY_MODEL, RAW_2A, ROOT,
                      load_registry, models_for, request_params, variables_for)
from normals import normal_for_timestamps
from phase2a_experiments import feature_matrix, make_target, predict_temp
from guards_2a import assert_trainable
from model_guard import validate_text_model

# 90-day bias window (90) + lag (3) + lead (2) + buffer
PAST_DAYS_C4 = 100
FORECAST_DAYS_C4 = 3
LEADS = (1, 2)


def load_recipe(path=Path(ARTIFACTS) / "recipe.json"):
    recipe = json.loads(Path(path).read_text(encoding="utf-8"))
    if not recipe.get("frozen"):
        raise ValueError("recipe.json is not frozen (null recipe): C4 cannot be used")
    return recipe


def load_models(recipe, directory=ARTIFACTS):
    import lightgbm as lgb
    models = {}
    for lead in LEADS:
        entry = recipe["leads"][str(lead)]
        model_path = Path(directory) / entry["model_file"]
        # CVE-2026-92786: LightGBM <= 4.7.0 does not validate child/split
        # indices in text models. Verify integrity and topology before loading.
        validate_text_model(model_path, entry.get("model_sha256"))
        models[lead] = lgb.Booster(model_file=str(model_path))
    return models


def live_variables(availability, station):
    """Confirmed variables per model for this station's region (WP2 whitelist)."""
    return {model: variables_for(availability, model, station["region"])
            for model in models_for(station["region"])}


def live_request_params(station, availability, start, end):
    """Open-Meteo previous-runs params per model for a live C4 issue."""
    out = {}
    for model, variables in live_variables(availability, station).items():
        out[model] = request_params(station, model, variables,
                                    start.isoformat(), end.isoformat())
    return out


def neighbour_anomalies(station, registry, normals_table, obs_by_station, k=4):
    """{neighbour_id: hourly anomaly Series} for the k nearest registry stations."""
    out = {}
    for sid in nearest_neighbours(station["ghcn_id"], registry, k=k):
        obs = obs_by_station.get(sid)
        if obs is None or len(obs) == 0:
            continue
        normals = pd.Series(normal_for_timestamps(normals_table, sid, obs.index), index=obs.index)
        out[sid] = obs - normals
    return out


def slice_window(obs, forecast, day, past_days=PAST_DAYS_C4):
    """Slice full-history obs/forecast to the issue-time window ending day+2."""
    day = pd.Timestamp(day).normalize()
    end = day + pd.Timedelta(days=2, hours=23)
    start = day - pd.Timedelta(days=past_days)
    obs_w = obs[(obs.index >= start) & (obs.index <= end)]
    fc_w = forecast[(forecast["valid_time"] >= start) & (forecast["valid_time"] <= end)]
    return obs_w, fc_w.reset_index(drop=True)


def issue_features(recipe, station, obs, forecast, normals_table, anom_neighbours=None,
                   valid_times=None, lead=None):
    """Feature frame at issue time using the training code path (no partition filter).

    obs: hourly Series indexed by UTC timestamps (station's observations,
    covering >= PAST_DAYS_C4 before valid_times and valid_times themselves).
    forecast: merged 2a forecast frame (valid_time, lead, <prefix>_* columns)
    covering the same window plus lead 1/2 future hours.
    Returns the raw feature frame (before feature_matrix) restricted to
    valid_times/lead if given.
    """
    normals = pd.Series(
        normal_for_timestamps(normals_table, station["ghcn_id"], obs.index),
        index=obs.index)
    frame = build_station_2a(station, obs, forecast, normals=normals,
                             anom_neighbours=anom_neighbours, anom_mode="issue_cutoff",
                             with_partition=False, require_obs=False)
    if lead is not None:
        frame = frame[frame["lead"] == lead]
    if valid_times is not None:
        frame = frame[frame["valid_time"].isin(pd.DatetimeIndex(valid_times))]
    return frame.sort_values(["lead", "valid_time"]).reset_index(drop=True)


def predict_from_features(recipe, models, frame):
    """Apply frozen C4 models to a feature frame; returns DataFrame with temp columns."""
    out = frame.copy()
    out["c0_temp"] = out["gfs_temp"] + out["bias_30d_hour"].fillna(0.0)
    temp_hat = np.full(len(out), np.nan)
    for lead in LEADS:
        mask = out["lead"] == lead
        if not mask.any():
            continue
        sub = out[mask]
        X = feature_matrix(sub, recipe["features"], recipe["target_mode"])
        _, base = make_target(sub, recipe["target_mode"])
        temp_hat[mask.to_numpy()] = predict_temp(models[lead], X, base)
    out["temp_hat"] = temp_hat
    out["temp"] = np.round(temp_hat, 2)
    out["fallback"] = out["bias_30d_hour"].isna()
    return out


def forecast_day(recipe, models, station, day, obs, forecast, normals_table,
                 anom_neighbours=None, registry=None):
    """C4 forecasts for UTC dates day+1 (lead 1) and day+2 (lead 2)."""
    day = pd.Timestamp(day).normalize()
    targets = {lead: day + pd.Timedelta(days=lead) for lead in LEADS}
    vt_all = []
    for lead, target_day in targets.items():
        vt_all += list(pd.date_range(target_day, target_day + pd.Timedelta(hours=23), freq="h"))
    frame = issue_features(recipe, station, obs, forecast, normals_table,
                           anom_neighbours=anom_neighbours, valid_times=vt_all)
    if len(frame) == 0:
        return pd.DataFrame(columns=["valid_time", "lead", "gfs_temp", "c0_temp",
                                     "temp_hat", "temp", "fallback"])
    res = predict_from_features(recipe, models, frame)
    keep = []
    for lead, target_day in targets.items():
        m = (res["lead"] == lead) & (res["valid_time"].dt.normalize() == target_day)
        keep.append(res[m])
    res = pd.concat(keep, ignore_index=True)
    return res[["valid_time", "lead", "gfs_temp", "c0_temp", "bias_30d_hour",
                "temp_hat", "temp", "fallback"]]
