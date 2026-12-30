"""Daily station forecast: baseline 2, the 30-day same-hour bias, on GFS.

Run at the end of the UTC day. The Previous Runs API then holds the day's
runs, so tomorrow's `_previous_day1` and the day after's `_previous_day2` come
from today, the same issue day the training rows used. Each forecast row is
saved to history/<date>.json before its valid hour happens and is never
rewritten; latest.json always holds that same file.

The bias rule is dataset.recent_bias, unchanged: cutoff at
valid_time - (lead + 3) days, 30-day same-hour mean with at least 10 samples.
When the bias is missing the forecast falls back to raw GFS.
"""
import json
import sys
import time
from datetime import date, datetime, timedelta, timezone

import httpx
import numpy as np
import pandas as pd

from dataset import WINDOW, load_forecast, load_observations, recent_bias
from fetch import (GHCNH, LAG_DAYS, MODEL, OPEN_METEO, ROOT, VARIABLES, get,
                   load_stations, save)
from phase2c_intervals import (MIN_SCORES, build_intervals,
                               calibration_from_store)
from phase2e_shadow import build_flags, load_frozen
from publish import StorageError, store_from_env

LIVE = ROOT / "data" / "live"
PAST_DAYS = 35
FORECAST_DAYS = 3
LEADS = (1, 2)
FORECAST_COLUMNS = ["valid_time", "lead", "gfs_temp", "bias_30d", "bias", "temp",
                    "fallback", "bias_30d_hour", "n_h", "bias_missing",
                    "gfs_wind_speed", "gfs_cloud", "gfs_rh", "jumpiness"]


def utc_today():
    return datetime.now(timezone.utc).date()


def obs_years(day, past_days=PAST_DAYS):
    """Calendar years the 35-day observation window touches."""
    start = day - timedelta(days=past_days)
    return sorted({start.year, day.year})


def fetch_obs(client, station, day, refresh=False):
    """Download the GHCNh parquet files needed for the bias window."""
    sid = station["ghcn_id"]
    paths = []
    for year in obs_years(day):
        path = LIVE / "ghcnh" / f"{sid}_{year}.parquet"
        if refresh or not path.exists():
            save(path, get(client, GHCNH.format(id=sid, year=year)).content)
        paths.append(path)
    return paths


def fetch_forecast(client, station, day, refresh=False):
    """Download 35 past days + today + 2 future days of previous-run GFS."""
    path = LIVE / "openmeteo" / f"{station['ghcn_id']}.json"
    if refresh or not path.exists():
        hourly = [f"{v}_previous_day{lead}" for v in VARIABLES for lead in LEADS]
        params = {
            "latitude": station["lat"], "longitude": station["lon"],
            "elevation": station["elevation"], "hourly": ",".join(hourly),
            "past_days": PAST_DAYS, "forecast_days": FORECAST_DAYS,
            "models": MODEL, "timezone": "UTC",
        }
        save(path, get(client, OPEN_METEO, params).content)
        time.sleep(1)
    return path


def station_hourly(station, observed, forecast, day):
    """All fetched valid hours for both leads, with C0 bias and forecast state.

    Adds the B2 source columns used by the 2e shadow flag (n_h, bias_missing,
    gfs_wind_speed, gfs_cloud, gfs_rh, jumpiness) to the C0 columns. The
    definitions mirror dataset_2a (bias_features / combine_models) so the live
    flag features match the frozen 2e training features.
    """
    frame = forecast.copy()
    if "gfs_wind_speed" not in frame.columns:
        frame["gfs_wind_speed"] = frame["gfs_wind"] if "gfs_wind" in frame.columns else np.nan
    for name in ("gfs_cloud", "gfs_rh"):
        if name not in frame.columns:
            frame[name] = np.nan
    jump = pd.Series(dtype="float64")
    pivot = frame.pivot_table(index="valid_time", columns="lead", values="gfs_temp",
                              aggfunc="mean")
    if 1 in pivot.columns and 2 in pivot.columns:
        jump = (pivot[1] - pivot[2]).abs()
    frames = []
    for lead, group in frame.groupby("lead"):
        rows = group.sort_values("valid_time").reset_index(drop=True)
        rows["obs_temp"] = observed.reindex(rows["valid_time"]).to_numpy()
        rows["error"] = rows["obs_temp"] - rows["gfs_temp"]
        hours = pd.date_range(rows["valid_time"].iloc[0],
                              rows["valid_time"].iloc[-1], freq="h")
        error = rows.set_index("valid_time")["error"].reindex(hours)
        rows["bias_30d"], rows["bias_30d_hour"] = recent_bias(
            error, rows["valid_time"], lead)
        cut = pd.DatetimeIndex(rows["valid_time"]) - pd.Timedelta(
            days=int(lead) + LAG_DAYS)
        rows["n_h"] = error.rolling(WINDOW, min_periods=1).count().reindex(cut).to_numpy()
        rows["bias_missing"] = rows["bias_30d_hour"].isna().astype("float64")
        rows["jumpiness"] = (rows["valid_time"].map(jump).astype("float64")
                             if int(lead) == 1 and len(jump) else np.nan)
        rows["bias"] = rows["bias_30d_hour"]
        rows["temp"] = rows["gfs_temp"] + rows["bias"].fillna(0.0)
        rows["fallback"] = rows["bias"].isna()
        frames.append(rows)
    return pd.concat(frames, ignore_index=True)


def forecast_days(frame, day):
    """Tomorrow (lead 1) and the day after (lead 2) rows for the payload."""
    frames = []
    for lead in LEADS:
        target = pd.Timestamp(day) + pd.Timedelta(days=lead)
        rows = frame[(frame["lead"] == lead)
                     & (frame["valid_time"].dt.normalize() == target)]
        frames.append(rows)
    result = pd.concat(frames, ignore_index=True)
    result = result[result["gfs_temp"].notna()].reset_index(drop=True)
    return result[FORECAST_COLUMNS]


def station_forecast(station, observed, forecast, day):
    """Tomorrow (lead 1) and the day after (lead 2) for one station."""
    return forecast_days(station_hourly(station, observed, forecast, day), day)


def build_payload(day, rows_by_station, stations=None, generated_at=None):
    """JSON body for history/<date>.json and latest.json."""
    stations = stations if stations is not None else load_stations()
    generated = generated_at or datetime.now(timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")
    rows = []
    for station in stations:
        frame = rows_by_station.get(station["ghcn_id"])
        if frame is None or frame.empty:
            continue
        for row in frame.sort_values(["lead", "valid_time"]).itertuples(index=False):
            bias = None if pd.isna(row.bias) else round(float(row.bias), 2)
            gfs = round(float(row.gfs_temp), 2)
            temp = round(float(row.gfs_temp) + (0.0 if pd.isna(row.bias)
                                                else float(row.bias)), 2)
            rows.append({
                "id": station["ghcn_id"], "name": station["name"],
                "lat": float(station["lat"]), "lon": float(station["lon"]),
                "lead": int(row.lead),
                "valid_time": pd.Timestamp(row.valid_time).strftime("%Y-%m-%dT%H:%M"),
                "gfs": gfs, "bias": bias, "temp": temp,
                "fallback": bias is None,
            })
    return {"v": 1, "issue": day.isoformat(), "generated_at": generated,
            "method": "bias_30d_hour", "leads": list(LEADS), "stations": rows}


def publish(store, day, body):
    """Write the day's file once; latest.json always mirrors it."""
    key = f"history/{day.isoformat()}.json"
    existing = store.get(key)
    if existing is None:
        store.put(key, body, cache="31536000", upsert=False)
        published, created = body, True
    else:
        published, created = existing, False
    store.put("latest.json", published, cache="300", upsert=True)
    return key, created, len(published)


def main():
    refresh = "--refresh" in sys.argv
    day = utc_today()
    rows_by_station = {}
    hourly_by_station = {}
    observed_by_station = {}
    failed = []
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for station in load_stations():
            sid = station["ghcn_id"]
            print(station["name"])
            try:
                paths = fetch_obs(client, station, day, refresh)
                forecast = load_forecast(
                    fetch_forecast(client, station, day, refresh))
                observed = load_observations(paths)
                observed_by_station[sid] = observed
                full = station_hourly(station, observed, forecast, day)
                hourly_by_station[sid] = full
                rows_by_station[sid] = forecast_days(full, day)
            except (httpx.HTTPError, RuntimeError, OSError, ValueError) as error:
                print(f"  FAILED: {error}")
                failed.append(station["name"])
    if failed:
        sys.exit(f"Incomplete: {', '.join(failed)}")

    store = store_from_env()
    payload = build_payload(day, rows_by_station)
    calibration = None
    intervals = []
    scores = None
    try:
        calibration, scores = calibration_from_store(
            store, day, observed_by_station)
        intervals = build_intervals(payload["stations"], calibration)
    except StorageError as error:
        print(f"intervals skipped: {error}")
    if intervals:
        payload["intervals"] = intervals
    flags = []
    try:
        flags = build_flags(day, payload, hourly_by_station, scores, load_frozen())
    except Exception as error:  # shadow log must never break the forecast
        print(f"flags skipped: {error}")
    if flags:
        payload["flags"] = flags
    body = (json.dumps(payload, separators=(",", ":")) + "\n").encode()
    local = LIVE / f"forecast_{day.isoformat()}.json"
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_bytes(body)

    key, created, size = publish(store, day, body)
    rows = payload["stations"]
    fallback = sum(1 for row in rows if row["fallback"])
    print(f"{'published' if created else 'kept'} {key}; latest.json {size} bytes, "
          f"{len(rows)} rows ({len({r['id'] for r in rows})} stations, "
          f"{fallback} raw fallbacks)")
    if calibration:
        parts = []
        for lead in LEADS:
            item = calibration.get(lead, {})
            if item.get("q80") is not None:
                parts.append(f"lead{lead} n={item['n']} q80={item['q80']:.2f} "
                             f"q90={item['q90']:.2f}")
            else:
                parts.append(f"lead{lead} n={item.get('n', 0)} < {MIN_SCORES} "
                             "(no interval)")
        print(f"intervals: {len(intervals)} rows; " + "; ".join(parts))
    else:
        print("intervals: none (no verified history read)")
    if flags:
        parts = []
        for lead in LEADS:
            part = [item for item in flags if item["lead"] == lead]
            flagged = sum(1 for item in part if item["flagged"])
            parts.append(f"lead{lead} flagged {flagged}/{len(part)}")
        print(f"flags: {len(flags)} rows; " + "; ".join(parts))
    else:
        print("flags: none (shadow log empty)")


if __name__ == "__main__":
    main()

# "The moon's an arrant thief,
# And her pale fire she snatches from the sun."
# — William Shakespeare, Timon of Athens, Act IV, Scene 3
