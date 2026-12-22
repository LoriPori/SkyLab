/* Skylab · render.js — main render() · load order 13/28 (classic script, shared global scope) */
/* ============ render ============ */
function render(){
 const c=data.current,k=cat(c.weather_code,c.is_day),key=place.lat+','+place.lon,fresh=key!==lastKey,y=scrollY;
 if(fresh){
   factI=0;
   const wantScope = isPortugal(place.lat, place.lon) ? 'pt' : 'global';
   if(wantScope !== radarScope){
     radarScope = wantScope;
     lsSet('radarScope', radarScope);
     $$('#rscope button').forEach(x=>x.setAttribute('aria-pressed', x.dataset.rs===radarScope));
      if(tab==='radar'){ radarStop(); radarInit().catch(()=>{}); }
   }
 }
lastKey=key;
  main.className=fresh?'enter':'';
  /* Re-render the main shell. When refreshing data (!fresh) while the Radar tab is
     active, avoid re-rendering the pane: setTab() would tear down and rebuild the
     Leaflet map, reloading every radar frame and causing the intermittent reload
     in City View. The map stays mounted and keeps streaming. */
  if(!fresh&&tab==='radar'&&typeof radarMap==='object'&&radarMap&&typeof radarMap.getZoom==='function'){
   $$('.tab').forEach(b=>b.setAttribute('aria-selected',b.dataset.t==tab));moveInd();
   /* Keep the live radar pane/map intact, but still refresh the hero (unit/lang
     changes re-render the hero temperature) and the ticker/alerts. */
   const tn=$('#tn');if(tn)countUp(tn,T(c.temperature_2m));
   theme(c.temperature_2m,k);if(mode!==k)fxSet(k);
   startTicker();loadExtras();loadXtra();checkAlerts();
   if(typeof ncHero==='function')setTimeout(ncHero,1400);
   if(typeof warmAfterPaint==='function')warmAfterPaint();
   document.title=`${T(c.temperature_2m)}° ${place.name} — Skylab`;
   return;
  }
  main.innerHTML=heroHTML()+`<div class="sheet" id="sheet">${mobileSheetHTML()}<div class="ticker" id="tk" title="Open in Science"></div>${shell()}</div>`;
  theme(c.temperature_2m,k);if(mode!==k)fxSet(k);
  paintFav();timeTravel();startTicker();
  countUp($('#tn'),T(c.temperature_2m));
  setTab(tab);loadExtras();loadXtra();
  checkAlerts();
  if(typeof ncHero==='function')setTimeout(ncHero,1400);
  if(typeof warmAfterPaint==='function')warmAfterPaint();
  document.title=`${T(c.temperature_2m)}° ${place.name} — Skylab`;
  if(fresh){
   window.scrollTo({ top: 0, behavior: 'instant' });
  } else {
   // Preserve scroll position when updating state
   window.scrollTo(0, y);
  }
}
