/* Skylab · tools/test-nowcast-worker.mjs — Node test for the ABI-4 worker pipeline.
   Usage: node tools/test-nowcast-worker.mjs
   Loads js/nowcast_worker.js in a VM context with a fetch stub for the wasm, then checks:
     · caps reply
     · RGBA frames (transferred path) are decoded in wasm and handed straight to skylab_nowcast
     · the forecast is byte-identical to the legacy pre-encoded frames path
     · the reply carries painted forecast frames (Rust skylab_paint_frames) matching the JS reference
     · dry newest frame short-circuits to {dry:true}
     · the reply carries now / wet / max / unknown / raw */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
function assert(c, msg) { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }

/* reference palette + decoder from js/nowcast.js */
const refCtx = { console, Math, Map, Uint8Array, Uint8ClampedArray, Float32Array, Array, Object, Number, parseInt, isFinite, Date, Promise, URL, setTimeout };
refCtx.window = refCtx; refCtx.globalThis = refCtx;
vm.createContext(refCtx);
vm.runInContext(readFileSync(join(ROOT, 'js', 'nowcast.js'), 'utf8'), refCtx);
const NC = refCtx.NC;

const S = 256, P = S * S, n = 6, horizon = 6;
const Z = 7, CX = 60, CY = 30, GRID = 1;
const enc = dbz => Math.max(0, Math.min(76, Math.round(dbz + 11)));
const hex = h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
const PAL = NC.palette.map(hex);

/* moving cell, 6 px per frame east, rendered as RGBA (palette colour + alpha, transparent outside) */
function makeRgba(cellAt) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const f = new Uint8ClampedArray(P * 4), c = cellAt(k);
    if (c) {
      const [cx, cy, r, dbz] = c, v = enc(dbz), [pr, pg, pb, pa] = PAL[v - 1];
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { const o = (y * S + x) * 4; f[o] = pr; f[o + 1] = pg; f[o + 2] = pb; f[o + 3] = pa; }
    }
    out.push(f);
  }
  return out;
}
const cellAt = k => [60 + k * 6, 110, 14, 48];
const rgbaFrames = makeRgba(cellAt);
const dbzFrames = rgbaFrames.map(f => NC.decode(f, S, false).dbz);

/* worker context */
const replies = [];
const wasmBytes = readFileSync(join(ROOT, 'js', 'nowcast_wasm.wasm'));
const wctx = {
  console, Math, Map, Float32Array, Uint8Array, Uint8ClampedArray, Int32Array, Array, Object, Number, String, Error, Promise,
  WebAssembly, performance, URL, AbortSignal, setTimeout, clearTimeout, parseInt, isFinite, isNaN, JSON,
  location: { href: 'https://example.test/js/nowcast_worker.js' },
  fetch: async url => {
    if (String(url).endsWith('nowcast_wasm.wasm')) return { ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength) };
    return { ok: false, status: 404 };
  },
  postMessage: (m, transfer) => { replies.push({ m, transfer: transfer || [] }); }
};
wctx.self = wctx; wctx.globalThis = wctx;
vm.createContext(wctx);
vm.runInContext(readFileSync(join(ROOT, 'js', 'nowcast_worker.js'), 'utf8'), wctx);

let seq = 1;
function send(msg) {
  const id = seq++;
  const before = replies.length;
  wctx.onmessage({ data: Object.assign({}, msg, { id }) });
  return new Promise((res, rej) => {
    const t0 = Date.now();
    const poll = () => {
      const hit = replies.slice(before).find(r => r.m && r.m.id === id && r.m.type !== 'stage');
      if (hit) return res(Object.assign(hit.m, { __transfer: hit.transfer }));
      if (Date.now() - t0 > 20000) return rej(new Error('worker reply timeout'));
      setTimeout(poll, 5);
    };
    poll();
  });
}

/* caps */
const c = await send({ type: 'caps' });
assert(c.offscreen === false, `caps reports offscreen=false without OffscreenCanvas (${c.offscreen})`);

const common = {
  type: 'nowcast', S, horizon, verify: true, track: true, wantPaint: true, placeLat: 38.72, placeLon: -9.14,
  radiusKm: 15, minDbz: 35, maxEtaMin: 60, dtMin: 10, geoZ: Z, geoCx: CX, geoCy: CY, geoGrid: GRID
};

/* A: RGBA frames (transferred path) */
const a = await send(Object.assign({}, common, { rgba: rgbaFrames, wantRaw: true }));
assert(!a.error, `rgba path replies without error (${a.error || 'ok'})`);
assert(a.now instanceof Uint8Array && a.now.length === P, `reply carries decoded newest frame (${a.now && a.now.length})`);
let same = 0; for (let i = 0; i < P; i++) if (a.now[i] === dbzFrames[n - 1][i]) same++;
assert(same === P, `now equals the reference decode of the newest frame (${same}/${P})`);
const refLast = NC.decode(rgbaFrames[n - 1], S, false);
assert(a.wet === refLast.wet && a.max === refLast.max && a.unknown === 0, `decode stats carried (wet ${a.wet}/${refLast.wet}, max ${a.max}/${refLast.max}, unknown ${a.unknown})`);
assert(a.raw && a.raw.byteLength === P * 4, `raw RGBA of the newest frame returned when wantRaw (${a.raw && a.raw.byteLength})`);
assert(a.forecast && a.forecast.length === horizon && a.forecast[0].length === P, `forecast frames returned (${a.forecast && a.forecast.length})`);
assert(a.tracks && a.tracks.length === 1 && Array.isArray(a.alerts), `tracking ran (tracks ${a.tracks && a.tracks.length}, alerts ${a.alerts && a.alerts.length})`);
assert(a.__transfer && a.__transfer.length >= horizon + 1, `reply transfers the result buffers (${a.__transfer && a.__transfer.length})`);

/* painted frames: Rust skylab_paint_frames vs the reference canvasFrom() pixel loop */
function refPaint(dbz, S) {
  const out = new Uint8ClampedArray(S * S * 4), fade = Math.max(4, S * 0.055);
  for (let y = 0; y < S; y++) {
    const edgeY = Math.min(y, S - 1 - y) / fade;
    for (let x = 0; x < S; x++) {
      const v = dbz[y * S + x];
      if (!v) continue;
      const [r, g, b, al] = PAL[v - 1], p = (y * S + x) * 4;
      out[p] = r; out[p + 1] = g; out[p + 2] = b;
      const edge = Math.min(edgeY, Math.min(x, S - 1 - x) / fade);
      out[p + 3] = Math.round(al * Math.min(1, Math.max(0, edge * 1.35)));
    }
  }
  return out;
}
assert(Array.isArray(a.painted) && a.painted.length === horizon + 1, `reply carries painted frames for now + horizon (${a.painted && a.painted.length})`);
if (Array.isArray(a.painted)) {
  const p0 = refPaint(a.now, S);
  let d0 = 0; for (let i = 0; i < P * 4; i++) if (a.painted[0][i] !== p0[i]) d0++;
  assert(a.painted[0] instanceof Uint8ClampedArray && a.painted[0].length === P * 4 && d0 === 0, `painted[0] matches reference paint of the newest frame (${d0} diffs)`);
  const p1 = refPaint(a.forecast[0], S);
  let d1 = 0; for (let i = 0; i < P * 4; i++) if (a.painted[1][i] !== p1[i]) d1++;
  assert(d1 === 0, `painted[1] matches reference paint of forecast step 1 (${d1} diffs)`);
  assert(a.__transfer.filter(b => b === a.painted[0].buffer || b === a.painted[1].buffer).length === 2, 'painted RGBA buffers are transferred, not copied');
}

/* B: legacy pre-encoded frames path → identical forecast */
const b = await send(Object.assign({}, common, { frames: dbzFrames }));
assert(!b.error, `legacy frames path replies without error (${b.error || 'ok'})`);
let fd = 0; for (let k = 0; k < horizon; k++) for (let i = 0; i < P; i++) if (a.forecast[k][i] !== b.forecast[k][i]) fd++;
assert(fd === 0, `forecast byte-identical between rgba (wasm decode) and pre-encoded paths (${fd} diffs)`);
assert(a.nValid === b.nValid && a.model === b.model, `motion stats agree (nValid ${a.nValid}/${b.nValid}, model ${a.model}/${b.model})`);
assert(JSON.stringify(a.tracks) === JSON.stringify(b.tracks), 'tracks agree between the two paths');

/* C: dry newest frame → short-circuit */
const dryFrames = rgbaFrames.map((f, k) => k === n - 1 ? new Uint8ClampedArray(P * 4) : f);
const d = await send(Object.assign({}, common, { rgba: dryFrames }));
assert(d.dry === true && !d.forecast, `dry newest frame short-circuits to {dry:true} (dry=${d.dry})`);
assert(!d.painted, 'dry short-circuit skips frame painting');

assert(!replies.some(r => r.m && r.m.error), 'no worker error replies');

/* ---------- E: worker-side mosaic (OffscreenCanvas path) with stubbed canvas/bitmap ---------- */
function makeStubWorker(failAll) {
  const out = [];
  /* minimal OffscreenCanvas: drawImage paints the palette colour 0x88ddeeff over the tile rect */
  class RealCanvas {
    constructor(w, h) { this.width = w; this.height = h; this.__px = new Uint8ClampedArray(w * h * 4); }
    async convertToBlob() { return { blobSize: 1, w: this.width }; }
    getContext() {
      const self = this;
      return {
        imageSmoothingEnabled: true,
        putImageData(img) { self.__px.set(img.data); },
        drawImage(bm, dx, dy) {
          if (failAll) return;
          for (let y = dy; y < dy + 256 && y < self.height; y++) for (let x = dx; x < dx + 256 && x < self.width; x++) {
            const o = (y * self.width + x) * 4;
            self.__px[o] = 0x88; self.__px[o + 1] = 0xdd; self.__px[o + 2] = 0xee; self.__px[o + 3] = 0xff;
          }
        },
        getImageData() { return { data: self.__px }; }
      };
    }
  }
  class StubImageData { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } }
  const ctx = {
    console, Math, Map, Float32Array, Uint8Array, Uint8ClampedArray, Int32Array, Array, Object, Number, String, Error, Promise,
    WebAssembly, performance, URL, AbortSignal, setTimeout, clearTimeout, parseInt, isFinite, isNaN, JSON,
    OffscreenCanvas: RealCanvas, ImageData: StubImageData,
    createImageBitmap: async blob => ({ url: blob.url, close() {} }),
    location: { href: 'https://example.test/js/nowcast_worker.js' },
    fetch: async url => {
      const u = String(url);
      if (u.endsWith('nowcast_wasm.wasm')) return { ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength) };
      if (u.includes('/rv/')) return failAll ? { ok: false, status: 500 } : { ok: true, status: 200, blob: async () => ({ url: u }) };
      return { ok: false, status: 404 };
    },
    postMessage: (m, transfer) => { out.push({ m, transfer: transfer || [] }); }
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, 'js', 'nowcast_worker.js'), 'utf8'), ctx);
  let s = 100;
  const send = msg => {
    const id = s++, before = out.length;
    ctx.onmessage({ data: Object.assign({}, msg, { id }) });
    return new Promise((res, rej) => {
      const t0 = Date.now();
      const poll = () => {
        const hit = out.slice(before).find(r => r.m && r.m.id === id && r.m.type !== 'stage');
        if (hit) return res(Object.assign(hit.m, { __transfer: hit.transfer }));
        if (Date.now() - t0 > 20000) return rej(new Error('stub worker timeout'));
        setTimeout(poll, 5);
      };
      poll();
    });
  };
  return { send, out };
}

const sw = makeStubWorker(false);
const sc = await sw.send({ type: 'caps' });
assert(sc.offscreen === true, `caps reports offscreen=true with OffscreenCanvas (${sc.offscreen})`);

const G = 2, Zs = 1, Sz = G * 256;
const tileReply = await sw.send({
  type: 'nowcast', S: Sz, horizon: 3, verify: false, track: false, dtMin: 10, wantPaint: true,
  geoZ: Zs, geoCx: 1, geoCy: 1, geoGrid: G, wantRaw: false,
  tiles: { ids: ['f0', 'f1', 'f2', 'f3'], grid: G, z: Zs, cx: 1, cy: 1, S: Sz, base: 'https://example.test' }
});
assert(Array.isArray(tileReply.painted) && tileReply.painted.length === 4 && tileReply.painted.every(b => b && b.blobSize === 1),
  `offscreen worker encodes painted frames as PNG blobs (${tileReply.painted && tileReply.painted.length})`);
assert(!tileReply.__transfer.some(b => b && b.byteLength === Sz * Sz * 4), 'blob path does not transfer RGBA buffers');
assert(!tileReply.error, `worker-side mosaic replies without error (${tileReply.error || 'ok'})`);
assert(tileReply.now instanceof Uint8Array && tileReply.now.length === Sz * Sz, `mosaic reply carries the decoded frame (${tileReply.now && tileReply.now.length})`);
/* z=1 has 2 tile rows; cy=1 + grid=2 asks for y=1 (drawn) and y=2 (out of world → skipped), so the
   top half of the mosaic is rain (0x88ddeeff → entry 26) and the bottom half stays transparent */
let top26 = true, bot0 = true;
for (let y = 0; y < Sz; y++) for (let x = 0; x < Sz; x++) {
  const v = tileReply.now[y * Sz + x];
  if (y < 256 ? v !== 26 : v !== 0) { if (y < 256) top26 = false; else bot0 = false; }
}
assert(top26, 'top tile row decoded to palette entry 26 (0x88ddeeff)');
assert(bot0, 'skipped out-of-world tile row stays transparent');
assert(tileReply.wet === Sz * 256, `wet count covers the drawn row only (${tileReply.wet}/${Sz * 256})`);
const stages = sw.out.filter(r => r.m && r.m.type === 'stage' && r.m.stage === 'tiles');
assert(stages.length === 4 * G * G, `tile progress messages posted for every job incl. skipped rows (${stages.length}/${4 * G * G})`);
assert(stages.every(r => r.m.total === 4 * G * G) && stages.some(r => r.m.done === 4 * G * G), 'progress messages carry done/total up to completion');
const flowIdx = sw.out.findIndex(r => r.m && r.m.type === 'stage' && r.m.stage === 'flow');
assert(flowIdx >= 0 && sw.out.slice(flowIdx + 1).some(r => r.m && r.m.forecast), 'flow stage precedes the nowcast reply');

const failW = makeStubWorker(true);
const bad = await failW.send({
  type: 'nowcast', S: Sz, horizon: 3, verify: false, track: false,
  tiles: { ids: ['f0', 'f1', 'f2', 'f3'], grid: G, z: Zs, cx: 1, cy: 1, S: Sz, base: 'https://example.test' }
});
assert(bad.error && /radar tiles unavailable/.test(bad.error), `all tiles failing surfaces the tile error (${bad.error})`);

console.log(process.exitCode ? 'FAILED' : 'all worker pipeline checks passed');
