/* Skylab · core.js — config, basics, units, weather codes, icons · load order 02/28 (classic script, shared global scope) */
/* ═══════════ CORE — config, i18n, data fetching, Sky Explained, hero, tabs, ephemeris, render ═══════════ */
/* ============ CONFIG: Atmospore ============
   I could not verify Atmospore's endpoint from here. Edit `candidates` to match
   their docs. Each candidate is tried in order; the first response that contains
   pollen-like fields wins. The raw response is logged in the console.
   NOTE: this key is visible to anyone who views the page source. */

const ATMO={ base:'https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/v1' };
let atmoDead=false;
const SYNC_KEYS = ['favs','unitPick','lang','place','homeCity','progMode','termHist','termTheme','tabPick','recent','skyInterests','skyStreak','skyBest','a11yPrefs'];// declared first so lsSet can reference it safely
/* silencia rejeições benignas de bundles externos (Google Sign-In / Turnstile React) quando o nosso
   render() substitui o DOM que contém o botão deles — "Cannot read properties of null (reading
   'isConnected')". Não é código nosso e o botão continua a funcionar. */
addEventListener('unhandledrejection',e=>{const r=e.reason||{},m=String(r.message||r||'');if(/isConnected/.test(m)&&/chunk-/.test(String(r.stack||'')))e.preventDefault();});
/* ============ basics ============ */
const IS_MOBILE=document.documentElement.classList.contains('is-mobile');
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const main=$('#main'),q=$('#q'),sg=$('#sg');
const lsGet=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}};
const lsSet=(k,v)=>{
  try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}
  if(typeof SYNC_KEYS!=='undefined' && SYNC_KEYS.includes(k) && !window.__prefsApplying){
    try{localStorage.setItem('prefsTs',String(Date.now()))}catch(e){}
    if(typeof prefsSchedulePush==='function') prefsSchedulePush();
  }
};
let LANG=lsGet('lang')||((navigator.language||'').toLowerCase().startsWith('pt')?'pt':'en');
const LOC=()=>LANG=='pt'?'pt-PT':'en';
document.documentElement.lang=LANG;
try{localStorage.removeItem('unit');localStorage.removeItem('unitManual')}catch(e){}   // limpa o estado antigo que bloqueava a mudança automática
let unit=lsGet('unitPick')||(LANG=='pt'?'c':'f'),data=null,place=null,tab='today',lastKey='',tickT;
let still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const T=c=>Math.round(unit=='c'?c:c*9/5+32);
const W=k=>unit=='c'?Math.round(k)+' km/h':Math.round(k*.539957)+' kt';
const deg=()=>unit=='c'?'°C':'°F';
/* pressão e chuva seguem o botão °C/°F: °C → hPa · mm ; °F → inHg · in (o mapa e as fórmulas científicas ficam em hPa) */
const HPA_INHG=.0295300;
const dcm=(v,n)=>{const t=v.toFixed(n);return LANG=='pt'?t.replace('.',','):t};
const pU=()=>unit=='c'?'hPa':'inHg';
const pN=h=>unit=='c'?String(Math.round(h)):dcm(h*HPA_INHG,2);                   // valor absoluto, sem unidade
const pf=h=>pN(h)+' '+pU();                                                          // valor absoluto com unidade
const pdS=d=>unit=='c'?dcm(d,1)+' hPa':dcm(d*HPA_INHG,2)+' inHg';                    // DIFERENÇA de pressão com unidade
const rateS=mm=>{if(unit=='c')return(mm<1?mm.toFixed(2):mm<10?mm.toFixed(1):String(Math.round(mm)))+' mm/h';
 const v=mm/25.4;return(v<.1?v.toFixed(3):v<1?v.toFixed(2):v.toFixed(1))+' in/h'};     // intensidade de chuva
const hm=m=>`${Math.floor(m/60)}h ${Math.round(m%60)}m`;
const fmtT=s=>s.slice(11,16);
const idx0=()=>Math.max(0,data.hourly.time.findIndex(t=>t>=data.current.time.slice(0,13)+':00'));

function cat(code,day){
 if(code>=95)return'storm';
 if(code>=71&&code<=77||code==85||code==86)return'snow';
 if(code>=51&&code<=67||code>=80&&code<=82)return'rain';
 if(code==45||code==48)return'fog';
 if(code==3||code==2)return'cloud';
 return day?'clear':'night';
}
const LABEL={0:'Clear sky',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Freezing fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',56:'Freezing drizzle',57:'Freezing drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Rain showers',81:'Rain showers',82:'Violent showers',85:'Snow showers',86:'Snow showers',95:'Thunderstorm',96:'Thunderstorm with hail',99:'Thunderstorm with hail'};
const IC={
sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
cloud:'<path d="M17.5 19H9a5 5 0 1 1 4.8-6.4h3.7a3.2 3.2 0 0 1 0 6.4z"/>',
partly:'<circle cx="8" cy="8" r="2.6"/><path d="M8 2.5v1.2M2.5 8h1.2M4.1 4.1l.9.9M11.9 4.1l-.9.9M18 20H10.5a4.2 4.2 0 1 1 4-5.5H18a2.9 2.9 0 0 1 0 5.5z"/>',
fog:'<path d="M4 8h16M2 12h20M5 16h14M8 20h8"/>',
drizzle:'<path d="M17 13H8.5a4.6 4.6 0 1 1 4.4-5.9H17a3 3 0 0 1 0 5.9z"/><path d="M8 17v.01M12 19v.01M16 17v.01M10 21v.01M14 21v.01"/>',
rain:'<path d="M17 13H8.5a4.6 4.6 0 1 1 4.4-5.9H17a3 3 0 0 1 0 5.9z"/><path d="M8 16l-1 3M12 16l-1 3M16 16l-1 3"/>',
snow:'<path d="M17 13H8.5a4.6 4.6 0 1 1 4.4-5.9H17a3 3 0 0 1 0 5.9z"/><path d="M8 17v.01M12 19v.01M16 17v.01M10 21v.01M14 21v.01"/>',
storm:'<path d="M17 13H8.5a4.6 4.6 0 1 1 4.4-5.9H17a3 3 0 0 1 0 5.9z"/><path d="M12.5 13.5L10 17.5h3.5L11 21.5"/>',
umbrella:'<path d="M12 3v1M3 13a9 9 0 0 1 18 0zM12 13v5a2 2 0 0 1-4 0"/>',
tshirt:'<path d="M8 3L3 6l2.5 4L8 9v12h8V9l2.5 1L21 6l-5-3a4 4 0 0 1-8 0z"/>',
layers:'<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
jacket:'<path d="M9 3L3 6v5l3 1v9h12v-9l3-1V6l-6-3-3 4zM12 7v14"/>',
flake:'<path d="M12 2v20M4.2 7l15.6 10M4.2 17L19.8 7"/>',
wind:'<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>',
drop:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
walk:'<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'};
const ic=n=>`<svg class="ic i-${n}" viewBox="0 0 24 24" aria-hidden="true">${IC[n]||''}</svg>`;
function emoji(code,day=1){
 let n;
 if(code<=1)n=day?'sun':'moon'; else if(code==2)n=day?'partly':'cloud'; else if(code==3)n='cloud';
 else if(code==45||code==48)n='fog'; else if(code<=57)n='drizzle';
 else if(code<=67||code>=80&&code<=82)n='rain'; else if(code<=77||code==85||code==86)n='snow'; else n='storm';
 return ic(n);
}
const IPMA_TO_WMO={
  1:0,2:2,3:3,4:3,5:3,6:3,7:3,8:3,9:3,10:3,11:3,12:3,13:3,
  14:51,15:61,16:45,17:61,18:65,19:95,20:95,21:95,22:95,
  23:71,24:71,25:75,26:75,27:77,28:85,29:86,30:95
};

/* ============ shared helpers (kept here so feature scripts can be lazy-loaded) ============ */
/* helpers shared with lazy scripts (facts/privacy/warnings load later) */
const escH=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hav=(a,b,c,d)=>{const r=Math.PI/180,x=Math.sin((c-a)*r/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin((d-b)*r/2)**2;return 12742*Math.asin(Math.sqrt(x))};
const CONTACT_EMAIL='skylab.support@gmail.com';
const WORKER='https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev';
let radarScope=lsGet('radarScope')||'pt';   // 'pt' | 'global' (shared with radar.js / render.js)
/* temperature formatting used by tabs/hero too (sky-explained.js is lazy) */
const Traw=c=>unit=='c'?c:c*9/5+32; // igual a T(), mas sem arredondar (mantém casas decimais)
const dec1=v=>(LANG==='pt'?v.toFixed(1).replace('.',','):v.toFixed(1));
const decT=v=>{const n=Traw(v);return LANG==='pt'?n.toFixed(1).replace('.',','):n.toFixed(1)}; // valor ABSOLUTO de temperatura, 1 casa decimal, sensível à unidade
const decDT=v=>{const n=unit=='c'?v:v*9/5;return LANG==='pt'?n.toFixed(1).replace('.',','):n.toFixed(1)}; // DIFERENÇA de temperatura (sem +32!), sensível à unidade
const T2=(en,pt)=>LANG==='pt'?pt:en;
const pMSL=()=>{const c=data.current;return isFinite(c.pressure_msl)?c.pressure_msl:c.surface_pressure};
const dayN=()=>{const d=new Date();return Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5)};
const dailyFact=()=>{ if(typeof DAILY==='undefined'||!Array.isArray(DAILY)||!DAILY.length) return null; return DAILY[((dayN()%DAILY.length)+DAILY.length)%DAILY.length]; };
async function fetchJSON(url, headers, timeoutMs = 12000) {
    const ac = new AbortController();
    const t = setTimeout(() => {
        try {
            ac.abort(new DOMException('Timeout', 'TimeoutError'));
        } catch (_) {
            ac.abort();
        }
    }, timeoutMs);
    try {
        const r = await fetch(url, { headers, signal: ac.signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
    } finally {
        clearTimeout(t);
    }
}
function isUserAuth(){ return !!(currentUser && currentUser.username && currentToken); }
function imgFBTerm(el){
 const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','17');svg.setAttribute('height','17');
 svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2.2');
 svg.setAttribute('stroke-linecap','round');svg.innerHTML='<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>';
 el.replaceWith(svg);
}
function moveInd(){
 const b=$('.tab[aria-selected=true]'),i=$('#ind');if(!b||!i)return;
 i.style.left=b.offsetLeft+'px';i.style.width=b.offsetWidth+'px';
}

/* ============ accessibility preferences (synced with the account like other prefs) ============ */
function a11yPrefs(){ const p=lsGet('a11yPrefs'); return (p&&typeof p==='object')?p:{}; }
function a11yApply(){
 const p=a11yPrefs(),h=document.documentElement;
 h.classList.toggle('a11y-reduce-motion',!!p.reduceMotion);
 h.classList.toggle('a11y-contrast',!!p.highContrast);
 h.classList.toggle('a11y-text-lg',!!p.largeText);
 still = matchMedia('(prefers-reduced-motion:reduce)').matches || !!p.reduceMotion;
}
function a11ySet(key,val){
 const p=a11yPrefs(); p[key]=!!val; lsSet('a11yPrefs',p); a11yApply();
 if(typeof prefsPageRefresh==='function') prefsPageRefresh();
}
a11yApply();

/* ============ lazy feature loader ============ */
const SkyLazy=(()=>{
 const G={
  /* app = only what the first forecast paint needs (Today tab + hero). */
  app:['js/hero.js','js/tabs.js','js/render.js','js/orb.js','js/skyscore.js'],
  /* secondary tabs (Radar / Sky explained / Science atmosphere) load on demand or after first paint */
  'app-tabs':['js/sky-explained.js','js/atmos.js','js/nowcast.js','js/radar.js'],
  facts:['js/facts.js'],
  warnings:['js/warnings.js'],
  privacy:['js/privacy.js'],
  terminal:['js/terminal.js','js/xmas-terminal.js'],
  photoday:['js/vendor/gsap.min.js','js/vendor/ScrollTrigger.min.js','js/photoday.js','js/photoday-hero.js','js/photoday-report.js','js/photoday-upload.js','js/photoday-share.js'],
  prefs:['js/prefs-page.js']
 };
 const state={},done={},hooks={};
 function ensure(name){
  if(state[name]) return state[name];
  const list=G[name]||[];
  state[name]=(async()=>{
   /* Append every script at once with async=false: the browser downloads them in parallel but still
      executes them in insertion order, so classic-script dependencies keep working (no serial RTTs). */
   const waits=[];
   for(const src of list){
    if(document.querySelector('script[data-lazy="'+src+'"]')) continue;
    waits.push(new Promise((res,rej)=>{
     const s=document.createElement('script');
     s.src=src; s.async=false; s.dataset.lazy=src;
     s.onload=()=>res();
     s.onerror=()=>{ s.remove(); rej(new Error('Failed to load '+src)); };
     document.head.appendChild(s);
    }));
   }
   await Promise.all(waits);
   done[name]=true;
   (hooks[name]||[]).forEach(fn=>{ try{fn()}catch(e){ console.warn('[lazy]',name,e); } });
   hooks[name]=[];
  })().catch(e=>{ delete state[name]; throw e; });
  return state[name];
 }
 function on(name,fn){
  if(done[name]){ try{fn()}catch(e){ console.warn('[lazy]',name,e); } return; }
  (hooks[name]=hooks[name]||[]).push(fn);
 }
 return { ensure, on, has:n=>!!done[n] };
})();

/* after the first forecast paint, fetch the secondary tabs + warnings in the background (skipped on Save-Data) */
function warmAfterPaint(){
 if(typeof navigator!=='undefined'&&navigator.connection&&navigator.connection.saveData)return;
 const run=()=>{ SkyLazy.ensure('app-tabs').catch(()=>{}); SkyLazy.ensure('warnings').catch(()=>{}); SkyLazy.ensure('facts').catch(()=>{}); };
 /* wait for the load event + a short pause so background scripts never compete with the hero image/fonts */
 const sched=()=>setTimeout(()=>{ if('requestIdleCallback' in window) requestIdleCallback(run,{timeout:4000}); else run(); },1500);
 if(document.readyState==='complete') sched(); else addEventListener('load',sched,{once:true});
}

/* warnings.js (IPMA warnings + hurricane tracker) is lazy: queue the latest place until it loads */
let __ipmaArg=null,__ipmaQueued=false;
function ipmaUpdate(p){
 if(window.__ipmaUpdateReal){ window.__ipmaUpdateReal(p); return; }
 if(p==null) return;                                   // landing clears the pill; nothing to fetch yet
 __ipmaArg=p; __ipmaQueued=true;
 SkyLazy.ensure('warnings').then(function(){ if(__ipmaQueued&&window.__ipmaUpdateReal){ __ipmaQueued=false; window.__ipmaUpdateReal(__ipmaArg); } }).catch(function(){});
}
document.addEventListener('click',function(e){
 if(window.__warningsReady)return;
 const t=e.target&&e.target.closest&&e.target.closest('#hbtn,#wrn');
 if(!t)return;
 e.preventDefault(); e.stopImmediatePropagation();
 SkyLazy.ensure('warnings').then(function(){ t.click(); }).catch(function(){});
},true);

/* privacy.js is lazy: load it on [data-priv] click or when the hash is #privacy */
function openPrivacy(){
 SkyLazy.ensure('privacy').then(function(){ if(typeof window.__openPrivacyReal==='function') window.__openPrivacyReal(); }).catch(function(){});
}
document.addEventListener('click',function(e){
 const b=e.target&&e.target.closest&&e.target.closest('[data-priv]');
 if(!b||window.__privacyReady)return;
 e.preventDefault();
 openPrivacy();
});
function __privacyHash(){ if(location.hash==='#privacy') SkyLazy.ensure('privacy').catch(function(){}); }
addEventListener('hashchange',__privacyHash);
__privacyHash();

/* forecast ticker (lives here, not in the lazy privacy page) */
function startTicker(){
 clearInterval(tickT);const el=$('#tk');if(!el)return;
 if(typeof factPool!=='function'){ SkyLazy.ensure('facts').then(function(){ if(data&&$('#tk')) startTicker(); }).catch(function(){}); return; }
 const pool=factPool();tI=data?0:Math.floor(Math.random()*pool.length);
 const put=()=>{const f=pool[tI%pool.length];el.dataset.i=tI%pool.length;el.innerHTML=`<span class="spark">✦</span><b>${f[1]}</b><span class="tkb">${f[2].split('. ')[0].replace(/\.$/,'')}.</span>`;tI++};
 put();
 tickT=setInterval(()=>{const e=$('#tk');if(!e)return clearInterval(tickT);e.classList.add('out');setTimeout(()=>{put();e.classList.remove('out')},still?0:380)},8000);
}

/* Preferences & Accessibility page: lazy-loaded on first open */
function openPrefsPage(){
 const open=function(){ if(window.SkyPrefsPage&&typeof window.SkyPrefsPage.open==='function') window.SkyPrefsPage.open(); };
 if(window.SkyPrefsPage){ open(); return; }
 if(typeof SkyLazy!=='undefined') SkyLazy.ensure('prefs').then(open).catch(function(){
  if(typeof toast==='function') toast(T2('Settings could not be loaded. Try again.','Não foi possível carregar as definições. Tenta outra vez.'));
 });
}
