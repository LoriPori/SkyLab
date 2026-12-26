"""Build data/dataset_2b.parquet: the Phase 2b §4 splits for C0-C3.

 2b-train   2024 rows of the 7 PT train stations + ES-train stations
 2b-select  H1 2025 rows of the same stations (LOSO selection only)
 2b-test    H2 2025 rows: 7 PT (seen group) + ES-test (unseen group)

The 12 PT test-only stations of stations.csv never appear; no 2026 row of any
kind appears. ES-test stations appear only in 2b-test (their 2024/H1 2025
observations are still read to compute their own trailing bias features, which
use only information available at issue time).

PT rows are taken from the canonical Phase 1 data/dataset.parquet; ES rows are
built with the identical Phase 1 feature path (dataset.recent_bias).
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

from dataset import connect, load_forecast, load_observations, recent_bias
from fetch import RAW, ROOT
from fetch_2b import RAW_2B, load_stations_es

DATASET_1 = ROOT / "data" / "dataset.parquet"
OUT = ROOT / "data" / "dataset_2b.parquet"
ARTIFACTS_2B = ROOT / "artifacts_2b"
STATIONS_PT = ROOT / "stations.csv"

SPLITS = ("2b-train", "2b-select", "2b-test")
FEATURES = ["gfs_temp", "gfs_rh", "gfs_wind", "gfs_cloud", "gfs_pressure",
            "hour_sin", "hour_cos", "doy_sin", "doy_cos", "lat", "lon",
            "elevation", "coast_km", "bias_30d", "bias_30d_hour"]
PT_TRAIN_IDS = ("POI0000LPBJ", "POI0000LPCS", "POI0000LPMR", "POI0000LPMT",
                "POI0000LPOV", "POMU0068545", "POMU0068554")
LAG_DAYS = 3
MIN_HOUR_SAMPLES = 10
MIN_ALL_SAMPLES = 72


def hour_cell_features(error, valid_times, lead):
    """Same-hour 30-day cell count and mean (ungated) at the Phase 1 cutoff.

    n_h is the number of valid error samples for the same UTC hour of day in
    the trailing 30 days ending at valid_time - (lead + 3) days; hour_mean_30d
    is their mean (computed even when n_h < 10, for C1 shrinkage). The gated
    baseline-2 columns bias_30d/bias_30d_hour are already in the frame.
    """
    cut = pd.DatetimeIndex(valid_times) - pd.Timedelta(days=lead + LAG_DAYS)
    grouped = error.groupby(error.index.hour)
    count = grouped.transform(lambda s: s.rolling("30D", min_periods=1).count())
    mean = grouped.transform(lambda s: s.rolling("30D", min_periods=1).mean())
    return count.reindex(cut).to_numpy(), mean.reindex(cut).to_numpy()


def add_cell_features(frame):
    """Add n_h, hour_mean_30d and bias_missing per (station_id, lead)."""
    frame = frame.copy()
    n_h = np.full(len(frame), np.nan)
    hour_mean = np.full(len(frame), np.nan)
    for (sid, lead), idx in frame.groupby(["station_id", "lead"]).groups.items():
        part = frame.loc[idx].sort_values("valid_time")
        hours = pd.date_range(part["valid_time"].iloc[0], part["valid_time"].iloc[-1], freq="h")
        error = part.set_index("valid_time")["error"].reindex(hours)
        count, mean = hour_cell_features(error, part["valid_time"], int(lead))
        n_h[idx] = count
        hour_mean[idx] = mean
    frame["n_h"] = n_h
    frame["hour_mean_30d"] = hour_mean
    frame["bias_missing"] = frame["bias_30d_hour"].isna().astype(int)
    return frame


def station_rows(station, observed, forecast):
    """Phase 1 feature engineering (same as dataset.build_station, no partition)."""
    frames = []
    for lead, group in forecast.groupby("lead"):
        rows = group.sort_values("valid_time").reset_index(drop=True)
        rows["obs_temp"] = observed.reindex(rows["valid_time"]).to_numpy()
        rows["error"] = rows["obs_temp"] - rows["gfs_temp"]
        hours = pd.date_range(rows["valid_time"].iloc[0], rows["valid_time"].iloc[-1], freq="h")
        error = rows.set_index("valid_time")["error"].reindex(hours)
        rows["bias_30d"], rows["bias_30d_hour"] = recent_bias(error, rows["valid_time"], lead)
        frames.append(rows.dropna(subset=["obs_temp", "gfs_temp"]))
    rows = pd.concat(frames, ignore_index=True)
    hour = 2 * math.pi * rows["valid_time"].dt.hour / 24
    day = 2 * math.pi * rows["valid_time"].dt.day_of_year / 365.25
    return rows.assign(
        hour_sin=hour.map(math.sin), hour_cos=hour.map(math.cos),
        doy_sin=day.map(math.sin), doy_cos=day.map(math.cos),
        lat=float(station["lat"]), lon=float(station["lon"]),
        elevation=float(station["elevation"]),
        coast_km=float(station["coast_km"]),
        station_id=station["ghcn_id"])


def split_by_date(valid_time):
    ts = pd.to_datetime(valid_time)
    out = pd.Series("2b-test", index=ts.index, dtype=object)
    out[ts < "2025-07-01"] = "2b-select"
    out[ts < "2025-01-01"] = "2b-train"
    return out


def build_frame():
    pt = pd.read_parquet(DATASET_1)
    pt = pt[pt["station_id"].isin(PT_TRAIN_IDS) & (pt["valid_time"] < "2026-01-01")].copy()
    if set(pt["station_id"]) != set(PT_TRAIN_IDS):
        raise ValueError("Phase 1 dataset is missing PT train stations")
    pt["split"] = split_by_date(pt["valid_time"]).to_numpy()
    pt["group"] = "pt_seen"
    pt["role"] = "train"

    es_frames = []
    for station in load_stations_es():
        sid = station["ghcn_id"]
        observations = [RAW / "ghcnh" / f"{sid}_{year}.parquet" for year in (2024, 2025)]
        if not all(p.exists() for p in observations):
            raise FileNotFoundError(f"missing GHCNh parquet for {sid}")
        forecast_path = RAW_2B / f"{sid}.json"
        if not forecast_path.exists():
            raise FileNotFoundError(f"missing Open-Meteo GFS file for {sid}")
        frame = station_rows(station, load_observations(observations), load_forecast(forecast_path))
        frame["split"] = split_by_date(frame["valid_time"]).to_numpy()
        frame["group"] = station["split"]
        frame["role"] = station["role"]
        keep = (frame["split"].isin(["2b-train", "2b-select"]) if station["split"] == "es_train"
                else frame["split"] == "2b-test")
        es_frames.append(frame[keep])

    frame = pd.concat([pt] + es_frames, ignore_index=True)
    frame = frame[["station_id", "role", "group", "split"] + FEATURES +
                  ["valid_time", "lead", "obs_temp", "error"]]
    frame = add_cell_features(frame)
    frame = frame[["station_id", "role", "group", "split"] + FEATURES +
                  ["valid_time", "lead", "obs_temp", "error", "n_h",
                   "hour_mean_30d", "bias_missing"]]
    frame = frame.sort_values(["station_id", "lead", "valid_time"]).reset_index(drop=True)
    return frame


def validate(frame, es_registry=None):
    """Protocol §4 guards: no 2026, no test-only PT station, ES-test only in test."""
    ts = pd.to_datetime(frame["valid_time"])
    if (ts >= "2026-01-01").any():
        raise ValueError("2b dataset contains 2026 rows")
    pt_all = pd.read_csv(STATIONS_PT)
    quarantined = set(pt_all.loc[pt_all["role"] == "test", "ghcn_id"])
    if set(frame["station_id"]) & quarantined:
        raise ValueError("PT test-only stations leaked into dataset_2b")
    es = es_registry if es_registry is not None else load_stations_es()
    es_train = {s["ghcn_id"] for s in es if s["split"] == "es_train"}
    es_test = {s["ghcn_id"] for s in es if s["split"] == "es_test"}
    allowed = {
        "2b-train": (set(PT_TRAIN_IDS) | es_train, "2024"),
        "2b-select": (set(PT_TRAIN_IDS) | es_train, "2025-H1"),
        "2b-test": (set(PT_TRAIN_IDS) | es_test, "2025-H2"),
    }
    for split, (stations, window) in allowed.items():
        part = frame[frame["split"] == split]
        if set(part["station_id"]) - stations:
            raise ValueError(f"{split} has unexpected stations: "
                             f"{sorted(set(part['station_id']) - stations)}")
        if split == "2b-train" and (ts[part.index] >= "2025-01-01").any():
            raise ValueError("2b-train has rows after 2024")
        if split == "2b-select" and not ((ts[part.index] >= "2025-01-01") &
                                         (ts[part.index] < "2025-07-01")).all():
            raise ValueError("2b-select rows outside H1 2025")
        if split == "2b-test" and not ((ts[part.index] >= "2025-07-01") &
                                       (ts[part.index] < "2026-01-01")).all():
            raise ValueError("2b-test rows outside H2 2025")
        if part.empty:
            raise ValueError(f"{split} is empty")
    if set(frame["station_id"]) & es_test - set(frame.loc[frame["split"] == "2b-test", "station_id"]):
        raise ValueError("ES-test station outside 2b-test")
    if set(frame["station_id"]) & es_test & set(frame.loc[frame["split"] != "2b-test", "station_id"]):
        raise ValueError("ES-test station leaked into train/select")
    if frame[["gfs_temp", "obs_temp", "valid_time", "lead"]].isna().any().any():
        raise ValueError("core columns contain nulls")
    return True


def main():
    frame = build_frame()
    validate(frame)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    con = connect()
    con.register("dataset", frame)
    con.execute(f"COPY dataset TO '{OUT.as_posix()}' (FORMAT PARQUET)")
    digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
    counts = frame.groupby(["split", "group", "lead"]).size().reset_index(name="rows")
    ARTIFACTS_2B.mkdir(parents=True, exist_ok=True)
    summary = {
        "file": OUT.name, "sha256": digest, "rows": int(len(frame)),
        "stations": int(frame["station_id"].nunique()),
        "counts": counts.to_dict("records"),
        "features": FEATURES,
        "bias_missing_share": {
            "bias_30d": float(frame["bias_30d"].isna().mean()),
            "bias_30d_hour": float(frame["bias_30d_hour"].isna().mean()),
        },
        "n_h_quantiles": frame["n_h"].quantile([0.0, 0.1, 0.5, 0.9, 1.0]).to_dict(),
        "hour_mean_missing_share": float(frame["hour_mean_30d"].isna().mean()),
    }
    (ARTIFACTS_2B / "dataset_2b.json").write_text(
        json.dumps(summary, indent=1), encoding="utf-8")
    print(counts.to_string(index=False))
    print(f"wrote {OUT.name}: {len(frame)} rows, sha256 {digest[:16]}…")


if __name__ == "__main__":
    main()
