"""Offline tests for the ml/ cache tarball and the weekly candidate publish."""
import io
import json
import tarfile

import numpy as np
import pandas as pd
import pytest

import sync_cache
import weekly_retrain
from publish import LocalStore


def test_pack_unpack_roundtrip(tmp_path):
    src = tmp_path / "src"
    dst = tmp_path / "dst"
    (src / "data" / "raw_2a" / "iem").mkdir(parents=True)
    (src / "data" / "raw_2a" / "iem" / "IEMLPPT_2024.parquet").write_bytes(b"abc")
    (src / "data" / "normals.parquet").write_bytes(b"norm")
    (src / "artifacts_2a").mkdir()
    (src / "artifacts_2a" / "c4_lead1.txt").write_text("model")
    (src / "data" / "other.bin").write_bytes(b"ignored")
    data, count = sync_cache.pack(src)
    assert count == 2
    names = sync_cache.unpack(data, dst)
    assert sorted(names) == ["data/normals.parquet",
                             "data/raw_2a/iem/IEMLPPT_2024.parquet"]
    assert (dst / "data" / "normals.parquet").read_bytes() == b"norm"
    assert not (dst / "data" / "other.bin").exists()
    # frozen boosters are tracked in git, not in the cache tarball
    assert not (dst / "artifacts_2a" / "c4_lead1.txt").exists()


def test_seed_cache_roundtrip_includes_era5_spans(tmp_path):
    src = tmp_path / "src"
    dst = tmp_path / "dst"
    (src / "data" / "raw_2a" / "era5_land").mkdir(parents=True)
    (src / "data" / "raw_2a" / "era5_land" / "S1_2000-01-01_2006-12-31.json").write_text("{}")
    (src / "data" / "normals.parquet").write_bytes(b"norm")
    data, count = sync_cache.pack(src, items=sync_cache.SEED_ITEMS)
    assert count == 1
    names = sync_cache.unpack(data, dst, items=sync_cache.SEED_ITEMS)
    assert names == ["data/raw_2a/era5_land/S1_2000-01-01_2006-12-31.json"]
    assert not (dst / "data" / "normals.parquet").exists()


def test_unpack_rejects_path_traversal(tmp_path):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        info = tarfile.TarInfo("data/../../evil.txt")
        info.size = 1
        tar.addfile(info, io.BytesIO(b"x"))
    with pytest.raises(ValueError):
        sync_cache.unpack(buffer.getvalue(), tmp_path)


def _tiny_frame():
    from test_experiments_2a import _synthetic_train_frame
    df1 = _synthetic_train_frame(n_stations=4, days=90)
    df2 = df1.copy()
    df2["lead"] = 2
    df2["obs_temp"] = df2["obs_temp"] + 0.3
    frame = pd.concat([df1, df2], ignore_index=True)
    frame["wind_u"] = np.random.default_rng(1).normal(0, 1, len(frame))
    return frame


COLS = ["gfs_temp", "ecmwf_temp", "model_mean", "wind_u", "region", "normal",
        "elev_diff", "bias_30d", "bias_30d_hour", "hour_sin", "doy_sin"]


def test_publish_candidate_writes_local_store_and_keeps_recipe(tmp_path, monkeypatch):
    frame = _tiny_frame()
    data = tmp_path / "data"
    art = tmp_path / "artifacts_2a"
    data.mkdir()
    art.mkdir()
    frame.to_parquet(data / "dataset_2a.parquet", index=False)
    recipe = {
        "recipe": "C4", "frozen": True, "recipe_sha256": "frozen-sha",
        "target_mode": "gfs_plus_bias", "features": COLS, "feature_block_used": "E5",
        "leads": {
            "1": {"params": {"num_leaves": 7, "min_data_in_leaf": 20, "lambda_l2": 1.0},
                  "rounds": 12},
            "2": {"params": {"num_leaves": 15, "min_data_in_leaf": 30, "lambda_l2": 0.0},
                  "rounds": 9},
        },
    }
    (art / "recipe.json").write_text(json.dumps(recipe))
    (art / "dataset_2a.json").write_text(json.dumps({"rows": len(frame), "sha256": "dataset-sha"}))
    monkeypatch.setattr(weekly_retrain, "DATA", data)
    monkeypatch.setattr(weekly_retrain, "ARTIFACTS", art)

    store_root = tmp_path / "store"
    store = LocalStore(store_root)
    candidate, latest = weekly_retrain.publish_candidate(store, n_boot=50, threads=8)
    assert candidate["candidate"] is True and candidate["frozen"] is False
    assert candidate["candidate_of"] == "frozen-sha"
    assert candidate["dataset_2a_sha256"] == "dataset-sha"
    assert candidate["leads"]["1"]["rounds"] == 12
    assert candidate["leads"]["1"]["model_sha256"]
    assert candidate["leads"]["2"]["model_sha256"]
    # the frozen recipe is untouched and the candidate is never frozen
    assert json.loads((art / "recipe.json").read_text()) == recipe
    published = list((store_root / "candidates").glob("*/*"))
    assert sorted(p.name for p in published) == ["c4_lead1.txt", "c4_lead2.txt", "candidate.json"]
    latest_disk = json.loads((store_root / "latest.json").read_text())
    assert latest_disk["candidate_sha256"] == candidate["candidate_sha256"]
    assert latest_disk["candidate_of"] == "frozen-sha"
    assert latest_disk["leads"]["1"]["loso_skill_vs_c0"] == candidate["leads"]["1"]["loso_skill_vs_c0"]
    # deterministic: a second refit on the same data gives the same candidate hash
    candidate2, _ = weekly_retrain.publish_candidate(store, n_boot=50, threads=8)
    assert candidate2["candidate_sha256"] == candidate["candidate_sha256"]
