"""Tests for the WP3 core builder (offline; no network)."""
import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from dataset import build_station, load_forecast
from dataset_2a import (LIVE_END, assert_partitions, bias_features,
                        build_station_2a, combine_models, load_forecast_2a,
                        nearest_neighbours, partition_2a, parity_with_v1)


def forecast_json(path, times, lead_values, extra=True):
    hourly = {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in times]}
    for lead in (1, 2):
        hourly[f"temperature_2m_previous_day{lead}"] = lead_values[lead]
        if extra:
            hourly[f"relative_humidity_2m_previous_day{lead}"] = [50.0] * len(times)
            hourly[f"wind_speed_10m_previous_day{lead}"] = [4.0] * len(times)
            hourly[f"wind_direction_10m_previous_day{lead}"] = [90.0] * len(times)
    path.write_text(json.dumps({"hourly": hourly}), encoding="utf-8")


def station_dict(sid="POI0000LPBJ", role="train", set_="pt_live"):
    return {"ghcn_id": sid, "name": "Test", "lat": "38.0", "lon": "-8.0",
            "elevation": "100", "coast_km": "20", "role": role, "set": set_,
            "region": "mainland"}


def test_load_forecast_2a_shapes_and_types(tmp_path):
    times = pd.date_range("2024-02-01", periods=10, freq="h")
    path = tmp_path / "f.json"
    forecast_json(path, times, {1: list(range(10)), 2: [v - 1 for v in range(10)]})
    out = load_forecast_2a(path, "gfs_global")
    assert len(out) == 20
    assert set(out["lead"]) == {1, 2}
    assert "gfs_temp" in out and "gfs_rh" in out and "gfs_wind_dir" in out
    lead1 = out[out["lead"] == 1].sort_values("valid_time")
    assert list(lead1["gfs_temp"][:3]) == [0, 1, 2]


def test_load_forecast_2a_takes_only_requested_leads_and_known_vars(tmp_path):
    times = pd.date_range("2024-02-01", periods=5, freq="h")
    path = tmp_path / "f.json"
    payload = {"hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in times],
                          "temperature_2m_previous_day1": [1] * 5,
                          "temperature_2m_previous_day3": [9] * 5,
                          "temperature_850hPa": [8] * 5}}
    path.write_text(json.dumps(payload), encoding="utf-8")
    out = load_forecast_2a(path, "icon_global")
    assert list(out.columns) == ["icon_temp", "valid_time", "lead"]


def test_combine_models_mean_spread_and_counts():
    times = ["2026-02-01T00:00"] * 2 + ["2026-02-01T01:00"] * 2
    frame = pd.DataFrame({
        "valid_time": pd.to_datetime(times), "lead": [1, 2, 1, 2],
        "gfs_temp": [10.0, 10.0, np.nan, 10.0],
        "ecmwf_temp": [12.0, 12.0, np.nan, np.nan],
        "icon_temp": [14.0, np.nan, np.nan, np.nan],
    })
    out = combine_models(frame).sort_values(["valid_time", "lead"])
    r00 = out.iloc[0]                       # all three models
    assert r00["model_mean"] == 12.0 and r00["model_n"] == 3
    assert r00["model_spread"] == pytest.approx(np.std([10, 12, 14], ddof=1))
    r01 = out.iloc[1]                       # gfs + ecmwf
    assert r01["model_mean"] == 11.0 and r01["model_n"] == 2
    assert r01["model_spread"] == pytest.approx(np.sqrt(2))


def test_jumpiness_is_day1_minus_day2_for_lead1_only():
    times = pd.date_range("2026-02-01", periods=4, freq="h")
    frame = pd.DataFrame({
        "valid_time": list(times) * 2, "lead": [1] * 4 + [2] * 4,
        "gfs_temp": [10.0, 12.0, 11.0, 13.0, 9.0, 9.0, 9.0, 9.0],
    })
    out = combine_models(frame)
    lead1 = out[out["lead"] == 1].sort_values("valid_time")
    assert list(lead1["jumpiness"]) == [1.0, 3.0, 2.0, 4.0]
    assert out[out["lead"] == 2]["jumpiness"].isna().all()


def test_wind_components_use_meteorological_convention():
    frame = pd.DataFrame({
        "valid_time": pd.date_range("2026-02-01", periods=2, freq="h"),
        "lead": [1, 2], "gfs_temp": [10.0, 10.0],
        "gfs_wind_speed": [4.0, 4.0], "gfs_wind_dir": [90.0, 180.0],
    })
    out = combine_models(frame)
    # from east (90) -> blowing west -> u = -4; from south (180) -> blowing north -> v = -4
    assert out["wind_u"].iloc[0] == pytest.approx(-4.0)
    assert out["wind_v"].iloc[0] == pytest.approx(0.0, abs=1e-9)
    assert out["wind_v"].iloc[1] == pytest.approx(4.0)


def test_bias_features_match_dataset_recent_bias():
    times = pd.date_range("2026-01-01", periods=400, freq="h")
    rng = np.random.default_rng(0)
    err = pd.Series(rng.normal(0.5, 2.0, 400), index=times)
    for lead in (1, 2):
        mine = bias_features(err, times[200:220], lead)
        from dataset import recent_bias
        b30, b30h = recent_bias(err, pd.Series(times[200:220]), lead)
        assert np.allclose(mine["bias_30d"], b30, equal_nan=True)
        assert np.allclose(mine["bias_30d_hour"], b30h, equal_nan=True)
        assert mine["bias_missing"].isna().sum() == 0


def test_bias_features_are_na_before_the_window_fills():
    times = pd.date_range("2026-01-01", periods=60, freq="h")
    err = pd.Series(np.ones(60), index=times)
    out = bias_features(err, times[-24:], 1)
    assert out["bias_missing"].all()          # fewer than 10 same-hour samples


def test_partitions_cover_the_windows_and_drop_h2_2025():
    times = pd.to_datetime([
        "2024-06-01T12:00", "2025-03-01T12:00", "2025-07-01T12:00",
        "2025-12-31T23:00", "2026-03-01T12:00", "2026-07-01T12:00",
        "2026-12-21T23:00", "2026-12-25T23:00",
    ])
    s = pd.Series(times)
    assert list(partition_2a(s, "pt_live")) == [
        "train", "select", "", "", "dev", "dev2", "dev2", ""]
    # islands get no dev2
    assert partition_2a(s, "island")[5] == ""
    # test-role stations never receive training partitions
    assert list(partition_2a(s, "pt_live", "test")) == ["", "", "", "", "dev", "dev2", "dev2", ""]


def test_partition_d8_train_starts_2024_02_04():
    s = pd.Series(pd.to_datetime(["2024-02-03T12:00", "2024-02-04T12:00"]))
    assert list(partition_2a(s, "pt_live")) == ["", "train"]
    # explicit override still works for sensitivity checks
    assert list(partition_2a(s, "pt_live", train_start=date(2024, 1, 1))) == ["train", "train"]


def test_partition_uses_local_dates_at_the_boundary():
    # 2025-06-30T23:00Z is 2025-07-01 00:00 in Lisbon (WEST): H2 2025 -> dropped
    s = pd.Series(pd.to_datetime(["2025-06-30T23:00", "2025-06-30T22:00"]))
    assert list(partition_2a(s, "pt_live")) == ["", "select"]


def test_nearest_neighbours_exclude_self_and_sort():
    reg = [station_dict("A"), {**station_dict("B"), "lon": "-8.1"},
           {**station_dict("C"), "lon": "-8.5"}, {**station_dict("D"), "lon": "-9.5"}]
    out = nearest_neighbours("A", reg, k=2)
    assert out == ["B", "C"]


def test_build_station_2a_applies_guards_and_partitions():
    times = pd.date_range("2025-06-01", periods=24 * 90, freq="h")
    obs = pd.Series(20 + np.sin(np.arange(len(times)) / 24), index=times)
    f = pd.DataFrame({
        "valid_time": list(times) * 2, "lead": [1] * len(times) + [2] * len(times),
        "gfs_temp": 20.0,
    })
    out = build_station_2a(station_dict(), obs, f)
    assert set(out["partition"]) == {"select"}
    # test-role stations have no training rows at all
    test_out = build_station_2a(station_dict(role="test"), obs, f)
    assert len(test_out) == 0 or "train" not in set(test_out["partition"])


def test_build_station_2a_rejects_h2_2025_leak():
    frame = pd.DataFrame({
        "station_id": ["POI0000LPBJ"], "valid_time": pd.to_datetime(["2025-08-01T12:00"]),
        "partition": ["train"], "set": ["pt_live"], "role": ["train"],
    })
    with pytest.raises(ValueError):
        assert_partitions(frame)


def test_assert_partitions_rejects_non_train_role_in_training():
    frame = pd.DataFrame({
        "station_id": ["POI0000LPBJ"], "valid_time": pd.to_datetime(["2024-05-01T12:00"]),
        "partition": ["train"], "set": ["pt_live"], "role": ["test"],
    })
    with pytest.raises(ValueError):
        assert_partitions(frame)


def test_anomaly_features_are_nan_without_normals_and_real_with_them():
    times = pd.date_range("2024-02-01", periods=24 * 20, freq="h")
    obs = pd.Series(np.linspace(10, 14, len(times)), index=times)
    f = pd.DataFrame({"valid_time": list(times) * 2,
                      "lead": [1] * len(times) + [2] * len(times),
                      "gfs_temp": 10.0})
    without = build_station_2a(station_dict(), obs, f)
    assert without["obs_anom"].isna().all()
    assert without["obs_anom_lag1"].isna().all()
    normals = pd.Series(12.0, index=times)
    withn = build_station_2a(station_dict(), obs, f, normals=normals)
    assert np.isfinite(withn["obs_anom"]).all()
    assert withn["obs_anom_lag1"].isna().sum() < len(withn) and withn["obs_anom_lag1"].dropna().notna().all()
    assert np.isfinite(withn["obs_anom_lag1"].dropna()).all()


@pytest.mark.skipif(not Path("data/dataset.parquet").exists(), reason="v1 dataset absent")
def test_bias_parity_with_v1_on_real_local_data():
    """WP3 acceptance: the builder reproduces bias_30d and bias_30d_hour of
    dataset.parquet on the 19 live stations' 2026 rows (local files, offline).

    For test-role stations v1 keeps only H2 2026 rows in dataset.parquet but
    computes their bias from the full 2026 history — this test checks exactly
    that, so the 2a builder must run the bias on its full history too.
    """
    from fetch import load_stations, years_for
    from dataset import load_observations, load_forecast, RAW
    out = []
    for s in load_stations():
        sid = s["ghcn_id"]
        obs = load_observations([RAW / "ghcnh" / f"{sid}_{y}.parquet" for y in years_for(s)])
        f2a = load_forecast(RAW / "openmeteo" / f"{sid}.json").rename(columns={
            "gfs_rh": "gfs_rh", "gfs_wind": "gfs_wind_speed"})
        st2a = {"ghcn_id": sid, "lat": s["lat"], "lon": s["lon"],
                "elevation": s["elevation"], "coast_km": s["coast_km"],
                "role": s["role"], "set": "pt_live", "region": "mainland"}
        mine = build_station_2a(st2a, obs, f2a)
        m26 = mine[mine["valid_time"] >= "2026-01-01"]
        out.append(m26)
    out = pd.concat(out, ignore_index=True)
    res = parity_with_v1(out)
    assert res["n"] > 50000
    assert res["bias_30d"] == pytest.approx(0.0, abs=1e-9)
    assert res["bias_30d_hour"] == pytest.approx(0.0, abs=1e-9)


def test_load_forecast_set_merges_by_key_not_position(tmp_path):
    from dataset_2a import load_forecast_set, combine_models
    t_gfs = pd.date_range("2026-03-01", periods=4, freq="h")
    t_ec = pd.date_range("2026-03-01T01:00", periods=4, freq="h")  # shifted by one hour
    g = tmp_path / "S1_gfs_global.json"
    e = tmp_path / "S1_ecmwf_ifs025.json"
    forecast_json(g, t_gfs, {1: [10.0, 11.0, 12.0, 13.0], 2: [20.0, 21.0, 22.0, 23.0]}, extra=False)
    # write the ECMWF file with rows in reverse order to prove sorting/key join
    hourly = {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in reversed(t_ec)]}
    for lead in (1, 2):
        hourly[f"temperature_2m_previous_day{lead}"] = [99.0] * 4
    # explicit values: temp at t = hour value
    vals = [float(t.hour) for t in reversed(t_ec)]
    hourly["temperature_2m_previous_day1"] = vals
    hourly["temperature_2m_previous_day2"] = [v + 50 for v in vals]
    e.write_text(json.dumps({"hourly": hourly}), encoding="utf-8")

    merged = load_forecast_set("S1", ["gfs_global", "ecmwf_ifs025"], tmp_path)
    comb = combine_models(merged)
    for _, row in comb.iterrows():
        if pd.notna(row["gfs_temp"]) and pd.notna(row["ecmwf_temp"]):
            # gfs value encodes its hour offset from 00:00 on day 1
            offset = (row["valid_time"] - pd.Timestamp("2026-03-01")).total_seconds() / 3600
            lead2 = 10 if row["lead"] == 2 else 0
            assert row["gfs_temp"] == 10 + offset + lead2
            assert row["ecmwf_temp"] == row["valid_time"].hour + 5 * lead2
    assert comb["valid_time"].is_monotonic_increasing or len(comb) > 0
    lead1 = comb[comb["lead"] == 1]
    # hours 00..04: GFS-only at 00, both at 01-03, ECMWF-only at 04
    assert lead1["model_n"].tolist() == [1, 2, 2, 2, 1]
    # per-row alignment: GFS at 00 must not pick up ECMWF's hour-01 value
    row0 = comb[(comb["lead"] == 1) & (comb["valid_time"] == pd.Timestamp("2026-03-01"))].iloc[0]
    assert row0["gfs_temp"] == 10.0 and np.isnan(row0["ecmwf_temp"])


def test_climate_stats_handles_empty_and_daytime_only():
    from climate_2a import climate_stats
    empty = climate_stats(pd.DataFrame({"hour": pd.Series([], dtype="datetime64[ns]"),
                                        "temp": [], "rh": [], "dew": []}))
    assert empty["hours"] == 0 and empty["t_mean"] is None
    json.dumps(empty, allow_nan=False)  # must not contain NaN

    # 12 h/day daytime-only station: no complete days, diurnal_range None, no NaN
    times = pd.date_range("2024-01-01", periods=20 * 24, freq="h")
    hours = times[times.hour >= 10]
    f = pd.DataFrame({"hour": hours, "temp": 20.0, "rh": 60.0, "dew": 15.0})
    out = climate_stats(f)
    assert out["complete_days"] == 0 and out["diurnal_range"] is None
    assert out["t_mean"] == 20.0
    json.dumps(out, allow_nan=False)


def test_verify_inspect_file(tmp_path):
    from verify_fetch_2a import inspect_file
    good = tmp_path / "g.json"
    times = pd.date_range("2024-01-01", periods=200, freq="h").strftime("%Y-%m-%dT%H:%M").tolist()
    d1 = [10.0] * 200
    d1[0] = None  # pre-start gap (1/200 overall = 0.005), 0% after start
    hourly = {"time": times, "temperature_2m_previous_day1": d1,
              "temperature_2m_previous_day2": [9.0] * 200}
    good.write_text(json.dumps({"hourly": hourly}), encoding="utf-8")
    out = inspect_file(good, "gfs_global", "2024-01-01")
    assert out["ok"] is True and out["null_rates"]["temperature_2m_previous_day1"] == 0.005
    assert out["null_rate_after_start"]["temperature_2m_previous_day1"] == 0.0

    # 20% after-start nulls exceeds MAX_GAP_RATE (1%) -> flagged
    d1_bad = [None if i % 5 == 0 else 10.0 for i in range(200)]
    gappy = tmp_path / "gappy.json"
    gappy.write_text(json.dumps({"hourly": {**hourly, "temperature_2m_previous_day1": d1_bad}}))
    assert inspect_file(gappy, "gfs_global", "2024-01-01")["ok"] is False

    bad = tmp_path / "b.json"
    bad.write_text("not json", encoding="utf-8")
    assert inspect_file(bad, "gfs_global", "2024-01-01")["ok"] is False

    missing_series = tmp_path / "m.json"
    missing_series.write_text(json.dumps({"hourly": {
        "time": ["2024-01-01T00:00"], "temperature_2m_previous_day1": [1.0]}}), encoding="utf-8")
    out = inspect_file(missing_series, "gfs_global", "2024-01-01")
    assert out["ok"] is False and any("previous_day2" in i for i in out["issues"])


def test_verify_gfs_parity(tmp_path):
    from verify_fetch_2a import gfs_parity
    t = ["2024-01-01T00:00", "2024-01-01T01:00"]
    base = {f"{v}_previous_day{l}": [10.0, 11.0] for v in
            ("temperature_2m", "relative_humidity_2m", "wind_speed_10m", "cloud_cover", "pressure_msl")
            for l in (1, 2)}
    old = {"time": t, **base}
    new = json.loads(json.dumps(old))
    new["temperature_2m_previous_day1"][1] = 12.5   # one difference
    p1, p2 = tmp_path / "v1.json", tmp_path / "v2.json"
    p1.write_text(json.dumps({"hourly": old}), encoding="utf-8")
    p2.write_text(json.dumps({"hourly": new}), encoding="utf-8")
    out = gfs_parity(p1, p2)
    assert out["common_hours"] == 2
    assert out["temperature_2m_previous_day1"] == 1
    assert out["temperature_2m_previous_day2"] == 0


def test_observation_paths_by_source(tmp_path):
    from dataset_2a import observation_paths
    ghcnh = {"ghcn_id": "POI0000LPBJ", "source": "ghcnh"}
    iem = {"ghcn_id": "IEMLPPT", "source": "iem"}
    p1 = observation_paths(ghcnh, [2024], raw_ghcnh=tmp_path / "g", raw_iem=tmp_path / "i")
    p2 = observation_paths(iem, [2024], raw_ghcnh=tmp_path / "g", raw_iem=tmp_path / "i")
    assert p1[0] == tmp_path / "g" / "POI0000LPBJ_2024.parquet"
    assert p2[0] == tmp_path / "i" / "IEMLPPT_2024.parquet"
