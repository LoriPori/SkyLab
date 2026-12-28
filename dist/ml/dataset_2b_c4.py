"""Build data/dataset_2b_c4.parquet: C4 features for the H2 2025 test rows.

The 2a dataset intentionally never emitted H2 2025 rows. For the Phase 2b
historical test, C4 is scored on its 12 registered train-role stations:
7 PT stations (pt_seen group) + 5 islands (island_unseen group). These are the
only C4 stations with complete 2024-2026 hourly GHCNh observations; ES-test
stations have no 2a features, and the 12 PT test-only stations have almost no
hourly GHCNh data before 2026 (Phase 0 audit), so neither can be scored on
H2 2025.

Features are built with the exact 2a code path (dataset_2a.build_station_2a)
from 2025 inputs already on disk (raw_2a previous-runs, GHCNh 2024-2025,
normals.parquet). IEMLPPT (pt_new, added after C4 was frozen) is excluded from
the scored rows but kept in the registry for neighbour anomalies, exactly as
the 25-station rebuild did.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pandas as pd

from dataset import load_observations
from dataset_2a import (build_station_2a, load_forecast_set, nearest_neighbours,
                        observation_paths, write_parquet)
from fetch_2a import RAW_2A, ROOT, load_registry, models_for
from normals import normal_series_for

OUT = ROOT / "data" / "dataset_2b_c4.parquet"
ARTIFACTS_2B = ROOT / "artifacts_2b"
START = pd.Timestamp("2025-07-01")
END = pd.Timestamp("2026-01-01")
FORECAST_START = pd.Timestamp("2024-12-01")


def load_all_observations(registry):
    obs = {}
    for s in registry:
        sid = s["ghcn_id"]
        paths = observation_paths(s, (2024, 2025))
        missing = [str(p) for p in paths if not p.exists()]
        if missing:
            raise FileNotFoundError(f"missing observations for {sid}: {missing}")
        obs[sid] = load_observations(paths)
    return obs


def load_station_forecast(station):
    sid = station["ghcn_id"]
    frame = load_forecast_set(sid, models_for(station["region"]), directory=RAW_2A)
    frame = frame[(frame["valid_time"] >= FORECAST_START) & (frame["valid_time"] < END)]
    return frame.reset_index(drop=True)


def main():
    registry = load_registry()
    normals_table = pd.read_parquet(ROOT / "data" / "normals.parquet")
    obs = load_all_observations(registry)
    scored = [s for s in registry if s["role"] == "train" and s["set"] in ("pt_live", "island")]
    forecasts = {s["ghcn_id"]: load_station_forecast(s) for s in scored}
    station_normals, anom = {}, {}
    for s in registry:
        sid = s["ghcn_id"]
        ts = obs[sid].index
        if sid in forecasts:
            ts = ts.union(pd.DatetimeIndex(forecasts[sid]["valid_time"].unique()))
        station_normals[sid] = normal_series_for(normals_table, sid, ts)
        anom[sid] = obs[sid] - station_normals[sid].reindex(obs[sid].index)

    frames = []
    for s in scored:
        sid = s["ghcn_id"]
        nbrs = {k: anom[k] for k in nearest_neighbours(sid, registry)}
        frame = build_station_2a(s, obs[sid], forecasts[sid],
                                 normals=station_normals[sid], anom_neighbours=nbrs,
                                 with_partition=False)
        frame = frame[(frame["valid_time"] >= START) & (frame["valid_time"] < END)].copy()
        frame["group"] = "pt_seen" if s["set"] == "pt_live" else "island_unseen"
        frames.append(frame)
    out = pd.concat(frames, ignore_index=True)
    out = out.sort_values(["station_id", "lead", "valid_time"]).reset_index(drop=True)

    if out["valid_time"].min() < START or out["valid_time"].max() >= END:
        raise ValueError("dataset_2b_c4 has rows outside H2 2025")
    counts = out.groupby("group")["station_id"].nunique().to_dict()
    if counts.get("pt_seen") != 7 or counts.get("island_unseen") != 5:
        raise ValueError(f"unexpected station groups: {counts}")
    if out[["gfs_temp", "obs_temp", "valid_time", "lead"]].isna().any().any():
        raise ValueError("core columns contain nulls")
    if "IEMLPPT" in set(out["station_id"]):
        raise ValueError("IEMLPPT must not be in the C4 H2 2025 test rows")

    write_parquet(out, OUT)
    sha = hashlib.sha256(OUT.read_bytes()).hexdigest()
    summary = {
        "file": OUT.name, "sha256": sha, "rows": int(len(out)),
        "stations": int(out["station_id"].nunique()),
        "period": [str(out["valid_time"].min()), str(out["valid_time"].max())],
        "counts": out.groupby(["group", "lead"]).size().reset_index(name="rows").to_dict("records"),
        "days": int(pd.Series(pd.to_datetime(out["valid_time"]).dt.date.unique()).nunique()),
        "note": ("H2 2025 rows built with the 2a code path. pt_seen = 7 PT train-role; "
                 "island_unseen = 5 C4 train-role islands. ES-test and the 12 PT test-only "
                 "stations have no scorable H2 2025 C4 rows."),
    }
    ARTIFACTS_2B.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS_2B / "dataset_2b_c4.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(out.groupby(["group", "lead"]).size().to_string())
    print(f"wrote {OUT.name}: {len(out)} rows, {out['station_id'].nunique()} stations, "
          f"sha256 {sha[:16]}…")


if __name__ == "__main__":
    main()
