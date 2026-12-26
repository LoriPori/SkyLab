"""LPPT (Lisboa Portela) hourly observations from the IEM ASOS archive.

GHCNh has no usable hourly record for Lisboa Portela (POU00008536 is absent
from the GHCNh parquet archive and POM00008579 is a duplicate id), so the site
is recovered from the Iowa Environmental Mesonet ASOS archive, which serves
the NOAA/NWS routine hourly METARs (report_type=3).  Open decision D12
(cleared 2026-12-25): LPPT joins the registry as the 25th train-role station.

  ml/data/raw_2a/iem/IEMLPPT_<year>.parquet  one file per year
  ml/artifacts_2a/iem_lppt.json              coverage and provenance

Columns mirror the GHCNh names read by dataset.load_observations (DATE,
temperature) and add the remaining METAR fields:

  DATE                      UTC timestamp "YYYY-MM-DD HH:MM:SS"
  temperature               degrees C  (tmpf converted from whole-degree F)
  dew_point_temperature     degrees C  (dwpf)
  relative_humidity         percent    (Magnus formula from T and Td)
  wind_direction            degrees    (drct; variable wind -> NaN)
  wind_speed                m/s        (sknt * 0.514444)
  pressure                  hPa        (altimeter setting alti, inHg -> hPa)

Caveat carried into the model: METAR temperatures are reported in whole
degrees Celsius, so the LPPT target has 1 C resolution (uniform +-0.5 C
quantisation), unlike the 0.1 C GHCNh stations.

IEM asks clients to be gentle: requests are spaced 7 s apart (measured: a
second request within ~1 s returned HTTP 429 "slow down").
"""
from __future__ import annotations

import csv
import io
import json
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np
import pandas as pd

ROOT = Path(__file__).parent
RAW_DIR = ROOT / "data" / "raw_2a" / "iem"
ARTIFACTS = ROOT / "artifacts_2a"

ASOS_URL = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
STATION = "LPPT"          # IEM network id (ICAO)
STATION_ID = "IEMLPPT"    # registry id (stations_2a.csv ghcn_id)
FIELDS = "tmpf,dwpf,drct,sknt,alti,mslp"
START = date(2024, 1, 1)
LIVE_END = date(2026, 12, 21)   # dataset cutoff (same as dataset_2a.LIVE_END)
YEARS = (2024, 2025, 2026)
SLEEP_S = 7.0
COLUMNS = ["DATE", "temperature", "dew_point_temperature", "relative_humidity",
           "wind_direction", "wind_speed", "pressure"]

PROVENANCE = {
    "station": "LPPT — Lisboa Portela (IEM ASOS network PT__ASOS)",
    "source": "Iowa Environmental Mesonet ASOS archive (NOAA/NWS routine METARs, report_type=3)",
    "url": ASOS_URL,
    "licence": "NOAA/NWS METAR data, US Government public domain; cite NOAA/NWS and IEM",
    "conversions": {
        "temperature": "(tmpf - 32) * 5/9, rounded to 0.1 C",
        "dew_point_temperature": "(dwpf - 32) * 5/9, rounded to 0.1 C",
        "relative_humidity": "100 * exp(17.625*Td/(243.04+Td) - 17.625*T/(243.04+T)), clipped 0..100",
        "wind_speed": "sknt * 0.514444 (knots to m/s)",
        "pressure": "alti * 33.86389 (inHg to hPa); mslp is empty in the IEM feed",
    },
    "caveat": "METAR temperatures are whole degrees Celsius (1 C resolution)",
}


def request_params(start, end, station=STATION):
    """IEM asos.py parameters; `end` is inclusive (the API's day2 is exclusive)."""
    stop = end + timedelta(days=1)
    return {
        "station": station, "data": FIELDS,
        "year1": start.year, "month1": start.month, "day1": start.day,
        "year2": stop.year, "month2": stop.month, "day2": stop.day,
        "tz": "Etc/UTC", "format": "onlycomma", "latlon": "no",
        "missing": "M", "trace": "T", "direct": "no", "report_type": "3",
    }


def _num(value):
    if value is None:
        return np.nan
    text = str(value).strip()
    if text in ("", "M", "T", "VRB", "nan", "None"):
        return np.nan
    try:
        return float(text)
    except ValueError:
        return np.nan


def f_to_c(value):
    """Fahrenheit value (NaN allowed) to Celsius rounded to 0.1."""
    if value is None or not np.isfinite(value):
        return np.nan
    return round((float(value) - 32.0) * 5.0 / 9.0, 1)


def relative_humidity(temp_c, dew_c):
    """Magnus relative humidity (%) from temperature and dew point (C)."""
    if not (np.isfinite(temp_c) and np.isfinite(dew_c)):
        return np.nan
    a = 17.625 * dew_c / (243.04 + dew_c)
    b = 17.625 * temp_c / (243.04 + temp_c)
    return round(min(100.0, max(0.0, 100.0 * float(np.exp(a - b)))), 1)


def parse_asos(text):
    """IEM onlycomma CSV to the normalised frame (UTC hourly rows)."""
    rows = []
    for record in csv.DictReader(io.StringIO(text)):
        valid = (record.get("valid") or "").strip()
        if not valid or not valid[0].isdigit():
            continue
        ts = pd.to_datetime(valid, format="%Y-%m-%d %H:%M", errors="coerce")
        if pd.isna(ts):
            continue
        temp = f_to_c(_num(record.get("tmpf")))
        dew = f_to_c(_num(record.get("dwpf")))
        speed = _num(record.get("sknt"))
        alti = _num(record.get("alti"))
        rows.append({
            "DATE": ts.strftime("%Y-%m-%d %H:%M:%S"),
            "temperature": temp,
            "dew_point_temperature": dew,
            "relative_humidity": relative_humidity(temp, dew),
            "wind_direction": _num(record.get("drct")),
            "wind_speed": np.nan if not np.isfinite(speed) else round(speed * 0.514444, 1),
            "pressure": np.nan if not np.isfinite(alti) else round(alti * 33.86389, 1),
        })
    frame = pd.DataFrame(rows, columns=COLUMNS)
    if len(frame):
        frame = frame.drop_duplicates(subset="DATE", keep="last")
        frame = frame.sort_values("DATE").reset_index(drop=True)
    return frame


def fetch_range(client, start, end, station=STATION, attempts=5):
    """One IEM ASOS request (a year at a time keeps each call small)."""
    for attempt in range(attempts):
        try:
            response = client.get(ASOS_URL, params=request_params(start, end, station))
            if response.status_code == 200 and "Invalid" not in response.text[:80]:
                return response.text
            if response.status_code not in (429,) and response.status_code < 500:
                response.raise_for_status()
            print(f"  IEM HTTP {response.status_code}: {response.text[:80]}", flush=True)
        except httpx.TransportError as error:
            print(f"  IEM network error: {error}", flush=True)
        if attempt < attempts - 1:
            time.sleep(SLEEP_S * (attempt + 1))
    raise RuntimeError(f"IEM ASOS request failed for {station} {start}..{end}")


def split_years(frame):
    """{year: frame} on the UTC calendar year of DATE."""
    if frame.empty:
        return {}
    year = pd.to_datetime(frame["DATE"]).dt.year
    return {int(y): part.reset_index(drop=True) for y, part in frame.groupby(year)}


def raw_path(year, directory=RAW_DIR):
    """Parquet path for one year: <raw_dir>/<STATION_ID>_<year>.parquet."""
    return Path(directory) / f"{STATION_ID}_{year}.parquet"


def ensure(client, start=START, end=None, force=False, directory=RAW_DIR, sleep_s=SLEEP_S):
    """Download any missing (or all, with force=True) LPPT year files.

    Returns the coverage stats dict (see coverage_stats) and writes the parquet
    files atomically.  Requests are spaced `sleep_s` apart.
    """
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    end = end or date.today()
    written, stats = [], {}
    first = True
    for year in range(start.year, end.year + 1):
        path = raw_path(year, directory)
        if path.exists() and not force:
            frame = pd.read_parquet(path)
        else:
            lo = max(start, date(year, 1, 1))
            hi = min(end, date(year, 12, 31))
            if not first:
                time.sleep(sleep_s)
            first = False
            text = fetch_range(client, lo, hi)
            frame = parse_asos(text)
            year_frame = split_years(frame).get(year, frame.iloc[0:0])
            partial = path.with_suffix(".parquet.part")
            year_frame.to_parquet(partial, index=False)
            partial.replace(path)
            frame = year_frame
            written.append(path.name)
        stats[year] = coverage_stats(frame).get(year, {})
    return {"written": written, "coverage": stats}


def coverage_stats(frame):
    """Per-year rows and valid temperature hours, capped at LIVE_END for 2026."""
    out = {}
    if frame.empty:
        return out
    ts = pd.to_datetime(frame["DATE"])
    valid = frame["temperature"].between(-30, 50)
    for year in sorted(set(ts.dt.year)):
        mask = (ts.dt.year == year) & valid
        hours = int(ts[mask].dt.floor("h").nunique())
        if year == 2026:
            cutoff = pd.Timestamp(LIVE_END) + pd.Timedelta(days=1)
            hours = int(ts[mask & (ts < cutoff)].dt.floor("h").nunique())
            newest = ts[mask & (ts < cutoff)].max()
            days = max(0, (min(newest.date(), LIVE_END) - date(2026, 1, 1)).days + 1) if pd.notna(newest) else 0
        else:
            days = 366 if year == 2024 else 365
        out[int(year)] = {"rows": int((ts.dt.year == year).sum()), "hours": hours,
                          "days": days, "hpd": round(hours / days, 2) if days else 0.0}
    return out


def read_files(directory=RAW_DIR, years=YEARS):
    """Concatenate the year files that exist (empty frame if none)."""
    parts = []
    for year in years:
        path = raw_path(year, directory)
        if path.exists():
            parts.append(pd.read_parquet(path))
    if not parts:
        return pd.DataFrame(columns=COLUMNS)
    return pd.concat(parts, ignore_index=True)


def main():
    import sys
    refresh = "--refresh" in sys.argv
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        result = ensure(client, force=refresh)
    frame = read_files()
    stats = coverage_stats(frame)
    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        **PROVENANCE,
        "rows": len(frame),
        "first": str(frame["DATE"].iloc[0]) if len(frame) else None,
        "last": str(frame["DATE"].iloc[-1]) if len(frame) else None,
        "written": result["written"],
        "coverage": stats,
    }
    ARTIFACTS.mkdir(exist_ok=True)
    (ARTIFACTS / "iem_lppt.json").write_text(
        json.dumps(payload, indent=1, default=str), encoding="utf-8")
    print(json.dumps({k: payload[k] for k in ("rows", "first", "last", "written", "coverage")},
                     indent=1, default=str))


if __name__ == "__main__":
    main()
