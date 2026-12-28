"""Phase 2b one-shot historical test on H2 2025 (protocol §6-§7).

Scores C0, C1, C2, C3 (diagnostic) on 2b-test (7 PT seen + ES-test unseen) and
C4 on its 2a station set (7 PT seen + 5 islands) from the frozen recipe. Applies
gates H1-H4 to C1, C2 and C4. Run once, after artifacts_2b/config.json exists.
Writes artifacts_2b/scores_2b.json, daily_2b.parquet and the report data.
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from metrics import local_dates, score, skill
from model_guard import validate_text_model
from phase2a_c4 import load_models, load_recipe, predict_from_features
from phase2b_models import C1_K, C1_SENSITIVITY_KS, C2_FEATURES, c0_error, c1_error, c2_error

ROOT = Path(__file__).parent
DATASET_2B = ROOT / "data" / "dataset_2b.parquet"
DATASET_2B_C4 = ROOT / "data" / "dataset_2b_c4.parquet"
ARTIFACTS = ROOT / "artifacts_2b"
CONFIG = ARTIFACTS / "config.json"
DATASET_META = ARTIFACTS / "dataset_2b.json"
SCORES = ARTIFACTS / "scores_2b.json"
DAILY = ARTIFACTS / "daily_2b.parquet"
PHASE2_CONFIG = ROOT / "artifacts" / "config.json"
LEADS = (1, 2)
N_BOOT = 4000
BLOCK_DAYS = 7
SEED = 42
H_THRESHOLD = 0.10
H4_TOLERANCE = 0.10


def _jsonable(obj):
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return None if not np.isfinite(obj) else float(obj)
    if isinstance(obj, float):
        return None if not math.isfinite(obj) else obj
    return obj


def moving_block_bootstrap(diffs, block=BLOCK_DAYS, n_boot=N_BOOT, seed=SEED):
    """95 % CI of the mean of a daily difference series (7-day moving blocks)."""
    values = np.asarray(diffs, dtype="float64")
    n = len(values)
    if n == 0:
        return {"mean": None, "ci_low": None, "ci_high": None, "n_days": 0}
    rng = np.random.default_rng(seed)
    blocks = int(math.ceil(n / block))
    starts = rng.integers(0, n - block + 1, size=(n_boot, blocks))
    offsets = np.arange(block)
    idx = (starts[:, :, None] + offsets[None, None, :]).reshape(n_boot, -1)[:, :n]
    means = values[idx].mean(axis=1)
    return {"mean": float(values.mean()),
            "ci_low": float(np.percentile(means, 2.5)),
            "ci_high": float(np.percentile(means, 97.5)),
            "n_days": int(n)}


def ar1_adjusted_t(diffs):
    """AR(1)-adjusted t of the mean daily difference (for reference)."""
    values = np.asarray(diffs, dtype="float64")
    n = len(values)
    if n < 3:
        return {"t": None, "p": None, "rho": None}
    mean = float(values.mean())
    std = float(values.std(ddof=1))
    if std == 0:
        return {"t": 0.0, "p": 1.0, "rho": 0.0}
    rho = float(np.corrcoef(values[:-1], values[1:])[0, 1])
    rho = max(-0.99, min(0.99, rho))
    se = std / math.sqrt(n) * math.sqrt((1 + rho) / (1 - rho))
    t = mean / se if se else 0.0
    p = math.erfc(abs(t) / math.sqrt(2))
    return {"t": float(t), "p": float(p), "rho": float(rho)}


def daily_frame(frame, error_pred, error_c0):
    """Daily local-date MAE of challenger and C0 (pooled across stations)."""
    obs = frame["obs_temp"].to_numpy(dtype="float64")
    gfs = frame["gfs_temp"].to_numpy(dtype="float64")
    out = pd.DataFrame({
        "date": local_dates(frame["valid_time"]).to_numpy(),
        "lead": frame["lead"].to_numpy(),
        "model": np.abs(gfs + np.asarray(error_pred, dtype="float64") - obs),
        "c0": np.abs(gfs + np.asarray(error_c0, dtype="float64") - obs),
    })
    daily = out.groupby(["date", "lead"]).agg(
        n=("model", "size"), mae=("model", "mean"), mae_c0=("c0", "mean")).reset_index()
    daily["diff"] = daily["mae"] - daily["mae_c0"]
    return daily


def evaluate(name, frame, pred_error, c0_pred_error, groups=None, keep_daily=False, gates=True):
    """Full §6 metric set for one challenger on a frame with both leads."""
    pred_error = np.asarray(pred_error, dtype="float64")
    c0_pred_error = np.asarray(c0_pred_error, dtype="float64")
    out = {"name": name, "n_rows": int(len(frame)), "coverage": 1.0,
           "leads": {}, "groups": {}, "stations": {}}
    daily_parts = []
    for lead in LEADS:
        mask = (frame["lead"] == lead).to_numpy()
        part = frame.loc[mask]
        res = score(part, pred_error[mask])
        ref = score(part, c0_pred_error[mask])
        res["skill"] = skill(res["mae"], ref["mae"])
        res["mae_c0"] = ref["mae"]
        res["bias_c0"] = ref["bias"]
        daily = daily_frame(part, pred_error[mask], c0_pred_error[mask])
        boot = moving_block_bootstrap(daily["diff"].to_numpy())
        ar1 = ar1_adjusted_t(daily["diff"].to_numpy())
        res["daily_diff"] = boot
        res["daily_diff"]["ar1_t"] = ar1["t"]
        res["daily_diff"]["ar1_p"] = ar1["p"]
        res["daily_diff"]["ar1_rho"] = ar1["rho"]
        res["losing_days"] = int((daily["diff"] > 0).sum())
        res["days"] = int(len(daily))
        out["leads"][str(lead)] = res
        if keep_daily:
            daily_parts.append(daily.assign(method=name))

    # both leads pooled
    pooled = score(frame, pred_error)
    pooled_c0 = score(frame, c0_pred_error)
    pooled["skill"] = skill(pooled["mae"], pooled_c0["mae"])
    pooled["mae_c0"] = pooled_c0["mae"]
    out["pooled"] = pooled

    for group_name in sorted(frame["group"].unique()):
        mask = (frame["group"] == group_name).to_numpy()
        g = score(frame.loc[mask], pred_error[mask])
        gc0 = score(frame.loc[mask], c0_pred_error[mask])
        g["skill"] = skill(g["mae"], gc0["mae"])
        g["mae_c0"] = gc0["mae"]
        out["groups"][str(group_name)] = g

    for sid in sorted(frame["station_id"].unique()):
        mask = (frame["station_id"] == sid).to_numpy()
        s = score(frame.loc[mask], pred_error[mask])
        sc0 = score(frame.loc[mask], c0_pred_error[mask])
        s["skill"] = skill(s["mae"], sc0["mae"])
        s["mae_c0"] = sc0["mae"]
        s["worse_than_c0"] = float(s["mae"] / sc0["mae"] - 1.0) if sc0["mae"] else None
        out["stations"][str(sid)] = s

    out["gate"] = apply_gates(out) if gates else None
    return out, daily_parts


def apply_gates(result):
    """H1-H4 of protocol §7 on a challenger result."""
    leads = result["leads"]
    c0 = {lead: leads[lead]["mae_c0"] for lead in ("1", "2")}
    mae = {lead: leads[lead]["mae"] for lead in ("1", "2")}
    skill_lead = {lead: 1.0 - mae[lead] / c0[lead] for lead in ("1", "2")}
    h1 = all(mae[lead] < c0[lead] for lead in ("1", "2"))
    h2 = max(skill_lead.values()) >= H_THRESHOLD and all(mae[lead] <= c0[lead] for lead in ("1", "2"))
    unseen_keys = [k for k in result["groups"] if k != "pt_seen"]
    if len(unseen_keys) != 1:
        raise ValueError(f"expected exactly one unseen group, got {unseen_keys}")
    unseen = result["groups"][unseen_keys[0]]
    h3 = unseen["mae"] <= unseen["mae_c0"]
    worst = max(s["worse_than_c0"] for s in result["stations"].values())
    h4 = worst <= H4_TOLERANCE
    return {
        "H1_pooled_mae_below_c0_both_leads": bool(h1),
        "H2_ge_10pct_one_lead_not_worse_other": bool(h2),
        "H3_unseen_pooled_mae_le_c0": bool(h3),
        "H4_no_station_worse_than_10pct": bool(h4),
        "H4_worst_station_ratio_minus_1": float(worst),
        "unseen_group": unseen_keys[0],
        "lead_skill": {lead: float(skill_lead[lead]) for lead in ("1", "2")},
        "passes_all": bool(h1 and h2 and h3 and h4),
    }


def load_c2():
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    if config.get("features") != C2_FEATURES:
        raise ValueError("C2 config feature list does not match protocol")
    boosters = {}
    for lead in LEADS:
        entry = config["leads"][str(lead)]
        path = ARTIFACTS / entry["model_file"]
        validate_text_model(path, entry.get("model_sha256"))
        boosters[lead] = lgb.Booster(model_file=str(path))
    return config, boosters


def score_2b_test(test, c2_config, c2_boosters, c3_boosters, c3_config):
    c0 = c0_error(test)
    results, dailies = {}, []
    for name, pred in (("C1", c1_error(test)), ("C2", np.zeros(len(test)))):
        if name == "C2":
            pred = np.zeros(len(test))
            for lead in LEADS:
                mask = (test["lead"] == lead).to_numpy()
                pred[mask] = c2_error(test.loc[mask], c2_boosters[lead])
        res, daily = evaluate(name, test, pred, c0, groups=None, keep_daily=True)
        results[name] = res
        dailies += daily
    # C3 diagnostic: Phase 2 M1 on the 7 seen PT stations only
    seen = test[test["group"] == "pt_seen"].reset_index(drop=True)
    c3_pred = np.zeros(len(seen))
    for lead in LEADS:
        mask = (seen["lead"] == lead).to_numpy()
        sub = seen.loc[mask]
        cols = c3_config["features"]
        X = sub[cols].to_numpy(dtype="float32")
        c3_pred[mask] = c3_boosters[lead].predict(X, num_iteration=c3_config["best_iteration"][str(lead)])
    c3_res, c3_daily = evaluate("C3", seen, c3_pred, c0_error(seen),
                                groups=None, keep_daily=True, gates=False)
    c3_res["diagnostic_only"] = True
    c3_res["note"] = "Phase 2 M1 on the 7 PT seen stations only; never promoted"
    results["C3"] = c3_res
    dailies += c3_daily
    return results, dailies


def score_c4():
    """C4 on its 12 registered train-role stations on H2 2025.

    pt_seen = the 7 PT train-role stations; island_unseen = the 5 islands.
    ES-test stations have no 2a features and the 12 PT test-only stations have
    almost no hourly GHCNh data before 2026, so neither can be scored by C4 on
    H2 2025. H3 therefore uses the 5-island group (the non-PT-seen group of
    C4's registry).
    """
    frame = pd.read_parquet(DATASET_2B_C4)
    recipe = load_recipe()
    models = load_models(recipe)
    frame = frame.dropna(subset=["obs_temp", "gfs_temp"]).reset_index(drop=True)
    res = predict_from_features(recipe, models, frame)
    frame["bias_30d_hour"] = res["bias_30d_hour"].to_numpy()
    c0 = c0_error(frame)
    pred = (res["temp_hat"].to_numpy(dtype="float64")
            - frame["gfs_temp"].to_numpy(dtype="float64"))
    valid = np.isfinite(pred) & np.isfinite(frame["obs_temp"].to_numpy(dtype="float64"))
    coverage = float(valid.mean())
    frame = frame.loc[valid].reset_index(drop=True)
    pred = pred[valid]
    c0 = c0[valid]
    out, daily = evaluate("C4", frame, pred, c0, keep_daily=True)
    out["coverage"] = coverage
    out["station_set"] = sorted(frame["station_id"].unique().tolist())
    out["groups_present"] = sorted(frame["group"].unique().tolist())
    out["caveat"] = ("C4 is scored on its 12 registered train-role stations on H2 2025 "
                     "(7 PT seen + 5 island_unseen). ES-test stations have no 2a features "
                     "and the 12 PT test-only stations have almost no hourly GHCNh data "
                     "before 2026, so neither can be scored by C4 on H2 2025; H3 uses the "
                     "5-island group.")
    return out, daily


def main():
    if not CONFIG.exists():
        raise SystemExit("artifacts_2b/config.json missing; run train_2b.py first")
    meta = json.loads(DATASET_META.read_text(encoding="utf-8"))
    dataset = pd.read_parquet(DATASET_2B)
    test = dataset[dataset["split"] == "2b-test"].reset_index(drop=True)
    if set(test["group"]) != {"pt_seen", "es_test"}:
        raise ValueError(f"unexpected 2b-test groups: {sorted(test['group'].unique())}")
    c2_config, c2_boosters = load_c2()

    # C3: Phase 2 M1 boosters (7 seen stations only, diagnostic)
    p2 = json.loads(PHASE2_CONFIG.read_text(encoding="utf-8"))
    c3_boosters, c3_config = {}, {"features": None, "best_iteration": {}}
    for lead in LEADS:
        entry = p2["models"]["M1"][f"lead{lead}"]
        path = ROOT / "artifacts" / f"M1_lead{lead}.txt"
        validate_text_model(path)
        c3_boosters[lead] = lgb.Booster(model_file=str(path))
        c3_config["features"] = entry["features"]
        c3_config["best_iteration"][str(lead)] = entry["best_iteration"]

    results, dailies = score_2b_test(test, c2_config, c2_boosters, c3_boosters, c3_config)
    c4_res, c4_daily = score_c4()
    results["C4"] = c4_res
    dailies += c4_daily

    # C1 k sensitivity (reported, not selectable)
    c0 = c0_error(test)
    sensitivity = {}
    for k in C1_SENSITIVITY_KS:
        pred = c1_error(test, k=k)
        sensitivity[str(k)] = {}
        for lead in LEADS:
            mask = (test["lead"] == lead).to_numpy()
            r = score(test.loc[mask], pred[mask])
            r0 = score(test.loc[mask], c0[mask])
            r["skill"] = skill(r["mae"], r0["mae"])
            r["mae_c0"] = r0["mae"]
            sensitivity[str(k)][str(lead)] = r

    c0_summary = {}
    for lead in LEADS:
        mask = (test["lead"] == lead).to_numpy()
        r0 = score(test.loc[mask], c0[mask])
        c0_summary[str(lead)] = r0
    c0_summary["pooled"] = score(test, c0)

    out = {
        "phase": "2b", "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset_2b_sha256": meta["sha256"],
        "config_2b_sha256": hashlib.sha256(CONFIG.read_bytes()).hexdigest(),
        "test_rows": int(len(test)), "test_days": int(test["valid_time"].dt.normalize().nunique()),
        "bootstrap": {"n_boot": N_BOOT, "block_days": BLOCK_DAYS, "seed": SEED},
        "C0": c0_summary,
        "challengers": {k: v for k, v in results.items() if k in ("C1", "C2", "C4")},
        "C3_diagnostic": results["C3"],
        "C1_sensitivity_k": sensitivity,
        "gates": {k: results[k]["gate"] for k in ("C1", "C2", "C4")},
        "decision": {
            "historical_gate": {k: results[k]["gate"]["passes_all"] for k in ("C1", "C2", "C4")},
            "any_challenger_passes_H": any(results[k]["gate"]["passes_all"] for k in ("C1", "C2", "C4")),
        },
    }
    SCORES.write_text(json.dumps(_jsonable(out), indent=1) + "\n", encoding="utf-8")
    daily_all = pd.concat(dailies, ignore_index=True)
    daily_all.to_parquet(DAILY, index=False)

    print("C0 pooled MAE per lead:", {l: round(c0_summary[str(l)]["mae"], 4) for l in LEADS})
    for name in ("C1", "C2", "C3", "C4"):
        r = results[name]
        print(f"\n{name}: pooled MAE L1 {r['leads']['1']['mae']:.4f} "
              f"(skill {r['leads']['1']['skill'] * 100:.2f}%), "
              f"L2 {r['leads']['2']['mae']:.4f} (skill {r['leads']['2']['skill'] * 100:.2f}%)")
        print("  groups:", {g: round(v["skill"] * 100, 2) for g, v in r["groups"].items()})
        if r.get("gate"):
            print("  gate:", {k: v for k, v in r["gate"].items()
                              if k.startswith(("H1", "H2", "H3", "H4", "passes"))})
        if r.get("islands_secondary"):
            print("  islands (secondary):",
                  {l: round(r["islands_secondary"]["leads"][l]["skill"] * 100, 2) for l in ("1", "2")})
    print("\nwrote", SCORES.name, "and", DAILY.name)


if __name__ == "__main__":
    main()
