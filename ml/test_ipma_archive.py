"""Offline tests for the hourly IPMA observations archive (D13)."""
import json

import numpy as np
import pandas as pd
import pytest

from ipma_archive import COLUMNS, archive, merge_rows, parse_observations
from publish import LocalStore

BASE = {"temperatura": 12.8, "humidade": 49.0, "intensidadeVento": 3.2,
        "intensidadeVentoKM": 11.5, "idDireccVento": 2, "precAcumulada": 0.0,
        "pressao": 1030.4, "radiacao": -99.0}


def _payload():
    return {
        "2026-12-25T20:00": {
            "1210881": dict(BASE),
            "1210580": None,                                   # station without values
            "1200501": {**BASE, "temperatura": -99.0, "pressao": -99.0},
        },
        "2026-12-25T21:00": {
            "1210881": {**BASE, "temperatura": 13.5, "radiacao": 0.0},
        },
    }


def test_parse_observations_sentinel_and_null_station():
    df = parse_observations(_payload())
    assert list(df.columns) == COLUMNS
    assert len(df) == 3                                        # None station skipped
    assert df["time_utc"].max() == pd.Timestamp("2026-12-25 21:00")
    hot = df[(df.station_id == 1210881) & (df.time_utc == pd.Timestamp("2026-12-25 21:00"))].iloc[0]
    assert hot.temperatura_c == 13.5 and hot.radiacao == 0.0
    missing = df[df.station_id == 1200501].iloc[0]
    assert np.isnan(missing.temperatura_c) and np.isnan(missing.pressao_hpa)
    assert np.isnan(df[df.station_id == 1210881].iloc[0].radiacao)  # -99 -> NaN


def test_merge_rows_dedupes_last_wins():
    a = parse_observations(_payload())
    b = parse_observations({"2026-12-25T21:00": {"1210881": {**BASE, "temperatura": 14.0}}})
    merged = merge_rows(a, b)
    assert len(merged) == 3
    val = merged[(merged.station_id == 1210881)
                 & (merged.time_utc == pd.Timestamp("2026-12-25 21:00"))].iloc[0]
    assert val.temperatura_c == 14.0


def test_archive_writes_daily_files_and_is_idempotent(tmp_path):
    store = LocalStore(tmp_path)
    stations = {"type": "FeatureCollection", "features": []}
    s1 = archive(store, _payload(), stations_payload=stations)
    assert s1["rows_in_payload"] == 3 and s1["rows_added"] == 3
    assert s1["timestamps_in_payload"] == 2
    assert s1["latest_observation_utc"] == "2026-12-25T21:00"
    assert store.ls("observations") == ["2026-12-25.parquet"]
    s2 = archive(store, _payload())
    assert s2["rows_added"] == 0
    df = pd.read_parquet(tmp_path / "observations" / "2026-12-25.parquet")
    assert len(df) == 3 and not df.duplicated(["station_id", "time_utc"]).any()
    latest = json.loads((tmp_path / "latest.json").read_text(encoding="utf-8"))
    assert "IPMA" in latest["source"]
    assert latest["days"]["2026-12-25"]["rows_in_file"] == 3
    assert (tmp_path / "stations.json").exists()


def test_archive_second_day_creates_new_file(tmp_path):
    store = LocalStore(tmp_path)
    archive(store, _payload())
    s = archive(store, {"2026-12-26T00:00": {"1210881": {"temperatura": 11.0}}})
    assert s["days"]["2026-12-26"]["rows_added"] == 1
    assert sorted(store.ls("observations")) == ["2026-12-25.parquet", "2026-12-26.parquet"]


def test_archive_rejects_empty_payload(tmp_path):
    with pytest.raises(ValueError):
        archive(LocalStore(tmp_path), {"2026-12-25T20:00": {"1": None}})
