"""Build data/dataset.parquet: one row per station, valid hour and lead."""
import json
import math

import duckdb
import pandas as pd

from fetch import LAG_DAYS, RAW, ROOT, VARIABLES, load_stations, years_for

WINDOW = "30D"
NAMES = dict(zip(VARIABLES, ["gfs_temp", "gfs_rh", "gfs_wind", "gfs_cloud", "gfs_pressure"]))


def connect():
    con = duckdb.connect()
    con.execute("SET TimeZone='UTC'")
    return con


def load_observations(paths):
    """Hourly temperature: the report nearest each hour, at most 10 minutes away."""
    query = """
        WITH raw AS (
            SELECT TRY_CAST("DATE" AS TIMESTAMP) AS ts,
                   TRY_CAST(temperature AS DOUBLE) AS temp
            FROM read_parquet(?, union_by_name = true)
        ), near AS (
            SELECT date_trunc('hour', ts + INTERVAL 30 MINUTE) AS hour, ts, temp
            FROM raw WHERE temp BETWEEN -30 AND 50
        )
        SELECT hour, temp FROM near
        WHERE abs(date_diff('second', hour, ts)) <= 600
        QUALIFY row_number() OVER (
            PARTITION BY hour ORDER BY abs(date_diff('second', hour, ts)), ts) = 1
        ORDER BY hour
    """
    frame = connect().execute(query, [[str(p) for p in paths]]).df()
    return frame.set_index("hour")["temp"]


def load_forecast(path):
    """Open-Meteo JSON to long form: valid_time, lead and the GFS variables."""
    hourly = json.loads(path.read_text(encoding="utf-8"))["hourly"]
    times = pd.to_datetime(hourly["time"])
    frames = []
    for lead in (1, 2):
        columns = {NAMES[v]: pd.to_numeric(pd.Series(hourly[f"{v}_previous_day{lead}"]))
                   for v in VARIABLES}
        frames.append(pd.DataFrame(columns).assign(valid_time=times, lead=lead))
    return pd.concat(frames, ignore_index=True)


def recent_bias(error, valid_times, lead):
    """Mean past error, using only observations known when the forecast was issued.

    error: observed minus GFS on a gap-free hourly index.
    The cutoff is issue time minus the observation lag, a whole number of days
    before valid time, so it falls on the same hour of day.
    """
    cutoff = valid_times - pd.Timedelta(days=lead + LAG_DAYS)
    overall = error.rolling(WINDOW, min_periods=72).mean()
    same_hour = error.groupby(error.index.hour).transform(
        lambda s: s.rolling(WINDOW, min_periods=10).mean())
    return overall.reindex(cutoff).to_numpy(), same_hour.reindex(cutoff).to_numpy()


def build_station(station, observed, forecast):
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
    rows = rows.assign(
        hour_sin=hour.map(math.sin), hour_cos=hour.map(math.cos),
        doy_sin=day.map(math.sin), doy_cos=day.map(math.cos),
        lat=float(station["lat"]), lon=float(station["lon"]),
        elevation=float(station["elevation"]),
        coast_km=float(station["coast_km"]),
        station_id=station["ghcn_id"], role=station["role"])
    return partition(rows, station["role"])


def partition(rows, role):
    """Train: 2024-25. Tune: H1 2026. Test: from July 2026.

    Test-only stations keep nothing but their test rows.
    """
    part = pd.Series("test", index=rows.index)
    part[rows["valid_time"] < "2026-07-01"] = "tune"
    part[rows["valid_time"] < "2026-01-01"] = "train"
    rows = rows.assign(partition=part)
    return rows if role == "train" else rows[rows["partition"] == "test"]


def main():
    frames = []
    for station in load_stations():
        sid = station["ghcn_id"]
        observations = [RAW / "ghcnh" / f"{sid}_{y}.parquet" for y in years_for(station)]
        forecast = load_forecast(RAW / "openmeteo" / f"{sid}.json")
        frames.append(build_station(station, load_observations(observations), forecast))
    dataset = pd.concat(frames, ignore_index=True)
    target = ROOT / "data" / "dataset.parquet"
    target.parent.mkdir(exist_ok=True)
    con = connect()
    con.register("dataset", dataset)
    con.execute(f"COPY dataset TO '{target.as_posix()}' (FORMAT PARQUET)")
    print(dataset.groupby(["partition", "role", "lead"]).size().to_string())


if __name__ == "__main__":
    main()

# "There is a history in all men's lives,
# Figuring the nature of the times deceased;
# The which observed, a man may prophesy"
# — William Shakespeare, Henry IV, Part 2, Act III, Scene 1
