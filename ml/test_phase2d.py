"""Tests for Phase 2d ensemble spread features and SVG plotting."""
from __future__ import annotations

import json
from datetime import date
from urllib.parse import parse_qs, urlsplit

import numpy as np
import pandas as pd

import phase2d_spread as p2d
from fetch import load_stations


def test_fetch_url_contains_model_and_coordinates():
    station = load_stations()[0]
    parsed = urlsplit(p2d.fetch_url(station))
    assert parsed.scheme == "https"
    assert parsed.hostname == "ensemble-api.open-meteo.com"
    assert parsed.path == "/v1/ensemble"
    query = parse_qs(parsed.query)
    assert query["models"] == [p2d.MODEL]
    assert query["latitude"] == [str(station["lat"])]
    assert query["longitude"] == [str(station["lon"])]


def _payload():
    times = [f"2026-12-28T{h:02d}:00" for h in range(24)]
    hourly = {"time": times}
    for i in range(1, 4):
        hourly[f"temperature_2m_member{i:02d}"] = [10.0 + i + 0.1 * h for h in range(24)]
    hourly["temperature_2m_member04"] = [None] * 24
    return {"hourly": hourly}


def test_member_frame_and_daily_spread():
    frame = p2d.member_frame(_payload())
    assert list(frame.columns) == ["time", "temperature_2m_member01",
                                   "temperature_2m_member02",
                                   "temperature_2m_member03",
                                   "temperature_2m_member04"]
    item = p2d.daily_spread(frame, date(2026, 12, 27), 1)
    assert item["n_members"] == 3
    assert item["valid_date"] == "2026-12-28"
    assert item["spread_sd"] > 0 and item["spread_iqr"] > 0
    assert item["spread_p90_p10"] >= item["spread_iqr"]
    assert p2d.daily_spread(frame, date(2026, 12, 27), 2) is None


def test_spread_rows_reads_snapshot(tmp_path):
    sid = load_stations()[0]["ghcn_id"]
    (tmp_path / f"{sid}_2026-12-27.json").write_text(json.dumps(_payload()), encoding="utf-8")
    rows = p2d.spread_rows(tmp_path, date(2026, 12, 27), stations=load_stations()[:1])
    assert len(rows) == 1 and rows.iloc[0]["n_members"] == 3


def test_plots_are_valid_svg(tmp_path):
    rows = p2d._demo_rows(days=20)
    diffs = np.random.default_rng(42).normal(-0.05, 0.1, 500)
    names = p2d.plot_all(rows, tmp_path, diffs=diffs, source="TEST FIXTURE")
    assert len(names) == 4
    for name in names:
        text = (tmp_path / name).read_text(encoding="utf-8")
        assert text.startswith("<svg") and 'viewBox="0 0 720 400"' in text
        assert "TEST FIXTURE" in text and text.strip().endswith("</svg>")
