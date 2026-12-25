"""Descriptive climate of the 2a station pool from local GHCNh files (offline).

Supports decision D1 (a `region` flag for the islands) and the anomaly-space
design with measured numbers.  Only train-role mainland stations and islands
are used for feature-design conclusions; the 12 test-role stations are
summarised separately and never used to choose features.

Output: ml/artifacts_2a/climate_2a.json
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from dataset import connect
from fetch_2a import ROOT, load_registry

RAW_GHCNH = ROOT / "data" / "raw" / "ghcnh"
ARTIFACTS = ROOT / "artifacts_2a"


def load_series(sid, years):
    """Hourly (ts, temp, rh, dew) using the v1 observation rule (±10 min of the hour)."""
    query = """
        WITH raw AS (
            SELECT TRY_CAST("DATE" AS TIMESTAMP) AS ts,
                   TRY_CAST(temperature AS DOUBLE) AS temp,
                   TRY_CAST(relative_humidity AS DOUBLE) AS rh,
                   TRY_CAST(dew_point_temperature AS DOUBLE) AS dew
            FROM read_parquet(?, union_by_name = true)
            WHERE TRY_CAST(temperature AS DOUBLE) BETWEEN -30 AND 50
        ), near AS (
            SELECT date_trunc('hour', ts + INTERVAL 30 MINUTE) AS hour, ts, temp, rh, dew
            FROM raw WHERE abs(date_diff('second', date_trunc('hour', ts + INTERVAL 30 MINUTE), ts)) <= 600
        ), best AS (
            SELECT hour, temp,
                   CASE WHEN rh BETWEEN 0 AND 100 THEN rh END AS rh,
                   CASE WHEN dew BETWEEN -40 AND 40 THEN dew END AS dew
            FROM near
            QUALIFY row_number() OVER (PARTITION BY hour ORDER BY abs(date_diff('second', hour, ts))) = 1
        )
        SELECT hour, temp, rh, dew FROM best ORDER BY hour
    """
    paths = [str(RAW_GHCNH / f"{sid}_{y}.parquet") for y in years
             if (RAW_GHCNH / f"{sid}_{y}.parquet").exists()]
    return connect().execute(query, [paths]).df()


def climate_stats(frame, day_min_hours=20):
    """Pure summary of an hourly frame (columns hour, temp, rh, dew)."""
    frame = frame.dropna(subset=["temp"]).copy()
    if frame.empty:
        return {k: None for k in ("hours", "rh_coverage", "complete_days", "t_mean",
                                  "t_sd", "diurnal_range", "rh_mean", "rh_ge90_pct",
                                  "t_minus_dew", "jan_mean", "jul_mean", "seasonal_amp",
                                  "int_share")} | {"hours": 0, "complete_days": 0}
    frame["day"] = frame["hour"].dt.date
    frame["month"] = frame["hour"].dt.month
    n = len(frame)
    rh = frame["rh"].dropna()
    t = frame["temp"]
    daily = frame.groupby("day")["temp"].agg(["min", "max", "count"])
    complete = daily[daily["count"] >= day_min_hours]
    monthly = frame.groupby("month")["temp"].mean()

    def num(x):
        return None if x is None or not math.isfinite(float(x)) else round(float(x), 2)

    spread = (t - frame["dew"]).dropna()
    out = {
        "hours": int(n), "rh_coverage": round(len(rh) / n, 3),
        "complete_days": int(len(complete)),
        "t_mean": num(t.mean()), "t_sd": num(t.std()),
        "diurnal_range": num((complete["max"] - complete["min"]).mean()),
        "rh_mean": round(float(rh.mean()), 1) if len(rh) else None,
        "rh_ge90_pct": round(100 * float((rh >= 90).mean()), 1) if len(rh) else None,
        "t_minus_dew": num(spread.mean()) if len(spread) else None,
        "jan_mean": num(monthly[1]) if 1 in monthly else None,
        "jul_mean": num(monthly[7]) if 7 in monthly else None,
        "int_share": round(float((t % 1 == 0).mean()), 3),
        "precision": ("1 deg" if (t % 1 == 0).mean() > 0.5 else "0.1 deg"),
    }
    out["seasonal_amp"] = (round(out["jul_mean"] - out["jan_mean"], 2)
                           if out["jan_mean"] is not None and out["jul_mean"] is not None
                           else None)
    return out


def half_year_counts(frame):
    """Hours per half-year (UTC) — shows whether 2026 coverage is H1-only or H2-only."""
    f = frame.dropna(subset=["temp"])
    h1 = ((f["hour"] >= "2026-01-01") & (f["hour"] < "2026-07-01")).sum()
    h2 = ((f["hour"] >= "2026-07-01") & (f["hour"] < "2026-12-22")).sum()
    return int(h1), int(h2), (str(f["hour"].min()), str(f["hour"].max())) if len(f) else None


def group_summary(stats_by_station, ids):
    vals = [stats_by_station[i] for i in ids if stats_by_station.get(i, {}).get("t_mean") is not None]
    if not vals:
        return {"n_stations": 0}
    keys = ("t_mean", "t_sd", "diurnal_range", "rh_mean", "rh_ge90_pct",
            "t_minus_dew", "seasonal_amp")
    out = {}
    for k in keys:
        present = [v[k] for v in vals if v.get(k) is not None]
        out[k] = round(float(np.mean(present)), 2) if present else None
        if present:
            out[f"{k}_n"] = len(present)
    out["n_stations"] = len(vals)
    return out


def main():
    registry = load_registry()
    stats, meta = {}, {}
    for s in registry:
        years = [2024, 2025, 2026] if s["role"] == "train" else [2026]
        frame = load_series(s["ghcn_id"], years)
        stats[s["ghcn_id"]] = climate_stats(frame)
        h1, h2, span = half_year_counts(frame)
        stats[s["ghcn_id"]]["first_ts"] = span[0] if span else None
        stats[s["ghcn_id"]]["last_ts"] = span[1] if span else None
        stats[s["ghcn_id"]]["h1_2026_hours"] = h1
        stats[s["ghcn_id"]]["h2_2026_hours"] = h2
        meta[s["ghcn_id"]] = {"name": s["name"], "region": s["region"], "set": s["set"],
                              "role": s["role"], "years": years,
                              "elevation": s["elevation"]}

    def ids(where):
        return [s["ghcn_id"] for s in registry if where(s)]

    mainland_train = ids(lambda s: s["region"] == "mainland" and s["role"] == "train")
    islands = ids(lambda s: s["set"] == "island")
    azores = ids(lambda s: s["region"] == "azores")
    madeira = ids(lambda s: s["region"] == "madeira")
    test_only = ids(lambda s: s["role"] == "test")

    groups = {
        "mainland_train": group_summary(stats, mainland_train),
        "islands": group_summary(stats, islands),
        "azores": group_summary(stats, azores),
        "madeira": group_summary(stats, madeira),
        "pt_live_test_descriptive_only": group_summary(stats, test_only),
    }
    diff = {k: round(groups["islands"][k] - groups["mainland_train"][k], 2)
            for k in ("diurnal_range", "rh_mean", "rh_ge90_pct", "t_minus_dew", "seasonal_amp")}

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "note": "descriptive only; test-role stations excluded from feature design",
        "groups": groups,
        "islands_minus_mainland_train": diff,
        "stations": {sid: {**meta[sid], **stats[sid]} for sid in stats},
        "precision_summary": {
            "whole_degree_train_stations": [
                s["name"] for s in registry
                if s["role"] == "train" and stats[s["ghcn_id"]].get("precision") == "1 deg"],
            "tenths_degree_test_stations": sum(
                1 for s in registry
                if s["role"] == "test" and stats[s["ghcn_id"]].get("precision") == "0.1 deg"),
        },
        "late_2026_starts": {
            s["name"]: stats[s["ghcn_id"]]["first_ts"][:10] for s in registry
            if stats[s["ghcn_id"]].get("first_ts") and stats[s["ghcn_id"]]["first_ts"][:10] > "2026-01-05"},
    }
    ARTIFACTS.mkdir(exist_ok=True)
    (ARTIFACTS / "climate_2a.json").write_text(
        json.dumps(payload, indent=1, allow_nan=False), encoding="utf-8")

    print("station".ljust(26), "window", "n_h", "T", "T_sd", "DTR", "RH", "RH>=90%", "T-Td", "Jan", "Jul", "amp")
    for sid in sorted(stats, key=lambda i: (meta[i]["set"], meta[i]["region"], meta[i]["name"])):
        v = stats[sid]
        m = meta[sid]
        win = f"{m['years'][0]}-{m['years'][-1]}" if m["role"] == "train" else "2026"
        fmt = lambda x: "-" if x is None else x
        print(f"{m['name'][:25]:<26} {win:<9} {v['hours']:5d} {fmt(v['t_mean'])} {fmt(v['t_sd'])} "
              f"{fmt(v['diurnal_range'])!s:>4} {v['rh_mean']!s:>5} {v['rh_ge90_pct']!s:>7} "
              f"{v['t_minus_dew']!s:>5} {v['jan_mean']!s:>5} {v['jul_mean']!s:>5} {v['seasonal_amp']!s:>5}")
    print("\ngroups:")
    for k, g in groups.items():
        print(f"  {k:<32}", g)
    print("\nislands − mainland_train:", diff)
    print("\ncoverage / quantisation:")
    for sid in sorted(stats, key=lambda i: (meta[i]["set"], meta[i]["name"])):
        v = stats[sid]
        print(f"  {meta[sid]['name'][:25]:<26} h1_26={v['h1_2026_hours']:4d} h2_26={v['h2_2026_hours']:4d} int%={100*v['int_share']:.0f}")


if __name__ == "__main__":
    main()
