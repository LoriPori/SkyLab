"""Offline tests for the LightGBM text-model guard (CVE-2026-92786)."""
import hashlib
import json
from pathlib import Path

import pytest

from model_guard import validate_text_model

HEADER = ("tree\nversion=v4\nnum_class=1\nnum_tree_per_iteration=1\n"
          "label_index=0\nmax_feature_idx=3\nobjective=regression_l1\n")


def _model(left="1 2 -3", right="-1 -2 -4", features="0 1 2", num_leaves=4):
    return (HEADER + f"Tree=0\nnum_leaves={num_leaves}\n"
            f"split_feature={features}\nleft_child={left}\n"
            f"right_child={right}\nleaf_value=1 2 3 4\n")


def test_guard_accepts_valid_tree(tmp_path):
    path = tmp_path / "good.txt"
    path.write_text(_model(), encoding="utf-8")
    assert validate_text_model(path, hashlib.sha256(path.read_bytes()).hexdigest()) == 1


def test_guard_rejects_cve_2026_92786_oob_write_child(tmp_path):
    # A negative child is ~indexed into leaf_depth_; -1000000000 -> 999999999.
    path = tmp_path / "evil_write.txt"
    path.write_text(_model(left="1 -1000000000 -3"), encoding="utf-8")
    with pytest.raises(ValueError, match="leaf ref .* out of range"):
        validate_text_model(path)


def test_guard_rejects_oob_read_split_feature(tmp_path):
    path = tmp_path / "evil_read.txt"
    path.write_text(_model(features="0 2000000000 2"), encoding="utf-8")
    with pytest.raises(ValueError, match="split_feature .* out of range"):
        validate_text_model(path)


def test_guard_rejects_cycle_unreachable_node_and_length_mismatch(tmp_path):
    cycle = tmp_path / "cycle.txt"
    cycle.write_text(_model(left="1 0 -3", right="-1 -2 -4"), encoding="utf-8")
    with pytest.raises(ValueError, match="cycle or repeated node"):
        validate_text_model(cycle)
    unreachable = tmp_path / "unreachable.txt"
    unreachable.write_text(_model(left="2 0 -3", right="-1 -2 -4"), encoding="utf-8")
    with pytest.raises(ValueError, match="malformed topology"):
        validate_text_model(unreachable)
    short = tmp_path / "short.txt"
    short.write_text(_model(left="1 2"), encoding="utf-8")
    with pytest.raises(ValueError, match="length mismatch"):
        validate_text_model(short)


def test_guard_rejects_hash_mismatch(tmp_path):
    path = tmp_path / "good.txt"
    path.write_text(_model(), encoding="utf-8")
    with pytest.raises(ValueError, match="model hash mismatch"):
        validate_text_model(path, "0" * 64)


def test_frozen_c4_models_pass_guard():
    root = Path(__file__).parent / "artifacts_2a"
    recipe = json.loads((root / "recipe.json").read_text(encoding="utf-8"))
    for lead in ("1", "2"):
        entry = recipe["leads"][lead]
        path = root / entry["model_file"]
        if not path.exists():
            pytest.skip("frozen C4 boosters are git-ignored")
        assert validate_text_model(path, entry["model_sha256"]) > 0
