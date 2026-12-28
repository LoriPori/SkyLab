"""Tests for the Phase 2a fetch layer and availability probe (WP2)."""
import json
from datetime import date

import httpx
import pytest

from fetch_2a import (ARTIFACTS, MODELS_BY_REGION, RAW_2A, QuotaExhausted,
                      archive_end, download, load_registry, models_for,
                      pending, request_params, target_path, variables_for,
                      years_for)
from probe_models_2a import (CANDIDATES, LATEST_ARCHIVE_START,
                             REPRESENTATIVE, derive_features, summarise)


def station(**over):
    base = {"ghcn_id": "POI0000LPLA", "lat": "38.7618", "lon": "-27.0908",
            "elevation": "54.9", "role": "train", "region": "azores"}
    base.update(over)
    return base


def lead(nonnull=100, gaps=0, first="2024-01-01T00:00"):
    return {"n": 100, "nonnull": nonnull, "gaps": gaps, "first": first,
            "last": "2026-12-22T23:00", "null_rate": 1 - nonnull / 100,
            "null_rate_after_start": gaps / max(1, 100 - 1)}


def clean():
    return {"previous_day1": lead(), "previous_day2": lead()}


def gappy():
    """1.01 % of hours missing after the archive start: above MAX_GAP_RATE."""
    return {"previous_day1": lead(99, 1), "previous_day2": lead()}


def absent():
    return {"previous_day1": lead(0, 100, None), "previous_day2": lead(0, 100, None)}


def fake_availability():
    return {"models": {
        "gfs_global": {
            "coverage": {"mainland": {"covered": True}, "azores": {"covered": True},
                         "madeira": {"covered": True}},
            "variables": {"temperature_2m": clean(), "cloud_cover": clean(),
                          "soil_moisture_0_to_1cm": absent()}},
        "ecmwf_ifs025": {
            "coverage": {"mainland": {"covered": True}, "azores": {"covered": True},
                         "madeira": {"covered": True}},
            "variables": {"temperature_2m": clean(), "soil_moisture_0_to_1cm": clean()}},
        "icon_eu": {
            "coverage": {"mainland": {"covered": True}, "madeira": {"covered": True},
                         "azores": {"covered": False}},
            "variables": {"temperature_2m": gappy()}},
        "icon_global": {
            "coverage": {"mainland": {"covered": True}, "azores": {"covered": True},
                         "madeira": {"covered": True}},
            "variables": {"temperature_2m": clean()}},
    }}


def fake_models():
    """Every core model covers every region; temperature is clean everywhere
    and soil moisture is absent from the archive in all of them."""
    models = {}
    for model in ("gfs_global", "ecmwf_ifs025", "icon_eu", "icon_global"):
        models[model] = {
            "coverage": {r: {"covered": True} for r in ("mainland", "azores", "madeira")},
            "variables": {"temperature_2m": clean(), "soil_moisture_0_to_1cm": absent()},
        }
    return models


def test_archive_end_is_lagged_and_capped():
    assert archive_end(date(2026, 12, 25)) == date(2026, 12, 22)
    assert archive_end(date(2027, 2, 1)) == date(2026, 12, 31)
    assert archive_end(date(2026, 1, 10)) == date(2026, 1, 7)


def test_years_for_train_and_test_roles():
    assert years_for(station(role="train")) == ["2024", "2025", "2026"]
    assert years_for(station(role="test")) == ["2026"]


def test_models_for_region():
    assert models_for("azores") == ("gfs_global", "ecmwf_ifs025", "icon_global")
    assert models_for("mainland") == ("gfs_global", "ecmwf_ifs025", "icon_eu")
    assert models_for("madeira") == ("gfs_global", "ecmwf_ifs025", "icon_eu")
    with pytest.raises(ValueError, match="unknown region"):
        models_for("algarve")


def test_registry_is_fully_covered_by_the_model_map():
    rows = load_registry()
    assert len(rows) == 25
    assert {r["region"] for r in rows} == set(MODELS_BY_REGION)
    for row in rows:
        models = models_for(row["region"])
        assert len(models) == 3 and len(set(models)) == 3


def test_ensure_ghcnh_skips_iem_stations():
    from fetch_2a import ensure_ghcnh
    station = {"ghcn_id": "IEMLPPT", "role": "train", "source": "iem"}
    assert ensure_ghcnh(None, station) == []   # no client call, no GHCNh files


def test_summarise_counts_holes_and_leading_nulls():
    times = [f"2024-01-01T0{i}:00" for i in range(10)]
    values = [None, None, 1, 2, None, 4, 5, 6, 7, 8]
    out = summarise(times, values)
    assert out["n"] == 10 and out["nonnull"] == 7
    assert out["first"] == times[2] and out["last"] == times[9]
    assert out["gaps"] == 1                      # the hole at index 4
    assert out["null_rate"] == 0.3
    assert out["null_rate_after_start"] == pytest.approx(1 / 8, abs=1e-4)


def test_summarise_all_null_and_clean():
    times = ["a", "b"]
    empty = summarise(times, [None, None])
    assert empty["nonnull"] == 0 and empty["gaps"] == 2 and empty["first"] is None
    clean_out = summarise(times, [1.0, 2.0])
    assert clean_out["gaps"] == 0 and clean_out["null_rate"] == 0.0


def test_variables_for_scopes_gfs_fields_and_temperature_only_for_the_rest():
    availability = fake_availability()
    assert variables_for(availability, "gfs_global", "mainland") == [
        "cloud_cover", "temperature_2m"]
    assert variables_for(availability, "ecmwf_ifs025", "mainland") == ["temperature_2m"]
    assert variables_for(availability, "icon_global", "azores") == ["temperature_2m"]
    # gappy beyond 1 % -> dropped; uncovered region -> nothing
    assert variables_for(availability, "icon_eu", "mainland") == []
    assert variables_for(availability, "icon_eu", "azores") == []
    assert variables_for(availability, "gfs_global", "madeira") == [
        "cloud_cover", "temperature_2m"]


def test_request_params_lists_both_leads_and_elevation():
    params = request_params(station(), "icon_global", ["temperature_2m", "cloud_cover"],
                            "2024-01-01", "2026-12-22")
    assert params["hourly"] == ("temperature_2m_previous_day1,temperature_2m_previous_day2,"
                                "cloud_cover_previous_day1,cloud_cover_previous_day2")
    assert params["models"] == "icon_global"
    assert params["timezone"] == "UTC"
    assert params["elevation"] == "54.9"
    assert params["start_date"] == "2024-01-01" and params["end_date"] == "2026-12-22"
    no_elevation = request_params(station(elevation=""), "gfs_global", ["temperature_2m"],
                                  "2026-01-01", "2026-12-22")
    assert "elevation" not in no_elevation


def test_target_path():
    assert target_path("POI0000LPLA", "icon_global").name == "POI0000LPLA_icon_global.json"


def test_derive_features():
    features = derive_features(fake_models(), {"gfs_global": {}})
    assert features["temperature_2m"]["usable"] is True
    assert features["temperature_2m"]["archive_start"] == "2024-01-01T00:00"
    assert features["soil_moisture_0_to_1cm"]["usable"] is False
    assert "gfs_global" in features["soil_moisture_0_to_1cm"]["reason"]
    assert features["temperature_850hPa"]["usable"] is False
    assert "previous_day" in features["temperature_850hPa"]["reason"]


def test_derive_features_tolerates_small_gaps_but_not_large_ones():
    models = fake_models()
    for model in models.values():
        for lead_stats in model["variables"]["temperature_2m"].values():
            lead_stats["null_rate_after_start"] = 0.005
    assert derive_features(models, {})["temperature_2m"]["usable"] is True
    for model in models.values():
        for lead_stats in model["variables"]["temperature_2m"].values():
            lead_stats["null_rate_after_start"] = 0.02
    out = derive_features(models, {})["temperature_2m"]
    assert out["usable"] is False and "loses more than" in out["reason"]


def test_derive_features_requires_model_coverage_in_every_region():
    models = fake_models()
    models["icon_eu"]["coverage"]["mainland"]["covered"] = False
    out = derive_features(models, {})["temperature_2m"]
    assert out["usable"] is False and "icon_eu" in out["reason"]
    # icon_eu is not a core model for the Azores, so losing it there is fine
    models = fake_models()
    models["icon_eu"]["coverage"]["azores"]["covered"] = False
    assert derive_features(models, {})["temperature_2m"]["usable"] is True


def test_derive_features_rejects_a_late_archive_start():
    models = fake_models()
    for model in models.values():
        for lead_stats in model["variables"]["temperature_2m"].values():
            lead_stats["first"] = "2024-06-01T00:00"
    out = derive_features(models, {})["temperature_2m"]
    assert out["usable"] is False and "2024-06-01" in out["reason"]


def test_representative_stations_are_in_the_registry():
    rows = {r["ghcn_id"]: r for r in load_registry()}
    for region, station_id in REPRESENTATIVE.items():
        assert rows[station_id]["region"] == region


def test_download_returns_content():
    def handler(request):
        return httpx.Response(200, headers={"x-ratelimit-remaining": "4321"},
                              json={"hourly": {"time": ["t"]}})
    client = httpx.Client(transport=httpx.MockTransport(handler))
    response = download(client, {"latitude": 38.0})
    assert response.status_code == 200
    assert response.json()["hourly"]["time"] == ["t"]


def test_download_raises_quota_exhausted_on_the_hourly_limit():
    def handler(request):
        return httpx.Response(
            429, headers={"retry-after": "120", "x-ratelimit-remaining": "0"},
            json={"error": True,
                  "reason": "Hourly API request limit exceeded. Please try again in the next hour."})
    client = httpx.Client(transport=httpx.MockTransport(handler))
    with pytest.raises(QuotaExhausted) as error:
        download(client, {"latitude": 38.0})
    assert error.value.retry_after == 120


def test_availability_artifact():
    payload = json.loads((ARTIFACTS / "availability.json").read_text(encoding="utf-8"))
    models = payload["models"]
    assert set(models) == {"gfs_global", "ecmwf_ifs025", "icon_eu", "icon_global"}
    for entry in models.values():
        assert entry["probe_region"] == "mainland"
        assert set(entry["coverage"]) == set(REPRESENTATIVE)
        assert set(entry["variables"]) == set(CANDIDATES)
        assert entry["archive_start"] is not None
    assert models["icon_eu"]["coverage"]["azores"]["covered"] is False
    assert models["icon_global"]["coverage"]["azores"]["covered"] is True
    assert all(models["gfs_global"]["coverage"][r]["covered"] for r in REPRESENTATIVE)

    features = payload["features"]
    day0_only = {"cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
                 "soil_moisture_0_to_1cm"}
    expected = [v for v in CANDIDATES if v not in day0_only]
    assert payload["summary"]["usable_features"] == expected
    for variable in day0_only:
        assert "absent" in features[variable]["reason"]
    assert features["temperature_850hPa"]["usable"] is False
    assert set(features["temperature_2m"]["models"]) == {
        "gfs_global", "ecmwf_ifs025", "icon_eu", "icon_global"}
    start = features["temperature_2m"]["archive_start"]
    assert "2024-01-01" <= start <= LATEST_ARCHIVE_START
    assert payload["pressure_level"]["gfs_global"]["previous_day1"]["supported"] is False
    assert payload["notes"]


@pytest.mark.skipif(bool(pending(load_registry())),
                    reason="fetch_2a.py is still running (files missing)")
def test_every_station_model_file_exists_with_both_leads():
    rows = load_registry()
    for row in rows:
        for model in models_for(row["region"]):
            path = target_path(row["ghcn_id"], model)
            assert path.exists(), path.name
            hourly = json.loads(path.read_text(encoding="utf-8"))["hourly"]
            keys = [k for k in hourly if k != "time"]
            assert any(k.endswith("_previous_day1") for k in keys)
            assert any(k.endswith("_previous_day2") for k in keys)
            if row["role"] == "test":
                assert hourly["time"][0].startswith("2026-01-01")
            else:
                assert hourly["time"][0].startswith("2024-01-01")


def test_pending_puts_training_stations_first(tmp_path):
    from fetch_2a import pending
    rows = [station(ghcn_id="B_TEST", role="test"), station(ghcn_id="A_TEST", role="test"),
            station(ghcn_id="C_TRAIN", role="train")]
    pairs = pending(rows, tmp_path)
    assert [s for s, _ in pairs[:3]] == ["C_TRAIN"] * 3
    assert [s for s, _ in pairs[3:6]] == ["A_TEST"] * 3


def test_download_waits_out_minutely_limit_without_consuming_attempts(monkeypatch):
    sleeps = []
    monkeypatch.setattr("time.sleep", lambda s: sleeps.append(s))
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) <= 6:
            return httpx.Response(429, headers={"retry-after": "20", "x-ratelimit-remaining": "40"},
                                  text="Minutely API request limit exceeded. Please try again in one minute.")
        return httpx.Response(200, json={"hourly": {"time": ["t"]}})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    r = download(client, {"latitude": 38.0}, attempts=3)
    assert r.status_code == 200 and len(calls) == 7
    assert len(sleeps) == 6 and all(s >= 15 for s in sleeps)
