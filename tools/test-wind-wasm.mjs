/* Skylab · tools/test-wind-wasm.mjs — Node smoke/parity test for js/wind_wasm.wasm.
   Usage: node tools/test-wind-wasm.mjs
   No browser needed: instantiates the wasm directly, checks the ABI, compares the Rust
   screen field + colour tiles against a JS port of windSample()/windColour(), and steps particles. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const bytes = readFileSync(join(ROOT, 'js', 'wind_wasm.wasm'));
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;
const mem = () => ex.memory.buffer;
const f32 = (p, n) => new Float32Array(mem(), p, n);
const u8c = (p, n) => new Uint8ClampedArray(mem(), p, n);
const alloc = (bytes) => { const p = ex.skylab_alloc(bytes); if (!p) throw new Error('oom'); return p; };
const free = (p, bytes) => { if (p) ex.skylab_free(p, bytes); };

function assert(cond, msg) { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }
const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

/* JS reference port of windSample() from js/radar.js */
function jsSample(g, lat, lng) {
  const o = [0, 0];
  if (g.global) {
    const w = g.cols, h = g.rows, st = g.st, la = Math.max(g.s, Math.min(g.n, lat));
    const fy = (la - g.s) / st, y0 = Math.min(h - 2, Math.floor(fy)), ty = fy - y0;
    const fx = ((((lng - g.w) % 360) + 360) % 360) / st, xf = Math.floor(fx), tx = fx - xf;
    const x0 = xf % w, x1 = (x0 + 1) % w, a = y0 * w + x0, b = y0 * w + x1, e = (y0 + 1) * w + x0, d = (y0 + 1) * w + x1;
    const k0 = (1 - tx) * (1 - ty), k1 = tx * (1 - ty), k2 = (1 - tx) * ty, k3 = tx * ty;
    o[0] = g.u[a] * k0 + g.u[b] * k1 + g.u[e] * k2 + g.u[d] * k3;
    o[1] = g.v[a] * k0 + g.v[b] * k1 + g.v[e] * k2 + g.v[d] * k3;
    return o;
  }
  const span = g.e - g.w;
  let x;
  if (span >= 355) x = ((lng - g.w) % 360 + 360) % 360;
  else x = Math.max(g.w, Math.min(g.e, lng)) - g.w;
  const cl = Math.max(g.s, Math.min(g.n, lat));
  const fx = span > 0 ? (x / span) * (g.cols - 1) : 0;
  const fy = (g.n - g.s) > 0 ? ((cl - g.s) / (g.n - g.s)) * (g.rows - 1) : 0;
  const x0 = Math.min(g.cols - 2, Math.floor(fx)), y0 = Math.min(g.rows - 2, Math.floor(fy));
  const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
  const i = y0 * g.cols + x0, c = g.cols;
  const bl = a => a[i] * (1 - tx) * (1 - ty) + a[i + 1] * tx * (1 - ty) + a[i + c] * (1 - tx) * ty + a[i + c + 1] * tx * ty;
  return [bl(g.u), bl(g.v)];
}

function jsUnproject(wx, wy, scale) {
  const lng = wx / scale * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * wy / scale))) * 180 / Math.PI;
  return [lat, lng];
}

function makeGlobalGrid() {
  const cols = 12, rows = 8, st = 30, s = -60, n = 150, w = 0;
  const u = new Float32Array(cols * rows), v = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    u[j * cols + i] = 6 + 4 * Math.sin(i * 0.7 + j * 0.3) + i;
    v[j * cols + i] = 3 * Math.cos(i * 0.4) - j * 0.5;
  }
  return { cols, rows, st, w, s, n, e: 360, global: true, u, v };
}
function makeBoundsGrid() {
  const cols = 14, rows = 10, w = -12, e = -5, s = 36, n = 43;
  const u = new Float32Array(cols * rows), v = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    u[j * cols + i] = 20 + 10 * Math.sin(i * 0.5 + j * 0.4);
    v[j * cols + i] = -5 + 8 * Math.cos(i * 0.3 - j * 0.2);
  }
  return { cols, rows, st: 0, w, s, n, e, global: false, u, v };
}

function uploadGrid(g) {
  const cells = g.cols * g.rows;
  const gp = alloc(cells * 2 * 4);
  const data = f32(gp, cells * 2);
  data.set(g.u); data.subarray(cells).set(g.v);
  const mp = alloc(8 * 4);
  const m = f32(mp, 8);
  m[0] = g.cols; m[1] = g.rows; m[2] = g.st; m[3] = g.w; m[4] = g.s; m[5] = g.n; m[6] = g.e; m[7] = g.global ? 1 : 0;
  return { gp, mp, cells, bytes: cells * 2 * 4 };
}

assert(ex.skylab_wind_abi() === 1, 'ABI version is 1');

/* 1. screen field parity */
const viewPtr = alloc(8 * 4);
for (const [name, g, view] of [
  ['global grid, zoom 4, Lisbon-ish view', makeGlobalGrid(), { ox: 3000.5, oy: 2600.25, dx: 0, dy: 0, zoom: 4, W: 390, H: 260 }],
  ['global grid, zoom 2, wide view', makeGlobalGrid(), { ox: 100, oy: 90, dx: -3, dy: 5, zoom: 2, W: 640, H: 480 }],
  ['bounds grid, zoom 7, Portugal', makeBoundsGrid(), { ox: 12000.2, oy: 6100.7, dx: 0, dy: 0, zoom: 7, W: 350, H: 300 }],
]) {
  const up = uploadGrid(g);
  const vw = f32(viewPtr, 8);
  vw[0] = view.ox; vw[1] = view.oy; vw[2] = view.dx; vw[3] = view.dy;
  vw[4] = view.zoom; vw[5] = view.W; vw[6] = view.H; vw[7] = 6;
  const fw = Math.ceil(view.W / 6) + 2, fh = Math.ceil(view.H / 6) + 2;
  const fp = alloc(fw * fh * 2 * 4);
  const rc = ex.skylab_wind_field_build(up.gp, up.mp, viewPtr, fp);
  assert(rc === (fw | (fh << 16)), `${name}: field dims ${fw}x${fh}`);
  const out = f32(fp, fw * fh * 2);
  const scale = 256 * 2 ** view.zoom;
  let maxErr = 0;
  for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) {
    const wx = view.ox + i * 6 + view.dx, wy = view.oy + j * 6 + view.dy;
    const [lat, lng] = jsUnproject(wx, wy, scale);
    const [u, v] = jsSample(g, lat, lng);
    const k = j * fw + i;
    maxErr = Math.max(maxErr, Math.abs(out[k] - u), Math.abs(out[fw * fh + k] - v));
  }
  assert(maxErr < 0.02, `${name}: max field error ${maxErr.toFixed(5)} (u,v km/h)`);
  free(fp, fw * fh * 2 * 4); free(up.gp, up.bytes); free(up.mp, 8 * 4);
}

/* 2. colour tile parity */
const g = makeBoundsGrid();
const up = uploadGrid(g);
const N = 64, tileBytes = N * N * 4;
const tp = alloc(tileBytes);
const STOPS = [[0, 56, 176, 96], [12, 140, 208, 80], [25, 240, 224, 70], [40, 246, 166, 58], [60, 232, 84, 58], [100, 170, 16, 40]];
const LUT = new Uint8ClampedArray(101 * 3);
for (let s = 0; s <= 100; s++) {
  let i = 0; while (i < STOPS.length - 2 && s > STOPS[i + 1][0]) i++;
  const a = STOPS[i], b = STOPS[i + 1], f = (s - a[0]) / (b[0] - a[0]);
  for (let c = 0; c < 3; c++) LUT[s * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
}
for (const [tx, ty, z] of [[60, 30, 6], [61, 30, 6], [30, 15, 5]]) {
  const rc = ex.skylab_wind_color_tile(up.gp, up.mp, tx, ty, z, N, tp);
  assert(rc === 1, `tile ${z}/${tx}/${ty}: rendered`);
  const got = u8c(tp, tileBytes);
  const sc = 256 / N, h = sc * 0.5, W = 256 * 2 ** z;
  let mismatches = 0, maxDiff = 0;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const wy = ty * 256 + py * sc + h, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * wy / W))) * 180 / Math.PI;
    const lng = (tx * 256 + px * sc + h) / W * 360 - 180;
    const [u, v] = jsSample(g, lat, lng);
    const sp = Math.min(100, Math.hypot(u, v)), k = (py * N + px) * 4, l = Math.round(sp) * 3;
    for (let c = 0; c < 3; c++) { const d = Math.abs(got[k + c] - LUT[l + c]); maxDiff = Math.max(maxDiff, d); if (d > 1) mismatches++; }
    if (got[k + 3] !== 255) mismatches++;
  }
  assert(mismatches === 0, `tile ${z}/${tx}/${ty}: pixel parity (maxDiff ${maxDiff}, mismatches ${mismatches})`);
}
free(tp, tileBytes); free(up.gp, up.bytes); free(up.mp, 8 * 4);

/* 3. particles step + static streamlines */
{
  const gg = makeGlobalGrid(); const u = uploadGrid(gg);
  const W = 390, H = 260, fw = Math.ceil(W / 6) + 2, fh = Math.ceil(H / 6) + 2;
  const fp = alloc(fw * fh * 2 * 4);
  const vw = f32(viewPtr, 8); vw[0] = 3000; vw[1] = 2600; vw[2] = 0; vw[3] = 0; vw[4] = 4; vw[5] = W; vw[6] = H; vw[7] = 6;
  ex.skylab_wind_field_build(u.gp, u.mp, viewPtr, fp);
  const n = 800;
  const sp = alloc(n * 7 * 4);
  assert(ex.skylab_wind_particles_init(sp, n, W, H, 1234) === 1, 'particles init');
  const seg = alloc(n * 5 * 4);
  let bad = 0, drawn = 0, skipped = 0;
  for (let f = 0; f < 40; f++) {
    const got = ex.skylab_wind_step(fp, fw, fh, sp, n, 1, W, H, seg, n, 999 + f * 7919);
    if (got !== n) { bad++; continue; }
    const s = f32(seg, got * 5);
    for (let i = 0; i < got; i++) {
      const k = i * 5, b = s[k + 4];
      if (b < 0) { skipped++; continue; }
      drawn++;
      if (![0, 1, 2, 3].includes(b) || !Number.isFinite(s[k]) || !Number.isFinite(s[k + 1])) bad++;
    }
  }
  assert(bad === 0 && drawn > n * 10, `40 particle frames: ${drawn} drawn segments, ${skipped} respawned, ${bad} bad`);
  // static streamlines
  const steps = 70, total = n * steps;
  const stp = alloc(total * 5 * 4);
  const got = ex.skylab_wind_static(fp, fw, fh, sp, n, steps, W, H, stp, total, 42);
  assert(got === total, `static streamlines wrote ${got}/${total} segments`);
  free(stp, total * 5 * 4); free(seg, n * 5 * 4); free(sp, n * 7 * 4); free(fp, fw * fh * 2 * 4);
  free(u.gp, u.bytes); free(u.mp, 8 * 4);
}
free(viewPtr, 8 * 4);
console.log(process.exitCode ? 'FAILED' : 'all wind wasm checks passed');
