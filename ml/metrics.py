"""Scoring helpers: MAE, skill, grouped tables, losing days and the gate rule."""
import numpy as np
import pandas as pd

LISBON = "Europe/Lisbon"


def corrected(frame, pred_error):
    """Forecast after adding the predicted error to raw GFS."""
    return frame["gfs_temp"].to_numpy(dtype="float64") + np.asarray(pred_error, dtype="float64")


def score(frame, pred_error):
    obs = frame["obs_temp"].to_numpy(dtype="float64")
    diff = corrected(frame, pred_error) - obs
    return {
        "n": int(len(frame)),
        "mae": float(np.mean(np.abs(diff))),
        "rmse": float(np.sqrt(np.mean(diff ** 2))),
        "bias": float(np.mean(diff)),
    }


def skill(model_mae, raw_mae):
    """Share of raw GFS's MAE removed by a method (0.10 = 10 % better)."""
    return float(1.0 - model_mae / raw_mae) if raw_mae else float("nan")


def score_all(frame, predictions, by=()):
    """Long table: one row per group and method, skill measured against raw GFS.

    predictions: {method: error prediction aligned with frame}. Raw GFS is the
    zero-error prediction and must be present under the key "raw".
    """
    groups = list(by)
    rows = []
    if groups:
        indices = frame.groupby(groups, sort=True).indices
        blocks = [(keys if isinstance(keys, tuple) else (keys,), idx)
                  for keys, idx in indices.items()]
    else:
        blocks = [((), np.arange(len(frame)))]
    for keys, idx in blocks:
        part = frame.iloc[idx]
        raw_mae = score(part, np.asarray(predictions["raw"])[idx])["mae"]
        for method, pred in predictions.items():
            result = score(part, np.asarray(pred)[idx])
            result.update(method=method, skill=skill(result["mae"], raw_mae))
            for name, value in zip(groups, keys):
                result[name] = value
            rows.append(result)
    columns = groups + ["method", "n", "mae", "rmse", "bias", "skill"]
    return pd.DataFrame(rows)[columns]


def label(frame):
    """Scenario label: train, tune, test_seen (7 train stations) or test_unseen (12)."""
    out = pd.Series(frame["partition"].astype(str), index=frame.index)
    test = frame["partition"] == "test"
    out[test & (frame["role"] == "train")] = "test_seen"
    out[test & (frame["role"] == "test")] = "test_unseen"
    return out


def local_dates(valid_time, tz=LISBON):
    series = pd.to_datetime(pd.Series(valid_time).reset_index(drop=True))
    if series.dt.tz is None:
        series = series.dt.tz_localize("UTC")
    return series.dt.tz_convert(tz).dt.date


def losing_days(frame, model_error, raw_error, tz=LISBON):
    """Daily MAE of the model and of raw GFS, on local calendar days."""
    obs = frame["obs_temp"].to_numpy(dtype="float64")
    data = pd.DataFrame({
        "date": local_dates(frame["valid_time"], tz).to_numpy(),
        "model": np.abs(corrected(frame, model_error) - obs),
        "raw": np.abs(corrected(frame, raw_error) - obs),
    })
    daily = data.groupby("date").agg(
        n=("model", "size"), model_mae=("model", "mean"), raw_mae=("raw", "mean")
    ).reset_index()
    daily["diff"] = daily["model_mae"] - daily["raw_mae"]
    daily["lost"] = daily["diff"] > 0
    return daily.sort_values("date").reset_index(drop=True)


def beats(model_mae, reference_mae, margin=0.10):
    """True when model_mae is at least margin below reference_mae."""
    return bool(model_mae <= (1.0 - margin) * reference_mae)

# "The fool doth think he is wise, but the wise man knows himself to be a fool."
# — William Shakespeare, As You Like It, Act V, Scene 1
