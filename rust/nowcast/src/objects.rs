//! Layer 2 — echo objects (the "colour blob" layer) and intensity trends.
//!
//! The echoes are re-segmented on every frame (opening + connected components) and each echo
//! gets its own life cycle: coverage and mean-intensity trends measured over the newest frames
//! inside a window that is moved back along the optical flow. That trend is what makes cells
//! shrink and fade instead of sliding across the map forever.

use crate::image::{clamp_f, clamp_i, median, med_slope, sample};
use crate::motion::{node_at, Field, E0, NODE, S0};
use crate::Opt;

/// One connected echo object.
#[derive(Clone)]
pub struct Obj {
    pub id: i32,
    pub area: i32,
    pub cx: f32,
    pub cy: f32,
    pub x0: i32,
    pub y0: i32,
    pub x1: i32,
    pub y1: i32,
}

/// Result of segmenting one frame.
pub struct Seg {
    pub dens: Vec<f32>,
    pub id: Vec<i32>,
    pub list: Vec<Obj>,
    pub w: usize,
    pub h: usize,
}

/// Per-pixel trend fields from the object layer.
pub struct ObjLayer {
    pub gm: Vec<f32>, // intensity trend (dBZ per frame)
    pub gf: Vec<f32>, // coverage trend (log area per frame)
    pub ed: Vec<f32>, // 1 - echo density: 1 at the echo edge, 0 in the core
    pub n: usize,     // how many objects were used
    pub area: f32,    // total area of those objects (L0 pixels)
    pub g_m: f32,     // median object intensity trend
    pub g_f: f32,     // median object coverage trend
}

/// Erosion then dilation: removes the speckle that LK would otherwise track, keeps the cell core.
pub fn open_mask(img: &[f32], w: usize, h: usize, thr: f32) -> Vec<u8> {
    let n = w * h;
    let mut wet = vec![0u8; n];
    let mut er = vec![0u8; n];
    let mut di = vec![0u8; n];
    for i in 0..n {
        if img[i] * 10.0 >= thr {
            wet[i] = 1;
        }
    }
    if w < 3 || h < 3 {
        return di;
    }
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let i = y * w + x;
            if wet[i] != 0 && wet[i - 1] != 0 && wet[i + 1] != 0 && wet[i - w] != 0 && wet[i + w] != 0 {
                er[i] = 1;
            }
        }
    }
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let i = y * w + x;
            if er[i] != 0 || er[i - 1] != 0 || er[i + 1] != 0 || er[i - w] != 0 || er[i + w] != 0 {
                di[i] = 1;
            }
        }
    }
    di
}

/// 3×3 box mean of a 0/1 mask, edge-clamped.
pub fn box3(src: &[u8], w: usize, h: usize) -> Vec<f32> {
    let mut t = vec![0f32; w * h];
    let mut o = vec![0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let a = src[y * w + x.saturating_sub(1)] as f32;
            let b = src[y * w + x] as f32;
            let c = src[y * w + (x + 1).min(w - 1)] as f32;
            t[y * w + x] = (a + b + c) / 3.0;
        }
    }
    for y in 0..h {
        for x in 0..w {
            let a = t[y.saturating_sub(1) * w + x];
            let b = t[y * w + x];
            let c = t[(y + 1).min(h - 1) * w + x];
            o[y * w + x] = (a + b + c) / 3.0;
        }
    }
    o
}

/// 4-connected component labelling with an explicit stack (no recursion).
pub fn label(mask: &[u8], w: usize, h: usize) -> (Vec<i32>, Vec<Obj>) {
    let mut id = vec![0i32; w * h];
    let mut list = Vec::new();
    let mut stack: Vec<i32> = Vec::with_capacity(w * h);
    let mut next = 0i32;
    for p in 0..mask.len() {
        if mask[p] == 0 || id[p] != 0 {
            continue;
        }
        next += 1;
        let nid = next;
        stack.clear();
        stack.push(p as i32);
        id[p] = nid;
        let (mut area, mut sx, mut sy) = (0i64, 0i64, 0i64);
        let (mut x0, mut y0, mut x1, mut y1) = (w as i32, h as i32, -1i32, -1i32);
        while let Some(q) = stack.pop() {
            let q = q as usize;
            let qx = (q % w) as i32;
            let qy = (q / w) as i32;
            area += 1;
            sx += qx as i64;
            sy += qy as i64;
            if qx < x0 {
                x0 = qx;
            }
            if qx > x1 {
                x1 = qx;
            }
            if qy < y0 {
                y0 = qy;
            }
            if qy > y1 {
                y1 = qy;
            }
            if qx > 0 {
                let r = q - 1;
                if mask[r] != 0 && id[r] == 0 {
                    id[r] = nid;
                    stack.push(r as i32);
                }
            }
            if qx < w as i32 - 1 {
                let r = q + 1;
                if mask[r] != 0 && id[r] == 0 {
                    id[r] = nid;
                    stack.push(r as i32);
                }
            }
            if qy > 0 {
                let r = q - w;
                if mask[r] != 0 && id[r] == 0 {
                    id[r] = nid;
                    stack.push(r as i32);
                }
            }
            if qy < h as i32 - 1 {
                let r = q + w;
                if mask[r] != 0 && id[r] == 0 {
                    id[r] = nid;
                    stack.push(r as i32);
                }
            }
        }
        list.push(Obj {
            id: nid,
            area: area as i32,
            cx: sx as f32 / area as f32,
            cy: sy as f32 / area as f32,
            x0,
            y0,
            x1,
            y1,
        });
    }
    (id, list)
}

/// Segment the newest frame of the pyramid into echo objects.
pub fn segment(pyr: &[crate::motion::Pyr], n: usize, s: usize) -> Seg {
    let w = s >> 1;
    let h = s >> 1;
    let mask = open_mask(&pyr[n - 1][0].img, w, h, S0);
    let dens = box3(&mask, w, h);
    let (id, list) = label(&mask, w, h);
    Seg { dens, id, list, w, h }
}

/// Domain-wide trend, used where no echo object covers the pixel. Coverage is fitted in log
/// space: a rain area decays multiplicatively (half of it in the first twenty minutes, half of
/// the rest in the next), so a linear fit on the area keeps predicting losses that already happened.
pub fn global_trend(clean: &[&[u8]], s: usize, opt: &Opt) -> (f32, f32) {
    let n = clean.len();
    let k = n.min(opt.trend_k.max(1));
    let mut xs = Vec::with_capacity(k);
    let mut lf = Vec::with_capacity(k);
    let mut ms = Vec::with_capacity(k);
    let total = (s * s) as f64;
    for frame in n - k..n {
        let f = clean[frame];
        let mut w = 0u32;
        let mut sum = 0f64;
        for &v in f {
            if v >= E0 {
                w += 1;
                sum += v as f64 - 11.0;
            }
        }
        xs.push(frame as f32);
        lf.push(((w as f64 / total).max(1e-4)).ln() as f32);
        ms.push(if w > 0 { (sum / w as f64) as f32 } else { 0.0 });
    }
    let g_f = clamp_f(med_slope(&xs, &lf), -0.12, 0.12) * opt.shrink;
    let g_m = clamp_f(med_slope(&xs, &ms), -1.5, 1.5) * opt.shrink;
    (g_m, g_f)
}

/// Per-object mean velocity: the blob layer corrects the LK track, exactly as the colour mask
/// in the hand-tracking paper corrects the point LK drifted on.
pub fn seg_velocity(f: &Field, sl: &Field, seg: &Seg, wgt: f32) -> Field {
    let mut ou = sl.u.clone();
    let mut ov = sl.v.clone();
    let ncx = sl.gw as i32;
    let ncy = sl.gh as i32;
    for o in &seg.list {
        if o.area < 10 {
            continue; // DEF.minArea: smaller blobs are speckle, not cells
        }
        let i0 = clamp_i(((o.x0 - 2) as f32 / NODE as f32).floor() as i32, 0, ncx - 1);
        let i1 = clamp_i(((o.x1 + 2) as f32 / NODE as f32).ceil() as i32, 0, ncx - 1);
        let j0 = clamp_i(((o.y0 - 2) as f32 / NODE as f32).floor() as i32, 0, ncy - 1);
        let j1 = clamp_i(((o.y1 + 2) as f32 / NODE as f32).ceil() as i32, 0, ncy - 1);
        let (mut su, mut sv, mut sw) = (0f32, 0f32, 0f32);
        for j in j0..=j1 {
            for i in i0..=i1 {
                let q = (j * ncx + i) as usize;
                if f.valid[q] == 0 {
                    continue;
                }
                let d = (((i as f32 + 0.5) * NODE as f32 - o.cx).powi(2)
                    + ((j as f32 + 0.5) * NODE as f32 - o.cy).powi(2))
                .sqrt();
                let w = 1.0 / (1.0 + d * d / 400.0);
                su += f.u[q] * w;
                sv += f.v[q] * w;
                sw += w;
            }
        }
        if sw < 0.5 {
            continue;
        }
        let uu = su / sw;
        let vv = sv / sw;
        for j in j0..=j1 {
            for i in i0..=i1 {
                let q = (j * ncx + i) as usize;
                ou[q] = ou[q] * (1.0 - wgt) + uu * wgt;
                ov[q] = ov[q] * (1.0 - wgt) + vv * wgt;
            }
        }
    }
    Field { u: ou, v: ov, valid: Vec::new(), gw: sl.gw, gh: sl.gh, gmed: sl.gmed, n_valid: sl.n_valid, spread: sl.spread }
}

/// Build the per-pixel trend fields. The default is the domain-wide trend; an echo object
/// overrides it with its own. Only the newest frames are used and the fit is robust: a cell
/// that died in the first two frames must not make the extrapolation keep killing rain that
/// is still there.
pub fn object_layer(clean: &[&[u8]], s: usize, sl: &Field, seg: &Seg, opt: &Opt) -> ObjLayer {
    let n = clean.len();
    let w = seg.w;
    let h = seg.h;
    let k = n.min(opt.trend_k.max(1));
    let p = s * s;
    let sh = opt.shrink;
    let mut gm = vec![0f32; p];
    let mut gf = vec![0f32; p];
    let mut ed = vec![0f32; p];
    let (gt_m, gt_f) = global_trend(clean, s, opt);
    gm.fill(gt_m);
    gf.fill(gt_f);
    for y in 0..s {
        for x in 0..s {
            ed[y * s + x] = 1.0 - seg.dens[(y >> 1) * w + (x >> 1)];
        }
    }
    if opt.trend != 0 {
        // 'global' and 'node' stop here: the domain trend already fills every pixel
        return ObjLayer { gm, gf, ed, n: 0, area: 0.0, g_m: gt_m, g_f: gt_f };
    }
    let mut used = 0usize;
    let mut gms: Vec<f32> = Vec::new();
    let mut gfs: Vec<f32> = Vec::new();
    let mut area = 0f32;
    for o in &seg.list {
        if (o.area as f32) < opt.min_area {
            continue;
        }
        used += 1;
        area += o.area as f32;
        let pad = 4i32;
        let wx0 = (o.x0 - pad).max(0);
        let wy0 = (o.y0 - pad).max(0);
        let wx1 = (o.x1 + pad).min(w as i32 - 1);
        let wy1 = (o.y1 + pad).min(h as i32 - 1);
        let ux = node_at(&sl.u, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
        let uy = node_at(&sl.v, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
        let mut xs = Vec::new();
        let mut lf = Vec::new();
        let mut ms = Vec::new();
        for frame in n - k..n {
            let back = (n - 1 - frame) as f32;
            let sx = (ux * back).round() as i32;
            let sy = (uy * back).round() as i32;
            let ax = wx0 - sx;
            let ay = wy0 - sy;
            let bx = wx1 - sx;
            let by = wy1 - sy;
            if ax < 0 || ay < 0 || bx >= w as i32 || by >= h as i32 {
                continue; // the window left the mosaic
            }
            let (mut wet, mut tot) = (0i32, 0i32);
            let mut sum = 0f64;
            for y in ay..=by {
                for x in ax..=bx {
                    let v = clean[frame][(2 * y as usize) * s + 2 * x as usize];
                    tot += 1;
                    if v >= E0 {
                        wet += 1;
                        sum += v as f64 - 11.0;
                    }
                }
            }
            xs.push(frame as f32);
            lf.push(((wet as f64 / tot as f64).max(1e-4)).ln() as f32);
            ms.push(if wet > 0 { (sum / wet as f64) as f32 } else { 0.0 });
        }
        let g_f = clamp_f(med_slope(&xs, &lf), -0.12, 0.12) * sh;
        let g_m = clamp_f(med_slope(&xs, &ms), -1.5, 1.5) * sh;
        let (g_f, g_m) = (if g_f.is_finite() { g_f } else { 0.0 }, if g_m.is_finite() { g_m } else { 0.0 });
        gfs.push(g_f);
        gms.push(g_m);
        for y in o.y0..=o.y1 {
            for x in o.x0..=o.x1 {
                if seg.id[(y * w as i32 + x) as usize] != o.id {
                    continue;
                }
                let e = 1.0 - seg.dens[(y * w as i32 + x) as usize];
                for yy in 2 * y..=2 * y + 1 {
                    for xx in 2 * x..=2 * x + 1 {
                        let i = yy as usize * s + xx as usize;
                        gm[i] = g_m;
                        gf[i] = g_f;
                        ed[i] = e;
                    }
                }
            }
        }
    }
    ObjLayer {
        gm,
        gf,
        ed,
        n: used,
        area,
        g_m: if gms.is_empty() { gt_m } else { median(&gms) },
        g_f: if gfs.is_empty() { gt_f } else { median(&gfs) },
    }
}

/// Pixel-wise intensity trend (growth/decay where no object covers the pixel): how much
/// brighter the echo is at the back-traced position one frame ago, sampled over a small stencil.
pub fn trend_field(clean: &[&[u8]], count: usize, f: &Field) -> Vec<f32> {
    let a = clean[count - 2];
    let b = clean[count - 1];
    let s = (clean[0].len() as f64).sqrt() as usize;
    let gw = f.gw;
    let gh = f.gh;
    let mut out = vec![0f32; gw * gh];
    let node = NODE as f32;
    for j in 0..gh {
        for i in 0..gw {
            let q = j * gw + i;
            let nx = (i as f32 + 0.5) * node;
            let ny = (j as f32 + 0.5) * node;
            let bx = (nx - f.u[q]) * 2.0;
            let by = (ny - f.v[q]) * 2.0;
            let (mut sb, mut sa, mut nb) = (0f32, 0f32, 0f32);
            for dy in -2i32..=2 {
                for dx in -2i32..=2 {
                    let ox = dx as f32 * node * 0.45;
                    let oy = dy as f32 * node * 0.45;
                    sb += sample(b, s, nx * 2.0 + ox, ny * 2.0 + oy);
                    sa += sample(a, s, bx + ox, by + oy);
                    nb += 1.0;
                }
            }
            sb /= nb;
            sa /= nb;
            if sb < 8.0 + 11.0 {
                continue; // no echo here → nothing to grow or decay
            }
            out[q] = clamp_f((sb - sa) * 0.7, -2.5, 2.5);
        }
    }
    let mut sm = vec![0f32; gw * gh];
    for j in 0..gh {
        for i in 0..gw {
            let (mut sum, mut wsum) = (0f32, 0f32);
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
                    let ww = if di != 0 || dj != 0 { 1.0 } else { 2.0 };
                    sum += out[jj as usize * gw + ii as usize] * ww;
                    wsum += ww;
                }
            }
            sm[j * gw + i] = sum / wsum;
        }
    }
    sm
}
