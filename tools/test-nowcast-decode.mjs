/* Skylab · tools/test-nowcast-decode.mjs — Node parity test for skylab_decode_frames (ABI 3) and
   skylab_paint_frames (ABI 4).
   Usage: node tools/test-nowcast-decode.mjs
   Compares the Rust/wasm RGBA → dBZ decode against the reference JS decode() in js/nowcast.js
   (loaded in a VM context) on palette frames, canvas-premultiply jitter, noise and the stats, and
   compares the Rust frame painter against the reference canvasFrom() pixel loop. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const { instance } = await WebAssembly.instantiate(readFileSync(join(ROOT, 'js', 'nowcast_wasm.wasm')), {
  env: { now: () => Date.now() }
});
const ex = instance.exports;
function assert(c, msg) { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }

/* reference decoder: js/nowcast.js exposes NC.decode / NC.palette */
const ctx = { console, Math, Map, Uint8Array, Uint8ClampedArray, Float32Array, Array, Object, Number, parseInt, isFinite, Date, Promise, URL, setTimeout };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(ROOT, 'js', 'nowcast.js'), 'utf8'), ctx);
const NC = ctx.NC;
assert(!!NC && typeof NC.decode === 'function' && NC.palette.length === 76, 'reference NC.decode loaded (76 palette entries)');

const S = 128, P = S * S;
const hex = h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];

/* deterministic PRNG so failures are reproducible */
let seed = 0x1234567;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed >>> 8; };

/* frame 0: every palette entry in a 10×8 grid of 12×12 blocks (rest transparent) */
const f0 = new Uint8ClampedArray(P * 4);
NC.palette.forEach((h, i) => {
  const [r, g, b, a] = hex(h), x0 = (i % 10) * 12 + 2, y0 = Math.floor(i / 10) * 14 + 2;
  for (let y = y0; y < y0 + 12; y++) for (let x = x0; x < x0 + 12; x++) {
    const o = (y * S + x) * 4; f0[o] = r; f0[o + 1] = g; f0[o + 2] = b; f0[o + 3] = a;
  }
});

/* frame 1: canvas premultiply jitter on the grey entries + opaque unknowns + weak semi-transparent + noise */
const f1 = new Uint8ClampedArray(P * 4);
const grey = NC.palette.slice(0, 25).map(hex);
for (let i = 0; i < 25; i++) {
  const [r, g, b, a] = grey[i];
  for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) {
    const o = ((20 + dy) * S + 30 + i * 4 + dx) * 4;
    const j = () => (rnd() % 7) - 3;
    f1[o] = Math.max(0, Math.min(255, r + j())); f1[o + 1] = Math.max(0, Math.min(255, g + j()));
    f1[o + 2] = Math.max(0, Math.min(255, b + j())); f1[o + 3] = Math.max(0, Math.min(255, a + ((rnd() % 5) - 2)));
  }
}
for (let k = 0; k < 4000; k++) {
  const o = (rnd() % P) * 4, mode = rnd() % 4;
  if (mode === 0) { f1[o] = 1 + rnd() % 255; f1[o + 1] = 2; f1[o + 2] = 3; f1[o + 3] = 255; }          // opaque unknown
  else if (mode === 1) { f1[o] = 9; f1[o + 1] = 9; f1[o + 2] = 9; f1[o + 3] = 1 + rnd() % 250; }     // weak semi-transparent
  else if (mode === 2) { f1[o + 3] = 0; }                                                             // transparent
  else { const [r, g, b, a] = hex(NC.palette[rnd() % 76]); f1[o] = r; f1[o + 1] = g; f1[o + 2] = b; f1[o + 3] = a; }
}

/* frame 2: pure random RGBA */
const f2 = new Uint8ClampedArray(P * 4);
for (let i = 0; i < f2.length; i++) f2[i] = rnd() & 255;

const frames = [f0, f1, f2];
const ref = frames.map(f => NC.decode(f, S, false));

/* wasm decode: all frames in one call */
const n = frames.length, rgbaBytes = n * P * 4;
const rgbaPtr = ex.skylab_alloc(rgbaBytes), outPtr = ex.skylab_alloc(n * P), statsPtr = ex.skylab_alloc(n * 16);
try {
  const mem = new Uint8Array(ex.memory.buffer, rgbaPtr, rgbaBytes);
  frames.forEach((f, k) => mem.set(f, k * P * 4));
  /* the wasm allocator hands out uninitialised memory: dirty the output first, decode must overwrite it all */
  new Uint8Array(ex.memory.buffer, outPtr, n * P).fill(0xee);
  const rc = ex.skylab_decode_frames(rgbaPtr, S, n, outPtr, statsPtr);
  assert(rc === 0, `skylab_decode_frames returns 0 (${rc})`);
  const out = new Uint8Array(ex.memory.buffer, outPtr, n * P);
  const st = new Float32Array(ex.memory.buffer, statsPtr, n * 4);
  const names = ['palette', 'jitter/unknown/weak', 'noise'];
  for (let k = 0; k < n; k++) {
    const got = out.subarray(k * P, (k + 1) * P), want = ref[k];
    let diff = 0;
    for (let i = 0; i < P; i++) if (got[i] !== want.dbz[i]) diff++;
    assert(diff === 0, `frame ${k} (${names[k]}): bytes identical to JS decode (${diff} diffs)`);
    assert(st[k * 4] === want.wet && st[k * 4 + 1] === want.unknown && st[k * 4 + 2] === want.weak && st[k * 4 + 3] === want.max,
      `frame ${k} stats match (wet ${st[k * 4]}/${want.wet}, unknown ${st[k * 4 + 1]}/${want.unknown}, weak ${st[k * 4 + 2]}/${want.weak}, max ${st[k * 4 + 3]}/${want.max})`);
  }
  /* single-frame call into an offset (the worker decodes one frame at a time) */
  const one = ex.skylab_alloc(P);
  try {
    new Uint8Array(ex.memory.buffer, rgbaPtr, P * 4).set(f1);
    new Uint8Array(ex.memory.buffer, one, P).fill(0xee);
    const rc2 = ex.skylab_decode_frames(rgbaPtr, S, 1, one, 0);
    const got = new Uint8Array(ex.memory.buffer, one, P);
    let diff = 0; for (let i = 0; i < P; i++) if (got[i] !== ref[1].dbz[i]) diff++;
    assert(rc2 === 0 && diff === 0, `single-frame call with stats_ptr=0 decodes identically (${diff} diffs)`);
  } finally { ex.skylab_free(one, P); }
  assert(ex.skylab_abi() === 4, 'ABI version is 4');

  /* ---- skylab_paint_frames parity with the reference canvasFrom() loop ---- */
  const palRgba = NC.palette.map(hex);
  function refPaint(dbz, S) {
    const out = new Uint8ClampedArray(S * S * 4), fade = Math.max(4, S * 0.055);
    for (let y = 0; y < S; y++) {
      const edgeY = Math.min(y, S - 1 - y) / fade;
      for (let x = 0; x < S; x++) {
        const v = dbz[y * S + x];
        if (!v) continue;
        const [r, g, b, a] = palRgba[v - 1], p = (y * S + x) * 4;
        out[p] = r; out[p + 1] = g; out[p + 2] = b;
        const edge = Math.min(edgeY, Math.min(x, S - 1 - x) / fade);
        out[p + 3] = Math.round(a * Math.min(1, Math.max(0, edge * 1.35)));
      }
    }
    return out;
  }
  const paintIn = [ref[0].dbz, ref[1].dbz, ref[2].dbz];
  const pInPtr = ex.skylab_alloc(n * P), pOutPtr = ex.skylab_alloc(n * P * 4);
  try {
    const pm = new Uint8Array(ex.memory.buffer, pInPtr, n * P);
    paintIn.forEach((f, k) => pm.set(f, k * P));
    /* dirty the output first: paint must overwrite every byte, including transparent pixels */
    new Uint8Array(ex.memory.buffer, pOutPtr, n * P * 4).fill(0xee);
    const rp = ex.skylab_paint_frames(pInPtr, S, n, pOutPtr);
    assert(rp === 0, `skylab_paint_frames returns 0 (${rp})`);
    const got = new Uint8Array(ex.memory.buffer, pOutPtr, n * P * 4);
    for (let k = 0; k < n; k++) {
      const want = refPaint(paintIn[k], S);
      let diff = 0;
      for (let i = 0; i < P * 4; i++) if (got[k * P * 4 + i] !== want[i]) diff++;
      assert(diff === 0, `paint frame ${k} (${names[k]}): RGBA identical to reference canvasFrom (${diff} diffs)`);
    }
  } finally {
    ex.skylab_free(pInPtr, n * P); ex.skylab_free(pOutPtr, n * P * 4);
  }
} finally {
  ex.skylab_free(rgbaPtr, rgbaBytes); ex.skylab_free(outPtr, n * P); ex.skylab_free(statsPtr, n * 16);
}
console.log(process.exitCode ? 'FAILED' : 'all decode parity checks passed');
