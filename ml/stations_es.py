"""Phase 2b §3: select Spanish GHCNh stations and freeze `stations_es.csv`.

Selection rule (frozen in docs/model/forecast-phase2b-protocol.md §3):
  - country ES in the GHCNh station list;
  - 2024 and 2025 both present, each with >= 18 h/day average temperature
    coverage (distinct hours with a valid temperature, same counting rule as
    ml/check.py);
  - within 300 km of the nearest of the 19 PT stations (haversine);
  - split 70/30 by station into ES-train and ES-test, seed 42, stratified by
    elevation (>= 600 m vs < 600 m).

Run from ml/:
  uv run python stations_es.py
"""
from __future__ import annotations

import csv
import math
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb
import httpx
import numpy as np
import pandas as pd

ROOT = Path(__file__).parent
RAW_GHCNH = ROOT / "data" / "raw" / "ghcnh"
STATION_LIST = ROOT / "data" / "raw" / "ghcnh-station-list.csv"
STATIONS_ES = ROOT / "stations_es.csv"
ARTIFACTS_2B = ROOT / "artifacts_2b"
STATION_LIST_URL = ("https://www.ncei.noaa.gov/oa/global-historical-climatology-"
                    "network/hourly/doc/ghcnh-station-list.csv")
GHCNH_URL = ("https://www.ncei.noaa.gov/oa/global-historical-climatology-network/"
             "hourly/access/by-year/{year}/parquet/GHCNh_{sid}_{year}.parquet")

MIN_HOURS_PER_DAY = 18
MAX_KM = 300.0
SEED = 42
TRAIN_SHARE = 0.70
ELEV_SPLIT_M = 600.0
YEARS = (2024, 2025)


def haversine_km(lat1, lon1, lat2, lon2):
    radius = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def ensure_station_list(refresh=False):
    if refresh or not STATION_LIST.exists():
        response = httpx.get(STATION_LIST_URL, timeout=120, follow_redirects=True)
        response.raise_for_status()
        STATION_LIST.parent.mkdir(parents=True, exist_ok=True)
        STATION_LIST.write_bytes(response.content)
    return STATION_LIST


def candidates():
    """ES stations with elevation, within 300 km of the nearest of the 19 PT stations."""
    listing = pd.read_csv(ensure_station_list())
    pt = pd.read_csv(ROOT / "stations.csv")
    es = listing[listing["ISO_CODE"] == "ES"].dropna(
        subset=["LATITUDE", "LONGITUDE", "ELEVATION"]).drop_duplicates("GHCN_ID").copy()
    es["dist_km"] = [
        min(haversine_km(row.LATITUDE, row.LONGITUDE, p.lat, p.lon) for p in pt.itertuples())
        for row in es.itertuples()
    ]
    return es[es["dist_km"] <= MAX_KM].sort_values("GHCN_ID").reset_index(drop=True)


def _fetch_one(client, sid, year, refresh=False):
    path = RAW_GHCNH / f"{sid}_{year}.parquet"
    if path.exists() and not refresh:
        return path
    for attempt in range(4):
        try:
            response = client.get(GHCNH_URL.format(year=year, sid=sid))
            if response.status_code == 404:
                return None
            if response.status_code == 429 or response.status_code >= 500:
                time.sleep(2 * 2 ** attempt)
                continue
            response.raise_for_status()
            path.parent.mkdir(parents=True, exist_ok=True)
            partial = path.with_suffix(".parquet.part")
            partial.write_bytes(response.content)
            partial.replace(path)
            return path
        except httpx.TransportError:
            time.sleep(2 * 2 ** attempt)
    return None


def fetch_station_years(station_ids, refresh=False, workers=12):
    """Download 2024/2025 GHCNh parquet for each station id; missing files are skipped."""
    RAW_GHCNH.mkdir(parents=True, exist_ok=True)
    found = {}
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {
                pool.submit(_fetch_one, client, sid, year, refresh): (sid, year)
                for sid in station_ids for year in YEARS
            }
            for future, (sid, year) in futures.items():
                found[(sid, year)] = future.result()
    return found


def count_valid_hours(path):
    """Distinct clock hours with a non-null temperature (same rule as ml/check.py)."""
    query = """
        SELECT count(DISTINCT date_trunc('hour', TRY_CAST("DATE" AS TIMESTAMP)))
        FROM read_parquet(?) WHERE TRY_CAST(temperature AS DOUBLE) IS NOT NULL
    """
    return int(duckdb.connect().execute(query, [str(path)]).fetchone()[0])


def coverage_ok(paths):
    """Both years present and each with >= 18 h/day average temperature coverage."""
    if any(path is None or not Path(path).exists() for path in paths):
        return False, {}
    hours = {}
    for year, path in zip(YEARS, paths):
        days = 366 if year == 2024 else 365
        hours[year] = count_valid_hours(path)
        if hours[year] < MIN_HOURS_PER_DAY * days:
            return False, hours
    return True, hours


def stratified_split(frame, seed=SEED, train_share=TRAIN_SHARE):
    """70/30 by station, stratified on elevation (>= 600 m), deterministic seed."""
    rng = np.random.default_rng(seed)
    split = pd.Series(index=frame.index, dtype=object)
    high = frame["elevation"] >= ELEV_SPLIT_M
    for mask in (high, ~high):
        group = frame[mask].sort_values("ghcn_id")
        ids = group.index.to_numpy()
        order = rng.permutation(len(ids))
        n_train = int(round(train_share * len(ids)))
        if len(ids) >= 2:
            n_train = min(max(n_train, 1), len(ids) - 1)
        split.loc[ids[order[:n_train]]] = "es_train"
        split.loc[ids[order[n_train:]]] = "es_test"
    return split


def main():
    refresh = "--refresh" in sys.argv
    cand = candidates()
    print(f"ES candidates within {MAX_KM:.0f} km: {len(cand)}", flush=True)
    found = fetch_station_years(cand["GHCN_ID"].tolist(), refresh=refresh)
    rows = []
    for row in cand.itertuples():
        paths = [found.get((row.GHCN_ID, year)) for year in YEARS]
        ok, hours = coverage_ok(paths)
        if ok:
            rows.append({
                "ghcn_id": row.GHCN_ID, "icao": "" if pd.isna(row.ICAO) else row.ICAO,
                "name": row.NAME, "lat": round(float(row.LATITUDE), 4),
                "lon": round(float(row.LONGITUDE), 4), "elevation": float(row.ELEVATION),
                "h2024": hours[2024], "h2025": hours[2025],
                "dist_km": round(float(row.dist_km), 1),
            })
    selected = pd.DataFrame(rows)
    if selected.empty:
        raise SystemExit("no ES station passed the coverage rule")
    selected = selected.sort_values("ghcn_id").reset_index(drop=True)

    from coast import distance_km, load_coastline, segments
    segs = segments(load_coastline())
    selected["coast_km"] = [round(distance_km(r.lat, r.lon, segs), 1)
                            for r in selected.itertuples()]
    selected["split"] = stratified_split(selected)

    selected["ipma_id"] = ""
    selected["role"] = np.where(selected["split"] == "es_train", "train", "test")
    selected["note"] = "2b ES selection"
    selected["h2026"] = ""
    columns = ["ghcn_id", "icao", "name", "lat", "lon", "elevation", "coast_km",
               "ipma_id", "role", "note", "h2024", "h2025", "h2026", "split"]
    STATIONS_ES.parent.mkdir(parents=True, exist_ok=True)
    with open(STATIONS_ES, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns, lineterminator="\n")
        writer.writeheader()
        for row in selected[columns].to_dict("records"):
            writer.writerow({k: ("" if pd.isna(v) else v) for k, v in row.items()})

    ARTIFACTS_2B.mkdir(parents=True, exist_ok=True)
    summary = {
        "candidates_within_km": int(len(cand)),
        "max_km": MAX_KM, "min_hours_per_day": MIN_HOURS_PER_DAY,
        "seed": SEED, "train_share": TRAIN_SHARE, "elev_split_m": ELEV_SPLIT_M,
        "selected": int(len(selected)),
        "es_train": int((selected["split"] == "es_train").sum()),
        "es_test": int((selected["split"] == "es_test").sum()),
        "high_elevation_train": int(((selected["split"] == "es_train") & (selected["elevation"] >= ELEV_SPLIT_M)).sum()),
        "high_elevation_test": int(((selected["split"] == "es_test") & (selected["elevation"] >= ELEV_SPLIT_M)).sum()),
        "stations": selected[["ghcn_id", "name", "lat", "lon", "elevation", "h2024", "h2025", "split"]].to_dict("records"),
    }
    import json
    (ARTIFACTS_2B / "stations_es.json").write_text(
        json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    print(selected.groupby("split").agg(n=("ghcn_id", "size"),
                                        high=("elevation", lambda s: int((s >= ELEV_SPLIT_M).sum())),
                                        median_elev=("elevation", "median")).to_string())
    print(f"wrote {STATIONS_ES.name}: {len(selected)} stations")


if __name__ == "__main__":
    main()
