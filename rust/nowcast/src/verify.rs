//! Layer 4 — hindcast verification.
//!
//! The last radar frame is hidden from the engine, forecast from the frames before it at two
//! short horizons (one and two frame intervals) and scored against the truth it never saw:
//! CSI / POD / FAR / bias / MAE at 15 and 30 dBZ, plus the skill score against persistence
//! (the naive "it stays as it is" forecast). The verification decides how hard the real
//! forecast is allowed to advect (`damp`).

use crate::motion::{BIAS, DBZ0};

/// Contingency-table scores for one threshold. `None` means "undefined" (empty denominator).
#[derive(Clone, Copy)]
pub struct Scores {
    pub csi: Option<f32>,
    pub pod: Option<f32>,
    pub far: Option<f32>,
    pub bias: Option<f32>,
    pub mae: Option<f32>,
    pub hits: f32,
    pub miss: f32,
    pub fa: f32,
}

/// Score `pred` against `truth` over the central 70 % of the domain (the 15 % border is
/// where the advection has no upstream data, so it is not fair game).
pub fn scores(s: usize, truth: &[u8], pred: &[u8], thr: f32) -> Scores {
    let a = (s as f32 * 0.15).round() as usize;
    let b = (s as f32 * 0.85).round() as usize;
    let (mut hits, mut miss, mut fa) = (0i64, 0i64, 0i64);
    let mut ae = 0f64;
    let mut n = 0i64;
    let dry = DBZ0 - 10.0;
    for y in a..b {
        let row = y * s;
        for x in a..b {
            let i = row + x;
            let t = truth[i];
            let p = pred[i];
            let dt = if t != 0 { t as f32 - BIAS } else { dry };
            let dp = if p != 0 { p as f32 - BIAS } else { dry };
            let wt = dt >= thr;
            let wp = dp >= thr;
            if wt && wp {
                hits += 1;
            } else if wt {
                miss += 1;
            } else if wp {
                fa += 1;
            }
            ae += (dt - dp).abs() as f64;
            n += 1;
        }
    }
    let d = hits + miss + fa;
    Scores {
        csi: if d > 0 { Some((hits as f64 / d as f64) as f32) } else { None },
        pod: if hits + miss > 0 { Some((hits as f64 / (hits + miss) as f64) as f32) } else { None },
        far: if hits + fa > 0 { Some((fa as f64 / (hits + fa) as f64) as f32) } else { None },
        bias: if hits + miss > 0 { Some(((hits + fa) as f64 / (hits + miss) as f64) as f32) } else { None },
        mae: if n > 0 { Some((ae / n as f64) as f32) } else { None },
        hits: hits as f32,
        miss: miss as f32,
        fa: fa as f32,
    }
}

/// Full verification bundle: forecast vs persistence at both thresholds.
pub struct Compare {
    pub t15: Scores,
    pub t30: Scores,
    pub p15: Scores,
    pub p30: Scores,
    pub skill15: Option<f32>,
    pub skill30: Option<f32>,
}

/// Skill against persistence: `(csi − csi_persist) / (1 − csi_persist)`, only meaningful when
/// persistence itself has some skill (`> 0.02`).
fn skill(c: Option<f32>, p: Option<f32>) -> Option<f32> {
    match (c, p) {
        (Some(c), Some(p)) if p > 0.02 => Some((c - p) / (1.0 - p)),
        _ => None,
    }
}

pub fn compare(s: usize, truth: &[u8], pred: &[u8], persist: &[u8]) -> Compare {
    let t15 = scores(s, truth, pred, 15.0);
    let t30 = scores(s, truth, pred, 30.0);
    let p15 = scores(s, truth, persist, 15.0);
    let p30 = scores(s, truth, persist, 30.0);
    Compare {
        t15,
        t30,
        p15,
        p30,
        skill15: skill(t15.csi, p15.csi),
        skill30: skill(t30.csi, p30.csi),
    }
}
