"""WP6: train Phase 2a C4 candidates and freeze recipe.json.

Plan WP6 (docs/model/forecast-phase2a-plan.md):
  - LightGBM, L1 objective, one model per lead, GroupKFold by station for early
    stopping, capacity caps (num_leaves 15/31, min_data_in_leaf 500/1000/2000,
    lambda_l2 0/1/10, feature_fraction 0.6, bagging_fraction 0.8, seed 42).
  - Two target variants: residual on `gfs + bias` (gfs_plus_bias, the current
    formulation) and anomaly space (anomaly: obs - normal target, with
    gfs - normal as a feature).
  - Feature set: the best WP5 block from experiments.json (E5 here, cumulative
    base + E1..E5 adds); also recorded explicitly in recipe.json so it never
    depends on an implicit default.  (Override with --feature-block E2 etc.)
  - Selection: mean LOSO MAE on `train` + `select` (never `dev`, never test-role
    stations).  GroupKFold by station (5 folds) on train+select provides
    early-stopped rounds for each candidate config; config is chosen by LOSO
    MAE on train+select; target variant is chosen by mean LOSO MAE across the
    two leads.  Final fit on all 12 train-role stations' train+select rows.
  - Acceptance: recipe.json frozen with features, params, rounds, dataset hash,
    code version; LOSO table; beats C0 on unseen stations by >= 10 % on one lead
    and not worse on the other, else recipe is reported as a null (frozen=false)
    and 2a stops.

Model binaries are written to ml/artifacts_2a/c4_lead{1,2}.txt (git-ignored).
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from phase2a_experiments import (CAPS_GRID, EARLY_STOP, MAX_ROUNDS, SEED,
                                assert_features_allowed, assert_selection_frame,
                                blocks_for_mode, c0_report, feature_matrix,
                                lgb_params, loso_predict, loso_report,
                                make_target, predict_frame, select_hyperparams)

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "artifacts_2a"
TARGET_MODES = ("gfs_plus_bias", "anomaly")  # pre-declared order breaks exact ties
N_SPLITS = 5


def passes_gate(l1_skill, l2_skill):
    """Beats C0 by >= 10 % on one lead and not worse on the other."""
    if l1_skill is None or l2_skill is None:
        return False
    return bool((l1_skill >= 0.10 and l2_skill >= 0.0) or
                (l2_skill >= 0.10 and l1_skill >= 0.0))


def group_kfold_rounds_for_config(sub, columns, target_mode, grid_item,
                                  n_splits=N_SPLITS, max_rounds=MAX_ROUNDS,
                                  early_stop=EARLY_STOP):
    """GroupKFold-by-station early stopping for ONE fixed config."""
    best, _ = select_hyperparams(sub, columns, target_mode, grid=[grid_item],
                                 n_splits=n_splits, max_rounds=max_rounds,
                                 early_stop=early_stop)
    return best


def select_variant_lead(sub, columns, target_mode, grid=None, n_splits=N_SPLITS,
                        max_rounds=MAX_ROUNDS, early_stop=EARLY_STOP):
    """All configs for one (target_mode, lead), sorted by LOSO MAE on train+select.

    Rounds per config come from GroupKFold early stopping on train+select; the
    config ranking uses LOSO MAE on train+select.  Held-out LOSO stations are
    never used for fitting or early stopping.
    """
    assert_selection_frame(sub)
    grid = CAPS_GRID if grid is None else grid
    rows = []
    for gi, g in enumerate(grid):
        cv = group_kfold_rounds_for_config(sub, columns, target_mode, g,
                                           n_splits=n_splits, max_rounds=max_rounds,
                                           early_stop=early_stop)
        params = lgb_params(g)
        rounds = max(1, int(cv["best_rounds"]))
        loso_df, _ = loso_predict(sub, columns, target_mode, params=params, rounds=rounds)
        loso_mae = float(np.mean(np.abs(loso_df["obs_temp"] - loso_df["pred_temp"])))
        c0_mae = float(np.mean(np.abs(loso_df["obs_temp"] - loso_df["c0_temp"])))
        rows.append({
            "config_index": gi, "params": dict(g), "rounds": rounds,
            "cv_mae_groupkfold": cv["cv_mae"], "loso_mae": loso_mae, "c0_mae": c0_mae,
            "loso_skill_vs_c0": 1.0 - loso_mae / c0_mae,
        })
    rows.sort(key=lambda r: (r["loso_mae"], r["config_index"]))
    return rows


def code_version():
    """Git HEAD (read-only; never commits) plus sha256 of the 2a code files."""
    try:
        head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True,
                              text=True, cwd=ROOT.parent, timeout=10)
        git_sha = head.stdout.strip() if head.returncode == 0 else "no-git"
    except (OSError, subprocess.SubprocessError):
        git_sha = "no-git"
    files = {}
    for name in ("dataset_2a.py", "normals.py", "guards_2a.py",
                 "phase2a_experiments.py", "train_2a.py"):
        files[name] = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
    return {"git_head": git_sha, "source_sha256": files}


def recipe_fingerprint(recipe):
    """Deterministic hash of the frozen content (excludes created timestamp)."""
    body = {k: v for k, v in recipe.items()
            if k not in ("created", "recipe_sha256", "candidate_sha256", "elapsed_s")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def train_recipe(frame, feature_columns, variants=TARGET_MODES, grid=None, n_splits=N_SPLITS,
                 max_rounds=MAX_ROUNDS, early_stop=EARLY_STOP, n_boot=4000,
                 save_models_to=None, verbose=True, cache_dir=None):
    """Select target variant + per-lead config by LOSO MAE and fit final models.

    cache_dir (optional): after each (variant, lead) selection finishes, its
    full config table is written to `<cache_dir>/<variant>_lead<lead>.json` and
    reused on a re-run, so an interrupted run resumes where it stopped.
    Returns (recipe_dict, {lead: fitted_booster_or_None}).
    """
    assert_selection_frame(frame)
    assert_features_allowed(feature_columns)
    variants = tuple(variants)
    train_df = frame[frame["partition"].isin(("train", "select"))].reset_index(drop=True)
    if set(train_df["lead"].unique()) != {1, 2}:
        raise ValueError("training frame must contain both leads 1 and 2")
    variant_results = {}
    for vm in variants:
        variant_results[vm] = {}
        for lead in (1, 2):
            cache_path = (Path(cache_dir) / f"{vm}_lead{lead}.json") if cache_dir is not None else None
            if cache_path is not None and cache_path.exists():
                table = json.loads(cache_path.read_text(encoding="utf-8"))
                if verbose:
                    print(f"  {vm} lead {lead}: loaded from cache", flush=True)
            else:
                sub = train_df[train_df["lead"] == lead].reset_index(drop=True)
                table = select_variant_lead(sub, feature_columns, vm, grid=grid,
                                            n_splits=n_splits, max_rounds=max_rounds,
                                            early_stop=early_stop)
                if cache_path is not None:
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    cache_path.write_text(json.dumps(table, indent=1), encoding="utf-8")
            variant_results[vm][lead] = {"best": table[0], "table": table}
            if verbose:
                b = table[0]
                print(f"  {vm} lead {lead}: best LOSO MAE {b['loso_mae']:.4f} "
                      f"(C0 {b['c0_mae']:.4f}, skill {b['loso_skill_vs_c0']:.2%}) "
                      f"params={b['params']} rounds={b['rounds']}", flush=True)
    # Choose ONE target variant for both leads by mean best LOSO MAE
    variant_mean_mae = {
        vm: float(np.mean([variant_results[vm][l]["best"]["loso_mae"] for l in (1, 2)]))
        for vm in variants}
    best_variant = min(variants, key=lambda vm: (variant_mean_mae[vm], variants.index(vm)))

    leads_out, models, loso_parts = {}, {}, []
    for lead in (1, 2):
        best = variant_results[best_variant][lead]["best"]
        params = lgb_params(best["params"])
        rounds = best["rounds"]
        sub = train_df[train_df["lead"] == lead].reset_index(drop=True)
        loso_df, _ = loso_predict(sub, feature_columns, best_variant,
                                  params=params, rounds=rounds)
        loso_rep = loso_report(loso_df, n_boot=n_boot)[str(lead)]
        from phase2a_experiments import fit_one
        booster = fit_one(params, feature_columns, sub, best_variant, max_rounds=rounds)
        model_file = None
        model_sha = None
        if save_models_to is not None:
            path = Path(save_models_to) / f"c4_lead{lead}.txt"
            booster.save_model(str(path))
            model_file = path.name
            model_sha = hashlib.sha256(path.read_bytes()).hexdigest()
        ov = loso_rep["overall"]
        leads_out[str(lead)] = {
            "params": best["params"], "rounds": rounds,
            "groupkfold_cv_mae": best["cv_mae_groupkfold"],
            "loso_mae": ov["mae_model"], "c0_mae": ov["mae_c0"],
            "loso_skill_vs_c0": ov["skill_vs_c0"],
            "loso_skill_ci": [ov["skill_ci_lo"], ov["skill_ci_hi"]],
            "by_set": loso_rep["by_set"],
            "by_station": loso_rep["by_station"],
            "model_file": model_file, "model_sha256": model_sha,
        }
        models[lead] = booster
    ok = passes_gate(leads_out["1"]["loso_skill_vs_c0"], leads_out["2"]["loso_skill_vs_c0"])
    # Full 18-config tables kept compactly (params, rounds, LOSO MAE) for audit
    audit = {vm: {str(l): variant_results[vm][l]["table"] for l in (1, 2)} for vm in variants}
    recipe = {
        "recipe": "C4", "frozen": bool(ok), "null_recipe": not ok,
        "created": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "target_mode": best_variant,
        "target_formula": {
            "gfs_plus_bias": "y = obs_temp - (gfs_temp + bias_30d_hour.fillna(0)); temp_hat = (gfs_temp + bias_30d_hour.fillna(0)) + pred",
            "anomaly": "y = obs_temp - normal; feature gfs_anom = gfs_temp - normal added; temp_hat = normal + pred",
        }[best_variant],
        "features": list(feature_columns),
        "categorical_features": ["region"] if "region" in feature_columns else [],
        "feature_block_source": "E5 cumulative block from WP5",
        "selection": {"metric": "mean LOSO MAE on train+select (config per lead; variant by mean across leads)",
                      "groupkfold_splits": n_splits, "early_stopping_rounds": early_stop,
                      "max_rounds": max_rounds, "grid_size": len(grid or CAPS_GRID),
                      "variant_mean_loso_mae": variant_mean_mae,
                      "gate_rule": "LOSO skill vs C0 >= 10% on one lead and >= 0% on the other",
                      "gate_pass": ok},
        "leads": leads_out,
        "variants_audit": audit,
        "n_bootstrap": n_boot,
        "seed": SEED,
        "code_version": code_version(),
    }
    recipe["recipe_sha256"] = recipe_fingerprint(recipe)
    return recipe, models


def dataset_parquet_sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def refit_recipe(frame, recipe, n_boot=4000, save_models_to=None):
    """Refit both leads with the FROZEN hyperparameters of `recipe` (no grid).

    Weekly candidate workflow (D14): the feature set, target mode, per-lead
    params and rounds come from the frozen recipe; only the training rows are
    refitted on the current dataset.  The result is a candidate, never a
    frozen recipe — `frozen` is False and `candidate_of` names the recipe — so
    `phase2a_c4.load_recipe()` refuses it and nothing is promoted
    automatically.  Returns (candidate_dict, {lead: fitted_booster}).
    """
    if not recipe.get("frozen"):
        raise ValueError("refit_recipe requires a frozen recipe")
    features = list(recipe["features"])
    target_mode = recipe["target_mode"]
    assert_selection_frame(frame)
    assert_features_allowed(features)
    train_df = frame[frame["partition"].isin(("train", "select"))].reset_index(drop=True)
    if set(train_df["lead"].unique()) != {1, 2}:
        raise ValueError("training frame must contain both leads 1 and 2")
    from phase2a_experiments import fit_one
    leads_out, models = {}, {}
    for lead in (1, 2):
        frozen_lead = recipe["leads"][str(lead)]
        params = lgb_params(frozen_lead["params"])
        rounds = int(frozen_lead["rounds"])
        sub = train_df[train_df["lead"] == lead].reset_index(drop=True)
        loso_df, _ = loso_predict(sub, features, target_mode, params=params, rounds=rounds)
        loso_rep = loso_report(loso_df, n_boot=n_boot)[str(lead)]
        booster = fit_one(params, features, sub, target_mode, max_rounds=rounds)
        model_file = model_sha = None
        if save_models_to is not None:
            path = Path(save_models_to) / f"c4_lead{lead}.txt"
            booster.save_model(str(path))
            model_file = path.name
            model_sha = hashlib.sha256(path.read_bytes()).hexdigest()
        ov = loso_rep["overall"]
        leads_out[str(lead)] = {
            "params": frozen_lead["params"], "rounds": rounds,
            "loso_mae": ov["mae_model"], "c0_mae": ov["mae_c0"],
            "loso_skill_vs_c0": ov["skill_vs_c0"],
            "loso_skill_ci": [ov["skill_ci_lo"], ov["skill_ci_hi"]],
            "by_set": loso_rep["by_set"],
            "by_station": loso_rep["by_station"],
            "model_file": model_file, "model_sha256": model_sha,
        }
        models[lead] = booster
    ok = passes_gate(leads_out["1"]["loso_skill_vs_c0"], leads_out["2"]["loso_skill_vs_c0"])
    candidate = {
        "recipe": "C4-candidate", "candidate": True, "frozen": False,
        "null_recipe": not ok, "candidate_of": recipe.get("recipe_sha256"),
        "created": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "target_mode": target_mode, "features": features,
        "categorical_features": ["region"] if "region" in features else [],
        "selection": {
            "method": "refit with frozen hyperparameters (weekly candidate workflow, D14)",
            "gate_rule": "LOSO skill vs C0 >= 10% on one lead and >= 0% on the other",
            "gate_pass": ok},
        "leads": leads_out,
        "n_bootstrap": n_boot,
        "seed": SEED,
        "code_version": code_version(),
    }
    candidate["candidate_sha256"] = recipe_fingerprint(candidate)
    return candidate, models


def main():
    import sys
    from phase2a_experiments import set_threads
    t0 = time.time()
    if "--threads" in sys.argv:
        set_threads(int(sys.argv[sys.argv.index("--threads") + 1]))
    dataset_path = ROOT / "data" / "dataset_2a.parquet"
    df = pd.read_parquet(dataset_path)
    config_path = ARTIFACTS / "config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    block_name = "E5"
    if "--feature-block" in sys.argv:
        block_name = sys.argv[sys.argv.index("--feature-block") + 1]
    columns = blocks_for_mode(independent=False)[block_name]
    n_boot = 4000
    if "--n-boot" in sys.argv:
        n_boot = int(sys.argv[sys.argv.index("--n-boot") + 1])
    train_df = df[(df["role"] == "train")
                  & (df["partition"].isin(("train", "select")))].reset_index(drop=True)
    print(f"WP6: rows {len(train_df)}, stations {train_df['station_id'].nunique()}, "
          f"features {len(columns)} (from {block_name})", flush=True)
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    cache_dir = ROOT / "data" / "wp6_progress"
    if "--refit-from" in sys.argv:
        # Weekly candidate: refit the frozen recipe's hyperparameters, never
        # touch artifacts_2a/recipe.json (D14).
        from pathlib import Path as _Path
        recipe_path = _Path(sys.argv[sys.argv.index("--refit-from") + 1])
        out_dir = ARTIFACTS / "candidate"
        if "--out-dir" in sys.argv:
            out_dir = _Path(sys.argv[sys.argv.index("--out-dir") + 1])
        out_dir.mkdir(parents=True, exist_ok=True)
        recipe = json.loads(recipe_path.read_text(encoding="utf-8"))
        candidate, _ = refit_recipe(train_df, recipe, n_boot=n_boot, save_models_to=out_dir)
        candidate["dataset_2a_sha256"] = config.get("dataset_2a_sha256")
        candidate["dataset_file_sha256"] = dataset_parquet_sha256(dataset_path)
        candidate["feature_block_used"] = recipe.get("feature_block_used", block_name)
        candidate["elapsed_s"] = round(time.time() - t0, 1)
        candidate["candidate_sha256"] = recipe_fingerprint(candidate)
        (out_dir / "candidate.json").write_text(
            json.dumps(candidate, indent=1, allow_nan=False), encoding="utf-8")
        print(f"candidate of {candidate['candidate_of']}: gate={candidate['selection']['gate_pass']} "
              f"skill L1={candidate['leads']['1']['loso_skill_vs_c0']:.3%} "
              f"L2={candidate['leads']['2']['loso_skill_vs_c0']:.3%} "
              f"sha={candidate['candidate_sha256']} elapsed={candidate['elapsed_s']}s "
              f"-> {out_dir}", flush=True)
        return
    if "--select-only" in sys.argv:
        vm = sys.argv[sys.argv.index("--variant") + 1]
        lead = int(sys.argv[sys.argv.index("--lead") + 1])
        sub = train_df[train_df["lead"] == lead].reset_index(drop=True)
        table = select_variant_lead(sub, columns, vm)
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_path = cache_dir / f"{vm}_lead{lead}.json"
        cache_path.write_text(json.dumps(table, indent=1), encoding="utf-8")
        b = table[0]
        print(f"  {vm} lead {lead}: best LOSO MAE {b['loso_mae']:.4f} "
              f"(C0 {b['c0_mae']:.4f}, skill {b['loso_skill_vs_c0']:.2%}) "
              f"params={b['params']} rounds={b['rounds']} -> {cache_path.name}", flush=True)
        return
    recipe, models = train_recipe(train_df, columns, n_boot=n_boot, save_models_to=ARTIFACTS,
                                  cache_dir=cache_dir)
    recipe["dataset_2a_sha256"] = config.get("dataset_2a_sha256")
    recipe["dataset_file_sha256"] = dataset_parquet_sha256(dataset_path)
    recipe["feature_block_used"] = block_name
    recipe["elapsed_s"] = round(time.time() - t0, 1)
    recipe["recipe_sha256"] = recipe_fingerprint(recipe)
    (ARTIFACTS / "recipe.json").write_text(
        json.dumps(recipe, indent=1, allow_nan=False), encoding="utf-8")
    print(f"frozen={recipe['frozen']} target={recipe['target_mode']} "
          f"skill L1={recipe['leads']['1']['loso_skill_vs_c0']:.3%} "
          f"L2={recipe['leads']['2']['loso_skill_vs_c0']:.3%} "
          f"hash={recipe['recipe_sha256']} elapsed={recipe['elapsed_s']}s", flush=True)


if __name__ == "__main__":
    main()
