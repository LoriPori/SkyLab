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
 async function fetchBin(path,expectBytes,cacheName){
  const url=base()+path,cn=cacheName||CACHE_NAME;
  let ab=null,c=null;
  if(hasCache()){try{c=await caches.open(cn);const hit=await c.match(url);if(hit)ab=await hit.arrayBuffer()}catch(e){c=null}}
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
  if(!ab||typeof ab.byteLength!=='number'||ab.byteLength<36)throw new AtmError('header','ficheiro demasiado curto');
  const dv=new DataView(ab);
  if(dv.getUint32(0,false)!==0x534c4132)throw new AtmError('header','magic inválido (esperava SLA2)');
  if(dv.getUint8(4)!==2)throw new AtmError('header','versão '+dv.getUint8(4)+' não suportada');
  const kind=dv.getUint8(5),pay=dv.getUint32(8,true),cycle=dv.getUint32(12,true),lat0=dv.getFloat32(16,true),lon0=dv.getFloat32(20,true),step=dv.getFloat32(24,true),
   nx=dv.getUint16(28,true),ny=dv.getUint16(30,true),nt=dv.getUint16(32,true),npl=dv.getUint16(34,true),hl=36+2*nt+12*npl;
  if(nx*ny*nt*npl*2!==pay||ab.byteLength!==hl+pay)
   throw new AtmError('size',`tamanho: nx·ny·nt·planos·2=${nx*ny*nt*npl*2}, payloadBytes=${pay}, ficheiro=${ab.byteLength}, cabeçalho=${hl}`);
  const times=[];for(let i=0;i<nt;i++)times.push(dv.getInt16(36+2*i,true));
  const planes=[];
  for(let i=0;i<npl;i++){const o=36+2*nt+12*i;planes.push({id:dv.getUint8(o),member:dv.getUint8(o+1),level:dv.getUint16(o+2,true),sc:dv.getFloat32(o+4,true),off:dv.getFloat32(o+8,true)})}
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

 /* ═══════════ M3 — coluna vertical + termodinâmica (skew-T, CAPE/CIN, LCL/LFC/EL) ═══════════
    Fórmulas: Bolton (1980) para es/Td/LCL/θe; adiabática húmida pseudo-adiabática integrada
    numericamente (passo 5 hPa); CAPE/CIN integrados com temperatura virtual sobre a coluna GFS.
    Unidades: T °C, p hPa, q g/kg, z m (geopotencial GFS), vento u/v m/s. */
 const RD=287.058,RV=461.495,CPD=1004.5,EPS=RD/RV,LV=2.5e6,G0=9.80665,KAPPA=0.2854;
 const esHPa=Tc=>6.112*Math.exp(17.67*Tc/(Tc+243.5));                       // Bolton (1980) saturation vapour pressure, hPa
 const tdFromE=e=>{const l=Math.log(Math.max(e,1e-6)/6.112);return 243.5*l/(17.67-l)};   // inverse of esHPa
 const lclTempK=(Tc,Tdc)=>{const a=Tc+273.15,b=Tdc+273.15;return 1/(1/(b-56)+Math.log(a/b)/800)+56};   // Bolton (1980) T_LCL, K
 const thetaK=(Tc,p)=>(Tc+273.15)*Math.pow(1000/p,KAPPA);
 const thetaEVal=(Tc,Tdc,p)=>{const TK=Tc+273.15,TL=lclTempK(Tc,Tdc),e=esHPa(Tdc),r=622*e/Math.max(p-e,1e-3);
  return TK*Math.pow(1000/p,KAPPA*(1-.28e-3*r))*Math.exp((3.376/TL-.00254)*r*(1+.81e-3*r))};   // Bolton (1980) eq. 43
 const mixRKg=(Tc,Tdc,p)=>{const e=esHPa(Tdc);return EPS*e/Math.max(p-e,1e-3)};             // kg/kg
 const qFromTd=(Tc,Tdc,p)=>{const r=mixRKg(Tc,Tdc,p);return r/(1+r)*1000};                   // g/kg specific humidity
 const rhFromQT=(Tc,p,qg)=>{const q=qg/1000,e=q*p/Math.max(EPS+q*(1-EPS),1e-6);return Math.max(0,Math.min(100,100*e/esHPa(Tc)))};
 const satMixKg=(TK,p)=>{const esPa=esHPa(TK-273.15)*100;return EPS*esPa/Math.max(p*100-esPa,1)};   // kg/kg
 /* pseudo-adiabatic lapse rate dT/dp [K/Pa] (AMS glossary / standard derivation) */
 const dTdpMoist=(TK,pPa)=>{const e=esHPa(TK-273.15)*100,rs=EPS*e/Math.max(pPa-e,1);
  return (RD*TK+LV*rs)/(pPa*(CPD+LV*LV*rs*EPS/(RD*TK*TK)))};
 function moistStep(TK,p1,p2){                                              // RK2 over one 5 hPa step (p1 > p2)
  const p1Pa=p1*100,p2Pa=p2*100,d1=dTdpMoist(TK,p1Pa),Tmid=TK+d1*(p2Pa-p1Pa)/2;
  return TK+dTdpMoist(Tmid,(p1Pa+p2Pa)/2)*(p2Pa-p1Pa);
 }
 const profCache=new Map();
 async function profileTile(lat,lon){
  const m=await manifest(),a=m.atmos;
  if(!a||!a.profile)throw new AtmError('manifest','sem bloco de perfis no manifest');
  const i=tileIdx(lat,lon),key='r'+i.r+'c'+i.c,ck=a.cycle+'|'+key;
  if(profCache.has(ck)){const t=profCache.get(ck);profCache.delete(ck);profCache.set(ck,t);return t}
  const t=await loadTile('profile',lat,lon);
  profCache.set(ck,t);while(profCache.size>8)profCache.delete(profCache.keys().next().value);
  return t;
 }
 /* Coluna vertical interpolada no tempo (horas desde o ciclo GFS) para um ponto. */
 async function columnAt(lat,lon,fh){
  lat=Math.max(-90,Math.min(90,+lat));lon=((+lon%360)+360)%360;
  const m=await manifest(),a=m.atmos;
  if(!a)throw new AtmError('manifest','sem bloco atmos no manifest');
  const t=await profileTile(lat,lon);
  const times=(t.times||[]).map(Number).filter(Number.isFinite);
  if(!times.length)throw new AtmError('header','perfil sem tempos');
  let f=Number.isFinite(+fh)?+fh:0;
  f=Math.max(times[0],Math.min(times[times.length-1],f));
  let i0=0;while(i0<times.length-2&&f>times[i0+1])i0++;
  const i1=Math.min(times.length-1,i0+1),k=i1>i0?(f-times[i0])/(times[i1]-times[i0]):0;
  const piOf=(id,level)=>t.planes.findIndex(p=>p.id===id&&p.level===level);
  const val=(pi,ti)=>{if(pi<0)return NaN;try{return sample(t,ti,pi,lat,lon)}catch(e){return NaN}};
  const mix=pi=>{const v0=val(pi,i0),v1=val(pi,i1);if(!Number.isFinite(v0)&&!Number.isFinite(v1))return NaN;
   if(!Number.isFinite(v0))return v1;if(!Number.isFinite(v1))return v0;return v0+(v1-v0)*k};
  const sf={};for(const[n,id]of Object.entries({T2:VAR.T2,TD2:VAR.TD2,PS:VAR.PS,U10:VAR.U10,V10:VAR.V10,CAPE:VAR.CAPE,PWAT:VAR.PWAT}))sf[n]=mix(piOf(id,0));
  const ps=sf.PS;
  if(!(ps>300&&ps<1100))throw new AtmError('nodata','pressão à superfície inválida');
  if(!Number.isFinite(sf.T2))throw new AtmError('nodata','temperatura a 2 m em falta');
  const levels=[];
  for(const lev of (a.levels||[]).map(Number).filter(Number.isFinite).sort((x,y)=>y-x)){
   const T=mix(piOf(VAR.T,lev)),Q=mix(piOf(VAR.Q,lev)),U=mix(piOf(VAR.U,lev)),V=mix(piOf(VAR.V,lev)),W=mix(piOf(VAR.W,lev)),Z=mix(piOf(VAR.Z,lev));
   if(!Number.isFinite(T)||!Number.isFinite(Z))continue;
   const q=Number.isFinite(Q)?Q:null;
   const e=q!=null?(q/1000)*lev/Math.max(EPS+(q/1000)*(1-EPS),1e-6):NaN;
   const RH=Number.isFinite(e)?Math.max(0,Math.min(100,100*e/esHPa(T))):NaN;
   const Td=Number.isFinite(e)?tdFromE(e):NaN;
   levels.push({p:lev,T,Td,RH,q,u:Number.isFinite(U)?U:null,v:Number.isFinite(V)?V:null,w:Number.isFinite(W)?W:null,z:Z});
  }
  const valid=levels.filter(l=>l.p<ps-0.5);
  if(!valid.length)throw new AtmError('nodata','sem níveis de pressão acima da superfície');
  const low=valid[0];
  const qs=qFromTd(sf.T2,Number.isFinite(sf.TD2)?sf.TD2:tdFromE(esHPa(sf.T2)*0.5),ps);
  const tMean=((sf.T2+273.15)+(low.T+273.15))/2;
  const tvMean=tMean*(1+0.608*((qs/1000)+((low.q||0)/1000))/2);
  const zSurf=low.z-(RD*tvMean/G0)*Math.log(ps/low.p);                      // hypsometric below the lowest level
  const TdS=Number.isFinite(sf.TD2)?sf.TD2:tdFromE((qs/1000)*ps/Math.max(EPS+(qs/1000)*(1-EPS),1e-6));
  const surface={p:ps,T:sf.T2,Td:TdS,RH:rhFromQT(sf.T2,ps,qs),q:qs,u:Number.isFinite(sf.U10)?sf.U10:null,v:Number.isFinite(sf.V10)?sf.V10:null,w:null,z:zSurf,capeGFS:sf.CAPE,pwat:sf.PWAT};
  return {lat,lon,cycle:a.cycle,issued:a.issued,ts:a.ts,hour:f,times:times.slice(),surface,levels:valid};
 }
 /* Diagnóstico convectivo/termodinâmico a partir de uma coluna de columnAt().
    Parcelas: 'sb' (superfície), 'mu' (θe máximo nos 300 hPa mais baixos), 'ml' (camada misturada de 100 hPa). */
 function diagnose(col,opts){
  opts=opts||{};
  const parcelType=['sb','mu','ml'].includes(opts.parcel)?opts.parcel:'sb';
  const env=[col.surface,...col.levels].filter(l=>Number.isFinite(l.p)&&Number.isFinite(l.T)&&Number.isFinite(l.z)).sort((a,b)=>b.p-a.p);
  const zSurf=col.surface.z,ps=col.surface.p;
  const topP=env[env.length-1].p;
  function envAt(p){
   if(p>=env[0].p)return {...env[0]};
   if(p<=topP)return {...env[env.length-1]};
   for(let i=0;i<env.length-1;i++){
    const a=env[i],b=env[i+1];if(p<=a.p&&p>=b.p){
     const w=Math.log(a.p/p)/Math.log(a.p/b.p);
     const T=a.T+(b.T-a.T)*w,Td=a.Td+(b.Td-a.Td)*w,z=a.z+(b.z-a.z)*w;
     const u=(Number.isFinite(a.u)&&Number.isFinite(b.u))?a.u+(b.u-a.u)*w:null;
     const v=(Number.isFinite(a.v)&&Number.isFinite(b.v))?a.v+(b.v-a.v)*w:null;
     const ww=(Number.isFinite(a.w)&&Number.isFinite(b.w))?a.w+(b.w-a.w)*w:null;
     return {p,T,Td,z,u,v,w:ww};
    }
   }
   return {...env[env.length-1]};
  }
  let start=col.surface;
  if(parcelType==='mu'){
   let best=null;
   for(const l of env){if(l.p<ps-300)continue;const te=thetaEVal(l.T,Number.isFinite(l.Td)?l.Td:l.T, l.p);if(!best||te>best.te)best={l,te}}
   if(best)start=best.l;
  }else if(parcelType==='ml'){
   const psList=[ps,ps-25,ps-50,ps-75,ps-100].filter(p=>p>=topP);
   let sT=0,sTd=0,n=0;for(const p of psList){const e=envAt(p);sT+=e.T;sTd+=e.Td;n++}
   start={...col.surface,T:sT/n,Td:sTd/n};
  }
  const p0=start.p,T0K=start.T+273.15,Td0=Number.isFinite(start.Td)?start.Td:start.T;
  const TLK=lclTempK(start.T,Td0),pL=Math.min(p0,Math.max(topP,p0*Math.pow(TLK/T0K,1/KAPPA)));
  const r0=mixRKg(start.T,Td0,p0);
  const tvP0=T0K*(1+0.608*r0);
  const zLCL=start.z+(RD*((tvP0+TLK*(1+0.608*r0))/2)/G0)*Math.log(p0/pL);
  /* perfil da parcela em passos de 5 hPa, com ambiente interpolado em ln(p) */
  const grid=[];
  let p=p0,TK=T0K;
  while(true){
   const e=envAt(p);
   const rP=p<=pL?satMixKg(TK,p):r0;
   const TvP=TK*(1+0.608*rP),TvE=(e.T+273.15)*(1+0.608*mixRKg(e.T,Number.isFinite(e.Td)?e.Td:e.T,e.p));
   const TdP=p<=pL?TK-273.15:tdFromE(rP*p/Math.max(EPS+rP,1e-6));
   grid.push({p,T:TK-273.15,Td:TdP,TvP,TvE,z:e.z,b:G0*(TvP-TvE)/TvE});
   if(p<=topP+1e-6)break;
   const pn=Math.max(topP,p-5);
   if(pn>=pL)TK=T0K*Math.pow(pn/p0,KAPPA);
   else if(p>pL){const T_lcl=T0K*Math.pow(pL/p0,KAPPA);TK=moistStep(T_lcl,pL,pn)}
   else TK=moistStep(TK,p,pn);
   p=pn;
  }
  /* cruza zero de flutuação: LFC (primeiro >0), EL (primeiro <0 depois do LFC) */
  let lfc=null,el=null;
  const cross=(a,b)=>{const f=a.b===b.b?0:-a.b/(b.b-a.b);return {p:a.p+(b.p-a.p)*f,z:a.z+(b.z-a.z)*f}};
  if(grid[0].b>0)lfc={p:grid[0].p,z:grid[0].z};
  for(let i=1;i<grid.length;i++){
   const a=grid[i-1],b=grid[i];
   if(!lfc&&a.b<=0&&b.b>0)lfc=cross(a,b);
   else if(lfc&&!el&&a.b>0&&b.b<=0)el=cross(a,b);
  }
  const lfcZ=lfc?lfc.z:null,elZ=el?el.z:grid[grid.length-1].z;
  let cape=0,cin=0;
  for(let i=1;i<grid.length;i++){
   const a=grid[i-1],b=grid[i],dz=b.z-a.z;if(dz<=0)continue;
   const zMid=(a.z+b.z)/2;
   const pos=b.b>=0&&a.b>=0?(a.b+b.b)/2*dz:b.b>0&&a.b<0?0.5*b.b*dz*(b.b/(b.b-a.b)):a.b>0&&b.b<0?0.5*a.b*dz*(a.b/(a.b-b.b)):0;
   const neg=b.b<=0&&a.b<=0?(a.b+b.b)/2*dz:b.b<0&&a.b>0?-0.5*b.b*dz*(b.b/(b.b-a.b)):a.b<0&&b.b>0?-0.5*a.b*dz*(a.b/(a.b-b.b)):0;
   if(lfcZ!=null&&zMid>=lfcZ&&zMid<=elZ)cape+=pos;
   if(lfcZ!=null&&zMid<lfcZ)cin+=neg;
  }
  /* nível de congelamento (T=0 °C) na coluna ambiente */
  let freezing=null;
  if(env[0].T<=0)freezing=env[0].z;
  else for(let i=1;i<env.length;i++){
   if(env[i-1].T>0&&env[i].T<=0){const f=env[i-1].T/(env[i-1].T-env[i].T);freezing=env[i-1].z+f*(env[i].z-env[i-1].z);break}
  }
  /* cisalhamento 0–6 km (10 m → z_surf+6000 m), interpolando u/v por altura */
  let shear06=null;
  const wAt=z=>{
   if(z<=env[0].z)return env[0].u!=null?{u:env[0].u,v:env[0].v}:null;
   for(let i=0;i<env.length-1;i++){
    const a=env[i],b=env[i+1];
    if(a.u==null||b.u==null||a.v==null||b.v==null)continue;
    if(z>=a.z&&z<=b.z){const f=b.z===a.z?0:(z-a.z)/(b.z-a.z);return {u:a.u+(b.u-a.u)*f,v:a.v+(b.v-a.v)*f}}
   }
   const l=env[env.length-1];return l.u!=null?{u:l.u,v:l.v}:null;
  };
  const s0=env[0].u!=null&&env[0].v!=null?{u:env[0].u,v:env[0].v}:null,s6=wAt(zSurf+6000);
  if(s0&&s6)shear06=Math.hypot(s6.u-s0.u,s6.v-s0.v);
  /* gradiente térmico 700–500 hPa */
  let lapse700_500=null;
  const e700=envAt(700),e500=envAt(500);
  if(Number.isFinite(e700.T)&&Number.isFinite(e500.T)&&e500.z>e700.z)lapse700_500=(e700.T-e500.T)/((e500.z-e700.z)/1000);
  const agl=z=>z==null?null:Math.max(0,Math.round(z-zSurf));
  const res={
   parcel:parcelType,start:{p:p0,T:start.T,Td:Td0,z:agl(start.z)},
   cape:Math.max(0,Math.round(cape)),cin:Math.round(Math.min(0,cin)),
   lcl:{p:pL,z:agl(zLCL),T:TLK-273.15},
   lfc:lfc?{p:lfc.p,z:agl(lfc.z)}:null,
   el:el?{p:el.p,z:agl(el.z)}:null,elTop:!!(lfc&&!el),
   freezing:agl(freezing),pwat:Number.isFinite(col.surface.pwat)?col.surface.pwat:null,
   shear06,lapse700_500,capeGFS:Number.isFinite(col.surface.capeGFS)?col.surface.capeGFS:null,
   grid:grid.map(g=>({p:g.p,T:g.T,Td:g.Td,z:agl(g.z),b:g.b}))
  };
  return res;
 }
 /* ═══════════ M4 — trajetórias inversas (RK4) + explicação de massa de ar ═══════════
    Integra para trás no tempo (passo 15 min) no campo de vento u/v/w das análises GFS
    (tiles de histórico, 6 em 6 h, grelha 1°). Interpolação bilinear no espaço, linear no
    tempo e em ln(p) na vertical. Saída horária: {hoursAgo, lat, lon, p, T, RH, u, v, w, z}. */
 const histCache=new Map();
 const TRAJ_REGIONS=[
  {id:'arctic',en:'the Arctic',pt:'o Ártico',lat:[64,90],lon:[-180,180]},
  {id:'sahara',en:'the Sahara',pt:'o Sara',lat:[18,31],lon:[-17,35]},
  {id:'north-africa',en:'North Africa',pt:'o Norte de África',lat:[31,37.5],lon:[-10,35]},
  {id:'iberia',en:'the Iberian Peninsula',pt:'a Península Ibérica',lat:[36,44],lon:[-10,4]},
  {id:'mediterranean',en:'the Mediterranean',pt:'o Mediterrâneo',lat:[30,46],lon:[-6,37]},
  {id:'n-atlantic',en:'the North Atlantic',pt:'o Atlântico Norte',lat:[35,66],lon:[-55,-8]},
  {id:'tropical-atlantic',en:'the tropical Atlantic',pt:'o Atlântico tropical',lat:[5,35],lon:[-70,-15]},
  {id:'europe',en:'continental Europe',pt:'a Europa continental',lat:[44,64],lon:[-6,45]},
  {id:'north-america',en:'North America',pt:'a América do Norte',lat:[25,70],lon:[-130,-60]},
  {id:'south-atlantic',en:'the South Atlantic',pt:'o Atlântico Sul',lat:[-50,5],lon:[-60,10]}
 ];
 function regionOf(lat,lon){
  lon=((lon+540)%360)-180;
  for(const r of TRAJ_REGIONS)if(lat>=r.lat[0]&&lat<=r.lat[1]&&lon>=r.lon[0]&&lon<=r.lon[1])return {id:r.id,en:r.en,pt:r.pt};
  const a=Math.abs(lat);
  return a<23.5?{id:'tropics',en:'the tropics',pt:'os trópicos'}:a<50?{id:'midlat',en:'the mid-latitudes',pt:'as latitudes médias'}:{id:'highlat',en:'the high latitudes',pt:'as latitudes altas'};
 }
 function histPlanes(t){
  if(t._pm)return t;
  const pm=new Map(),levs=new Set();
  t.planes.forEach((p,i)=>{const k=p.id+'@'+p.level;if(!pm.has(k))pm.set(k,i);if(p.id===3&&p.level>0)levs.add(p.level)});
  t._pm=pm;t._levs=[...levs].sort((a,b)=>b-a);return t;
 }
 async function historyTile(lat,lon){
  const m=await manifest(),a=m.atmos,h=a&&a.history;
  if(!h)throw new AtmError('manifest','sem bloco de histórico no manifest');
  const i=tileIdx(Math.max(-89.5,Math.min(89.5,lat)),lon),key='r'+i.r+'c'+i.c,ck=a.cycle+'|h|'+key;
  if(histCache.has(ck)){const t=histCache.get(ck);histCache.delete(ck);histCache.set(ck,t);return t}
  const t=histPlanes(await loadTile('history',lat,lon));
  histCache.set(ck,t);while(histCache.size>24)histCache.delete(histCache.keys().next().value);
  return t;
 }
 function histSampleTile(t,lat,lon,p,tHours){
  const times=t.times||[];if(!times.length||tHours<times[0]-1e-6||tHours>times[times.length-1]+1e-6)return null;
  let i0=0;while(i0<times.length-2&&tHours>times[i0+1])i0++;
  const i1=Math.min(times.length-1,i0+1),kt=i1>i0?(tHours-times[i0])/(times[i1]-times[i0]):0;
  const levs=t._levs||[];if(!levs.length)return null;
  if(p>levs[0]){if(p>1050)return null;p=levs[0]}
  if(p<levs[levs.length-1])return null;
  let j0=0;while(j0<levs.length-2&&p<levs[j0+1])j0++;
  const j1=Math.min(levs.length-1,j0+1);
  const kp=j1===j0?0:Math.log(levs[j0]/p)/Math.log(levs[j0]/levs[j1]);
  const at=(id,lev)=>{const pi=t._pm.get(id+'@'+lev);if(pi==null)return NaN;
   try{const a=sample(t,i0,pi,lat,lon),b=sample(t,i1,pi,lat,lon);return a+(b-a)*kt}catch(e){return NaN}};
  const val=id=>{const a=at(id,levs[j0]),b=at(id,levs[j1]);return a+(b-a)*kp};
  const u=val(3),v=val(4),w=val(5),T=val(1),q=val(2);
  if(![u,v,w,T,q].every(Number.isFinite))return null;
  return {u,v,w,T,q};
 }
 async function histSample(lat,lon,p,tHours){
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(p))return null;
  if(lat>88||lat<-88)return null;
  try{const t=await historyTile(lat,lon);return histSampleTile(t,lat,lon,p,tHours)}catch(e){return null}
 }
 const havKm=(a,b,c,d)=>{const R=6371,r=x=>x*Math.PI/180,dl=r(c-a),dn=r(d-b),q=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(q)))};
 async function integrateBack(level,hours,lat0,lon0){
  const stepH=0.25;let lat=lat0,lon=lon0,p=level,t=0,done=0,stopped=null;
  const path=[{t:0,lat,lon,p}];
  const deriv=async(la,lo,pp,tt)=>{
   if(la>88||la<-88||pp>1050||pp<200)return null;
   const s=await histSample(la,lo,pp,tt);if(!s)return null;
   const cos=Math.max(0.12,Math.cos(la*Math.PI/180));
   return {dlat:-s.v*3600/110540,dlon:-s.u*3600/(111320*cos),dp:-s.w*36};
  };
  while(done<hours-1e-6){
   if(p>1000){stopped='below';break}
   if(p<200){stopped='above';break}
   if(Math.abs(lat)>88){stopped='pole';break}
   const dt=Math.min(stepH,hours-done);
   const k1=await deriv(lat,lon,p,t);if(!k1){stopped='data';break}
   const k2=await deriv(lat+k1.dlat*dt/2,lon+k1.dlon*dt/2,p+k1.dp*dt/2,t-dt/2);
   const k3=await deriv(lat+k2.dlat*dt/2,lon+k2.dlon*dt/2,p+k2.dp*dt/2,t-dt/2);
   const k4=await deriv(lat+k3.dlat*dt,lon+k3.dlon*dt,p+k3.dp*dt,t-dt);
   if(!k2||!k3||!k4){stopped='data';break}
   lat+=dt/6*(k1.dlat+2*k2.dlat+2*k3.dlat+k4.dlat);
   lon+=dt/6*(k1.dlon+2*k2.dlon+2*k3.dlon+k4.dlon);
   p+=dt/6*(k1.dp+2*k2.dp+2*k3.dp+k4.dp);
   t-=dt;done+=dt;lon=((lon+540)%360)-180;
   path.push({t,lat,lon,p});
   if(p>1050){stopped='below';break}
   if(p<200){stopped='above';break}
   if(Math.abs(lat)>88){stopped='pole';break}
  }
  const samples=[];
  for(let h=0;h<=Math.floor(done+1e-6);h++){
   let pt=path[0];for(const q of path)if(Math.abs(-q.t-h)<Math.abs(-pt.t-h))pt=q;
   const s=await histSample(pt.lat,pt.lon,pt.p,pt.t);
   samples.push({hoursAgo:h,t:pt.t,lat:pt.lat,lon:pt.lon,p:pt.p,T:s?s.T:null,RH:s&&Number.isFinite(s.q)?rhFromQT(s.T,pt.p,s.q):null,
    q:s?s.q:null,u:s?s.u:null,v:s?s.v:null,w:s?s.w:null,z:Math.round(44330*(1-Math.pow(Math.max(1,pt.p)/1013.25,0.190263)))});
  }
  return {level,path,samples,done,stopped,stoppedAt:Math.round(done*10)/10,ok:done>=1};
 }
 function explainTraj(res){
  const trs=(res.trajs||[]).filter(t=>t.ok&&t.samples&&t.samples.length);
  const out={confidence:'low',statements:[],reachedHours:0,requestedHours:res.requestedHours,hours:res.hours,limited:!!res.limited,spreadKm:null,distanceKm:null,meanSpeed:null,origin:null};
  if(!trs.length){out.statements.push({id:'no-data'});return out}
  const oldest=trs.map(t=>t.samples[t.samples.length-1]);
  const oLat=oldest.reduce((s,p)=>s+p.lat,0)/oldest.length,oLon=oldest.reduce((s,p)=>s+p.lon,0)/oldest.length;
  const oP=oldest.reduce((s,p)=>s+p.p,0)/oldest.length;
  const fT=oldest.map(p=>p.T).filter(Number.isFinite),fRH=oldest.map(p=>p.RH).filter(Number.isFinite),fZ=oldest.map(p=>p.z).filter(Number.isFinite);
  const oT=fT.length?fT.reduce((s,x)=>s+x,0)/fT.length:NaN;
  const oRH=fRH.length?fRH.reduce((s,x)=>s+x,0)/fRH.length:NaN;
  const oZ=fZ.length?fZ.reduce((s,x)=>s+x,0)/fZ.length:NaN;
  const reg=regionOf(oLat,oLon);
  let spread=0;for(let i=0;i<oldest.length;i++)for(let j=i+1;j<oldest.length;j++)spread=Math.max(spread,havKm(oldest[i].lat,oldest[i].lon,oldest[j].lat,oldest[j].lon));
  const dists=trs.map(t=>havKm(res.lat,res.lon,t.samples[t.samples.length-1].lat,t.samples[t.samples.length-1].lon));
  const dist=dists.reduce((s,x)=>s+x,0)/dists.length;
  const done=Math.max(...trs.map(t=>t.done));
  const speed=res.hours>0?dist*1000/(Math.max(1,done)*3600):0;
  const reached=done/Math.max(1,res.requestedHours);
  let conf='low';
  if(reached>=0.9&&spread<450&&speed>=4)conf='high';
  else if(reached>=0.6&&spread<900)conf='medium';
  const dest=res.dest||{};
  const dT=Number.isFinite(dest.T2)?oT-dest.T2:null;
  const dRH=Number.isFinite(dest.RH)?oRH-dest.RH:null;
  const stagnant=dist<300||speed<2.5;
  const levelBand=oP>=850?'low':oP>=650?'mid':'high';
  out.confidence=conf;out.reachedHours=Math.round(done);out.spreadKm=Math.round(spread);out.distanceKm=Math.round(dist);out.meanSpeed=+speed.toFixed(1);
  out.origin={lat:+oLat.toFixed(2),lon:+oLon.toFixed(2),p:Math.round(oP),z:Number.isFinite(oZ)?Math.round(oZ):null,T:Number.isFinite(oT)?+oT.toFixed(1):null,RH:Number.isFinite(oRH)?Math.round(oRH):null,region:reg};
  out.dest={T2:dest.T2,RH:dest.RH,ps:dest.ps};
  out.statements.push({id:'origin',region:reg,hours:Math.round(done),p:Math.round(oP),z:Number.isFinite(oZ)?Math.round(oZ):null,T:Number.isFinite(oT)?+oT.toFixed(1):null,RH:Number.isFinite(oRH)?Math.round(oRH):null,band:levelBand});
  if(stagnant)out.statements.push({id:'stagnant',distanceKm:Math.round(dist),speed:+speed.toFixed(1)});
  else{
   out.statements.push({id:'thermal',deltaT:dT==null?null:+dT.toFixed(1),deltaRH:dRH==null?null:Math.round(dRH),T:+oT.toFixed(1),RH:Math.round(oRH)});
  }
  const stopped=[...new Set(trs.map(t=>t.stopped).filter(Boolean))];
  if(stopped.length)out.statements.push({id:'stopped',reasons:stopped,hours:Math.round(done)});
  return out;
 }
 async function trajectories(lat,lon,opts){
  opts=opts||{};
  const m=await manifest(),a=m.atmos,h=a&&a.history;
  if(!h||!h.nt)throw new AtmError('manifest','sem bloco de histórico no manifest');
  const span=6*(h.nt-1),requested=Math.max(6,Math.min(120,Math.round(+opts.hours||72))),hours=Math.min(requested,span);
  let dest=null,ps=1013;
  try{const col=await columnAt(lat,lon,0);ps=col.surface.p;dest={T2:col.surface.T,RH:col.surface.RH,ps}}catch(e){}
  let levels=(Array.isArray(opts.levels)&&opts.levels.length?opts.levels:[925,850,700]).map(Number).filter(Number.isFinite);
  levels=levels.filter(p=>p<ps-5);
  if(!levels.length){const all=(a.levels||[]).map(Number).filter(p=>p<ps-5);levels=all.slice(0,3)}
  const trajs=[];
  for(const lev of levels){
   try{trajs.push(await integrateBack(lev,hours,lat,lon))}
   catch(e){trajs.push({level:lev,ok:false,stopped:'error',error:e.message,samples:[],path:[],done:0})}
  }
  const res={lat,lon,cycle:a.cycle,issued:a.issued,ts:a.ts,requestedHours:requested,hours,limited:requested>span,span,levels,trajs,dest};
  res.explanation=explainTraj(res);
  return res;
 }
 /* ═══════════ M5 — análise sinótica: extremos de pressão + frentes indicativas ═══════════
    Extrema: suaviza PMSL (box 3×3), proeminência topográfica (union-find) e separação mínima.
    Frentes: parâmetro frontal térmico (TFP) sobre θe a 850 hPa, componentes ligados com
    comprimento mínimo e classificação por advecção térmica (quente/fria). Indicativo. */
 const SYN_DEF={hiProm:4,hiMin:1016,loProm:4,loMax:1008,sep:14,smooth:2};
 function synSmooth(src,w,h,passes){
  let a=new Float32Array(src);let mean=0,n=0;for(let i=0;i<a.length;i++)if(Number.isFinite(a[i])){mean+=a[i];n++}mean=n?mean/n:1013;
  for(let i=0;i<a.length;i++)if(!Number.isFinite(a[i]))a[i]=mean;
  for(let p=0;p<passes;p++){
   const b=new Float32Array(w*h);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let s=0,c=0;
    for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-1;dx<=1;dx++){const xx=((x+dx)%w+w)%w;s+=a[yy*w+xx];c++}}
    b[y*w+x]=s/c;
   }
   a=b;
  }
  return a;
 }
 function synProminence(a,w,h,sign){
  const ord=[];for(let k=0;k<w*h;k++)ord.push(k);
  ord.sort((i,j)=>sign*(a[j]-a[i])||i-j);
  const par=new Int32Array(w*h).fill(-1),top=new Int32Array(w*h),out=[];
  const find=x=>{while(par[x]!==x){par[x]=par[par[x]];x=par[x]}return x};
  for(const k of ord){
   par[k]=k;top[k]=k;const y=(k/w)|0,x=k-y*w;
   for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;
    for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const xx=((x+dx)%w+w)%w;const q=yy*w+xx;if(par[q]<0)continue;
     const ra=find(k),rb=find(q);if(ra===rb)continue;
     const pa=top[ra],pb=top[rb],aWin=sign*(a[pa]-a[pb])>0||(a[pa]===a[pb]&&pa<pb),win=aWin?ra:rb,lose=aWin?rb:ra;
     out.push({k:top[lose],prom:sign*(a[top[lose]]-a[k])});par[lose]=win;
    }}
  }
  if(ord.length)out.push({k:top[find(ord[0])],prom:99});
  return out;
 }
 function synopticExtrema(G,opts){
  const o=Object.assign({},SYN_DEF,opts||{});if(!G||G.w<8||G.h<8||!G.p)return [];
  const w=G.w,h=G.h,st=G.st,lat0=G.lat0,lon0=G.lon0,sm=synSmooth(G.p,w,h,o.smooth),cand=[];
  const near=(a,b)=>{let dl=Math.abs(a.lng-b.lng)%360;if(dl>180)dl=360-dl;return Math.hypot(a.lat-b.lat,dl*Math.cos(a.lat*Math.PI/180))<o.sep};
  for(const sign of[1,-1]){
   const hi=sign===1;
   for(const c of synProminence(sm,w,h,sign)){
    const y=(c.k/w)|0,x=c.k-y*w,lat=lat0+y*st,lng=lon0+x*st,p=sm[c.k];
    if(Math.abs(lat)>78)continue;
    if(hi?(c.prom<o.hiProm||p<o.hiMin):(c.prom<o.loProm||p>o.loMax))continue;
    /* refine on the unsmoothed field around the smoothed extremum (¼ grid step) */
    let bx=x,by=y,bv=G.p[c.k];
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,xx=((x+dx)%w+w)%w;if(yy<0||yy>=h)continue;const v=G.p[yy*w+xx];if(!Number.isFinite(v))continue;if(hi?v>bv:v<bv){bv=v;bx=xx;by=yy}}
    const latR=lat0+by*st;let lngR=lon0+bx*st;
    cand.push({hi,p:bv,lat:latR,lng:lngR,prom:c.prom});
   }
  }
  cand.sort((a,b)=>b.prom-a.prom);
  const out=[];
  for(const e of cand){if(out.some(x=>x.hi===e.hi&&near(x,e)))continue;out.push(e)}
  return out;
 }
 function synopticFronts(grid,opts){
  const o=Object.assign({gradMin:2.0,tfpMin:0.25,minCells:14,minLenKm:350},opts||{});
  const w=grid.w,h=grid.h,st=grid.st,lat0=grid.lat0,lon0=grid.lon0;if(w<8||h<8)return [];
  const {T,Q,U,V}=grid;
  const te=new Float32Array(w*h),td=new Float32Array(w*h);
  for(let k=0;k<w*h;k++){
   const q=(Q[k]||0)/1000,e=q*850/Math.max(EPS+q*(1-EPS),1e-6),Td=Number.isFinite(T[k])?tdFromE(Math.max(e,1e-6)):NaN;
   td[k]=Td;te[k]=Number.isFinite(T[k])&&Number.isFinite(Td)?thetaEVal(T[k],Td,850):NaN;
  }
  const dxKm=lat=>Math.max(20,st*111.32*Math.cos(lat*Math.PI/180)),dyKm=st*110.54;
  const gx=new Float32Array(w*h),gy=new Float32Array(w*h),gm=new Float32Array(w*h);
  for(let y=0;y<h;y++){const lat=lat0+y*st,dx=dxKm(lat);
   for(let x=0;x<w;x++){
    const xm=(x-1+w)%w,xp=(x+1)%w,ym=Math.max(0,y-1),yp=Math.min(h-1,y+1);
    const gX=(te[y*w+xp]-te[y*w+xm])/(2*dx)*100,gY=(te[yp*w+x]-te[ym*w+x])/(2*dyKm)*100;
    gx[y*w+x]=gX;gy[y*w+x]=gY;gm[y*w+x]=Math.hypot(gX,gY);
   }}
  const tfp=new Float32Array(w*h);
  for(let y=0;y<h;y++){const lat=lat0+y*st,dx=dxKm(lat);
   for(let x=0;x<w;x++){
    const xm=(x-1+w)%w,xp=(x+1)%w,ym=Math.max(0,y-1),yp=Math.min(h-1,y+1);
    const dgx=(gm[y*w+xp]-gm[y*w+xm])/(2*dx)*100,dgy=(gm[yp*w+x]-gm[ym*w+x])/(2*dyKm)*100;
    const m=gm[y*w+x];
    tfp[y*w+x]=m>1e-3?-(gx[y*w+x]*dgx+gy[y*w+x]*dgy)/(m+1e-6):0;
   }}
  const mask=new Uint8Array(w*h);
  for(let k=0;k<w*h;k++)if(gm[k]>=o.gradMin&&tfp[k]>=o.tfpMin)mask[k]=1;
  const seen=new Uint8Array(w*h),comps=[];
  for(let k=0;k<w*h;k++){
   if(!mask[k]||seen[k])continue;
   const stack=[k],cells=[];seen[k]=1;
   while(stack.length){
    const q=stack.pop(),qy=(q/w)|0,qx=q-qy*w;cells.push([qx,qy]);
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
     if(!dx&&!dy)continue;const yy=qy+dy;if(yy<0||yy>=h)continue;const xx=((qx+dx)%w+w)%w;const r=yy*w+xx;
     if(mask[r]&&!seen[r]){seen[r]=1;stack.push(r)}
    }
   }
   if(cells.length>=o.minCells)comps.push(cells);
  }
  const fronts=[];
  for(const cells of comps){
   // order cells along the front by principal axis, then nearest-neighbour chain
   let mx=0,my=0;for(const c of cells){mx+=c[0];my+=c[1]}mx/=cells.length;my/=cells.length;
   let sxx=0,syy=0,sxy=0;for(const c of cells){const dx=c[0]-mx,dy=c[1]-my;sxx+=dx*dx;syy+=dy*dy;sxy+=dx*dy}
   const ang=0.5*Math.atan2(2*sxy,sxx-syy),ax=Math.cos(ang),ay=Math.sin(ang);
   const sorted=cells.slice().sort((a,b)=>((a[0]-mx)*ax+(a[1]-my)*ay)-((b[0]-mx)*ax+(b[1]-my)*ay));
   const pts=[];let last=null;
   for(const c of sorted){if(last&&Math.hypot(c[0]-last[0],c[1]-last[1])>3.2)continue;pts.push([lat0+c[1]*st,lon0+c[0]*st]);last=c}
   if(pts.length<3)continue;
   let len=0;for(let i=1;i<pts.length;i++)len+=havKm(pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1]);
   if(len<o.minLenKm)continue;
   // mean temperature advection across the front cells (positive = warm advection → warm front)
   let adv=0,n=0;
   for(const c of cells){
    const x=c[0],y=c[1],lat=lat0+y*st,dx=dxKm(lat),xm=(x-1+w)%w,xp=(x+1)%w,ym=Math.max(0,y-1),yp=Math.min(h-1,y+1);
    const dTdx=(T[y*w+xp]-T[y*w+xm])/(2*dx*1000),dTdy=(T[yp*w+x]-T[ym*w+x])/(2*dyKm*1000);
    const u=U[y*w+x],v=V[y*w+x];if(![dTdx,dTdy,u,v].every(Number.isFinite))continue;
    adv+=-(u*dTdx+v*dTdy)*3600;n++;
   }
   const meanAdv=n?adv/n:0;
   fronts.push({type:meanAdv>=0?'warm':'cold',points:pts,lengthKm:Math.round(len),meanAdv:+meanAdv.toFixed(2)});
  }
  fronts.sort((a,b)=>b.lengthKm-a.lengthKm);
  return fronts;
 }
 const v1Cache=new Map();
 /* grelha global v1 (análise f000): wind(u,v) / temp / pmsl, formato headerless delta+gzip do pipeline */
 async function v1Grid(name){
  const mm=await manifest(),root=mm.v1,d=root&&root[name];if(!d)throw new AtmError('manifest','campo v1 em falta: '+name);
  const hit=v1Cache.get(name);if(hit&&hit.run===root.run)return hit;
  const url=`${base()}/gfs/f/${root.run}/${d.f}`;
  let ab=null,c=null;
  if(hasCache()){try{c=await caches.open(CACHE_NAME);const m=await c.match(url);if(m)ab=await m.arrayBuffer()}catch(e){c=null}}
  if(!ab){
   const r=await fetch(url,{signal:AbortSignal.timeout(60000)});
   if(!r.ok)throw new AtmError('fetch','HTTP '+r.status+' '+d.f);
   ab=await r.arrayBuffer();
   if(c){try{await c.put(url,new Response(ab.slice(0),{headers:{'Content-Type':'application/octet-stream'}}))}catch(e){}}
  }
  ab=await gunzip(ab);
  const q=new Uint16Array(ab),w=root.w,h=root.h,n=w*h;
  if(q.length!==n*d.planes)throw new AtmError('size',`${name}: tamanho v1 inválido`);
  const planes=[];
  for(let k=0;k<d.planes;k++){const f=new Float32Array(n);for(let y=0;y<h;y++){let prev=0;const o=k*n+y*w;for(let x=0;x<w;x++){prev=(prev+q[o+x])&65535;f[y*w+x]=prev/d.sc-d.off}}planes.push(f)}
  const g={w,h,st:root.st,lat0:root.lat0,lon0:root.lon0,planes,run:root.run};v1Cache.set(name,g);return g;
 }
 const synCache=new Map();
 async function synopticRegion(lat,lon,fh,opts){
  opts=opts||{};
  const m=await manifest(),a=m.atmos;
  if(!a||!a.profile)throw new AtmError('manifest','sem bloco de perfis no manifest');
  const halfLat=Math.min(20,+opts.halfLat||12),halfLon=Math.min(24,+opts.halfLon||18);
  const s=Math.max(-84,Math.round(+lat-halfLat)),n=Math.min(84,Math.round(+lat+halfLat));
  let w=Math.round(+lon-halfLon),e=Math.round(+lon+halfLon);
  const st=1,lat0=s,lon0=w,ny=n-s+1,nx=e-w+1;
  if(nx<8||ny<8)throw new AtmError('domain','região demasiado pequena');
  const times=(a.hours||[]).map(Number).filter(Number.isFinite),f=Math.max(times[0]||0,Math.min(times[times.length-1]||72,+fh||0));
  const ck=a.cycle+'|'+f.toFixed(1)+'|'+lat0+','+lon0+','+nx+'x'+ny;
  if(synCache.has(ck)){const r=synCache.get(ck);synCache.delete(ck);synCache.set(ck,r);return r}
  let i0=0;while(i0<times.length-2&&f>times[i0+1])i0++;const i1=Math.min(times.length-1,i0+1),kt=i1>i0?(f-times[i0])/(times[i1]-times[i0]):0;
  const tiles=new Map();
  const getTile=async(la,lo)=>{const i=tileIdx(la,lo),key='r'+i.r+'c'+i.c;if(!tiles.has(key))tiles.set(key,await profileTile(la,lo));return tiles.get(key)};
  const fields={pmsl:new Float32Array(nx*ny),T:new Float32Array(nx*ny),Q:new Float32Array(nx*ny),U:new Float32Array(nx*ny),V:new Float32Array(nx*ny)};
  const surf={T2:new Float32Array(nx*ny),TD2:new Float32Array(nx*ny),PS:new Float32Array(nx*ny)};
  const piOf=(t,id,lev)=>t.planes.findIndex(p=>p.id===id&&p.level===lev);
  let pfield=null;try{pfield=await fieldAt('pmsl',f,()=>v1Grid('pmsl'))}catch(e){console.warn('[Atmos] pmsl',e&&e.message)}
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   const la=lat0+y*st,lo=((lon0+x*st+540)%360)-180;
   const t=await getTile(la,lo);if(!t._synIdx){t._synIdx={};}
   const pi=(id,lev)=>{const k=id+'@'+lev;if(!(k in t._synIdx))t._synIdx[k]=piOf(t,id,lev);return t._synIdx[k]};
   const samp=(id,lev)=>{const p=pi(id,lev);if(p<0)return NaN;try{const a0=sample(t,i0,p,la,lo),a1=sample(t,i1,p,la,lo);return a0+(a1-a0)*kt}catch(e){return NaN}};
   const k=y*nx+x;
   fields.pmsl[k]=pfield?bil(pfield,0,la,lo):NaN;fields.T[k]=samp(VAR.T,850);fields.Q[k]=samp(VAR.Q,850);fields.U[k]=samp(VAR.U,850);fields.V[k]=samp(VAR.V,850);
   surf.T2[k]=samp(VAR.T2,0);surf.TD2[k]=samp(VAR.TD2,0);surf.PS[k]=samp(VAR.PS,0);
  }
  const pgrid={w:nx,h:ny,st,lat0,lon0,p:fields.pmsl};
  const extrema=synopticExtrema(pgrid);
  const fronts=opts.fronts===false?[]:synopticFronts({w:nx,h:ny,st,lat0,lon0,T:fields.T,Q:fields.Q,U:fields.U,V:fields.V},opts.frontOpts);
  const res={cycle:a.cycle,issued:a.issued,ts:a.ts,hour:f,lat0,lon0,st,w:nx,h:ny,fields,surf,extrema,fronts};
  synCache.set(ck,res);while(synCache.size>6)synCache.delete(synCache.keys().next().value);
  return res;
 }
 /* testes de sanidade numéricos usados por `calc cape --test` */
 function thermoTest(){
  const out=[];
  const chk=(name,ok,got,want)=>out.push({name,ok,got,want});
  chk('es(0 °C)',Math.abs(esHPa(0)-6.112)<0.01,esHPa(0).toFixed(3),'6.112 hPa');
  const td=tdFromE(esHPa(15));chk('Td inverse of es',Math.abs(td-15)<0.01,td.toFixed(2),'15.00 °C');
  const tl=lclTempK(30,15);chk('Bolton LCL T(30,15)',Math.abs(tl-284.8)<1.0,(tl-273.15).toFixed(1)+' °C','≈ 11.6 °C (284.8 K)');
  const dry=moistStep(280,900,895);chk('moist step cools',dry<280,dry.toFixed(2)+' K','< 280 K');
  const mkCol=(lapse)=>[{p:1000,T:30,Td:20,RH:66,q:14,u:5,v:0,w:0,z:0},{p:925,T:30-lapse*0.75,Td:19,RH:65,q:12,u:8,v:0,w:0,z:750},{p:850,T:30-lapse*1.5,Td:16,RH:60,q:10,u:10,v:0,w:0,z:1500},{p:700,T:30-lapse*3.0,Td:8,RH:50,q:6,u:12,v:0,w:0,z:3000},{p:500,T:30-lapse*5.5,Td:-10,RH:30,q:2,u:18,v:0,w:0,z:5500},{p:300,T:30-lapse*9,Td:-30,RH:15,q:0.3,u:25,v:0,w:0,z:9200}];
  const stable=diagnose({surface:{p:1000,T:30,Td:20,u:5,v:0,z:0,capeGFS:0,pwat:20},levels:mkCol(5)});
  chk('isothermal-ish stable column → CAPE 0',stable.cape===0,stable.cape+' J/kg','0 J/kg');
  const unstable=diagnose({surface:{p:1000,T:30,Td:22,u:5,v:0,z:0,capeGFS:0,pwat:25},levels:mkCol(8.5)});
  chk('unstable column → CAPE > 0',unstable.cape>0,unstable.cape+' J/kg','> 0 J/kg');
  return {ok:out.every(x=>x.ok),lines:out};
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
 return{AtmError,VAR,manifest,loadTile,loadMap,parseTile,planeIndex,sample,tileIdx,tileName,status,age,TILE_DEG,mapGrid,fieldAt,preload,bil,decodeTile,
  fetchBin,gunzip,deq,hasCache,CACHE_NAME,
  columnAt,diagnose,profileTile,thermoTest,trajectories,explainTraj,regionOf,historyTile,histSample,synopticExtrema,synopticFronts,synopticRegion,esHPa,tdFromE,lclTempK,thetaK,thetaEVal,mixRKg,rhFromQT,qFromTd};
})();