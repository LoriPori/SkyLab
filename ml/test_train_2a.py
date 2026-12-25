"""Offline tests for WP6 train_2a (tiny synthetic data, no network)."""
import json
from pathlib import Path

import pytest

from train_2a import passes_gate, recipe_fingerprint, train_recipe


def test_passes_gate_rule():
    assert passes_gate(0.10, 0.0) is True
    assert passes_gate(0.09, 0.12) is True
    assert passes_gate(0.11, -0.001) is False
    assert passes_gate(0.09, 0.09) is False
    assert passes_gate(None, 0.2) is False


def test_recipe_fingerprint_ignores_timestamps_and_runtime():
    r = {"features": ["a"], "frozen": True, "created": "t1", "elapsed_s": 10, "recipe_sha256": "x"}
    r2 = {**r, "created": "t2", "elapsed_s": 99}
    assert recipe_fingerprint(r) == recipe_fingerprint(r2)
    assert recipe_fingerprint(r) != recipe_fingerprint({**r2, "features": ["b"]})


def test_tiny_train_recipe_is_deterministic(tmp_path):
    import numpy as np
    import pandas as pd
    from test_experiments_2a import _synthetic_train_frame
    from phase2a_experiments import blocks_for_mode

    # give synthetic frame the extra columns used by the E1/E2/E5 subset below
    df1 = _synthetic_train_frame(n_stations=4, days=90)
    df2 = df1.copy()
    df2["lead"] = 2
    df2["obs_temp"] = df2["obs_temp"] + 0.3
    df = pd.concat([df1, df2], ignore_index=True)
    rng = np.random.default_rng(1)
    df["wind_u"] = rng.normal(0, 1, len(df))
    cols = ["gfs_temp", "ecmwf_temp", "model_mean", "wind_u", "region", "normal",
            "elev_diff", "bias_30d", "bias_30d_hour", "hour_sin", "doy_sin"]
    grid = [
        {"num_leaves": 7, "min_data_in_leaf": 20, "lambda_l2": 1.0},
        {"num_leaves": 15, "min_data_in_leaf": 30, "lambda_l2": 0.0},
    ]
    d1 = tmp_path / "r1"; d2 = tmp_path / "r2"
    d1.mkdir(); d2.mkdir()
    r1, _ = train_recipe(df, cols, grid=grid, n_splits=3, max_rounds=15, early_stop=5,
                         n_boot=50, save_models_to=d1, verbose=False)
    r2, _ = train_recipe(df, cols, grid=grid, n_splits=3, max_rounds=15, early_stop=5,
                         n_boot=50, save_models_to=d2, verbose=False)
    assert r1["recipe_sha256"] == r2["recipe_sha256"]
    for lead in ("1", "2"):
        b1 = (d1 / r1["leads"][lead]["model_file"]).read_bytes()
        b2 = (d2 / r2["leads"][lead]["model_file"]).read_bytes()
        assert b1 == b2  # deterministic booster binaries
    assert set(r1["variants_audit"]) == {"gfs_plus_bias", "anomaly"}
    json.dumps(r1, allow_nan=False)
