/* Skylab · tools/test-storm-server.mjs — Node tests for server-side storm push (Plan 4 Phase 2).
   Usage: node tools/test-storm-server.mjs
   Covers:
     · cloudflare/nowcast_wasm.wasm is byte-identical to js/nowcast_wasm.wasm
     · decodePng() against synthetic PNGs covering every filter type and RGB/RGBA colour types
     · runStormPush() end-to-end: synthetic moving rain cell in PNG tiles → mosaic → wasm decode →
       Rust tracker → D1 push_storm_seen cooldown → localized Web Push payload (EN/PT) */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import vm from 'node:vm';
import {
  decodePng, createStormEngine, stormBlock, stormBlocks, composeStormAlert,
  fetchStormMeta, fetchStormFrames, runStormPush, STORM_COOLDOWN_MS, STORM_TILE
} from '../cloudflare/storm.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
function assert(c, msg) { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); }

/* ---------- wasm copy parity ---------- */
const wasmA = readFileSync(join(ROOT, 'js', 'nowcast_wasm.wasm'));
const wasmB = readFileSync(join(ROOT, 'cloudflare', 'nowcast_wasm.wasm'));
assert(wasmA.equals(wasmB), 'cloudflare/nowcast_wasm.wasm matches js/nowcast_wasm.wasm byte for byte');

/* ---------- tiny PNG encoder for fixtures ---------- */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function encodePng(width, height, rgba, colorType = 6, filterCycle = [0, 1, 2, 3, 4]) {
  const bpp = colorType === 6 ? 4 : 3, stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height), prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const ft = filterCycle[y % filterCycle.length];
    raw[y * (stride + 1)] = ft;
    for (let x = 0; x < width; x++) for (let c = 0; c < bpp; c++) cur[x * bpp + c] = rgba[(y * width + x) * 4 + c];
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = cur[i];
      if (ft === 1) v -= a;
      else if (ft === 2) v -= b;
      else if (ft === 3) v -= (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v -= pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      raw[y * (stride + 1) + 1 + i] = v & 255;
    }
    cur.copy(prev);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const t = Buffer.from(type, 'latin1');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------- decodePng tests ---------- */
{
  const W = 37, H = 23;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = (i * 7) & 255; rgba[i * 4 + 1] = (i * 13) & 255; rgba[i * 4 + 2] = (i * 29) & 255; rgba[i * 4 + 3] = (i * 3) & 255; }
  const dec6 = await decodePng(encodePng(W, H, rgba, 6, [0, 1, 2, 3, 4]));
  let diff6 = 0;
  for (let i = 0; i < rgba.length; i++) if (dec6.rgba[i] !== rgba[i]) diff6++;
  assert(dec6.width === W && dec6.height === H && diff6 === 0, `decodePng: RGBA with all 5 filter types round-trips (${diff6} diffs)`);
  const dec2 = await decodePng(encodePng(W, H, rgba, 2, [4, 3, 2, 1, 0]));
  let diff2 = 0;
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) if (dec2.rgba[i * 4 + c] !== rgba[i * 4 + c]) diff2++;
    if (dec2.rgba[i * 4 + 3] !== 255) diff2++;
  }
  assert(diff2 === 0, `decodePng: RGB (colour type 2) round-trips with opaque alpha (${diff2} diffs)`);
  let bad = false; try { await decodePng(new Uint8Array([1, 2, 3, 4])); } catch (e) { bad = /not a PNG/.test(e.message); }
  assert(bad, 'decodePng: rejects non-PNG input');
}

/* ---------- geometry / grouping / copy ---------- */
const place = { lat: 38.72, lon: -9.14 };
const block = stormBlock(place.lat, place.lon);
assert(block.z === 7 && block.grid === 2 && block.S === 512, `stormBlock: z7 / 2×2 / S=512 (${block.z}/${block.grid}/${block.S})`);
const blocks = stormBlocks([
  { endpoint: 'a', lat: place.lat, lon: place.lon },
  { endpoint: 'b', lat: place.lat + 0.002, lon: place.lon },
  { endpoint: 'c', lat: 48.85, lon: 2.35 }
]);
assert(blocks.size === 2, `stormBlocks: groups subscribers by tile block (${blocks.size} blocks)`);
const blk = [...blocks.values()][0];
assert(blk.places.size === 2 && blk.places.size <= 2, `stormBlocks: places grouped to 3 decimals (${blk.places.size})`);
const enMsg = composeStormAlert({ lang: 'en', name: 'Lisbon' }, { severity: 2, etaMin: 24.4, dbz: 48.2, key: 123, trackId: 1 }, 'https://x.test/');
assert(enMsg.title === 'Skylab · Heavy rain approaching' && /~24 min away from Lisbon \(48 dBZ\)/.test(enMsg.body) && enMsg.tag === 'skylab-storm-123' && enMsg.url === 'https://x.test/', `composeStormAlert EN: ${enMsg.title} | ${enMsg.body}`);
const ptMsg = composeStormAlert({ lang: 'pt', name: 'Lisboa' }, { severity: 1, etaMin: 12.6, dbz: 36.4, key: 7, trackId: 2 }, '');
assert(ptMsg.title === 'Skylab · Chuva a aproximar-se' && /~13 min de Lisboa \(36 dBZ\)/.test(ptMsg.body) && ptMsg.url === 'https://loripori.github.io/SkyLab/', `composeStormAlert PT: ${ptMsg.title} | ${ptMsg.body}`);

/* ---------- end-to-end: synthetic moving cell in PNG tiles → tracker → push ---------- */
const ctx = { console, Math, Map, Uint8Array, Uint8ClampedArray, Float32Array, Array, Object, Number, parseInt, isFinite, Date, Promise, URL, setTimeout };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(ROOT, 'js', 'nowcast.js'), 'utf8'), ctx);
const NC = ctx.NC;
const hex = h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)];
const cellRgba = hex(NC.palette[48 + 11 - 1]); // dBZ 48 → encoded 59 → palette entry 58

/* place in L0 pixels of this block, and a cell 2 frames west moving east 10 L0 px/frame */
const [ptx, pty] = NC.tileXY(place.lat, place.lon, block.z);
const placeL0x = (ptx - block.cx) * 128, placeL0y = (pty - block.cy) * 128;
const cellAt = k => [Math.round(placeL0x - 70 + k * 10), Math.round(placeL0y)];   // newest frame is 20 L0 px west, moving east 10/frame
const NF = 6, times = Array.from({ length: NF }, (_, i) => 1700000000 + i * 600);
const ids = times.map((_, i) => 'f' + i);
const tiles = new Map();
for (let k = 0; k < NF; k++) {
  const [cxL, cyL] = cellAt(k);
  for (let dy = 0; dy < block.grid; dy++) for (let dx = 0; dx < block.grid; dx++) {
    const buf = new Uint8ClampedArray(STORM_TILE * STORM_TILE * 4);
    const ox = dx * STORM_TILE, oy = dy * STORM_TILE;
    for (let y = 0; y < STORM_TILE; y++) for (let x = 0; x < STORM_TILE; x++) {
      const fx = ox + x, fy = oy + y;
      const lx = fx / 2 - cxL, ly = fy / 2 - cyL;
      if (lx * lx + ly * ly <= 12 * 12) {
        const o = (y * STORM_TILE + x) * 4;
        buf[o] = cellRgba[0]; buf[o + 1] = cellRgba[1]; buf[o + 2] = cellRgba[2]; buf[o + 3] = cellRgba[3];
      }
    }
    const png = encodePng(STORM_TILE, STORM_TILE, buf, 6, [0, 1, 2, 3, 4]);
    tiles.set(`${ids[k]}/${block.cx + dx}/${block.cy + dy}`, png);
  }
}
const fetchCalls = [];
function stubFetch(url) {
  const u = String(url);
  fetchCalls.push(u);
  if (u.endsWith('/rv/meta')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ radar: { past: times.map((t, i) => ({ time: t, path: '/v2/radar/' + ids[i] })) } }) });
  const m = /\/rv\/(f\d)\/256\/7\/(\d+)\/(\d+)\/2\/0_0\.png$/.exec(u);
  if (m) {
    const png = tiles.get(`${m[1]}/${m[2]}/${m[3]}`);
    if (png) return Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) });
  }
  return Promise.resolve({ ok: false, status: 404 });
}

function makeDb(rows) {
  const seen = new Map();
  let created = false;
  return {
    _seen: seen, get _created() { return created; },
    prepare(sql) {
      const st = { args: [] };
      st.bind = (...a) => { st.args = a; return st; };
      st.all = async () => {
        if (/SELECT \* FROM push_subs/.test(sql)) return { results: rows };
        if (/SELECT endpoint, ts FROM push_storm_seen/.test(sql)) return { results: [...seen].map(([endpoint, ts]) => ({ endpoint, ts })) };
        throw new Error('unexpected all: ' + sql);
      };
      st.first = async () => null;
      st.run = async () => {
        if (/CREATE TABLE IF NOT EXISTS push_storm_seen/.test(sql)) { created = true; return { success: true }; }
        if (/INSERT INTO push_storm_seen/.test(sql)) { seen.set(st.args[0], st.args[1]); return { success: true }; }
        if (/DELETE FROM push_storm_seen/.test(sql)) return { success: true };
        throw new Error('unexpected run: ' + sql);
      };
      return st;
    }
  };
}

const T0 = 1700000000000;
const subs = [
  { endpoint: 'https://push.example/en', user_id: 'u1', p256dh: 'p', auth: 'a', lat: place.lat, lon: place.lon, name: 'Lisbon', lang: 'en', unit: 'c' },
  { endpoint: 'https://push.example/pt', user_id: 'u2', p256dh: 'p', auth: 'a', lat: place.lat, lon: place.lon, name: 'Lisboa', lang: 'pt', unit: 'c' }
];
const db = makeDb(subs);
const env = {
  DB: db, VAPID_PRIVATE_JWK: 'x', VAPID_PUBLIC: 'x', VAPID_SUBJECT: 'x',
  SITE_URL: 'https://loripori.github.io/SkyLab/', WORKER_ORIGIN: 'https://w.test'
};
const sent = [];
const deps = {
  wasm: wasmA, fetch: stubFetch, now: () => T0,
  sendPush: async (e, sub, payload) => { sent.push({ sub, payload }); return 201; }
};
const r1 = await runStormPush(env, deps);
assert(r1.sent === 2 && r1.blocks === 1, `runStormPush: one scan sends a push per subscriber (sent ${r1.sent}, blocks ${r1.blocks})`);
assert(sent.length === 2 && sent.some(x => x.sub.lang === 'en' && /Heavy rain approaching/.test(x.payload.title) && /dBZ/.test(x.payload.body)),
  `EN push payload: ${sent[0] && sent[0].payload.title} | ${sent[0] && sent[0].payload.body}`);
assert(sent.some(x => x.sub.lang === 'pt' && /Chuva/.test(x.payload.title) && /célula de chuva/.test(x.payload.body)),
  `PT push payload: ${sent.find(x => x.sub.lang === 'pt')?.payload.title}`);
assert(db._created && db._seen.size === 2, `push_storm_seen table ensured and both devices stamped (${db._seen.size})`);
assert(fetchCalls.some(u => /^https:\/\/w\.test\/rv\/f0\/256\/7\/\d+\/\d+\/2\/0_0\.png$/.test(u)), 'tiles fetched through the worker /rv/ proxy when WORKER_ORIGIN is set');

/* cooldown: a second scan within 30 min sends nothing and skips the radar fetch */
const callsBefore = fetchCalls.length;
const r2 = await runStormPush(env, Object.assign({}, deps, { now: () => T0 + 60e3 }));
assert(r2.sent === 0 && r2.skipped === 'cooldown' && fetchCalls.length === callsBefore, `cooldown: second scan within 30 min is skipped (${r2.skipped})`);

/* after the cooldown the same cell alerts again */
const r3 = await runStormPush(env, Object.assign({}, deps, { now: () => T0 + STORM_COOLDOWN_MS + 1 }));
assert(r3.sent === 2 && sent.length === 4, `after cooldown: scan alerts again (sent ${r3.sent})`);

/* dry radar (transparent tiles) → no push */
const dryTiles = new Map();
for (const key of tiles.keys()) {
  dryTiles.set(key, encodePng(STORM_TILE, STORM_TILE, new Uint8ClampedArray(STORM_TILE * STORM_TILE * 4), 6, [0]));
}
const drySent = [];
const dryDb = makeDb(subs);
const dryRes = await runStormPush(Object.assign({}, env, { DB: dryDb }), Object.assign({}, deps, {
  fetch: url => { const u = String(url); if (u.endsWith('/rv/meta')) return stubFetch(url); const m = /\/rv\/(f\d)\/256\/7\/(\d+)\/(\d+)\/2\/0_0\.png$/.exec(u); const png = m && dryTiles.get(`${m[1]}/${m[2]}/${m[3]}`); return Promise.resolve(png ? { ok: true, status: 200, arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) } : { ok: false, status: 404 }); },
  now: () => T0, sendPush: async (e, sub, payload) => { drySent.push({ sub, payload }); return 201; }
}));
assert(dryRes.sent === 0 && drySent.length === 0, `dry radar sends no push (sent ${dryRes.sent})`);

/* engine direct: alerts in range, none for a far place */
const engine = createStormEngine(wasmA);
const meta = await fetchStormMeta(env, stubFetch);
const scan = await fetchStormFrames(engine, meta, block, env, stubFetch);
assert(scan.wetNewest > 0 && scan.frames.length === 6 && scan.S === 512, `fetchStormFrames: 6 dBZ frames decoded (wet ${scan.wetNewest})`);
const near = await engine.trackAlerts(scan.frames, scan.S, block, place, scan.dtMin);
assert(near.length >= 1 && near[0].etaMin > 0 && near[0].etaMin <= 60 && near[0].dbz >= 35,
  `trackAlerts near place: alert eta ${near[0] && near[0].etaMin.toFixed(1)} min, ${near[0] && near[0].dbz.toFixed(0)} dBZ`);
const far = await engine.trackAlerts(scan.frames, scan.S, block, { lat: place.lat + 2, lon: place.lon + 2 }, scan.dtMin);
assert(far.length === 0, `trackAlerts far place: no alerts (${far.length})`);
/* Cloudflare CompiledWasm hands the worker a WebAssembly.Module, not bytes */
const modEngine = createStormEngine(new WebAssembly.Module(wasmA));
const nearMod = await modEngine.trackAlerts(scan.frames, scan.S, block, place, scan.dtMin);
assert(nearMod.length >= 1 && nearMod[0].key === near[0].key, 'engine accepts a WebAssembly.Module (CompiledWasm import)');

console.log(process.exitCode ? 'FAILED' : 'all storm server checks passed');
