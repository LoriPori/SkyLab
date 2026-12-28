"""Phase 2b live-confirmation shadow for C4 (protocol §7, §9 step 6).

C4 passed H1-H4 on H2 2025 and advances to the 90-day live confirmation:
valid local dates 2026-12-26 -> 2027-03-25 (issue days 2026-12-25 -> 2027-03-24),
scored at cutoff 2027-03-28 with gates L1-L4.

Commands (from ml/):
  uv run python phase2b_shadow.py issue --date 2026-12-25 [--fetch]
  uv run python phase2b_shadow.py score --cutoff 2027-03-28
  uv run python phase2b_shadow.py gates --cutoff 2027-03-28

issue computes C4 and C0 forecasts for the 19 PT stations of stations_2a on
valid dates day+1/day+2 and stores them in data/shadow_2b/history/<issue>.parquet.
--fetch downloads fresh GHCNh + Open-Meteo previous-runs (past_days=100,
forecast_days=3) for the 19 stations; without it the local 2a archive is used
(useful for hindcasts and parity checks on historical days).
score attaches GHCNh observations (final after LAG_DAYS=3) and applies L1-L4.
"""
from __future__ import annotations

import io
import json
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np
import pandas as pd

from dataset import load_observations
from dataset_2a import (RAW_GHCNH, RAW_IEM, load_forecast_set, nearest_neighbours,
                        observation_paths)
from fetch import GHCNH, LAG_DAYS, get, save
from fetch_2a import (OPEN_METEO, QuotaExhausted, QUOTA, RAW_2A, download,
                      load_registry, models_for, variables_for)
from metrics import local_dates
from normals import normal_series_for
from phase2a_c4 import forecast_day, load_models, load_recipe
from phase2b_eval import _jsonable, ar1_adjusted_t, moving_block_bootstrap
from phase2b_models import c0_error
from publish import store_for

ROOT = Path(__file__).parent
SHADOW = ROOT / "data" / "shadow_2b"
SHADOW_PREFIX = "shadow_2b"
PARQUET_TYPE = "application/vnd.apache.parquet"
ARTIFACTS = ROOT / "artifacts_2b"
NORMALS = ROOT / "data" / "normals.parquet"
AVAILABILITY = ROOT / "artifacts_2a" / "availability.json"
LIVE_START = date(2026, 12, 26)
LIVE_END_90 = date(2027, 3, 25)
CUTOFF_90 = date(2027, 3, 28)
LIVE_END_180 = date(2027, 6, 23)
CUTOFF_180 = date(2027, 6, 26)
PAST_DAYS = 100
FORECAST_DAYS = 3
PT_GROUPS = {"train": "pt_seen", "test": "pt_unseen"}


def pt_registry(registry=None):
    registry = registry if registry is not None else load_registry()
    return [s for s in registry if s["set"] == "pt_live" and s["role"] in ("train", "test")]


def _years_between(start, end):
    return list(range(start.year, end.year + 1))


def _ensure_ghcnh_year(client, sid, year, directory):
    path = Path(directory) / f"{sid}_{year}.parquet"
    if path.exists():
        return path
    try:
        save(path, get(client, GHCNH.format(id=sid, year=year)).content)
    except httpx.HTTPStatusError as error:
        if error.response.status_code == 404:
            return None
        raise
    return path


def _fetch_live_forecast(client, station, availability, issue_day, refresh=False):
    directory = SHADOW / "openmeteo"
    written = False
    for model in models_for(station["region"]):
        path = directory / f"{station['ghcn_id']}_{model}.json"
        if path.exists() and not refresh:
            continue
        variables = variables_for(availability, model, station["region"])
        hourly = [f"{v}_previous_day{lead}" for v in variables for lead in (1, 2)]
        params = {"latitude": station["lat"], "longitude": station["lon"],
                  "elevation": station["elevation"], "hourly": ",".join(hourly),
                  "past_days": PAST_DAYS, "forecast_days": FORECAST_DAYS,
                  "models": model, "timezone": "UTC"}
        save(path, download(client, params).content)
        written = True
        time.sleep(2)
    return written


def _obs_for_station(station, issue_day, client=None):
    years = _years_between(issue_day - timedelta(days=PAST_DAYS), issue_day + timedelta(days=2))
    paths = []
    for year in years:
        if station.get("source", "ghcnh") == "iem":
            path = RAW_IEM / f"{station['ghcn_id']}_{year}.parquet"
        else:
            path = RAW_GHCNH / f"{station['ghcn_id']}_{year}.parquet"
            if not path.exists() and client is not None:
                path = _ensure_ghcnh_year(client, station["ghcn_id"], year, RAW_GHCNH)
        if path is not None and Path(path).exists():
            paths.append(Path(path))
    if not paths:
        return pd.Series(dtype="float64", index=pd.DatetimeIndex([]))
    return load_observations(paths)


def _publish_issue(out, issue_day, store):
    key = f"{SHADOW_PREFIX}/history/{issue_day.isoformat()}.parquet"
    store.put(key, out.to_parquet(index=False), content_type=PARQUET_TYPE,
              cache="3600", upsert=True)
    latest = {"issue": issue_day.isoformat(), "rows": int(len(out)),
              "stations": int(out["station_id"].nunique()),
              "path": key,
              "created": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    store.put(f"{SHADOW_PREFIX}/latest.json",
              json.dumps(latest, indent=1).encode("utf-8"),
              content_type="application/json", cache="300", upsert=True)
    return key


def issue_day(issue_day, fetch=False, refresh=False, publish=False):
    issue_day = date.fromisoformat(issue_day) if isinstance(issue_day, str) else issue_day
    registry = load_registry()
    stations = pt_registry(registry)
    normals_table = pd.read_parquet(NORMALS)
    availability = json.loads(AVAILABILITY.read_text(encoding="utf-8"))
    recipe = load_recipe()
    models = load_models(recipe)
    client = httpx.Client(timeout=180, follow_redirects=True) if fetch else None
    try:
        # observations and forecasts for every registry station (neighbours need obs)
        obs, forecasts = {}, {}
        for s in registry:
            sid = s["ghcn_id"]
            obs[sid] = _obs_for_station(s, issue_day, client)
            if s["set"] != "pt_live" or s["role"] not in ("train", "test"):
                continue
            if fetch:
                while True:
                    try:
                        _fetch_live_forecast(client, s, availability, issue_day, refresh)
                        break
                    except QuotaExhausted as error:
                        print(f"  quota hit; sleeping {error.retry_after + 10} s", flush=True)
                        time.sleep(error.retry_after + 10)
                directory = SHADOW / "openmeteo"
            else:
                directory = RAW_2A
            frame = load_forecast_set(sid, models_for(s["region"]), directory=directory)
            start = pd.Timestamp(issue_day) - pd.Timedelta(days=PAST_DAYS)
            end = pd.Timestamp(issue_day) + pd.Timedelta(days=3)
            forecasts[sid] = frame[(frame["valid_time"] >= start) & (frame["valid_time"] < end)
                                   ].reset_index(drop=True)
    finally:
        if client is not None:
            client.close()

    station_normals, anom = {}, {}
    for s in registry:
        sid = s["ghcn_id"]
        ts = obs[sid].index
        if sid in forecasts:
            ts = ts.union(pd.DatetimeIndex(forecasts[sid]["valid_time"].unique()))
        station_normals[sid] = normal_series_for(normals_table, sid, ts)
        anom[sid] = obs[sid] - station_normals[sid].reindex(obs[sid].index)

    frames = []
    for s in stations:
        sid = s["ghcn_id"]
        nbrs = {k: anom[k] for k in nearest_neighbours(sid, registry)}
        res = forecast_day(recipe, models, s, issue_day, obs[sid], forecasts[sid],
                           normals_table, anom_neighbours=nbrs, registry=registry)
        if res.empty:
            continue
        res = res.assign(issue=issue_day.isoformat(), station_id=sid, name=s["name"],
                         group=PT_GROUPS[s["role"]])
        frames.append(res)
    if not frames:
        raise SystemExit(f"no predictions produced for issue {issue_day}")
    out = pd.concat(frames, ignore_index=True)
    out = out.rename(columns={"temp_hat": "c4_temp", "c0_temp": "c0_temp"})
    out["valid_time"] = pd.to_datetime(out["valid_time"])
    out = out[["issue", "station_id", "name", "group", "lead", "valid_time",
               "gfs_temp", "c0_temp", "c4_temp", "bias_30d_hour", "fallback"]]
    directory = SHADOW / "history"
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{issue_day.isoformat()}.parquet"
    out.to_parquet(path, index=False)
    print(f"issue {issue_day}: {len(out)} rows, {out['station_id'].nunique()} stations -> {path}")
    if publish:
        store = store_for("ml")
        key = _publish_issue(out, issue_day, store)
        print(f"published {key}", flush=True)
    return out


def _load_history(store=None):
    if store is not None:
        names = [n for n in store.ls(f"{SHADOW_PREFIX}/history") if n.endswith(".parquet")]
        frames = []
        for name in sorted(names):
            data = store.get(f"{SHADOW_PREFIX}/history/{name}")
            if data:
                frames.append(pd.read_parquet(io.BytesIO(data)))
        return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
    directory = SHADOW / "history"
    files = sorted(directory.glob("*.parquet")) if directory.exists() else []
    if not files:
        return pd.DataFrame()
    return pd.concat([pd.read_parquet(p) for p in files], ignore_index=True)


def _ensure_obs_years(rows):
    """Download missing GHCNh parquet for the years the history touches."""
    registry = {s["ghcn_id"]: s for s in load_registry()}
    years = sorted(set(pd.to_datetime(rows["valid_time"]).dt.year))
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        for sid in sorted(rows["station_id"].unique()):
            station = registry.get(sid)
            if station is None or station.get("source", "ghcnh") != "ghcnh":
                continue
            for year in years:
                _ensure_ghcnh_year(client, sid, year, RAW_GHCNH)


def _attach_obs(rows):
    registry = {s["ghcn_id"]: s for s in load_registry()}
    cache = {}
    for sid, frame in rows.groupby("station_id"):
        station = registry[sid]
        years = sorted(set(pd.to_datetime(frame["valid_time"]).dt.year))
        paths = []
        for year in years:
            path = (RAW_IEM / f"{sid}_{year}.parquet") if station.get("source") == "iem" \
                else (RAW_GHCNH / f"{sid}_{year}.parquet")
            if path.exists():
                paths.append(path)
        cache[sid] = load_observations(paths) if paths else pd.Series(dtype="float64")
    vals = []
    for sid, when in zip(rows["station_id"], rows["valid_time"]):
        series = cache.get(sid)
        vals.append(np.nan if series is None else series.get(when, np.nan))
    return rows.assign(obs=np.asarray(vals, dtype="float64"))


def live_metrics(frame, pred_col, c0_col="c0_temp"):
    obs = frame["obs"].to_numpy(dtype="float64")
    c4 = frame[pred_col].to_numpy(dtype="float64")
    c0 = frame[c0_col].to_numpy(dtype="float64")
    mae_c4 = float(np.mean(np.abs(c4 - obs)))
    mae_c0 = float(np.mean(np.abs(c0 - obs)))
    return {"n": int(len(frame)), "mae_c4": mae_c4, "mae_c0": mae_c0,
            "skill": float(1 - mae_c4 / mae_c0) if mae_c0 else None}


def evaluate_live(rows, window_end, l2_threshold):
    """L1-L4 on scored rows in [LIVE_START, window_end] (local dates)."""
    scored = _attach_obs(rows)
    scored = scored.dropna(subset=["obs", "c4_temp", "c0_temp"])
    scored["local_date"] = pd.to_datetime(scored["valid_time"]).dt.tz_localize("UTC").dt.tz_convert(
        "Europe/Lisbon").dt.date
    scored = scored[(scored["local_date"] >= LIVE_START) & (scored["local_date"] <= window_end)]
    out = {"window": [LIVE_START.isoformat(), window_end.isoformat()],
           "l2_threshold": l2_threshold, "leads": {}, "groups": {}, "stations": {}}
    for lead in (1, 2):
        part = scored[scored["lead"] == lead]
        res = live_metrics(part, "c4_temp")
        if len(part):
            daily = part.assign(abs_c4=np.abs(part["c4_temp"] - part["obs"]),
                                abs_c0=np.abs(part["c0_temp"] - part["obs"])).groupby("local_date").agg(
                mae_c4=("abs_c4", "mean"), mae_c0=("abs_c0", "mean"))
            diff = (daily["mae_c4"] - daily["mae_c0"]).to_numpy()
            res["daily_diff"] = moving_block_bootstrap(diff)
            res["daily_diff"]["ar1_t"] = ar1_adjusted_t(diff)["t"]
        out["leads"][str(lead)] = res
    for group in ("pt_seen", "pt_unseen"):
        part = scored[scored["group"] == group]
        out["groups"][group] = live_metrics(part, "c4_temp") if len(part) else {"n": 0}
    for sid in sorted(scored["station_id"].unique()):
        part = scored[scored["station_id"] == sid]
        res = live_metrics(part, "c4_temp")
        res["worse_than_c0"] = (res["mae_c4"] / res["mae_c0"] - 1) if res["mae_c0"] else None
        out["stations"][sid] = res
    out["days"] = int(scored["local_date"].nunique())
    out["rows"] = int(len(scored))
    out["gate"] = apply_live_gates(out)
    return out


def apply_live_gates(res):
    """L1-L4 of protocol §7 (both leads pooled for L3/L4)."""
    leads = res["leads"]
    mae = {l: leads[l]["mae_c4"] for l in ("1", "2")}
    c0 = {l: leads[l]["mae_c0"] for l in ("1", "2")}
    skill = {l: 1 - mae[l] / c0[l] for l in ("1", "2")}
    l1 = all(mae[l] < c0[l] for l in ("1", "2"))
    l2 = max(skill.values()) >= res["l2_threshold"] and min(skill.values()) >= 0.05
    unseen = res["groups"].get("pt_unseen", {})
    l3 = bool(unseen.get("n")) and unseen["mae_c4"] <= unseen["mae_c0"]
    worst = max((s["worse_than_c0"] for s in res["stations"].values()
                 if s.get("worse_than_c0") is not None), default=None)
    l4 = worst is not None and worst <= 0.10
    return {"L1_pooled_mae_below_c0_both_leads": bool(l1),
            "L2_ge_threshold_one_lead_and_ge_5pct_other": bool(l2),
            "L3_unseen12_pooled_mae_le_c0": bool(l3),
            "L4_no_station_worse_than_10pct": bool(l4),
            "L4_worst_station_ratio_minus_1": worst,
            "lead_skill": {l: float(skill[l]) for l in ("1", "2")},
            "passes_all": bool(l1 and l2 and l3 and l4)}


def score(cutoff=None, use_store=False, publish=False):
    store = store_for("ml") if (use_store or publish) else None
    rows = _load_history(store if use_store else None)
    if rows.empty:
        raise SystemExit("no shadow history; run `phase2b_shadow.py issue --date ...` first")
    cutoff = date.fromisoformat(cutoff) if isinstance(cutoff, str) else (cutoff or CUTOFF_90)
    if use_store:
        _ensure_obs_years(rows)
    rows = rows[pd.to_datetime(rows["valid_time"]).dt.date <= cutoff - timedelta(days=LAG_DAYS)]
    primary = evaluate_live(rows, LIVE_END_90 if cutoff >= CUTOFF_90 else cutoff, 0.15)
    out = {"phase": "2b_live", "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "cutoff": cutoff.isoformat(),
           "status": ("window_open" if cutoff < CUTOFF_90 else
                      ("readout" if primary["rows"] > 0 else "awaiting_observations")),
           "primary_90d": primary}
    g = primary["gate"]
    # extension rule: one only, at the 90-day look, if L1+L3 pass, L2 fails with
    # a positive point estimate on both leads -> extend to 180 days at 10 %.
    if cutoff >= CUTOFF_90 and g["L1_pooled_mae_below_c0_both_leads"] and \
            g["L3_unseen12_pooled_mae_le_c0"] and not g["L2_ge_threshold_one_lead_and_ge_5pct_other"]:
        ext = evaluate_live(rows, LIVE_END_180 if cutoff >= CUTOFF_180 else cutoff, 0.10)
        ext["eligible"] = bool(ext["gate"]["L1_pooled_mae_below_c0_both_leads"]
                               and ext["gate"]["L3_unseen12_pooled_mae_le_c0"])
        out["extension_180d"] = ext
    out["promotion_ready"] = bool(out["primary_90d"]["gate"]["passes_all"]
                                  or out.get("extension_180d", {}).get("gate", {}).get("passes_all"))
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(_jsonable(out), indent=1) + "\n"
    (ARTIFACTS / "live_2b.json").write_text(payload, encoding="utf-8")
    if publish:
        store = store or store_for("ml")
        store.put(f"{SHADOW_PREFIX}/live.json", payload.encode("utf-8"),
                  content_type="application/json", cache="300", upsert=True)
        print(f"published {SHADOW_PREFIX}/live.json", flush=True)
    print(json.dumps(_jsonable(out["primary_90d"]["gate"]), indent=1))
    print("status:", out["status"], "| promotion_ready:", out["promotion_ready"])
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    cmd = sys.argv[1]
    args = sys.argv[2:]
    if cmd == "issue":
        day = args[args.index("--date") + 1]
        issue_day(day, fetch="--fetch" in args, refresh="--refresh" in args,
                  publish="--publish" in args)
    elif cmd in ("score", "gates"):
        cutoff = args[args.index("--cutoff") + 1] if "--cutoff" in args else None
        score(cutoff, use_store="--store" in args, publish="--publish" in args)
    else:
        raise SystemExit(f"unknown command {cmd!r}")


if __name__ == "__main__":
    main()
