"""Tests for Phase 2e — risk flag on the shipped 2c-A interval (phase2e_flag.py)."""
from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

import phase2e_flag as f2e
from phase2c_ceiling import flag_lift, flag_lift_vs


def test_flag_lift_vs_uses_shipped_interval():
    # flagged = first 10 rows (q_hat 2.0), tau 1.5; q80 fixed = 1.0
    q_hat = np.array([2.0] * 10 + [1.0] * 90)
    s = np.array([1.2] * 4 + [0.5] * 6 + [1.2] * 18 + [0.5] * 72)
    q80 = np.full(100, 1.0)
    q_ref = np.full(100, 1.5)
    # miss vs shipped q80: 4/10 flagged, 18/90 unflagged -> 2.0
    assert flag_lift_vs(s, q80, q_hat, 1.5) == 2.0
    # legacy metric measures miss vs q_hat * q_ref (adaptive width): no misses -> None
    frame = pd.DataFrame({"s": s, "q_ref": q_ref})
    legacy = flag_lift(frame, q_hat, 1.5)
    assert legacy != 2.0


def _synthetic_rows(n_days=120, stations=19, lead=1, q_fixed=1.0, q_ref=1.5):
    rows = []
    for sid in range(stations):
        for day in range(n_days):
            flagged = day % 10 == 0  # 10 % of days, spread across the window
            if flagged:
                s = 1.5 if (day // 10) % 2 == 0 else 0.5   # 3/6 = 0.5 miss rate
            else:
                s = 1.5 if day % 5 == 1 else 0.5           # 12/54 = 0.222 miss rate
            rows.append({
                "station_id": f"S{sid:02d}", "lead": lead,
                "date": date(2027, 1, 16) + timedelta(days=day),
                "s": s, "q_ref": q_ref, "q_hat": 2.0 if flagged else 1.0,
                "q_fixed": q_fixed,
            })
    return pd.DataFrame(rows)


def test_flag_metrics_lift_ci_and_gates():
    rows = _synthetic_rows()
    m = f2e.flag_metrics(rows, tau=1.5, n_boot=500, seed=1)
    assert m["n"] == 19 * 120
    assert m["days"] == 120
    assert m["flagged_share"] == pytest.approx(0.1)
    assert m["lift_fixed"] == pytest.approx(0.5 / (24 / 108), abs=0.01)
    assert m["lift_ci"]["lo"] is not None and m["lift_ci"]["lo"] > 1.0
    assert m["error_ratio"] == pytest.approx(1.0 / ((24 * 1.5 + 84 * 0.5) / 108), abs=0.01)
    assert m["stations_lift_gt1"] == 19 and m["n_stations"] == 19
    gates = f2e.apply_f_gates(m)
    assert all(gates.values()), gates


def test_apply_f_gates_boundaries():
    base = {"lift_fixed": 1.5, "lift_ci": {"lo": 1.01}, "error_ratio": 1.2,
            "flagged_share": 0.05, "stations_lift_gt1": 12}
    assert all(f2e.apply_f_gates(base).values())
    assert not f2e.apply_f_gates({**base, "lift_ci": {"lo": 1.0}})["F1_flag_lift_ge_1.5_and_ci_lo_gt_1"]
    assert not f2e.apply_f_gates({**base, "lift_fixed": 1.49})["F1_flag_lift_ge_1.5_and_ci_lo_gt_1"]
    assert not f2e.apply_f_gates({**base, "lift_fixed": None})["F1_flag_lift_ge_1.5_and_ci_lo_gt_1"]
    assert not f2e.apply_f_gates({**base, "error_ratio": 1.19})["F2_error_ratio_ge_1.2"]
    assert not f2e.apply_f_gates({**base, "flagged_share": 0.049})["F3_flag_share_5_to_20pct"]
    assert f2e.apply_f_gates({**base, "flagged_share": 0.20})["F3_flag_share_5_to_20pct"]
    assert not f2e.apply_f_gates({**base, "stations_lift_gt1": 11})["F4_station_stability_12_of_19"]


def _result(passes=True, lift=2.0, share=0.10):
    per_lead = {f"lead{k}": {"metrics": {"lift_fixed": lift, "flagged_share": share},
                             "gates": {}, "passes": passes} for k in (1, 2)}
    per_lead["decision"] = {"passes_F1_F4_both_leads": passes}
    return per_lead


def test_confirm_action_and_extension_rule():
    assert f2e.confirm_action(_result(passes=True), look=1) == "pass"
    assert f2e.confirm_action(_result(passes=False, lift=1.2), look=1) == "extend_to_180d"
    assert f2e.confirm_action(_result(passes=False, lift=1.2), look=2) == "extend_to_270d"
    assert f2e.confirm_action(_result(passes=False, lift=1.2), look=3) == "stop_null"
    assert f2e.confirm_action(_result(passes=False, lift=0.9), look=1) == "stop_null"
    assert f2e.confirm_action(_result(passes=False, lift=1.2, share=0.3), look=1) == "stop_null"
    bad = _result(passes=False, lift=1.2)
    bad["lead2"]["metrics"]["lift_fixed"] = 1.0
    assert f2e.confirm_action(bad, look=1) == "stop_null"


def test_look_window_dates():
    assert f2e.look_window(1) == (date(2027, 1, 16), date(2027, 4, 15), date(2027, 4, 18))
    assert f2e.look_window(2) == (date(2027, 1, 16), date(2027, 7, 14), date(2027, 7, 17))
    assert f2e.look_window(3) == (date(2027, 1, 16), date(2027, 10, 12), date(2027, 10, 15))


def test_frozen_artifact_sanity():
    art = json.loads(f2e.FLAG.read_text(encoding="utf-8"))
    assert set(art["tau"]) == {"lead1", "lead2"}
    assert set(art["frozen_model"]["booster_sha256"]) == {"lead1", "lead2"}
    for lead in (1, 2):
        path = f2e.ARTIFACTS / f"flag_lead{lead}.txt"
        assert hashlib.sha256(path.read_bytes()).hexdigest() == art["frozen_model"]["booster_sha256"][f"lead{lead}"]
        assert art["frozen_model"]["rounds"][f"lead{lead}"] >= 1
    _, q80 = f2e.frozen_thresholds()
    assert art["q80_fixed"]["lead1"] == q80[1] and art["q80_fixed"]["lead2"] == q80[2]
    g = art["gates"]
    assert g["F1_lift_min"] == f2e.LIFT_MIN == 1.5
    assert g["F2_error_ratio_min"] == f2e.ERROR_RATIO_MIN == 1.2
    assert g["F4_station_lift_gt1_min"] == f2e.STATION_LIFT_MIN == 12
    assert g["F3_share_range"] == [f2e.SHARE_MIN, f2e.SHARE_MAX] == [0.05, 0.20]
    assert len(g["extension"]["looks"]) == f2e.EXTEND_MAX + 1


def test_evaluate_confirm_filters_window(tmp_path):
    rows = []
    for sid in range(19):
        for day in range(10):
            flagged = day == 0
            s = 2.0 if flagged else (2.0 if day in (1, 2) else 0.3)
            rows.append({"station_id": f"S{sid:02d}", "lead": 1,
                         "date": pd.Timestamp("2027-01-16") + pd.Timedelta(days=day),
                         "s": s, "q_hat": 2.0 if flagged else 1.0})
            rows.append({"station_id": f"S{sid:02d}", "lead": 2,
                         "date": pd.Timestamp("2027-01-16") + pd.Timedelta(days=day),
                         "s": s, "q_hat": 2.0 if flagged else 1.0})
    # a row beyond the 90-day look must be excluded
    rows.append({"station_id": "S00", "lead": 1, "date": pd.Timestamp("2027-04-20"),
                 "s": 5.0, "q_hat": 0.0})
    path = tmp_path / "confirm.parquet"
    pd.DataFrame(rows).to_parquet(path, index=False)
    out = tmp_path / "confirm.json"
    res = f2e.evaluate_confirm(path, out=out, n_boot=200, look=1)
    assert res["window"]["start"] == "2027-01-16" and res["window"]["end"] == "2027-04-15"
    assert res["window"]["days"] == 90
    assert res["lead1"]["metrics"]["days"] == 10
    assert res["lead1"]["metrics"]["flagged_share"] == pytest.approx(0.1)
    assert res["decision"]["passes_F1_F4_both_leads"] is True
    assert res["action"] == "pass"
    assert json.loads(out.read_text(encoding="utf-8"))["action"] == "pass"


def test_power_grid_small():
    rows = _synthetic_rows(n_days=20, stations=3)
    grid = f2e.power_grid({1: rows}, {1: 1.5}, windows=(5, 10), n_sim=3, n_boot=30)
    assert grid["lead1"]["windows"]["5"]["all"] in (0.0, 0.333, 0.667, 1.0)
    assert grid["lead1"]["sequential"]["pass"] >= 0.0
    assert grid["sim"]["n_sim"] == 3
