"""Offline tests for Phase 2b: ES selection, splits, C1 shrinkage and gates."""
import numpy as np
import pandas as pd
import pytest

from phase2b_models import c0_error, c1_error
from phase2b_eval import apply_gates, moving_block_bootstrap, ar1_adjusted_t
from stations_es import haversine_km, stratified_split


def test_haversine_known_distance():
    # Lisboa -> Porto ~ 274 km
    d = haversine_km(38.717, -9.150, 41.230, -8.680)
    assert 260 < d < 290


def test_stratified_split_is_deterministic_and_70_30():
    frame = pd.DataFrame({
        "ghcn_id": [f"S{i:02d}" for i in range(20)],
        "elevation": [100.0] * 14 + [900.0] * 6,
    })
    a = stratified_split(frame, seed=42)
    b = stratified_split(frame, seed=42)
    assert a.equals(b)
    assert (a == "es_train").sum() == 14 and (a == "es_test").sum() == 6
    high = frame["elevation"] >= 600
    assert (a[high] == "es_test").sum() >= 1 and (a[high] == "es_train").sum() >= 1


def test_c1_shrinkage_rules():
    frame = pd.DataFrame({
        "bias_30d_hour": [np.nan, 2.0, np.nan, np.nan],
        "bias_30d": [1.0, 1.0, np.nan, 4.0],
        "hour_mean_30d": [np.nan, 2.0, np.nan, 5.0],
        "n_h": [0.0, 5.0, 3.0, 20.0],
    })
    out = c1_error(frame, k=10)
    # row 0: n_h=0 -> mean_all; row 1: (5*2 + 10*1)/15; row 2: mean_all NaN -> 0 (raw);
    # row 3: (20*5 + 10*4)/30
    assert out[0] == pytest.approx(1.0)
    assert out[1] == pytest.approx((5 * 2.0 + 10 * 1.0) / 15)
    assert out[2] == pytest.approx(0.0)
    assert out[3] == pytest.approx((20 * 5.0 + 10 * 4.0) / 30)


def test_c0_missing_bias_falls_back_to_raw():
    frame = pd.DataFrame({"bias_30d_hour": [np.nan, 0.5]})
    assert np.allclose(c0_error(frame), [0.0, 0.5])


def _result(mae_l1, mae_l2, c0_l1, c0_l2, unseen_mae, unseen_c0, worst):
    return {
        "leads": {"1": {"mae": mae_l1, "mae_c0": c0_l1},
                  "2": {"mae": mae_l2, "mae_c0": c0_l2}},
        "groups": {"pt_seen": {"mae": mae_l1, "mae_c0": c0_l1},
                   "es_test": {"mae": unseen_mae, "mae_c0": unseen_c0}},
        "stations": {"A": {"worse_than_c0": worst}},
    }


def test_gates_pass_when_all_conditions_hold():
    r = _result(0.85, 0.86, 1.00, 1.00, 0.95, 1.00, 0.05)
    g = apply_gates(r)
    assert g["H1_pooled_mae_below_c0_both_leads"] and g["H2_ge_10pct_one_lead_not_worse_other"]
    assert g["H3_unseen_pooled_mae_le_c0"] and g["H4_no_station_worse_than_10pct"]
    assert g["passes_all"]


def test_gates_fail_on_small_gain_or_worse_station():
    r = _result(0.95, 0.99, 1.00, 1.00, 0.95, 1.00, 0.05)
    assert not apply_gates(r)["H2_ge_10pct_one_lead_not_worse_other"]
    r = _result(0.85, 0.86, 1.00, 1.00, 0.95, 1.00, 0.11)
    assert not apply_gates(r)["H4_no_station_worse_than_10pct"]


def test_bootstrap_and_ar1_helpers():
    diffs = np.array([-0.1, 0.02, -0.05, 0.03] * 20)
    boot = moving_block_bootstrap(diffs, n_boot=200)
    assert boot["n_days"] == 80 and boot["ci_low"] <= boot["mean"] <= boot["ci_high"]
    ar1 = ar1_adjusted_t(diffs)
    assert -1 <= ar1["rho"] <= 1 and 0 <= ar1["p"] <= 1


def test_dataset_2b_guards_on_real_artifact():
    from pathlib import Path
    import dataset_2b
    path = Path(__file__).parent / "data" / "dataset_2b.parquet"
    if not path.exists():
        pytest.skip("dataset_2b.parquet not built locally")
    frame = pd.read_parquet(path)
    assert dataset_2b.validate(frame)
    assert set(frame["split"]) == {"2b-train", "2b-select", "2b-test"}
    assert frame["valid_time"].max() < pd.Timestamp("2026-01-01")


def test_live_gates_pass_and_fail():
    from phase2b_shadow import apply_live_gates
    res = {
        "leads": {"1": {"mae_c4": 0.80, "mae_c0": 1.0},
                  "2": {"mae_c4": 0.85, "mae_c0": 1.0}},
        "groups": {"pt_unseen": {"n": 100, "mae_c4": 0.90, "mae_c0": 1.0}},
        "stations": {"A": {"worse_than_c0": -0.05}},
        "l2_threshold": 0.15,
    }
    assert apply_live_gates(res)["passes_all"]
    res["leads"]["1"]["mae_c4"] = 0.98  # 2 % < 5 % minimum on the other lead
    assert not apply_live_gates(res)["passes_all"]


def test_shadow_store_roundtrip(tmp_path):
    from datetime import date
    from publish import LocalStore
    import phase2b_shadow as shadow
    out = pd.DataFrame({
        "issue": ["2026-12-25"], "station_id": ["POI0000LPBJ"], "name": ["Beja"],
        "group": ["pt_seen"], "lead": [1],
        "valid_time": pd.to_datetime(["2026-12-26 00:00"]),
        "gfs_temp": [8.7], "c0_temp": [7.93], "c4_temp": [7.50],
        "bias_30d_hour": [-0.77], "fallback": [False],
    })
    store = LocalStore(tmp_path)
    key = shadow._publish_issue(out, date(2026, 12, 25), store)
    assert key == "shadow_2b/history/2026-12-25.parquet"
    loaded = shadow._load_history(store)
    assert len(loaded) == 1 and loaded["station_id"].iloc[0] == "POI0000LPBJ"


def test_shadow_store_roundtrip(tmp_path):
    from datetime import date
    from publish import LocalStore
    import phase2b_shadow as shadow
    out = pd.DataFrame({
        "issue": ["2026-12-25"], "station_id": ["POI0000LPBJ"], "name": ["Beja"],
        "group": ["pt_seen"], "lead": [1],
        "valid_time": pd.to_datetime(["2026-12-26 00:00"]),
        "gfs_temp": [8.7], "c0_temp": [7.93], "c4_temp": [7.50],
        "bias_30d_hour": [-0.77], "fallback": [False],
    })
    store = LocalStore(tmp_path)
    key = shadow._publish_issue(out, date(2026, 12, 25), store)
    assert key == "shadow_2b/history/2026-12-25.parquet"
    loaded = shadow._load_history(store)
    assert len(loaded) == 1 and loaded["station_id"].iloc[0] == "POI0000LPBJ"
