"""Download the Phase 2a inputs: GHCNh parquet (if missing) and the Open-Meteo
previous-runs archive for the models named in the 2a plan.

  ml/data/raw_2a/openmeteo/<ghcn_id>_<model>.json   one file per station x model
  ml/data/raw/ghcnh/<ghcn_id>_<year>.parquet        reused from Phase 1 / WP1

Which variables: artifacts_2a/availability.json (probe_models_2a.py) is the
whitelist. GFS carries every confirmed field; ECMWF and ICON carry 2 m
temperature only, as the charter's feature table specifies (section 5:
"multi-model = ECMWF IFS 2 m temp, ICON-EU 2 m temp, differences, model-mean").

Station -> model mapping:
  mainland, madeira : gfs_global, ecmwf_ifs025, icon_eu      (6.5 km European)
  azores            : gfs_global, ecmwf_ifs025, icon_global  (icon_eu has no data)

Quota: the previous-runs API allows 5,000 units per hour and one 3-year GFS
request costs ~400, so the full fetch needs more than one hour's quota.  A
request that hits the hourly limit raises QuotaExhausted; without flags
main() reports how many files remain and exits 2, with --wait it sleeps until
the window resets and continues.  Files already on disk are skipped, so
re-running continues where it stopped.  Training-role stations come first,
so an interrupted run leaves the training set complete.
"""
from __future__ import annotations

import csv
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

from fetch import GHCNH, LAG_DAYS, get, save

ROOT = Path(__file__).parent
RAW_2A = ROOT / "data" / "raw_2a" / "openmeteo"
GHCNH_DIR = ROOT / "data" / "raw" / "ghcnh"
ARTIFACTS = ROOT / "artifacts_2a"
REGISTRY = ROOT / "stations_2a.csv"
OPEN_METEO = "https://previous-runs-api.open-meteo.com/v1/forecast"
LEADS = (1, 2)
ARCHIVE_END = date(2026, 12, 31)
PRIMARY_MODEL = "gfs_global"
CORE_VARIABLE = "temperature_2m"
# A variable may lose a few hours to archive hiccups; the measured gaps are
# 0.3-0.5 % (77-131 h out of 25k) and trees take NaN natively. Anything above
# this share is treated as not archived.
MAX_GAP_RATE = 0.01

MODELS_BY_REGION = {
    "mainland": ("gfs_global", "ecmwf_ifs025", "icon_eu"),
    "madeira": ("gfs_global", "ecmwf_ifs025", "icon_eu"),
    "azores": ("gfs_global", "ecmwf_ifs025", "icon_global"),
}

QUOTA = {"remaining": None, "reset": None}


class QuotaExhausted(RuntimeError):
    def __init__(self, retry_after):
        super().__init__(f"hourly quota exhausted, retry after {retry_after} s")
        self.retry_after = retry_after


def archive_end(today=None):
    """Last day with a settled archive: three days behind today, capped."""
    return min((today or date.today()) - timedelta(days=LAG_DAYS), ARCHIVE_END)


def load_registry(path=REGISTRY):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def years_for(station):
    """Train-role stations get 2024-2026; test-role stations only 2026."""
    return ["2024", "2025", "2026"] if station["role"] == "train" else ["2026"]


def models_for(region):
    try:
        return MODELS_BY_REGION[region]
    except KeyError:
        raise ValueError(f"unknown region: {region!r}") from None


def variables_for(availability, model, region):
    """Confirmed variables for this model and region, scoped per the charter."""
    entry = availability["models"][model]
    if not entry["coverage"].get(region, {}).get("covered"):
        return []
    confirmed = [
        variable for variable, leads in entry["variables"].items()
        if all(leads[f"previous_day{lead}"]["nonnull"] > 0
               and leads[f"previous_day{lead}"]["null_rate_after_start"] <= MAX_GAP_RATE
               for lead in LEADS)
    ]
    if model != PRIMARY_MODEL:
        confirmed = [v for v in confirmed if v == CORE_VARIABLE]
    return sorted(confirmed)


def request_params(station, model, variables, start, end):
    hourly = [f"{v}_previous_day{lead}" for v in variables for lead in LEADS]
    params = {
        "latitude": station["lat"], "longitude": station["lon"],
        "hourly": ",".join(hourly), "start_date": start, "end_date": end,
        "models": model, "timezone": "UTC",
    }
    if station.get("elevation"):
        params["elevation"] = station["elevation"]
    return params


def target_path(station_id, model, directory=RAW_2A):
    return Path(directory) / f"{station_id}_{model}.json"


def download(client, params, attempts=5, minutely_waits=8):
    """One previous-runs request.

    Hourly 429 raises QuotaExhausted (handled by main's --wait loop). Minutely
    429 pauses for retry-after and retries without consuming `attempts`.
    `x-ratelimit-remaining` is a sliding 1-hour window (measured 25 Dec: still 0
    at 20:00:56 after a nominal 20:00:02 reset), not a clock-hour counter.
    """
    attempt = 0
    min_waits = 0
    while True:
        try:
            response = client.get(OPEN_METEO, params=params)
        except httpx.TransportError as error:
            print(f"  transport error: {error}", flush=True)
            attempt += 1
            if attempt >= attempts:
                raise RuntimeError("download failed on transport errors") from error
            time.sleep(5 * 2 ** (attempt - 1))
            continue
        remaining = response.headers.get("x-ratelimit-remaining")
        if remaining is not None:
            QUOTA["remaining"] = int(float(remaining))
            QUOTA["reset"] = response.headers.get("x-ratelimit-reset")
        if response.status_code == 200:
            return response
        if response.status_code == 429 and "Hourly" in response.text:
            raise QuotaExhausted(int(float(response.headers.get("retry-after", "60"))))
        if response.status_code == 429 and "Minutely" in response.text:
            if min_waits >= minutely_waits:
                raise RuntimeError("minutely limit persisted after waits")
            min_waits += 1
            wait_s = min(70.0, max(15.0, float(response.headers.get("retry-after", "25")) + 2))
            print(f"  minutely limit; pausing {wait_s:.0f} s", flush=True)
            time.sleep(wait_s)
            continue
        if response.status_code != 429 and response.status_code < 500:
            response.raise_for_status()
        attempt += 1
        print(f"  retry {attempt}: HTTP {response.status_code} {response.text[:100]}")
        if attempt >= attempts:
            raise RuntimeError("download failed")
        time.sleep(5 * 2 ** (attempt - 1))


def ensure_ghcnh(client, station, directory=GHCNH_DIR):
    """Download any missing GHCNh parquet for the station's years.

    Stations whose observations come from another source (source="iem", D12)
    have no GHCNh files; iem_asos.py fetches them instead.
    """
    if station.get("source", "ghcnh") != "ghcnh":
        return []
    written = []
    for year in years_for(station):
        path = Path(directory) / f"{station['ghcn_id']}_{year}.parquet"
        if not path.exists():
            save(path, get(client, GHCNH.format(id=station["ghcn_id"], year=year)).content)
            written.append(path.name)
    return written


def fetch_station(client, station, availability, end, refresh, directory=RAW_2A):
    """Fetch every model for one station; returns the file names written."""
    sid = station["ghcn_id"]
    ensure_ghcnh(client, station)
    written = []
    for model in models_for(station["region"]):
        variables = variables_for(availability, model, station["region"])
        if not variables:
            raise RuntimeError(f"{model}: no confirmed variables for {station['region']}")
        path = target_path(sid, model, directory)
        if refresh or not path.exists():
            params = request_params(station, model, variables,
                                    f"{years_for(station)[0]}-01-01", end.isoformat())
            save(path, download(client, params).content)
            written.append(path.name)
            # ~155 quota units per station of 3 files; 4 s spacing keeps us
            # around ~350-450 units/min, safely below the 600/min limit.
            time.sleep(4)
    return written


def pending(registry, directory=RAW_2A):
    """Files still missing, training stations first (the priority order)."""
    ordered = sorted(registry, key=lambda s: (s["role"] != "train", s["ghcn_id"]))
    return [(s["ghcn_id"], m) for s in ordered for m in models_for(s["region"])
            if not target_path(s["ghcn_id"], m, directory).exists()]


def main():
    refresh = "--refresh" in sys.argv
    wait = "--wait" in sys.argv
    end = archive_end()
    availability = json.loads((ARTIFACTS / "availability.json").read_text(encoding="utf-8"))
    registry = sorted(load_registry(),
                      key=lambda s: (s["role"] != "train", s["ghcn_id"]))
    failed, written = [], []
    print(f"archive end {end}, {len(pending(registry))} files to fetch", flush=True)
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        for station in registry:
            print(station["name"], flush=True)
            while True:
                try:
                    new = fetch_station(client, station, availability, end, refresh)
                    written += new
                    print("  " + (", ".join(new) if new else "up to date")
                          + f"   [quota left {QUOTA['remaining']}]", flush=True)
                    break
                except QuotaExhausted as error:
                    left = pending(registry)
                    if not wait:
                        print(f"\nHourly quota exhausted after {len(written)} files; "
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
    size = sum(p.stat().st_size for p in RAW_2A.glob("*.json")) / 1e6
    print(f"\n{len(registry)} stations, {len(written)} files written, "
          f"{size:.1f} MB in {RAW_2A.relative_to(ROOT.parent)}", flush=True)


if __name__ == "__main__":
    main()
