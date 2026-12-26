"""Hourly archive of IPMA's open station observations (D13, cleared 2026-12-25).

api.ipma.pt/open-data/observation/meteorology/stations/observations.json is
open (no key) but only carries the last 24 hours, keyed by UTC timestamp
("YYYY-mm-ddTHH:MM") and station id.  This script runs hourly from GitHub
Actions (`.github/workflows/ipma-archive.yml`), parses each payload and merges
it into one Parquet file per UTC day, so the 24 h window accumulates into a
continuous archive without requesting anything from IPMA.

Storage: Supabase bucket `gfs` under prefix `ipma/` (same bucket and secrets as
the forecast files), or `<FC_LOCAL_DIR>/ipma/` for local runs:

    ipma/observations/<YYYY-MM-DD>.parquet   one row per (station, UTC hour)
    ipma/stations.json                       station metadata snapshot (GeoJSON)
    ipma/latest.json                         last run, row counts, attribution

Columns (IPMA field -> column; the -99.0 sentinel becomes NULL):
    temperatura -> temperatura_c        humidade -> humidade_pct
    intensidadeVento -> vento_ms        intensidadeVentoKM -> vento_kmh
    idDireccVento -> id_direccao_vento  precAcumulada -> precipitacao_mm
    pressao -> pressao_hpa              radiacao -> radiacao
`radiacao` and `id_direccao_vento` are kept exactly as IPMA publishes them
(units/classes are IPMA's; no conversion is applied here).  Re-runs are
idempotent: rows are de-duplicated on (station_id, time_utc), last write wins.
Attribution: "Fonte: IPMA" (IPMA open data, free for non-commercial use with
attribution).
"""
from __future__ import annotations

import io
import json
import time
from datetime import datetime, timezone

import httpx
import numpy as np
import pandas as pd

from publish import store_for

OBS_URL = ("https://api.ipma.pt/open-data/observation/meteorology/stations/"
           "observations.json")
STATIONS_URL = ("https://api.ipma.pt/open-data/observation/meteorology/stations/"
                "stations.json")
PREFIX = "ipma"
SENTINEL = -99.0
ATTR = "Fonte: IPMA — Instituto Português do Mar e da Atmosfera"
LICENCE = ("IPMA open data: free for non-commercial use with attribution "
           "('Fonte: IPMA'); -99.0 sentinel stored as NULL")

COLUMNS = ["station_id", "time_utc", "temperatura_c", "humidade_pct",
           "vento_ms", "vento_kmh", "id_direccao_vento", "precipitacao_mm",
           "pressao_hpa", "radiacao"]
FIELDS = {
    "temperatura": "temperatura_c", "humidade": "humidade_pct",
    "intensidadeVento": "vento_ms", "intensidadeVentoKM": "vento_kmh",
    "idDireccVento": "id_direccao_vento", "precAcumulada": "precipitacao_mm",
    "pressao": "pressao_hpa", "radiacao": "radiacao",
}
PARQUET_TYPE = "application/vnd.apache.parquet"


def _clean(value):
    """Numeric IPMA value with the -99.0 sentinel mapped to NaN."""
    if value is None:
        return np.nan
    try:
        number = float(value)
    except (TypeError, ValueError):
        return np.nan
    return np.nan if number == SENTINEL else number


def parse_observations(payload):
    """observations.json payload -> one row per (station_id, time_utc)."""
    rows = []
    for key in sorted(payload):
        ts = pd.to_datetime(key, format="%Y-%m-%dT%H:%M", errors="coerce")
        if pd.isna(ts):
            continue
        stations = payload[key]
        if not isinstance(stations, dict):
            continue
        for sid, values in stations.items():
            if not isinstance(values, dict):
                continue
            try:
                station_id = int(sid)
            except (TypeError, ValueError):
                continue
            row = {"station_id": station_id, "time_utc": ts}
            for field, column in FIELDS.items():
                row[column] = _clean(values.get(field))
            rows.append(row)
    frame = pd.DataFrame(rows, columns=COLUMNS)
    if len(frame):
        frame["station_id"] = frame["station_id"].astype("int64")
        frame["time_utc"] = pd.to_datetime(frame["time_utc"])
        frame = frame.sort_values(["station_id", "time_utc"]).reset_index(drop=True)
    return frame


def merge_rows(existing, new):
    """Union on (station_id, time_utc), newest payload wins, sorted."""
    if existing is None or len(existing) == 0:
        merged = new.copy()
    else:
        merged = pd.concat([existing[COLUMNS], new[COLUMNS]], ignore_index=True)
    merged = merged.drop_duplicates(subset=["station_id", "time_utc"], keep="last")
    return merged.sort_values(["station_id", "time_utc"]).reset_index(drop=True)


def archive(store, payload, stations_payload=None, now=None, prefix=PREFIX):
    """Merge one payload into the per-day Parquet files; returns a summary."""
    new = parse_observations(payload)
    if new.empty:
        raise ValueError("payload has no usable observations")
    now = now or datetime.now(timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    days, new_rows = {}, 0
    for day, part in new.groupby(new["time_utc"].dt.date):
        key = f"observations/{day.isoformat()}.parquet"
        raw = store.get(key)
        existing = pd.read_parquet(io.BytesIO(raw)) if raw else None
        seen = (set(zip(existing["station_id"], existing["time_utc"]))
                if existing is not None else set())
        added = sum(1 for pair in zip(part["station_id"], part["time_utc"])
                    if pair not in seen)
        merged = merge_rows(existing, part)
        buffer = io.BytesIO()
        merged.to_parquet(buffer, index=False)
        store.put(key, buffer.getvalue(), content_type=PARQUET_TYPE,
                  cache="300", upsert=True)
        new_rows += added
        days[day.isoformat()] = {"rows_in_file": int(len(merged)), "rows_added": added}
    if stations_payload is not None:
        store.put("stations.json",
                  json.dumps(stations_payload, ensure_ascii=False,
                             separators=(",", ":")).encode("utf-8"),
                  content_type="application/json", cache="86400", upsert=True)
    summary = {
        "updated": stamp,
        "source": ATTR,
        "source_url": OBS_URL,
        "licence": LICENCE,
        "timestamps_in_payload": int(new["time_utc"].nunique()),
        "rows_in_payload": int(len(new)),
        "rows_added": int(new_rows),
        "latest_observation_utc": new["time_utc"].max().strftime("%Y-%m-%dT%H:%M"),
        "stations_in_payload": int(new["station_id"].nunique()),
        "days": days,
    }
    store.put("latest.json", json.dumps(summary, ensure_ascii=False, indent=1).encode("utf-8"),
              content_type="application/json", cache="300", upsert=True)
    return summary


def fetch_json(client, url, attempts=4):
    for attempt in range(attempts):
        try:
            response = client.get(url)
            if response.status_code == 200:
                return response.json()
            print(f"  HTTP {response.status_code} for {url}", flush=True)
        except (httpx.TransportError, ValueError) as error:
            print(f"  fetch error for {url}: {error}", flush=True)
        if attempt < attempts - 1:
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"gave up on {url}")


def main():
    store = store_for(PREFIX)
    with httpx.Client(timeout=90, follow_redirects=True,
                      headers={"User-Agent": "SkyLab-Archive/1.0 (+https://loripori.github.io/SkyLab)"}) as client:
        payload = fetch_json(client, OBS_URL)
        stations = fetch_json(client, STATIONS_URL)
    summary = archive(store, payload, stations_payload=stations)
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
