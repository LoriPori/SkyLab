"""Phase 2b challengers C0-C2 (protocol §5): shared definitions and helpers.

C0  baseline 2: gfs_temp + bias_30d_hour (missing -> raw GFS).
C1  shrinkage: (n_h * hour_mean_30d + k * bias_30d) / (n_h + k), k=10;
    n_h == 0 -> bias_30d; missing bias_30d -> raw GFS.
C2  residual LightGBM on top of C1 with the 17 fixed features.
"""
from __future__ import annotations

import numpy as np

C1_K = 10
C1_SENSITIVITY_KS = (5, 10, 20)
C2_FEATURES = [
    "gfs_temp", "gfs_rh", "gfs_wind", "gfs_cloud", "gfs_pressure",
    "hour_sin", "hour_cos", "doy_sin", "doy_cos", "lat", "lon", "elevation",
    "coast_km", "bias_30d", "bias_30d_hour", "n_h", "bias_missing",
]
C2_GRID = {
    "num_leaves": [15, 31, 63],
    "min_data_in_leaf": [200, 500],
    "lambda_l2": [0.0, 1.0],
}
C2_BASE_PARAMS = {
    "objective": "regression_l1", "metric": "l1", "learning_rate": 0.05,
    "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1,
    "verbosity": -1, "seed": 42, "deterministic": True, "force_row_wise": True,
    "num_threads": 4,
}
C2_MAX_ROUNDS = 4000
C2_EARLY_STOP = 100


def c0_error(frame):
    """Error prediction of baseline 2 (missing same-hour bias -> raw GFS)."""
    return frame["bias_30d_hour"].fillna(0.0).to_numpy(dtype="float64")


def c1_error(frame, k=C1_K):
    """Error prediction of the shrinkage baseline C1 (§5)."""
    mean_all = frame["bias_30d"].to_numpy(dtype="float64")
    mean_h = frame["hour_mean_30d"].to_numpy(dtype="float64")
    n_h = frame["n_h"].to_numpy(dtype="float64")
    out = np.zeros(len(frame), dtype="float64")
    has_all = ~np.isnan(mean_all)
    zero = has_all & (n_h == 0)
    out[zero] = mean_all[zero]
    shrink = has_all & (n_h > 0) & ~np.isnan(mean_h)
    out[shrink] = ((n_h[shrink] * mean_h[shrink] + k * mean_all[shrink])
                   / (n_h[shrink] + k))
    return out


def c2_matrix(frame, columns=C2_FEATURES):
    return frame[columns].to_numpy(dtype="float32")


def c2_target(frame, k=C1_K):
    """Residual target y = obs - (gfs + C1 bias)."""
    obs = frame["obs_temp"].to_numpy(dtype="float64")
    gfs = frame["gfs_temp"].to_numpy(dtype="float64")
    return obs - (gfs + c1_error(frame, k))


def c2_error(frame, booster, columns=C2_FEATURES, k=C1_K, num_iteration=None):
    """Error prediction of C2 (C1 bias + residual model), aligned with frame."""
    X = c2_matrix(frame, columns)
    pred = booster.predict(X, num_iteration=num_iteration)
    return c1_error(frame, k) + np.asarray(pred, dtype="float64")
