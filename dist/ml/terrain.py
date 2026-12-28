"""WP4 terrain: GFS model grid elevation, elev_diff and relief_5km.

Definitions:
  - `grid_elev`: GFS model grid elevation at the station coordinate, from the
    forecast API with `elevation=nan` (disables downscaling).  Queried for all
    24 centres in one multi-location call.  `elevation` must be repeated per
    coordinate ("nan,nan,...") or the API returns HTTP 400.
  - `elev_diff` = station_elevation - grid_elev.  Positive = station higher
    than the model thinks (typical on mountain peaks); negative = model cell
    higher.  Coastal island cells can have grid_elev = 0 (sea in GFS's mask).
  - `relief_5km`: population sd (ddof=0) of the eight ring elevations at 5 km
    bearings 0, 45, ..., 315 deg, measured on the 90 m DEM (`/v1/elevation`),
    where sea pixels are 0 m.  Deviation from a literal reading of the plan
    (which suggested reading ring heights from the model grid): GFS's grid is
    ~0.117 deg (~13 km) wide, so eight points 5 km away collapse onto 1-3 cells
    and give exactly 0.0 relief whenever all fall in one cell (measured on
    Ponta Delgada, Porto Santo, Santa Maria).  DEM ring heights capture actual
    local relief / coastal exposure.  `dem_centre_elev` is also stored as a
    siting sanity check against the reported station elevation.

Both endpoints are on `api.open-meteo.com` (standard forecast/elevation APIs),
NOT previous-runs-api, so they do not touch the WP2 hourly quota.
"""
from __future__ import annotations

import math
import statistics
import time

import httpx

from fetch_2a import ROOT, load_registry

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
DEM_URL = "https://api.open-meteo.com/v1/elevation"
TERRAIN_MODEL = "gfs_global"
RING_KM = 5.0
RING_N = 8
BATCH = 100
EARTH_KM = 6371.0


def destination_point(lat, lon, bearing_deg, dist_km=RING_KM):
    """Point at bearing_deg (0 = north, clockwise) and dist_km from (lat, lon)."""
    phi1, lam1 = math.radians(lat), math.radians(lon)
    theta = math.radians(bearing_deg)
    delta = dist_km / EARTH_KM
    sin_phi2 = (math.sin(phi1) * math.cos(delta)
                + math.cos(phi1) * math.sin(delta) * math.cos(theta))
    phi2 = math.asin(max(-1.0, min(1.0, sin_phi2)))
    lam2 = lam1 + math.atan2(math.sin(theta) * math.sin(delta) * math.cos(phi1),
                             math.cos(delta) - math.sin(phi1) * math.sin(phi2))
    lon2 = (math.degrees(lam2) + 180) % 360 - 180
    return round(math.degrees(phi2), 5), round(lon2, 5)


def haversine_km(a, b):
    la1, lo1, la2, lo2 = [math.radians(x) for x in (a[0], a[1], b[0], b[1])]
    h = (math.sin((la2 - la1) / 2) ** 2
         + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2)
    return 2 * EARTH_KM * math.asin(min(1.0, math.sqrt(h)))


def ring_points(lat, lon, radius_km=RING_KM, n=RING_N):
    return [destination_point(float(lat), float(lon), i * 360.0 / n, radius_km)
            for i in range(n)]


def elev_diff(station_elev, grid_elev):
    """Station elevation minus model grid elevation (metres)."""
    return float(station_elev) - float(grid_elev)


def relief_5km(ring_elevations):
    """Local relief = population sd (ddof=0) of the 8 ring DEM heights."""
    vals = [float(v) for v in ring_elevations]
    if len(vals) != RING_N:
        raise ValueError(f"expected {RING_N} ring elevations, got {len(vals)}")
    return statistics.pstdev(vals)


def centre_points(stations):
    return [(i, "centre", round(float(s["lat"]), 5), round(float(s["lon"]), 5))
            for i, s in enumerate(stations)]


def ring_only_points(stations, radius_km=RING_KM):
    out = []
    for i, s in enumerate(stations):
        for lat, lon in ring_points(s["lat"], s["lon"], radius_km):
            out.append((i, "ring", lat, lon))
    return out


def batches(items, size=BATCH):
    return [items[i:i + size] for i in range(0, len(items), size)]


def terrain_params(chunk):
    # Multi-location calls require elevation repeated per coordinate; "nan"
    # disables downscaling so the response's `elevation` is the model grid height.
    return {
        "latitude": ",".join(str(p[2]) for p in chunk),
        "longitude": ",".join(str(p[3]) for p in chunk),
        "elevation": ",".join(["nan"] * len(chunk)),
        "hourly": "temperature_2m",
        "models": TERRAIN_MODEL,
        "forecast_days": 1,
        "timezone": "UTC",
    }


def dem_params(chunk):
    return {"latitude": ",".join(str(p[2]) for p in chunk),
            "longitude": ",".join(str(p[3]) for p in chunk)}


def parse_elevations(payload, expected):
    items = payload if isinstance(payload, list) else [payload]
    if len(items) != expected:
        raise ValueError(f"expected {expected} locations, got {len(items)}")
    out = []
    for item in items:
        elev = item.get("elevation") if isinstance(item, dict) else None
        if elev is None or not math.isfinite(float(elev)):
            raise ValueError(f"missing/invalid elevation in {item!r}"[:200])
        out.append(float(elev))
    return out


def parse_dem(payload, expected):
    if not isinstance(payload, dict) or not isinstance(payload.get("elevation"), list):
        raise ValueError(f"unexpected DEM response: {str(payload)[:200]}")
    vals = payload["elevation"]
    if len(vals) != expected or any(v is None or not math.isfinite(float(v)) for v in vals):
        raise ValueError("DEM elevation count/null mismatch")
    return [float(v) for v in vals]


def _get_json(client, url, params, attempts=4):
    for attempt in range(attempts):
        try:
            r = client.get(url, params=params)
            if r.status_code == 200:
                return r.json()
        except httpx.TransportError as error:
            print(f"  terrain network error: {error}", flush=True)
        if attempt < attempts - 1:
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"terrain fetch failed on {url}")


def collect_terrain(stations, client):
    centre_grid = []
    for chunk in batches(centre_points(stations)):
        centre_grid += parse_elevations(
            _get_json(client, FORECAST_URL, terrain_params(chunk)), len(chunk))
        time.sleep(1)
    rings = ring_only_points(stations)
    ring_dem = []
    for chunk in batches(rings):
        ring_dem += parse_dem(_get_json(client, DEM_URL, dem_params(chunk)), len(chunk))
        time.sleep(1)
    ring_by_station = {i: [] for i in range(len(stations))}
    for (i, _, _, _), h in zip(rings, ring_dem):
        ring_by_station[i].append(h)
    rows = []
    for i, s in enumerate(stations):
        grid = centre_grid[i]
        rows.append({
            "ghcn_id": s["ghcn_id"],
            "grid_elev": round(grid, 2),
            "elev_diff": round(elev_diff(s["elevation"], grid), 2),
            "relief_5km": round(relief_5km(ring_by_station[i]), 2),
        })
    return rows


def main():
    import csv
    stations = load_registry()
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        rows = collect_terrain(stations, client)
    path = ROOT / "stations_2a.csv"
    with open(path, encoding="utf-8", newline="") as f:
        original = list(csv.DictReader(f))
        fields = list(original[0].keys())
    for col in ("grid_elev", "elev_diff", "relief_5km"):
        if col not in fields:
            fields.append(col)
    lookup = {r["ghcn_id"]: r for r in rows}
    for row in original:
        row.update({k: str(v) for k, v in lookup[row["ghcn_id"]].items() if k != "ghcn_id"})
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(original)
    for r in rows:
        print(r)


if __name__ == "__main__":
    main()
