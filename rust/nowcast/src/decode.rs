//! RainViewer "Universal Blue" (colour scheme 2) palette decode: RGBA frame → encoded dBZ bytes.
//!
//! This is the exact port of `decode()` in `js/nowcast.js` (which stays as the fallback):
//!   · 76 palette entries, `RRGGBBAA`: 25 grey/tan returns (dBZ −10…14) then 51 colour steps
//!     (15…65 dBZ). Encoded byte = palette index + 1 = dBZ + 11; 0 = no echo.
//!   · Exact RGB match first (open-addressing hash table built at compile time, 128 slots).
//!   · Canvas `drawImage` / `getImageData` premultiplies and un-premultiplies alpha, which can
//!     nudge the RGB of semi-transparent grey pixels by a unit or two. Alpha is preserved
//!     exactly and every grey level has its own alpha, so a near match falls back to matching
//!     alpha (±4) and then a loose RGB check (±20) — `grey_by_alpha` below.
//!
//! All four statistics (`wet`, `unknown`, `weak`, `max`) are accumulated in the same pass.

/// Grey/tan returns, dBZ −10…14 (25 entries, RRGGBBAA).
pub const GREY: [u32; 25] = [
    0x63615914, 0x66635a19, 0x69665c1e, 0x6c685d24, 0x6f6b5f29, 0x726e612e,
    0x75706234, 0x78736439, 0x7c75653e, 0x7f786744, 0x827b6949, 0x857d6a4e,
    0x88806c54, 0x8b826d59, 0x8e856f5e, 0x92887164, 0x9e93756e, 0xaa9e7978,
    0xb6a97e82, 0xc2b4828c, 0xcec08796, 0xd2c48ba0, 0xd6c88faa, 0xdacc93b4,
    0xded097be,
];

/// Colour steps, dBZ 15…65 (51 entries, RRGGBBAA).
pub const COLOR: [u32; 51] = [
    0x88ddeeff, 0x6cd1ebff, 0x51c5e8ff, 0x36bae5ff, 0x1baee2ff, 0x00a3e0ff,
    0x009ad5ff, 0x0091caff, 0x0088bfff, 0x007fb4ff, 0x0077aaff, 0x0070a3ff,
    0x00699cff, 0x006295ff, 0x005b8eff, 0x005588ff, 0x005180ff, 0x004e78ff,
    0x004a70ff, 0x004768ff, 0xffee00ff, 0xffe000ff, 0xffd200ff, 0xffc500ff,
    0xffb700ff, 0xffaa00ff, 0xff9f00ff, 0xff9500ff, 0xff8b00ff, 0xff8100ff,
    0xff4400ff, 0xf23600ff, 0xe62800ff, 0xd91b00ff, 0xcd0d00ff, 0xc10000ff,
    0xa80000ff, 0x8f0000ff, 0x760000ff, 0x5d0000ff, 0xffaaffff, 0xff9fffff,
    0xff95ffff, 0xff8bffff, 0xff81ffff, 0xff77ffff, 0xff6cffff, 0xff62ffff,
    0xff58ffff, 0xff4effff, 0xffffffff,
];

/// Encoded byte = dBZ + BIAS (dBZ −10…65 → 1…76).
pub const BIAS: i32 = 11;

const NPAL: usize = 76;
const HSIZE: usize = 128;

struct Table {
    /// rgb + 1 (0 = empty slot)
    key: [u32; HSIZE],
    val: [u8; HSIZE],
}

const fn hash(rgb: u32) -> usize {
    ((rgb ^ (rgb >> 12) ^ (rgb >> 4)) as usize) & (HSIZE - 1)
}

const fn build() -> Table {
    let mut t = Table { key: [0; HSIZE], val: [0; HSIZE] };
    let mut i = 0usize;
    while i < NPAL {
        let c = if i < GREY.len() { GREY[i] } else { COLOR[i - GREY.len()] };
        let rgb = (c >> 8) & 0xff_ffff;
        let mut slot = hash(rgb);
        while t.key[slot] != 0 {
            slot = (slot + 1) & (HSIZE - 1);
        }
        t.key[slot] = rgb + 1;
        t.val[slot] = (i + 1) as u8;
        i += 1;
    }
    t
}

static TABLE: Table = build();

#[inline]
fn lookup(rgb: u32) -> u8 {
    let k = rgb + 1;
    let mut slot = hash(rgb);
    loop {
        let kk = TABLE.key[slot];
        if kk == k {
            return TABLE.val[slot];
        }
        if kk == 0 {
            return 0;
        }
        slot = (slot + 1) & (HSIZE - 1);
    }
}

/// Port of `greyByAlpha()` in `js/nowcast.js`: nearest grey alpha (±4), then loose RGB (±20).
#[inline]
fn grey_by_alpha(a: u8, r: u8, g: u8, b: u8) -> u8 {
    let mut best: i32 = -1;
    let mut bd: i32 = 999;
    let mut i = 0usize;
    while i < GREY.len() {
        let ga = (GREY[i] & 0xff) as i32;
        let d = (ga - a as i32).abs();
        if d < bd {
            bd = d;
            best = i as i32;
        }
        i += 1;
    }
    if best < 0 || bd > 4 {
        return 0;
    }
    let c = GREY[best as usize];
    let cr = ((c >> 24) & 0xff) as i32;
    let cg = ((c >> 16) & 0xff) as i32;
    let cb = ((c >> 8) & 0xff) as i32;
    if (cr - r as i32).abs() > 20 || (cg - g as i32).abs() > 20 || (cb - b as i32).abs() > 20 {
        return 0;
    }
    (best + 1) as u8
}

/// Decode `n` RGBA frames of `s × s` pixels into `out` (n × s × s bytes).
/// `stats`, when present, receives `[wet, unknown, weak, maxDbz]` per frame.
pub fn decode_frames(rgba: &[u8], s: usize, n: usize, out: &mut [u8], mut stats: Option<&mut [f32]>) {
    let p = s * s;
    for k in 0..n {
        let src = &rgba[k * p * 4..(k + 1) * p * 4];
        let dst = &mut out[k * p..(k + 1) * p];
        // `skylab_alloc` returns uninitialised memory (the allocator reuses chunks that hold stale
        // headers), so every skipped pixel must still be written as 0 — never assume a zeroed buffer.
        dst.fill(0);
        let mut unknown = 0u32;
        let mut weak = 0u32;
        let mut wet = 0u32;
        let mut max = 0i32;
        for (px, o) in src.chunks_exact(4).zip(dst.iter_mut()) {
            let a = px[3];
            if a == 0 {
                continue;
            }
            let (r, g, b) = (px[0], px[1], px[2]);
            let mut v = lookup(((r as u32) << 16) | ((g as u32) << 8) | b as u32);
            if v == 0 {
                if a < 255 {
                    v = grey_by_alpha(a, r, g, b);
                    if v == 0 {
                        weak += 1;
                        continue;
                    }
                } else {
                    unknown += 1;
                    continue;
                }
            }
            *o = v;
            wet += 1;
            let d = v as i32 - BIAS;
            if d > max {
                max = d;
            }
        }
        if let Some(st) = stats.as_deref_mut() {
            let o = k * 4;
            st[o] = wet as f32;
            st[o + 1] = unknown as f32;
            st[o + 2] = weak as f32;
            st[o + 3] = max as f32;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_palette_entry_round_trips() {
        for i in 0..NPAL {
            let c = if i < GREY.len() { GREY[i] } else { COLOR[i - GREY.len()] };
            let rgb = (c >> 8) & 0xff_ffff;
            assert_eq!(lookup(rgb), (i + 1) as u8, "palette entry {i}");
        }
        assert_eq!(lookup(0x010203), 0);
    }

    #[test]
    fn grey_alpha_fallback() {
        // entry 0: 0x63 0x61 0x59 0x14, nudge RGB by a couple of units as canvas premultiply does
        assert_eq!(grey_by_alpha(0x14, 0x64, 0x62, 0x5a), 1);
        // alpha far from every grey level → unknown
        assert_eq!(grey_by_alpha(0x80, 0x63, 0x61, 0x59), 0);
    }

    #[test]
    fn decode_counts() {
        let mut rgba = vec![0u8; 4 * 4];
        // px0: opaque palette colour 0x88ddeeff → index 26 (grey 25 + 1)
        rgba[0..4].copy_from_slice(&[0x88, 0xdd, 0xee, 0xff]);
        // px1: transparent
        // px2: opaque unknown colour
        rgba[8..12].copy_from_slice(&[1, 2, 3, 255]);
        // px3: weak semi-transparent unknown
        rgba[12..16].copy_from_slice(&[9, 9, 9, 3]);
        let mut out = vec![0u8; 4];
        let mut st = [0f32; 4];
        decode_frames(&rgba, 2, 1, &mut out, Some(&mut st));
        assert_eq!(out[0], 26);
        assert_eq!(out[1], 0);
        assert_eq!(st[0], 1.0); // wet
        assert_eq!(st[1], 1.0); // unknown
        assert_eq!(st[2], 1.0); // weak
    }
}
