//! Layer 1 — static-artefact mask and the motion field.
//!
//! Pyramidal Lucas–Kanade tracks a displacement vector for every measurement node on every
//! consecutive pair of radar frames; the per-node median is the motion field. A node's vector
//! is the local drift of the echo texture (level-0 pixels per frame interval, x → east, y → south).

use crate::image::{bil, blur3, down2, grads, median};

pub const NODE: usize = 16; // spacing between measurement nodes (level-0 px)
pub const R: i32 = 7; // LK window radius (15×15)
pub const LEVELS: usize = 3; // pyramid levels (0 = finest)
pub const ITER: usize = 6; // LK iterations per level
pub const MIN_EIG: f32 = 0.003; // min eigenvalue of the structure matrix, per window pixel
pub const MIN_MEAN: f32 = 0.04; // min mean intensity in the window (needs some echo)
pub const FILL_R: i32 = 8; // fill radius for nodes without a measurement (in nodes)
pub const KW: usize = 2 * R as usize + 1; // LK window side (15)
pub const GW_LEN: usize = KW * KW;

/// Echo threshold and frame encoding shared with the rest of the engine:
/// encoded byte = dBZ + BIAS (0 = no echo, 1..76 = -10..65 dBZ).
pub const BIAS: f32 = 11.0;
pub const DBZ0: f32 = 0.0;
pub const E0: u8 = 11; // DBZ0 + BIAS
pub const S0: f32 = 10.0; // DBZ0 + 10
pub const MAX_ENC: f32 = 76.0; // 65 + BIAS
pub const TREND_CAP: f32 = 8.0; // dBZ: growth/decay may move intensity by at most this much

/// One pyramid level: the image plus its gradients.
pub struct Level {
    pub img: Vec<f32>,
    pub gx: Vec<f32>,
    pub gy: Vec<f32>,
    pub w: usize,
    pub h: usize,
}

/// A frame pyramid: level 0 is the finest (S/2 square), each next level halves both sides.
pub type Pyr = Vec<Level>;

/// Gaussian window (Bouguet's pyramidal LK weights the neighbourhood by a Gaussian instead of
/// a flat box, which copes much better with a 15×15 window crossing an echo edge).
pub fn gauss_table() -> [f32; GW_LEN] {
    let mut gw = [0f32; GW_LEN];
    let sigma = R as f32 * 0.55;
    let s2 = 2.0 * sigma * sigma;
    for dy in -R..=R {
        for dx in -R..=R {
            gw[(dy + R) as usize * KW + (dx + R) as usize] =
                (-((dx * dx + dy * dy) as f32) / s2).exp();
        }
    }
    gw
}

/// Build the pyramid of one encoded frame. Level 0 is `dbz → (dBZ + 10) / 10`, 0 = no echo.
pub fn pyramid(dbz: &[u8], s: usize) -> Pyr {
    let mut f = vec![0f32; s * s];
    for i in 0..f.len() {
        let v = dbz[i];
        f[i] = if v != 0 { (v as f32 - 1.0) * 0.1 } else { 0.0 };
    }
    let mut w = s >> 1;
    let mut h = s >> 1;
    let mut cur = blur3(&down2(&f, s, s), w, h);
    let (gx, gy) = grads(&cur, w, h);
    let mut pyr = vec![Level { img: cur, gx, gy, w, h }];
    for _ in 1..LEVELS {
        let down = down2(&pyr[pyr.len() - 1].img, w, h);
        cur = blur3(&down, w >> 1, h >> 1);
        w >>= 1;
        h >>= 1;
        let (gx, gy) = grads(&cur, w, h);
        pyr.push(Level { img: cur, gx, gy, w, h });
    }
    pyr
}

/// Lucas–Kanade for one node, coarse → fine. Returns `(u, v, min_eigenvalue)` when the window
/// has enough texture and enough echo to be tracked.
pub fn track_node(
    pa: &Pyr,
    pb: &Pyr,
    nx: f32,
    ny: f32,
    gauss: bool,
    gw: &[f32; GW_LEN],
) -> Option<(f32, f32, f32)> {
    let mut gx = 0f32;
    let mut gy = 0f32;
    let mut found = None;
    for l in (0..LEVELS).rev() {
        let a = &pa[l];
        let b = &pb[l];
        let s = (1usize << l) as f32;
        let px = nx / s;
        let py = ny / s;
        let w = a.w as i32;
        let h = a.h as i32;
        let cx = px.round() as i32;
        let cy = py.round() as i32;
        let (mut sxx, mut sxy, mut syy, mut mean, mut n) = (0f32, 0f32, 0f32, 0f32, 0f32);
        for dy in -R..=R {
            let y = cy + dy;
            if y < 1 || y >= h - 1 {
                continue;
            }
            for dx in -R..=R {
                let x = cx + dx;
                if x < 1 || x >= w - 1 {
                    continue;
                }
                let i = (y * w + x) as usize;
                let ix = a.gx[i];
                let iy = a.gy[i];
                let ww = if gauss {
                    gw[(dy + R) as usize * KW + (dx + R) as usize]
                } else {
                    1.0
                };
                sxx += ww * ix * ix;
                sxy += ww * ix * iy;
                syy += ww * iy * iy;
                mean += ww * a.img[i];
                n += ww;
            }
        }
        if n > (R * R) as f32 * 0.5 {
            mean /= n;
            let tr = sxx + syy;
            let det = sxx * syy - sxy * sxy;
            let disc = (tr * tr - 4.0 * det).max(0.0);
            let lmin = (tr - disc.sqrt()) / 2.0 / n;
            if mean >= MIN_MEAN && lmin >= MIN_EIG && det > 1e-9 {
                for _ in 0..ITER {
                    let mut bx = 0f32;
                    let mut by = 0f32;
                    for dy in -R..=R {
                        let y = cy + dy;
                        if y < 1 || y >= h - 1 {
                            continue;
                        }
                        for dx in -R..=R {
                            let x = cx + dx;
                            if x < 1 || x >= w - 1 {
                                continue;
                            }
                            let i = (y * w + x) as usize;
                            let ww = if gauss {
                                gw[(dy + R) as usize * KW + (dx + R) as usize]
                            } else {
                                1.0
                            };
                            let d = bil(&b.img, b.w, b.h, x as f32 + gx, y as f32 + gy) - a.img[i];
                            bx += ww * a.gx[i] * d;
                            by += ww * a.gy[i] * d;
                        }
                    }
                    let ddx = -(syy * bx - sxy * by) / det;
                    let ddy = -(-sxy * bx + sxx * by) / det;
                    gx += ddx;
                    gy += ddy;
                    if ddx.abs() + ddy.abs() < 0.02 {
                        break;
                    }
                }
                // implausible jumps at this scale are discarded; levels 0 and 1 keep the result
                if gx.abs() > 3.0 * R as f32 || gy.abs() > 3.0 * R as f32 {
                } else if l <= 1 {
                    found = Some((gx * s, gy * s, lmin));
                }
            }
        }
        if l > 0 {
            gx *= 2.0;
            gy *= 2.0;
        }
    }
    found
}

/// Global displacement of the whole scene, by direct correlation of the wet masks.
///
/// Lucas–Kanade is a local, memoryless tracker: when echoes grow or die instead of moving it
/// reports a displacement that is really an intensity change. The correlation is blind to that
/// because it compares the masks, so it can be used to anchor the domain-wide drift.
pub fn global_shift(frames: &[&[u8]], s: usize) -> Option<(f32, f32, f32)> {
    let n = frames.len();
    if n < 2 {
        return None;
    }
    let a = frames[n - 2];
    let b = frames[n - 1];
    let ds = 4usize;
    let w = s >> 2;
    let mut ma = vec![0u8; w * w];
    let mut mb = vec![0u8; w * w];
    let mut nb = 0i32;
    for y in 0..w {
        for x in 0..w {
            let i = y * w + x;
            ma[i] = if a[(y * ds) * s + x * ds] >= E0 { 1 } else { 0 };
            mb[i] = if b[(y * ds) * s + x * ds] >= E0 { 1 } else { 0 };
            nb += mb[i] as i32;
        }
    }
    if nb < 30 {
        return None;
    }
    let m = 10i32;
    let wi = w as i32;
    let score = |dx: i32, dy: i32| -> f32 {
        let mut hit = 0i32;
        for y in m..wi - m {
            let row = (y * wi) as usize;
            for x in m..wi - m {
                let xi = (x + dx) as usize;
                let yi = (y + dy) as usize;
                if mb[row + x as usize] != 0 && ma[yi * w + xi] != 0 {
                    hit += 1;
                }
            }
        }
        hit as f32 / nb as f32 - 0.003 * ((dx.abs() + dy.abs()) as f32)
    };
    let mut bx = 0i32;
    let mut by = 0i32;
    let mut bs = -1f32;
    let mut dy = -8i32;
    while dy <= 8 {
        let mut dx = -8i32;
        while dx <= 8 {
            let sc = score(dx, dy);
            if sc > bs {
                bs = sc;
                bx = dx;
                by = dy;
            }
            dx += 2;
        }
        dy += 2;
    }
    for ddy in by - 2..=by + 2 {
        for ddx in bx - 2..=bx + 2 {
            let sc = score(ddx, ddy);
            if sc > bs {
                bs = sc;
                bx = ddx;
                by = ddy;
            }
        }
    }
    // B(x) = A(x + dx) → the pattern moved by (-dx, -dy) mosaic px; half of that in level-0 px
    Some((
        -bx as f32 * ds as f32 / 2.0,
        -by as f32 * ds as f32 / 2.0,
        bs,
    ))
}

/// Remove pixels that never change across the frame stack (ground clutter, static artefacts).
/// Returns the cleaned frames and how many pixels were marked static.
pub fn clean_frames(frames: &[&[u8]], s: usize) -> (Vec<Vec<u8>>, usize) {
    let n = frames.len();
    let p = s * s;
    let mut st = vec![0u8; p];
    let mut n_static = 0usize;
    for q in 0..p {
        let v = frames[0][q];
        if v == 0 {
            continue;
        }
        let mut same = true;
        for k in 1..n {
            if frames[k][q] != v {
                same = false;
                break;
            }
        }
        if same {
            st[q] = 1;
            n_static += 1;
        }
    }
    let clean = frames
        .iter()
        .map(|f| {
            let mut c = f.to_vec();
            for q in 0..p {
                if st[q] != 0 {
                    c[q] = 0;
                }
            }
            c
        })
        .collect();
    (clean, n_static)
}

/// The motion field on the node grid.
#[derive(Clone)]
pub struct Field {
    pub u: Vec<f32>,
    pub v: Vec<f32>,
    pub valid: Vec<u8>, // empty once the field has been filled/smoothed
    pub gw: usize,
    pub gh: usize,
    pub gmed: Option<(f32, f32)>,
    pub n_valid: usize,
    pub spread: f32,
}

/// Track every node on every consecutive pair of the first `count` frames, then take the
/// per-node median (and the domain-wide median of the node medians).
pub fn field(pyr: &[Pyr], count: usize, gauss: bool, gw_tbl: &[f32; GW_LEN]) -> Field {
    let w0 = pyr[0][0].w;
    let gw = w0 / NODE;
    let gh = gw;
    let nodes = gw * gh;
    let mut per: Vec<(Vec<f32>, Vec<f32>)> = (0..nodes).map(|_| (Vec::new(), Vec::new())).collect();
    for k in 0..count - 1 {
        for j in 0..gh {
            for i in 0..gw {
                let nx = (i as f32 + 0.5) * NODE as f32;
                let ny = (j as f32 + 0.5) * NODE as f32;
                if let Some((u, v, _q)) = track_node(&pyr[k], &pyr[k + 1], nx, ny, gauss, gw_tbl) {
                    let node = &mut per[j * gw + i];
                    node.0.push(u);
                    node.1.push(v);
                }
            }
        }
    }
    let mut u = vec![0f32; nodes];
    let mut v = vec![0f32; nodes];
    let mut valid = vec![0u8; nodes];
    let need = if count > 2 { 2 } else { 1 };
    let mut devs: Vec<f32> = Vec::new();
    let mut n_valid = 0usize;
    for q in 0..nodes {
        let d = &per[q];
        if d.0.len() >= need {
            u[q] = median(&d.0);
            v[q] = median(&d.1);
            valid[q] = 1;
            n_valid += 1;
            if d.0.len() >= 2 {
                let ds: Vec<f32> = (0..d.0.len())
                    .map(|i| ((d.0[i] - u[q]).powi(2) + (d.1[i] - v[q]).powi(2)).sqrt())
                    .collect();
                devs.push(median(&ds));
            }
        }
    }
    let mut gmed = None;
    if n_valid > 0 {
        let mut vu = Vec::with_capacity(n_valid);
        let mut vv = Vec::with_capacity(n_valid);
        for q in 0..nodes {
            if valid[q] != 0 {
                vu.push(u[q]);
                vv.push(v[q]);
            }
        }
        gmed = Some((median(&vu), median(&vv)));
    }
    Field { u, v, valid, gw, gh, gmed, n_valid, spread: median(&devs) }
}

/// Nodes without a measurement take the weighted neighbourhood mean (plus a weak pull to the
/// domain-wide median).
pub fn fill_field(f: &Field) -> Field {
    if f.gmed.is_none() || f.valid.is_empty() {
        return f.clone(); // already filled on a previous pass
    }
    let (gw, gh) = (f.gw, f.gh);
    let gmed = f.gmed.unwrap();
    let mut fu = f.u.clone();
    let mut fv = f.v.clone();
    for j in 0..gh {
        for i in 0..gw {
            let q = j * gw + i;
            if f.valid[q] != 0 {
                continue;
            }
            let mut su = gmed.0 * 0.15;
            let mut sv = gmed.1 * 0.15;
            let mut sw = 0.15f32;
            for dj in -FILL_R..=FILL_R {
                let jj = j as i32 + dj;
                if jj < 0 || jj >= gh as i32 {
                    continue;
                }
                for di in -FILL_R..=FILL_R {
                    let ii = i as i32 + di;
                    if ii < 0 || ii >= gw as i32 {
                        continue;
                    }
                    let qq = jj as usize * gw + ii as usize;
                    if f.valid[qq] == 0 {
                        continue;
                    }
                    let w = 1.0 / ((di * di + dj * dj) as f32 + 1.0);
                    su += f.u[qq] * w;
                    sv += f.v[qq] * w;
                    sw += w;
                }
            }
            fu[q] = su / sw;
            fv[q] = sv / sw;
        }
    }
    Field { u: fu, v: fv, valid: Vec::new(), gw, gh, gmed: f.gmed, n_valid: f.n_valid, spread: f.spread }
}

/// One 3×3 pass over the filled field, then a pull towards the domain-wide drift: a node that
/// disagrees with its neighbours by more than the field itself is noise, and advecting with it
/// is what warps cells.
pub fn smooth_once(f: &Field, mix: f32) -> Field {
    let filled = fill_field(f);
    let Some(gmed) = filled.gmed else {
        return Field {
            u: filled.u,
            v: filled.v,
            valid: Vec::new(),
            gw: f.gw,
            gh: f.gh,
            gmed: None,
            n_valid: f.n_valid,
            spread: f.spread,
        };
    };
    let (gw, gh) = (f.gw, f.gh);
    let mut ou = vec![0f32; gw * gh];
    let mut ov = vec![0f32; gw * gh];
    for j in 0..gh {
        for i in 0..gw {
            let mut su = 0f32;
            let mut sv = 0f32;
            let mut sw = 0f32;
            for dj in -1i32..=1 {
                let jj = j as i32 + dj;
                if jj < 0 || jj >= gh as i32 {
                    continue;
                }
                for di in -1i32..=1 {
                    let ii = i as i32 + di;
                    if ii < 0 || ii >= gw as i32 {
                        continue;
                    }
                    let w = if di != 0 || dj != 0 { 1.0 } else { 2.0 };
                    let qq = jj as usize * gw + ii as usize;
                    su += filled.u[qq] * w;
                    sv += filled.v[qq] * w;
                    sw += w;
                }
            }
            ou[j * gw + i] = (su / sw) * (1.0 - mix) + gmed.0 * mix;
            ov[j * gw + i] = (sv / sw) * (1.0 - mix) + gmed.1 * mix;
        }
    }
    Field { u: ou, v: ov, valid: Vec::new(), gw, gh, gmed: Some(gmed), n_valid: f.n_valid, spread: f.spread }
}

/// Run `passes` smoothing passes over the motion field.
pub fn smooth_field(f: &Field, mix: f32, passes: usize) -> Field {
    let mut cur = f.clone();
    for _ in 0..passes {
        cur = smooth_once(&cur, mix);
    }
    cur
}

/// Bilinear lookup of a node-grid array at level-0 pixel (x, y).
pub fn node_at(arr: &[f32], gw: usize, gh: usize, x: f32, y: f32) -> f32 {
    let lx = x * 0.5 / NODE as f32 - 0.5;
    let ly = y * 0.5 / NODE as f32 - 0.5;
    let mut i0 = lx.floor() as i32;
    let mut j0 = ly.floor() as i32;
    let mut tx = lx - i0 as f32;
    let mut ty = ly - j0 as f32;
    if i0 < 0 {
        i0 = 0;
        tx = 0.0;
    } else if i0 > gw as i32 - 1 {
        i0 = gw as i32 - 1;
        tx = 0.0;
    }
    if j0 < 0 {
        j0 = 0;
        ty = 0.0;
    } else if j0 > gh as i32 - 1 {
        j0 = gh as i32 - 1;
        ty = 0.0;
    }
    let i0 = i0 as usize;
    let j0 = j0 as usize;
    let i1 = (i0 + 1).min(gw - 1);
    let j1 = (j0 + 1).min(gh - 1);
    let a = arr[j0 * gw + i0];
    let b = arr[j0 * gw + i1];
    let c = arr[j1 * gw + i0];
    let d = arr[j1 * gw + i1];
    (a * (1.0 - tx) + b * tx) * (1.0 - ty) + (c * (1.0 - tx) + d * tx) * ty
}
