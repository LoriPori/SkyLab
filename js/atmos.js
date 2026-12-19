/* Skylab · atmos.js — SkyAtm: motor de atmosfera (M1: manifest + tiles SLA2 + validação · M2: mapas por hora, Worker, interpolação temporal) · classic script, escopo global partilhado */
/* ═══════════ ATMOS — manifest `atmos`, tiles SLA2 (mapas / perfis / histórico), cache local, validação do contrato ═══════════
   Contrato do formato: ver o docstring de PYTHON/gfs_tiles.py. Aqui só se LÊ; o pipeline é quem escreve.
   Regras: sem DOM, sem dependências; um único nome global (SkyAtm). Erros têm classe (AtmError.kind):
     manifest · bytes · header · size · domain · nodata · fetch                                                          */
const SkyAtm=(()=>{
 'use strict';
 const CACHE_NAME='skylab-atmos-v1',MAN_TTL=3e5,TILE_DEG=30,TAG='[Atmos]';
 const VAR={T:1,Q:2,U:3,V:4,W:5,Z:6,T2:10,TD2:11,PS:12,U10:13,V10:14,CAPE:15,PWAT:16,PMSL:17};
 class AtmError extends Error{constructor(kind,msg){super(msg);this.name='AtmError';this.kind=kind}}
 const base=()=>typeof WORKER!=='undefined'?WORKER:(typeof ATMO!=='undefined'&&ATMO&&ATMO.base?ATMO.base.replace('/v1',''):'');
 const warn=(...a)=>console.warn(TAG,...a);

 /* ---------- manifest (bloco `atmos` do mesmo /gfs/manifest que o radar usa; o resto do manifest não é tocado) ---------- */
 let man=null,manAt=0,manP=null;
 async function manifest(force){
  if(!force&&man&&Date.now()-manAt<MAN_TTL)return man;
  if(manP)return manP;
  manP=(async()=>{
   try{
    const r=await fetch(base()+'/gfs/manifest',{signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new AtmError('manifest','HTTP '+r.status);
    const m=await r.json(),a=m&&m.atmos;
    if(!a||a.av!==2||!/^\d{10}$/.test(a.cycle||'')||!a.profile||!a.history||!a.maps||!Array.isArray(a.levels)||!Array.isArray(a.hours))
     throw new AtmError('manifest','sem bloco atmos válido (av:2)');
    man={v1:m,atmos:a};manAt=Date.now();purge(a.cycle);return man;
   }catch(e){
    const k=e instanceof AtmError?e:new AtmError('manifest',e&&e.message||String(e));
    warn(k.kind,k.message);throw k;
   }finally{manP=null}
  })();
  return manP;
 }
 /* idade dos dados: `ts` = hora do ciclo (validade da análise) · `issued` = quando o pipeline o publicou */
 const age=a=>({cycleMs:Date.now()-a.ts,issuedMs:Date.now()-a.issued});

 /* ---------- cache local (Cache API) — o service worker ignora pedidos a outra origem, por isso é aqui ---------- */
 const hasCache=()=>typeof caches!=='undefined'&&caches&&typeof caches.open==='function';
 async function purge(keepCycle){
  if(!hasCache())return;
  try{
   const c=await caches.open(CACHE_NAME);
   for(const rq of await c.keys()){const m=/\/gfs\/a\/(\d{10})\//.exec(rq.url);if(m&&m[1]!==keepCycle)await c.delete(rq)}
  }catch(e){}
 }
 async function gunzip(ab){
  const h=new Uint8Array(ab,0,2);
  if(h[0]!==0x1f||h[1]!==0x8b)return ab;                                  // já vem em claro
  return new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 }
 /* descarrega (ou lê da cache) o ficheiro gzip e valida o TAMANHO COMPRIMIDO contra o manifest antes de o descomprimir */
 async function fetchBin(path,expectBytes){
  const url=base()+path;
  let ab=null,c=null;
  if(hasCache()){try{c=await caches.open(CACHE_NAME);const hit=await c.match(url);if(hit)ab=await hit.arrayBuffer()}catch(e){c=null}}
  if(ab&&expectBytes&&ab.byteLength!==expectBytes){ab=null;try{c&&await c.delete(url)}catch(e){}}   // cache corrompida: descarrega de novo
  if(!ab){
   let r;
   try{r=await fetch(url,{signal:AbortSignal.timeout(60000)})}catch(e){throw new AtmError('fetch',(e&&e.message)||'sem ligação')}
   if(!r.ok)throw new AtmError('fetch','HTTP '+r.status+' '+path);
   ab=await r.arrayBuffer();
   if(expectBytes&&ab.byteLength!==expectBytes)throw new AtmError('bytes',`${path}: recebidos ${ab.byteLength} B, o manifest diz ${expectBytes} B`);
   if(c){try{await c.put(url,new Response(ab.slice(0),{headers:{'Content-Type':'application/octet-stream'}}))}catch(e){}}
  }
  return gunzip(ab);
 }

 /* ---------- SLA2: cabeçalho + delta por linha (little-endian; todos os browsers actuais o são) ---------- */
 function parseTile(ab){
  if(!(ab instanceof ArrayBuffer)||ab.byteLength<36)throw new AtmError('header','ficheiro demasiado curto');
  const dv=new DataView(ab);
  if(dv.getUint32(0,false)!==0x534c4132)throw new AtmError('header','magic inválido (esperava SLA2)');
  if(dv.getUint8(4)!==2)throw new AtmError('header','versão '+dv.getUint8(4)+' não suportada');
  const kind=dv.getUint8(5),pay=dv.getUint32(8,true),cycle=dv.getUint32(12,true),lat0=dv.getFloat32(16,true),lon0=dv.getFloat32(20,true),step=dv.getFloat32(24,true),
   nx=dv.getUint16(28,true),ny=dv.getUint16(30,true),nt=dv.getUint16(32,true),npl=dv.getUint16(34,true),hl=36+2*nt+12*npl;
  if(nx*ny*nt*npl*2!==pay||ab.byteLength!==hl+pay)
   throw new AtmError('size',`tamanho: nx·ny·nt·planos·2=${nx*ny*nt*npl*2}, payloadBytes=${pay}, ficheiro=${ab.byteLength}, cabeçalho=${hl}`);
  const times=[];for(let i=0;i<nt;i++)times.push(dv.getInt16(36+2*i,true));
  const planes=[];
  for(let i=0;i<npl;i++){const o=36+2*nt+12*i;planes.push({id:dv.getUint8(o),level:dv.getUint16(o+2,true),sc:dv.getFloat32(o+4,true),off:dv.getFloat32(o+8,true)})}
  const d=new Uint16Array(ab,hl,pay/2),q=new Uint16Array(d.length);
  for(let o=0;o<d.length;o+=nx){let p=0;for(let x=0;x<nx;x++){p=(p+d[o+x])&65535;q[o+x]=p}}
  return{kind,cycle,lat0,lon0,step,nx,ny,nt,npl,times,planes,q};
 }
 const planeIndex=(t,id,level)=>t.planes.findIndex(p=>p.id===id&&p.level===(level||0));
 /* valor dequantizado de um nó (t = índice de tempo, p = índice de plano, y/x = linha/coluna no tile) */
 function nodeVal(t,ti,pi,y,x){const p=t.planes[pi];return t.q[((ti*t.npl+pi)*t.ny+y)*t.nx+x]/p.sc-p.off}
 /* bilinear dentro do tile (a longitude dá a volta: o tile tem halo de 1 célula, por isso 1 nó para cada lado chega) */
 function sample(t,ti,pi,lat,lon){
  const fy=(lat-t.lat0)/t.step,fx=((((lon-t.lon0)%360)+360)%360)/t.step;
  if(!(fy>=0&&fy<=t.ny-1&&fx>=0&&fx<=t.nx-1))throw new AtmError('domain',`(${lat.toFixed(2)}, ${lon.toFixed(2)}) fora do tile`);
  const y0=Math.min(t.ny-2,Math.floor(fy)),x0=Math.min(t.nx-2,Math.floor(fx)),ty=fy-y0,tx=fx-x0;
  const a=nodeVal(t,ti,pi,y0,x0),b=nodeVal(t,ti,pi,y0,x0+1),c=nodeVal(t,ti,pi,y0+1,x0),d=nodeVal(t,ti,pi,y0+1,x0+1);
  const v=a*(1-tx)*(1-ty)+b*tx*(1-ty)+c*(1-tx)*ty+d*tx*ty;
  if(!Number.isFinite(v))throw new AtmError('nodata','valor não finito');
  return v;
 }
 const tileIdx=(lat,lon)=>({r:Math.min(5,Math.max(0,Math.floor((lat+90)/TILE_DEG))),c:Math.floor((((lon%360)+360)%360)/TILE_DEG)%12});
 const tileName=(kind,lat,lon)=>{const i=tileIdx(lat,lon);return{...i,key:`r${i.r}c${i.c}`}};

 /* ---------- carregar tiles com todas as validações cruzadas (manifest ↔ ficheiro) ---------- */
 async function loadTile(kind,lat,lon){      // kind: 'profile' | 'history'
  const{atmos:a}=await manifest(),sec=a[kind];
  if(!sec)throw new AtmError('manifest','secção '+kind+' em falta');
  const n=tileName(kind,lat,lon),bytes=sec.files[n.key];
  if(!bytes)throw new AtmError('manifest',`tile ${n.key} não listado no manifest`);
  const ab=await fetchBin(`/gfs/a/${a.cycle}/${sec.prefix}${n.key}.bin`,bytes),t=parseTile(ab);
  if(t.cycle!==+a.cycle||t.nt!==sec.nt||t.npl!==sec.nplanes||Math.abs(t.step-sec.res)>1e-6)
   throw new AtmError('header',`o cabeçalho de ${n.key} não corresponde ao manifest (ciclo ${t.cycle}, nt ${t.nt}, planos ${t.npl})`);
  t.key=n.key;t.cycleStr=a.cycle;return t;
 }
 async function loadMap(hour,field){          // hour>0 (f000 continua a ser o ficheiro v1 do radar.js)
  const{atmos:a}=await manifest(),e=a.maps[String(hour)]&&a.maps[String(hour)][field];
  if(!e)throw new AtmError('manifest',`mapa f${hour} ${field} não listado`);
  const t=parseTile(await fetchBin(`/gfs/a/${a.cycle}/${e.f}.bin`,e.bytes));
  if(t.nx!==e.w||t.ny!==e.h||t.npl!==e.planes)throw new AtmError('header',`mapa ${e.f}: ${t.nx}×${t.ny}×${t.npl} ≠ manifest ${e.w}×${e.h}×${e.planes}`);
  return t;
 }

 /* ═══════════ M2 — mapas por hora: descodificação num Web Worker, cache com limite de memória, interpolação no tempo ═══════════
    Um «grid» é {w,h,st,lat0,lon0,planes:[Float32Array…]} com a linha 0 a sul e a coluna 0 em lon0 (mesmo formato dos campos v1 do radar.js).
    Unidades esperadas (as do v1): vento u/v em m/s · temperatura em °C · pmsl em hPa. Valores fora destes intervalos → AtmError('nodata'). */
 /* dequantiza um tile SLA2 já lido por parseTile → um Float32Array por (tempo × plano), índice ti*npl+pi. Corre no Worker e no fallback */
 function deq(t){
  const n=t.nx*t.ny,f=[];
  for(let ti=0;ti<t.nt;ti++)for(let pi=0;pi<t.npl;pi++){
   const p=t.planes[pi],o=(ti*t.npl+pi)*n,a=new Float32Array(n);
   for(let k=0;k<n;k++)a[k]=t.q[o+k]/p.sc-p.off;
   f.push(a);
  }
  return{kind:t.kind,cycle:t.cycle,lat0:t.lat0,lon0:t.lon0,step:t.step,nx:t.nx,ny:t.ny,nt:t.nt,npl:t.npl,times:t.times,planes:t.planes,f};
 }
 let wk=null,wkTried=false,wkId=0;const wkP=new Map();
 function worker(){
  if(wk||wkTried)return wk;
  wkTried=true;
  try{
   const src='class AtmError extends Error{constructor(k,m){super(m);this.kind=k}}\n'+parseTile+'\n'+deq+
    '\nself.onmessage=e=>{const{id,ab}=e.data;try{const r=deq(parseTile(ab));self.postMessage({id,r},r.f.map(a=>a.buffer))}catch(x){self.postMessage({id,err:{kind:x.kind||"bytes",msg:x.message}})}};';
   const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
   wk=new Worker(url);
   wk.onmessage=e=>{const{id,r,err}=e.data,p=wkP.get(id);if(!p)return;wkP.delete(id);err?p.rej(new AtmError(err.kind,err.msg)):p.res(r)};
   wk.onerror=()=>{warn('worker indisponível — a descodificar na thread principal');const w=wk;wk=null;try{w.terminate()}catch(e){}const ps=[...wkP.values()];wkP.clear();ps.forEach(p=>p.fb())};
  }catch(e){wk=null}
  return wk;
 }
 function decodeTile(ab){                    // ab: ArrayBuffer já em claro (sem gzip) · não é transferido, para o fallback o poder usar
  const w=worker(),local=()=>deq(parseTile(ab));
  if(!w)return Promise.resolve().then(local);
  return new Promise((res,rej)=>{
   const id=++wkId;
   wkP.set(id,{res,rej,fb:()=>{try{res(local())}catch(e){rej(e)}}});
   try{w.postMessage({id,ab})}catch(e){wkP.delete(id);try{res(local())}catch(x){rej(x)}}
  });
 }

 const RANGE={wind:[-150,150],temp:[-100,70],pmsl:[850,1090]};
 const FC=new Map();let fcBytes=0;const FC_MAX=96e6;       // cache de grids por ciclo|hora|campo (mais antigos saem primeiro; ~96 MB no máximo)
 function fcTrim(){
  for(const[k,e]of FC){
   if(fcBytes<=FC_MAX)break;
   if(e.bytes){fcBytes-=e.bytes;FC.delete(k)}
  }
 }
 function fcPurge(cycle){for(const[k,e]of FC)if(!k.startsWith(cycle+'|')){fcBytes-=e.bytes||0;FC.delete(k)}}
 async function mapGrid(field,hour){          // hour: inteiro listado no manifest (>0 ; a hora 0 é o ficheiro v1 do radar.js)
  const{atmos:a}=await manifest();
  fcPurge(a.cycle);
  const key=a.cycle+'|'+hour+'|'+field,hit=FC.get(key);
  if(hit){FC.delete(key);FC.set(key,hit);return hit.p}           // toca: passa para o fim (mais recente)
  const ent={p:null,bytes:0};
  ent.p=(async()=>{
   const hm=a.maps[String(hour)],e=hm&&hm[field];
   if(!e)throw new AtmError('manifest',`mapa f${hour} «${field}» não listado (campos disponíveis: ${hm?Object.keys(hm).join(', '):'hora em falta'})`);
   const t=await decodeTile(await fetchBin(`/gfs/a/${a.cycle}/${e.f}.bin`,e.bytes));
   if(t.cycle!==+a.cycle||t.nx!==e.w||t.ny!==e.h||t.npl!==e.planes)
    throw new AtmError('header',`mapa ${e.f}: ${t.nx}×${t.ny}×${t.npl} (ciclo ${t.cycle}) ≠ manifest ${e.w}×${e.h}×${e.planes}`);
   if(!(t.step>0))throw new AtmError('header',`mapa ${e.f}: passo inválido ${t.step}`);
   const r=RANGE[field];
   if(r)for(const pl of t.f){                                    // sanidade: unidades erradas ou lixo → classe 'nodata', o radar volta ao «agora»
    let lo=Infinity,hi=-Infinity;for(let k=0;k<pl.length;k+=7){const v=pl[k];if(v<lo)lo=v;if(v>hi)hi=v}
    if(!(lo>=r[0]&&hi<=r[1]))throw new AtmError('nodata',`mapa ${e.f}: valores ${lo.toFixed(1)}…${hi.toFixed(1)} fora do intervalo esperado de ${field} (${r[0]}…${r[1]})`);
   }
   const g={hour,cycle:a.cycle,w:t.nx,h:t.ny,st:t.step,lat0:t.lat0,lon0:t.lon0,planes:t.f};
   ent.bytes=t.f.reduce((s,x)=>s+x.byteLength,0);fcBytes+=ent.bytes;fcTrim();
   return g;
  })();
  FC.set(key,ent);
  ent.p.catch(()=>{if(FC.get(key)===ent)FC.delete(key)});
  return ent.p;
 }
 /* bilinear num grid (a longitude dá a volta se o grid cobrir os 360°) */
 function bil(g,pi,lat,lon){
  const w=g.w,h=g.h,st=g.st,f=g.planes[pi],la=Math.max(g.lat0,Math.min(g.lat0+(h-1)*st,lat)),fy=(la-g.lat0)/st,y0=Math.min(h-2,Math.floor(fy)),ty=fy-y0;
  const wrap=w*st>=359.9,fx=((((lon-g.lon0)%360)+360)%360)/st;
  let x0=Math.floor(fx),tx=fx-x0;
  if(wrap)x0%=w;else if(x0>w-2){x0=w-2;tx=1}
  const x1=wrap?(x0+1)%w:x0+1,r0=y0*w,r1=r0+w;
  return f[r0+x0]*(1-tx)*(1-ty)+f[r0+x1]*tx*(1-ty)+f[r1+x0]*(1-tx)*ty+f[r1+x1]*tx*ty;
 }
 const sameGeo=(a,b)=>a.w===b.w&&a.h===b.h&&Math.abs(a.st-b.st)<1e-6&&Math.abs(a.lat0-b.lat0)<1e-6&&Math.abs(a.lon0-b.lon0)<1e-6;
 function resample(g,to){                    // g → geometria de `to` (bilinear)
  const planes=g.planes.map((_,pi)=>{
   const o=new Float32Array(to.w*to.h);
   for(let y=0;y<to.h;y++)for(let x=0;x<to.w;x++)o[y*to.w+x]=bil(g,pi,to.lat0+y*to.st,to.lon0+x*to.st);
   return o;
  });
  return{...g,w:to.w,h:to.h,st:to.st,lat0:to.lat0,lon0:to.lon0,planes};
 }
 function lerpGrid(A,B,k){                   // (1-k)·A + k·B, no grid mais fino dos dois
  if(!sameGeo(A,B)){if(A.w>=B.w)B=resample(B,A);else A=resample(A,B)}
  const planes=A.planes.map((pa,pi)=>{const pb=B.planes[pi],o=new Float32Array(pa.length),k1=1-k;for(let i=0;i<pa.length;i++)o[i]=pa[i]*k1+pb[i]*k;return o});
  return{w:A.w,h:A.h,st:A.st,lat0:A.lat0,lon0:A.lon0,planes};
 }
 const hoursOf=a=>a.hours.map(Number).filter(Number.isFinite).sort((x,y)=>x-y);
 /* campo na hora fh (horas desde o ciclo, pode ser fraccionária) · v0: async()=>grid do ficheiro v1 (hora 0). Devolve {…grid, fh, cycle} */
 async function fieldAt(field,fh,v0){
  const{atmos:a}=await manifest(),hs=hoursOf(a);
  if(!hs.length)throw new AtmError('manifest','sem horas no manifest');
  fh=Math.max(hs[0],Math.min(hs[hs.length-1],fh));
  let i=0;while(i<hs.length-2&&fh>=hs[i+1])i++;
  const h0=hs[i],h1=hs[Math.min(i+1,hs.length-1)];
  const get=h=>{if(h===0){if(!v0)throw new AtmError('manifest','hora 0 sem fornecedor v1');return Promise.resolve(v0()).then(g=>{if(!g)throw new AtmError('fetch','campo v1 indisponível');return g})}return mapGrid(field,h)};
  const k=h1>h0?(fh-h0)/(h1-h0):0;
  const[A,B]=await Promise.all([get(h0),k>1e-6?get(h1):null]);
  const g=B?lerpGrid(A,B,k):{w:A.w,h:A.h,st:A.st,lat0:A.lat0,lon0:A.lon0,planes:A.planes};
  g.fh=fh;g.cycle=a.cycle;
  const nx=hs[Math.min(hs.length-1,i+2)],pv=hs[Math.max(0,i-1)];  // vizinhas (±1 passo) em segundo plano, sem bloquear nem gerar erros
  for(const h of[nx,pv])if(h>0&&h!==h0&&h!==h1)mapGrid(field,h).catch(()=>{});
  return g;
 }
 async function preload(fields,fh){            // hora actual + vizinhas, só os campos pedidos
  const{atmos:a}=await manifest(),hs=hoursOf(a).filter(h=>h>0);
  const near=hs.filter(h=>Math.abs(h-fh)<=6+1e-6||(h>fh&&h<=fh+12));
  for(const f of fields)for(const h of near)mapGrid(f,h).catch(()=>{});
 }

 /* ---------- diagnóstico (usado por `gfs --status` no terminal) ---------- */
 async function status(lat,lon){
  const out={ok:false,errors:[],notes:[]};
  let m;
  try{m=await manifest(true)}catch(e){out.errors.push(`${e.kind}: ${e.message}`);return out}
  const a=m.atmos,v1=m.v1,ag=age(a);
  out.v1={run:v1.run,ts:v1.ts,issued:v1.issued};
  out.atmos={cycle:a.cycle,ts:a.ts,issued:a.issued,cycleAgeMs:ag.cycleMs,issuedAgeMs:ag.issuedMs,levels:a.levels,hours:a.hours,
   maps:Object.keys(a.maps).length,mapFields:Object.keys(a.maps[Object.keys(a.maps)[0]]||{}),profileTiles:Object.keys(a.profile.files).length,historyTiles:Object.keys(a.history.files).length,
   historyCycles:a.history.cycles.length,
   bytes:{maps:Object.values(a.maps).reduce((s,h)=>s+Object.values(h).reduce((q,e)=>q+e.bytes,0),0),
    profile:Object.values(a.profile.files).reduce((s,b)=>s+b,0),history:Object.values(a.history.files).reduce((s,b)=>s+b,0)}};
  if(Number.isFinite(lat)&&Number.isFinite(lon)){
   out.point={lat,lon};
   for(const kind of['profile','history']){
    try{
     const t0=performance.now(),t=await loadTile(kind,lat,lon),ms=performance.now()-t0,r={key:t.key,ms:Math.round(ms),nx:t.nx,ny:t.ny,nt:t.nt,npl:t.npl,times:t.times};
     if(kind==='profile'){
      const g=(id,lv)=>{const pi=planeIndex(t,id,lv);return pi<0?null:sample(t,0,pi,lat,lon)};
      r.sample={t2:g(VAR.T2,0),td2:g(VAR.TD2,0),ps:g(VAR.PS,0),t850:g(VAR.T,850),z500:g(VAR.Z,500),cape:g(VAR.CAPE,0),pwat:g(VAR.PWAT,0)};
     }else{
      const pi=planeIndex(t,VAR.T,850);r.sample={t850_oldest:sample(t,0,pi,lat,lon),t850_newest:sample(t,t.nt-1,pi,lat,lon)};
     }
     out[kind]=r;
    }catch(e){out.errors.push(`${kind}: ${e.kind||'erro'}: ${e.message}`)}
   }
  }
  out.ok=!out.errors.length;
  return out;
 }
 return{AtmError,VAR,manifest,loadTile,loadMap,parseTile,planeIndex,sample,tileIdx,tileName,status,age,TILE_DEG,mapGrid,fieldAt,preload,bil,decodeTile};
})();