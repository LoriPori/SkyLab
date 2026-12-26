"""Offline tests for WP4 normals/terrain and the WP3 normals/lag wiring."""
import json
import math
from datetime import date

import httpx
import numpy as np
import pandas as pd
import pytest

from dataset_2a import anomaly_obs_time, build_station_2a
from normals import (build_station_normals, combine_sources, fit_harmonics,
                     normal_for_timestamps, normal_series_for, parse_era5_chunks,
                     predict_harmonics, with_provenance)
from terrain import (collect_terrain, destination_point, elev_diff,
                     haversine_km, parse_elevations, relief_5km, ring_points,
                     terrain_params)


def synthetic_hourly(start, end):
    ts = pd.date_range(start, end, freq="h", inclusive="left")
    from normals import fit_t
    t = fit_t(ts.month, ts.day)
    vals = (12 + 9 * np.cos(2 * np.pi * t / 365.0)
            + 3 * np.sin(2 * np.pi * ts.hour / 24)
            + 1.2 * np.cos(4 * np.pi * t / 365.0))
    return pd.DataFrame({"hour": ts, "temp": vals})


def test_normals_table_shape_and_completeness():
    table = build_station_normals(synthetic_hourly("2023-01-01", "2026-01-01"))
    assert len(table) == 8784
    assert table["doy"].nunique() == 366
    assert (table.groupby("doy").size() == 24).all()
    assert np.isfinite(table["normal"]).all()
    # canonical doy keys: Jan 1 = 1, Feb 28 = 59, Feb 29 = 60, Mar 1 = 61, Dec 31 = 366
    for m, d, key in ((1, 1, 1), (2, 28, 59), (2, 29, 60), (3, 1, 61), (12, 31, 366)):
        row = table[(table["month"] == m) & (table["day"] == d) & (table["hour_of_day"] == 0)]
        assert len(row) == 1 and int(row["doy"].iloc[0]) == key


def test_normals_leap_day_and_cross_year_alignment():
    table = with_provenance(
        build_station_normals(synthetic_hourly("2023-01-01", "2026-01-01")), "S1", "era5-land")
    ts = pd.to_datetime(["2024-03-01T12:00", "2025-03-01T12:00", "2024-12-31T05:00",
                         "2025-12-31T05:00", "2024-02-29T12:00"])
    vals = normal_for_timestamps(table, "S1", ts)
    # 1 March and 31 December have the same climatology in leap and non-leap years
    assert vals[0] == pytest.approx(vals[1], abs=1e-9)
    assert vals[2] == pytest.approx(vals[3], abs=1e-9)
    # fitted curve recovers the true signal at midday on 1 March
    from normals import fit_t
    true_midday = (12 + 9 * math.cos(2 * math.pi * float(fit_t(3, 1)) / 365.0)
                   + 3 * math.sin(2 * math.pi * 12 / 24)
                   + 1.2 * math.cos(4 * math.pi * float(fit_t(3, 1)) / 365.0))
    assert vals[0] == pytest.approx(true_midday, abs=0.1)
    # Feb 29 row exists and is finite and near the average of 28 Feb and 1 Mar
    feb28 = normal_for_timestamps(table, "S1", pd.to_datetime(["2025-02-28T12:00"]))[0]
    mar1 = vals[0]
    assert vals[4] == pytest.approx((feb28 + mar1) / 2, abs=0.2)


def test_normal_lookup_unknown_station_and_short_table_raise():
    table = with_provenance(
        build_station_normals(synthetic_hourly("2023-01-01", "2024-01-01")), "S1", "ipma")
    with pytest.raises(ValueError):
        normal_for_timestamps(table, "NOPE", pd.to_datetime(["2024-05-01T00:00"]))
    with pytest.raises(ValueError):
        normal_for_timestamps(table.iloc[:100], "S1", pd.to_datetime(["2024-05-01T00:00"]))


def test_fit_harmonics_rejects_too_few_samples():
    with pytest.raises(ValueError):
        fit_harmonics(np.arange(10, dtype=float), np.ones(10))


def test_provenance_and_combine_sources():
    t1 = with_provenance(
        build_station_normals(synthetic_hourly("2023-01-01", "2024-01-01")), "S1", "era5-land")
    t2 = with_provenance(
        build_station_normals(synthetic_hourly("2023-01-01", "2024-01-01")), "S2", "ipma")
    with pytest.raises(ValueError):
        with_provenance(t1, "S1", "cerra")
    combined = combine_sources([t2, t1])
    assert len(combined) == 2 * 8784
    assert set(combined["source"]) == {"era5-land", "ipma"}
    # same station twice (even with different source) is refused
    t1_ipma = with_provenance(t1.drop(columns=["source"]), "S1", "ipma")
    with pytest.raises(ValueError):
        combine_sources([t1, t1_ipma])
    with pytest.raises(ValueError):
        combine_sources([])


def test_parse_era5_chunks_dedupes_and_converts_nulls():
    p1 = {"hourly": {"time": ["2000-01-01T00:00", "2000-01-01T01:00"], "temperature_2m": [5.0, None]}}
    p2 = {"hourly": {"time": ["2000-01-01T01:00", "2000-01-01T02:00"], "temperature_2m": [6.0, 7.0]}}
    out = parse_era5_chunks([p1, p2])
    assert len(out) == 3 and out["temp"].isna().sum() == 1
    assert list(out["hour"]) == list(pd.to_datetime(
        ["2000-01-01T00:00", "2000-01-01T01:00", "2000-01-01T02:00"]))
    with pytest.raises(ValueError):
        parse_era5_chunks([{"hourly": {"time": ["2000-01-01T00:00"], "temperature_2m": []}}])
    # exact expected hourly count for 2000-2020 inclusive (6 leap years)
    hours = pd.date_range("2000-01-01", "2020-12-31T23:00", freq="h")
    assert len(hours) == 184104


def test_anomaly_obs_time_modes():
    vt = pd.to_datetime(["2026-03-10T12:00"])
    assert anomaly_obs_time(vt, 1, "issue_cutoff")[0] == pd.Timestamp("2026-03-06T12:00")
    assert anomaly_obs_time(vt, 2, "issue_cutoff")[0] == pd.Timestamp("2026-03-05T12:00")
    assert anomaly_obs_time(vt, 2, "t_minus_3")[0] == pd.Timestamp("2026-03-07T12:00")
    with pytest.raises(ValueError):
        anomaly_obs_time(vt, 1, "bogus")


def _station(sid, **kw):
    base = {"ghcn_id": sid, "lat": "39.0", "lon": "-8.0", "elevation": "100",
            "coast_km": "30", "role": "train", "set": "pt_live", "region": "mainland"}
    base.update(kw)
    return base


def test_issue_cutoff_mode_never_uses_unpublished_observations():
    times = pd.date_range("2024-01-01", periods=24 * 120, freq="h")
    target = pd.Timestamp("2024-03-10T12:00")
    spike_t = target - pd.Timedelta(days=3)   # newer than issue-3d for both leads
    obs = pd.Series(10.0, index=times)
    obs.loc[spike_t] = 40.0
    normals = pd.Series(10.0, index=times)
    f = pd.DataFrame({"valid_time": list(times) * 2,
                      "lead": [1] * len(times) + [2] * len(times), "gfs_temp": 10.0})
    safe = build_station_2a(_station("S1"), obs, f, normals=normals, anom_mode="issue_cutoff")
    row = safe[(safe["valid_time"] == target)]
    assert np.allclose(row["obs_anom_lag1"], 0.0)   # spike not visible at issue time
    leaky = build_station_2a(_station("S1"), obs, f, normals=normals, anom_mode="t_minus_3")
    lrow = leaky[leaky["valid_time"] == target]
    assert np.allclose(lrow["obs_anom_lag1"], 30.0)  # shows why t_minus_3 leaks


def test_two_stations_get_their_own_normals_via_normal_series_for():
    t1 = with_provenance(build_station_normals(
        pd.DataFrame({"hour": pd.date_range("2023-01-01", "2024-12-31 23:00", freq="h"),
                      "temp": 10.0})), "S1", "era5-land")
    t2 = with_provenance(build_station_normals(
        pd.DataFrame({"hour": pd.date_range("2023-01-01", "2024-12-31 23:00", freq="h"),
                      "temp": 22.0})), "S2", "era5-land")
    table = combine_sources([t1, t2])
    times = pd.date_range("2024-02-01", periods=24 * 20, freq="h")
    for sid, expected in (("S1", 10.0), ("S2", 22.0)):
        ns = normal_series_for(table, sid, times)
        obs = pd.Series(20.0, index=times)
        f = pd.DataFrame({"valid_time": list(times) * 2,
                          "lead": [1] * len(times) + [2] * len(times), "gfs_temp": 15.0})
        out = build_station_2a(_station(sid), obs, f, normals=ns)
        assert np.allclose(out["normal"], expected)


# --- terrain ----------------------------------------------------------------

def test_ring_points_distance_and_geometry():
    centre = (38.7, -9.1)
    ring = ring_points(*centre)
    assert len(ring) == 8
    assert len(set(ring)) == 8
    for p in ring:
        assert 4.95 <= haversine_km(centre, p) <= 5.05
    # bearing 0 is due north: latitude increases, longitude unchanged
    north = destination_point(38.7, -9.1, 0, 5.0)
    assert north[0] > 38.7 and abs(north[1] - (-9.1)) < 1e-9


def test_elev_diff_and_relief_sign_and_flatness():
    assert elev_diff("150", 80.0) == 70.0
    assert elev_diff("20", 90.0) == -70.0
    assert relief_5km([100] * 8) == 0.0
    assert relief_5km([0, 100, 0, 100, 0, 100, 0, 100]) == pytest.approx(50.0)
    with pytest.raises(ValueError):
        relief_5km([100] * 7)


def test_parse_elevations_and_params():
    params = terrain_params([(0, "centre", 38.7, -9.1), (0, "ring", 38.75, -9.1)])
    assert params["elevation"] == "nan,nan" and params["models"] == "gfs_global"
    assert params["latitude"] == "38.7,38.75"
    assert parse_elevations([{"elevation": 90}, {"elevation": 85.5}], 2) == [90.0, 85.5]
    assert parse_elevations({"elevation": 90}, 1) == [90.0]  # single-location dict tolerated
    with pytest.raises(ValueError):
        parse_elevations([{"elevation": 90}], 2)
    with pytest.raises(ValueError):
        parse_elevations([{"elevation": None}], 1)


def test_collect_terrain_batches_and_columns():
    stations = [_station(f"S{i}", elevation="100") for i in range(15)]  # 15 centres + 120 ring
    calls = []

    def handler(request):
        url = str(request.url)
        lat = request.url.params["latitude"]
        n = len(lat.split(","))
        if "/v1/elevation" in url:
            calls.append(("dem", n))
            vals = ([100.0, 120.0] * (n // 2 + 1))[:n]
            return httpx.Response(200, content=json.dumps({"elevation": vals}),
                                  headers={"content-type": "application/json"})
        calls.append(("grid", n))
        payload = [{"elevation": 80.0} for _ in range(n)]
        return httpx.Response(200, content=json.dumps(payload),
                              headers={"content-type": "application/json"})

    transport = httpx.MockTransport(handler)
    with httpx.Client(transport=transport) as client:
        rows = collect_terrain(stations, client)
    assert ("grid", 15) in calls and sum(n for kind, n in calls if kind == "dem") == 120
    assert len(rows) == 15
    assert rows[0]["elev_diff"] == 20.0 and rows[0]["grid_elev"] == 80.0
    assert rows[0]["relief_5km"] == pytest.approx(10.0, abs=1e-6)


def _era5_payload(start, end, offset=0.0):
    ts = pd.date_range(start, end, freq="h", inclusive="left")
    vals = 12.0 + offset + 0.0 * np.arange(len(ts))
    return {"hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in ts],
                       "temperature_2m": [round(float(v), 3) for v in vals]}}


def test_fetch_station_spans_caches_and_no_wait_raises(tmp_path, monkeypatch):
    from normals import (HourlyQuotaExhausted, fetch_station_spans, span_specs)
    spans = (("2000-01-01", "2006-12-31"),)
    calls = []

    def handler(request):
        calls.append(str(request.url))
        if request.url.params.get("start_date") == "fail":
            return httpx.Response(429, text="Hourly API request limit exceeded",
                                  headers={"retry-after": "120"})
        body = _era5_payload("2000-01-01", "2006-12-31")
        return httpx.Response(200, content=json.dumps(body),
                              headers={"content-type": "application/json"})

    st = {"ghcn_id": "S1", "lat": "40", "lon": "-8", "elevation": "100"}
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        p = fetch_station_spans(client, st, tmp_path, wait=False, spans=spans)
        assert len(p) == 1 and all(x.exists() for x in p) and len(calls) == 1
        # cached -> no extra HTTP call
        p2 = fetch_station_spans(client, st, tmp_path, wait=False, spans=spans)
        assert p2 == p and len(calls) == 1
        fetch_station_spans(client, st, tmp_path, refresh=True, wait=False, spans=spans)
        assert len(calls) == 2
        # hourly quota -> HourlyQuotaExhausted without sleeping retry_after
        sleeps = []
        monkeypatch.setattr("time.sleep", lambda s: sleeps.append(s))
        with pytest.raises(HourlyQuotaExhausted):
            from normals import download_era5
            download_era5(client, {"start_date": "fail"}, attempts=3)
        assert all(s < 100 for s in sleeps) or sleeps == []


def test_download_era5_retries_transport_errors(tmp_path, monkeypatch):
    from normals import download_era5, fetch_station_spans
    spans = (("2000-01-01", "2006-12-31"),)
    calls, sleeps = [], []
    monkeypatch.setattr("time.sleep", lambda s: sleeps.append(s))

    def handler(request):
        calls.append(request.url.params.get("start_date"))
        if len(calls) <= 2:
            raise httpx.ConnectTimeout("_ssl.c:1063: The handshake operation timed out")
        body = _era5_payload("2000-01-01", "2006-12-31")
        return httpx.Response(200, content=json.dumps(body))

    st = {"ghcn_id": "S1", "lat": "40", "lon": "-8", "elevation": "100"}
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        resp = download_era5(client, {"start_date": "2000-01-01"})
        assert resp.status_code == 200
        assert len(calls) == 3 and len(sleeps) == 2
        calls.clear()
        sleeps.clear()
        paths = fetch_station_spans(client, st, tmp_path, wait=False, spans=spans)
        assert len(paths) == 1 and paths[0].exists() and len(calls) == 3


def test_station_normal_from_spans_and_d2_merge(tmp_path):
    from normals import (build_normals_table, fetch_station_spans,
                         spot_checks, station_normal_from_spans)
    st1 = {"ghcn_id": "POMU0068545", "lat": "41.2", "lon": "-8.7", "elevation": "69"}
    st2 = {"ghcn_id": "POMU0068554", "lat": "37.0", "lon": "-7.97", "elevation": "7"}

    def make_station_spans(st, sub):
        d = tmp_path / sub
        d.mkdir()
        paths = []
        from normals import DEFAULT_SPANS
        for a, b in DEFAULT_SPANS:
            end = (pd.Timestamp(b) + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
            payload = _era5_payload(a, end)
            f = d / f"{st['ghcn_id']}_{a}_{b}.json"
            f.write_text(json.dumps(payload), encoding="utf-8")
            paths.append(f)
        return paths

    t1, info1 = station_normal_from_spans(st1, make_station_spans(st1, "d1"))
    t2, info2 = station_normal_from_spans(st2, make_station_spans(st2, "d2"), )
    assert info1["nonnull_share"] == 1.0 and info1["hours"] == 184104
    assert len(t1) == 8784 and t1["source"].iloc[0] == "era5-land"
    # incomplete coverage raises
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"hourly": {"time": ["2000-01-01T00:00"], "temperature_2m": [1.0]}}))
    with pytest.raises(ValueError):
        station_normal_from_spans(st1, [bad])

    # D2: complete IPMA table for Porto overrides ERA5; Faro falls back to ERA5
    ipma = t1.drop(columns=["source"]).copy()
    ipma["normal"] = 15.0
    combined, sources = build_normals_table({st1["ghcn_id"]: t1, st2["ghcn_id"]: t2}, ipma)
    assert sources == {st1["ghcn_id"]: "ipma", st2["ghcn_id"]: "era5-land"}
    s1_rows = combined[combined["station_id"] == st1["ghcn_id"]]
    assert np.allclose(s1_rows["normal"], 15.0)
    # partial IPMA (only 23 of 24 hours) is NOT used — falls back to ERA5 cleanly
    partial = ipma[ipma["hour_of_day"] < 23]
    _, sources_p = build_normals_table({st1["ghcn_id"]: t1, st2["ghcn_id"]: t2}, partial)
    assert sources_p == {st1["ghcn_id"]: "era5-land", st2["ghcn_id"]: "era5-land"}
    # a station fitted on global ERA5 fallback reports its own source consistently
    t1_era5 = t1.copy()
    t1_era5["source"] = "era5"
    comb_e, sources_e = build_normals_table({st1["ghcn_id"]: t1_era5, st2["ghcn_id"]: t2})
    assert sources_e == {st1["ghcn_id"]: "era5", st2["ghcn_id"]: "era5-land"}
    assert (comb_e[comb_e["station_id"] == st1["ghcn_id"]]["source"] == "era5").all()

    # spot checks against synthetic Porto=9, Faro=24 tables
    t_porto = t1.copy(); t_porto["normal"] = 9.0
    t_faro = t2.copy(); t_faro["normal"] = 24.0
    sc = spot_checks(build_normals_table({st1["ghcn_id"]: t_porto, st2["ghcn_id"]: t_faro})[0])
    assert sc["porto_ok"] and sc["faro_ok"]


def test_fallback_era5_spans_use_separate_cache_files(tmp_path):
    from normals import fetch_station_spans
    spans = (("2000-01-01", "2000-12-31"),)
    st = {"ghcn_id": "S1", "lat": "36.97", "lon": "-25.17", "elevation": "100"}
    # pre-existing all-null era5_land cache file
    land = tmp_path / "S1_2000-01-01_2000-12-31.json"
    land.write_text(json.dumps({"hourly": {"time": [], "temperature_2m": []}}))
    seen_models = []

    def handler(request):
        seen_models.append(request.url.params["models"])
        body = _era5_payload("2000-01-01", "2001-01-01")
        return httpx.Response(200, content=json.dumps(body),
                              headers={"content-type": "application/json"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        paths = fetch_station_spans(client, st, tmp_path, wait=False, spans=spans, model="era5")
    assert seen_models == ["era5"]
    assert paths[0].name == "S1_era5_2000-01-01_2000-12-31.json" and paths[0].exists()
    assert json.loads(land.read_text())["hourly"]["time"] == []  # land cache untouched
