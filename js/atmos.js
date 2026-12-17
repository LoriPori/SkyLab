/* Skylab · atmos.js — SkyAtm: motor de atmosfera (M1: manifest + tiles SLA2 + validação) · classic script, escopo global partilhado */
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

 /* ---------- diagnóstico (usado por `gfs --status` no terminal) ---------- */
 async function status(lat,lon){
  const out={ok:false,errors:[],notes:[]};
  let m;
  try{m=await manifest(true)}catch(e){out.errors.push(`${e.kind}: ${e.message}`);return out}
  const a=m.atmos,v1=m.v1,ag=age(a);
  out.v1={run:v1.run,ts:v1.ts,issued:v1.issued};
  out.atmos={cycle:a.cycle,ts:a.ts,issued:a.issued,cycleAgeMs:ag.cycleMs,issuedAgeMs:ag.issuedMs,levels:a.levels,hours:a.hours,
   maps:Object.keys(a.maps).length,profileTiles:Object.keys(a.profile.files).length,historyTiles:Object.keys(a.history.files).length,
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
 return{AtmError,VAR,manifest,loadTile,loadMap,parseTile,planeIndex,sample,tileIdx,tileName,status,age,TILE_DEG};
})();
