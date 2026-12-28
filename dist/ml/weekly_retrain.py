"""Weekly candidate retrain pipeline (D14/D15, .github/workflows/train-weekly.yml).

Actions (first CLI argument, default "all"):

  refresh   Re-download observations for train-role stations: GHCNh parquet
            for source=ghcnh stations, IEM ASOS years for source=iem stations
            (IEMLPPT).  Forecasts are a static archive and come from the
            ml/cache tarball (sync_cache.py).
  rebuild   Rebuild data/dataset_2a.parquet from the cached raw inputs and
            data/normals.parquet (dataset_2a.build_and_write).
  publish   Refit both leads with the frozen C4 hyperparameters
            (train_2a.refit_recipe), write artifacts_2a/candidate/, upload
            candidate.json + models to ml/candidates/<UTC stamp>/ and
            ml/latest.json in the Supabase gfs bucket.  Never modifies
            artifacts_2a/recipe.json: C4 stays frozen for Phase 2b, the
            candidate is never promoted automatically.
  all       refresh + rebuild + publish (refresh skipped with --no-refresh).

Guards: refit_recipe only receives train-role rows from the train+select
partitions (assert_selection_frame), so H2 2025, test-role stations and the
live window can never enter a candidate's training data.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import httpx
import pandas as pd

import dataset_2a
import iem_asos
from fetch import GHCNH, get, save
from fetch_2a import GHCNH_DIR, load_registry, years_for
from publish import store_for
from train_2a import (dataset_parquet_sha256, recipe_fingerprint, refit_recipe)

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "artifacts_2a"
DATA = ROOT / "data"
ML_PREFIX = "ml"


def refresh_observations(registry=None):
    """Re-download train-role observations; returns the files written."""
    registry = registry if registry is not None else load_registry()
    train = [s for s in registry if s["role"] == "train"]
    written = []
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        for station in train:
            if station.get("source", "ghcnh") != "ghcnh":
                continue
            sid = station["ghcn_id"]
            for year in years_for(station):
                path = Path(GHCNH_DIR) / f"{sid}_{year}.parquet"
                save(path, get(client, GHCNH.format(id=sid, year=year)).content)
                written.append(path.name)
        if any(s.get("source") == "iem" for s in train):
            result = iem_asos.ensure(client, force=True)
            written += result["written"]
    return written


def rebuild_dataset(normals_path=None):
    """Rebuild dataset_2a.parquet from cached raw inputs; returns the payload."""
    normals_path = Path(normals_path) if normals_path else DATA / "normals.parquet"
    payload, _ = dataset_2a.build_and_write(normals_path=normals_path)
    return payload


def publish_candidate(store, out_dir=None, n_boot=4000, threads=8):
    """Refit frozen C4 hyperparameters on the current dataset and publish."""
    from phase2a_experiments import set_threads
    set_threads(threads)
    dataset_path = DATA / "dataset_2a.parquet"
    frame = pd.read_parquet(dataset_path)
    train_df = frame[(frame["role"] == "train")
                     & (frame["partition"].isin(("train", "select")))].reset_index(drop=True)
    recipe = json.loads((ARTIFACTS / "recipe.json").read_text(encoding="utf-8"))
    out_dir = Path(out_dir) if out_dir else ARTIFACTS / "candidate"
    out_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    candidate, _ = refit_recipe(train_df, recipe, n_boot=n_boot, save_models_to=out_dir)
    ds = json.loads((ARTIFACTS / "dataset_2a.json").read_text(encoding="utf-8"))
    candidate["dataset_2a_sha256"] = ds.get("sha256")
    candidate["dataset_2a_rows"] = ds.get("rows")
    candidate["dataset_file_sha256"] = dataset_parquet_sha256(dataset_path)
    candidate["feature_block_used"] = recipe.get("feature_block_used", "E5")
    candidate["num_threads"] = threads
    candidate["elapsed_s"] = round(time.time() - t0, 1)
    candidate["candidate_sha256"] = recipe_fingerprint(candidate)
    (out_dir / "candidate.json").write_text(
        json.dumps(candidate, indent=1, allow_nan=False), encoding="utf-8")

    stamp = candidate["created"].replace("-", "").replace(":", "")
    prefix = f"candidates/{stamp}"
    store.put(f"{prefix}/candidate.json",
              json.dumps(candidate, indent=1, allow_nan=False).encode("utf-8"),
              content_type="application/json", cache="86400", upsert=True)
    for lead in ("1", "2"):
        name = candidate["leads"][lead]["model_file"]
        store.put(f"{prefix}/{name}", (out_dir / name).read_bytes(),
                  content_type="text/plain", cache="86400", upsert=True)
    latest = {
        "updated": candidate["created"],
        "candidate_path": f"{prefix}/",
        "candidate_sha256": candidate["candidate_sha256"],
        "candidate_of": candidate["candidate_of"],
        "dataset_2a_sha256": candidate["dataset_2a_sha256"],
        "dataset_file_sha256": candidate["dataset_file_sha256"],
        "dataset_2a_rows": candidate["dataset_2a_rows"],
        "target_mode": candidate["target_mode"],
        "gate_pass": candidate["selection"]["gate_pass"],
        "leads": {
            lead: {
                "loso_mae": candidate["leads"][lead]["loso_mae"],
                "c0_mae": candidate["leads"][lead]["c0_mae"],
                "loso_skill_vs_c0": candidate["leads"][lead]["loso_skill_vs_c0"],
                "loso_skill_ci": candidate["leads"][lead]["loso_skill_ci"],
            }
            for lead in ("1", "2")
        },
        "note": "candidate only; the frozen C4 recipe artifacts_2a/recipe.json is unchanged",
    }
    store.put("latest.json", json.dumps(latest, indent=1, allow_nan=False).encode("utf-8"),
              content_type="application/json", cache="300", upsert=True)
    return candidate, latest


def main():
    args = sys.argv[1:]
    action = args[0] if args and not args[0].startswith("--") else "all"
    if action not in ("refresh", "rebuild", "publish", "all"):
        raise SystemExit(f"unknown action {action!r} (refresh|rebuild|publish|all)")
    out_dir = None
    if "--out-dir" in args:
        out_dir = Path(args[args.index("--out-dir") + 1])
    threads = 8
    if "--threads" in args:
        threads = int(args[args.index("--threads") + 1])
    n_boot = 4000
    if "--n-boot" in args:
        n_boot = int(args[args.index("--n-boot") + 1])

    if action in ("refresh", "all") and "--no-refresh" not in args:
        written = refresh_observations()
        print(f"refresh: {len(written)} observation files written", flush=True)
    if action in ("rebuild", "all"):
        payload = rebuild_dataset()
        print("rebuild: " + json.dumps(payload), flush=True)
    if action in ("publish", "all"):
        store = store_for(ML_PREFIX)
        candidate, latest = publish_candidate(store, out_dir=out_dir,
                                              n_boot=n_boot, threads=threads)
        print("publish: " + json.dumps({
            "candidate_path": latest["candidate_path"],
            "candidate_sha256": latest["candidate_sha256"],
            "candidate_of": latest["candidate_of"],
            "dataset_2a_sha256": latest["dataset_2a_sha256"],
            "gate_pass": latest["gate_pass"],
            "skill_L1": latest["leads"]["1"]["loso_skill_vs_c0"],
            "skill_L2": latest["leads"]["2"]["loso_skill_vs_c0"],
            "elapsed_s": candidate["elapsed_s"],
        }), flush=True)


if __name__ == "__main__":
    main()
