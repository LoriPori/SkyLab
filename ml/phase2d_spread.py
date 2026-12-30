"""Phase 2d — ensemble spread features and dependency-free SVG diagnostics.

Protocol: docs/model/forecast-phase2d-protocol.md (draft; data-source decision
pending). All plots state their actual source and date range; no synthetic data
is ever presented as real. Use `--demo` only to validate the plotting code.

Usage (from ml/):
  uv run --no-dev python phase2d_spread.py fetch --date 2026-12-27
  uv run --no-dev python phase2d_spread.py plots --input data/2d/spread_scores.parquet
  uv run --no-dev python phase2d_spread.py plots --demo --out artifacts_2d/plots
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
import pandas as pd

from fetch import load_stations, save

ROOT = Path(__file__).parent
RAW_2D = ROOT / "data" / "raw_2d" / "ensemble"
ARTIFACTS_2D = ROOT / "artifacts_2d"
PLOTS = ARTIFACTS_2D / "plots"
API = "https://ensemble-api.open-meteo.com/v1/ensemble"
MODEL = "ecmwf_ifs025_ensemble"
VARIABLE = "temperature_2m"
LEADS = (1, 2)
MIN_MEMBER_HOURS = 18
MIN_OBS_HOURS = 6
BG, GRID, FG, BLUE, AMBER, RED = "#0b1220", "#25334a", "#dbe6f5", "#5aa9ff", "#ffb454", "#ef6b5e"


# --------------------------------------------------------------------------- #
# Data acquisition and features
# --------------------------------------------------------------------------- #

def fetch_url(station, start=None, end=None, past_days=3):
    params = {"latitude": station["lat"], "longitude": station["lon"],
              "elevation": station["elevation"], "hourly": VARIABLE,
              "models": MODEL, "timezone": "UTC"}
    if start and end:
        params.update(start_date=str(start), end_date=str(end))
    else:
        params["past_days"] = past_days
        params["forecast_days"] = 16
    return API + "?" + urlencode(params)


def fetch_snapshot(day, stations=None, out_dir=RAW_2D):
    """Fetch one issue-day ensemble snapshot for all 19 stations."""
    import httpx
    stations = stations or load_stations()
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for station in stations:
            sid = station["ghcn_id"]
            url = fetch_url(station)
            response = client.get(url)
            response.raise_for_status()
            payload = response.json()
            if payload.get("error"):
                raise RuntimeError(f"{sid}: {payload.get('reason')}")
            path = out_dir / f"{sid}_{day.isoformat()}.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            paths.append(path)
    return paths


def member_frame(payload):
    """Ensemble API payload -> hourly DataFrame [time, member_01, ...]."""
    hourly = payload["hourly"]
    keys = [k for k in hourly if k.startswith(f"{VARIABLE}_member")]
    if not keys:
        return pd.DataFrame(columns=["time"])
    frame = pd.DataFrame({"time": pd.to_datetime(hourly["time"])})
    for key in sorted(keys):
        frame[key] = pd.to_numeric(pd.Series(hourly[key]), errors="coerce")
    return frame


def daily_spread(frame, issue_day, lead, min_hours=MIN_MEMBER_HOURS):
    """Daily-mean spread statistics for valid date issue_day + lead."""
    target = pd.Timestamp(issue_day) + pd.Timedelta(days=lead)
    part = frame[frame["time"].dt.normalize() == target]
    if part.empty:
        return None
    members = [c for c in part.columns if c.startswith(f"{VARIABLE}_member")]
    values = part[members].to_numpy(dtype="float64")
    counts = np.sum(~np.isnan(values), axis=0)
    keep = counts >= min_hours
    values = values[:, keep]
    if values.shape[1] < 2:
        return None
    means = np.nanmean(values, axis=0)
    return {
        "lead": lead,
        "valid_date": target.date().isoformat(),
        "n_members": int(values.shape[1]),
        "ens_mean": float(np.mean(means)),
        "spread_sd": float(np.std(means, ddof=1)),
        "spread_iqr": float(np.percentile(means, 75) - np.percentile(means, 25)),
        "spread_p90_p10": float(np.percentile(means, 90) - np.percentile(means, 10)),
        "spread_minmax": float(np.max(means) - np.min(means)),
    }


def spread_rows(snapshot_dir, day, stations=None):
    """All station x lead spread rows for one issue snapshot."""
    stations = stations or load_stations()
    out = []
    for station in stations:
        sid = station["ghcn_id"]
        path = Path(snapshot_dir) / f"{sid}_{day.isoformat()}.json"
        if not path.exists():
            continue
        frame = member_frame(json.loads(path.read_text(encoding="utf-8")))
        for lead in LEADS:
            item = daily_spread(frame, day, lead)
            if item:
                out.append({"station_id": sid, "issue": str(day), **item})
    return pd.DataFrame(out)


# --------------------------------------------------------------------------- #
# Dependency-free SVG plotting
# --------------------------------------------------------------------------- #

def _svg_open(title, subtitle, width=720, height=400):
    return [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" aria-label="{title}">',
        f'<rect width="{width}" height="{height}" fill="{BG}"/>',
        f'<text x="24" y="32" fill="{FG}" font-family="sans-serif" font-size="16" font-weight="600">{title}</text>',
        f'<text x="24" y="52" fill="#8fa3bf" font-family="sans-serif" font-size="11">{subtitle}</text>',
    ]


def _axes(lines, x0, y0, w, h, xmin, xmax, ymin, ymax, xlabel, ylabel,
          fmt_y="{:.1f}"):
    def sx(v):
        return x0 + (v - xmin) / max(xmax - xmin, 1e-9) * w
    def sy(v):
        return y0 + h - (v - ymin) / max(ymax - ymin, 1e-9) * h
    for i in range(6):
        y = y0 + h * i / 5
        val = ymax - (ymax - ymin) * i / 5
        lines.append(f'<line x1="{x0}" y1="{y:.1f}" x2="{x0+w}" y2="{y:.1f}" stroke="{GRID}" stroke-width="1"/>')
        lines.append(f'<text x="{x0-8}" y="{y+4:.1f}" fill="#8fa3bf" font-size="10" text-anchor="end" font-family="monospace">{fmt_y.format(val)}</text>')
    for i in range(6):
        x = x0 + w * i / 5
        val = xmin + (xmax - xmin) * i / 5
        lines.append(f'<text x="{x:.1f}" y="{y0+h+18}" fill="#8fa3bf" font-size="10" text-anchor="middle" font-family="monospace">{val:.2f}</text>')
    lines.append(f'<line x1="{x0}" y1="{y0+h}" x2="{x0+w}" y2="{y0+h}" stroke="#5b6d88" stroke-width="1"/>')
    lines.append(f'<line x1="{x0}" y1="{y0}" x2="{x0}" y2="{y0+h}" stroke="#5b6d88" stroke-width="1"/>')
    lines.append(f'<text x="{x0+w/2:.1f}" y="{y0+h+38}" fill="{FG}" font-size="11" text-anchor="middle" font-family="sans-serif">{xlabel}</text>')
    lines.append(f'<text x="14" y="{y0+h/2:.1f}" fill="{FG}" font-size="11" text-anchor="middle" font-family="sans-serif" transform="rotate(-90 14 {y0+h/2:.1f})">{ylabel}</text>')
    return sx, sy


def plot_p1_scatter(rows, out, source="2d-dev", width=720, height=400):
    """P1: binned spread_sd vs |error| with binned means."""
    d = rows.dropna(subset=["spread_sd", "abs_error"])
    d = d[(d["spread_sd"] > 0) & (d["abs_error"] >= 0)]
    lines = _svg_open("P1 · Ensemble spread vs absolute error",
                      f"Source: {source} · {len(d)} station-lead-days · bins of spread_sd")
    if d.empty:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No scored ensemble rows yet</text>')
    else:
        xmax = float(np.quantile(d["spread_sd"], 0.98)) * 1.1
        ymax = float(np.quantile(d["abs_error"], 0.98)) * 1.1
        sx, sy = _axes(lines, 70, 70, 600, 250, 0, xmax, 0, ymax,
                       "Ensemble spread SD (°C)", "|error| °C")
        sample = d.sample(min(600, len(d)), random_state=42)
        for x, y in zip(sample["spread_sd"], sample["abs_error"]):
            lines.append(f'<circle cx="{sx(x):.1f}" cy="{sy(y):.1f}" r="2" fill="{BLUE}" opacity="0.28"/>')
        q = pd.qcut(d["spread_sd"], min(8, max(2, d["spread_sd"].nunique())), duplicates="drop")
        grp = d.groupby(q, observed=True)["abs_error"]
        for _, (interval, sub) in enumerate(zip(grp.groups, [grp.get_group(k) for k in grp.groups])):
            x = float((interval.left + interval.right) / 2)
            y = float(sub.mean())
            ci = 1.96 * float(sub.std(ddof=1)) / max(len(sub), 1)
            lines.append(f'<line x1="{sx(x):.1f}" y1="{sy(y-ci):.1f}" x2="{sx(x):.1f}" y2="{sy(y+ci):.1f}" stroke="{AMBER}" stroke-width="2"/>')
            lines.append(f'<circle cx="{sx(x):.1f}" cy="{sy(y):.1f}" r="4" fill="{AMBER}"/>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_p2_quintiles(rows, out, source="2d-dev", width=720, height=400):
    """P2: coverage by spread quintile (80 % nominal reference)."""
    d = rows.dropna(subset=["spread_sd", "covered"])
    d = d[d["spread_sd"] > 0]
    lines = _svg_open("P2 · Coverage by ensemble-spread quintile",
                      f"Source: {source} · nominal 80 % · {len(d)} station-lead-days")
    if d.empty:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No scored ensemble rows yet</text>')
    else:
        q = pd.qcut(d["spread_sd"], min(5, max(2, d["spread_sd"].nunique())), labels=False, duplicates="drop")
        grp = d.groupby(q)["covered"].agg(["mean", "size"]).reset_index()
        sx, sy = _axes(lines, 70, 70, 600, 250, -0.5, len(grp) - 0.5, 0, 1,
                       "Spread quintile (low → high)", "Coverage", fmt_y="{:.0%}")
        lines.append(f'<line x1="70" y1="{sy(0.8):.1f}" x2="670" y2="{sy(0.8):.1f}" stroke="{RED}" stroke-dasharray="5,4" stroke-width="1.5"/>')
        for _, row in grp.iterrows():
            x = sx(row["spread_sd"])
            y = sy(row["mean"])
            lines.append(f'<rect x="{x-28:.1f}" y="{y:.1f}" width="56" height="{sy(0)-y:.1f}" fill="{BLUE}" opacity="0.8"/>')
            lines.append(f'<text x="{x:.1f}" y="{y-6:.1f}" fill="{FG}" font-size="10" text-anchor="middle" font-family="monospace">{row["mean"]:.1%}</text>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_p5_bootstrap(diffs, out, source="2d-dev", width=720, height=400):
    """P5: bootstrap distribution of paired daily IS differences."""
    d = np.asarray(diffs, dtype="float64")
    d = d[~np.isnan(d)]
    lines = _svg_open("P5 · Block-bootstrap paired IS difference",
                      f"Source: {source} · negative = challenger better · n={len(d)}")
    if len(d) == 0:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No bootstrap samples yet</text>')
    else:
        lo, hi = float(np.min(d)), float(np.max(d))
        span = max(hi - lo, 1e-6)
        bins = np.linspace(lo - 0.02 * span, hi + 0.02 * span, 26)
        hist, edges = np.histogram(d, bins=bins)
        sx, sy = _axes(lines, 70, 70, 600, 250, edges[0], edges[-1], 0, max(hist) * 1.1,
                       "IS difference (challenger − rolling)", "Bootstrap count", fmt_y="{:.0f}")
        for count, a, b in zip(hist, edges[:-1], edges[1:]):
            lines.append(f'<rect x="{sx(a):.1f}" y="{sy(count):.1f}" width="{sx(b)-sx(a):.1f}" height="{sy(0)-sy(count):.1f}" fill="{BLUE}" opacity="0.75"/>')
        ci_lo, ci_hi = np.quantile(d, [0.025, 0.975])
        for x, color in ((ci_lo, AMBER), (ci_hi, AMBER), (0, RED)):
            lines.append(f'<line x1="{sx(x):.1f}" y1="70" x2="{sx(x):.1f}" y2="320" stroke="{color}" stroke-width="1.5"/>')
        lines.append(f'<text x="360" y="345" fill="{FG}" font-size="11" text-anchor="middle" font-family="monospace">95% CI [{ci_lo:.3f}, {ci_hi:.3f}]</text>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_p6_timeseries(rows, out, source="2d-dev", width=720, height=400):
    """P6: daily mean spread vs |error| time series."""
    d = rows.dropna(subset=["date", "spread_sd", "abs_error"])
    lines = _svg_open("P6 · Spread and error over time",
                      f"Source: {source} · daily pooled mean · 7-day rolling average")
    if d.empty:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No scored ensemble rows yet</text>')
    else:
        g = d.groupby("date")[["spread_sd", "abs_error"]].mean().sort_index().reset_index()
        x = np.arange(len(g), dtype=float)
        ymax = max(float(g[["spread_sd", "abs_error"]].max().max()) * 1.15, 1.0)
        sx, sy = _axes(lines, 70, 70, 600, 250, 0, max(len(g) - 1, 1), 0, ymax,
                       "Valid date", "°C")
        for col, color in (("spread_sd", BLUE), ("abs_error", AMBER)):
            v = g[col].rolling(7, min_periods=1).mean().to_numpy()
            pts = " ".join(f"{sx(xi):.1f},{sy(yi):.1f}" for xi, yi in zip(x, v))
            lines.append(f'<polyline fill="none" stroke="{color}" stroke-width="2" points="{pts}"/>')
        lines.append(f'<text x="640" y="66" fill="{BLUE}" font-size="10" text-anchor="end" font-family="sans-serif">spread SD</text>')
        lines.append(f'<text x="640" y="80" fill="{AMBER}" font-size="10" text-anchor="end" font-family="sans-serif">|error|</text>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_p3_oracles(items, out, source="2d-dev", width=720, height=400):
    """P3: oracle ceilings vs block-set IS gain bars (lead 1 blue, lead 2 amber)."""
    lines = _svg_open("P3 · Oracle ceilings vs block-set IS gain",
                      f"Source: {source} · IS gain vs rolling-30d (%) · higher is better")
    vals = [v for it in items for v in (it.get("lead1"), it.get("lead2")) if v is not None]
    if not vals:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No 2d-dev gate results yet</text>')
    else:
        lo = min(0.0, min(vals)) * 1.2
        hi = max(0.0, max(vals)) * 1.2 or 1.0
        sx, sy = _axes(lines, 70, 70, 600, 250, -0.5, max(len(items) - 0.5, 0.5), lo, hi,
                       "Oracle / block set", "IS gain (%)")
        zero = sy(0.0)
        for i, it in enumerate(items):
            for j, (key, color) in enumerate((("lead1", BLUE), ("lead2", AMBER))):
                v = it.get(key)
                if v is None:
                    continue
                x = sx(i) + (j - 0.5) * 26
                y = sy(v)
                lines.append(f'<rect x="{x-11:.1f}" y="{min(y, zero):.1f}" width="22" '
                             f'height="{abs(zero - y):.1f}" fill="{color}" opacity="0.85"/>')
            lines.append(f'<text x="{sx(i):.1f}" y="{zero + (16 if lo < 0 else -6):.1f}" fill="{FG}" '
                         f'font-size="9" text-anchor="middle" font-family="monospace">{it["label"]}</text>')
        lines.append(f'<text x="640" y="66" fill="{BLUE}" font-size="10" text-anchor="end" font-family="sans-serif">lead 1</text>')
        lines.append(f'<text x="640" y="80" fill="{AMBER}" font-size="10" text-anchor="end" font-family="sans-serif">lead 2</text>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_p4_loso(per_station, out, source="2d-dev", width=720, height=400):
    """P4: per-station LOSO pinball improvement (%) for both leads."""
    stations = sorted(per_station)
    lines = _svg_open("P4 · LOSO per-station pinball improvement",
                      f"Source: {source} · 19-fold LOSO · positive = challenger better")
    vals = [v for sid in stations for v in per_station[sid].values() if v is not None]
    if not vals:
        lines.append(f'<text x="360" y="220" fill="{FG}" font-size="13" text-anchor="middle">No 2d-dev gate results yet</text>')
    else:
        lo = min(0.0, min(vals)) * 1.2
        hi = max(0.0, max(vals)) * 1.2 or 1.0
        sx, sy = _axes(lines, 70, 70, 600, 250, -0.5, max(len(stations) - 0.5, 0.5), lo, hi,
                       "Station (last 4 digits)", "Pinball improvement (%)")
        zero = sy(0.0)
        for i, sid in enumerate(stations):
            for j, (key, color) in enumerate((("lead1", BLUE), ("lead2", AMBER))):
                v = per_station[sid].get(key)
                if v is None:
                    continue
                x = sx(i) + (j - 0.5) * 14
                y = sy(v)
                lines.append(f'<rect x="{x-6:.1f}" y="{min(y, zero):.1f}" width="12" '
                             f'height="{abs(zero - y):.1f}" fill="{color}" opacity="0.85"/>')
            lines.append(f'<text x="{sx(i):.1f}" y="{zero + (16 if lo < 0 else -6):.1f}" fill="{FG}" '
                         f'font-size="8" text-anchor="middle" font-family="monospace">{sid[-4:]}</text>')
        lines.append(f'<text x="640" y="66" fill="{BLUE}" font-size="10" text-anchor="end" font-family="sans-serif">lead 1</text>')
        lines.append(f'<text x="640" y="80" fill="{AMBER}" font-size="10" text-anchor="end" font-family="sans-serif">lead 2</text>')
    lines.append("</svg>")
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8")


def plot_all(rows, out_dir=PLOTS, diffs=None, source="2d-dev"):
    out_dir = Path(out_dir)
    plot_p1_scatter(rows, out_dir / "P1_spread_vs_error.svg", source)
    plot_p2_quintiles(rows, out_dir / "P2_coverage_by_spread.svg", source)
    plot_p5_bootstrap(diffs if diffs is not None else [], out_dir / "P5_bootstrap_ci.svg", source)
    plot_p6_timeseries(rows, out_dir / "P6_spread_error_timeseries.svg", source)
    return sorted(p.name for p in out_dir.glob("P*.svg"))


def _demo_rows(days=60, seed=42):
    """Synthetic rows ONLY for validating the plotting code (never a result)."""
    rng = np.random.default_rng(seed)
    out = []
    for d in range(days):
        day = (date(2026, 9, 25) + timedelta(days=d)).isoformat()
        spread = rng.uniform(0.5, 3.5)
        err = rng.normal(0, 0.6 + 0.55 * spread)
        out.append({"date": day, "spread_sd": spread, "abs_error": abs(err),
                    "covered": float(abs(err) <= 1.47)})
    return pd.DataFrame(out)


def main():
    args = sys.argv[1:]
    cmd = args[0] if args else "plots"
    if cmd == "fetch":
        day = date.fromisoformat(args[args.index("--date") + 1]) if "--date" in args else date.today()
        paths = fetch_snapshot(day)
        rows = spread_rows(RAW_2D, day)
        print(f"fetched {len(paths)} station snapshots for {day}; "
              f"{len(rows)} spread rows; "
              f"mean spread_sd={rows['spread_sd'].mean():.3f} °C")
        return
    if cmd == "plots":
        out = Path(args[args.index("--out") + 1]) if "--out" in args else PLOTS
        if "--demo" in args:
            rows = _demo_rows()
            source = "SYNTHETIC DEMO (plotting validation only — not a result)"
        elif "--input" in args:
            rows = pd.read_parquet(args[args.index("--input") + 1])
            source = "2d-dev (ensemble spread)"
        else:
            rows = pd.DataFrame(columns=["date", "spread_sd", "abs_error", "covered"])
            source = "no data yet"
        files = plot_all(rows, out, source=source)
        print("wrote", ", ".join(str(out / f) for f in files))


if __name__ == "__main__":
    main()
