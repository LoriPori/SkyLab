"""Tests for the Phase 3 daily forecast and verification pipeline."""
import json
from datetime import date

import numpy as np
import pandas as pd

from dataset import build_station
from predict import build_payload, publish, station_forecast
from publish import LocalStore, StorageError
from verify import rows_from_history, score_history


def synthetic_station():
    return {"ghcn_id": "TEST0001", "name": "Test", "lat": "38.0", "lon": "-8.0",
            "elevation": "100", "coast_km": "10", "role": "train"}


def synthetic_frames(start="2026-08-01", days=45, seed=7):
    rng = np.random.default_rng(seed)
    times = pd.date_range(start, periods=days * 24, freq="h")
    wave = 15 + 5 * np.sin(np.arange(len(times)) / 24 * 2 * np.pi)
    observed = pd.Series(wave + rng.normal(0, 0.3, len(times)), index=times)
    frames = []
    for lead in (1, 2):
        gfs = observed.to_numpy() + rng.normal(0.4, 1.0, len(times))
        frames.append(pd.DataFrame({
            "valid_time": times, "lead": lead, "gfs_temp": gfs,
            "gfs_rh": 50.0, "gfs_wind": 3.0, "gfs_cloud": 20.0,
            "gfs_pressure": 1015.0,
        }))
    return observed, pd.concat(frames, ignore_index=True)


def test_station_forecast_reuses_the_training_bias_rule():
    station = synthetic_station()
    observed, forecast = synthetic_frames()
    day = date(2026, 9, 9)
    live = station_forecast(station, observed, forecast, day)
    training = build_station(station, observed, forecast)
    assert len(live) == 48
    merged = live.merge(
        training[["valid_time", "lead", "bias_30d", "bias_30d_hour"]],
        on=["valid_time", "lead"], suffixes=("", "_train"))
    assert len(merged) == 48
    assert np.allclose(merged["bias_30d"], merged["bias_30d_train"])
    assert np.allclose(merged["bias"], merged["bias_30d_hour"])
    assert set(live["valid_time"].dt.date) == {date(2026, 9, 10), date(2026, 9, 11)}
    assert not live["fallback"].any()


def test_missing_bias_falls_back_to_raw_gfs():
    station = synthetic_station()
    observed, forecast = synthetic_frames(days=5)
    live = station_forecast(station, observed, forecast, date(2026, 8, 3))
    assert len(live) == 48
    assert live["bias"].isna().all()
    assert live["fallback"].all()
    assert np.allclose(live["temp"], live["gfs_temp"])


def test_payload_shape_and_future_only():
    day = date(2026, 12, 25)
    stations = [
        {"ghcn_id": "A", "name": "A", "lat": "38", "lon": "-8"},
        {"ghcn_id": "B", "name": "B", "lat": "39", "lon": "-7"},
    ]
    rows = {}
    for sid, bias in (("A", 0.25), ("B", np.nan)):
        frames = []
        for lead in (1, 2):
            times = pd.date_range(pd.Timestamp(day) + pd.Timedelta(days=lead),
                                  periods=24, freq="h")
            frames.append(pd.DataFrame({
                "valid_time": times, "lead": lead, "gfs_temp": 10.0,
                "bias_30d": bias, "bias": bias,
                "temp": 10.0 + (0.0 if np.isnan(bias) else bias),
                "fallback": bool(np.isnan(bias)),
            }))
        rows[sid] = pd.concat(frames, ignore_index=True)
    payload = build_payload(day, rows, stations=stations,
                            generated_at="2026-12-25T23:30:00Z")
    assert payload["issue"] == "2026-12-25"
    assert payload["generated_at"] == "2026-12-25T23:30:00Z"
    assert len(payload["stations"]) == 2 * 48
    times = pd.to_datetime([row["valid_time"] for row in payload["stations"]])
    assert times.min() == pd.Timestamp("2026-12-26 00:00")
    assert times.max() == pd.Timestamp("2026-12-27 23:00")
    a = [row for row in payload["stations"] if row["id"] == "A"]
    b = [row for row in payload["stations"] if row["id"] == "B"]
    assert all(row["bias"] == 0.25 and row["temp"] == 10.25 for row in a)
    assert all(row["bias"] is None and row["temp"] == 10.0
               and row["fallback"] for row in b)


def test_publish_keeps_first_file_and_mirrors_latest(tmp_path):
    store = LocalStore(tmp_path)
    day = date(2026, 12, 25)
    first = b'{"issue":"2026-12-25","n":1}\n'
    key, created, size = publish(store, day, first)
    assert created and key == "history/2026-12-25.json" and size == len(first)
    second = b'{"issue":"2026-12-25","n":2}\n'
    _, created, size = publish(store, day, second)
    assert not created and size == len(first)
    assert store.get(key) == first
    assert store.get("latest.json") == first
    assert store.ls("history") == ["2026-12-25.json"]


def test_local_store_refuses_second_insert(tmp_path):
    store = LocalStore(tmp_path)
    store.put("history/x.json", b"1", upsert=False)
    try:
        store.put("history/x.json", b"2", upsert=False)
    except StorageError as error:
        assert error.code == 409
    else:
        raise AssertionError("expected StorageError")
    assert store.get("history/x.json") == b"1"
    assert store.get("missing.json") is None


def score_row(sid, lead, valid_time, gfs, temp, issue="2026-12-20"):
    return {"id": sid, "name": sid, "lead": lead, "valid_time": pd.Timestamp(valid_time),
            "gfs": gfs, "bias": 0.0, "temp": temp, "fallback": False, "issue": issue}


def test_score_history_window_cutoff_and_metrics():
    day = date(2026, 12, 25)  # cutoff 2026-12-22, window starts 2026-11-23
    rows = pd.DataFrame([
        score_row("A", 2, "2026-12-22 12:00", 10.0, 10.5),
        score_row("B", 1, "2026-12-22 12:00", 10.0, 9.0),
        score_row("C", 1, "2026-12-23 00:00", 10.0, 10.0),   # after cutoff
        score_row("D", 1, "2026-11-20 00:00", 10.0, 10.0),   # before window
        score_row("E", 1, "2026-12-21 00:00", 10.0, 10.0),   # no observation
    ])
    observed = {
        "A": pd.Series([11.0], index=pd.DatetimeIndex(["2026-12-22 12:00"])),
        "B": pd.Series([11.0], index=pd.DatetimeIndex(["2026-12-22 12:00"])),
        "C": pd.Series([10.0], index=pd.DatetimeIndex(["2026-12-23 00:00"])),
        "D": pd.Series([10.0], index=pd.DatetimeIndex(["2026-11-20 00:00"])),
        "E": pd.Series([], dtype="float64"),
    }
    payload = score_history(rows, observed, day)
    assert payload["cutoff"] == "2026-12-22"
    assert payload["scored_until"] == "2026-12-22"
    assert payload["issues"] == 1
    lead1, lead2 = payload["overall"]["lead1"], payload["overall"]["lead2"]
    assert lead2 == {"n": 1, "mae_gfs": 1.0, "mae_skylab": 0.5, "bias_gfs": -1.0,
                     "bias_skylab": -0.5, "skill": 0.5, "days": 1, "losing_days": 0}
    assert lead1["n"] == 1 and lead1["mae_gfs"] == 1.0 and lead1["mae_skylab"] == 2.0
    assert lead1["skill"] == -1.0 and lead1["losing_days"] == 1
    assert [(item["date"], item["lead"]) for item in payload["daily"]] == [
        ("2026-12-22", 1), ("2026-12-22", 2)]
    assert {item["id"] for item in payload["stations"]} == {"A", "B"}


def test_rows_from_history_filters_old_issues_and_empty_store(tmp_path):
    store = LocalStore(tmp_path)
    assert rows_from_history(store, date(2026, 12, 25)).empty
    payload = score_history(pd.DataFrame(), {}, date(2026, 12, 25))
    assert payload["overall"] == {} and payload["daily"] == [] and payload["issues"] == 0

    for issue, valid in (("2026-11-01", "2026-11-02T00:00"), ("2026-12-24", "2026-12-25T00:00")):
        body = json.dumps({"issue": issue, "stations": [{
            "id": "A", "name": "A", "lead": 1, "valid_time": valid,
            "gfs": 10.0, "bias": 0.1, "temp": 10.1, "fallback": False}]}).encode()
        store.put(f"history/{issue}.json", body)
    store.put("latest.json", b"{}")
    rows = rows_from_history(store, date(2026, 12, 25))
    assert len(rows) == 1 and rows["issue"].iloc[0] == "2026-12-24"

# "We are such stuff as dreams are made on, and our little life is rounded with a sleep."
# — William Shakespeare, The Tempest, Act IV, Scene 1
