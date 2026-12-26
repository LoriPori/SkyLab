"""Tests for Phase 2c-A: rolling conformal intervals on the daily mean."""
import json
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

import phase2c_intervals as p2c
from phase2c_intervals import (STATIC_Q, build_intervals, calibrate_for_issue,
                               calibration_from_store, daily_forecast,
                               daily_observed, daily_scores, interval_metrics,
                               intervals_from_history, local_day,
                               order_statistic, score_intervals)
from publish import LocalStore
from verify import score_history


def test_order_statistic_finite_sample():
    scores = list(range(1, 10))  # n = 9
    assert order_statistic(scores, 0.2) == 8   # ceil(10 * 0.8) = 8
    assert order_statistic(scores, 0.1) == 9   # ceil(10 * 0.9) = 9
    assert order_statistic([5.0], 0.2) == 5.0
    assert order_statistic([], 0.2) is None
    # n = 300, alpha = 0.2 -> ceil(301 * 0.8) = 241
    assert order_statistic(np.arange(1, 301), 0.2) == 241


def test_local_day_uses_lisbon_time():
    stamps = pd.to_datetime(["2026-12-20 23:00", "2026-07-01 23:00"])
    days = local_day(stamps)
    assert days[0].isoformat() == "2026-12-20"   # WET (UTC+0)
    assert days[1].isoformat() == "2026-07-02"   # WEST (UTC+1)


def test_daily_observed_requires_six_valid_hours():
    index = pd.date_range("2026-12-20", periods=48, freq="h")
    values = np.arange(48, dtype=float)
    values[24:43] = np.nan  # Dec 21 keeps only 5 valid hours
    series = pd.Series(values, index=index)
    daily = daily_observed(series)
    assert len(daily) == 1
    assert daily["date"].iloc[0].isoformat() == "2026-12-20"
    assert daily["n_obs"].iloc[0] == 24
    assert daily["y"].iloc[0] == pytest.approx(11.5)
    # lower threshold accepts the partial day
    loose = daily_observed(series, min_hours=5)
    assert len(loose) == 2
    assert loose["n_obs"].iloc[1] == 5


def test_daily_forecast_requires_eighteen_valid_hours():
    times = pd.date_range("2026-12-27", periods=24, freq="h")
    rows = pd.DataFrame({"id": "A", "lead": 1, "valid_time": times,
                         "temp": 12.0})
    rows.iloc[:7, rows.columns.get_loc("temp")] = np.nan  # 17 valid -> dropped
    assert daily_forecast(rows).empty
    rows.iloc[6, rows.columns.get_loc("temp")] = 12.0  # 18 valid hours -> kept
    daily = daily_forecast(rows)
    assert len(daily) == 1
    assert daily["date"].iloc[0].isoformat() == "2026-12-27"
    assert daily["n_fc"].iloc[0] == 18
    assert daily["mean"].iloc[0] == pytest.approx(12.0)
    # station_id column is accepted as well
    renamed = rows.rename(columns={"id": "station_id"})
    assert daily_forecast(renamed).equals(daily)


def test_daily_scores_uses_mean_difference():
    times = pd.date_range("2026-12-27", periods=24, freq="h")
    rows = pd.DataFrame({"station_id": "A", "lead": 1,
                         "valid_time": times, "temp": 10.0})
    observed = {"A": pd.Series(12.0, index=times)}
    scores = daily_scores(rows, observed)
    assert len(scores) == 1
    assert scores["y"].iloc[0] == pytest.approx(12.0)
    assert scores["mean"].iloc[0] == pytest.approx(10.0)
    assert scores["e"].iloc[0] == pytest.approx(2.0)
    assert scores["s"].iloc[0] == pytest.approx(2.0)


def synthetic_scores(days=34, stations=19, start="2026-11-20", value=1.0):
    dates = [date.fromisoformat(start) + timedelta(days=i) for i in range(days)]
    rows = []
    for day in dates:
        for station in range(stations):
            for lead in (1, 2):
                rows.append({"station_id": f"S{station:02d}", "lead": lead,
                             "date": day, "y": 10.0, "mean": 10.0,
                             "e": value, "s": value})
    return pd.DataFrame(rows)


def test_calibrate_for_issue_window_cutoff_and_minimum():
    scores = synthetic_scores()
    calibration = calibrate_for_issue(scores, date(2026, 12, 26))
    for lead in (1, 2):
        item = calibration[lead]
        assert item["n"] == 30 * 19
        assert item["start"] == "2026-11-24"   # 30 verified days to 2026-12-23
        assert item["end"] == "2026-12-23"
        assert item["q80"] == pytest.approx(1.0)
        assert item["q90"] == pytest.approx(1.0)
    # a later day with a huge score is after the cutoff and must not enter
    extra = pd.DataFrame([{"station_id": "S00", "lead": 1,
                           "date": date(2026, 12, 24), "y": 0.0,
                           "mean": 0.0, "e": 50.0, "s": 50.0}])
    calibration = calibrate_for_issue(pd.concat([scores, extra]),
                                      date(2026, 12, 26))
    assert calibration[1]["q80"] == pytest.approx(1.0)
    assert calibration[1]["end"] == "2026-12-23"
    # fewer than 300 scores: no interval
    sparse = synthetic_scores(stations=5)
    calibration = calibrate_for_issue(sparse, date(2026, 12, 26))
    assert calibration[1]["n"] == 150
    assert calibration[1]["q80"] is None and calibration[1]["q90"] is None


def test_build_intervals_contract_and_rounding():
    times = pd.date_range("2026-12-27", periods=24, freq="h")
    rows = {
        "A": pd.DataFrame({"valid_time": times, "lead": 1,
                           "temp": 10.0, "gfs_temp": 9.0,
                           "bias": 1.0, "fallback": False}),
        "B": pd.DataFrame({"valid_time": times, "lead": 2,
                           "temp": 11.0, "gfs_temp": 9.0,
                           "bias": 2.0, "fallback": False}),
    }
    calibration = {1: {"q80": 1.0, "q90": 1.5}, 2: {"q80": None, "q90": None}}
    intervals = build_intervals(rows, calibration)
    assert len(intervals) == 1
    item = intervals[0]
    assert item == {"station_id": "A", "lead": 1, "date": "2026-12-27",
                    "mean": 10.0, "lo80": 9.0, "hi80": 11.0,
                    "lo90": 8.5, "hi90": 11.5}


def test_interval_metrics_hand_computed():
    frame = pd.DataFrame([
        # day 1: A, B, C covered; D outside by 1.5
        {"date": date(2026, 12, 20), "station_id": "A", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 20), "station_id": "B", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 20), "station_id": "C", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 20), "station_id": "D", "y": 12.5, "lo": 9.0, "hi": 11.0},
        # day 2: all four covered
        {"date": date(2026, 12, 21), "station_id": "A", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 21), "station_id": "B", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 21), "station_id": "C", "y": 10.0, "lo": 9.0, "hi": 11.0},
        {"date": date(2026, 12, 21), "station_id": "D", "y": 10.0, "lo": 9.0, "hi": 11.0},
    ])
    metrics = interval_metrics(frame, alpha=0.2)
    assert metrics["n"] == 8 and metrics["days"] == 2
    assert metrics["cov"] == pytest.approx(7 / 8, abs=1e-4)
    assert metrics["width"] == pytest.approx(2.0)
    # 7 covered IS = 2; 1 missed IS = 2 + 10 * 1.5 = 17
    assert metrics["is"] == pytest.approx((7 * 2.0 + 17.0) / 8, abs=1e-4)
    assert metrics["cov_day_q10"] == pytest.approx(0.775, abs=1e-4)
    assert metrics["cov_day_q90"] == pytest.approx(0.975, abs=1e-4)
    assert metrics["longest_run"] == 1
    assert metrics["by_station"]["D"]["cov"] == pytest.approx(0.5)
    assert metrics["by_station"]["A"]["n"] == 2
    # oi = Var_day(0.75, 1.0) / (0.16 / 4)
    assert metrics["oi"] == pytest.approx(0.015625 / 0.04, abs=1e-3)
    assert metrics["cr"] is not None and metrics["cr"] >= 0
    assert interval_metrics(pd.DataFrame()) is None


def test_score_intervals_and_scores_payload():
    times = pd.date_range("2026-12-22", periods=24, freq="h")
    rows = pd.DataFrame([{
        "id": "A", "name": "A", "lead": 1, "valid_time": stamp,
        "gfs": 10.0, "bias": 0.0, "temp": 10.0, "fallback": False,
        "issue": "2026-12-21"} for stamp in times])
    observed = {"A": pd.Series(10.0, index=times)}
    intervals = pd.DataFrame([{
        "station_id": "A", "lead": 1, "date": "2026-12-22", "mean": 10.0,
        "lo80": 9.0, "hi80": 11.0, "lo90": 8.5, "hi90": 11.5,
        "issue": "2026-12-21"}])
    day = date(2026, 12, 25)
    payload = score_history(rows, observed, day, intervals)
    assert "intervals" in payload
    lead1 = payload["intervals"]["lead1"]
    assert lead1["n"] == 1 and lead1["cov"] == 1.0
    assert lead1["width"] == 2.0 and lead1["is"] == 2.0
    assert lead1["cov90"] == 1.0 and lead1["width90"] == 3.0
    assert lead1["by_station"]["A"]["cov"] == 1.0
    assert lead1["start"] == "2026-12-22"
    # without intervals the payload is unchanged (no intervals key)
    plain = score_history(rows, observed, day)
    assert "intervals" not in plain
    # an interval date outside the scored window is ignored
    old = intervals.assign(date="2026-11-01")
    assert score_intervals(old, observed, date(2026, 11, 23), date(2026, 12, 22)) == {}


def test_intervals_from_history_reads_published_rows(tmp_path):
    store = LocalStore(tmp_path)
    assert intervals_from_history(store, date(2026, 12, 25)).empty
    body = json.dumps({
        "issue": "2026-12-24",
        "stations": [],
        "intervals": [{"station_id": "A", "lead": 1, "date": "2026-12-25",
                       "mean": 10.0, "lo80": 9.0, "hi80": 11.0,
                       "lo90": 8.5, "hi90": 11.5}],
    }).encode()
    store.put("history/2026-12-24.json", body)
    old = json.dumps({
        "issue": "2026-10-01", "stations": [],
        "intervals": [{"station_id": "A", "lead": 1, "date": "2026-10-02",
                       "mean": 10.0, "lo80": 9.0, "hi80": 11.0,
                       "lo90": 8.5, "hi90": 11.5}],
    }).encode()
    store.put("history/2026-10-01.json", old)
    store.put("latest.json", body)
    frame = intervals_from_history(store, date(2026, 12, 25))
    assert len(frame) == 1
    assert frame["station_id"].iloc[0] == "A"
    assert frame["date"].iloc[0] == date(2026, 12, 25)
    assert frame["lead"].iloc[0] == 1


def test_calibration_from_store(tmp_path, monkeypatch):
    monkeypatch.setattr(p2c, "MIN_SCORES", 10)
    store = LocalStore(tmp_path)
    stations = ["A", "B"]
    start = date(2026, 11, 10)
    for offset in range(46):  # issues through 2026-12-25
        issue = start + timedelta(days=offset)
        rows = []
        for sid in stations:
            for lead in (1, 2):
                target = issue + timedelta(days=lead)
                for hour in range(24):
                    stamp = pd.Timestamp(target) + pd.Timedelta(hours=hour)
                    rows.append({"id": sid, "name": sid, "lead": lead,
                                 "valid_time": stamp.strftime("%Y-%m-%dT%H:%M"),
                                 "gfs": 9.5, "bias": 0.5, "temp": 10.0,
                                 "fallback": False})
        body = json.dumps({"issue": issue.isoformat(), "stations": rows}).encode()
        store.put(f"history/{issue.isoformat()}.json", body)
    observed = {}
    for sid in stations:
        index = pd.date_range("2026-11-11", "2026-12-26 23:00", freq="h")
        observed[sid] = pd.Series(10.5, index=index)
    calibration, scores = calibration_from_store(store, date(2026, 12, 26),
                                                 observed)
    for lead in (1, 2):
        item = calibration[lead]
        assert item["n"] == 30 * 2
        assert item["q80"] == pytest.approx(0.5)
        assert item["start"] == "2026-11-24"
        assert item["end"] == "2026-12-23"
    assert not scores.empty


def test_static_q_artifact():
    if not STATIC_Q.exists():
        pytest.skip("static_q.json not frozen")
    artifact = json.loads(STATIC_Q.read_text(encoding="utf-8"))
    assert artifact["min_obs_hours"] == p2c.MIN_OBS_HOURS
    assert artifact["window"]["stations"] == 19
    for lead in ("lead1", "lead2"):
        entry = artifact["alpha"][lead]
        assert entry["n"] >= p2c.MIN_SCORES
        for alpha in ("0.2", "0.1"):
            assert entry[alpha]["q"] > 0
            assert 0.75 <= entry[alpha]["coverage"] <= 0.95
        assert artifact["rolling_30d"][lead]["q_ref"] > 0
