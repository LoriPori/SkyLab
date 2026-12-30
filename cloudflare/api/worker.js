/* SkyLab public API (read-only). Separate from the app Worker: reads D1 only to check API keys. */
const P = '/public/v1';
/* Respect the main worker's lockdown switch (env LOCKDOWN=1 or the D1 sec_state row it writes). */
const LOCK_CACHE_MS = 5000;
const LOCK = { at: 0, on: false };
async function isLocked(env) {
  if (env.LOCKDOWN === '1' || env.LOCKDOWN === 'true') return true;
  if (!env.DB) return false;
  const now = Date.now();
  if (now - LOCK.at < LOCK_CACHE_MS) return LOCK.on;
  let on = LOCK.on;   // keep the last known state if the DB is temporarily unreachable
  try {
    const r = await env.DB.prepare("SELECT value FROM sec_state WHERE key='lockdown'").first();
    on = false;
    if (r) { try { on = JSON.parse(r.value) != null; } catch { on = true; } }
  } catch { /* missing table or DB down: retain the previous cached state */ }
  LOCK.at = now; LOCK.on = on;
  return on;
}
const es = t => 6.112 * Math.exp(17.67 * t / (t + 243.5));
const vp = (t, rh) => rh / 100 * es(t);
const dew = (t, rh) => { const g = Math.log(Math.max(rh, .01) / 100) + 17.625 * t / (243.04 + t); return 243.04 * g / (17.625 - g); };
const mix = (t, rh, p) => 622 * vp(t, rh) / (p - vp(t, rh));
const lclK = (t, rh) => { const a = t + 273.15, b = dew(t, rh) + 273.15; return 1 / (1 / (b - 56) + Math.log(a / b) / 800) + 56; };

const PARAMS = {
  t: { min: -80, max: 60, example: 21, description: 'Air temperature, °C' },
  rh: { min: 1, max: 100, example: 65, description: 'Relative humidity, %' },
  p: { min: 300, max: 1100, example: 1013, description: 'Pressure, hPa' }
};
const CALC = {
  air_density: ['Humid air density', 'kg/m³', ['t', 'rh', 'p'], v => (v.p - vp(v.t, v.rh)) * 100 / (287.058 * (v.t + 273.15)) + vp(v.t, v.rh) * 100 / (461.495 * (v.t + 273.15))],
  dew_point: ['Dew point (Magnus)', '°C', ['t', 'rh'], v => dew(v.t, v.rh)],
  lcl: ['Cloud base height (Espy), above ground', 'm', ['t', 'rh'], v => Math.max(0, 125 * (v.t - dew(v.t, v.rh)))],
  wet_bulb: ['Wet-bulb temperature (Stull 2011; RH 5–99 %, −20 to 50 °C)', '°C', ['t', 'rh'], ({ t, rh }) => t * Math.atan(.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(t + rh) - Math.atan(rh - 1.676331) + .00391838 * rh ** 1.5 * Math.atan(.023101 * rh) - 4.686035],
  vapor_pressure: ['Vapour pressure', 'hPa', ['t', 'rh'], v => vp(v.t, v.rh)],
  mixing_ratio: ['Mixing ratio', 'g/kg', ['t', 'rh', 'p'], v => mix(v.t, v.rh, v.p)],
  theta: ['Potential temperature', 'K', ['t', 'p'], v => (v.t + 273.15) * (1000 / v.p) ** .2854],
  theta_e: ['Equivalent potential temperature (Bolton 1980)', 'K', ['t', 'rh', 'p'], v => { const r = mix(v.t, v.rh, v.p), tl = lclK(v.t, v.rh); return (v.t + 273.15) * (1000 / v.p) ** (.2854 * (1 - .28e-3 * r)) * Math.exp((3.376 / tl - .00254) * r * (1 + .81e-3 * r)); }]
};

const HEAD = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'X-API-Key',
  'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff'
};
const send = (body, status = 200, ttl = 0, extra = {}) => new Response(JSON.stringify(body),
  { status, headers: { ...HEAD, 'Cache-Control': ttl ? `private, max-age=${ttl}` : 'no-store', ...extra } });
const fail = (status, message, extra) => send({ error: { status, message } }, status, 0, extra);
const bad = (message, status = 400) => { const e = new Error(message); e.status = status; return e; };

async function stored(env, file) {
  const r = await fetch(`${env.FC_BASE}/${file}`, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '400-599': 0 } }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('upstream ' + r.status);
  return r.json();
}

/* ═══════════ GFS profiles + GEFS ensemble (SLA2 tile decoder, ported from js/atmos.js) ═══════════ */
const GFS_DEFAULT_BASE = 'https://pxwlmgzepmgjccecjkkf.supabase.co/storage/v1/object/public/gfs';
const gfsBase = env => String(env.GFS_BASE || GFS_DEFAULT_BASE).replace(/\/+$/, '');
const JSON_TTL = 300e3, JSON_CACHE = new Map();
const TILE_CACHE = new Map();
const VAR = { T: 1, Q: 2, U: 3, V: 4, W: 5, Z: 6, T2: 10, TD2: 11, PS: 12, U10: 13, V10: 14, CAPE: 15, PWAT: 16, PMSL: 17 };
const RD = 287.058, RV = 461.495, EPS = RD / RV, G0 = 9.80665;
const esHPa = t => 6.112 * Math.exp(17.67 * t / (t + 243.5));
const tdFromE = e => { const l = Math.log(Math.max(e, 1e-6) / 6.112); return 243.5 * l / (17.67 - l); };
const rhFromQT = (t, p, qg) => { const q = qg / 1000, e = q * p / Math.max(EPS + q * (1 - EPS), 1e-6); return Math.max(0, Math.min(100, 100 * e / esHPa(t))); };
const mixRKg = (t, td, p) => { const e = esHPa(td); return EPS * e / Math.max(p - e, 1e-3); };
const qFromTd = (t, td, p) => { const r = mixRKg(t, td, p); return r / (1 + r) * 1000; };
const rnd = (v, d = 2) => { if (!Number.isFinite(v)) return null; const k = 10 ** d; return Math.round(v * k) / k; };
const cycleMs = c => { const s = String(c); return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10)); };
const isoAt = (c, hour = 0) => new Date(cycleMs(c) + hour * 3600e3).toISOString().replace('.000Z', 'Z');

async function gfsJson(env, key) {
  const now = Date.now(), hit = JSON_CACHE.get(key);
  if (hit && now - hit.at < JSON_TTL) return hit.val;
  const r = await fetch(`${gfsBase(env)}/${key}`, {
    cf: { cacheEverything: true, cacheTtl: 300 }, headers: { 'User-Agent': 'SkyLab-API/1.0' }, signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error('upstream ' + r.status + ' ' + key);
  const val = await r.json();
  JSON_CACHE.set(key, { at: now, val });
  return val;
}

async function gunzip(ab) {
  const u = new Uint8Array(ab);
  if (u.length < 2 || u[0] !== 0x1f || u[1] !== 0x8b) return ab;   // already plain
  const stream = new Response(ab).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

function parseSla2(ab) {
  if (!ab || ab.byteLength < 36) throw new Error('SLA2: file too short');
  const dv = new DataView(ab);
  if (dv.getUint32(0, false) !== 0x534c4132) throw new Error('SLA2: bad magic');
  if (dv.getUint8(4) !== 2) throw new Error('SLA2: unsupported version');
  const kind = dv.getUint8(5), pay = dv.getUint32(8, true), cycle = dv.getUint32(12, true);
  const lat0 = dv.getFloat32(16, true), lon0 = dv.getFloat32(20, true), step = dv.getFloat32(24, true);
  const nx = dv.getUint16(28, true), ny = dv.getUint16(30, true), nt = dv.getUint16(32, true), npl = dv.getUint16(34, true);
  const hl = 36 + 2 * nt + 12 * npl;
  if (nx * ny * nt * npl * 2 !== pay || ab.byteLength !== hl + pay) throw new Error('SLA2: size mismatch');
  const times = [];
  for (let i = 0; i < nt; i++) times.push(dv.getInt16(36 + 2 * i, true));
  const planes = [];
  for (let i = 0; i < npl; i++) {
    const o = 36 + 2 * nt + 12 * i;
    planes.push({ id: dv.getUint8(o), member: dv.getUint8(o + 1), level: dv.getUint16(o + 2, true), sc: dv.getFloat32(o + 4, true), off: dv.getFloat32(o + 8, true) });
  }
  const d = new Uint16Array(ab, hl, pay / 2), q = new Uint16Array(d.length);
  for (let o = 0; o < d.length; o += nx) {
    let p = 0;
    for (let x = 0; x < nx; x++) { p = (p + d[o + x]) & 65535; q[o + x] = p; }
  }
  return { kind, cycle, lat0, lon0, step, nx, ny, nt, npl, times, planes, q };
}

function nodeVal(t, ti, pi, y, x) { const p = t.planes[pi]; return t.q[((ti * t.npl + pi) * t.ny + y) * t.nx + x] / p.sc - p.off; }

function sampleTile(t, ti, pi, lat, lon) {
  const fy = (lat - t.lat0) / t.step, fx = ((((lon - t.lon0) % 360) + 360) % 360) / t.step;
  if (!(fy >= 0 && fy <= t.ny - 1 && fx >= 0 && fx <= t.nx - 1)) throw bad('Point outside the data tile.', 404);
  const y0 = Math.min(t.ny - 2, Math.floor(fy)), x0 = Math.min(t.nx - 2, Math.floor(fx)), ty = fy - y0, tx = fx - x0;
  const a = nodeVal(t, ti, pi, y0, x0), b = nodeVal(t, ti, pi, y0, x0 + 1), c = nodeVal(t, ti, pi, y0 + 1, x0), d = nodeVal(t, ti, pi, y0 + 1, x0 + 1);
  const v = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  if (!Number.isFinite(v)) throw new Error('non-finite sample');
  return v;
}

async function gfsTile(env, cacheKey, path) {
  const hit = TILE_CACHE.get(cacheKey);
  if (hit) { TILE_CACHE.delete(cacheKey); TILE_CACHE.set(cacheKey, hit); return hit; }
  const r = await fetch(`${gfsBase(env)}/${path}`, {
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 31536000, '400-599': 0 } },
    headers: { 'User-Agent': 'SkyLab-API/1.0' }, signal: AbortSignal.timeout(20000)
  });
  if (!r.ok) throw new Error('upstream ' + r.status + ' ' + path);
  const t = parseSla2(await gunzip(await r.arrayBuffer()));
  TILE_CACHE.set(cacheKey, t);
  while (TILE_CACHE.size > 6) TILE_CACHE.delete(TILE_CACHE.keys().next().value);
  return t;
}

function coordParams(url) {
  const latRaw = url.searchParams.get('lat'), lonRaw = url.searchParams.get('lon');
  const lat = Number(latRaw), lon = Number(lonRaw);
  if (latRaw === null || latRaw.trim() === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) throw bad('lat must be a number from -90 to 90.');
  if (lonRaw === null || lonRaw.trim() === '' || !Number.isFinite(lon) || lon < -180 || lon > 180) throw bad('lon must be a number from -180 to 180.');
  return { lat, lon };
}

async function gfsProfile(env, url) {
  const { lat, lon } = coordParams(url);
  const hourRaw = url.searchParams.get('hour');
  let hour = 0;
  if (hourRaw !== null && hourRaw.trim() !== '') {
    hour = Number(hourRaw);
    if (!Number.isFinite(hour) || hour < 0 || hour > 72) throw bad('hour must be a number from 0 to 72.');
  }
  const m = await gfsJson(env, 'manifest.json'), a = m && m.atmos;
  if (!a || a.av !== 2 || !/^\d{10}$/.test(a.cycle || '') || !a.profile || !a.profile.files) throw new Error('atmos manifest unavailable');
  const lonN = ((lon % 360) + 360) % 360;
  const r = Math.min(5, Math.max(0, Math.floor((lat + 90) / 30))), c = Math.floor(lonN / 30) % 12;
  const key = `r${r}c${c}`, bytes = a.profile.files[key];
  if (!bytes) throw bad('No profile tile for that location.', 404);
  const t = await gfsTile(env, `${a.cycle}|profile|${key}`, `${a.cycle}/a/${a.profile.prefix}${key}.bin.gz`);
  if (t.cycle !== +a.cycle || t.nt !== a.profile.nt || t.npl !== a.profile.nplanes || Math.abs(t.step - a.profile.res) > 1e-6)
    throw new Error('profile tile header mismatch');
  const times = t.times.map(Number).filter(Number.isFinite);
  if (!times.length) throw new Error('profile has no times');
  const f = Math.max(times[0], Math.min(times[times.length - 1], hour));
  let i0 = 0; while (i0 < times.length - 2 && f > times[i0 + 1]) i0++;
  const i1 = Math.min(times.length - 1, i0 + 1), k = i1 > i0 ? (f - times[i0]) / (times[i1] - times[i0]) : 0;
  const piOf = (id, level) => t.planes.findIndex(p => p.id === id && p.level === (level || 0));
  const val = (pi, ti) => { if (pi < 0) return NaN; try { return sampleTile(t, ti, pi, lat, lon); } catch { return NaN; } };
  const mixT = pi => {
    const v0 = val(pi, i0), v1 = val(pi, i1);
    if (!Number.isFinite(v0) && !Number.isFinite(v1)) return NaN;
    if (!Number.isFinite(v0)) return v1;
    if (!Number.isFinite(v1)) return v0;
    return v0 + (v1 - v0) * k;
  };
  const sf = {};
  for (const [n, id] of Object.entries({ T2: VAR.T2, TD2: VAR.TD2, PS: VAR.PS, U10: VAR.U10, V10: VAR.V10, CAPE: VAR.CAPE, PWAT: VAR.PWAT })) sf[n] = mixT(piOf(id, 0));
  const ps = sf.PS;
  if (!(ps > 300 && ps < 1100)) throw new Error('invalid surface pressure');
  if (!Number.isFinite(sf.T2)) throw new Error('missing 2 m temperature');
  const levels = [];
  for (const lev of (a.levels || []).map(Number).filter(Number.isFinite).sort((x, y) => y - x)) {
    const T = mixT(piOf(VAR.T, lev)), Q = mixT(piOf(VAR.Q, lev)), U = mixT(piOf(VAR.U, lev)), V = mixT(piOf(VAR.V, lev)), W = mixT(piOf(VAR.W, lev)), Z = mixT(piOf(VAR.Z, lev));
    if (!Number.isFinite(T) || !Number.isFinite(Z)) continue;
    const q = Number.isFinite(Q) ? Q : null;
    const e = q != null ? (q / 1000) * lev / Math.max(EPS + (q / 1000) * (1 - EPS), 1e-6) : NaN;
    const RH = Number.isFinite(e) ? Math.max(0, Math.min(100, 100 * e / esHPa(T))) : NaN;
    const Td = Number.isFinite(e) ? tdFromE(e) : NaN;
    levels.push({ pressure: lev, height: Z, temp: T, dew_point: Td, rh: RH, mixing_ratio: q, wind_u: U, wind_v: V, omega: W });
  }
  const valid = levels.filter(l => l.pressure < ps - 0.5);
  if (!valid.length) throw new Error('no pressure levels above the surface');
  const low = valid[0];
  const tdSurf = Number.isFinite(sf.TD2) ? sf.TD2 : tdFromE(esHPa(sf.T2) * 0.5);
  const qs = qFromTd(sf.T2, tdSurf, ps);
  const tMean = ((sf.T2 + 273.15) + (low.temp + 273.15)) / 2;
  const lowQ = Number.isFinite(low.mixing_ratio) ? low.mixing_ratio : 0;
  const tvMean = tMean * (1 + 0.608 * ((qs / 1000) + (lowQ / 1000)) / 2);
  const zSurf = low.height - (RD * tvMean / G0) * Math.log(ps / low.pressure);
  return {
    source: a.src || 'NOAA/NCEP GFS 0.25°', cycle: a.cycle, hour: rnd(f, 1), valid_time: isoAt(a.cycle, f),
    issued_at: a.issued ? new Date(a.issued).toISOString() : null, lat, lon,
    surface: {
      pressure: rnd(ps), height: rnd(zSurf, 0), temp: rnd(sf.T2), dew_point: rnd(tdSurf), rh: rnd(rhFromQT(sf.T2, ps, qs), 1), mixing_ratio: rnd(qs),
      wind_u: rnd(sf.U10), wind_v: rnd(sf.V10), cape: rnd(sf.CAPE), pwat: rnd(sf.PWAT)
    },
    levels: valid.map(l => ({
      pressure: l.pressure, height: rnd(l.height, 0), temp: rnd(l.temp), dew_point: rnd(l.dew_point), rh: rnd(l.rh, 1),
      mixing_ratio: rnd(l.mixing_ratio), wind_u: rnd(l.wind_u), wind_v: rnd(l.wind_v), omega: rnd(l.omega)
    }))
  };
}

async function gefsManifest(env) {
  const m = await gfsJson(env, 'gefs/gefs.json');
  if (!(m && m.v === 1 && /^\d{10}$/.test(m.cycle || '') && Array.isArray(m.members) && m.members.length === 31 && m.point && m.point.files))
    throw new Error('GEFS manifest unavailable');
  return m;
}
function percentile(sorted, p) { const n = sorted.length; if (!n) return null; const pos = (n - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos); return +(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)).toFixed(2); }
function percentiles(vals) { const s = vals.slice().sort((a, b) => a - b); return { p10: percentile(s, .1), p50: percentile(s, .5), p90: percentile(s, .9) }; }
function rainStats(vals, threshold) {
  const total = vals.length; let wet = 0;
  for (const v of vals) if (v >= threshold) wet++;
  const pct = total ? wet / total * 100 : 0;
  const label = total === 0 || wet === 0 || pct < 5 ? '<5%' : pct > 95 ? '>95%' : Math.round(pct / 5) * 5 + '%';
  return { wet, total, pct: +pct.toFixed(1), label };
}
function dayFn(tz) {
  if (!tz) return ms => new Date(ms).toISOString().slice(0, 10);
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return ms => { const o = {}; for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = p.value; return `${o.year}-${o.month}-${o.day}`; };
}

async function gefsDaily(env, url) {
  const { lat, lon } = coordParams(url);
  const tzRaw = url.searchParams.get('tz'), tz = tzRaw && tzRaw.trim() ? tzRaw.trim() : null;
  let dayOf;
  try { dayOf = dayFn(tz); } catch { throw bad('tz must be a valid IANA time zone, e.g. Europe/Lisbon.'); }
  const m = await gefsManifest(env), sec = m.point;
  const tile = +sec.tile || 10, NR = Math.round(180 / tile), NC = Math.round(360 / tile), lonN = ((lon % 360) + 360) % 360;
  const r = Math.min(NR - 1, Math.max(0, Math.floor((lat + 90) / tile))), c = Math.floor(lonN / tile) % NC;
  const key = `r${r}c${c}`, bytes = sec.files[key];
  if (!bytes) throw bad('No ensemble tile for that location.', 404);
  const t = await gfsTile(env, `${m.cycle}|point|${key}`, `gefs/${m.cycle}/${sec.prefix}${key}.bin.gz`);
  if (t.cycle !== +m.cycle || t.nt !== sec.nt || t.npl !== sec.nplanes || Math.abs(t.step - sec.res) > 1e-6)
    throw new Error('ensemble tile header mismatch');
  const N = +sec.nmembers || m.members.length, id = m.vars, idx = new Map();
  t.planes.forEach((p, i) => { const k = `${p.id}|${p.member}`; if (!idx.has(k)) idx.set(k, i); });
  const piA = [], piX = [], piN = [];
  for (let mi = 0; mi < N; mi++) {
    const a = idx.get(`${id.APCP}|${mi}`), x = idx.get(`${id.TMAX}|${mi}`), n = idx.get(`${id.TMIN}|${mi}`);
    if (a == null || x == null || n == null) throw new Error('ensemble member missing');
    piA.push(a); piX.push(x); piN.push(n);
  }
  const times = t.times.map(Number), cms = cycleMs(m.cycle), map = new Map();
  for (let ti = 0; ti < times.length; ti++) {
    const fh = times[ti]; if (!Number.isFinite(fh)) continue;
    const date = dayOf(cms + (fh - 3) * 3600e3);   // centre of the [fh-6, fh] window
    let d = map.get(date);
    if (!d) { d = { date, windows: [], apcp: new Array(N).fill(0), tmax: new Array(N).fill(-Infinity), tmin: new Array(N).fill(Infinity) }; map.set(date, d); }
    d.windows.push(fh);
    for (let mi = 0; mi < N; mi++) {
      const a = sampleTile(t, ti, piA[mi], lat, lon), x = sampleTile(t, ti, piX[mi], lat, lon), n = sampleTile(t, ti, piN[mi], lat, lon);
      d.apcp[mi] += a > 0 ? a : 0;
      if (x > d.tmax[mi]) d.tmax[mi] = x;
      if (n < d.tmin[mi]) d.tmin[mi] = n;
    }
  }
  const days = [...map.values()].sort((a, b) => a.date < b.date ? -1 : 1).map(d => {
    const apcp = d.apcp.map(v => +v.toFixed(2)), tmax = d.tmax.map(v => +v.toFixed(2)), tmin = d.tmin.map(v => +v.toFixed(2));
    return { date: d.date, windows: d.windows, rain: rainStats(apcp, 1), tmax: percentiles(tmax), tmin: percentiles(tmin) };
  });
  return {
    source: 'NOAA/NCEP GEFS 0.5° (31 members)', cycle: m.cycle, issued_at: m.issued ? new Date(m.issued).toISOString() : null,
    members: N, timezone: tz || 'UTC', rain_threshold_mm: 1, lat, lon, days
  };
}

async function gefsZ500(env, url) {
  const { lat, lon } = coordParams(url);
  const hourRaw = url.searchParams.get('hour');
  const m = await gefsManifest(env), sec = m.spaghetti;
  if (!sec || !sec.files) throw new Error('spaghetti unavailable');
  const avail = Object.keys(sec.files).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!avail.length) throw new Error('spaghetti unavailable');
  let hour = 24;
  if (hourRaw !== null && hourRaw.trim() !== '') {
    hour = Number(hourRaw);
    if (!Number.isFinite(hour) || !Number.isInteger(hour) || !avail.includes(hour)) throw bad('hour must be one of: ' + avail.join(', ') + '.');
  } else if (!avail.includes(hour)) hour = avail[0];
  const hh = String(hour).padStart(3, '0');
  const t = await gfsTile(env, `${m.cycle}|z500|${hh}`, `gefs/${m.cycle}/${sec.prefix}${hh}.bin.gz`);
  if (t.cycle !== +m.cycle || t.nt !== sec.nt || t.nx !== sec.nx || t.ny !== sec.ny || t.npl !== sec.nmembers || Math.abs(t.step - sec.res) > 1e-6)
    throw new Error('spaghetti tile header mismatch');
  const N = sec.nmembers, vals = new Array(N).fill(NaN);
  for (let pi = 0; pi < t.npl; pi++) {
    const p = t.planes[pi], mi = p.member != null ? p.member : pi;
    if (mi >= 0 && mi < N) vals[mi] = sampleTile(t, 0, pi, lat, lon);
  }
  if (vals.some(v => !Number.isFinite(v))) throw new Error('spaghetti member missing');
  const members = vals.map(v => +v.toFixed(1));
  const mean = members.reduce((s, v) => s + v, 0) / N;
  const std = Math.sqrt(members.reduce((s, v) => s + (v - mean) ** 2, 0) / N);
  const pct = percentiles(vals);
  return {
    source: 'NOAA/NCEP GEFS 0.5° (31 members)', cycle: m.cycle, issued_at: m.issued ? new Date(m.issued).toISOString() : null,
    hour, valid_time: isoAt(m.cycle, hour), lat, lon, level_hpa: sec.level || 500, unit: 'gpm',
    members,
    stats: { mean: +mean.toFixed(1), min: Math.min(...members), max: Math.max(...members), p10: pct.p10, p50: pct.p50, p90: pct.p90, std: +std.toFixed(1) }
  };
}

function spec(origin) {
  const q = (name) => ({ name, in: 'query', required: true, description: PARAMS[name].description, schema: { type: 'number', minimum: PARAMS[name].min, maximum: PARAMS[name].max, example: PARAMS[name].example } });
  const op = (summary, parameters = []) => ({ get: { summary, parameters, responses: { 200: { description: 'OK' }, 400: { description: 'Bad parameter' }, 401: { description: 'Missing or invalid API key' }, 404: { description: 'Not found' }, 429: { description: 'Rate limited' }, 502: { description: 'Data unavailable' } } } });
  const latQ = { name: 'lat', in: 'query', required: true, description: 'Latitude in degrees', schema: { type: 'number', minimum: -90, maximum: 90, example: 38.72 } };
  const lonQ = { name: 'lon', in: 'query', required: true, description: 'Longitude in degrees', schema: { type: 'number', minimum: -180, maximum: 180, example: -9.14 } };
  const paths = {};
  for (const [k, [summary, unit, needs]] of Object.entries(CALC)) paths[`${P}/calc/${k}`] = op(`${summary}. Result in ${unit}.`, needs.map(q));
  paths[`${P}/forecast/stations`] = op('SkyCAST stations with a current forecast.');
  paths[`${P}/forecast/{station}`] = op('Hourly SkyCAST temperature for one station (times in UTC).', [
    { name: 'station', in: 'path', required: true, description: 'Station id from /forecast/stations', schema: { type: 'string' } },
    { name: 'lead', in: 'query', required: false, description: '1 = tomorrow, 2 = the day after', schema: { type: 'integer', enum: [1, 2] } }]);
  paths[`${P}/scores`] = op('SkyCAST and GFS verification over the last 30 days.');
  paths[`${P}/gfs/profile`] = op('Vertical GFS profile at a point: surface plus 7 pressure levels (925–200 hPa), up to 72 h ahead.', [
    latQ, lonQ,
    { name: 'hour', in: 'query', required: false, description: 'Forecast hour from the cycle, 0–72 (default 0; interpolated between 6-hour steps)', schema: { type: 'number', minimum: 0, maximum: 72, example: 0 } }]);
  paths[`${P}/ensemble`] = op('GEFS 31-member daily summary at a point: chance of rain (≥ 1 mm daily total) and TMAX/TMIN percentiles, up to 192 h ahead.', [
    latQ, lonQ,
    { name: 'tz', in: 'query', required: false, description: 'IANA time zone for daily grouping (default UTC)', schema: { type: 'string', example: 'Europe/Lisbon' } }]);
  paths[`${P}/ensemble/z500`] = op('GEFS 31-member 500 hPa geopotential height at a point for one forecast hour.', [
    latQ, lonQ,
    { name: 'hour', in: 'query', required: false, description: 'Forecast hour from the cycle, 6–192 in steps of 6 (default 24)', schema: { type: 'integer', minimum: 6, maximum: 192, example: 24 } }]);
  return { openapi: '3.1.0', info: { title: 'SkyLab API', version: '1.0.0', description: 'Free and read-only. 60 requests per minute.' }, servers: [{ url: origin }], components: { securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-API-Key' } } }, security: [{ key: [] }], paths };
}

/* Counts one request per key per UTC day. A failure here never breaks the API. */
async function record(env, hash, failed) {
  try {
    await env.DB.prepare("INSERT INTO api_usage (key_hash, day, requests, errors) VALUES (?, date('now'), 1, ?) ON CONFLICT (key_hash, day) DO UPDATE SET requests = requests + 1, errors = errors + excluded.errors")
      .bind(hash, failed ? 1 : 0).run();
  } catch (e) { console.warn('usage not recorded', e && e.message); }
}

export default {
  async fetch(request, env, ctx) {
    const meter = {};
    const response = await handle(request, env, meter);
    if (meter.hash) ctx.waitUntil(record(env, meter.hash, response.status >= 400));
    return response;
  }
};

async function handle(request, env, meter) {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEAD });
    if (await isLocked(env)) return fail(503, 'The service is temporarily unavailable.');
    if (request.method !== 'GET') return fail(405, 'Only GET is supported.');
    if (env.LIMITER && !(await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' })).success)
      return fail(429, 'Too many requests. Try again in a minute.', { 'Retry-After': '60' });
    if (path === `${P}/openapi.json`) return send(spec(url.origin), 200, 3600);
    const key = request.headers.get('X-API-Key') || '';
    if (!/^sky_[a-f0-9]{48}$/.test(key)) return fail(401, 'Send your API key in the X-API-Key header.');
    try {
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map(x => x.toString(16).padStart(2, '0')).join('');
      let known;
      try { known = await env.DB.prepare('SELECT 1 FROM api_keys WHERE key_hash = ?').bind(hash).first(); }
      catch (e) {
        if (/no such table/i.test(String(e && e.message))) return fail(401, 'Unknown or revoked API key.');
        throw e;
      }
      if (!known) return fail(401, 'Unknown or revoked API key.');
      meter.hash = hash;
      if (env.LIMITER && !(await env.LIMITER.limit({ key: hash })).success) return fail(429, 'Too many requests for this key.', { 'Retry-After': '60' });
      const calc = path.match(/^\/public\/v1\/calc\/([a-z_]+)$/);
      if (calc) {
        if (!Object.hasOwn(CALC, calc[1])) return fail(404, 'Unknown metric.');
        const [, unit, needs, fn] = CALC[calc[1]], v = {};
        for (const n of needs) {
          const raw = url.searchParams.get(n), x = Number(raw);
          if (raw === null || raw.trim() === '' || !Number.isFinite(x) || x < PARAMS[n].min || x > PARAMS[n].max)
            return fail(400, `${n} must be a number from ${PARAMS[n].min} to ${PARAMS[n].max}.`);
          v[n] = x;
        }
        return send({ metric: calc[1], value: +fn(v).toFixed(4), unit, inputs: v }, 200, 86400);
      }
      if (path === `${P}/scores`) return send(await stored(env, 'scores.json'), 200, 300);
      const fc = path.match(/^\/public\/v1\/forecast\/([A-Za-z0-9_-]{4,20})$/);
      if (fc) {
        const d = await stored(env, 'latest.json');
        if (fc[1] === 'stations') {
          const seen = new Map(d.stations.map(s => [s.id, { id: s.id, name: s.name, lat: s.lat, lon: s.lon }]));
          return send({ issue: d.issue, stations: [...seen.values()] }, 200, 300);
        }
        const lead = url.searchParams.get('lead');
        if (lead && !['1', '2'].includes(lead)) return fail(400, 'lead must be 1 or 2.');
        const rows = d.stations.filter(s => s.id === fc[1] && (!lead || s.lead === +lead));
        if (!rows.length) return fail(404, 'No forecast for that station.');
        const { id, name, lat, lon } = rows[0];
        return send({ issue: d.issue, generated_at: d.generated_at, station: { id, name, lat, lon },
          hours: rows.map(r => ({ valid_time: r.valid_time + 'Z', lead: r.lead, temp: r.temp, gfs: r.gfs, bias: r.bias })) }, 200, 300);
      }
      if (path === `${P}/gfs/profile`) return send(await gfsProfile(env, url), 200, 300);
      if (path === `${P}/ensemble`) return send(await gefsDaily(env, url), 200, 300);
      if (path === `${P}/ensemble/z500`) return send(await gefsZ500(env, url), 200, 300);
      return fail(404, `Unknown route. See ${P}/openapi.json`);
    } catch (e) {
      if (e && e.status && e.status < 500) return fail(e.status, e.message);
      console.warn('[api]', e.message);
      return fail(502, 'The data is unavailable right now.');
    }
}

/* "Twice two makes four seems to me simply a piece of insolence."
   — Fyodor Dostoevsky, Notes from Underground, trans. Constance Garnett */
