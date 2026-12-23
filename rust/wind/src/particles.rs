//! Wind particle state + integration. SoA layout in linear memory:
//! `[x, y, ox, oy, age, max_age, speed]`, each `count` f32.
//! All particles are integrated in Rust; JS only submits the resulting segments to canvas.

pub const WSTEP: f32 = 6.0;
pub const WK: f32 = 0.016;

/// Velocity bins used for stroke alpha/width in the UI: `[0,12) [12,35) [35,60) [60,inf)`.
pub const BIN_EDGES: [f32; 3] = [12.0, 35.0, 60.0];

pub const STATE_STRIDE: usize = 7;
pub const SEG_STRIDE: usize = 5; // x0, y0, x1, y1, bin (bin < 0 = respawned, do not draw)

#[inline]
fn rnd(seed: &mut u32) -> f32 {
    *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
    ((*seed >> 8) as f32) / 16_777_216.0
}

pub struct Particles<'a> {
    pub count: usize,
    pub state: &'a mut [f32],
    pub w: f32,
    pub h: f32,
}

impl<'a> Particles<'a> {
    fn spawn(&mut self, i: usize, seed: &mut u32, random_pos: bool) {
        let n = self.count;
        let (x, y, ox, oy, age, max_age, speed) = (
            i,
            n + i,
            2 * n + i,
            3 * n + i,
            4 * n + i,
            5 * n + i,
            6 * n + i,
        );
        let px = if random_pos {
            rnd(seed) * self.w
        } else {
            self.state[x]
        };
        let py = if random_pos {
            rnd(seed) * self.h
        } else {
            self.state[y]
        };
        self.state[x] = px;
        self.state[y] = py;
        self.state[ox] = px;
        self.state[oy] = py;
        self.state[age] = 0.0;
        self.state[max_age] = 45.0 + rnd(seed) * 75.0;
        self.state[speed] = -1.0;
    }
}

/// Initialize `count` particles in random positions with random ages (matches the JS `windBuild` seed).
pub fn init(state: &mut [f32], count: usize, w: f32, h: f32, seed: u32) -> bool {
    if count == 0 || state.len() < count * STATE_STRIDE {
        return false;
    }
    let mut p = Particles {
        count,
        state,
        w,
        h,
    };
    let mut s = seed | 1;
    for i in 0..count {
        p.spawn(i, &mut s, true);
        let n = count;
        let age = rnd(&mut s) * p.state[5 * n + i];
        p.state[4 * n + i] = age;
    }
    true
}

#[inline]
fn sample_field(fu: &[f32], fv: &[f32], fw: usize, fh: usize, x: f32, y: f32) -> (f32, f32) {
    let gx = x / WSTEP;
    let gy = y / WSTEP;
    let mut i = gx.floor() as isize;
    let mut j = gy.floor() as isize;
    if i > fw as isize - 2 {
        i = fw as isize - 2;
    }
    if j > fh as isize - 2 {
        j = fh as isize - 2;
    }
    if i < 0 {
        i = 0;
    }
    if j < 0 {
        j = 0;
    }
    let i = i as usize;
    let j = j as usize;
    let tx = gx - i as f32;
    let ty = gy - j as f32;
    let k = j * fw + i;
    let c = fw;
    let a = (1.0 - tx) * (1.0 - ty);
    let b = tx * (1.0 - ty);
    let d = (1.0 - tx) * ty;
    let e = tx * ty;
    let u = fu[k] * a + fu[k + 1] * b + fu[k + c] * d + fu[k + c + 1] * e;
    let v = fv[k] * a + fv[k + 1] * b + fv[k + c] * d + fv[k + c + 1] * e;
    (u, v)
}

#[inline]
fn bin_of(speed: f32) -> f32 {
    if speed < BIN_EDGES[0] {
        0.0
    } else if speed < BIN_EDGES[1] {
        1.0
    } else if speed < BIN_EDGES[2] {
        2.0
    } else {
        3.0
    }
}

/// Advance all particles by `dt` (in 16.67 ms frame units) and write `count` segments.
/// Returns the number of segments written (always `count`).
pub fn step(
    field: &[f32],
    fw: usize,
    fh: usize,
    state: &mut [f32],
    count: usize,
    dt: f32,
    w: f32,
    h: f32,
    seg: &mut [f32],
    seed: u32,
) -> usize {
    let n = count;
    if n == 0 || fw < 2 || fh < 2 || state.len() < n * STATE_STRIDE || seg.len() < n * SEG_STRIDE {
        return 0;
    }
    let fsz = fw * fh;
    if field.len() < fsz * 2 {
        return 0;
    }
    let (fu, fv) = field.split_at(fsz);
    let mut s = seed | 1;

    for i in 0..n {
        let x = state[i];
        let y = state[n + i];
        let (u, v) = sample_field(fu, fv, fw, fh, x, y);
        let sp = (u * u + v * v).sqrt();
        let ox = x;
        let oy = y;
        let nx = x + u * WK * dt;
        let ny = y - v * WK * dt;
        let age = state[4 * n + i] + dt;
        state[i] = nx;
        state[n + i] = ny;
        state[2 * n + i] = ox;
        state[3 * n + i] = oy;
        state[4 * n + i] = age;
        state[6 * n + i] = sp;

        let respawn = age > state[5 * n + i] || nx < 0.0 || ny < 0.0 || nx > w || ny > h || sp < 0.3;
        let k = i * SEG_STRIDE;
        if respawn {
            // fresh random position, not drawn this step (matches JS windSpawn: speed = -1)
            let px = rnd(&mut s) * w;
            let py = rnd(&mut s) * h;
            state[i] = px;
            state[n + i] = py;
            state[2 * n + i] = px;
            state[3 * n + i] = py;
            state[4 * n + i] = 0.0;
            state[5 * n + i] = 45.0 + rnd(&mut s) * 75.0;
            state[6 * n + i] = -1.0;
            seg[k] = px;
            seg[k + 1] = py;
            seg[k + 2] = px;
            seg[k + 3] = py;
            seg[k + 4] = -1.0;
        } else {
            seg[k] = ox;
            seg[k + 1] = oy;
            seg[k + 2] = nx;
            seg[k + 3] = ny;
            seg[k + 4] = bin_of(sp);
        }
    }
    n
}

/// Run `steps` integrations without fade, appending every segment into `seg`.
/// Used for `prefers-reduced-motion` static streamlines. Returns total segments written.
pub fn static_streamlines(
    field: &[f32],
    fw: usize,
    fh: usize,
    state: &mut [f32],
    count: usize,
    steps: usize,
    w: f32,
    h: f32,
    seg: &mut [f32],
    seed: u32,
) -> usize {
    let cap = seg.len() / SEG_STRIDE;
    if count == 0 || cap == 0 {
        return 0;
    }
    let mut written = 0usize;
    let mut s = seed | 1;
    for k in 0..steps {
        let remain = cap.saturating_sub(written);
        if remain < count {
            break;
        }
        let got = step(
            field,
            fw,
            fh,
            state,
            count,
            1.0,
            w,
            h,
            &mut seg[written * SEG_STRIDE..],
            s,
        );
        if got == 0 {
            break;
        }
        written += got;
        // derive a new seed for the next step so respawns differ
        s = s.wrapping_mul(1664525).wrapping_add(1013904223 + k as u32);
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    fn uniform_field(fw: usize, fh: usize, u: f32, v: f32) -> Vec<f32> {
        let mut f = vec![0.0_f32; fw * fh * 2];
        for i in 0..fw * fh {
            f[i] = u;
            f[fw * fh + i] = v;
        }
        f
    }

    #[test]
    fn init_produces_in_bounds_particles() {
        let n = 100;
        let mut st = vec![0.0_f32; n * STATE_STRIDE];
        assert!(init(&mut st, n, 400.0, 300.0, 12345));
        for i in 0..n {
            assert!(st[i] >= 0.0 && st[i] <= 400.0);
            assert!(st[n + i] >= 0.0 && st[n + i] <= 300.0);
            assert!(st[5 * n + i] >= 45.0 && st[5 * n + i] <= 120.0);
        }
    }

    #[test]
    fn step_moves_with_wind_and_writes_segments() {
        let n = 10;
        let mut st = vec![0.0_f32; n * STATE_STRIDE];
        init(&mut st, n, 400.0, 300.0, 7);
        // keep particles away from edges by resetting positions deterministically
        for i in 0..n {
            st[i] = 100.0 + i as f32;
            st[n + i] = 100.0;
            st[4 * n + i] = 0.0;
        }
        let f = uniform_field(80, 60, 10.0, 0.0);
        let mut seg = vec![0.0_f32; n * SEG_STRIDE];
        let got = step(&f, 80, 60, &mut st, n, 1.0, 400.0, 300.0, &mut seg, 99);
        assert_eq!(got, n);
        for i in 0..n {
            let k = i * SEG_STRIDE;
            assert!((seg[k + 2] - seg[k] - 10.0 * WK).abs() < 1e-4);
            assert!((seg[k + 3] - seg[k + 1]).abs() < 1e-4);
            assert_eq!(seg[k + 4], 0.0); // speed 10 → bin 0
        }
    }

    #[test]
    fn fast_wind_uses_higher_bins() {
        let n = 4;
        let mut st = vec![0.0_f32; n * STATE_STRIDE];
        init(&mut st, n, 400.0, 300.0, 7);
        for i in 0..n {
            st[i] = 100.0;
            st[n + i] = 100.0;
        }
        let f = uniform_field(80, 60, 70.0, 0.0);
        let mut seg = vec![0.0_f32; n * SEG_STRIDE];
        step(&f, 80, 60, &mut st, n, 1.0, 400.0, 300.0, &mut seg, 3);
        for i in 0..n {
            assert_eq!(seg[i * SEG_STRIDE + 4], 3.0);
        }
    }

    #[test]
    fn static_streamlines_accumulates_steps() {
        let n = 5;
        let mut st = vec![0.0_f32; n * STATE_STRIDE];
        init(&mut st, n, 400.0, 300.0, 11);
        for i in 0..n {
            st[i] = 50.0;
            st[n + i] = 50.0;
            st[4 * n + i] = 0.0;
        }
        let f = uniform_field(80, 60, 5.0, 0.0);
        let steps = 10;
        let mut seg = vec![0.0_f32; n * steps * SEG_STRIDE];
        let got = static_streamlines(&f, 80, 60, &mut st, n, steps, 400.0, 300.0, &mut seg, 5);
        assert_eq!(got, n * steps);
    }
}
