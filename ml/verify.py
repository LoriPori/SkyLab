"""Score the stored daily forecasts against GHCNh observations.

Reads the last 34 issue days from storage, keeps forecast rows whose valid
hour is at least LAG_DAYS old (observations are final by then) and inside the
30-day window ending at that cutoff. Recomputed from scratch every run, so it
is idempotent: a late or revised observation is picked up on the next run.
Writes scores.json (overall, per station, per local day) to storage.
"""
import json
import sys
from datetime import datetime, timedelta, timezone

import httpx
import numpy as np
import pandas as pd

from dataset import load_observations
from fetch import LAG_DAYS, load_stations
from metrics import local_dates
from phase2c_intervals import intervals_from_history, score_intervals
from predict import LIVE, fetch_obs, utc_today
from publish import store_from_env

WINDOW_DAYS = 30
COLUMNS = ["id", "name", "lead", "valid_time", "gfs", "bias", "temp",
           "fallback", "issue"]


def rows_from_history(store, day, extra=0):
    """All stored forecast rows from the issue days that can still score."""
    earliest = (day - timedelta(days=WINDOW_DAYS + LAG_DAYS + 1 + extra)).isoformat()
    frames = []
    for name in store.ls("history"):
        if not name.endswith(".json"):
            continue
        issue = name[:-5]
        if not (earliest <= issue <= day.isoformat()):
            continue
        raw = store.get(f"history/{name}")
        if raw is None:
            continue
        payload = json.loads(raw)
        frame = pd.DataFrame(payload.get("stations", []))
        if frame.empty:
            continue
        frame["issue"] = payload["issue"]
        frames.append(frame)
    if not frames:
        return pd.DataFrame(columns=COLUMNS)
    rows = pd.concat(frames, ignore_index=True)
    rows["valid_time"] = pd.to_datetime(rows["valid_time"])
    return rows


def attach_obs(rows, observed):
    values = []
    for sid, when in zip(rows["id"], rows["valid_time"]):
        series = observed.get(sid)
        value = series.get(when) if series is not None else None
        values.append(np.nan if value is None else float(value))
    return rows.assign(obs=values)


def metrics_for(block):
    obs = block["obs"].to_numpy(dtype="float64")
    gfs_err = block["gfs"].to_numpy(dtype="float64") - obs
    sky_err = block["temp"].to_numpy(dtype="float64") - obs
    mae_gfs = float(np.mean(np.abs(gfs_err)))
    mae_skylab = float(np.mean(np.abs(sky_err)))
    return {
        "n": int(len(block)),
        "mae_gfs": round(mae_gfs, 4),
        "mae_skylab": round(mae_skylab, 4),
        "bias_gfs": round(float(np.mean(gfs_err)), 4),
        "bias_skylab": round(float(np.mean(sky_err)), 4),
        "skill": round(1.0 - mae_skylab / mae_gfs, 4) if mae_gfs else None,
    }


def daily_for(block):
    out = []
    for (day, lead), group in block.groupby(["date", "lead"], sort=True):
        out.append({"date": day.isoformat(), "lead": int(lead),
                    **metrics_for(group)})
    return out


def score_history(rows, observed, day, intervals=None, now=None):
    """Build the scores.json body from history rows and observations."""
    end = day - timedelta(days=LAG_DAYS)
    start = end - timedelta(days=WINDOW_DAYS - 1)
    updated = (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {"v": 1, "updated": updated, "window_days": WINDOW_DAYS,
               "cutoff": end.isoformat(), "scored_until": None,
               "overall": {}, "daily": [], "stations": [],
               "issues": int(rows["issue"].nunique()) if not rows.empty else 0}
    if rows.empty:
        return payload

    rows = attach_obs(rows, observed)
    dates = rows["valid_time"].dt.date
    part = rows[(dates >= start) & (dates <= end) & rows["obs"].notna()].copy()
    if part.empty:
        return payload
    part["date"] = local_dates(part["valid_time"]).to_numpy()
    payload["scored_until"] = max(part["date"]).isoformat()

    for lead in (1, 2):
        block = part[part["lead"] == lead]
        if block.empty:
            continue
        daily = daily_for(block)
        summary = metrics_for(block)
        summary["days"] = len(daily)
        summary["losing_days"] = int(sum(item["mae_skylab"] > item["mae_gfs"]
                                         for item in daily))
        payload["overall"][f"lead{lead}"] = summary
        payload["daily"].extend(daily)
    for (sid, name, lead), block in part.groupby(["id", "name", "lead"], sort=True):
        payload["stations"].append({"id": sid, "name": name, "lead": int(lead),
                                    **metrics_for(block)})
    if intervals is not None and len(intervals):
        scored_intervals = score_intervals(intervals, observed, start, end)
        if scored_intervals:
            payload["intervals"] = scored_intervals
    return payload


def main():
    refresh = "--refresh" in sys.argv
    day = utc_today()
    store = store_from_env()
    rows = rows_from_history(store, day)
    intervals = intervals_from_history(store, day)
    observed = {}
    needed = set(rows["id"]) if not rows.empty else set()
    if not intervals.empty:
        needed |= set(intervals["station_id"])
    if needed:
        with httpx.Client(timeout=120, follow_redirects=True) as client:
            for station in load_stations():
                sid = station["ghcn_id"]
                if sid in needed:
                    observed[sid] = load_observations(
                        fetch_obs(client, station, day, refresh))
    payload = score_history(rows, observed, day,
                            intervals if not intervals.empty else None)
    body = (json.dumps(payload, separators=(",", ":")) + "\n").encode()
    local = LIVE / "scores.json"
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_bytes(body)
    store.put("scores.json", body, cache="300", upsert=True)

    if not payload["overall"]:
        print(f"no scored rows yet (cutoff {payload['cutoff']}, "
              f"{payload['issues']} issue days stored)")
        return
    for lead, item in payload["overall"].items():
        print(f"{lead}: n={item['n']} days={item['days']} "
              f"mae_gfs={item['mae_gfs']} mae_skylab={item['mae_skylab']} "
              f"skill={item['skill']} losing_days={item['losing_days']}")
    for lead, item in payload.get("intervals", {}).items():
        print(f"{lead} intervals: n={item['n']} cov={item['cov']} "
              f"width={item['width']} is={item['is']} "
              f"cov90={item.get('cov90')} longest_run={item['longest_run']}")
    print(f"scored_until {payload['scored_until']} from "
          f"{payload['issues']} issue days")


if __name__ == "__main__":
    main()

# "The evil that men do lives after them;
# The good is oft interred with their bones."
# — William Shakespeare, Julius Caesar, Act III, Scene 2
