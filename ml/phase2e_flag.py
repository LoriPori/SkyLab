"""Phase 2e — ex-ante risk flag for the shipped 2c-A interval (protocol §2e).

Product: a display-only flag (`q_hat >= tau`) shown alongside the UNCHANGED
2c-A static 80 % interval. No adaptive width, no point-forecast change, no B4
(2d null). Fixes the two algorithm bugs found in 2c-0 / 2d (§2e.2):

  1. flag lift is measured against the SHIPPED interval q80 (`s > q80`), not
     against the model's own adaptive width (`flag_lift_vs`, not the legacy
     `flag_lift` — which is 1.0 by construction for a calibrated quantile);
  2. "same sign on both leads" is computed across leads per model (fixed in
     `phase2c_ceiling.run_ceiling` and `phase2d_gates.run_gates`).

`dev` builds the 2c-dev diagnostic (contaminated, never confirmatory) and
freezes tau + the boosters into ml/artifacts_2e/flag.json and
flag_lead{1,2}.txt. `eval` applies gates F1-F4 to a confirm-window scores
parquet (columns: station_id, lead, date, s, q_hat) at look 1/2/3 (90/180/270
days). `power` writes the day-resampling power grid (diagnostic only).

Usage (from ml/):
  uv run --no-dev python phase2e_flag.py dev
  uv run --no-dev python phase2e_flag.py power
  uv run --no-dev python phase2e_flag.py eval --scores data/2e/confirm_scores.parquet --look 1
"""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import date
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

from phase2c_ceiling import (B1, B2, B3, DEV_END, DEV_START, LGBM_PARAMS,
                             SEED_START, build_features, daily_b2,
                             fit_predict_fold, flag_lift, flag_lift_vs)
from phase2c_intervals import STATIC_Q, dev_scores

ROOT = Path(__file__).parent
ARTIFACTS = ROOT / "artifacts_2e"
FLAG = ARTIFACTS / "flag.json"
CONFIRM = ARTIFACTS / "confirm.json"

CONFIRM_START = date(2027, 1, 16)
CONFIRM_END = date(2027, 4, 15)        # first look, 90 days
CUTOFF = date(2027, 4, 18)             # CONFIRM_END + 3-day verification lag
TAU_Q = 0.90
LIFT_MIN = 1.5
ERROR_RATIO_MIN = 1.2
SHARE_MIN, SHARE_MAX = 0.05, 0.20
STATION_LIFT_MIN = 12          # of 19
N_BOOT, BLOCK, SEED = 4000, 7, 42
EXTEND_STEP_DAYS = 90          # look 1 = 90 d, look 2 = 180 d, look 3 = 270 d
EXTEND_MAX = 2                 # at most two extensions (90 -> 180 -> 270 days)
EXTEND_MIN_LIFT = 1.0          # extend only if lift point estimate > 1.0 on both leads
BLOCKS = {"B1": B1, "B1+B2": B1 + B2, "B1+B2+B3": B1 + B2 + B3}
PRIMARY_BLOCK = "B1+B2+B3"
PRIMARY_MODEL = "lgbm"


def look_window(look=1):
    """(start, end, cutoff) of confirm look `look` (1 = 90 d, 2 = 180 d, 3 = 270 d)."""
    days = EXTEND_STEP_DAYS * look
    end = date.fromordinal(CONFIRM_START.toordinal() + days - 1)
    return CONFIRM_START, end, date.fromordinal(end.toordinal() + 3)


def frozen_thresholds(path=STATIC_Q):
    """q_ref (rolling-30d) and q80 (static 2c-A 80 % half-width), per lead."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    q_ref = {lead: float(data["rolling_30d"][f"lead{lead}"]["q_ref"]) for lead in (1, 2)}
    q80 = {lead: float(data["alpha"][f"lead{lead}"]["0.2"]["q"]) for lead in (1, 2)}
    return q_ref, q80


def dev_frame():
    """2c-dev feature frame (B1-B3, no B4) plus the frozen q_ref / q80."""
    q_ref, q80 = frozen_thresholds()
    scores = dev_scores(SEED_START, DEV_END)
    b2 = daily_b2(DEV_START, DEV_END)
    return build_features(scores, b2, q_ref), q_ref, q80


def loso_qhat(frame, columns, model):
    """LOSO predictions q_hat (q_ref units, clipped [0, 3]) for one lead."""
    parts, rounds = [], []
    for sid in sorted(frame["station_id"].unique()):
        part = frame[frame["station_id"] == sid].copy()
        pred, r = fit_predict_fold(frame, sid, columns, model)
        part["q_hat"] = np.clip(np.asarray(pred, dtype="float64"), 0.0, 3.0)
        parts.append(part)
        if model == "lgbm":
            rounds.append(r)
    out = pd.concat(parts, ignore_index=True)
    return out, rounds


def _lift_bootstrap(table, n_boot=N_BOOT, block=BLOCK, seed=SEED):
    """7-day moving-block bootstrap CI of the fixed-interval flag lift."""
    n_days = len(table)
    if n_days < block + 1:
        return {"lo": None, "hi": None}
    arr = table[["mf", "mu", "nf", "nu"]].to_numpy(dtype="float64")
    rng = np.random.default_rng(seed)
    k = int(np.ceil(n_days / block))
    starts = rng.integers(0, n_days, size=(n_boot, k))
    idx = (starts[:, :, None] + np.arange(block)[None, None, :]) % n_days
    idx = idx.reshape(n_boot, k * block)
    sums = arr[idx].sum(axis=1)
    mf, mu, nf, nu = sums[:, 0], sums[:, 1], sums[:, 2], sums[:, 3]
    with np.errstate(divide="ignore", invalid="ignore"):
        lift = (mf / nf) / (mu / nu)
    lift = lift[np.isfinite(lift)]
    if len(lift) == 0:
        return {"lo": None, "hi": None}
    return {"lo": round(float(np.quantile(lift, 0.025)), 3),
            "hi": round(float(np.quantile(lift, 0.975)), 3)}


def flag_metrics(rows, tau, n_boot=N_BOOT, block=BLOCK, seed=SEED):
    """Flag metrics for one lead: lift vs the SHIPPED interval + discrimination.

    rows must have: station_id, lead, date, s, q_ref, q_hat, q_fixed.
    """
    d = rows.copy()
    n = len(d)
    if n == 0:
        return {"n": 0, "days": 0, "flagged_share": 0.0, "lift_fixed": None,
                "lift_ci": {"lo": None, "hi": None}, "error_ratio": None,
                "spearman": None, "stations_lift_gt1": 0, "n_stations": 0,
                "per_station_lift": {}, "gates_possible": False}
    s = d["s"].to_numpy(dtype="float64")
    q_hat = d["q_hat"].to_numpy(dtype="float64")
    q_fixed = d["q_fixed"].to_numpy(dtype="float64")
    q_adapt = q_hat * d["q_ref"].to_numpy(dtype="float64")
    flag = q_hat >= tau
    miss_fixed = s > q_fixed
    miss_adapt = s > q_adapt
    d["flag"] = flag
    d["miss_fixed"] = miss_fixed
    share = float(flag.mean())
    mf = float(miss_fixed[flag].mean()) if flag.any() else None
    mu = float(miss_fixed[~flag].mean()) if (~flag).any() else None
    lift = round(mf / mu, 3) if (mf is not None and mu) else None
    d["mf"] = (miss_fixed & flag).astype("float64")
    d["mu"] = (miss_fixed & ~flag).astype("float64")
    d["nf"] = flag.astype("float64")
    d["nu"] = (~flag).astype("float64")
    table = d.groupby("date")[["mf", "mu", "nf", "nu"]].sum()
    ci = _lift_bootstrap(table, n_boot=n_boot, block=block, seed=seed)
    mean_s_f = float(s[flag].mean()) if flag.any() else None
    mean_s_u = float(s[~flag].mean()) if (~flag).any() else None
    ratio = round(mean_s_f / mean_s_u, 3) if (mean_s_f is not None and mean_s_u) else None
    per_station = {}
    for sid, g in d.groupby("station_id"):
        gf, gu = g[g["flag"]], g[~g["flag"]]
        if len(gf) and len(gu):
            m1, m0 = float(gf["miss_fixed"].mean()), float(gu["miss_fixed"].mean())
            per_station[str(sid)] = round(m1 / m0, 3) if m0 > 0 else None
        else:
            per_station[str(sid)] = None
    legacy = flag_lift(d, q_hat, tau)
    return {
        "n": int(n), "days": int(d["date"].nunique()),
        "flagged_share": round(share, 4),
        "miss_fixed_flagged": None if mf is None else round(mf, 4),
        "miss_fixed_unflagged": None if mu is None else round(mu, 4),
        "lift_fixed": lift, "lift_ci": ci,
        "mean_s_flagged": None if mean_s_f is None else round(mean_s_f, 3),
        "mean_s_unflagged": None if mean_s_u is None else round(mean_s_u, 3),
        "error_ratio": ratio,
        "spearman": None if d["q_hat"].nunique() < 2 else round(float(d["q_hat"].corr(d["s"], method="spearman")), 3),
        "miss_adaptive_flagged": round(float(miss_adapt[flag].mean()), 4) if flag.any() else None,
        "miss_adaptive_unflagged": round(float(miss_adapt[~flag].mean()), 4) if (~flag).any() else None,
        "legacy_lift_adaptive": legacy,
        "per_station_lift": per_station,
        "stations_lift_gt1": int(sum(1 for v in per_station.values() if v is not None and v > 1.0)),
        "n_stations": int(len(per_station)),
    }


def apply_f_gates(m):
    """Gates F1-F4 (§2e.5) for one lead."""
    ci_lo = (m.get("lift_ci") or {}).get("lo")
    return {
        "F1_flag_lift_ge_1.5_and_ci_lo_gt_1": bool(
            m.get("lift_fixed") is not None and m["lift_fixed"] >= LIFT_MIN
            and ci_lo is not None and ci_lo > 1.0),
        "F2_error_ratio_ge_1.2": bool(
            m.get("error_ratio") is not None and m["error_ratio"] >= ERROR_RATIO_MIN),
        "F3_flag_share_5_to_20pct": bool(SHARE_MIN <= m.get("flagged_share", 0.0) <= SHARE_MAX),
        "F4_station_stability_12_of_19": bool(m.get("stations_lift_gt1", 0) >= STATION_LIFT_MIN),
    }


def should_extend(result):
    """Extension condition (§2e.6): positive lift point estimate + share in band."""
    for lead in ("lead1", "lead2"):
        m = result[lead]["metrics"]
        lift = m.get("lift_fixed")
        if lift is None or lift <= EXTEND_MIN_LIFT:
            return False
        if not (SHARE_MIN <= m.get("flagged_share", 0.0) <= SHARE_MAX):
            return False
    return True


def evaluate_rows(rows, tau_by_lead, q80_by_lead, n_boot=N_BOOT):
    """Apply F1-F4 per lead; returns per-lead metrics/gates and the decision."""
    out = {}
    for lead in (1, 2):
        part = rows[rows["lead"] == lead].copy()
        part["q_fixed"] = q80_by_lead[lead]
        m = flag_metrics(part, tau_by_lead[lead], n_boot=n_boot)
        gates = apply_f_gates(m)
        out[f"lead{lead}"] = {"metrics": m, "gates": gates, "passes": all(gates.values())}
    out["decision"] = {"passes_F1_F4_both_leads": bool(
        out["lead1"]["passes"] and out["lead2"]["passes"])}
    return out


def confirm_action(result, look=1):
    """Pre-registered action at confirm look `look` (§2e.6): pass / extend / stop."""
    if result["decision"]["passes_F1_F4_both_leads"]:
        return "pass"
    if look <= EXTEND_MAX and should_extend(result):
        return f"extend_to_{EXTEND_STEP_DAYS * (look + 1)}d"
    return "stop_null"


def run_dev(write=True, path=FLAG):
    """2c-dev diagnostic for all block sets + freeze tau and the boosters."""
    frame, q_ref, q80 = dev_frame()
    report = {}
    for block_name, cols in BLOCKS.items():
        report[block_name] = {}
        for model in ("ridge", "lgbm"):
            per_lead = {}
            for lead in (1, 2):
                part = frame[frame["lead"] == lead].reset_index(drop=True)
                pred, _ = loso_qhat(part, cols, model)
                tau = round(float(np.quantile(pred["q_hat"], TAU_Q)), 4)
                pred["q_fixed"] = q80[lead]
                m = flag_metrics(pred, tau)
                per_lead[f"lead{lead}"] = {"tau": tau, "metrics": m, "gates": apply_f_gates(m)}
            report[block_name][model] = per_lead
    # freeze: primary block/model refit on all 19 stations per lead
    cols = BLOCKS[PRIMARY_BLOCK]
    tau, rounds_final, sha = {}, {}, {}
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    for lead in (1, 2):
        part = frame[frame["lead"] == lead].reset_index(drop=True)
        _, rounds = loso_qhat(part, cols, PRIMARY_MODEL)
        rounds_final[lead] = max(1, int(round(float(np.mean(rounds)))))
        tau[lead] = report[PRIMARY_BLOCK][PRIMARY_MODEL][f"lead{lead}"]["tau"]
        data = lgb.Dataset(part[cols].to_numpy(dtype="float64"),
                           label=part["target"].to_numpy(dtype="float64"),
                           free_raw_data=False)
        booster = lgb.train(LGBM_PARAMS, data, num_boost_round=rounds_final[lead])
        booster_path = ARTIFACTS / f"flag_lead{lead}.txt"
        booster.save_model(str(booster_path))
        sha[lead] = hashlib.sha256(booster_path.read_bytes()).hexdigest()
    artifact = {
        "protocol": "docs/model/forecast-phase2e-protocol.md",
        "product": "display-only risk flag on the unchanged 2c-A static 80 % interval",
        "created": date.today().isoformat(),
        "window": {"dev_start": DEV_START.isoformat(), "dev_end": DEV_END.isoformat(),
                   "confirm_start": CONFIRM_START.isoformat(),
                   "confirm_end": CONFIRM_END.isoformat(), "cutoff": CUTOFF.isoformat()},
        "q_ref": {f"lead{k}": v for k, v in q_ref.items()},
        "q80_fixed": {f"lead{k}": v for k, v in q80.items()},
        "tau": {f"lead{k}": v for k, v in tau.items()},
        "frozen_model": {"block": PRIMARY_BLOCK, "model": PRIMARY_MODEL,
                         "features": cols, "params": LGBM_PARAMS,
                         "rounds": {f"lead{k}": v for k, v in rounds_final.items()},
                         "booster_sha256": {f"lead{k}": v for k, v in sha.items()}},
        "gates": {"F1_lift_min": LIFT_MIN, "F1_ci_lo_min": 1.0,
                  "F2_error_ratio_min": ERROR_RATIO_MIN,
                  "F3_share_range": [SHARE_MIN, SHARE_MAX],
                  "F4_station_lift_gt1_min": STATION_LIFT_MIN,
                  "bootstrap": {"n_boot": N_BOOT, "block": BLOCK, "seed": SEED},
                  "tau_quantile": TAU_Q,
                  "extension": {"step_days": EXTEND_STEP_DAYS, "max_extensions": EXTEND_MAX,
                                "min_lift_point": EXTEND_MIN_LIFT,
                                "looks": [{"look": k, "start": look_window(k)[0].isoformat(),
                                           "end": look_window(k)[1].isoformat(),
                                           "cutoff": look_window(k)[2].isoformat()}
                                          for k in range(1, EXTEND_MAX + 2)]}},
        "dev": report,
    }
    if write:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(artifact, indent=1) + "\n", encoding="utf-8")
    return artifact


def power_grid(rows_by_lead, tau_by_lead, windows=(90, 180, 270), n_sim=300,
               n_boot=1000, seed=SEED):
    """Day-resampling power of F1-F4 and of the sequential rule (diagnostic only).

    rows_by_lead: {lead: DataFrame with station_id, lead, date, s, q_ref, q_hat,
    q_fixed}. Each simulation draws `max(windows)` days with replacement from
    2c-dev and evaluates nested looks (first 90, first 180, all 270 days).
    Approximation: duplicate drawn dates keep the same calendar date, so the
    7-day block bootstrap treats them as one (heavier) day; the CI is slightly
    narrower than a fresh-window CI. Diagnostic only — never confirmatory.
    """
    out = {}
    max_days = max(windows)
    for lead, rows in rows_by_lead.items():
        day_frames = {d: g for d, g in rows.groupby("date")}
        days = np.array(sorted(day_frames))
        rng = np.random.default_rng(seed)
        counts = {w: {"F1": 0, "F2": 0, "F3": 0, "F4": 0, "all": 0} for w in windows}
        seq_pass, seq_looks = 0, {w: 0 for w in windows}
        for _ in range(n_sim):
            pick = rng.choice(days, size=max_days, replace=True)
            action = None
            for k, w in enumerate(windows):
                part = pd.concat([day_frames[d] for d in pick[:w]], ignore_index=True)
                m = flag_metrics(part, tau_by_lead[lead], n_boot=n_boot)
                g = apply_f_gates(m)
                for key, name in (("F1_flag_lift_ge_1.5_and_ci_lo_gt_1", "F1"),
                                  ("F2_error_ratio_ge_1.2", "F2"),
                                  ("F3_flag_share_5_to_20pct", "F3"),
                                  ("F4_station_stability_12_of_19", "F4")):
                    counts[w][name] += int(g[key])
                counts[w]["all"] += int(all(g.values()))
                if action is None:
                    res = {"lead1": {"metrics": m, "gates": g, "passes": all(g.values())},
                           "lead2": {"metrics": m, "gates": g, "passes": all(g.values())},
                           "decision": {"passes_F1_F4_both_leads": all(g.values())}}
                    act = confirm_action(res, look=k + 1)
                    if act == "pass":
                        action = "pass"
                        seq_looks[w] += 1
                    elif act == "stop_null":
                        action = "stop_null"
            seq_pass += int(action == "pass")
        out[f"lead{lead}"] = {
            "windows": {str(w): {k: round(v / n_sim, 3) for k, v in c.items()}
                        for w, c in counts.items()},
            "sequential": {"pass": round(seq_pass / n_sim, 3),
                           "stopped_at": {str(w): round(v / n_sim, 3) for w, v in seq_looks.items()}},
        }
    out["sim"] = {"n_sim": n_sim, "n_boot": n_boot, "seed": seed,
                  "sampling": "days with replacement from 2c-dev (contaminated)"}
    return out


def evaluate_confirm(scores_path, flag_path=FLAG, out=CONFIRM, n_boot=N_BOOT,
                     look=1):
    """Apply gates F1-F4 to a confirm-window parquet (station_id, lead, date, s, q_hat).

    look: 1 = first 90 days (default), 2 = 180 days, 3 = 270 days (§2e.6).
    """
    flag = json.loads(Path(flag_path).read_text(encoding="utf-8"))
    tau = {int(k.replace("lead", "")): float(v) for k, v in flag["tau"].items()}
    q_ref = {int(k.replace("lead", "")): float(v) for k, v in flag["q_ref"].items()}
    _, q80 = frozen_thresholds()
    start, end, cutoff = look_window(look)
    rows = pd.read_parquet(scores_path)
    rows["date"] = pd.to_datetime(rows["date"]).dt.date
    rows = rows[(rows["date"] >= start) & (rows["date"] <= end)].copy()
    rows["q_ref"] = rows["lead"].map(q_ref)
    result = evaluate_rows(rows, tau, q80, n_boot=n_boot)
    result["window"] = {"look": look, "start": start.isoformat(),
                        "end": end.isoformat(), "cutoff": cutoff.isoformat(),
                        "days": EXTEND_STEP_DAYS * look}
    result["action"] = confirm_action(result, look=look)
    result["scores"] = str(scores_path)
    result["evaluated"] = date.today().isoformat()
    if out is not None:
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        Path(out).write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    return result


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("dev")
    ev = sub.add_parser("eval")
    ev.add_argument("--scores", required=True)
    ev.add_argument("--out", default=str(CONFIRM))
    ev.add_argument("--look", type=int, default=1, choices=(1, 2, 3))
    pw = sub.add_parser("power")
    pw.add_argument("--sims", type=int, default=300)
    pw.add_argument("--out", default=str(ARTIFACTS / "power.json"))
    args = ap.parse_args()
    if args.cmd == "eval":
        result = evaluate_confirm(args.scores, out=Path(args.out), look=args.look)
        print(json.dumps(result, indent=1))
        return
    if args.cmd == "power":
        frame, q_ref, q80 = dev_frame()
        cols = BLOCKS[PRIMARY_BLOCK]
        rows_by_lead, tau_by_lead = {}, {}
        for lead in (1, 2):
            part = frame[frame["lead"] == lead].reset_index(drop=True)
            pred, _ = loso_qhat(part, cols, PRIMARY_MODEL)
            tau_by_lead[lead] = round(float(np.quantile(pred["q_hat"], TAU_Q)), 4)
            pred["q_fixed"] = q80[lead]
            rows_by_lead[lead] = pred
        grid = power_grid(rows_by_lead, tau_by_lead, n_sim=args.sims)
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(grid, indent=1) + "\n", encoding="utf-8")
        print(json.dumps(grid, indent=1))
        return
    artifact = run_dev()
    print("tau:", json.dumps(artifact["tau"]), "rounds:", json.dumps(artifact["frozen_model"]["rounds"]))
    for block_name, models in artifact["dev"].items():
        for model, per_lead in models.items():
            for lead in ("lead1", "lead2"):
                m = per_lead[lead]["metrics"]
                print(f"{block_name:10s} {model:5s} {lead}: tau {per_lead[lead]['tau']:.3f} "
                      f"share {m['flagged_share']:.3f} lift {m['lift_fixed']} CI {m['lift_ci']} "
                      f"ratio {m['error_ratio']} rho {m['spearman']} "
                      f"stations>{1} {m['stations_lift_gt1']}/{m['n_stations']} "
                      f"legacy_lift {m['legacy_lift_adaptive']} gates {per_lead[lead]['gates']}")


if __name__ == "__main__":
    main()
