//! Layer 3 — storm-cell tracking and ETA alerts (Plan 4).
//!
//! Segments every frame of the newest K-frame window at L0 resolution (same `open_mask` +
//! `label` as `objects.rs`), associates components across frames (IoU + centroid gating,
//! merge/split aware), smooths per-cell velocity/trend, projects each cell to lat/lon using
//! the radar mosaic's Web-Mercator tile geometry, and computes ETA / closest approach to the
//! user's place with a constant-velocity ray-vs-circle test (equirectangular local km).
//!
//! Everything here is pure Rust (no allocations in JS): JS only reads the flat f32 buffers
//! written by `write_buffers`.

use crate::image::{blur3, down2, med_slope};
use crate::motion::{node_at, Field, BIAS, E0, S0};
use crate::objects::{label, open_mask, Obj};
use crate::Opt;

pub const TRACK_STRIDE: usize = 16;
pub const ALERT_STRIDE: usize = 6;
pub const MAX_TRACKS: usize = 32;
pub const MAX_ALERTS: usize = 16;
pub const TRACK_F32: usize = 1 + MAX_TRACKS * TRACK_STRIDE;
pub const ALERT_F32: usize = 1 + MAX_ALERTS * ALERT_STRIDE;

struct FrameSeg {
    id: Vec<i32>,
    list: Vec<Obj>,
    peak: Vec<f32>,
    mean: Vec<f32>,
    nlab: usize,
    w: usize,
    h: usize,
}

/// Segment one encoded frame at L0 (S/2) resolution, mirroring `objects::segment`.
fn segment_frame(frame: &[u8], s: usize, min_area: f32) -> FrameSeg {
    let w = s >> 1;
    let h = s >> 1;
    let mut f = vec![0f32; s * s];
    for i in 0..f.len() {
        let v = frame[i];
        f[i] = if v != 0 { (v as f32 - 1.0) * 0.1 } else { 0.0 };
    }
    let img = blur3(&down2(&f, s, s), w, h);
    let mask = open_mask(&img, w, h, S0);
    let (id, mut list) = label(&mask, w, h);
    let nlab = list.len();
    let mut peak = vec![0f32; nlab + 1];
    let mut sum = vec![0f32; nlab + 1];
    let mut cnt = vec![0u32; nlab + 1];
    for y in 0..h {
        for x in 0..w {
            let k = id[y * w + x];
            if k <= 0 {
                continue;
            }
            let v = frame[(2 * y) * s + 2 * x];
            let dbz = if v >= E0 { v as f32 - BIAS } else { 0.0 };
            let ki = k as usize;
            if dbz > peak[ki] {
                peak[ki] = dbz;
            }
            sum[ki] += dbz;
            cnt[ki] += 1;
        }
    }
    let mut mean = vec![0f32; nlab + 1];
    for i in 1..=nlab {
        if cnt[i] > 0 {
            mean[i] = sum[i] / cnt[i] as f32;
        }
    }
    list.retain(|o| (o.area as f32) >= min_area);
    FrameSeg { id, list, peak, mean, nlab, w, h }
}

struct Geo {
    z: u32,
    cx: f32,
    cy: f32,
    km_per_px: f32,
    place_lat: f32,
    place_lon: f32,
}

fn unproj_lat(ty: f64, n: f64) -> f64 {
    let a = std::f64::consts::PI * (1.0 - 2.0 * ty / n);
    a.sinh().atan() * 180.0 / std::f64::consts::PI
}

impl Geo {
    fn from_opt(o: &Opt) -> Self {
        let z = o.geo_z.clamp(1, 12);
        let n = (1u32 << z) as f64;
        let grid = o.geo_grid.max(1.0) as f64;
        // nowcast.js uses the arithmetic mean of the north/south bounds for kmPerPx
        let centre_lat = 0.5
            * (unproj_lat(o.geo_cy as f64, n) + unproj_lat(o.geo_cy as f64 + grid, n));
        let km_per_px = (156543.03392 * centre_lat.to_radians().cos() / (1u32 << z) as f64 / 1000.0) as f32;
        Geo { z, cx: o.geo_cx, cy: o.geo_cy, km_per_px, place_lat: o.place_lat, place_lon: o.place_lon }
    }

    /// L0 pixel (S/2 grid) → (lat, lon) using the mosaic's tile block (same formula as nowcast.js).
    fn latlon(&self, x: f32, y: f32) -> (f32, f32) {
        let n = (1u32 << self.z) as f64;
        let tx = self.cx as f64 + (2.0 * x as f64) / 256.0;
        let ty = self.cy as f64 + (2.0 * y as f64) / 256.0;
        let lat = unproj_lat(ty, n);
        let lon = tx / n * 360.0 - 180.0;
        (lat as f32, lon as f32)
    }
}

#[derive(Clone)]
struct Track {
    id: u32,
    cx: f32,
    cy: f32,
    vx: f32, // L0 px per frame, x → east
    vy: f32, // L0 px per frame, y → south
    area: f32,
    peak: f32,
    mean: f32,
    dbz_hist: Vec<f32>,
    area_hist: Vec<f32>,
    hits: u32,
    misses: u32,
    last_frame: usize,
    prev_label: i32,
}

pub struct TrackOut {
    pub id: u32,
    pub cx: f32,
    pub cy: f32,
    pub vx: f32,
    pub vy: f32,
    pub area: f32,
    pub peak: f32,
    pub mean: f32,
    pub trend: f32,
    pub state: f32,
    pub hits: f32,
    pub misses: f32,
    pub eta_min: f32,
    pub miss_km: f32,
    pub bearing: f32,
    pub dbz_arr: f32,
}

pub struct AlertOut {
    pub track_id: u32,
    pub severity: f32,
    pub eta_min: f32,
    pub dbz: f32,
    pub miss_km: f32,
    pub key: f32,
}

fn slope(hist: &[f32]) -> f32 {
    if hist.len() < 2 {
        return 0.0;
    }
    let xs: Vec<f32> = (0..hist.len()).map(|i| i as f32).collect();
    let s = med_slope(&xs, hist);
    if s.is_finite() {
        s
    } else {
        0.0
    }
}

/// Constant-velocity ETA to a circle of `radius` km around the place.
/// Returns `(eta_min, miss_km)`; `eta_min < 0` when the cell does not enter the circle.
fn eta_to(geo: &Geo, lat: f32, lon: f32, east: f32, north: f32, radius: f32) -> (f32, f32) {
    let plat = geo.place_lat.to_radians();
    let r_e = (lon - geo.place_lon) * 111.32 * plat.cos();
    let r_n = (lat - geo.place_lat) * 110.57;
    let dist = (r_e * r_e + r_n * r_n).sqrt();
    let speed = (east * east + north * north).sqrt();
    if speed < 0.5 {
        return (if dist <= radius { 0.0 } else { -1.0 }, dist);
    }
    let miss = ((r_e * north - r_n * east) / speed).abs();
    if dist <= radius {
        return (0.0, miss);
    }
    let b = r_e * east + r_n * north;
    let a = speed * speed;
    let c = dist * dist - radius * radius;
    let disc = b * b - a * c;
    if disc < 0.0 {
        return (-1.0, miss);
    }
    let t = (-b - disc.sqrt()) / a;
    if t >= 0.0 {
        (t * 60.0, miss)
    } else {
        (-1.0, miss)
    }
}

fn hash_key(id: u32, lat: f32, lon: f32, bucket: i32) -> u32 {
    let mut h: u32 = 2166136261;
    let parts = [
        id,
        (lat * 100.0).round() as i32 as u32,
        (lon * 100.0).round() as i32 as u32,
        bucket as u32,
    ];
    for v in parts {
        for b in v.to_le_bytes() {
            h ^= b as u32;
            h = h.wrapping_mul(16777619);
        }
    }
    h & 0x00ff_ffff
}

/// Run tracking over the newest K frames of `clean`; returns tracks and alert candidates.
pub fn analyze(clean: &[&[u8]], s: usize, sl: &Field, opt: &Opt) -> (Vec<TrackOut>, Vec<AlertOut>) {
    let n = clean.len();
    if n < 2 {
        return (Vec::new(), Vec::new());
    }
    let k = n.min(6);
    let first = n - k;
    let mut tracks: Vec<Track> = Vec::new();
    let mut next_id = 1u32;
    let mut prev: Option<FrameSeg> = None;

    for fi in first..n {
        let seg = segment_frame(clean[fi], s, opt.min_area);
        if let Some(pv) = &prev {
            let np = pv.nlab;
            let nc = seg.nlab;
            let mut inter = vec![0u32; (np + 1) * (nc + 1)];
            for p in 0..pv.w * pv.h {
                let a = pv.id[p];
                let b = seg.id[p];
                if a > 0 && b > 0 {
                    inter[a as usize * (nc + 1) + b as usize] += 1;
                }
            }
            struct Cand {
                cost: f32,
                ti: usize,
                oi: usize,
            }
            let mut cands: Vec<Cand> = Vec::new();
            for (ti, t) in tracks.iter().enumerate() {
                if t.misses > 1 || t.last_frame + 2 < fi {
                    continue;
                }
                for (oi, o) in seg.list.iter().enumerate() {
                    let inter_n = if t.prev_label > 0
                        && (t.prev_label as usize) <= np
                        && (o.id as usize) <= nc
                    {
                        inter[t.prev_label as usize * (nc + 1) + o.id as usize] as f32
                    } else {
                        0.0
                    };
                    let union = t.area + o.area as f32 - inter_n;
                    let iou = if union > 0.0 { inter_n / union } else { 0.0 };
                    let dist = ((o.cx - t.cx).powi(2) + (o.cy - t.cy).powi(2)).sqrt();
                    let gate = 2.0 * ((t.area.max(1.0) / std::f32::consts::PI).sqrt()
                        + (o.area as f32 / std::f32::consts::PI).sqrt())
                        + 10.0;
                    if iou < 0.02 && dist > gate {
                        continue;
                    }
                    let cost = -iou * 2.0 + dist / (gate + 50.0);
                    cands.push(Cand { cost, ti, oi });
                }
            }
            cands.sort_by(|a, b| a.cost.partial_cmp(&b.cost).unwrap_or(std::cmp::Ordering::Equal));
            let mut used_t = vec![false; tracks.len()];
            let mut used_o = vec![false; seg.list.len()];
            for c in cands {
                if used_t[c.ti] || used_o[c.oi] {
                    continue;
                }
                used_t[c.ti] = true;
                used_o[c.oi] = true;
                let o = &seg.list[c.oi];
                let flow_u = node_at(&sl.u, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let flow_v = node_at(&sl.v, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let t = &mut tracks[c.ti];
                let dx = o.cx - t.cx;
                let dy = o.cy - t.cy;
                let vx_obs = 0.55 * dx + 0.45 * flow_u;
                let vy_obs = 0.55 * dy + 0.45 * flow_v;
                if t.hits <= 1 {
                    t.vx = vx_obs;
                    t.vy = vy_obs;
                } else {
                    t.vx = 0.5 * t.vx + 0.5 * vx_obs;
                    t.vy = 0.5 * t.vy + 0.5 * vy_obs;
                }
                t.vx = t.vx.clamp(-120.0, 120.0);
                t.vy = t.vy.clamp(-120.0, 120.0);
                t.cx = o.cx;
                t.cy = o.cy;
                t.area = o.area as f32;
                t.peak = seg.peak[o.id as usize];
                t.mean = seg.mean[o.id as usize];
                t.dbz_hist.push(t.peak);
                if t.dbz_hist.len() > 6 {
                    t.dbz_hist.remove(0);
                }
                t.area_hist.push(t.area);
                if t.area_hist.len() > 6 {
                    t.area_hist.remove(0);
                }
                t.hits += 1;
                t.misses = 0;
                t.last_frame = fi;
                t.prev_label = o.id;
            }
            for (ti, t) in tracks.iter_mut().enumerate() {
                if !used_t[ti] {
                    t.misses += 1;
                    t.prev_label = -1;
                }
            }
            tracks.retain(|t| t.misses <= 1);
            for (oi, o) in seg.list.iter().enumerate() {
                if used_o[oi] {
                    continue;
                }
                let flow_u = node_at(&sl.u, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let flow_v = node_at(&sl.v, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let peak = seg.peak[o.id as usize];
                let mean = seg.mean[o.id as usize];
                tracks.push(Track {
                    id: next_id,
                    cx: o.cx,
                    cy: o.cy,
                    vx: flow_u.clamp(-120.0, 120.0),
                    vy: flow_v.clamp(-120.0, 120.0),
                    area: o.area as f32,
                    peak,
                    mean,
                    dbz_hist: vec![peak],
                    area_hist: vec![o.area as f32],
                    hits: 1,
                    misses: 0,
                    last_frame: fi,
                    prev_label: o.id,
                });
                next_id += 1;
            }
        } else {
            for o in &seg.list {
                let flow_u = node_at(&sl.u, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let flow_v = node_at(&sl.v, sl.gw, sl.gh, o.cx * 2.0, o.cy * 2.0);
                let peak = seg.peak[o.id as usize];
                let mean = seg.mean[o.id as usize];
                tracks.push(Track {
                    id: next_id,
                    cx: o.cx,
                    cy: o.cy,
                    vx: flow_u.clamp(-120.0, 120.0),
                    vy: flow_v.clamp(-120.0, 120.0),
                    area: o.area as f32,
                    peak,
                    mean,
                    dbz_hist: vec![peak],
                    area_hist: vec![o.area as f32],
                    hits: 1,
                    misses: 0,
                    last_frame: fi,
                    prev_label: o.id,
                });
                next_id += 1;
            }
        }
        prev = Some(seg);
    }

    let geo = Geo::from_opt(opt);
    let dt = opt.dt_min.max(1.0);
    let kf = 2.0 * geo.km_per_px * 60.0 / dt; // km/h per (L0 px per frame)
    let mut outs: Vec<TrackOut> = Vec::new();
    for t in tracks.iter().filter(|t| t.last_frame == n - 1) {
        let (lat, lon) = geo.latlon(t.cx, t.cy);
        let east = t.vx * kf;
        let north = -t.vy * kf;
        let trend = slope(&t.dbz_hist).clamp(-3.0, 3.0);
        let area_trend = slope(&t.area_hist);
        let state = if t.hits < 2 {
            0.0
        } else if trend < -1.2 || area_trend < -0.08 * t.area {
            2.0
        } else {
            1.0
        };
        let (eta, miss) = eta_to(&geo, lat, lon, east, north, opt.radius_km);
        let speed = (east * east + north * north).sqrt();
        let bearing = if speed > 0.5 {
            (east.atan2(north) * 180.0 / std::f32::consts::PI + 360.0) % 360.0
        } else {
            0.0
        };
        let dbz_arr = if eta >= 0.0 {
            (t.peak + trend * (eta / dt)).clamp(0.0, 70.0)
        } else {
            t.peak
        };
        outs.push(TrackOut {
            id: t.id,
            cx: t.cx,
            cy: t.cy,
            vx: t.vx,
            vy: t.vy,
            area: t.area,
            peak: t.peak,
            mean: t.mean,
            trend,
            state,
            hits: t.hits as f32,
            misses: t.misses as f32,
            eta_min: eta,
            miss_km: miss,
            bearing,
            dbz_arr,
        });
    }
    outs.sort_by(|a, b| b.peak.partial_cmp(&a.peak).unwrap_or(std::cmp::Ordering::Equal));
    outs.truncate(MAX_TRACKS);

    let mut alerts: Vec<AlertOut> = Vec::new();
    for t in &outs {
        if t.hits >= 2.0
            && t.peak >= opt.min_dbz
            && t.eta_min >= 0.0
            && t.eta_min <= opt.max_eta_min
            && t.dbz_arr >= opt.min_dbz
        {
            let (lat, lon) = geo.latlon(t.cx, t.cy);
            let severity = if t.dbz_arr >= 45.0 { 2.0 } else { 1.0 };
            let bucket = (t.eta_min / 10.0).floor() as i32;
            let key = hash_key(t.id, lat, lon, bucket);
            alerts.push(AlertOut {
                track_id: t.id,
                severity,
                eta_min: t.eta_min,
                dbz: t.dbz_arr,
                miss_km: t.miss_km,
                key: key as f32,
            });
        }
    }
    alerts.sort_by(|a, b| a.eta_min.partial_cmp(&b.eta_min).unwrap_or(std::cmp::Ordering::Equal));
    alerts.truncate(MAX_ALERTS);
    (outs, alerts)
}

/// Write `[count, tracks...]` into a f32 buffer (capacity `TRACK_F32`).
pub fn write_tracks(dst: &mut [f32], tracks: &[TrackOut]) {
    let n = tracks.len().min(MAX_TRACKS).min((dst.len().saturating_sub(1)) / TRACK_STRIDE);
    dst[0] = n as f32;
    for (i, t) in tracks.iter().take(n).enumerate() {
        let b = 1 + i * TRACK_STRIDE;
        dst[b] = t.id as f32;
        dst[b + 1] = t.cx;
        dst[b + 2] = t.cy;
        dst[b + 3] = t.vx;
        dst[b + 4] = t.vy;
        dst[b + 5] = t.area;
        dst[b + 6] = t.peak;
        dst[b + 7] = t.mean;
        dst[b + 8] = t.trend;
        dst[b + 9] = t.state;
        dst[b + 10] = t.hits;
        dst[b + 11] = t.misses;
        dst[b + 12] = t.eta_min;
        dst[b + 13] = t.miss_km;
        dst[b + 14] = t.bearing;
        dst[b + 15] = t.dbz_arr;
    }
}

/// Write `[count, alerts...]` into a f32 buffer (capacity `ALERT_F32`).
pub fn write_alerts(dst: &mut [f32], alerts: &[AlertOut]) {
    let n = alerts.len().min(MAX_ALERTS).min((dst.len().saturating_sub(1)) / ALERT_STRIDE);
    dst[0] = n as f32;
    for (i, a) in alerts.iter().take(n).enumerate() {
        let b = 1 + i * ALERT_STRIDE;
        dst[b] = a.track_id as f32;
        dst[b + 1] = a.severity;
        dst[b + 2] = a.eta_min;
        dst[b + 3] = a.dbz;
        dst[b + 4] = a.miss_km;
        dst[b + 5] = a.key;
    }
}
