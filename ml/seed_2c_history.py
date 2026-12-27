"""Seed fc/history with verified H2 2026 issue days for 2c-A calibration.

Protocol §2c.4: "The calibration window is seeded from the verified H2 2026
days, which are past data available at issue time." `predict.py` started
publishing on 2026-12-25, so `fc/history` holds only three days and
`calibration_from_store` sees n < 300 -> no `intervals` in `fc/latest.json`.

This replays the exact shipping code path `predict.station_forecast` on the
archived Open-Meteo previous-runs GFS and GHCNh observations, computes
calibrated intervals sequentially from the seeded history, and writes immutable
`history/<day>.json` files (upsert=false). Dry run by default; `--publish`
uploads to the configured store (Supabase `gfs` bucket or `FC_LOCAL_DIR`).

Usage:
    uv run --no-dev python seed_2c_history.py --check-parity
    uv run --no-dev python seed_2c_history.py --publish
"""
from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

from dataset import load_forecast, load_observations
from fetch import RAW, load_stations
from phase2c_intervals import ALPHA_PRIMARY, build_intervals, calibration_from_store
from predict import LIVE, build_payload, station_forecast
from publish import LocalStore, StorageError, store_from_env

WARMUP_START = date(2026, 10, 15)
PUBLISH_START = date(2026, 11, 21)
SEED_END = date(2026, 12, 21)          # last issue present in the raw archive
SCRATCH = Path("data/seed_2c_history")


def _load_inputs(stations):
    obs, forecasts = {}, {}
    for station in stations:
        sid = station["ghcn_id"]
        paths = [RAW / "ghcnh" / f"{sid}_2025.parquet",
                 RAW / "ghcnh" / f"{sid}_2026.parquet"]
        paths = [p for p in paths if p.exists()]
        if not paths:
            raise FileNotFoundError(f"missing GHCNh archive for {sid}")
        obs[sid] = load_observations(paths)
        forecasts[sid] = load_forecast(RAW / "openmeteo" / f"{sid}.json")
    return obs, forecasts


def _replay(stations, obs, forecasts, day):
    rows = {}
    for station in stations:
        sid = station["ghcn_id"]
        rows[sid] = station_forecast(station, obs[sid], forecasts[sid], day)
    return rows


def _body(payload):
    return (json.dumps(payload, separators=(",", ":")) + "\n").encode()


def check_parity(store, stations):
    """Replayed 2026-12-25 C0 temperatures must equal the published payload."""
    raw = store.get("history/2026-12-25.json")
    if raw is None:
        print("parity: history/2026-12-25.json not in store")
        return False
    published = json.loads(raw)
    obs, forecasts = {}, {}
    for station in stations:
        sid = station["ghcn_id"]
        obs[sid] = load_observations([LIVE / "ghcnh" / f"{sid}_2026.parquet"])
        forecasts[sid] = load_forecast(LIVE / "openmeteo" / f"{sid}.json")
    replayed = build_payload(date(2026, 12, 25),
                             _replay(stations, obs, forecasts, date(2026, 12, 25)),
                             stations=stations, generated_at="replay-check")
    a = pd.DataFrame(published["stations"]).sort_values(
        ["id", "lead", "valid_time"]).reset_index(drop=True)
    b = pd.DataFrame(replayed["stations"]).sort_values(
        ["id", "lead", "valid_time"]).reset_index(drop=True)
    if len(a) != len(b):
        print(f"parity: row count {len(a)} != {len(b)}")
        return False
    keys = ["id", "lead", "valid_time"]
    if not (a[keys].to_numpy() == b[keys].to_numpy()).all():
        print("parity: station/lead/valid_time keys differ")
        return False
    diff = float((a["temp"] - b["temp"]).abs().max())
    print(f"parity: {len(a)} rows, max |temp diff| = {diff:.4f} °C")
    return diff <= 0.02


def main():
    publish = "--publish" in sys.argv
    parity = "--check-parity" in sys.argv
    stations = load_stations()
    obs, forecasts = _load_inputs(stations)
    store = store_from_env() if (publish or parity) else None
    if parity:
        if not check_parity(store, stations):
            sys.exit("Parity check failed; refusing to seed")

    scratch = LocalStore(SCRATCH)
    if SCRATCH.exists():
        for old in (SCRATCH / "history").glob("*.json"):
            old.unlink()
    (SCRATCH / "history").mkdir(parents=True, exist_ok=True)

    days = []
    d = WARMUP_START
    while d <= SEED_END:
        days.append(d)
        d += timedelta(days=1)

    seeded, last_cal = 0, None
    for day in days:
        rows = _replay(stations, obs, forecasts, day)
        payload = build_payload(day, rows, stations=stations,
                                generated_at="2026-12-27T00:00:00Z")
        if len(payload["stations"]) < len(stations) * 48:  # 19 x 2 leads x 24 h
            continue  # partial archive coverage at the tail
        if day >= PUBLISH_START:
            cal, _ = calibration_from_store(scratch, day, obs)
            intervals = build_intervals(payload["stations"], cal)
            if intervals:
                payload["intervals"] = intervals
            last_cal = cal
        body = _body(payload)
        scratch.put(f"history/{day.isoformat()}.json", body,
                    cache="31536000", upsert=False)
        if publish and day >= PUBLISH_START:
            try:
                store.put(f"history/{day.isoformat()}.json", body,
                          cache="31536000", upsert=False)
                seeded += 1
            except StorageError as error:
                print(f"  kept existing history/{day.isoformat()}.json: {error}")
        if day >= PUBLISH_START and (day == PUBLISH_START or day == SEED_END):
            q = {lead: (c["n"], None if c["q80"] is None else round(c["q80"], 3),
                        None if c["q90"] is None else round(c["q90"], 3))
                 for lead, c in cal.items()}
            print(f"{day}: intervals={len(intervals)} calibration={q}")

    print(f"replayed {len(days)} issue days ({PUBLISH_START} -> {SEED_END} "
          f"candidate range, full-coverage days only); uploaded {seeded} new files"
          if publish else
          f"dry run: replayed {len(days)} issue days, "
          f"last calibration n={last_cal[1]['n']} "
          f"q80={last_cal[1]['q80']} (alpha={ALPHA_PRIMARY}); "
          f"pass --publish to upload")


if __name__ == "__main__":
    main()
