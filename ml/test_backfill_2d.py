"""Tests for the Phase 2d GEFS backfill planner and Range extraction."""
from __future__ import annotations

import numpy as np
import pandas as pd

import backfill_2d_gefs as bf
import gefs_tiles as gt


def test_plan_pilot_and_full():
    pilot = bf.plan("pilot")
    assert pilot["days"] == 45
    assert pilot["files"] == 45 * 31 * 8
    assert 5.0 < pilot["transfer_gb"] < 5.6
    full = bf.plan("full")
    assert full["days"] == 174
    assert full["files"] == 174 * 31 * 8
    assert 20.0 < full["transfer_gb"] < 21.0
    assert pilot["dev_end"] == full["dev_end"] == "2026-12-21"


def test_grid_cell_maps_portuguese_station():
    row, col = bf.grid_cell(38.079, -7.932)
    assert 0 <= row < gt.GEFS_NJ and 0 <= col < gt.GEFS_NI
    lat = -90.0 + row * 0.5
    lon = col * 0.5
    assert abs(lat - 38.079) <= 0.5 and min(abs(lon - (-7.932)),
                                            360 - abs(lon - (-7.932))) <= 0.5


def test_spread_features_and_join_scores():
    rows = []
    for lead in (1, 2):
        for member, temp in zip(("gec00", "gep01", "gep02"), (10.0, 11.0, 12.0)):
            rows.append({"issue": "2026-12-20", "station_id": "A", "lead": lead,
                         "valid_date": "2026-12-21", "member": member,
                         "temp_mean": temp})
    feats = bf.spread_features(pd.DataFrame(rows))
    assert len(feats) == 2
    assert (feats["n_members"] == 3).all()
    assert (feats["spread_sd"] > 0).all()
    assert (feats["spread_iqr"] > 0).all()
    scores = pd.DataFrame({"station_id": ["A", "A"], "lead": [1, 2],
                           "date": [pd.Timestamp("2026-12-21").date()] * 2,
                           "y": [11.0, 11.0], "mean": [10.5, 10.5], "s": [0.5, 0.5]})
    joined = bf.join_scores(feats, scores)
    assert len(joined) == 2 and (joined["abs_error"] == 0.5).all()
    assert (joined["covered"] == 1.0).all()


def test_fetch_member_step_uses_range(monkeypatch):
    calls = []
    idx_text = "1:0:d=2026122000:TMAX:2 m above ground:48 hour fcst:ENS=ctl\n"

    def fake_http(url, rng=None):
        calls.append((url, rng))
        return idx_text.encode() if url.endswith(".idx") else b""

    def fake_pick(rows, fh):
        return {"TMAX": (100, 199), "TMIN": (200, 299), "Z500": (0, 99)}

    def fake_decode(blob, order, fh, member):
        assert order == ["TMAX", "TMIN"]
        tmax = np.zeros((gt.GEFS_NJ, gt.GEFS_NI), dtype="float32") + 280.0
        tmin = np.zeros((gt.GEFS_NJ, gt.GEFS_NI), dtype="float32") + 270.0
        tmax[0, 0] = 283.15
        tmin[0, 0] = 273.15
        return {"TMAX": tmax, "TMIN": tmin}

    monkeypatch.setattr(gt, "http", fake_http)
    monkeypatch.setattr(gt, "pick_fields", fake_pick)
    monkeypatch.setattr(gt, "decode_chunk", fake_decode)
    result = bf.fetch_member_step(
        pd.Timestamp("2026-12-20").to_pydatetime(), gt.MEMBERS[0], 48,
        {"POI0000LPBJ": (0, 0)})
    assert calls[1][1] == "bytes=100-299"
    assert abs(result[("POI0000LPBJ", 48)] - 278.15) < 1e-3
