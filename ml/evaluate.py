"""Single-shot evaluation on the test partition (July-December 2026).

Loads the frozen models and config written by train.py, refuses to run if the
dataset changed since training, scores every method on the three test scenarios
and writes artifacts/scores.json and artifacts/predictions.parquet.

Scenarios:
  test_seen    7 train-role stations, recent-bias features present
  test_unseen  12 test-only stations, recent-bias features from their own past
  blanked      the 12 test-only stations with recent-bias features missing (grid proxy)
"""
import hashlib
import json
import sys
from datetime import datetime, timezone

import lightgbm as lgb
import numpy as np
import pandas as pd

from features import BIAS, blank_bias, load_test, matrix
from fetch import ROOT, load_stations
from metrics import beats, label, losing_days, score_all
from model_guard import validate_text_model

DATASET = ROOT / "data" / "dataset.parquet"
ARTIFACTS = ROOT / "artifacts"
HISTORY_METHODS = ["raw", "bias30d", "bias30dh", "M1", "M0", "M1_refit"]
BLANKED_METHODS = ["raw", "bias30d", "bias30dh", "M1_blank", "M0", "M1_refit_blank"]


def predict(booster, columns, frame, rounds=None):
    X, _ = matrix(frame, columns)
    return booster.predict(X, num_iteration=rounds) if rounds else booster.predict(X)


def load_models(lead, config):
    """Boosters and feature lists for one lead."""
    models = {}
    for name in ("M1", "M0"):
        entry = config["models"][name][f"lead{lead}"]
        path = ARTIFACTS / f"{name}_lead{lead}.txt"
        validate_text_model(path)
        booster = lgb.Booster(model_file=str(path))
        models[name] = (booster, entry["features"], entry["best_iteration"])
    refit = config["models"]["M1"][f"lead{lead}"]
    path = ARTIFACTS / f"M1_refit_lead{lead}.txt"
    validate_text_model(path)
    models["M1_refit"] = (
        lgb.Booster(model_file=str(path)),
        refit["features"], None)
    return models


def main():
    if not (ARTIFACTS / "config.json").exists():
        sys.exit("no artifacts/config.json - run train.py first")
    config = json.loads((ARTIFACTS / "config.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(DATASET.read_bytes()).hexdigest()
    if digest != config["dataset_sha256"]:
        sys.exit("dataset changed since training - re-run train.py before evaluating")
    test = load_test(DATASET)
    test["scenario"] = label(test)
    names = {s["ghcn_id"]: s["name"] for s in load_stations()}
    predictions = {method: np.full(len(test), np.nan) for method in HISTORY_METHODS}
    predictions.update({m: np.full(len(test), np.nan) for m in BLANKED_METHODS})
    for lead in (1, 2):
        mask = (test["lead"] == lead).to_numpy()
        block = test[mask].reset_index(drop=True)
        blank = blank_bias(block)
        models = load_models(lead, config)
        values = {
            "raw": np.zeros(len(block)),
            "bias30d": block["bias_30d"].fillna(0).to_numpy(dtype="float64"),
            "bias30dh": block["bias_30d_hour"].fillna(0).to_numpy(dtype="float64"),
            "M1": predict(*models["M1"][:2], block, rounds=models["M1"][2]),
            "M1_blank": predict(*models["M1"][:2], blank, rounds=models["M1"][2]),
            "M0": predict(*models["M0"][:2], block, rounds=models["M0"][2]),
            "M1_refit": predict(*models["M1_refit"][:2], block),
            "M1_refit_blank": predict(*models["M1_refit"][:2], blank),
        }
        for method, value in values.items():
            predictions[method][mask] = value

    seen = test["scenario"] == "test_seen"
    unseen = test["scenario"] == "test_unseen"
    history = {m: predictions[m] for m in HISTORY_METHODS}
    blanked = {
        "raw": np.zeros(len(test)),
        "bias30d": np.zeros(len(test)),
        "bias30dh": np.zeros(len(test)),
        "M1_blank": predictions["M1_blank"],
        "M0": predictions["M0"],
        "M1_refit_blank": predictions["M1_refit_blank"],
    }
    records = []

    def add(view, table):
        for row in table.to_dict("records"):
            records.append({"view": view, **row})

    add("history", score_all(test, history, by=("scenario", "lead")))
    add("history", score_all(test, history, by=("lead",)))
    add("blanked", score_all(test[unseen].reset_index(drop=True),
                             {m: v[unseen] for m, v in blanked.items()},
                             by=("scenario", "lead")))
    add("history", score_all(test, history, by=("scenario", "lead", "station_id")))
    months = test["valid_time"].dt.strftime("%Y-%m")
    add("history", score_all(test.assign(month=months), history,
                             by=("scenario", "lead", "month")))

    def mae_of(view, method, lead, scenario=None):
        for row in records:
            if (row["view"] == view and row["method"] == method
                    and row["lead"] == lead and row.get("scenario") == scenario):
                return row["mae"]
        raise KeyError((view, method, lead, scenario))

    gate = {"leads": {}}
    for lead in (1, 2):
        raw = mae_of("history", "raw", lead)
        m1 = mae_of("history", "M1", lead)
        base = mae_of("history", "bias30dh", lead)
        m0_blank = mae_of("blanked", "M0", lead, "test_unseen")
        raw_blank = mae_of("blanked", "raw", lead, "test_unseen")
        gate["leads"][f"lead{lead}"] = {
            "raw_mae": raw, "baseline_mae": base, "M1_mae": m1,
            "g1_10pct_vs_raw": beats(m1, raw, 0.10),
            "g2_beats_baseline": bool(m1 < base),
            "M0_blank_mae": m0_blank, "raw_blank_mae": raw_blank,
            "g3_flag": bool(m0_blank < raw_blank),
            "g3_skill": float(1 - m0_blank / raw_blank),
        }
    gate["verdict"] = ("pass" if all(
        lead["g1_10pct_vs_raw"] and lead["g2_beats_baseline"]
        for lead in gate["leads"].values()) else "fail")
    gate["g3"] = "pass" if all(
        lead["g3_flag"] for lead in gate["leads"].values()) else "flag"

    days = {}
    for lead in (1, 2):
        mask = (test["lead"] == lead).to_numpy()
        block = test[mask].reset_index(drop=True)
        daily = losing_days(block, predictions["M1"][mask], np.zeros(mask.sum()))
        worst = daily.sort_values("diff", ascending=False).head(10)
        days[f"lead{lead}"] = {
            "days": int(len(daily)),
            "lost": int(daily["lost"].sum()),
            "share": float(daily["lost"].mean()),
            "mean_diff": float(daily["diff"].mean()),
            "worst": [
                {"date": str(r.date), "n": int(r.n),
                 "model_mae": float(r.model_mae), "raw_mae": float(r.raw_mae),
                 "diff": float(r.diff)}
                for r in worst.itertuples()
            ],
        }

    ARTIFACTS.mkdir(exist_ok=True)
    scores = {
        "evaluated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset_sha256": digest,
        "gate": gate,
        "scores": records,
        "losing_days": days,
    }
    (ARTIFACTS / "scores.json").write_text(
        json.dumps(scores, indent=2) + "\n", encoding="utf-8")
    table = test[["station_id", "valid_time", "lead", "scenario",
                  "obs_temp", "gfs_temp", "error"]].copy()
    table["station_name"] = table["station_id"].map(names)
    for method, value in predictions.items():
        table[f"pred_{method}"] = value
    table.to_parquet(ARTIFACTS / "predictions.parquet", index=False)

    print("GATE:", gate["verdict"].upper(), "| grid flag (G3):", gate["g3"])
    for lead in (1, 2):
        g = gate["leads"][f"lead{lead}"]
        print(f"  lead {lead}: M1 {g['M1_mae']:.3f} vs raw {g['raw_mae']:.3f} "
              f"(G1 {g['g1_10pct_vs_raw']}), vs 30d-hour {g['baseline_mae']:.3f} "
              f"(G2 {g['g2_beats_baseline']}); blanked M0 {g['M0_blank_mae']:.3f} "
              f"vs raw {g['raw_blank_mae']:.3f} (G3 {g['g3_flag']})")
    frame = pd.DataFrame(records)
    history_rows = frame[(frame["view"] == "history") & frame["scenario"].notna()
                         & frame["station_id"].isna() & frame["month"].isna()]
    for lead in (1, 2):
        block = history_rows[(history_rows["lead"] == lead)
                             & history_rows["scenario"].isin(["test_seen", "test_unseen"])]
        pivot = block.pivot(index="method", columns="scenario", values="mae")
        pivot["skill_seen_%"] = (100 * (1 - pivot["test_seen"]
                                        / pivot.loc["raw", "test_seen"])).round(1)
        pivot["skill_unseen_%"] = (100 * (1 - pivot["test_unseen"]
                                          / pivot.loc["raw", "test_unseen"])).round(1)
        print(f"\nHistory present - lead {lead} ({24 * lead} h): MAE deg C")
        print(pivot.round(3).to_string())
        blank_rows = frame[(frame["view"] == "blanked") & (frame["lead"] == lead)]
        blank_pivot = blank_rows.pivot(index="method", columns="scenario", values="mae")
        blank_pivot["skill_%"] = (100 * (1 - blank_pivot["test_unseen"]
                                         / blank_pivot.loc["raw", "test_unseen"])).round(1)
        print(f"Blanked (no station history) - lead {lead}: MAE deg C")
        print(blank_pivot.round(3).to_string())


if __name__ == "__main__":
    main()

# "The readiness is all."
# — William Shakespeare, Hamlet, Act V, Scene 2
