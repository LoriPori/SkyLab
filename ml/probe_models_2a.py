"""WP2 probe: what the Open-Meteo previous-runs archive actually holds.

Two questions, answered separately:

  coverage   is a model defined at a location?  (2-day request per region)
  variables  which candidate variables have a previous_day series back to 2024,
             and how many hours are missing after the archive start?
             (one full-window request per model, at the mainland station)

Availability is a property of the model, not of the station, so the full probe
runs once per model on the mainland station; the two island regions only get
the cheap coverage check.  This keeps a fresh probe at ~1,700 of the 5,000
hourly quota units (one full-window request costs ~400).  Use --derive-only to
recompute the feature block from the saved measurements without any request.

The result defines the feature set: a variable without a previous-day series
in every core model and region is not a feature (plan invariant 4, D3).

Output: ml/artifacts_2a/availability.json
"""
from __future__ import annotations

import csv
import json
import sys
import time
from datetime import datetime, timedelta, timezone

import httpx

from fetch_2a import MAX_GAP_RATE, MODELS_BY_REGION, ROOT, archive_end

ARTIFACTS = ROOT / "artifacts_2a"
URL = "https://previous-runs-api.open-meteo.com/v1/forecast"
START = "2024-01-01"
LEADS = (1, 2)

# Candidate surface variables from the 2a charter (section 5) and plan (WP2).
CANDIDATES = [
    "temperature_2m", "relative_humidity_2m", "wind_speed_10m",
    "wind_direction_10m", "cloud_cover", "cloud_cover_low", "cloud_cover_mid",
    "cloud_cover_high", "pressure_msl", "shortwave_radiation", "dew_point_2m",
    "soil_moisture_0_to_1cm",
]
# Pressure-level variables are probed separately: they may have no previous-day
# variant at all, and one unsupported name fails the whole request.
PRESSURE_LEVEL = ["temperature_850hPa"]

MODEL_INFO = {
    "gfs_global": {"name": "GFS Global 0.25", "resolution_km": 25},
    "ecmwf_ifs025": {"name": "ECMWF IFS 0.25 open data", "resolution_km": 25},
    "icon_eu": {"name": "DWD ICON-EU", "resolution_km": 6.5},
    "icon_global": {"name": "DWD ICON Global", "resolution_km": 13},
}
# One station per region; all three are in stations_2a.csv.
REPRESENTATIVE = {"mainland": "POMU0068545", "azores": "POI0000LPLA",
                  "madeira": "POI0000LPMA"}
PROBE_REGION = "mainland"
# A usable feature must reach back to the first quarter of 2024 in every core
# model: the archive starts 2024-01-19 (GFS, ICON), 2024-02-04 (ECMWF) and
# 2024-03-06 (ECMWF shortwave).
LATEST_ARCHIVE_START = "2024-04-01"


def load_registry():
    with open(ROOT / "stations_2a.csv", encoding="utf-8") as f:
        return {row["ghcn_id"]: row for row in csv.DictReader(f)}


def request(client, params, attempts=6):
    """(status, payload); retries transport errors and 429/5xx, not 4xx."""
    for attempt in range(attempts):
        try:
            response = client.get(URL, params=params)
            if response.status_code == 200:
                return 200, response.json()
            if response.status_code != 429 and response.status_code < 500:
                try:
                    return response.status_code, response.json()
                except ValueError:
                    return response.status_code, response.text
            print(f"  retry {attempt + 1}: HTTP {response.status_code} "
                  f"{response.text[:120]}")
        except httpx.TransportError as error:
            print(f"  retry {attempt + 1}: {type(error).__name__}: {error}")
        if attempt < attempts - 1:
            time.sleep(5 * 2 ** attempt)
    raise RuntimeError("probe request failed")


def summarise(times, values):
    """Coverage of one series: counts, first/last non-null, holes after start."""
    n = len(values)
    index = [i for i, value in enumerate(values) if value is not None]
    if not index:
        return {"n": n, "nonnull": 0, "null_rate": 1.0, "first": None,
                "last": None, "gaps": n, "null_rate_after_start": 1.0}
    first, last = index[0], index[-1]
    gaps = n - len(index) - first  # nulls from the first non-null to the end
    return {"n": n, "nonnull": len(index),
            "null_rate": round(1 - len(index) / n, 4),
            "first": times[first], "last": times[last], "gaps": gaps,
            "null_rate_after_start": round(gaps / (n - first), 4)}


def base_params(station, model, start, end):
    params = {"latitude": station["lat"], "longitude": station["lon"],
              "start_date": start, "end_date": end, "models": model,
              "timezone": "UTC"}
    if station.get("elevation"):
        params["elevation"] = station["elevation"]
    return params


def probe_region(client, station, model, variables, start, end):
    """Full-window probe of every surface candidate for one model."""
    hourly = [f"{v}_previous_day{lead}" for v in variables for lead in LEADS]
    status, payload = request(client, {**base_params(station, model, start, end),
                                       "hourly": ",".join(hourly)})
    if status != 200:
        reason = payload.get("reason") if isinstance(payload, dict) else str(payload)
        return {"covered": False, "status": status, "reason": reason}
    times = payload["hourly"]["time"]
    out = {}
    for variable in variables:
        out[variable] = {
            f"previous_day{lead}": summarise(
                times, payload["hourly"].get(f"{variable}_previous_day{lead}", [None] * len(times)))
            for lead in LEADS
        }
    starts = [out["temperature_2m"][f"previous_day{lead}"]["first"] for lead in LEADS
              if out["temperature_2m"][f"previous_day{lead}"]["first"]]
    return {"covered": True, "status": 200, "hours": len(times),
            "archive_start": min(starts) if starts else None, "variables": out}


def probe_coverage(client, station, model, end):
    """Is the model defined at this location? Two-day request, ~1 quota unit."""
    start = (end - timedelta(days=1)).isoformat()
    status, payload = request(client, {**base_params(station, model, start, end.isoformat()),
                                       "hourly": "temperature_2m_previous_day1"})
    if status != 200:
        reason = payload.get("reason") if isinstance(payload, dict) else str(payload)
        return {"covered": False, "status": status, "reason": reason}
    values = payload["hourly"]["temperature_2m_previous_day1"]
    covered = any(value is not None for value in values)
    return {"covered": covered, "status": 200,
            "reason": None if covered else "no non-null value in a 2-day window"}


def probe_pressure(client, station, model, variable, start, end):
    """Pressure-level names: does a previous_day variant exist at all?"""
    out = {"variable": variable, "station": station["ghcn_id"]}
    for suffix in ("previous_day1", "previous_day2"):
        status, payload = request(client, {**base_params(station, model, start, end),
                                           "hourly": f"{variable}_{suffix}"})
        if status == 200:
            values = payload["hourly"][f"{variable}_{suffix}"]
            out[suffix] = {"supported": any(v is not None for v in values),
                           "status": 200}
        else:
            reason = payload.get("reason") if isinstance(payload, dict) else str(payload)
            out[suffix] = {"supported": False, "status": status, "reason": reason}
    status, payload = request(client, {**base_params(station, model, start, end),
                                       "hourly": variable})
    out["day0_supported"] = (status == 200
                             and any(v is not None for v in payload["hourly"][variable]))
    return out


def derive_features(models, pressure):
    """Which candidates survive in every core model, every region, both leads.

    Usable when, in every core model and region and for both leads, the series
    has values and loses at most MAX_GAP_RATE of the hours after its archive
    start. Absent (nonnull == 0) is a different failure from gappy.
    """
    features = {}
    for variable in CANDIDATES + PRESSURE_LEVEL:
        if variable in PRESSURE_LEVEL:
            features[variable] = {
                "usable": False, "archive_start": None, "models": {},
                "max_null_rate_after_start": None,
                "reason": "no previous_day variant in the previous-runs archive"}
            continue
        absent, gappy, starts, rates = [], [], [], {}
        for region, core in MODELS_BY_REGION.items():
            for model in core:
                entry = models[model]
                if not entry["coverage"].get(region, {}).get("covered"):
                    absent.append(f"{model}/{region} (model not defined)")
                    continue
                stats = entry["variables"].get(variable)
                if stats is None:
                    absent.append(f"{model}/{region}")
                    continue
                worst = max(stats[f"previous_day{lead}"]["null_rate_after_start"]
                            for lead in LEADS)
                rates[model] = max(rates.get(model, 0.0), worst)
                if all(stats[f"previous_day{lead}"]["nonnull"] == 0 for lead in LEADS):
                    absent.append(f"{model}/{region}")
                elif worst > MAX_GAP_RATE:
                    gappy.append(f"{model}/{region}")
                firsts = [stats[f"previous_day{lead}"]["first"] for lead in LEADS
                          if stats[f"previous_day{lead}"]["first"]]
                if firsts:
                    starts.append(min(firsts))
        archive_start = max(starts) if starts else None
        reason = None
        if absent:
            models_absent = sorted({item.split("/")[0].split(" ")[0] for item in absent})
            reason = ("absent from the previous-runs archive in "
                      + ", ".join(models_absent))
        elif gappy:
            reason = (f"loses more than {MAX_GAP_RATE:.0%} of hours in "
                      + ", ".join(sorted(gappy)))
        elif archive_start is None or archive_start > LATEST_ARCHIVE_START:
            reason = f"archive starts {archive_start} (later than {LATEST_ARCHIVE_START})"
        features[variable] = {
            "usable": reason is None, "archive_start": archive_start,
            "models": {m: {"null_rate_after_start": r} for m, r in sorted(rates.items())},
            "max_null_rate_after_start": max(rates.values()) if rates else None,
            "reason": reason,
        }
    return features


def notes(payload):
    """Plain-language reading of the measurements, for the report."""
    out = []
    for model, entry in payload["models"].items():
        for region, result in entry["coverage"].items():
            if not result["covered"]:
                out.append(f"{model} has no data for {region}: HTTP {result['status']} "
                           f"({result['reason']})")
    for model, entry in payload["models"].items():
        if entry.get("archive_start"):
            out.append(f"{model} archive starts {entry['archive_start']} "
                       f"inside the 2024-01-01 window")
        else:
            out.append(f"{model} could not be probed on the mainland station")
    for model, entry in payload["pressure_level"].items():
        if not entry["previous_day1"]["supported"]:
            out.append(f"{model}: {entry['variable']} has no previous_day variant "
                       f"(HTTP {entry['previous_day1']['status']}); day 0 exists")
    absent = sorted(v for v, f in payload["features"].items()
                    if not f["usable"] and f["reason"] and "absent" in f["reason"])
    if absent:
        out.append("day-0 only in every model (all-null with a previous_day suffix): "
                   + ", ".join(absent))
    gaps = {v: f["max_null_rate_after_start"] for v, f in payload["features"].items()
            if f["usable"] and (f["max_null_rate_after_start"] or 0) > 0}
    if gaps:
        out.append("usable but with archive gaps: "
                   + ", ".join(f"{v} {r:.2%}" for v, r in sorted(gaps.items())))
    return out


def finish(payload, path):
    """Derive the feature block and write the artifact."""
    payload["features"] = derive_features(payload["models"], payload["pressure_level"])
    payload["notes"] = notes(payload)
    usable = [v for v, f in payload["features"].items() if f["usable"]]
    payload["summary"] = {
        "usable_features": usable,
        "excluded": {v: f["reason"] for v, f in payload["features"].items()
                     if not f["usable"]},
    }
    path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print("\nusable features:", ", ".join(usable))
    for variable, reason in payload["summary"]["excluded"].items():
        print(f"  excluded {variable}: {reason}")
    return payload


def main():
    ARTIFACTS.mkdir(exist_ok=True)
    path = ARTIFACTS / "availability.json"
    if "--derive-only" in sys.argv:
        # Re-derive the feature block from the saved measurements.
        finish(json.loads(path.read_text(encoding="utf-8")), path)
        return
    registry = load_registry()
    end = archive_end()
    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": URL,
        "window": {"start": START, "end": end.isoformat()},
        "stations": REPRESENTATIVE,
        "candidates": CANDIDATES + PRESSURE_LEVEL,
        "models": {},
        "pressure_level": {},
    }
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        for model, info in MODEL_INFO.items():
            print(model)
            mainland = registry[REPRESENTATIVE[PROBE_REGION]]
            result = probe_region(client, mainland, model, CANDIDATES, START, end)
            if not result["covered"]:
                print(f"  mainland NOT covered: {result['status']} {result['reason']}")
            else:
                print(f"  mainland probed, {result['hours']} h, "
                      f"start {result['archive_start']}")
            time.sleep(0.5)
            coverage = {}
            for region, station_id in REPRESENTATIVE.items():
                if region == PROBE_REGION:
                    coverage[region] = {"covered": result["covered"],
                                        "status": result["status"],
                                        "reason": result.get("reason")}
                else:
                    coverage[region] = probe_coverage(
                        client, registry[station_id], model, end)
                    time.sleep(0.5)
                state = "covered" if coverage[region]["covered"] else (
                    f"NOT covered: {coverage[region]['status']} "
                    f"{coverage[region]['reason']}")
                print(f"    {region:<9} {state}")
            payload["models"][model] = {
                **info, "probe_region": PROBE_REGION, "coverage": coverage,
                "archive_start": result.get("archive_start"),
                "hours": result.get("hours"),
                "variables": result.get("variables", {}),
            }

        print("pressure level")
        for model in MODEL_INFO:
            station = registry[REPRESENTATIVE[PROBE_REGION]]
            payload["pressure_level"][model] = probe_pressure(
                client, station, model, PRESSURE_LEVEL[0],
                (end - timedelta(days=2)).isoformat(), end.isoformat())
            p = payload["pressure_level"][model]
            print(f"  {model:<14} previous_day1 supported: "
                  f"{p['previous_day1']['supported']}, day 0: {p['day0_supported']}")
            time.sleep(0.5)

    finish(payload, path)


if __name__ == "__main__":
    main()
