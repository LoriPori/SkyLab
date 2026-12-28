/* Skylab Â· nowcast.js â€” radar nowcasting engine (RainViewer tiles â†’ dBZ â†’ optical flow â†’ advection)
   No DOM chrome, no Leaflet: the radar tab, the hero box and nowcast-test.html all use this.
   The heavy maths lives in nowcast_worker.js; this file picks the tile block, caches, samples and paints.
   Since ABI 3 the worker also builds the tile mosaic (OffscreenCanvas) and decodes RGBA → dBZ in Rust
   (skylab_decode_frames), so no per-pixel work runs on this thread; the RGBA buffers are only built
   here when the worker has no OffscreenCanvas, and are transferred over for the same wasm decode.
   Since ABI 4 the worker also paints the forecast frames in Rust (skylab_paint_frames) and, when it
   can, encodes them as PNG blobs; NC.frameURL() just hands out the resulting object URLs and only
   falls back to the JS canvasFrom() loop when the reply has no painted frames (JS engine fallback).

   NC.forecast({lat,lon,grid,z,horizon,verify,wantRaw,paint,onStage}) â†’ Promise<result>
   NC.canvas(result, step)      canvas with the forecast frame (transparent where there is no rain)
   NC.sample(result,lat,lon,step) â†’ mm/h
   NC.rainIn(result,lat,lon)    â†’ {startMin, stopMin, peak, wetNow}
*/
(function (g) {
'use strict';

const DEF_WORKER = 'https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev';
const RV_JSON = 'https://api.rainviewer.com/public/weather-maps.json';
const TILE = 256, DEF_Z = 7, NF = 6, TTL = 6 * 60e3, MAX_CACHE = 3;

/* RainViewer Universal Blue (colour scheme 2) covers dBZ -10…65.
   dBZ -10…14 are the semi-transparent grey/tan returns RainViewer draws as its "grey areas"
   (light rain, drizzle, clear-air returns). They are real radar data, not edge antialiasing,
   so they are decoded too and feed the optical flow / advection instead of being thrown away.
   Each entry is RRGGBBAA. Index 0 = -10 dBZ; byte stored = dBZ + DBZ_BIAS (1…76, 0 = no echo). */
const GREY_HEX = (
 '63615914 66635a19 69665c1e 6c685d24 6f6b5f29 726e612e 75706234 78736439 7c75653e 7f786744 ' +
 '827b6949 857d6a4e 88806c54 8b826d59 8e856f5e 92887164 9e93756e aa9e7978 b6a97e82 c2b4828c ' +
 'cec08796 d2c48ba0 d6c88faa dacc93b4 ded097be'
).split(' ');
const COLOR_HEX = (
 '88ddeeff 6cd1ebff 51c5e8ff 36bae5ff 1baee2ff 00a3e0ff 009ad5ff 0091caff 0088bfff 007fb4ff ' +
 '0077aaff 0070a3ff 00699cff 006295ff 005b8eff 005588ff 005180ff 004e78ff 004a70ff 004768ff ' +
 'ffee00ff ffe000ff ffd200ff ffc500ff ffb700ff ffaa00ff ff9f00ff ff9500ff ff8b00ff ff8100ff ' +
 'ff4400ff f23600ff e62800ff d91b00ff cd0d00ff c10000ff a80000ff 8f0000ff 760000ff 5d0000ff ' +
 'ffaaffff ff9fffff ff95ffff ff8bffff ff81ffff ff77ffff ff6cffff ff62ffff ff58ffff ff4effff ffffffff'
).split(' ');
const PALETTE = GREY_HEX.concat(COLOR_HEX);      // 76 entries: -10…65 dBZ
const DBZ_MIN = -10, DBZ_MAX = 65, DBZ_BIAS = 11; // encoded = dBZ + 11 → 1…76; 0 = no echo

const BY_RGB = new Map(), RGB = new Uint8Array(PALETTE.length * 3), RGBA = new Uint8Array(PALETTE.length * 4);
PALETTE.forEach((h, i) => {
  const r = parseInt(h.slice(0, 2), 16), gg = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16), a = parseInt(h.slice(6, 8), 16);
  BY_RGB.set((r << 16) | (gg << 8) | b, i + 1);      // encoded byte (i=0 is -10 dBZ → 1)
  RGB[i * 3] = r; RGB[i * 3 + 1] = gg; RGB[i * 3 + 2] = b;
  RGBA[i * 4] = r; RGBA[i * 4 + 1] = gg; RGBA[i * 4 + 2] = b; RGBA[i * 4 + 3] = a;
});
const GREY_A = GREY_HEX.map(h => parseInt(h.slice(6, 8), 16));
/* Canvas drawImage/getImageData premultiplies and un-premultiplies alpha, which can nudge the RGB
   of semi-transparent grey pixels by a unit or two. The alpha channel is preserved exactly and each
   grey level has its own alpha, so fall back to matching alpha (and a loose RGB check) for those. */
function greyByAlpha(a, r, gg, b) {
  let best = -1, bd = 999;
  for (let i = 0; i < GREY_A.length; i++) { const d = Math.abs(GREY_A[i] - a); if (d < bd) { bd = d; best = i; } }
  if (best < 0 || bd > 4) return undefined;
  const k = best * 4;
  if (Math.abs(RGBA[k] - r) > 20 || Math.abs(RGBA[k + 1] - gg) > 20 || Math.abs(RGBA[k + 2] - b) > 20) return undefined;
  return best + 1;
}

/* Marshallâ€“Palmer: Z = 200Â·R^1.6, so R = (10^(dBZ/10)/200)^(1/1.6) mm/h */
const mmh = dbz => dbz > 0 ? Math.pow(Math.pow(10, dbz / 10) / 200, 0.625) : 0;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/* ---------- worker ---------- */
const SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
let WURL = 'js/nowcast_worker.js';
try { if (SELF) WURL = new URL('nowcast_worker.js', SELF).href; } catch (e) {}
const WORKER = (typeof g.ATMO !== 'undefined' && g.ATMO && g.ATMO.base) ? g.ATMO.base.replace('/v1', '') : DEF_WORKER;

let wk = null, seq = 0, pending = new Map(), tries = 0;
function spawn() {
  if (wk) return wk;
  const urls = [WURL, 'js/nowcast_worker.js', 'nowcast_worker.js'].filter((u, i, a) => a.indexOf(u) === i);
  const url = urls[Math.min(tries, urls.length - 1)];
  wk = new Worker(url);
  wk.onmessage = ev => {
    const m = ev.data || {};
    if (m.type === 'stage') { const q = pending.get(m.id); if (q && q.onStage) q.onStage(m.stage, m.done, m.total); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error)); else p.res(m);
  };
  wk.onerror = ev => {
    const err = new Error((ev && ev.message) || 'worker failed');
    for (const [, p] of pending) p.rej(err);
    pending.clear();
    try { wk.terminate(); } catch (e) {}
    wk = null;
    if (tries < 2) { tries++; spawn(); }        // the app may be deploying the worker one folder up
  };
  return wk;
}
function call(msg, onStage, transfer) {
  return new Promise((res, rej) => {
    let w;
    try { w = spawn(); } catch (e) { rej(e); return; }
    const id = ++seq;
    pending.set(id, { res, rej, onStage });
    try { w.postMessage(Object.assign({}, msg, { id }), transfer || []); } catch (e) { pending.delete(id); rej(e); return; }
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); rej(new Error('nowcast worker timed out')); }
    }, 90000);
  });
}
/* worker capabilities (asked once): offscreen = it can fetch tiles + composite the mosaic itself */
let capsP = null;
function caps() {
  if (!capsP) capsP = call({ type: 'caps' }).then(c => ({ offscreen: !!c.offscreen }), () => ({ offscreen: false }));
  return capsP;
}

/* ---------- tiles â†’ dBZ ---------- */
function tileXY(lat, lon, z) {
  const N = 1 << z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N];
}
function tileLat(y, z) {
  const N = 1 << z;
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI;
}
function tileURL(id, z, x, y) {
  return WORKER + '/rv/' + id + '/256/' + z + '/' + x + '/' + y + '/2/0_0.png';
}

let frameCache = { at: 0, list: null };
async function frameList() {
  if (frameCache.list && Date.now() - frameCache.at < 4 * 60e3) return frameCache.list;
  let j;
  try {
    const r = await fetch(RV_JSON);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    j = await r.json();
  } catch (e) {
    if (frameCache.list) return frameCache.list;               // stale list beats no list
    const err = new Error('RainViewer frame list unavailable');
    err.code = 'frames';
    throw err;
  }
  const past = ((j.radar && j.radar.past) || []).slice(-NF).map(f => ({ id: f.path.split('/').pop(), time: f.time }));
  if (past.length < 3) { const err = new Error('not enough radar frames'); err.code = 'frames'; throw err; }
  frameCache = { at: Date.now(), list: past };
  return past;
}

/* stitch the whole sequence at once: 6 frames Ã— gridÂ² tiles, fetched through a small pool
   (one round-trip instead of six) and drawn into one canvas per frame */
async function loadMosaic(list, cx, cy, grid, z, onTile) {
  const S = grid * TILE, N = 1 << z;
  const frames = list.map(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return { cv, ctx, ok: 0, fail: 0 };
  });
  const jobs = [];
  for (let fi = 0; fi < list.length; fi++) for (let dy = 0; dy < grid; dy++) for (let dx = 0; dx < grid; dx++) {
    const y = cy + dy;
    jobs.push({ fi, dx, dy, x: cx + dx, y, skip: y < 0 || y >= N });
  }
  const total = jobs.length;
  let done = 0, next = 0, lastErr = null;
  async function pump() {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      const t = jobs[i];
      if (t.skip) { done++; if (onTile) onTile(done, total); continue; }
      try {
        const r = await fetch(tileURL(list[t.fi].id, z, ((t.x % N) + N) % N, t.y),
          typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(9000) } : undefined);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const bm = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        frames[t.fi].ctx.drawImage(bm, t.dx * TILE, t.dy * TILE);
        bm.close();
        frames[t.fi].ok++;
      } catch (e) { frames[t.fi].fail++; lastErr = e; }
      done++;
      if (onTile) onTile(done, total);
    }
  }
  await Promise.all(Array.from({ length: Math.min(12, jobs.length) }, pump));
  const bad = frames.find(f => !f.ok && f.fail);              // every tile of a frame failed: proxy or CORS
  if (bad) {
    const err = new Error('radar tiles unavailable (' + (lastErr && lastErr.message || 'network') + ')');
    err.code = 'tile';
    throw err;
  }
  return frames.map(f => f.ctx.getImageData(0, 0, S, S).data);
}

function decode(rgba, S, keepRGBA) {
  const out = new Uint8Array(S * S);
  let unknown = 0, weak = 0, wet = 0, max = 0;
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const a = rgba[i + 3];
    if (!a) continue;
    const r = rgba[i], gg = rgba[i + 1], b = rgba[i + 2];
    let v = BY_RGB.get((r << 16) | (gg << 8) | b);
    if (v === undefined) {
      if (a < 255) {
        v = greyByAlpha(a, r, gg, b);
        if (v === undefined) { weak++; continue; }
      } else { unknown++; continue; }
    }
    out[p] = v; wet++;
    const d = v - DBZ_BIAS;
    if (d > max) max = d;
  }
  return { dbz: out, unknown, weak, wet, max, rgba: keepRGBA ? rgba : null };
}

/* pick zoom + mosaic size so the forecast patch covers the visible map (2–4 tiles a side) */
function fit(b) {
  if (!b) return { z: DEF_Z, grid: 3 };
  const n = b.getNorth ? b.getNorth() : b.n, s = b.getSouth ? b.getSouth() : b.s;
  const e = b.getEast ? b.getEast() : b.e, w = b.getWest ? b.getWest() : b.w;
  const [x0, y0] = tileXY(n, w, 9), [x1, y1] = tileXY(s, e, 9);
  const vw = Math.abs(x1 - x0), vh = Math.abs(y1 - y0);        // the view, measured in z9 tiles
  /* RainViewer serves radar tiles up to zoom 7 (z8 returns placeholder pixels), so never ask above 7 */
  for (let z = 7; z >= 5; z--) {
    const k = Math.pow(2, 9 - z);
    for (const g of [2, 3, 4]) {
      /* TOL > 1 leaves room for the Mercator stretch: the patch may be a few percent smaller
         than the view at the edges, which the soft border hides */
      if (vw / k <= g * 1.08 && vh / k <= g * 1.08) return { z, grid: g };
    }
  }
  return { z: 5, grid: 4 };
}

/* ---------- forecast ---------- */
const cache = new Map(), inflight = new Map();

async function build(o, key, stage) {
  const grid = clamp(o.grid | 0 || 3, 2, 4), z = clamp(o.z | 0 || DEF_Z, 5, 7);
  const N = 1 << z;
  const [tx, ty] = tileXY(+o.lat, +o.lon, z);
  /* keep the block inside the world: at the antimeridian a wrapped box cannot be described as [west,east] */
  const cx = Math.max(0, Math.min(N - grid, Math.round(tx - grid / 2)));
  const cy = Math.max(0, Math.min(N - grid, Math.round(ty - grid / 2)));
  const S = grid * TILE;

  if (stage) stage('frames');
  const list = await frameList();

  /* dt between radar frames, in minutes (RainViewer: 10) */
  const diffs = [];
  for (let i = 1; i < list.length; i++) diffs.push(list[i].time - list[i - 1].time);
  diffs.sort((a, b) => a - b);
  const dtMin = (diffs[diffs.length >> 1] || 600) / 60;

  const nw = { lat: tileLat(cy, z), lng: (cx / (1 << z)) * 360 - 180 };
  const se = { lat: tileLat(cy + grid, z), lng: ((cx + grid) / (1 << z)) * 360 - 180 };
  const centre = { lat: (nw.lat + se.lat) / 2, lng: (nw.lng + se.lng) / 2 };
  const kmPerPx = 156543.03392 * Math.cos(centre.lat * Math.PI / 180) / Math.pow(2, z) / 1000;
  const last = list[list.length - 1].time;

  const placeLat = isFinite(+o.alertLat) ? +o.alertLat : +o.lat;
  const placeLon = isFinite(+o.alertLon) ? +o.alertLon : +o.lon;
  const req = {
    type: 'nowcast', S, horizon: clamp(o.horizon | 0 || 6, 1, 12), verify: !!o.verify, debug: !!o.debug,
    track: true, placeLat, placeLon, radiusKm: +o.radiusKm || 15, minDbz: +o.minDbz || 35, maxEtaMin: +o.maxEtaMin || 60,
    dtMin, geoZ: z, geoCx: cx, geoCy: cy, geoGrid: grid, wantRaw: !!o.wantRaw, wantPaint: !!o.paint
  };
  const onStage = (st, done, total) => { if (stage) stage(st, done, total); };

  /* mosaic + RGBA → dBZ decode run in the worker (OffscreenCanvas + Rust); without OffscreenCanvas
     the mosaic is built here and its RGBA buffers are transferred — still no JS decode loop */
  const c = await caps();
  let w;
  if (c.offscreen) {
    req.tiles = { ids: list.map(f => f.id), grid, z, cx, cy, S, base: WORKER };
    w = await call(req, onStage);
  } else {
    const mosaic = await loadMosaic(list, cx, cy, grid, z, (done, total) => { if (stage) stage('tiles', done, total); });
    req.rgba = mosaic;
    w = await call(req, onStage, mosaic.map(m => m.buffer));
  }
  /* nothing to track: the worker already decoded the frames and stopped before the optical flow */
  if (w.dry) return { ok: false, why: 'dry', S, z, grid, cx, cy, dtMin, kmPerPx, nw, se, centre, at: Date.now(), ms: 0, tracks: [], alerts: [] };
  if (!w.nValid) return { ok: false, why: 'nomotion', S, z, grid, cx, cy, dtMin, kmPerPx, nw, se, centre, at: Date.now(), ms: w.ms, tracks: [], alerts: [] };
  const damp = w.damp == null ? 1 : w.damp;

  /* step 0 is “now” (the newest radar frame as decoded), then +10 … +60 min.
     `paint` is the frame already painted in the worker (Rust + palette): a PNG Blob when the
     worker has OffscreenCanvas, an RGBA buffer otherwise, or null with the JS engine fallback. */
  const steps = [{ min: 0, time: last, dbz: w.now, paint: w.painted ? w.painted[0] : null }]
    .concat((w.forecast || []).map((d, i) => ({ min: Math.round((i + 1) * dtMin), time: last + (i + 1) * dtMin * 60, dbz: d, paint: w.painted ? w.painted[i + 1] : null })));

  return {
    ok: true, S, z, grid, cx, cy, dtMin, kmPerPx, at: Date.now(),
    nw, se, centre, llBounds: [[se.lat, nw.lng], [nw.lat, se.lng]],
    frames: list.map(f => ({ time: f.time * 1000 })),
    lastTime: last * 1000,
    motion: { u: w.u, v: w.v, gw: w.gw, gh: w.gh, node: w.node, valid: w.valid, gmed: w.gmed, nValid: w.nValid, spread: w.spread },
    damp,
    speed: w.gmed ? Math.hypot(w.gmed[0] * 2 * kmPerPx, w.gmed[1] * 2 * kmPerPx) / (dtMin / 60) * damp : 0,
    bearing: w.gmed ? (Math.atan2(w.gmed[0], -w.gmed[1]) * 180 / Math.PI + 360) % 360 : 0,
    growth: w.growth || 0, growthN: w.growthN || 0,
    model: w.model || 'object', nObj: w.nObj || 0, objGF: w.objGF || 0,
    steps, wet: w.wet / (S * S), max: w.max,
    unknown: w.unknown || 0,
    raw: o.wantRaw && w.raw ? new Uint8ClampedArray(w.raw) : null,
    skill: w.verify || null,
    tracks: w.tracks || [], alerts: w.alerts || [],
    dbg: o.debug && w.verify ? { pred: w.verify.pred, truth: w.verify.truth } : null,
    ms: w.ms
  };
}

function forecast(o) {
  o = o || {};
  const grid = clamp(o.grid | 0 || 3, 2, 4), z = clamp(o.z | 0 || DEF_Z, 5, 7);
  const N = 1 << z, [tx, ty] = tileXY(+o.lat, +o.lon, z);
  const cx = Math.max(0, Math.min(N - grid, Math.round(tx - grid / 2)));
  const cy = Math.max(0, Math.min(N - grid, Math.round(ty - grid / 2)));
  const pk = ((isFinite(+o.alertLat) ? +o.alertLat : +o.lat) || 0).toFixed(2) + ',' + ((isFinite(+o.alertLon) ? +o.alertLon : +o.lon) || 0).toFixed(2);
  const key = z + '/' + cx + '/' + cy + '/' + grid + '/' + clamp(o.horizon | 0 || 6, 1, 12) + '/' + (o.verify ? 1 : 0) + '/' + (o.wantRaw ? 1 : 0) + '/' + (o.paint ? 1 : 0) + '/' + pk;
  const c = cache.get(key);
  if (c && Date.now() - c.at < TTL) return Promise.resolve(c.res);
  if (inflight.has(key)) return inflight.get(key);
  const p = build(o, key, o.onStage)
    .then(res => { cache.set(key, { at: Date.now(), res }); trim(); return res; })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
function trim() {
  if (cache.size <= MAX_CACHE) return;
  let oldest = null;
  for (const [k, v] of cache) if (!oldest || v.at < oldest[1].at) oldest = [k, v];
  if (oldest) cache.delete(oldest[0]);
}

/* ---------- sampling ---------- */
function pxOf(res, lat, lon) {
  const [tx, ty] = tileXY(lat, lon, res.z);
  return [(tx - res.cx) * TILE, (ty - res.cy) * TILE];
}
/* inverse of pxOf for track centroids (L0 = S/2 pixels, so full-res px = 2*x) */
function latLngOf(res, x, y) {
  const N = 1 << res.z, tx = res.cx + (2 * x) / TILE, ty = res.cy + (2 * y) / TILE;
  return [tileLat(ty, res.z), tx / N * 360 - 180];
}
function sampleDZ(dbz, S, x, y) {
  if (x < 0 || y < 0 || x > S - 1 || y > S - 1) return -99;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * S + x0;
  const x1 = x0 < S - 1 ? 1 : 0, y1 = y0 < S - 1 ? 1 : 0;
  /* interpolate on a non-negative scale (dBZ + 10)/10 so the encoded no-echo zero stays zero */
  const f = v => v ? (v - 1) * 0.1 : 0;
  const a = f(dbz[i]), b = f(dbz[i + x1]), c = f(dbz[i + y1 * S]), d = f(dbz[i + y1 * S + x1]);
  const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  return v > 0 ? v * 10 - 10 : -99;
}
function sample(res, lat, lon, step) {
  if (!res || !res.steps || !res.steps[step]) return null;
  const [x, y] = pxOf(res, lat, lon);
  if (x < 0 || y < 0 || x >= res.S || y >= res.S) return null;
  let dbz = sampleDZ(res.steps[step].dbz, res.S, x, y);
  if (dbz < DBZ_MIN) dbz = 0;
  return { dbz, mm: mmh(dbz), x, y };
}
/* â€œat this placeâ€ means a neighbourhood, not one pixel: a rain edge 2 km away is still your rain.
   Max over a disc of Â±km, but only if the echo is more than a speck (â‰¥3 wet pixels). */
function sampleArea(res, lat, lon, step, km) {
  if (!res || !res.steps || !res.steps[step]) return null;
  const [x, y] = pxOf(res, lat, lon);
  if (x < 0 || y < 0 || x >= res.S || y >= res.S) return null;
  const r = Math.max(1, Math.min(5, Math.round((km || 4) / (res.kmPerPx || 1))));
  const dbzArr = res.steps[step].dbz, S = res.S;
  let max = DBZ_MIN - 1, n = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const v = sampleDZ(dbzArr, S, x + dx, y + dy);
    if (v >= DBZ_MIN) { n++; if (v > max) max = v; }
  }
  const dbz = n >= 3 ? Math.max(0, max) : 0;
  return { dbz, mm: mmh(dbz), x, y, r };
}
function rainIn(res, lat, lon) {
  const out = { startMin: null, stopMin: null, peak: 0, wetNow: false, maxMin: res && res.steps ? res.steps[res.steps.length - 1].min : 0 };
  if (!res || !res.steps) return out;
  const wet = mm => mm >= 0.15;
  let first = -1, last = -1;
  for (let i = 0; i < res.steps.length; i++) {
    const s = sampleArea(res, lat, lon, i);
    if (!s) continue;
    out.peak = Math.max(out.peak, s.mm);
    if (wet(s.mm)) { if (first < 0) first = i; last = i; }
  }
  if (first === 0) out.wetNow = true;
  if (first >= 0) out.startMin = res.steps[first].min;
  if (last >= 0 && last < res.steps.length - 1) out.stopMin = res.steps[last + 1].min;
  return out;
}

/* ---------- painting ---------- */
function canvasFrom(dbz, S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), o = img.data;
  const fade = Math.max(4, S * 0.055);
  for (let y = 0; y < S; y++) {
    const edgeY = Math.min(y, S - 1 - y) / fade;
    for (let x = 0; x < S; x++) {
      const v = dbz[y * S + x];
      if (!v) continue;
      const k = (v - 1) * 4;                       // encoded byte 1..76 → palette entry 0..75
      const p = (y * S + x) * 4;
      o[p] = RGBA[k]; o[p + 1] = RGBA[k + 1]; o[p + 2] = RGBA[k + 2];
      const edge = Math.min(edgeY, Math.min(x, S - 1 - x) / fade);
      o[p + 3] = Math.round(RGBA[k + 3] * clamp(edge * 1.35, 0, 1));   // grey returns keep their tile alpha
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
function canvas(res, step) { return canvasFrom(res.steps[step].dbz, res.S); }
/* RGBA buffer painted in Rust → canvas (no JS pixel loop, just a native putImageData copy) */
function canvasFromRGBA(rgba, S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  return cv;
}
function blobURL(cv) {
  return new Promise(res => {
    if (cv.toBlob) cv.toBlob(b => res(b ? URL.createObjectURL(b) : ''), 'image/png');
    else res(cv.toDataURL('image/png'));
  });
}
/* object URL for a forecast frame: the worker's PNG blob when available, else its RGBA buffer
   through a canvas, else the legacy JS paint loop (only when the JS engine handled the forecast) */
async function frameURL(res, step) {
  const st = res && res.steps && res.steps[step];
  if (!st) return '';
  const p = st.paint;
  if (p && typeof Blob !== 'undefined' && p instanceof Blob) {
    try { const u = URL.createObjectURL(p); st.paint = null; return u; } catch (e) {}
  }
  if (p && p.length) { st.paint = null; return blobURL(canvasFromRGBA(p, res.S)); }
  return blobURL(canvasFrom(st.dbz, res.S));
}

const NC = {
  palette: PALETTE, mmh, tileXY, tileLat, decode, forecast, fit, sample, sampleArea, rainIn, canvas, canvasFrom, canvasFromRGBA, frameURL, blobURL, pxOf, latLngOf,
  DBZ_MIN, DBZ_MAX, DBZ_BIAS, TILE, WURL
};
g.NC = NC;
})(typeof window !== 'undefined' ? window : globalThis);

