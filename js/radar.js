/* Skylab · radar.js — radar tab: wind, tiles, geo-referencing, temperature, borders, isobars · load order 20/28 (classic script, shared global scope) */
/* ═══════════ RADAR — radar tab: wind particles, geo-referencing, temperature, borders, isobars ═══════════ */
/* ============ Radar tab ============ */
const RADAR_KINDS = [
  ['rain', 'Rain'],
  ['wind', 'Wind'],
  ['cloud', 'Clouds'],
  ['temp', 'Temperature'],
  ['h500', '500 hPa'],
  ['sat', 'Satellite']
];
const OWM_KINDS={wind:{
 layer:'wind_new',
 note:'Wind speed (colours) and direction (moving particles) · NOAA GFS',
 lo:()=>unit=='c'?'0 km/h':'0 kt',
 hi:()=>unit=='c'?'100+ km/h':'54+ kt',
 grad:'linear-gradient(90deg,#38b060 0%,#8cd050 12%,#f0e046 25%,#f6a63a 40%,#e8543a 60%,#aa1028 100%)'
}};
let radarMap,radarKey='',radarLayers=[],radarFrames=[],radarIdx=0,radarTimer,radarPlay=!still,radarKind='rain',radarMeta=null,radarMetaT=0,radarTok=0,leafletP;
let radarScope = lsGet('radarScope') || 'pt';
let radarKT=0;
const BLANK='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/* ============ Tiles GFS próprios (Cloudflare R2) · NOAA/NCEP GFS 0,25°, análise ============
   O GitHub Actions (PYTHON/gfs_tiles.py) descodifica o GRIB2 de 6 em 6 h e guarda no R2 três ficheiros globais
   (1440×721, uint16 + delta por linha + gzip): wind (u,v), temp, pmsl. O worker serve-os em /gfs/…
   O cliente descarrega cada campo UMA vez por ciclo e amostra-o localmente: sem pedidos ao arrastar, sem 429.
   Se os tiles faltarem ou estiverem com mais de 14 h, tudo cai no método antigo (Open-Meteo /grid e /pressure). */
const TL_MAXAGE=24*3600e3;
let tlMan=null,tlManAt=0,tlManP=null,tlFail=0,tlF={},tlFP={},tlWG=null,tlPG=null;
const tlFresh=m=>!!m&&Date.now()-(m.issued||m.ts)<TL_MAXAGE;
async function tlManifest(){
  if(tlMan&&Date.now()-tlManAt<6e5)return tlMan;
  if(tlManP)return tlManP;
  if(Date.now()<tlFail)return tlFresh(tlMan)?tlMan:null;
  tlManP=(async()=>{
    try{
      const r=await fetch(WORKER+'/gfs/manifest',{signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw new Error('HTTP '+r.status);
      const m=await r.json();
      if(!m||m.v!==1||!(m.w>=8)||!(m.h>=8)||!(m.st>0)||!/^\d{10}$/.test(m.run||'')||!m.wind||!m.temp||!m.pmsl)throw new Error('forma');
      if(!tlFresh(m))throw new Error('desatualizado');
      if(!tlMan||tlMan.run!==m.run){tlF={};tlFP={};tlWG=null;tlPG=null}
      tlMan=m;tlManAt=Date.now();tlFail=0;return m;
    }catch(e){console.warn('[Tiles]',e.message);tlFail=Date.now()+3e4;return tlFresh(tlMan)?tlMan:null}
    finally{tlManP=null}
  })();
  return tlManP;
}
/* descarrega e descodifica um campo ('wind' | 'temp' | 'pmsl') → {run, planes:[Float32Array…]} (linha 0 = sul, coluna 0 = lon0) */
async function tlField(name){
  const m=await tlManifest();if(!m)return null;
  const c=tlF[name];if(c&&c.run===m.run)return c;
  if(tlFP[name]&&tlFP[name].run===m.run)return tlFP[name].p;
  const slot={run:m.run};tlFP[name]=slot;
  slot.p=(async()=>{
    try{
      const d=m[name],r=await fetch(`${WORKER}/gfs/f/${m.run}/${d.f}`,{signal:AbortSignal.timeout(60000)});
      if(!r.ok)throw new Error('HTTP '+r.status);
      let ab=await r.arrayBuffer();
      const hd=new Uint8Array(ab,0,2);
      if(hd[0]===0x1f&&hd[1]===0x8b)ab=await new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();   // gzip "cru" (worker sem Content-Encoding)
      const q=new Uint16Array(ab),n=m.w*m.h;
      if(q.length!==n*d.planes)throw new Error('tamanho');
      const planes=[];
      for(let k=0;k<d.planes;k++){
        const f=new Float32Array(n);
        for(let y=0;y<m.h;y++){let prev=0;const o=k*n+y*m.w;for(let x=0;x<m.w;x++){prev=(prev+q[o+x])&65535;f[y*m.w+x]=prev/d.sc-d.off}}
        planes.push(f);
      }
      const o={run:m.run,planes};
      if(tlMan&&tlMan.run===m.run)tlF[name]=o;
      return o;
    }catch(e){console.warn('[Tiles]',name,e.message);return null}
    finally{if(tlFP[name]===slot)delete tlFP[name]}
  })();
  return slot.p;
}
/* bilinear no campo global (a longitude dá a volta ao mundo) */
function tlBil(m,f,lat,lon){
  const w=m.w,h=m.h,st=m.st,la=Math.max(m.lat0,Math.min(m.lat0+(h-1)*st,lat)),fy=(la-m.lat0)/st,y0=Math.min(h-2,Math.floor(fy)),ty=fy-y0;
  const fx=((((lon-m.lon0)%360)+360)%360)/st,xf=Math.floor(fx),tx=fx-xf,x0=xf%w,x1=(x0+1)%w,r0=y0*w,r1=r0+w;
  return f[r0+x0]*(1-tx)*(1-ty)+f[r0+x1]*tx*(1-ty)+f[r1+x0]*(1-tx)*ty+f[r1+x1]*tx*ty;
}
const tlTempReady=()=>!!(tlMan&&tlF.temp&&tlF.temp.run===tlMan.run);
let tlHr=0,tlTT=null,tlPT=null,tlN=0,tlTok=0,tlDeb=0,tlPlaying=false,tlAtm=null;   // M2: hora escolhida (h à frente de «agora»), grelhas da hora, nº de horas, ciclo
function tlTempAt(lat,lon){
  if(tlTT&&tlHr>0&&radarKind==='temp')return SkyAtm.bil(tlTT,0,lat,lon);        // M2: hora de previsão (tlTT só existe com a grelha pronta)
  return tlTempReady()?tlBil(tlMan,tlF.temp.planes[0],lat,lon):NaN;
}
/* vento: grelha global em km/h, no formato que windSample/windBuild já usam (g.global) */
async function tlWindGrid(){
  const c=await tlField('wind'),m=tlMan;if(!c||!m||c.run!==m.run)return null;
  if(tlWG&&tlWG.run===c.run){tlWG.t=Date.now();return tlWG}
  const n=m.w*m.h,u=new Float32Array(n),v=new Float32Array(n),a=c.planes[0],b=c.planes[1];
  for(let k=0;k<n;k++){u[k]=a[k]*3.6;v[k]=b[k]*3.6}                 // m/s → km/h
  tlWG={global:true,run:c.run,s:m.lat0,n:m.lat0+(m.h-1)*m.st,w:m.lon0,e:m.lon0+360,rows:m.h,cols:m.w,st:m.st,u,v,z:99,t:Date.now()};
  return tlWG;
}
/* pressão: 1 nó em cada 3 (0,75°) → mesmo formato do /pressure (hPa, linha 0 = sul) */
async function tlPressureGrid(){
  if(tlPT&&tlHr>0&&radarKind==='temp')return tlPT;                  // M2: pressão da hora escolhida
  const c=await tlField('pmsl'),m=tlMan;if(!c||!m||c.run!==m.run)return null;
  if(tlPG&&tlPG.rid===c.run){tlPG.at=Date.now();return tlPG}
  const S=3,w=Math.floor(m.w/S),h=Math.floor((m.h-1)/S)+1,p=new Float32Array(w*h),f=c.planes[0];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)p[y*w+x]=f[y*S*m.w+x*S];
  tlPG={rid:c.run,w,h,st:m.st*S,lat0:m.lat0,lon0:m.lon0,p,at:Date.now(),run:new Date(m.ts).toISOString(),src:m.src||'NOAA/NCEP GFS 0.25°',ext:[]};
  return tlPG;
}
/* ============ M2 · barra de tempo GFS (vento e temperatura) ============
   A barra reutiliza o #rsl/#rplay/#rtime dos radares. Valor = horas À FRENTE de «agora»: 0 = a análise v1 de hoje (caminho de código inalterado),
   >0 = campos do bloco `atmos` (SkyAtm) interpolados no tempo. Isóbaras seguem a barra só no mapa de temperatura. Sem atmos → barra desativada, tudo como antes. */
const tlFh=hr=>(tlAtm?Math.max(0,(Date.now()-tlAtm.ts)/36e5):0)+hr;
const tlOn=()=>radarKind==='wind'||radarKind==='temp';
const tlV0=name=>async()=>{const c=await tlField(name),m=tlMan;return c&&m&&c.run===m.run?{w:m.w,h:m.h,st:m.st,lat0:m.lat0,lon0:m.lon0,planes:c.planes}:null};
let tlPlayId=0;
async function tlTimeWind(hr){                                     // grelha de vento (km/h) no formato de windSample/windBuild
  const g=await SkyAtm.fieldAt('wind',tlFh(hr),tlV0('wind'));
  if(g.planes.length<2)throw new Error('vento sem 2 planos (u,v)');
  const n=g.w*g.h,u=new Float32Array(n),v=new Float32Array(n),a=g.planes[0],b=g.planes[1];
  for(let k=0;k<n;k++){u[k]=a[k]*3.6;v[k]=b[k]*3.6}
  return{global:true,run:g.cycle,hr,s:g.lat0,n:g.lat0+(g.h-1)*g.st,w:g.lon0,e:g.lon0+360,rows:g.h,cols:g.w,st:g.st,u,v,z:99,t:Date.now()};
}
async function tlTimeTemp(hr){const g=await SkyAtm.fieldAt('temp',tlFh(hr),tlV0('temp'));g.hr=hr;return g}
async function tlTimePress(hr){                                    // pressão: ~0,75°, mesmo formato do /pressure
  const g=await SkyAtm.fieldAt('pmsl',tlFh(hr),tlV0('pmsl')),S=Math.max(1,Math.round(.75/g.st)),w=Math.floor(g.w/S),h=Math.floor((g.h-1)/S)+1,p=new Float32Array(w*h),f=g.planes[0];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)p[y*w+x]=f[y*S*g.w+x*S];
  return{rid:g.cycle+'|'+hr,hr,w,h,st:g.st*S,lat0:g.lat0,lon0:g.lon0,p,at:Date.now(),run:new Date(Date.now()+hr*36e5).toISOString(),src:'NOAA/NCEP GFS',ext:[]};
}
function tlPaint(){
  const t=$('#rtime'),g=$('#rgfs');
  if(radarKind==='h500'){                                            // M4: spaghetti a 500 hPa (GEFS, 31 membros, até 192 h)
    if(!t||!g||!spagActive||!spagAtm)return;
    const L=LOC(),hhmm=d=>d.toLocaleTimeString(L,{hour:'2-digit',minute:'2-digit'});
    const d=new Date(spagAtm.ts+tlHr*36e5);
    t.textContent=`${d.toLocaleDateString(L,{weekday:'short'})} ${hhmm(d)} · f${String(tlHr).padStart(3,'0')} (+${tlHr} h)`;
    t.title='UTC '+d.toISOString().slice(0,16).replace('T',' ');
    const cy=spagAtm.cycle.slice(8)+'Z';
    g.hidden=false;
    g.textContent=T2(`NOAA GEFS run ${cy} · 500 hPa · 31-member ensemble`,`NOAA GEFS ciclo ${cy} · 500 hPa · conjunto de 31 membros`);
    const rn=$('#rnote');if(rn)rn.textContent=T2(`GEFS 500 hPa · ${spagLev} dam · ${spagAtm.members} members`,`GEFS 500 hPa · ${spagLev} dam · ${spagAtm.members} membros`);
    return;
  }
  if(!t||!g||!tlAtm||!tlOn())return;
  const L=LOC(),hhmm=d=>d.toLocaleTimeString(L,{hour:'2-digit',minute:'2-digit'});
  if(tlHr>0){
    const d=new Date(Math.round((Date.now()+tlHr*36e5)/36e5)*36e5);
    t.textContent=`${d.toLocaleDateString(L,{weekday:'short'})} ${hhmm(d)} · +${tlHr} h`;
    t.title='UTC '+d.toISOString().slice(0,16).replace('T',' ');
  }else{t.textContent=tr('Current')+' · '+hhmm(new Date(tlAtm.ts));t.title=''}
  const ageH=Math.max(0,Math.round((Date.now()-tlAtm.ts)/36e5)),cy=tlAtm.cycle.slice(8)+'Z';
  g.hidden=false;
  g.textContent=T2(`NOAA GFS run ${cy} · data ${ageH} h old · ${tlHr>0?'forecast':'analysis'}`,`NOAA GFS ciclo ${cy} · dados de há ${ageH} h · ${tlHr>0?'previsão':'análise'}`);
}
async function tlWindRefresh(){
  if(windRaf&&windFld&&windGrid&&windCv){                           // partículas em andamento: troca só o campo e mantém-nas (sem piscar)
    windColour();windBuild(windFld.W,windFld.H,true);windTipPaint();
  }else await updateWindVectors();
}
async function tlApply(){
  if(!tlOn()||!tlAtm)return;
  const tok=++tlTok,hr=tlHr,kind=radarKind,live=()=>tok===tlTok&&kind===radarKind&&!!radarMap;
  radarBuffering(true);
  try{
    if(kind==='wind'){
      const g=hr>0?await tlTimeWind(hr):null;
      if(!live())return;
      windGrid=g;                                                   // null → windFetchGrid() volta à análise v1
      await tlWindRefresh();
    }else{
      let tt=null,pt=null;
      if(hr>0){const r=await Promise.all([tlTimeTemp(hr),tlTimePress(hr).catch(e=>{console.warn('[Atmos] isóbaras',e&&e.message);return null})]);tt=r[0];pt=r[1]}
      if(!live())return;
      tlTT=tt;tlPT=pt;
      tempRender();tempStatus();
      PG=null;PGp=null;PGfail=0;isoGen++;isoUpdate();                 // isóbaras e A/B recalculados para a hora escolhida (invalida pedidos antigos)
    }
    tlPaint();
    if(frontOn)frontReload();
  }catch(e){
    console.warn('[Atmos]',(e&&e.kind)||'erro',e&&e.message);
    if(!live()||hr===0)return;
    tlHr=0;tlTT=null;tlPT=null;tlPlaying=false;radarPlay=false;radarBtn();
    const sl=$('#rsl');if(sl)sl.value=0;
    const n=$('#rnote');if(n)n.textContent=T2('GFS forecast unavailable — showing the current analysis.','Previsão GFS indisponível — a mostrar a análise atual.');
    tlApply();
  }finally{if(tok===tlTok)radarBuffering(false)}
}
function tlSet(o,now){
  if(!tlN)return;
  tlHr=Math.max(0,Math.min(tlN,Math.round(+o)||0));
  const sl=$('#rsl');if(sl&&+sl.value!==tlHr)sl.value=tlHr;
  tlPaint();clearTimeout(tlDeb);
  if(now)return tlApply();
  tlDeb=setTimeout(tlApply,160);                                    // durante o arrasto só a última posição pede dados
}
async function tlPlayToggle(){
  if(!tlN)return;
  tlPlaying=!tlPlaying;radarPlay=tlPlaying;radarBtn();
  if(!tlPlaying)return;
  const id=++tlPlayId;
  while(tlPlaying&&id===tlPlayId&&(tlOn()||radarKind==='h500')&&radarMap){
    if(radarKind==='h500')await spagSet(tlHr+6>tlN?6:tlHr+6,true);  // passos de 6 h (GEFS); espera que cada hora esteja desenhada
    else await tlSet(tlHr+3>tlN?0:tlHr+3,true);                     // passos de 3 h
    await sleep(900);
  }
  if(id===tlPlayId){tlPlaying=false;radarPlay=false;radarBtn()}
}
function tlReset(){                                                  // ao trocar de camada ou fechar o mapa: volta a «agora»
  const had=tlHr>0||!!tlTT||!!tlPT;
  tlTok++;tlPlayId++;clearTimeout(tlDeb);tlPlaying=false;tlHr=0;tlTT=null;tlPT=null;tlN=0;
  if(had){PG=null;PGp=null;PGfail=0}                                // isóbaras voltam à análise
  const g=$('#rgfs');if(g){g.hidden=true;g.textContent=''}
  const sl=$('#rsl');if(sl)sl.setAttribute('aria-label','Radar time');
}
async function tlBarInit(stale){
  tlHr=0;tlTT=null;tlPT=null;tlN=0;tlAtm=null;tlPlaying=false;
  const sl=$('#rsl'),pl=$('#rplay');
  if(typeof SkyAtm==='undefined'||!sl||!pl)return;
  try{
    const{atmos:a}=await SkyAtm.manifest();
    if(stale()||!tlOn())return;
    const hs=a.hours.map(Number).filter(Number.isFinite),last=Math.max(...hs),ageH=Math.max(0,(Date.now()-a.ts)/36e5),N=Math.floor(last-ageH);
    if(!(N>=1))return;                                              // ciclo demasiado antigo: não há horas à frente
    tlAtm={ts:a.ts,issued:a.issued,cycle:a.cycle};tlN=N;
    sl.min=0;sl.max=N;sl.step=1;sl.value=0;sl.disabled=false;pl.disabled=false;
    sl.setAttribute('aria-label',T2('Forecast hours ahead (NOAA GFS)','Horas de previsão à frente (NOAA GFS)'));
    radarPlay=false;radarBtn();
    tlPaint();
    SkyAtm.preload(radarKind==='wind'?['wind']:['temp','pmsl'],ageH).catch(()=>{});   // hora atual e vizinhas; o resto vem ao arrastar
  }catch(e){console.warn('[Atmos]',e&&e.message)}                    // sem atmos: a barra fica desativada, tudo como antes
}
/* ===== Vento: partículas animadas (substitui as setas) ===== */
let windTok=0,windT=0,windColL=null,windColG=null,windCv=null,windCx=null,windRaf=0,windLast=0,windGrid=null,windFld=null,windP=[],windCount=0,windWasmWarned=0;
// Change from {rows:6, cols:8} to:
const WGR = { rows: 8, cols: 12 }, WSTEP = 6, WK = .016, WFADE = .03; const WBK=[[0,12,.38,1],[12,35,.58,1.2],[35,60,.78,1.5],[60,1e9,.92,1.8]];

function windStopLoop(){cancelAnimationFrame(windRaf);windRaf=0}
function windClear(){if(windCx&&windCv)windCx.clearRect(0,0,windCv.width,windCv.height)}
function windPause(){windStopLoop();windClear()}                    // durante o arrasto/zoom o canvas fica limpo
function windMoved(){clearTimeout(windT);windT=setTimeout(updateWindVectors,700)}
function windStop(){
  windTok++;windStopLoop();clearTimeout(windT);
  if(radarMap){try{radarMap.off('movestart zoomstart',windPause);radarMap.off('moveend resize',windMoved)}catch(e){}}
  if(windColL){try{radarMap&&radarMap.removeLayer(windColL)}catch(e){}windColL=windColG=null}
  if(windCv)windCv.remove();
  if(radarMap){try{radarMap.off('mousemove click',windHover);radarMap.off('mouseout movestart zoomstart',windTipHide)}catch(e){}}
  windHov=null;if(windTip){windTip.remove();windTip=null}
  if(window.WindEngine)WindEngine.resetParticles();
  windCv=windCx=windFld=null;windP=[];windCount=0;
}
/* ---- tooltip do vento: velocidade e direção de onde sopra ---- */
let windTip=null,windHov=null;
function windTipPaint(){
  if(!windTip||!windHov||!windGrid)return;
  const{ll,pt}=windHov,o=[0,0];windSample(windGrid,ll.lat,ll.lng,o);      // u (para leste), v (para norte), em km/h
  const sp=Math.hypot(o[0],o[1]);
  if(!Number.isFinite(sp)){windTipHide();return}
  const from=(Math.atan2(-o[0],-o[1])*180/Math.PI+360)%360,calm=sp<1;
  const card=(LANG==='pt'?['N','NE','E','SE','S','SO','O','NO']:['N','NE','E','SE','S','SW','W','NW'])[Math.round(from/45)%8];
  const dir=calm?T2('calm','calmo'):`<span style="display:inline-block;transform:rotate(${Math.round(from+180)}deg)" aria-hidden="true">↑</span> ${T2('from','de')} ${card} (${Math.round(from)%360}°)`;
  windTip.innerHTML=`<b>${W(sp)}</b><small>${dir} · ${tempCoords(ll)}</small>`;
  const Wd=radarMap.getContainer().clientWidth,hw=windTip.offsetWidth/2+8;
  windTip.style.left=Math.max(hw,Math.min(Wd-hw,pt.x))+'px';windTip.style.top=pt.y+'px';
  windTip.classList.toggle('below',pt.y<92);windTip.classList.add('on');
}
function windHover(e){
  if(!radarMap||radarKind!=='wind')return;
  windHov={ll:e.latlng,pt:e.containerPoint};windTipPaint();
}
function windTipHide(){windHov=null;if(windTip)windTip.classList.remove('on')}
function windTipMount(){
  const cont=radarMap.getContainer();
  if(windTip&&windTip.parentNode===cont)return;
  windTip=document.createElement('div');windTip.className='rttip';windTip.setAttribute('aria-hidden','true');cont.appendChild(windTip);
  radarMap.on('mousemove click',windHover);radarMap.on('mouseout movestart zoomstart',windTipHide);
}
function clearWindMarkers(){windStop()}                              // mantém o nome usado por clearRadarLayers()

function windEnsure(){
  const cont=radarMap.getContainer();
  if(!windCv||windCv.parentNode!==cont){
    windCv=document.createElement('canvas');windCv.className='windfx';windCv.setAttribute('aria-hidden','true');
    cont.appendChild(windCv);windCx=windCv.getContext('2d');
    radarMap.on('movestart zoomstart',windPause);radarMap.on('moveend resize',windMoved);
  }
  const dpr=Math.min(2,window.devicePixelRatio||1),W=cont.clientWidth,H=cont.clientHeight;
  if(windCv.width!==Math.round(W*dpr)||windCv.height!==Math.round(H*dpr)){windCv.width=Math.round(W*dpr);windCv.height=Math.round(H*dpr)}
  windCx.setTransform(dpr,0,0,dpr,0,0);
  return{W,H};
}

/* grelha de vento sobre a área visível (+35% de margem), numa só chamada à Open-Meteo */
async function windFetchGrid(b){                                   // vento na mesma grelha (e cache) da temperatura
  if(tlHr>0&&radarKind==='wind'){try{const tg=await tlTimeWind(tlHr);if(tg)return tg}catch(e){console.warn('[Atmos] vento',e&&e.message)}}   // M2: hora de previsão
  try{const tg=await tlWindGrid();if(tg)return tg}catch(e){console.warn('[Tiles] vento',e.message)}   // 1.º: tiles próprios (global, sem pedidos ao arrastar)
  const z=tempZ(),st=tempStepOf(z),N=Math.round(360/st),jm=Math.floor(84/st);
  const dl=b.getNorth()-b.getSouth(),dg=b.getEast()-b.getWest();
  const i0=Math.floor((b.getWest()-dg*.35)/st),i1=Math.ceil((b.getEast()+dg*.35)/st);
  const j0=Math.max(-jm,Math.floor((b.getSouth()-dl*.35)/st)),j1=Math.min(jm,Math.ceil((b.getNorth()+dl*.35)/st));
  const wm=windCache[z]||(windCache[z]=new Map()),need=[],seen=new Set(),now=Date.now();
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const ii=((i%N)+N)%N,k=tempKey(j,ii);
    if(seen.has(k))continue;seen.add(k);
    const c=wm.get(k);if(!c||now-c[2]>WIND_TTL)need.push([ii,j,k]);
  }
  if(need.length)await gridLoad(z,need);
  const cols=i1-i0+1,rows=j1-j0+1;
  if(cols<2||rows<2)throw new Error('grid too small');
  const u=new Float32Array(cols*rows),v=new Float32Array(cols*rows);let have=0;
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const e=wm.get(tempKey(j0+r,(((i0+c)%N)+N)%N)),sp=e?e[0]:0,fl=(((e?e[1]:0)+180)%360)*Math.PI/180;
    if(e)have++;
    u[r*cols+c]=sp*Math.sin(fl);v[r*cols+c]=sp*Math.cos(fl);
  }
  if(!have)throw new Error('no wind data');
  return{s:j0*st,n:j1*st,w:i0*st,e:i1*st,rows,cols,u,v,z:radarMap.getZoom(),t:Date.now()};
}
/* ===== Vento: camada de cor própria (verde → vermelho) a partir da grelha GFS, em vez dos tiles roxos do OpenWeatherMap ===== */
const WCOL_LUT=(()=>{                                               // km/h inteiros de 0 a 100 → RGB
  const st=[[0,56,176,96],[12,140,208,80],[25,240,224,70],[40,246,166,58],[60,232,84,58],[100,170,16,40]],t=new Uint8ClampedArray(101*3);
  for(let s=0;s<=100;s++){
    let i=0;while(i<st.length-2&&s>st[i+1][0])i++;
    const a=st[i],b=st[i+1],f=(s-a[0])/(b[0]-a[0]);
    for(let c=0;c<3;c++)t[s*3+c]=a[c+1]+(b[c+1]-a[c+1])*f;
  }
  return t;
})();
function windColour(){
  if(!radarMap||!windGrid)return;
  const wasmOk=!!(window.WindEngine&&WindEngine.ready()&&WindEngine.setGrid(windGrid));
  if(windColL){if(windColG!==windGrid){windColG=windGrid;windColL.redraw()}return}   // grelha nova → redesenha
  windColG=windGrid;
  const Col=L.GridLayer.extend({
    createTile(co){
      const N=64,c=document.createElement('canvas');c.width=c.height=N;
      const g=windGrid,cx=c.getContext('2d');if(!g)return c;
      if(wasmOk&&WindEngine.setGrid(g)){                            // Rust/WASM: 64×64 tile gerada no wasm
        const tile=WindEngine.colorTile(co.x,co.y,co.z);
        if(tile){const img=cx.createImageData(N,N);img.data.set(tile);cx.putImageData(img,0,0);return c}
      }
      const img=cx.createImageData(N,N),d=img.data,o=[0,0],sc=256/N,W=256*Math.pow(2,co.z),h=sc*.5;
      for(let py=0;py<N;py++){
        const wy=co.y*256+py*sc+h,lat=Math.atan(Math.sinh(Math.PI*(1-2*wy/W)))*180/Math.PI;
        for(let px=0;px<N;px++){
          const lng=(co.x*256+px*sc+h)/W*360-180;
          windSample(g,lat,lng,o);
          const s=Math.min(100,Math.hypot(o[0],o[1])),k=(py*N+px)*4,l=Math.round(s)*3;
          d[k]=WCOL_LUT[l];d[k+1]=WCOL_LUT[l+1];d[k+2]=WCOL_LUT[l+2];d[k+3]=255;
        }
      }
      cx.putImageData(img,0,0);return c;                             // o canvas de 64 px é esticado para 256 px → transição suave
    }
  });
  windColL=new Col({pane:'radar',opacity:.40,className:'wcol',tileSize:256,updateWhenZooming:false,keepBuffer:2,fadeAnimation:false}).addTo(radarMap);
}

/* interpolação bilinear dos vetores (u,v) – nunca se interpolam ângulos */
function windSample(g, lat, lng, o){
  if(g.global){                                                   // grelha global dos tiles: nó i na longitude w+i·st, linha 0 = sul
    const w=g.cols,h=g.rows,st=g.st,la=Math.max(g.s,Math.min(g.n,lat)),fy=(la-g.s)/st,y0=Math.min(h-2,Math.floor(fy)),ty=fy-y0;
    const fx=((((lng-g.w)%360)+360)%360)/st,xf=Math.floor(fx),tx=fx-xf,x0=xf%w,x1=(x0+1)%w,a=y0*w+x0,b=y0*w+x1,e=(y0+1)*w+x0,d=(y0+1)*w+x1;
    const k0=(1-tx)*(1-ty),k1=tx*(1-ty),k2=(1-tx)*ty,k3=tx*ty;
    o[0]=g.u[a]*k0+g.u[b]*k1+g.u[e]*k2+g.u[d]*k3;
    o[1]=g.v[a]*k0+g.v[b]*k1+g.v[e]*k2+g.v[d]*k3;
    return;
  }
  const span = g.e - g.w;
  let x;
  // If global (full 360), wrap around; otherwise clamp to grid edges smoothly
  if (span >= 355) {
    x = ((lng - g.w) % 360 + 360) % 360;
  } else {
    const clampedLng = Math.max(g.w, Math.min(g.e, lng));
    x = clampedLng - g.w;
  }

  const clampedLat = Math.max(g.s, Math.min(g.n, lat));
  const fx = span > 0 ? (x / span) * (g.cols - 1) : 0;
  const fy = (g.n - g.s) > 0 ? ((clampedLat - g.s) / (g.n - g.s)) * (g.rows - 1) : 0;

  const x0 = Math.min(g.cols - 2, Math.floor(fx));
  const y0 = Math.min(g.rows - 2, Math.floor(fy));
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const i = y0 * g.cols + x0, c = g.cols;

  const bl = a => a[i]*(1 - tx)*(1 - ty) + a[i + 1]*tx*(1 - ty) + a[i + c]*(1 - tx)*ty + a[i + c + 1]*tx*ty;
  o[0] = bl(g.u);
  o[1] = bl(g.v);
}

/* campo em pixéis: um vetor por cada 6 px do ecrã, recalculado só quando a vista muda */
function windBuild(W,H,keep){
  if(window.WindEngine&&WindEngine.ready()&&windGrid&&WindEngine.setGrid(windGrid)){
    const origin=radarMap.getPixelOrigin(),off=radarMap.containerPointToLayerPoint([0,0]);
    const fld=WindEngine.buildField({ox:origin.x,oy:origin.y,dx:off.x,dy:off.y,zoom:radarMap.getZoom(),W,H});
    if(fld){
      const n=Math.max(300,Math.min(3500,Math.round(W*H/380)));
      if(!keep||WindEngine.count!==n)WindEngine.initParticles(n,W,H);
      windFld={fw:fld.fw,fh:fld.fh,W,H,wasm:true};
      windCount=n;windP=[];
      return;
    }
  }
  const fw=Math.ceil(W/WSTEP)+2,fh=Math.ceil(H/WSTEP)+2,fu=new Float32Array(fw*fh),fv=new Float32Array(fw*fh),o=[0,0];
  for(let j=0;j<fh;j++)for(let i=0;i<fw;i++){
    const ll=radarMap.containerPointToLatLng([i*WSTEP,j*WSTEP]);
    windSample(windGrid,ll.lat,ll.lng,o);fu[j*fw+i]=o[0];fv[j*fw+i]=o[1];
  }
  const n=Math.max(300,Math.min(3500,Math.round(W*H/380)));
  if(keep&&windP.length===n){windFld={fw,fh,fu,fv,W,H};windCount=n;return}
  windFld={fw,fh,fu,fv,W,H};
  windP=Array.from({length:n},()=>{const p=windSpawn({});p.a=Math.random()*p.m;return p});
  windCount=windP.length;
}
function windSpawn(p){
  const f=windFld;p.x=Math.random()*(f?f.W:300);p.y=Math.random()*(f?f.H:200);
  p.ox=p.x;p.oy=p.y;p.a=0;p.m=45+Math.random()*75;p.s=-1;return p;      // s=-1: não desenha o 1.º passo
}
function windAt(x,y,o){
  const f=windFld,gx=x/WSTEP,gy=y/WSTEP,i=Math.min(f.fw-2,gx|0),j=Math.min(f.fh-2,gy|0),tx=gx-i,ty=gy-j,k=j*f.fw+i,c=f.fw;
  const a=(1-tx)*(1-ty),b=tx*(1-ty),d=(1-tx)*ty,e=tx*ty;
  o[0]=f.fu[k]*a+f.fu[k+1]*b+f.fu[k+c]*d+f.fu[k+c+1]*e;
  o[1]=f.fv[k]*a+f.fv[k+1]*b+f.fv[k+c]*d+f.fv[k+c+1]*e;
}
function drawWindSegments(cx,seg,n){
  cx.lineCap='round';
  for(let b=0;b<WBK.length;b++){
    const[lo,hi,al,lw]=WBK[b];
    cx.lineWidth=lw; cx.strokeStyle=`rgba(255,255,255,${al})`;
    cx.beginPath();
    for(let i=0;i<n;i++){const k=i*5;if(seg[k+4]===b){cx.moveTo(seg[k],seg[k+1]);cx.lineTo(seg[k+2],seg[k+3])}}
    cx.stroke();
  }
}
function windStep(dt,fade){
  const cx=windCx,f=windFld,o=[0,0];
  if(fade){cx.globalCompositeOperation='destination-out';cx.fillStyle=`rgba(0,0,0,${WFADE})`;cx.fillRect(0,0,f.W,f.H);cx.globalCompositeOperation='source-over'}
  if(f.wasm){
    const seg=WindEngine.step(dt);if(!seg)return;
    drawWindSegments(cx,seg,seg.length/5);
    return;
  }
  for(const p of windP){
    windAt(p.x,p.y,o);
    const sp=Math.hypot(o[0],o[1]);
    p.ox=p.x;p.oy=p.y;p.x+=o[0]*WK*dt;p.y-=o[1]*WK*dt;p.a+=dt;p.s=sp;     // no ecrã o Norte é y negativo
    if(p.a>p.m||p.x<0||p.y<0||p.x>f.W||p.y>f.H||sp<.3)windSpawn(p);
  }
  cx.lineCap='round';
  for(const[lo,hi,al,lw] of WBK){
    cx.lineWidth=lw; cx.strokeStyle=`rgba(255,255,255,${al})`;
    cx.beginPath();
    for(const p of windP) if(p.s>=lo&&p.s<hi){cx.moveTo(p.ox,p.oy);cx.lineTo(p.x,p.y)}
    cx.stroke();
  }
}
function windFrame(t){
  if(!windFrame._logged){windFrame._logged=1;console.info('[Wind] first frame', windCount, 'particles, field', !!windFld, windFld&&windFld.wasm?'wasm':'js');}
  if(!windCx||!windFld||radarKind!=='wind'||!radarMap){windRaf=0;return}
  const dt=Math.min(2.5,(t-(windLast||t))/16.67);windLast=t;
  windStep(dt||1,true);
  windRaf=requestAnimationFrame(windFrame);
}

async function updateWindVectors(){
  const tok=++windTok;
  if(!radarMap||radarKind!=='wind'){windStop();return}
  const b=radarMap.getBounds(),z=radarMap.getZoom(),g=windGrid;
  const ok=g&&(g.global||(g.s<=b.getSouth()&&g.n>=b.getNorth()&&g.w<=b.getWest()&&g.e>=b.getEast()&&z-g.z<1))&&Date.now()-g.t<9e5;
  if(!ok){
    try{
      const ng=await windFetchGrid(b);
      if(tok!==windTok||radarKind!=='wind'||!radarMap)return;     // trocou de camada entretanto
      windGrid=ng;
    }catch(err){console.warn('[Wind]',err.message);if(tok!==windTok)return;if(!windGrid){const n=$('#rnote');if(n)n.textContent=tr('Wind particles unavailable right now.');return}}
  }
  if(window.WindEngine&&!WindEngine.ready()){try{await WindEngine.load()}catch(err){if(!windWasmWarned){windWasmWarned=1;console.warn('[Wind]',err.message)}}}
  if(tok!==windTok||radarKind!=='wind'||!radarMap)return;
  const{W,H}=windEnsure();
  windColour();
  windTipMount();windTipPaint();                                   // grelha nova (ex.: outra hora) → atualiza o valor
  windStopLoop();windClear();windBuild(W,H);
  if(still){                                                        // movimento reduzido: linhas de corrente estáticas
    if(windFld&&windFld.wasm){const seg=WindEngine.staticStreamlines(70);if(seg)drawWindSegments(windCx,seg,seg.length/5)}
    else for(let i=0;i<70;i++)windStep(1,false)
  }
  else{windLast=0;windRaf=requestAnimationFrame(windFrame)}
}

/* ---- tile cache: every tile is downloaded once per session ---- */
const tileCache=new Map(),tilePending=new Map(),noCors=new Set(),tileQ=[];
const TILE_MAX=900;let tileActive=0;
const tileSlot=()=>new Promise(res=>{const go=()=>{tileActive++;res()};tileActive<4?go():tileQ.push(go)});
const tileDone=()=>{tileActive--;const n=tileQ.shift();if(n)n()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function tileBlob(url){
  if(tileCache.has(url)){const v=tileCache.get(url);tileCache.delete(url);tileCache.set(url,v);return Promise.resolve(v)}
  if(tilePending.has(url))return tilePending.get(url);
  const p=(async()=>{
    const host=new URL(url).origin;
    if(noCors.has(host))return url;                 // server has no CORS: plain <img>, browser cache
    await tileSlot();
    try{
      for(let a=0;a<3;a++){
        let r;
        try{r=await fetch(url)}catch(e){if(a<1){await sleep(1200);continue}noCors.add(host);return url}
        if(r.status==429||r.status==503){await sleep((r.status==503?1500:900)*(a+1));continue}
        if(!r.ok)throw new Error('HTTP '+r.status);
        const u=URL.createObjectURL(await r.blob());
        tileCache.set(url,u);
        if(tileCache.size>TILE_MAX){const k=tileCache.keys().next().value;URL.revokeObjectURL(tileCache.get(k));tileCache.delete(k)}
        return u;
      }
      throw new Error('429');
    }finally{tileDone()}
  })();
  tilePending.set(url,p);
  p.then(()=>tilePending.delete(url),()=>tilePending.delete(url));
  return p;
}

let CachedTiles;
const mkLayer=(url,opts)=>{
  CachedTiles=CachedTiles||L.TileLayer.extend({
    createTile(coords,done){
      const img=document.createElement('img');
      img.alt='';img.setAttribute('role','presentation');
      const set=src=>{img.onload=()=>done(null,img);img.onerror=()=>done(null,img);img.src=src};
      tileBlob(this.getTileUrl(coords)).then(set).catch(()=>set(BLANK));
      return img;
    }
  });
  return new CachedTiles(url,{pane:'radar',className:'rlayer',opacity:0,fadeAnimation:false,
    updateWhenZooming:false,updateWhenIdle:true,keepBuffer:2,...opts});
};

/* Camada de satélite polar (JPEG): o preto puro é "sem dados" (listras entre órbitas). Fica transparente e, por baixo,
   desenha-se o segundo satélite mais fresco (Terra/Aqua/VIIRS têm órbitas desfasadas), por isso as lacunas fecham-se. */
let SatTiles;
const mkSatLayer=(url,under,opts)=>{
  SatTiles=SatTiles||L.TileLayer.extend({
    createTile(coords,done){
      const c=document.createElement('canvas');c.width=c.height=256;c.setAttribute('role','presentation');
      const g=c.getContext('2d',{willReadFrequently:true});
      const img=src=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src});
      const fill=u=>u.replace('{z}',coords.z).replace('{y}',coords.y).replace('{x}',coords.x);
      (async()=>{
        if(this.options.under){try{g.drawImage(await img(await tileBlob(fill(this.options.under))),0,0,256,256)}catch(e){}}
        try{
          const im=await img(await tileBlob(fill(this.options.tpl)));
          const t=document.createElement('canvas');t.width=t.height=256;
          const tg=t.getContext('2d',{willReadFrequently:true});tg.drawImage(im,0,0,256,256);
          try{
            const d=tg.getImageData(0,0,256,256),a=d.data;
            for(let i=0;i<a.length;i+=4){const m=Math.max(a[i],a[i+1],a[i+2]);if(m<12)a[i+3]=m<5?0:Math.round((m-5)/7*255)}
            tg.putImageData(d,0,0);
          }catch(e){}                                              // tile sem CORS: fica como veio
          g.drawImage(t,0,0);
        }catch(e){}
        done(null,c);
      })();
      return c;
    }
  });
  return new SatTiles('',{pane:'radar',className:'rlayer',opacity:0,fadeAnimation:false,updateWhenZooming:false,updateWhenIdle:true,keepBuffer:2,tpl:url,under,...opts});
};

/* (SAT_ID was a fixed layer; the satellite tab now picks the freshest product — see SAT_PREF) */

function loadLeaflet(){
 if(window.L){installFourCorners();return Promise.resolve()}
 return leafletP||(leafletP=Promise.all([
  new Promise((res,rej)=>{const c=document.createElement('link');c.rel='stylesheet';c.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';c.integrity='sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H';c.crossOrigin='anonymous';c.onload=res;c.onerror=rej;document.head.appendChild(c)}),
  new Promise((res,rej)=>{const s=document.createElement('script');s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';s.integrity='sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH';s.crossOrigin='anonymous';s.onload=res;s.onerror=rej;document.head.appendChild(s)})
 ]).then(installFourCorners).catch(e=>{leafletP=null;throw e}));
}

/* ===== Geo-referenciação por 4 cantos (instalado após o Leaflet carregar) ===== */
function solveHomography(src, dst){
  const A = [];
  for(let i=0;i<4;i++){
    const [x,y]=src[i], [X,Y]=dst[i];
    A.push([x,y,1,0,0,0,-x*X,-y*X,X]);
    A.push([0,0,0,x,y,1,-x*Y,-y*Y,Y]);
  }
  for(let i=0;i<8;i++){
    let piv=i;
    for(let r=i+1;r<8;r++) if(Math.abs(A[r][i])>Math.abs(A[piv][i])) piv=r;
    [A[i],A[piv]]=[A[piv],A[i]];
    const d=A[i][i]||1e-12;
    for(let c=i;c<9;c++) A[i][c]/=d;
    for(let r=0;r<8;r++){
      if(r===i) continue;
      const f=A[r][i];
      for(let c=i;c<9;c++) A[r][c]-=f*A[i][c];
    }
  }
  const h=A.map(r=>r[8]); h.push(1);
  return h;
}

function installFourCorners(){
  if(!window.L||L.ImageOverlay.FourCorners) return;
  L.ImageOverlay.FourCorners = L.Layer.extend({
    initialize(url, corners, options){
      this._url=url; this._corners=corners;
      L.setOptions(this, options);
    },
    onAdd(map){
      this._map=map;
      const img=this._image=document.createElement('img');
      img.src=this._url; img.alt='';
      img.className='leaflet-image-layer '+(this.options.className||'');
      Object.assign(img.style,{position:'absolute',transformOrigin:'0 0',pointerEvents:'none',opacity:this.options.opacity??0});
      (this.options.pane?map.getPane(this.options.pane):map.getPanes().overlayPane).appendChild(img);
      this._onMove=()=>this._reset();
      map.on('move zoom moveend zoomend resize', this._onMove);
      img.onload=()=>{ this._reset(); this.fire('load'); };
      img.onerror=()=>this.fire('error');
      this._reset();
      return this;
    },
    onRemove(map){
      map.off('move zoom moveend zoomend resize', this._onMove);
      if(this._image&&this._image.parentNode) this._image.parentNode.removeChild(this._image);
    },
    setOpacity(op){ this.options.opacity=op; if(this._image) this._image.style.opacity=op; return this; },
    _reset(){
      if(!this._map||!this._image) return;
      const map=this._map,c=this._corners,p=ll=>map.latLngToLayerPoint(ll);
      const nw=p(c.nw),ne=p(c.ne),sw=p(c.sw),se=p(c.se);
      const w=this._image.naturalWidth||1,h=this._image.naturalHeight||1;
      const m=solveHomography([[0,0],[w,0],[0,h],[w,h]],[[nw.x,nw.y],[ne.x,ne.y],[sw.x,sw.y],[se.x,se.y]]);
      this._image.style.width=w+'px'; this._image.style.height=h+'px';
      this._image.style.transform=`matrix3d(${m[0]},${m[3]},0,${m[6]}, ${m[1]},${m[4]},0,${m[7]}, 0,0,1,0, ${m[2]},${m[5]},0,1)`;
    }
  });
  L.imageOverlay.fourCorners=(url,corners,opts)=>new L.ImageOverlay.FourCorners(url,corners,opts);
}

function radarPane(){
 return`<div class="pane"><section class="card radar">
 <div class="rtop">
  <div class="sw" id="rsw">${RADAR_KINDS.map(([k,n])=>`<button data-rk="${k}" aria-pressed="${k==radarKind}">${n}</button>`).join('')}</div>
  <div class="sw rscope" id="rscope" role="group" aria-label="${tr('Scope')}">
    <button data-rs="pt" aria-pressed="${radarScope==='pt'}">${tr('Portugal')}</button>
    <button data-rs="global" aria-pressed="${radarScope==='global'}">${tr('World')}</button>
  </div>
  <div class="sw" id="rspag" role="group" aria-label="${T2('Contour level','Nível de contorno')}" hidden>
    <button type="button" data-sd="528" aria-pressed="false">528 dam</button>
    <button type="button" data-sd="552" aria-pressed="true">552 dam</button>
    <button type="button" data-sd="576" aria-pressed="false">576 dam</button>
  </div>
  <button type="button" class="pill dk rfront" id="rfront" aria-pressed="false" title="${T2('Detect fronts automatically from 850 hPa θe (indicative)','Detetar frentes automaticamente a partir do θe a 850 hPa (indicativo)')}">${T2('Fronts','Frentes')}</button>
  <span class="rnow" id="rnote"></span>
 </div>
 <div id="rmap" role="application" aria-label="${tr('Weather radar map')}">${tr('Loading map…')}</div>
 <div class="rctl"><button class="pill dk" id="rplay" aria-label="${tr('Pause')}">❚❚</button><button type="button" class="ncbtn" id="rnc" aria-pressed="false" aria-label="${tr('Rain nowcast (optical flow)')}" title="${tr('Extrapolate the radar 60 minutes with optical flow')}" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7.4V12l3 1.9"/></svg><span>${tr('Nowcast')}</span></button><input type="range" id="rsl" min="0" max="0" value="0" aria-label="${tr('Radar time')}"><span class="rtime" id="rtime"></span></div>
 <div class="rgfs" id="rgfs" hidden></div>
 <div class="rleg" id="rleg"><span>Light</span><i></i><span>Heavy</span></div>
 <div class="rleg rleg2" id="rleg2" hidden><span>Rain rate</span><span id="rlmin">— mm/h</span><i id="rlbar"></i><span id="rlmax">— mm/h</span><span id="rlsrc"></span></div>
  <div class="rleg rleg3" id="rleg3" hidden><span class="tunit" id="tunit">°C</span><div class="tscale"><div class="tbar" id="tbar"></div><div class="tticks" id="tticks"></div></div><a class="tsrc" href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a></div>
 <div class="rleg rfront-leg" id="rfrontLeg" hidden><span>${T2('Fronts','Frentes')}</span><i class="fw"></i><span>${T2('warm','quente')}</span><i class="fc"></i><span>${T2('cold','fria')}</span><span class="rfront-note">${T2('automatic detection — indicative','deteção automática — indicativo')}</span></div>
 <div class="rleg rleg4" id="rleg4" hidden><span>${T2('500 hPa geopotential','Geopotencial a 500 hPa')}</span><span class="sk"><span class="ln"></span>${T2('31 GEFS members','31 membros GEFS')}</span><span class="sk"><span class="ln mean"></span>${T2('ensemble mean','média do conjunto')}</span><span class="rfront-note">${T2('NOAA/NCEP GEFS · raw ensemble spread','NOAA/NCEP GEFS · dispersão bruta do conjunto')}</span></div>
 </section></div>`;
}
let frontOn=false,frontGrp=null,frontTok=0;
function frontStop(){
 frontTok++;if(frontGrp&&radarMap){try{radarMap.removeLayer(frontGrp)}catch(e){}}frontGrp=null;frontOn=false;
 const b=$('#rfront');if(b){b.setAttribute('aria-pressed','false');b.disabled=false}
 const l=$('#rfrontLeg');if(l)l.hidden=true;
}
async function frontReload(){
 if(!frontOn||!radarMap||typeof SkyAtm==='undefined'||!SkyAtm.synopticRegion)return;
 const tok=++frontTok,btn=$('#rfront');if(btn)btn.disabled=true;
 if(frontGrp){try{radarMap.removeLayer(frontGrp)}catch(e){}frontGrp=null}
 try{
  const m=await SkyAtm.manifest(),ageH=Math.max(0,(Date.now()-m.atmos.ts)/36e5),hr=tlOn()&&tlN?tlHr:0;
  const c=radarMap.getCenter(),b=radarMap.getBounds();
  const halfLat=Math.max(8,Math.min(20,Math.round((b.getNorth()-b.getSouth())/2)+2)),halfLon=Math.max(10,Math.min(24,Math.round((b.getEast()-b.getWest())/2)+2));
  const res=await SkyAtm.synopticRegion(c.lat,c.lng,ageH+hr,{halfLat,halfLon});
  if(tok!==frontTok||!frontOn||!radarMap)return;
  const pane=radarMap.getPane('fronts')||radarMap.createPane('fronts');pane.style.zIndex=256;pane.style.pointerEvents='none';
  frontGrp=L.layerGroup().addTo(radarMap);
  for(const fr of res.fronts){
   L.polyline(fr.points,{pane:'fronts',color:fr.type==='warm'?'#d0301f':'#1d5fd0',weight:2.4,opacity:.85,dashArray:'8 7',lineCap:'round',interactive:false,className:'frnt '+fr.type}).addTo(frontGrp);
  }
  const leg=$('#rfrontLeg');if(leg)leg.hidden=false;
  if(btn)btn.title=`${T2('Fronts','Frentes')}: ${res.fronts.length} · ${T2('automatic detection — indicative','deteção automática — indicativo')}`;
 }catch(e){console.warn('[Fronts]',e&&e.message)}
 finally{if(tok===frontTok&&$('#rfront'))$('#rfront').disabled=false}
}
function frontToggle(){
 if(frontOn){frontStop();return}
 frontOn=true;const b=$('#rfront');if(b)b.setAttribute('aria-pressed','true');
 frontReload();
}
function clearRadarLayers(){
  tempStop();
  isoStop();
  frontStop();
  spagStop();
  if(!radarMap)return;
  windTok++;   // cancela pedidos de vento a meio
  clearWindMarkers();
  radarMap.eachLayer(l=>{
    if(l.options && (l.options.pane === 'radar' || (l.options.className && l.options.className.includes('rlayer')))){
      try { radarMap.removeLayer(l); } catch(e){}
    }
  });
}

function radarStop(){
 radarWarmOff.forEach(([l,fn])=>{try{l.off('load',fn)}catch(e){}});radarWarmOff=[];
 radarTok++;clearTimeout(radarTimer);
 ncDrop();
 clearRadarLayers();
 tlReset();
  if(radarMap){try{radarMap.remove()}catch(e){}radarMap=null}
  radarKey='';
  radarLayers=[];radarFrames=[];
}


function radarBtn(){const b=$('#rplay');if(b){b.textContent=radarPlay?'❚❚':'▶';b.setAttribute('aria-label',radarPlay?'Pause':'Play')}}
/* A layer is ready to be shown when its tiles (or image overlay) have actually loaded.
   Tile layers track this with `_loading`; image overlays (nowcast/IPMA) expose `_image`. */
function radarLayerReady(l){
  if(!l)return true;
  if(l._loading)return false;
  if(l._image)return !!l._image.complete;
  return true;
}
function radarShow(i){
  if(!radarMap||!radarLayers.length||!$('#rtime'))return;
  radarIdx=i;
  const cur=radarLayers[i],op=(radarKind=='sat'||radarKind=='cloud'||OWM_KINDS[radarKind])?.95:.8;
  /* blocky step transition: no opacity crossfade and no overlap between frames. The old frame stays
     visible until the new one is ready, then both change in the same tick. */
  const hideOthers=()=>{if(radarIdx!==i||!radarMap)return;radarLayers.forEach((l,j)=>{if(j!==i)l.setOpacity(0)})};
  if(!radarMap.hasLayer(cur))cur.addTo(radarMap);
  if(!radarLayerReady(cur)){
    cur.setOpacity(0);
    const swap=()=>{if(radarIdx===i&&radarMap&&radarLayers[i]===cur){cur.setOpacity(op);hideOthers()}};
    cur.once('load',swap);
    if(cur._image)cur.once('error',swap);   // don't leave the previous frame stuck if the image fails
  }else{cur.setOpacity(op);hideOthers()}

  const f=radarFrames[i];$('#rsl').value=i;
  if(f.time){
    const d=new Date(f.time*1000),L=LOC();
    if(f.day){
      $('#rtime').innerHTML=`${d.toLocaleDateString(L,{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'})} · <em>${T2('daily','diário')}</em>`;
    }else{
      const m=Math.round((d-Date.now())/6e4),t=m>720?d.toLocaleString(L,{weekday:'short',hour:'numeric',minute:'2-digit'}):d.toLocaleTimeString(L,{hour:'numeric',minute:'2-digit'});
      const tail=f.fc?`<em>${T2('forecast','previsão')}</em> +${ccAhead(Math.max(m,0))}`:m>-3?T2('now','agora'):m<-90?T2(`${(-m/60).toFixed(1)} h ago`,`há ${(-m/60).toFixed(1)} h`):T2(`${-m} min ago`,`há ${-m} min`);
      $('#rtime').innerHTML=`${t} · ${tail}`;
    }
  }
}
function radarBuffering(b){const t=$('#rtime');if(t)t.classList.toggle('buf',b)}

function radarTick(){
  clearTimeout(radarTimer);radarBuffering(false);
  if(!radarPlay||radarFrames.length<2)return;
  const n=radarFrames.length,layers=radarLayers,step=radarKind=='sat'?900:650;
  const advance=t0=>{
    if(layers!==radarLayers||!radarPlay)return;
    const nx=(radarIdx+1)%n,l=layers[nx];
    if(l&&!radarLayerReady(l)&&performance.now()-t0<5000){      // frame seguinte ainda a carregar: espera (máx. 5 s)
      radarBuffering(true);
      radarTimer=setTimeout(()=>advance(t0),150);
      return;
    }
    radarShow(nx);radarTick();
  };
  radarTimer=setTimeout(()=>advance(performance.now()),radarIdx==n-1?1800:step);
}

/* pré-carrega todas as frames: ficam no mapa com opacidade 0 */
let radarWarmOff=[];
function radarWarm(){
  radarWarmOff.forEach(([l,fn])=>{try{l.off('load',fn)}catch(e){}});radarWarmOff=[];
  const layers=radarLayers,n=layers.length,note=$('#rnote');
  if(!radarMap||n<2||!note)return;
  const base=note.textContent;
  const upd=()=>{
    if(layers!==radarLayers||!note.isConnected)return;
    const rdy=layers.filter(l=>!l._loading).length;
    note.textContent=rdy<n?`Loading frames ${rdy}/${n}…`:base;
  };
  for(let k=0;k<n;k++){
    const l=layers[(radarIdx+k)%n];                     // começa na frame atual
    l.on('load',upd);radarWarmOff.push([l,upd]);
    const add=()=>{if(layers!==radarLayers||!radarMap)return;if(!radarMap.hasLayer(l)){l.setOpacity(0);l.addTo(radarMap)}};
    if(k===0)add();else setTimeout(add,k*450);          // uma frame de cada vez, não 6 de uma vez
  }
  upd();
}
async function radarInit(){
  const sig=place?place.lat.toFixed(4)+','+place.lon.toFixed(4)+'|'+radarScope:'';
  /* Idempotent: if the map already exists for the same location+scope, don't destroy
     and rebuild it. render() re-runs the radar init on every refresh/tab switch;
     rebuilding here caused an intermittent full reload while in City View. */
  if(radarMap&&radarKey===sig)return;
  const tok=++radarTok;
  try{await loadLeaflet()}catch(e){const m=$('#rmap');if(m)m.textContent=tr('The map library couldn’t load. Check your connection.');return}
  if(tok!==radarTok||!$('#rmap'))return;
  $('#rmap').textContent='';
  if(radarMap){try{radarMap.remove()}catch(e){}radarMap=null}
  radarKey=sig;
 const rmapEl=$('#rmap');if(rmapEl&&rmapEl._leaflet_id)delete rmapEl._leaflet_id;
const isPT = radarScope === 'pt';
const mapOpts = isPT
 ? { center:[place.lat,place.lon], zoom:7, minZoom:6, maxZoom:11, maxBounds:[[36.0,-10.8],[42.8,-5.4]], maxBoundsViscosity:1.0 }
 : { center:[place.lat,place.lon], zoom:6, minZoom:3, maxZoom:9, maxBounds:[[-85,-180],[85,180]], maxBoundsViscosity:1.0 };
 radarMap=L.map('rmap',{scrollWheelZoom:false,fadeAnimation:false,...mapOpts});
 radarMap.createPane('radar').style.zIndex=250;
 const lp=radarMap.createPane('labels');lp.style.zIndex=260;lp.style.pointerEvents='none';
 const MAP_KEY='cb1_4644_2_e1ddc0590e0bf3595329dba5';
 L.tileLayer(`https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${MAP_KEY}`,{maxZoom:19,fadeAnimation:false}).addTo(radarMap);
 const att = radarScope === 'pt'
   ? '© <a href="https://www.openstreetmap.org/copyright">OSM</a> · © <a href="https://carto.com/">CARTO</a> · rain <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a> · wind/clouds <a href="https://openweathermap.org/">OpenWeatherMap</a> · sat <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>'
   : '© <a href="https://www.openstreetmap.org/copyright">OSM</a> · © <a href="https://carto.com/">CARTO</a> · rain <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a> · wind/clouds <a href="https://openweathermap.org/">OpenWeatherMap</a> · sat <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>';
 radarMap.attributionControl.addAttribution(att);
  radarMap.attributionControl.addAttribution(T2('temp <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (CC BY 4.0)','temp <a href="https://open-meteo.com/" target="_blank" rel="noopener">Dados meteorológicos por Open-Meteo.com</a> (CC BY 4.0)'));
  radarMap.attributionControl.addAttribution(T2('wind, temp &amp; isobars <a href="https://www.nco.ncep.noaa.gov/pmb/products/gfs/" target="_blank" rel="noopener">NOAA/NCEP GFS</a>','vento, temperatura e isóbaras <a href="https://www.nco.ncep.noaa.gov/pmb/products/gfs/" target="_blank" rel="noopener">NOAA/NCEP GFS</a>'));
 L.marker([place.lat,place.lon],{keyboard:false,icon:L.divIcon({className:'rpin',html:'<i></i>',iconSize:[18,18]})}).addTo(radarMap);
 radarMap.on('click focus',()=>radarMap.scrollWheelZoom.enable());
 radarMap.on('mouseout',()=>radarMap.scrollWheelZoom.disable());
 setTimeout(()=>radarMap&&radarMap.invalidateSize(),250);

 $('#rsw').onclick=e=>{const b=e.target.closest('[data-rk]');if(b&&b.dataset.rk!=radarKind)radarLoadKind(b.dataset.rk)};
 $('#rscope').onclick=e=>{
   const b=e.target.closest('[data-rs]');
   if(!b||b.dataset.rs===radarScope)return;
   radarScope=b.dataset.rs;
   lsSet('radarScope',radarScope);
   $$('#rscope button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.rs===radarScope));
   radarStop();
   radarInit().catch(()=>{});
 };
 $('#rplay').onclick=()=>{if((tlOn()||radarKind==='h500')&&tlN){tlPlayToggle();return}radarKick();radarPlay=!radarPlay;radarBtn();radarTick()};
 $('#rsl').oninput=e=>{if(radarKind==='h500'&&spagActive){tlPlaying=false;tlPlayId++;radarPlay=false;radarBtn();spagSet(+e.target.value);return}if(tlOn()&&tlN){tlPlaying=false;tlPlayId++;radarPlay=false;radarBtn();tlSet(e.target.value);return}radarKick();radarPlay=false;radarBtn();clearTimeout(radarTimer);radarShow(+e.target.value)};
 const rnc=$('#rnc');if(rnc)rnc.onclick=ncToggle;
 const rfront=$('#rfront');if(rfront)rfront.onclick=frontToggle;
 const rspag=$('#rspag');if(rspag)rspag.onclick=e=>{const b=e.target.closest('[data-sd]');if(!b)return;const lv=+b.dataset.sd;if(!lv||lv===spagLev)return;spagLev=lv;$$('#rspag button').forEach(x=>x.setAttribute('aria-pressed',+x.dataset.sd===spagLev));if(radarKind==='h500'&&spagActive)spagApply()};
 radarMap.on('moveend',()=>{                                        // saiu da área do nowcast: volta ao radar
  if(!ncPrev||!ncRes)return;
  const c=radarMap.getCenter(),b=ncRes.llBounds;
  if(c.lat<b[0][0]||c.lat>b[1][0]||c.lng<b[0][1]||c.lng>b[1][1])ncOff();
 });
 radarBtn();
 radarLoadKind(radarKind);
}
const satCache={};
const satURL=(id,j,t)=>{
  const ts=j.stepMs>=864e5?new Date(t).toISOString().slice(0,10):new Date(t).toISOString().slice(0,19)+'Z';   // daily layers use YYYY-MM-DD
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${id}/default/${ts}/${j.tms}/{z}/{y}/{x}.${j.ext}`;
};
async function satInfo(id){
  const c=satCache[id];
  if(c&&Date.now()-c.at<6e5)return c.v;
  let v;
  try{
    const r=await fetch(WORKER+'/gibs-latest?id='+id);
    if(!r.ok)throw new Error('HTTP '+r.status);
    v=await r.json();
    if(!v.found||!v.end||!v.stepMs||!v.tms)throw new Error('layer not found');
  }catch(e){
    console.warn('[SAT] worker lookup failed, using defaults:',e.message);
    v={found:true,fallback:true,end:new Date().toISOString(),start:new Date(Date.now()-30*864e5).toISOString(),
       stepMs:864e5,tms:'GoogleMapsCompatible_Level9',ext:'jpg'};
  }
  satCache[id]={at:Date.now(),v};return v;
}



async function radarLoadKind(k){
  if(!radarMap)return;
  if(place) radarMap.setView([place.lat, place.lon], radarMap.getZoom(), {animate:false});
  const tok=radarTok,kt=++radarKT;
  const stale=()=>tok!==radarTok||kt!==radarKT||!radarMap;
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');

  clearTimeout(radarTimer);
  ncDrop();
  clearRadarLayers();
  tlReset();
  radarLayers=[];radarFrames=[];radarLazy=false;
  radarKind=k;
  $$('#rsw button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.rk==k));
  ccSwitchEnsure();
  radarPlay=!still;radarBtn();
  note.textContent='';$('#rtime').textContent='';

  const isPT = radarScope==='pt';
  $('#rmap').classList.toggle('cloudy',k==='cloud'||k==='wind');
  $('#rleg').hidden = k!=='wind';
  $('#rleg2').hidden = k!=='rain';
  $('#rleg3').hidden = k!=='temp';
  $('#rleg4').hidden = k!=='h500';
  $('#rspag').hidden = k!=='h500';
  if(ISO_KINDS.includes(k)) isoStart();

  try{
    if(k==='rain')    return loadRainGlobal(stale);
    if(k==='wind')    return loadWind(stale);
    if(k==='cloud')   return loadCloud(stale,isPT);
    if(k==='temp')    return loadTemp(stale);
    if(k==='h500')    return spagStart(stale);
    if(k==='sat')     return loadSat(stale);
  }catch(e){
    console.warn('[Radar]',k,e.message);
    if(!stale()&&note)note.textContent=tr('Layer unavailable right now.');
  }
}

/* ---- Rain: IPMA (PT) ---- */
async function loadRainPT(stale){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  sl.disabled=true;pl.disabled=true;
  note.textContent=tr('Loading IPMA radar…');
  const frames=await ipmaRadarFrames();
  if(stale())return;
  if(!frames||!frames.length){note.textContent=tr('IPMA radar unavailable right now.');return}
  await ipmaResolvePrefix(frames[0].path);
  const sliced=frames.slice(-12);
  const IPMA_CORNERS = {
    nw:[43.705, -12.345], ne:[43.066, -6.279],
    sw:[35.953, -12.986], se:[36.097, -5.948]
  };
  radarLayers=sliced.map(f=>L.imageOverlay.fourCorners(ipmaRadarURL(f.path), IPMA_CORNERS, {opacity:0,pane:'radar',className:'rlayer'}));
  radarFrames=sliced.map(f=>({time:f.time/1000,fc:false}));
  sl.disabled=false;pl.disabled=false;sl.max=radarFrames.length-1;
  note.textContent=tr('IPMA radar · 5 min resolution · Portugal');
  $('#rlmin').textContent=rateS(.1);
  $('#rlmax').textContent='> '+rateS(30);
  $('#rlbar').style.background='linear-gradient(90deg,#c8e6c9,#81c784,#4caf50,#ffeb3b,#ff9800,#f44336,#9c27b0)';
  $('#rlsrc').textContent='IPMA · 5 min';
  radarShow(0);radarWarm();radarBtn();radarTick();
}

/* ---- Rain: RainViewer (global) ---- */
/* weather-maps.json via worker (/rv/meta): cache de borda de 60 s e cópia antiga se o RainViewer falhar; null → método antigo */
async function rvViaWorker(){
  try{
    const r=await fetch(WORKER+'/rv/meta',{signal:AbortSignal.timeout(10000)});
    if(!r.ok)return null;
    const j=await r.json(),past=(j.radar&&j.radar.past)||[];
    if(!j.host||!past.length)return null;
    return {host:j.host,all:past.map(f=>({time:f.time*1000,path:f.path,fc:false}))};
  }catch(e){return null}
}
async function loadRainGlobal(stale){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  sl.disabled=true;pl.disabled=true;
  note.textContent=tr('Loading RainViewer…');
  const rv=(await rvViaWorker())||(await rainViewerLoad());
  if(stale())return;
  if(!rv||!rv.all.length){note.textContent=tr('RainViewer unavailable right now.');return}
  const frames=rv.all.slice(-6);
  radarFrames=frames.map(f=>({time:f.time/1000,fc:!!f.fc}));
  if(typeof progOn==='function'&&progOn())console.info('[RainViewer] host=%s first-path=%s tile=%s',
    rv.host, frames[0].path,
    rainViewerTileURL(rv.host, frames[0].path, 2, '0_0'));
  radarLayers=frames.map(f=>mkLayer(`${WORKER}/rv/${f.path.split('/').pop()}/256/{z}/{x}/{y}/2/0_0.png`,{maxNativeZoom:7,maxZoom:radarScope==='pt'?11:9}));
  sl.disabled=false;pl.disabled=false;sl.max=frames.length-1;
  note.textContent=tr('RainViewer · 10 min · past 2 h')+(radarScope==='pt'?' · Portugal':' · Global');
  $('#rlmin').textContent=rateS(.1);
  $('#rlmax').textContent='> '+rateS(50);
  $('#rlbar').style.background='linear-gradient(90deg,#88ddee,#36bae5,#00a3e0,#007fb4,#005588,#c2b482,#cec087,#ffee00,#ffd200,#ffaa00,#ff8100,#ff4400)';
  $('#rlsrc').textContent=tr(NC_SRC);                                    // rodapé: há nowcast + previsão LK
  const nb=$('#rnc');if(nb){nb.hidden=false;nb.disabled=false;nb.title=tr(NC_TITLE)}
  ncEngineLoad().catch(()=>{});                                     // deixa o motor pronto para o 1.º clique
  radarShow(0);radarWarm();radarBtn();radarTick();
}

/* ---- Nowcast: extrapola o radar com fluxo ótico (Lucas-Kanade) ---- */
/* A matemática vive no worker (nowcast_worker.js) e o motor de dados em nowcast.js. Aqui só há camada,
   estados do botão e conversa com o mapa. As 6 frames de previsão (+10 … +60 min) são canvases locais,
   por isso entram no mapa como qualquer outra camada e o slider/play existentes funcionam sem alterações. */
let ncRes=null,ncLayers=[],ncUrls=[],ncPrev=null,ncTok=0,ncBusy=false,ncCellLayer=null;
function ncCellsDrop(){if(ncCellLayer){try{ncCellLayer.remove()}catch(e){}ncCellLayer=null}}
function ncDrawCells(res){
 ncCellsDrop();
 if(!radarMap||!res||!res.tracks||!res.tracks.length)return;
 const g=L.layerGroup().addTo(radarMap);ncCellLayer=g;
 for(const t of res.tracks){
  if(!(t.hits>=2))continue;
  const ll=NC.latLngOf(res,t.cx,t.cy);
  const col=t.peakDbz>=45?'#c0392b':t.peakDbz>=35?'#e67e22':'#2b6cb0';
  const kmPerPx=+res.kmPerPx>0?+res.kmPerPx:1;
  const rKm=Math.max(2,Math.sqrt(Math.max(1,t.area)/Math.PI)*2*kmPerPx);   // L0 px → km (S px = 2×L0)
  const marker=L.circle(ll,{radius:rKm*1000,color:col,weight:2,fillColor:col,fillOpacity:.18,interactive:true});
  const step=15/(+res.dtMin>0?+res.dtMin:10);                             // 15-min motion arrow
  const ll2=NC.latLngOf(res,t.cx+t.vx*step,t.cy+t.vy*step);
  const line=L.polyline([ll,ll2],{color:col,weight:2,opacity:.75,dashArray:'4 4',interactive:false});
  const eta=t.etaMin>=0?T2(' · ~'+Math.round(t.etaMin)+' min',' · ~'+Math.round(t.etaMin)+' min'):'';
  const label='#'+t.id+' · '+Math.round(t.peakDbz)+' dBZ'+eta;
  marker.bindTooltip(label,{direction:'top',className:'nc-cell-tip'});
  g.addLayer(line);g.addLayer(marker);
 }
}

/* O motor tem de estar carregado. Se o index.html não tiver a tag (acontece), carrega-se daqui:
   o caminho sai do próprio radar.js, por isso vale em js/ ou na raiz, sem tocar no index. */
const RADAR_SELF=(document.currentScript&&document.currentScript.src)||'';
let ncEngineP=null;
function ncEngineLoad(){
 if(typeof NC!=='undefined')return Promise.resolve(true);
 if(ncEngineP)return ncEngineP;
 ncEngineP=new Promise(res=>{
  let dir='js/';
  try{if(RADAR_SELF)dir=new URL('.',RADAR_SELF).href}catch(e){}
  const s=document.createElement('script');
  s.src=dir+'nowcast.js';s.async=true;
  s.onload=()=>res(typeof NC!=='undefined');
  s.onerror=()=>{ncEngineP=null;res(false)};
  document.head.appendChild(s);
 });
 return ncEngineP;
}

function ncZoom(){const z=radarMap?radarMap.getZoom():7;return Math.max(6,Math.min(7,Math.round(z)))}
/* o mosaico tem de cobrir o que se vê: 2–4 tiles por lado, no zoom que couber */
function ncFit(){
 try{return NC.fit(radarMap.getBounds())}catch(e){return {z:ncZoom(),grid:3}}
}
function ncCompass(d){
 const a=LANG=='pt'?['N','NNE','NE','ENE','L','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO']
                   :['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
 return a[Math.round(((d%360)+360)%360/22.5)%16];
}
/* só para o tooltip: o rodapé do card fica com a etiqueta fixa e curta */
const NC_SRC='RainViewer · nowcast Lucas–Kanade +60 min';
const NC_TITLE='Extrapolate the radar 60 minutes with optical flow (Lucas–Kanade)';
function ncTip(res){
 const sk=res.skill,csi=sk&&sk.t15?sk.t15.csi:null,per=sk&&sk.p15?sk.p15.csi:null;
 const bits=[T2('Rain nowcast: Lucas–Kanade optical flow, 60 min ahead','Nowcast de chuva: fluxo ótico Lucas–Kanade, 60 min à frente')];
 bits.push(res.damp<0.05?T2('motion not stable — field held','movimento instável — campo parado')
  :Math.round(res.speed)+' km/h '+ncCompass(res.bearing));
 if(res.nObj>0)bits.push(res.nObj+' '+T2('cells','células'));
 const g=res.objGF||0;
 if(Math.abs(g)>0.004)bits.push(T2('area ','área ')+(g>0?'+':'')+Math.round((Math.exp(g*6)-1)*100)+'%/h');
 if(csi!=null)bits.push('CSI '+csi.toFixed(2)+(per!=null?' / '+per.toFixed(2):''));
 return bits.join(' · ');
}
function ncDrop(){                                                    // esquece tudo (mudança de camada/aba)
 ncTok++;
 ncCellsDrop();
 if(radarMap)ncLayers.forEach(l=>{try{radarMap.removeLayer(l)}catch(e){}});
 ncUrls.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}});
 ncLayers=[];ncUrls=[];ncPrev=null;ncRes=null;ncBusy=false;
 const b=$('#rnc');if(b){b.disabled=false;b.setAttribute('aria-pressed','false');b.hidden=true}
}
function ncOff(){                                                     // volta às observações, mantém o botão
 if(!ncPrev)return;
 ncTok++;
 ncCellsDrop();
 ncLayers.forEach(l=>{try{radarMap.removeLayer(l)}catch(e){}});
 ncUrls.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}});
 radarLayers=ncPrev.layers;radarFrames=ncPrev.frames;
 const sl=$('#rsl');if(sl){sl.max=ncPrev.max;sl.value=ncPrev.idx}
 const b=$('#rnc');if(b){b.setAttribute('aria-pressed','false');b.disabled=false}
 radarShow(ncPrev.idx);radarPlay=false;radarBtn();
 if($('#rnote'))$('#rnote').textContent=ncPrev.note;
 if($('#rlsrc'))$('#rlsrc').textContent=tr(NC_SRC);
 const b2=$('#rnc');if(b2)b2.title=NC_TITLE;
 ncPrev=null;ncRes=null;ncLayers=[];ncUrls=[];ncBusy=false;
}
async function ncToggle(){
 if(ncBusy||!radarMap||radarKind!=='rain')return;
 if(ncPrev){ncOff();return}
 const tok=++ncTok,btn=$('#rnc'),note=$('#rnote'),sl=$('#rsl'),prevNote=note?note.textContent:'';
 ncBusy=true;if(btn){btn.disabled=true;btn.setAttribute('aria-pressed','true')}
 /* o motor pode ainda não estar cá: carrega-se agora, sem depender do index.html */
 if(typeof NC==='undefined'&&note)note.textContent=T2('Loading the nowcast engine…','A carregar o motor do nowcast…');
  let engineReady=false;try{engineReady=await ncEngineLoad()}catch(e){}
 if(!engineReady||tok!==ncTok){
  if(tok===ncTok){if(note)note.textContent=T2('Nowcast engine unavailable (js/nowcast.js).','Motor do nowcast indisponível (js/nowcast.js).');
   if(btn){btn.setAttribute('aria-pressed','false');btn.disabled=false}}
  ncBusy=false;return;
 }
  const cc=radarMap.getCenter(), badC=!cc||!isFinite(cc.lat)||!isFinite(cc.lng)||(cc.lat===0&&cc.lng===0), c=badC?{lat:place.lat,lng:place.lon}:{lat:cc.lat,lng:cc.lng}, geom=ncFit();
 const stage=(s,a,b)=>{
  if(tok!==ncTok||!note)return;
  note.textContent=s==='tiles'?T2('Loading radar frames','A carregar imagens de radar')+' '+a+'/'+b+'…'
   :s==='flow'?T2('Tracking rain cells…','A seguir as células de chuva…')
   :T2('Loading radar frames…','A carregar imagens de radar…');
 };
 stage('frames');
  try{
    const pl=place&&isFinite(place.lat)&&isFinite(place.lon)?{lat:place.lat,lon:place.lon}:c;
    let res=await NC.forecast({lat:c.lat,lon:c.lng,alertLat:pl.lat,alertLon:pl.lon,grid:geom.grid,z:geom.z,horizon:6,verify:true,paint:true,onStage:stage});
    if(tok!==ncTok||!radarMap)return;
    /* a small phone patch can miss rain at the edges of the view (or the newest frame is dry while an
       older frame still shows rain) — retry once over a wider area before giving up */
    if(!res.ok&&res.why==='dry'){
      res=await NC.forecast({lat:c.lat,lon:c.lng,alertLat:pl.lat,alertLon:pl.lon,grid:Math.min(4,geom.grid+1),z:Math.max(5,geom.z-1),horizon:6,verify:true,paint:true,onStage:stage});
      if(tok!==ncTok||!radarMap)return;
    }
    if(!res.ok){
   if(note)note.textContent=res.why==='dry'?T2('No rain around here to extrapolate.','Sem chuva aqui para extrapolar.')
    :T2('Not enough texture to track the rain.','Textura insuficiente para seguir a chuva.');
   if(btn){btn.setAttribute('aria-pressed','false');btn.disabled=false}
   ncBusy=false;return;
  }
  const urls=[],layers=[],nframes=[];
  for(let i=0;i<res.steps.length;i++){
   const url=await NC.frameURL(res,i);
   if(!url)continue;
   urls.push(url);
   nframes.push({time:res.steps[i].time,fc:i>0});
   layers.push(L.imageOverlay(url,res.llBounds,{pane:'radar',opacity:0,interactive:false,className:'rlayer ncfc'}));
  }
  if(!layers.length)throw new Error('could not rasterise the forecast frames');
  if(tok!==ncTok||!radarMap){urls.forEach(u=>{try{URL.revokeObjectURL(u)}catch(e){}});return}
  ncPrev={layers:radarLayers,frames:radarFrames,idx:radarIdx,max:sl?sl.max:0,note:prevNote};
  ncRes=res;ncLayers=layers;ncUrls=urls;
  radarLayers.forEach(l=>{try{l.setOpacity(0)}catch(e){}});           // as observações saem de baixo do nowcast
  radarLayers=layers;radarFrames=nframes;
  layers.forEach(l=>{l.setOpacity(0);l.addTo(radarMap)});
  if(sl){sl.max=layers.length-1;sl.value=0;sl.disabled=false}
  radarPlay=false;radarBtn();radarShow(0);
  ncDrawCells(res);
  if(window.SkyStormAlerts){try{SkyStormAlerts.notify(res)}catch(e){}}
  if(note)note.textContent=prevNote;                               // a nota fica como estava: sem bloco de texto
  if(btn)btn.title=ncTip(res);
  if($('#rlsrc'))$('#rlsrc').textContent=tr(NC_SRC);
 }catch(e){
  console.warn('[Nowcast]',e.message);
  if(tok===ncTok&&note)note.textContent=T2('Nowcast unavailable right now.','Nowcast indisponível neste momento.');
  const b=$('#rnc');if(b)b.setAttribute('aria-pressed','false');
 }finally{
  ncBusy=false;
  if(tok===ncTok){const b=$('#rnc');if(b)b.disabled=false}
 }
}

/* ---- Wind (OpenWeatherMap + ECMWF particles) ---- */
async function loadWind(stale){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  const ow=OWM_KINDS.wind,isPT=radarScope==='pt';
  sl.disabled=true;pl.disabled=true;
  if(stale())return;
  radarLayers=[];                                                  // a cor do vento é desenhada por windColour() (sem tiles do OpenWeatherMap)
  radarFrames=[{}];sl.max=0;
  note.textContent=tr(ow.note)+(isPT?' · Portugal':' · Global');
  $('#rtime').textContent='Current';
  $('#rleg').innerHTML=`<span>${ow.lo()}</span><i style="background:${ow.grad}"></i><span>${ow.hi()}</span><span style="margin-left:8px;font-size:10px;opacity:.7">NOAA GFS</span>`;
  $('#rleg').hidden=false;
  radarShow(0);radarBtn();
  requestAnimationFrame(()=>requestAnimationFrame(updateWindVectors));
  tlBarInit(stale);                                                // M2: barra de tempo (sem atmos fica desativada)
}

/* ============ Clouds · modelo GFS (WebGL) + satélite observado (NASA GIBS) ============
   Dois modos, escolhidos por um interruptor por baixo do âmbito (PT/Global):
   • Modelo  · tiles próprios do GFS (PYTHON/gfs_clouds.py → Supabase → worker /gfs/clouds, /gfs/c/…). Cobertura baixa/média/alta/total
               de 3 em 3 h até +72 h, interpolada no tempo e desenhada num único canvas WebGL: o campo de 0,5° ganha detalhe por ruído
               fractal (mais oitavas ao aproximar), sombra projetada e relevo. O ruído é só cosmético: a cobertura em cada ponto é a do modelo.
   • Observado · satélites geoestacionários do NASA GIBS (GOES-Leste, GOES-Oeste, Himawari), infravermelho colorido (topos frios = altos),
               com GeoColor como alternativa. Cada tile escolhe o satélite mais próximo, por isso o mapa-múndi vira um mosaico.
               O GIBS não tem Meteosat: a Europa a leste de ~6° E, África e o Índico ficam sem cobertura (o mapa-base aparece). */
let cloudSrc=lsGet('cloudSrc')==='sat'?'sat':'gfs',radarLazy=false;
const radarKick=()=>{if(radarLazy){radarLazy=false;radarWarm()}};
const ccAhead=m=>m<120?m+' min':m<2880?Math.round(m/60)+' h':(m/1440).toFixed(1)+' d';

const CC_VS='attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const CC_FS=`precision highp float;
uniform vec2 uSize;
uniform float uScale;
uniform vec2 uCenter;
uniform float uWorld;
uniform vec2 uTex;
uniform sampler2D uA;
uniform sampler2D uB;
uniform float uMix;
uniform float uHrs;
uniform float uOpacity;
const float PI = 3.14159265;
const float F0 = 0.22;
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vnoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
}
float fbm(vec2 p,float pxCycle){
  float s=0.,w=0.,a=1.,wl=pxCycle;
  for(int i=0;i<8;i++){
    float fade=smoothstep(1.5,6.,wl);
    s+=a*fade*vnoise(p);w+=a*fade;
    p=p*2.03+vec2(7.1,3.7);a*=.5;wl*=.5;
  }
  return s/max(w,1e-3);
}
float loOf(float c){
  if(c<.1)return mix(1.1,.75,c/.1);
  if(c<.25)return mix(.75,.58,(c-.1)/.15);
  if(c<.5)return mix(.58,.36,(c-.25)/.25);
  if(c<.75)return mix(.36,.15,(c-.5)/.25);
  if(c<.9)return mix(.15,-.02,(c-.75)/.15);
  return mix(-.02,-.3,(c-.9)/.1);
}
float dens(float c,float n){
  n=clamp((n-.5)*2.1+.5,0.,1.);
  float lo=loOf(c);
  return smoothstep(lo,lo+.26,n);
}
void over(inout vec3 rgb,inout float a,vec3 col,float al){rgb=col*al+rgb*(1.-al);a=al+a*(1.-al);}
void main(){
  vec2 px=vec2(gl_FragCoord.x/uScale,uSize.y-gl_FragCoord.y/uScale);
  vec2 w=uCenter+px-.5*uSize;
  float ny=clamp(PI*(1.-2.*w.y/uWorld),-3.1,3.1);
  float lat=degrees(atan(.5*(exp(ny)-exp(-ny))));
  float lon=w.x/uWorld*360.-180.;
  float lon360=mod(lon+360.,360.);
  vec2 uv=vec2(lon360/360.*(uTex.x-1.)/uTex.x+.5/uTex.x,(90.-lat)/180.*(uTex.y-1.)/uTex.y+.5/uTex.y);
  vec4 c=clamp(mix(texture2D(uA,uv),texture2D(uB,uv),uMix)*2.55,0.,1.);
  float comb=1.-(1.-c.r)*(1.-c.g)*(1.-c.b);
  vec3 cov=c.rgb*clamp(c.a/max(comb,.02),0.,1.);
  if(max(cov.r,max(cov.g,cov.b))<.004){gl_FragColor=vec4(0.);return;}
  float cl=cos(radians(lat));
  vec2 q=vec2((lon-uHrs*.30)*cl,lat)*F0;
  float pxCycle=(1./F0)*(uWorld/360.);
  float degPx=360./uWorld*F0;
  vec2 qL=q,qM=q*1.15+vec2(17.3,5.1),qH=vec2(q.x*.42,q.y*1.1)+vec2(41.7,23.9);
  float nL=fbm(qL,pxCycle),nM=fbm(qM,pxCycle*.87),nH=fbm(qH,pxCycle*2.3);
  float dL=dens(cov.r,nL)*.94,dM=dens(cov.g,nM)*.86,dH=dens(cov.b,nH)*.62;
  float nLl=fbm(qL+vec2(-1.,1.)*degPx*7.,pxCycle);
  float lit=clamp(.5+(nL-nLl)*4.,0.,1.);
  float shade=mix(.74,1.,lit)*mix(.86,1.,smoothstep(.3,.8,nL));
  vec2 so=vec2(6.*cl,-8.)*degPx;
  float sL=dens(cov.r,fbm(qL+so,pxCycle))*.94,sM=dens(cov.g,fbm(qM+so,pxCycle*.87))*.86;
  float sh=clamp(max(sL,sM),0.,1.)*.24;
  vec3 rgb=vec3(0.);float a=sh;
  over(rgb,a,vec3(.88,.91,.96)*shade,dL);
  over(rgb,a,vec3(.94,.95,.98)*mix(.86,1.,lit)*mix(.9,1.,smoothstep(.3,.8,nM)),dM);
  over(rgb,a,vec3(1.,.985,.99),dH);
  gl_FragColor=vec4(rgb,a)*uOpacity;
}`;

const CloudGL={
  n:0,map:null,cv:null,gl:null,u:{},cur:null,ok:null,lost:false,scale:.65,
  init(){
    if(this.gl)return !this.lost;
    if(this.ok===false)return false;
    try{
      const cv=document.createElement('canvas');
      cv.className='rcloudgl';cv.setAttribute('role','presentation');
      cv.style.cssText='position:absolute;left:0;top:0;pointer-events:none';
      const gl=cv.getContext('webgl',{premultipliedAlpha:true,alpha:true,antialias:false,depth:false,stencil:false});
      if(!gl)throw new Error('sem WebGL');
      const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(o));return o};
      const pr=gl.createProgram();
      gl.attachShader(pr,sh(gl.VERTEX_SHADER,CC_VS));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,CC_FS));gl.linkProgram(pr);
      if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
      const loc=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
      for(const n of ['uSize','uScale','uCenter','uWorld','uTex','uA','uB','uMix','uHrs','uOpacity'])this.u[n]=gl.getUniformLocation(pr,n);
      gl.uniform1i(this.u.uA,0);gl.uniform1i(this.u.uB,1);
      cv.addEventListener('webglcontextlost',e=>{e.preventDefault();this.lost=true});
      this.cv=cv;this.gl=gl;this.ok=true;return true;
    }catch(e){console.warn('[CloudGL]',e.message);this.ok=false;return false}
  },
  tex(f){
    const gl=this.gl;if(f.tex)return f.tex;
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,f.W,f.H,0,gl.RGBA,gl.UNSIGNED_BYTE,f.px);
    return f.tex=t;
  },
  free(f){if(f&&f.tex&&this.gl&&!this.lost){this.gl.deleteTexture(f.tex)}if(f)f.tex=null},
  attach(map){
    if(this.map===map){this.n++;return}
    if(this.map)this.detachAll();
    this.map=map;this.n=1;
    map.getPane('radar').appendChild(this.cv);
    this._h=()=>this.draw();
    this._zs=()=>{this.cv.style.visibility='hidden'};
    this._ze=()=>{this.cv.style.visibility='visible';this.draw()};
    map.on('move zoom resize viewreset',this._h);map.on('zoomstart',this._zs);map.on('zoomend',this._ze);
  },
  release(map){if(this.map!==map)return;if(--this.n<=0)this.detachAll()},
  detachAll(){
    const m=this.map;
    if(m){try{m.off('move zoom resize viewreset',this._h);m.off('zoomstart',this._zs);m.off('zoomend',this._ze)}catch(e){}}
    if(this.cv&&this.cv.parentNode)this.cv.parentNode.removeChild(this.cv);
    this.map=null;this.n=0;this.cur=null;
  },
  draw(){
    const m=this.map,c=this.cur,gl=this.gl;
    if(!m||!c||!c._ready||this.lost||!gl)return;
    const sz=m.getSize(),z=m.getZoom(),cw=Math.max(2,Math.round(sz.x*this.scale)),ch=Math.max(2,Math.round(sz.y*this.scale));
    if(this.cv.width!==cw||this.cv.height!==ch){this.cv.width=cw;this.cv.height=ch}
    this.cv.style.width=sz.x+'px';this.cv.style.height=sz.y+'px';
    L.DomUtil.setPosition(this.cv,m.containerPointToLayerPoint([0,0]));
    const world=256*Math.pow(2,z),cp=m.project(m.getCenter(),z),u=this.u;
    gl.viewport(0,0,cw,ch);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.tex(c._A));
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.tex(c._B));
    gl.uniform2f(u.uSize,sz.x,sz.y);gl.uniform1f(u.uScale,cw/sz.x);gl.uniform2f(u.uCenter,cp.x,cp.y);gl.uniform1f(u.uWorld,world);
    gl.uniform2f(u.uTex,c._A.W,c._A.H);gl.uniform1f(u.uMix,c._b.mix);gl.uniform1f(u.uHrs,c._h);gl.uniform1f(u.uOpacity,c._op||.95);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
};

/* manifesto + campos (um ficheiro de ~0,3 MB por hora de previsão; só se descarrega o que se vê, mais o intervalo seguinte) */
const CC_MAXAGE=30*3600e3;
let ccMan=null,ccManAt=0,ccManP=null;
const ccF=new Map(),ccP=new Map();
function ccDrop(){for(const f of ccF.values())CloudGL.free(f);ccF.clear();ccP.clear()}
async function ccManifest(){
  if(ccMan&&Date.now()-ccManAt<6e5)return ccMan;
  if(ccManP)return ccManP;
  ccManP=(async()=>{
    try{
      const r=await fetch(WORKER+'/gfs/clouds',{signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw new Error('HTTP '+r.status);
      const m=await r.json();
      if(!m||m.v!==1||!(m.w>=8)||!(m.h>=8)||!/^\d{10}$/.test(m.run||'')||!Array.isArray(m.hours)||!m.hours.length)throw new Error('forma');
      if(Date.now()-m.issued>CC_MAXAGE)throw new Error('desatualizado');
      if(!ccMan||ccMan.run!==m.run)ccDrop();
      ccMan=m;ccManAt=Date.now();return m;
    }catch(e){console.warn('[Clouds]',e.message);return ccMan&&Date.now()-ccMan.issued<CC_MAXAGE?ccMan:null}
    finally{ccManP=null}
  })();
  return ccManP;
}
async function ccField(hh){
  const m=await ccManifest();if(!m)throw new Error('sem manifesto');
  const k=m.run+'/'+hh;
  if(ccF.has(k)){const v=ccF.get(k);ccF.delete(k);ccF.set(k,v);return v}
  if(ccP.has(k))return ccP.get(k);
  const p=(async()=>{
    const r=await fetch(`${WORKER}/gfs/c/${m.run}/${String(hh).padStart(3,'0')}.bin`,{signal:AbortSignal.timeout(60000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    let ab=await r.arrayBuffer();
    const h=new Uint8Array(ab,0,2);
    if(h[0]===0x1f&&h[1]===0x8b)ab=await new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const u=new Uint8Array(ab),dv=new DataView(ab);
    if(String.fromCharCode(u[0],u[1],u[2],u[3])!=='SKC1')throw new Error('formato');
    const W=dv.getUint16(4,true),H=dv.getUint16(6,true),C=u[8],fl=u[9];
    if(W!==m.w||H!==m.h||C!==4||u.length<16+4*W*H)throw new Error('dimensões');
    const n=W*H,px=new Uint8Array(n*4);
    for(let c=0;c<4;c++){
      const o=16+c*n;
      for(let r2=0;r2<H;r2++){
        let a=0;const b=r2*W;
        for(let i=0;i<W;i++){a=(fl&1)?(a+u[o+b+i])&255:u[o+b+i];px[(b+i)*4+c]=a}
      }
    }
    return {k,px,W,H,tex:null};
  })();
  ccP.set(k,p);
  try{
    const v=await p;ccF.set(k,v);
    while(ccF.size>8){const kk=ccF.keys().next().value;CloudGL.free(ccF.get(kk));ccF.delete(kk)}
    return v;
  }finally{ccP.delete(k)}
}
function ccBracket(m,h){
  const a=m.hours;let k=0;
  while(k+1<a.length&&a[k+1]<=h)k++;
  const hA=a[k],hB=a[Math.min(k+1,a.length-1)];
  return {hA,hB,mix:hB>hA?Math.min(1,Math.max(0,(h-hA)/(hB-hA))):0};
}
const ccRunMs=m=>Date.parse(`${m.run.slice(0,4)}-${m.run.slice(4,6)}-${m.run.slice(6,8)}T${m.run.slice(8,10)}:00:00Z`);
/* horas (desde o ciclo) a mostrar: de hora a hora nas próximas 24 h, depois de 3 em 3 h até ao fim do modelo */
function ccPlan(m){
  const run=ccRunMs(m),a=m.hours,hMin=a[0],hMax=a[a.length-1];
  const nowH=(Date.now()-run)/36e5,h0=Math.min(hMax,Math.max(hMin,Math.floor(nowH)));
  const hs=[];
  for(let h=h0;h<=Math.min(hMax,h0+24);h++)hs.push(h);
  for(let h=Math.ceil((h0+25)/3)*3;h<=hMax;h+=3)hs.push(h);
  return hs.map(h=>({h,time:run+h*36e5}));
}
let CloudFrame=null;
function ccDefineLayer(){
  if(CloudFrame)return;
  CloudFrame=L.Layer.extend({
    options:{pane:'radar',className:'rlayer rcloud'},
    initialize(m,h){this._m=m;this._h=h;this._b=ccBracket(m,h);this._ready=false;this._loading=false;this._op=0},
    onAdd(map){
      CloudGL.attach(map);
      this._loading=true;                                   // o radarShow() espera pelo evento 'load'
      Promise.all([ccField(this._b.hA),ccField(this._b.hB)]).then(([A,B])=>{
        if(!this._map)return;
        this._A=A;this._B=B;this._ready=true;this._loading=false;this.fire('load');
        const a=this._m.hours,k=a.indexOf(this._b.hB);          // pré-carrega o intervalo seguinte
        if(k>=0&&k+1<a.length)ccField(a[k+1]).catch(()=>{});
      }).catch(e=>{
        console.warn('[Clouds]',e.message);this._loading=false;this.fire('load');
        const n=$('#rnote');if(n)n.textContent=T2('Cloud data unavailable right now.','Dados de nuvens indisponíveis neste momento.');
      });
    },
    onRemove(map){if(CloudGL.cur===this)CloudGL.cur=null;this._ready=false;CloudGL.release(map)},
    setOpacity(op){this._op=op;if(op>0){CloudGL.cur=this;CloudGL.draw()}return this}
  });
}
async function loadCloudGFS(stale,isPT,pre){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  if(!CloudGL.init())return false;
  const m=await ccManifest();
  if(stale())return true;
  if(!m)return false;
  ccDefineLayer();
  const plan=ccPlan(m),now=Date.now();
  radarFrames=plan.map(f=>({time:f.time/1000,fc:f.time>now+18e5}));
  radarLayers=plan.map(f=>new CloudFrame(m,f.h));
  sl.disabled=false;pl.disabled=false;sl.max=plan.length-1;sl.value=0;
  note.textContent=(pre?pre+' · ':'')+T2('Clouds · NOAA GFS model · low, mid and high layers · run '+m.run.slice(8)+' UTC','Nuvens · modelo NOAA GFS · camadas baixa, média e alta · ciclo das '+m.run.slice(8)+' UTC')+(isPT?' · Portugal':' · Global');
  $('#rtime').textContent='';
  radarPlay=false;radarShow(0);radarBtn();
  return true;
}

/* ---- observado: mosaico de geoestacionários do GIBS ---- */
const CC_GEO=[
  {id:'GOES-East_ABI_Band13_Clean_Infrared',alt:'GOES-East_ABI_GeoColor',name:'GOES-East',lon:-75.2},
  {id:'GOES-West_ABI_Band13_Clean_Infrared',alt:'GOES-West_ABI_GeoColor',name:'GOES-West',lon:-137},
  {id:'Himawari_AHI_Band13_Clean_Infrared',alt:null,name:'Himawari',lon:140.7}
];
const CC_ARC=74;                                                    // além deste ângulo ao ponto subsatélite a imagem é demasiado oblíqua
const geoArc=(la1,lo1,la2,lo2)=>{const r=Math.PI/180;return Math.acos(Math.max(-1,Math.min(1,Math.sin(la1*r)*Math.sin(la2*r)+Math.cos(la1*r)*Math.cos(la2*r)*Math.cos((lo1-lo2)*r))))/r};
let GeoTiles=null;
function ccGeoLayer(sets,nz,maxZoom){
  GeoTiles=GeoTiles||L.TileLayer.extend({
    createTile(coords,done){
      const img=document.createElement('img');img.alt='';img.setAttribute('role','presentation');
      const set=src=>{img.onload=()=>done(null,img);img.onerror=()=>done(null,img);img.src=src};
      const n=Math.pow(2,coords.z),lon=(coords.x+.5)/n*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*(coords.y+.5)/n)))*180/Math.PI;
      let best=null,ba=CC_ARC;
      for(const s of this.options.sets){const a=geoArc(lat,lon,0,s.lon);if(a<ba){ba=a;best=s}}
      if(!best){set(BLANK);return img}
      tileBlob(best.tpl.replace('{z}',coords.z).replace('{y}',coords.y).replace('{x}',coords.x)).then(set).catch(()=>set(BLANK));
      return img;
    }
  });
  return new GeoTiles('',{pane:'radar',className:'rlayer',opacity:0,fadeAnimation:false,updateWhenZooming:false,updateWhenIdle:true,keepBuffer:2,maxNativeZoom:nz,maxZoom,sets});
}
async function loadCloudObserved(stale,isPT){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  const sats=[];
  await Promise.all(CC_GEO.map(async g=>{
    for(const id of [g.id,g.alt].filter(Boolean)){
      let j;try{j=await satInfo(id)}catch(e){continue}
      if(!j||j.fallback||!j.found||!j.end||!j.stepMs||j.stepMs>=864e5||!j.tms)continue;
      sats.push({g,id,j,end:Date.parse(j.end)-j.stepMs,nz:+((j.tms.match(/Level(\d+)/)||[0,7])[1]),ir:id===g.id});
      return;
    }
  }));
  if(stale())return true;
  if(!sats.length)return false;
  const N=6,dt=2*sats[0].j.stepMs,ref=Math.max(...sats.map(s=>s.end));
  radarFrames=Array.from({length:N},(_,i)=>({time:(ref-(N-1-i)*dt)/1000,fc:false}));
  const nz=Math.min(...sats.map(s=>s.nz));
  radarLayers=radarFrames.map((_,i)=>ccGeoLayer(sats.map(s=>({lon:s.g.lon,tpl:satURL(s.id,s.j,s.end-(N-1-i)*(2*s.j.stepMs))})),nz,isPT?11:9));
  sl.disabled=false;pl.disabled=false;sl.max=N-1;sl.value=N-1;
  const names=sats.map(s=>s.g.name).join(' · '),ir=sats.some(s=>s.ir);
  note.textContent='NASA GIBS · '+names+' · '+(ir?T2('clean infrared: colder, higher cloud tops stand out','infravermelho: topos de nuvem mais frios e altos destacam-se'):'GeoColor')+' · '+T2('no coverage over Europe east of 6°E, Africa and the Indian Ocean','sem cobertura na Europa a leste de 6° E, África e Índico');
  try{radarMap.attributionControl.addAttribution('satellite <a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noopener">NASA GIBS</a>')}catch(e){}
  radarPlay=false;radarShow(N-1);radarBtn();radarLazy=true;
  return true;
}

/* ---- OpenWeatherMap (legado, só se o worker tiver OWM_KEY) ---- */
async function loadCloudOWM(stale,isPT){
  const note=$('#rnote'),sl=$('#rsl');
  let ok=false;
  try{ok=(await fetch(WORKER+'/clouds/0/0/0.png')).ok}catch(e){}
  if(stale())return true;
  if(!ok)return false;
  radarLayers=[mkLayer(WORKER+'/clouds/{z}/{x}/{y}.png',{maxNativeZoom:6,maxZoom:isPT?11:9,className:'rlayer rcloud'})];
  radarFrames=[{}];sl.max=0;
  note.textContent=tr('Clouds · OpenWeatherMap')+(isPT?' · Portugal':' · Global');
  $('#rtime').textContent='Current';
  radarShow(0);radarBtn();
  return true;
}

/* ---- Clouds: modelo (GFS) ⇄ observado (satélite) ---- */
async function loadCloud(stale,isPT){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  sl.disabled=true;pl.disabled=true;
  note.textContent=T2('Loading cloud layer…','A carregar nuvens…');
  let pre='';
  if(cloudSrc==='sat'){
    if(await loadCloudObserved(stale,isPT))return;
    if(stale())return;
    pre=T2('No live satellite imagery available, showing the model','Sem satélite em direto, a mostrar o modelo');
  }
  if(await loadCloudGFS(stale,isPT,pre))return;
  if(stale())return;
  if(await loadCloudOWM(stale,isPT))return;
  if(stale())return;
  note.textContent=T2('Cloud model unavailable, showing satellite instead.','Modelo de nuvens indisponível, a mostrar o satélite.');
  isoStop();
  return loadSat(stale);
}

/* interruptor Modelo / Observado: clona o estilo do seletor PT/Global (#rscope) */
function ccCloneStyles(){
  if(document.getElementById('rcsrc-css'))return;
  let css='';
  const grab=rules=>{for(const r of rules){
    try{
      if(r.selectorText&&r.selectorText.includes('#rscope'))css+=r.cssText.replace(/#rscope/g,'#rcsrc')+'\n';
      else if(r.cssRules&&r.conditionText!==undefined)css+='@media '+r.conditionText+'{'+[...r.cssRules].filter(x=>x.selectorText&&x.selectorText.includes('#rscope')).map(x=>x.cssText.replace(/#rscope/g,'#rcsrc')).join('')+'}\n';
    }catch(e){}
  }};
  for(const s of document.styleSheets){try{grab(s.cssRules)}catch(e){}}
  const st=document.createElement('style');st.id='rcsrc-css';st.textContent=css;document.head.appendChild(st);
}
function ccSwitchEnsure(){
  let el=$('#rcsrc');
  if(radarKind!=='cloud'){if(el)el.style.display='none';return}
  const sc=$('#rscope');if(!sc)return;
  if(!el){
    ccCloneStyles();
    el=sc.cloneNode(false);el.id='rcsrc';el.removeAttribute('hidden');
    const b0=sc.querySelector('button');
    [['gfs',T2('Model','Modelo')+' · GFS'],['sat',T2('Observed','Observado')+' · '+T2('satellite','satélite')]].forEach(([k,t])=>{
      const b=b0?b0.cloneNode(false):document.createElement('button');
      b.type='button';b.removeAttribute('data-rs');b.removeAttribute('id');b.dataset.cs=k;b.textContent=t;el.appendChild(b);
    });
    sc.insertAdjacentElement('afterend',el);
    el.onclick=e=>{
      const b=e.target.closest('[data-cs]');
      if(!b||b.dataset.cs===cloudSrc)return;
      cloudSrc=b.dataset.cs;lsSet('cloudSrc',cloudSrc);radarLoadKind('cloud');
    };
  }
  el.style.display='';
  el.setAttribute('aria-label',T2('Cloud source','Fonte das nuvens'));
  el.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cs===cloudSrc));
}

/* ---- Satellite (NASA GIBS true colour, idêntico nos dois âmbitos) ---- */
/* Nenhum produto verdadeiro-cor está sempre fresco: a NASA atrasa um satélite durante dias (o Suomi NPP
   ficou em 2026-11-02 com o resto do mundo em 11-11). Por isso não há um ID fixo: pede-se a disponibilidade
   a vários satélites e usa-se o mais recente. */
const SAT_PREF=[
 ['VIIRS_NOAA20_CorrectedReflectance_TrueColor','NOAA-20 VIIRS'],
 ['VIIRS_NOAA21_CorrectedReflectance_TrueColor','NOAA-21 VIIRS'],
 ['MODIS_Terra_CorrectedReflectance_TrueColor','Terra MODIS'],
 ['MODIS_Aqua_CorrectedReflectance_TrueColor','Aqua MODIS'],
 ['VIIRS_SNPP_CorrectedReflectance_TrueColor','Suomi NPP VIIRS']
];
let satPick=null;
async function satBest(){
  if(satPick&&Date.now()-satPick.at<6e5)return satPick;
  const all=await Promise.all(SAT_PREF.map(async([id,name])=>{
    try{
      const j=await satInfo(id);
      /* o compósito do dia corrente ainda está a meio, por isso mostramos sempre o anterior:
         é essa a data que conta para decidir qual o produto está mais fresco */
      const eff=(Date.parse(j.end)||0)-(j.stepMs>=864e5?j.stepMs:0);
      return {id,name,j,end:eff,fb:!!j.fallback};
    }catch(e){return null}
  }));
  const good=all.filter(r=>r&&!r.fb&&r.end).sort((a,b)=>b.end-a.end);
  let pick=good[0]||null;
  if(!pick){                                                         // sem metadados: tenta o preferido
    const [id,name]=SAT_PREF[0];
    pick={id,name,j:await satInfo(id),end:0,fb:true};
  }
  satPick={at:Date.now(),...pick,alt:(good[0]&&good[1])?good[1]:null};
  return satPick;
}
async function loadSat(stale){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  sl.disabled=true;pl.disabled=true;
  note.textContent='Loading satellite frames…';
  let pick;
  try{pick=await satBest()}catch(e){
    if(!stale()&&note)note.textContent='Satellite imagery unavailable right now.';
    return;
  }
  if(stale())return;
  const j=pick.j;
  const daily=j.stepMs>=864e5;
  let end=Date.parse(j.end);
  const start=Date.parse(j.start),N=daily?7:12;
  if(daily)end-=j.stepMs;                                            // o compósito de hoje ainda está a meio
  const times=Array.from({length:N},(_,i)=>end-(N-1-i)*j.stepMs).filter(t=>t>=start);
  const nz=+((j.tms.match(/Level(\d+)/)||[0,9])[1]);
  radarFrames=times.map(t=>({time:t/1000,fc:false,day:daily}));
  const alt=daily&&pick.alt&&pick.alt.j.stepMs>=864e5?pick.alt:null;                  // 2.º produto por baixo: fecha as lacunas
  radarLayers=times.map(t=>mkSatLayer(satURL(pick.id,j,t),alt?satURL(alt.id,alt.j,Math.min(t,alt.end)):null,{maxNativeZoom:nz,maxZoom:9}));
  sl.disabled=false;pl.disabled=false;sl.max=times.length-1;
  sl.value=times.length-1;
  note.textContent='NASA '+pick.name+' · '+T2('true colour','cor real')+' · '+(daily?T2('daily composite','compósito diário'):T2('30 min frames','imagens de 30 min'));
  radarShow(times.length-1);
  radarPlay=false;radarBtn();radarLazy=true;                          // só a frame visível; as outras carregam no 1.º play/arrastar
}

/* ============ Temperature radar (Open-Meteo · free, no key) ============ */
/* Reticulado fixo (alinhado com o globo): ~114 px entre nós em qualquer zoom, em cache por nível.
   Só se pedem à Open-Meteo os nós que faltam, por isso arrastar o mapa quase não gasta pedidos. */
const TEMP_MIN=-40,TEMP_MAX=50,TEMP_TTL=9e5;                       // escala em °C · dados válidos 15 min
const TEMP_RAMP=[[-40,'#4b1d91'],[-30,'#3a3fc4'],[-20,'#2f6fe0'],[-10,'#3fa7f0'],[0,'#9fe3f5'],[5,'#74dcc0'],[10,'#7bd37a'],
  [15,'#c5e04a'],[20,'#fbe03a'],[25,'#f9b233'],[30,'#f58220'],[35,'#e8452c'],[40,'#c2192d'],[50,'#5a0a3a']];
const TEMP_LUT=(()=>{                                              // cor a cada 0,25 °C
  const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),st=TEMP_RAMP.map(([t,h])=>[t,rgb(h)]);
  const n=Math.round((TEMP_MAX-TEMP_MIN)/.25)+1,lut=new Uint8ClampedArray(n*3);
  for(let k=0;k<n;k++){
    const t=TEMP_MIN+k*.25;let a=st[0],b=st[st.length-1];
    for(let s=0;s<st.length-1;s++)if(t>=st[s][0]&&t<=st[s+1][0]){a=st[s];b=st[s+1];break}
    const f=b[0]===a[0]?0:(t-a[0])/(b[0]-a[0]);
    for(let c=0;c<3;c++)lut[k*3+c]=Math.round(a[1][c]+(b[1][c]-a[1][c])*f);
  }
  return lut;
})();
const tempIdx=c=>Math.round((Math.max(TEMP_MIN,Math.min(TEMP_MAX,c))-TEMP_MIN)*4)*3;
const tempRgb=c=>{const k=tempIdx(c);return`rgb(${TEMP_LUT[k]},${TEMP_LUT[k+1]},${TEMP_LUT[k+2]})`};

const tempStepOf=z=>320/Math.pow(2,z);                             // reticulado ~230 px (menos pedidos); divide 360 e 80
const tempKey=(j,i)=>(j+1100)*10000+i;
const tempZ=()=>Math.max(3,Math.min(11,Math.round(radarMap.getZoom())));
let tempCache={},tempOv=null,tempGen=0,tempMoveT=0,tempTimer=0,tempHoverT=0,tempStamp=0,tempBlock=0,tempTip=null,tempHov=null,tempMoving=false;
const tempBusy=new Set(),tempExactC=new Map(),tempNameC=new Map();

function tempNode(L,i,j){
  const m=tempCache[L];if(!m)return NaN;
  const N=Math.round(360/tempStepOf(L)),e=m.get(tempKey(j,((i%N)+N)%N));
  return e?e[0]:NaN;
}
/* interpolação bilinear; se faltar um nó, recorre ao nível mais grosseiro (zoom–1, –2…) */
function tempAt(lat,lng,z){
  lat=Math.max(-80,Math.min(80,lat));lng=((lng+180)%360+360)%360-180;
  {const tv=tlTempAt(lat,lng);if(tv===tv)return tv}                // tiles GFS próprios, se já carregados
  for(let L=z;L>=3;L--){
    const s=tempStepOf(L),fx=lng/s,fy=lat/s,i0=Math.floor(fx),j0=Math.min(Math.round(80/s)-1,Math.floor(fy));
    const tx=fx-i0,ty=fy-j0;
    const a=tempNode(L,i0,j0),b=tempNode(L,i0+1,j0),c=tempNode(L,i0,j0+1),d=tempNode(L,i0+1,j0+1);
    if(a===a&&b===b&&c===c&&d===d)return a*(1-tx)*(1-ty)+b*tx*(1-ty)+c*(1-tx)*ty+d*tx*ty;
  }
  return NaN;
}
function tempNeeded(z,s,n,w,e){                                    // nós da caixa que faltam / expiraram
  if(tlTempReady())return[];                                       // com tiles não há nada para pedir
  const st=tempStepOf(z),N=Math.round(360/st),jm=Math.round(80/st),m=tempCache[z]||new Map(),now=Date.now(),out=[],seen=new Set();
  const i0=Math.floor(w/st),i1=Math.ceil(e/st),j0=Math.max(-jm,Math.floor(s/st)),j1=Math.min(jm,Math.ceil(n/st));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const ii=((i%N)+N)%N,k=tempKey(j,ii);
    if(seen.has(k))continue;seen.add(k);
    const c=m.get(k);
    if((!c||now-c[1]>TEMP_TTL)&&!tempBusy.has(z+':'+k))out.push([ii,j,k]);
  }
  return out;
}

async function gridBlock(z,bi,bj){                                 // worker primeiro; se falhar, plano B direto ao Open-Meteo
  const st=tempStepOf(z);
  try{
    const r=await fetch(`${WORKER}/grid?step=${st}&bi=${bi}&bj=${bj}`);
    if(r.ok)return await r.json();
    if(r.status===429)throw new Error('429');
    console.warn('[Grid] worker',r.status,await r.text().catch(()=>''));
  }catch(e){if(e.message==='429')throw e}
  return gridDirect(z,bi,bj);
}
async function gridDirect(z,bi,bj){
  const st=tempStepOf(z),N=Math.round(360/st),lats=[],lons=[],idx=[];
  for(let b=0;b<GRID_B;b++)for(let a=0;a<GRID_B;a++){
    const lat=(bj*GRID_B+b)*st;if(lat>84||lat<-84)continue;
    const x=((((bi*GRID_B+a)%N)+N)%N)*st;
    lats.push(lat.toFixed(4));lons.push((x>=180?x-360:x).toFixed(4));idx.push(b*GRID_B+a);
  }
  const t=Array(GRID_B*GRID_B).fill(null),p=t.slice(),out={t,p,ts:0};
  if(!idx.length)return out;
  const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lats.join(',')}&longitude=${lons.join(',')}&current=temperature_2m,pressure_msl&timeformat=unixtime`);
  if(!r.ok)throw new Error(r.status==429?'429':'HTTP '+r.status);
  const j=await r.json(),arr=Array.isArray(j)?j:[j];
  idx.forEach((k,n)=>{const c=arr[n]&&arr[n].current;if(!c)return;if(c.temperature_2m!=null)t[k]=c.temperature_2m;if(c.pressure_msl!=null)p[k]=c.pressure_msl;if(c.time)out.ts=Math.max(out.ts,c.time*1000)});
  return out;
}
const GRID_B=8;                                                    // blocos 8×8 nós, iguais aos do worker (/grid)
let windCache={};
const WIND_TTL=18e5;
async function gridLoad(z,nodes){                                  // pede blocos ao worker e preenche as caches (temperatura, pressão, vento)
  const st=tempStepOf(z),N=Math.round(360/st),blocks=new Map();
  nodes.forEach(n=>{const bi=Math.floor(n[0]/GRID_B),bj=Math.floor(n[1]/GRID_B);blocks.set(bi+','+bj,[bi,bj])});
  const tm=tempCache[z]||(tempCache[z]=new Map()),pm=isoCache[z]||(isoCache[z]=new Map()),wm=windCache[z]||(windCache[z]=new Map());
  await Promise.all([...blocks.values()].slice(0,16).map(async([bi,bj])=>{
    const g=await gridBlock(z,bi,bj),now=Date.now();
    for(let b=0;b<GRID_B;b++)for(let a=0;a<GRID_B;a++){
      const k=b*GRID_B+a,t=g.t[k],p=g.p[k],s=g.ws&&g.ws[k],d=g.wd&&g.wd[k];
      if(t==null&&p==null&&s==null)continue;
      const key=tempKey(bj*GRID_B+b,(((bi*GRID_B+a)%N)+N)%N);
      if(t!=null)tm.set(key,[+t,now]);
      if(p!=null)pm.set(key,[+p,now]);
      if(s!=null&&d!=null)wm.set(key,[+s,+d,now]);
    }
    if(g.ts)tempStamp=Math.max(tempStamp,g.ts);
  }));
  for(const m of [tm,pm,wm])if(m.size>6000){let k=0;for(const key of m.keys()){m.delete(key);if(++k>1500)break}}
}

async function tempFetch(z,nodes){
  nodes.forEach(n=>tempBusy.add(z+':'+n[2]));
  try{await gridLoad(z,nodes)}
  finally{nodes.forEach(n=>tempBusy.delete(z+':'+n[2]))}
}

/* caixa visível + margem (25 % para a imagem, que assim acompanha o mapa sem cortes ao arrastar) */
function tempBox(f=.15){
  const sz=radarMap.getSize(),px=sz.x*f,py=sz.y*f;
  return{sz,px,py,nw:radarMap.containerPointToLatLng([-px,-py]),se:radarMap.containerPointToLatLng([sz.x+px,sz.y+py])};
}
function tempRender(){
  if(!radarMap||radarKind!=='temp'||!window.L)return;
  const z=tempZ(),{sz,px,py,nw,se}=tempBox(),pw=sz.x+2*px,ph=sz.y+2*py;
  const cw=Math.max(48,Math.min(360,Math.ceil(pw/6))),ch=Math.max(32,Math.ceil(cw*ph/pw));
  const cv=document.createElement('canvas');cv.width=cw;cv.height=ch;
  const cx=cv.getContext('2d'),img=cx.createImageData(cw,ch),d=img.data,lons=new Float64Array(cw),lats=new Float64Array(ch);
  for(let x=0;x<cw;x++)lons[x]=radarMap.containerPointToLatLng([-px+(x+.5)/cw*pw,0]).lng;
  for(let y=0;y<ch;y++)lats[y]=radarMap.containerPointToLatLng([0,-py+(y+.5)/ch*ph]).lat;
  let hit=0;
  for(let y=0;y<ch;y++)for(let x=0;x<cw;x++){
    const t=tempAt(lats[y],lons[x],z);
    if(t!==t)continue;                                             // ainda sem dados: transparente
    const k=tempIdx(t),o=(y*cw+x)*4;
    d[o]=TEMP_LUT[k];d[o+1]=TEMP_LUT[k+1];d[o+2]=TEMP_LUT[k+2];d[o+3]=255;hit++;
  }
  if(!hit)return;
  cx.putImageData(img,0,0);
  const bounds=L.latLngBounds(nw,se),ov=L.imageOverlay(cv.toDataURL('image/png'),bounds,{pane:'radar',className:'rlayer rtemp',opacity:0,interactive:false});
  ov._z=z;ov._b=bounds;ov._at=Date.now();
  const old=tempOv;tempOv=ov;
  /* blocky step swap: the old frame stays until the new image is decoded, then both change
     in the same tick (no crossfade, no overlapping temperature frames) */
  ov.once('load',()=>{
    if(tempOv!==ov||!radarMap)return;
    if(old&&old!==ov){try{radarMap.removeLayer(old)}catch(e){}}
    ov.setOpacity(.8);
  });
  ov.once('error',()=>{if(tempOv===ov){tempOv=old;try{radarMap&&radarMap.removeLayer(ov)}catch(e){}}});
  ov.addTo(radarMap);
}

function tempStatus(){
  const nt=$('#rnote'),tm=$('#rtime');
  if(nt)nt.textContent=tlTempReady()?tr('Air temperature · NOAA GFS 0.25° · hover for exact values'):tr('Air temperature · Open-Meteo · hover for exact values');
  if(tm)tm.textContent=tr('Current')+' · '+new Date(tempStamp||Date.now()).toLocaleTimeString(LOC(),{hour:'2-digit',minute:'2-digit'});
  tlPaint();                                                       // M2: com a barra ativa, mostra a hora escolhida
}
function tempSchedule(){
  clearTimeout(tempTimer);
  tempTimer=setTimeout(()=>{if(radarMap&&radarKind==='temp'){if(document.hidden)tempSchedule();else tempUpdate()}},TEMP_TTL+5e3);
}
async function tempUpdate(){
  if(!radarMap||radarKind!=='temp')return;
  await tlField('temp');                                            // tiles próprios; se falharem, o método antigo (/grid) trata de tudo
  if(!radarMap||radarKind!=='temp')return;
  if(tlTempReady())tempStamp=tlMan.ts;
  const gen=tempGen,z=tempZ(),box=b=>[Math.max(-85,b.se.lat),Math.min(85,b.nw.lat),b.nw.lng,b.se.lng];
  const need=tempNeeded(z,...box(tempBox())),core=tempNeeded(z,...box(tempBox(.12)));
  if(!core.length&&tempOv&&tempOv._z===z&&tempOv._b.contains(radarMap.getBounds())&&Date.now()-tempOv._at<TEMP_TTL)return tempSchedule();
  tempRender();                                                    // já com o que existe em cache
  if(tempOv&&!need.length)tempStatus();
  if(need.length&&Date.now()>tempBlock){
    try{await tempFetch(z,need)}
    catch(err){
      console.warn('[Temp]',err.message);
      tempBlock=Date.now()+(err.message==='429'?3e5:3e4);
      const nt=$('#rnote');
      if(gen===tempGen&&nt&&!tempOv)nt.textContent=tr(err.message==='429'?'Temperature data rate-limited — try again in a few minutes.':'Temperature unavailable right now.');
      return;
    }
    if(gen!==tempGen||!radarMap||radarKind!=='temp')return;
    tempRender();tempStatus();tempSave();
  }
  tempSchedule();
}

/* ---- escala (muda com °C / °F) ---- */
function tempLegend(){
  const bar=$('#tbar'),tk=$('#tticks'),un=$('#tunit');if(!bar||!tk)return;
  const pos=c=>((c-TEMP_MIN)/(TEMP_MAX-TEMP_MIN)*100).toFixed(2),f=unit==='f';
  bar.style.background=`linear-gradient(90deg,${TEMP_RAMP.map(([t,h])=>`${h} ${pos(t)}%`).join(',')})`;
  const toC=v=>f?(v-32)*5/9:v, lab=v=>v<0?'−'+(-v):v;
  if(IS_MOBILE){
    /* telemóvel: só os extremos da escala, para não ficarem números sobrepostos */
    const lo=f?Math.round(TEMP_MIN*9/5+32):TEMP_MIN, hi=f?Math.round(TEMP_MAX*9/5+32):TEMP_MAX;
    tk.innerHTML=`<span class="mn" style="left:0">${lab(lo)}</span><span class="mx" style="left:100%">${lab(hi)}</span>`;
  }else{
    const vals=f?[-40,-20,0,20,40,60,80,100,120]:[-40,-30,-20,-10,0,10,20,30,40,50];
    tk.innerHTML=vals.map(v=>`<span style="left:${pos(toC(v))}%">${lab(v)}</span>`).join('');
  }
  if(un)un.textContent=deg();
}

/* ---- tooltip ao passar o rato (ou tocar) ---- */
const tempFmt2=v=>LANG==='pt'?v.toFixed(2).replace('.',','):v.toFixed(2);
function tempCoords(ll){
  const lat=ll.lat,lon=((ll.lng+180)%360+360)%360-180;
  return`${tempFmt2(Math.abs(lat))}° ${lat>=0?'N':'S'} · ${tempFmt2(Math.abs(lon))}° ${lon>=0?'E':(LANG==='pt'?'O':'W')}`;
}
function tempTipPaint(c,ll,pending,name){
  if(!tempTip)return;
  if(!(c===c)){tempTip.innerHTML=`<b>—</b><small>${T2('loading…','a carregar…')}</small>`;return}
  tempTip.innerHTML=`<b><i style="background:${tempRgb(c)}"></i>${decT(c)} ${deg()}</b><small>${name?escH(name)+' · ':''}${tempCoords(ll)}${pending?' · …':''}</small>`;
}
function tempTipPlace(pt){
  const el=tempTip,W=radarMap.getContainer().clientWidth,hw=el.offsetWidth/2+8;
  el.style.left=Math.max(hw,Math.min(W-hw,pt.x))+'px';el.style.top=pt.y+'px';
  el.classList.toggle('below',pt.y<92);el.classList.add('on');
}
function tempTipHide(){clearTimeout(tempHoverT);tempHov=null;if(tempTip)tempTip.classList.remove('on')}
function tempHover(e){
  if(!radarMap||radarKind!=='temp'||tempMoving||!tempTip)return;
  const ll=e.latlng,h=tempHov={ll,pt:e.containerPoint,c:tempAt(ll.lat,ll.lng,tempZ()),click:e.type==='click'};
  tempTipPaint(h.c,ll,true,'');tempTipPlace(h.pt);
  clearTimeout(tempHoverT);tempHoverT=setTimeout(()=>tempExact(h),800);   // só se o rato parar
}
async function tempName(lat,lon){
  const k=lat.toFixed(2)+','+lon.toFixed(2);
  if(tempNameC.has(k))return tempNameC.get(k);
  let n='';
  try{
    const j=await(await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&localityLanguage=${LANG}`)).json();
    n=[j.city||j.locality||j.principalSubdivision,j.countryName].filter(Boolean).join(', ');
  }catch(e){}
  tempNameC.set(k,n);return n;
}
async function tempExact(h){                                       // nome do sítio sempre; valor exato só ao clicar (poupa pedidos)
  if(h!==tempHov||!radarMap||radarKind!=='temp')return;
  const gen=tempGen,lat=Math.max(-85,Math.min(85,h.ll.lat)),lon=((h.ll.lng+180)%360+360)%360-180,key=lat.toFixed(2)+','+lon.toFixed(2)+'|'+(tlTT?tlHr:0);
  let v=tempExactC.get(key);
  const fresh=v&&v.at&&Date.now()-v.at<TEMP_TTL;
  try{
    const name=await tempName(lat,lon);
    let c=fresh?v.c:h.c,at=fresh?v.at:0;
    if(h.click&&!fresh&&!tlTempReady()&&Date.now()>tempBlock){
      const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m&timeformat=unixtime`);
      if(r.status===429)tempBlock=Date.now()+3e5;
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();
      if(!j.current||j.current.temperature_2m==null)throw new Error('no data');
      c=+j.current.temperature_2m;at=Date.now();
    }
    v={c,name,at};
    tempExactC.set(key,v);if(tempExactC.size>300)tempExactC.delete(tempExactC.keys().next().value);
  }catch(err){console.warn('[Temp hover]',err.message);if(gen===tempGen&&h===tempHov)tempTipPaint(h.c,h.ll,false,'');return}
  if(gen!==tempGen||h!==tempHov||!tempTip)return;
  tempTipPaint(v.c,h.ll,false,v.name);tempTipPlace(h.pt);
}

const tempMoveStart=()=>{tempMoving=true;tempTipHide()};
function tempMoved(){tempMoving=false;clearTimeout(tempMoveT);tempMoveT=setTimeout(tempUpdate,700)}
function tempMount(){
  const cont=radarMap.getContainer();
  if(!tempTip||tempTip.parentNode!==cont){tempTip=document.createElement('div');tempTip.className='rttip';tempTip.setAttribute('aria-hidden','true');cont.appendChild(tempTip)}
  radarMap.on('movestart zoomstart',tempMoveStart);radarMap.on('moveend',tempMoved);
  radarMap.on('mousemove click',tempHover);radarMap.on('mouseout',tempTipHide);
}
function tempStop(){
  tempGen++;clearTimeout(tempMoveT);clearTimeout(tempTimer);clearTimeout(tempHoverT);
  tempHov=null;tempMoving=false;
  if(radarMap){
    try{radarMap.off('movestart zoomstart',tempMoveStart);radarMap.off('moveend',tempMoved);radarMap.off('mousemove click',tempHover);radarMap.off('mouseout',tempTipHide)}catch(e){}
    if(tempOv){try{radarMap.removeLayer(tempOv)}catch(e){}}
    if(tempBd){try{radarMap.removeLayer(tempBd)}catch(e){}}
    if(tempLab){try{radarMap.removeLayer(tempLab)}catch(e){}}
  }
  tempBd=null;tempLab=null;
  if(false){
  }
  tempOv=null;
  if(tempTip){tempTip.remove();tempTip=null}
}

/* ---- Temperature (Open-Meteo) ---- */
async function loadTemp(stale){
  const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay');
  sl.disabled=true;pl.disabled=true;sl.max=0;radarFrames=[{}];radarPlay=false;radarBtn();
  note.textContent=tr('Loading temperature…');
  $('#rtime').textContent=tr('Current');
  tempLegend();
  if(stale())return;
  tempMount();
  tempBordersOn();
  tlBarInit(stale);                                                // M2: barra de tempo (sem atmos fica desativada)
  await tempUpdate();
}

/* cache da temperatura sobrevive a recarregamentos (15 min) */
const TEMP_LS='skylabTempCache1';
function tempSave(){try{const o={};for(const z in tempCache){const a=[];for(const[k,e]of tempCache[z])if(Date.now()-e[1]<TEMP_TTL)a.push([k,e[0],e[1]]);if(a.length)o[z]=a.slice(-1200)}localStorage.setItem(TEMP_LS,JSON.stringify(o))}catch(e){}}
function tempLoad(){try{const o=JSON.parse(localStorage.getItem(TEMP_LS)||'{}');for(const z in o)tempCache[z]=new Map(o[z].filter(a=>Date.now()-a[2]<TEMP_TTL).map(a=>[a[0],[a[1],a[2]]]))}catch(e){}}
tempLoad();

/* ============ Fronteiras + nomes dos países (radar de temperatura) ============ */
const mkPane=(n,z)=>{const p=radarMap.getPane(n)||radarMap.createPane(n);p.style.zIndex=z;p.style.pointerEvents='none';return p};
const BORDERS_URL='https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';   // Natural Earth 50m (TopoJSON)
const BORDERS_KEY='cb1_4644_2_e1ddc0590e0bf3595329dba5';                                  // a mesma MAP_KEY do radarInit
let bordersP=null,tempBd=null,tempLab=null;
function bordersLoad(){                                                                   // descodifica os arcos → [[lat,lng],…] sem artefactos de recorte
  return bordersP||(bordersP=fetch(BORDERS_URL).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}).then(t=>{
    const[sx,sy]=t.transform.scale,[tx,ty]=t.transform.translate;
    const lines=[];
    const isArtifact=pts=>{
      let minLng=1e9,maxLng=-1e9,minLat=1e9,maxLat=-1e9;
      for(const p of pts){
        if(p[1]<minLng)minLng=p[1];if(p[1]>maxLng)maxLng=p[1];
        if(p[0]<minLat)minLat=p[0];if(p[0]>maxLat)maxLat=p[0];
      }
      return (maxLng - minLng > 60 && maxLat - minLat < 0.6);
    };
    for(const a of t.arcs){
      let x=0,y=0,seg=[];
      for(const p of a){
        x+=p[0];y+=p[1];
        const lat=y*sy+ty,lng=x*sx+tx;
        if(seg.length){
          const prev=seg[seg.length-1];
          // Evita unir pontos através do antimeridiano (salto > 180° cria linha horizontal pelo mapa todo)
          if(Math.abs(lng-prev[1])>180){
            if(seg.length>=2&&!isArtifact(seg))lines.push(seg);
            seg=[[lat,lng]];
            continue;
          }
        }
        seg.push([lat,lng]);
      }
      if(seg.length>=2&&!isArtifact(seg))lines.push(seg);
    }
    return lines;
  }).catch(e=>{bordersP=null;throw e}));
}
async function tempBordersOn(){
  if(!radarMap||tempBd||tempLab)return;
  const map=radarMap,gen=tempGen;
  mkPane('rborders',254);
  tempLab=L.tileLayer(`https://basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}.png?key=${BORDERS_KEY}`,{pane:'labels',maxZoom:19,opacity:.95,fadeAnimation:false}).addTo(map);
  try{
    const lines=await bordersLoad();
    if(gen!==tempGen||radarMap!==map)return;                         // mudou de radar entretanto
    const r=L.canvas({pane:'rborders',padding:.3}),o={renderer:r,pane:'rborders',interactive:false,smoothFactor:1.2,lineJoin:'round',lineCap:'round'};
    tempBd=L.layerGroup([
      L.polyline(lines,{...o,color:'#ffffff',weight:3.4,opacity:.7}),   // contorno branco (lê-se sobre qualquer cor)
      L.polyline(lines,{...o,color:'#14314f',weight:1.2,opacity:.9})
    ]).addTo(map);
  }catch(e){console.warn('[Borders]',e.message)}
}

/* ============ Campo GLOBAL de pressão · NOAA/NCEP GFS (0,25°, reduzido a 1,5°) via worker /pressure ============
   Um único campo para o planeta inteiro (carrega 1×, cache 45 min), independente do zoom e do ecrã:
   as isóbaras são calculadas localmente a partir dele (Catmull-Rom + marching squares), por isso já não há
   "buracos" quando o Open-Meteo recusa blocos (429) nem linhas em faixas a zoom baixo.
   Se o /pressure falhar, cai no método antigo (blocos Open-Meteo /grid) e tenta de novo mais tarde. */
const PG_TTL=45*60e3;
let PG=null,PGp=null,PGfail=0;
async function pgLoad(){
  if(PG&&Date.now()-PG.at<PG_TTL)return PG;
  if(PGp)return PGp;
  if(Date.now()<PGfail)return PG;                                  // falhou há pouco: usa o que houver (ou null → método antigo)
  PGp=(async()=>{
    try{
      const T=await tlPressureGrid();                                // 1.º: tiles próprios (0,75°)
      if(T){PG=T;T.ext=pgExtremes(T);PGfail=0;return T}
      const r=await fetch(WORKER+'/pressure',{signal:AbortSignal.timeout(25000)});
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();
      if(!j||!(j.w>=8)||!(j.h>=8)||!(j.st>0)||!Array.isArray(j.p)||j.p.length!==j.w*j.h)throw new Error('forma');
      const p=new Float32Array(j.p.length);
      for(let k=0;k<p.length;k++){const v=j.p[k];p[k]=v==null?NaN:v/10}      // décimos de hPa → hPa
      const G={w:j.w,h:j.h,st:j.st,lat0:j.lat0,lon0:j.lon0,p,at:Date.now(),run:j.run||'',src:j.src||'NOAA GFS',ext:[]};
      PG=G;G.ext=pgExtremes(G);PGfail=0;
      return G;
    }catch(e){
      console.warn('[Pressure]',e.message);PGfail=Date.now()+6e4;return PG;      // mantém o campo antigo se o refresh falhar
    }finally{PGp=null}
  })();
  return PGp;
}
/* valor de pressão (hPa) num ponto: Catmull-Rom bicúbico, com a longitude a dar a volta ao mundo */
function pgAt(lat,lon){
  const G=PG;if(!G)return NaN;
  const w=G.w,h=G.h,p=G.p,la=Math.max(G.lat0,Math.min(G.lat0+(h-1)*G.st,lat)),fy=(la-G.lat0)/G.st,y=Math.min(h-2,Math.floor(fy)),ty=fy-y;
  let fx=((lon-G.lon0)/G.st)%w;if(fx<0)fx+=w;
  const x=Math.floor(fx),tx=fx-x,xs=[0,1,2,3].map(k=>(((x-1+k)%w)+w)%w),r=[];
  for(let k=0;k<4;k++){const o=Math.max(0,Math.min(h-1,y-1+k))*w;r.push(isoCR(p[o+xs[0]],p[o+xs[1]],p[o+xs[2]],p[o+xs[3]],tx))}
  return isoCR(r[0],r[1],r[2],r[3],ty);
}
/* amostra o campo numa malha regular (lat sul→norte, lon oeste→leste) com passo ds, alinhada ao mundo */
function pgSample(la0,lo0,ds,nx,ny){
  const G=PG,w=G.w,h=G.h,p=G.p,F=new Float32Array(nx*ny),cx=new Int32Array(nx*4),ct=new Float32Array(nx),r=[0,0,0,0];
  for(let X=0;X<nx;X++){let fx=((lo0+X*ds-G.lon0)/G.st)%w;if(fx<0)fx+=w;const x=Math.floor(fx);ct[X]=fx-x;for(let k=0;k<4;k++)cx[X*4+k]=(((x-1+k)%w)+w)%w}
  for(let Y=0;Y<ny;Y++){
    const la=Math.max(G.lat0,Math.min(G.lat0+(h-1)*G.st,la0+Y*ds)),fy=(la-G.lat0)/G.st,y=Math.min(h-2,Math.floor(fy)),ty=fy-y;
    const o=[0,1,2,3].map(k=>Math.max(0,Math.min(h-1,y-1+k))*w);
    for(let X=0;X<nx;X++){
      const c=X*4,t=ct[X];
      for(let k=0;k<4;k++)r[k]=isoCR(p[o[k]+cx[c]],p[o[k]+cx[c+1]],p[o[k]+cx[c+2]],p[o[k]+cx[c+3]],t);
      F[Y*nx+X]=isoCR(r[0],r[1],r[2],r[3],ty);
    }
  }
  return F;
}
/* altas (A) e baixas (B) do planeta, por PROEMINÊNCIA topográfica: um centro só conta se, para chegar a outro centro
   mais forte, a pressão tiver de subir/descer pelo menos "prom" hPa (um colo). Assim desaparecem os máximos/mínimos
   "de ruído" (baixas térmicas do Sara, cristas, etc.) e ficam só os sistemas reais. Ajusta os limites aqui: */
const PG_EXT={hiProm:4,hiMin:1016,loProm:4,loMax:1008,sep:14};      // hPa · hPa mínimo da alta · hPa · hPa máximo da baixa · graus entre centros iguais
function pgProminence(G,sign){                                      // sign=1 → altas, sign=-1 → baixas · devolve [{k,prom}]
  const w=G.w,h=G.h,p=G.p,ord=[];
  for(let k=0;k<w*h;k++)if(p[k]===p[k])ord.push(k);
  ord.sort((a,b)=>sign*(p[b]-p[a])||a-b);                           // do pico mais forte para o mais fraco
  const par=new Int32Array(w*h).fill(-1),top=new Int32Array(w*h),out=[];
  const find=a=>{while(par[a]!==a){par[a]=par[par[a]];a=par[a]}return a};
  for(const k of ord){
    par[k]=k;top[k]=k;
    const y=(k/w)|0,x=k-y*w;
    for(let dy=-1;dy<=1;dy++){
      const yy=y+dy;if(yy<0||yy>=h)continue;
      for(let dx=-1;dx<=1;dx++){
        if(!dx&&!dy)continue;
        const q=yy*w+(((x+dx)%w)+w)%w;if(par[q]<0)continue;
        const a=find(k),b=find(q);if(a===b)continue;
        const pa=top[a],pb=top[b],aWins=sign*(p[pa]-p[pb])>0||(p[pa]===p[pb]&&pa<pb),win=aWins?a:b,lose=aWins?b:a;
        out.push({k:top[lose],prom:sign*(p[top[lose]]-p[k])});        // o pico mais fraco "morre" neste colo
        par[lose]=win;
      }
    }
  }
  if(ord.length)out.push({k:top[find(ord[0])],prom:99});            // o máximo global nunca morre
  return out;
}
function pgExtremes(G){
  /* M5: significant extrema come from the shared synoptic module (smoothing + prominence + spacing) */
  if(typeof SkyAtm!=='undefined'&&SkyAtm.synopticExtrema){try{return SkyAtm.synopticExtrema(G)}catch(e){console.warn('[Isobars] extrema',e&&e.message)}}
  const cand=[],P=PG_EXT;
  for(const sign of[1,-1]){
    const hi=sign===1;
    for(const c of pgProminence(G,sign)){
      const y=(c.k/G.w)|0,x=c.k-y*G.w,lat=G.lat0+y*G.st,p=G.p[c.k];
      if(Math.abs(lat)>78)continue;                                 // perto dos polos a redução ao nível do mar é pouco fiável
      if(hi?(c.prom<P.hiProm||p<P.hiMin):(c.prom<P.loProm||p>P.loMax))continue;
      cand.push({hi,p,prom:c.prom,lat,lng:G.lon0+x*G.st});
    }
  }
  cand.sort((a,b)=>b.prom-a.prom);                                  // mais proeminentes primeiro (também é a prioridade ao desenhar)
  const out=[],near=(a,b)=>{let dl=Math.abs(a.lng-b.lng)%360;if(dl>180)dl=360-dl;return Math.hypot(a.lat-b.lat,dl*Math.cos(a.lat*Math.PI/180))<P.sep};
  for(const e of cand){
    if(out.some(o=>o.hi===e.hi&&near(o,e)))continue;
    let bl=e.lat,bo=e.lng,bv=e.p;                                    // afina a posição e o valor no campo bicúbico (passos de ¼ de nó)
    for(let a=-4;a<=4;a++)for(let b=-4;b<=4;b++){
      const la=e.lat+a*G.st/4,lo=e.lng+b*G.st/4,v=pgAt(la,lo);
      if(v===v&&(e.hi?v>bv:v<bv)){bv=v;bl=la;bo=lo}
    }
    out.push({hi:e.hi,p:bv,lat:bl,lng:bo,prom:e.prom});
  }
  return out;
}
/* isóbaras do que está no ecrã, a partir do campo global. Malha alinhada ao mundo (não ao ecrã) → as linhas não "tremem" ao arrastar. */
function isoBuildGlobal(){
  const G=PG;if(!G||!radarMap)return null;
  const b=radarMap.getBounds(),z=radarMap.getZoom();
  const ds=G.st/(z<=3?2:z<=5?3:4),iv=z<=3?4:z<=6?2:1;              // mais linhas e mais juntas que antes (8/4/2 hPa)
  const pla=(b.getNorth()-b.getSouth())*.1+2*ds,plo=Math.min(360,(b.getEast()-b.getWest())*.1+2*ds);
  const s=Math.max(-84,b.getSouth()-pla),n=Math.min(84,b.getNorth()+pla);
  let w=b.getWest()-plo,e=b.getEast()+plo;if(e-w>720){const m=(w+e)/2;w=m-360;e=m+360}
  const la0=Math.floor(s/ds)*ds,lo0=Math.floor(w/ds)*ds,ny=Math.ceil((n-la0)/ds)+1,nx=Math.ceil((e-lo0)/ds)+1;
  if(nx<4||ny<4)return null;
  const F=pgSample(la0,lo0,ds,nx,ny);
  let lo=1e9,hi=-1e9;for(let k=0;k<F.length;k++){const v=F[k];if(v===v){if(v<lo)lo=v;if(v>hi)hi=v}}
  if(!(hi>lo))return null;
  const lines=[];
  for(let lv=Math.ceil(lo/iv)*iv;lv<=hi;lv+=iv){
    const segs=[];isoMarch(F,nx,ny,lv,(x1,y1,x2,y2)=>segs.push([x1,y1,x2,y2]));
    if(!segs.length)continue;
    const chains=isoChain(segs).filter(c=>c.length>2).map(c=>isoSmooth(isoThin(c),1).map(q=>[la0+q[1]*ds,lo0+q[0]*ds]));
    const sg=[];chains.forEach(c=>{for(let i=0;i<c.length-1;i++)sg.push([c[i][0],c[i][1],c[i+1][0],c[i+1][1]])});
    lines.push({lv,segs:sg,chains});
  }
  return{lines,ext:G.ext,iv};
}

/* ============ Linhas de pressão (isóbaras) + A/B · campo global NOAA GFS (com Open-Meteo /grid como reserva) ============ */
const ISO_KINDS=['rain','cloud','temp'];                           // radares com isóbaras (sem vento nem satélite)
const ISO_TTL=18e5;                                                // dados válidos 30 min
const isoStepOf=z=>tempStepOf(z);                                  // mesmo reticulado da temperatura → um único pedido serve os dois               // independente da temperatura
let isoRef=0,isoCache={},isoGrp=null,isoOld=new Set(),isoGen=0,isoT=0,isoBlock=0,isoRun=false,isoAgain=false,isoOn=false;

const isoZ=()=>Math.max(5,tempZ());                                // isóbaras: nunca com passo > 10° (a 40°/20° só há 5–9 filas de latitude e as linhas ficam em faixas horizontais)
const isoNode=(z,i,j)=>{const m=isoCache[z],e=m&&m.get(tempKey(j,i)),v=e?e[0]:NaN;return v>850&&v<1090?v:NaN};   // valores absurdos contam como "sem dados"
function isoGridBox(){
  const b=radarMap.getBounds(),z=isoZ(),st=isoStepOf(z),jm=Math.floor(84/st);      // nunca pedir latitudes > 84°
  const mLa=Math.max((b.getNorth()-b.getSouth())*.12,2*st),mLo=Math.max((b.getEast()-b.getWest())*.12,2*st);
  const s=b.getSouth()-mLa,n=b.getNorth()+mLa,w=b.getWest()-mLo,e=b.getEast()+mLo;
  return{z,st,i0:Math.floor(w/st),i1:Math.ceil(e/st),j0:Math.max(-jm,Math.floor(s/st)),j1:Math.min(jm,Math.ceil(n/st))};
}
function isoMissing(g){                                            // nós em falta / expirados
  const N=Math.round(360/g.st),m=isoCache[g.z]||new Map(),now=Date.now(),out=[],seen=new Set();
  for(let j=g.j0;j<=g.j1;j++)for(let i=g.i0;i<=g.i1;i++){
    const ii=((i%N)+N)%N,k=tempKey(j,ii);
    if(seen.has(k))continue;seen.add(k);
    const c=m.get(k);if(!c||now-c[1]>ISO_TTL)out.push([ii,j,k]);
  }
  return out;
}
async function isoFetch(z,nodes){await gridLoad(z,nodes)}

/* marching squares: emite segmentos (x1,y1,x2,y2) em coordenadas de grelha */
function isoMarch(F,nx,ny,lv,emit){
  for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const a=F[y*nx+x],b=F[y*nx+x+1],c=F[(y+1)*nx+x+1],d=F[(y+1)*nx+x];
    if(a!==a||b!==b||c!==c||d!==d)continue;
    const k=(a>=lv?1:0)|(b>=lv?2:0)|(c>=lv?4:0)|(d>=lv?8:0);
    if(k===0||k===15)continue;
    const T=[x+(lv-a)/(b-a),y],R=[x+1,y+(lv-b)/(c-b)],B=[x+(lv-d)/(c-d),y+1],W=[x,y+(lv-a)/(d-a)],m=(a+b+c+d)/4>=lv;
    const S=({1:[W,T],2:[T,R],3:[W,R],4:[R,B],5:m?[T,R,W,B]:[W,T,R,B],6:[T,B],7:[W,B],8:[W,B],9:[T,B],10:m?[W,T,R,B]:[T,R,W,B],11:[R,B],12:[W,R],13:[T,R],14:[W,T]})[k];
    for(let s=0;s<S.length;s+=2)emit(S[s][0],S[s][1],S[s+1][0],S[s+1][1]);
  }
}
/* junta os segmentos do marching squares em linhas contínuas e arredonda os cantos (Chaikin) */
function isoChain(segs){
  const key=(x,y)=>Math.round(x*1e4)+','+Math.round(y*1e4),m=new Map();
  segs.forEach((q,i)=>{for(const k of[key(q[0],q[1]),key(q[2],q[3])]){let a=m.get(k);if(!a)m.set(k,a=[]);a.push(i)}});
  const used=new Uint8Array(segs.length),out=[];
  for(let i=0;i<segs.length;i++){
    if(used[i])continue;used[i]=1;
    const pts=[[segs[i][0],segs[i][1]],[segs[i][2],segs[i][3]]];
    for(let dir=0;dir<2;dir++){
      for(;;){
        const e=pts[pts.length-1],k=key(e[0],e[1]),a=m.get(k);let j=-1;
        if(a)for(const t of a)if(!used[t]){j=t;break}
        if(j<0)break;used[j]=1;const q=segs[j];
        pts.push(key(q[0],q[1])===k?[q[2],q[3]]:[q[0],q[1]]);
      }
      pts.reverse();
    }
    out.push(pts);
  }
  return out;
}
const isoThin=c=>{if(c.length<9)return c;const o=[];for(let i=0;i<c.length;i+=2)o.push(c[i]);if((c.length-1)%2)o.push(c[c.length-1]);return o};
function isoSmooth(p,it){
  const same=(a,b)=>Math.abs(a[0]-b[0])<1e-6&&Math.abs(a[1]-b[1])<1e-6,closed=p.length>3&&same(p[0],p[p.length-1]);
  for(;it>0;it--){
    const q=[];if(!closed)q.push(p[0]);
    for(let i=0;i<p.length-1;i++){const a=p[i],b=p[i+1];
      q.push([.75*a[0]+.25*b[0],.75*a[1]+.25*b[1]],[.25*a[0]+.75*b[0],.25*a[1]+.75*b[1]])}
    if(closed)q.push(q[0]);else q.push(p[p.length-1]);
    p=q;
  }
  return p;
}
const isoCR=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));   // Catmull-Rom (suaviza o campo)
function isoBuild(g){
  const nx=g.i1-g.i0+1,ny=g.j1-g.j0+1,N=Math.round(360/g.st),P=new Float64Array(nx*ny);let ok=0;
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const v=isoNode(g.z,((g.i0+x)%N+N)%N,g.j0+y);P[y*nx+x]=v;if(v===v)ok++}
  if(nx<5||ny<5||ok<nx*ny*.5)return null;
  const K=g.z<=5?8:6,fx=(nx-1)*K+1,fy=(ny-1)*K+1,F=new Float32Array(fx*fy);
  const at=(x,y)=>P[Math.max(0,Math.min(ny-1,y))*nx+Math.max(0,Math.min(nx-1,x))];
  for(let Y=0;Y<fy;Y++){const y=Math.floor(Y/K),ty=Y/K-y;
    for(let X=0;X<fx;X++){const x=Math.floor(X/K),tx=X/K-x,c=[-1,0,1,2].map(dy=>isoCR(at(x-1,y+dy),at(x,y+dy),at(x+1,y+dy),at(x+2,y+dy),tx));
      F[Y*fx+X]=isoCR(c[0],c[1],c[2],c[3],ty)}}
  let lo=1e9,hi=-1e9;for(const v of F)if(v===v){if(v<lo)lo=v;if(v>hi)hi=v}
  if(!(hi>lo))return null;
  const iv=g.z<=5?8:g.z<=8?4:2;                                    // intervalo fixo por zoom: arrastar o mapa já não subdivide as linhas
  const X2=x=>(g.i0+x/K)*g.st,Y2=y=>(g.j0+y/K)*g.st,lines=[];
  for(let lv=Math.ceil(lo/iv)*iv;lv<=hi;lv+=iv){
    const segs=[];isoMarch(F,fx,fy,lv,(x1,y1,x2,y2)=>segs.push([x1,y1,x2,y2]));
    if(!segs.length)continue;
    const chains=isoChain(segs).map(c=>isoSmooth(isoThin(c),2).map(q=>[Y2(q[1]),X2(q[0])]));
    const sg=[];chains.forEach(c=>{for(let i=0;i<c.length-1;i++)sg.push([c[i][0],c[i][1],c[i+1][0],c[i+1][1]])});
    lines.push({lv,segs:sg,chains});
  }
  /* máximos (A) e mínimos (B): extremos locais com raio de 2 nós e proeminência mínima */
  const ext=[],R=g.st>=20?1:2,prom=g.z<=5?2:1;                     // passos grandes → vizinhança mais curta
  for(let y=R;y<ny-R;y++)for(let x=R;x<nx-R;x++){
    const p=P[y*nx+x];if(p!==p)continue;
    let mx=true,mn=true,sum=0,cnt=0;
    for(let dy=-R;dy<=R&&(mx||mn);dy++)for(let dx=-R;dx<=R;dx++){
      if(!dx&&!dy)continue;const q=P[(y+dy)*nx+x+dx];
      if(q!==q){mx=mn=false;break}
      if(q>p)mx=false;if(q<p)mn=false;
      if(Math.max(Math.abs(dx),Math.abs(dy))===R){sum+=q;cnt++}
    }
    const d=p-sum/cnt,isHi=mx&&d>=prom,isLo=mn&&-d>=prom;
    if(!isHi&&!isLo)continue;
    let bx=x*K,by=y*K,bv=F[by*fx+bx];                              // afina o ponto na grelha suavizada
    for(let Y=by-K;Y<=by+K;Y++)for(let X=bx-K;X<=bx+K;X++){const v=F[Y*fx+X];if(v===v&&(isHi?v>bv:v<bv)){bv=v;bx=X;by=Y}}
    const e={hi:isHi,p:bv,lat:Y2(by),lng:X2(bx)};
    if(!ext.some(o=>o.hi===e.hi&&Math.hypot(o.lat-e.lat,o.lng-e.lng)<2*R*g.st))ext.push(e);
  }
  return{lines,ext};
}
function isoDraw(M){
  if(!radarMap||!isoGrp)return;
  const nu=L.layerGroup();
  if(M){
    const multi=M.lines.flatMap(l=>l.chains),o={pane:'isobars',className:'isoln',interactive:false,lineCap:'round',lineJoin:'round',smoothFactor:.6};
    if(multi.length){
      L.polyline(multi,{...o,color:'#ffffff',weight:M.iv&&M.iv<=2?3:3.6,opacity:.6}).addTo(nu);     // halo
      L.polyline(multi,{...o,color:'#14314f',weight:M.iv&&M.iv<=2?.95:1.4,opacity:.82}).addTo(nu);   // todas as isóbaras iguais (sem linhas grossas)
    }
    /* etiquetas hPa: posição ligada à grelha do mundo (não ao ecrã) → não saltam ao arrastar */
    const cd=260*360/(256*Math.pow(2,tempZ())),best=new Map(),bd=radarMap.getBounds().pad(-.04);
    const lblEvery=M.iv&&M.iv<4?4:1;                                // com linhas de 1–2 hPa só se escreve a cada 4 hPa
    M.lines.forEach(l=>{if(l.lv%lblEvery)return;l.segs.forEach(s=>{
      const lat=(s[0]+s[2])/2,lng=(s[1]+s[3])/2,ci=Math.floor(lat/cd),cj=Math.floor(lng/cd),k=l.lv+'|'+ci+'|'+cj;
      const d=Math.hypot(lat-(ci+.5)*cd,lng-(cj+.5)*cd),b=best.get(k);
      if(!b||d<b.d)best.set(k,{d,lat,lng,lv:l.lv});
    })});
    const placed=[];
    [...best.values()].sort((a,b)=>a.d-b.d).forEach(c=>{
      const ll=L.latLng(c.lat,c.lng);if(!bd.contains(ll))return;
      const p=radarMap.latLngToContainerPoint(ll);
      if(placed.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<150))return;
      placed.push(p);
      L.marker(ll,{pane:'isolab',interactive:false,keyboard:false,icon:L.divIcon({className:'isolbl',html:`<span>${Math.round(c.lv)}</span>`,iconSize:[0,0]})}).addTo(nu);
    });
    /* A = alta pressão · B = baixa pressão */
    const vb=radarMap.getBounds(),abPx=[];
    M.ext.forEach(e=>{
      for(let k=Math.floor((vb.getWest()-e.lng)/360);k<=Math.ceil((vb.getEast()-e.lng)/360);k++){       // o campo é global: aparece em todas as cópias do mundo visíveis
        const ll=L.latLng(e.lat,e.lng+360*k);if(!vb.contains(ll))continue;
        const apt=radarMap.latLngToContainerPoint(ll);
        if(abPx.some(q=>Math.hypot(q.x-apt.x,q.y-apt.y)<110))continue;       // nunca dois A/B colados (os mais proeminentes têm prioridade)
        abPx.push(apt);
        L.marker(ll,{pane:'isolab',interactive:false,keyboard:false,zIndexOffset:500,icon:L.divIcon({className:'isoax '+(e.hi?'hi':'lo'),html:`<b>${e.hi?'A':'B'}</b><small>${Math.round(e.p)}</small>`,iconSize:[0,0]})}).addTo(nu)}});
  }
  /* blocky step swap: drop every previous isobar group before the new one appears, so old and new
     lines never overlap while a forecast hour is scrubbed or played */
  if(isoGrp){try{radarMap.removeLayer(isoGrp)}catch(e){}}
  isoOld.forEach(g=>{try{radarMap.removeLayer(g)}catch(e){}});
  isoOld.clear();
  nu.addTo(radarMap);isoGrp=nu;
}
let isoRetry=0;
async function isoLegacy(gen){                                       // reserva: blocos Open-Meteo (/grid) por zoom e ecrã
  const g=isoGridBox();
  for(let pass=0;pass<3;pass++){                                   // cada ronda só traz 16 blocos: até 3 rondas
    const need=isoMissing(g);
    if(!need.length||Date.now()<=Math.max(isoBlock,tempBlock))break;   // respeita também o bloqueio do radar de temperatura
    try{await isoFetch(g.z,need)}
    catch(err){
      console.warn('[Isobars]',err.message);
      isoBlock=Date.now()+(err.message==='429'?3e5:3e4);
      if(err.message==='429')tempBlock=Math.max(tempBlock,isoBlock);   // 429: ambos param de pedir
      break;
    }
  }
  if(gen!==isoGen||!radarMap||!isoOn)return;
  const M=isoBuild(g);
  if(M){isoRetry=0;isoDraw(M)}                                     // só substitui as linhas se houver dados; antes apagava tudo
  else if(isoRetry<3){isoRetry++;clearTimeout(isoT);isoT=setTimeout(isoUpdate,6000)}   // volta a tentar em 6 s
}
async function isoUpdate(){
  if(!radarMap||!isoOn)return;
  if(isoRun){isoAgain=true;return}
  isoRun=true;const gen=isoGen;
  try{
    const G=await pgLoad();                                        // campo global (1 pedido, em cache); null se o worker/NOAA falhar
    if(gen!==isoGen||!radarMap||!isoOn)return;
    let M=null;if(G){try{M=isoBuildGlobal()}catch(e){console.warn('[Isobars]',e.message)}}
    if(M){isoRetry=0;isoDraw(M);return}
    await isoLegacy(gen);
  }finally{isoRun=false;if(isoAgain){isoAgain=false;isoUpdate()}}
}
const isoMoved=()=>{clearTimeout(isoT);isoT=setTimeout(isoUpdate,900)};
function isoStart(){
  if(!radarMap)return;
  isoStop();
  mkPane('isobars',258);mkPane('isolab',270);
  isoGrp=L.layerGroup().addTo(radarMap);isoOn=true;
  radarMap.on('moveend',isoMoved);
  clearInterval(isoRef);isoRef=setInterval(isoUpdate,9e5);        // refresca de 15 em 15 min (o pgLoad só vai à rede quando passam 45 min)
  isoUpdate();
}
function isoStop(){
  isoGen++;isoOn=false;clearTimeout(isoT);clearInterval(isoRef);
  if(radarMap){
    try{radarMap.off('moveend',isoMoved)}catch(e){}
    if(isoGrp){try{radarMap.removeLayer(isoGrp)}catch(e){}}
    isoOld.forEach(g=>{try{radarMap.removeLayer(g)}catch(e){}});
  }
  isoOld.clear();isoGrp=null;
}


/* ============ M4 · 500 hPa spaghetti (GEFS 31 membros) ============
   Z500 global 2° (SkyEns.spaghetti) · contorno no nível escolhido (528/552/576 dam) para cada membro (fino, translúcido)
   e para a média do conjunto (grosso). Reutiliza o marching squares das isóbaras (isoMarch/isoChain/isoSmooth) numa
   grelha periódica estendida (±4° além de ±180°) para as linhas nunca quebrarem na linha de data. */
let spagActive=false,spagGrp=null,spagTok=0,spagLev=552,spagAtm=null,spagN=0,spagT=0;
const SPAG_PAD=2;
function spagStop(){
 spagTok++;clearTimeout(spagT);spagActive=false;
 if(spagGrp&&radarMap){try{radarMap.removeLayer(spagGrp)}catch(e){}}
 spagGrp=null;spagAtm=null;spagN=0;
 const sel=$('#rspag'),leg=$('#rleg4');if(sel)sel.hidden=true;if(leg)leg.hidden=true;
}
function spagChains(F,G,lv,it){
 const N=G.nx,ny=G.ny,st=G.step,P=SPAG_PAD,nx=N+2*P+1,lon0=-180-P*st;
 const E=new Float32Array(nx*ny),cols=new Int16Array(nx);
 for(let j=0;j<nx;j++){const raw=Math.round((lon0+j*st)/st);cols[j]=((raw%N)+N)%N}
 for(let y=0;y<ny;y++){const r=y*N,e=y*nx;for(let j=0;j<nx;j++)E[e+j]=F[r+cols[j]]}
 const segs=[];
 isoMarch(E,nx,ny,lv,(x1,y1,x2,y2)=>segs.push([x1,y1,x2,y2]));
 if(!segs.length)return[];
 const chains=isoChain(segs).filter(c=>c.length>2),out=[];
 for(const c of chains){
  const sm=isoSmooth(isoThin(c),it);
  out.push(sm.map(q=>[G.lat0+q[1]*st,lon0+q[0]*st]));
 }
 return out;
}
function spagSet(f,now){
 if(!spagActive||!spagN)return;
 tlHr=Math.max(6,Math.min(spagN,Math.round((+f||6)/6)*6));
 const sl=$('#rsl');if(sl&&+sl.value!==tlHr)sl.value=tlHr;
 tlPaint();clearTimeout(spagT);
 if(now)return spagApply();
 spagT=setTimeout(spagApply,140);
}
async function spagApply(){
 if(!spagActive||!radarMap||typeof SkyEns==='undefined'||!SkyEns.spaghetti)return;
 const tok=++spagTok,f=tlHr,lev=spagLev,kind='h500';
 radarBuffering(true);
 try{
  const T=await SkyEns.spaghetti(f);
  if(tok!==spagTok||!spagActive||!radarMap||radarKind!==kind)return;
  const thr=lev*10,grp=L.layerGroup();
  const pane=radarMap.getPane('spag')||radarMap.createPane('spag');pane.style.zIndex=256;pane.style.pointerEvents='none';
  const base={pane:'spag',interactive:false,lineCap:'round',lineJoin:'round',smoothFactor:.5};
  const mem=[];
  for(let mi=0;mi<T.members.length;mi++){
   const ch=spagChains(T.members[mi],T,thr,1);
   for(const c of ch)mem.push(c);
  }
  if(mem.length)L.polyline(mem,{...base,className:'spagm',color:'#1d5fd0',weight:1,opacity:.32}).addTo(grp);
  const mean=spagChains(T.mean,T,thr,2);
  if(mean.length){
   L.polyline(mean,{...base,className:'spagmean',color:'#ffffff',weight:5,opacity:.55}).addTo(grp);
   L.polyline(mean,{...base,className:'spagmean',color:'#14314f',weight:2.6,opacity:.95}).addTo(grp);
  }
  if(spagGrp){try{radarMap.removeLayer(spagGrp)}catch(e){}}
  spagGrp=grp;grp.addTo(radarMap);
  tlPaint();
 }catch(e){
  console.warn('[GEFS 500]',e&&e.message);
  if(tok===spagTok&&radarKind==='h500'){const n=$('#rnote');if(n)n.textContent=T2('500 hPa ensemble unavailable for this hour.','Conjunto de 500 hPa indisponível para esta hora.')}
 }finally{if(tok===spagTok)radarBuffering(false)}
}
async function spagStart(stale){
 const note=$('#rnote'),sl=$('#rsl'),pl=$('#rplay'),sel=$('#rspag'),leg=$('#rleg4');
 spagStop();
 if(typeof SkyEns==='undefined'||!SkyEns.spaghetti||!SkyEns.manifest){
  if(note)note.textContent=T2('500 hPa ensemble unavailable right now.','Conjunto de 500 hPa indisponível de momento.');
  return;
 }
 if(note)note.textContent=T2('Loading 500 hPa ensemble…','A carregar conjunto de 500 hPa…');
 if(sel){sel.hidden=false;$$('#rspag button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.sd===spagLev))}
 if(leg)leg.hidden=false;
 if(sl)sl.disabled=true;if(pl)pl.disabled=true;
 try{
  const m=await SkyEns.manifest();
  if(stale())return;
  const sec=m.spaghetti,hs=(m.hours||[]).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  if(!sec||!hs.length)throw new Error('sem bloco spaghetti');
  const cms=SkyEns.cycleMs(m.cycle),ageH=Math.max(0,(Date.now()-cms)/36e5);
  const f0=Math.max(hs[0],Math.min(hs[hs.length-1],Math.round(ageH/6)*6||hs[0]));
  spagActive=true;spagN=hs[hs.length-1];spagAtm={ts:cms,issued:m.issued,cycle:m.cycle,members:(m.members||[]).length||31};
  tlHr=f0;
  if(sl){sl.min=hs[0];sl.max=hs[hs.length-1];sl.step=6;sl.value=f0;sl.disabled=false;sl.setAttribute('aria-label',T2('Forecast lead time (NOAA GEFS, hours)','Prazo de previsão (NOAA GEFS, horas)'))}
  if(pl)pl.disabled=false;
  radarPlay=false;radarBtn();
  tlPaint();
  if(!spagGrp){const pane=radarMap.getPane('spag')||radarMap.createPane('spag');pane.style.zIndex=256;pane.style.pointerEvents='none';spagGrp=L.layerGroup().addTo(radarMap)}
  await spagApply();
 }catch(e){
  console.warn('[GEFS 500]',e&&e.message);
  if(!stale()&&note)note.textContent=T2('500 hPa ensemble unavailable right now.','Conjunto de 500 hPa indisponível de momento.');
  if(sel)sel.hidden=true;if(leg)leg.hidden=true;
 }
}

// "Do you see yonder cloud that's almost in shape of a camel?
//  ... By th' mass, and 'tis like a camel indeed."
// — William Shakespeare, Hamlet, Act III, Scene II

/* "I am but mad north-north-west: when the wind is southerly I know a hawk from a handsaw."
   — William Shakespeare, Hamlet, Act 2, Scene 2 */