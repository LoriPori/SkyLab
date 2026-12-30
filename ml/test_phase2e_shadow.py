"""Tests for the Phase 2e shadow flag at issue time (phase2e_shadow.py)."""
from __future__ import annotations

import json
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

import phase2e_shadow as s2e
import phase2c_ceiling as c2c
from phase2e_flag import CONFIRM_END, CONFIRM_START, evaluate_confirm
from predict import build_payload, forecast_days, station_forecast, station_hourly
from publish import LocalStore

STATIONS = [f"S{i:02d}" for i in range(19)]


def _scores(n_days=70, seed=3, start=date(2026, 7, 1)):
    rng = np.random.default_rng(seed)
    rows = []
    for sid in STATIONS:
        for lead in (1, 2):
            for k in range(n_days):
                rows.append({"station_id": sid, "lead": lead,
                             "date": start + timedelta(days=k),
                             "s": float(rng.uniform(0.2, 2.5))})
    return pd.DataFrame(rows)


def test_b1_b3_features_match_build_features():
    scores = _scores()
    q_ref = {1: 1.4535, 2: 1.6181}
    b2 = pd.DataFrame(columns=["station_id", "lead", "date"])
    frame = c2c.build_features(scores, b2, q_ref, start=date(2026, 8, 15),
                               end=date(2026, 8, 20))
    assert len(frame) > 0
    cols = ["b1_s_lag1", "b1_s_lag2", "b1_s_lag3", "b1_s_7d", "b1_pooled_last",
            "b1_miss_run", "b3_loo_last", "b3_loo_3d_change"]
    for r in frame.itertuples(index=False):
        cutoff = r.date - timedelta(days=int(r.lead) + 3)
        live = s2e.b1_b3_features(scores[scores["date"] <= cutoff], int(r.lead),
                                  cutoff, STATIONS, q_ref[int(r.lead)])
        for name in cols:
            assert live[r.station_id][name] == pytest.approx(float(getattr(r, name)), abs=1e-12), (
                r.station_id, r.lead, r.date, name)


def test_b2_daily_matches_ceiling_daily_b2(tmp_path, monkeypatch):
    rows = []
    times = pd.date_range("2026-08-01", periods=48, freq="h")
    for sid in ("S1", "S2"):
        for lead in (1, 2):
            for k, t in enumerate(times):
                rows.append({
                    "station_id": sid, "lead": lead, "valid_time": t,
                    "partition": "dev2", "bias_30d_hour": 0.2 * (k % 5),
                    "n_h": 20 + k % 4, "bias_missing": 0, "gfs_wind_speed": 2.0 + k % 3,
                    "gfs_cloud": 30.0 + k % 10, "gfs_rh": 60.0 + k % 5,
                    "jumpiness": 0.1 * (k % 4) if lead == 1 else np.nan,
                })
    # a station-day with fewer than 6 hours must be dropped by both paths
    for t in times[:3]:
        rows.append({"station_id": "S3", "lead": 1, "valid_time": t, "partition": "dev2",
                     "bias_30d_hour": 0.1, "n_h": 20, "bias_missing": 0,
                     "gfs_wind_speed": 2.0, "gfs_cloud": 30.0, "gfs_rh": 60.0,
                     "jumpiness": 0.0})
    frame = pd.DataFrame(rows)
    path = tmp_path / "dataset_2a.parquet"
    frame.to_parquet(path, index=False)
    monkeypatch.setattr(c2c, "DATASET_2A", path)
    ref = c2c.daily_b2(start=date(2026, 8, 1), end=date(2026, 8, 2))
    live = s2e.b2_daily(frame.drop(columns=["partition"]))
    cols = ["station_id", "lead", "date"] + s2e.B2_FEATURES
    ref = ref.sort_values(["station_id", "lead", "date"]).reset_index(drop=True)
    live = live.sort_values(["station_id", "lead", "date"]).reset_index(drop=True)
    assert list(ref["station_id"]) == list(live["station_id"])
    assert "S3" not in set(live["station_id"])
    for name in cols[3:]:
        a = ref[name].to_numpy(dtype="float64")
        b = live[name].to_numpy(dtype="float64")
        assert np.allclose(a, b, equal_nan=True), name


def _hourly_and_payload(issue_day, stations=STATIONS, days=40, seed=5):
    rng = np.random.default_rng(seed)
    end = pd.Timestamp(issue_day) + pd.Timedelta(days=2)
    times = pd.date_range(end - pd.Timedelta(days=days - 1), end + pd.Timedelta(hours=23), freq="h")
    hourly, payload_rows = {}, []
    for sid in stations:
        frames = []
        for lead in (1, 2):
            n = len(times)
            frames.append(pd.DataFrame({
                "valid_time": times, "lead": lead,
                "gfs_temp": 10 + rng.normal(0, 2, n),
                "bias_30d": 0.3, "bias_30d_hour": rng.normal(0, 0.4, n),
                "n_h": 20.0, "bias_missing": 0.0,
                "gfs_wind_speed": rng.uniform(0, 6, n), "gfs_cloud": rng.uniform(0, 100, n),
                "gfs_rh": rng.uniform(30, 95, n),
                "jumpiness": rng.uniform(0, 1, n) if lead == 1 else np.nan,
            }))
        full = pd.concat(frames, ignore_index=True)
        hourly[sid] = full
        for lead in (1, 2):
            target = pd.Timestamp(issue_day) + pd.Timedelta(days=lead)
            part = full[(full["lead"] == lead)
                        & (full["valid_time"].dt.normalize() == target)]
            for r in part.itertuples(index=False):
                payload_rows.append({"id": sid, "name": sid, "lead": lead,
                                     "valid_time": r.valid_time.strftime("%Y-%m-%dT%H:%M"),
                                     "gfs": float(r.gfs_temp), "bias": 0.3,
                                     "temp": float(r.gfs_temp + 0.3), "fallback": False})
    payload = {"v": 1, "issue": issue_day.isoformat(), "stations": payload_rows}
    return hourly, payload


def test_build_flags_contract_and_determinism():
    issue = date(2027, 1, 10)
    hourly, payload = _hourly_and_payload(issue)
    scores = _scores(start=date(2026, 12, 1), n_days=38)
    frozen = s2e.load_frozen()
    flags = s2e.build_flags(issue, payload, hourly, scores, frozen)
    assert len(flags) == 19 * 2
    assert set(flags[0]) == {"station_id", "lead", "date", "q_hat", "flagged"}
    assert {f["date"] for f in flags} == {"2027-01-11", "2027-01-12"}
    for item in flags:
        assert 0.0 <= item["q_hat"] <= 3.0
        assert item["flagged"] == (item["q_hat"] >= frozen["tau"][item["lead"]])
    assert flags == s2e.build_flags(issue, payload, hourly, scores, frozen)
    json.dumps(flags)
    # without verified scores (or below the 2c-A availability rule) no flag is logged
    no_scores = s2e.build_flags(issue, payload, hourly, None, frozen)
    assert no_scores == []
    short = _scores(start=date(2027, 1, 1), n_days=3)
    assert s2e.build_flags(issue, payload, hourly, short, frozen) == []


def test_predict_keeps_b2_source_columns():
    station = {"ghcn_id": "TEST0001", "name": "Test", "lat": "38.0", "lon": "-8.0",
               "elevation": "100", "coast_km": "10", "role": "train"}
    times = pd.date_range("2026-08-01", periods=45 * 24, freq="h")
    rng = np.random.default_rng(1)
    observed = pd.Series(15 + rng.normal(0, 0.3, len(times)), index=times)
    frames = []
    for lead in (1, 2):
        frames.append(pd.DataFrame({
            "valid_time": times, "lead": lead,
            "gfs_temp": observed.to_numpy() + rng.normal(0.4, 1.0, len(times)),
            "gfs_rh": 55.0, "gfs_wind": 3.0, "gfs_cloud": 25.0, "gfs_pressure": 1015.0,
        }))
    forecast = pd.concat(frames, ignore_index=True)
    day = date(2026, 9, 9)
    full = station_hourly(station, observed, forecast, day)
    live = station_forecast(station, observed, forecast, day)
    assert len(live) == 48
    for name in ("n_h", "bias_missing", "gfs_wind_speed", "gfs_cloud", "gfs_rh",
                 "jumpiness", "bias_30d_hour"):
        assert name in live.columns
    assert np.allclose(live["gfs_wind_speed"], 3.0)
    assert live.loc[live["lead"] == 1, "jumpiness"].notna().all()
    assert live.loc[live["lead"] == 2, "jumpiness"].isna().all()
    assert len(forecast_days(full, day)) == 48
    assert full["bias_missing"].isin([0.0, 1.0]).all()


def test_confirm_frame_and_eval_chain(tmp_path):
    days = [CONFIRM_START + timedelta(days=k) for k in range(10)]
    payloads = []
    for issue in (CONFIRM_START + timedelta(days=k) for k in range(-2, 10)):
        rows, flags = [], []
        for sid in STATIONS:
            for lead in (1, 2):
                d = issue + timedelta(days=lead)
                if d not in days:
                    continue
                for hour in range(24):
                    rows.append({"id": sid, "lead": lead,
                                 "valid_time": pd.Timestamp(d) + pd.Timedelta(hours=hour),
                                 "temp": 10.0})
                q = 2.0 if (sid == STATIONS[0] and d == days[0]) else 1.0
                flags.append({"station_id": sid, "lead": lead, "date": d.isoformat(),
                              "q_hat": q, "flagged": q >= 1.2})
        payloads.append((issue.isoformat(), {"issue": issue.isoformat(),
                                             "stations": rows, "flags": flags}))
    observed = {}
    for sid in STATIONS:
        idx = pd.date_range(pd.Timestamp(days[0]), periods=24 * 10, freq="h")
        observed[sid] = pd.Series(12.0, index=idx)
    frame = s2e.confirm_frame(payloads, observed, CONFIRM_START,
                              CONFIRM_START + timedelta(days=9))
    assert list(frame.columns) == s2e.CONFIRM_COLUMNS
    assert set(frame["date"]) == {d.isoformat() for d in days}
    assert np.allclose(frame["s"], 2.0)
    assert len(frame) == 19 * 2 * 10
    # out-of-window dates are excluded
    frame2 = s2e.confirm_frame(payloads, observed, CONFIRM_START,
                               CONFIRM_START + timedelta(days=2))
    assert len(frame2) == 19 * 2 * 3
    # end-to-end: the confirm parquet feeds phase2e_flag.evaluate_confirm
    path = tmp_path / "confirm_scores.parquet"
    frame.to_parquet(path, index=False)
    res = evaluate_confirm(path, out=tmp_path / "confirm.json", n_boot=100, look=1)
    assert res["lead1"]["metrics"]["n"] == 19 * 10
    assert res["lead2"]["metrics"]["n"] == 19 * 10
    assert res["action"] in {"pass", "extend_to_180d", "stop_null"}


def test_run_confirm_and_monitor_with_local_store(tmp_path):
    store = LocalStore(tmp_path)
    days = [CONFIRM_START + timedelta(days=k) for k in range(3)]
    for issue in (CONFIRM_START - timedelta(days=2), CONFIRM_START - timedelta(days=1),
                  CONFIRM_START, CONFIRM_START + timedelta(days=1)):
        rows, flags = [], []
        for sid in STATIONS:
            for lead in (1, 2):
                d = issue + timedelta(days=lead)
                if d not in days:
                    continue
                for hour in range(24):
                    rows.append({"id": sid, "lead": lead,
                                 "valid_time": (pd.Timestamp(d) + pd.Timedelta(hours=hour)
                                                ).strftime("%Y-%m-%dT%H:%M"),
                                 "temp": 10.0})
                flags.append({"station_id": sid, "lead": lead, "date": d.isoformat(),
                              "q_hat": 1.5, "flagged": True})
        body = json.dumps({"issue": issue.isoformat(), "stations": rows,
                           "flags": flags}).encode()
        store.put(f"history/{issue.isoformat()}.json", body)
    observed = {sid: pd.Series(11.0, index=pd.date_range(pd.Timestamp(days[0]),
                                                          periods=24 * 3, freq="h"))
                for sid in STATIONS}
    out = tmp_path / "data" / "2e" / "confirm_scores.parquet"
    frame, payloads = s2e.run_confirm(store, cutoff=CONFIRM_START + timedelta(days=3),
                                      start=CONFIRM_START, out=out, observed=observed)
    assert out.is_file()
    assert len(frame) == 19 * 2 * 3
    assert np.allclose(frame["s"], 1.0)
    mon = s2e.monitor(store, start=CONFIRM_START, end=CONFIRM_START + timedelta(days=3))
    assert mon["issues"] >= 2
    assert mon["rows"] == 19 * 2 * 3
    assert mon["dates"] == 3


def test_payload_carries_flags_additively():
    day = date(2027, 1, 10)
    rows = {}
    for sid in ("A", "B"):
        frames = []
        for lead in (1, 2):
            times = pd.date_range(pd.Timestamp(day) + pd.Timedelta(days=lead),
                                  periods=24, freq="h")
            frames.append(pd.DataFrame({
                "valid_time": times, "lead": lead, "gfs_temp": 10.0,
                "bias_30d": 0.1, "bias": 0.1, "temp": 10.1, "fallback": False,
            }))
        rows[sid] = pd.concat(frames, ignore_index=True)
    stations = [{"ghcn_id": "A", "name": "A", "lat": "38", "lon": "-8"},
                {"ghcn_id": "B", "name": "B", "lat": "39", "lon": "-7"}]
    payload = build_payload(day, rows, stations=stations,
                            generated_at="2027-01-10T23:30:00Z")
    payload["flags"] = [{"station_id": "A", "lead": 1, "date": "2027-01-11",
                         "q_hat": 1.3, "flagged": True}]
    body = json.loads(json.dumps(payload))
    assert body["v"] == 1
    assert body["flags"][0]["flagged"] is True
    assert len(body["stations"]) == 2 * 48


@pytest.mark.skipif(not (s2e.ROOT / "data" / "raw" / "openmeteo").is_dir(),
                    reason="local 2c-dev archive not available")
def test_parity_live_path_vs_dev_path_on_archive():
    result = s2e.parity("2026-12-01")
    assert result["rows"] > 0
    assert result["max_feature_abs_diff_dev_hours"] < 1e-9
    assert result["max_q_hat_abs_diff_dev_hours"] < 1e-6
    # documented train/serve skew: all-hours B2 vs obs-present-hours B2 in dev
    assert result["skew_all_hours"]["q_hat_corr"] > 0.9
    assert result["skew_all_hours"]["mean_abs_q_hat_diff"] < 0.1
