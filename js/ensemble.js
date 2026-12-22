/* Skylab · ensemble.js — SkyEns: GEFS 31-member ensemble (manifest, point tiles, daily statistics, 500 hPa spaghetti) · classic script, shared global scope */
/* ═══════════ ENSEMBLE — GEFS (NOAA/NCEP): 31 membros · chance de chuva · banda de temperatura · spaghetti a 500 hPa ═══════════
   Dados: /gfs/ens (manifest) e /gfs/e/<ciclo>/<tile>.bin (SLA2; ver PYTHON/gefs_tiles.py).
   Cache própria (`skylab-atmos-ens`): o service worker preserva ^skylab-atmos e o purge do GFS não lhe toca.
   Regras: sem DOM, sem dependências; um único nome global (SkyEns). Qualquer falha é lançada e quem chama cai no método antigo em silêncio.
   Cálculo: interpolação bilinear de cada membro ANTES de qualquer estatística; agrupamento diário pela data local do centro da janela de 6 h (≈ ±3 h). */
const SkyEns=(()=>{
 'use strict';
 const CACHE_NAME='skylab-atmos-ens',TAG='[Ens]',MAN_TTL=3e5,THRESH_MM=1;
 const warn=(...a)=>console.warn(TAG,...a);
 const base=()=>typeof WORKER!=='undefined'?WORKER:(typeof ATMO!=='undefined'&&ATMO&&ATMO.base?ATMO.base.replace('/v1',''):'');
 const atm=()=>{if(typeof SkyAtm==='undefined')throw new Error('SkyAtm indisponível');return SkyAtm};

 /* ---------- manifest (/gfs/ens → gefs/gefs.json, cache 5 min no worker) ---------- */
 let man=null,manAt=0,manP=null;
 const validManifest=m=>!!(m&&m.v===1&&/^\d{10}$/.test(m.cycle||'')&&Array.isArray(m.members)&&m.members.length===31&&
  Array.isArray(m.hours)&&m.hours.length&&m.vars&&m.point&&m.point.files&&m.spaghetti&&m.spaghetti.files);
 async function manifest(force){
  if(!force&&man&&Date.now()-manAt<MAN_TTL)return man;
  if(manP)return manP;
  manP=(async()=>{
   try{
    const r=await fetch(base()+'/gfs/ens',{signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const m=await r.json();
    if(!validManifest(m))throw new Error('manifest GEFS inválido');
    man=m;manAt=Date.now();purge(m.cycle);return man;
   }catch(e){
    warn('manifest',e&&e.message||String(e));throw e;
   }finally{manP=null}
  })();
  return manP;
 }
 async function purge(keepCycle){
  const A=atm();if(!A.hasCache||!A.hasCache())return;
  try{
   const c=await caches.open(CACHE_NAME);
   for(const rq of await c.keys()){const mm=/\/gfs\/e\/(\d{10})\//.exec(rq.url);if(mm&&mm[1]!==keepCycle)await c.delete(rq)}
  }catch(e){}
 }

 /* ---------- point tiles (1°, 10°×10° com halo de 1 célula; APCP/TMAX/TMIN × 31 membros × 32 passos) ---------- */
 const ptCache=new Map();
 function tileIdx(lat,lon,sec){
  const T=+sec.tile||10,NR=Math.round(180/T),NC=Math.round(360/T);
  const r=Math.min(NR-1,Math.max(0,Math.floor((lat+90)/T)));
  const c=Math.floor((((lon%360)+360)%360)/T)%NC;
  return{r,c,key:'r'+r+'c'+c};
 }
 async function pointTile(lat,lon){
  const m=await manifest(),sec=m.point,idx=tileIdx(lat,lon,sec),bytes=sec.files[idx.key];
  if(!bytes)throw new Error('tile '+idx.key+' em falta no manifest GEFS');
  const ck=m.cycle+'|'+idx.key,hit=ptCache.get(ck);
  if(hit){ptCache.delete(ck);ptCache.set(ck,hit);return hit}
  const A=atm();
  const t=A.parseTile(await A.fetchBin(`/gfs/e/${m.cycle}/${sec.prefix}${idx.key}.bin`,bytes,CACHE_NAME));
  if(t.cycle!==+m.cycle||t.nt!==sec.nt||t.npl!==sec.nplanes||Math.abs(t.step-sec.res)>1e-6)
   throw new Error(`tile ${idx.key}: cabeçalho não corresponde ao manifest (ciclo ${t.cycle}, nt ${t.nt}, planos ${t.npl})`);
  t.key=idx.key;t._idx=new Map();
  t.planes.forEach((p,i)=>{const k=p.id+'|'+(p.member!=null?p.member:0);if(!t._idx.has(k))t._idx.set(k,i)});
  ptCache.set(ck,t);while(ptCache.size>6)ptCache.delete(ptCache.keys().next().value);
  return t;
 }

 /* ---------- datas locais: centro da janela de 6 h (fim fh → centro fh−3 h) no fuso do local ---------- */
 const cycleMs=c=>Date.UTC(+c.slice(0,4),+c.slice(4,6)-1,+c.slice(6,8),+c.slice(8,10));
 function dayFn(tz,offsetSec,lon){
  if(tz){try{
   const f=new Intl.DateTimeFormat('en-US',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'});
   const fn=ms=>{const o={};for(const p of f.formatToParts(new Date(ms)))if(p.type!=='literal')o[p.type]=p.value;return o.year+'-'+o.month+'-'+o.day};
   fn(new Date());return fn;                                                              // valida o fuso (ex.: 'Europe/Lisbon')
  }catch(e){}}
  const off=Number.isFinite(offsetSec)?offsetSec*1000:Math.round(lon/15)*3600e3;           // reserva: offset fixo da API ou ≈ lon/15
  return ms=>new Date(ms+off).toISOString().slice(0,10);
 }

 /* ---------- estatísticas ---------- */
 function percentile(sorted,p){
  const n=sorted.length;if(!n)return null;
  const pos=(n-1)*p,lo=Math.floor(pos),hi=Math.ceil(pos);
  return +(sorted[lo]+(sorted[hi]-sorted[lo])*(pos-lo)).toFixed(2);
 }
 const percentiles=vals=>{const s=vals.slice().sort((a,b)=>a-b);return{p10:percentile(s,.1),p50:percentile(s,.5),p90:percentile(s,.9)}};
 /* chance de chuva: membros com total diário ≥ limiar / total · passos de 5% com <5% e >95% nos extremos */
 function rainStats(vals,threshold){
  threshold=threshold==null?THRESH_MM:threshold;
  const total=vals?vals.length:0;let wet=0;
  for(let i=0;i<total;i++)if(vals[i]>=threshold)wet++;
  const pct=total?wet/total*100:0;
  const label=total===0||wet===0||pct<5?'<5%':pct>95?'>95%':Math.round(pct/5)*5+'%';
  return{wet,total,pct:+pct.toFixed(1),label,runs:`${wet} of ${total} runs`};
 }
 /* banda centrada no valor mostrado (IPMA/Open-Meteo): low = shown + (p10 − p50) · high = shown + (p90 − p50) */
 function bandFor(day,shownHigh,shownLow){
  if(!day||!day.tmax||!day.tmin)return null;
  const x=day.tmax,n=day.tmin;
  const hi0=shownHigh+(x.p10-x.p50),hi1=shownHigh+(x.p90-x.p50);
  const lo0=shownLow+(n.p10-n.p50),lo1=shownLow+(n.p90-n.p50);
  if(![hi0,hi1,lo0,lo1].every(Number.isFinite))return null;
  return{highLow:+hi0.toFixed(2),highHigh:+hi1.toFixed(2),lowLow:+lo0.toFixed(2),lowHigh:+lo1.toFixed(2),
   low:+Math.min(lo0,hi0).toFixed(2),high:+Math.max(hi1,lo1).toFixed(2),
   p10max:x.p10,p50max:x.p50,p90max:x.p90,p10min:n.p10,p50min:n.p50,p90min:n.p90};
 }

 /* ---------- valores diários por membro + estatísticas ----------
   Devolve {cycle, members:31, days:[{date, windows:[f…], members:{apcp[31], tmax[31], tmin[31]}, rain:{wet,total,pct,label,runs}, tmax:{p10,p50,p90}, tmin:{…}}], byDate} */
 async function daily(lat,lon,opts){
  opts=opts||{};
  lat=Math.max(-90,Math.min(90,+lat));lon=((+lon%360)+360)%360;
  if(!Number.isFinite(lat)||!Number.isFinite(lon))throw new Error('coordenadas inválidas');
  let tz=opts.tz||opts.timezone||null,off=opts.utcOffsetSeconds;
  if(!tz&&typeof data!=='undefined'&&data&&typeof data.timezone==='string')tz=data.timezone;
  if(!Number.isFinite(off)&&typeof data!=='undefined'&&data&&Number.isFinite(data.utc_offset_seconds))off=data.utc_offset_seconds;
  const m=await manifest(),sec=m.point,t=await pointTile(lat,lon),A=atm();
  const N=+sec.nmembers||m.members.length,id=m.vars;
  const times=(t.times||[]).map(Number);
  const piA=[],piX=[],piN=[];
  for(let mi=0;mi<N;mi++){
   const a=t._idx.get(id.APCP+'|'+mi),x=t._idx.get(id.TMAX+'|'+mi),n=t._idx.get(id.TMIN+'|'+mi);
   if(a==null||x==null||n==null)throw new Error('membro '+mi+' em falta no tile '+t.key);
   piA.push(a);piX.push(x);piN.push(n);
  }
  const dayOf=dayFn(tz,off,lon),cms=cycleMs(m.cycle),map=new Map();
  for(let ti=0;ti<times.length;ti++){
   const fh=times[ti];if(!Number.isFinite(fh))continue;
   if(opts.hours&&opts.hours.indexOf(fh)<0)continue;
   const date=dayOf(cms+(fh-3)*36e5);                                                    // centro da janela [fh−6, fh]
   let d=map.get(date);
   if(!d){d={date,windows:[],apcp:new Array(N).fill(0),tmax:new Array(N).fill(-Infinity),tmin:new Array(N).fill(Infinity)};map.set(date,d)}
   d.windows.push(fh);
   for(let mi=0;mi<N;mi++){
    const a=A.sample(t,ti,piA[mi],lat,lon),x=A.sample(t,ti,piX[mi],lat,lon),n=A.sample(t,ti,piN[mi],lat,lon);
    d.apcp[mi]+=a>0?a:0;
    if(x>d.tmax[mi])d.tmax[mi]=x;
    if(n<d.tmin[mi])d.tmin[mi]=n;
   }
  }
  const days=[...map.values()].sort((a,b)=>a.date<b.date?-1:1).map(d=>{
   const apcp=d.apcp.map(v=>+v.toFixed(2)),tmax=d.tmax.map(v=>+v.toFixed(2)),tmin=d.tmin.map(v=>+v.toFixed(2));
   return{date:d.date,windows:d.windows,members:{apcp,tmax,tmin},rain:rainStats(apcp,THRESH_MM),tmax:percentiles(tmax),tmin:percentiles(tmin)};
  });
  const byDate={};for(const d of days)byDate[d.date]=d;
  return{cycle:m.cycle,ts:m.ts,issued:m.issued,members:N,hours:times,tz:tz||null,days,byDate};
 }

 /* ---------- spaghetti: Z500 global 2° (91×180), 31 membros por ficheiro (z_fHHH) ---------- */
 const spagCache=new Map();
 async function spaghetti(hour){
  const m=await manifest(),sec=m.spaghetti,hh=String(Math.max(0,Math.round(+hour||0))).padStart(3,'0');
  if(!sec.files||!sec.files[hh])throw new Error('f'+hh+' não listado no manifest GEFS');
  const ck=m.cycle+'|'+hh,hit=spagCache.get(ck);
  if(hit){spagCache.delete(ck);spagCache.set(ck,hit);return hit}
  const A=atm();
  const t=A.parseTile(await A.fetchBin(`/gfs/e/${m.cycle}/${sec.prefix}${hh}.bin`,sec.files[hh],CACHE_NAME));
  if(t.cycle!==+m.cycle||t.nt!==sec.nt||t.nx!==sec.nx||t.ny!==sec.ny||t.npl!==sec.nmembers||Math.abs(t.step-sec.res)>1e-6)
   throw new Error(`Z500 f${hh}: cabeçalho não corresponde ao manifest (${t.nx}×${t.ny}×${t.npl})`);
  const n=t.nx*t.ny,N=sec.nmembers,members=new Array(N),mean=new Float32Array(n);
  for(let pi=0;pi<t.npl;pi++){
   const p=t.planes[pi],mi=p.member!=null?p.member:pi;
   if(mi<0||mi>=N)throw new Error('membro inválido no tile Z500');
   const a=new Float32Array(n),o=pi*n;
   for(let k=0;k<n;k++){const v=t.q[o+k]/p.sc-p.off;a[k]=v;mean[k]+=v/N}
   members[mi]=a;
  }
  for(let mi=0;mi<N;mi++)if(!members[mi])throw new Error('membro '+mi+' em falta no tile Z500');
  const res={cycle:m.cycle,hour:+hh,lat0:t.lat0,lon0:t.lon0,step:t.step,nx:t.nx,ny:t.ny,members,mean,nmembers:N};
  spagCache.set(ck,res);while(spagCache.size>8)spagCache.delete(spagCache.keys().next().value);
  return res;
 }

 return{CACHE_NAME,manifest,daily,rainStats,percentile,percentiles,bandFor,spaghetti,pointTile,cycleMs};
})();
