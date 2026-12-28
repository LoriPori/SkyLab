"""Feature sets, split guards and matrix helpers for the correction model."""
import numpy as np
import pandas as pd

from fetch import load_stations

TARGET = "error"
BIAS = ["bias_30d", "bias_30d_hour"]
COAST = ["coast_km"]
BASE = [
    "gfs_temp", "gfs_rh", "gfs_wind", "gfs_cloud", "gfs_pressure",
    "hour_sin", "hour_cos", "doy_sin", "doy_cos",
    "lat", "lon", "elevation",
]
FORBIDDEN = {"obs_temp", TARGET, "station_id", "role", "partition", "valid_time"}


def features(use_bias=True, use_coast=True):
    """Feature columns: base inputs, optionally coast distance and recent bias."""
    columns = list(BASE)
    if use_coast:
        columns += COAST
    if use_bias:
        columns += BIAS
    if FORBIDDEN & set(columns):
        raise ValueError(f"forbidden feature columns: {sorted(FORBIDDEN & set(columns))}")
    return columns


def load(path):
    return pd.read_parquet(path)


def train_ids():
    return {station["ghcn_id"] for station in load_stations() if station["role"] == "train"}


def load_training(path):
    """Rows a model may see: train and tune partitions of the train-role stations only."""
    frame = load(path)
    frame = frame[frame["partition"].isin(["train", "tune"])].reset_index(drop=True)
    if set(frame["station_id"]) != train_ids():
        raise ValueError("training frame must hold exactly the train-role stations")
    if (frame["role"] != "train").any():
        raise ValueError("test-only stations leaked into training")
    return frame


def load_test(path):
    """Rows held out for the single test evaluation: July-December 2026, all stations."""
    frame = load(path)
    frame = frame[frame["partition"] == "test"].reset_index(drop=True)
    expected = {station["ghcn_id"] for station in load_stations()}
    if set(frame["station_id"]) != expected:
        raise ValueError("test frame must hold every station")
    return frame


def blank_bias(frame):
    """Copy with the recent-bias columns missing, as at a point between stations."""
    out = frame.copy()
    out[BIAS] = np.nan
    return out


def matrix(frame, columns):
    if FORBIDDEN & set(columns):
        raise ValueError(f"forbidden feature columns: {sorted(FORBIDDEN & set(columns))}")
    return (frame[columns].to_numpy(dtype="float32"),
            frame[TARGET].to_numpy(dtype="float32"))

# "Brevity is the soul of wit."
# — William Shakespeare, Hamlet, Act II, Scene 2
