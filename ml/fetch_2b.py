"""Phase 2b data fetch: GFS previous-runs 2024-2025 for the ES stations.

Output: ml/data/raw_2b/openmeteo/<ghcn_id>.json (one file per station, 5 GFS
variables, previous_day1/2), matching the Phase 1 GFS contract. GHCNh parquet
files for the ES stations were already downloaded by stations_es.py into
ml/data/raw/ghcnh/.

Quota: previous-runs API; a 2-year request is cheaper than the 3-year Phase 2a
ones, but the hourly quota still applies. `--wait` sleeps until reset and
continues; files already on disk are skipped.

Run from ml/:
  uv run python fetch_2b.py --wait
"""
from __future__ import annotations

import csv
import sys
import time
from pathlib import Path

import httpx

from fetch import MODEL, RAW, VARIABLES, save
from fetch_2a import QuotaExhausted, QUOTA, download, request_params

ROOT = Path(__file__).parent
RAW_2B = ROOT / "data" / "raw_2b" / "openmeteo"
STATIONS_ES = ROOT / "stations_es.csv"
START = "2024-01-01"
END = "2025-12-31"


def load_stations_es(path=STATIONS_ES):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def target_path(station_id, directory=RAW_2B):
    return Path(directory) / f"{station_id}.json"


def fetch_station(client, station, refresh=False):
    path = target_path(station["ghcn_id"])
    if path.exists() and not refresh:
        return False
    params = request_params(station, MODEL, VARIABLES, START, END)
    save(path, download(client, params).content)
    time.sleep(4)
    return True


def pending(registry):
    return [s["ghcn_id"] for s in registry if not target_path(s["ghcn_id"]).exists()]


def main():
    refresh = "--refresh" in sys.argv
    wait = "--wait" in sys.argv
    registry = sorted(load_stations_es(), key=lambda s: (s["split"] != "es_train", s["ghcn_id"]))
    print(f"{len(pending(registry))} ES files to fetch", flush=True)
    failed, written = [], 0
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        for station in registry:
            print(station["name"], flush=True)
            while True:
                try:
                    new = fetch_station(client, station, refresh)
                    written += int(new)
                    print("  " + ("written" if new else "up to date")
                          + f"   [quota left {QUOTA['remaining']}]", flush=True)
                    break
                except QuotaExhausted as error:
                    left = pending(registry)
                    if not wait:
                        print(f"\nHourly quota exhausted after {written} files; "
                              f"{len(left)} remain. Retry in {error.retry_after} s.", flush=True)
                        sys.exit(2)
                    print(f"  hourly quota exhausted ({len(left)} files left); "
                          f"sleeping {error.retry_after + 10} s", flush=True)
                    time.sleep(error.retry_after + 10)
                except (httpx.HTTPError, RuntimeError) as error:
                    print(f"  FAILED: {error}", flush=True)
                    failed.append(station["ghcn_id"])
                    break
    if failed:
        sys.exit(f"Incomplete: {', '.join(failed)}")
    size = sum(p.stat().st_size for p in RAW_2B.glob("*.json")) / 1e6
    print(f"{len(registry)} ES stations, {written} files written, {size:.1f} MB")


if __name__ == "__main__":
    main()
