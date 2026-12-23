/* Skylab · prefs-page.js — Preferences & Accessibility page (lazy-loaded from core.js SkyLazy) */
(function(){
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const P = () => typeof LANG !== 'undefined' && LANG === 'pt';
  const T = (en, pt) => P() ? pt : en;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const soundOnNow = () => { try { return typeof soundOn !== 'undefined' ? !!soundOn : $('#snd') && $('#snd').getAttribute('aria-pressed') === 'true'; } catch(e){ return false; } };
  const progOnNow = () => { try { return typeof progOn === 'function' && progOn(); } catch(e){ return false; } };
  const canProg = () => { try { return typeof isUserAuth === 'function' && isUserAuth(); } catch(e){ return false; } };
  const a = () => (typeof a11yPrefs === 'function' ? a11yPrefs() : {});

  function switchHTML(attrs, on, label, disabled) {
    return '<button type="button" class="pref-switch' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + '"' + (disabled ? ' disabled' : '') + ' ' + attrs + '><span aria-hidden="true"></span></button>';
  }
  function row(label, desc, control, note) {
    return '<div class="pref-row"><div class="pref-copy"><b>' + esc(label) + '</b><small>' + esc(desc) + (note ? ' <em>' + esc(note) + '</em>' : '') + '</small></div><div class="pref-ctl">' + control + '</div></div>';
  }

  function prefsHTML() {
    const pt = P(), ap = a();
    const unitVal = (typeof unit !== 'undefined' && unit === 'c') ? 'c' : 'f';
    const unitSeg = '<div class="pref-seg" role="group" aria-label="' + esc(T('Units','Unidades')) + '">'
      + '<button type="button" data-pref-unit="c" aria-pressed="' + (unitVal === 'c') + '">°C</button>'
      + '<button type="button" data-pref-unit="f" aria-pressed="' + (unitVal === 'f') + '">°F</button></div>';
    const langSeg = '<div class="pref-seg" role="group" aria-label="' + esc(T('Language','Idioma')) + '">'
      + '<button type="button" data-pref-lang="en" aria-pressed="' + (!pt) + '">EN</button>'
      + '<button type="button" data-pref-lang="pt" aria-pressed="' + pt + '">PT</button></div>';
    const sound = switchHTML('data-pref-toggle="sound"', soundOnNow(), T('Ambient sound','Som ambiente'));
    const prog = switchHTML('data-pref-toggle="prog"', progOnNow(), T('Programmer mode','Modo programador'), !canProg());
    const progNote = canProg() ? '' : T('Sign in to enable', 'Inicia sessão para ativar');
    const stormOn = (() => { try { return typeof SkyStormAlerts !== 'undefined' ? SkyStormAlerts.isEnabled() : localStorage.getItem('stormAlerts') !== '0'; } catch (e) { return true; } })();
    const storm = switchHTML('data-pref-toggle="storm"', stormOn, T('Storm alerts','Avisos de tempestade'));
    return '<div class="terms-shell">'
      + '<div class="pv-bar terms-bar">'
      + '<button type="button" class="pv-back" data-prefs-close aria-label="' + esc(T('Back to SkyLab','Voltar ao SkyLab')) + '"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>' + esc(T('Back to SkyLab','Voltar ao SkyLab')) + '</span></button>'
      + '<div class="pv-logo"><span class="lg"></span>SkyLab</div>'
      + '<div class="pv-seg" role="group" aria-label="Language / Idioma"><button type="button" data-pref-lang="pt" aria-pressed="' + pt + '">PT</button><button type="button" data-pref-lang="en" aria-pressed="' + (!pt) + '">EN</button></div>'
      + '</div>'
      + '<div class="pv-main">'
      + '<section class="pv-hero"><p class="pv-kicker">' + esc(T('Settings','Definições')) + '</p><h1>' + esc(T('Preferences & Accessibility','Preferências e Acessibilidade')) + '</h1>'
      + '<p class="pv-lead">' + esc(T('Choose how Skylab looks, behaves and reads. Changes apply immediately on this device and sync with your account when you are signed in.','Escolhe como o Skylab aparece, se comporta e lê. As alterações aplicam-se de imediato neste dispositivo e sincronizam com a conta quando tens sessão iniciada.')) + '</p></section>'
      + '<section class="pv-card pref-card" id="prefs-preferences"><h2><span class="pv-n">01</span>' + esc(T('Preferences','Preferências')) + '</h2>'
      + row(T('Units','Unidades'), T('Temperature, wind and pressure units across the app.','Unidades de temperatura, vento e pressão em toda a app.'), unitSeg)
      + row(T('Language','Idioma'), T('Interface language for Skylab.','Idioma da interface do Skylab.'), langSeg)
      + row(T('Ambient sound','Som ambiente'), T('Weather-matched background sound.','Som de fundo de acordo com o tempo.'), sound)
      + row(T('Programmer mode','Modo programador'), T('Terminal, raw data and technical detail.','Terminal, dados em bruto e detalhe técnico.'), prog, progNote)
      + row(T('Storm alerts','Avisos de tempestade'), T('Notify me when a tracked rain cell is heading to my place.','Avisar-me quando uma célula de chuva segue para o meu local.'), storm)
      + '</section>'
      + '<section class="pv-card pref-card" id="prefs-accessibility"><h2><span class="pv-n">02</span>' + esc(T('Accessibility','Acessibilidade')) + '</h2>'
      + row(T('Reduce motion','Reduzir movimento'), T('Pause animations, transitions and auto-playing motion.','Pausa animações, transições e movimento automático.'), switchHTML('data-a11y="reduceMotion"', !!ap.reduceMotion, T('Reduce motion','Reduzir movimento')))
      + row(T('High contrast','Alto contraste'), T('Stronger text, borders and focus outlines for clearer reading.','Texto, contornos e foco mais fortes para uma leitura mais clara.'), switchHTML('data-a11y="highContrast"', !!ap.highContrast, T('High contrast','Alto contraste')))
      + row(T('Larger text','Texto maior'), T('Scale text and controls up for easier reading.','Aumenta o texto e os controlos para facilitar a leitura.'), switchHTML('data-a11y="largeText"', !!ap.largeText, T('Larger text','Texto maior')))
      + '<p class="pref-note">' + esc(T('Skylab also respects your system’s reduced-motion and text-size settings.','O Skylab também respeita as definições de movimento reduzido e tamanho de texto do sistema.')) + '</p>'
      + '</section>'
      + '<p class="pv-end"><button type="button" class="pv-x" data-prefs-close>' + esc(T('Back to SkyLab','Voltar ao SkyLab')) + '</button></p>'
      + '</div></div>';
  }

  let pushed = false;
  function render() {
    const p = $('#prefsPage'); if (!p) return;
    const y = p.scrollTop;
    p.dataset.lang = P() ? 'pt' : 'en';
    p.innerHTML = prefsHTML();
    p.scrollTop = y;
  }
  function refresh() { const p = $('#prefsPage'); if (p && !p.hidden) render(); }
  window.prefsPageRefresh = refresh;

  function bind(p) {
    p.addEventListener('click', function (e) {
      const close = e.target.closest('[data-prefs-close]');
      if (close) { e.preventDefault(); closePrefs(); return; }
      const u = e.target.closest('[data-pref-unit]');
      if (u) { if (typeof setUnit === 'function') setUnit(u.dataset.prefUnit, true); refresh(); return; }
      const l = e.target.closest('[data-pref-lang]');
      if (l) {
        const lang = l.dataset.prefLang;
        if (typeof setLang === 'function') setLang(lang);
        else { try { localStorage.setItem('lang', JSON.stringify(lang)); } catch(_){} document.documentElement.lang = lang; }
        refresh(); return;
      }
      const tg = e.target.closest('[data-pref-toggle]');
      if (tg) {
        if (tg.dataset.prefToggle === 'sound') { const s = $('#snd'); if (s) s.click(); refresh(); }
        else if (tg.dataset.prefToggle === 'prog') { if (canProg() && typeof progToggle === 'function') { progToggle(); refresh(); } }
        else if (tg.dataset.prefToggle === 'storm') { const cur = typeof SkyStormAlerts !== 'undefined' ? SkyStormAlerts.isEnabled() : localStorage.getItem('stormAlerts') !== '0'; if (typeof SkyStormAlerts !== 'undefined') SkyStormAlerts.setEnabled(!cur); else { try { localStorage.setItem('stormAlerts', cur ? '0' : '1'); } catch (e) {} } refresh(); }
        return;
      }
      const ay = e.target.closest('[data-a11y]');
      if (ay) {
        const key = ay.dataset.a11y;
        if (typeof a11ySet === 'function') a11ySet(key, !a()[key]);
      }
    });
  }

  function show() {
    let p = $('#prefsPage');
    if (!p) {
      p = document.createElement('div');
      p.id = 'prefsPage';
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-modal', 'true');
      p.setAttribute('aria-label', T('Preferences & Accessibility','Preferências e Acessibilidade'));
      p.hidden = true;
      document.body.appendChild(p);
      bind(p);
    }
    if (!p.hidden) return;
    render();
    p.hidden = false;
    p.scrollTop = 0;
    document.documentElement.classList.add('pv-open', 'prefs-open');
    const b = p.querySelector('.pv-back'); if (b) b.focus({ preventScroll: true });
  }
  function hide() {
    const p = $('#prefsPage'); if (!p || p.hidden) return;
    p.hidden = true;
    document.documentElement.classList.remove('pv-open', 'prefs-open');
  }
  function openPrefs() {
    if (location.hash !== '#settings') { history.pushState(null, '', '#settings'); pushed = true; }
    show();
  }
  function closePrefs() {
    if (pushed && location.hash === '#settings') { pushed = false; history.back(); return; }
    if (location.hash === '#settings') history.replaceState(null, '', location.pathname + location.search);
    hide();
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    const p = $('#prefsPage'); if (p && !p.hidden) { e.preventDefault(); closePrefs(); }
  });
  window.addEventListener('hashchange', function () {
    if (location.hash === '#settings') show(); else hide();
  });
  if (location.hash === '#settings') setTimeout(show, 0);

  window.SkyPrefsPage = { open: openPrefs, close: closePrefs, refresh: refresh };
})();
