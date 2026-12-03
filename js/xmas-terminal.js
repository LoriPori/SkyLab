/* Skylab · xmas-terminal.js — Christmas-season terminal override.
   During the season (December, or 1 January, or whenever <html> has .xmas) this replaces the
   legacy terminal themes (modern / retro / amber) with three festive schemes:
     amber  — retains the current amber CRT aesthetic (default)
     bright — festive cream / felt (red + green ink)
     dark   — winter-night blue with gold ink
   The legacy "retro" theme is disabled (mapped to the dark scheme). Modular: all styling lives in
   xmas-terminal.css; this file only handles detection + override + persistence. */
(function(){
  'use strict';
  var SCHEMES = ['amber','bright','dark'];
  var DEFAULT = 'amber';
  var current = (function(){ try { var v = lsGet('xmasTerm'); return SCHEMES.indexOf(v) >= 0 ? v : DEFAULT; } catch(e){ return DEFAULT; } })();

  function inSeason(){
    if (document.documentElement && document.documentElement.classList.contains('xmas')) return true;
    var d = new Date(), m = d.getMonth(), day = d.getDate();
    return m === 11 || (m === 0 && day === 1);   /* December, or 1 January */
  }

  function drawer(){ return document.getElementById('termDrawer'); }

  var SEASONAL = ['xmas-bright','xmas-dark','xmas-amber'];

  function apply(){
    var dr = drawer();
    if (!dr) return;
    if (!inSeason()){
      /* season over: just strip any leftover seasonal class, leave the legacy theme alone */
      for (var i=0;i<SEASONAL.length;i++){ if (dr.classList.contains(SEASONAL[i])) dr.classList.remove(SEASONAL[i]); }
      return;
    }
    var want = 'xmas-' + current;
    for (var j=0;j<SEASONAL.length;j++){ if (SEASONAL[j] !== want && dr.classList.contains(SEASONAL[j])) dr.classList.remove(SEASONAL[j]); }
    if (!dr.classList.contains(want)) dr.classList.add(want);      /* idempotent: no write if already set */
    var b = document.getElementById('cliThemeBtn');
    if (b){ var lbl = 'Theme: ' + current; if (b.textContent !== lbl) b.textContent = lbl; }
    try { if (typeof termInst !== 'undefined' && termInst && termInst.theme !== current) termInst.theme = current; } catch(e){}
  }

  function setScheme(s){
    if (SCHEMES.indexOf(s) < 0) return;
    current = s;
    try { lsSet('xmasTerm', s); } catch(e){}
    apply();
  }
  function cycle(){
    var i = SCHEMES.indexOf(current);
    setScheme(SCHEMES[(i + 1) % SCHEMES.length]);
  }

  function install(){
    if (typeof SkyTerm === 'undefined' || SkyTerm.__xmasWrapped) return;
    var orig = SkyTerm.setTheme.bind(SkyTerm);
    SkyTerm.setTheme = function(t){
      if (inSeason()){
        /* legacy -> seasonal: retro is disabled (dark); modern keeps current; amber/bright/dark pass through */
        if (t === 'retro') t = 'dark';
        if (SCHEMES.indexOf(t) >= 0) current = t;
        try { lsSet('xmasTerm', current); } catch(e){}
        orig('modern');          /* clear legacy retro/amber classes + internal state */
        apply();                 /* re-apply the seasonal class + label */
        return;
      }
      orig(t);
      apply();                   /* strip any leftover seasonal class once the season ends */
    };
    SkyTerm.__xmasWrapped = true;
  }

  /* the built-in cycle button (modern/retro/amber) is hijacked during the season to cycle the festive three */
  document.addEventListener('click', function(e){
    if (!inSeason()) return;
    var t = e.target;
    var b = t && t.closest ? t.closest('#cliThemeBtn') : null;
    if (b){ e.preventDefault(); e.stopPropagation(); cycle(); }
  }, true);

  function boot(){ install(); apply(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* the drawer is created on demand — (re)apply only when it is added or removed, never on every output */
  try {
    new MutationObserver(function(muts){
      for (var i=0;i<muts.length;i++){
        var m = muts[i], hit = false;
        for (var a=0;a<m.addedNodes.length;a++){ var an=m.addedNodes[a]; if (an.nodeType===1 && (an.id==='termDrawer' || (an.querySelector && an.querySelector('#termDrawer')))){ hit=true; break; } }
        if (!hit) for (var r=0;r<m.removedNodes.length;r++){ var rn=m.removedNodes[r]; if (rn.nodeType===1 && (rn.id==='termDrawer' || (rn.querySelector && rn.querySelector('#termDrawer')))){ hit=true; break; } }
        if (hit){ install(); apply(); return; }
      }
    }).observe(document.body, { childList:true, subtree:true });
  } catch(e){}

  window.XmasTerm = { set:setScheme, cycle:cycle, inSeason:inSeason, schemes:SCHEMES, get current(){ return current; } };
})();