//! Layer 3 — semi-Lagrangian advection with the scale cascade.
//!
//! Each forecast step traces every output pixel back along the motion field to where its air
//! came from, copies the echo value (nearest neighbour, so light rain is not averaged away)
//! and applies the trend: the cell's own growth/decay plus a coverage term acting on the echo
//! edge, or the pixel-wise trend where no cell covers the pixel. A scale cascade fades the
//! small scales faster than the large ones, so a 60-minute forecast is a softened field, not a
//! photographic copy.

use std::collections::HashMap;
use std::rc::Rc;

use crate::image::{box_blur, box_blur_wet, sample_n};
use crate::motion::{node_at, Field, BIAS, DBZ0, E0, MAX_ENC, TREND_CAP};
use crate::objects::ObjLayer;
use crate::Opt;

/// Per-pixel trace-back offset (mosaic px per frame) plus the trend field, built once.
pub struct Plan {
    pub ox: Vec<f32>,
    pub oy: Vec<f32>,
    pub tr: Vec<f32>,
    pub s: usize,
}

/// Build the trace-back plan for one forecast base.
pub fn plan(s: usize, sl: &Field, trend: &[f32], obj: Option<&ObjLayer>) -> Plan {
    let p = s * s;
    let mut ox = vec![0f32; p];
    let mut oy = vec![0f32; p];
    let mut tr = vec![0f32; p];
    for y in 0..s {
        for x in 0..s {
            let i = y * s + x;
            let xf = x as f32;
            let yf = y as f32;
            ox[i] = node_at(&sl.u, sl.gw, sl.gh, xf, yf) * 2.0;
            oy[i] = node_at(&sl.v, sl.gw, sl.gh, xf, yf) * 2.0;
            tr[i] = node_at(trend, sl.gw, sl.gh, xf, yf);
        }
    }
    let _ = obj; // the object layer is passed to `advect` directly
    Plan { ox, oy, tr, s }
}

/// The cascade filtering of a base field only depends on the field and the blur radius, not
/// on the lead time; caching it once per analysis instead of once per forecast step is what
/// keeps the engine inside its time budget.
pub type SmoothCache = HashMap<(usize, usize), Rc<Vec<f32>>>;

/// Advect `base` by `lead` frame intervals; `damp` scales the motion (0 = cells stay put and
/// only decay). `obj` supplies the per-pixel object trends when present.
pub fn advect(
    pl: &Plan,
    base: &[u8],
    lead: usize,
    damp: f32,
    opt: &Opt,
    obj: Option<&ObjLayer>,
    cache: &mut SmoothCache,
) -> Vec<u8> {
    let s = pl.s;
    let p = s * s;
    let mut out = vec![0u8; p];
    let k = damp;
    let leadf = lead as f32;
    // the trend saturates with lead time (a cell that grew for ten minutes does not grow for an hour)
    let sat = (-leadf / 4.0).exp();
    let cap = TREND_CAP;
    // a trend measured over the last half hour says little about the next ten minutes and
    // everything about the next hour, so it is ramped in with lead
    let ramp = ((leadf - 1.0) / 3.0).clamp(0.0, 1.0);
    let use_trend = match obj {
        Some(o) if opt.trend != 2 => Some(o),
        _ => None,
    };

    // Cascade: the smallest scales are the first to be lost. A weighted blend towards the
    // wet-only blur, applied to the source field once per lead, softens the texture before it
    // is advected — the same thing as blurring the result, for a fraction of the cost.
    let mut src_owned: Option<Vec<u8>> = None;
    if opt.cascade > 0.0 && lead > 3 {
        let a = 1.0 - (-((leadf - 3.0) / opt.cascade)).exp();
        let r = (1 + (leadf * 0.45).round() as i32).min(3) as usize;
        let sm: Rc<Vec<f32>> = if opt.cascade_wet {
            let key = (base.as_ptr() as usize, r);
            cache
                .entry(key)
                .or_insert_with(|| {
                    let f: Vec<f32> = base.iter().map(|&v| v as f32).collect();
                    Rc::new(box_blur_wet(&f, s, r))
                })
                .clone()
        } else {
            let f: Vec<f32> = base.iter().map(|&v| v as f32).collect();
            Rc::new(box_blur(&f, s, opt.edge_r.max(1)))
        };
        let mut src = vec![0u8; p];
        for i in 0..p {
            if base[i] == 0 {
                continue; // never grow rain into dry air
            }
            let b = base[i] as f32;
            let z = b + a * (sm[i] - b);
            src[i] = if z >= E0 as f32 {
                if z > MAX_ENC {
                    MAX_ENC as u8
                } else {
                    z.round() as u8
                }
            } else {
                0
            };
        }
        src_owned = Some(src);
    }
    let src: &[u8] = src_owned.as_deref().unwrap_or(base);

    for y in 0..s {
        let row = y * s;
        let yf = y as f32;
        for x in 0..s {
            let i = row + x;
            let xf = x as f32;
            let d = sample_n(src, s, xf - pl.ox[i] * leadf * k, yf - pl.oy[i] * leadf * k);
            if d == 0 {
                continue;
            }
            let dz = match use_trend {
                Some(o) => {
                    // the cell's own trend, plus a coverage term that acts on the echo edge:
                    // an area that is shrinking loses its rim before it loses its core
                    (opt.gm_w * o.gm[i] * leadf * sat + opt.area_gain * o.gf[i] * leadf * sat * o.ed[i])
                        * ramp
                }
                None => pl.tr[i] * leadf * sat * opt.trend_w,
            };
            let dz = if dz > cap {
                cap
            } else if dz < -cap {
                -cap
            } else {
                dz
            };
            let z = (d as f32 - BIAS) + dz;
            if z >= DBZ0 {
                out[i] = if z > 65.0 {
                    MAX_ENC as u8
                } else {
                    (z.round() as i32 + BIAS as i32) as u8
                };
            }
        }
    }
    out
}
