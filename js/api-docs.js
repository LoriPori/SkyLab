// Change this if your Worker gets a different address.
const API = 'https://skylab-api.lourencoalvesfonseca2011.workers.dev';
const AUTH = 'https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/api/keys';
const $ = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
document.getElementById('base').textContent = API + '/public/v1';

async function load() {
  const box = document.getElementById('endpoints');
  try {
    const r = await fetch(API + '/public/v1/openapi.json');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const { paths } = await r.json();
    box.replaceChildren();
    for (const [path, { get }] of Object.entries(paths)) card(box, path, get);
  } catch (e) {
    box.replaceChildren($('p', { textContent: `The endpoint list didn’t load (${e.message}). ` }),
      $('button', { textContent: 'Try again', onclick: load }));
  }
}

function card(box, path, op) {
  const short = path.replace('/public/v1', ''), id = short.replace(/\W+/g, '-').slice(1);
  document.getElementById('nav').append($('a', { href: '#' + id, textContent: short }));
  const out = $('pre', { hidden: true, tabIndex: 0 }), curl = $('code'), button = $('button', { textContent: 'Send request' });
  const form = $('form');
  const fields = op.parameters.map(p => {
    const s = p.schema;
    const input = s.enum
      ? $('select', {}, $('option', { value: '', textContent: 'both' }), ...s.enum.map(v => $('option', { textContent: v })))
      : $('input', { type: s.type === 'number' ? 'number' : 'text', step: 'any', required: p.required, value: s.example ?? '' });
    if (s.type === 'number') Object.assign(input, { min: s.minimum, max: s.maximum });
    form.append($('label', {}, `${p.name}${p.required ? '' : ' (optional)'}: ${p.description}`, input));
    return [p, input];
  });
  const address = () => {
    let url = path; const q = new URLSearchParams();
    for (const [p, i] of fields) {
      if (p.in === 'path') url = url.replace(`{${p.name}}`, encodeURIComponent(i.value) || `{${p.name}}`);
      else if (i.value) q.set(p.name, i.value);
    }
    return API + url + (q.size ? '?' + q : '');
  };
  const update = () => curl.textContent = `curl -H "X-API-Key: $SKYLAB_KEY" "${address()}"`;
  form.oninput = update;
  form.onsubmit = async e => {
    e.preventDefault(); button.disabled = true; out.classList.remove('in');
    try {
      const r = await fetch(address(), { headers: { 'X-API-Key': document.getElementById('apikey').value.trim() } }), body = await r.json();
      out.textContent = `HTTP ${r.status}\n${JSON.stringify(body, null, 2)}`;
    } catch { out.textContent = 'Request failed. Check your connection and try again.'; }
    out.hidden = false; button.disabled = false; void out.offsetWidth; out.classList.add('in');
  };
  form.append(button); update();
  box.append($('section', { id }, $('h3', { textContent: 'GET ' + short }), $('p', { textContent: op.summary }), form, $('p', {}, curl), out));
}

// Keys: uses the session the SkyLab app stored when you signed in (same site, same storage).
const msg = document.getElementById('keymsg'), newKey = document.getElementById('newkey'), list = document.getElementById('keylist');
let token = null;
try { token = localStorage.getItem('skylab_auth_token'); } catch { /* storage blocked: treated as signed out */ }

function signedOut() {
  newKey.hidden = true; list.replaceChildren();
  msg.replaceChildren('To create a key, ', $('a', { href: './', textContent: 'sign in on SkyLab' }), ', then come back to this page.');
}
async function api(method, query = '', body) {
  const r = await fetch(AUTH + query, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.status === 401) { signedOut(); throw new Error('Your session has ended.'); }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'HTTP ' + r.status);
  return data;
}
async function refresh() {
  const { keys } = await api('GET');
  newKey.hidden = false;
  list.replaceChildren(...keys.map(k => $('li', {}, `${k.name} (ends in ${k.hint})`, $('button', { textContent: 'Revoke', onclick: async e => {
    const b = e.target;
    if (b.textContent === 'Revoke') { b.textContent = 'Confirm revoke'; return; }
    try { await api('DELETE', '?id=' + encodeURIComponent(k.id)); await refresh(); msg.textContent = 'Key revoked.'; } catch (err) { msg.textContent = err.message; }
  } }))));
}
newKey.onsubmit = async e => {
  e.preventDefault(); const button = newKey.querySelector('button'); button.disabled = true;
  try {
    const { key } = await api('POST', '', { name: newKey.elements.label.value });
    document.getElementById('apikey').value = key;
    msg.textContent = `Key created. Copy it now, it is shown only once: ${key}`;
    await refresh();
  } catch (err) { msg.textContent = err.message; }
  button.disabled = false;
};
if (token && !token.startsWith('dcy.')) refresh().then(() => msg.textContent = 'You can have up to three keys.').catch(e => { if (token) msg.textContent = `Couldn’t load your keys: ${e.message}`; });
else signedOut();

// Drifting isobars behind the title; drawn once if reduced motion is requested.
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
load();

// "If you can look into the seeds of time, / And say which grain will grow and which will not, / Speak then to me"
// — William Shakespeare, Macbeth, Act 1, Scene 3