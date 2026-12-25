"""Measure raw GFS and the 30-day average correction on every split."""
import json

import numpy as np

from features import load
from fetch import ROOT
from metrics import label, score_all

DATASET = ROOT / "data" / "dataset.parquet"
ARTIFACTS = ROOT / "artifacts"
NAMES = {"raw": "raw GFS", "bias30d": "30-day overall", "bias30dh": "30-day same-hour"}


def baseline_predictions(frame):
    """Predicted error for raw GFS and the two 30-day corrections (missing bias -> raw)."""
    return {
        "raw": np.zeros(len(frame)),
        "bias30d": frame["bias_30d"].fillna(0).to_numpy(dtype="float64"),
        "bias30dh": frame["bias_30d_hour"].fillna(0).to_numpy(dtype="float64"),
    }


def main():
    frame = load(DATASET)
    frame["scenario"] = label(frame)
    predictions = baseline_predictions(frame)
    table = score_all(frame, predictions, by=("scenario", "lead"))
    ARTIFACTS.mkdir(exist_ok=True)
    (ARTIFACTS / "baselines.json").write_text(
        json.dumps(table.to_dict("records"), indent=2) + "\n", encoding="utf-8")
    table["mae"] = table["mae"].round(3)
    table["skill"] = (table["skill"] * 100).round(1)
    for lead, block in table.groupby("lead"):
        print(f"\nLead {lead} ({24 * lead} h ahead) - MAE in deg C, skill vs raw GFS in %")
        pivot = block.pivot(index="scenario", columns="method", values=["mae", "skill"])
        pivot = pivot.reindex(columns=["raw", "bias30d", "bias30dh"], level=1)
        print(pivot.to_string())


if __name__ == "__main__":
    main()

# "To business that we love we rise betime, And go to't with delight."
# — William Shakespeare, Antony and Cleopatra, Act IV, Scene 4
