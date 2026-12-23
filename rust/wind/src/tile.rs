//! Wind colour tile generation (port of `windColour()`'s 64×64 `createTile` loop).
//! Each tile is sampled on a `n×n` grid over the tile's 256-px world square at `zoom`,
//! using the same colour stops as `WCOL_LUT` in `js/radar.js`.

use crate::field::Grid;
use crate::mercator;

const STOPS: [(u32, f64, f64, f64); 6] = [
    (0, 56.0, 176.0, 96.0),
    (12, 140.0, 208.0, 80.0),
    (25, 240.0, 224.0, 70.0),
    (40, 246.0, 166.0, 58.0),
    (60, 232.0, 84.0, 58.0),
    (100, 170.0, 16.0, 40.0),
];

/// 101-entry RGB lookup table (0..=100 km/h), matching `Uint8ClampedArray` rounding.
pub fn build_lut() -> [u8; 101 * 3] {
    let mut t = [0u8; 101 * 3];
    for s in 0..=100usize {
        let mut i = 0usize;
        while i < STOPS.len() - 2 && s > STOPS[i + 1].0 as usize {
            i += 1;
        }
        let a = STOPS[i];
        let b = STOPS[i + 1];
        let f = (s as f64 - a.0 as f64) / (b.0 as f64 - a.0 as f64);
        let vals = [
            a.1 + (b.1 - a.1) * f,
            a.2 + (b.2 - a.2) * f,
            a.3 + (b.3 - a.3) * f,
        ];
        for c in 0..3 {
            let v = vals[c].round_ties_even().clamp(0.0, 255.0) as u8;
            t[s * 3 + c] = v;
        }
    }
    t
}

/// Render one `n×n` RGBA tile (`4*n*n` bytes) for tile `(tx, ty)` at `zoom`.
/// Returns false if the grid/arguments are invalid.
pub fn color_tile(grid: &Grid, tx: u32, ty: u32, zoom: u32, n: usize, out: &mut [u8]) -> bool {
    if n == 0 || out.len() < n * n * 4 {
        return false;
    }
    let lut = build_lut();
    let scale = mercator::scale_for_zoom(zoom as f64);
    let sc = 256.0_f64 / n as f64;
    let h = sc * 0.5;
    let mut o = [0.0_f32; 2];
    for py in 0..n {
        let wy = ty as f64 * 256.0 + py as f64 * sc + h;
        for px in 0..n {
            let wx = tx as f64 * 256.0 + px as f64 * sc + h;
            let (lat, lng) = mercator::unproject(wx, wy, scale);
            grid.sample(lat, lng, &mut o);
            let sp = (o[0] * o[0] + o[1] * o[1]).sqrt().min(100.0);
            let idx = ((sp + 0.5).floor() as usize).min(100);
            let k = (py * n + px) * 4;
            out[k] = lut[idx * 3];
            out[k + 1] = lut[idx * 3 + 1];
            out[k + 2] = lut[idx * 3 + 2];
            out[k + 3] = 255;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lut_endpoints_and_midpoint() {
        let l = build_lut();
        assert_eq!(&l[0..3], &[56, 176, 96]);
        assert_eq!(&l[100 * 3..100 * 3 + 3], &[170, 16, 40]);
        // at 12 km/h exactly stop 1
        assert_eq!(&l[12 * 3..12 * 3 + 3], &[140, 208, 80]);
        // halfway between 12 and 25 → ~18.5 → interpolated
        let v = l[18 * 3];
        assert!(v > 140 && v < 240, "{v}");
    }

    #[test]
    fn tile_fills_rgba_with_full_alpha() {
        let cols = 12;
        let rows = 8;
        let u = vec![20.0_f32; cols * rows];
        let v = vec![0.0_f32; cols * rows];
        let meta = [12.0, 8.0, 30.0, 0.0, -60.0, 150.0, 0.0, 1.0];
        let mut data = u.clone();
        data.extend_from_slice(&v);
        let g = Grid::from_memory(&meta, &data).unwrap();
        let n = 64;
        let mut out = vec![0u8; n * n * 4];
        assert!(color_tile(&g, 32, 20, 6, n, &mut out));
        for p in 0..n * n {
            assert_eq!(out[p * 4 + 3], 255);
            // speed 20 → stop between 12 and 25
            assert!(out[p * 4] > 140 && out[p * 4] < 240, "r={}", out[p * 4]);
        }
    }
}
