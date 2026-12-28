"""Download GHCNh observations and Open-Meteo GFS forecasts into data/raw."""
import csv
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).parent
RAW = ROOT / "data" / "raw"
GHCNH = ("https://www.ncei.noaa.gov/oa/global-historical-climatology-network/"
         "hourly/access/by-year/{year}/parquet/GHCNh_{id}_{year}.parquet")
OPEN_METEO = "https://previous-runs-api.open-meteo.com/v1/forecast"
MODEL = "gfs_global"
VARIABLES = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m",
             "cloud_cover", "pressure_msl"]
LAG_DAYS = 3


def load_stations():
    with open(ROOT / "stations.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def years_for(station):
    # Test-only stations are never used before 2026.
    return [2024, 2025, 2026] if station["role"] == "train" else [2026]


def get(client, url, params=None, attempts=5):
    for attempt in range(attempts):
        try:
            response = client.get(url, params=params)
            if response.status_code != 429 and response.status_code < 500:
                response.raise_for_status()
                return response
        except httpx.TransportError as error:
            print(f"  network error: {error}")
        if attempt < attempts - 1:
            time.sleep(5 * 2 ** attempt)
    raise RuntimeError(f"gave up on {url}")


def save(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(path.suffix + ".part")
    partial.write_bytes(content)
    partial.replace(path)


def fetch_station(client, station, end, refresh):
    sid = station["ghcn_id"]
    for year in years_for(station):
        path = RAW / "ghcnh" / f"{sid}_{year}.parquet"
        if refresh or not path.exists():
            save(path, get(client, GHCNH.format(id=sid, year=year)).content)

    path = RAW / "openmeteo" / f"{sid}.json"
    if refresh or not path.exists():
        hourly = [f"{v}_previous_day{lead}" for v in VARIABLES for lead in (1, 2)]
        params = {
            "latitude": station["lat"], "longitude": station["lon"],
            "elevation": station["elevation"], "hourly": ",".join(hourly),
            "start_date": f"{years_for(station)[0]}-01-01",
            "end_date": end.isoformat(), "models": MODEL, "timezone": "UTC",
        }
        save(path, get(client, OPEN_METEO, params).content)
        time.sleep(1)


def main():
    refresh = "--refresh" in sys.argv
    end = min(date.today() - timedelta(days=LAG_DAYS), date(2026, 12, 31))
    failed = []
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for station in load_stations():
            print(station["name"])
            try:
                fetch_station(client, station, end, refresh)
            except (httpx.HTTPError, RuntimeError) as error:
                print(f"  FAILED: {error}")
                failed.append(station["name"])
    if failed:
        sys.exit(f"Incomplete: {', '.join(failed)}")


if __name__ == "__main__":
    main()

# "Give me the ocular proof."
# — William Shakespeare, Othello, Act III, Scene 3
