/* Skylab · storm.js — server-side storm-cell push (Plan 4 Phase 2).
   Runs inside the Cloudflare Worker cron (and in Node tests): for each subscriber's tile block it
   fetches the newest RainViewer frames, decodes the PNG tiles (DecompressionStream inflate + PNG
   unfilter), mosaics them, decodes RGBA → dBZ and runs the SAME Rust tracker as the browser
   (js/nowcast_wasm.wasm: skylab_decode_frames + skylab_nowcast with opts.track) to get ETA alert
   candidates for each subscriber's place. Push delivery / D1 access are injected by the caller.

   Exports: geometry (tileXY, tileLat, stormBlock, latLonOf), decodePng, createStormEngine,
   fetchStormMeta, fetchStormFrames, stormBlocks, composeStormAlert, runStormPush. */

export const STORM_Z = 7, STORM_GRID = 2, STORM_TILE = 256, STORM_S = STORM_GRID * STORM_TILE;
export const STORM_NF = 6;                 // newest RainViewer past frames to use (same as nowcast.js)
export const STORM_RADIUS_KM = 15, STORM_MIN_DBZ = 35, STORM_MAX_ETA_MIN = 60;
export const STORM_COOLDOWN_MS = 30 * 60e3; // one storm push per device per 30 min (same as storm-alerts.js)
export const STORM_WASM_ABI = 4;
const NODE = 16;
const STORM_DDL = 'CREATE TABLE IF NOT EXISTS push_storm_seen (endpoint TEXT PRIMARY KEY, ts INTEGER NOT NULL)';
const DEFAULT_SITE = 'https://loripori.github.io/SkyLab/';

/* ---------- geometry (same formulas as js/nowcast.js) ---------- */
export function tileXY(lat, lon, z) {
  const N = 1 << z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N];
}
export function tileLat(y, z) {
  const N = 1 << z;
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / N))) * 180 / Math.PI;
}
/* the 2×2 z7 tile block centred on a place, clamped to the world (same clamp as NC.forecast) */
export function stormBlock(lat, lon) {
  const z = STORM_Z, grid = STORM_GRID, N = 1 << z;
  const [tx, ty] = tileXY(+lat, +lon, z);
  const cx = Math.max(0, Math.min(N - grid, Math.round(tx - grid / 2)));
  const cy = Math.max(0, Math.min(N - grid, Math.round(ty - grid / 2)));
  return { z, grid, cx, cy, S: grid * STORM_TILE };
}
/* L0 pixel (S/2 grid) → [lat, lon] for a block, same as NC.latLngOf */
export function latLonOf(block, x, y) {
  const N = 1 << block.z, tx = block.cx + (2 * x) / STORM_TILE, ty = block.cy + (2 * y) / STORM_TILE;
  return [tileLat(ty, block.z), tx / N * 360 - 180];
}

/* ---------- PNG decode: 8-bit RGB/RGBA, non-interlaced (RainViewer tiles) ---------- */
async function inflateZlib(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const z = new Uint8Array(len);
  let pos = 0;
  for (const p of parts) { z.set(p, pos); pos += p.length; }
  const ds = new DecompressionStream('deflate');
  const stream = new ReadableStream({
    start(c) { c.enqueue(z); c.close(); }
  }).pipeThrough(ds);
  const reader = stream.getReader(), chunks = [];
  let total = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    chunks.push(r.value);
    total += r.value.length;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
export async function decodePng(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 33 || u8[0] !== 0x89 || u8[1] !== 0x50 || u8[2] !== 0x4e || u8[3] !== 0x47) throw new Error('not a PNG');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let off = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off + 8 <= u8.length) {
    const len = dv.getUint32(off, false);
    const type = String.fromCharCode(u8[off + 4], u8[off + 5], u8[off + 6], u8[off + 7]);
    if (off + 12 + len > u8.length) throw new Error('PNG truncated');
    const data = u8.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = dv.getUint32(off + 8, false);
      height = dv.getUint32(off + 12, false);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || (colorType !== 6 && colorType !== 2)) throw new Error('unsupported PNG');
  if (width > 512 || height > 512 || !idat.length) throw new Error('unsupported PNG');
  const raw = await inflateZlib(idat);
  const bpp = colorType === 6 ? 4 : 3, stride = width * bpp;
  if (raw.length < (stride + 1) * height) throw new Error('PNG data truncated');
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cur = new Uint8Array(stride), prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1), ft = raw[row];
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = raw[row + 1 + i];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (ft !== 0) throw new Error('bad PNG filter');
      cur[i] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, s = x * bpp;
      rgba[o] = cur[s]; rgba[o + 1] = cur[s + 1]; rgba[o + 2] = cur[s + 2];
      rgba[o + 3] = bpp === 4 ? cur[s + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, rgba };
}

/* ---------- Rust tracker engine (js/nowcast_wasm.wasm) ---------- */
async function instantiate(wasm) {
  const imports = { env: { now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } };
  const r = await WebAssembly.instantiate(wasm, imports);
  const ex = r instanceof WebAssembly.Instance ? r.exports : r.instance && r.instance.exports;
  if (!ex || typeof ex.skylab_abi !== 'function' || ex.skylab_abi() !== STORM_WASM_ABI
    || typeof ex.skylab_decode_frames !== 'function' || typeof ex.skylab_nowcast !== 'function') {
    throw new Error('nowcast wasm missing or wrong ABI (need ' + STORM_WASM_ABI + ')');
  }
  return ex;
}
/* 32-float option block: defaults identical to DEF in nowcast_worker.js, horizon 1, tracking on,
   the place + mosaic geometry for the tracker's ETA maths. */
function stormOptBlock(block, place, dtMin) {
  const o = new Float32Array(32);
  o[0] = 0; o[1] = 1; o[2] = 0.5; o[3] = 0.3; o[4] = 3; o[5] = 1; o[6] = 0; o[7] = 4; o[8] = 1; o[9] = 2;
  o[10] = 12; o[11] = 0.15; o[12] = 0.6; o[13] = 4; o[14] = 0.7; o[15] = 10;
  o[16] = 1; o[17] = 0; o[18] = 0;
  o[19] = 1;
  o[20] = +place.lat; o[21] = +place.lon;
  o[22] = STORM_RADIUS_KM; o[23] = STORM_MIN_DBZ; o[24] = STORM_MAX_ETA_MIN;
  o[25] = dtMin > 0 ? dtMin : 10;
  o[26] = block.z; o[27] = block.cx; o[28] = block.cy; o[29] = block.grid;
  o[30] = 0; o[31] = 0;
  return o;
}
export function createStormEngine(wasm) {
  let instP = null;
  const get = () => instP || (instP = instantiate(wasm).catch(e => { instP = null; throw e; }));
  return {
    /* RGBA mosaic frames → encoded dBZ frames (+ per-frame decode stats) via skylab_decode_frames */
    async decodeFrames(rgbaFrames, S) {
      const ex = await get();
      const n = rgbaFrames.length, P = S * S, rgbaSize = n * P * 4, outSize = n * P, statSize = n * 16;
      const rgbaPtr = ex.skylab_alloc(rgbaSize), outPtr = ex.skylab_alloc(outSize), statPtr = ex.skylab_alloc(statSize);
      if (!rgbaPtr || !outPtr || !statPtr) {
        try { if (rgbaPtr) ex.skylab_free(rgbaPtr, rgbaSize); if (outPtr) ex.skylab_free(outPtr, outSize); if (statPtr) ex.skylab_free(statPtr, statSize); } catch (e) {}
        throw new Error('wasm out of memory');
      }
      try {
        const mem = new Uint8Array(ex.memory.buffer, rgbaPtr, rgbaSize);
        for (let k = 0; k < n; k++) mem.set(rgbaFrames[k], k * P * 4);
        const rc = ex.skylab_decode_frames(rgbaPtr, S, n, outPtr, statPtr);
        if (rc !== 0) throw new Error('wasm decode failed (' + rc + ')');
        const buf = ex.memory.buffer, frames = [], stats = [];
        const st = new Float32Array(buf, statPtr, n * 4);
        for (let k = 0; k < n; k++) {
          frames.push(new Uint8Array(buf, outPtr + k * P, P).slice());
          stats.push({ wet: st[k * 4] | 0, unknown: st[k * 4 + 1] | 0, weak: st[k * 4 + 2] | 0, max: st[k * 4 + 3] });
        }
        return { frames, stats };
      } finally {
        try { ex.skylab_free(rgbaPtr, rgbaSize); } catch (e) {}
        try { ex.skylab_free(outPtr, outSize); } catch (e) {}
        try { ex.skylab_free(statPtr, statSize); } catch (e) {}
      }
    },
    /* run the full nowcast analysis + tracker with tracking on; returns the alert candidates */
    async trackAlerts(frames, S, block, place, dtMin) {
      const n = frames.length;
      if (n < 3) return [];
      const ex = await get();
      const P = S * S, gw = ((S >> 1) / NODE) | 0, gl = gw * gw, horizon = 1;
      /* frames | opts | stats | u | v | valid | fc | vstats | (pred=0) | tracks | alerts */
      const sizes = [n * P, 128, 96, gl * 4, gl * 4, gl, horizon * P, 192, 0, 2052, 388];
      const ptr = [];
      try {
        for (const sz of sizes) {
          const q = sz ? ex.skylab_alloc(sz) : 0;
          if (sz && !q) throw new Error('wasm out of memory');
          ptr.push(q);
        }
        const mem = new Uint8Array(ex.memory.buffer, ptr[0], n * P);
        for (let k = 0; k < n; k++) mem.set(frames[k], k * P);
        new Float32Array(ex.memory.buffer, ptr[1], 32).set(stormOptBlock(block, place, dtMin));
        const rc = ex.skylab_nowcast(S, n, ptr[0], ptr[1], ptr[2], ptr[3], ptr[4], ptr[5], ptr[6], ptr[7], 0, ptr[9], ptr[10]);
        if (rc !== 0) throw new Error('wasm nowcast failed (' + rc + ')');
        const ab = new Float32Array(ex.memory.buffer, ptr[10], 97), na = Math.min(16, ab[0] | 0);
        const alerts = [];
        for (let i = 0; i < na; i++) {
          const b = 1 + i * 6;
          alerts.push({ trackId: ab[b] | 0, severity: ab[b + 1], etaMin: ab[b + 2], dbz: ab[b + 3], missKm: ab[b + 4], key: ab[b + 5] | 0 });
        }
        return alerts;
      } finally {
        for (let i = 0; i < ptr.length; i++) { if (ptr[i]) { try { ex.skylab_free(ptr[i], sizes[i]); } catch (e) {} } }
      }
    }
  };
}

/* ---------- RainViewer frames → mosaic → dBZ ---------- */
export async function fetchStormMeta(env, fetchImpl) {
  const f = fetchImpl || fetch;
  const origin = env && env.WORKER_ORIGIN ? String(env.WORKER_ORIGIN).replace(/\/$/, '') : '';
  const url = origin ? origin + '/rv/meta' : 'https://api.rainviewer.com/public/weather-maps.json';
  const r = await f(url, typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(9000) } : undefined);
  if (!r.ok) throw new Error('rainviewer meta HTTP ' + r.status);
  const j = await r.json();
  const past = ((j && j.radar && j.radar.past) || []).slice(-STORM_NF);
  if (past.length < 3) throw new Error('not enough radar frames');
  return past.map(x => ({ id: String(x.path || '').split('/').pop(), time: x.time }));
}
function tileUrl(origin, id, z, x, y) {
  return origin
    ? `${origin}/rv/${id}/256/${z}/${x}/${y}/2/0_0.png`
    : `https://tilecache.rainviewer.com/v2/radar/${id}/256/${z}/${x}/${y}/2/0_0.png`;
}
export async function fetchStormFrames(engine, list, block, env, fetchImpl) {
  const f = fetchImpl || fetch;
  const origin = env && env.WORKER_ORIGIN ? String(env.WORKER_ORIGIN).replace(/\/$/, '') : '';
  const S = block.S, TILE = STORM_TILE, grid = block.grid, z = block.z, N = 1 << z, n = list.length;
  const frames = list.map(() => new Uint8ClampedArray(S * S * 4));
  const ok = new Array(n).fill(0), fail = new Array(n).fill(0);
  const jobs = [];
  for (let fi = 0; fi < n; fi++) for (let dy = 0; dy < grid; dy++) for (let dx = 0; dx < grid; dx++) {
    const y = block.cy + dy;
    jobs.push({ fi, dx, dy, x: block.cx + dx, y, skip: y < 0 || y >= N });
  }
  let next = 0, lastErr = null;
  async function pump() {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      const t = jobs[i];
      if (t.skip) continue;
      const tx = ((t.x % N) + N) % N;
      const url = tileUrl(origin, list[t.fi].id, z, tx, t.y);
      try {
        const r = await f(url, typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(9000) } : undefined);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const png = await decodePng(new Uint8Array(await r.arrayBuffer()));
        if (png.width !== TILE || png.height !== TILE) throw new Error('unexpected tile size ' + png.width + 'x' + png.height);
        const dst = frames[t.fi], ox = t.dx * TILE, oy = t.dy * TILE;
        for (let y = 0; y < TILE; y++) {
          const so = y * TILE * 4, d0 = ((oy + y) * S + ox) * 4;
          dst.set(png.rgba.subarray(so, so + TILE * 4), d0);
        }
        ok[t.fi]++;
      } catch (e) { fail[t.fi]++; lastErr = e; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, pump));
  const keep = [];
  for (let fi = 0; fi < n; fi++) if (ok[fi] > 0) keep.push(fi);
  if (keep.length < 3) throw new Error('radar tiles unavailable (' + ((lastErr && lastErr.message) || 'network') + ')');
  const keptFrames = keep.map(i => frames[i]);
  const keptTimes = keep.map(i => list[i].time);
  const diffs = [];
  for (let i = 1; i < keptTimes.length; i++) diffs.push(keptTimes[i] - keptTimes[i - 1]);
  diffs.sort((a, b) => a - b);
  const dtMin = (diffs[diffs.length >> 1] || 600) / 60;
  const { frames: dbz, stats } = await engine.decodeFrames(keptFrames, S);
  const wetNewest = stats.length ? stats[stats.length - 1].wet : 0;
  return { frames: dbz, stats, dtMin, S, wetNewest };
}

/* ---------- grouping + push copy ---------- */
export function stormBlocks(subs) {
  const blocks = new Map();
  for (const sub of subs || []) {
    if (!sub || !isFinite(sub.lat) || !isFinite(sub.lon)) continue;
    const b = stormBlock(+sub.lat, +sub.lon);
    const bk = b.z + '/' + b.cx + '/' + b.cy;
    let blk = blocks.get(bk);
    if (!blk) { blk = Object.assign({ key: bk, places: new Map() }, b); blocks.set(bk, blk); }
    const pk = (+sub.lat).toFixed(3) + ',' + (+sub.lon).toFixed(3);
    let pl = blk.places.get(pk);
    if (!pl) { pl = { lat: +sub.lat, lon: +sub.lon, subs: [] }; blk.places.set(pk, pl); }
    pl.subs.push(sub);
  }
  return blocks;
}
export function composeStormAlert(sub, alert, siteUrl) {
  const pt = sub && sub.lang === 'pt', sev = alert.severity >= 2;
  const mins = Math.max(0, Math.round(alert.etaMin));
  const placeName = sub && sub.name ? String(sub.name) : '';
  const title = 'Skylab · ' + (pt ? (sev ? 'Chuva forte a aproximar-se' : 'Chuva a aproximar-se') : (sev ? 'Heavy rain approaching' : 'Rain approaching'));
  const body = pt
    ? `Uma célula de chuva está a ~${mins} min${placeName ? ' de ' + placeName : ''} (${Math.round(alert.dbz)} dBZ).`
    : `A storm cell is ~${mins} min away${placeName ? ' from ' + placeName : ''} (${Math.round(alert.dbz)} dBZ).`;
  return {
    title, body,
    tag: 'skylab-storm-' + (alert.key != null ? alert.key : alert.trackId),
    url: siteUrl || DEFAULT_SITE
  };
}

/* ---------- cron entry point ---------- */
export async function runStormPush(env, deps) {
  const d = deps || {};
  const f = d.fetch || fetch;
  const send = d.sendPush;
  const now = typeof d.now === 'function' ? d.now() : Date.now();
  if (!env || !env.DB || typeof send !== 'function' || !d.wasm) return { sent: 0, blocks: 0, skipped: 'deps' };
  const missing = ['VAPID_PRIVATE_JWK', 'VAPID_PUBLIC', 'VAPID_SUBJECT'].filter(k => !env[k]);
  if (missing.length) return { sent: 0, blocks: 0, skipped: 'vapid' };
  let rows;
  try { rows = (await env.DB.prepare('SELECT * FROM push_subs').all()).results || []; }
  catch (e) { console.warn('[storm] push_subs', e.message); return { sent: 0, blocks: 0, skipped: 'db' }; }
  if (!rows.length) return { sent: 0, blocks: 0, skipped: 'empty' };
  try { await env.DB.prepare(STORM_DDL).run(); } catch (e) {}
  const seen = new Map();
  try {
    const sr = (await env.DB.prepare('SELECT endpoint, ts FROM push_storm_seen').all()).results || [];
    for (const r of sr) seen.set(r.endpoint, r.ts);
  } catch (e) {}
  const eligible = rows.filter(s => !(seen.has(s.endpoint) && now - seen.get(s.endpoint) < STORM_COOLDOWN_MS));
  if (!eligible.length) return { sent: 0, blocks: 0, skipped: 'cooldown' };
  const blocks = stormBlocks(eligible);
  let meta;
  try { meta = await fetchStormMeta(env, f); }
  catch (e) { console.warn('[storm] meta', e.message); return { sent: 0, blocks: blocks.size, skipped: 'meta' }; }
  const engine = createStormEngine(d.wasm);
  const site = env.SITE_URL || DEFAULT_SITE;
  let sent = 0;
  const started = Date.now();
  for (const [, blk] of blocks) {
    if (Date.now() - started > 20000) { console.warn('[storm] scan budget reached, remaining blocks deferred'); break; }
    let scan;
    try { scan = await fetchStormFrames(engine, meta, blk, env, f); }
    catch (e) { console.warn('[storm]', blk.key, e.message); continue; }
    if (!scan.wetNewest) continue;
    for (const [, place] of blk.places) {
      let alerts;
      try { alerts = await engine.trackAlerts(scan.frames, scan.S, blk, place, scan.dtMin); }
      catch (e) { console.warn('[storm] track', e.message); continue; }
      if (!alerts.length) continue;
      const alert = alerts[0];             // tracker sorts alert candidates by ETA ascending
      for (const sub of place.subs) {
        if (seen.has(sub.endpoint) && now - seen.get(sub.endpoint) < STORM_COOLDOWN_MS) continue;
        const msg = composeStormAlert(sub, alert, site);
        try {
          const st = await send(env, sub, msg);
          if (st >= 200 && st < 300) {
            sent++;
            seen.set(sub.endpoint, now);
            try {
              await env.DB.prepare('INSERT INTO push_storm_seen(endpoint, ts) VALUES(?, ?) ON CONFLICT(endpoint) DO UPDATE SET ts=excluded.ts')
                .bind(sub.endpoint, now).run();
            } catch (e) {}
          }
        } catch (e) { console.warn('[storm] push', e.message); }
      }
    }
  }
  try { await env.DB.prepare('DELETE FROM push_storm_seen WHERE ts < ?').bind(now - 7 * 864e5).run(); } catch (e) {}
  return { sent, blocks: blocks.size };
}
