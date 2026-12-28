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
  let on = false;
  try {
    const r = await env.DB.prepare("SELECT value FROM sec_state WHERE key='lockdown'").first();
    if (r) { try { on = JSON.parse(r.value) != null; } catch { on = true; } }
  } catch { /* missing table or DB down: fail open, like the main worker's cache */ }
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

async function stored(env, file) {
  const r = await fetch(`${env.FC_BASE}/${file}`, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '400-599': 0 } }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('upstream ' + r.status);
  return r.json();
}

function spec(origin) {
  const q = (name) => ({ name, in: 'query', required: true, description: PARAMS[name].description, schema: { type: 'number', minimum: PARAMS[name].min, maximum: PARAMS[name].max, example: PARAMS[name].example } });
  const op = (summary, parameters = []) => ({ get: { summary, parameters, responses: { 200: { description: 'OK' }, 400: { description: 'Bad parameter' }, 401: { description: 'Missing or invalid API key' }, 404: { description: 'Not found' }, 429: { description: 'Rate limited' }, 502: { description: 'Data unavailable' } } } });
  const paths = {};
  for (const [k, [summary, unit, needs]] of Object.entries(CALC)) paths[`${P}/calc/${k}`] = op(`${summary}. Result in ${unit}.`, needs.map(q));
  paths[`${P}/forecast/stations`] = op('SkyCAST stations with a current forecast.');
  paths[`${P}/forecast/{station}`] = op('Hourly SkyCAST temperature for one station (times in UTC).', [
    { name: 'station', in: 'path', required: true, description: 'Station id from /forecast/stations', schema: { type: 'string' } },
    { name: 'lead', in: 'query', required: false, description: '1 = tomorrow, 2 = the day after', schema: { type: 'integer', enum: [1, 2] } }]);
  paths[`${P}/scores`] = op('SkyCAST and GFS verification over the last 30 days.');
  return { openapi: '3.1.0', info: { title: 'SkyLab API', version: '1.0.0', description: 'Free and read-only. 60 requests per minute.' }, servers: [{ url: origin }], components: { securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-API-Key' } } }, security: [{ key: [] }], paths };
}

export default {
  async fetch(request, env) {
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
      if (!await env.DB.prepare('SELECT 1 FROM api_keys WHERE key_hash = ?').bind(hash).first()) return fail(401, 'Unknown or revoked API key.');
      if (env.LIMITER && !(await env.LIMITER.limit({ key: hash })).success) return fail(429, 'Too many requests for this key.', { 'Retry-After': '60' });
      const calc = path.match(/^\/public\/v1\/calc\/([a-z_]+)$/);
      if (calc) {
        if (!Object.hasOwn(CALC, calc[1])) return fail(404, 'Unknown metric.');
        const [, unit, needs, fn] = CALC[calc[1]], v = {};
        for (const n of needs) {
          const raw = url.searchParams.get(n), x = Number(raw);
          if (!raw || !(x >= PARAMS[n].min && x <= PARAMS[n].max)) return fail(400, `${n} must be a number from ${PARAMS[n].min} to ${PARAMS[n].max}.`);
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
      return fail(404, `Unknown route. See ${P}/openapi.json`);
    } catch (e) {
      console.warn('[api]', e.message);
      return fail(502, 'The data is unavailable right now.');
    }
  }
};

/* "Take but degree away, untune that string, / And, hark, what discord follows!"
   — William Shakespeare, Troilus and Cressida, Act 1, Scene 3 */