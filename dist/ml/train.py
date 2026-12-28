"""Tune LightGBM on 2024-2025 / H1 2026 and freeze the models for the single test run.

Two models per lead: M1 uses the recent-bias columns, M0 does not (a point
between stations has no history). coast_km is toggled as part of the grid.
The test partition is never read here.
"""
import hashlib
import json
from datetime import datetime, timezone
from itertools import product

import lightgbm as lgb
import numpy as np

from features import features, load_training, matrix, train_ids
from fetch import ROOT
from metrics import score, skill

DATASET = ROOT / "data" / "dataset.parquet"
ARTIFACTS = ROOT / "artifacts"
SEED = 42
GRID = {"num_leaves": [15, 31, 63], "min_data_in_leaf": [200, 500], "lambda_l2": [0.0, 1.0]}
COAST_OPTIONS = [True, False]
MODELS = {"M1": True, "M0": False}
BASE_PARAMS = {
    "objective": "regression", "metric": "l1", "learning_rate": 0.05,
    "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1,
    "verbosity": -1, "seed": SEED, "deterministic": True, "force_row_wise": True,
    "num_threads": 4,
}
MAX_ROUNDS = 4000
EARLY_STOP = 100


def dataset_hash(path=DATASET):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fit(params, columns, train, valid=None, rounds=MAX_ROUNDS):
    """Fit on train, optionally early-stopping on valid (l1)."""
    X, y = matrix(train, columns)
    train_set = lgb.Dataset(X, y, feature_name=columns)
    if valid is None:
        return lgb.train(params, train_set, num_boost_round=rounds)
    Xv, yv = matrix(valid, columns)
    booster = lgb.train(
        params, train_set, num_boost_round=rounds,
        valid_sets=[lgb.Dataset(Xv, yv, reference=train_set, feature_name=columns)],
        callbacks=[lgb.early_stopping(EARLY_STOP, verbose=False)])
    return booster


def predict(booster, columns, frame):
    X, _ = matrix(frame, columns)
    return booster.predict(X, num_iteration=booster.best_iteration)


def tune_lead(train, tune, use_bias):
    """Grid search on the tune partition; returns all rows and the best fit."""
    rows = []
    best = None
    for use_coast, num_leaves, min_leaf, l2 in product(
            COAST_OPTIONS, GRID["num_leaves"], GRID["min_data_in_leaf"], GRID["lambda_l2"]):
        columns = features(use_bias=use_bias, use_coast=use_coast)
        params = {**BASE_PARAMS, "num_leaves": num_leaves,
                  "min_data_in_leaf": min_leaf, "lambda_l2": l2}
        booster = fit(params, columns, train, valid=tune)
        result = score(tune, predict(booster, columns, tune))
        row = {"use_coast": use_coast, "num_leaves": num_leaves,
               "min_data_in_leaf": min_leaf, "lambda_l2": l2,
               "best_iteration": int(booster.best_iteration),
               "tune_mae": result["mae"]}
        rows.append(row)
        if best is None or row["tune_mae"] < best[0]["tune_mae"]:
            best = (row, booster, columns, params)
    return rows, best


def leave_one_station_out(train, tune, model, lead, columns, params, best_iteration):
    """Fit without one train station, score that station's tune rows."""
    rows = []
    for station in sorted(train_ids()):
        fit_part = train[train["station_id"] != station].reset_index(drop=True)
        hold = tune[tune["station_id"] == station].reset_index(drop=True)
        booster = fit(params, columns, fit_part, rounds=best_iteration)
        result = score(hold, booster.predict(matrix(hold, columns)[0]))
        raw = score(hold, np.zeros(len(hold)))["mae"]
        same_hour = score(hold, hold["bias_30d_hour"].fillna(0).to_numpy())["mae"]
        rows.append({"model": model, "lead": lead, "station_id": station,
                     "n": result["n"], "mae": result["mae"], "raw_mae": raw,
                     "bias30dh_mae": same_hour, "skill": skill(result["mae"], raw)})
    return rows


def main():
    ARTIFACTS.mkdir(exist_ok=True)
    frame = load_training(DATASET)
    train = frame[frame["partition"] == "train"].reset_index(drop=True)
    tune = frame[frame["partition"] == "tune"].reset_index(drop=True)
    config = {
        "dataset_sha256": dataset_hash(),
        "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "seed": SEED,
        "models": {},
        "tune": [],
        "loso": [],
    }
    for lead in (1, 2):
        tr = train[train["lead"] == lead].reset_index(drop=True)
        tu = tune[tune["lead"] == lead].reset_index(drop=True)
        raw_mae = score(tu, np.zeros(len(tu)))["mae"]
        baseline_mae = score(tu, tu["bias_30d_hour"].fillna(0).to_numpy())["mae"]
        for name, use_bias in MODELS.items():
            rows, (row, booster, columns, params) = tune_lead(tr, tu, use_bias)
            for entry in rows:
                config["tune"].append({"model": name, "lead": lead, **entry})
            entry = {
                "use_bias": use_bias,
                "use_coast": row["use_coast"],
                "features": columns,
                "params": params,
                "max_rounds": MAX_ROUNDS,
                "early_stopping_rounds": EARLY_STOP,
                "best_iteration": row["best_iteration"],
                "tune_mae": row["tune_mae"],
                "tune_skill_vs_raw": skill(row["tune_mae"], raw_mae),
                "tune_skill_vs_baseline": skill(row["tune_mae"], baseline_mae),
            }
            config["models"].setdefault(name, {})[f"lead{lead}"] = entry
            booster.save_model(ARTIFACTS / f"{name}_lead{lead}.txt")
            print(f"{name} lead {lead}: tune MAE {row['tune_mae']:.3f} "
                  f"(raw {raw_mae:.3f}, 30d-hour {baseline_mae:.3f}), "
                  f"coast={row['use_coast']}, leaves={row['num_leaves']}, "
                  f"min_leaf={row['min_data_in_leaf']}, l2={row['lambda_l2']}, "
                  f"rounds={row['best_iteration']}")
            config["loso"] += leave_one_station_out(
                tr, tu, name, lead, columns, params, row["best_iteration"])
        refit = config["models"]["M1"][f"lead{lead}"]
        combined = frame[frame["lead"] == lead].reset_index(drop=True)
        refit["refit_rounds"] = refit["best_iteration"]
        fit(refit["params"], refit["features"], combined,
            rounds=refit["best_iteration"]).save_model(ARTIFACTS / f"M1_refit_lead{lead}.txt")
    (ARTIFACTS / "config.json").write_text(
        json.dumps(config, indent=2) + "\n", encoding="utf-8")
    (ARTIFACTS / "loso.json").write_text(
        json.dumps(config["loso"], indent=2) + "\n", encoding="utf-8")
    print("wrote artifacts/config.json")


if __name__ == "__main__":
    main()

# "Readiness is all."
# — William Shakespeare, Hamlet, Act V, Scene 2
