// Change this if your Worker gets a different address.
const API = 'https://skylab-api.lourencoalvesfonseca2011.workers.dev';
const AUTH = 'https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/api/keys';
const $ = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(n.dataset, v);
    else n[k] = v;
  }
  n.append(...kids);
  return n;
};
document.getElementById('base').textContent = API + '/public/v1';

/* ---------- documentation pages ---------- */
const PAGES = [
  ['introduction', 'Introduction'],
  ['authentication', 'Authentication & keys'],
  ['calculations', 'Calculations'],
  ['forecasts', 'SkyCAST forecasts'],
  ['atmosphere', 'GFS profiles & ensemble'],
  ['scores', 'Verification scores'],
  ['errors', 'Errors, limits & caching'],
  ['endpoints', 'Endpoint explorer']
];
const PAGE_IDS = PAGES.map(p => p[0]);

function currentPage() {
  const m = location.hash.match(/^#\/([\w-]+)/);
  return m && PAGE_IDS.includes(m[1]) ? m[1] : 'introduction';
}

function copyBtn(getText, className = 'copy-btn') {
  const b = $('button', { type: 'button', className, textContent: 'Copy' });
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(getText()); b.textContent = 'Copied'; }
    catch { b.textContent = 'Copy failed'; }
    window.apiTranslate?.(b);
    setTimeout(() => { b.textContent = 'Copy'; window.apiTranslate?.(b); }, 1500);
  });
  return b;
}

function enhanceCode(root) {
  root.querySelectorAll('pre').forEach(pre => {
    if (pre.closest('#endpoints') || pre.closest('.code-wrap')) return;
    const wrap = $('div', { className: 'code-wrap' });
    pre.parentNode.insertBefore(wrap, pre);
    wrap.append(pre, copyBtn(() => pre.textContent));
  });
}

function renderPager(idx) {
  const pager = document.getElementById('pager');
  if (!pager) return;
  const prev = PAGES[idx - 1], next = PAGES[idx + 1];
  pager.replaceChildren();
  if (prev) pager.append($('a', { className: 'pager-link prev', href: '#/' + prev[0] },
    $('span', { textContent: '← Previous' }), $('b', { textContent: prev[1] })));
  else pager.append($('span'));
  if (next) pager.append($('a', { className: 'pager-link next', href: '#/' + next[0] },
    $('span', { textContent: 'Next →' }), $('b', { textContent: next[1] })));
  pager.hidden = !prev && !next;
  window.apiTranslate?.(pager);
}

function showPage(id, opts = {}) {
  const page = PAGE_IDS.includes(id) ? id : 'introduction';
  document.querySelectorAll('.doc-page').forEach(el => { el.hidden = el.dataset.page !== page; });
  document.querySelectorAll('#nav a').forEach(a => {
    const on = a.dataset.page === page;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const sel = document.getElementById('pageSelect');
  if (sel) sel.value = page;
  const idx = PAGE_IDS.indexOf(page);
  translateTitle(page, PAGES[idx][1]);
  renderPager(idx);
  window.apiTranslate?.(document.getElementById('page-' + page));
  if (page === 'authentication') authEnter();
  if (page === 'endpoints') endpointsEnter();
  if (opts.scroll !== false) window.scrollTo(0, 0);
}

function translateTitle(page, title) {
  document.title = title + ' · SkyLab API docs';
  const lang = window.apiLang ? window.apiLang() : 'en';
  if (lang === 'en') return;
  const p = window.apiTranslateText?.(title);
  if (p && typeof p.then === 'function') {
    p.then(t => {
      if (t && t !== title && currentPage() === page && window.apiLang?.() === lang) document.title = t + ' · SkyLab API docs';
    }).catch(() => {});
  }
}

/* Called by api-i18n.js after a language switch finishes translating visible content. */
window.apiAfterTranslate = function () {
  const page = currentPage();
  translateTitle(page, PAGES[PAGE_IDS.indexOf(page)][1]);
};

/* ---------- API keys (session created by the SkyLab app; same site, same storage) ---------- */
const msg = document.getElementById('keymsg'), newKey = document.getElementById('newkey'), list = document.getElementById('keylist');
const newKeyBox = document.getElementById('newkeybox'), newKeyVal = document.getElementById('newkeyval');
const keyInput = document.getElementById('apikey');
const KEY_RE = /^sky_[a-f0-9]{48}$/;   // format check only; the API worker verifies the key hash against D1
if (keyInput) keyInput.addEventListener('input', () => keyInput.removeAttribute('aria-invalid'));
function readToken() {
  try {
    const raw = localStorage.getItem('skylab_auth_token');
    if (!raw) return null;
    let v = raw;
    if (v[0] === '"') { try { v = JSON.parse(v); } catch { /* keep raw */ } }   // the app stores prefs JSON-encoded
    return typeof v === 'string' && v && !v.startsWith('dcy.') ? v : null;     // decoy token: treat as signed out
  } catch { return null; }
}
let token = readToken();

function signedOut() {
  token = null;
  newKey.hidden = true; newKeyBox.hidden = true; newKeyVal.textContent = ''; list.replaceChildren();
  msg.className = 'status signed-out';
  msg.replaceChildren('To create a key, ', $('a', { href: './', textContent: 'sign in on SkyLab' }), ', then come back to this page.');
  window.apiTranslate?.(document.querySelector('.keys-panel'));
}

async function api(method, query = '', body) {
  let r;
  try {
    r = await fetch(AUTH + query, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    const e = new Error('Could not reach the key service. Check your connection and try again.');
    e.status = 0; throw e;
  }
  let data = {};
  try { data = await r.json(); } catch { /* empty or non-JSON */ }
  if (r.status === 401) { signedOut(); const e = new Error('Your session has ended. Sign in on SkyLab again.'); e.status = 401; throw e; }
  if (!r.ok) {
    const fallback = {
      403: 'This page must be opened from the SkyLab site (origin not allowed).',
      404: 'Key service not found — the SkyLab worker with /api/keys has not been deployed yet.',
      429: 'Too many key requests. Wait a minute and try again.'
    }[r.status];
    const detail = typeof data.error === 'string' ? data.error : data.error && data.error.message;
    const e = new Error(detail || fallback || 'Request failed (HTTP ' + r.status + ').');
    e.status = r.status; throw e;
  }
  return data;
}

function revokeBtn(k) {
  const b = $('button', { type: 'button', className: 'revoke', textContent: 'Revoke' });
  b.onclick = async () => {
    if (b.textContent === 'Revoke') { b.textContent = 'Confirm revoke'; b.classList.add('confirm'); return; }
    b.disabled = true; b.textContent = 'Revoking…';
    try {
      await api('DELETE', '?id=' + encodeURIComponent(k.id));
      await refresh();
      msg.className = 'status ok'; msg.textContent = 'Key revoked.';
    } catch (err) {
      if (err.status !== 401) { msg.className = 'status err'; msg.textContent = err.message; }
      b.disabled = false; b.textContent = 'Revoke'; b.classList.remove('confirm');
    }
    window.apiTranslate?.(document.querySelector('.keys-panel'));
  };
  return b;
}

async function refresh() {
  const { keys } = await api('GET');
  const ks = Array.isArray(keys) ? keys : [];
  newKey.hidden = false;
  const skip = text => $('span', { dataset: { i18nSkip: '' } }, text);
  list.replaceChildren(...ks.map(k => $('li', {},
    $('span', { className: 'key-meta' },
      $('b', { dataset: { i18nSkip: '' }, textContent: k.name }),
      $('small', {}, 'ends in ', skip(k.hint), ...(k.created_at ? [' · created ', skip(String(k.created_at).slice(0, 10))] : []))),
    revokeBtn(k)
  )));
  msg.className = 'status ok';
  if (ks.length) msg.replaceChildren('Signed in. ', skip(String(ks.length)), ' of 3 keys in use — revoke one to free a slot.');
  else msg.textContent = 'Signed in. No keys yet — create your first key below.';
  window.apiTranslate?.(document.querySelector('.keys-panel'));
}

let authBusy = false;
async function authEnter() {
  token = readToken();
  if (!token) { signedOut(); return; }
  if (authBusy) return;
  authBusy = true;
  msg.className = 'status'; msg.textContent = 'Checking your sign-in…';
  try { await refresh(); }
  catch (err) {
    if (err.status !== 401) {
      msg.className = 'status err';
      msg.replaceChildren('Couldn’t load your keys: ', $('span', { dataset: { i18nSkip: '' } }, err.message), ' ',
        $('button', { type: 'button', className: 'retry', textContent: 'Try again', onclick: () => authEnter() }));
    }
    window.apiTranslate?.(document.querySelector('.keys-panel'));
  } finally { authBusy = false; }
}

newKey.onsubmit = async e => {
  e.preventDefault();
  const button = newKey.querySelector('button');
  button.disabled = true; button.textContent = 'Creating…';
  try {
    const { key } = await api('POST', '', { name: newKey.elements.label.value.trim() });
    newKeyBox.hidden = false; newKeyVal.textContent = key;
    if (keyInput) keyInput.value = key;   // kept in memory for this page only; never persisted to storage
    newKey.reset();
    await refresh();
    msg.className = 'status ok'; msg.textContent = 'Key created. Copy it now — it is shown only once.';
  } catch (err) {
    if (err.status !== 401) { msg.className = 'status err'; msg.textContent = err.message; }
  }
  button.disabled = false; button.textContent = 'Create key';
  window.apiTranslate?.(document.querySelector('.keys-panel'));
};

const copyNew = document.getElementById('copynewkey');
if (copyNew) copyNew.onclick = async () => {
  try { await navigator.clipboard.writeText(newKeyVal.textContent); copyNew.textContent = 'Copied'; }
  catch { copyNew.textContent = 'Copy failed'; }
  window.apiTranslate?.(copyNew);
  setTimeout(() => { copyNew.textContent = 'Copy'; window.apiTranslate?.(copyNew); }, 1500);
};

/* ---------- endpoint explorer (OpenAPI-driven) ---------- */
let endpointsLoaded = false;
function endpointsEnter() { if (!endpointsLoaded) { endpointsLoaded = true; loadEndpoints(); } }

async function loadEndpoints() {
  const box = document.getElementById('endpoints');
  box.replaceChildren($('p', { role: 'status', className: 'loading', textContent: 'Loading the endpoint list…' }));
  try {
    const r = await fetch(API + '/public/v1/openapi.json', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const { paths } = await r.json();
    const groups = [
      ['Calculations', 'Thermodynamic helpers evaluated from your inputs', []],
      ['SkyCAST forecasts', 'Station list and hourly corrected temperatures', []],
      ['GFS & ensemble', 'Vertical GFS profiles and 31-member GEFS guidance at any point', []],
      ['Verification', 'Rolling 30-day scores against raw GFS', []]
    ];
    for (const [path, { get }] of Object.entries(paths)) {
      const g = path.includes('/calc/') ? groups[0]
        : path.includes('/forecast/') ? groups[1]
        : /\/gfs\/|\/ensemble/.test(path) ? groups[2]
        : groups[3];
      g[2].push([path, get]);
    }
    const out = document.createDocumentFragment();
    for (const [title, sub, items] of groups) {
      if (!items.length) continue;
      out.append($('h3', { className: 'endpoint-group', textContent: title }), $('p', { className: 'group-sub', textContent: sub }));
      for (const [path, op] of items) out.append(endpointCard(path, op));
    }
    box.replaceChildren(out);
    window.apiTranslate?.(box);
  } catch (e) {
    box.replaceChildren(
      $('p', { className: 'status err' }, 'The endpoint list didn’t load (', $('span', { dataset: { i18nSkip: '' } }, e.message), ').'),
      $('button', { type: 'button', className: 'retry', textContent: 'Try again', onclick: () => loadEndpoints() })
    );
    window.apiTranslate?.(box);
  }
}

function endpointCard(path, op) {
  const short = path.replace('/public/v1', '');
  const out = $('pre', { className: 'response', hidden: true, tabIndex: 0 });
  const curl = $('code');
  const button = $('button', { type: 'submit', className: 'send', textContent: 'Send request' });
  const form = $('form', { className: 'endpoint-form' });
  const fields = (op.parameters || []).map(p => {
    const s = p.schema || {};
    const input = s.enum
      ? $('select', {}, $('option', { value: '', textContent: 'both' }), ...s.enum.map(v => $('option', { value: String(v), textContent: String(v) })))
      : $('input', {
        type: s.type === 'number' ? 'number' : 'text', step: 'any', required: !!p.required,
        value: s.example ?? (p.in === 'path' ? 'POI0000LPMT' : ''),
        placeholder: s.type === 'number' ? `${s.minimum ?? ''}–${s.maximum ?? ''}` : ''
      });
    if (s.type === 'number') {
      if (s.minimum != null) input.min = s.minimum;
      if (s.maximum != null) input.max = s.maximum;
    }
    form.append($('label', {},
      $('span', {}, $('span', { dataset: { i18nSkip: '' } }, p.name), p.required ? '' : ' (optional)'),
      $('small', { textContent: p.description || '' }),
      input));
    return [p, input];
  });
  const address = () => {
    let url = path; const q = new URLSearchParams();
    for (const [p, i] of fields) {
      if (p.in === 'path') url = url.replace(`{${p.name}}`, encodeURIComponent(i.value) || `{${p.name}}`);
      else if (i.value !== '') q.set(p.name, i.value);
    }
    return API + url + (q.size ? '?' + q : '');
  };
  const update = () => { curl.textContent = `curl -H "X-API-Key: $SKYLAB_KEY" "${address()}"`; };
  form.oninput = update;
  form.onsubmit = async e => {
    e.preventDefault();
    const key = (keyInput && keyInput.value.trim()) || '';
    if (!KEY_RE.test(key)) {
      out.textContent = 'Key format is invalid: expected sky_ followed by 48 lowercase hexadecimal characters.\nThe API still verifies whether the key exists when you send a request.';
      delete out.dataset.status;
      out.hidden = false; button.disabled = false; void out.offsetWidth; out.classList.add('in');
      if (keyInput) { keyInput.setAttribute('aria-invalid', 'true'); keyInput.focus(); }
      return;
    }
    if (keyInput) keyInput.removeAttribute('aria-invalid');
    button.disabled = true; out.classList.remove('in');
    try {
      const r = await fetch(address(), { headers: { 'X-API-Key': key }, signal: AbortSignal.timeout(15000) });
      let body;
      try { body = await r.json(); } catch { body = await r.text(); }
      const shown = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
      out.textContent = r.status === 401
        ? `HTTP 401 — the API rejected this key (unknown or revoked).\n${shown}`
        : `HTTP ${r.status}\n${shown}`;
      out.dataset.status = String(r.status);
      if (r.status === 401 && keyInput) keyInput.setAttribute('aria-invalid', 'true');
    } catch {
      out.textContent = 'Request failed. Check your connection and try again.';
      delete out.dataset.status;
    }
    out.hidden = false; button.disabled = false; void out.offsetWidth; out.classList.add('in');
    window.apiTranslate?.(out);
  };
  form.append(button);
  update();
  const curlBox = $('div', { className: 'endpoint-curl' },
    $('span', { className: 'curl-label', textContent: 'curl' }), curl, copyBtn(() => curl.textContent));
  return $('article', { className: 'endpoint', id: short.replace(/\W+/g, '-').slice(1) },
    $('header', { className: 'endpoint-head' },
      $('span', { className: 'method', textContent: 'GET' }),
      $('code', { className: 'endpoint-path', textContent: short })),
    $('p', { className: 'endpoint-summary', textContent: op.summary }),
    form, curlBox, out);
}

/* ---------- routing bootstrap ---------- */
document.querySelectorAll('.doc-page').forEach(enhanceCode);
const pageSelect = document.getElementById('pageSelect');
if (pageSelect) pageSelect.addEventListener('change', () => { location.hash = '#/' + pageSelect.value; });
window.addEventListener('hashchange', () => showPage(currentPage()));

const legacy = location.hash.match(/^#(calc-[a-z_]+)$/);
if (legacy) {
  history.replaceState(null, '', '#/calculations');
  showPage('calculations', { scroll: false });
  const target = document.getElementById(legacy[1]);
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
} else {
  showPage(currentPage(), { scroll: false });
}

/* Drifting isobars behind the title; drawn once if reduced motion is requested. */
const cv = document.getElementById('isobars'), cx = cv.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
function draw(ms) {
  const w = cv.width = cv.clientWidth, h = cv.height = cv.clientHeight, t = still ? 0 : ms / 4000;
  cx.strokeStyle = '#8cc4f0';
  for (let k = 1; k <= 11; k++) {
    cx.globalAlpha = .4 - k * .025; cx.beginPath();
    for (let a = 0; a <= 6.29; a += .06) {
      const r = k * 42 * (1 + .12 * Math.sin(3 * a + t + k * .4) + .06 * Math.sin(5 * a - t));
      cx.lineTo(w * .82 + r * Math.cos(a) * 1.3, h * .45 + r * Math.sin(a));
    }
    cx.closePath(); cx.stroke();
  }
  cx.globalAlpha = 1; cx.fillStyle = '#f2a93b'; cx.font = '700 28px system-ui'; cx.fillText('A', w * .82 - 9, h * .45 + 9);
  if (!still) requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// "If you can look into the seeds of time, / And say which grain will grow and which will not, / Speak then to me"
// — William Shakespeare, Macbeth, Act 1, Scene 3
