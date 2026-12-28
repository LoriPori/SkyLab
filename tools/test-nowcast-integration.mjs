/* Skylab · tools/test-nowcast-integration.mjs — end-to-end test of js/nowcast.js ↔ js/nowcast_worker.js.
   Usage: node tools/test-nowcast-integration.mjs
   Wires NC.forecast() to the real worker script (VM contexts + a fake Worker), with the wasm loaded from
   disk and a stubbed tile fetch. Checks the OffscreenCanvas path (main thread has no document at all),
   the transferred-RGBA fallback path, and the dry short-circuit. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
function assert(c, msg) { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }
const wasmBytes = readFileSync(join(ROOT, 'js', 'nowcast_wasm.wasm'));
const workerSrc = readFileSync(join(ROOT, 'js', 'nowcast_worker.js'), 'utf8');
const nowcastSrc = readFileSync(join(ROOT, 'js', 'nowcast.js'), 'utf8');
const BASE_GLOBALS = { console, Math, Map, Float32Array, Uint8Array, Uint8ClampedArray, Int32Array, Array, Object, Number, String, Error, Promise, WebAssembly, performance, URL, AbortSignal, setTimeout, clearTimeout, parseInt, isFinite, isNaN, JSON, Date };

const RV = { radar: { past: Array.from({ length: 6 }, (_, i) => ({ time: 1700000000 + i * 600, path: '/v2/radar/abc' + i })) } };

function makeWorkerCtx(toMain, opts) {
  const fail = !!(opts && opts.fail);
  class RealCanvas {
    constructor(w, h) { this.width = w; this.height = h; this.__px = new Uint8ClampedArray(w * h * 4); }
    getContext() {
      const self = this;
      return {
        imageSmoothingEnabled: true,
        drawImage(bm, dx, dy) {
          if (fail) return;
          /* a 80×80 rain block moving 10 px east per frame (frame index from the tile id abcN) — real
             texture + motion for the optical flow, rest of the tile transparent */
          const m = /abc(\d+)/.exec((bm && bm.url) || ''), fi = m ? +m[1] : 0;
          const x0 = dx + 60 + fi * 10, y0 = dy + 100, x1 = Math.min(dx + 256, x0 + 80), y1 = Math.min(dy + 256, y0 + 80);
          for (let y = y0; y < y1 && y < self.height; y++) for (let x = x0; x < x1 && x < self.width; x++) {
            const o = (y * self.width + x) * 4;
            self.__px[o] = 0x88; self.__px[o + 1] = 0xdd; self.__px[o + 2] = 0xee; self.__px[o + 3] = 0xff;
          }
        },
        getImageData() { return { data: self.__px }; }
      };
    }
  }
  const ctx = Object.assign({}, BASE_GLOBALS, {
    location: { href: 'https://example.test/js/nowcast_worker.js' },
    fetch: async url => {
      const u = String(url);
      if (u.endsWith('nowcast_wasm.wasm')) return { ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength) };
      if (u.includes('/rv/')) return { ok: true, status: 200, blob: async () => ({ url: u }) };
      return { ok: false, status: 404 };
    },
    createImageBitmap: async blob => ({ url: blob.url, close() {} }),
    postMessage: (m, t) => toMain(m, t)
  });
  if (opts && opts.offscreen) ctx.OffscreenCanvas = RealCanvas;
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(workerSrc, ctx);
  return ctx;
}

function makeMain(opts) {
  const seen = [], stages = [];
  let worker = null;
  class FakeWorker {
    constructor() { worker = this; this.wctx = makeWorkerCtx((m) => { if (worker.onmessage) worker.onmessage({ data: m }); }, opts); }
    postMessage(m) { seen.push(m); this.wctx.onmessage({ data: m }); }
    terminate() {}
  }
  const ctx = Object.assign({}, BASE_GLOBALS, {
    Worker: FakeWorker,
    fetch: async url => {
      const u = String(url);
      if (u.includes('weather-maps.json')) return { ok: true, json: async () => RV };
      if (u.includes('/rv/')) return { ok: true, status: 200, blob: async () => ({ url: u }) };
      return { ok: false, status: 404 };
    },
    createImageBitmap: async blob => ({ url: blob.url, close() {} }),
    requestAnimationFrame: () => 0
  });
  if (opts && opts.mainCanvas) {
    ctx.document = {
      currentScript: { src: 'https://example.test/js/nowcast.js' },
      createElement() {
        const cv = { width: 0, height: 0, __px: null };
        cv.getContext = () => {
          cv.__px = cv.__px && cv.__px.length === cv.width * cv.height * 4 ? cv.__px : new Uint8ClampedArray(cv.width * cv.height * 4);
          return {
            imageSmoothingEnabled: true,
            drawImage(bm, dx, dy) {
              const m = /abc(\d+)/.exec((bm && bm.url) || ''), fi = m ? +m[1] : 0;
              const x0 = dx + 60 + fi * 10, y0 = dy + 100, x1 = Math.min(dx + 256, x0 + 80), y1 = Math.min(dy + 256, y0 + 80);
              for (let y = y0; y < y1 && y < cv.height; y++) for (let x = x0; x < x1 && x < cv.width; x++) {
                const o = (y * cv.width + x) * 4;
                cv.__px[o] = 0x88; cv.__px[o + 1] = 0xdd; cv.__px[o + 2] = 0xee; cv.__px[o + 3] = 0xff;
              }
            },
            getImageData(x, y, w, h) { return { data: cv.__px.slice(0, w * h * 4) }; }
          };
        };
        return cv;
      }
    };
  }
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(nowcastSrc, ctx);
  return { ctx, NC: ctx.NC, seen, stages };
}

/* A: OffscreenCanvas path — the main context has no `document` at all, so any main-thread canvas
   work (loadMosaic/decode) would throw */
const A = makeMain({ offscreen: true });
assert(typeof A.ctx.document === 'undefined', 'main context has no document (no main-thread canvas possible)');
const ra = await A.NC.forecast({ lat: 38.72, lon: -9.14, grid: 2, z: 7, horizon: 2, verify: false, paint: true, onStage: (s, a, b) => A.stages.push([s, a, b]) });
assert(ra.ok === true, `offscreen path: forecast ok (${ra.ok ? 'ok' : ra.why})`);
assert(ra.S === 512 && ra.steps.length === 3, `offscreen path: steps = now + 2 forecast (S ${ra.S}, steps ${ra.steps.length})`);
assert(ra.steps.every(s => s.paint instanceof Uint8ClampedArray && s.paint.length === 512 * 512 * 4), 'offscreen path: every step carries the Rust-painted RGBA frame');
const wetPx = ra.steps[0].dbz.reduce((a, v) => a + (v === 26 ? 1 : 0), 0);
assert(ra.steps[0].dbz instanceof Uint8Array && ra.steps[0].dbz.length === 512 * 512 && wetPx > 0 && wetPx < 512 * 512, `step 0 is the decoded newest frame (${wetPx} wet px)`);
assert(Math.abs(ra.wet - wetPx / (512 * 512)) < 1e-9 && ra.max === 15 && ra.unknown === 0, `decode summary carried (wet ${ra.wet.toFixed(4)}, max ${ra.max}, unknown ${ra.unknown})`);
assert(ra.motion && ra.motion.nValid > 0, `optical flow ran (nValid ${ra.motion && ra.motion.nValid})`);
assert(Array.isArray(ra.tracks) && Array.isArray(ra.alerts), 'tracks/alerts arrays present');
assert(A.seen[0].type === 'caps' && A.seen[1].tiles && !A.seen[1].rgba, 'main sent caps then a tiles request (no RGBA upload)');
assert(A.seen[1].wantPaint === true, 'radar requests painted forecast frames');
assert(A.seen[1].tiles.ids.length === 6 && A.seen[1].tiles.base && A.seen[1].tiles.grid === 2, 'tile spec carries ids/grid/base');
const st = A.stages.map(x => x[0]);
assert(st[0] === 'frames' && st.includes('tiles') && st[st.length - 1] === 'flow', `stage sequence frames → tiles → flow (${st.join(',')})`);
assert(A.stages.some(x => x[0] === 'tiles' && x[1] > 0 && x[2] === 6 * 4), 'tile progress forwarded to the caller');
assert(ra.raw === null, 'raw stays null unless wantRaw is set');

/* B: fallback path — worker has no OffscreenCanvas → main builds the mosaic and transfers RGBA */
const B = makeMain({ offscreen: false, mainCanvas: true });
const rb = await B.NC.forecast({ lat: 38.72, lon: -9.14, grid: 2, z: 7, horizon: 2, verify: false, paint: true });
assert(rb.ok === true, `fallback path: forecast ok (${rb.ok ? 'ok' : rb.why})`);
assert(B.seen[0].type === 'caps' && B.seen[1].rgba && B.seen[1].rgba.length === 6 && !B.seen[1].tiles, 'fallback sent RGBA frames, no tile spec');
const wetPx2 = rb.steps[0].dbz.reduce((a, v) => a + (v === 26 ? 1 : 0), 0);
assert(wetPx2 === wetPx && rb.wet === ra.wet && rb.max === 15, `fallback decode matches the offscreen path (${wetPx2} wet px)`);

/* C: dry frames (tiles arrive but paint nothing) → ok:false, why:'dry', empty tracks/alerts */
const C = makeMain({ offscreen: true, fail: true });
const rc = await C.NC.forecast({ lat: 38.72, lon: -9.14, grid: 2, z: 7, horizon: 2, verify: false });
assert(rc.ok === false && rc.why === 'dry' && Array.isArray(rc.tracks) && rc.tracks.length === 0, `dry short-circuit keeps the result shape (why ${rc.why})`);

console.log(process.exitCode ? 'FAILED' : 'all nowcast integration checks passed');
