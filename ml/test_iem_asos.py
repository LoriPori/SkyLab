"""Offline tests for the IEM ASOS LPPT reader (D12)."""
from datetime import date

import numpy as np
import pytest

from iem_asos import (COLUMNS, coverage_stats, f_to_c, parse_asos, raw_path,
                      relative_humidity, request_params, split_years)

SAMPLE = """station,valid,tmpf,dwpf,drct,sknt,alti,mslp
LPPT,2024-01-01 00:00,53.60,48.20,290.00,12.00,30.03,M
LPPT,2024-01-01 01:00,51.80,46.40,VRB,8.00,30.06,M
LPPT,2024-01-01 02:00,M,M,180.00,M,29.92,M
LPPT,2024-01-01 00:00,53.60,48.20,290.00,12.00,30.03,M
LPPT,2025-01-01 00:00,41.00,37.40,0.00,0.00,30.00,T
"""


def test_conversions():
    assert f_to_c(53.6) == 12.0
    assert f_to_c(51.8) == 11.0
    assert np.isnan(f_to_c(float("nan")))
    assert relative_humidity(12.0, 9.0) == pytest.approx(81.9, abs=0.1)
    assert np.isnan(relative_humidity(12.0, float("nan")))


def test_request_params_uses_exclusive_end_across_month_end():
    p = request_params(date(2024, 1, 1), date(2024, 12, 31))
    assert (p["year1"], p["month1"], p["day1"]) == (2024, 1, 1)
    assert (p["year2"], p["month2"], p["day2"]) == (2025, 1, 1)
    assert p["report_type"] == "3" and p["tz"] == "Etc/UTC"
    p2 = request_params(date(2024, 2, 1), date(2024, 2, 28))
    assert (p2["month2"], p2["day2"]) == (2, 29)


def test_parse_asos_units_and_missing():
    df = parse_asos(SAMPLE)
    assert list(df.columns) == COLUMNS
    assert len(df) == 4                       # duplicate 00:00 dropped
    row = df.iloc[0]
    assert row["DATE"] == "2024-01-01 00:00:00"
    assert row["temperature"] == 12.0
    assert row["dew_point_temperature"] == 9.0
    assert row["relative_humidity"] == pytest.approx(81.9, abs=0.1)
    assert row["wind_direction"] == 290.0
    assert row["wind_speed"] == pytest.approx(6.2, abs=0.05)
    assert row["pressure"] == pytest.approx(1016.9, abs=0.1)
    assert np.isnan(df.iloc[1]["wind_direction"])          # VRB
    third = df.iloc[2]
    assert np.isnan(third["temperature"]) and np.isnan(third["wind_speed"])
    assert third["wind_direction"] == 180.0
    assert third["pressure"] == pytest.approx(1013.2, abs=0.1)
    assert df.iloc[3]["temperature"] == 5.0                # 41 F


def test_split_years_and_coverage():
    df = parse_asos(SAMPLE)
    years = split_years(df)
    assert set(years) == {2024, 2025}
    assert len(years[2024]) == 3
    stats = coverage_stats(df)
    assert stats[2024]["hours"] == 2                       # 02:00 has no temperature
    assert stats[2024]["days"] == 366
    assert stats[2024]["hpd"] == round(2 / 366, 2)


def test_raw_path_uses_registry_id(tmp_path):
    assert raw_path(2024, tmp_path).name == "IEMLPPT_2024.parquet"
