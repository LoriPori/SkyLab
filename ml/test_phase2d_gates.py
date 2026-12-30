"""Tests for Phase 2d offline gate evaluation (phase2d_gates.py)."""
from __future__ import annotations

import json
from datetime import date

import numpy as np
import pandas as pd

import phase2d_gates as g2d
import phase2d_spread as p2d


def _spread_parquet(tmp_path):
    rows = []
    for sid in ("S1", "S2"):
        for lead in (1, 2):
            for i, day in enumerate(("2026-07-01", "2026-07-02", "2026-07-03")):
                rows.append({
                    "station_id": sid, "lead": lead, "valid_date": day, "date": day,
                    "n_members": 31, "ens_mean": 10.0 + i, "spread_sd": 0.5 + 0.1 * i,
                    "spread_iqr": 0.4, "spread_p90_p10": 0.8, "spread_minmax": 1.2,
                    "y": 10.5, "mean": 10.0, "s": 0.5 + 0.2 * i, "abs_error": 0.5 + 0.2 * i,
                    "covered": 1.0,
                })
    path = tmp_path / "spread_scores.parquet"
    pd.DataFrame(rows).to_parquet(path, index=False)
    return path


def test_spread_frame_derives_b4_features(tmp_path):
    path = _spread_parquet(tmp_path)
    src = pd.read_parquet(path)
    frame = g2d.spread_frame(path)
    assert list(frame.columns) == ["station_id", "lead", "date"] + g2d.B4
    assert frame["date"].iloc[0] == date(2026, 7, 1)
    expected = (src["ens_mean"] - src["mean"]).to_numpy()
    assert np.allclose(np.sort(frame["ens_mean_minus_c0"].to_numpy()), np.sort(expected))
    first = frame[(frame["station_id"] == "S1") & (frame["lead"] == 1)].sort_values("date")
    assert np.isnan(first["spread_change"].iloc[0])
    assert np.isclose(first["spread_change"].iloc[1], 0.1)


def test_attach_b4_inner_joins_on_date(tmp_path):
    spread = g2d.spread_frame(_spread_parquet(tmp_path))
    frame = pd.DataFrame({
        "station_id": ["S1", "S1", "S9"],
        "lead": [1, 1, 1],
        "date": [date(2026, 7, 1), pd.Timestamp("2026-07-02"), date(2026, 7, 1)],
        "s": [0.5, 0.7, 1.0], "q_ref": [1.0, 1.0, 1.0], "q_rolling": [1.0, 1.0, 1.0],
    })
    merged = g2d.attach_b4(frame, spread)
    assert len(merged) == 2
    assert set(merged["station_id"]) == {"S1"}
    assert merged["spread_sd"].notna().all()


def test_oracle_ceilings_bounds():
    rng = np.random.default_rng(0)
    n = 400
    spread = rng.uniform(0.3, 1.2, n)
    s = np.abs(rng.normal(0, 1, n))
    part = pd.DataFrame({"s": s, "q_rolling": np.full(n, 1.5), "spread_sd": spread})
    out = g2d.oracle_ceilings(part)
    assert out["perfect_spread"]["coverage"] == 1.0
    assert out["perfect_spread"]["is_gain_pct"] > 0
    assert out["spread_scaling"]["coverage"] > 0.7
    assert 0 < out["spread_scaling"]["a"] < 10


def test_rename_gates_maps_g_to_d():
    gates = {"G1_pinball_ci_excludes_zero": True, "G5_easy_days_and_flag_lift": False}
    out = g2d.rename_gates(gates)
    assert out == {"D1_pinball_ci_excludes_zero": True, "D5_easy_days_and_flag_lift": False}


def test_per_station_gains_sign(monkeypatch):
    frame = pd.DataFrame({
        "station_id": ["S1"] * 4 + ["S2"] * 4,
        "s": [0.5, 0.6, 0.7, 0.8] * 2,
        "q_rolling": [1.0] * 8,
        "target": [0.5] * 8,
    })
    monkeypatch.setattr(g2d, "fit_predict_fold", lambda f, sid, cols, model: (np.array([0.9]), 1))
    gains = g2d.per_station_gains(frame, ["x"], "ridge", 1.0)
    assert set(gains) == {"S1", "S2"}
    assert all(v > 0 for v in gains.values())


def test_p3_p4_plots_valid_svg(tmp_path):
    p2d.plot_p3_oracles([{"label": "perfect", "lead1": 12.0, "lead2": 9.0},
                         {"label": "B4", "lead1": -1.0, "lead2": None}],
                        tmp_path / "P3.svg", source="TEST FIXTURE")
    p2d.plot_p4_loso({"POM00008568": {"lead1": 1.0, "lead2": -0.5},
                      "POI0000LPBJ": {"lead1": 0.2, "lead2": 0.3}},
                     tmp_path / "P4.svg", source="TEST FIXTURE")
    for name in ("P3.svg", "P4.svg"):
        text = (tmp_path / name).read_text(encoding="utf-8")
        assert text.startswith("<svg") and text.rstrip().endswith("</svg>")
        assert "TEST FIXTURE" in text
