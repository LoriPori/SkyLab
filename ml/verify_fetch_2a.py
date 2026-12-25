"""Post-fetch verification for the 2a Open-Meteo files (WP2 close-out).

Checks every expected (station, model) file: readable JSON, expected start
date, both leads present, no all-null series, null rates close to what the
probe measured; plus parity of the 2a GFS files against the v1 GFS files on
the five shared variables, and that every ICON file matches the model expected
for its region (icon_eu mainland/Madeira, icon_global Azores).

Offline. Writes ml/artifacts_2a/fetch_report.json.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from fetch_2a import (ARTIFACTS, MAX_GAP_RATE, MODELS_BY_REGION, RAW_2A, ROOT,
                      load_registry, models_for, target_path)

V1_DIR = ROOT / "data" / "raw" / "openmeteo"
SHARED_GFS = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m",
              "cloud_cover", "pressure_msl"]

def inspect_file(path, model, expect_start):
    """One file -> summary dict; never raises on a malformed file."""
    issues = []
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        hourly = payload["hourly"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        return {"file": path.name, "model": model, "ok": False,
                "issues": [f"unreadable: {error}"], "null_rates": {}, "hours": 0}
    times = hourly.get("time", [])
    if not times:
        issues.append("no timestamps")
    elif times[0][:10] != expect_start:
        issues.append(f"starts {times[0][:10]}, expected {expect_start}")
    if times and (len(set(times)) != len(times) or times != sorted(times)):
        issues.append("timestamps not sorted or not unique")
    keys = [k for k in hourly if k != "time"]
    for lead in (1, 2):
        if not any(k.endswith(f"_previous_day{lead}") for k in keys):
            issues.append(f"no previous_day{lead} series")
    null_rates, after_start = {}, {}
    for k in keys:
        vals = hourly[k]
        if len(vals) != len(times):
            issues.append(f"{k} length {len(vals)} != {len(times)} timestamps")
            continue
        nonnull = sum(v is not None for v in vals)
        null_rates[k] = round(1 - nonnull / len(vals), 4) if vals else 1.0
        if nonnull == 0:
            issues.append(f"{k} all null")
            after_start[k] = None
            continue
        first_i = next(i for i, v in enumerate(vals) if v is not None)
        tail = vals[first_i:]
        rate = 1 - sum(v is not None for v in tail) / len(tail)
        after_start[k] = round(rate, 4)
        if rate > MAX_GAP_RATE:
            issues.append(f"{k} after-start null rate {rate:.3f} > {MAX_GAP_RATE}")
    return {"file": path.name, "model": model, "ok": not issues, "issues": issues,
            "elevation": payload.get("elevation"),
            "hours": len(times), "first": times[0] if times else None,
            "last": times[-1] if times else None, "null_rates": null_rates,
            "null_rate_after_start": after_start}


def gfs_parity(v1_path, v2_path):
    """Mismatch count per shared variable (leads 1 and 2) against the v1 file.

    Compares on timestamps present in the v1 file; a value that is null in one
    file and not in the other counts as a mismatch.
    """
    old = json.loads(v1_path.read_text(encoding="utf-8"))["hourly"]
    new = json.loads(v2_path.read_text(encoding="utf-8"))["hourly"]
    index_old = {t: i for i, t in enumerate(old["time"])}
    out = {"common_hours": sum(1 for t in new["time"] if t in index_old)}
    for var in SHARED_GFS:
        for lead in (1, 2):
            key = f"{var}_previous_day{lead}"
            if key not in old or key not in new:
                out[key] = "missing"
                continue
            mismatches = 0
            for i, t in enumerate(new["time"]):
                if t not in index_old:
                    continue
                a, b = old[key][index_old[t]], new[key][i]
                if (a is None) != (b is None) or (a is not None and abs(a - b) > 1e-6):
                    mismatches += 1
            out[key] = mismatches
    return out


def check_all(directory=None, registry=None, v1_dir=V1_DIR):
    directory = directory or RAW_2A
    registry = registry if registry is not None else load_registry()
    files, missing = [], []
    for s in registry:
        expect = "2026-01-01" if s["role"] == "test" else "2024-01-01"
        for model in models_for(s["region"]):
            path = target_path(s["ghcn_id"], model, directory)
            if not path.exists():
                missing.append(path.name)
                continue
            info = inspect_file(path, model, expect)
            info["station_id"] = s["ghcn_id"]
            info["region"] = s["region"]
            files.append(info)
    parity = {}
    for s in registry:
        p1 = Path(v1_dir) / f"{s['ghcn_id']}.json"
        p2 = target_path(s["ghcn_id"], "gfs_global", directory)
        if Path(v1_dir).exists() and p1.exists() and p2.exists():
            parity[s["ghcn_id"]] = gfs_parity(p1, p2)
    parity_keys = [f"{v}_previous_day{l}" for v in SHARED_GFS for l in (1, 2)]
    bad_parity = [sid for sid, d in parity.items()
                  if any(not isinstance(d.get(k), int) or d[k] > 0 for k in parity_keys)]
    elev_mismatch = []
    for f in files:
        if f["model"] != "gfs_global":
            continue
        v1p = Path(v1_dir) / f"{f['station_id']}.json"
        if v1p.exists():
            e1 = json.loads(v1p.read_text(encoding="utf-8")).get("elevation")
            e2 = f.get("elevation")
            if e1 is not None and e2 is not None and abs(float(e1) - float(e2)) > 0.01:
                elev_mismatch.append({"station_id": f["station_id"], "v1": e1, "v2": e2})
    report = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "expected_files": len(registry) * 3, "files_present": len(files),
        "missing": missing,
        "files_ok": sum(1 for f in files if f["ok"]),
        "file_issues": [{"file": f["file"], "issues": f["issues"]} for f in files if not f["ok"]],
        "max_null_rate_per_model": {},
        "parity_bad_stations": bad_parity,
        "elevation_mismatches_vs_v1": elev_mismatch,
        "parity_summary": {sid: {k: d.get(k) for k in (
            "common_hours", "temperature_2m_previous_day1", "temperature_2m_previous_day2")}
            for sid, d in parity.items()},
    }
    after_summary = {}
    for model in dict.fromkeys(MODELS_BY_REGION["mainland"] + ("icon_global",)):
        rates = [r for f in files if f["model"] == model for k, r in f["null_rates"].items()]
        report["max_null_rate_per_model"][model] = max(rates) if rates else None
        ar = [r for f in files if f["model"] == model
              for r in f.get("null_rate_after_start", {}).values() if r is not None]
        after_summary[model] = {"max_null_rate_after_start": max(ar) if ar else None}
    report["after_start_summary"] = after_summary
    report["parity_total_mismatches"] = (
        sum(v for d in parity.values() for k, v in d.items() if k != "common_hours" and isinstance(v, int)))
    report["parity_common_hours_min"] = min((d["common_hours"] for d in parity.values()), default=0)
    report["ok"] = (not missing and not bad_parity and not elev_mismatch
                    and report["files_ok"] == report["files_present"]
                    and report["files_present"] == report["expected_files"])
    return report


def main():
    report = check_all()
    (ARTIFACTS / "fetch_report.json").write_text(
        json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "parity_summary"}, indent=1))
    if not report["ok"] and "--no-fail" not in sys.argv:
        sys.exit(1)


if __name__ == "__main__":
    main()
