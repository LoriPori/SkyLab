"""Tests for the 2c-A live readout and the dormant C4 cutover."""
from __future__ import annotations

import json
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

import cutover_c4
import phase2c_live as live
from publish import LocalStore


def _intervals(store, day, q80=1.5, q90=2.0, n_stations=2, mean=10.0):
    day = date.fromisoformat(day)
    rows = []
    for sid in (["POI0000LPBJ", "POI0000LPCS"])[:n_stations]:
        for lead in (1, 2):
            rows.append({"station_id": sid, "lead": lead,
                         "date": (day + timedelta(days=lead)).isoformat(),
                         "mean": mean, "lo80": mean - q80, "hi80": mean + q80,
                         "lo90": mean - q90, "hi90": mean + q90})
    payload = {"v": 1, "issue": day.isoformat(), "stations": [], "intervals": rows}
    store.put(f"history/{day.isoformat()}.json", json.dumps(payload).encode())


def test_confirm_intervals_filters_issue_and_dates(tmp_path):
    store = LocalStore(tmp_path / "fc")
    _intervals(store, "2026-12-19")          # seeded warm-up, must be ignored
    _intervals(store, "2026-12-28")          # first shipped issue
    _intervals(store, "2027-03-28")          # past confirm end
    rows = live.confirm_intervals(store)
    assert rows["issue"].unique().tolist() == ["2026-12-28"]
    dates = sorted(set(rows["date"]))
    assert dates == [date(2026, 12, 29), date(2026, 12, 30)]
    assert len(rows) == 4


def test_a_gates_pass_and_fail():
    static = live.load_static_q()
    good = {f"lead{lead}": {"n": 2000, "days": 80, "start": "2026-12-29",
                            "end": "2027-03-27", "cov": 0.80, "cov90": 0.90,
                            "width": 2.9, "is": 4.0, "is90": 4.5,
                            "cov_day_q10": 0.7, "cov_day_q90": 0.9,
                            "oi": 1.0, "cr": 1.0, "longest_run": 2,
                            "longest_run_null95": 3.0,
                            "by_station": {"A": {"n": 105, "cov": 0.78}}}
            for lead in (1, 2)}
    passed = live.apply_a_gates(good, static)
    assert passed["passes_all"]
    assert passed["leads"]["lead1"]["width_limit"] == pytest.approx(
        1.05 * 2 * static[1]["q80"], abs=1e-3)

    bad = json.loads(json.dumps(good))
    bad["lead1"]["cov"] = 0.72                    # A1 fail
    bad["lead1"]["width"] = 9.0                   # A2 fail
    bad["lead2"]["by_station"]["A"] = {"n": 40, "cov": 0.60}  # A3 fail
    failed = live.apply_a_gates(bad, static)
    assert not failed["passes_all"]
    assert not failed["leads"]["lead1"]["A1_coverage_bands"]
    assert not failed["leads"]["lead1"]["A2_width_le_105pct_static"]
    assert not failed["leads"]["lead2"]["A3_no_station_below_065"]
    assert "A" in failed["leads"]["lead2"]["A3_failing_stations"]


def _make_obs(start, days, mean=10.0, shift=0.0, hours=24, miss_every=0):
    obs = {}
    for sid in ("POI0000LPBJ", "POI0000LPCS"):
        idx = pd.date_range(start, periods=days * hours, freq="h")
        values = np.full(len(idx), mean + shift)
        if miss_every:
            day_index = np.arange(days * hours) // hours
            values[day_index % miss_every == 0] += 5.0
        obs[sid] = pd.Series(values, index=idx)
    return obs


def test_block_coverage_tripwire():
    start = date(2026, 12, 29)
    days = 90
    interval_rows = []
    for d in range(days):
        day = start + timedelta(days=d)
        for lead in (1, 2):
            for sid in ("POI0000LPBJ", "POI0000LPCS"):
                interval_rows.append({"station_id": sid, "lead": lead,
                                      "date": (day + timedelta(days=lead)).isoformat(),
                                      "mean": 10.0, "lo80": 8.5, "hi80": 11.5})
    intervals = pd.DataFrame(interval_rows)
    obs = _make_obs("2026-12-28", days + 5, miss_every=5)  # 80 % coverage
    ok = live.block_coverage(intervals, obs, start, start + timedelta(days=days - 1))
    assert not ok["flagged"]
    assert all(0.76 <= b["cov"] <= 0.84 for b in ok["blocks"]["lead1"])
    # Shift observations so every interval misses -> two consecutive outside blocks
    miss = live.block_coverage(intervals, _make_obs("2026-12-28", days + 5, shift=5.0),
                               start, start + timedelta(days=days - 1))
    assert miss["flagged"]
    assert all(b["outside"] for b in miss["blocks"]["lead1"])


def test_2b_status_from_ml_store(tmp_path):
    ml = LocalStore(tmp_path / "ml")
    ml.put("shadow_2b/live.json", json.dumps(
        {"status": "readout", "cutoff": "2027-03-28", "promotion_ready": True,
         "primary_90d": {"gate": {"passes_all": True}}}).encode())
    status = live.load_2b_status(ml)
    assert status["promotion_ready"] and status["gate"]["passes_all"]


def _shadow_frame(day):
    times = pd.date_range(str(day), periods=48, freq="h")
    rows = []
    for sid in ("POI0000LPBJ", "POI0000LPCS"):
        for lead in (1, 2):
            for t in times:
                rows.append({"issue": str(day), "station_id": sid, "name": sid,
                             "group": "pt_seen", "lead": lead, "valid_time": t,
                             "gfs_temp": 10.0, "c0_temp": 10.5, "c4_temp": 11.0,
                             "bias_30d_hour": 0.5, "fallback": False})
    return pd.DataFrame(rows)


def test_cutover_refuses_until_promotion_and_is_dormant(tmp_path):
    fc = LocalStore(tmp_path / "fc")
    ml = LocalStore(tmp_path / "ml")
    day = date(2027, 3, 28)
    ml.put("shadow_2b/live.json", json.dumps(
        {"status": "readout", "cutoff": "2027-03-28", "promotion_ready": False,
         "primary_90d": {"gate": {"passes_all": False}}}).encode())
    with pytest.raises(SystemExit):
        cutover_c4.execute(fc, ml, day)
    assert cutover_c4.plan(fc, ml, day)["promotion_ready"] is False

    ml.put("shadow_2b/live.json", json.dumps(
        {"status": "readout", "cutoff": "2027-03-28", "promotion_ready": True,
         "primary_90d": {"gate": {"passes_all": True}}}).encode())
    ml.put(f"shadow_2b/history/{day}.parquet", _shadow_frame(day).to_parquet(index=False))
    record = cutover_c4.execute(fc, ml, day)
    assert record["model_key"] == "C2@2027-03-28"
    assert record["intervals_resume"] == "2027-04-27"
    payload = json.loads(fc.get(f"history/{day}.json"))
    assert payload["v"] == 1 and payload["model"] == "C2@2027-03-28"
    assert "intervals" not in payload
    assert len(payload["stations"]) == 192
    assert json.loads(fc.get("latest.json"))["model"] == "C2@2027-03-28"
    with pytest.raises(SystemExit):
        cutover_c4.execute(fc, ml, day)  # refuses overwrite

    rec = cutover_c4.revert(ml, "2b revert rule")
    assert rec["reverted"] is True and rec["revert_reason"] == "2b revert rule"
