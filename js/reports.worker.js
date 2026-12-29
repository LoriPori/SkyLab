/* Skylab · reports.js (Worker) — crowdsourced weather reports.
   GET  /reports?lat&lon   public: distinct users per condition within 10 km, last 60 min
   POST /api/reports       signed-in: replaces the caller's active report, then pushes nearby devices
   One active report per user, so every count is a count of people, never of clicks. */

export const REPORT_RADIUS_KM = 10, REPORT_TTL_MS = 60 * 60e3;
export const REPORT_PUSH_MIN = 2;              // never push on a single person's word
const PUSH_COOLDOWN_MS = 60 * 60e3;            // per device and per condition
const PUSH_MAX_SENDS = 15;                     // stays inside the Workers subrequest budget

/* kind: [English, Portuguese, may trigger a push] */
const KINDS = {
  rain:  ['rain', 'chuva', true],
  storm: ['a thunderstorm', 'trovoada', true],
  hail:  ['hail', 'granizo', true],
  snow:  ['snow', 'neve', true],
  fog:   ['fog', 'nevoeiro', true],
  wind:  ['strong wind', 'vento forte', true],
  flood: ['flooding', 'inundações', true],
  cloud: ['cloudy skies', 'céu nublado', false],
  clear: ['clear skies', 'céu limpo', false]
};

const DDL = [
  `CREATE TABLE IF NOT EXISTS weather_reports (
     user_id TEXT NOT NULL, kind TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, ts INTEGER NOT NULL,
     PRIMARY KEY (user_id, kind))`,
  'CREATE INDEX IF NOT EXISTS idx_reports_area ON weather_reports(lat, lon, ts)',
  `CREATE TABLE IF NOT EXISTS report_push_seen (
     endpoint TEXT NOT NULL, kind TEXT NOT NULL, ts INTEGER NOT NULL,
     PRIMARY KEY (endpoint, kind))`
];
let ready = null;
export function ensureReportTables(env) {
  if (!ready) ready = env.DB.batch(DDL.map(s => env.DB.prepare(s))).catch(e => { ready = null; throw e; });
  return ready;
}

function km(a, b, c, d) {
  const r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
}
const validPos = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/* Bounding-box prefilter for the index; callers apply the exact distance. */
async function recentAround(env, lat, lon, radiusKm) {
  const dLat = radiusKm / 111, dLon = dLat / Math.max(.05, Math.cos(lat * Math.PI / 180));
  const wraps = lon - dLon < -180 || lon + dLon > 180;   // antimeridian: rely on the distance check
  const { results } = await env.DB.prepare(
    `SELECT user_id, kind, lat, lon FROM weather_reports
     WHERE ts > ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY ts DESC LIMIT 1000`
  ).bind(Date.now() - REPORT_TTL_MS, lat - dLat, lat + dLat, wraps ? -180 : lon - dLon, wraps ? 180 : lon + dLon).all();
  return results || [];
}

function countNear(rows, lat, lon, skipUser) {
  const users = {};
  for (const r of rows) {
    if (r.user_id === skipUser || km(lat, lon, r.lat, r.lon) > REPORT_RADIUS_KM) continue;
    (users[r.kind] || (users[r.kind] = new Set())).add(r.user_id);
  }
  return Object.entries(users).map(([kind, set]) => ({ kind, users: set.size })).sort((a, b) => b.users - a.users);
}

export async function routeReportsRead(url, env, cors, jsonResponse) {
  const rawLat = url.searchParams.get('lat'), rawLon = url.searchParams.get('lon');
  const lat = rawLat ? +rawLat : NaN, lon = rawLon ? +rawLon : NaN;
  if (!validPos(lat, lon)) return jsonResponse({ error: 'Localização inválida.' }, 400, cors);
  if (!env.DB) return jsonResponse({ error: 'Serviço indisponível.' }, 503, cors);
  await ensureReportTables(env);
  const reports = countNear(await recentAround(env, lat, lon, REPORT_RADIUS_KM), lat, lon);
  return jsonResponse({ reports, radiusKm: REPORT_RADIUS_KM, minutes: REPORT_TTL_MS / 60e3 }, 200,
    { ...cors, 'Cache-Control': 'no-store' });
}

export async function routeReportsWrite(sec, request, { jsonResponse, requireAuth, rateLimit, bodyOr, sendPush }) {
  const { env, cors, ctx } = sec;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const uid = a.user.user_id;
  const limited = await rateLimit(sec, 'report', 6, 600e3, { who: uid, strike: false }); if (limited) return limited;
  const parsed = await bodyOr(sec, request, 1024); if (parsed.res) return parsed.res;

  const { lat, lon, kinds } = parsed.body;
  const list = Array.isArray(kinds) ? [...new Set(kinds)] : [];
  if (typeof lat !== 'number' || typeof lon !== 'number' || !validPos(lat, lon))
    return jsonResponse({ error: 'Localização inválida.' }, 400, cors);
  if (!list.length || list.length > 3 || !list.every(k => typeof k === 'string' && Object.hasOwn(KINDS, k)) || (list.includes('clear') && list.length > 1))
    return jsonResponse({ error: 'Relato inválido.' }, 400, cors);

  await ensureReportTables(env);
  const la = +lat.toFixed(2), lo = +lon.toFixed(2), now = Date.now();   // ~1 km: we never keep an exact position
  await env.DB.batch([
    env.DB.prepare('DELETE FROM weather_reports WHERE user_id = ?').bind(uid),
    ...list.map(k => env.DB.prepare('INSERT INTO weather_reports(user_id,kind,lat,lon,ts) VALUES(?,?,?,?,?)').bind(uid, k, la, lo, now))
  ]);
  ctx.waitUntil(notifyNearby(env, { lat: la, lon: lo, kinds: list, uid }, sendPush)
    .catch(e => console.warn('[reports]', e.message)));
  return jsonResponse({ success: true }, 200, cors);
}

function composePush(sub, hits, siteUrl) {
  const pt = sub.lang === 'pt';
  const lines = hits.map(h => pt
    ? `${h.users} utilizadores reportaram ${KINDS[h.kind][1]}`
    : `${h.users} users reported ${KINDS[h.kind][0]}`);
  return {
    title: `${sub.name || 'Skylab'} · ${pt ? 'Relatos perto de ti' : 'Reports near you'}`,
    body: lines.join(' · ') + (pt ? ' na última hora.' : ' in the last hour.'),
    tag: 'skylab-reports', url: siteUrl
  };
}

export async function notifyNearby(env, report, sendPush) {
  if (!env.VAPID_PRIVATE_JWK || !report.kinds.some(k => KINDS[k][2])) return 0;
  // 2× radius: a device 10 km from this report may count reports up to 10 km from itself
  const rows = await recentAround(env, report.lat, report.lon, REPORT_RADIUS_KM * 2);
  const dLat = REPORT_RADIUS_KM / 111, dLon = dLat / Math.max(.05, Math.cos(report.lat * Math.PI / 180));
  const { results } = await env.DB.prepare(
    'SELECT * FROM push_subs WHERE user_id != ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 200'
  ).bind(report.uid, report.lat - dLat, report.lat + dLat, report.lon - dLon, report.lon + dLon).all();

  let sent = 0;
  for (const sub of results || []) {
    if (sent >= PUSH_MAX_SENDS) break;
    if (km(report.lat, report.lon, sub.lat, sub.lon) > REPORT_RADIUS_KM) continue;
    const eligible = countNear(rows, sub.lat, sub.lon, sub.user_id)
      .filter(h => report.kinds.includes(h.kind) && KINDS[h.kind][2] && h.users >= REPORT_PUSH_MIN);
    const hits = [];
    for (const h of eligible) {
      // atomic claim: two reports arriving together cannot both notify this device
      const now = Date.now();
      const claim = await env.DB.prepare(
        `INSERT INTO report_push_seen(endpoint,kind,ts) VALUES(?,?,?)
         ON CONFLICT(endpoint,kind) DO UPDATE SET ts = excluded.ts WHERE report_push_seen.ts < ?`
      ).bind(sub.endpoint, h.kind, now, now - PUSH_COOLDOWN_MS).run();
      if (claim.meta.changes) hits.push(h);
    }
    if (!hits.length) continue;
    sent++;
    try { await sendPush(env, sub, composePush(sub, hits, env.SITE_URL || 'https://loripori.github.io/SkyLab/')); }
    catch (e) { console.warn('[reports] push', e.message); }
  }
  return sent;
}

export async function cleanupReports(env) {
  await ensureReportTables(env);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM weather_reports WHERE ts < ?').bind(now - REPORT_TTL_MS),
    env.DB.prepare('DELETE FROM report_push_seen WHERE ts < ?').bind(now - PUSH_COOLDOWN_MS)
  ]);
}

/* "Rumour is a pipe / Blown by surmises, jealousies, conjectures."
   — William Shakespeare, Henry IV, Part 2, Induction */
