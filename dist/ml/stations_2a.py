"""Build the Phase 2a station registry (WP1).

Reads the GHCNh station list, keeps ISO_CODE = PT, drops foreign mislabels and
known duplicate sites, downloads 2024-2026 hourly files for the candidates,
measures coverage (valid hours per day) and writes:

  ml/stations_2a.csv                 registry: 19 live + kept new stations
  ml/artifacts_2a/stations_2a.json   coverage table, every exclusion with reason

Rule (docs/model/forecast-phase2a-plan.md, WP1): a new station is kept when it has
>= 18 valid hours/day on average in 2024, 2025 and 2026, with the same
temperature range rule as dataset.load_observations (-30..50 C). The 12 live
test-only stations are kept whatever their coverage: they are already in the
product.
"""
from __future__ import annotations

import csv
import json
import math
import re
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

import httpx

from coast import distance_km, load_coastline
from dataset import connect

ROOT = Path(__file__).parent
RAW = ROOT / "data" / "raw" / "ghcnh"
ARTIFACTS = ROOT / "artifacts_2a"

STATION_LIST_URL = ("https://www.ncei.noaa.gov/oa/global-historical-climatology-"
                    "network/hourly/doc/ghcnh-station-list.csv")
GHCNH = ("https://www.ncei.noaa.gov/oa/global-historical-climatology-network/"
         "hourly/access/by-year/{year}/parquet/GHCNh_{id}_{year}.parquet")

YEARS = (2024, 2025, 2026)
MIN_HPD = 18.0
LIVE_END = date(2026, 12, 21)
DAYS = {2024: 366, 2025: 365}
# Portugal including the archipelagos (lat, lon bounds).
BOX = (29.0, -32.5, 42.5, -5.0)

# Not Portugal, mislabelled PT in the station list.
FOREIGN = {
    "POU00001719": "Spain (A Caiza, Tui)",
    "POU0004541X": "Spain (El Granado)",
    "POU0001730E": "Spain (O Rosal)",
    "POA00952970": "Australia (Hook Reef)",
}

# Same site under a second id; the kept id is in the live set or the first of
# its family in the station list.
DUPLICATES = {
    "POMU0068562": "duplicate of live Beja (POI0000LPBJ)",
    "POMU0068571": "duplicate of live Portalegre (POM00008571)",
    "POMU0068538": "duplicate of live Sagres (POM00008533)",
    "POU74-00032": "duplicate of live Viseu (POM00008560)",
    "POM00008579": "same site as Lisboa (Portela) POU00008536",
    "POM00008531": "duplicate of Cabo Carvoeiro POM00008530",
    "POU00008530": "duplicate of Cabo Carvoeiro POM00008530",
    "POU00000004": "duplicate of Angra POM00008511",
    "POM00008506": "duplicate of Horta POI0000LPHR",
    "POU00010398": "duplicate of Horta POI0000LPHR",
    "POM00008513": "duplicate of Ponta Delgada POI0000LPPD",
    "POU74-00021": "duplicate of Ponta Delgada POI0000LPPD",
    "POM00008508": "duplicate of Lajes POI0000LPLA",
    "POM00008521": "duplicate of Funchal POU00008521",
    "POU55-00172": "duplicate of Funchal POU00008521",
    "POU74-00010": "duplicate of Funchal POU00008521",
    "POU00000011": "duplicate of Funchal POU00008521",
}

ACCENTS = {"Evora": "Évora", "Braganca": "Bragança", "Sao Jorge": "São Jorge"}

# GHCNh candidate recovered from another source (D12, cleared 2026-12-25):
# Lisboa Portela has no GHCNh parquet (POU00008536 is 404), so its hourly
# METARs come from the IEM ASOS archive as station IEMLPPT.  Registry rows for
# these sites are added in main() after the GHCNh loop, and the GHCNh exclusion
# reason notes the recovery.
IEM_STATIONS = [
    {
        "ghcn_id": "IEMLPPT", "icao": "LPPT", "name": "Lisboa Portela",
        "lat": 38.781, "lon": -9.136, "elevation": 123.0, "coast_km": 2.8,
        "ipma_id": "", "role": "train", "set": "pt_new", "region": "mainland",
        "source": "iem", "note": "iem_asos; 1 C resolution",
    },
]
RECOVERED = {"POU00008536": "IEMLPPT"}

FIELDS = ["ghcn_id", "icao", "name", "lat", "lon", "elevation", "coast_km",
          "ipma_id", "role", "note", "h2024", "h2025", "h2026",
          "set", "region", "source", "hpd2024", "hpd2025", "hpd2026",
          "grid_elev", "elev_diff", "relief_5km"]


def get(client, url, params=None, attempts=5):
    for attempt in range(attempts):
        try:
            response = client.get(url, params=params)
            if response.status_code == 404:
                return None
            if response.status_code != 429 and response.status_code < 500:
                response.raise_for_status()
                return response
        except httpx.TransportError as error:
            print(f"  network error: {error}")
        if attempt < attempts - 1:
            time.sleep(3 * 2 ** attempt)
    raise RuntimeError(f"gave up on {url}")


def clean_name(raw):
    name = raw.strip().title()
    name = re.sub(r"\s+Portugal\s*\(([^)]*)\)", r" (\1)", name)
    name = re.sub(r"\s+Portugal$", "", name)
    for plain, accented in ACCENTS.items():
        name = name.replace(plain, accented)
    return name


def classify(lat, lon):
    """(set, region) for a station that is not one of the 19 live ones."""
    if lon < -24.0:
        return "island", "azores"
    if lon < -13.0:
        return "island", "madeira"
    return "pt_new", "mainland"


def coverage(path, end=None):
    """Valid hours and newest timestamp in a GHCNh parquet, or (0, None).

    `end` (a date) caps the rows considered, exclusive at 00:00 UTC; used to
    keep 2026 coverage inside the live cutoff even if the file runs further.
    """
    if not path.exists():
        return 0, None
    where = "TRY_CAST(temperature AS DOUBLE) BETWEEN -30 AND 50"
    params = [str(path)]
    if end is not None:
        where += ' AND TRY_CAST("DATE" AS TIMESTAMP) < ?'
        params.append(datetime(end.year, end.month, end.day))
    query = f"""
        SELECT count(DISTINCT date_trunc('hour', TRY_CAST("DATE" AS TIMESTAMP))),
               max(TRY_CAST("DATE" AS TIMESTAMP))
        FROM read_parquet(?)
        WHERE {where}
    """
    hours, newest = connect().execute(query, params).fetchone()
    return int(hours or 0), newest


def expected_days(year, newest):
    if year == 2026:
        if newest is None:
            return 0
        end = min(newest.date(), LIVE_END)
        return max(0, (end - date(2026, 1, 1)).days + 1)
    return DAYS[year]


def hpd(hours, days):
    return round(hours / days, 2) if days else 0.0


def island_segments():
    """Coastline segments covering the mainland and both archipelagos."""
    geometry = load_coastline()
    lon0, lat0, lon1, lat1 = -32.5, 29.0, -5.0, 43.5
    out = []
    for feature in geometry["features"]:
        geom = feature["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
        for line in lines:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                if (max(ax, bx) < lon0 - 1 or min(ax, bx) > lon1 + 1
                        or max(ay, by) < lat0 - 1 or min(ay, by) > lat1 + 1):
                    continue
                out.append((ax, ay, bx, by))
    return out


def main():
    ARTIFACTS.mkdir(exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)
    segs = island_segments()

    with httpx.Client(timeout=120, follow_redirects=True) as client:
        response = get(client, STATION_LIST_URL)
        response.raise_for_status()
        rows = list(csv.DictReader(response.text.splitlines()))

    pt = [r for r in rows if r["ISO_CODE"].strip().upper() == "PT"]
    live = list(csv.DictReader(open(ROOT / "stations.csv", encoding="utf-8")))
    live_ids = {r["ghcn_id"] for r in live}

    kept_new, excluded, table = [], [], {}

    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for r in sorted(pt, key=lambda r: r["NAME"]):
            sid = r["GHCN_ID"]
            name = clean_name(r["NAME"])
            lat, lon = float(r["LATITUDE"]), float(r["LONGITUDE"])
            if sid in FOREIGN:
                excluded.append({"ghcn_id": sid, "name": name, "reason": FOREIGN[sid]})
                continue
            if not (BOX[0] <= lat <= BOX[2] and BOX[1] <= lon <= BOX[3]):
                excluded.append({"ghcn_id": sid, "name": name, "reason": "outside Portugal bounds"})
                continue
            if sid in live_ids or sid in DUPLICATES:
                if sid in DUPLICATES:
                    excluded.append({"ghcn_id": sid, "name": name, "reason": DUPLICATES[sid]})
                continue
            stats = {}
            for year in YEARS:
                path = RAW / f"{sid}_{year}.parquet"
                if not path.exists():
                    response = get(client, GHCNH.format(id=sid, year=year))
                    if response is not None:
                        path.write_bytes(response.content)
                hours, newest = coverage(path)
                days = expected_days(year, newest)
                stats[year] = {"hours": hours, "days": days, "hpd": hpd(hours, days)}
            table[sid] = {"name": name, **stats}
            ok = all(stats[y]["hpd"] >= MIN_HPD for y in YEARS)
            if ok:
                kept_new.append((r, stats))
            else:
                worst = min(YEARS, key=lambda y: stats[y]["hpd"])
                reason = f"coverage {stats[worst]['hpd']} h/day in {worst} (< {MIN_HPD})"
                if sid in RECOVERED:
                    reason += f"; recovered via IEM ASOS as {RECOVERED[sid]}"
                excluded.append({
                    "ghcn_id": sid, "name": name, "reason": reason,
                    "stats": stats})
            print(f"{'keep' if ok else 'drop'} {sid:<14} {name[:28]:<28} "
                  + " ".join(f"{y}:{stats[y]['hpd']:5.1f}" for y in YEARS))

    iem_stats = {}
    if IEM_STATIONS:
        import iem_asos
        with httpx.Client(timeout=180, follow_redirects=True) as client:
            iem_asos.ensure(client)
        for station in IEM_STATIONS:
            sid = station["ghcn_id"]
            stats = {}
            for year in YEARS:
                path = iem_asos.raw_path(year)
                cap = date(2026, 12, 22) if year == 2026 else None
                hours, newest = coverage(path, end=cap)
                days = expected_days(year, newest)
                stats[year] = {"hours": hours, "days": days, "hpd": hpd(hours, days)}
            iem_stats[sid] = stats
            print(f"keep {sid:<14} {station['name'][:28]:<28} "
                  + " ".join(f"{y}:{stats[y]['hpd']:5.1f}" for y in YEARS))

    out = []
    for row in live:
        out.append({
            "ghcn_id": row["ghcn_id"], "icao": row["icao"], "name": row["name"],
            "lat": row["lat"], "lon": row["lon"], "elevation": row["elevation"],
            "coast_km": row["coast_km"], "ipma_id": row.get("ipma_id", ""),
            "role": row["role"], "note": row.get("note", ""),
            "h2024": row.get("h2024", ""), "h2025": row.get("h2025", ""),
            "h2026": row.get("h2026", ""),
            "set": "pt_live", "region": "mainland", "source": "ghcnh",
            "hpd2024": hpd(int(row["h2024"]), 366) if row.get("h2024") else "",
            "hpd2025": hpd(int(row["h2025"]), 365) if row.get("h2025") else "",
            "hpd2026": hpd(int(row["h2026"]), 355) if row.get("h2026") else "",
            "grid_elev": "", "elev_diff": "", "relief_5km": "",
        })
    for r, stats in kept_new:
        sid = r["GHCN_ID"]
        lat, lon = float(r["LATITUDE"]), float(r["LONGITUDE"])
        station_set, region = classify(lat, lon)
        elevation = float(r["ELEVATION"])
        out.append({
            "ghcn_id": sid, "icao": r["ICAO"].strip(), "name": clean_name(r["NAME"]),
            "lat": f"{lat:.4f}", "lon": f"{lon:.4f}",
            "elevation": "" if elevation <= -999 else f"{elevation:.1f}",
            "coast_km": f"{distance_km(lat, lon, segs):.1f}",
            "ipma_id": "", "role": "train", "note": "",
            "h2024": stats[2024]["hours"], "h2025": stats[2025]["hours"],
            "h2026": stats[2026]["hours"],
            "set": station_set, "region": region, "source": "ghcnh",
            "hpd2024": stats[2024]["hpd"], "hpd2025": stats[2025]["hpd"],
            "hpd2026": stats[2026]["hpd"],
            "grid_elev": "", "elev_diff": "", "relief_5km": "",
        })
    for station in IEM_STATIONS:
        sid = station["ghcn_id"]
        stats = iem_stats[sid]
        out.append({
            "ghcn_id": sid, "icao": station["icao"], "name": station["name"],
            "lat": f"{station['lat']:.4f}", "lon": f"{station['lon']:.4f}",
            "elevation": f"{station['elevation']:.1f}",
            "coast_km": f"{station['coast_km']:.1f}",
            "ipma_id": station["ipma_id"], "role": station["role"],
            "note": station["note"],
            "h2024": stats[2024]["hours"], "h2025": stats[2025]["hours"],
            "h2026": stats[2026]["hours"],
            "set": station["set"], "region": station["region"],
            "source": station["source"],
            "hpd2024": stats[2024]["hpd"], "hpd2025": stats[2025]["hpd"],
            "hpd2026": stats[2026]["hpd"],
            "grid_elev": "", "elev_diff": "", "relief_5km": "",
        })

    out.sort(key=lambda r: ({"pt_live": 0, "pt_new": 1, "island": 2}[r["set"]], r["name"]))
    with open(ROOT / "stations_2a.csv", "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(out)

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "station_list_url": STATION_LIST_URL,
        "rule": f">= {MIN_HPD} valid hours/day in 2024, 2025 and 2026; temp -30..50 C",
        "kept": [r["ghcn_id"] for r in out],
        "excluded": excluded,
        "coverage": table,
        "iem": {s["ghcn_id"]: iem_stats[s["ghcn_id"]] for s in IEM_STATIONS},
    }
    (ARTIFACTS / "stations_2a.json").write_text(
        json.dumps(payload, indent=1, default=str), encoding="utf-8")

    new = [r for r in out if r["set"] != "pt_live"]
    print(f"\n{len(out)} stations: {len(out) - len(new)} live + {len(new)} new "
          f"({sum(1 for r in new if r['set'] == 'pt_new')} mainland, "
          f"{sum(1 for r in new if r['set'] == 'island')} island)")
    print(f"{len(excluded)} excluded")


if __name__ == "__main__":
    main()
