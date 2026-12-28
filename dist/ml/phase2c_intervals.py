"""Phase 2c-A — rolling 30-day conformal intervals for the daily mean.

Protocol: docs/model/forecast-phase2b-protocol.md, Part II (2c.4, 2c.5, 2c.8).
The rule is a pure function of verified history at issue time:

    unit    station x lead x local day (Europe/Lisbon)
    y       daily mean of observed hourly temperatures on the valid date
    y_hat   daily mean of the 24 C0 hourly values (gfs + bias_30d_hour,
            fallback -> gfs) for the same date and lead
    e = y - y_hat,  s = |e|
    q_{t,lead} = ceil((n + 1) * (1 - alpha))-th smallest of the n scores in
                 the 30 most recent verified days at issue time, pooled over
                 the 19 stations (n <= 570)
    interval = [y_hat - q, y_hat + q]
    no interval if n < 300

alpha = 0.2 primary, 0.1 secondary. No station scaling, no recursion.
Verified days at issue t are those with local date <= t - LAG_DAYS (3 days);
only days with an observation at the issue time enter the window, so a longer
real-world GHCNh lag simply shortens the window's end.

Amendment logged in protocol §2c.14 (2026-12-26, before the first confirm
issue): GHCNh 2026 reports 14 of the 19 stations only every three hours
(~8 values/day) in the confirm window, so the protocol's ">= 18 valid hours"
for the observed daily mean leaves 5 stations and n ~ 151 < 300 — no interval
could ever be published. The observed daily mean therefore requires >= 6
valid hours (75 % of the 8 three-hourly reports); the forecast side keeps
>= 18 valid hours of 24. The frozen 2c-dev static q for A2/revert is computed
on the same target (freeze-static), not taken from the hourly exploratory
table in §2c.2.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from fetch import LAG_DAYS, RAW, ROOT, load_stations

WINDOW_DAYS = 30
MIN_SCORES = 300
MIN_OBS_HOURS = 6          # amendment 2026-12-26 (protocol §2c.4 said 18)
MIN_FORECAST_HOURS = 18
ALPHA_PRIMARY = 0.2
ALPHA_SECONDARY = 0.1
LEADS = (1, 2)
LISBON = "Europe/Lisbon"
DEV_START = date(2026, 7, 1)
DEV_END = date(2026, 12, 21)
ARTIFACTS = ROOT / "artifacts_2c"
STATIC_Q = ARTIFACTS / "static_q.json"
INTERVAL_COLUMNS = ["station_id", "lead", "date", "mean", "lo80", "hi80",
                    "lo90", "hi90"]


def order_statistic(scores, alpha):
    """Finite-sample conformal order statistic: k = ceil((n+1)(1-alpha))."""
    values = np.asarray(scores, dtype="float64")
    values = values[~np.isnan(values)]
    n = len(values)
    if n == 0:
        return None
    k = min(n, math.ceil((n + 1) * (1.0 - alpha)))
    return float(np.partition(values, k - 1)[k - 1])


def local_day(index):
    """UTC timestamps -> local calendar dates (Europe/Lisbon)."""
    stamps = pd.DatetimeIndex(index)
    if stamps.tz is None:
        stamps = stamps.tz_localize("UTC")
    return stamps.tz_convert(LISBON).date


def daily_observed(series, min_hours=MIN_OBS_HOURS):
    """Hourly observed series (UTC index) -> daily mean per local day."""
    if series is None or len(series) == 0:
        return pd.DataFrame(columns=["date", "y", "n_obs"])
    frame = pd.DataFrame({"temp": pd.to_numeric(pd.Series(series)).to_numpy()},
                         index=pd.DatetimeIndex(series.index))
    frame["date"] = local_day(frame.index)
    grouped = frame.groupby("date")["temp"].agg(n_obs="count", y="mean")
    grouped = grouped[grouped["n_obs"] >= min_hours]
    return grouped.reset_index()


def daily_forecast(rows, min_hours=MIN_FORECAST_HOURS):
    """Hourly C0 rows -> daily mean per station, lead and local day."""
    frame = pd.DataFrame(rows)
    if frame.empty:
        return pd.DataFrame(columns=["station_id", "lead", "date", "n_fc", "mean"])
    sid = frame["station_id"] if "station_id" in frame.columns else frame["id"]
    out = pd.DataFrame({
        "station_id": np.asarray(sid),
        "lead": pd.to_numeric(frame["lead"]).astype(int).to_numpy(),
        "valid_time": pd.to_datetime(frame["valid_time"]).to_numpy(),
        "temp": pd.to_numeric(frame["temp"]).to_numpy(),
    })
    out["date"] = local_day(out["valid_time"])
    grouped = out.groupby(["station_id", "lead", "date"])["temp"].agg(
        n_fc="count", mean="mean").reset_index()
    return grouped[grouped["n_fc"] >= min_hours]


def daily_scores(rows, observed):
    """Join daily forecast means with observed daily means -> scores s=|e|."""
    forecast = daily_forecast(rows)
    if forecast.empty:
        return pd.DataFrame(columns=["station_id", "lead", "date", "y", "mean", "e", "s"])
    frames = []
    for sid, series in observed.items():
        day = daily_observed(series)
        if day.empty:
            continue
        day["station_id"] = sid
        frames.append(day[["station_id", "date", "y", "n_obs"]])
    if not frames:
        return pd.DataFrame(columns=["station_id", "lead", "date", "y", "mean", "e", "s"])
    obs = pd.concat(frames, ignore_index=True)
    merged = forecast.merge(obs, on=["station_id", "date"], how="inner")
    merged["e"] = merged["y"] - merged["mean"]
    merged["s"] = merged["e"].abs()
    return merged[["station_id", "lead", "date", "y", "mean", "e", "s"]]


def verified_window(scores, cutoff, window=WINDOW_DAYS):
    """The `window` most recent verified local dates <= cutoff with a score."""
    if scores is None or scores.empty:
        return pd.DataFrame(columns=["station_id", "lead", "date", "y", "mean", "e", "s"])
    dates = sorted(d for d in scores["date"].unique() if d <= cutoff)
    return scores[scores["date"].isin(dates[-window:])]


def calibrate_for_issue(scores, issue_day, lag=LAG_DAYS):
    """Pooled q per lead at issue time; None when n < MIN_SCORES."""
    cutoff = issue_day - timedelta(days=lag)
    out = {}
    for lead in LEADS:
        lead_scores = scores[scores["lead"] == lead] if not scores.empty else scores
        window = verified_window(lead_scores, cutoff)
        n = int(window["s"].notna().sum()) if not window.empty else 0
        item = {"n": n, "q80": None, "q90": None, "start": None, "end": None}
        if not window.empty:
            item["start"] = min(window["date"]).isoformat()
            item["end"] = max(window["date"]).isoformat()
        if n >= MIN_SCORES:
            item["q80"] = order_statistic(window["s"], ALPHA_PRIMARY)
            item["q90"] = order_statistic(window["s"], ALPHA_SECONDARY)
        out[lead] = item
    return out


def build_intervals(rows, calibration):
    """Today's issued hourly rows -> interval rows for fc/latest.json.

    `rows` is either the station rows of the payload (list of dicts with id,
    lead, valid_time, temp) or a {station_id: frame} mapping.
    """
    if isinstance(rows, dict):
        frames = []
        for sid, frame in rows.items():
            if frame is None or len(frame) == 0:
                continue
            part = frame.copy()
            part["station_id"] = sid
            frames.append(part)
        if not frames:
            return []
        frame = pd.concat(frames, ignore_index=True)
    else:
        frame = pd.DataFrame(rows)
    if frame.empty:
        return []
    if "station_id" not in frame.columns:
        frame["station_id"] = frame["id"]
    daily = daily_forecast(frame)
    out = []
    for row in daily.itertuples(index=False):
        cal = calibration.get(int(row.lead)) or {}
        q80, q90 = cal.get("q80"), cal.get("q90")
        if q80 is None or q90 is None:
            continue
        mean = round(float(row.mean), 2)
        out.append({
            "station_id": str(row.station_id),
            "lead": int(row.lead),
            "date": row.date.isoformat(),
            "mean": mean,
            "lo80": round(mean - float(q80), 2),
            "hi80": round(mean + float(q80), 2),
            "lo90": round(mean - float(q90), 2),
            "hi90": round(mean + float(q90), 2),
        })
    out.sort(key=lambda r: (r["station_id"], r["lead"], r["date"]))
    return out


def calibration_from_store(store, day, observed, extra=6):
    """Read stored forecast history and compute q for issue `day`."""
    from verify import rows_from_history
    rows = rows_from_history(store, day, extra=extra)
    scores = daily_scores(rows, observed)
    return calibrate_for_issue(scores, day), scores


def intervals_from_history(store, day):
    """Published interval rows from the stored history files in the window."""
    earliest = (day - timedelta(days=WINDOW_DAYS + LAG_DAYS + 1)).isoformat()
    frames = []
    for name in store.ls("history"):
        if not name.endswith(".json"):
            continue
        issue = name[:-5]
        if not (earliest <= issue <= day.isoformat()):
            continue
        raw = store.get(f"history/{name}")
        if raw is None:
            continue
        payload = json.loads(raw)
        items = payload.get("intervals")
        if not items:
            continue
        frame = pd.DataFrame(items)
        if frame.empty:
            continue
        frame["issue"] = payload.get("issue", issue)
        frames.append(frame)
    if not frames:
        return pd.DataFrame(columns=INTERVAL_COLUMNS + ["issue"])
    out = pd.concat(frames, ignore_index=True)
    out["date"] = pd.to_datetime(out["date"]).dt.date
    for column in ("lead", "mean", "lo80", "hi80", "lo90", "hi90"):
        out[column] = pd.to_numeric(out[column])
    return out


def _longest_run(mask):
    best = current = 0
    for value in mask:
        current = current + 1 if value else 0
        best = max(best, current)
    return best


def _clustering_ratio(frame, observed_var, n_shuffles=1000, seed=42):
    """Var_day(cov_day) / mean Var_day under a within-station day shuffle."""
    if observed_var == 0:
        return None
    matrix = frame.pivot_table(index="date", columns="station_id",
                               values="covered", aggfunc="mean")
    values = matrix.to_numpy(dtype="float64")
    rng = np.random.default_rng(seed)
    null_vars = []
    for _ in range(n_shuffles):
        shuffled = values.copy()
        for column in range(shuffled.shape[1]):
            series = shuffled[:, column]
            mask = ~np.isnan(series)
            series[mask] = rng.permutation(series[mask])
            shuffled[:, column] = series
        null_vars.append(float(np.var(np.nanmean(shuffled, axis=1))))
    null_var = float(np.mean(null_vars))
    return observed_var / null_var if null_var > 0 else None


def interval_metrics(frame, alpha=ALPHA_PRIMARY, n_shuffles=1000, seed=42):
    """Coverage, width, interval score and dispersion metrics for one lead.

    frame columns: date, station_id, y, lo, hi (one row per station-day).
    """
    if frame is None or len(frame) == 0:
        return None
    block = pd.DataFrame({
        "date": frame["date"].to_numpy(),
        "station_id": frame["station_id"].to_numpy(),
        "y": pd.to_numeric(frame["y"]).to_numpy(dtype="float64"),
        "lo": pd.to_numeric(frame["lo"]).to_numpy(dtype="float64"),
        "hi": pd.to_numeric(frame["hi"]).to_numpy(dtype="float64"),
    })
    y = block["y"].to_numpy()
    lo = block["lo"].to_numpy()
    hi = block["hi"].to_numpy()
    covered = ((y >= lo) & (y <= hi)).astype("float64")
    width = hi - lo
    score = width + (2.0 / alpha) * np.maximum(lo - y, 0.0) \
        + (2.0 / alpha) * np.maximum(y - hi, 0.0)
    block["covered"] = covered
    block["width"] = width
    block["is"] = score
    p = 1.0 - alpha
    daily = block.groupby("date").agg(cov=("covered", "mean"),
                                      n_day=("covered", "size")).sort_index()
    cov_day = daily["cov"].to_numpy(dtype="float64")
    n_days = len(daily)
    mean_n = float(daily["n_day"].mean()) if n_days else 0.0
    var_day = float(np.var(cov_day)) if n_days else 0.0
    oi = (var_day / (p * (1.0 - p) / mean_n)) if mean_n > 0 else None
    cr = _clustering_ratio(block, var_day, n_shuffles, seed)
    miss = cov_day < p
    longest = _longest_run(miss)
    rng = np.random.default_rng(seed)
    null_runs = [_longest_run(rng.permutation(miss)) for _ in range(n_shuffles)]
    null95 = float(np.quantile(null_runs, 0.95)) if null_runs else None
    by_station = {}
    for sid, group in block.groupby("station_id", sort=True):
        by_station[str(sid)] = {
            "n": int(len(group)),
            "cov": round(float(group["covered"].mean()), 4),
            "width": round(float(group["width"].mean()), 4),
        }
    return {
        "n": int(len(block)),
        "days": int(n_days),
        "cov": round(float(covered.mean()), 4),
        "width": round(float(width.mean()), 4),
        "is": round(float(score.mean()), 4),
        "cov_day_q10": round(float(np.quantile(cov_day, 0.10)), 4) if n_days else None,
        "cov_day_q90": round(float(np.quantile(cov_day, 0.90)), 4) if n_days else None,
        "oi": round(float(oi), 3) if oi is not None else None,
        "cr": round(float(cr), 3) if cr is not None else None,
        "longest_run": int(longest),
        "longest_run_null95": round(null95, 2) if null95 is not None else None,
        "by_station": by_station,
    }


def score_intervals(intervals, observed, start, end):
    """Score published intervals on local dates in [start, end]."""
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
        day = daily_observed(series)
        if day.empty:
            continue
        day["station_id"] = sid
        obs_frames.append(day[["station_id", "date", "y"]])
    if not obs_frames:
        return {}
    obs = pd.concat(obs_frames, ignore_index=True)
    scored = frame.merge(obs, on=["station_id", "date"], how="inner")
    if scored.empty:
        return {}
    out = {}
    for lead in LEADS:
        block = scored[scored["lead"] == lead]
        if block.empty:
            continue
        primary = interval_metrics(block.rename(columns={"lo80": "lo", "hi80": "hi"}),
                                   alpha=ALPHA_PRIMARY)
        if primary is None:
            continue
        secondary = interval_metrics(block.rename(columns={"lo90": "lo", "hi90": "hi"}),
                                     alpha=ALPHA_SECONDARY)
        if secondary is not None:
            primary["cov90"] = secondary["cov"]
            primary["width90"] = secondary["width"]
            primary["is90"] = secondary["is"]
        primary["start"] = min(block["date"]).isoformat()
        primary["end"] = max(block["date"]).isoformat()
        out[f"lead{lead}"] = primary
    return out


# ---- 2c-dev static reference (frozen) --------------------------------------

def dev_scores(start=DEV_START, end=DEV_END):
    """Daily C0 scores on 2c-dev from the raw archive (19 PT stations)."""
    from dataset import load_forecast, load_observations, recent_bias
    frames = []
    observed = {}
    for station in load_stations():
        sid = station["ghcn_id"]
        series = load_observations([RAW / "ghcnh" / f"{sid}_2026.parquet"])
        observed[sid] = series
        forecast = load_forecast(RAW / "openmeteo" / f"{sid}.json")
        for lead, group in forecast.groupby("lead"):
            rows = group.sort_values("valid_time").reset_index(drop=True)
            rows["obs_temp"] = series.reindex(rows["valid_time"]).to_numpy()
            rows["error"] = rows["obs_temp"] - rows["gfs_temp"]
            hours = pd.date_range(rows["valid_time"].iloc[0],
                                  rows["valid_time"].iloc[-1], freq="h")
            error = rows.set_index("valid_time")["error"].reindex(hours)
            rows["bias_30d"], rows["bias_30d_hour"] = recent_bias(
                error, rows["valid_time"], lead)
            rows["station_id"] = sid
            rows["lead"] = int(lead)
            rows["temp"] = rows["gfs_temp"] + rows["bias_30d_hour"].fillna(0.0)
            frames.append(rows[["station_id", "lead", "valid_time", "temp"]])
    hourly = pd.concat(frames, ignore_index=True)
    hourly["date"] = local_day(hourly["valid_time"])
    hourly = hourly[(hourly["date"] >= start) & (hourly["date"] <= end)]
    return daily_scores(hourly[["station_id", "lead", "valid_time", "temp"]], observed)


def rolling_dev_intervals(scores, alpha=ALPHA_PRIMARY):
    """Rolling 30-day intervals over 2c-dev (for the static reference report)."""
    rows = []
    for lead in LEADS:
        block = scores[scores["lead"] == lead]
        for current in sorted(block["date"].unique()):
            cutoff = current - timedelta(days=lead + LAG_DAYS)
            history = block[block["date"] <= cutoff]
            dates = sorted(history["date"].unique())[-WINDOW_DAYS:]
            window = history[history["date"].isin(dates)]
            n = int(window["s"].notna().sum())
            if n < MIN_SCORES:
                continue
            q = order_statistic(window["s"], alpha)
            for row in block[block["date"] == current].itertuples(index=False):
                rows.append({"date": current, "station_id": row.station_id,
                             "y": row.y, "lo": row.mean - q, "hi": row.mean + q})
    if not rows:
        return pd.DataFrame(), None
    frame = pd.DataFrame(rows)
    metrics = interval_metrics(frame, alpha=alpha)
    widths = frame["hi"] - frame["lo"]
    return frame, {"metrics": metrics, "q_mean": round(float(widths.mean() / 2.0), 4)}


def freeze_static(path=STATIC_Q):
    """Compute and write the frozen 2c-dev static q reference."""
    scores = dev_scores()
    artifact = {
        "frozen": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "protocol": "docs/model/forecast-phase2b-protocol.md Part II (2c.4, 2c.5)",
        "target": "daily mean, station x lead x local day",
        "min_obs_hours": MIN_OBS_HOURS,
        "min_forecast_hours": MIN_FORECAST_HOURS,
        "window": {"start": DEV_START.isoformat(), "end": DEV_END.isoformat(),
                   "stations": 19},
        "alpha": {},
        "rolling_30d": {},
    }
    for lead in LEADS:
        block = scores[scores["lead"] == lead]
        entry = {"n": int(block["s"].notna().sum())}
        for alpha, key in ((ALPHA_PRIMARY, "0.2"), (ALPHA_SECONDARY, "0.1")):
            q = order_statistic(block["s"], alpha)
            entry[key] = {
                "q": round(float(q), 4),
                "coverage": round(float((block["s"] <= q).mean()), 4),
                "width": round(float(2.0 * q), 4),
            }
        artifact["alpha"][f"lead{lead}"] = entry
    for lead in LEADS:
        block = scores[scores["lead"] == lead]
        _, rolling = rolling_dev_intervals(block, ALPHA_PRIMARY)
        if rolling is not None:
            metrics = rolling["metrics"]
            artifact["rolling_30d"][f"lead{lead}"] = {
                "n": metrics["n"], "days": metrics["days"], "cov": metrics["cov"],
                "width": metrics["width"], "is": metrics["is"],
                "q_ref": rolling["q_mean"],
            }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(artifact, indent=1) + "\n", encoding="utf-8")
    return artifact


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "freeze-static":
        artifact = freeze_static()
        print(json.dumps(artifact, indent=1))
    else:
        print("usage: python phase2c_intervals.py freeze-static")


if __name__ == "__main__":
    main()

# "The fault, dear Brutus, is not in our stars, but in ourselves."
# — William Shakespeare, Julius Caesar, Act I, Scene 2
