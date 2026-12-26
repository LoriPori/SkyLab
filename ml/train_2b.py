"""Phase 2b: fit/select C2 by LOSO on H1 2025 and freeze artifacts_2b/config.json.

Protocol §5 C2:
  - residual target y = obs - (gfs + C1 bias)
  - 17 fixed features, LightGBM L1, lr 0.05, feature_fraction 0.8,
    bagging_fraction 0.8, bagging_freq 1, early stopping 100 rounds on the
    held-out fold, seed 42, one model per lead
  - grid num_leaves {15,31,63} x min_data_in_leaf {200,500} x lambda_l2 {0,1}
  - selected by mean LOSO MAE across training stations on H1 2025
  - final fit on 2b-train rows of all training stations with the mean of the
    fold best-iterations, rounded

This script reads only 2b-train and 2b-select. It never reads 2b-test.
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from itertools import product
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from phase2b_models import (C2_BASE_PARAMS, C2_EARLY_STOP, C2_FEATURES,
                            C2_GRID, C2_MAX_ROUNDS, c1_error, c2_matrix,
                            c2_target)

ROOT = Path(__file__).parent
DATASET = ROOT / "data" / "dataset_2b.parquet"
DATASET_META = ROOT / "artifacts_2b" / "dataset_2b.json"
ARTIFACTS = ROOT / "artifacts_2b"
PROGRESS = ROOT / "data" / "2b_progress"
SEED = 42


def configs():
    return [
        {"num_leaves": nl, "min_data_in_leaf": md, "lambda_l2": l2}
        for nl, md, l2 in product(C2_GRID["num_leaves"], C2_GRID["min_data_in_leaf"],
                                  C2_GRID["lambda_l2"])
    ]


def config_key(cfg):
    return f"nl{cfg['num_leaves']}_md{cfg['min_data_in_leaf']}_l2{cfg['lambda_l2']}"


def load_fit_splits():
    frame = pd.read_parquet(DATASET)
    frame = frame[frame["split"].isin(["2b-train", "2b-select"])].reset_index(drop=True)
    if (frame["group"] == "es_test").any():
        raise ValueError("ES-test rows leaked into train/select frame")
    if len(frame) != int(frame["split"].isin(["2b-train", "2b-select"]).sum()):
        raise ValueError("unexpected split rows")
    return frame


def fit_fold(params, X_train, y_train, X_valid, y_valid, rounds=C2_MAX_ROUNDS):
    train_set = lgb.Dataset(X_train, y_train, feature_name=C2_FEATURES)
    valid_set = lgb.Dataset(X_valid, y_valid, reference=train_set, feature_name=C2_FEATURES)
    booster = lgb.train(
        params, train_set, num_boost_round=rounds, valid_sets=[valid_set],
        callbacks=[lgb.early_stopping(C2_EARLY_STOP, verbose=False)])
    return booster


def fold_mae(frame, pred_error):
    pred = frame["gfs_temp"].to_numpy(dtype="float64") + np.asarray(pred_error, dtype="float64")
    return float(np.mean(np.abs(pred - frame["obs_temp"].to_numpy(dtype="float64"))))


def main():
    threads = 4
    if "--threads" in sys.argv:
        threads = int(sys.argv[sys.argv.index("--threads") + 1])
    refresh = "--refresh" in sys.argv
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    PROGRESS.mkdir(parents=True, exist_ok=True)

    meta = json.loads(DATASET_META.read_text(encoding="utf-8"))
    frame = load_fit_splits()
    train = frame[frame["split"] == "2b-train"].reset_index(drop=True)
    select = frame[frame["split"] == "2b-select"].reset_index(drop=True)
    stations = sorted(train["station_id"].unique())
    if sorted(select["station_id"].unique()) != stations:
        raise ValueError("train and select station sets differ")
    print(f"{len(stations)} training stations, {len(train)} train rows, "
          f"{len(select)} select rows", flush=True)

    all_rows, selected = [], {}
    for lead in (1, 2):
        tr = train[train["lead"] == lead].reset_index(drop=True)
        se = select[select["lead"] == lead].reset_index(drop=True)
        tr_groups = {sid: idx.to_numpy() for sid, idx in tr.groupby("station_id").groups.items()}
        se_groups = {sid: idx.to_numpy() for sid, idx in se.groupby("station_id").groups.items()}
        X_tr = c2_matrix(tr)
        y_tr = c2_target(tr)
        X_se = c2_matrix(se)
        y_se = c2_target(se)
        results = []
        for cfg in configs():
            key = config_key(cfg)
            params = {**C2_BASE_PARAMS, "num_threads": threads, **cfg}
            rows = []
            t0 = time.time()
            for sid in stations:
                cache = PROGRESS / f"lead{lead}_{key}_{sid}.json"
                if cache.exists() and not refresh:
                    row = json.loads(cache.read_text(encoding="utf-8"))
                else:
                    valid_idx = se_groups[sid]
                    train_mask = np.ones(len(tr), dtype=bool)
                    train_mask[tr_groups[sid]] = False
                    booster = fit_fold(params, X_tr[train_mask], y_tr[train_mask],
                                       X_se[valid_idx], y_se[valid_idx])
                    pred_error = c1_error(se.iloc[valid_idx]) + booster.predict(
                        X_se[valid_idx], num_iteration=booster.best_iteration)
                    hold = se.iloc[valid_idx]
                    row = {"lead": lead, "config": key, "station_id": sid,
                           "n": int(len(hold)), "mae": fold_mae(hold, pred_error),
                           "best_iteration": int(booster.best_iteration)}
                    cache.write_text(json.dumps(row), encoding="utf-8")
                rows.append(row)
            mean_mae = float(np.mean([r["mae"] for r in rows]))
            mean_iter = float(np.mean([r["best_iteration"] for r in rows]))
            # pooled MAE on H1 2025 (row-weighted), for reporting only
            pooled = float(np.sum([r["mae"] * r["n"] for r in rows])
                           / np.sum([r["n"] for r in rows]))
            summary = {"lead": lead, "config": key, **cfg, "mean_loso_mae": mean_mae,
                       "pooled_loso_mae": pooled, "mean_best_iteration": mean_iter,
                       "stations": len(rows), "elapsed_s": round(time.time() - t0, 1)}
            results.append(summary)
            all_rows += rows
            print(f"lead {lead} {key}: mean LOSO MAE {mean_mae:.4f} "
                  f"(pooled {pooled:.4f}), mean iters {mean_iter:.1f}, {summary['elapsed_s']}s",
                  flush=True)
        best = min(results, key=lambda r: (r["mean_loso_mae"], config_key(r)))
        selected[str(lead)] = best
        print(f"-> lead {lead} selected {best['config']} ({best['mean_loso_mae']:.4f})", flush=True)

    config = {
        "phase": "2b", "challenger": "C2", "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "seed": SEED, "dataset_2b_sha256": meta["sha256"], "dataset_2b_rows": meta["rows"],
        "features": C2_FEATURES, "grid": C2_GRID, "base_params": {k: v for k, v in C2_BASE_PARAMS.items() if k != "num_threads"},
        "early_stopping_rounds": C2_EARLY_STOP, "max_rounds": C2_MAX_ROUNDS,
        "selection_metric": "mean LOSO MAE across training stations on H1 2025",
        "selection": [], "leads": {},
    }
    grid_by_key = {config_key(c): c for c in configs()}
    for lead in (1, 2):
        lead_rows = [r for r in all_rows if r["lead"] == lead]
        by_cfg = {}
        for r in lead_rows:
            by_cfg.setdefault(r["config"], []).append(r)
        for key, rows in sorted(by_cfg.items()):
            config["selection"].append({
                "lead": lead, "config": key, **grid_by_key[key],
                "mean_loso_mae": float(np.mean([x["mae"] for x in rows])),
                "mean_best_iteration": float(np.mean([x["best_iteration"] for x in rows])),
            })
        best = selected[str(lead)]
        cfg = next(c for c in configs() if config_key(c) == best["config"])
        params = {**C2_BASE_PARAMS, "num_threads": threads, **cfg}
        rounds = int(round(best["mean_best_iteration"]))
        tr = train[train["lead"] == lead].reset_index(drop=True)
        t0 = time.time()
        train_set = lgb.Dataset(c2_matrix(tr), c2_target(tr), feature_name=C2_FEATURES)
        booster = lgb.train(params, train_set, num_boost_round=rounds)
        model_path = ARTIFACTS / f"c2_lead{lead}.txt"
        booster.save_model(str(model_path))
        sha = hashlib.sha256(model_path.read_bytes()).hexdigest()
        config["leads"][str(lead)] = {
            **cfg, "params": params, "rounds": rounds, "mean_loso_mae": best["mean_loso_mae"],
            "pooled_loso_mae": best["pooled_loso_mae"],
            "model_file": model_path.name, "model_sha256": sha,
            "fit_elapsed_s": round(time.time() - t0, 1),
        }
        print(f"lead {lead}: final fit {rounds} rounds, sha {sha[:12]}…", flush=True)

    (ARTIFACTS / "config.json").write_text(json.dumps(config, indent=1) + "\n", encoding="utf-8")
    (ARTIFACTS / "loso_2b.json").write_text(json.dumps(all_rows, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {ARTIFACTS / 'config.json'}")


if __name__ == "__main__":
    main()
