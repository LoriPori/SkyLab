/**
 * =========================================================================
 * SKYLAB UNIFIED CLOUDFLARE WORKER — v9 (blindado)
 *
 * CAMADA 0  Endurecimento base: rate limit, validação, tokens de sessão em hash,
 *           comparações em tempo constante, erros genéricos, cabeçalhos de segurança,
 *           CORS estrito, Origin obrigatório em /api, Turnstile opcional, HIBP.
 * MECANISMO 1  LOCKDOWN — bloqueia TODO o sistema (503) e revoga todas as sessões
 *           até tu desbloqueares manualmente (só via wrangler, não existe endpoint).
 * MECANISMO 2  BARREIRA ADAPTATIVA — honeypots, bans progressivos, tarpit (atrasa
 *           o atacante), tokens-isco (decoy) e canários na base de dados.
 *
 * Variáveis/segredos: ver SECURITY.md
 * =========================================================================
 */

import NOWCAST_WASM from './nowcast_wasm.wasm';
import { routeReportsRead, routeReportsWrite, cleanupReports, ensureReportTables } from './reports.js';
import { runStormPush as runStormPushScan } from './storm.js';

const ALLOWED_PROD = ['https://loripori.github.io'];
const LOCAL_ORIGINS = [
  'http://localhost:8000',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:3000'
];
// Dev origins are only accepted when explicitly enabled via wrangler vars/secrets.
const allowedOrigins = env => (env && (env.ALLOW_LOCAL_ORIGINS === '1' || env.DEV === '1'))
  ? [...ALLOWED_PROD, ...LOCAL_ORIGINS] : ALLOWED_PROD;

const SESSION_DAYS = 14;
const MAX_SESSIONS_PER_USER = 10;
const MAX_BODY = 64 * 1024;
const PREFS_MAX_BODY = 512 * 1024;   // CRDT document (all synced prefs in one blob) can be larger than a normal request
const PREFS_MAX_VALUE = 200000;     // chars, for the _crdt blob; other keys stay at 20000
const MAX_PUSH_SUBS_PER_USER = 5;
const LOCK_CACHE_MS = 5000;
const STRIKE_DECAY = 24 * 3600e3;               // strikes esquecem-se após 24 h sem incidentes
const LADDER = [[60, 7 * 864e5], [30, 864e5], [15, 36e5], [8, 9e5]];   // [strikes, duração do ban]
const TRIPWIRES = {                              // padrões de ataque distribuído (só ALERTAM; ver TRIPWIRE_LOCKDOWN)
  auth_fail: { windowMs: 600e3, events: 500, ips: 40 },   // credential stuffing distribuído
  bad_token: { windowMs: 600e3, events: 3000, ips: 100 }  // adivinhação massiva de tokens
};
const TRIPWIRE_ALERT_GAP = 3600e3, TRIPWIRE_LAST = new Map();   // no máximo 1 alerta/hora por tipo (por isolate)
const DUMMY_SALT = '00000000000000000000000000000000';

const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const randHex = n => { const b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); };
async function sha256Hex(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function ipHashOf(env, ip) {
  // SEC_SECRET is validated at the entry point (fetch). Do not fall back to a
  // plain SHA-256 of the IP: over the IPv4 space that is trivially reversible.
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SEC_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(ip))).slice(0, 32);
}

export default {
  async fetch(request, env, ctx) {
    // FAIL CLOSED: without SEC_SECRET, ipHashOf() cannot anonymise IP addresses.
    // A plain SHA-256 of an IPv4 address is reversible in seconds on a laptop, so
    // every row in sec_bans / sec_events / sec_rate would effectively store plaintext IPs.
    // Set SEC_SECRET with `wrangler secret put SEC_SECRET` (see SECURITY.md).
    // Loopback IPs (wrangler dev) are exempt so local testing keeps working.
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '';
    if (!env.SEC_SECRET && !loopback) {
      console.error('[fatal] SEC_SECRET is not set — refusing to serve (IP hashes would be reversible)');
      return new Response('Service misconfigured', { status: 503 });
    }

    const url = new URL(request.url);
    let res;
    try {
      res = await handle(request, env, ctx, url);
    } catch (e) {
      console.error('[fatal]', e && e.message);
      res = jsonResponse({ error: 'Erro interno.' }, 500, makeCors(request.headers.get('Origin') || '', env));
    }
    return harden(res, url);
  },

  async scheduled(event, env, ctx) {
    const now = Date.now();
    const when = event && event.scheduledTime != null ? event.scheduledTime : now;
    const halfHour = new Date(when).getUTCMinutes() % 30 === 0;    // cron runs every 10 min; weather push stays 30-min
    if (!(await getLockdown(env))) {                              // em lockdown não se envia nem se grava nada
      if (halfHour) {
        ctx.waitUntil(runPush(env));
        ctx.waitUntil(runJournal(env));
      }
      ctx.waitUntil(runStormPush(env));
      ctx.waitUntil(runWarningPush(env).catch(e => console.warn('[cron] ipma', e.message)));
    }
    ctx.waitUntil(cleanupReports(env).catch(e => console.warn('[cron] reports', e.message)));
    ctx.waitUntil(env.DB.batch([
      env.DB.prepare("DELETE FROM sessions WHERE datetime(expires_at) < datetime('now')"),
      env.DB.prepare('DELETE FROM sec_rate WHERE reset_at < ?').bind(now),
      env.DB.prepare('DELETE FROM email_codes WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM sec_events WHERE ts < ?').bind(now - 7 * 864e5),
      env.DB.prepare('DELETE FROM sec_bans WHERE until < ? AND updated_at < ?').bind(now, now - 7 * 864e5)
    ]).catch(e => console.warn('[cron]', e.message)));
  }
};

/* ======================================================================== */
/*  PIPELINE PRINCIPAL                                                       */
/* ======================================================================== */
async function handle(request, env, ctx, url) {
  const origin = request.headers.get('Origin') || '';
  const cors = makeCors(origin, env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  const sec = {
    env, ctx, cors, ip,
    ipHash: await ipHashOf(env, ip),
    trusted: (env.TRUSTED_IPS || '').split(',').map(s => s.trim()).filter(Boolean).includes(ip)
  };
  const p = url.pathname, m = request.method;

  // ---- MECANISMO 1: lockdown total -------------------------------------
  if (await getLockdown(env)) return lockedResponse(sec);

  // ---- MECANISMO 2: armadilhas e bans ----------------------------------
  if (!sec.trusted) {
    if (HONEY.test(p)) {
      // Os browsers enviam sempre Sec-Fetch-Site; scanners/curl não. Sem esta guarda, qualquer página externa podia
      // fazer o browser de um visitante pedir /.env (<img src>) e deixá-lo banido (24 h) do Skylab ("ban poisoning").
      if (request.headers.get('Sec-Fetch-Site')) return new Response('Not found', { status: 404, headers: cors });
      return springTrap(sec, url);
    }
    if (await isBanned(sec)) return bannedResponse(sec, url, request);
  }

  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(m)) return jsonResponse({ error: 'Método não permitido.' }, 405, cors);

  // ---- ROTAS /api (exigem Origin do teu site) --------------------------
  if (p.startsWith('/api/')) {
    if (!allowedOrigins(env).includes(origin)) return jsonResponse({ error: 'Origem não permitida.' }, 403, cors);
    if (!env.DB) return jsonResponse({ error: 'Serviço indisponível.' }, 503, cors);

    if (p === '/api/auth/signup' && m === 'POST') return routeSignup(sec, request);
    if (p === '/api/auth/signin' && m === 'POST') return routeSignin(sec, request);
    if (p === '/api/auth/verify' && m === 'POST') return routeVerify(sec, request);
    if (p === '/api/auth/resend' && m === 'POST') return routeResend(sec, request);
    if (p === '/api/auth/google' && m === 'POST') return routeGoogle(sec, request);
    if (p === '/api/auth/me' && m === 'GET') return routeMe(sec, request);
    if (p === '/api/auth/logout' && m === 'POST') return routeLogout(sec, request);
    if (p === '/api/auth/delete-account' && m === 'POST') return routeDelete(sec, request);
    if (p === '/api/prefs' && (m === 'GET' || m === 'PUT')) return routePrefs(sec, request);
    if (p === '/api/journal' && (m === 'GET' || m === 'PUT' || m === 'DELETE')) return routeJournal(sec, request);
    if (p === '/api/keys' && ['GET', 'POST', 'DELETE'].includes(m)) return routeKeys(sec, request, url);
    if (p === '/api/translate' && m === 'POST') return routeTranslate(sec, request);
    if (p === '/api/journal/report' && m === 'GET') return routeJournalReport(sec, request, url);
    if ((p === '/api/push/subscribe' || p === '/api/push/unsubscribe') && m === 'POST') return routePushSub(sec, request, url);
    if (p === '/api/push/test' && m === 'POST') return routePushTest(sec, request);
    if (p === '/api/reports' && m === 'POST') return routeReportsWrite(sec, request, { jsonResponse, requireAuth, rateLimit, bodyOr, sendPush });
    return jsonResponse({ error: 'Not found' }, 404, cors);
  }

  // ---- ROTAS METEOROLÓGICAS: limite em memória por IP ------------------
  const cls = /^\/(clouds|owm|rv)\//.test(p) ? ['tiles', 2400] : p.startsWith('/gfs/') ? ['gfs', 240] : p === '/grid' ? ['grid', 150] : (p === '/marine' || p === '/normals') ? ['om', 40] : ['misc', 120];
  const lim = memLimit(cls[0] + '|' + sec.ipHash, cls[1], 60000);
  if (lim.retry) {
    if (lim.severe) recordFailure(sec, 'flood', cls[0], 3);
    return new Response('Too many requests', { status: 429, headers: { ...cors, 'Retry-After': String(lim.retry) } });
  }

  if (p === '/storms') return stormsRoute(cors);
  if (p === '/reports' && m === 'GET') return routeReportsRead(url, env, cors, jsonResponse);

  if (p === '/colormap' || p === '/v1/colormap') {
    for (const name of ['IMERG_Precipitation_Rate_30min', 'IMERG_Precipitation_Rate', 'IMERG_Rain_Rate']) {
      const r = await fetch(`https://gibs.earthdata.nasa.gov/colormaps/v1.3/${name}.xml`,
        { cf: { cacheTtl: 86400, cacheEverything: true } });
      if (r.ok) {
        const h = new Headers(r.headers);
        for (const [k, v] of Object.entries(cors)) h.set(k, v);
        h.set('X-Colormap', name);
        return new Response(r.body, { status: 200, headers: h });
      }
    }
    return new Response('colormap not found', { status: 404, headers: cors });
  }

  // rota de diagnóstico: desligada por defeito (DEBUG_ROUTES=1 para ativar)
  if (p === '/gibs-layer') {
    if (env.DEBUG_ROUTES !== '1') return new Response('Not found', { status: 404, headers: cors });
    const id = url.searchParams.get('id') || '';
    if (!/^IMERG_[A-Za-z0-9_]+$/.test(id)) return new Response('bad id', { status: 400, headers: cors });
    const r = await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml',
      { cf: { cacheTtl: 900, cacheEverything: true } });
    const xml = await r.text();
    const i = xml.indexOf(`<ows:Identifier>${id}</ows:Identifier>`);
    const seg = i < 0 ? '' : xml.slice(i, xml.indexOf('</Layer>', i));
    const dims = [...seg.matchAll(/<Dimension>[\s\S]*?<\/Dimension>/g)].map(x => x[0]);
    const meta = [...seg.matchAll(/<ows:Metadata[^>]*xlink:href="([^"]+)"[^>]*xlink:title="([^"]*)"/g)].map(x => ({ href: x[1], title: x[2] }));
    const tms = [...seg.matchAll(/<TileMatrixSet>([^<]+)<\/TileMatrixSet>/g)].map(x => x[1]);
    const fmt = (seg.match(/<Format>([^<]+)<\/Format>/) || [])[1] || null;
    return new Response(JSON.stringify({ upstream: r.status, found: i >= 0, tms, fmt, meta, dims }),
      { headers: { ...cors, 'Content-Type': 'application/json' } });
  }

  if (p === '/imerg-latest') {
    const r = await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml',
      { cf: { cacheTtl: 900, cacheEverything: true } });
    const xml = await r.text();
    const i = xml.indexOf('<ows:Identifier>IMERG_Precipitation_Rate_30min</ows:Identifier>');
    const seg = i < 0 ? '' : xml.slice(i, xml.indexOf('</Layer>', i));
    const latest = (seg.match(/<Default>([^<]+)<\/Default>/) || [])[1] || null;
    return new Response(JSON.stringify({ latest }),
      { status: latest ? 200 : 502, headers: { ...cors, 'Content-Type': 'application/json' } });
  }

  const GIBS_OK = ['GOES-East_ABI_GeoColor', 'GOES-West_ABI_GeoColor',
                   'GOES-East_ABI_Band13_Clean_Infrared', 'GOES-West_ABI_Band13_Clean_Infrared', 'Himawari_AHI_Band13_Clean_Infrared', 'IMERG_Precipitation_Rate_30min',
                   'VIIRS_SNPP_CorrectedReflectance_TrueColor', 'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
                   'VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'MODIS_Terra_CorrectedReflectance_TrueColor',
                   'MODIS_Aqua_CorrectedReflectance_TrueColor'];

  if (p === '/gibs-latest') {
    const id = url.searchParams.get('id') || '';
    if (!GIBS_OK.includes(id)) return new Response('bad id', { status: 400, headers: cors });
    const r = await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml',
      { cf: { cacheTtl: 900, cacheEverything: true } });
    const xml = await r.text();
    const i = xml.indexOf(`<ows:Identifier>${id}</ows:Identifier>`);
    const seg = i < 0 ? '' : xml.slice(i, xml.indexOf('</Layer>', i));
    const vals = [...seg.matchAll(/<Value>([^<]+)<\/Value>/g)].map(x => x[1]);
    const last = vals.length ? vals[vals.length - 1].split('/') : [];
    const pm = (last[2] || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/);
    const stepMs = pm ? (((+pm[1] || 0) * 24 + (+pm[2] || 0)) * 60 + (+pm[3] || 0)) * 60000 : null;
    const tms = (seg.match(/<TileMatrixSet>([^<]+)<\/TileMatrixSet>/) || [])[1] || null;
    const fmt = (seg.match(/<Format>([^<]+)<\/Format>/) || [])[1] || '';
    const body = {
      upstream: r.status, found: i >= 0,
      start: last[0] || null, end: last[1] || null, stepMs, tms,
      ext: fmt.includes('jpeg') ? 'jpg' : 'png'
    };
    return new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });
  }

  const IPMA = {
    '/ipma-warnings': 'https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json',
    '/ipma-areas':    'https://api.ipma.pt/open-data/distrits-islands.json'
  };
  if (IPMA[p]) {
    const r = await fetch(IPMA[p], { cf: { cacheTtl: 600, cacheEverything: true } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('Cache-Control', 'public, max-age=300');
    return new Response(r.body, { status: r.status, headers: h });
  }
  if (p === '/ipma-radar') {
    const r = await fetch('https://www.ipma.pt/resources.www/transf/radar/imgs-radar.json',
      { cf: { cacheTtl: 120, cacheEverything: true } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('Cache-Control', 'public, max-age=60');
    return new Response(r.body, { status: r.status, headers: h });
  }

  const cm = p.match(/^\/clouds\/(\d+)\/(\d+)\/(\d+)\.png$/);
  if (cm) {
    if (!env.OWM_KEY) return new Response('no key', { status: 501, headers: cors });
    const [, z, x, y] = cm;
    if (+z > 9) return new Response('zoom', { status: 400, headers: cors });
    const r = await fetch(`https://tile.openweathermap.org/map/clouds_new/${z}/${x}/${y}.png?appid=${env.OWM_KEY}`,
      { cf: { cacheTtl: 900, cacheEverything: true } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('Cache-Control', 'public, max-age=600');
    return new Response(r.body, { status: r.status, headers: h });
  }

  const om = p.match(/^\/owm\/(wind_new|temp_new)\/(\d+)\/(\d+)\/(\d+)\.png$/);
  if (om) {
    if (!env.OWM_KEY) return new Response('no key', { status: 501, headers: cors });
    const [, layer, z, x, y] = om;
    if (+z > 9) return new Response('zoom', { status: 400, headers: cors });
    const r = await fetch(`https://tile.openweathermap.org/map/${layer}/${z}/${x}/${y}.png?appid=${env.OWM_KEY}`,
      { cf: { cacheTtl: 900, cacheEverything: true } });
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('Cache-Control', 'public, max-age=600');
    return new Response(r.body, { status: r.status, headers: h });
  }

  const rv = p.match(/^\/rv\/([A-Za-z0-9_]{4,40})\/256\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d_\d)\.png$/);
  if (rv) return rvRoute(rv, cors, ctx);
  if (p === '/rv/meta') return rvMetaRoute(cors, ctx);

  if (p === '/boot') return bootRoute(url, env, cors);
  if (p === '/gfs/manifest' || p === '/gfs/clouds' || p.startsWith('/gfs/f/') || p.startsWith('/gfs/a/') || p.startsWith('/gfs/c/') || p === '/gfs/ens' || p.startsWith('/gfs/e/')) return gfsRoute(p, env, cors);
  if (p === '/fc/latest' || p === '/fc/scores') return forecastRoute(p, env, cors);
  if (p === '/pressure') return pressureRoute(env, cors);
  if (p === '/marine') return marineRoute(url, env, cors);
  if (p === '/normals') return normalsRoute(url, env, cors);
  if (p === '/grid') return gridRoute(url, env, cors);
  if (p === '/world') return worldRoute(url, env, cors);

  let path = p.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (!path.startsWith('/v1')) path = '/v1' + path;
  if (!['/v1/pollen', '/v1/species'].includes(path)) return new Response('Not found', { status: 404, headers: cors });
  if (!env.ATMO_KEY) return new Response('no key', { status: 501, headers: cors });

  // Só reencaminha parâmetros esperados e validados: impede queimar a quota da ATMO_KEY e furar a cache com query strings arbitrárias
  let qs = '';
  if (path === '/v1/pollen') {
    const sp = url.searchParams;
    const lat = parseFloat(sp.get('lat')), lon = parseFloat(sp.get('lon'));
    const dt = sp.get('dt'), fd = parseInt(sp.get('forecast_days') || '5', 10);
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || (dt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(dt)) || !(fd >= 1 && fd <= 7))
      return new Response('bad params', { status: 400, headers: cors });
    qs = `?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}` + (dt ? `&dt=${dt}` : '') + `&forecast_days=${fd}`;
  }
  const r = await fetch('https://pollenapi.com' + path + qs, {
    headers: { 'x-api-key': env.ATMO_KEY },
    cf: { cacheTtl: 1800, cacheEverything: true }
  });
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(cors)) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}

/* ======================================================================== */
/*  CORS + CABEÇALHOS DE SEGURANÇA                                           */
/* ======================================================================== */
function makeCors(origin, env) {
  const h = {
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400'
  };
  if (allowedOrigins(env).includes(origin)) h['Access-Control-Allow-Origin'] = origin;   // origens não listadas não recebem nada
  return h;
}

function harden(res, url) {
  const h = new Headers(res.headers);
  h.delete('set-cookie');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Frame-Options', 'DENY');
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  if (url.pathname.startsWith('/api/')) h.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

/* ======================================================================== */
/*  MECANISMO 1 — LOCKDOWN                                                   */
/*  Ativa-se por: variável LOCKDOWN=1 (manual), canário usado, ou tripwires se TRIPWIRE_LOCKDOWN=1. */
/*  Efeito: tudo responde 503, todas as sessões são apagadas, alerta enviado.*/
/*  Desbloqueio: SÓ por wrangler (ver SECURITY.md). Não há endpoint de unlock.*/
/* ======================================================================== */
const LOCK = { at: 0, val: null };

async function getLockdown(env) {
  if (env.LOCKDOWN === '1' || env.LOCKDOWN === 'true') return { manual: true };
  if (!env.DB) return null;
  const now = Date.now();
  if (now - LOCK.at < LOCK_CACHE_MS) return LOCK.val;
  try {
    const r = await env.DB.prepare("SELECT value FROM sec_state WHERE key='lockdown'").first();
    let v = null;
    if (r) { try { v = JSON.parse(r.value); } catch { v = { reason: 'desconhecido' }; } }
    LOCK.val = v;
  } catch (e) { console.warn('[lockdown-read]', e.message); }   // sem tabela/DB em baixo: mantém o último estado
  LOCK.at = now;
  return LOCK.val;
}

function engageLockdown(sec, reason) {
  const { env, ctx } = sec, now = Date.now();
  if (LOCK.val) return;
  LOCK.val = { at: now, reason }; LOCK.at = now;           // efeito imediato neste isolate
  ctx.waitUntil((async () => {
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO sec_state(key,value,updated_at) VALUES('lockdown',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
          .bind(JSON.stringify({ at: now, reason }), now),
        env.DB.prepare('DELETE FROM sessions')              // todas as sessões revogadas
      ]);
    } catch (e) { console.error('[lockdown-write]', e.message); }
    await notify(env, `🚨 SKYLAB EM LOCKDOWN\nMotivo: ${reason}\nIP origem (hash): ${sec.ipHash}\nIP: ${sec.ip}\nO sistema só volta quando o desbloqueares (ver SECURITY.md).`);
  })());
}

function lockedResponse(sec) {
  return jsonResponse({ error: 'Serviço temporariamente indisponível por motivos de segurança.' }, 503,
    { ...sec.cors, 'Retry-After': '3600' });
}

async function notify(env, msg) {
  if (!env.ALERT_WEBHOOK) return;
  try {
    const ntfy = /^https:\/\/ntfy\.sh\//.test(env.ALERT_WEBHOOK);   // ntfy.sh: notificação push no telemóvel, sem conta
    await fetch(env.ALERT_WEBHOOK, ntfy
      ? { method: 'POST', headers: { 'Title': 'Skylab security alert', 'Priority': 'urgent', 'Tags': 'rotating_light' },
          body: msg, signal: AbortSignal.timeout(4000) }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: msg, text: msg }),   // Discord (content) e Slack (text)
          signal: AbortSignal.timeout(4000) });
  } catch (e) { console.warn('[notify]', e.message); }
}

async function checkTripwires(sec, kind) {
  const t = TRIPWIRES[kind];
  if (!t) return;
  const r = await sec.env.DB.prepare('SELECT COUNT(*) c, COUNT(DISTINCT ip_hash) d FROM sec_events WHERE kind=? AND ts>?')
    .bind(kind, Date.now() - t.windowMs).first();
  if (r && r.c >= t.events && r.d >= t.ips) {
    const reason = `Tripwire "${kind}": ${r.c} eventos de ${r.d} IPs em ${Math.round(t.windowMs / 60000)} min`;
    // Um lockdown automático desliga o site todo e revoga TODAS as sessões: seria uma alavanca de DoS para qualquer atacante com
    // algumas dezenas de IPs (ou tráfego legítimo estranho num dia de divulgação). Por defeito só avisa; os bans por IP continuam a atuar.
    // Para voltar ao comportamento antigo define a variável TRIPWIRE_LOCKDOWN=1. O lockdown manual (LOCKDOWN=1) e o do canário não mudam.
    if (sec.env.TRIPWIRE_LOCKDOWN === '1') engageLockdown(sec, reason);
    else {
      const now = Date.now();
      if (now - (TRIPWIRE_LAST.get(kind) || 0) > TRIPWIRE_ALERT_GAP) {
        TRIPWIRE_LAST.set(kind, now);
        sec.ctx.waitUntil(notify(sec.env, `⚠️ SKYLAB: possível ataque distribuído (sem lockdown)\n${reason}`));
      }
    }
  }
}

/* ======================================================================== */
/*  MECANISMO 2 — BARREIRA ADAPTATIVA                                        */
/*  honeypots · strikes/bans progressivos · tarpit · tokens-isco · canários  */
/* ======================================================================== */
const BAN_CACHE = new Map();
// Cache dos resultados do HIBP, por prefixo de SHA-1 (5 carateres). A resposta é
// guardada para que uma indisponibilidade/rate-limit do HIBP não obrigue a um 503
// em cada signup durante a janela de falha. A chave é só o prefixo — a mesma
// garantia de k-anonymity que o próprio HIBP exige.
const HIBP_CACHE = new Map();
const HIBP_TTL = 3600e3;                       // 1 h: dados frescos, cache pequena
const HIBP_CACHE_MAX = 100;                    // ~12 MB no pior caso por isolate

async function addStrike(env, ipHash, weight, reason) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO sec_bans(ip_hash,until,strikes,reason,updated_at) VALUES(?,0,?,?,?)
     ON CONFLICT(ip_hash) DO UPDATE SET
       strikes = CASE WHEN updated_at < ? THEN ? ELSE strikes + ? END,
       reason = excluded.reason, updated_at = excluded.updated_at
     RETURNING strikes, until`
  ).bind(ipHash, weight, reason, now, now - STRIKE_DECAY, weight, weight).first();
  let ban = 0;
  for (const [n, ms] of LADDER) if (row.strikes >= n) { ban = ms; break; }
  if (ban) {
    const until = now + ban;
    if (until > (row.until || 0)) await env.DB.prepare('UPDATE sec_bans SET until=? WHERE ip_hash=?').bind(until, ipHash).run();
    BAN_CACHE.set(ipHash, { until: Math.max(until, row.until || 0), at: now });
  }
}

function recordFailure(sec, kind, detail, weight = 1) {
  if (sec.trusted || !sec.env.DB) return;
  sec.ctx.waitUntil((async () => {
    try {
      await sec.env.DB.prepare('INSERT INTO sec_events(ts,kind,ip_hash,detail) VALUES(?,?,?,?)')
        .bind(Date.now(), kind, sec.ipHash, String(detail || '').slice(0, 200)).run();
      if (weight) await addStrike(sec.env, sec.ipHash, weight, kind);
      await checkTripwires(sec, kind);
    } catch (e) { console.warn('[sec]', e.message); }
  })());
}

async function isBanned(sec) {
  const { env } = sec, now = Date.now();
  const c = BAN_CACHE.get(sec.ipHash);
  if (c && c.until > now) return true;
  if (c && now - c.at < 30000) return false;               // cache negativo de 30 s (limita leituras D1)
  if (!env.DB) return false;
  try {
    const r = await env.DB.prepare('SELECT until FROM sec_bans WHERE ip_hash=? AND until>?').bind(sec.ipHash, now).first();
    BAN_CACHE.set(sec.ipHash, { until: r ? r.until : 0, at: now });
    if (BAN_CACHE.size > 3000) BAN_CACHE.delete(BAN_CACHE.keys().next().value);
    return !!r;
  } catch (e) { return false; }
}

// Tarpit: segura a ligação do atacante (a esperar custa-nos quase nada, custa-lhe tempo)
let TARPITS = 0;
async function tarpit(min = 6000, max = 14000) {
  if (TARPITS >= 60) return;                                 // proteção contra esgotar o isolate
  TARPITS++;
  try { await sleep(min + Math.random() * (max - min)); } finally { TARPITS--; }
}

// Rotas que NENHUM utilizador legítimo do Skylab visita: quem lá chega está a fazer scan.
const HONEY = /^\/(?:\.env|\.git|\.svn|\.aws|\.ssh|\.ds_store|wp-(?:admin|login|content|includes|json)|wordpress|xmlrpc\.php|phpmyadmin|pma|myadmin|adminer|admin|administrator|cpanel|webmail|backup|bak|dump|db|database|config|server-status|server-info|actuator|console|debug|shell|vendor|cgi-bin|boaform|owa|login\.(?:php|asp|aspx|jsp)|setup\.php|install|api\/(?:admin|debug|internal|config|users|v1\/admin|auth\/admin|auth\/users|auth\/debug))(?:[\/.?]|$)/i;

async function springTrap(sec, url) {
  recordFailure(sec, 'honeypot', url.pathname, 30);          // 30 strikes => ban de 24 h logo à primeira
  await tarpit(8000, 16000);
  const p = url.pathname.toLowerCase();
  if (/\.env|aws|config/.test(p)) {
    // credenciais falsas e aleatórias; o ADMIN_TOKEN é um token-isco que denuncia quem o usar
    return new Response(
      `NODE_ENV=production\nDB_HOST=10.0.3.14\nDB_USER=skylab_admin\nDB_PASSWORD=${randHex(12)}\nJWT_SECRET=${randHex(24)}\nADMIN_TOKEN=dcy.${randHex(30)}\n`,
      { status: 200, headers: { ...sec.cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  if (/sql|dump|backup|bak|db|database/.test(p)) {
    return new Response(`-- MySQL dump 10.13\n-- Server version 8.0.34\nCREATE TABLE \`users\` (\n  \`id\` int NOT NULL\n`,
      { status: 200, headers: { ...sec.cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return jsonResponse({ error: 'Não autorizado.' }, 401, sec.cors);
}

// IP banido: atrasa, e no signin entrega uma "sessão" falsa para o manter ocupado
async function bannedResponse(sec, url, request) {
  if (url.pathname === '/api/auth/signin' && request.method === 'POST') {
    await tarpit(5000, 10000);
    return decoyAuth(sec.cors);
  }
  await tarpit(4000, 9000);
  return jsonResponse({ error: 'Acesso negado.' }, 403, sec.cors);
}

function decoyAuth(cors) {
  return jsonResponse({
    success: true, token: 'dcy.' + randHex(30),
    user: { id: crypto.randomUUID(), username: 'user', email: 'user@example.invalid', provider: 'email', avatar_url: null }
  }, 200, cors);
}

// Alguém apresentou um token-isco => sabemos que é o atacante que o recebeu
async function decoyHit(sec) {
  recordFailure(sec, 'decoy_used', 'token-isco', 60);       // ban de 7 dias
  sec.ctx.waitUntil(notify(sec.env, `🪤 Token-isco usado por ${sec.ip} — atacante identificado, banido 7 dias.`));
  await tarpit(6000, 12000);
  return jsonResponse({
    authenticated: true, success: true, prefs: {}, saved: 0,
    user: { id: crypto.randomUUID(), username: 'user', email: 'user@example.invalid', provider: 'email', avatar_url: null }
  }, 200, sec.cors);
}

/* ---- limitadores ------------------------------------------------------ */
const MEM = new Map();
function memLimit(key, limit, windowMs) {
  const now = Date.now();
  let e = MEM.get(key);
  if (!e || e.r <= now) { e = { c: 0, r: now + windowMs }; MEM.set(key, e); }
  e.c++;
  if (MEM.size > 5000) {
  for (const [k, v] of MEM) if (v.r <= now) MEM.delete(k);
  // evict oldest (insertion order) until under the cap — never wipe everything
  while (MEM.size > 4500) {
    const oldest = MEM.keys().next().value;
    MEM.delete(oldest);
  }
}
  return { retry: e.c > limit ? Math.ceil((e.r - now) / 1000) : 0, severe: e.c === limit * 3 };
}

// Rate limit persistente (D1) para as rotas sensíveis. Devolve uma Response 429 ou null.
async function rateLimit(sec, name, limit, windowMs, opt = {}) {
  const key = name + '|' + (opt.who || sec.ipHash), now = Date.now();
  try {
    const r = await sec.env.DB.prepare(
      `INSERT INTO sec_rate(key,count,reset_at) VALUES(?,1,?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
       RETURNING count, reset_at`
    ).bind(key, now + windowMs, now, now, now + windowMs).first();
    if (r && r.count > limit) {
      if (opt.strike !== false) recordFailure(sec, 'rate_limit', name, 2);
      return jsonResponse({ error: 'Demasiados pedidos. Tenta mais tarde.' }, 429,
        { ...sec.cors, 'Retry-After': String(Math.max(1, Math.ceil((r.reset_at - now) / 1000))) });
    }
  } catch (e) { console.warn('[ratelimit]', e.message); }
  return null;
}

/* ======================================================================== */
/*  AUTENTICAÇÃO                                                             */
/* ======================================================================== */
function bearer(request) {
  return (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
}

async function bodyOr(sec, request, maxLen = MAX_BODY) {
  const tooBig = () => ({ res: jsonResponse({ error: 'Pedido demasiado grande.' }, 413, sec.cors) });
  const len = +request.headers.get('Content-Length') || 0;
  if (len > maxLen) return tooBig();
  try {
    // lê em streaming e aborta ao passar o limite (um corpo "chunked" não traz Content-Length)
    let t = '';
    if (request.body) {
      const reader = request.body.getReader(), dec = new TextDecoder();
      let n = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > maxLen) { try { await reader.cancel(); } catch {} return tooBig(); }
        t += dec.decode(value, { stream: true });
      }
      t += dec.decode();
    }
    const v = JSON.parse(t);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('shape');
    return { body: v };
  } catch { return { res: jsonResponse({ error: 'JSON inválido.' }, 400, sec.cors) }; }
}

async function verifyTurnstile(sec, token, expectedAction) {
  if (!sec.env.TURNSTILE_SECRET) return true;
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  try {
    const fd = new FormData();
    fd.set('secret', sec.env.TURNSTILE_SECRET); fd.set('response', token); fd.set('remoteip', sec.ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd, signal: AbortSignal.timeout(4000) });
    const j = await r.json();
    if (!j.success) return false;
    // Se o cliente enviou uma action, tem de coincidir. Sem isto, um token obtido
    // no formulário poderia ser reutilizado no botão Google (e vice-versa).
    if (expectedAction && (!j.action || j.action !== expectedAction)) return false;
    return true;
  } catch { return false; }
}

// Palavras-passe conhecidas de fugas (k-anonymity: só os 5 primeiros carateres do SHA-1 saem daqui).
// FAIL CLOSED: se o HIBP estiver indisponível e não houver cache, lança — o chamador
// (routeSignup) responde 503 e o utilizador tenta outra vez. Devolver `false` aqui
// deixaria passar qualquer palavra-passe que já tenha aparecido em fugas.
async function isPwned(pw) {
  const h = hex(await crypto.subtle.digest('SHA-1', enc.encode(pw))).toUpperCase();
  const prefix = h.slice(0, 5), suffix = h.slice(5), now = Date.now();

  let entry = HIBP_CACHE.get(prefix);
  if (!entry || now - entry.at > HIBP_TTL) {
    let r;
    try {
      r = await fetch('https://api.pwnedpasswords.com/range/' + prefix, {
        headers: { 'Add-Padding': 'true' },
        signal: AbortSignal.timeout(2500)
      });
    } catch (e) {
      // Rede / timeout / DNS: propaga. Não há resultado em cache, e adivinhar
      // "não está comprometida" é exatamente o que não podemos fazer.
      throw new Error('HIBP unreachable: ' + (e && e.message || e));
    }
    if (!r.ok) {
      // 429 (rate-limit), 5xx, etc. — propaga. Um resultado em cache (mesmo
      // que ligeiramente velho) é servido a seguir, se existir.
      if (entry && now - entry.at <= HIBP_TTL * 4) return entry.list.has(suffix);
      throw new Error('HIBP HTTP ' + r.status);
    }
    const lines = (await r.text()).split('\n');
    const list = new Set();
    for (const line of lines) {
      const s = line.split(':', 1)[0];
      if (s) list.add(s);
    }
    entry = { at: now, list };
    HIBP_CACHE.set(prefix, entry);
    if (HIBP_CACHE.size > HIBP_CACHE_MAX) HIBP_CACHE.delete(HIBP_CACHE.keys().next().value);
  }
  return entry.list.has(suffix);
}

// Tokens de sessão: aleatórios (256 bit); na base de dados só fica o hash SHA-256.
async function createSession(env, userId) {
  const token = randHex(32), th = await sha256Hex(token);
  const exp = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(th, userId, exp),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token NOT IN (SELECT token FROM sessions WHERE user_id = ? ORDER BY expires_at DESC LIMIT ?)')
      .bind(userId, userId, MAX_SESSIONS_PER_USER)
  ]);
  return token;
}

async function requireAuth(sec, request) {
  const { env, cors } = sec;
  const token = bearer(request);
  if (!token) return { res: jsonResponse({ error: 'Não autenticado' }, 401, cors) };
  if (token.startsWith('dcy.')) return { res: await decoyHit(sec) };                    // token-isco
  if (!/^[a-f0-9]{64}$/.test(token)) {
    recordFailure(sec, 'bad_token', 'formato', 0);   // sem strike: um token antigo guardado no browser do utilizador não pode causar um ban a si próprio (adivinhar 256 bit é impossível)
    return { res: jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401, cors) };
  }
  const th = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT s.user_id, s.expires_at, u.id, u.username, u.email, u.auth_provider, u.avatar_url, u.email_verified, u.created_at
     FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token = ?`
  ).bind(th).first();
  if (!row) {
    // Canário: o token em claro só existe na base de dados => alguém a leu.
    const can = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND user_id LIKE 'canary-%'").bind(token).first();
    if (can) {
      engageLockdown(sec, 'CANÁRIO USADO — a base de dados foi provavelmente lida por terceiros');
      return { res: lockedResponse(sec) };
    }
    recordFailure(sec, 'bad_token', 'desconhecido', 0);
    return { res: jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401, cors) };
  }
  if (Date.parse(row.expires_at) <= Date.now()) return { res: jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401, cors) };
  return { user: row, tokenHash: th };
}

const publicUser = u => ({ id: u.id, username: u.username, email: u.email, provider: u.auth_provider, avatar_url: u.avatar_url, email_verified: !!u.email_verified });

/* ======================================================================== */
/*  VERIFICAÇÃO DE EMAIL — código de 6 dígitos enviado pela conta Gmail      */
/*  (Gmail API + OAuth2 refresh token; ver SETUP-EMAIL.md)                   */
/* ======================================================================== */
const CODE_TTL = 10 * 60e3;        // validade do código
const CODE_MAX_TRIES = 5;          // tentativas por código
const RESEND_GAP = 45e3;           // intervalo mínimo entre envios para o mesmo email

function genCode() {               // 6 dígitos uniformes (sem enviesamento de módulo)
  const b = new Uint32Array(1); let n;
  do { crypto.getRandomValues(b); n = b[0]; } while (n >= 4294000000);
  return String(n % 1000000).padStart(6, '0');
}
const codeHash = (env, email, code) => sha256Hex('skylab-code|' + (env.SEC_SECRET || '') + '|' + email + '|' + code);
const mailOk = e => /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(e);

const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64wrap = s => (s.match(/.{1,76}/g) || ['']).join('\r\n');
const mimeWord = s => '=?UTF-8?B?' + b64(enc.encode(s)) + '?=';
let GMAIL_TOK = { v: null, exp: 0 };

async function gmailAccessToken(env) {
  if (GMAIL_TOK.v && Date.now() < GMAIL_TOK.exp - 60e3) return GMAIL_TOK.v;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(6000)
  });
  if (!r.ok) throw new Error('gmail token ' + r.status);
  const j = await r.json();
  GMAIL_TOK = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1e3 };
  return GMAIL_TOK.v;
}

async function sendMail(env, to, subject, text, html) {
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN) throw new Error('email não configurado (GMAIL_*)');
  if (!mailOk(to)) throw new Error('destinatário inválido');
  const from = env.MAIL_FROM || 'skylab.support@gmail.com', bd = 'sk' + randHex(12);
  const msg = [
    `From: ${mimeWord('Skylab')} <${from}>`, `To: <${to}>`, `Subject: ${mimeWord(subject)}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${bd}"`, '',
    `--${bd}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64wrap(b64(enc.encode(text))),
    `--${bd}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64wrap(b64(enc.encode(html))),
    `--${bd}--`, ''
  ].join('\r\n');
  const raw = b64(enc.encode(msg)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const tok = await gmailAccessToken(env);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }), signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) { if (r.status === 401) GMAIL_TOK.v = null; throw new Error('gmail send ' + r.status + ' ' + (await r.text()).slice(0, 160)); }
}

function codeMail(code, pt) {
  const mins = CODE_TTL / 60e3;
  const subject = pt ? `Skylab · O teu código é ${code}` : `Skylab · Your code is ${code}`;
  const lead = pt ? 'Usa este código para confirmar o teu email no Skylab:' : 'Use this code to confirm your email on Skylab:';
  const note = pt ? `O código expira em ${mins} minutos. Se não foste tu, ignora este email: nada será criado.` : `The code expires in ${mins} minutes. If this wasn’t you, ignore this email: nothing will be created.`;
  const text = `${lead}\n\n${code}\n\n${note}\n\nSkylab · https://loripori.github.io/SkyLab/`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#14314f"><div style="font-size:22px;font-weight:700;margin-bottom:12px">Skylab</div><p style="font-size:15px;line-height:1.5;margin:0 0 14px">${lead}</p><div style="font-size:34px;letter-spacing:8px;font-weight:700;text-align:center;padding:16px;background:#eef6fc;border-radius:14px;margin:0 0 14px">${code}</div><p style="font-size:13px;line-height:1.5;color:#4a617e;margin:0">${note}</p></div>`;
  return { subject, text, html };
}

/* Cria/renova um código para `row.email` e envia-o. Devolve sempre uma Response. */
async function startEmailCode(sec, row, lang) {
  const { env, cors } = sec, now = Date.now(), email = row.email;
  let r = await rateLimit(sec, 'mail-global', 400, 864e5, { who: 'global', strike: false }); if (r) return r;     // protege a quota diária do Gmail
  r = await rateLimit(sec, 'mail-email', 5, 3600e3, { who: (await sha256Hex(email)).slice(0, 24), strike: false }); if (r) return r;
  const prev = await env.DB.prepare('SELECT sent_at FROM email_codes WHERE email = ?').bind(email).first();
  if (prev && now - prev.sent_at < RESEND_GAP) {
    const wait = Math.ceil((RESEND_GAP - (now - prev.sent_at)) / 1000);
    return jsonResponse({ error: `Aguarda ${wait} s antes de pedir outro código.`, retry_after: wait }, 429, { ...cors, 'Retry-After': String(wait) });
  }
  const code = genCode(), ch = await codeHash(env, email, code);
  await env.DB.prepare(
    `INSERT INTO email_codes(email,purpose,username,password_hash,password_salt,user_id,code_hash,expires_at,attempts,sent_at,sends)
     VALUES(?,?,?,?,?,?,?,?,0,?,1)
     ON CONFLICT(email) DO UPDATE SET purpose=excluded.purpose, username=excluded.username, password_hash=excluded.password_hash,
       password_salt=excluded.password_salt, user_id=excluded.user_id, code_hash=excluded.code_hash, expires_at=excluded.expires_at,
       attempts=0, sent_at=excluded.sent_at, sends=sends+1`
  ).bind(email, row.purpose, row.username || null, row.hash || null, row.salt || null, row.userId || null, ch, now + CODE_TTL, now).run();
  try {
    const m = codeMail(code, lang === 'pt');
    await sendMail(env, email, m.subject, m.text, m.html);
  } catch (e) {
    console.error('[mail]', e.message);
    await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run();
    return jsonResponse({ error: 'Não foi possível enviar o email de verificação. Tenta novamente dentro de instantes.' }, 502, cors);
  }
  return jsonResponse({ success: true, pending: true, email, expires_in: CODE_TTL / 1000, resend_in: RESEND_GAP / 1000 }, 202, cors);
}

async function routeVerify(sec, request) {
  const { env, cors } = sec;
  let r = await rateLimit(sec, 'verify', 20, 600e3); if (r) return r;
  const b = await bodyOr(sec, request); if (b.res) return b.res;
  const email = String(b.body.email || '').trim().toLowerCase(), code = String(b.body.code || '').trim();
  if (!email || email.length > 254 || !/^\d{6}$/.test(code)) return jsonResponse({ error: 'Código inválido. São 6 dígitos.' }, 400, cors);
  const bad = () => jsonResponse({ error: 'Código incorreto ou expirado.' }, 400, cors);
  const row = await env.DB.prepare('SELECT * FROM email_codes WHERE email = ?').bind(email).first();
  if (!row) return bad();
  if (row.expires_at < Date.now()) { await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run(); return bad(); }
  const t = await env.DB.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? RETURNING attempts').bind(email).first();
  if (!t || t.attempts > CODE_MAX_TRIES) {
    await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run();
    return jsonResponse({ error: 'Demasiadas tentativas. Pede um novo código.' }, 429, cors);
  }
  if (!safeEqual(await codeHash(env, email, code), row.code_hash)) {
    recordFailure(sec, 'auth_fail', 'verify', 1);
    const left = CODE_MAX_TRIES - t.attempts;
    if (left <= 0) { await env.DB.prepare('DELETE FROM email_codes WHERE email = ?').bind(email).run(); return jsonResponse({ error: 'Código incorreto. Pede um novo código.' }, 400, cors); }
    return jsonResponse({ error: `Código incorreto. Restam ${left} tentativa${left === 1 ? '' : 's'}.` }, 400, cors);
  }
  // consome o código (uso único): só uma resposta concorrente chega a ganhar
  const del = await env.DB.prepare('DELETE FROM email_codes WHERE email = ? AND code_hash = ?').bind(email, row.code_hash).run();
  if (!del.meta || del.meta.changes !== 1) return bad();

  if (row.purpose === 'signup') {
    const clash = await env.DB.prepare('SELECT 1 AS x FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?').bind(String(row.username).toLowerCase(), email).first();
    if (clash) return jsonResponse({ error: 'Este username ou email já foi registado entretanto. Tenta entrar.' }, 409, cors);
    const userId = crypto.randomUUID();
    try {
      await env.DB.prepare(`INSERT INTO users (id, username, email, password_hash, password_salt, auth_provider, email_verified) VALUES (?, ?, ?, ?, ?, 'email', 1)`)
        .bind(userId, row.username, email, row.password_hash, row.password_salt).run();
    } catch (e) { return jsonResponse({ error: 'Não foi possível criar a conta com estes dados.' }, 409, cors); }
    const token = await createSession(env, userId);
    return jsonResponse({ success: true, token, welcome: true, user: { id: userId, username: row.username, email, provider: 'email' } }, 201, cors);
  }
  // purpose === 'signin': conta antiga ainda sem email confirmado
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(row.user_id).first();
  if (!user) return bad();
  await env.DB.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').bind(user.id).run();
  const token = await createSession(env, user.id);
  return jsonResponse({ success: true, token, user: publicUser({ ...user }) }, 200, cors);
}

async function routeResend(sec, request) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'resend', 10, 3600e3); if (rl) return rl;
  const b = await bodyOr(sec, request); if (b.res) return b.res;
  const email = String(b.body.email || '').trim().toLowerCase();
  if (!email || email.length > 254) return jsonResponse({ error: 'Email inválido.' }, 400, cors);
  const row = await env.DB.prepare('SELECT * FROM email_codes WHERE email = ?').bind(email).first();
  if (!row) return jsonResponse({ success: true, sent: false }, 200, cors);     // pedido expirado/queimado: o cliente volta ao formulário
  return startEmailCode(sec, { email, purpose: row.purpose, username: row.username, hash: row.password_hash, salt: row.password_salt, userId: row.user_id }, b.body.lang === 'pt' ? 'pt' : 'en');
}

async function routeSignup(sec, request) {
  const { env, cors } = sec;
  let r = await rateLimit(sec, 'signup', 6, 3600e3); if (r) return r;
  r = await rateLimit(sec, 'signup-global', 300, 3600e3, { who: 'global', strike: false }); if (r) return r;
  const b = await bodyOr(sec, request); if (b.res) return b.res;
  const { username, email, password } = b.body;

  if (!(await verifyTurnstile(sec, b.body.cf_turnstile, 'auth_form'))) return jsonResponse({ error: 'Verificação anti-robô falhou.' }, 403, cors);
  if (!username || typeof username !== 'string' || !username.trim()) return jsonResponse({ error: 'O Username/ID é obrigatório.' }, 400, cors);
  const cleanUsername = username.trim();
  if (cleanUsername.length > 15) return jsonResponse({ error: 'O username não pode ter mais de 15 carateres.' }, 400, cors);
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanUsername)) return jsonResponse({ error: 'O username apenas pode conter letras, números, _ e -.' }, 400, cors);
  if (!email || typeof email !== 'string' || email.length > 254 || !isValidEmail(email)) return jsonResponse({ error: 'Endereço de email inválido.' }, 400, cors);
  if (!password || typeof password !== 'string' || password.length < 8) return jsonResponse({ error: 'A palavra-passe deve ter no mínimo 8 carateres.' }, 400, cors);
  if (password.length > 128) return jsonResponse({ error: 'A palavra-passe não pode ter mais de 128 carateres.' }, 400, cors);
  let pwned;
  try { pwned = await isPwned(password); }
  catch (e) {
    // HIBP indisponível e sem cache utilizável. Fail closed: não criamos a conta.
    // O cliente mostra o erro e o utilizador tenta novamente dentro de instantes.
    console.warn('[signup] HIBP unavailable:', e.message);
    return jsonResponse({ error: 'Não foi possível verificar a segurança da palavra-passe. Tenta novamente dentro de instantes.' }, 503, cors);
  }
  if (pwned) return jsonResponse({ error: 'Esta palavra-passe aparece em fugas de dados conhecidas. Escolhe outra.' }, 400, cors);

  const cleanEmail = email.trim().toLowerCase();
  const existing = await env.DB.prepare('SELECT username, email FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .bind(cleanUsername.toLowerCase(), cleanEmail).first();
  if (existing) {
    if (existing.username.toLowerCase() === cleanUsername.toLowerCase())
      return jsonResponse({ error: 'Este Username/ID já se encontra registado.' }, 409, cors);
    return jsonResponse({ error: 'Não foi possível criar a conta com estes dados. Se já tens conta, entra.' }, 409, cors);   // não revela se o email existe
  }

  if (!mailOk(cleanEmail)) return jsonResponse({ error: 'Endereço de email inválido.' }, 400, cors);
  // A conta só é criada depois de o utilizador provar que controla o email (código de 6 dígitos).
  const salt = generateSalt(), hash = await hashPassword(password, salt);
  return startEmailCode(sec, { email: cleanEmail, purpose: 'signup', username: cleanUsername, hash, salt }, b.body.lang === 'pt' ? 'pt' : 'en');
}

async function routeSignin(sec, request) {
  const { env, cors } = sec;
  let r = await rateLimit(sec, 'signin', 10, 600e3); if (r) return r;
  const b = await bodyOr(sec, request); if (b.res) return b.res;
  const { identifier, password } = b.body;
  if (!(await verifyTurnstile(sec, b.body.cf_turnstile, 'auth_form'))) return jsonResponse({ error: 'Verificação anti-robô falhou.' }, 403, cors);
  if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string' || identifier.length > 254 || password.length > 128)
    return jsonResponse({ error: 'Por favor preenche todos os campos.' }, 400, cors);

  const cleanIdent = identifier.trim().toLowerCase();
  r = await rateLimit(sec, 'signin-id', 20, 3600e3, { who: (await sha256Hex(cleanIdent)).slice(0, 24), strike: false }); if (r) return r;

  const user = await env.DB.prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?').bind(cleanIdent, cleanIdent).first();
  // calcula SEMPRE o hash (mesmo sem utilizador) para o tempo de resposta não revelar se a conta existe
  const calc = await hashPassword(password, user && user.password_salt ? user.password_salt : DUMMY_SALT);
  const ok = !!(user && user.password_hash && safeEqual(calc, user.password_hash));
  if (!ok) {
    recordFailure(sec, 'auth_fail', 'signin', 1);
    return jsonResponse({ error: 'Credenciais inválidas. Se criaste a conta com o Google, usa "Entrar com Google".' }, 401, cors);
  }
  if (user.email_verified === 0) return startEmailCode(sec, { email: String(user.email).toLowerCase(), purpose: 'signin', userId: user.id }, b.body.lang === 'pt' ? 'pt' : 'en');   // conta antiga: confirma o email uma vez
  const token = await createSession(env, user.id);
  return jsonResponse({ success: true, token, user: publicUser({ ...user }) }, 200, cors);
}

async function routeGoogle(sec, request) {
  const { env, cors } = sec;
  let r = await rateLimit(sec, 'google', 10, 600e3); if (r) return r;
  const b = await bodyOr(sec, request); if (b.res) return b.res;
  const { credential, username: customUsername, cf_turnstile } = b.body;
  

  // Anti-robôs ANTES de validar a credencial Google. Um bot que roube tokens
  // Google não consegue passar o Turnstile sem resolver o desafio — e tokens
  // Turnstile são de uso único, válidos 5 min e verificados no siteverify.
  if (!(await verifyTurnstile(sec, cf_turnstile, 'google_signin'))) {
    recordFailure(sec, 'auth_fail', 'google-turnstile', 1);
    return jsonResponse({ error: 'Verificação anti-robô falhou.' }, 403, cors);
  }

  const gv = await verifyGoogle(credential, env);
  if (!gv) { recordFailure(sec, 'auth_fail', 'google', 1); return jsonResponse({ error: 'Não foi possível validar a conta Google. Tenta novamente.' }, 401, cors); }
  const googleId = gv.sub, email = gv.email.toLowerCase(), picture = gv.picture;

  let user = await env.DB.prepare('SELECT * FROM users WHERE google_id = ?').bind(googleId).first()
          || await env.DB.prepare('SELECT * FROM users WHERE LOWER(email) = ?').bind(email).first();
  if (user) {
    if (user.google_id && user.google_id !== googleId)
      return jsonResponse({ error: 'Esta conta está associada a outra identidade Google.' }, 409, cors);
    if (!user.google_id || user.auth_provider === 'email') {
      // Ligação a conta pré-existente: apaga palavra-passe E todas as sessões (impede "pre-hijacking" por quem registou o email antes)
      await env.DB.batch([
        env.DB.prepare(`UPDATE users SET google_id = ?, auth_provider = 'google', password_hash = NULL, password_salt = NULL, email_verified = 1, avatar_url = COALESCE(avatar_url, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(googleId, picture, user.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id)
      ]);
      user.google_id = googleId; user.auth_provider = 'google'; user.email_verified = 1;
    }
  } else {
    const finalUsername = (typeof customUsername === 'string' ? customUsername : '').trim();
    if (!finalUsername || finalUsername.length > 15 || !/^[a-zA-Z0-9_-]+$/.test(finalUsername))
      return jsonResponse({ error: 'Por favor escolhe um Username / ID válido (1 a 15 carateres).' }, 400, cors);
    const existsUser = await env.DB.prepare('SELECT id FROM users WHERE LOWER(username) = ?').bind(finalUsername.toLowerCase()).first();
    if (existsUser) return jsonResponse({ error: 'O Username / ID "' + finalUsername + '" já se encontra em uso. Escolhe outro.' }, 409, cors);
    const userId = crypto.randomUUID();
    try {
      await env.DB.prepare(`INSERT INTO users (id, username, email, google_id, auth_provider, avatar_url, email_verified) VALUES (?, ?, ?, ?, 'google', ?, 1)`)
        .bind(userId, finalUsername, email, googleId, picture).run();
    } catch (e) { return jsonResponse({ error: 'Não foi possível criar a conta.' }, 409, cors); }
    user = { id: userId, username: finalUsername, email, auth_provider: 'google', avatar_url: picture, email_verified: 1 };
  }
  const token = await createSession(env, user.id);
  return jsonResponse({ success: true, token, user: publicUser(user) }, 200, cors);
}

async function routeMe(sec, request) {
  const rl = await rateLimit(sec, 'me', 120, 600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const u = a.user;
  return jsonResponse({ authenticated: true, user: { ...publicUser(u), created_at: u.created_at } }, 200, sec.cors);
}

async function routeLogout(sec, request) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'logout', 30, 600e3, { strike: false }); if (rl) return rl;
  const token = bearer(request);
  if (/^[a-f0-9]{64}$/.test(token)) await env.DB.prepare('DELETE FROM sessions WHERE token = ? AND user_id NOT LIKE ?').bind(await sha256Hex(token), 'canary-%').run();
  return jsonResponse({ success: true, message: 'Sessão terminada.' }, 200, cors);
}

async function routeDelete(sec, request) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'delete', 3, 3600e3); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const userId = a.user.user_id;
  await ensureKeysTable(env);
  await ensureReportTables(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM weather_reports WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM report_push_seen WHERE endpoint IN (SELECT endpoint FROM push_subs WHERE user_id = ?)').bind(userId),
    env.DB.prepare('DELETE FROM api_usage WHERE key_hash IN (SELECT key_hash FROM api_keys WHERE user_id = ?)').bind(userId),
    env.DB.prepare('DELETE FROM api_keys WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM push_subs WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM email_codes WHERE email = ? OR user_id = ?').bind(String(a.user.email).toLowerCase(), userId),
    env.DB.prepare('DELETE FROM journal_days WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM journal_cfg WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_prefs WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId)
  ]);
  return jsonResponse({ success: true, message: 'Conta apagada com sucesso.' }, 200, cors);
}

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/* Auto-migration: the preferences table may be missing in a D1 database created from an older
   schema (or after a database reset). CREATE TABLE IF NOT EXISTS is idempotent and runs once
   per worker isolate, so deploying a new worker can never leave prefs unwritable. */
const PREFS_DDL = [
  `CREATE TABLE IF NOT EXISTS user_prefs (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, key)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_prefs_user ON user_prefs(user_id)'
];
let prefsReadyP = null;
function ensurePrefsTable(env) {
  if (!prefsReadyP) {
    prefsReadyP = (async () => {
      for (const sql of PREFS_DDL) await env.DB.prepare(sql).run();
    })().catch(e => { prefsReadyP = null; throw e; });
  }
  return prefsReadyP;
}
async function routePrefs(sec, request) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'prefs', 120, 600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const uid = a.user.user_id;
  await ensurePrefsTable(env);

  if (request.method === 'GET') {
    const rows = await env.DB.prepare('SELECT key, value FROM user_prefs WHERE user_id = ?').bind(uid).all();
    const out = Object.create(null);
    for (const r of rows.results || []) {
      if (BAD_KEYS.has(r.key)) continue;
      try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
    }
    return jsonResponse({ success: true, prefs: out }, 200, cors);
  }

  const b = await bodyOr(sec, request, PREFS_MAX_BODY); if (b.res) return b.res;
  const entries = Object.entries(b.body);
  if (entries.length > 40) return jsonResponse({ error: 'Demasiadas chaves.' }, 400, cors);
  for (const [k, v] of entries) {
    const maxLen = k === '_crdt' ? PREFS_MAX_VALUE : 20000;
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(k) || BAD_KEYS.has(k) || JSON.stringify(v).length > maxLen)
      return jsonResponse({ error: 'Chave ou valor inválido.' }, 400, cors);
  }
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM user_prefs WHERE user_id = ?').bind(uid).first();
  if ((cnt ? cnt.c : 0) + entries.length > 100) return jsonResponse({ error: 'Limite de preferências atingido.' }, 400, cors);
  const stmts = entries.map(([k, v]) => env.DB.prepare(
    `INSERT INTO user_prefs (user_id, key, value, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
  ).bind(uid, String(k), JSON.stringify(v)));
  if (stmts.length) await env.DB.batch(stmts);
  return jsonResponse({ success: true, saved: stmts.length }, 200, cors);
}

function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function generateSalt() { return randHex(16); }

// PBKDF2-SHA256, 100.000 iterações (máximo que o runtime do Cloudflare Workers permite)
async function hashPassword(password, saltHex) {
  const saltBytes = new Uint8Array(saltHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
  const passKey = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' }, passKey, 256);
  return hex(bits);
}

/* Valida o login Google (access_token ou id_token). Sem GOOGLE_CLIENT_ID => recusa (fail closed). */
async function verifyGoogle(credential, env) {
  if (!credential || typeof credential !== 'string' || credential.length < 20 || credential.length > 4096) return null;
  if (!env.GOOGLE_CLIENT_ID) return null;
  try {
    const ur = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + credential }, signal: AbortSignal.timeout(5000) });
    if (ur.ok) {
      const u = await ur.json();
      const tr = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(5000) });
      const t = tr.ok ? await tr.json() : null;
      if (!t || (t.aud !== env.GOOGLE_CLIENT_ID && t.azp !== env.GOOGLE_CLIENT_ID)) return null;
      if (u.sub && u.email && String(u.email_verified) === 'true') return { sub: String(u.sub), email: u.email, picture: u.picture || null };
    }
  } catch (e) {}
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const u = await r.json();
      if (u.aud !== env.GOOGLE_CLIENT_ID) return null;
      if (u.iss && u.iss !== 'accounts.google.com' && u.iss !== 'https://accounts.google.com') return null;
      if (u.sub && u.email && String(u.email_verified) === 'true') return { sub: String(u.sub), email: u.email, picture: u.picture || null };
    }
  } catch (e) {}
  return null;
}

/* ======================================================================== */
/*  PUSH                                                                     */
/* ======================================================================== */
async function routePushTest(sec, request) {
  const { env, cors } = sec;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const user = { id: a.user.user_id };
  let rl = await rateLimit(sec, 'push-test', 5, 3600e3, { who: user.id, strike: false }); if (rl) return rl;

  const missing = ['VAPID_PRIVATE_JWK', 'VAPID_PUBLIC', 'VAPID_SUBJECT'].filter(k => !env[k]);
  if (missing.length) { console.error('[push] faltam variáveis:', missing.join(',')); return jsonResponse({ error: 'Notificações indisponíveis de momento.' }, 500, cors); }

  const parsed = await bodyOr(sec, request);
  if (parsed.res) return parsed.res;
  const tb = parsed.body;
  const sub = typeof tb.endpoint === 'string'
    ? await env.DB.prepare('SELECT * FROM push_subs WHERE user_id = ? AND endpoint = ?').bind(user.id, tb.endpoint).first()
    : await env.DB.prepare('SELECT * FROM push_subs WHERE user_id = ? ORDER BY created DESC LIMIT 1').bind(user.id).first();
  if (!sub) return jsonResponse({ error: 'Este dispositivo não tem subscrição push guardada. Desliga e volta a ligar as notificações aqui.' }, 404, cors);

  try {
    const r = await sendPush(env, sub, {
      title: 'Skylab · Teste de Notificação',
      body: 'As notificações Web Push estão a funcionar corretamente!',
      tag: 'skylab-test',
      url: env.SITE_URL || 'https://loripori.github.io/SkyLab/'
    }, true);
    if (r.status >= 200 && r.status < 300) return jsonResponse({ success: true, status: r.status }, 200, cors);
    console.warn('[push-test]', r.status, (r.body || '').slice(0, 120));
    return jsonResponse({ error: 'O serviço de push respondeu ' + r.status + '.' }, 502, cors);
  } catch (err) {
    console.error('[push-test]', err.message);
    return jsonResponse({ error: 'Erro ao enviar a notificação.' }, 500, cors);
  }
}

async function routePushSub(sec, request, url) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'push-sub', 30, 3600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const user = { id: a.user.user_id };
  const bb = await bodyOr(sec, request); if (bb.res) return bb.res;
  const b = bb.body;
  const ep = b.subscription && b.subscription.endpoint;
  if (url.pathname.endsWith('/unsubscribe')) {
    const e = ep || b.endpoint;
    if (typeof e === 'string') await env.DB.prepare('DELETE FROM push_subs WHERE endpoint=? AND user_id=?').bind(e, user.id).run();
    return jsonResponse({ success: true }, 200, cors);
  }
  const k = b.subscription && b.subscription.keys, L = b.loc || {};
  if (typeof ep !== 'string' || ep.length > 1000 || !/^https:\/\//.test(ep) || !k || typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100)
    return jsonResponse({ error: 'Subscrição inválida.' }, 400, cors);
  let host = ''; try { host = new URL(ep).hostname; } catch (e) {}
  if (!/(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(host))
    return jsonResponse({ error: 'Serviço de push não suportado.' }, 400, cors);
  if (!(Math.abs(+L.lat) <= 90) || !(Math.abs(+L.lon) <= 180)) return jsonResponse({ error: 'Localização inválida.' }, 400, cors);
  // Never let a second account take over an endpoint already bound to someone else.
  const owner = await env.DB.prepare('SELECT user_id FROM push_subs WHERE endpoint = ?').bind(ep).first();
  if (owner && owner.user_id !== user.id) return jsonResponse({ error: 'Subscrição já registada.' }, 409, cors);
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM push_subs WHERE user_id = ? AND endpoint != ?').bind(user.id, ep).first();
  if (cnt && cnt.c >= MAX_PUSH_SUBS_PER_USER) return jsonResponse({ error: 'Limite de dispositivos com notificações atingido.' }, 429, cors);
  await env.DB.prepare(`INSERT INTO push_subs(endpoint,user_id,p256dh,auth,lat,lon,name,lang,unit,created)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,
    lat=excluded.lat,lon=excluded.lon,name=excluded.name,lang=excluded.lang,unit=excluded.unit`)
    .bind(ep, user.id, k.p256dh, k.auth, +(+L.lat).toFixed(3), +(+L.lon).toFixed(3), String(L.name || '').slice(0, 80),
          b.lang === 'pt' ? 'pt' : 'en', b.unit === 'f' ? 'f' : 'c', Date.now()).run();
  return jsonResponse({ success: true }, 200, cors);
}

/* ===================== Web Push (Cloudflare Worker) ===================== */
const b64uEnc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64uDec = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n,x) => n + x.length, 0)); let i = 0; for(const x of a){ o.set(x,i); i += x.length; } return o; };

async function vapidHeader(env, endpoint){
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_JWK), { name:'ECDSA', namedCurve:'P-256' }, false, ['sign']);
  const h = b64uEnc(enc.encode(JSON.stringify({ typ:'JWT', alg:'ES256' })));
  const p = b64uEnc(enc.encode(JSON.stringify({ aud:new URL(endpoint).origin, exp:Math.floor(Date.now()/1000) + 12*3600, sub:env.VAPID_SUBJECT })));
  const sig = await crypto.subtle.sign({ name:'ECDSA', hash:'SHA-256' }, key, enc.encode(h + '.' + p));
  return `vapid t=${h}.${p}.${b64uEnc(sig)}, k=${env.VAPID_PUBLIC}`;
}

async function encryptPayload(sub, text) {
  /** @type {any} */
  const subtle = crypto.subtle;
  const ua = b64uDec(sub.p256dh);
  const auth = b64uDec(sub.auth);

  const eph = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await subtle.exportKey('raw', eph.publicKey));
  const uaKey = await subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));

  const hk = async (ikm, salt, info, bits) => new Uint8Array(await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
    bits));

  const ikm = await hk(secret, auth, cat(enc.encode('WebPush: info\0'), ua, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hk(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hk(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 96);

  const aes = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, cat(enc.encode(text), new Uint8Array([2]))));

  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, ct);
}
async function sendPush(env, sub, payload, detailed = false){
  const r = await fetch(sub.endpoint, { method:'POST', headers:{
    Authorization: await vapidHeader(env, sub.endpoint), 'Content-Encoding':'aes128gcm',
    'Content-Type':'application/octet-stream', TTL:'3600', Urgency: detailed ? 'high' : 'normal' },
    body: await encryptPayload(sub, JSON.stringify(payload)) });
  if(r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint=?').bind(sub.endpoint).run();
  if(detailed){ let body = ''; try{ body = await r.text(); }catch(e){} return { status: r.status, body }; }
  return r.status;
}

/* ===================== IPMA official warnings → push (every 10 min) ===================== */
const WARN_LV = { yellow:['Yellow','Amarelo','🟡'], orange:['Orange','Laranja','🟠'], red:['Red','Vermelho','🔴'] };
/* IPMA awarenessTypeName → [match, title EN, title PT, advice EN, advice PT] */
const WARN_TYPES = [
  [/agita/i,'Rough sea','Agitação marítima','Keep away from breakwaters, cliffs and the shoreline.','Afasta-te de molhes, arribas e da zona de rebentação.'],
  [/nevoeiro/i,'Fog','Nevoeiro','Slow down, use dipped headlights and keep your distance.','Reduz a velocidade, usa médios e mantém a distância.'],
  [/quente/i,'Heat','Tempo quente','Drink water, stay in the shade and check on vulnerable people.','Bebe água, procura sombra e verifica quem é mais vulnerável.'],
  [/frio/i,'Cold','Tempo frio','Dress in layers and ventilate rooms with heaters.','Veste várias camadas e areja divisões com aquecedores.'],
  [/precipita/i,'Heavy rain','Chuva forte','Avoid flood-prone areas and never cross flooded roads.','Evita zonas inundáveis e nunca atravesses estradas alagadas.'],
  [/neve/i,'Snow','Neve','Check road conditions before travelling.','Confirma o estado das estradas antes de viajar.'],
  [/trovoada/i,'Thunderstorm','Trovoada','Stay indoors and away from trees and open ground.','Fica dentro de casa e longe de árvores e zonas abertas.'],
  [/vento/i,'Strong wind','Vento forte','Secure loose objects and avoid parking under trees.','Prende objetos soltos e não estaciones debaixo de árvores.']
];
async function runWarningPush(env){
  const get = u => fetch('https://api.ipma.pt/open-data/' + u, { cf:{ cacheTtl:300, cacheEverything:true }, signal:AbortSignal.timeout(6000) }).then(r => r.json());
  const [raw, areas] = await Promise.all([get('forecast/warnings/warnings_www.json'), get('distrits-islands.json')]);
  const now = Date.now();
  const live = (Array.isArray(raw) ? raw : []).filter(w => WARN_LV[String(w.awarenessLevelID).toLowerCase()] && Date.parse(w.endTime) > now);
  if(!live.length) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS push_warn_seen (endpoint TEXT, key TEXT, until INTEGER, PRIMARY KEY(endpoint,key))').run();
  await env.DB.prepare('DELETE FROM push_warn_seen WHERE until < ?').bind(now).run();
  const [{ results:subs }, { results:seen }] = await Promise.all([
    env.DB.prepare('SELECT * FROM push_subs').all(), env.DB.prepare('SELECT * FROM push_warn_seen').all()]);
  const sent = new Map(seen.map(x => [x.endpoint + '|' + x.key, x.until]));
  for(const s of subs){
    let area = null, best = 0.5;                                  // squared degrees: further than this = not in Portugal
    for(const a of areas.data){
      const d = (a.latitude - s.lat)**2 + ((a.longitude - s.lon) * Math.cos(s.lat * Math.PI/180))**2;
      if(d < best){ best = d; area = a.idAreaAviso; }
    }
    for(const w of live.filter(x => x.idAreaAviso === area)){
      const lv = String(w.awarenessLevelID).toLowerCase(), key = `${w.awarenessTypeName}|${lv}`;
      const start = Date.parse(w.startTime), end = Date.parse(w.endTime), id = s.endpoint + '|' + key;
      if(sent.get(id) >= start) continue;                          // same warning, re-issued or extended
      const pt = s.lang === 'pt', t = WARN_TYPES.find(x => x[0].test(w.awarenessTypeName)), L = WARN_LV[lv];
      const when = x => `${x.slice(8,10)}/${x.slice(5,7)} ${x.slice(11,16)}`;
      try{
        const st = await sendPush(env, s, {
          title: `${L[2]} IPMA ${L[pt?1:0]} · ${t ? t[pt?2:1] : w.awarenessTypeName} · ${s.name}`,
          body: `${when(w.startTime)} → ${when(w.endTime)}. ${t ? t[pt?4:3] : (pt ? 'Segue as indicações da Proteção Civil.' : 'Follow civil protection guidance.')}`,
          tag: 'ipma-' + key, url: env.SITE_URL || 'https://loripori.github.io/SkyLab/' });
        if(st >= 200 && st < 300){
          sent.set(id, end);
          await env.DB.prepare('INSERT OR REPLACE INTO push_warn_seen VALUES(?,?,?)').bind(s.endpoint, key, end).run();
        }
      }catch(e){ console.warn('[ipma push]', e.message); }
    }
  }
}

/* --- cron: monta e envia as notificações --- */
const BRIEF_HOURS = [8, 13, 19];
const ALERT_PROB = 60;
const ALERT_GAP = 6*3600e3;
function cond(c, pt){
  const m = c===0?['Clear sky','Céu limpo']:c===1?['Mostly clear','Pouco nublado']:c===2?['Partly cloudy','Parcialmente nublado']:c===3?['Overcast','Encoberto']
    :(c===45||c===48)?['Fog','Nevoeiro']:c<=57?['Drizzle','Chuvisco']:c<=67?['Rain','Chuva']:c<=77?['Snow','Neve']:c<=82?['Showers','Aguaceiros']:c<=86?['Snow showers','Aguaceiros de neve']:['Thunderstorm','Trovoada'];
  return pt ? m[1] : m[0];
}
function compose(s, w, kind){
  const pt = s.lang === 'pt', F = s.unit === 'f', c = w.current, d = w.daily, h = w.hourly;
  const T = x => Math.round(F ? x*9/5 + 32 : x) + '°', W = k => F ? Math.round(k*.539957) + ' kt' : Math.round(k) + ' km/h';
  const i0 = Math.max(0, h.time.findIndex(t => t >= c.time.slice(0,13) + ':00')), nx = [];
  for(let i = i0 + 1; i <= i0 + 6 && i < h.time.length; i++) nx.push(i);
  const rainI = nx.find(i => h.precipitation_probability[i] >= 50), stormI = nx.find(i => h.weather_code[i] >= 95);
  const hh = i => h.time[i].slice(11,16);
  if(kind === 'alert'){
    const i = stormI ?? rainI;
    const t = stormI != null ? (pt ? 'Trovoada a caminho' : 'Thunderstorm on the way') : (pt ? 'Chuva a caminho' : 'Rain on the way');
    return { title:`${s.name} · ${t}`, body: pt ? `Por volta das ${hh(i)} (${h.precipitation_probability[i]}% de probabilidade). Agora ${T(c.temperature_2m)}, ${cond(c.weather_code,pt).toLowerCase()}.`
                                                : `Around ${hh(i)} (${h.precipitation_probability[i]}% chance). Now ${T(c.temperature_2m)}, ${cond(c.weather_code,pt).toLowerCase()}.`, tag:'skylab-alert' };
  }
  const max6 = Math.max(...nx.map(i => h.temperature_2m[i])), iMax = nx.find(i => h.temperature_2m[i] === max6);
  const soon = rainI != null ? (pt ? `Chuva provável por volta das ${hh(rainI)}.` : `Rain likely around ${hh(rainI)}.`)
    : (max6 - c.temperature_2m >= 4 && iMax != null) ? (pt ? `Sobe até ${T(max6)} por volta das ${hh(iMax)}.` : `Warming to ${T(max6)} around ${hh(iMax)}.`)
    : (pt ? 'Sem chuva nas próximas 6 h.' : 'No rain in the next 6 h.');
  const body = pt ? `Sensação ${T(c.apparent_temperature)} · vento ${W(c.wind_speed_10m)} · hoje ${T(d.temperature_2m_min[0])}–${T(d.temperature_2m_max[0])}. ${soon}`
                  : `Feels ${T(c.apparent_temperature)} · wind ${W(c.wind_speed_10m)} · today ${T(d.temperature_2m_min[0])}–${T(d.temperature_2m_max[0])}. ${soon}`;
  return { title:`${s.name} · ${T(c.temperature_2m)} ${cond(c.weather_code,pt)}`, body, tag:'skylab-weather' };
}
async function maybeNotify(env, s, w){
  const loc = new Date(Date.now() + w.utc_offset_seconds*1e3), hour = loc.getUTCHours(), slot = loc.toISOString().slice(0,10) + '-' + hour;
  const h = w.hourly, i0 = Math.max(0, h.time.findIndex(t => t >= w.current.time.slice(0,13) + ':00'));
  const next3 = [i0+1, i0+2, i0+3].filter(i => i < h.time.length);
  const risky = next3.some(i => h.precipitation_probability[i] >= ALERT_PROB || h.weather_code[i] >= 95);
  if (await maybeSky(env, s, w)) return;                          // SkyScore da manhã / resumos semanal e mensal têm prioridade nessa hora
  let kind = null;
  if(BRIEF_HOURS.includes(hour) && s.last_brief !== slot) kind = 'brief';
  else if(risky && Date.now() - (s.last_alert || 0) > ALERT_GAP) kind = 'alert';
  if(!kind) return;
  const m = compose(s, w, kind), st = await sendPush(env, s, { title:m.title, body:m.body, tag:m.tag, url:env.SITE_URL || 'https://loripori.github.io/SkyLab/' });
  if(st >= 200 && st < 300) await env.DB.prepare(kind === 'brief' ? 'UPDATE push_subs SET last_brief=? WHERE endpoint=?' : 'UPDATE push_subs SET last_alert=? WHERE endpoint=?')
    .bind(kind === 'brief' ? slot : Date.now(), s.endpoint).run();
}
async function runPush(env){
  const { results } = await env.DB.prepare('SELECT * FROM push_subs').all();
  if(!results.length) return;
  SKY_PREFS.clear();                                              // interesses do SkyScore (user_prefs) para o push da manhã
  /* Prefs are stored as a CRDT blob under key `_crdt` (fields.skyInterests.v) since v3, with legacy
     per-key rows (`skyInterests`) on older accounts. Read both; the CRDT value wins when present. */
  try{
    const pr = await env.DB.prepare("SELECT user_id, key, value FROM user_prefs WHERE key IN ('skyInterests','_crdt')").all();
    const rows = pr.results || [], hasCrdt = new Set();
    for(const x of rows) if(x.key === '_crdt'){
      hasCrdt.add(x.user_id);
      try{
        const doc = JSON.parse(x.value);
        const f = doc && doc.fields && doc.fields.skyInterests;
        if(f && f.v != null) SKY_PREFS.set(x.user_id, JSON.stringify(f.v));
      }catch(e){}
    }
    /* legacy rows only for accounts that have no CRDT document yet (a deleted interest must stay deleted) */
    for(const x of rows) if(x.key === 'skyInterests' && !hasCrdt.has(x.user_id)) SKY_PREFS.set(x.user_id, x.value);
  }catch(e){}
  const groups = new Map();
  for(const s of results){ const k = s.lat.toFixed(2) + ',' + s.lon.toFixed(2); if(!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  const keys = [...groups.keys()];
  for(let i = 0; i < keys.length; i += 50){
    const ch = keys.slice(i, i + 50);
    const base = env.OM_KEY ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast';
    const u = `${base}?latitude=${ch.map(k => k.split(',')[0]).join(',')}&longitude=${ch.map(k => k.split(',')[1]).join(',')}&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code,is_day,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,dew_point_2m,cloud_cover,precipitation,apparent_temperature&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&forecast_days=2&timezone=auto` + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
    const r = await fetch(u); if(!r.ok) continue;
    const j = await r.json(), arr = Array.isArray(j) ? j : [j];
    for(let n = 0; n < ch.length; n++) if(arr[n]) for(const s of groups.get(ch[n])) { try{ await maybeNotify(env, s, arr[n]); }catch(e){ console.warn('[push]', e.message); } }
  }
}

/* --- Plan 4 Phase 2: server-side storm-cell push (same Rust tracker as the browser) ---
   storm.js fetches the newest RainViewer frames for each subscriber's tile block through the
   public /rv/ proxy, decodes the PNG tiles, mosaics + decodes them in wasm and runs the Rust
   tracker with the subscriber's place. One push per device per 30 min (push_storm_seen). */
async function runStormPush(env) {
  try {
    const r = await runStormPushScan(env, { wasm: NOWCAST_WASM, sendPush });
    if (r && r.sent) console.log('[storm] sent', r.sent, 'push(es) across', r.blocks, 'block(s)');
  } catch (e) { console.warn('[storm]', e && e.message); }
}

/* ======================================================================== */
/*  METEOROLOGIA                                                             */
/* ======================================================================== */
const sNum = v => v == null || v === '' || !isFinite(+v) ? null : +v;
const sTitle = n => String(n || '').replace(/-\d{2}$/, '').toLowerCase().replace(/(^|[\s-])\w/g, m => m.toUpperCase());

async function stormsNHC() {
  const r = await fetch('https://www.nhc.noaa.gov/CurrentStorms.json', {
    cf: { cacheTtl: 300, cacheEverything: true },
    headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)' },
    signal: AbortSignal.timeout(4000)                       // uma fonte lenta não pode segurar a resposta toda (o cliente desiste aos 8 s)
  });
  if (!r.ok) throw new Error('NHC ' + r.status);
  const j = await r.json();
  return (j.activeStorms || []).map(s => ({
    id: s.id,
    name: String(s.name || ''),
    lat: sNum(s.latitudeNumeric ?? s.latitude_numeric),
    lon: sNum(s.longitudeNumeric ?? s.longitude_numeric),
    windKt: sNum(s.intensity),
    pressure: sNum(s.pressure),
    moveDir: sNum(s.movementDir),
    moveMph: sNum(s.movementSpeed),
    cls: s.classification || null,
    src: 'NHC',
    url: (s.publicAdvisory && s.publicAdvisory.url) || (s.forecastGraphics && s.forecastGraphics.url) || null,
    updated: s.lastUpdate || null
  })).filter(s => s.lat != null && s.lon != null && s.name);
}

async function stormsGDACS() {
  const d = x => new Date(x).toISOString().slice(0, 10), now = Date.now();
  const urls = [
    `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC&fromdate=${d(now - 45 * 864e5)}&todate=${d(now + 864e5)}&alertlevel=Green;Orange;Red`,
    'https://www.gdacs.org/gdacsapi/api/Events/geteventlist/EVENTS4APP'
  ];
  const by = new Map();
  let ok = false;
  for (const u of urls) {
    try {
      const r = await fetch(u, { cf: { cacheTtl: 300, cacheEverything: true }, signal: AbortSignal.timeout(3500) });
      if (!r.ok) continue;
      const g = await r.json();
      if (!g || !Array.isArray(g.features)) continue;
      ok = true;
      for (const f of g.features) {
        const p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
        if (p.eventtype !== 'TC' || String(p.iscurrent) !== 'true' || !c) continue;
        const old = by.get(p.eventid);
        if (old && old.ep >= p.episodeid) continue;
        const sv = p.severitydata || {};
        by.set(p.eventid, {
          ep: p.episodeid,
          s: {
            id: 'gdacs' + p.eventid,
            name: sTitle(p.eventname || p.name),
            lat: sNum(c[1]),
            lon: sNum(c[0]),
            windKt: sv.severity != null ? Math.round(sv.severity / 1.852) : null,
            pressure: null,
            moveDir: null,
            moveMph: null,
            cls: null,
            src: 'GDACS' + (p.source ? ' · ' + p.source : ''),
            url: (p.url && p.url.report) || null,
            updated: p.datemodified ? p.datemodified + 'Z' : null
          }
        });
      }
    } catch (e) {}
  }
  if (!ok) throw new Error('GDACS sem dados');
  return [...by.values()].map(x => x.s).filter(s => s.lat != null && s.lon != null && s.name);
}

const STORMS_MEM = { at: 0, body: null };                                     // última resposta boa (por isolate)
async function stormsRoute(cors) {
  const hdr = { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
  let fails = 0;
  const safe = (p, n) => p.catch(e => { fails++; console.warn('[storms]', n, e && e.message); return []; });
  const [nhc, gd] = await Promise.all([safe(stormsNHC(), 'NHC'), safe(stormsGDACS(), 'GDACS')]);
  const now = Date.now();
  if (fails === 2) {
    if (STORMS_MEM.body && now - STORMS_MEM.at < 6 * 3600e3) {
      // A cache antiga é melhor do que nenhuns dados — mas o cliente tem de
      // saber que está a ver dados antigos. Sem os marcadores abaixo, a UI
      // mostraria tempestades de há 6 h como se fossem de agora, e "nenhuma
      // tempestade ativa" seria uma mentira silenciosa.
      const stale = JSON.parse(STORMS_MEM.body);
      stale.stale    = true;
      stale.staleAge = now - STORMS_MEM.at;    // ms
      return new Response(JSON.stringify(stale), { headers: { ...hdr, 'X-Storms': 'stale' } });
    }
    return new Response(JSON.stringify({ error: 'fontes indisponíveis' }), { status: 502, headers: hdr });
  }
  const have = new Set(nhc.map(s => s.name.toUpperCase()));
  const storms = [...nhc, ...gd.filter(s => !have.has(s.name.toUpperCase()))].sort((a, b) => (b.windKt || 0) - (a.windKt || 0));
  // Se uma das duas fontes falhou, o resultado é *parcial*, não *stale* — o NHC
  // pode ter 3 tempestades e o GDACS 2, e nós só vimos 3. Marcamos para a UI
  // poder dizer "dados parciais: uma fonte indisponível".
  const partial = fails === 1 ? (fails === 1 && !nhc.length ? 'gdacs-only' : !gd.length ? 'nhc-only' : 'partial') : null;
  const body = JSON.stringify({ updated: new Date().toISOString(), storms, ...(partial ? { partial } : {}) });
  if (fails === 0 || storms.length) { STORMS_MEM.at = now; STORMS_MEM.body = body; }   // com uma fonte em baixo só guarda se trouxe algo
  return new Response(body, { headers: hdr });
}

/* ===== /grid — temperatura + pressão + vento em blocos 8×8 ===== */
const GRID_STEPS = [40, 20, 10, 5, 2.5, 1.25, 0.625, 0.3125, 0.15625];
const GRID_B = 8, GRID_FRESH = 15 * 60 * 1000, GRID_STALE = 6 * 3600 * 1000;
const GRID_MEM = new Map();
const gSleep = ms => new Promise(r => setTimeout(r, ms));

async function gridRoute(url, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const ok = (body, tag) => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300', 'X-Grid': tag } });
  const step = +url.searchParams.get('step');
  const bi = parseInt(url.searchParams.get('bi'), 10), bj = parseInt(url.searchParams.get('bj'), 10);
  if (!GRID_STEPS.includes(step) || !Number.isInteger(bi) || !Number.isInteger(bj) || Math.abs(bi) > 5000 || Math.abs(bj) > 5000)
    return new Response(JSON.stringify({ error: 'bad params' }), { status: 400, headers: jh });

  const N = Math.round(360 / step);
  if (Math.abs(bj) > Math.ceil(84 / step / GRID_B) + 1)                     // fora de ±84° de latitude: não existe bloco
    return new Response(JSON.stringify({ error: 'bad params' }), { status: 400, headers: jh });
  const gcd = (a, b) => b ? gcd(b, a % b) : a, P = N / gcd(N, GRID_B);        // período (em blocos) da volta ao mundo
  const biC = ((bi % P) + P) % P;                                              // coluna canónica: cópias do mundo partilham a mesma chave de cache
  const mk = step + '|' + biC + '|' + bj, hit = GRID_MEM.get(mk), now = Date.now();
  if (hit && now - hit.at < GRID_FRESH) return ok(hit.body, 'hit');

  const lats = [], lons = [], idx = [];
  for (let b = 0; b < GRID_B; b++) for (let a = 0; a < GRID_B; a++) {
    const lat = (bj * GRID_B + b) * step;
    if (lat > 84 || lat < -84) continue;
    const ii = (((biC * GRID_B + a) % N) + N) % N, x = ii * step;
    lats.push(lat.toFixed(4)); lons.push((x >= 180 ? x - 360 : x).toFixed(4)); idx.push(b * GRID_B + a);
  }
  const blank = () => new Array(GRID_B * GRID_B).fill(null);
  const t = blank(), p = blank(), ws = blank(), wd = blank();
  if (!idx.length) return ok(JSON.stringify({ t, p, ws, wd, ts: 0 }), 'empty');

  const base = env.OM_KEY ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast';
  const up = `${base}?latitude=${lats.join(',')}&longitude=${lons.join(',')}`
           + `&current=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh&timeformat=unixtime`
           + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  let r = null, why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      r = await fetch(up, {
        cf: { cacheTtl: 900, cacheEverything: true },
        headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' }
      });
      if (r.ok || r.status === 400) break;
      why = 'HTTP ' + r.status;
    } catch (e) { r = null; why = String((e && e.message) || e); }
    if (attempt < 1) await gSleep(700);
  }
  if (!r || !r.ok) {
    if (hit && now - hit.at < GRID_STALE) return ok(hit.body, 'stale');
    console.warn('[grid] upstream', r ? r.status : 'unreachable', why);       // detalhe só nos logs, não para o cliente
    return new Response(JSON.stringify({ error: 'upstream ' + (r ? r.status : 'unreachable') }),
      { status: r && r.status === 429 ? 429 : 502, headers: jh });
  }

  const j = await r.json(), arr = Array.isArray(j) ? j : [j];
  let ts = 0;
  idx.forEach((k, n) => {
    const c = arr[n] && arr[n].current;
    if (!c) return;
    if (c.temperature_2m != null) t[k] = c.temperature_2m;
    if (c.pressure_msl != null) p[k] = c.pressure_msl;
    if (c.wind_speed_10m != null) ws[k] = c.wind_speed_10m;
    if (c.wind_direction_10m != null) wd[k] = c.wind_direction_10m;
    if (c.time) ts = Math.max(ts, c.time * 1000);
  });
  const body = JSON.stringify({ t, p, ws, wd, ts });
  GRID_MEM.set(mk, { at: now, body });
  if (GRID_MEM.size > 600) GRID_MEM.delete(GRID_MEM.keys().next().value);
  return ok(body, 'miss');
}

/* ===== /world — condições actuais de várias cidades (carrossel da landing): cache + chave OM_KEY + "stale" se o Open-Meteo falhar ===== */
const WORLD_MEM = new Map();                                             // chave canónica → { at, body }
async function worldRoute(url, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const bad = () => new Response(JSON.stringify({ error: 'bad params' }), { status: 400, headers: jh });
  const nums = k => (url.searchParams.get(k) || '').split(',').map(s => s.trim()).filter(Boolean).map(Number);
  const la = nums('lat'), lo = nums('lon'), daily = url.searchParams.get('daily') === '1';
  if (!la.length || la.length > 24 || la.length !== lo.length || la.some(x => !(Math.abs(x) <= 90)) || lo.some(x => !(Math.abs(x) <= 180))) return bad();
  const lat = la.map(x => x.toFixed(2)).join(','), lon = lo.map(x => x.toFixed(2)).join(',');   // ~1 km: mesma cache para todos
  const mk = lat + '|' + lon + '|' + (daily ? 'd' : 'c'), hit = WORLD_MEM.get(mk), now = Date.now();
  const ok = (body, tag) => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300', 'X-World': tag } });
  if (hit && now - hit.at < 10 * 60 * 1000) return ok(hit.body, 'hit');

  const base = env.OM_KEY ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast';
  const up = `${base}?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&timezone=auto`
           + (daily ? '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2' : '')
           + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  let r = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      r = await fetch(up, { cf: { cacheTtl: 600, cacheEverything: true }, headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' } });
      if (r.ok) break;
    } catch (e) { r = null; }
    if (attempt < 1) await gSleep(600);
  }
  if (!r || !r.ok) {
    if (hit && now - hit.at < 6 * 3600 * 1000) return ok(hit.body, 'stale');       // melhor dados antigos que nenhuns
    return new Response(JSON.stringify({ error: 'upstream ' + (r ? r.status : 'unreachable') }), { status: 502, headers: jh });
  }
  const body = await r.text();
  WORLD_MEM.set(mk, { at: now, body });
  if (WORLD_MEM.size > 200) WORLD_MEM.delete(WORLD_MEM.keys().next().value);
  return ok(body, 'miss');
}


/* ===== /boot — primeira pintura: previsão + nome do local num só pedido (usado pelo early.js; o app.js cai no Open-Meteo directo se falhar) ===== */
const BOOT_MEM = new Map();
const BOOT_CUR = 'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure,dew_point_2m,pressure_msl,wind_gusts_10m,wind_speed_80m,wind_direction_80m,shortwave_radiation,direct_normal_irradiance,diffuse_radiation,uv_index,vapor_pressure_deficit';
const BOOT_HR = 'temperature_2m,weather_code,precipitation_probability,is_day,surface_pressure,dew_point_2m,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,wind_speed_80m,wind_direction_80m,shortwave_radiation,direct_normal_irradiance,diffuse_radiation,uv_index,vapor_pressure_deficit,boundary_layer_height,cloud_cover,precipitation,apparent_temperature';
async function bootRoute(url, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const sp = url.searchParams, lat = parseFloat(sp.get('lat')), lon = parseFloat(sp.get('lon'));
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return new Response(JSON.stringify({ error: 'bad params' }), { status: 400, headers: jh });
  const lang = sp.get('lang') === 'pt' ? 'pt' : 'en';
  const name = String(sp.get('name') || '').slice(0, 80), sub = String(sp.get('sub') || '').slice(0, 100);
  const mk = lat.toFixed(3) + '|' + lon.toFixed(3) + '|' + lang + '|' + name + '|' + sub, hit = BOOT_MEM.get(mk), now = Date.now();
  const ok = (body, tag) => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=120', 'X-Boot': tag } });
  if (hit && now - hit.at < 10 * 60e3) return ok(hit.body, 'hit');

  const base = env.OM_KEY ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast';
  const up = `${base}?latitude=${lat}&longitude=${lon}&current=${BOOT_CUR}&hourly=${BOOT_HR}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max'
    + '&minutely_15=precipitation&forecast_minutely_15=8&timezone=auto&forecast_days=7' + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  const revP = name ? Promise.resolve({ name, sub }) : fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=${lang}`,
    { cf: { cacheTtl: 86400, cacheEverything: true }, signal: AbortSignal.timeout(3000) })
    .then(r => r.json()).then(j => ({ name: j.locality || j.city || 'Your location', sub: [j.principalSubdivision, j.countryName].filter(Boolean).join(', ') })).catch(() => null);
  let r = null;
  try { r = await fetch(up, { cf: { cacheTtl: 600, cacheEverything: true }, headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' }, signal: AbortSignal.timeout(6000) }); } catch (e) { r = null; }
  if (!r || !r.ok) {
    if (hit && now - hit.at < 6 * 3600e3) return ok(hit.body, 'stale');
    return new Response(JSON.stringify({ error: 'upstream ' + (r ? r.status : 'unreachable') }), { status: 502, headers: jh });
  }
  const data = await r.json(), rev = await revP;
  const body = JSON.stringify({ data, rev: rev && rev.name ? rev : null });
  BOOT_MEM.set(mk, { at: now, body });
  if (BOOT_MEM.size > 300) BOOT_MEM.delete(BOOT_MEM.keys().next().value);
  return ok(body, 'miss');
}

/* ===== /marine — ondas, período e swell (Open-Meteo Marine API) =====
   Fonte: Open-Meteo Marine Weather API (https://open-meteo.com/en/docs/marine-weather-api) — modelos MeteoFrance MFWAM, ECMWF WAM, NOAA GFS Wave, DWD EWAM.
   Cidades junto ao mar (Lisboa, Porto…) caem muitas vezes numa célula "terra" da grelha do modelo: se o ponto não tem dados, procura-se
   o ponto com dados mais próximo (anéis de 0,1° / 0,2° / 0,3°, até ~33 km) e devolve-se `km` com essa distância.
   Cache: ponto arredondado a 0,05°; 30 min "fresco", até 6 h "stale" se o Open-Meteo falhar. Sem mar → {available:false, why} em cache 6 h. */
const MARINE_MEM = new Map();
const MARINE_HR = 'wave_height,wave_period,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction,wind_wave_height,sea_surface_temperature,sea_level_height_msl,ocean_current_velocity';
const kmBetween = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

// um ponto: {j} com dados · {none, why} sem mar · {err, why} falha do serviço
async function marineFetch(env, lat, lon) {
  const base = env.OM_KEY ? 'https://customer-marine-api.open-meteo.com/v1/marine' : 'https://marine-api.open-meteo.com/v1/marine';
  const up = `${base}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=${MARINE_HR}&timezone=auto&forecast_days=3` + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  let r = null, j = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      r = await fetch(up, { cf: { cacheTtl: 1800, cacheEverything: true }, headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' }, signal: AbortSignal.timeout(7000) });
      if (r.ok || r.status === 400) { j = await r.json().catch(() => null); break; }
    } catch (e) { r = null; }
    if (attempt < 1) await gSleep(500);
  }
  const reason = String(j && j.reason || '').slice(0, 160);
  if (r && r.status === 400 && /no data|not available|sea|ocean/i.test(reason)) return { none: true, why: '400 ' + reason };
  if (!r || !r.ok || !j || !j.hourly || !Array.isArray(j.hourly.time)) return { err: true, why: r ? 'HTTP ' + r.status + ' ' + reason : 'unreachable' };
  const wh = j.hourly.wave_height;
  return Array.isArray(wh) && wh.some(v => v != null) ? { j } : { none: true, why: 'all-null' };
}

async function marineRoute(url, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const lat = parseFloat(url.searchParams.get('lat')), lon = parseFloat(url.searchParams.get('lon'));
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return new Response(JSON.stringify({ error: 'bad params' }), { status: 400, headers: jh });
  const la = Math.round(lat * 20) / 20, lo = Math.round(lon * 20) / 20;
  const mk = la.toFixed(2) + '|' + lo.toFixed(2), hit = MARINE_MEM.get(mk), now = Date.now();
  const ok = (body, tag) => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=900', 'X-Marine': tag } });
  if (hit && now - hit.at < (hit.none ? 6 * 3600e3 : 30 * 60e3)) return ok(hit.body, 'hit');

  let res = await marineFetch(env, la, lo), km = 0;
  if (res.err) {                                                                // o serviço falhou no próprio ponto: não se tenta mais nada
    console.warn('[marine]', res.why);
    if (hit && now - hit.at < 6 * 3600e3) return ok(hit.body, 'stale');
    return new Response(JSON.stringify({ error: res.why }), { status: 502, headers: jh });
  }
  if (res.none) {
    const first = res.why;
    // Limites duros. Sem eles, um único /marine costeiro sem dados fazia
    // 3 anéis × 8 vizinhos × 2 tentativas = até 48 pedidos ao Open-Meteo
    // (× 4 membros = ~192 chamadas de modelo), queimando a quota de um
    // dia por cada pedido. Um crawler com uma lista de coordenadas
    // costeiras esvazia a conta em minutos.
    const FETCH_MAX = 12;                     // pedidos totais a marineFetch
    const DEADLINE  = Date.now() + 8000;      // orçamento de tempo total
    let fetched = 0;
    const tried = new Set();
    const tryPoint = async (y, x) => {
      const key = y.toFixed(3) + ',' + x.toFixed(3);
      if (tried.has(key)) return null;        // já pedido neste ciclo
      if (fetched >= FETCH_MAX) return null;
      if (Date.now() >= DEADLINE) return null;
      tried.add(key);
      fetched++;
      const r = await marineFetch(env, y, x);
      if (!r.j) return null;
      return { r, d: kmBetween(la, lo, y, x) };
    };
    search: for (const step of [0.1, 0.2, 0.3]) {
      const k = Math.cos(la * Math.PI / 180) || 1;
      // 4 vizinhos ortogonais, não 8: os diagonais chegam a ~1,41 × step,
      // ou seja, os anéis sobrepõem-se e só duplicam pedidos.
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const y = la + dy * step, x = lo + dx * step / k;
        if (Math.abs(y) > 90 || Math.abs(x) > 180) continue;
        const hit = await tryPoint(y, x);
        if (hit) { res = hit.r; km = hit.d; break search; }
        if (fetched >= FETCH_MAX || Date.now() >= DEADLINE) break search;
      }
    }
    if (!res.j) {
      const body = JSON.stringify({ available: false, why: first });
      MARINE_MEM.set(mk, { at: now, body, none: true });
      return ok(body, 'none');
    }
  }
  const body = JSON.stringify({ available: true, km: Math.round(km), utc_offset_seconds: res.j.utc_offset_seconds || 0, hourly: res.j.hourly });
  MARINE_MEM.set(mk, { at: now, body });
  if (MARINE_MEM.size > 300) MARINE_MEM.delete(MARINE_MEM.keys().next().value);
  return ok(body, km ? 'near' : 'miss');
}

/* ===== /normals — "Hoje é invulgar?": normal climatológica 1991–2020 da temperatura média para uma data =====
   Fonte: Open-Meteo Historical Weather API (https://open-meteo.com/en/docs/historical-weather-api), reanálise ECMWF ERA5 / ERA5-Land (Copernicus Climate Change Service).
   Um pedido por local traz os 30 anos (10 958 dias); depois calcula-se a data pedida. O período é fixo, por isso a cache dura 30 dias (borda + memória).
   Para a data: média alisada (±7 dias, evita o ruído de só 30 valores por dia) e quantis da distribuição das anomalias nessa janela.
   Custo: ~80 "chamadas" do Open-Meteo por local novo (ver NORM_BUDGET). Com OM_KEY usa o endpoint comercial. */
const NORM_START = Date.UTC(1991, 0, 1), NORM_DAYS = 10958, NORM_WIN = 7;
const NORM_CUM = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];   // dia do ano em ano bissexto (366 posições): 29 fev existe sempre
const NORM_MEM = new Map(), NORM_FETCHES = [];
let NORM_MD = null;                                                          // posição (0..365) de cada dia da série
const NORM_BUDGET = { max: 30, windowMs: 600e3 };                            // pedidos novos ao Open-Meteo por isolate e por 10 min (limita abuso de células)
const mdIndex = (m, d) => NORM_CUM[m - 1] + d - 1;

async function normalsRoute(url, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const err = (status, msg) => new Response(JSON.stringify({ error: msg }), { status, headers: jh });
  const sp = url.searchParams, lat = parseFloat(sp.get('lat')), lon = parseFloat(sp.get('lon'));
  const mdm = /^(\d{2})-(\d{2})$/.exec(sp.get('md') || ''), M = mdm ? +mdm[1] : 0, D = mdm ? +mdm[2] : 0;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !(M >= 1 && M <= 12) || !(D >= 1 && D <= new Date(Date.UTC(2000, M, 0)).getUTCDate())) return err(400, 'bad params');
  let el = parseFloat(sp.get('elev'));
  el = isFinite(el) ? Math.max(-500, Math.min(9000, Math.round(el / 50) * 50)) : null;   // altitude do local (o Open-Meteo corrige a temperatura pelo gradiente vertical)
  const la = (Math.round(lat * 10) / 10).toFixed(1), lo = (Math.round(lon * 10) / 10).toFixed(1);
  const ck = la + '|' + lo + '|' + (el == null ? '' : el), now = Date.now();
  const ok = body => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=86400', 'X-Normals': 'ok' } });

  let ent = NORM_MEM.get(ck);
  if (!ent) {
    while (NORM_FETCHES.length && now - NORM_FETCHES[0] > NORM_BUDGET.windowMs) NORM_FETCHES.shift();
    if (NORM_FETCHES.length >= NORM_BUDGET.max) return new Response(JSON.stringify({ error: 'busy' }), { status: 429, headers: { ...jh, 'Retry-After': '300' } });
    NORM_FETCHES.push(now);
    const base = env.OM_KEY ? 'https://customer-archive-api.open-meteo.com/v1/archive' : 'https://archive-api.open-meteo.com/v1/archive';
    const up = `${base}?latitude=${la}&longitude=${lo}&start_date=1991-01-01&end_date=2020-12-31&daily=temperature_2m_mean&timezone=auto`
             + (el == null ? '' : `&elevation=${el}`) + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
    let r = null;
    try {
      r = await fetch(up, { cf: { cacheTtl: 30 * 86400, cacheEverything: true }, headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' }, signal: AbortSignal.timeout(20000) });
    } catch (e) { r = null; }
    if (!r || !r.ok) {
      console.warn('[normals] upstream', r ? r.status : 'unreachable');
      return err(r && r.status === 429 ? 429 : 502, 'upstream ' + (r ? r.status : 'unreachable'));
    }
    const j = await r.json().catch(() => null), dd = j && j.daily;
    if (!dd || !Array.isArray(dd.time) || !Array.isArray(dd.temperature_2m_mean)) return err(502, 'upstream shape');
    const arr = new Float32Array(NORM_DAYS).fill(NaN);
    for (let i = 0; i < dd.time.length; i++) {
      const k = Math.round((Date.parse(dd.time[i]) - NORM_START) / 864e5), v = dd.temperature_2m_mean[i];
      if (k >= 0 && k < NORM_DAYS && v != null && isFinite(v)) arr[k] = v;
    }
    if (!NORM_MD) {
      NORM_MD = new Uint16Array(NORM_DAYS);
      for (let i = 0; i < NORM_DAYS; i++) { const t = new Date(NORM_START + i * 864e5); NORM_MD[i] = mdIndex(t.getUTCMonth() + 1, t.getUTCDate()); }
    }
    // média por dia do ano (366 posições) e versão alisada com janela circular de ±NORM_WIN dias
    const sum = new Float64Array(366), cnt = new Float64Array(366);
    for (let i = 0; i < NORM_DAYS; i++) if (arr[i] === arr[i]) { sum[NORM_MD[i]] += arr[i]; cnt[NORM_MD[i]]++; }
    const sm = new Float64Array(366);
    for (let d = 0; d < 366; d++) {
      let s = 0, c = 0;
      for (let k = -NORM_WIN; k <= NORM_WIN; k++) { const x = (d + k + 366) % 366; s += sum[x]; c += cnt[x]; }
      sm[d] = c ? s / c : NaN;
    }
    ent = { arr, sm };
    NORM_MEM.set(ck, ent);
    if (NORM_MEM.size > 40) NORM_MEM.delete(NORM_MEM.keys().next().value);       // ~50 KB por célula
  }

  const t = mdIndex(M, D), an = [];
  for (let i = 0; i < NORM_DAYS; i++) {
    const v = ent.arr[i]; if (v !== v) continue;
    let dd = Math.abs(NORM_MD[i] - t); dd = Math.min(dd, 366 - dd);
    if (dd <= NORM_WIN) an.push(v - ent.sm[NORM_MD[i]]);                          // anomalia em relação à média alisada desse dia
  }
  if (an.length < 100 || ent.sm[t] !== ent.sm[t]) return err(502, 'not enough data');
  an.sort((a, b) => a - b);
  const q = [];
  for (let k = 0; k <= 20; k++) {                                                 // quantis de 5 em 5 %
    const x = k / 20 * (an.length - 1), f = Math.floor(x), c = Math.min(an.length - 1, f + 1);
    q.push(+(ent.sm[t] + an[f] + (an[c] - an[f]) * (x - f)).toFixed(2));
  }
  const mean = ent.sm[t], sd = Math.sqrt(an.reduce((s, v) => s + v * v, 0) / an.length);
  return ok(JSON.stringify({ available: true, md: sp.get('md'), period: '1991-2020', n: an.length, mean: +mean.toFixed(2), sd: +sd.toFixed(2), q }));
}

/* ===== /pressure — campo GLOBAL de pressão ao nível do mar (hPa) para as isóbaras =====
   Fonte: NOAA/NCEP Global Forecast System (GFS) 0,25°, variável prmslmsl, análise (t+0) do ciclo mais recente (00/06/12/18 UTC),
   servido em OPeNDAP/ASCII por https://nomads.ncep.noaa.gov (domínio público, sem chave). Sub-amostrado 1 em cada 6 → grelha 1,5° (121×240 nós).
   Um só pedido por ciclo: cache em memória 30 min + cache de borda 1 h. Se o ciclo mais recente ainda não estiver publicado, tenta os anteriores.
   Resposta: { w,h,st,lat0,lon0,run,src,p:[décimos de hPa | null] } — o cliente desenha as isóbaras localmente. */
const PRESS_STEP = 6, PRESS_H = Math.floor(720 / PRESS_STEP) + 1, PRESS_W = Math.floor(1439 / PRESS_STEP) + 1;
const PRESS_MEM = { at: 0, body: null };

function parseDodsAscii(txt) {
  const rows = new Array(PRESS_H);
  let got = 0, lat = null, lon = null;
  const L = String(txt).split('\n');
  for (let n = 0; n < L.length; n++) {
    const line = L[n].trim();
    let m = /^\[(\d+)\]\[(\d+)\],\s*(.+)$/.exec(line);
    if (m) {                                                   // linha de dados: [tempo][latitude], v0, v1, …
      const j = +m[2], v = m[3].split(',');
      if (j < PRESS_H && v.length >= PRESS_W && !rows[j]) { rows[j] = v.slice(0, PRESS_W); got++; }
      continue;
    }
    m = /(?:^|\.)(lat|lon),\s*\[\d+\]/.exec(line)|| /(?:^|\.)(lat|lon)\.[a-z]*,\s*\d+\s*$/i.exec(line)|| /^(lat|lon),\s*\d+\s*$/i.exec(line);
    if (m && L[n + 1]) {
      const a = L[n + 1].split(',').map(Number);
      if (a.length > 2 && a.every(isFinite)) { if (m[1] === 'lat') lat = a; else lon = a; }
    }
  }
  if (got !== PRESS_H) return null;

  // A vector lat é a única coisa que nos diz se as linhas vieram sul→norte
  // (convenção GFS) ou norte→sul. Devolver a grelha ao contrário é pior do que
  // devolver null: o caller (pressureRoute) tenta o ciclo anterior e, se todos
  // falharem, serve a cache antiga com X-Pressure: stale. Nunca inventamos a
  // orientação — se não temos a certeza, não desenhamos isóbaras.
  let order = rows, lat0 = -90;
  if (lat) {
    if (lat.length !== PRESS_H) {
      console.warn('[pressure] lat vector has wrong length', lat.length, 'expected', PRESS_H);
      return null;
    }
    lat0 = Math.min(lat[0], lat[lat.length - 1]);
    if (lat[0] > lat[lat.length - 1]) order = rows.slice().reverse();
  } else {
    // Formato ASCII do NOMADS não trouxe a vector lat (o regex não a apanhou).
    // A convenção do GFS é sul→norte, com lat[0] = -90, e é o que o cliente
    // assume por omissão. Registamos para que a próxima alteração de formato
    // deixe rasto nos logs em vez de aparecer como "isóbaras invertidas".
    console.warn('[pressure] lat vector missing; assuming GFS south-first convention (lat0 = -90)');
  }
  let lon0 = 0;
  if (lon) {
    if (lon.length !== PRESS_W) {
      console.warn('[pressure] lon vector has wrong length', lon.length, 'expected', PRESS_W);
      return null;
    }
    lon0 = lon[0];
  }
  const p = []; let bad = 0;
  for (let j = 0; j < PRESS_H; j++) for (let i = 0; i < PRESS_W; i++) {
    let v = parseFloat(order[j][i]);
    if (isFinite(v) && v > 2000) v /= 100;                      // Pa → hPa
    if (!(v > 850 && v < 1090)) { bad++; p.push(null); } else p.push(Math.round(v * 10));
  }
  if (bad > p.length * 0.05) return null;
  return { w: PRESS_W, h: PRESS_H, st: 0.25 * PRESS_STEP, lat0, lon0, p };
}

async function pressureRoute(env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const ok = (body, tag) => new Response(body, { headers: { ...jh, 'Cache-Control': 'public, max-age=900', 'X-Pressure': tag } });
  const now = Date.now();
  if (PRESS_MEM.body && now - PRESS_MEM.at < 30 * 60e3) return ok(PRESS_MEM.body, 'hit');

  let body = null, why = '';
  const base = Math.floor((now - 3.5 * 3600e3) / 216e5) * 216e5;      // o ciclo só fica publicado ~3,5–5 h depois da hora nominal
  for (let n = 0; n < 8 && !body; n++) {
    const d = new Date(base - n * 216e5), ymd = d.toISOString().slice(0, 10).replace(/-/g, ''), hh = String(d.getUTCHours()).padStart(2, '0');
    const u = `https://nomads.ncep.noaa.gov/dods/gfs_0p25/gfs${ymd}/gfs_0p25_${hh}z.ascii?prmslmsl[0:0][0:${PRESS_STEP}:720][0:${PRESS_STEP}:1439]`;
    try {
      const r = await fetch(u, {
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '400-599': 0 } },     // um 404 ("ciclo ainda não publicado") não fica em cache
        headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)' },
        signal: AbortSignal.timeout(20000)
      });
      if (!r.ok) { why = 'HTTP ' + r.status; continue; }
      const g = parseDodsAscii(await r.text());
      if (!g) { why = 'parse'; continue; }
      body = JSON.stringify({ ...g, run: d.toISOString(), src: 'NOAA/NCEP GFS 0.25°' });
    } catch (e) { why = String((e && e.message) || e); }
  }
  if (!body) {
    console.warn('[pressure]', why);
    if (PRESS_MEM.body && now - PRESS_MEM.at < 12 * 3600e3) return ok(PRESS_MEM.body, 'stale');      // melhor dados antigos que nenhuns
    return new Response(JSON.stringify({ error: 'upstream ' + why }), { status: 502, headers: jh });
  }
  PRESS_MEM.at = now; PRESS_MEM.body = body;
  return ok(body, 'miss');
}

/* ===== /gfs — tiles GFS próprios (vento, temperatura, pressão), guardados no Supabase Storage =====
   Gerados de 6 em 6 h pelo GitHub Actions (PYTHON/gfs_tiles.py) para um bucket PÚBLICO do Supabase.
   O worker faz de proxy com cache de borda, para o site nunca falar com o Supabase (e a quota de tráfego dele durar).
   Variável do worker (Settings → Variables): GFS_BASE = https://<projeto>.supabase.co/storage/v1/object/public/gfs
     /gfs/manifest                    → manifest.json do ciclo mais recente (cache 5 min)
     /gfs/f/<AAAAMMDDHH>/<campo>.bin  → <ciclo>/<campo>.bin.gz, imutável (o ciclo faz parte do URL); servido em gzip (o cliente descomprime)
     /gfs/a/<AAAAMMDDHH>/<nome>.bin   → <ciclo>/a/<nome>.bin.gz (mapas por hora, perfis e histórico SLA2), mesma regra
   Se a variável faltar ou o ciclo não existir: 503/404 e o cliente cai no método antigo (/grid e /pressure). */
async function gfsRoute(p, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const base = String(env.GFS_BASE || '').replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/[A-Za-z0-9_-]+$/.test(base))
    return new Response(JSON.stringify({ error: 'tiles indisponíveis' }), { status: 503, headers: jh });
  const get = (key, ttl) => fetch(`${base}/${key}`, {
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '400-599': 0 }, encodeBody: 'manual' },
    headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)' },
    signal: AbortSignal.timeout(20000)
  });
  try {
    if (p === '/gfs/manifest') {
      const r = await get('manifest.json', 300);
      if (!r.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(r.body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300' } });
    }
    // nuvens (GFS 0,5°): /gfs/clouds → clouds.json · /gfs/c/<ciclo>/<hhh>.bin → <ciclo>/c/<hhh>.bin.gz (imutável)
    if (p === '/gfs/clouds') {
      const rc = await get('clouds.json', 300);
      if (!rc.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(rc.body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300' } });
    }
    const cm = /^\/gfs\/c\/(\d{10})\/(\d{3})\.bin$/.exec(p);
    if (cm) {
      const rcm = await get(`${cm[1]}/c/${cm[2]}.bin.gz`, 31536000);
      if (!rcm.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(rcm.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable' } });
    }
    // ensemble GEFS (31 membros): /gfs/ens → gefs/gefs.json · /gfs/e/<ciclo>/<p_rRcC|z_fHHH>.bin → gefs/<ciclo>/<nome>.bin.gz, imutável
    if (p === '/gfs/ens') {
      const ren = await get('gefs/gefs.json', 300);
      if (!ren.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(ren.body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300' } });
    }
    const em = /^\/gfs\/e\/(\d{10})\/(p_r(?:1[0-7]|[0-9])c(?:3[0-5]|[12][0-9]|[0-9])|z_f(?:0\d\d|1[0-9][0-9]))\.bin$/.exec(p);
    if (em) {
      const ren = await get(`gefs/${em[1]}/${em[2]}.bin.gz`, 31536000);
      if (!ren.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(ren.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable' } });
    }
    // atmos (SLA2): /gfs/a/<ciclo>/<mapa m006_wind | perfil p_r3c11 | histórico h_r3c11>.bin → <ciclo>/a/<nome>.bin.gz, imutável
    const am = /^\/gfs\/a\/(\d{10})\/(m\d{3}_(?:wind|temp|pmsl)|[ph]_r[0-5]c(?:[0-9]|1[01]))\.bin$/.exec(p);
    if (am) {
      const ra = await get(`${am[1]}/a/${am[2]}.bin.gz`, 31536000);
      if (!ra.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
      return new Response(ra.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable' } });
    }
    const m = /^\/gfs\/f\/(\d{10})\/(wind|temp|pmsl)\.bin$/.exec(p);
    if (!m) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: jh });
    const r = await get(`${m[1]}/${m[2]}.bin.gz`, 31536000);
    if (!r.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
    // sem Content-Encoding: o corpo segue em gzip "cru" e o radar.js descomprime-o (DecompressionStream); assim não depende de cabeçalhos
    return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable' } });
  } catch (e) {
    console.warn('[gfs]', e && e.message);
    return new Response(JSON.stringify({ error: 'tiles indisponíveis' }), { status: 502, headers: jh });
  }
}

/* ===== /fc — SkyLab Forecast: previsão diária das estações e verificação (Supabase Storage) =====
   Gerado 1×/dia pelo GitHub Actions (ml/predict.py, ml/verify.py) no mesmo bucket público do /gfs,
   prefixo fc/. Base: FC_BASE ou GFS_BASE + "/fc" (não precisa de variável nova no worker).
     /fc/latest → fc/latest.json (previsão de hoje: amanhã e depois de amanhã, 19 estações)
     /fc/scores → fc/scores.json (erro de SkyLab e do GFS nos últimos 30 dias, por estação e por dia)
   Cache de borda 5 min; 404 {"error":"sem dados"} enquanto o workflow não tiver corrido. */
async function forecastRoute(p, env, cors) {
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8' };
  const base = String(env.FC_BASE || (env.GFS_BASE ? String(env.GFS_BASE).replace(/\/+$/, '') + '/fc' : '')).replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/[A-Za-z0-9_/-]+$/.test(base))
    return new Response(JSON.stringify({ error: 'previsão indisponível' }), { status: 503, headers: jh });
  const key = p === '/fc/latest' ? 'latest.json' : 'scores.json';
  try {
    const r = await fetch(`${base}/${key}`, {
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '400-599': 0 } },
      headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)' },
      signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) return new Response(JSON.stringify({ error: 'sem dados' }), { status: 404, headers: jh });
    return new Response(r.body, { headers: { ...jh, 'Cache-Control': 'public, max-age=300' } });
  } catch (e) {
    console.warn('[fc]', e && e.message);
    return new Response(JSON.stringify({ error: 'previsão indisponível' }), { status: 502, headers: jh });
  }
}

/* ===== /rv — tiles do RainViewer via worker =====
   Desde 2026 o RainViewer limita a ~100 pedidos/IP/minuto (zoom máx. 7) e responde 429 acima disso.
   Os caminhos agora são hashes (/v2/radar/<hash>/…), por isso cada tile é imutável. Daí:
     1. Cache de borda explícita (Cache API): cada tile sai do RainViewer UMA vez por datacenter, seja qual for o número de visitantes.
        (O antigo cf.cacheTtl cacheava TODAS as respostas, incluindo 429 — um 429 ficava preso 1 h. Agora só se guarda 200 e 404.)
     2. Single-flight: pedidos iguais em simultâneo na mesma instância partilham um único fetch.
     3. 429 a montante: 2 novas tentativas com atraso + jitter; se persistir, "arrefecimento" curto (503 + Retry-After, nunca 429 para o cliente).
   /rv/meta → weather-maps.json (cache 60 s, stale até 1 h se o RainViewer falhar). */
const RV_FLIGHT = new Map();
let RV_COOL = 0;
const rvSleep = ms => new Promise(r => setTimeout(r, ms));
async function rvFetchUpstream(url) {
  let last = null;
  for (let a = 0; a < 3; a++) {
    if (a) await rvSleep(300 * a + Math.random() * 250);
    let r;
    try { r = await fetch(url, { headers: { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)' }, signal: AbortSignal.timeout(9000), cf: { cacheTtl: 0 } }); }
    catch (e) { last = { status: 502 }; continue; }
    if (r.status === 429) {
      const ra = parseInt(r.headers.get('Retry-After') || '', 10);
      RV_COOL = Date.now() + Math.min(Math.max((ra > 0 ? ra : 4) * 1000, 3000), 20000);
      last = { status: 429 };
      continue;
    }
    if (r.ok) return { status: 200, buf: await r.arrayBuffer(), type: r.headers.get('Content-Type') || 'image/png' };
    if (r.status === 404 || r.status === 403) return { status: 404, buf: new ArrayBuffer(0), type: 'text/plain' };
    last = { status: r.status };
  }
  return last || { status: 502 };
}
async function rvRoute(m, cors, ctx) {
  const [, id, z, x, y, scheme, opts] = m;
  if (+z > 7) return new Response('zoom', { status: 400, headers: cors });          // o RainViewer só tem tiles até ao zoom 7
  const key = new Request(`https://skylab-cache.invalid/rv/${id}/${z}/${x}/${y}/${scheme}/${opts}`);
  const cache = caches.default;
  const out = (status, buf, type, tag, extra) => new Response(status === 200 ? buf : null, { status, headers: { ...cors,
    'Content-Type': type, 'X-RV': tag, 'Cache-Control': status === 200 ? 'public, max-age=86400, immutable' : 'public, max-age=60', ...(extra || {}) } });
  const hit = await cache.match(key);
  if (hit) return out(hit.status === 200 ? 200 : 404, hit.status === 200 ? await hit.arrayBuffer() : null, hit.headers.get('Content-Type') || 'image/png', 'hit');
  if (Date.now() < RV_COOL) return out(503, null, 'text/plain', 'cool', { 'Retry-After': String(Math.ceil((RV_COOL - Date.now()) / 1000)) });
  const fk = key.url;
  let fl = RV_FLIGHT.get(fk);
  if (!fl) {
    fl = rvFetchUpstream(`https://tilecache.rainviewer.com/v2/radar/${id}/256/${z}/${x}/${y}/${scheme}/${opts}.png`)
      .finally(() => RV_FLIGHT.delete(fk));
    RV_FLIGHT.set(fk, fl);
  }
  const u = await fl;
  if (u.status === 200 || u.status === 404) {
    const body = u.status === 200 ? u.buf.slice(0) : null;
    ctx.waitUntil(cache.put(key, new Response(body, { status: u.status === 200 ? 200 : 404,
      headers: { 'Content-Type': u.type, 'Cache-Control': u.status === 200 ? 'public, max-age=86400' : 'public, max-age=120' } })));
  }
  if (u.status === 200) return out(200, u.buf, u.type, 'miss');
  if (u.status === 404) return out(404, null, 'text/plain', 'miss');
  return out(503, null, 'text/plain', 'err' + u.status, { 'Retry-After': '4' });
}
async function rvMetaRoute(cors, ctx) {
  const key = new Request('https://skylab-cache.invalid/rv/meta');
  const stale = new Request('https://skylab-cache.invalid/rv/meta-stale');
  const cache = caches.default;
  const jh = { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' };
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { ...jh, 'X-RV': 'hit' } });
  let body = null;
  if (Date.now() >= RV_COOL) {
    try {
      const r = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 0 } });
      if (r.ok) body = await r.text();
      else if (r.status === 429) RV_COOL = Date.now() + 5000;
    } catch (e) {}
  }
  if (body) {
    ctx.waitUntil(Promise.all([
      cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })),
      cache.put(stale, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } }))
    ]));
    return new Response(body, { headers: { ...jh, 'X-RV': 'miss' } });
  }
  const old = await cache.match(stale);
  if (old) return new Response(old.body, { headers: { ...jh, 'X-RV': 'stale' } });
  return new Response(JSON.stringify({ error: 'upstream' }), { status: 503, headers: { ...jh, 'Cache-Control': 'no-store', 'Retry-After': '5' } });
}

/* ═══════════ SKYSCORE — motor de pontuação (colar IGUAL no app.js e no worker.js) ═══════════ */
const SKY_ACTS=['run','bike','hike','allergy','photo','surf','stars'];
const SKY_NAME={run:['Running','Corrida'],bike:['Cycling','Ciclismo'],hike:['Hiking','Caminhada'],allergy:['Allergies','Alergias'],photo:['Photography','Fotografia'],surf:['Surf','Surf'],stars:['Stargazing','Astronomia']};
const SKY_WHY={cold:['Too cold','Frio demais'],hot:['Too hot','Calor a mais'],humid:['Muggy air','Ar abafado'],rain:['Rain risk','Risco de chuva'],storm:['Thunderstorms','Trovoadas'],wind:['Strong wind','Vento forte'],air:['Poor air quality','Ar poluído'],pollen:['Pollen','Pólen'],dispersal:['Dry wind spreads pollen','Vento seco espalha pólen'],mold:['Damp air (mould)','Ar húmido (bolores)'],dark:['Outside the best light','Fora da melhor luz'],cloud:['Cloud cover','Nebulosidade'],haze:['Hazy air','Ar enevoado'],small:['Waves too small','Ondas pequenas'],big:['Waves too big','Ondas grandes'],short:['Short-period swell','Período curto'],alert:['Weather alert','Aviso meteorológico'],moon:['Moonlight','Luar'],daylight:['Daylight','Luz do dia'],fog:['Fog','Nevoeiro'],snow:['Snow or ice','Neve ou gelo'],twilight:['Still twilight','Ainda crepúsculo']};
const SKY_POS={temp:['Ideal temperature','Temperatura ideal'],dry:['Dry','Sem chuva'],calm:['Light wind','Vento fraco'],air:['Clean air','Ar limpo'],pol:['Low pollen','Pólen baixo'],waves:['Good waves','Boas ondas'],sky:['Good light','Boa luz'],dark:['Dark sky','Céu escuro']};
const SKY_SAY={
 run:[[90,'A day for personal bests.','Dia para bater recordes.'],[75,'Great running weather.','Ótimo tempo para correr.'],[55,'Fine for a run, with a catch.','Dá para correr, com um senão.'],[35,'Not ideal for running.','Não é o ideal para correr.'],[0,'Skip the run today.','Hoje é melhor não correr.']],
 bike:[[90,'Perfect ride.','Passeio perfeito.'],[75,'Great day to ride.','Ótimo dia para pedalar.'],[55,'Rideable.','Dá para pedalar.'],[35,'Tough ride.','Pedalada difícil.'],[0,'Leave the bike home.','Deixa a bicicleta em casa.']],
 hike:[[90,'Trail day of the year.','Dia de trilho por excelência.'],[75,'Great hiking weather.','Ótimo tempo para caminhar.'],[55,'Fine for an easy hike.','Dá para uma caminhada leve.'],[35,'Not great on the trail.','Fraco para o trilho.'],[0,'Stay off the trail.','Fica longe do trilho.']],
 allergy:[[85,'An easy day for allergies.','Dia tranquilo para alergias.'],[65,'Mild: carry your meds.','Moderado: leva a medicação.'],[40,'Tough day for allergies.','Dia difícil para alergias.'],[0,'Rough: limit time outside.','Duro: reduz o tempo no exterior.']],
 photo:[[85,'Golden light with character.','Luz dourada com carácter.'],[65,'Decent light.','Luz razoável.'],[40,'Flat light.','Luz sem graça.'],[0,'Nothing to shoot today.','Hoje não há luz para fotografar.']],
 surf:[[85,'Session of the week.','A sessão da semana.'],[65,'Good waves.','Boas ondas.'],[40,'Marginal surf.','Surf marginal.'],[0,'Not worth paddling out.','Não compensa ir à água.']],
 stars:[[85,'Superb dark sky.','Céu escuro e limpo.'],[65,'Good for stargazing.','Bom para observar estrelas.'],[40,'Patchy sky.','Céu irregular.'],[0,'Nothing to see tonight.','Hoje não há nada para ver.']]};
const skyClamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const skyHM=m=>{m=((Math.round(m)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const skyMin=s=>+s.slice(11,13)*60+ +s.slice(14,16);
const SKY_SYN=29.530588;
const skyAge=ms=>(((ms-Date.UTC(2000,0,6,18,14))/864e5)%SKY_SYN+SKY_SYN)%SKY_SYN;                  // idade da Lua (dias)
const skyIllum=age=>Math.round((1-Math.cos(2*Math.PI*age/SKY_SYN))/2*100);
function skyMoon(ds){return skyIllum(skyAge(Date.parse(ds.slice(0,10)+'T12:00:00Z')))}
/* 1 = Lua acima do horizonte, 0 = abaixo. Trânsito ≈ 12 h + idade×24/29,53 (hora solar); está visível ≈ ±6 h à volta */
function skyMoonUp(ms,solarHr){const tr=(12+24*skyAge(ms)/SKY_SYN)%24,d=Math.abs(((solarHr-tr+36)%24)-12);return skyClamp((6.8-d)/1.6,0,1)}
function skySay(a,s,pt){const L=SKY_SAY[a];for(const r of L)if(s>=r[0])return pt?r[2]:r[1];return''}
/* sensação térmica (ºC): vento-frio (Environment Canada) até 10 º · índice de calor (NWS/Rothfusz) a partir dos 26 º */
function skyFeels(t,rh,w){
 if(t<=10&&w>4.8){const v=Math.pow(w,.16);return Math.min(t,13.12+.6215*t-11.37*v+.3965*t*v)}
 if(t>=26&&rh!=null&&rh>=40){const T=t*9/5+32,R=rh,hi=-42.379+2.04901523*T+10.14333127*R-.22475541*T*R-.00683783*T*T-.05481717*R*R+.00122874*T*T*R+.00085282*T*R*R-.00000199*T*T*R*R;return Math.max(t,(hi-32)*5/9)}
 return t;
}
/* gravidade da precipitação (0..1,3): pelos mm/h quando existem, senão pelo código WMO */
const SKY_RAINSEV={51:.5,53:.6,55:.75,56:1,57:1.15,61:.6,63:.85,65:1.1,66:1.1,67:1.3,80:.6,81:.85,82:1.2};
const SKY_SNOWSEV={71:.5,73:.75,75:1.05,77:.5,85:.6,86:1.05};
function skyRainSev(c,mm){const cs=SKY_RAINSEV[c]||0,ms=mm!=null&&mm>=.2?(mm<1?.4:mm<2.5?.65:mm<7.6?.95:1.2):0;return Math.max(cs,ms)||.5}   // vale o mais grave dos dois sinais: nunca subestima
/* f: {t,pop,code,day,wind,gust,rh,dp,hr,aqi,a0,pol,allergy,moon,mu,tw,gold,wh,wp,alert} + opcionais {cc,prec,at}
   Devolve {s,p}: s = 0..100, p = pontos retirados por fator (a soma de p é 100−s). */
function skyHour(a,f){
 const p={},add=(k,v)=>{if(v>0.01)p[k]=(p[k]||0)+v},caps=[];
 const t=f.t,pop=skyClamp(f.pop||0,0,100),w=f.wind||0,g=Math.max(f.gust||0,w),c=f.code,rh=f.rh||0,cc=f.cc,hasCC=cc!=null&&isFinite(cc);
 const storm=c>=95,snow=(c>=71&&c<=77)||c===85||c===86,wet=(c>=51&&c<=67)||(c>=80&&c<=86),fog=c===45||c===48,precip=c>=51&&c<=86;
 if(a==='run'||a==='bike'||a==='hike'){
  const ft=f.at!=null?f.at:skyFeels(t,f.rh,w),mult={run:.9,bike:1.15,hike:1}[a];
  const B={run:[5,17,2.5,2.5],bike:[12,25,3,2.2],hike:[8,23,2.2,2.2]}[a];     // [frio, calor, k frio, k calor] — penalização cresce mais depressa nos extremos
  let hot=false;
  if(ft<B[0]){const d=B[0]-ft;add('cold',d*B[2]+d*d*.12)}else if(ft>B[1]){const d=ft-B[1];hot=true;add('hot',d*B[3]+d*d*.14)}
  if(f.dp!=null&&f.dp>16)add('humid',(f.dp-16)*(hot?1.2:2.4));                 // com calor o índice de calor já conta a humidade
  if(!f.day)add('dark',a==='hike'?70:30);
  const pe=Math.pow(pop/100,1.4),mm=f.prec!=null&&f.prec>=.2?f.prec:null;      // probabilidade "efetiva": 30 % pesa pouco, 80 % pesa muito
  if(snow)add('snow',Math.max(pe,.75)*(SKY_SNOWSEV[c]||.6)*70*mult);
  else if(wet||mm!=null)add('rain',Math.max(pe,.75)*skyRainSev(c,mm)*70*mult);
  else add('rain',pe*30*mult);
  if(storm)add('storm',60);
  if(fog)add('fog',a==='bike'?28:a==='hike'?12:8);
  const W={run:[20,.8,35,.5],bike:[15,1.3,30,.6],hike:[25,.7,40,.6]}[a];        // [vento médio, k, rajada, k]
  add('wind',Math.max(0,w-W[0])*W[1]+Math.max(0,g-W[2])*W[3]);
  if(f.aqi!=null)add('air',Math.max(0,f.aqi-30)*(a==='hike'?.4:.7));
  if(f.allergy&&f.pol!=null&&isFinite(f.pol))add('pollen',[0,6,16,30][skyClamp(Math.round(f.pol),0,3)]);
  // limites de segurança: nenhuma soma de "bónus" pode compensar uma condição perigosa
  if(g>=90)caps.push([5,'wind']);else if(g>=70)caps.push([a==='bike'?8:15,'wind']);else if(g>=55)caps.push([a==='bike'?25:40,'wind']);
  if(ft>=38)caps.push([15,'hot']);else if(ft>=35)caps.push([35,'hot']);
  if(ft<=-15)caps.push([15,'cold']);else if(ft<=-8)caps.push([40,'cold']);
  if(f.aqi!=null){if(f.aqi>=100)caps.push([25,'air']);else if(f.aqi>=80)caps.push([45,'air'])}
 }else if(a==='allergy'){
  if(f.pol==null&&!(f.aqi!=null&&f.a0))return null;                            // só o ar de hoje não chega para pontuar os dias seguintes
  if(f.pol!=null){
   const L=skyClamp(Math.round(f.pol),0,3);let pp=[0,22,50,78][L];
   if(L>0){
    if(f.hr>=11&&f.hr<=17)pp+=8;                                               // o pólen costuma ter o pico a meio do dia
    if(pop>=60||wet)pp*=.6;                                                    // a chuva "lava" o ar
    else if(g>=25&&rh<60)add('dispersal',12);                                  // vento seco espalha-o
   }
   add('pollen',pp);
  }
  if(f.aqi!=null)add('air',Math.max(0,f.aqi-25)*.8);
  if(rh>=85)add('mold',6);
 }else if(a==='photo'){
  if(!f.gold)add('dark',70);
  if(storm)add('storm',50);
  if(snow)add('snow',35);
  if(wet||pop>=60)add('rain',45);
  if(hasCC){add('cloud',cc<10?14:cc<25?6:cc<=70?0:cc<=85?(cc-70)*1.2:18+(cc-85)*1.5);if(fog)add('haze',25)}   // nuvens dispersas dão cor; céu limpo é "sem graça"; encoberto é plano
  else add('cloud',c===2?0:c===1?4:c===0?14:c===3?38:fog?30:0);
  add('haze',Math.max(0,rh-85)*.8);
  add('wind',Math.max(0,g-35)*.6);
 }else if(a==='surf'){
  if(f.wh==null)return null;
  const h=f.wh,pr=f.wp||0;
  if(h<1.2)add('small',h<.4?70:h<.8?48:25);else if(h>2.5)add('big',h<=3.5?18:h<=4.5?40:65);
  if(pr&&pr<9)add('short',(9-pr)*4);                                           // mar de vento (<9 s) tem pouca força
  add('wind',Math.max(0,w-18)*1.6);
  add('rain',pop*.15);
  if(storm)add('storm',40);
  if(!f.day)add('dark',40);
  if(g>=70)caps.push([15,'wind']);
 }else if(a==='stars'){
  if(f.day)add('daylight',80);
  if(f.tw>0)add('twilight',f.tw*40);                                           // crepúsculo: até ~90 min depois do pôr do sol / antes do nascer
  let cl=hasCC?(cc<=10?cc*.5:5+(cc-10)*.72):c===0?0:c===1?6:c===2?25:c===3?60:0;
  if(fog)cl=Math.max(cl,55);if(precip||storm)cl=Math.max(cl,70);
  add('cloud',cl);
  add('moon',(f.moon||0)*.28*(f.mu!=null?.08+.92*f.mu:1));                    // só atrapalha se a Lua estiver acima do horizonte
  add('humid',Math.max(0,rh-75)*.5);
  add('wind',Math.max(0,g-30)*.4);
 }
 if(storm&&a!=='allergy')caps.push([15,'storm']);
 if(f.alert&&a!=='allergy')caps.push([f.alert>=3?8:f.alert===2?25:55,'alert']);   // vermelho / laranja / amarelo
 let sum=0;for(const k in p)sum+=p[k];
 let s=skyClamp(Math.round(100-sum),0,100),lim=100,lk='';
 for(const x of caps)if(x[0]<lim){lim=x[0];lk=x[1]}
 if(s>lim){p[lk]=(p[lk]||0)+(s-lim);s=lim}                                     // o corte fica atribuído ao fator que o causou
 return{s,p};
}
/* H: {time,t,pop,code,day,wind,gust,rh,dp [,cc,prec,at]}; ctx: {today,nowIdx,sr[],ss[],pol[],aqi,[aqiDay[]],allergy,sea,warns,off}; d = 0..6
   O dia pontua-se pelas horas ÚTEIS (luz do dia nas atividades ao ar livre; noite escura nas estrelas) e mistura a melhor janela com a média. */
const SKY_WIN={run:2,bike:2,hike:3,surf:2,allergy:2,photo:1,stars:3};
const SKY_BLEND={run:.6,bike:.6,hike:.6,surf:.6,photo:.8,stars:.7,allergy:.3};      // peso da melhor janela (o resto é a média do dia)
const SKY_CONF=[.96,.92,.86,.78,.70,.62,.55];                                       // confiança da previsão por dias de antecedência
function skyDay(a,H,d,ctx){
 const dates=[];for(const x of H.time){const k=x.slice(0,10);if(dates[dates.length-1]!==k)dates.push(k)}
 const t0=Math.max(0,dates.indexOf(ctx.today)),di=t0+d,date=dates[di];if(!date)return null;
 const pick=(arr,j)=>arr&&arr[j]!=null&&isFinite(arr[j])?arr[j]:null;
 const sunAt=k=>[ctx.sr&&ctx.sr[k]?skyMin(ctx.sr[k]):null,ctx.ss&&ctx.ss[k]?skyMin(ctx.ss[k]):null];
 const [sr,ss]=sunAt(d),now=ctx.nowIdx||0,idx=[];
 if(a==='stars'){                                  // a noite de d vai do pôr do sol de d ao nascer do sol de d+1
  const cur=d===0&&H.time[now]&&H.time[now].slice(0,10)===date&&+H.time[now].slice(11,13)<12&&!H.day[now];
  const lo=cur?H.time[now]:date+'T12:00',hi=cur?date+'T12:00':(dates[di+1]?dates[di+1]+'T12:00':'9999');
  for(let j=0;j<H.time.length;j++)if(H.time[j]>=lo&&H.time[j]<hi&&!H.day[j]&&(d>0||j>=now))idx.push(j);
 }else for(let j=0;j<H.time.length;j++)if(H.time[j].slice(0,10)===date&&(d>0||j>=now))idx.push(j);
 const moon0=skyMoon(date),pol=ctx.pol&&ctx.pol[d]!=null?ctx.pol[d]:null;
 /* qualidade do ar: previsão por dia se existir; senão o valor de hoje, que só se mantém (a 60 %) amanhã e depois deixa de valer */
 const aq=ctx.aqiDay&&ctx.aqiDay[d]!=null?ctx.aqiDay[d]:d===0?ctx.aqi:d===1&&ctx.aqi!=null?ctx.aqi*.6:null;
 const over=a!=='stars'&&a!=='allergy'&&d===0&&!idx.some(j=>H.day[j]);
 const rows=[];
 for(const j of idx){
  const tm=H.time[j],hr=+tm.slice(11,13),day=!!H.day[j];
  if(H.t[j]==null)continue;
  if((a==='run'||a==='bike'||a==='hike'||a==='surf')&&(hr<6||hr>=22))continue;
  const gold=ss!=null&&sr!=null&&(hr===Math.floor((ss-25)/60)||hr===Math.floor((sr+20)/60));
  let wh=null,wp=null,moon=moon0,mu=null,tw=0;
  if(a==='surf'&&ctx.sea){const k=ctx.sea.idx[tm];if(k!=null){wh=ctx.sea.wh[k];wp=ctx.sea.wp[k]}}
  if(a==='stars'){
   const k=dates.indexOf(tm.slice(0,10))-t0,[rs,rss]=sunAt(k),mid=hr*60+30,ms=Date.parse(tm+':00Z'),noon=rs!=null&&rss!=null?(rs+rss)/2:720;
   moon=skyIllum(skyAge(ms));mu=skyMoonUp(ms,(mid-noon)/60+12);
   const m=hr>=12?(rss!=null?mid-rss:null):(rs!=null?rs-mid:null);
   tw=m==null||m>=90?0:1-skyClamp(m,0,90)/90;
  }
  const alert=skyAlertAt(ctx,d,tm);
  const r=skyHour(a,{t:H.t[j],pop:H.pop[j],code:H.code[j],day,wind:H.wind[j],gust:H.gust[j],rh:H.rh[j],dp:H.dp[j],hr,aqi:aq,a0:d===0,pol,allergy:ctx.allergy,moon,mu,tw,gold,wh,wp,alert,cc:pick(H.cc,j),prec:pick(H.prec,j),at:pick(H.at,j)});
  if(r&&!(a==='photo'&&!gold)&&!(a==='allergy'&&!day))rows.push({j,hr,day,r});
 }
 if(!rows.length)return{a,d,date,s:null,over};
 const dayOnly=a==='run'||a==='bike'||a==='hike'||a==='surf';
 let use=dayOnly?rows.filter(x=>x.day):rows;if(!use.length)use=rows;               // a noite não entra na nota do dia (só no gráfico hora a hora)
 const W=SKY_WIN[a];let best=null;
 for(let i=0;i<use.length;i++){                                                    // janelas de horas CONSECUTIVAS
  const win=[use[i]];for(let k=i+1;k<use.length&&win.length<W&&use[k].j===win[win.length-1].j+1;k++)win.push(use[k]);
  if(win.length<Math.min(W,use.length))continue;
  const avg=win.reduce((x,y)=>x+y.r.s,0)/win.length;
  if(!best||avg>best.avg)best={avg,win};
 }
 if(!best)for(const x of use)if(!best||x.r.s>best.avg)best={avg:x.r.s,win:[x]};
 const BL=SKY_BLEND[a],mean=use.reduce((x,y)=>x+y.r.s,0)/use.length;
 const s=Math.round(BL*best.avg+(1-BL)*mean);
 const avgP=rs=>{const o={};for(const x of rs)for(const k in x.r.p)o[k]=(o[k]||0)+x.r.p[k]/rs.length;return o};
 const pm=avgP(use),pw=avgP(best.win),p={};                                         // razões pesadas como a nota: somam ≈ 100−s
 for(const k of new Set([...Object.keys(pm),...Object.keys(pw)]))p[k]=BL*(pw[k]||0)+(1-BL)*(pm[k]||0);
 const why=Object.entries(p).filter(e=>e[1]>=5).sort((x,y)=>y[1]-x[1]).slice(0,3).map(e=>e[0]);
 const pos=[];
 if(a==='run'||a==='bike'||a==='hike'){
  if(!p.cold&&!p.hot)pos.push('temp');if((p.rain||0)<8)pos.push('dry');if((p.wind||0)<3)pos.push('calm');if(aq!=null&&(p.air||0)<2)pos.push('air');
 }else if(a==='allergy'){if(pol===0)pos.push('pol');if(aq!=null&&(p.air||0)<2)pos.push('air');if((p.rain||0)<8&&pol==null)pos.push('dry')}
 else if(a==='photo'){if(!p.cloud&&!p.rain&&!p.storm)pos.push('sky')}
 else if(a==='surf'){if(!p.small&&!p.big&&!p.short)pos.push('waves');if(!p.wind)pos.push('calm')}
 else if(a==='stars'){if(!p.cloud&&!p.daylight&&!p.moon)pos.push('dark')}
 const h0=best.win[0],h1=best.win[best.win.length-1];
 let win;
 if(a==='photo'&&ss!=null&&sr!=null)win=h0.hr===Math.floor((sr+20)/60)?[skyHM(sr),skyHM(sr+45)]:[skyHM(ss-45),skyHM(ss)];   // nascer OU pôr do sol, conforme o melhor
 else win=[String(h0.hr).padStart(2,'0')+':00',String((h1.hr+1)%24).padStart(2,'0')+':00'];
 const pts={};for(const k of why)pts[k]=Math.round(p[k]);
 /* confiança: cai com os dias de antecedência e quando a chuva está "50/50" na melhor janela */
 const unc=best.win.reduce((x,y)=>{const q=skyClamp((H.pop[y.j]||0)/100,0,1);return x+4*q*(1-q)},0)/best.win.length;
 const conf=+(SKY_CONF[Math.min(d,6)]*(1-.12*unc)).toFixed(2),sp=Math.round((1-conf)*30);
 return{a,d,date,s,win,t:H.t[h0.j],pop:H.pop[h0.j],why:why.filter(k=>!(s>=90)),pts,pos:pos.slice(0,2),over,pol,hrs:rows.map(x=>[x.hr,x.r.s]),
  best:Math.round(best.avg),cov:use.length,conf,rng:[Math.max(0,s-sp),Math.min(100,s+sp)]};
}

function skyWarnsFor(raw,areas,lat,lon){
 const A=(areas&&areas.data)||(Array.isArray(areas)?areas:[]);let best=null,bd=1e9;
 for(const a of A){const la=+a.latitude,lo=+a.longitude;if(!isFinite(la)||!isFinite(lo)||!a.idAreaAviso)continue;
  const d=(la-lat)**2+((lo-lon)*Math.cos(lat*Math.PI/180))**2;if(d<bd){bd=d;best=a.idAreaAviso}}
 if(!best||bd>2)return[];
 const LV={yellow:1,orange:2,red:3};
 return(Array.isArray(raw)?raw:[]).filter(w=>w.idAreaAviso===best&&LV[String(w.awarenessLevelID).toLowerCase()])
  .map(w=>({lvl:LV[String(w.awarenessLevelID).toLowerCase()],st:Date.parse(w.startTime),en:Date.parse(w.endTime)}))
  .filter(w=>isFinite(w.st)&&isFinite(w.en));
}
/* 'AAAA-MM-DDTHH:MM' está na hora do local; com utc_offset_seconds converte-se para UTC */
function skyTs(time,off){return off!=null&&isFinite(off)?Date.parse(time.slice(0,16)+':00Z')-off*1000:Date.parse(time)}
function skyAlertAt(ctx,d,time){
 const W=ctx.warns;
 if(W){const t=skyTs(time,ctx.off),e=t+3600e3;let m=0;for(const w of W)if(w.st<e&&w.en>t&&w.lvl>m)m=w.lvl;return m}
 return ctx.alerts&&ctx.alerts[d]!=null?ctx.alerts[d]:0;
}

/* ======================================================================== */
/*  DIÁRIO CLIMÁTICO — resumo diário do tempo da cidade do utilizador (D1)   */
/*  Tabelas: journal_cfg, journal_days (ver MIGRAÇÃO SQL). Tudo exige sessão.*/
/*  Fontes: Open-Meteo Forecast (past_days) para o diário; Open-Meteo        */
/*  Historical (ERA5) só para comparar com anos anteriores; Atmospore p/ pólen*/
/* ======================================================================== */
const J_DAILY = 'temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,weather_code,sunshine_duration,uv_index_max,wind_gusts_10m_max';
const J_UA = { 'User-Agent': 'SkyLab/1.0 (+https://loripori.github.io/SkyLab)', 'Accept': 'application/json' };
const ARCH_MEM = new Map();
const rnd1 = v => v == null || !isFinite(v) ? null : Math.round(v * 10) / 10;

async function journalDaily(env, lat, lon, past) {
  const base = env.OM_KEY ? 'https://customer-api.open-meteo.com/v1/forecast' : 'https://api.open-meteo.com/v1/forecast';
  const u = `${base}?latitude=${lat}&longitude=${lon}&daily=${J_DAILY}&past_days=${past}&forecast_days=1&timezone=auto` + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  const r = await fetch(u, { headers: J_UA, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('open-meteo ' + r.status);
  const j = await r.json();
  if (!j || !j.daily || !Array.isArray(j.daily.time)) throw new Error('open-meteo shape');
  return j;
}
// linhas dos dias COMPLETOS (o último elemento é "hoje" e fica de fora). Não mexe na coluna do pólen.
function journalStmts(env, uid, j) {
  const d = j.daily, out = [];
  for (let i = 0; i < d.time.length - 1; i++) {
    if (d.temperature_2m_max[i] == null) continue;
    out.push(env.DB.prepare(
      `INSERT INTO journal_days(user_id,day,tmax,tmin,tmean,precip,code,sun,uv,gust) VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id,day) DO UPDATE SET tmax=excluded.tmax,tmin=excluded.tmin,tmean=excluded.tmean,precip=excluded.precip,code=excluded.code,sun=excluded.sun,uv=excluded.uv,gust=excluded.gust`
    ).bind(uid, d.time[i], rnd1(d.temperature_2m_max[i]), rnd1(d.temperature_2m_min[i]), rnd1(d.temperature_2m_mean[i]), rnd1(d.precipitation_sum[i]),
           d.weather_code[i] == null ? null : d.weather_code[i], d.sunshine_duration[i] == null ? null : rnd1(d.sunshine_duration[i] / 3600),
           rnd1(d.uv_index_max[i]), rnd1(d.wind_gusts_10m_max[i])));
  }
  return out;
}
async function journalState(env, uid) {
  const cfg = await env.DB.prepare('SELECT name,lat,lon,pol,created FROM journal_cfg WHERE user_id = ?').bind(uid).first();
  const rows = await env.DB.prepare('SELECT day,tmax,tmin,precip,code,sun,pollen FROM journal_days WHERE user_id = ? AND tmax IS NOT NULL ORDER BY day DESC LIMIT 400').bind(uid).all();
  return {
    success: true,
    cfg: cfg ? { name: cfg.name, lat: cfg.lat, lon: cfg.lon, pol: !!cfg.pol, since: cfg.created } : null,
    days: (rows.results || []).map(r => [r.day, r.tmax, r.tmin, r.precip, r.code, r.sun, r.pollen])
  };
}

async function routeJournal(sec, request) {
  const { env, cors } = sec, m = request.method;
  const rl = await rateLimit(sec, 'journal', 60, 600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const uid = a.user.user_id;

  if (m === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM journal_days WHERE user_id = ?').bind(uid), env.DB.prepare('DELETE FROM journal_cfg WHERE user_id = ?').bind(uid)]);
    return jsonResponse({ success: true }, 200, cors);
  }
  if (m === 'PUT') {
    const r2 = await rateLimit(sec, 'journal-setup', 6, 3600e3, { who: uid, strike: false }); if (r2) return r2;
    const bb = await bodyOr(sec, request); if (bb.res) return bb.res;
    const b = bb.body, lat = +b.lat, lon = +b.lon, name = String(b.name || '').trim().slice(0, 80);
    if (!name || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return jsonResponse({ error: 'Local inválido.' }, 400, cors);
    let j;
    try { j = await journalDaily(env, lat.toFixed(3), lon.toFixed(3), 62); }
    catch (e) { console.warn('[journal]', e.message); return jsonResponse({ error: 'Não foi possível obter o histórico agora. Tenta dentro de instantes.' }, 502, cors); }
    const old = await env.DB.prepare('SELECT lat,lon FROM journal_cfg WHERE user_id = ?').bind(uid).first();
    const st = [];
    if (old && (Math.abs(old.lat - lat) > .06 || Math.abs(old.lon - lon) > .06)) st.push(env.DB.prepare('DELETE FROM journal_days WHERE user_id = ?').bind(uid));   // mudou de cidade: recomeça
    const today = j.daily.time[j.daily.time.length - 1];
    st.push(env.DB.prepare(
      `INSERT INTO journal_cfg(user_id,name,lat,lon,pol,utc,created,last_w,last_p) VALUES(?,?,?,?,?,?,?,?,NULL)
       ON CONFLICT(user_id) DO UPDATE SET name=excluded.name,lat=excluded.lat,lon=excluded.lon,pol=excluded.pol,utc=excluded.utc,last_w=excluded.last_w`
    ).bind(uid, name, +lat.toFixed(3), +lon.toFixed(3), b.pol ? 1 : 0, j.utc_offset_seconds || 0, Date.now(), today));
    st.push(...journalStmts(env, uid, j));
    await env.DB.batch(st);
  }
  return jsonResponse(await journalState(env, uid), 200, cors);
}

/* ERA5 (Open-Meteo Historical): série diária 2021→hoje-4 d, em cache. Só serve para comparar com anos anteriores. */
async function archiveSeries(env, lat, lon) {
  const k = lat.toFixed(1) + '|' + lon.toFixed(1), hit = ARCH_MEM.get(k), now = Date.now();
  if (hit && now - hit.at < 12 * 3600e3) return hit.s;
  const end = new Date(now - 4 * 864e5).toISOString().slice(0, 10);
  const base = env.OM_KEY ? 'https://customer-archive-api.open-meteo.com/v1/archive' : 'https://archive-api.open-meteo.com/v1/archive';
  const u = `${base}?latitude=${lat.toFixed(1)}&longitude=${lon.toFixed(1)}&start_date=2021-01-01&end_date=${end}&daily=temperature_2m_mean,precipitation_sum,sunshine_duration&timezone=auto` + (env.OM_KEY ? `&apikey=${env.OM_KEY}` : '');
  const r = await fetch(u, { cf: { cacheTtl: 86400, cacheEverything: true }, headers: J_UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('archive ' + r.status);
  const j = await r.json(), d = j && j.daily;
  if (!d || !Array.isArray(d.time)) throw new Error('archive shape');
  const s = { time: d.time, t: d.temperature_2m_mean, pr: d.precipitation_sum, sn: d.sunshine_duration };
  ARCH_MEM.set(k, { at: now, s });
  if (ARCH_MEM.size > 30) ARCH_MEM.delete(ARCH_MEM.keys().next().value);
  return s;
}

async function routeJournalReport(sec, request, url) {
  const { env, cors } = sec;
  const rl = await rateLimit(sec, 'journal-rep', 60, 600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const uid = a.user.user_id, p = url.searchParams.get('p') || '';
  if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(p)) return jsonResponse({ error: 'Período inválido.' }, 400, cors);
  const cfg = await env.DB.prepare('SELECT * FROM journal_cfg WHERE user_id = ?').bind(uid).first();
  if (!cfg) return jsonResponse({ error: 'Diário não iniciado.' }, 404, cors);
  const rows = ((await env.DB.prepare('SELECT * FROM journal_days WHERE user_id = ? AND day LIKE ?').bind(uid, p + '%').all()).results) || [];
  const W = rows.filter(r => r.tmax != null), n = W.length, P = rows.filter(r => r.pollen != null);
  const avg = (arr, f) => { const v = arr.map(f).filter(x => x != null && isFinite(x)); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const out = {
    success: true, p, n,
    tmean: n ? rnd1(avg(W, r => r.tmean)) : null,
    rain_days: W.filter(r => r.precip >= 1).length,
    precip: rnd1(W.reduce((x, r) => x + (r.precip || 0), 0)) || 0,
    sun_avg: n ? rnd1(avg(W, r => r.sun)) || 0 : 0,
    hot: n ? (({ day, tmax }) => ({ day, tmax }))(W.reduce((b, r) => r.tmax > b.tmax ? r : b, W[0])) : null,
    cold: n ? (({ day, tmin }) => ({ day, tmin }))(W.reduce((b, r) => r.tmin < b.tmin ? r : b, W[0])) : null,
    pol_n: P.length, pol_high: P.filter(r => r.pollen >= 2).length, pol_ext: P.filter(r => r.pollen >= 3).length,
    cmp: {}, otd: []
  };
  try {
    const s = await archiveSeries(env, cfg.lat, cfg.lon), yr = p.length === 4, minN = yr ? 250 : 15;
    const byDay = new Map(s.time.map((d, i) => [d, i]));
    // o teu valor também vem do ERA5 (só nos dias registados) para a comparação ser da mesma fonte
    const mine = { t: [], r: [], s: [] };
    for (const r of W) { const i = byDay.get(r.day); if (i != null && s.t[i] != null && s.pr[i] != null && s.sn[i] != null) { mine.t.push(s.t[i]); mine.r.push(s.pr[i] >= 1 ? 1 : 0); mine.s.push(s.sn[i] / 3600); } }
    if (n >= minN && mine.t.length >= n * .75) {
      const mean = a => a.reduce((x, y) => x + y, 0) / a.length, me = { temp: mean(mine.t), rain: mean(mine.r), sun: mean(mine.s) };
      const g = {};                                                   // período → agregados (ano ou mês)
      for (let i = 0; i < s.time.length; i++) {
        if (s.t[i] == null || s.pr[i] == null || s.sn[i] == null) continue;
        const k = s.time[i].slice(0, yr ? 4 : 7), o = g[k] || (g[k] = { n: 0, t: 0, r: 0, s: 0 });
        o.n++; o.t += s.t[i]; o.r += s.pr[i] >= 1 ? 1 : 0; o.s += s.sn[i] / 3600;
      }
      const prev = Object.keys(g).filter(k => (yr ? true : k.slice(5) === p.slice(5)) && +k.slice(0, 4) < +p.slice(0, 4) && g[k].n >= (yr ? 340 : 26));
      if (prev.length >= 2) {
        const low = f => prev.filter(k => g[k][f[0]] / g[k].n < me[f[1]]).length;
        out.cmp = { n: prev.length, temp: { lower: low(['t', 'temp']) }, rain: { lower: low(['r', 'rain']) }, sun: { lower: low(['s', 'sun']) } };
      }
    }
    const loc = new Date(Date.now() + (cfg.utc || 0) * 1e3), md = loc.toISOString().slice(5, 10);
    for (let i = s.time.length - 1; i >= 0 && out.otd.length < 5; i--) {
      if (s.time[i].slice(5) === md && +s.time[i].slice(0, 4) < loc.getUTCFullYear() && s.t[i] != null)
        out.otd.push({ y: +s.time[i].slice(0, 4), tmean: rnd1(s.t[i]), precip: rnd1(s.pr[i]) || 0, sun: s.sn[i] == null ? null : rnd1(s.sn[i] / 3600) });
    }
  } catch (e) { console.warn('[journal-report]', e.message); }
  return jsonResponse(out, 200, cors);
}

/* cron: grava o dia que acabou (04–07 h locais; também repara os 2 dias anteriores) e o nível de pólen do dia (14–17 h locais) */
async function runJournal(env) {
  const { results } = await env.DB.prepare('SELECT * FROM journal_cfg').all();
  if (!results || !results.length) return;
  const now = Date.now(), cache = new Map(); let subreq = 0;
  for (const c of results) {
    const loc = new Date(now + (c.utc || 0) * 1e3), hr = loc.getUTCHours(), today = loc.toISOString().slice(0, 10);
    try {
      if (hr >= 4 && hr <= 7 && c.last_w !== today && subreq < 25) {
        const k = c.lat.toFixed(2) + ',' + c.lon.toFixed(2);
        let j = cache.get(k); if (!j) { subreq++; j = await journalDaily(env, c.lat.toFixed(3), c.lon.toFixed(3), 3); cache.set(k, j); }
        await env.DB.batch([...journalStmts(env, c.user_id, j), env.DB.prepare('UPDATE journal_cfg SET last_w=?, utc=? WHERE user_id=?').bind(today, j.utc_offset_seconds || c.utc || 0, c.user_id)]);
      }
      if (c.pol && env.ATMO_KEY && hr >= 14 && hr <= 17 && c.last_p !== today && subreq < 40) {
        subreq++;
        const r = await fetch(`https://pollenapi.com/v1/pollen?lat=${c.lat.toFixed(2)}&lon=${c.lon.toFixed(2)}&dt=${today}&forecast_days=1`,
          { headers: { 'x-api-key': env.ATMO_KEY }, cf: { cacheTtl: 1800, cacheEverything: true }, signal: AbortSignal.timeout(6000) });
        if (r.ok) {
          const jj = await r.json(), lv = ({ low: 0, moderate: 1, high: 2, 'very high': 3 })[String(jj.data && jj.data[0] && jj.data[0].overall_risk || '').toLowerCase().replace('_', ' ')];
          if (lv != null) await env.DB.batch([
            env.DB.prepare('INSERT INTO journal_days(user_id,day,pollen) VALUES(?,?,?) ON CONFLICT(user_id,day) DO UPDATE SET pollen=excluded.pollen').bind(c.user_id, today, lv),
            env.DB.prepare('UPDATE journal_cfg SET last_p=? WHERE user_id=?').bind(today, c.user_id)]);
        }
      }
    } catch (e) { console.warn('[journal-cron]', e.message); }
  }
}

/* ======================================================================== */
/*  PUSH DA MANHÃ (SkyScore) + RESUMOS SEMANAL / MENSAL DO DIÁRIO            */
/* ======================================================================== */
const SKY_PREFS = new Map(), SKY_EX = new Map();
const SKY_SITE = env => env.SITE_URL || 'https://loripori.github.io/SkyLab/';

async function skyExtras(env, s, acts, today) {
  const key = s.lat.toFixed(2) + ',' + s.lon.toFixed(2) + ',' + today, now = Date.now();
  let e = SKY_EX.get(key);
  if (!e || now - e.at > 3 * 3600e3) { e = { at: now }; SKY_EX.set(key, e); if (SKY_EX.size > 300) SKY_EX.delete(SKY_EX.keys().next().value); }
  if (e.aqi === undefined) {
    try {
      const r = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${s.lat}&longitude=${s.lon}&current=european_aqi`, { signal: AbortSignal.timeout(4000) });
      const j = await r.json(); e.aqi = j.current && j.current.european_aqi != null ? Math.round(j.current.european_aqi) : null;
    } catch (x) { e.aqi = null; }
  }
  if (acts.includes('allergy') && e.pol === undefined) {
    e.pol = null;
    if (env.ATMO_KEY) try {
      const r = await fetch(`https://pollenapi.com/v1/pollen?lat=${s.lat.toFixed(2)}&lon=${s.lon.toFixed(2)}&dt=${today}&forecast_days=2`, { headers: { 'x-api-key': env.ATMO_KEY }, cf: { cacheTtl: 1800, cacheEverything: true }, signal: AbortSignal.timeout(6000) });
      if (r.ok) { const j = await r.json(); e.pol = (j.data || []).slice(0, 2).map(d => ({ low: 0, moderate: 1, high: 2, 'very high': 3 })[String(d.overall_risk || '').toLowerCase().replace('_', ' ')] ?? null); }
    } catch (x) {}
  }
  if (acts.includes('surf') && e.sea === undefined) {
    e.sea = null;
    try { const m = await marineFetch(env, s.lat, s.lon); if (m.j) { const h = m.j.hourly; e.sea = { idx: Object.fromEntries(h.time.map((t, i) => [t, i])), wh: h.wave_height, wp: h.wave_period }; } } catch (x) {}
  }
    if (e.warns === undefined) {
    try {
      const [rw, ra] = await Promise.all([
        fetch('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json', { cf: { cacheTtl: 600, cacheEverything: true }, signal: AbortSignal.timeout(4000) }),
        fetch('https://api.ipma.pt/open-data/distrits-islands.json', { cf: { cacheTtl: 86400, cacheEverything: true }, signal: AbortSignal.timeout(4000) })
      ]);
      if (rw.ok && ra.ok) e.warns = skyWarnsFor(await rw.json(), await ra.json(), s.lat, s.lon);
    } catch (x) {}
  }
  return e;
}

async function maybeSky(env, s, w) {
  const raw = SKY_PREFS.get(s.user_id); if (!raw) return false;
  let cfg; try { cfg = JSON.parse(raw); } catch (e) { return false; }
  const acts = (cfg.acts || []).filter(a => SKY_ACTS.includes(a));
  const pt = s.lang === 'pt', F = s.unit === 'f', T = x => Math.round(F ? x * 9 / 5 + 32 : x) + '°';
  const loc = new Date(Date.now() + w.utc_offset_seconds * 1e3), hour = loc.getUTCHours(), today = loc.toISOString().slice(0, 10);
  const url = SKY_SITE(env);

  /* 1) SkyScore da manhã */
  if (acts.length && cfg.notif && cfg.notif.on && hour === Math.max(5, Math.min(11, +cfg.notif.hour || 7)) && s.last_score !== today) {
    const h = w.hourly, ex = await skyExtras(env, s, acts, today);
    const H = { time: h.time, t: h.temperature_2m, pop: h.precipitation_probability, code: h.weather_code, day: h.is_day, wind: h.wind_speed_10m, gust: h.wind_gusts_10m, rh: h.relative_humidity_2m, dp: h.dew_point_2m, cc: h.cloud_cover, prec: h.precipitation, at: h.apparent_temperature };
    const ctx = { off: w.utc_offset_seconds, today: w.current.time.slice(0, 10), nowIdx: Math.max(0, h.time.findIndex(t => t >= w.current.time.slice(0, 13) + ':00')), sr: w.daily.sunrise, ss: w.daily.sunset, pol: ex.pol || [], aqi: ex.aqi, allergy: acts.includes('allergy'), sea: ex.sea, warns: ex.warns || [] };
    const res = acts.map(a => skyDay(a, H, 0, ctx)).filter(r => r && r.s != null);
    if (!res.length) return false;
    const main = res.find(r => r.a === cfg.main) || res[0], other = res.filter(r => r !== main && r.s >= 90).sort((x, y) => y.s - x.s)[0];
    const why = main.why[0] ? (pt ? ' Atenção: ' : ' Heads-up: ') + SKY_WHY[main.why[0]][pt ? 1 : 0].toLowerCase() + '.' : '';
    const body = `${skySay(main.a, main.s, pt)} ${pt ? 'Melhor janela' : 'Best window'} ${main.win[0]}–${main.win[1]}` + (main.a !== 'stars' && main.a !== 'photo' ? ` · ${T(main.t)}` : '') + '.' + why
      + (other ? (pt ? ` Também ${other.s}/100 para ${SKY_NAME[other.a][1].toLowerCase()}.` : ` Also ${other.s}/100 for ${SKY_NAME[other.a][0].toLowerCase()}.`) : '');
    const st = await sendPush(env, s, { title: `${s.name} · SkyScore ${main.s}/100 · ${SKY_NAME[main.a][pt ? 1 : 0]}`, body, tag: 'skylab-score', url });
    if (st >= 200 && st < 300) await env.DB.prepare('UPDATE push_subs SET last_score=? WHERE endpoint=?').bind(today, s.endpoint).run();
    return true;
  }

  /* 2) Resumo da semana (domingo, 18 h) e do mês (dia 1, 10 h): só para quem tem diário */
  const wk = loc.getUTCDay() === 0 && hour === 18 && s.last_week !== today, mo = loc.getUTCDate() === 1 && hour === 10 && s.last_month !== today.slice(0, 7);
  if (!wk && !mo) return false;
  const cfgJ = await env.DB.prepare('SELECT 1 AS x FROM journal_cfg WHERE user_id = ?').bind(s.user_id).first();
  if (!cfgJ) return false;
  if (mo) {
    const pm = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth() - 1, 1)), ym = pm.toISOString().slice(0, 7);
    const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM journal_days WHERE user_id=? AND day LIKE ? AND tmax IS NOT NULL').bind(s.user_id, ym + '%').first();
    if (c && c.n >= 10) {
      const mn = pm.toLocaleDateString(pt ? 'pt-PT' : 'en-GB', { month: 'long', timeZone: 'UTC' });
      const st = await sendPush(env, s, { title: pt ? `O teu ${mn} está pronto` : `Your ${mn} report is ready`, body: pt ? 'Vê como foi o mês face aos últimos anos e quantos dias de chuva e sol tiveste.' : 'See how the month compares with previous years, and how many rainy and sunny days you had.', tag: 'skylab-journal', url: url + '#diario' });
      if (st >= 200 && st < 300) await env.DB.prepare('UPDATE push_subs SET last_month=? WHERE endpoint=?').bind(today.slice(0, 7), s.endpoint).run();
      return true;
    }
  } else {
    const from = new Date(Date.parse(today + 'T00:00:00Z') - 7 * 864e5).toISOString().slice(0, 10);
    const rs = ((await env.DB.prepare('SELECT day,tmax,tmin,precip FROM journal_days WHERE user_id=? AND day>=? AND tmax IS NOT NULL').bind(s.user_id, from).all()).results) || [];
    if (rs.length >= 4) {
      const rain = rs.filter(r => r.precip >= 1).length, hot = rs.reduce((b, r) => r.tmax > b.tmax ? r : b, rs[0]);
      const wd = new Date(hot.day + 'T12:00:00Z').toLocaleDateString(pt ? 'pt-PT' : 'en-GB', { weekday: 'long', timeZone: 'UTC' });
      const st = await sendPush(env, s, { title: pt ? 'A tua semana em resumo' : 'Your week in review', body: pt ? `${rain} dia${rain === 1 ? '' : 's'} de chuva · dia mais quente: ${wd} (${T(hot.tmax)}). Abre o teu diário climático.` : `${rain} rainy day${rain === 1 ? '' : 's'} · warmest day: ${wd} (${T(hot.tmax)}). Open your climate journal.`, tag: 'skylab-journal', url: url + '#diario' });
      if (st >= 200 && st < 300) await env.DB.prepare('UPDATE push_subs SET last_week=? WHERE endpoint=?').bind(today, s.endpoint).run();
      return true;
    }
  }
  return false;
}

/* ===== API keys: created only by a signed-in user on the SkyLab site (session + allowed Origin). ===== */
const MAX_KEYS = 3;
const ensureKeysTable = env => env.DB.prepare(
  'CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, hint TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run()
  .then(() => env.DB.prepare('CREATE TABLE IF NOT EXISTS api_usage (key_hash TEXT NOT NULL, day TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (key_hash, day))').run());

async function routeKeys(sec, request, url) {
  const { env, cors } = sec, m = request.method;
  const rl = await rateLimit(sec, 'keys', 60, 600e3, { strike: false }); if (rl) return rl;
  const a = await requireAuth(sec, request); if (a.res) return a.res;
  const uid = a.user.user_id;
  await ensureKeysTable(env);

  if (m === 'GET') {
    const rows = await env.DB.prepare('SELECT id, name, hint, created_at FROM api_keys WHERE user_id = ? ORDER BY created_at').bind(uid).all();
    const use = await env.DB.prepare(
      "SELECT k.id, u.day, u.requests, u.errors FROM api_usage u JOIN api_keys k ON k.key_hash = u.key_hash WHERE k.user_id = ? AND u.day >= date('now', '-29 days')").bind(uid).all();
    const keys = (rows.results || []).map(k => ({ ...k, usage: (use.results || []).filter(u => u.id === k.id) }));
    return jsonResponse({ keys, max: MAX_KEYS }, 200, cors);
  }
  if (m === 'DELETE') {
    const id = url.searchParams.get('id') || '';
    await env.DB.batch([
      env.DB.prepare('DELETE FROM api_usage WHERE key_hash IN (SELECT key_hash FROM api_keys WHERE id = ? AND user_id = ?)').bind(id, uid),
      env.DB.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').bind(id, uid)
    ]);
    return jsonResponse({ success: true }, 200, cors);
  }
  const b = await bodyOr(sec, request, 1024); if (b.res) return b.res;
  const name = String(b.body.name || '').trim().slice(0, 40);
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = 'sky_' + [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
  // the count and the insert are one statement, so parallel requests cannot exceed the cap
  const r = await env.DB.prepare(
    'INSERT INTO api_keys (id, user_id, name, hint, key_hash) SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id = ?) < ?')
    .bind(crypto.randomUUID(), uid, name || 'Unnamed key', key.slice(-4), await sha256Hex(key), uid, MAX_KEYS).run();
  if (!r.meta.changes) return jsonResponse({ error: `You can have at most ${MAX_KEYS} keys. Revoke one first.` }, 409, cors);
  return jsonResponse({ key }, 201, cors);
}

/* ======================================================================== */
/*  TRADUÇÃO DA DOCUMENTAÇÃO DA API (Workers AI + cache no edge)             */
/* ======================================================================== */
const TRANSLATE_MODEL = '@cf/openai/gpt-oss-20b';
const TRANSLATE_MODEL_TAG = 'gpt-oss-20b-v1';
const TRANSLATE_LANGS = {
  pt: 'European Portuguese', ru: 'Russian', es: 'Spanish', fr: 'French', de: 'German',
  it: 'Italian', nl: 'Dutch', pl: 'Polish', tr: 'Turkish', ja: 'Japanese', zh: 'Simplified Chinese'
};
const TRANSLATE_MAX_ITEMS = 200;
const TRANSLATE_MAX_CHARS = 1200;
const TRANSLATE_MAX_TOTAL = 60000;
const TRANSLATE_BATCH_ITEMS = 16;
const TRANSLATE_BATCH_CHARS = 6000;
const TRANSLATE_CACHE_TTL = 2592000;   // 30 dias por string traduzida
const TRANSLATE_PH = /\{\{\d+\}\}/g;
const placeholderSeq = s => (String(s).match(TRANSLATE_PH) || []).join(' ');

async function translateWithAI(env, langName, entries) {
  const sys = `You are a professional technical translator for the SkyLab weather API documentation. Translate every English string into ${langName}.
Return ONLY a JSON object mapping each input id (as a string) to its ${langName} translation. No markdown, no explanations.
Rules:
- Placeholders like {{0}}, {{1}}, {{2}} mark inline code or links. Keep every placeholder exactly as written: same number, same order, no spaces inside, never translate or drop it.
- Keep product and technical names unchanged: SkyLab, SkyCAST, GFS, GEFS, Open-Meteo, NOAA, NCEP, GHCNh, GitHub, HTTP, JSON, OpenAPI, Cache-Control, X-API-Key, GET, OPTIONS, CORS, curl.
- Keep code, URLs, field names, numbers, units and symbols (←, →, ·, °C, hPa, mm, g/kg) unchanged.
- Use natural, idiomatic, concise technical ${langName}.`;
  const user = JSON.stringify(Object.fromEntries(entries.map(([id, s]) => [String(id), s])));
  const r = await env.AI.run(TRANSLATE_MODEL, {
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ],
    temperature: 0.1,
    max_tokens: 4096
  });
  const raw = r && (typeof r.response === 'string' ? r.response
    : (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content)
      || (r.result && r.result.response));
  if (!raw) throw new Error('empty model response');
  const txt = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const start = txt.indexOf('{'), end = txt.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON in model response');
  const obj = JSON.parse(txt.slice(start, end + 1));
  const out = {};
  for (const [id, src] of entries) {
    const v = obj[String(id)];
    if (typeof v !== 'string') continue;
    const t = v.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (placeholderSeq(src) !== placeholderSeq(t)) continue;   // marker lost or reordered: keep English
    out[src] = t;
  }
  return out;
}

async function routeTranslate(sec, request) {
  const { env, cors, ctx } = sec;
  const rl = await rateLimit(sec, 'translate', 600, 600e3, { strike: false }); if (rl) return rl;
  if (!env.AI) return jsonResponse({ error: 'Translation unavailable.' }, 503, cors);
  const b = await bodyOr(sec, request, 128 * 1024); if (b.res) return b.res;
  const lang = String(b.body.lang || '').toLowerCase();
  const langName = TRANSLATE_LANGS[lang];
  if (!langName) return jsonResponse({ error: 'Unsupported language.' }, 400, cors);
  const raw = Array.isArray(b.body.strings) ? b.body.strings : null;
  if (!raw || !raw.length || raw.length > TRANSLATE_MAX_ITEMS) return jsonResponse({ error: 'strings must be an array of 1-' + TRANSLATE_MAX_ITEMS + ' items.' }, 400, cors);
  const strings = [...new Set(raw.map(s => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (!strings.length) return jsonResponse({ lang, translations: {} }, 200, cors);
  if (strings.some(s => s.length > TRANSLATE_MAX_CHARS)) return jsonResponse({ error: 'A string is too long.' }, 400, cors);
  if (strings.reduce((n, s) => n + s.length, 0) > TRANSLATE_MAX_TOTAL) return jsonResponse({ error: 'Request too large.' }, 413, cors);

  const cache = caches.default;
  const cacheKey = async s => new Request('https://skylab-i18n.internal/v2/' + TRANSLATE_MODEL_TAG + '/' + lang + '/' + await sha256Hex(s));
  const out = {}, misses = [];
  await Promise.all(strings.map(async s => {
    try {
      const hit = await cache.match(await cacheKey(s));
      if (hit) { out[s] = await hit.text(); return; }
    } catch { /* cache miss */ }
    misses.push(s);
  }));

  const batches = [];
  let cur = [], curChars = 0;
  for (const s of misses) {
    if (cur.length >= TRANSLATE_BATCH_ITEMS || (cur.length && curChars + s.length > TRANSLATE_BATCH_CHARS)) {
      batches.push(cur); cur = []; curChars = 0;
    }
    cur.push(s); curChars += s.length;
  }
  if (cur.length) batches.push(cur);

  const put = (src, t) => {
    out[src] = t;
    ctx.waitUntil((async () => {
      try {
        await cache.put(await cacheKey(src), new Response(t, {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=' + TRANSLATE_CACHE_TTL }
        }));
      } catch { /* edge cache is best-effort */ }
    })());
  };

  async function runBatch(list, depth = 0) {
    try {
      const got = await translateWithAI(env, langName, list.map((s, i) => [i, s]));
      const missing = [];
      for (const s of list) { if (got[s]) put(s, got[s]); else missing.push(s); }
      if (missing.length && depth < 1) {
        for (const s of missing) {
          try {
            const one = await translateWithAI(env, langName, [[0, s]]);
            if (one[s]) put(s, one[s]);
          } catch { /* leave English */ }
        }
      }
    } catch (e) {
      if (list.length > 1 && depth < 2) {
        const mid = Math.ceil(list.length / 2);
        await runBatch(list.slice(0, mid), depth + 1);
        await runBatch(list.slice(mid), depth + 1);
      } else {
        console.warn('[translate]', e && e.message);
      }
    }
  }

  let bi = 0;
  await Promise.all(Array.from({ length: Math.min(4, batches.length) }, async () => {
    while (bi < batches.length) await runBatch(batches[bi++]);
  }));
  return jsonResponse({ lang, translations: out }, 200, cors);
}

/* "There's beggary in the love that can be reckon'd."
   — William Shakespeare, Antony and Cleopatra, Act 1, Scene 1 */
