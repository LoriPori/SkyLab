//! Small image / numeric helpers shared by the rest of the engine.
//!
//! Everything here works on flat row-major buffers (`y * w + x`), the same layout the
//! JavaScript engine used. Images are `f32` (values 0..~7.6, i.e. (dBZ + 10) / 10) and the
//! encoded radar frames are `u8` (0 = no echo, otherwise dBZ + 11).

/// Clamp a float to `[a, b]`.
#[inline]
pub fn clamp_f(x: f32, a: f32, b: f32) -> f32 {
    if x < a {
        a
    } else if x > b {
        b
    } else {
        x
    }
}

/// Clamp an integer to `[a, b]`.
#[inline]
pub fn clamp_i(x: i32, a: i32, b: i32) -> i32 {
    if x < a {
        a
    } else if x > b {
        b
    } else {
        x
    }
}

/// Median of a slice (the slice is not modified). Returns NaN for an empty slice.
pub fn median(values: &[f32]) -> f32 {
    if values.is_empty() {
        return f32::NAN;
    }
    let mut b = values.to_vec();
    b.sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
    let m = b.len() >> 1;
    if b.len() & 1 == 1 {
        b[m]
    } else {
        (b[m - 1] + b[m]) * 0.5
    }
}

/// 2×2 block mean: halves width and height.
pub fn down2(src: &[f32], w: usize, h: usize) -> Vec<f32> {
    let (bw, bh) = (w >> 1, h >> 1);
    let mut out = vec![0f32; bw * bh];
    for y in 0..bh {
        for x in 0..bw {
            let i = (2 * y) * w + 2 * x;
            out[y * bw + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) * 0.25;
        }
    }
    out
}

/// 3×3 box blur, edge-clamped (one horizontal pass, then one vertical pass).
pub fn blur3(src: &[f32], w: usize, h: usize) -> Vec<f32> {
    let mut t = vec![0f32; w * h];
    let mut o = vec![0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let a = src[y * w + x.saturating_sub(1)];
            let b = src[y * w + x];
            let c = src[y * w + (x + 1).min(w - 1)];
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

/// Central differences (gx, gy); the 1-pixel border stays zero.
pub fn grads(img: &[f32], w: usize, h: usize) -> (Vec<f32>, Vec<f32>) {
    let mut gx = vec![0f32; w * h];
    let mut gy = vec![0f32; w * h];
    if w < 3 || h < 3 {
        return (gx, gy);
    }
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let i = y * w + x;
            gx[i] = (img[i + 1] - img[i - 1]) * 0.5;
            gy[i] = (img[i + w] - img[i - w]) * 0.5;
        }
    }
    (gx, gy)
}

/// Bilinear sample; out-of-range coordinates are clamped to the edge value.
pub fn bil(img: &[f32], w: usize, h: usize, mut x: f32, mut y: f32) -> f32 {
    if x < 0.0 {
        x = 0.0;
    } else if x > w as f32 - 1.001 {
        x = w as f32 - 1.001;
    }
    if y < 0.0 {
        y = 0.0;
    } else if y > h as f32 - 1.001 {
        y = h as f32 - 1.001;
    }
    let x0 = x as i32;
    let y0 = y as i32;
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let i = (y0 as usize) * w + x0 as usize;
    img[i] * (1.0 - fx) * (1.0 - fy)
        + img[i + 1] * fx * (1.0 - fy)
        + img[i + w] * (1.0 - fx) * fy
        + img[i + w + 1] * fx * fy
}

/// Bilinear sample of an encoded frame; anything outside the frame is 0 (dry air).
pub fn sample(img: &[u8], s: usize, x: f32, y: f32) -> f32 {
    let sf = s as f32;
    if x < 0.0 || y < 0.0 || x > sf - 1.0 || y > sf - 1.0 {
        return 0.0;
    }
    let x0 = x as usize;
    let y0 = y as usize;
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let i = y0 * s + x0;
    let x1 = if x0 < s - 1 { 1 } else { 0 };
    let y1 = if y0 < s - 1 { 1 } else { 0 };
    let a = img[i] as f32;
    let b = img[i + x1] as f32;
    let c = img[i + y1 * s] as f32;
    let d = img[i + y1 * s + x1] as f32;
    (a * (1.0 - fx) + b * fx) * (1.0 - fy) + (c * (1.0 - fx) + d * fx) * fy
}

/// Nearest-neighbour sample of an encoded frame (0 outside).
///
/// Bilinear averaging of a speckled radar field eats the light rain every advection step,
/// which is why the advected frame uses nearest-neighbour instead.
pub fn sample_n(img: &[u8], s: usize, x: f32, y: f32) -> u8 {
    let sf = s as f32;
    if x < 0.0 || y < 0.0 || x > sf - 1.0 || y > sf - 1.0 {
        return 0;
    }
    let xi = (x + 0.5) as usize;
    let yi = (y + 0.5) as usize;
    img[yi * s + xi]
}

/// Separable box blur with a sliding window (used by the scale cascade).
pub fn box_blur(src: &[f32], s: usize, r: usize) -> Vec<f32> {
    let mut t = vec![0f32; s * s];
    let mut o = vec![0f32; s * s];
    let d = (2 * r + 1) as f32;
    let ri = r as i32;
    let last = s as i32 - 1;
    for y in 0..s {
        let row = y * s;
        let mut sum = 0f64;
        for k in -ri..=ri {
            sum += src[row + clamp_i(k, 0, last) as usize] as f64;
        }
        for x in 0..s {
            t[row + x] = (sum / d as f64) as f32;
            let add = src[row + clamp_i(x as i32 + ri + 1, 0, last) as usize] as f64;
            let sub = src[row + clamp_i(x as i32 - ri, 0, last) as usize] as f64;
            sum += add - sub;
        }
    }
    for x in 0..s {
        let mut sum = 0f64;
        for k in -ri..=ri {
            sum += t[clamp_i(k, 0, last) as usize * s + x] as f64;
        }
        for y in 0..s {
            o[y * s + x] = (sum / d as f64) as f32;
            let add = t[clamp_i(y as i32 + ri + 1, 0, last) as usize * s + x] as f64;
            let sub = t[clamp_i(y as i32 - ri, 0, last) as usize * s + x] as f64;
            sum += add - sub;
        }
    }
    o
}

/// Normalized (wet-only) box blur: a plain blur mixes the dry zeros of the surrounding air
/// into the echo edge and shaves a rim off every cell; dividing by the wet weight keeps the
/// edge value while still removing the texture inside the echo.
pub fn box_blur_wet(img: &[f32], s: usize, r: usize) -> Vec<f32> {
    let n = s * s;
    let mut m = vec![0f32; n];
    let mut w = vec![0f32; n];
    for i in 0..n {
        if img[i] > 0.0 {
            m[i] = img[i];
            w[i] = 1.0;
        }
    }
    let mb = box_blur(&m, s, r);
    let wb = box_blur(&w, s, r);
    let mut out = vec![0f32; n];
    for i in 0..n {
        out[i] = if wb[i] > 1e-3 { mb[i] / wb[i] } else { 0.0 };
    }
    out
}

/// Least-squares slope of ys over xs (0 when there is too little spread).
#[allow(dead_code)]
pub fn slope(xs: &[f32], ys: &[f32]) -> f32 {
    let n = xs.len();
    if n < 2 {
        return 0.0;
    }
    let (mut sx, mut sy) = (0f64, 0f64);
    for i in 0..n {
        sx += xs[i] as f64;
        sy += ys[i] as f64;
    }
    let (mx, my) = (sx / n as f64, sy / n as f64);
    let (mut a, mut b) = (0f64, 0f64);
    for i in 0..n {
        let d = xs[i] as f64 - mx;
        a += d * (ys[i] as f64 - my);
        b += d * d;
    }
    if b > 1e-9 {
        (a / b) as f32
    } else {
        0.0
    }
}

/// Median of all pairwise slopes: one bad frame (a radar artefact, a cell that jumps) cannot
/// drag the whole trend the way it drags a least-squares fit.
pub fn med_slope(xs: &[f32], ys: &[f32]) -> f32 {
    let mut ds = Vec::new();
    for i in 0..xs.len() {
        for j in i + 1..xs.len() {
            let dx = xs[j] - xs[i];
            if dx.abs() > 1e-9 {
                ds.push((ys[j] - ys[i]) / dx);
            }
        }
    }
    if ds.is_empty() {
        0.0
    } else {
        median(&ds)
    }
}
