"""Phase 2d — offline LOSO gate study on 2d-dev (B4 ensemble spread).

Protocol: docs/model/forecast-phase2d-protocol.md (§2d.4 models, §2d.5 gates).

Reads the full 2d-dev GEFS spread scores (`data/2d/spread_scores.parquet`,
written by `backfill_2d_gefs.py --mode full`), joins the 2c-dev B1–B3 features
from `phase2c_ceiling`, and evaluates the pre-registered block sets per lead
with 19-station LOSO:

    B4           = ensemble spread features only (§2d.3)
    B1+B2+B3+B4  = 2c-0 blocks plus spread (cumulative)

Gates D1–D5 mirror G1–G5 (§2c.8) with the 2d thresholds; D5 flag lift ≥ 1.5×.
Oracle ceilings: perfect-spread (q* = s) and spread-scaling (q* = a·spread_sd,
a fitted on 2d-dev) per §2d.4.

Outputs: ml/artifacts_2d/gates.json and plots P3/P4 in ml/artifacts_2d/plots/.
Development only — never touches fc/, the shipped forecast or 2c-A.

Usage (from ml/):
  uv run --no-dev python phase2d_gates.py
  uv run --no-dev python phase2d_gates.py --spread data/2d/spread_scores.parquet
"""
from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from phase2c_ceiling import (ALPHA_PINBALL, B1, B2, B3, DEV_END, DEV_START,
                             SEED_START, build_features, daily_b2,
                             evaluate_lead, fit_predict_fold, interval_score,
                             pinball)
from phase2c_intervals import STATIC_Q, dev_scores, order_statistic
from phase2d_spread import plot_p3_oracles, plot_p4_loso, plot_p5_bootstrap

ROOT = Path(__file__).parent
SPREAD_SCORES = ROOT / "data" / "2d" / "spread_scores.parquet"
ARTIFACTS = ROOT / "artifacts_2d"
PLOTS = ARTIFACTS / "plots"
GATES = ARTIFACTS / "gates.json"
CEILING_2C = ROOT / "artifacts_2c" / "ceiling.json"

B4 = ["spread_sd", "spread_iqr", "spread_p90_p10", "spread_minmax",
      "ens_mean_minus_c0", "spread_change"]
BLOCKS = {"B4": B4, "B1+B2+B3+B4": B1 + B2 + B3 + B4}
GATE_MAP = {
    "G1_pinball_ci_excludes_zero": "D1_pinball_ci_excludes_zero",
    "G2_same_sign_both_leads": "D2_same_sign_both_leads",
    "G3_is_gain_ge_2pct": "D3_is_gain_ge_2pct",
    "G4_loso_stability_18_of_19": "D4_loso_stability_18_of_19",
    "G5_easy_days_and_flag_lift": "D5_easy_days_and_flag_lift",
}


def spread_frame(path=SPREAD_SCORES):
    """B4 features per station x lead x valid date from the GEFS backfill."""
    d = pd.read_parquet(path)
    d["date"] = pd.to_datetime(d["date"]).dt.date
    d = d.sort_values(["station_id", "lead", "date"]).reset_index(drop=True)
    d["ens_mean_minus_c0"] = d["ens_mean"] - d["mean"]
    d["spread_change"] = d.groupby(["station_id", "lead"])["spread_sd"].diff()
    return d[["station_id", "lead", "date"] + B4]


def attach_b4(frame, spread):
    """Inner-join B4 onto the 2c-dev feature frame (rows with both only)."""
    left = frame.copy()
    if not left.empty:
        left["date"] = pd.to_datetime(left["date"]).dt.date
        left["lead"] = left["lead"].astype(int)
    right = spread.copy()
    right["lead"] = right["lead"].astype(int)
    merged = left.merge(right, on=["station_id", "lead", "date"], how="inner")
    return merged.sort_values(["lead", "date", "station_id"]).reset_index(drop=True)


def oracle_ceilings(part):
    """Perfect-spread and spread-scaling oracles vs rolling-30d (§2d.4)."""
    s = part["s"].to_numpy(dtype="float64")
    rolling = part["q_rolling"].to_numpy(dtype="float64")
    spread = part["spread_sd"].to_numpy(dtype="float64")
    base_is = float(interval_score(s, rolling).mean())
    base_pin = float(pinball(s, rolling).mean())
    out = {}
    ratio = s / np.maximum(spread, 1e-6)
    a = order_statistic(ratio, 1.0 - ALPHA_PINBALL) or 1.0
    for name, q in (("perfect_spread", s), ("spread_scaling", a * spread)):
        is_ = float(interval_score(s, q).mean())
        pin = float(pinball(s, q).mean())
        out[name] = {
            "is": round(is_, 5),
            "is_gain_pct": round(100.0 * (1.0 - is_ / base_is), 2),
            "pinball": round(pin, 5),
            "pinball_improvement_pct": round(100.0 * (1.0 - pin / base_pin), 2),
            "coverage": round(float((s <= q).mean()), 4),
        }
    out["spread_scaling"]["a"] = round(float(a), 4)
    return out


def rename_gates(gates):
    """G1–G5 → D1–D5 (same definitions, §2d.5)."""
    return {GATE_MAP.get(k, k): v for k, v in gates.items()}


def per_station_gains(frame, columns, model, q_ref):
    """Per-station LOSO pinball improvement (%) vs rolling-30d, both leads."""
    out = {}
    for sid in sorted(frame["station_id"].unique()):
        part = frame[frame["station_id"] == sid]
        pred, _ = fit_predict_fold(frame, sid, columns, model)
        q = np.clip(np.asarray(pred, dtype="float64") * q_ref, 0.0, 3.0 * q_ref)
        s = part["s"].to_numpy(dtype="float64")
        rolling = part["q_rolling"].to_numpy(dtype="float64")
        base = float(pinball(s, rolling).mean())
        out[sid] = round(100.0 * (1.0 - float(pinball(s, q).mean()) / base), 2) if base > 0 else None
    return out


def daily_pinball_diffs(frame, columns, model, q_ref):
    """Daily mean paired pinball difference (challenger - rolling) for P5."""
    frames = []
    for sid in sorted(frame["station_id"].unique()):
        part = frame[frame["station_id"] == sid].copy()
        pred, _ = fit_predict_fold(frame, sid, columns, model)
        part["q_hat"] = np.clip(np.asarray(pred, dtype="float64"), 0.0, 3.0)
        frames.append(part)
    pred = pd.concat(frames, ignore_index=True)
    q = np.clip(pred["q_hat"].to_numpy(dtype="float64") * q_ref, 0.0, 3.0 * q_ref)
    s = pred["s"].to_numpy(dtype="float64")
    rolling = pred["q_rolling"].to_numpy(dtype="float64")
    daily = pd.DataFrame({"date": pred["date"],
                          "diff": pinball(s, q) - pinball(s, rolling)})
    return daily.groupby("date")["diff"].mean().sort_index().to_numpy()


def run_gates(spread_path=SPREAD_SCORES, out=GATES, models=("ridge", "lgbm"),
              write=True):
    """LOSO evaluation of B4 and B1+B2+B3+B4 on 2d-dev → gates.json."""
    static = json.loads(STATIC_Q.read_text(encoding="utf-8"))
    q_ref = {lead: float(static["rolling_30d"][f"lead{lead}"]["q_ref"])
             for lead in (1, 2)}
    scores = dev_scores(SEED_START, DEV_END)
    b2 = daily_b2(DEV_START, DEV_END)
    frame = build_features(scores, b2, q_ref)
    spread = spread_frame(spread_path)
    merged = attach_b4(frame, spread)
    artifact = {
        "computed": date.today().isoformat(),
        "protocol": "docs/model/forecast-phase2d-protocol.md (§2d.4, §2d.5)",
        "status": "development only — not confirmatory",
        "source": "NOAA GEFS pgrb2ap5 0.5 deg, TMAX/TMIN 6 h windows via Range (Option B full backfill)",
        "window": {"start": DEV_START.isoformat(), "end": DEV_END.isoformat(),
                   "stations": 19, "seed_start": SEED_START.isoformat(),
                   "rows_base": int(len(frame)), "rows_with_b4": int(len(merged)),
                   "dates_with_b4": int(merged["date"].nunique()) if len(merged) else 0,
                   "b4_dates": [str(min(spread["date"])), str(max(spread["date"]))]
                   if len(spread) else []},
        "q_ref": {f"lead{k}": v for k, v in q_ref.items()},
        "feature_blocks": BLOCKS,
        "oracles": {}, "rolling": {}, "blocks": {}, "power": {}, "decision": {},
    }
    for lead in (1, 2):
        part = merged[merged["lead"] == lead].reset_index(drop=True)
        s = part["s"].to_numpy(dtype="float64")
        rolling = part["q_rolling"].to_numpy(dtype="float64")
        base_is = interval_score(s, rolling)
        base_pin = pinball(s, rolling)
        artifact["rolling"][f"lead{lead}"] = {
            "n": int(len(part)), "days": int(part["date"].nunique()),
            "pinball": round(float(base_pin.mean()), 5),
            "is": round(float(base_is.mean()), 5),
            "q_mean": round(float(rolling.mean()), 4),
        }
        artifact["oracles"][f"lead{lead}"] = oracle_ceilings(part)
    for block_name, columns in BLOCKS.items():
        artifact["blocks"][block_name] = {}
        for lead in (1, 2):
            part = merged[merged["lead"] == lead].reset_index(drop=True)
            artifact["blocks"][block_name][f"lead{lead}"] = {}
            for model in models:
                result = evaluate_lead(part, lead, columns, model, q_ref[lead])
                result["gates"] = rename_gates(result["gates"])
                artifact["blocks"][block_name][f"lead{lead}"][model] = result
        chosen = {}
        for lead in (1, 2):
            results = artifact["blocks"][block_name][f"lead{lead}"]
            if len(models) == 2:
                model = "ridge" if results["ridge"]["is"] <= results["lgbm"]["is"] * 1.01 else "lgbm"
            else:
                model = models[0]
            results["chosen_model"] = model
            chosen[f"lead{lead}"] = model
        # D2 = same sign on both leads, per model (fixed 2026-12-30: the old
        # per-lead test compared pinball>0 and IS>0 on one lead, not lead 1 vs 2)
        for key in models:
            signs = [artifact["blocks"][block_name][f"lead{lead}"][key]["pinball_improvement_pct"]
                     for lead in (1, 2)]
            for lead in (1, 2):
                artifact["blocks"][block_name][f"lead{lead}"][key]["gates"][
                    "D2_same_sign_both_leads"] = bool(signs[0] > 0 and signs[1] > 0)
        all_gates = True
        for lead in (1, 2):
            gates = artifact["blocks"][block_name][f"lead{lead}"][chosen[f"lead{lead}"]]["gates"]
            all_gates = all_gates and all(value is True for value in gates.values())
        artifact["blocks"][block_name]["decision"] = {
            "chosen_model": chosen, "passes_D1_D5_both_leads": bool(all_gates)}
        # P4: per-station LOSO pinball improvement for the chosen model per lead
        for lead in (1, 2):
            part = merged[merged["lead"] == lead].reset_index(drop=True)
            artifact["blocks"][block_name][f"lead{lead}"]["per_station_pinball_gain_pct"] = (
                per_station_gains(part, columns, chosen[f"lead{lead}"], q_ref[lead]))
    best = artifact["blocks"]["B1+B2+B3+B4"]
    for lead in (1, 2):
        model = best["decision"]["chosen_model"][f"lead{lead}"]
        result = best[f"lead{lead}"][model]
        artifact["power"][f"lead{lead}"] = {
            "mde_is_pct": result["mde_is_pct"],
            "basis": f"B1+B2+B3+B4 {model} vs rolling-30d",
            "sd_daily_is_diff": result["is_daily_diff_ci"]["sd"],
        }
    passing = [name for name in BLOCKS
               if artifact["blocks"][name]["decision"]["passes_D1_D5_both_leads"]]
    artifact["decision"] = {
        "proceed_to_2d_A": bool(passing),
        "passing_block_sets": passing,
        "recommended_block_set": passing[-1] if passing else None,
        "note": ("2d advances to a live window only if D1-D5 pass on 2d-dev LOSO "
                 "for both leads; otherwise the null is written up and 2d stops "
                 "(2c-A remains the shipped interval)."),
    }
    if write:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(artifact, indent=1) + "\n", encoding="utf-8")
        # P3: oracle ceilings vs block-set IS gains (B1+B2+B3 from 2c-0 if present)
        items = []
        for lead in (1, 2):
            o = artifact["oracles"][f"lead{lead}"]
            items.append({"label": "perfect", f"lead{lead}": o["perfect_spread"]["is_gain_pct"]})
            items.append({"label": "scaling", f"lead{lead}": o["spread_scaling"]["is_gain_pct"]})
            for name in ("B4", "B1+B2+B3+B4"):
                blk = artifact["blocks"][name]
                model = blk["decision"]["chosen_model"][f"lead{lead}"]
                items.append({"label": name, f"lead{lead}": blk[f"lead{lead}"][model]["is_gain_pct"]})
        if CEILING_2C.exists():
            ceil = json.loads(CEILING_2C.read_text(encoding="utf-8"))
            b123 = ceil.get("blocks", {}).get("B1+B2+B3")
            if b123:
                for lead in (1, 2):
                    model = b123["decision"]["chosen_model"][f"lead{lead}"]
                    items.append({"label": "B1+B2+B3",
                                  f"lead{lead}": b123[f"lead{lead}"][model]["is_gain_pct"]})
        # collapse duplicate labels across leads
        labels, agg = [], {}
        for it in items:
            if it["label"] not in agg:
                labels.append(it["label"])
                agg[it["label"]] = {"label": it["label"], "lead1": None, "lead2": None}
            for k in ("lead1", "lead2"):
                if k in it:
                    agg[it["label"]][k] = it[k]
        plot_p3_oracles([agg[l] for l in labels], PLOTS / "P3_oracles_vs_blocks.svg",
                        source=f"GEFS 00Z {artifact['window']['start']} → {artifact['window']['end']} (development only)")
        # P4: chosen block (B1+B2+B3+B4) per-station pinball improvement
        per = {}
        for lead in (1, 2):
            model = best["decision"]["chosen_model"][f"lead{lead}"]
            gains = best[f"lead{lead}"]["per_station_pinball_gain_pct"]
            for sid, val in gains.items():
                per.setdefault(sid, {})[f"lead{lead}"] = val
        plot_p4_loso(per, PLOTS / "P4_loso_per_station.svg",
                     source=f"B1+B2+B3+B4 chosen model · GEFS 00Z {artifact['window']['start']} → {artifact['window']['end']} (development only)")
        # P5: block-bootstrap distribution of paired daily pinball differences
        p5_model = best["decision"]["chosen_model"]["lead1"]
        p5_diffs = daily_pinball_diffs(merged[merged["lead"] == 1].reset_index(drop=True),
                                       BLOCKS["B1+B2+B3+B4"], p5_model, q_ref[1])
        plot_p5_bootstrap(p5_diffs, PLOTS / "P5_bootstrap_ci.svg",
                          source=f"B1+B2+B3+B4 {p5_model} · lead 1 · daily paired pinball diff vs rolling-30d · GEFS 00Z {artifact['window']['start']} → {artifact['window']['end']} (development only)")
    return artifact


def publish_artifacts(out=GATES, plots=PLOTS):
    """Upload gates.json and P3/P4/P5 plots to Supabase ml/artifacts_2d/."""
    from publish import store_for
    store = store_for("ml")
    store.put("artifacts_2d/gates.json", Path(out).read_bytes(), cache="300")
    for name in ("P3_oracles_vs_blocks.svg", "P4_loso_per_station.svg", "P5_bootstrap_ci.svg"):
        path = Path(plots) / name
        if path.exists():
            store.put(f"artifacts_2d/plots/{name}", path.read_bytes(), cache="300")
    print("published ml/artifacts_2d/{gates.json, plots/P3,P4,P5}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spread", default=str(SPREAD_SCORES))
    ap.add_argument("--out", default=str(GATES))
    ap.add_argument("--models", default="ridge,lgbm")
    ap.add_argument("--publish", action="store_true")
    args = ap.parse_args()
    models = tuple(m.strip() for m in args.models.split(",") if m.strip())
    artifact = run_gates(Path(args.spread), Path(args.out), models=models)
    if args.publish:
        publish_artifacts(Path(args.out), PLOTS)
    print("window:", json.dumps(artifact["window"], indent=1))
    print("oracles:", json.dumps(artifact["oracles"], indent=1))
    for name, block in artifact["blocks"].items():
        print(name, "decision:", json.dumps(block["decision"]))
        for lead in ("lead1", "lead2"):
            chosen = block[lead][block["decision"]["chosen_model"][lead]]
            print(" ", lead, block["decision"]["chosen_model"][lead],
                  "pinball_gain%", chosen["pinball_improvement_pct"],
                  "IS_gain%", chosen["is_gain_pct"],
                  "CI", chosen["pinball_daily_diff_ci"],
                  "gates", json.dumps(chosen["gates"]))
    print("decision:", json.dumps(artifact["decision"], indent=1))


if __name__ == "__main__":
    main()
