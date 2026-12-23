/* Skylab · storm-alerts.js — local notifications for storm-cell ETA alerts from the nowcast
   tracker (Plan 4). Consumes `res.alerts` produced by NC.forecast() (Rust/WASM tracker);
   dedups by alert key with a cooldown, respects Notification permission and a user toggle
   (localStorage 'stormAlerts' = '1' | '0', default on). */
(function (g) {
  'use strict';
  const LS = 'stormAlerts', SEEN = 'stormAlertLog', COOLDOWN = 30 * 60e3, KEEP = 6 * 3600e3;

  function isEnabled() {
    try { const v = localStorage.getItem(LS); return v === null || v === '1'; } catch (e) { return true; }
  }
  function setEnabled(on) {
    try { localStorage.setItem(LS, on ? '1' : '0'); } catch (e) {}
  }
  function readLog() {
    try { const j = JSON.parse(localStorage.getItem(SEEN) || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; }
  }
  function writeLog(log) {
    try { localStorage.setItem(SEEN, JSON.stringify(log)); } catch (e) {}
  }

  /** Fire local notifications for new alert candidates in a nowcast result. Returns the fired alerts. */
  function notify(res) {
    if (!res || !res.alerts || !res.alerts.length || !isEnabled()) return [];
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return [];
    const now = Date.now(), log = readLog(), fired = [];
    const placeName = (typeof place !== 'undefined' && place && place.name) ? place.name : '';
    for (const a of res.alerts) {
      const k = String(a.key != null ? a.key : a.trackId);
      if (now - (log[k] || 0) < COOLDOWN) continue;
      log[k] = now;
      const sev = a.severity >= 2;
      const mins = Math.max(0, Math.round(a.etaMin));
      const title = 'Skylab · ' + T2(sev ? 'Heavy rain approaching' : 'Rain approaching', sev ? 'Chuva forte a aproximar-se' : 'Chuva a aproximar-se');
      const body = T2(
        `A storm cell is ~${mins} min away${placeName ? ' from ' + placeName : ''} (${Math.round(a.dbz)} dBZ).`,
        `Uma célula de chuva está a ~${mins} min${placeName ? ' de ' + placeName : ''} (${Math.round(a.dbz)} dBZ).`
      );
      try {
        if (typeof skyNotify === 'function') skyNotify(title, { body, tag: 'skylab-storm-' + k, data: { url: './' } });
      } catch (e) {}
      fired.push(a);
    }
    for (const k in log) if (now - log[k] > KEEP) delete log[k];
    writeLog(log);
    return fired;
  }

  g.SkyStormAlerts = { notify, isEnabled, setEnabled };
})(window);
