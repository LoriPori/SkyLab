"""Dormant C4 promotion cutover (protocol Part I §9, Part II §2c.9).

Inert unless BOTH conditions hold:
  1. `ml/shadow_2b/live.json` has `promotion_ready: true` (2b L1-L4 passed), and
  2. `--execute` is passed explicitly.

`cutover --date D [--execute]`:
  - reads the C4/C0 shadow issue for D (`ml/shadow_2b/history/<D>.parquet`);
  - publishes the first C4 point forecast to `fc/history/<D>.json` and
    `fc/latest.json` with additive `"model": "C2@D"` and NO `intervals`
    (30-day warm-up under §2c.9); earlier history stays keyed `C0`;
  - writes `ml/shadow_2b/cutover.json` with the gate snapshot, cutover day,
    model key and `intervals_resume = D + 30 days`.

`revert-check` evaluates the 2b revert rule on the first 90 days after cutover
(either lead > 2 % worse than C0 on pooled MAE); `revert --execute` records the
reversion in `cutover.json`.

Daily serving after cutover is NOT changed by this script: once the cutover is
executed, the daily forecast job must be switched to C4 serving (and the
interval rule restarted under `C2@D` after the warm-up) in a separate, visible
change on the readout day.

Usage (from ml/):
  uv run --no-dev python cutover_c4.py                       # dry-run plan
  uv run --no-dev python cutover_c4.py --date 2027-03-28 --execute
  uv run --no-dev python cutover_c4.py revert-check
  uv run --no-dev python cutover_c4.py revert --reason 'L1 regression' --execute
"""
from __future__ import annotations

import io
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from fetch import load_stations
from phase2b_shadow import CUTOFF_90, evaluate_live, _load_history
from publish import StorageError, store_for, store_from_env

CUTOVER_KEY = "shadow_2b/cutover.json"
LIVE_KEY = "shadow_2b/live.json"
WARMUP_DAYS = 30
REVERT_WINDOW_DAYS = 90
REVERT_THRESHOLD = 0.02


def _day(value):
    return date.fromisoformat(value) if isinstance(value, str) else value


def load_live(ml_store):
    raw = ml_store.get(LIVE_KEY)
    return json.loads(raw) if raw else None


def load_cutover(ml_store):
    raw = ml_store.get(CUTOVER_KEY)
    return json.loads(raw) if raw else None


def assert_promotion(live):
    """Hard gate: no cutover unless 2b L1-L4 passed and the readout is published."""
    if not live or not live.get("promotion_ready"):
        raise SystemExit("2b promotion_ready is false; cutover is not permitted")
    if live.get("status") != "readout":
        raise SystemExit(f"2b status is {live.get('status')!r}; expected 'readout'")
    cutoff = _day(live.get("cutoff", "1900-01-01"))
    if cutoff < CUTOFF_90:
        raise SystemExit("2b cutoff precedes the 90-day readout")
    return live


def shadow_frame(ml_store, day):
    raw = ml_store.get(f"shadow_2b/history/{day.isoformat()}.parquet")
    if raw is None:
        raise SystemExit(f"missing shadow issue {day.isoformat()}; run phase2b_shadow.py first")
    return pd.read_parquet(io.BytesIO(raw))


def build_payload(frame, day, stations=None, generated_at=None):
    """Shadow C4 rows -> the additive fc/latest.json contract (v stays 1)."""
    stations = stations or load_stations()
    meta = {s["ghcn_id"]: s for s in stations}
    rows = []
    for row in frame.sort_values(["lead", "valid_time"]).itertuples(index=False):
        sid = str(row.station_id)
        s = meta.get(sid)
        if s is None:
            continue
        bias = None if pd.isna(row.bias_30d_hour) else round(float(row.bias_30d_hour), 2)
        rows.append({
            "id": sid, "name": s["name"],
            "lat": float(s["lat"]), "lon": float(s["lon"]),
            "lead": int(row.lead),
            "valid_time": pd.Timestamp(row.valid_time).strftime("%Y-%m-%dT%H:%M"),
            "gfs": round(float(row.gfs_temp), 2), "bias": bias,
            "temp": round(float(row.c4_temp), 2), "fallback": bias is None,
        })
    if not rows:
        raise SystemExit("no C4 rows for cutover")
    generated = generated_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"v": 1, "issue": day.isoformat(), "generated_at": generated,
            "method": "C4", "model": f"C2@{day.isoformat()}",
            "leads": [1, 2], "stations": rows}


def plan(fc_store, ml_store, day):
    """Describe the cutover without writing anything."""
    live = load_live(ml_store)
    cutover = load_cutover(ml_store)
    res = {"day": day.isoformat(), "model_key": f"C2@{day.isoformat()}",
           "promotion_ready": bool(live and live.get("promotion_ready")),
           "live_cutoff": live.get("cutoff") if live else None,
           "existing_cutover": cutover,
           "intervals_resume": (day + timedelta(days=WARMUP_DAYS)).isoformat(),
           "history_exists": fc_store.get(f"history/{day.isoformat()}.json") is not None}
    if live:
        res["gate"] = (live.get("primary_90d") or {}).get("gate")
        if res["promotion_ready"] and live.get("status") == "readout":
            frame = shadow_frame(ml_store, day)
            res["shadow_rows"] = int(len(frame))
            res["stations"] = int(frame["station_id"].nunique())
    return res


def execute(fc_store, ml_store, day):
    """Publish the first C4 issue and the cutover record (requires L1-L4)."""
    live = assert_promotion(load_live(ml_store))
    if load_cutover(ml_store):
        raise SystemExit("cutover already recorded; refusing to overwrite")
    frame = shadow_frame(ml_store, day)
    payload = build_payload(frame, day)
    body = (json.dumps(payload, separators=(",", ":")) + "\n").encode()
    key = f"history/{day.isoformat()}.json"
    try:
        fc_store.put(key, body, cache="31536000", upsert=False)
    except StorageError as error:
        raise SystemExit(f"refusing to overwrite {key}: {error}") from error
    fc_store.put("latest.json", body, cache="300", upsert=True)
    record = {"cutover_day": day.isoformat(), "model_key": f"C2@{day.isoformat()}",
              "previous_model": "C0", "intervals_resume": (day + timedelta(days=WARMUP_DAYS)).isoformat(),
              "live_cutoff": live.get("cutoff"),
              "gate": (live.get("primary_90d") or {}).get("gate"),
              "revert_threshold": REVERT_THRESHOLD, "revert_window_days": REVERT_WINDOW_DAYS,
              "reverted": False,
              "created": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    ml_store.put(CUTOVER_KEY, (json.dumps(record, indent=1) + "\n").encode(),
                 content_type="application/json", cache="300", upsert=False)
    return record


def revert_check(ml_store, cutover, window_days=REVERT_WINDOW_DAYS,
                 threshold=REVERT_THRESHOLD):
    """First `window_days` after cutover: revert if either lead > threshold worse than C0."""
    day = _day(cutover["cutover_day"])
    rows = _load_history(ml_store)
    if rows.empty:
        return {"rows": 0, "revert": False, "reason": "no shadow history"}
    rows = rows[pd.to_datetime(rows["valid_time"]).dt.date <= day + timedelta(days=window_days)]
    res = evaluate_live(rows, day + timedelta(days=window_days), threshold)
    skill = {lead: 1 - item["mae_c4"] / item["mae_c0"]
             for lead, item in res["leads"].items() if item.get("mae_c0")}
    bad = {lead: round(v, 4) for lead, v in skill.items() if v < -threshold}
    return {"rows": int(res["rows"]), "skill": skill, "revert": bool(bad),
            "worse_leads": bad, "threshold": threshold}


def revert(ml_store, reason, check=None):
    """Close the cutover record (does not itself rewrite fc/history)."""
    record = load_cutover(ml_store)
    if not record:
        raise SystemExit("no cutover record")
    record["reverted"] = True
    record["reverted_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    record["revert_reason"] = reason
    if check:
        record["revert_check"] = check
    ml_store.put(CUTOVER_KEY, (json.dumps(record, indent=1) + "\n").encode(),
                 content_type="application/json", cache="300", upsert=True)
    return record


def main():
    args = sys.argv[1:]
    command = "cutover"
    if args and args[0] in ("plan", "cutover", "revert-check", "revert"):
        command = args.pop(0)
    execute_flag = "--execute" in args
    fc_store = store_from_env()
    ml_store = store_for("ml")
    if command == "plan":
        day = _day(args[args.index("--date") + 1]) if "--date" in args else date.today()
        print(json.dumps(plan(fc_store, ml_store, day), indent=1))
        return
    if command == "cutover":
        day = _day(args[args.index("--date") + 1]) if "--date" in args else date.today()
        if not execute_flag:
            print(json.dumps(plan(fc_store, ml_store, day), indent=1))
            print("DRY RUN: pass --execute to publish the first C4 issue")
            return
        print(json.dumps(execute(fc_store, ml_store, day), indent=1))
        return
    if command == "revert-check":
        cutover = load_cutover(ml_store)
        if not cutover:
            raise SystemExit("no cutover record")
        print(json.dumps(revert_check(ml_store, cutover), indent=1))
        return
    reason = args[args.index("--reason") + 1] if "--reason" in args else "2b revert rule"
    if not execute_flag:
        print("DRY RUN: pass --execute to record the reversion:", reason)
        return
    print(json.dumps(revert(ml_store, reason), indent=1))


if __name__ == "__main__":
    main()
