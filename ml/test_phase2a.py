"""Tests for the Phase 2a guards (WP0)."""
from datetime import date

import pandas as pd
import pytest

from guards_2a import (FORBIDDEN_PERIODS, FORBIDDEN_STATIONS, assert_trainable,
                       forbidden_mask, forbidden_stations, local_date, load_stations)


def frame(rows):
    return pd.DataFrame(rows, columns=["station_id", "valid_time"])


def test_forbidden_stations_are_the_twelve_test_only_stations():
    assert len(FORBIDDEN_STATIONS) == 12
    assert FORBIDDEN_STATIONS == forbidden_stations()
    assert FORBIDDEN_STATIONS == {
        s["ghcn_id"] for s in load_stations() if s["role"] == "test"}
    assert "POM00008548" in FORBIDDEN_STATIONS       # Coimbra Cernache
    assert "POI0000LPBJ" not in FORBIDDEN_STATIONS   # Beja, train


def test_periods_are_the_two_closed_windows():
    assert FORBIDDEN_PERIODS == (
        (date(2025, 7, 1), date(2026, 1, 1)),
        (date(2026, 12, 26), None),
    )


def test_trainable_rows_pass():
    good = frame([
        ("POI0000LPBJ", "2024-06-01T12:00"),
        ("POI0000LPBJ", "2025-06-30T12:00"),   # H1 2025, select
        ("POI0000LPBJ", "2026-01-01T00:00"),   # first hour of 2026
        ("POI0000LPBJ", "2026-03-01T12:00"),   # dev
        ("POI0000LPBJ", "2026-12-21T23:00"),   # dev2, last day of H2 2026
        ("POI0000LPBJ", "2026-12-25T23:00"),   # last hour before the live window
    ])
    assert not forbidden_mask(good).any()
    assert_trainable(good)


def test_h2_2025_is_forbidden():
    for valid in ("2025-07-01T00:00", "2025-09-15T12:00", "2025-12-31T23:00"):
        with pytest.raises(ValueError):
            assert_trainable(frame([("POI0000LPBJ", valid)]))


def test_live_window_is_forbidden():
    assert_trainable(frame([("POI0000LPBJ", "2026-12-25T23:00")]))
    with pytest.raises(ValueError):
        assert_trainable(frame([("POI0000LPBJ", "2026-12-26T00:00")]))
    with pytest.raises(ValueError):
        assert_trainable(frame([("POI0000LPBJ", "2027-01-05T12:00")]))


def test_local_day_boundary():
    # 23:00 UTC on 30 June is 00:00 WEST on 1 July: the first local hour of H2 2025.
    assert local_date(pd.Series(["2025-06-30T23:00"])).iloc[0] == date(2025, 7, 1)
    with pytest.raises(ValueError):
        assert_trainable(frame([("POI0000LPBJ", "2025-06-30T23:00")]))
    assert_trainable(frame([("POI0000LPBJ", "2025-06-30T22:00")]))


def test_forbidden_station_raises():
    with pytest.raises(ValueError):
        assert_trainable(frame([("POM00008548", "2024-06-01T12:00")]))
    with pytest.raises(ValueError):
        assert_trainable(frame([("POM00008548", "2026-03-01T12:00")]))


def test_mixed_frame_reports_every_violation():
    mixed = frame([
        ("POI0000LPBJ", "2024-06-01T12:00"),
        ("POM00008548", "2024-06-01T12:00"),
        ("POI0000LPBJ", "2025-08-01T12:00"),
    ])
    with pytest.raises(ValueError, match="2 forbidden"):
        assert_trainable(mixed)
    assert int(forbidden_mask(mixed).sum()) == 2


def test_missing_columns_raise():
    with pytest.raises(ValueError, match="station_id"):
        forbidden_mask(pd.DataFrame({"valid_time": ["2024-06-01T12:00"]}))
    with pytest.raises(ValueError, match="valid_time"):
        forbidden_mask(pd.DataFrame({"station_id": ["POI0000LPBJ"]}))


def test_empty_frame_and_string_dates():
    empty = frame([])
    assert forbidden_mask(empty).empty
    assert_trainable(empty)
    strings = frame([("POI0000LPBJ", "2024-06-01")])
    assert not forbidden_mask(strings).any()


def test_mask_keeps_the_frame_index():
    indexed = frame([("POI0000LPBJ", "2024-06-01T12:00"),
                     ("POM00008548", "2024-06-01T12:00")])
    indexed.index = [10, 20]
    mask = forbidden_mask(indexed)
    assert list(mask.index) == [10, 20]
    assert list(mask) == [False, True]


# --- WP1: station registry ------------------------------------------------

import csv
import json
from datetime import datetime

from guards_2a import FORBIDDEN_STATIONS, load_stations
from stations_2a import (DUPLICATES, FOREIGN, MIN_HPD, YEARS, classify,
                         clean_name, expected_days, hpd)


def registry():
    with open("stations_2a.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def test_region_classification():
    assert classify(38.7618, -27.0908) == ("island", "azores")   # Lajes
    assert classify(32.6979, -16.7745) == ("island", "madeira")  # Madeira
    assert classify(33.05, -16.33) == ("island", "madeira")      # Porto Santo
    assert classify(38.57, -7.90) == ("pt_new", "mainland")      # Evora


def test_hpd_and_expected_days():
    assert hpd(8709, 366) == 23.8
    assert hpd(0, 0) == 0.0
    assert expected_days(2024, None) == 366
    assert expected_days(2025, None) == 365
    assert expected_days(2026, None) == 0
    assert expected_days(2026, datetime(2026, 6, 1, 12)) == 152
    # capped at the end of the live window, whatever the file holds
    assert expected_days(2026, datetime(2027, 1, 5, 12)) == 355


def test_registry_shape():
    rows = registry()
    assert len(rows) == 25
    sets = [r["set"] for r in rows]
    assert sets.count("pt_live") == 19
    assert sets.count("island") == 5
    assert sets.count("pt_new") == 1          # IEMLPPT (D12)
    assert len({r["ghcn_id"] for r in rows}) == 25
    live = {s["ghcn_id"] for s in load_stations()}
    assert {r["ghcn_id"] for r in rows if r["set"] == "pt_live"} == live


def test_every_new_station_passes_the_coverage_rule():
    for r in registry():
        if r["set"] == "pt_live":
            assert r["role"] in ("train", "test")
            continue
        assert r["role"] == "train"
        for year in YEARS:
            assert float(r[f"hpd{year}"]) >= MIN_HPD, (r["name"], year)
        assert r["ipma_id"] == ""
        assert float(r["coast_km"]) < 10
        if r["source"] == "iem":
            assert r["set"] == "pt_new" and r["region"] == "mainland"
        else:
            assert r["source"] == "ghcnh"
            assert r["region"] in ("azores", "madeira")


def test_lisboa_portela_recovered_via_iem():
    rows = {r["ghcn_id"]: r for r in registry()}
    lppt = rows["IEMLPPT"]
    assert lppt["icao"] == "LPPT" and lppt["name"] == "Lisboa Portela"
    assert lppt["role"] == "train" and lppt["set"] == "pt_new"
    assert lppt["region"] == "mainland" and lppt["source"] == "iem"
    assert float(lppt["lat"]) == 38.781 and float(lppt["lon"]) == -9.136
    assert float(lppt["elevation"]) == 123.0
    # terrain columns filled by terrain.py
    assert lppt["grid_elev"] and lppt["elev_diff"] and lppt["relief_5km"]
    with open("artifacts_2a/stations_2a.json", encoding="utf-8") as f:
        payload = json.load(f)
    assert "IEMLPPT" in payload["kept"] and "IEMLPPT" in payload["iem"]
    recovered = [e for e in payload["excluded"] if e["ghcn_id"] == "POU00008536"]
    assert recovered and "recovered via IEM ASOS as IEMLPPT" in recovered[0]["reason"]


def test_island_stations_are_the_five_with_full_history():
    islands = {r["name"]: r for r in registry() if r["set"] == "island"}
    assert set(islands) == {"Lajes", "Madeira", "Ponta Delgada",
                            "Porto Santo Madeira Islands", "Santa Maria Azores"}
    assert islands["Lajes"]["region"] == "azores"
    assert islands["Madeira"]["region"] == "madeira"


def test_no_trainable_row_is_forbidden():
    trainable = {r["ghcn_id"] for r in registry() if r["role"] == "train"}
    assert trainable & FORBIDDEN_STATIONS == set()
    assert len(trainable) == 13


def test_excluded_ids_never_reach_the_registry():
    kept = {r["ghcn_id"] for r in registry()}
    assert kept & set(FOREIGN) == set()
    assert kept & set(DUPLICATES) == set()
    assert not any("Évora" == r["name"] or "Lisboa (Portela)" == r["name"]
                   or r["name"] in ("Sintra", "Alverca", "Ota") for r in registry())


def test_artifact_lists_every_exclusion_with_a_reason():
    with open("artifacts_2a/stations_2a.json", encoding="utf-8") as f:
        payload = json.load(f)
    assert len(payload["kept"]) == 25
    assert len(payload["excluded"]) == 52
    assert all(e["reason"] for e in payload["excluded"])
    failed = {e["name"] for e in payload["excluded"]
              if e["reason"].startswith("coverage")}
    assert {"Sintra", "Alverca", "Évora", "Lisboa (Portela)", "Ota"} <= failed


def test_clean_name():
    assert clean_name("BRAGANCA") == "Bragança"
    assert clean_name("EVORA") == "Évora"
    assert clean_name("PORTO SERRA DO PILAR") == "Porto Serra Do Pilar"
