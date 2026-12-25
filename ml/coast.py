"""One-off: add coast_km (distance to the nearest coastline) to stations.csv.

Downloads the Natural Earth 1:10m coastline (public domain) once into data/raw,
measures each station's distance to the nearest coastline segment in kilometres
on a local flat projection, and rewrites stations.csv with a coast_km column.
"""
import csv
import json
import math
from pathlib import Path

import httpx

ROOT = Path(__file__).parent
CACHE = ROOT / "data" / "raw" / "ne_10m_coastline.geojson"
URL = ("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/"
       "master/geojson/ne_10m_coastline.geojson")
BOX = (-10.5, 36.0, -5.0, 43.5)
PAD = 2.0
KM_PER_DEG = 111.32


def load_coastline():
    if not CACHE.exists():
        response = httpx.get(URL, timeout=120, follow_redirects=True)
        response.raise_for_status()
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_bytes(response.content)
    return json.loads(CACHE.read_text(encoding="utf-8"))


def segments(geometry):
    lon0, lat0, lon1, lat1 = BOX
    out = []
    for feature in geometry["features"]:
        geom = feature["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
        for line in lines:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                if (min(ax, bx) < lon0 - PAD or max(ax, bx) > lon1 + PAD
                        or min(ay, by) < lat0 - PAD or max(ay, by) > lat1 + PAD):
                    continue
                out.append((ax, ay, bx, by))
    return out


def segment_distance(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def distance_km(lat, lon, segs):
    kx = KM_PER_DEG * math.cos(math.radians(lat))
    ky = KM_PER_DEG
    best = float("inf")
    for ax, ay, bx, by in segs:
        d = segment_distance(0.0, 0.0, (ax - lon) * kx, (ay - lat) * ky,
                             (bx - lon) * kx, (by - lat) * ky)
        if d < best:
            best = d
    return best


def main():
    segs = segments(load_coastline())
    with open(ROOT / "stations.csv", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        rows = list(reader)
    if "coast_km" not in fields:
        fields = fields[:fields.index("elevation") + 1] + ["coast_km"] + fields[fields.index("elevation") + 1:]
    for row in rows:
        km = distance_km(float(row["lat"]), float(row["lon"]), segs)
        row["coast_km"] = f"{km:.1f}"
        print(f"{row['name']:22} {row['coast_km']:>6} km")
    with open(ROOT / "stations.csv", "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
