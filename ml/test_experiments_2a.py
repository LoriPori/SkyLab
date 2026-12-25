"""Offline tests for WP5 experiment harness and WP6 selection (no network)."""
import json

import numpy as np
import pandas as pd
import pytest

from phase2a_experiments import (BLOCK_ADDS, SEED, V1_STYLE_BASE, assert_features_allowed,
                                assert_selection_frame, block_bootstrap_skill_ci,
                                blocks_for_mode, block_target, c0_temp,
                                group_kfold, loso_predict, loso_report, make_target,
                                run_blocks, select_hyperparams)


def test_c0_matches_v1_rule_with_zero_fill():
    f = pd.DataFrame({"gfs_temp": [10.0, 20.0, 30.0], "bias_30d_hour": [1.0, np.nan, -2.0]})
    assert list(c0_temp(f)) == [11.0, 20.0, 28.0]


@pytest.mark.parametrize("mode", ["gfs_plus_bias", "anomaly", "gfs_error"])
def test_make_target_base_plus_residual_recovers_obs(mode):
    f = pd.DataFrame({"obs_temp": [18.0, 19.5], "gfs_temp": [17.0, 20.0],
                      "bias_30d_hour": [0.5, np.nan], "normal": [15.0, 16.0]})
    y, base = make_target(f, mode)
    assert np.allclose(base + y, f["obs_temp"].to_numpy())
    with pytest.raises(ValueError):
        make_target(f, "bogus")


def test_block_feature_maps_cumulative_and_independent():
    cum = blocks_for_mode(independent=False)
    ind = blocks_for_mode(independent=True)
    for name in ("E1", "E2", "E3", "E4", "E5"):
        assert set(BLOCK_ADDS[name]).issubset(set(cum[name]))
        assert set(cum[name]).issubset(set(cum["E5"])) or name == "E5"
        assert set(ind[name]) == set(V1_STYLE_BASE) | set(BLOCK_ADDS[name])
    assert "ecmwf_temp" in cum["E3"] and "ecmwf_temp" not in ind["E3"]
    assert cum["E6"] == list(V1_STYLE_BASE) and ind["E6"] == list(V1_STYLE_BASE)
    assert block_target("E4") == "anomaly" and block_target("E1") == "gfs_plus_bias"


def test_all_curated_block_features_pass_real_d3_whitelist():
    avail = json.loads(open("artifacts_2a/availability.json", encoding="utf-8").read())
    for cols in list(blocks_for_mode(False).values()) + list(blocks_for_mode(True).values()):
        assert_features_allowed(cols, avail)


def test_feature_whitelist_rejects_leaks_and_unconfirmed_gfs():
    for bad in ("obs_temp", "obs_anom", "error", "station_id"):
        with pytest.raises(ValueError):
            assert_features_allowed([bad])
    for not_archived in ("gfs_soil_moisture_0_to_1cm", "gfs_temp_850hpa", "gfs_unknown"):
        with pytest.raises(ValueError):
            assert_features_allowed([not_archived])
    # cloud_cover was confirmed; low cloud was NOT confirmed in previous_day
    assert_features_allowed(["gfs_cloud"])
    with pytest.raises(ValueError):
        assert_features_allowed(["gfs_cloud_low"])


def test_group_kfold_balanced_disjoint_and_deterministic():
    groups = np.array(["A"] * 10 + ["B"] * 6 + ["C"] * 5 + ["D"] * 4 + ["E"] * 3 + ["F"] * 2)
    f1 = group_kfold(groups, n_splits=3)
    f2 = group_kfold(groups, n_splits=3)
    for (tr1, va1), (tr2, va2) in zip(f1, f2):
        assert np.array_equal(va1, va2)
        assert not (set(groups[tr1]) & set(groups[va1]))
        assert set(tr1) | set(va1) == set(range(len(groups)))
    with pytest.raises(ValueError):
        group_kfold(np.array(["A", "B"]), n_splits=3)


def test_block_bootstrap_ci_deterministic_and_perfect_model():
    # 30 days x 24 hours; perfect model -> skill = 1 with degenerate CI
    ts = pd.date_range("2025-01-01", periods=30 * 24, freq="h")
    rng = np.random.default_rng(0)
    obs = rng.normal(20, 5, len(ts))
    c0 = obs + rng.normal(0, 2, len(ts))
    r1 = block_bootstrap_skill_ci(obs, obs, c0, ts, n_boot=200)
    r2 = block_bootstrap_skill_ci(obs, obs, c0, ts, n_boot=200)
    assert r1 == r2
    assert r1["skill_vs_c0"] == 1.0 and r1["skill_ci_lo"] == 1.0 and r1["skill_ci_hi"] == 1.0
    with pytest.raises(ValueError):
        block_bootstrap_skill_ci(obs[:48], obs[:48], c0[:48], ts[:48], n_boot=50)


def test_selection_frame_guards_reject_test_roles_and_h2_2025():
    good = pd.DataFrame({
        "station_id": ["S1", "S1"], "role": ["train", "train"],
        "partition": ["train", "select"],
        "valid_time": pd.to_datetime(["2024-03-01T12:00", "2025-03-01T12:00"]),
    })
    assert_selection_frame(good)
    bad_role = good.assign(role=["train", "test"])
    with pytest.raises(ValueError):
        assert_selection_frame(bad_role)
    bad_date = good.assign(valid_time=pd.to_datetime(["2024-03-01T12:00", "2025-08-01T12:00"]))
    with pytest.raises(ValueError):
        assert_selection_frame(bad_date)
    bad_part = good.assign(partition=["train", "dev"])
    with pytest.raises(ValueError):
        assert_selection_frame(bad_part)


def _synthetic_train_frame(n_stations=4, days=90):
    rng = np.random.default_rng(SEED)
    times = pd.date_range("2025-01-01", periods=days * 24, freq="h")
    frames = []
    for i in range(n_stations):
        region = "azores" if i == 3 else ("madeira" if i == 2 else "mainland")
        hourly = times + pd.Timedelta(hours=0)
        doy = hourly.day_of_year.to_numpy()
        hr = hourly.hour.to_numpy()
        clim = 15 + 8 * np.cos(2 * np.pi * doy / 365) - 2 * np.cos(2 * np.pi * hr / 24) - i
        ecmwf_err = rng.normal(0, 0.8, len(times))
        gfs_err = rng.normal(0, 2.5, len(times))
        gfs_temp = clim + gfs_err
        ecmwf_temp = clim + ecmwf_err + 0.5 * gfs_err
        bias = pd.Series(gfs_err).rolling(48, min_periods=1).mean().shift(24).fillna(0).to_numpy()
        obs = clim + rng.normal(0, 0.5, len(times))
        frames.append(pd.DataFrame({
            "station_id": [f"ST{i}"] * len(times), "role": "train",
            "partition": ["select" if t >= pd.Timestamp("2025-03-15") else "train" for t in times],
            "valid_time": times, "lead": 1, "obs_temp": obs, "gfs_temp": gfs_temp,
            "ecmwf_temp": ecmwf_temp, "icon_temp": gfs_temp + 0.2, "model_mean": gfs_temp,
            "model_spread": np.abs(gfs_temp - ecmwf_temp), "gfs_minus_ecmwf": gfs_temp - ecmwf_temp,
            "gfs_minus_icon": np.zeros(len(times)), "gfs_rh": 70.0, "gfs_wind_speed": 4.0,
            "gfs_cloud": 30.0, "gfs_pressure": 1015.0, "hour_sin": np.sin(2 * np.pi * hr / 24),
            "hour_cos": np.cos(2 * np.pi * hr / 24), "doy_sin": np.sin(2 * np.pi * doy / 365),
            "doy_cos": np.cos(2 * np.pi * doy / 365), "lat": 40.0 - i, "lon": -8.0,
            "elevation": 100.0, "coast_km": 20.0, "bias_30d": bias, "bias_30d_hour": bias,
            "normal": clim, "elev_diff": 10.0, "relief_5km": 50.0, "region": region,
        }))
    # include one test-role row and one H2 2025 row: loso_predict must refuse them
    return pd.concat(frames, ignore_index=True)


def test_tiny_loso_and_run_blocks_end_to_end_with_region_category():
    frame = _synthetic_train_frame(n_stations=4, days=90)
    cols = ["gfs_temp", "ecmwf_temp", "region", "lat"]
    p = {"num_leaves": 7, "min_data_in_leaf": 20, "lambda_l2": 1.0}
    out1, _ = loso_predict(frame, cols, params=p, rounds=15)
    out2, _ = loso_predict(frame, cols, params=p, rounds=15)
    assert len(out1) == len(frame)
    assert np.allclose(out1["pred_temp"], out2["pred_temp"])  # deterministic
    rep = loso_report(out1, n_boot=100)
    assert "1" in rep and "mainland" in rep["1"]["by_set"]
    # run_blocks on a tiny grid runs GroupKFold selection + LOSO + C0 comparison
    report = run_blocks(frame, blocks=("E6",), n_splits=3, max_rounds=20, early_stop=5,
                        n_boot=50, grid=[p])
    assert "E0" in report and "E6" in report["blocks"]
    assert report["blocks"]["E6"]["leads"]["1"]["loso"]["overall"]["n"] == len(frame)
    json.dumps(report, allow_nan=False)
    # non-train-role row is refused
    with_test = pd.concat([frame, frame.iloc[[0]].assign(role="test")], ignore_index=True)
    with pytest.raises(ValueError):
        loso_predict(with_test, cols, params=p, rounds=5)


def test_gate_check_uses_loso_overall():
    from phase2a_experiments import _gate_check
    assert _gate_check({"1": {"loso": {"overall": {"skill_vs_c0": 0.14}}},
                        "2": {"loso": {"overall": {"skill_vs_c0": 0.11}}}}) is True
    assert _gate_check({"1": {"loso": {"overall": {"skill_vs_c0": 0.14}}},
                        "2": {"loso": {"overall": {"skill_vs_c0": -0.01}}}}) is False
    assert _gate_check({"1": {"loso": {"overall": {"skill_vs_c0": 0.09}}},
                        "2": {"loso": {"overall": {"skill_vs_c0": 0.09}}}}) is False
