"""Tests for the Phase 2 scoring, feature and split guards."""
import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from features import (BASE, BIAS, COAST, FORBIDDEN, TARGET, blank_bias,
                      features, load, load_test, load_training, matrix)
from fetch import ROOT, load_stations
from metrics import (beats, corrected, label, local_dates, losing_days, score,
                     score_all, skill)
import train

DATASET = ROOT / "data" / "dataset.parquet"
CONFIG = ROOT / "artifacts" / "config.json"
needs_dataset = pytest.mark.skipif(not DATASET.exists(), reason="dataset not built")


def toy_frame(n=8, **overrides):
    data = {
        "gfs_temp": np.full(n, 15.0), "gfs_rh": np.full(n, 50.0),
        "gfs_wind": np.full(n, 3.0), "gfs_cloud": np.full(n, 20.0),
        "gfs_pressure": np.full(n, 1015.0),
        "hour_sin": np.zeros(n), "hour_cos": np.ones(n),
        "doy_sin": np.zeros(n), "doy_cos": np.ones(n),
        "lat": np.full(n, 38.0), "lon": np.full(n, -8.0),
        "elevation": np.full(n, 100.0), "coast_km": np.full(n, 20.0),
        "bias_30d": np.full(n, 0.5), "bias_30d_hour": np.full(n, 0.2),
        "obs_temp": np.full(n, 16.0), "error": np.full(n, 1.0),
        "station_id": ["A"] * n, "role": ["train"] * n,
        "partition": ["train"] * n, "lead": [1] * n,
        "valid_time": pd.date_range("2026-07-01", periods=n, freq="h"),
    }
    data.update(overrides)
    return pd.DataFrame(data)


def test_feature_sets_never_contain_forbidden_columns():
    for use_bias in (True, False):
        for use_coast in (True, False):
            columns = features(use_bias=use_bias, use_coast=use_coast)
            assert not FORBIDDEN & set(columns)
            assert set(BASE) <= set(columns)
            assert (set(BIAS) <= set(columns)) is use_bias
            assert (set(COAST) <= set(columns)) is use_coast


def test_blank_bias_returns_a_copy_with_only_bias_missing():
    frame = toy_frame()
    blank = blank_bias(frame)
    assert blank[BIAS].isna().all().all()
    assert blank.drop(columns=BIAS).equals(frame.drop(columns=BIAS))
    assert (frame[BIAS] == frame[BIAS]).all().all()
    assert frame[BIAS].notna().all().all()


def test_matrix_rejects_forbidden_columns():
    frame = toy_frame()
    for bad in ("obs_temp", "error", "station_id"):
        with pytest.raises(ValueError):
            matrix(frame, ["gfs_temp", bad])
    X, y = matrix(frame, ["gfs_temp", "coast_km"])
    assert X.dtype == np.float32 and X.shape == (len(frame), 2)
    assert np.array_equal(y, frame[TARGET].to_numpy(dtype="float32"))


def test_scores_and_baseline_arithmetic():
    frame = toy_frame()
    assert score(frame, np.zeros(len(frame)))["mae"] == pytest.approx(1.0)
    assert score(frame, np.ones(len(frame)))["mae"] == pytest.approx(0.0)
    assert score(frame, np.ones(len(frame)))["bias"] == pytest.approx(0.0)
    assert np.all(corrected(frame, np.ones(len(frame))) == 16.0)
    assert skill(0.9, 1.0) == pytest.approx(0.1)
    assert np.isnan(skill(1.0, 0.0))


def test_score_all_measures_skill_against_raw_within_each_group():
    frame = toy_frame(n=4)
    frame["lead"] = [1, 1, 2, 2]
    frame.loc[2:, "obs_temp"] = 17.0
    frame.loc[2:, "error"] = 2.0
    predictions = {"raw": np.zeros(4), "perfect": frame["error"].to_numpy(),
                   "half": np.full(4, 0.5)}
    table = score_all(frame, predictions, by=("lead",))
    row = table.set_index(["lead", "method"])
    assert row.loc[(1, "raw"), "mae"] == pytest.approx(1.0)
    assert row.loc[(1, "raw"), "skill"] == pytest.approx(0.0)
    assert row.loc[(1, "perfect"), "mae"] == pytest.approx(0.0)
    assert row.loc[(1, "perfect"), "skill"] == pytest.approx(1.0)
    assert row.loc[(2, "half"), "mae"] == pytest.approx(1.5)
    assert row.loc[(2, "half"), "skill"] == pytest.approx(0.25)
    assert list(table.columns) == ["lead", "method", "n", "mae", "rmse", "bias", "skill"]


def test_label_splits_the_four_scenarios():
    frame = toy_frame(n=4, partition=["train", "tune", "test", "test"],
                      role=["train", "train", "train", "test"])
    assert list(label(frame)) == ["train", "tune", "test_seen", "test_unseen"]


def test_local_dates_follow_lisbon_summer_and_winter_time():
    stamps = pd.Series([pd.Timestamp("2026-07-01 23:30"), pd.Timestamp("2026-01-01 00:30")])
    dates = local_dates(stamps)
    assert str(dates.iloc[0]) == "2026-07-02"
    assert str(dates.iloc[1]) == "2026-01-01"


def test_losing_days_flags_days_the_model_loses():
    frame = toy_frame(n=2)
    frame["valid_time"] = pd.to_datetime(["2026-07-01 12:00", "2026-07-02 12:00"])
    model_error = np.array([1.0, -1.0])
    daily = losing_days(frame, model_error, np.zeros(2))
    assert list(daily["lost"]) == [False, True]
    assert daily.loc[0, "diff"] == pytest.approx(-1.0)
    assert daily.loc[1, "diff"] == pytest.approx(1.0)
    assert daily.loc[0, "n"] == 1


def test_gate_rule_uses_the_margin():
    assert beats(0.90, 1.0)
    assert not beats(0.9001, 1.0)
    assert not beats(1.0, 1.0)
    assert beats(0.45, 0.5)
    assert not beats(0.46, 0.5)


def test_load_training_drops_test_rows_and_guards_quarantine(tmp_path):
    stations = load_stations()
    train_stations = [s["ghcn_id"] for s in stations if s["role"] == "train"]
    test_station = next(s["ghcn_id"] for s in stations if s["role"] == "test")
    rows = [toy_frame(n=1, station_id=[sid], partition=[part], role=["train"])
            for sid in train_stations for part in ("train", "tune")]
    rows.append(toy_frame(n=1, station_id=[test_station], partition=["test"], role=["test"]))
    rows.append(toy_frame(n=1, station_id=[train_stations[0]], partition=["test"]))
    path = tmp_path / "data.parquet"
    pd.concat(rows, ignore_index=True).to_parquet(path)
    loaded = load_training(path)
    assert set(loaded["partition"]) == {"train", "tune"}
    assert set(loaded["station_id"]) == set(train_stations)
    leaked = pd.concat(rows + [toy_frame(n=1, station_id=[test_station],
                                         partition=["train"], role=["test"])],
                       ignore_index=True)
    leaked_path = tmp_path / "leaked.parquet"
    leaked.to_parquet(leaked_path)
    with pytest.raises(ValueError):
        load_training(leaked_path)


def test_load_test_requires_every_station(tmp_path):
    ids = [s["ghcn_id"] for s in load_stations()]
    rows = pd.concat([toy_frame(n=1, station_id=[sid], partition=["test"],
                                role=["train" if i < 7 else "test"])
                      for i, sid in enumerate(ids)], ignore_index=True)
    path = tmp_path / "test.parquet"
    rows.to_parquet(path)
    assert len(load_test(path)) == len(ids)
    rows.iloc[:-1].to_parquet(path)
    with pytest.raises(ValueError):
        load_test(path)


def test_lightgbm_fit_is_deterministic():
    rng = np.random.default_rng(0)
    frame = toy_frame(n=400)
    frame["error"] = rng.normal(size=400).astype("float32")
    frame["gfs_temp"] = rng.normal(15, 3, size=400).astype("float32")
    params = {**train.BASE_PARAMS, "num_leaves": 7, "min_data_in_leaf": 20,
              "num_threads": 1}
    columns = ["gfs_temp", "coast_km"]
    first = train.fit(params, columns, frame, rounds=20).predict(matrix(frame, columns)[0])
    second = train.fit(params, columns, frame, rounds=20).predict(matrix(frame, columns)[0])
    assert np.array_equal(first, second)


def test_stations_have_a_sane_coast_distance():
    stations = {s["name"]: float(s["coast_km"]) for s in load_stations()}
    assert len(stations) == 19
    assert all(0 <= km < 250 for km in stations.values())
    assert stations["Faro"] < 5 and stations["Beja"] > 50
    assert stations["Braganca"] > 100 and stations["Cascais"] < 10


@needs_dataset
def test_dataset_has_coast_km_and_keeps_the_quarantine():
    frame = load(DATASET)
    assert frame["coast_km"].notna().all()
    assert frame["coast_km"].between(0, 250).all()
    train_stations = {s["ghcn_id"] for s in load_stations() if s["role"] == "train"}
    assert set(frame.loc[frame["partition"] != "test", "station_id"]) == train_stations
    train_end = frame.loc[frame["partition"] == "train", "valid_time"].max()
    tune = frame.loc[frame["partition"] == "tune", "valid_time"]
    test = frame.loc[frame["partition"] == "test", "valid_time"]
    assert train_end < tune.min() and tune.max() < test.min()
    assert test.min() >= pd.Timestamp("2026-07-01")


@needs_dataset
def test_frozen_config_matches_the_dataset():
    if not CONFIG.exists():
        pytest.skip("models not trained yet")
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    digest = hashlib.sha256(DATASET.read_bytes()).hexdigest()
    assert config["dataset_sha256"] == digest
    for name in ("M1", "M0"):
        for lead in ("lead1", "lead2"):
            entry = config["models"][name][lead]
            assert not FORBIDDEN & set(entry["features"])
            assert (set(BIAS) <= set(entry["features"])) is entry["use_bias"]

# "We are such stuff as dreams are made on."
# — William Shakespeare, The Tempest, Act IV, Scene 1
