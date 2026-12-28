//! Forecast-frame painting: encoded dBZ frame → RGBA with the RainViewer palette and soft mosaic
//! edges. Exact port of `canvasFrom()` in `js/nowcast.js` (kept as the JS fallback):
//!   · byte 0 = no echo → transparent (all four channels written, the allocator does not zero memory)
//!   · byte v = palette entry v − 1 (same 76-entry table as `decode.rs`)
//!   · alpha = palette alpha × clamp(edge · 1.35, 0, 1), edge = min(x, S−1−x, y, S−1−y) / fade
//!   · fade = max(4, S · 0.055)

use crate::decode::{COLOR, GREY};

/// Paint `n` encoded frames of `s × s` pixels into `out` (n × s × s × 4 RGBA bytes).
pub fn paint_frames(dbz: &[u8], s: usize, n: usize, out: &mut [u8]) {
    let p = s * s;
    let fade = (s as f64 * 0.055).max(4.0);
    for k in 0..n {
        let src = &dbz[k * p..(k + 1) * p];
        let dst = &mut out[k * p * 4..(k + 1) * p * 4];
        for y in 0..s {
            let edge_y = (y.min(s - 1 - y) as f64) / fade;
            for x in 0..s {
                let i = y * s + x;
                let o = i * 4;
                let v = src[i];
                if v == 0 {
                    dst[o] = 0;
                    dst[o + 1] = 0;
                    dst[o + 2] = 0;
                    dst[o + 3] = 0;
                    continue;
                }
                let idx = (v as usize).min(76) - 1;
                let c = if idx < GREY.len() {
                    GREY[idx]
                } else {
                    COLOR[idx - GREY.len()]
                };
                dst[o] = ((c >> 24) & 0xff) as u8;
                dst[o + 1] = ((c >> 16) & 0xff) as u8;
                dst[o + 2] = ((c >> 8) & 0xff) as u8;
                let pa = (c & 0xff) as f64;
                let edge = edge_y.min((x.min(s - 1 - x) as f64) / fade);
                let a = pa * (edge * 1.35).clamp(0.0, 1.0);
                dst[o + 3] = a.round() as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transparent_and_centre_pixel() {
        let s = 16usize;
        let mut dbz = vec![0u8; s * s];
        // palette entry 25 (first colour, 0x88ddeeff) is encoded as 26
        dbz[8 * s + 8] = 26;
        let mut out = vec![0xeeu8; s * s * 4];
        paint_frames(&dbz, s, 1, &mut out);
        assert_eq!(&out[0..4], &[0, 0, 0, 0]);
        let o = (8 * s + 8) * 4;
        assert_eq!(&out[o..o + 4], &[0x88, 0xdd, 0xee, 0xff]);
    }

    #[test]
    fn edge_fade_matches_js_formula() {
        let s = 100usize;
        let mut dbz = vec![0u8; s * s];
        dbz[50 * s] = 26; // x = 0, y = 50
        let mut out = vec![0u8; s * s * 4];
        paint_frames(&dbz, s, 1, &mut out);
        let fade = (s as f64 * 0.055).max(4.0);
        let edge = (0.0f64).min(50.0 / fade);
        let want = (255.0 * (edge * 1.35).clamp(0.0, 1.0)).round() as u8;
        assert_eq!(out[(50 * s) * 4 + 3], want);
        assert_eq!(want, 0);
    }
}
