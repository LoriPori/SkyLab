"""Offline tests for Phase 2c-0 ceiling helpers and frozen artifact."""
import json

import numpy as np
import pandas as pd
import pytest

import phase2c_ceiling as c


def test_pinball_and_interval_score():
    s = np.array([1.0, 3.0])
    q = np.array([2.0, 2.0])
    # alpha=0.8: underprediction costs 0.8*(s-q), overprediction 0.2*(q-s)
    assert np.allclose(c.pinball(s, q, 0.8), [0.2, 0.8])
    # IS_0.2 = 2q + 10*max(s-q, 0)
    assert np.allclose(c.interval_score(s, q, 0.2), [4.0, 14.0])
    # perfect foresight: IS = 2s, pinball = 0
    assert np.allclose(c.interval_score(s, s, 0.2), 2 * s)
    assert np.allclose(c.pinball(s, s, 0.8), 0.0)


def test_moving_block_ci_and_mde():
    rng = np.random.default_rng(0)
    diff = rng.normal(-0.03, 0.05, 140)
    ci = c.moving_block_ci(diff, n_boot=300, block=7, seed=42)
    assert ci["lo"] < ci["hi"] and ci["sd"] > 0
    assert ci["hi"] < 0  # true negative mean, well inside the CI
    mde = c.mde_pct(np.full(140, 4.0), diff, n_boot=300)
    assert mde is not None and mde > 0
    assert c.moving_block_ci([])["lo"] is None


def test_ridge_calibrated_reaches_upper_quantile():
    rng = np.random.default_rng(1)
    X = rng.normal(size=(400, 3))
    target = np.clip(0.6 + 0.3 * X[:, 0] + rng.exponential(0.5, 400), 0.05, 3.0)
    pred, factor = c.ridge_calibrated(X, target, X)
    assert factor > 1.0
    assert np.all((pred >= 0) & (pred <= 3))
    assert (target <= pred).mean() == pytest.approx(0.80, abs=0.03)


def test_flagging_and_deciles():
    frame = pd.DataFrame({"s": [1.0, 2.0, 3.0, 4.0], "q_ref": [1.0] * 4})
    q_hat = np.array([1.0, 1.2, 1.6, 1.8])   # top two flagged, both miss
    assert c.flag_lift(frame, q_hat, 1.5) == 2.0
    deciles = c.decile_coverage(frame, np.array([0.5, 1.0, 2.0, 3.0]))
    assert 1 <= len(deciles) <= 10
    assert all(0.0 <= value <= 1.0 for value in deciles.values())


def test_ceiling_artifact():
    if not c.CEILING.exists():
        pytest.skip("ceiling.json not built")
    artifact = json.loads(c.CEILING.read_text(encoding="utf-8"))
    assert artifact["window"]["stations"] == 19
    assert artifact["bootstrap"]["n_boot"] == 4000
    assert set(artifact["blocks"]) == {"B1", "B1+B2", "B1+B2+B3"}
    for lead in ("lead1", "lead2"):
        assert artifact["oracles"][lead]["station_day"]["is_gain_pct"] > 0
        assert artifact["power"][lead]["mde_is_pct"] is not None
        for block in artifact["blocks"].values():
            for model in ("ridge", "lgbm"):
                gates = block[lead][model]["gates"]
                assert set(gates) == {"G1_pinball_ci_excludes_zero",
                                      "G2_same_sign_both_leads",
                                      "G3_is_gain_ge_2pct",
                                      "G4_loso_stability_18_of_19",
                                      "G5_easy_days_and_flag_lift"}
    assert "proceed_2c_b" in artifact["decision"]
