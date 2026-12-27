"""Phase 2c-A live readout and daily tripwire (protocol §2c.8, §2c.11 step 5).

Evaluates A1-A4 strictly on the confirm window (valid dates
2026-12-28 -> 2027-03-27, cutoff 2027-03-30; shifted 2 days from 2026-12-26
by the §2c.5 contingency after the §2c.4 calibration-history seed, §2c.14).
Only `intervals` published from issue day 2026-12-28 onward enter the gates;
the seeded warm-up days (2026-11-21 -> 12-19) are never scored here.

Usage (from ml/):
  uv run --no-dev python phase2c_live.py --store                 # print status
  uv run --no-dev python phase2c_live.py --store --write-report  # write the live report
  uv run --no-dev python phase2c_live.py --local DIR             # read a LocalStore dir
"""
from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx
import numpy as np
import pandas as pd

from dataset import load_observations
from fetch import GHCNH, LAG_DAYS, get, load_stations, save
from phase2c_intervals import ALPHA_PRIMARY, ALPHA_SECONDARY, STATIC_Q, score_intervals
from predict import LIVE

ROOT = Path(__file__).parent
REPORT = ROOT.parent / "docs" / "model" / "forecast-phase2c-live.md"
CONFIRM_START = date(2026, 12, 28)
CONFIRM_END = date(2027, 3, 27)
CUTOFF = date(2027, 3, 30)
ISSUE_START = date(2026, 12, 28)
TRIPWIRE_LOW, TRIPWIRE_HIGH = 0.72, 0.88
BLOCK_DAYS = 30


def load_static_q(path=STATIC_Q):
    """Frozen 2c-dev static q (alpha 0.2 / 0.1, lead 1 / lead 2)."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return {lead: {f"q{int(round((1 - a) * 100))}":
                   float(data["alpha"][f"lead{lead}"][str(a)]["q"])
                   for a in (ALPHA_PRIMARY, ALPHA_SECONDARY)}
            for lead in (1, 2)}


def confirm_intervals(store, start=CONFIRM_START, end=CONFIRM_END):
    """Published interval rows from confirm-window issue days, deduplicated."""
    frames = []
    for name in sorted(store.ls("history")):
        if not name.endswith(".json"):
            continue
        issue = name[:-5]
        if issue < ISSUE_START.isoformat() or issue > end.isoformat():
            continue
        raw = store.get(f"history/{name}")
        if raw is None:
            continue
        payload = json.loads(raw)
        items = payload.get("intervals")
        if not items:
            continue
        frame = pd.DataFrame(items)
        frame["date"] = pd.to_datetime(frame["date"]).dt.date
        frame = frame[(frame["date"] >= start) & (frame["date"] <= end)]
        if frame.empty:
            continue
        frame["issue"] = payload.get("issue", issue)
        frames.append(frame)
    if not frames:
        return pd.DataFrame(columns=["station_id", "lead", "date", "mean",
                                     "lo80", "hi80", "lo90", "hi90", "issue"])
    out = pd.concat(frames, ignore_index=True)
    return out.drop_duplicates(subset=["station_id", "lead", "date"], keep="first")


def confirm_obs(end=CUTOFF, station_ids=None):
    """GHCNh observations for the confirm window (cached under data/live/ghcnh)."""
    stations = load_stations()
    station_ids = station_ids or {s["ghcn_id"] for s in stations}
    end = date.fromisoformat(end) if isinstance(end, str) else end
    years = sorted({CONFIRM_START.year, end.year})
    observed = {}
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for station in stations:
            sid = station["ghcn_id"]
            if sid not in station_ids:
                continue
            paths = []
            for year in years:
                path = LIVE / "ghcnh" / f"{sid}_{year}.parquet"
                if not path.exists():
                    try:
                        save(path, get(client, GHCNH.format(id=sid, year=year)).content)
                    except httpx.HTTPStatusError as error:
                        if error.response.status_code == 404:
                            continue
                        raise
                paths.append(path)
            if paths:
                observed[sid] = load_observations(paths)
    return observed


def score_confirm(intervals, observed, start=CONFIRM_START, end=CONFIRM_END):
    """Score the shipped rolling intervals on confirm-window dates only."""
    return score_intervals(intervals, observed, start, end)


def comparator_is(intervals, observed, static_q, start=CONFIRM_START,
                  end=CONFIRM_END):
    """Static comparator IS on the same scored rows (rolling = primary)."""
    if intervals is None or len(intervals) == 0:
        return {}
    frame = intervals.copy()
    frame["date"] = pd.to_datetime(frame["date"]).dt.date
    frame = frame[(frame["date"] >= start) & (frame["date"] <= end)]
    if frame.empty:
        return {}
    obs_frames = []
    for sid in sorted(frame["station_id"].unique()):
        series = observed.get(sid)
        if series is None:
            continue
        day = pd.DataFrame({"temp": series.to_numpy()}, index=pd.DatetimeIndex(series.index))
        day["date"] = day.index.tz_localize("UTC").tz_convert("Europe/Lisbon").date
        grouped = day.groupby("date")["temp"].agg(n_obs="count", y="mean").reset_index()
        grouped = grouped[grouped["n_obs"] >= 6]
        if not grouped.empty:
            grouped["station_id"] = sid
            obs_frames.append(grouped[["station_id", "date", "y"]])
    if not obs_frames:
        return {}
    obs = pd.concat(obs_frames, ignore_index=True)
    q_table = load_static_q(static_q) if isinstance(static_q, (str, Path)) else static_q
    out = {}
    for lead in (1, 2):
        block = frame[frame["lead"] == lead].merge(obs, on=["station_id", "date"], how="inner")
        if block.empty:
            continue
        s = block["y"].to_numpy(dtype="float64") - block["mean"].to_numpy(dtype="float64")
        q80 = float(q_table[lead]["q80"])
        q = np.full(len(block), q80)
        is_static = float(np.mean(2.0 * q + (2.0 / ALPHA_PRIMARY) * np.maximum(np.abs(s) - q, 0.0)))
        out[f"lead{lead}"] = {"static_is": round(is_static, 4),
                              "static_q80": round(q80, 4),
                              "aci": "not implemented (A4 reported-only, no gate)",
                              "pid": "not implemented (A4 reported-only, no gate)"}
    return out


def apply_a_gates(scored, static_q):
    """A1-A3 gates; A4 IS comparators reported only (protocol §2c.8)."""
    leads = {}
    for lead in (1, 2):
        m = scored.get(f"lead{lead}")
        if not m:
            leads[f"lead{lead}"] = {"status": "no scored confirm rows", "passes_A1_A3": False}
            continue
        q80 = float(static_q[lead]["q80"])
        q90 = float(static_q[lead]["q90"])
        a1 = bool(0.76 <= m["cov"] <= 0.84 and 0.86 <= m.get("cov90", 0) <= 0.94)
        width_limit = round(1.05 * 2.0 * q80, 4)
        a2 = bool(m["width"] <= width_limit)
        bad = {sid: v["cov"] for sid, v in m["by_station"].items()
               if v["n"] >= 30 and v["cov"] < 0.65}
        a3 = not bad
        leads[f"lead{lead}"] = {
            "n": m["n"], "days": m["days"], "start": m["start"], "end": m["end"],
            "cov": m["cov"], "cov90": m.get("cov90"),
            "width": m["width"], "width_limit": width_limit,
            "is": m["is"], "is90": m.get("is90"),
            "cov_day_q10": m["cov_day_q10"], "cov_day_q90": m["cov_day_q90"],
            "oi": m["oi"], "cr": m["cr"],
            "longest_run": m["longest_run"],
            "longest_run_null95": m["longest_run_null95"],
            "A1_coverage_bands": a1,
            "A2_width_le_105pct_static": a2,
            "A3_no_station_below_065": a3,
            "A3_failing_stations": bad,
            "A4_is_comparators": "reported only (no gate)",
            "passes_A1_A3": bool(a1 and a2 and a3),
        }
    return {"leads": leads,
            "passes_all": len(leads) == 2 and all(v["passes_A1_A3"] for v in leads.values())}


def block_coverage(intervals, observed, start=CONFIRM_START, end=CONFIRM_END,
                   block_days=BLOCK_DAYS, low=TRIPWIRE_LOW, high=TRIPWIRE_HIGH):
    """Daily coverage per lead in consecutive `block_days` blocks; flag 2 consecutive misses."""
    frame = intervals.copy()
    frame["date"] = pd.to_datetime(frame["date"]).dt.date
    frame = frame[(frame["date"] >= start) & (frame["date"] <= end)]
    if frame.empty:
        return {"blocks": {}, "flagged": False}
    obs_frames = []
    for sid in sorted(frame["station_id"].unique()):
        series = observed.get(sid)
        if series is None:
            continue
        day = pd.DataFrame({"temp": series.to_numpy()}, index=pd.DatetimeIndex(series.index))
        day["date"] = day.index.tz_localize("UTC").tz_convert("Europe/Lisbon").date
        grouped = day.groupby("date")["temp"].agg(n_obs="count", y="mean").reset_index()
        grouped = grouped[grouped["n_obs"] >= 6]
        if not grouped.empty:
            grouped["station_id"] = sid
            obs_frames.append(grouped[["station_id", "date", "y"]])
    if not obs_frames:
        return {"blocks": {}, "flagged": False}
    obs = pd.concat(obs_frames, ignore_index=True)
    scored = frame.merge(obs, on=["station_id", "date"], how="inner")
    scored["covered"] = ((scored["y"] >= scored["lo80"]) & (scored["y"] <= scored["hi80"])).astype(float)
    out, flagged = {}, False
    for lead in (1, 2):
        part = scored[scored["lead"] == lead]
        blocks, consecutive = [], 0
        cursor = start
        while cursor <= end:
            stop = min(cursor + timedelta(days=block_days - 1), end)
            block = part[(part["date"] >= cursor) & (part["date"] <= stop)]
            cov = float(block["covered"].mean()) if len(block) else None
            outside = cov is not None and not (low <= cov <= high)
            consecutive = consecutive + 1 if outside else 0
            blocks.append({"start": cursor.isoformat(), "end": stop.isoformat(),
                           "n": int(len(block)), "cov": None if cov is None else round(cov, 4),
                           "outside": outside})
            if consecutive >= 2:
                flagged = True
            cursor = stop + timedelta(days=1)
        out[f"lead{lead}"] = blocks
    return {"blocks": out, "flagged": flagged,
            "band": [low, high], "block_days": block_days}


def load_2b_status(store):
    """Current 2b live-confirmation status (L1-L4 gate; promotion_ready)."""
    raw = store.get("shadow_2b/live.json")
    if raw is None:
        return {"status": "not published"}
    data = json.loads(raw)
    return {"status": data.get("status"), "cutoff": data.get("cutoff"),
            "promotion_ready": data.get("promotion_ready"),
            "gate": (data.get("primary_90d") or {}).get("gate"),
            "extension_180d": bool(data.get("extension_180d"))}


def evaluate(store, observed=None, start=CONFIRM_START, end=CONFIRM_END,
             static_q=None, ml_store=None):
    """Full confirm-window readout: intervals A1-A4, tripwire, 2b status.

    `store` is rooted at `fc/`; `ml_store` at `ml/` (defaults to store_for("ml")).
    """
    from publish import store_for
    static_q = static_q or load_static_q()
    intervals = confirm_intervals(store, start, end)
    observed = observed if observed is not None else confirm_obs(end)
    scored = score_confirm(intervals, observed, start, end)
    gates = apply_a_gates(scored, static_q)
    comp = comparator_is(intervals, observed, static_q, start, end)
    trip = block_coverage(intervals, observed, start, end)
    return {"window": {"start": start.isoformat(), "end": end.isoformat(),
                       "cutoff": CUTOFF.isoformat(), "issue_start": ISSUE_START.isoformat()},
            "interval_rows": int(len(intervals)),
            "scored": scored,
            "a_gates": gates,
            "comparators": comp,
            "tripwire": trip,
            "two_b": load_2b_status(ml_store or store_for("ml"))}


def render_report(result):
    """Markdown for docs/model/forecast-phase2c-live.md."""
    w = result["window"]
    g = result["a_gates"]["leads"]
    lines = [
        "# SkyLab Forecast — Phase 2c-A live readout",
        "",
        f"Confirm window: **{w['start']} → {w['end']}** (cutoff {w['cutoff']}; "
        f"first shipped issue {w['issue_start']}). Protocol: "
        "`docs/model/forecast-phase2b-protocol.md` §§2c.4, 2c.5, 2c.8; "
        "shifted 2 days under §2c.5 after the §2c.4 calibration-history seed (§2c.14).",
        "",
        f"Published interval rows in window: **{result['interval_rows']}**. "
        f"A1–A3 pass: **{result['a_gates']['passes_all']}**. "
        f"Tripwire (two consecutive 30-day blocks outside [0.72, 0.88]): "
        f"**{result['tripwire']['flagged']}**.",
        "",
        "| Lead | n / days | cov 80 % | cov 90 % | width / limit | IS 80 % | A1 | A2 | A3 |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for lead in (1, 2):
        m = g.get(f"lead{lead}", {})
        lines.append(
            f"| {lead} | {m.get('n', 0)} / {m.get('days', 0)} | "
            f"{m.get('cov', '—')} | {m.get('cov90', '—')} | "
            f"{m.get('width', '—')} / {m.get('width_limit', '—')} | "
            f"{m.get('is', '—')} | {m.get('A1_coverage_bands', '—')} | "
            f"{m.get('A2_width_le_105pct_static', '—')} | "
            f"{m.get('A3_no_station_below_065', '—')} |")
    lines += ["", "## A4 — IS comparators (reported only, no gate)", ""]
    for lead, item in result["comparators"].items():
        lines.append(f"- {lead}: {item}")
    lines += ["", "## 2b live confirmation (L1–L4)", ""]
    b = result["two_b"]
    lines.append(f"- status: `{b.get('status')}`, cutoff `{b.get('cutoff')}`, "
                 f"promotion_ready: **{b.get('promotion_ready')}**")
    if b.get("gate"):
        lines.append(f"- gate: `{json.dumps(b['gate'], sort_keys=True)}`")
    lines += ["", "## Tripwire blocks", ""]
    for lead, blocks in result["tripwire"]["blocks"].items():
        lines.append(f"- {lead}: " + ", ".join(
            f"{x['start']}..{x['end']} cov={x['cov']}"
            + (" OUTSIDE" if x["outside"] else "") for x in blocks))
    lines += ["", "## Decision", ""]
    if result["a_gates"]["passes_all"]:
        lines.append("- A1–A3 pass → 2c-A shipped; 2c-C display can be enabled.")
    else:
        lines.append("- A1–A3 not passed → do not ship 2c-A; investigate failures above.")
    if result["tripwire"]["flagged"]:
        lines.append("- Tripwire fired → report/review; revert to the 2c-dev static q "
                     "(`ml/artifacts_2c/static_q.json`) if confirmed.")
    lines.append("")
    return "\n".join(lines)


def main():
    args = sys.argv[1:]
    from publish import LocalStore, store_from_env
    if "--local" in args:
        local = Path(args[args.index("--local") + 1])
        store = LocalStore(local)
        ml_store = LocalStore(local / "ml")
    else:
        store = store_from_env()
        ml_store = None
    result = evaluate(store, ml_store=ml_store)
    report = render_report(result)
    print(report)
    if "--write-report" in args:
        REPORT.write_text(report, encoding="utf-8")
        print(f"wrote {REPORT}")


if __name__ == "__main__":
    main()
