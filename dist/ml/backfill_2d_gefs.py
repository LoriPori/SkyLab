"""Phase 2d — NOAA GEFS S3 historical spread backfill (Range requests).

Reuses the validated GRIB2 `.idx` + HTTP Range + eccodes decoding helpers from
`PYTHON/gefs_tiles.py` (the same code that publishes SkyLab's live GEFS tiles).
Only TMAX/TMIN 2 m messages are fetched (~0.473 MB per member/step instead of
14.85 MB for the whole GRIB2 file), station values are extracted immediately,
and each day's decoded parquet is checkpointed so a rerun resumes.

Protocol: docs/model/forecast-phase2d-protocol.md (§2d.2 Option B / staged C→B).
No `fc/` file, serving payload or existing gate is ever modified.

Usage (from ml/):
  uv run --no-dev python backfill_2d_gefs.py --dry-run
  uv run --no-dev python backfill_2d_gefs.py --check-source
  uv run --no-dev python backfill_2d_gefs.py --mode pilot --threads 16 --publish
  uv run --no-dev python backfill_2d_gefs.py --mode full --threads 16 --publish
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).parent
REPO = ROOT.parent
sys.path.insert(0, str(REPO / "PYTHON"))
import gefs_tiles as gt  # noqa: E402

from fetch import load_stations  # noqa: E402
from phase2c_intervals import ALPHA_PRIMARY, STATIC_Q, dev_scores, order_statistic  # noqa: E402
from phase2d_spread import plot_all  # noqa: E402
from publish import store_for  # noqa: E402

DEV_START = date(2026, 7, 1)
DEV_END = date(2026, 12, 21)
PILOT_DAYS = 45
CYCLE_HOUR = "00"
# 6-hour TMAX/TMIN windows ending at 06/12/18/24 UTC on valid date D (lead 1)
# and D+1 (lead 2) from the 00Z cycle of issue day D-1.
STEPS_LEAD1 = (30, 36, 42, 48)
STEPS_LEAD2 = (54, 60, 66, 72)
STEPS = STEPS_LEAD1 + STEPS_LEAD2
DATA_DIR = ROOT / "data" / "2d"
DAILY_DIR = DATA_DIR / "gefs"
ARTIFACTS = ROOT / "artifacts_2d"
RANGE_BYTES = (12257542 - 11784840)  # measured TMAX+TMIN span at f048, ~0.473 MB
IDX_BYTES = 5713


def plan(mode="pilot"):
    """Exact deterministic work plan before any network call."""
    start = DEV_END - timedelta(days=PILOT_DAYS - 1) if mode == "pilot" else DEV_START
    days = [start + timedelta(days=i) for i in range((DEV_END - start).days + 1)]
    # Issue day t = valid date D - 1; cycle 00Z on t, last step f072 = D+1 24:00.
    issues = [d - timedelta(days=1) for d in days]
    n_files = len(issues) * len(gt.MEMBERS) * len(STEPS)
    return {"mode": mode, "dev_start": start.isoformat(), "dev_end": DEV_END.isoformat(),
            "days": len(days), "cycle": f"{CYCLE_HOUR}Z", "members": len(gt.MEMBERS),
            "steps": list(STEPS), "files": n_files,
            "transfer_gb": round(n_files * (RANGE_BYTES + IDX_BYTES) / 1e9, 2),
            "stations": len(load_stations())}


def grid_cell(lat, lon):
    """Nearest 0.5-degree GEFS cell for south→north (361,720) grid, lon 0..359.5."""
    row = int(round((lat + 90.0) / gt.GEFS_ST))
    col = int(round((lon % 360.0) / gt.GEFS_ST)) % gt.GEFS_NI
    return min(max(row, 0), gt.GEFS_NJ - 1), col


def station_cells(stations=None):
    stations = stations or load_stations()
    return {s["ghcn_id"]: grid_cell(float(s["lat"]), float(s["lon"])) for s in stations}


def fetch_member_step(cycle, member, fh, cells):
    """One member/step: .idx -> TMAX/TMIN Range -> 19 station window means."""
    base = gt.gefs_base(cycle, member, fh)
    rows = gt.idx_rows(gt.http(base + ".idx").decode("utf-8", "replace"))
    picked = {k: v for k, v in gt.pick_fields(rows, fh).items() if k in ("TMAX", "TMIN")}
    if set(picked) != {"TMAX", "TMIN"}:
        raise RuntimeError(f"{base}: missing TMAX/TMIN in .idx")
    a = min(v[0] for v in picked.values())
    ends = [v[1] for v in picked.values() if v[1] is not None]
    b = max(ends) if len(ends) == 2 else None
    blob = gt.http(base, f"bytes={a}-{b if b is not None else ''}".rstrip("-"))
    grids = gt.decode_chunk(blob, ["TMAX", "TMIN"], fh, member)
    mean = (grids["TMAX"] + grids["TMIN"]) * 0.5  # 6-hour window mean temperature (°C)
    return {(sid, fh): float(mean[cell]) for sid, cell in cells.items()}


def fetch_day(issue, cells, threads=16):
    """All 31 members x 8 steps for one issue; returns member-daily temperature rows."""
    cycle = datetime.combine(issue, datetime.min.time())
    tasks = [(member, fh) for member in gt.MEMBERS for fh in STEPS]
    windows = {(member, fh): None for member, fh in tasks}
    with ThreadPoolExecutor(max_workers=threads) as pool:
        futures = {pool.submit(fetch_member_step, cycle, m, fh, cells): (m, fh)
                   for m, fh in tasks}
        for future in as_completed(futures):
            key = futures[future]
            windows[key] = future.result()
    out = []
    for member in gt.MEMBERS:
        lead_map = {1: STEPS_LEAD1, 2: STEPS_LEAD2}
        for lead, steps in lead_map.items():
            valid_date = issue + timedelta(days=lead)
            for sid in cells:
                values = [windows[(member, fh)][(sid, fh)] for fh in steps]
                if not all(np.isfinite(values)):
                    continue
                out.append({"issue": issue.isoformat(), "station_id": sid,
                            "lead": lead, "valid_date": valid_date.isoformat(),
                            "member": member, "temp_mean": float(np.mean(values))})
    return pd.DataFrame(out)


def spread_features(member_daily):
    """Daily ensemble spread statistics per station x lead x valid date."""
    g = member_daily.groupby(["station_id", "lead", "valid_date"])["temp_mean"]
    out = g.agg(n_members="count", ens_mean="mean", spread_sd=lambda x: float(np.std(x, ddof=1)),
                spread_iqr=lambda x: float(np.percentile(x, 75) - np.percentile(x, 25)),
                spread_p90_p10=lambda x: float(np.percentile(x, 90) - np.percentile(x, 10)),
                spread_minmax=lambda x: float(np.max(x) - np.min(x))).reset_index()
    return out


def join_scores(spread, scores):
    """Attach verified daily C0 errors s=|y-yhat| and 80 % coverage."""
    static = json.loads(Path(STATIC_Q).read_text(encoding="utf-8"))["alpha"]
    q80 = {1: float(static["lead1"]["0.2"]["q"]), 2: float(static["lead2"]["0.2"]["q"])}
    part = scores.copy()
    part["valid_date"] = pd.to_datetime(part["date"]).dt.date.astype(str)
    joined = spread.merge(part[["station_id", "lead", "valid_date", "y", "mean", "s"]],
                          on=["station_id", "lead", "valid_date"], how="inner")
    joined["abs_error"] = joined["s"]
    joined["covered"] = (joined["s"] <= joined["lead"].map(q80)).astype(float)
    joined["date"] = pd.to_datetime(joined["valid_date"]).dt.date
    return joined.sort_values(["date", "station_id", "lead"]).reset_index(drop=True)


def run(mode="pilot", threads=16, publish=False, out_dir=DATA_DIR):
    p = plan(mode)
    start = date.fromisoformat(p["dev_start"])
    cells = station_cells()
    DAILY_DIR.mkdir(parents=True, exist_ok=True)
    frames = []
    for i, issue in enumerate((start + timedelta(days=j) - timedelta(days=1)
                               for j in range(p["days"])), start=1):
        path = DAILY_DIR / f"{issue.isoformat()}_00z.parquet"
        if path.exists():
            frame = pd.read_parquet(path)
        else:
            t0 = time.time()
            frame = fetch_day(issue, cells, threads=threads)
            frame.to_parquet(path, index=False)
            print(f"[{i}/{p['days']}] {issue}: {len(frame)} member-daily rows "
                  f"in {time.time()-t0:.1f}s", flush=True)
        frames.append(frame)
    member_daily = pd.concat(frames, ignore_index=True)
    (out_dir / "member_daily.parquet").parent.mkdir(parents=True, exist_ok=True)
    member_daily.to_parquet(out_dir / "member_daily.parquet", index=False)
    spread = spread_features(member_daily)
    scores = dev_scores(DEV_START, DEV_END)
    scored = join_scores(spread, scores)
    scored.to_parquet(out_dir / "spread_scores.parquet", index=False)

    corr = float(scored["spread_sd"].corr(scored["abs_error"])) if len(scored) > 2 else None
    q = pd.qcut(scored["spread_sd"], 5, labels=False, duplicates="drop") if len(scored) > 5 else None
    quintiles = (scored.groupby(q)["covered"].agg(["mean", "size"]).round(4).to_dict("index")
                 if q is not None else {})
    summary = {"protocol": "docs/model/forecast-phase2d-protocol.md",
               "status": "development only — not confirmatory",
               "source": "NOAA GEFS pgrb2ap5 0.5 deg, TMAX/TMIN 6 h windows via Range",
               "plan": p, "scored_rows": int(len(scored)),
               "corr_spread_abs_error": None if corr is None else round(corr, 4),
               "coverage_by_spread_quintile": quintiles,
               "created": datetime.utcnow().isoformat(timespec="seconds") + "Z"}
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS / "spread.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    files = plot_all(scored, ARTIFACTS / "plots",
                     source=f"GEFS 00Z {p['dev_start']} → {p['dev_end']} (development only)")
    print(json.dumps({k: summary[k] for k in ("plan", "scored_rows",
                                              "corr_spread_abs_error")}, indent=1))
    print("plots:", ", ".join(files))
    if publish:
        store = store_for("ml")
        store.put("artifacts_2d/spread.json",
                  (json.dumps(summary, indent=1) + "\n").encode(), cache="300")
        store.put("artifacts_2d/spread_scores.parquet",
                  (out_dir / "spread_scores.parquet").read_bytes(), cache="300")
        for name in files:
            store.put(f"artifacts_2d/plots/{name}",
                      (ARTIFACTS / "plots" / name).read_bytes(), cache="300")
        print("published ml/artifacts_2d/{spread.json, spread_scores.parquet, plots/*}")
    return summary


def check_source():
    """Verify S3 access, .idx parsing and exact TMAX/TMIN Range span (no eccodes)."""
    cycle = datetime(2026, 12, 20, 0, 0)
    base = gt.gefs_base(cycle, gt.MEMBERS[0], 48)
    rows = gt.idx_rows(gt.http(base + ".idx").decode("utf-8", "replace"))
    picked = gt.pick_fields(rows, 48)
    tmax, tmin = picked["TMAX"], picked["TMIN"]
    span = (tmin[1] or 14853285) - tmax[0] + 1
    print(json.dumps({"file": base, "tmax": tmax, "tmin": tmin,
                      "range_span_bytes": span,
                      "range_span_mb": round(span / 1e6, 3)}, indent=1))
    assert 300_000 < span < 800_000, "unexpected TMAX/TMIN Range size"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=("pilot", "full"), default="pilot")
    ap.add_argument("--threads", type=int, default=16)
    ap.add_argument("--publish", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--check-source", action="store_true")
    args = ap.parse_args()
    if args.check_source:
        check_source()
    elif args.dry_run:
        print(json.dumps(plan(args.mode), indent=1))
    else:
        run(args.mode, threads=args.threads, publish=args.publish)


if __name__ == "__main__":
    main()
