"""Phase 2a dataset builder (WP3, core functions).

One row per (station, valid hour, lead) for the 24 stations in stations_2a.csv.
This module holds the pure parts — reading the 2a forecast files, combining the
models, bias features with the v1 issue-time cutoff, partitions and guards — so
they can be built and tested offline.  Anomaly features need hourly normals;
pass them to build_station_2a (WP4 supplies them), otherwise they are NaN.

    Partition rule (plan WP3 + D8, local dates in Europe/Lisbon):
      train  2024-02-04 .. 2024-12-31      (train-role stations; D8 ECMWF start)
  select 2025-01-01 .. 2025-06-30      (train-role stations)
  H2 2025 is never emitted (invariant 1).
  dev    2026-01-01 .. 2026-06-30      (all sets)
  dev2   2026-07-01 .. 2026-12-21      (pt_live set only, per plan)
  valid dates from 2026-12-26 are never emitted (invariant 2; everything after
  the live cutoff 2026-12-21 is dropped anyway).
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from dataset import connect, load_observations, recent_bias
from fetch import LAG_DAYS
from fetch_2a import RAW_2A, ROOT, load_registry
from guards_2a import assert_trainable, local_date

RAW_GHCNH = ROOT / "data" / "raw" / "ghcnh"
RAW_IEM = ROOT / "data" / "raw_2a" / "iem"
V1_DATASET = ROOT / "data" / "dataset.parquet"
TARGET_DIR = ROOT / "data"
ARTIFACTS = ROOT / "artifacts_2a"
LOCAL_TZ = ZoneInfo("Europe/Lisbon")

TRAIN_END = date(2024, 12, 31)
# D8 (cleared): ECMWF archive starts 2024-02-04; drop earlier 2024 rows from train
TRAIN_START_2A = date(2024, 2, 4)
SELECT_START, SELECT_END = date(2025, 1, 1), date(2025, 6, 30)
DEV_START, DEV_END = date(2026, 1, 1), date(2026, 6, 30)
DEV2_START, LIVE_END = date(2026, 7, 1), date(2026, 12, 21)

# Short column names per model variable (the WP2 probe whitelist).
VAR_SHORT = {
    "temperature_2m": "temp", "relative_humidity_2m": "rh",
    "wind_speed_10m": "wind_speed", "wind_direction_10m": "wind_dir",
    "cloud_cover": "cloud", "pressure_msl": "pressure",
    "shortwave_radiation": "shortwave", "dew_point_2m": "dewpoint",
}
MODEL_PREFIX = {"gfs_global": "gfs", "ecmwf_ifs025": "ecmwf",
                "icon_eu": "icon", "icon_global": "icon"}


def load_forecast_2a(path, model):
    """One 2a Open-Meteo JSON file to long form: valid_time, lead, <prefix>_<var>."""
    hourly = json.loads(Path(path).read_text(encoding="utf-8"))["hourly"]
    prefix = MODEL_PREFIX[model]
    times = pd.to_datetime(hourly["time"])
    frames = []
    for lead in (1, 2):
        columns = {}
        for key, values in hourly.items():
            if key == "time":
                continue
            variable, _, suffix = key.rpartition("_previous_day")
            if suffix != str(lead) or variable not in VAR_SHORT:
                continue
            columns[f"{prefix}_{VAR_SHORT[variable]}"] = pd.to_numeric(
                pd.Series(values, dtype="float64"), errors="coerce")
        frame = pd.DataFrame(columns)
        frame["valid_time"] = times
        frame["lead"] = lead
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)


def load_forecast_set(sid, models, directory=RAW_2A):
    """Merge one station's model files into one (valid_time, lead) frame.

    Models are outer-merged so a model that is missing at a timestamp stays NaN
    rather than removing the row; the number of non-null model temperatures is
    kept in model_n.
    """
    merged = None
    for model in models:
        path = Path(directory) / f"{sid}_{model}.json"
        frame = load_forecast_2a(path, model)
        merged = frame if merged is None else merged.merge(
            frame, on=["valid_time", "lead"], how="outer", validate="one_to_one")
    return merged.sort_values(["valid_time", "lead"]).reset_index(drop=True)


def combine_models(frame):
    """Model mean/spread, GFS-derived wind components and run-to-run jumpiness."""
    out = frame.copy()
    temps = [c for c in ("gfs_temp", "ecmwf_temp", "icon_temp") if c in out]
    out["model_n"] = out[temps].notna().sum(axis=1)
    out["model_mean"] = out[temps].mean(axis=1, skipna=True)
    out["model_spread"] = out[temps].std(axis=1, skipna=True, ddof=1)
    if "gfs_temp" in out and "ecmwf_temp" in out:
        out["gfs_minus_ecmwf"] = out["gfs_temp"] - out["ecmwf_temp"]
    if "gfs_temp" in out and "icon_temp" in out:
        out["gfs_minus_icon"] = out["gfs_temp"] - out["icon_temp"]
    if "gfs_wind_speed" in out and "gfs_wind_dir" in out:
        direction = np.deg2rad(out["gfs_wind_dir"])
        out["wind_u"] = -out["gfs_wind_speed"] * np.sin(direction)
        out["wind_v"] = -out["gfs_wind_speed"] * np.cos(direction)
    # Run-to-run change: day-1 minus day-2 value for the same valid hour. For
    # lead 1 that is the run at issue time against the run 24 h earlier; for
    # lead 2 it needs previous_day3, which is not downloaded, so it is NaN.
    if "gfs_temp" in out:
        piv = out.pivot_table(index="valid_time", columns="lead", values="gfs_temp")
        change = (piv[1] - piv[2]).abs() if (1 in piv and 2 in piv) else pd.Series(dtype=float)
        out["jumpiness"] = (out["valid_time"].map(change)
                            if len(change) else np.nan)
        out.loc[out["lead"] != 1, "jumpiness"] = np.nan
    return out


def bias_features(error, valid_times, lead):
    """7/30/90-day and hour-specific biases plus sample counts and a flag.

    Uses exactly the v1 window rules for 30 days (30D window, min_periods 72
    overall and 10 for the same hour) and the v1 cutoff (valid time minus
    lead + LAG_DAYS days) so that bias_30d and bias_30d_hour match dataset.py.
    """
    cut = pd.DatetimeIndex(valid_times) - pd.Timedelta(days=lead + LAG_DAYS)
    out = {}
    for window, min_overall, min_hour in ((7, 24, 3), (30, 72, 10), (90, 216, 30)):
        w = f"{window}D"
        out[f"bias_{window}d"] = error.rolling(w, min_periods=min_overall).mean().reindex(cut).to_numpy()
        out[f"bias_{window}d_hour"] = (
            error.groupby(error.index.hour)
            .transform(lambda s: s.rolling(w, min_periods=min_hour).mean())
            .reindex(cut).to_numpy())
        if window == 30:
            out["n_h"] = error.rolling(w, min_periods=1).count().reindex(cut).to_numpy()
    out["bias_missing"] = np.isnan(out["bias_30d_hour"]).astype(int)
    return pd.DataFrame(out, index=np.arange(len(valid_times)))


def local_days(valid_time):
    """Local calendar dates (Europe/Lisbon) for UTC timestamps, as a list."""
    ts = pd.to_datetime(pd.Series(list(valid_time)))
    if ts.dt.tz is None:
        ts = ts.dt.tz_localize("UTC")
    return ts.dt.tz_convert(LOCAL_TZ).dt.date.tolist()


def partition_2a(valid_time, station_set, role="train", train_start=TRAIN_START_2A):
    """Partition labels by local date.

    train and select are produced for train-role stations only, dev2 for
    pt_live only; H2 2025, pre-train_start and post-cutoff dates are not emitted.
    """
    out = []
    for d in local_days(valid_time):
        if role == "train" and train_start <= d <= TRAIN_END:
            label = "train"
        elif role == "train" and SELECT_START <= d <= SELECT_END:
            label = "select"
        elif DEV_START <= d <= DEV_END:
            label = "dev"
        elif DEV2_START <= d <= LIVE_END and station_set == "pt_live":
            label = "dev2"
        else:
            label = ""
        out.append(label)
    return np.array(out, dtype=object)


def nearest_neighbours(sid, registry, k=4):
    """k nearest registry stations by great-circle distance (excluding self)."""
    def km(a, b):
        la1, lo1, la2, lo2 = [math.radians(float(x)) for x in
                              (a["lat"], a["lon"], b["lat"], b["lon"])]
        h = (math.sin((la2 - la1) / 2) ** 2
             + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2)
        return 2 * 6371.0 * math.asin(min(1.0, math.sqrt(h)))
    me = next(r for r in registry if r["ghcn_id"] == sid)
    others = sorted((r for r in registry if r["ghcn_id"] != sid),
                    key=lambda r: (km(me, r), r["ghcn_id"]))
    return [r["ghcn_id"] for r in others[:k]]


ANOM_MODES = ("issue_cutoff", "t_minus_3")


def anomaly_obs_time(valid_time, lead, anom_mode="issue_cutoff"):
    """Observation timestamps used for obs_anom_lag1 / nbr_anom.

    `issue_cutoff` (default, leak-free): valid - (lead + LAG_DAYS) days =
    issue_time - LAG_DAYS, the freshest GHCNh observation actually published
    at forecast issue time (same cutoff as bias_30d).  With `t_minus_3` (the
    plan's literal wording) the observation is at valid - 3 days, which for
    lead 1 is issue-2d and for lead 2 issue-1d -> NOT yet published at issue
    time given GHCNh's ~3-day lag (Phase 0 audit).  Open decision D11.
    """
    if anom_mode not in ANOM_MODES:
        raise ValueError(f"unknown anom_mode {anom_mode!r}")
    days = (lead + LAG_DAYS) if anom_mode == "issue_cutoff" else 3
    return pd.to_datetime(valid_time) - pd.to_timedelta(days, unit="D")


def build_station_2a(station, observed, forecast, normals=None, anom_neighbours=None,
                     model_columns=("gfs_temp",), anom_mode="issue_cutoff",
                     train_start=TRAIN_START_2A, with_partition=True, require_obs=True):
    """Assemble one station's rows. forecast: merged (valid_time, lead) frame.

    normals: hourly Series of THIS station's climatological temperature
    indexed by UTC timestamp (may be None -> anomaly features are NaN).
    anom_neighbours: {station_id: hourly anomaly Series} for the neighbours.
    require_obs=False keeps rows whose valid-time observation is not published
    yet (issue-time prediction); all features use observations at or before the
    issue cutoff only, so future obs are not needed.
    """
    forecast = combine_models(forecast)
    rows = []
    obs_series = observed.reindex(
        pd.date_range(observed.index.min(), observed.index.max(), freq="h"))
    for lead in (1, 2):
        part = forecast[forecast["lead"] == lead].sort_values("valid_time").reset_index(drop=True)
        part["obs_temp"] = part["valid_time"].map(obs_series)
        if normals is not None:
            part["normal"] = part["valid_time"].map(normals)
        else:
            part["normal"] = np.nan
        part["obs_anom"] = part["obs_temp"] - part["normal"]
        part["error"] = part["obs_temp"] - part["gfs_temp"]
        # gap-free error series for the rolling windows (same as dataset.py)
        grid = pd.date_range(part["valid_time"].min(), part["valid_time"].max(), freq="h")
        error_series = part.set_index("valid_time")["error"].reindex(grid)
        feats = bias_features(error_series, part["valid_time"], lead)
        for col in feats:
            part[col] = feats[col].values
        # station-anchored anomaly and neighbours' anomaly (see anomaly_obs_time)
        part["obs_anom_lag1"] = np.nan
        part["nbr_anom"] = np.nan
        if normals is not None:
            grid_anom = obs_series - normals.reindex(obs_series.index)
            lag_at = anomaly_obs_time(part["valid_time"], lead, anom_mode)
            part["obs_anom_lag1"] = lag_at.map(grid_anom)
            if anom_neighbours:
                vals = pd.DataFrame({k: lag_at.map(v) for k, v in anom_neighbours.items()})
                part["nbr_anom"] = vals.mean(axis=1, skipna=True)
        part["lead"] = lead
        if require_obs:
            rows.append(part.dropna(subset=["obs_temp", "gfs_temp"]))
        else:
            rows.append(part.dropna(subset=["gfs_temp"]))
    out = pd.concat(rows, ignore_index=True)
    hour = 2 * math.pi * out["valid_time"].dt.hour / 24
    doy = 2 * math.pi * out["valid_time"].dt.day_of_year / 365.25
    out["hour_sin"], out["hour_cos"] = np.sin(hour), np.cos(hour)
    out["doy_sin"], out["doy_cos"] = np.sin(doy), np.cos(doy)
    for col in ("lat", "lon", "elevation", "coast_km", "elev_diff", "relief_5km"):
        out[col] = float(station[col]) if station.get(col) not in (None, "") else np.nan
    out["station_id"] = station["ghcn_id"]
    out["role"] = station["role"]
    out["set"] = station["set"]
    out["region"] = station["region"]
    if with_partition:
        out["partition"] = partition_2a(out["valid_time"], station["set"], station["role"],
                                        train_start=train_start)
        out = out[out["partition"] != ""].reset_index(drop=True)
        assert_partitions(out)
    else:
        # live/issue-time feature frame (WP7 C4): no partition window filter
        out["partition"] = ""
    return out


def assert_partitions(frame):
    """Every emitted row sits in an allowed window; training rows are trainable."""
    if len(frame) == 0:
        return
    days = pd.Series(local_days(frame["valid_time"]), index=frame.index)
    for p, lo, hi in (("train", TRAIN_START_2A, TRAIN_END),
                      ("select", SELECT_START, SELECT_END),
                      ("dev", DEV_START, DEV_END),
                      ("dev2", DEV2_START, LIVE_END)):
        sub = days.loc[frame["partition"] == p]
        if len(sub) and ((sub < lo) | (sub > hi)).any():
            raise ValueError(f"partition {p} holds out-of-window local dates")
    assert_trainable(frame[frame["partition"].isin(("train", "select"))])
    if (frame.loc[frame["partition"].isin(("train", "select")), "role"] != "train").any():
        raise ValueError("non train-role station in a training partition")
    if (frame.loc[frame["partition"] == "dev2", "set"] != "pt_live").any():
        raise ValueError("dev2 holds non-pt_live stations")


def parity_with_v1(frame, path=V1_DATASET):
    """Max absolute difference of bias_30d / bias_30d_hour against dataset.parquet
    on the overlapping rows (station, valid_time, lead)."""
    ref = pd.read_parquet(path, columns=[
        "station_id", "valid_time", "lead", "bias_30d", "bias_30d_hour"])
    key = ["station_id", "valid_time", "lead"]
    a = frame[frame["station_id"].isin(set(ref["station_id"]))][key + [
        "bias_30d", "bias_30d_hour"]]
    m = a.merge(ref, on=key, suffixes=("", "_ref"))
    return {"n": len(m),
            "bias_30d": float((m["bias_30d"] - m["bias_30d_ref"]).abs().max()),
            "bias_30d_hour": float((m["bias_30d_hour"] - m["bias_30d_hour_ref"]).abs().max())}


def observation_paths(station, years, raw_ghcnh=RAW_GHCNH, raw_iem=RAW_IEM):
    """Raw observation parquet paths for a registry row, by its `source`."""
    directory = Path(raw_iem) if station.get("source") == "iem" else Path(raw_ghcnh)
    return [directory / f"{station['ghcn_id']}_{y}.parquet" for y in years]


def build_dataset(normals=None, directory=RAW_2A, registry=None, anom_mode="issue_cutoff",
                  train_start=TRAIN_START_2A):
    """Build all stations from local files.

    normals: long per-station normals table (station_id, month, day,
    hour_of_day, normal) — e.g. read of ml/data/normals.parquet — or None.
    Each station gets its OWN normal series (never a shared one).
    """
    from normals import normal_series_for
    registry = registry if registry is not None else load_registry()
    from fetch_2a import models_for
    observations, forecasts, anom_by_station, station_normals = {}, {}, {}, {}
    for s in registry:
        sid = s["ghcn_id"]
        years = [2024, 2025, 2026] if s["role"] == "train" else [2026]
        observations[sid] = load_observations(observation_paths(s, years))
        forecasts[sid] = load_forecast_set(sid, models_for(s["region"]), directory)
        if normals is not None:
            ts_index = observations[sid].index.union(
                pd.DatetimeIndex(forecasts[sid]["valid_time"])).unique()
            station_normals[sid] = normal_series_for(normals, sid, ts_index)
            anom_by_station[sid] = observations[sid] - station_normals[sid].reindex(
                observations[sid].index)
    frames = []
    for s in registry:
        sid = s["ghcn_id"]
        nbrs = {k: anom_by_station[k] for k in nearest_neighbours(sid, registry)
                } if anom_by_station else None
        frames.append(build_station_2a(
            s, observations[sid], forecasts[sid],
            normals=station_normals.get(sid), anom_neighbours=nbrs,
            anom_mode=anom_mode, train_start=train_start))
    out = pd.concat(frames, ignore_index=True)
    assert_partitions(out)
    return out


def write_parquet(frame, path):
    path.parent.mkdir(exist_ok=True)
    con = connect()
    con.register("ds2a", frame)
    con.execute(f"COPY ds2a TO '{Path(path).as_posix()}' (FORMAT PARQUET)")


def frame_hash(frame):
    return hashlib.sha256(pd.util.hash_pandas_object(
        frame.sort_values(["station_id", "lead", "valid_time"]).reset_index(drop=True),
        index=False).values.tobytes()).hexdigest()


def build_and_write(normals_path=None, anom_mode="issue_cutoff"):
    """Build the dataset, write data/dataset_2a.parquet and the JSON artifacts.

    Returns (payload, frame).  Used by main() and the weekly workflow.
    """
    normals = (pd.read_parquet(normals_path)
               if normals_path is not None and Path(normals_path).exists() else None)
    out = build_dataset(normals=normals, anom_mode=anom_mode)
    write_parquet(out, TARGET_DIR / "dataset_2a.parquet")
    payload = {"rows": len(out), "sha256": frame_hash(out),
               "normals": bool(normals is not None), "anom_mode": anom_mode}
    (ARTIFACTS / "dataset_2a.json").write_text(json.dumps(payload, indent=1))
    config_path = ARTIFACTS / "config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    config.update({"dataset_2a_sha256": payload["sha256"], "dataset_2a_rows": payload["rows"],
                   "anom_mode": anom_mode, "normals_in_dataset": bool(normals is not None)})
    config_path.write_text(json.dumps(config, indent=1), encoding="utf-8")
    return payload, out


def main():
    import sys
    from normals import SOURCES  # noqa: F401  (confirms normals module import)
    path = None
    if "--normals" in sys.argv:
        path = Path(sys.argv[sys.argv.index("--normals") + 1])
    elif (TARGET_DIR / "normals.parquet").exists():
        path = TARGET_DIR / "normals.parquet"
    anom_mode = "issue_cutoff"
    if "--anom-mode" in sys.argv:
        anom_mode = sys.argv[sys.argv.index("--anom-mode") + 1]
    payload, out = build_and_write(normals_path=path, anom_mode=anom_mode)
    print(out.groupby(["partition", "set", "lead"]).size().to_string())
    print(json.dumps(payload))


if __name__ == "__main__":
    main()
