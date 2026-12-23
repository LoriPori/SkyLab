//! Wind grid sampling + screen-space field construction.
//!
//! 1:1 port of `windSample()` / `windBuild()` in `js/radar.js`. Two grid formats:
//!   · global tiles: `flags & 1`, row 0 = south, node `i` at longitude `w + i*st`, wraps in longitude;
//!   · bounds grid:  `s,n,w,e`, row 0 = south, bilinear in `(cols-1)` / `(rows-1)`.

pub const FLAG_GLOBAL: u32 = 1;

pub struct Grid<'a> {
    pub cols: usize,
    pub rows: usize,
    pub st: f32,
    pub w: f32,
    pub s: f32,
    pub n: f32,
    pub e: f32,
    pub global: bool,
    pub u: &'a [f32],
    pub v: &'a [f32],
}

impl<'a> Grid<'a> {
    /// Build a grid view from the flat wasm buffers. `meta` is 8 f32:
    /// `[cols, rows, st, w, s, n, e, flags]`; `data` holds `u[cols*rows]` then `v[cols*rows]`.
    pub fn from_memory(meta: &[f32], data: &'a [f32]) -> Option<Self> {
        if meta.len() < 8 {
            return None;
        }
        let cols = meta[0] as i32;
        let rows = meta[1] as i32;
        if cols < 2 || rows < 2 {
            return None;
        }
        let cols = cols as usize;
        let rows = rows as usize;
        let n = cols * rows;
        if data.len() < n * 2 {
            return None;
        }
        Some(Grid {
            cols,
            rows,
            st: meta[2],
            w: meta[3],
            s: meta[4],
            n: meta[5],
            e: meta[6],
            global: (meta[7] as u32) & FLAG_GLOBAL != 0,
            u: &data[..n],
            v: &data[n..n * 2],
        })
    }

    /// Bilinear sample of `(u, v)` at `(lat, lng)`. Exact port of `windSample`.
    pub fn sample(&self, lat: f32, lng: f32, out: &mut [f32; 2]) {
        out[0] = 0.0;
        out[1] = 0.0;
        if self.global {
            let w = self.cols;
            let h = self.rows;
            let st = self.st;
            let la = lat.max(self.s).min(self.n);
            let fy = (la - self.s) / st;
            let y0f = fy.floor();
            let y0 = (y0f as isize).min(h as isize - 2).max(0) as usize;
            let ty = fy - y0 as f32;

            let fx = ((((lng - self.w) % 360.0) + 360.0) % 360.0) / st;
            let xf = fx.floor();
            let tx = fx - xf;
            let x0 = ((xf as isize).rem_euclid(w as isize)) as usize;
            let x1 = (x0 + 1) % w;

            let a = y0 * w + x0;
            let b = y0 * w + x1;
            let e = (y0 + 1) * w + x0;
            let d = (y0 + 1) * w + x1;
            let k0 = (1.0 - tx) * (1.0 - ty);
            let k1 = tx * (1.0 - ty);
            let k2 = (1.0 - tx) * ty;
            let k3 = tx * ty;
            out[0] = self.u[a] * k0 + self.u[b] * k1 + self.u[e] * k2 + self.u[d] * k3;
            out[1] = self.v[a] * k0 + self.v[b] * k1 + self.v[e] * k2 + self.v[d] * k3;
            return;
        }

        let span = self.e - self.w;
        let x;
        if span >= 355.0 {
            x = ((lng - self.w) % 360.0 + 360.0) % 360.0;
        } else {
            let clamped_lng = lng.max(self.w).min(self.e);
            x = clamped_lng - self.w;
        }
        let clamped_lat = lat.max(self.s).min(self.n);
        let fx = if span > 0.0 {
            (x / span) * (self.cols as f32 - 1.0)
        } else {
            0.0
        };
        let fy = if self.n - self.s > 0.0 {
            ((clamped_lat - self.s) / (self.n - self.s)) * (self.rows as f32 - 1.0)
        } else {
            0.0
        };
        let x0 = ((fx.floor() as isize).min(self.cols as isize - 2)).max(0) as usize;
        let y0 = ((fy.floor() as isize).min(self.rows as isize - 2)).max(0) as usize;
        let tx = (fx - x0 as f32).max(0.0).min(1.0);
        let ty = (fy - y0 as f32).max(0.0).min(1.0);
        let c = self.cols;
        let i = y0 * c + x0;
        let k0 = (1.0 - tx) * (1.0 - ty);
        let k1 = tx * (1.0 - ty);
        let k2 = (1.0 - tx) * ty;
        let k3 = tx * ty;
        let bl = |a: &[f32]| a[i] * k0 + a[i + 1] * k1 + a[i + c] * k2 + a[i + c + 1] * k3;
        out[0] = bl(self.u);
        out[1] = bl(self.v);
    }
}

/// Build the screen-space wind field on a `wstep`-pixel grid.
///
/// `view` is 8 f32: `[origin_x, origin_y, layer_dx, layer_dy, zoom, W, H, wstep]`.
/// `out` receives `fw*fh` `u` values followed by `fw*fh` `v` values.
/// Returns `fw | (fh << 16)`, or 0 when the grid is invalid / the buffer is too small.
pub fn build_field(grid: &Grid, view: &[f32], out: &mut [f32]) -> u32 {
    if view.len() < 8 {
        return 0;
    }
    let ox = view[0] as f64;
    let oy = view[1] as f64;
    let dx = view[2] as f64;
    let dy = view[3] as f64;
    let zoom = view[4] as f64;
    let w = view[5].max(0.0);
    let h = view[6].max(0.0);
    let wstep = view[7].max(1.0);
    let scale = crate::mercator::scale_for_zoom(zoom);
    let fw = (w / wstep).ceil() as usize + 2;
    let fh = (h / wstep).ceil() as usize + 2;
    let n = fw * fh;
    if out.len() < n * 2 {
        return 0;
    }
    let (fu, fv) = out.split_at_mut(n);
    let mut o = [0.0_f32; 2];
    for j in 0..fh {
        let py = j as f64 * wstep as f64;
        let wy = oy + py + dy;
        for i in 0..fw {
            let px = i as f64 * wstep as f64;
            let wx = ox + px + dx;
            let (lat, lng) = crate::mercator::unproject(wx, wy, scale);
            grid.sample(lat, lng, &mut o);
            let k = j * fw + i;
            fu[k] = o[0];
            fv[k] = o[1];
        }
    }
    (fw as u32) | ((fh as u32) << 16)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn global_grid() -> (Vec<f32>, Vec<f32>) {
        let cols = 12;
        let rows = 8;
        let mut u = vec![0.0_f32; cols * rows];
        let mut v = vec![0.0_f32; cols * rows];
        for j in 0..rows {
            for i in 0..cols {
                u[j * cols + i] = (i as f32) * 2.0 + (j as f32);
                v[j * cols + i] = 10.0 + (i as f32) * 0.5 - (j as f32);
            }
        }
        (u, v)
    }

    #[test]
    fn global_sample_matches_formula() {
        let (u, v) = global_grid();
        let meta = [12.0, 8.0, 30.0, 0.0, -60.0, 150.0, 0.0, 1.0];
        let mut data = u.clone();
        data.extend_from_slice(&v);
        let g = Grid::from_memory(&meta, &data).unwrap();
        let mut o = [0.0_f32; 2];
        // lat -60, lng 0 → fy=0, fx=0 → node (0,0)
        g.sample(-60.0, 0.0, &mut o);
        assert!((o[0] - u[0]).abs() < 1e-4, "{:?}", o);
        assert!((o[1] - v[0]).abs() < 1e-4, "{:?}", o);
        // midpoint between nodes (0,0) and (1,0): lng 15
        g.sample(-60.0, 15.0, &mut o);
        assert!((o[0] - (u[0] + u[1]) / 2.0).abs() < 1e-3, "{:?}", o);
        // longitude wrap: lng -15 → between node 11 (330°) and node 0
        g.sample(-60.0, -15.0, &mut o);
        let mid = (u[11] + u[0]) / 2.0;
        assert!((o[0] - mid).abs() < 1e-3, "{} vs {} {:?}", o[0], mid, o);
    }

    #[test]
    fn bounds_sample_matches_js_behavior() {
        let u = vec![1.0, 2.0, 3.0, 4.0];
        let v = vec![10.0, 20.0, 30.0, 40.0];
        let meta = [2.0, 2.0, 0.0, -10.0, 30.0, 40.0, 0.0, 0.0];
        let mut data = u.clone();
        data.extend_from_slice(&v);
        let g = Grid::from_memory(&meta, &data).unwrap();
        let mut o = [0.0_f32; 2];
        g.sample(30.0, -10.0, &mut o);
        assert!((o[0] - 1.0).abs() < 1e-4, "{:?}", o);
        assert!((o[1] - 10.0).abs() < 1e-4, "{:?}", o);
        g.sample(35.0, -5.0, &mut o);
        assert!((o[0] - 2.5).abs() < 1e-4, "{:?}", o);
        assert!((o[1] - 25.0).abs() < 1e-4, "{:?}", o);
    }

    #[test]
    fn field_build_dimensions_and_size() {
        let (u, v) = global_grid();
        let meta = [12.0, 8.0, 30.0, 0.0, -60.0, 150.0, 0.0, 1.0];
        let mut data = u.clone();
        data.extend_from_slice(&v);
        let g = Grid::from_memory(&meta, &data).unwrap();
        // zoom 0, world 256px, origin 0, W=256,H=256,wstep=6 → fw=fh=45
        let view = [0.0, 0.0, 0.0, 0.0, 0.0, 256.0, 256.0, 6.0];
        let mut out = vec![0.0_f32; 45 * 45 * 2];
        let rc = build_field(&g, &view, &mut out);
        assert_eq!(rc & 0xffff, 45);
        assert_eq!(rc >> 16, 45);
    }
}
