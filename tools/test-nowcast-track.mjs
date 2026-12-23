/* Skylab · tools/test-nowcast-track.mjs — Node smoke test for Plan 4 tracking + ETA in js/nowcast_wasm.wasm.
   Usage: node tools/test-nowcast-track.mjs
   Builds synthetic radar frames with a rain cell moving east, runs skylab_nowcast with tracking on,
   and checks persistent track IDs, velocity sign, ETA/alert geometry and ABI 2. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const { instance } = await WebAssembly.instantiate(readFileSync(join(ROOT, 'js', 'nowcast_wasm.wasm')), {
  env: { now: () => Date.now() }
});
const ex = instance.exports;
const alloc = (n) => { const p = ex.skylab_alloc(n); if (!p) throw new Error('oom'); return p; };
const free = (p, n) => { if (p) ex.skylab_free(p, n); };
function assert(c, msg) { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const S = 256, P = S * S, NODE = 16, gw = (S >> 1) / NODE, gl = gw * gw, n = 6, horizon = 6;
const Z = 7, CX = 60, CY = 30, GRID = 1;
const enc = (dbz) => Math.max(0, Math.min(76, Math.round(dbz + 11)));

function makeFrames(cellAt) {
  const frames = [];
  for (let k = 0; k < n; k++) {
    const f = new Uint8Array(P);
    const c = cellAt(k);
    if (c) {
      const [cx, cy, r, dbz] = c;
      const v = enc(dbz);
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) f[y * S + x] = v;
    }
    frames.push(f);
  }
  return frames;
}

function tileLat(ty, z) { const N = 1 << z; return Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / N))) * 180 / Math.PI; }
function latLonOf(x, y) {
  const N = 1 << Z, tx = CX + (2 * x) / 256, ty = CY + (2 * y) / 256;
  return [tileLat(ty, Z), tx / N * 360 - 180];
}

function run(frames, opts = {}) {
  const framesPtr = alloc(n * P), optsPtr = alloc(32 * 4), statsPtr = alloc(96), uPtr = alloc(gl * 4), vPtr = alloc(gl * 4),
    validPtr = alloc(gl), fcPtr = alloc(horizon * P), vstatsPtr = alloc(192), tracksPtr = alloc(513 * 4), alertsPtr = alloc(97 * 4);
  try {
    const fm = new Uint8Array(ex.memory.buffer, framesPtr, n * P);
    for (let k = 0; k < n; k++) fm.set(frames[k], k * P);
    const o = new Float32Array(ex.memory.buffer, optsPtr, 32);
    // defaults matching the JS optBlock
    o[0] = 0; o[1] = 1; o[2] = 0.5; o[3] = 0.3; o[4] = 3; o[5] = 1; o[6] = 0; o[7] = 4; o[8] = 1; o[9] = 2;
    o[10] = 12; o[11] = 0.15; o[12] = 0.6; o[13] = 4; o[14] = 0.7; o[15] = 10; o[16] = horizon; o[17] = 0; o[18] = 0;
    o[19] = 1;
    o[20] = opts.placeLat ?? 0; o[21] = opts.placeLon ?? 0;
    o[22] = opts.radiusKm ?? 15; o[23] = opts.minDbz ?? 35; o[24] = opts.maxEtaMin ?? 60; o[25] = opts.dtMin ?? 10;
    o[26] = Z; o[27] = CX; o[28] = CY; o[29] = GRID; o[30] = 0; o[31] = 0;
    const rc = ex.skylab_nowcast(S, n, framesPtr, optsPtr, statsPtr, uPtr, vPtr, validPtr, fcPtr, vstatsPtr, 0, tracksPtr, alertsPtr);
    if (rc !== 0) throw new Error('nowcast rc ' + rc);
    const tb = new Float32Array(ex.memory.buffer, tracksPtr, 513), nt = Math.min(32, tb[0] | 0);
    const tracks = [];
    for (let i = 0; i < nt; i++) {
      const b = 1 + i * 16;
      tracks.push({ id: tb[b] | 0, cx: tb[b + 1], cy: tb[b + 2], vx: tb[b + 3], vy: tb[b + 4], area: tb[b + 5],
        peakDbz: tb[b + 6], meanDbz: tb[b + 7], trendDbz: tb[b + 8], state: tb[b + 9] | 0, hits: tb[b + 10] | 0,
        misses: tb[b + 11] | 0, etaMin: tb[b + 12], missKm: tb[b + 13], bearing: tb[b + 14], dbzArrival: tb[b + 15] });
    }
    const ab = new Float32Array(ex.memory.buffer, alertsPtr, 97), na = Math.min(16, ab[0] | 0);
    const alerts = [];
    for (let i = 0; i < na; i++) {
      const b = 1 + i * 6;
      alerts.push({ trackId: ab[b] | 0, severity: ab[b + 1], etaMin: ab[b + 2], dbz: ab[b + 3], missKm: ab[b + 4], key: ab[b + 5] | 0 });
    }
    const stats = new Float32Array(ex.memory.buffer, statsPtr, 24);
    return { tracks, alerts, nTracks: stats[22] | 0, nAlerts: stats[23] | 0 };
  } finally {
    for (const [p, sz] of [[framesPtr, n * P], [optsPtr, 128], [statsPtr, 96], [uPtr, gl * 4], [vPtr, gl * 4], [validPtr, gl],
      [fcPtr, horizon * P], [vstatsPtr, 192], [tracksPtr, 513 * 4], [alertsPtr, 97 * 4]]) free(p, sz);
  }
}

assert(ex.skylab_abi() === 2, 'ABI version is 2');

/* moving cell: 6 px per full-res frame east (3 L0 px/frame) */
const frames = makeFrames(k => [60 + k * 6, 110, 14, 48]);
const first = run(frames);
assert(first.tracks.length === 1, `one track found (got ${first.tracks.length})`);
const t = first.tracks[0];
assert(t.hits === n, `track survived all ${n} frames (hits=${t.hits})`);
assert(t.vx > 1.5 && t.vx < 5, `velocity east in L0 px/frame (vx=${t.vx.toFixed(2)})`);
assert(Math.abs(t.vy) < 2, `velocity y near zero (vy=${t.vy.toFixed(2)})`);
assert(t.peakDbz > 40 && t.peakDbz < 56, `peak dBZ plausible (${t.peakDbz.toFixed(1)})`);
assert(t.state === 1, `mature cell state (${t.state})`);
assert(first.nTracks === 1 && first.nAlerts === 0, `stats counts match (nTracks=${first.nTracks}, nAlerts=${first.nAlerts})`);

/* place 15 km ahead of the newest centroid, radius 8 km → cell should arrive within 60 min */
const [lat, lon] = latLonOf(t.cx, t.cy);
const centreLat = tileLat(CY + GRID * 0.5, Z);
const kmPerSpx = 156543.03392 * Math.cos(centreLat * Math.PI / 180) / 2 ** Z / 1000;
const speedKmh = Math.hypot(2 * t.vx * kmPerSpx, 2 * t.vy * kmPerSpx) * 6;
const east = (2 * t.vx * kmPerSpx) * 6, north = (-2 * t.vy * kmPerSpx) * 6;
const sp = Math.hypot(east, north);
const dKm = 15;
const placeLat = lat + (north / sp * dKm) / 110.57;
const placeLon = lon + (east / sp * dKm) / (111.32 * Math.cos(lat * Math.PI / 180));
const second = run(frames, { placeLat, placeLon, radiusKm: 8, minDbz: 35, maxEtaMin: 60, dtMin: 10 });
assert(second.tracks.length === 1 && second.tracks[0].etaMin > 0, `ETA computed (${second.tracks[0].etaMin.toFixed(1)} min, speed ${speedKmh.toFixed(1)} km/h)`);
const expMin = (dKm - 8) / speedKmh * 60;
assert(Math.abs(second.tracks[0].etaMin - expMin) < 3, `ETA ~ expected ${expMin.toFixed(1)} min (got ${second.tracks[0].etaMin.toFixed(1)})`);
assert(second.tracks[0].missKm < 2, `closest approach near zero (${second.tracks[0].missKm.toFixed(2)} km)`);
assert(second.alerts.length === 1, `one alert candidate (got ${second.alerts.length})`);
if (second.alerts.length) {
  const a = second.alerts[0];
  assert(a.trackId === t.id && a.severity === 2 && a.key > 0, `alert fields (id=${a.trackId}, sev=${a.severity}, key=${a.key})`);
}

/* cell moving far from the place → tracked but no alert */
const far = run(frames, { placeLat: placeLat + 20, placeLon: placeLon + 20, radiusKm: 5 });
assert(far.tracks.length === 1 && far.alerts.length === 0, `cell passing far away produces no alert (tracks ${far.tracks.length}, alerts ${far.alerts.length})`);

/* two separate cells → two persistent tracks with distinct IDs */
const twoFrames = (() => {
  const out = [];
  for (let k = 0; k < n; k++) {
    const f = new Uint8Array(P);
    for (const [cx, cy] of [[50 + k * 5, 80], [50 + k * 5, 170]]) {
      const v = enc(45), r = 12;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) f[y * S + x] = v;
    }
    out.push(f);
  }
  return out;
})();
const two = run(twoFrames);
const ids = new Set(two.tracks.map(t => t.id));
assert(two.tracks.length === 2 && ids.size === 2, `two cells → two distinct tracks (${two.tracks.length}, ids ${[...ids]})`);
assert(two.tracks.every(t => t.hits === n), `both tracks persist all frames (${two.tracks.map(t => t.hits)})`);

/* dry frames → no tracks */
const dry = run(Array.from({ length: n }, () => new Uint8Array(P)));
assert(dry.tracks.length === 0 && dry.alerts.length === 0, 'dry frames produce no tracks');

console.log(process.exitCode ? 'FAILED' : 'all nowcast tracking checks passed');
