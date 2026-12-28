//! Skylab · radar nowcast engine — Rust → WebAssembly.
//!
//! This crate is a 1:1 port of `js/nowcast_worker.js` (the JS worker stays in the repo as a
//! fallback for browsers without WebAssembly). It has no dependencies and no `wasm-bindgen`:
//! the ABI is plain `extern "C"` functions over linear memory, which keeps the binary small
//! and makes it easy to see what actually crosses the JS ↔ WASM boundary:
//!
//!   · JS calls `skylab_alloc(size)` for each buffer, writes the inputs straight into WASM
//!     memory, calls `skylab_nowcast(...)` once with the buffer addresses, reads the outputs
//!     back and frees the buffers with `skylab_free(ptr, size)`.
//!   · The only import from JS is `env.now()` (milliseconds, used for the timing stats).
//!
//! Pipeline (same order and same constants as the JS engine):
//!   1. `clean_frames`  — drop pixels that never change (static clutter)
//!   2. `analyze`       — pyramid + Lucas–Kanade motion field, echo objects, trends
//!   3. verification    — hindcast the last frame at 1 and 2 steps to pick the damping
//!   4. `advect`        — one forecast frame per lead time up to `horizon`
//!   5. `track`         — optional storm-cell tracking + ETA alerts (ABI 2, `opts[19]` = track)
//!
//! Plus `skylab_decode_frames` (ABI 3): RainViewer RGBA frames → encoded dBZ bytes, so the
//! worker can decode radar tiles straight into linear memory and hand the pointer to
//! `skylab_nowcast` without any per-pixel work on the JS main thread, and
//! `skylab_paint_frames` (ABI 4): encoded dBZ frames → RGBA with the radar palette + soft mosaic
//! edges, moving forecast-frame painting off the main thread too.
//!
//! `skylab_abi()` returns the ABI version (4); the JS loader refuses any other value.

mod advect;
mod decode;
mod image;
mod motion;
mod objects;
mod paint;
mod track;
mod verify;

use std::alloc::{alloc, dealloc, Layout};
use std::collections::HashMap;

use advect::{advect, plan, SmoothCache};
use image::median;
use motion::*;
use objects::*;
use verify::*;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    /// Wall-clock milliseconds, imported from the JS host (`performance.now()`).
    fn now() -> f64;
}

#[cfg(target_arch = "wasm32")]
fn now_ms() -> f64 {
    unsafe { now() }
}

#[cfg(not(target_arch = "wasm32"))]
fn now_ms() -> f64 {
    0.0
}

/// Upper bounds for untrusted FFI inputs. Every exported function validates its
/// dimensions and uses checked arithmetic before constructing slices, so a forged
/// or corrupted call can never wrap a length and cause an out-of-bounds access.
const MAX_ALLOC: usize = 64 * 1024 * 1024; // 64 MiB
const MAX_S: usize = 1024;
const MAX_N: usize = 64;

fn checked_layout(size: usize) -> Option<Layout> {
    let size = if size == 0 { 1 } else { size }; // preserve 1-byte allocation for size 0
    if size > MAX_ALLOC {
        return None;
    }
    Layout::from_size_align(size, 8).ok()
}

/// Engine options (the `DEF` object of the JS worker, overridden per request).
#[derive(Clone, Copy)]
pub struct Opt {
    /// 0 = 'object' (each echo its own life cycle), 1 = 'global' (domain), 2 = 'node' (pixel-wise)
    pub trend: u8,
    pub obj_vel: bool,   // each object pulls its own nodes towards its mean velocity
    pub obj_vel_w: f32,  // how hard
    pub mix: f32,        // pull of the smoothed field towards the domain-wide drift, per pass
    pub sm: usize,       // smoothing passes over the motion field
    pub gauss: bool,     // Gaussian LK window (Bouguet)
    pub anchor: bool,    // correlate the wet masks to correct a hallucinated domain drift
    pub cascade: f32,    // frames; decorrelation time of the small scales (0 = off)
    pub cascade_wet: bool, // keep the echo edge (normalized blur) instead of shaving it
    pub edge_r: usize,   // blur radius when the cascade is not wet-only
    pub area_gain: f32,  // dBZ per unit of coverage trend, applied at the echo edge
    pub gm_w: f32,       // weight of the intensity trend of the echo
    pub trend_w: f32,    // weight of the pixel-wise trend where no object covers
    pub trend_k: usize,  // how many of the newest frames feed the trend
    pub shrink: f32,     // how much of the measured trend is extrapolated
    pub min_area: f32,   // L0 pixels; smaller blobs are speckle, not cells
    pub horizon: usize,  // forecast steps (1..=12)
    pub verify: bool,    // run the hindcast verification
    pub debug: bool,     // copy the verification prediction to the output buffer
    // ---- Plan 4: storm-cell tracking + ETA alerts (opts[19..32]) ----
    pub track: bool,
    pub place_lat: f32,
    pub place_lon: f32,
    pub radius_km: f32,
    pub min_dbz: f32,
    pub max_eta_min: f32,
    pub dt_min: f32,
    pub geo_z: u32,
    pub geo_cx: f32,
    pub geo_cy: f32,
    pub geo_grid: f32,
}

impl Default for Opt {
    fn default() -> Self {
        Opt {
            trend: 0,
            obj_vel: true,
            obj_vel_w: 0.5,
            mix: 0.3,
            sm: 3,
            gauss: true,
            anchor: false,
            cascade: 4.0,
            cascade_wet: true,
            edge_r: 2,
            area_gain: 12.0,
            gm_w: 0.15,
            trend_w: 0.6,
            trend_k: 4,
            shrink: 0.7,
            min_area: 10.0,
            horizon: 6,
            verify: false,
            debug: false,
            track: false,
            place_lat: 0.0,
            place_lon: 0.0,
            radius_km: 15.0,
            min_dbz: 35.0,
            max_eta_min: 60.0,
            dt_min: 10.0,
            geo_z: 7,
            geo_cx: 0.0,
            geo_cy: 0.0,
            geo_grid: 3.0,
        }
    }
}

/// Read the option block written by the JS glue (32 × f32).
fn parse_opts(o: &[f32]) -> Opt {
    let mut d = Opt::default();
    d.trend = match o[0] as i32 {
        1 => 1,
        2 => 2,
        _ => 0,
    };
    d.obj_vel = o[1] != 0.0;
    d.obj_vel_w = o[2];
    d.mix = o[3];
    d.sm = o[4].max(0.0) as usize;
    d.gauss = o[5] != 0.0;
    d.anchor = o[6] != 0.0;
    d.cascade = o[7];
    d.cascade_wet = o[8] != 0.0;
    d.edge_r = o[9].max(1.0) as usize;
    d.area_gain = o[10];
    d.gm_w = o[11];
    d.trend_w = o[12];
    d.trend_k = o[13].max(1.0) as usize;
    d.shrink = o[14];
    d.min_area = o[15];
    d.horizon = (o[16] as i32).clamp(1, 12) as usize;
    d.verify = o[17] != 0.0;
    d.debug = o[18] != 0.0;
    d.track = o[19] != 0.0;
    d.place_lat = o[20];
    d.place_lon = o[21];
    d.radius_km = if o[22] > 0.0 { o[22] } else { 15.0 };
    d.min_dbz = if o[23] > 0.0 { o[23] } else { 35.0 };
    d.max_eta_min = if o[24] > 0.0 { o[24] } else { 60.0 };
    d.dt_min = if o[25] > 0.0 { o[25] } else { 10.0 };
    d.geo_z = (o[26] as i32).clamp(1, 12) as u32;
    d.geo_cx = o[27];
    d.geo_cy = o[28];
    d.geo_grid = if o[29] > 0.0 { o[29] } else { 3.0 };
    d
}

/// Everything `analyze` produces for one frame stack.
struct Analysis {
    f: Field,           // raw motion field (u, v, valid, gmed, spread)
    sl: Field,          // filled + smoothed (+ object-corrected) motion field
    trend: Vec<f32>,    // pixel-wise intensity trend on the node grid
    obj: Option<ObjLayer>, // per-pixel object trends ('node' mode leaves this as None)
}

/// Full analysis of `clean`: motion field, echo objects and trends.
fn analyze(clean: &[&[u8]], s: usize, opt: &Opt, gw_tbl: &[f32; GW_LEN]) -> Analysis {
    let n = clean.len();
    let pyr: Vec<Pyr> = clean.iter().map(|f| pyramid(f, s)).collect();
    let mut f = field(&pyr, n, opt.gauss, gw_tbl);
    // anchor the domain-wide drift to the correlation measurement, keeping the local structure
    if opt.anchor {
        if let Some((gu, gv)) = f.gmed {
            if let Some((su, sv, _score)) = global_shift(clean, s) {
                let du = su - gu;
                let dv = sv - gv;
                if (du * du + dv * dv).sqrt() > 1.5 {
                    for q in 0..f.u.len() {
                        f.u[q] += du;
                        f.v[q] += dv;
                    }
                    f.gmed = Some((su, sv));
                }
            }
        }
    }
    let mut sl = if f.n_valid > 0 {
        smooth_field(&f, opt.mix, opt.sm)
    } else {
        f.clone()
    };
    let mut obj = None;
    if opt.trend != 2 && f.n_valid > 0 {
        let seg = segment(&pyr, n, s);
        if opt.obj_vel {
            sl = seg_velocity(&f, &sl, &seg, opt.obj_vel_w);
        }
        obj = Some(object_layer(clean, s, &sl, &seg, opt));
    }
    let trend = if f.n_valid > 0 {
        trend_field(clean, n, &sl)
    } else {
        vec![0f32; sl.gw * sl.gh]
    };
    Analysis { f, sl, trend, obj }
}

/// Verification result ready to be written out.
struct VerifyOut {
    cmp: Compare,
    score: f32,
    damp: f32,
    pred: Option<Vec<u8>>, // only kept when `debug` is on
}

fn write_scores(dst: &mut [f32], base: usize, sc: &Scores) {
    dst[base] = sc.csi.unwrap_or(f32::NAN);
    dst[base + 1] = sc.pod.unwrap_or(f32::NAN);
    dst[base + 2] = sc.far.unwrap_or(f32::NAN);
    dst[base + 3] = sc.bias.unwrap_or(f32::NAN);
    dst[base + 4] = sc.mae.unwrap_or(f32::NAN);
    dst[base + 5] = sc.hits;
    dst[base + 6] = sc.miss;
    dst[base + 7] = sc.fa;
}

// ───────────────────────────── ABI exports ─────────────────────────────

/// ABI version. Bump whenever the buffer layout below changes.
#[no_mangle]
pub extern "C" fn skylab_abi() -> u32 {
    4
}

/// Allocate `size` bytes (8-byte aligned) in linear memory. Returns 0 on failure.
#[no_mangle]
pub extern "C" fn skylab_alloc(size: u32) -> u32 {
    match checked_layout(size as usize) {
        Some(layout) => unsafe { alloc(layout) as u32 },
        None => 0,
    }
}

/// Free a buffer previously returned by `skylab_alloc` (same size!).
#[no_mangle]
pub extern "C" fn skylab_free(ptr: u32, size: u32) {
    if ptr == 0 {
        return;
    }
    if let Some(layout) = checked_layout(size as usize) {
        unsafe { dealloc(ptr as *mut u8, layout) };
    }
}

/// Decode RGBA radar frames (RainViewer Universal Blue) into encoded dBZ bytes.
///
/// Inputs in linear memory:
///   · `rgba_ptr`:  `n × S × S × 4` bytes RGBA (oldest → newest, contiguous)
/// Outputs:
///   · `out_ptr`:   `n × S × S` bytes — 0 = no echo, byte = dBZ + 11 (1…76)
///   · `stats_ptr`: `n × 4` f32 — `[wet, unknown, weak, maxDbz]` per frame (may be 0)
///
/// Returns 0 on success, 1 when the inputs are too small, 2 when a buffer is missing.
#[no_mangle]
pub extern "C" fn skylab_decode_frames(
    rgba_ptr: u32,
    s_in: u32,
    n_in: u32,
    out_ptr: u32,
    stats_ptr: u32,
) -> u32 {
    let s = s_in as usize;
    let n = n_in as usize;
    if s < 16 || s > MAX_S || n == 0 || n > MAX_N {
        return 1;
    }
    if rgba_ptr == 0 || out_ptr == 0 {
        return 2;
    }
    let Some(p) = s.checked_mul(s) else { return 1 };
    let Some(px) = p.checked_mul(n) else { return 1 };
    let Some(rgba_len) = px.checked_mul(4) else { return 1 };
    if rgba_len > MAX_ALLOC || px > MAX_ALLOC {
        return 1;
    }
    let rgba = unsafe { std::slice::from_raw_parts(rgba_ptr as *const u8, rgba_len) };
    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr as *mut u8, px) };
    let stats = if stats_ptr != 0 {
        let Some(stats_len) = n.checked_mul(4) else { return 1 };
        Some(unsafe { std::slice::from_raw_parts_mut(stats_ptr as *mut f32, stats_len) })
    } else {
        None
    };
    decode::decode_frames(rgba, s, n, out, stats);
    0
}

/// Paint encoded dBZ frames to RGBA with the radar palette and soft mosaic edges (ABI 4).
///
/// Inputs in linear memory:
///   · `dbz_ptr`: `n × S × S` bytes — encoded frames (0 = no echo, byte = dBZ + 11)
/// Output:
///   · `out_ptr`: `n × S × S × 4` bytes RGBA — fully written (no echo → transparent black)
///
/// Returns 0 on success, 1 when the inputs are too small, 2 when a buffer is missing.
#[no_mangle]
pub extern "C" fn skylab_paint_frames(dbz_ptr: u32, s_in: u32, n_in: u32, out_ptr: u32) -> u32 {
    let s = s_in as usize;
    let n = n_in as usize;
    if s < 16 || s > MAX_S || n == 0 || n > MAX_N {
        return 1;
    }
    if dbz_ptr == 0 || out_ptr == 0 {
        return 2;
    }
    let Some(p) = s.checked_mul(s) else { return 1 };
    let Some(px) = p.checked_mul(n) else { return 1 };
    let Some(out_len) = px.checked_mul(4) else { return 1 };
    if px > MAX_ALLOC || out_len > MAX_ALLOC {
        return 1;
    }
    let dbz = unsafe { std::slice::from_raw_parts(dbz_ptr as *const u8, px) };
    let out = unsafe { std::slice::from_raw_parts_mut(out_ptr as *mut u8, out_len) };
    paint::paint_frames(dbz, s, n, out);
    0
}

/// Run the whole nowcast.
///
/// Inputs in linear memory:
///   · `frames_ptr`: `n × S × S` bytes (encoded frames, oldest → newest, contiguous)
///   · `opts_ptr`:   32 × f32 (see `parse_opts`)
///
/// Outputs (all written by this function):
///   · `stats_ptr`:   24 × f32 — [gw, gh, node, nValid, hasGmed, gmedU, gmedV, spread, nStatic,
///                    damp, nObj, objArea(L0 px), objGM, objGF, growth, growthN, model,
///                    msField, msAdvect, ms, horizon, hasVerify, reserved, reserved]
///   · `u_ptr`, `v_ptr`: gw×gh f32 each — motion field on the node grid
///   · `valid_ptr`:   gw×gh bytes — which nodes had a real measurement
///   · `fc_ptr`:      horizon × S × S bytes — forecast frames, one per lead step
///   · `vstats_ptr`:  48 × f32 — [t15, t30, p15, p30] × 8 scores
///                    (csi, pod, far, bias, mae, hits, miss, fa; NaN = undefined),
///                    then at 32: skill15, 33: skill30, 34: damp, 35: score,
///                    36: model, 37: hasVerify, 38: hasPred
///   · `pred_ptr`:    S × S bytes — verification prediction (only when `debug`, may be 0)
///   · `tracks_ptr`:  513 × f32 — `[count, (id,cx,cy,vx,vy,area,peak,mean,trend,state,hits,misses,etaMin,missKm,bearing,dbzArr)×≤32]`
///   · `alerts_ptr`:  97 × f32 — `[count, (trackId,severity,etaMin,dbz,missKm,key)×≤16]`
///
/// Returns 0 on success, 1 when the inputs are too small, 2 when a buffer is missing.
#[no_mangle]
pub extern "C" fn skylab_nowcast(
    s_in: u32,
    n_in: u32,
    frames_ptr: u32,
    opts_ptr: u32,
    stats_ptr: u32,
    u_ptr: u32,
    v_ptr: u32,
    valid_ptr: u32,
    fc_ptr: u32,
    vstats_ptr: u32,
    pred_ptr: u32,
    tracks_ptr: u32,
    alerts_ptr: u32,
) -> u32 {
    let t0 = now_ms();
    let s = s_in as usize;
    let n = n_in as usize;
    if s < 64 || s > MAX_S || n < 3 || n > MAX_N {
        return 1;
    }
    if frames_ptr == 0 || opts_ptr == 0 || stats_ptr == 0 || u_ptr == 0 || v_ptr == 0
        || valid_ptr == 0 || fc_ptr == 0 || vstats_ptr == 0
    {
        return 2;
    }
    let Some(p) = s.checked_mul(s) else { return 1 };
    let Some(raw_len) = p.checked_mul(n) else { return 1 };
    if raw_len > MAX_ALLOC {
        return 1;
    }
    let opt = parse_opts(unsafe { std::slice::from_raw_parts(opts_ptr as *const f32, 32) });
    let horizon = opt.horizon;
    let Some(fc_len) = horizon.checked_mul(p) else { return 1 };
    if fc_len > MAX_ALLOC {
        return 1;
    }

    // ---- inputs ----
    let raw = unsafe { std::slice::from_raw_parts(frames_ptr as *const u8, n * p) };
    let frames: Vec<&[u8]> = (0..n).map(|k| &raw[k * p..(k + 1) * p]).collect();
    let (clean_owned, n_static) = clean_frames(&frames, s);
    let clean: Vec<&[u8]> = clean_owned.iter().map(|v| v.as_slice()).collect();

    let gw_tbl = gauss_table();
    let a = analyze(&clean, s, &opt, &gw_tbl);
    let f = &a.f;
    let sl = &a.sl;
    let t1 = now_ms();

    // ---- verification (hindcast the last frame from the ones before it) ----
    let mut verify: Option<VerifyOut> = None;
    let mut damp = 1f32;
    let mut gt = 0f32;
    let model = opt.trend;
    if opt.verify && n >= 4 {
        let sub = &clean[..n - 1];
        let v = analyze(sub, s, &opt, &gw_tbl);
        let truth = clean[n - 1];
        let base1 = sub[sub.len() - 1];
        let base2 = sub[sub.len() - 2];
        let pl = plan(s, &v.sl, &v.trend, v.obj.as_ref());
        let ks = [1.0f32, 0.65, 0.35, 0.0];
        let mut cache: SmoothCache = HashMap::new();
        struct Cand {
            k: f32,
            pred: Vec<u8>,
            csi: Option<f32>,
            score: f32,
        }
        let mut cands: Vec<Cand> = Vec::with_capacity(4);
        for &k in &ks {
            let p1 = advect(&pl, base1, 1, k, &opt, v.obj.as_ref(), &mut cache);
            let p2 = advect(&pl, base2, 2, k, &opt, v.obj.as_ref(), &mut cache);
            let a15 = scores(s, truth, &p1, 15.0);
            let b15 = scores(s, truth, &p2, 15.0);
            let a30 = scores(s, truth, &p1, 30.0);
            let b30 = scores(s, truth, &p2, 30.0);
            let mut sum = 0f32;
            let mut cnt = 0;
            for x in [a15.csi, b15.csi, a30.csi, b30.csi] {
                if let Some(val) = x {
                    sum += val;
                    cnt += 1;
                }
            }
            let score = if cnt > 0 { sum / cnt as f32 } else { -2.0 };
            cands.push(Cand { k, pred: p1, csi: a15.csi, score });
        }
        // strongest motion that stays within 1.5 CSI points of the best one; k = 0 is a
        // candidate too, so if moving the field at all makes the forecast worse the cells
        // simply decay in place
        let mut best = 0usize;
        for (i, c) in cands.iter().enumerate() {
            if c.score > cands[best].score {
                best = i;
            }
        }
        let mut pick = best;
        for (i, c) in cands.iter().enumerate() {
            if let (Some(cc), Some(bc)) = (c.csi, cands[best].csi) {
                if cc >= bc - 0.015 {
                    pick = i;
                    break;
                }
            }
        }
        damp = cands[pick].k;
        let cmp = compare(s, truth, &cands[pick].pred, base1);
        let nz: Vec<f32> = v.trend.iter().filter(|&&x| x != 0.0).map(|x| x.abs()).collect();
        gt = median(&nz);
        let pred = if opt.debug {
            Some(cands[pick].pred.clone())
        } else {
            None
        };
        verify = Some(VerifyOut { cmp, score: cands[pick].score, damp, pred });
    }

    // ---- forecast ----
    let layer = a.obj.as_ref();
    let use_pl = plan(s, sl, &a.trend, layer);
    let mut cache: SmoothCache = HashMap::new();
    let mut forecast: Vec<Vec<u8>> = Vec::with_capacity(horizon);
    for k in 1..=horizon {
        forecast.push(advect(&use_pl, clean[n - 1], k, damp, &opt, layer, &mut cache));
    }
    // ---- storm-cell tracking + ETA alerts (Plan 4) ----
    let mut n_tracks = 0usize;
    let mut n_alerts = 0usize;
    if opt.track && tracks_ptr != 0 && alerts_ptr != 0 {
        let (tr, al) = track::analyze(&clean, s, sl, &opt);
        let dst_t = unsafe { std::slice::from_raw_parts_mut(tracks_ptr as *mut f32, track::TRACK_F32) };
        track::write_tracks(dst_t, &tr);
        let dst_a = unsafe { std::slice::from_raw_parts_mut(alerts_ptr as *mut f32, track::ALERT_F32) };
        track::write_alerts(dst_a, &al);
        n_tracks = tr.len().min(track::MAX_TRACKS);
        n_alerts = al.len().min(track::MAX_ALERTS);
    }
    let t2 = now_ms();

    let obj = if model == 0 { layer } else { None };
    let nz: Vec<f32> = a.trend.iter().filter(|&&x| x != 0.0).copied().collect();
    let growth = median(&nz);
    let growth = if growth.is_finite() { growth } else { 0.0 };

    // ---- outputs ----
    let stats = unsafe { std::slice::from_raw_parts_mut(stats_ptr as *mut f32, 24) };
    stats[0] = sl.gw as f32;
    stats[1] = sl.gh as f32;
    stats[2] = NODE as f32;
    stats[3] = f.n_valid as f32;
    match f.gmed {
        Some((gu, gv)) => {
            stats[4] = 1.0;
            stats[5] = gu;
            stats[6] = gv;
        }
        None => {
            stats[4] = 0.0;
            stats[5] = 0.0;
            stats[6] = 0.0;
        }
    }
    stats[7] = f.spread;
    stats[8] = n_static as f32;
    stats[9] = damp;
    stats[10] = obj.map(|o| o.n as f32).unwrap_or(0.0);
    stats[11] = obj.map(|o| o.area).unwrap_or(0.0);
    stats[12] = obj.map(|o| o.g_m).unwrap_or(0.0);
    stats[13] = obj.map(|o| o.g_f).unwrap_or(0.0);
    stats[14] = growth;
    stats[15] = gt;
    stats[16] = model as f32;
    stats[17] = (t1 - t0) as f32;
    stats[18] = (t2 - t1) as f32;
    stats[19] = (t2 - t0) as f32;
    stats[20] = horizon as f32;
    stats[21] = if verify.is_some() { 1.0 } else { 0.0 };
    stats[22] = n_tracks as f32;
    stats[23] = n_alerts as f32;

    let Some(gl) = sl.gw.checked_mul(sl.gh) else { return 1 };
    if gl > MAX_ALLOC / 4 {
        return 1;
    }
    unsafe {
        let u = std::slice::from_raw_parts_mut(u_ptr as *mut f32, gl);
        u.copy_from_slice(&sl.u);
        let v = std::slice::from_raw_parts_mut(v_ptr as *mut f32, gl);
        v.copy_from_slice(&sl.v);
        let valid = std::slice::from_raw_parts_mut(valid_ptr as *mut u8, gl);
        valid.copy_from_slice(&f.valid);
        let fc = std::slice::from_raw_parts_mut(fc_ptr as *mut u8, horizon * p);
        for (k, fr) in forecast.iter().enumerate() {
            fc[k * p..(k + 1) * p].copy_from_slice(fr);
        }
    }

    if let Some(v) = &verify {
        let vs = unsafe { std::slice::from_raw_parts_mut(vstats_ptr as *mut f32, 48) };
        write_scores(vs, 0, &v.cmp.t15);
        write_scores(vs, 8, &v.cmp.t30);
        write_scores(vs, 16, &v.cmp.p15);
        write_scores(vs, 24, &v.cmp.p30);
        vs[32] = v.cmp.skill15.unwrap_or(f32::NAN);
        vs[33] = v.cmp.skill30.unwrap_or(f32::NAN);
        vs[34] = v.damp;
        vs[35] = v.score;
        vs[36] = model as f32;
        vs[37] = 1.0;
        vs[38] = if v.pred.is_some() { 1.0 } else { 0.0 };
        vs[39] = 0.0;
        if let Some(pred) = &v.pred {
            if pred_ptr != 0 {
                let dst = unsafe { std::slice::from_raw_parts_mut(pred_ptr as *mut u8, p) };
                dst.copy_from_slice(pred);
            }
        }
    }
    0
}
