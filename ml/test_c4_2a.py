"""Offline tests for WP7 C4 issue-time predictor (feature parity + determinism)."""
import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from phase2a_experiments import blocks_for_mode, feature_matrix, fit_one, make_target
from test_experiments_2a import _synthetic_train_frame


def _full_forecast_frame(n_days=130, seed=7):
    """Synthetic multi-model forecast frame for 1 station over n_days (both leads)."""
    rng = np.random.default_rng(seed)
    times = pd.date_range("2025-01-01", periods=n_days * 24, freq="h")
    doy = times.day_of_year.to_numpy()
    hr = times.hour.to_numpy()
    clim = 14 + 7 * np.cos(2 * np.pi * doy / 365) - 2 * np.cos(2 * np.pi * hr / 24)
    frames = []
    for lead in (1, 2):
        gfs_err = rng.normal(0, 1.5, len(times))
        frames.append(pd.DataFrame({
            "valid_time": times, "lead": lead,
            "gfs_temp": clim + gfs_err, "gfs_rh": 70 + rng.normal(0, 5, len(times)),
            "gfs_wind_speed": 3 + rng.normal(0, 1, len(times)),
            "gfs_wind_dir": 180 + rng.normal(0, 30, len(times)),
            "gfs_cloud": 40 + rng.normal(0, 10, len(times)),
            "gfs_pressure": 1013 + rng.normal(0, 4, len(times)),
            "gfs_shortwave": 150 + rng.normal(0, 30, len(times)),
            "gfs_dewpoint": clim - 4 + rng.normal(0, 1, len(times)),
            "ecmwf_temp": clim + rng.normal(0, 0.8, len(times)),
            "icon_temp": clim + rng.normal(0, 0.9, len(times)),
        }))
    return pd.concat(frames, ignore_index=True)


def _synthetic_station_and_obs(n_days=130):
    times = pd.date_range("2025-01-01", periods=n_days * 24, freq="h")
    doy = times.day_of_year.to_numpy()
    hr = times.hour.to_numpy()
    clim = 14 + 7 * np.cos(2 * np.pi * doy / 365) - 2 * np.cos(2 * np.pi * hr / 24)
    rng = np.random.default_rng(3)
    obs = pd.Series(clim + rng.normal(0, 0.4, len(times)), index=times)
    station = {"ghcn_id": "POMU0068545", "name": "Test", "lat": "41.24", "lon": "-8.68",
               "elevation": "69", "coast_km": "5", "elev_diff": "10", "relief_5km": "20",
               "role": "train", "set": "pt_live", "region": "mainland"}
    return station, obs, clim


def _normal_table(station_id, times, clim):
    """Complete 8784-row normal table whose values follow the synthetic climate."""
    from normals import CAL_DF
    rows = []
    for h in range(24):
        d = CAL_DF.copy()
        d["hour_of_day"] = h
        # reproduce clim for a representative year (non-leap mapping via month/day)
        ts = pd.to_datetime("2025-01-01") + pd.to_timedelta(d["doy"] - 1, unit="D")
        doy = ts.dt.day_of_year.to_numpy()
        d["normal"] = 14 + 7 * np.cos(2 * np.pi * doy / 365) - 2 * np.cos(2 * np.pi * h / 24)
        rows.append(d[["month", "day", "hour_of_day", "doy", "normal"]])
    table = pd.concat(rows, ignore_index=True)
    table["station_id"] = station_id
    table["source"] = "era5-land"
    return table


def test_load_recipe_rejects_null_recipe(tmp_path):
    from phase2a_c4 import load_recipe
    p = tmp_path / "recipe.json"
    p.write_text(json.dumps({"frozen": False, "null_recipe": True}))
    with pytest.raises(ValueError, match="not frozen"):
        load_recipe(p)


def test_c4_feature_parity_window_and_determinism(tmp_path):
    import lightgbm as lgb
    from dataset_2a import build_station_2a
    from phase2a_c4 import (forecast_day, issue_features, load_models, slice_window)

    station, obs, clim = _synthetic_station_and_obs(130)
    fc = _full_forecast_frame(130)
    normals_table = _normal_table(station["ghcn_id"], obs.index, clim)
    cols = blocks_for_mode(False)["E5"]

    # Full-history training-style frame (with_partition=False) and a windowed C4 frame
    day = pd.Timestamp("2025-05-01")
    full = issue_features(None, station, obs, fc, normals_table)
    obs_w, fc_w = slice_window(obs, fc, day)
    assert len(obs_w) <= 103 * 24 and len(fc_w) <= 103 * 24 * 2
    win = issue_features(None, station, obs_w, fc_w, normals_table)
    vt_target = pd.date_range(day + pd.Timedelta(days=1), day + pd.Timedelta(days=2, hours=23), freq="h")
    f_all = full[full["valid_time"].isin(vt_target)].reset_index(drop=True)
    w_all = win[win["valid_time"].isin(vt_target)].reset_index(drop=True)
    assert len(f_all) == len(w_all) == 96  # 48 h x 2 leads
    # every model input column (incl. derived gfs_anom / gfs_dewpoint_depression)
    # matches between full-history and 100-day window
    Xf = feature_matrix(f_all, cols, "gfs_plus_bias")
    Xw = feature_matrix(w_all, cols, "gfs_plus_bias")
    for col in Xf.columns:
        a, b = Xf[col], Xw[col]
        if str(a.dtype) == "category":
            assert (a.astype(str).to_numpy() == b.astype(str).to_numpy()).all(), col
        else:
            assert np.allclose(a.to_numpy(dtype=float), b.to_numpy(dtype=float), equal_nan=True), col

    # Fit tiny models and write them with a frozen recipe for forecast_day
    recipe = {"frozen": True, "features": cols, "target_mode": "gfs_plus_bias", "leads": {}}
    models = {}
    for lead in (1, 2):
        sub = full[full["lead"] == lead].copy()
        sub["obs_temp"] = sub["valid_time"].map(obs)
        sub = sub.dropna(subset=["obs_temp", "gfs_temp"]).reset_index(drop=True)
        b = fit_one({"num_leaves": 7, "min_data_in_leaf": 20, "lambda_l2": 1.0},
                    cols, sub, "gfs_plus_bias", max_rounds=15)
        path = tmp_path / f"c4_lead{lead}.txt"
        b.save_model(str(path))
        recipe["leads"][str(lead)] = {"model_file": path.name,
                                      "model_sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        models[lead] = b
    models_loaded = load_models(recipe, tmp_path)

    r1 = forecast_day(recipe, models_loaded, station, day, obs_w, fc_w, normals_table)
    r2 = forecast_day(recipe, models_loaded, station, day, obs_w, fc_w, normals_table)
    assert len(r1) == 48 and set(r1["lead"]) == {1, 2}
    assert np.array_equal(r1["temp"].to_numpy(), r2["temp"].to_numpy())  # deterministic
    # issue rows: lead 1 on day+1, lead 2 on day+2
    f_issue = f_all[((f_all["lead"] == 1) & (f_all["valid_time"].dt.normalize() == day + pd.Timedelta(days=1))) |
                    ((f_all["lead"] == 2) & (f_all["valid_time"].dt.normalize() == day + pd.Timedelta(days=2)))].reset_index(drop=True)
    assert len(f_issue) == 48
    # parity: C4 predictions equal applying the same model to full-history features
    direct = np.full(len(f_issue), np.nan)
    for lead in (1, 2):
        m = f_issue["lead"] == lead
        sub = f_issue[m]
        X = feature_matrix(sub, cols, "gfs_plus_bias")
        _, base = make_target(sub, "gfs_plus_bias")
        direct[m.to_numpy()] = np.round(base + models[lead].predict(X, num_iteration=None), 2)
    assert np.allclose(r1["temp"].to_numpy(), direct, atol=1e-9)
    # C0 column equals v1 rule
    assert np.allclose(r1["c0_temp"], f_issue["gfs_temp"] + f_issue["bias_30d_hour"].fillna(0.0))


def test_live_request_params_per_region():
    from phase2a_c4 import live_request_params
    avail = json.loads(open("artifacts_2a/availability.json", encoding="utf-8").read())
    mainland = {"ghcn_id": "X", "lat": "38", "lon": "-8", "elevation": "100", "region": "mainland"}
    azores = {**mainland, "region": "azores"}
    mp = live_request_params(mainland, avail, pd.Timestamp("2026-12-20").date(),
                             pd.Timestamp("2026-12-25").date())
    ap = live_request_params(azores, avail, pd.Timestamp("2026-12-20").date(),
                             pd.Timestamp("2026-12-25").date())
    assert set(mp) == {"gfs_global", "ecmwf_ifs025", "icon_eu"}
    assert set(ap) == {"gfs_global", "ecmwf_ifs025", "icon_global"}
    assert len(mp["gfs_global"]["hourly"].split(",")) == 16   # 8 vars x 2 leads
    assert len(mp["ecmwf_ifs025"]["hourly"].split(",")) == 2
    assert mp["gfs_global"]["elevation"] == "100"


@pytest.mark.skipif(not (__import__("pathlib").Path("artifacts_2a/recipe.json").exists()),
                    reason="frozen recipe not built yet")
def test_frozen_recipe_real_artifact_c4_predictions():
    import pandas as pd
    from phase2a_c4 import load_models, load_recipe, predict_from_features
    from phase2a_experiments import feature_matrix, make_target
    recipe = load_recipe()
    if not recipe.get("frozen"):
        pytest.skip("null recipe")
    models = load_models(recipe)  # verifies model sha256 against recipe
    df = pd.read_parquet("data/dataset_2a.parquet")
    sub = df[(df["station_id"] == "POMU0068545") & (df["partition"] == "dev")
             & (df["lead"] == 1)].head(48).reset_index(drop=True)
    res1 = predict_from_features(recipe, models, sub)
    res2 = predict_from_features(recipe, models, sub)
    assert np.isfinite(res1["temp_hat"]).all()
    assert np.array_equal(res1["temp"].to_numpy(), res2["temp"].to_numpy())
    X = feature_matrix(sub, recipe["features"], recipe["target_mode"])
    _, base = make_target(sub, recipe["target_mode"])
    direct = base + models[1].predict(X, num_iteration=None)
    assert np.allclose(res1["temp_hat"].to_numpy(), direct, atol=1e-9)
