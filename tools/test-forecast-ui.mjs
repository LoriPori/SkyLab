/* Skylab · tools/test-forecast-ui.mjs — Node tests for the SkyLab Forecast landing section (js/forecast.js).
   Usage: node tools/test-forecast-ui.mjs
   Loads the file in a VM with stubs for the page globals and checks the pure shaping helpers,
   the chart geometry, the empty/stale/error states and the bilingual markup. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const code = readFileSync(join(ROOT, 'js', 'forecast.js'), 'utf8');
const ctx = vm.createContext({
  LANG: 'en', unit: 'c',
  T2: (en, pt) => (ctx.LANG === 'pt' ? pt : en),
  LOC: () => (ctx.LANG === 'pt' ? 'pt-PT' : 'en'),
  deg: () => (ctx.unit === 'c' ? '°C' : '°F'),
  escH: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  lsGet: () => null, lsSet: () => {}, fetch: async () => { throw new Error('no network in tests'); },
  document: { querySelector: () => null }, console,
  Date, Math, Number, String, Array, Object, Map, Set, isFinite, JSON
});
vm.runInContext(code, ctx);
let failed = 0;
function assert(cond, msg) { if (!cond) { failed++; console.error('FAIL', msg); } else console.log('ok  ', msg); }
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/* payload: 2 stations x 2 leads x 24 h; Beja all corrected, Faro 6 raw fallbacks */
function payload(issue = '2026-12-25') {
  const rows = [];
  for (const lead of [1, 2]) {
    const day = lead === 1 ? '2026-12-26' : '2026-12-27';
    for (let h = 0; h < 24; h++) {
      const vt = `${day}T${String(h).padStart(2, '0')}:00`;
      rows.push({ id: 'B', name: 'Beja', lead, valid_time: vt, gfs: 10 + h * 0.1, bias: -0.5, temp: 10 + h * 0.1 - 0.5, fallback: false });
      const fb = h < 6;
      rows.push({ id: 'F', name: 'Faro', lead, valid_time: vt, gfs: 15, bias: fb ? null : 0.4, temp: fb ? 15 : 15.4, fallback: fb });
    }
  }
  return { v: 1, issue, generated_at: issue + 'T23:30:00Z', method: 'bias_30d_hour', leads: [1, 2], stations: rows };
}

/* 1. fcDayMeans */
{
  const s = ctx.fcDayMeans(payload());
  assert(s.length === 2 && s[0].name === 'Beja' && s[1].name === 'Faro', 'stations sorted by name');
  const beja = s[0].lead[1];
  assert(near(beja.gfs, 10 + 11.5 * 0.1) && near(beja.temp, beja.gfs - 0.5), 'Beja lead1 means');
  assert(near(beja.bias, -0.5) && beja.fb === 0 && beja.n === 24 && beja.date === '2026-12-26', 'Beja lead1 bias/fallback/date');
  const faro = s[1].lead[2];
  assert(near(faro.gfs, 15) && near(faro.temp, (6 * 15 + 18 * 15.4) / 24), 'Faro lead2 mean temp mixes fallback hours');
  assert(near(faro.bias, 0.4) && faro.fb === 6 && faro.n === 24 && faro.date === '2026-12-27', 'Faro bias averaged over corrected hours only');
  const allRaw = { stations: [{ id: 'X', name: 'X', lead: 1, valid_time: '2026-12-26T00:00', gfs: 5, bias: null, temp: 5, fallback: true }] };
  assert(ctx.fcDayMeans(allRaw)[0].lead[1].bias === null, 'all-fallback lead has null bias');
  assert(ctx.fcDayMeans({}).length === 0 && ctx.fcDayMeans(null).length === 0, 'empty payload safe');
}

/* 2. fcSeries */
{
  const scores = { daily: [
    { date: '2026-12-28', lead: 1, mae_gfs: 1.4, mae_skylab: 1.3 },
    { date: '2026-12-26', lead: 1, mae_gfs: 1.5, mae_skylab: 1.2 },
    { date: '2026-12-26', lead: 2, mae_gfs: 1.6, mae_skylab: 1.4 },
    { date: '2026-12-27', lead: 1, mae_gfs: 1.4, mae_skylab: null }
  ] };
  const s = ctx.fcSeries(scores, 1);
  assert(s.length === 2 && s[0].date === '2026-12-26' && s[1].date === '2026-12-28', 'lead filter, null dropped, sorted');
  assert(s[0].sky === 1.2 && s[1].gfs === 1.4, 'series values');
  assert(ctx.fcSeries({}, 1).length === 0 && ctx.fcSeries(null, 1).length === 0, 'empty scores safe');
}

/* 3. fcStale */
{
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  assert(ctx.fcStale(payload('2026-12-26'), now) === false, 'issue today is fresh');
  assert(ctx.fcStale(payload('2026-12-25'), now) === false, 'yesterday issue is still fresh (23:30 run)');
  assert(ctx.fcStale(payload('2026-12-24'), now) === true, 'two days old is stale');
  assert(ctx.fcStale(null, now) === true && ctx.fcStale({}, now) === true, 'missing issue is stale');
}

/* 4. fcChartSVG */
{
  const s = ctx.fcSeries({ daily: [
    { date: '2026-12-26', lead: 1, mae_gfs: 1.5, mae_skylab: 1.2 },
    { date: '2026-12-27', lead: 1, mae_gfs: 1.4, mae_skylab: 1.3 }
  ] }, 1);
  const svg = ctx.fcChartSVG(s);
  assert(svg.startsWith('<svg') && svg.includes('class="gfs"') && svg.includes('class="sky"'), 'svg with both series');
  assert((svg.match(/<circle/g) || []).length === 4, 'dots drawn for both series');
  assert((svg.match(/class="grid"/g) || []).length === 3, 'three grid lines');
  const d26 = new Date('2026-12-26T12:00:00Z').toLocaleDateString('en', { day: 'numeric', month: 'short' });
  const d27 = new Date('2026-12-27T12:00:00Z').toLocaleDateString('en', { day: 'numeric', month: 'short' });
  assert(svg.includes('>' + d26 + '<') && svg.includes('>' + d27 + '<'), 'first and last date labels present');
  const one = ctx.fcChartSVG(s.slice(0, 1));
  assert((one.match(/<path/g) || []).length === 2 && one.includes('M'), 'single point still renders');
  const many = ctx.fcChartSVG(Array.from({ length: 60 }, (_, i) => ({ date: '2026-12-' + String(1 + (i % 28)).padStart(2, '0'), gfs: 1.4, sky: 1.3 })));
  assert(!many.includes('<circle'), 'no dots when more than 45 points');
  ctx.unit = 'f';
  const f = ctx.fcChartSVG(s);
  assert(f.includes('>2.8<') && f.includes('>2.1<') && !f.includes('>1.6<'), 'axis labels scale to °F (deltas x9/5)');
  ctx.unit = 'c';
  assert(ctx.fcChartSVG(s).includes('>1.6<'), 'axis labels in °C');
}

/* 5. formatting */
{
  ctx.LANG = 'en'; ctx.unit = 'c';
  assert(ctx.fcAbs(7.93) === '7.9°' && ctx.fcDT(-0.77) === '-0.8 °C' && ctx.fcDT(0.02) === '0.0 °C', 'en °C formatting');
  ctx.unit = 'f';
  assert(ctx.fcAbs(0) === '32.0°' && ctx.fcDT(-1) === '-1.8 °F', '°F absolute and delta');
  ctx.unit = 'c'; ctx.LANG = 'pt';
  assert(ctx.fcAbs(7.93) === '7,9°' && ctx.fcDT(0.77) === '+0,8 °C', 'pt decimal comma');
  assert(ctx.fcDay('2026-12-25', 4) === '2026-12-29', 'first scoring date = issue + 4 days');
}

/* 6. markup and states */
{
  ctx.LANG = 'en';
  const html = ctx.lxFcSection();
  assert(html.includes('id="lxForecast"') && html.includes('id="lxFcStation"'), 'section ids');
  assert(html.includes('data-fc-lead="1"') && html.includes('data-fc-lead="2"'), 'both leads');
  assert(html.includes('TOMORROW') && html.includes('GFS'), 'english copy');
  ctx.LANG = 'pt';
  const pt = ctx.lxFcSection();
  assert(pt.includes('AMANHÃ') && pt.includes('ESTAÇÃO') && pt.includes('CORREÇÃO'), 'portuguese copy');
  ctx.LANG = 'en';
  assert(ctx.lxFcChartEmpty({}).includes('No scored days yet'), 'empty chart state');
  assert(ctx.lxFcChartEmpty({ scored_until: '2026-12-28' }).includes('28'), 'empty state mentions scored_until');
  const sec = { dataset: {}, isConnected: true };
  const nodes = { '#lxFcSkill': { innerHTML: '' }, '#lxFcChart': { innerHTML: '' } };
  ctx.$ = (sel) => nodes[sel] || null;
  ctx.lxFcPaintError(sec);
  assert(sec.dataset.state === 'error' && nodes['#lxFcSkill'] && nodes['#lxFcSkill'].innerHTML.includes('Forecast unavailable'), 'error state paints');
}

if (failed) { console.error(failed + ' failed'); process.exitCode = 1; } else console.log('all forecast-ui tests passed');
