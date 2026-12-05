/* Skylab · globe.js — landing WebGL sky + scroll journey · load order 16/28 (classic script, shared global scope) */
/* ============ landing sky (WebGL) ============
   O globo 2D foi substituído por um céu em WebGL: um único fragment shader (sol/lua, nuvens, estrelas, aurora,
   curvatura da Terra) cuja "altitude" é comandada pelo scroll — a página sobe da troposfera até à linha de Kármán.
   As cores vêm das variáveis --a / --b / --acc do tema, por isso o céu acompanha o resto da app.
   Sem WebGL, o fundo em degradê da app (e as animações de scroll) continuam a funcionar. */

/* mantidos por compatibilidade: outros ficheiros podem usar estes helpers */
const GLOBE_JS=['https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js','https://cdn.jsdelivr.net/npm/d3-geo@3.1.1/dist/d3-geo.min.js','https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js'];
let globeP=null,landGeo=null;
const addScript=src=>new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('script '+src));document.head.appendChild(s)});
function globeLoad(){
 return globeP||(globeP=(async()=>{
  for(const s of GLOBE_JS)await addScript(s);            // por ordem: o d3-geo precisa do d3-array
  const t=await fetchJSON('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json');
  landGeo=topojson.feature(t,t.objects.land);
 })().catch(e=>{globeP=null;throw e}));
}
/* onde estás: GPS se já deste permissão; senão cidade deduzida do fuso horário */
async function guessHome(){
 try{
  if(navigator.permissions&&navigator.geolocation){
   const st=await navigator.permissions.query({name:'geolocation'});
   if(st.state=='granted'){
    const p=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{timeout:6000,maximumAge:6e5}));
    const lat=+p.coords.latitude.toFixed(3),lon=+p.coords.longitude.toFixed(3),r=await reverse(lat,lon);
    return{lat,lon,name:r.name,sub:r.sub};
   }
  }
 }catch(e){}
 try{
  const tz=Intl.DateTimeFormat().resolvedOptions().timeZone||'';
  if(tz.includes('/')){const r=await geo(tz.split('/').pop().replace(/_/g,' '),1);if(r[0])return{...r[0],approx:true}}
 }catch(e){}
 return null;
}
function subsolar(d=new Date()){                          // ponto onde o Sol está a pino
 const n=(d-Date.UTC(d.getUTCFullYear(),0,0))/864e5,h=d.getUTCHours()+d.getUTCMinutes()/60+d.getUTCSeconds()/3600;
 return[(12-h)*15,-23.44*Math.cos(2*Math.PI/365*(n+10))];
}

/* ---------- shader ---------- */
const LNX_VS='attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
const LNX_FS=`
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform vec2 uRes,uPtr,uSun;
uniform float uT,uAlt,uNight;
uniform vec3 uA,uB,uAcc,uPulse;

float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 float a=hash(i),b=hash(i+vec2(1.,0.)),c=hash(i+vec2(0.,1.)),d=hash(i+vec2(1.,1.));
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float fbm(vec2 p){
 float s=0.,a=.5;
 for(int i=0;i<OCT;i++){s+=a*vn(p);p=p*2.02+vec2(5.2,1.3);a*=.5;}
 return s;
}
/* x = cobertura, y = luz (lado do sol mais claro) */
vec2 cloud(vec2 q,vec2 sd,float cover){
 float d=fbm(q),e=fbm(q+sd*.12);
 return vec2(smoothstep(cover,cover+.2,d),clamp(.58+(d-e)*3.4,0.,1.));
}
float starLayer(vec2 g,float t,float dens){
 vec2 id=floor(g),f=fract(g)-.5;
 float h=hash(id);
 vec2 o=(vec2(hash(id+7.1),hash(id+3.7))-.5)*.62;
 float s=smoothstep(.12,0.,length(f-o))*step(dens,h);
 return s*(.55+.45*sin(t*1.7+h*61.));
}
void main(){
 float asp=uRes.x/uRes.y;
 vec2 uv=vUv;
 vec2 p=(uv-.5)*vec2(asp,1.);
 float alt=uAlt,t=uT,night=uNight;

 /* céu: mesmo degradê da app (de cima --a, para baixo --b) que escurece para o espaço com a altitude */
 vec3 col=mix(uB,uA,smoothstep(0.,1.,uv.y));
 vec3 deep=vec3(.012,.022,.07)+uAcc*.10;
 vec3 spc=mix(deep+vec3(.04,.07,.16),deep,smoothstep(0.,.8,uv.y));
 float sp=smoothstep(.3,.88,alt);
 col=mix(col,spc,sp*(.4+.6*uv.y));
 col*=1.-.12*night;

 /* sol (ou lua à noite) */
 vec2 sc=vec2(uSun.x*asp,uSun.y-alt*.46)+uPtr*vec2(.025,.018);
 float ds=length(p-sc);
 vec3 sunC=mix(vec3(1.,.93,.72),vec3(.82,.88,1.),night);
 float rad=mix(.052,.034,night);
 col+=sunC*(mix(.5,.2,night)*exp(-ds*5.5)+mix(.32,.1,night)*exp(-ds*1.7))*(1.-.6*sp);
 col=mix(col,sunC,smoothstep(rad,rad*.82,ds)*(1.-.35*sp));

 /* nuvens: três camadas em paralaxe que ficam para trás à medida que subimos */
 float cm1=1.-smoothstep(.24,.46,alt);
 float cm2=1.-smoothstep(.38,.64,alt);
 if(cm2>.01){
  vec2 sd=normalize(sc-p+vec2(.0001));
  float band=.5+.5*(1.-uv.y);
  vec3 lit=mix(vec3(1.),uA,.22);
  lit=mix(lit,vec3(.62,.68,.86),night*.75);
  lit+=sunC*exp(-ds*3.2)*.22*(1.-night);
  vec3 sh=mix(uA,vec3(.38,.47,.64),.5)*mix(1.,.55,night);
  vec2 q1=vec2(p.x*.8+uT*.008+uPtr.x*.02,p.y*2.6+alt*1.6)*2.;
  vec2 c1=cloud(q1,sd,.52);
  col=mix(col,mix(sh,lit,c1.y),c1.x*cm2*band*.62);
  #ifdef FULL
  vec2 q2=vec2(p.x*1.15-uT*.013+uPtr.x*.05,p.y*2.9+alt*3.4+4.1)*1.7;
  vec2 c2=cloud(q2,sd,.5);
  col=mix(col,mix(sh,lit,c2.y),c2.x*cm2*band*.72);
  #endif
  if(cm1>.01){
   vec2 q3=vec2(p.x*1.3+uT*.02+uPtr.x*.09,p.y*3.4+alt*6.2+9.7)*1.35;
   vec2 c3=cloud(q3,sd,.46);
   col=mix(col,mix(sh*.95,lit,c3.y),c3.x*cm1*mix(.55,1.,1.-uv.y)*.88);
  }
 }

 /* estrelas: aparecem com a altitude e, de noite, no alto do céu */
 float sv=max(smoothstep(.3,.78,alt),night*smoothstep(.12,.7,uv.y)*.85);
 if(sv>.01){
  vec2 g=p*62.+vec2(0.,alt*5.);
  float s=starLayer(g,t,.93)+starLayer(g*2.3+11.,t*1.3,.94)*.7;
  col+=vec3(.86,.91,1.)*s*sv;
 }

 /* aurora, perto dos 100 km */
 float au=smoothstep(.62,.92,alt);
 if(au>.01){
  float cur=fbm(vec2(p.x*2.2+t*.04,t*.03+p.y*.6));
  float yb=smoothstep(.15,.6,uv.y)*smoothstep(1.,.55,uv.y);
  vec3 ac=mix(vec3(.15,.95,.65),uAcc*2.2+vec3(.1,.2,.4),.4+.3*sin(p.x*2.+t*.2));
  col+=ac*pow(cur,2.2)*yb*au*.55;
 }

 /* curvatura da Terra lá em baixo */
 float ev=smoothstep(.5,.86,alt);
 if(ev>.001){
  float R=3.4;
  float eh=mix(-.95,-.3,ev);
  vec2 ec=vec2(0.,eh-R);
  vec2 ep=p-ec;
  float de=length(ep)-R;
  float pxw=1.5/uRes.y;
  vec3 atm=mix(vec3(.38,.68,1.),uA+vec3(.2),.3);
  col+=atm*exp(-max(de,0.)*20.)*ev*.85;
  float inside=smoothstep(pxw,-pxw,de);
  if(inside>.001){
   vec2 sph=ep*3.;
   float cl=fbm(sph*1.5+vec2(t*.012,0.));
   float ld=fbm(sph*.85+4.);
   vec3 ocean=mix(vec3(.02,.1,.28),uAcc*.8+vec3(.03,.09,.2),.5);
   vec3 gr=mix(ocean,vec3(.22,.45,.3),smoothstep(.54,.62,ld));
   vec3 e=mix(gr,vec3(.93,.97,1.),smoothstep(.5,.74,cl)*.9);
   vec2 L=normalize(vec2(uSun.x*asp,uSun.y+1.4));
   float lit=clamp(dot(normalize(ep),L)*1.5+.45,0.,1.)*mix(1.,.12,night);
   e*=mix(.1,1.,lit);
   float city=step(.987,hash(floor(sph*70.)))*smoothstep(.5,0.,lit)*smoothstep(.54,.6,ld);
   e+=vec3(1.,.78,.4)*city*.9;
   e+=atm*exp(-abs(de)*38.)*.6*mix(.35,1.,lit);
   col=mix(col,e,inside*ev);
  }
 }

 /* onda ao carregar em "Usar a minha localização" */
 if(uPulse.z>=0.){
  vec2 pc=(uPulse.xy-.5)*vec2(asp,1.);
  float ring=smoothstep(.035,0.,abs(length(p-pc)-uPulse.z*.6))*exp(-uPulse.z*1.5);
  col+=vec3(1.)*ring*.3;
 }

 col*=1.-.2*dot(p*vec2(.7,.9),p*vec2(.7,.9));
 col+=(hash(gl_FragCoord.xy)-.5)/255.;
 gl_FragColor=vec4(col,1.);
}`;
const LNX_LAYERS=[[12,'Troposphere','Troposfera'],[50,'Stratosphere','Estratosfera'],[85,'Mesosphere','Mesosfera'],[1e9,'Thermosphere','Termosfera']];
let LNX=null;                                              // estado partilhado com skyPulse()

const lxStep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
function lxRGB(s,fb){
 s=(s||'').trim();let m;
 if((m=/^#([0-9a-f]{6})$/i.exec(s)))return[0,2,4].map(i=>parseInt(m[1].substr(i,2),16)/255);
 if((m=/^#([0-9a-f]{3})$/i.exec(s)))return[0,1,2].map(i=>parseInt(m[1][i]+m[1][i],16)/255);
 if((m=/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s)))return[+m[1]/255,+m[2]/255,+m[3]/255];
 return fb;
}
function lxDay(){                                          // hora local → noite (0..1) e posição do sol/lua no céu
 const d=new Date(),h=d.getHours()+d.getMinutes()/60;
 const night=h<12?1-lxStep(5,7.5,h):lxStep(18.5,21,h);
 const u=h>=6&&h<=18?(h-6)/12:((h+6)%24)/12;
 return{night,sun:[-.42+.84*u,.06+.34*Math.sin(Math.PI*u)]};
}

/* ---------- WebGL ---------- */
function lnxGL(cv){
 let gl=null,prog=null,buf=null,lost=false,budget=IS_MOBILE?4.2e5:1.05e6,lastW=0,lastH=0,cols=[[.17,.69,.92],[.66,.86,.96],[.11,.37,.55]],cn=0;
 const U={};
 const sh=(type,src)=>{
  const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const e=gl.getShaderInfoLog(s)||'shader';gl.deleteShader(s);throw new Error(e)}
  return s;
 };
 function setup(){
  const defs=`#define OCT ${IS_MOBILE?3:4}\n${IS_MOBILE?'':'#define FULL\n'}`;
  prog=gl.createProgram();
  gl.attachShader(prog,sh(gl.VERTEX_SHADER,LNX_VS));
  gl.attachShader(prog,sh(gl.FRAGMENT_SHADER,defs+LNX_FS));
  gl.bindAttribLocation(prog,0,'p');
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog)||'link');
  gl.useProgram(prog);
  buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  for(const n of['uRes','uPtr','uSun','uT','uAlt','uNight','uA','uB','uAcc','uPulse'])U[n]=gl.getUniformLocation(prog,n);
  lastW=0;
 }
 const o={alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'};
 gl=cv.getContext('webgl',o)||cv.getContext('experimental-webgl',o);
 if(!gl)throw new Error('WebGL indisponível');
 setup();
 cv.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true});
 cv.addEventListener('webglcontextrestored',()=>{try{setup();lost=false}catch(e){console.warn('[sky]',e.message)}});
 function size(force){
  const w=innerWidth,h=innerHeight;
  if(!force&&w===lastW&&Math.abs(h-lastH)/Math.max(1,lastH)<.25)return;   // a barra de endereço do telemóvel não deve realocar o canvas
  lastW=w;lastH=h;
  const q=Math.min(Math.sqrt(budget/(w*h)),devicePixelRatio||1,2),W=Math.max(2,Math.round(w*q)),H=Math.max(2,Math.round(h*q));
  if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
  gl.viewport(0,0,W,H);
 }
 size(true);
 return{
  size,
  lighter(){if(budget>1.6e5){budget*=.72;size(true)}},
  render(st,t){
   if(lost)return false;
   if(cn--<=0){                                            // lê as cores do tema de tempos a tempos (a transição --a/--b dura 1,4 s)
    const cs=getComputedStyle(document.documentElement);
    cols=[lxRGB(cs.getPropertyValue('--a'),cols[0]),lxRGB(cs.getPropertyValue('--b'),cols[1]),lxRGB(cs.getPropertyValue('--acc'),cols[2])];cn=6;
   }
   gl.uniform2f(U.uRes,cv.width,cv.height);
   gl.uniform2f(U.uPtr,st.ptrS[0],st.ptrS[1]);
   gl.uniform2f(U.uSun,st.day.sun[0],st.day.sun[1]);
   gl.uniform1f(U.uT,t);gl.uniform1f(U.uAlt,st.altS);gl.uniform1f(U.uNight,st.day.night);
   gl.uniform3f(U.uA,cols[0][0],cols[0][1],cols[0][2]);
   gl.uniform3f(U.uB,cols[1][0],cols[1][1],cols[1][2]);
   gl.uniform3f(U.uAcc,cols[2][0],cols[2][1],cols[2][2]);
   gl.uniform3f(U.uPulse,st.pulse[0],st.pulse[1],st.pulse[2]);
   gl.drawArrays(gl.TRIANGLES,0,3);
   return true;
  },
  dispose(){try{const x=gl.getExtension('WEBGL_lose_context');if(x)x.loseContext()}catch(e){}}
 };
}

/* chamado pelo botão "Usar a minha localização": uma onda de luz parte do botão pelo céu */
function skyPulse(el){
 if(!LNX||still||!el)return;
 const r=el.getBoundingClientRect();
 LNX.pulse=[(r.left+r.width/2)/innerWidth,1-(r.top+r.height/2)/innerHeight,0];
}
function lnxHome(root,h){                                  // "Estás aqui · cidade" (o mesmo atalho que o marcador vermelho do globo antigo dava)
 const b=$('#lxHome',root);if(!b)return;
 $('small',b).textContent=h.approx?T2('Near you','Perto de ti'):T2('You’re here','Estás aqui');
 $('b',b).textContent=h.name;
 b.title=h.approx?T2('Approximate, from your time zone. Use “Use my location” for the exact spot.','Aproximado, pelo teu fuso horário. Usa “Usar a minha localização” para o sítio exato.'):T2('Open the forecast for '+h.name,'Abrir a previsão de '+h.name);
 b.hidden=false;b.onclick=()=>show(h.lat,h.lon,h.name,h.sub);
 requestAnimationFrame(()=>requestAnimationFrame(()=>b.classList.add('in')));
}

/* ---------- entrada: scroll + WebGL ---------- */
async function globeStart(){
 const root=$('#lnx');
 if(!root)return;
 const html=document.documentElement,oldCv=$('#glsky'),oldMt=$('#lxMeter',document.body);
 if(oldCv)oldCv.remove();
 if(oldMt&&!root.contains(oldMt))oldMt.remove();
 guessHome().then(h=>{if(h&&root.isConnected){lnxHome(root,h);ipmaUpdate(h)}}).catch(()=>{});

 const st={alt:0,altS:0,ptr:[0,0],ptrS:[0,0],pulse:[.5,.5,-1],day:lxDay()};
 LNX=st;
 const meter=$('#lxMeter',root),kmEl=$('#lxKm',root),lyEl=$('#lxLy',root),rib=$('#lxRib',root);
 if(meter)document.body.appendChild(meter);               // fora do <main>: position:fixed sem surpresas de ancestrais
 const px=$$('[data-px]',root).map(el=>({el,k:parseFloat(el.dataset.px)||0,top:0,h:0,y:NaN}));
 const secs=$$('[data-sec]',root).map(el=>({el,top:0,h:0,p:-1}));
 const hero=$('.lx-hin',root);
 let maxS=1,vh=innerHeight,half=0,lastKm=-1,lastLy='',hp=-1,raf=0,GL=null,lastT=performance.now(),frames=0,acc=0,dead=false;

 /* reveals: cada [data-rv] ganha .in quando entra no ecrã */
 const rv=$$('[data-rv]',root);let io=null;
 if(still||!('IntersectionObserver'in window))rv.forEach(e=>e.classList.add('in'));
 else{
  io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.16,rootMargin:'0px 0px -6% 0px'});
  rv.forEach(e=>io.observe(e));
 }

 /* WebGL (opcional) */
 const cv=document.createElement('canvas');cv.id='glsky';cv.setAttribute('aria-hidden','true');
 try{GL=lnxGL(cv);document.body.appendChild(cv)}catch(e){console.warn('[sky]',e.message);GL=null}

 function measure(){
  const sy=scrollY;vh=innerHeight;
  maxS=Math.max(1,document.documentElement.scrollHeight-vh);
  for(const o of px){const r=o.el.getBoundingClientRect();o.top=r.top+sy-(isNaN(o.y)?0:o.y);o.h=r.height}
  for(const s of secs){const r=s.el.getBoundingClientRect();s.top=r.top+sy;s.h=r.height}
  if(rib)half=rib.scrollWidth/2;
 }
 function update(dt,t){
  const sy=scrollY,p=Math.min(1,Math.max(0,sy/maxS)),k=still?1:1-Math.exp(-dt/160);
  st.alt=p;st.altS+=(p-st.altS)*k;if(Math.abs(p-st.altS)<1e-4)st.altS=p;
  if(!still){st.ptrS[0]+=(st.ptr[0]-st.ptrS[0])*k*.5;st.ptrS[1]+=(st.ptr[1]-st.ptrS[1])*k*.5}
  if(st.pulse[2]>=0){st.pulse[2]+=dt/1000;if(st.pulse[2]>3)st.pulse[2]=-1}
  if(meter){                                               // medidor de altitude
   const km=st.altS>.985?100:Math.round(100*Math.pow(st.altS,1.6));
   meter.style.setProperty('--m',st.altS.toFixed(4));
   if(km!==lastKm){
    lastKm=km;kmEl.textContent=km+' km';
    const L=km>=100?[0,T2('Kármán line','Linha de Kármán')]:LNX_LAYERS.find(l=>km<l[0]),name=km>=100?L[1]:T2(L[1],L[2]);
    if(name!==lyEl.textContent)lyEl.textContent=name;
   }
  }
  const vc=sy+vh/2;                                        // paralaxe: cada elemento anda a uma velocidade diferente
  for(const o of px){const y=-(vc-(o.top+o.h/2))*o.k;if(isNaN(o.y)||Math.abs(y-o.y)>.4){o.y=y;o.el.style.setProperty('--py',y.toFixed(1)+'px')}}
  for(const s of secs){                                    // progresso de cada secção pelo ecrã (0 a entrar, 1 a sair)
   const sp=Math.min(1,Math.max(0,(sy+vh-s.top)/(vh+s.h)));
   if(Math.abs(sp-s.p)>.003){s.p=sp;s.el.style.setProperty('--sp',sp.toFixed(3))}
  }
  if(hero&&secs[0]){const h=Math.min(1,sy/Math.max(1,secs[0].h*.7));if(Math.abs(h-hp)>.003){hp=h;root.style.setProperty('--hp',h.toFixed(3))}}
  if(rib&&half>0)rib.style.transform='translate3d('+(-((sy*.45+t*18)%half)).toFixed(1)+'px,0,0)';
  if(GL){
   if(GL.render(st,still?8:t)&&!cv.classList.contains('on'))requestAnimationFrame(()=>cv.classList.add('on'));
  }
 }
 function teardown(){
  dead=true;if(raf)cancelAnimationFrame(raf);
  removeEventListener('scroll',kick);removeEventListener('resize',onResize);removeEventListener('pointermove',onPtr);
  document.removeEventListener('visibilitychange',kick);
  if(io)io.disconnect();if(ro)ro.disconnect();
  if(GL)GL.dispose();
  cv.remove();if(meter)meter.remove();
  if(LNX===st)LNX=null;
 }
 function frame(now){
  raf=0;
  if(dead)return;
  if(!root.isConnected){teardown();return}                 // saiu da landing: pára tudo
  const paused=document.hidden||html.classList.contains('hlock')||html.classList.contains('pv-open');
  const dt=Math.min(64,now-lastT);lastT=now;
  if(!paused){
   update(dt,now/1000);
   if(GL&&!still&&++frames>24){                            // qualidade adaptativa: se o ecrã não aguenta, desce a resolução do shader
    acc+=dt;
    if(frames>=84){if(acc/60>26)GL.lighter();frames=24;acc=0}
   }
  }
  if(!still)raf=requestAnimationFrame(frame);
 }
 function kick(){if(!raf&&!dead){lastT=performance.now();raf=requestAnimationFrame(frame)}}
 let rt=0;
 function onResize(){clearTimeout(rt);rt=setTimeout(()=>{measure();if(GL)GL.size(false);kick()},120)}
 function onPtr(e){if(still)return;st.ptr[0]=e.clientX/innerWidth*2-1;st.ptr[1]=-(e.clientY/innerHeight*2-1)}
 addEventListener('resize',onResize,{passive:true});
 addEventListener('pointermove',onPtr,{passive:true});
 if(still){addEventListener('scroll',kick,{passive:true});document.addEventListener('visibilitychange',kick)}
 let ro=null;
 if('ResizeObserver'in window){ro=new ResizeObserver(()=>{measure();kick()});ro.observe(root)}
 if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{if(!dead){measure();kick()}}).catch(()=>{});
 measure();
 requestAnimationFrame(()=>{measure();kick()});
}