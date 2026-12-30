"""Phase 2e shadow flag: ex-ante q_hat at issue time (protocol §2e.3, §2e.6).

The frozen flag (ml/artifacts_2e/flag.json + flag_lead{1,2}.txt) is applied to
the 17 B1-B3 features computed from
  (a) verified daily scores of the stored history (local dates <= issue_day - 3,
      the same cutoff as C0's bias and the 2c-A calibration), and
  (b) the forecast state of the valid local day, from the same Open-Meteo
      previous-runs payload predict.py already fetches.
`predict.py` attaches the result to the history payload as an additive `flags`
key (not displayed; `v` stays 1) so the immutable history record is the shadow
log. During the confirm window nothing is shown in the landing.

Commands (from ml/):
  uv run --no-dev python phase2e_shadow.py confirm --look 1
      -> data/2e/confirm_scores.parquet (station_id, lead, date, s, q_hat)
  uv run --no-dev python phase2e_shadow.py monitor --look 1
      -> coverage of the shadow log and q_hat distribution
  uv run --no-dev python phase2e_shadow.py parity --issue 2026-12-01
      -> live feature path vs the 2c-dev feature path on the archive (diagnostic)
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import date, timedelta
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from fetch import LAG_DAYS
from phase2c_intervals import MIN_SCORES, WINDOW_DAYS, daily_forecast, daily_scores, local_day

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "artifacts_2e"
FLAG = ARTIFACTS / "flag.json"
CONFIRM_START = date(2027, 1, 16)
CONFIRM_END = date(2027, 4, 15)
CUTOFF = date(2027, 4, 18)
B2_MIN_HOURS = 6
B2_FEATURES = ["b2_bias_abs", "b2_n_h", "b2_bias_missing", "b2_wind", "b2_cloud",
               "b2_rh", "b2_jumpiness", "b2_doy_sin", "b2_doy_cos"]
CONFIRM_COLUMNS = ["station_id", "lead", "date", "s", "q_hat"]


def load_frozen(artifacts=ARTIFACTS):
    """Frozen tau, q_ref, feature order and the two boosters."""
    artifacts = Path(artifacts)
    art = json.loads((artifacts / "flag.json").read_text(encoding="utf-8"))
    boosters = {lead: lgb.Booster(model_file=str(artifacts / f"flag_lead{lead}.txt"))
                for lead in (1, 2)}
    return {
        "features": list(art["frozen_model"]["features"]),
        "tau": {int(k.replace("lead", "")): float(v) for k, v in art["tau"].items()},
        "q_ref": {int(k.replace("lead", "")): float(v) for k, v in art["q_ref"].items()},
        "boosters": boosters,
    }


def b1_b3_features(scores, lead, cutoff, station_ids, q0):
    """B1 (verified-score memory) and B3 (cross-station day factor) per station.

    Replicates `phase2c_ceiling.build_features` for one lead and one cutoff.
    `scores` must already be restricted to verified local dates (<= cutoff).
    Returns {station_id: {feature: value}}.
    """
    lead_scores = scores[scores["lead"] == lead] if scores is not None and len(scores) else None
    if lead_scores is not None and len(lead_scores):
        by_day = {d: dict(zip(g["station_id"], g["s"])) for d, g in lead_scores.groupby("date")}
        by_station = {sid: dict(zip(g["date"], g["s"]))
                      for sid, g in lead_scores.groupby("station_id")}
    else:
        by_day, by_station = {}, {}
    pooled_last = by_day.get(cutoff, {})
    loo3 = cutoff - timedelta(days=3)
    pooled3 = by_day.get(loo3, {})
    rows = {}
    for sid in station_ids:
        hist = by_station.get(sid, {})
        recent = sorted(d for d in hist if d <= cutoff)
        lag = [hist.get(cutoff - timedelta(days=k), q0) for k in (0, 1, 2)]
        last7 = [hist[d] for d in recent[-7:]]
        miss_run = 0
        for k in range(3):
            value = hist.get(cutoff - timedelta(days=k))
            if value is not None and value > q0:
                miss_run += 1
            else:
                break
        others = [v for k, v in pooled_last.items() if k != sid]
        others3 = [v for k, v in pooled3.items() if k != sid]
        loo_last = (float(np.mean(others)) if others
                    else float(np.mean(list(pooled_last.values()) or [q0])))
        loo_change = loo_last - (float(np.mean(others3)) if others3 else loo_last)
        rows[sid] = {
            "b1_s_lag1": float(lag[0]), "b1_s_lag2": float(lag[1]),
            "b1_s_lag3": float(lag[2]),
            "b1_s_7d": float(np.mean(last7)) if last7 else q0,
            "b1_pooled_last": loo_last, "b1_miss_run": float(miss_run),
            "b3_loo_last": loo_last, "b3_loo_3d_change": loo_change,
        }
    return rows


def b2_daily(hourly, min_hours=B2_MIN_HOURS):
    """Live equivalent of `phase2c_ceiling.daily_b2` for fetched hourly rows.

    hourly: station_id, lead, valid_time, bias_30d_hour, n_h, bias_missing,
    gfs_wind_speed, gfs_cloud, gfs_rh, jumpiness (one row per valid hour).
    Returns one row per station x lead x local day with >= min_hours hours.
    """
    frame = hourly.copy()
    frame["date"] = local_day(frame["valid_time"])
    frame["bias_abs"] = frame["bias_30d_hour"].abs()
    frame["bias_missing"] = frame["bias_missing"].astype("float64")
    agg = frame.groupby(["station_id", "lead", "date"]).agg(
        n=("gfs_rh", "count"),
        b2_bias_abs=("bias_abs", "mean"),
        b2_n_h=("n_h", "mean"),
        b2_bias_missing=("bias_missing", "mean"),
        b2_wind=("gfs_wind_speed", "mean"),
        b2_cloud=("gfs_cloud", "mean"),
        b2_rh=("gfs_rh", "mean"),
        b2_jumpiness=("jumpiness", "mean"),
    ).reset_index()
    agg = agg[agg["n"] >= min_hours].drop(columns="n")
    if agg.empty:
        for name in B2_FEATURES[-2:]:
            agg[name] = pd.Series(dtype="float64")
        return agg
    doy = pd.to_datetime(agg["date"]).dt.day_of_year.to_numpy()
    agg["b2_doy_sin"] = np.sin(2.0 * math.pi * doy / 365.25)
    agg["b2_doy_cos"] = np.cos(2.0 * math.pi * doy / 365.25)
    return agg


def _verified_n(scores, lead, cutoff, window=WINDOW_DAYS):
    """Scores in the rolling verified window (same rule as 2c-A calibration)."""
    if scores is None or not len(scores):
        return 0
    part = scores[scores["lead"] == lead]
    dates = sorted(d for d in part["date"].unique() if d <= cutoff)
    if not dates:
        return 0
    window_dates = dates[-window:]
    return int(part[part["date"].isin(window_dates)]["s"].notna().sum())


def build_flags(issue_day, payload, hourly_by_station, scores, frozen):
    """q_hat and flag rows for the daily-mean rows of a payload (shadow log).

    payload: the history payload being built (uses its `stations` rows only for
    the (station, lead, local date) keys, via the same daily_forecast grouping
    as the intervals). hourly_by_station: {sid: frame with the B2 source
    columns for all fetched valid hours}. scores: verified daily scores
    (station_id, lead, date, s); rows after the cutoff are ignored.
    A lead is logged only when its verified 30-day window has >= MIN_SCORES
    scores (the 2c-A availability rule, and the dev row-inclusion rule).
    Returns a list of {station_id, lead, date, q_hat, flagged}.
    """
    daily = daily_forecast(payload["stations"])
    if daily.empty:
        return []
    frames = []
    for sid, frame in hourly_by_station.items():
        part = frame.copy()
        part["station_id"] = sid
        frames.append(part)
    hourly = pd.concat(frames, ignore_index=True)
    b2 = b2_daily(hourly)
    b2_map = {(str(r.station_id), int(r.lead), r.date): r for r in b2.itertuples(index=False)}
    station_ids = sorted(daily["station_id"].astype(str).unique())
    cache = {}
    rows = []
    for r in daily.itertuples(index=False):
        sid, lead, day = str(r.station_id), int(r.lead), r.date
        cutoff = day - timedelta(days=lead + LAG_DAYS)
        key = (lead, cutoff)
        if key not in cache:
            verified = (scores[scores["date"] <= cutoff]
                        if scores is not None and len(scores) else scores)
            n_verified = _verified_n(verified, lead, cutoff)
            cache[key] = (None if n_verified < MIN_SCORES else
                          b1_b3_features(verified, lead, cutoff, station_ids,
                                         frozen["q_ref"][lead]))
        if cache[key] is None:
            continue
        feats = dict(cache[key][sid])
        b2_row = b2_map.get((sid, lead, day))
        for name in B2_FEATURES:
            value = getattr(b2_row, name) if b2_row is not None else None
            feats[name] = float(value) if value is not None and not pd.isna(value) else np.nan
        x = np.array([[feats.get(name, np.nan) for name in frozen["features"]]],
                     dtype="float64")
        q_hat = round(float(np.clip(frozen["boosters"][lead].predict(x)[0], 0.0, 3.0)), 4)
        rows.append({"station_id": sid, "lead": lead, "date": day.isoformat(),
                     "q_hat": q_hat, "flagged": bool(q_hat >= frozen["tau"][lead])})
    rows.sort(key=lambda item: (item["station_id"], item["lead"], item["date"]))
    return rows


# ---- confirm window: logged q_hat + verified s ------------------------------

def _history_payloads(store, first_issue, last_issue):
    out = []
    for name in sorted(store.ls("history")):
        if not name.endswith(".json"):
            continue
        issue = name[:-5]
        if not (first_issue.isoformat() <= issue <= last_issue.isoformat()):
            continue
        raw = store.get(f"history/{name}")
        if raw is None:
            continue
        out.append((issue, json.loads(raw)))
    return out


def confirm_frame(payloads, observed, start=CONFIRM_START, end=CONFIRM_END):
    """Join logged q_hat (payload `flags`) with verified s on the confirm window."""
    flags, hourly = [], []
    for _, payload in payloads:
        flags.extend(payload.get("flags") or [])
        rows = payload.get("stations") or []
        if rows:
            frame = pd.DataFrame(rows)
            if "id" in frame.columns:
                frame["station_id"] = frame["id"]
            hourly.append(frame[["station_id", "lead", "valid_time", "temp"]])
    if not flags or not hourly:
        return pd.DataFrame(columns=CONFIRM_COLUMNS)
    log = pd.DataFrame(flags)
    log["date"] = pd.to_datetime(log["date"]).dt.date
    log = log[(log["date"] >= start) & (log["date"] <= end)]
    if log.empty:
        return pd.DataFrame(columns=CONFIRM_COLUMNS)
    rows = pd.concat(hourly, ignore_index=True)
    rows["valid_time"] = pd.to_datetime(rows["valid_time"])
    rows = rows.drop_duplicates(subset=["station_id", "lead", "valid_time"])
    scores = daily_scores(rows[["station_id", "lead", "valid_time", "temp"]], observed)
    merged = log.merge(scores[["station_id", "lead", "date", "s"]],
                       on=["station_id", "lead", "date"], how="inner")
    merged = merged[["station_id", "lead", "date", "s", "q_hat"]].copy()
    merged["date"] = merged["date"].astype(str)
    return merged.sort_values(["lead", "date", "station_id"]).reset_index(drop=True)


def load_obs(start=CONFIRM_START, end=CUTOFF):
    """GHCNh observations for the confirm window (cached under data/live/ghcnh)."""
    import httpx

    from dataset import load_observations
    from fetch import GHCNH, get, load_stations, save
    from predict import LIVE

    years = sorted({start.year, end.year})
    observed = {}
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        for station in load_stations():
            sid = station["ghcn_id"]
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


def run_confirm(store, cutoff=CUTOFF, start=CONFIRM_START, end=CONFIRM_END, out=None,
                observed=None):
    """Build the confirm scores parquet from the shadow log + GHCNh."""
    first_issue = start - timedelta(days=2)
    payloads = _history_payloads(store, first_issue, cutoff)
    if observed is None:
        observed = load_obs(start, cutoff)
    frame = confirm_frame(payloads, observed, start, end)
    if out is not None:
        out = Path(out)
        out.parent.mkdir(parents=True, exist_ok=True)
        frame.to_parquet(out, index=False)
    return frame, payloads


def monitor(store, start=CONFIRM_START, end=CONFIRM_END):
    """Coverage and q_hat distribution of the shadow log (diagnostic)."""
    payloads = _history_payloads(store, start - timedelta(days=2), end)
    flags, issues_with_flags = [], 0
    for issue, payload in payloads:
        items = payload.get("flags") or []
        if items:
            issues_with_flags += 1
        for item in items:
            flags.append({**item, "issue": issue})
    out = {"issues": len(payloads), "issues_with_flags": issues_with_flags,
           "flag_rows": len(flags), "start": start.isoformat(), "end": end.isoformat()}
    if not flags:
        return out
    frame = pd.DataFrame(flags)
    frame["date"] = pd.to_datetime(frame["date"]).dt.date
    frame = frame[(frame["date"] >= start) & (frame["date"] <= end)]
    out["rows"] = int(len(frame))
    out["dates"] = int(frame["date"].nunique())
    out["dates_with_19_stations"] = int(
        (frame.groupby("date")["station_id"].nunique() >= 19).sum())
    out["leads"] = {}
    for lead in (1, 2):
        block = frame[frame["lead"] == lead]
        if block.empty:
            continue
        out["leads"][f"lead{lead}"] = {
            "rows": int(len(block)),
            "flagged_share": round(float(block["flagged"].mean()), 4),
            "q_hat_mean": round(float(block["q_hat"].mean()), 4),
            "q_hat_max": round(float(block["q_hat"].max()), 4),
        }
    return out


def parity(issue_day, artifacts=ARTIFACTS):
    """Live feature path vs the 2c-dev path on the local archive (diagnostic).

    Rebuilds the issue-time inputs for `issue_day` from the 2c-dev archive
    (data/raw/openmeteo + data/raw/ghcnh, 35 past days + 3 days, the same
    window predict.py fetches), runs station_hourly -> b2_daily and
    b1_b3_features, and compares the 17 features and the frozen q_hat against
    phase2e_flag's dev frame (build_features + daily_b2).

    Known train/serve skew: dev B2 means were averaged over the hours that had
    an observation on the valid day (12-15 h/day for 13 of the 19 stations),
    while the live path cannot know future observations and averages over all
    forecast hours. `max_feature_abs_diff` is measured on the dev hour subset
    (obs present) to validate the logic; `skew_*` reports the all-hours gap.
    """
    from dataset import load_forecast, load_observations
    from fetch import RAW, load_stations
    from phase2c_intervals import DEV_END, dev_scores
    from phase2e_flag import dev_frame
    from predict import forecast_days, station_hourly

    issue_day = date.fromisoformat(issue_day) if isinstance(issue_day, str) else issue_day
    frozen = load_frozen(artifacts)
    scores_all = dev_scores(date(2026, 4, 1), DEV_END)
    frame, q_ref, _ = dev_frame()
    start = pd.Timestamp(issue_day) - pd.Timedelta(days=35)
    end = pd.Timestamp(issue_day) + pd.Timedelta(days=3)
    hourly_frames, payload_rows = [], {}
    for station in load_stations():
        sid = station["ghcn_id"]
        observed = load_observations([RAW / "ghcnh" / f"{sid}_2026.parquet"])
        forecast = load_forecast(RAW / "openmeteo" / f"{sid}.json")
        forecast = forecast[(forecast["valid_time"] >= start)
                            & (forecast["valid_time"] < end)].reset_index(drop=True)
        full = station_hourly(station, observed, forecast, issue_day)
        full["obs_present"] = full["obs_temp"].notna()
        hourly_frames.append(full.assign(station_id=sid))
        payload_rows[sid] = forecast_days(full, issue_day)
    hourly = pd.concat(hourly_frames, ignore_index=True)
    live_b2 = b2_daily(hourly)
    live_b2_map = {(str(r.station_id), int(r.lead), r.date): r
                   for r in live_b2.itertuples(index=False)}
    subset_b2 = b2_daily(hourly[hourly["obs_present"]])
    subset_map = {(str(r.station_id), int(r.lead), r.date): r
                  for r in subset_b2.itertuples(index=False)}
    payload = {"stations": [
        {"id": sid, "lead": int(r.lead), "valid_time": r.valid_time.strftime("%Y-%m-%dT%H:%M"),
         "temp": float(r.temp)}
        for sid, part in payload_rows.items()
        for r in part.itertuples(index=False)]}
    dates = sorted(daily_forecast(payload["stations"])["date"].unique())
    diffs, skew_diffs, q_subset, q_live, q_dev = [], [], [], [], []
    b1_cols = ["b1_s_lag1", "b1_s_lag2", "b1_s_lag3", "b1_s_7d", "b1_pooled_last",
               "b1_miss_run", "b3_loo_last", "b3_loo_3d_change"]
    for lead in (1, 2):
        for d in dates:
            cutoff = d - timedelta(days=lead + LAG_DAYS)
            live_b1 = b1_b3_features(scores_all[scores_all["date"] <= cutoff], lead,
                                     cutoff, sorted(payload_rows), q_ref[lead])
            for sid in sorted(payload_rows):
                dev = frame[(frame["station_id"] == sid) & (frame["lead"] == lead)
                            & (frame["date"] == d)]
                if dev.empty:
                    continue
                dev = dev.iloc[0]
                base = dict(live_b1[sid])
                for name in B2_FEATURES:
                    base[name] = np.nan
                sub_row = subset_map.get((sid, lead, d))
                all_row = live_b2_map.get((sid, lead, d))
                sub = dict(base)
                allh = dict(base)
                for name in B2_FEATURES:
                    for target, row in ((sub, sub_row), (allh, all_row)):
                        value = getattr(row, name) if row is not None else None
                        target[name] = (float(value) if value is not None and not pd.isna(value)
                                        else np.nan)
                for name in frozen["features"]:
                    b = float(dev[name])
                    a = sub.get(name, np.nan)
                    diffs.append(0.0 if (pd.isna(a) and pd.isna(b)) else abs(a - b))
                    c = allh.get(name, np.nan)
                    skew_diffs.append(0.0 if (pd.isna(c) and pd.isna(b)) else abs(c - b))
                def q_of(feats):
                    x = np.array([[feats.get(n, np.nan) for n in frozen["features"]]])
                    return float(np.clip(frozen["boosters"][lead].predict(x)[0], 0, 3))
                q_subset.append(q_of(sub))
                q_live.append(q_of(allh))
                q_dev.append(q_of({n: float(dev[n]) for n in frozen["features"]}))
    q_subset, q_live, q_dev = map(np.asarray, (q_subset, q_live, q_dev))
    return {"issue": issue_day.isoformat(), "rows": int(len(q_subset)),
            "max_feature_abs_diff_dev_hours": float(np.max(diffs)) if diffs else None,
            "max_q_hat_abs_diff_dev_hours": (float(np.max(np.abs(q_subset - q_dev)))
                                             if len(q_subset) else None),
            "skew_all_hours": {
                "max_feature_abs_diff": float(np.max(skew_diffs)) if skew_diffs else None,
                "mean_abs_q_hat_diff": float(np.mean(np.abs(q_live - q_dev))) if len(q_live) else None,
                "max_abs_q_hat_diff": float(np.max(np.abs(q_live - q_dev))) if len(q_live) else None,
                "q_hat_corr": (round(float(np.corrcoef(q_live, q_dev)[0, 1]), 4)
                               if len(q_live) > 1 else None),
            }}


def main():
    from phase2e_flag import look_window

    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd")
    cf = sub.add_parser("confirm")
    cf.add_argument("--look", type=int, default=1, choices=(1, 2, 3))
    cf.add_argument("--out", default=str(ROOT / "data" / "2e" / "confirm_scores.parquet"))
    mon = sub.add_parser("monitor")
    mon.add_argument("--look", type=int, default=1, choices=(1, 2, 3))
    par = sub.add_parser("parity")
    par.add_argument("--issue", required=True)
    args = ap.parse_args()
    if args.cmd == "parity":
        print(json.dumps(parity(args.issue), indent=1))
        return
    from publish import store_from_env
    store = store_from_env()
    if args.cmd == "confirm":
        start, end, cutoff = look_window(args.look)
        frame, payloads = run_confirm(store, cutoff=cutoff, start=start, end=end,
                                      out=Path(args.out))
        print(json.dumps({"look": args.look, "window": [start.isoformat(), end.isoformat()],
                          "issues": len(payloads), "rows": int(len(frame)),
                          "days": int(frame["date"].nunique()) if len(frame) else 0,
                          "out": args.out}, indent=1))
        return
    start, end, _ = look_window(args.look)
    print(json.dumps(monitor(store, start=start, end=end), indent=1))


if __name__ == "__main__":
    main()
