/* Skylab · globe.js — landing WebGL sky — um dia inteiro (scroll = hora do dia) · load order 16/28 (classic script, shared global scope) */
/* ============ landing sky (WebGL) ============
   Um único fragment shader desenha um dia inteiro (amanhecer → manhã → hora dourada → noite com estrelas) sobre o mar;
   o scroll comanda a hora do dia e, na secção das camadas, a intensidade das fitas de vento.
   As cores vêm de --a / --b / --acc (tema temperatura → paleta), por isso o céu acompanha o resto da app.
   Sem WebGL, o degradê da app e as animações de scroll (CSS) continuam a funcionar. */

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

/* ---------- shader: um dia inteiro num céu (hora uH 5.6 → 25.6, comandada pelo scroll) ---------- */
const LNX_VS='attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
const LNX_FS=`
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform vec2 uRes,uPtr;uniform float uT,uH,uFlow;uniform vec3 uA,uB,uAcc,uPulse;
float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<OCT;i++){s+=a*vn(p);p=p*2.02+vec2(5.2,1.3);a*=.5;}return s;}
void main(){
 float asp=uRes.x/uRes.y,PI=3.14159,hy=.24;
 vec2 uv=vUv,p=(uv-.5)*vec2(asp,1.);
 float s0=sin((uH-6.)/12.*PI);
 float hb=s0>-.05?uH:uH+12.;                           // de noite o astro é a lua
 float sb=sin((hb-6.)/12.*PI);
 vec2 bp=vec2((-.5+(hb-6.)/12.)*asp*.9,(hy-.5)+sb*.62)+uPtr*vec2(.02,.012);
 float dl=smoothstep(-.14,.3,s0),tw=exp(-pow(s0/.2,2.));
 float h=clamp((uv.y-hy)/(1.-hy),0.,1.);
 vec3 dayC=mix(uB*.8+uAcc*.1,uA*.74,pow(h,.7));
 vec3 nightC=mix(uAcc*.42+vec3(.03,.05,.14),vec3(.01,.02,.07),h);
 vec3 col=mix(nightC,dayC,dl);
 float side=exp(-pow((p.x-bp.x)/(.5*asp+.25),2.));
 col=mix(col,vec3(1.,.66,.36),clamp(tw*(.7*exp(-h*3.2)*side+.2*exp(-h*2.)),0.,1.)*.85);   // dourado/laranja, nunca vermelho
 float ds=length(p-bp),vis=smoothstep(-.03,.05,bp.y-(hy-.5));
 vec3 bc=mix(vec3(.84,.9,1.),vec3(1.,.95,.78),dl);
 float rad=mix(.03,.05,dl);
 if(uv.y>hy){
  col+=bc*(.42*exp(-ds*6.5)+.22*exp(-ds*1.8))*vis;
  col=mix(col,bc,smoothstep(rad,rad*.82,ds)*vis);
 }
 float band=smoothstep(0.,.25,h)*smoothstep(1.,.45,h);
 vec2 q=vec2(p.x*1.3+uT*.012+uPtr.x*.05,p.y*3.4)*1.25;
 float d=fbm(q),e=fbm(q+normalize(bp-p+1e-4)*.1);
 float c=smoothstep(.5,.74,d)*band*step(hy,uv.y),lit=clamp(.6+(d-e)*3.,0.,1.);
 vec3 cl=mix(vec3(.2,.26,.42),mix(vec3(.72,.78,.92),vec3(1.),lit),dl);
 cl=mix(cl,vec3(1.,.76,.5)*(.6+.4*lit),tw*.6);
 col=mix(col,cl,c*.8);
 float sv=(1.-dl)*smoothstep(0.,.5,h)*step(hy,uv.y);                  // estrelas
 vec2 g=p*70.,id=floor(g),f=fract(g)-.5;float hh=hash(id);
 vec2 o=(vec2(hash(id+7.1),hash(id+3.7))-.5)*.6;
 col+=vec3(.88,.92,1.)*smoothstep(.1,0.,length(f-o))*step(.94,hh)*(.6+.4*sin(uT*1.6+hh*60.))*sv*(1.-c);
 float w=fbm(vec2(p.x*1.1-uT*.04,p.y*2.2));                          // fitas de vento (cresce na secção das camadas)
 float ln=sin(p.y*46.+w*11.+sin(p.x*1.8-uT*.25)*1.6);
 col+=mix(vec3(1.),uAcc*2.,.25)*smoothstep(.93,1.,ln)*smoothstep(.35,.7,w)*smoothstep(0.,.12,h)*uFlow*.5;
 if(uv.y<=hy){                                                        // mar com reflexo do astro
  float k=hy-uv.y;
  vec3 hc=mix(nightC,dayC,dl)*.85;
  vec3 sea=mix(hc,mix(vec3(.01,.03,.08)+uAcc*.12,uAcc*.55,dl),smoothstep(0.,.2,k));
  float gx=exp(-abs(p.x-bp.x)*(5.+40.*k))*smoothstep(0.,.03,k);
  float rip=.5+.5*sin(k*260.-uT*2.+vn(vec2(p.x*60.,k*90.))*6.);
  col=sea+mix(vec3(.85,.9,1.),vec3(1.,.8,.55),clamp(tw+dl*.2,0.,1.))*gx*rip*.8*clamp(sb+.35,0.,1.);
 }
 col+=exp(-abs(uv.y-hy)*40.)*.06*dl;
 if(uPulse.z<8.){float r=smoothstep(.035,0.,abs(length(p-(uPulse.xy-.5)*vec2(asp,1.))-uPulse.z*.6))*exp(-uPulse.z*1.5);col+=vec3(1.)*r*.3;}
 col*=1.-.14*dot(p*vec2(.7,.9),p*vec2(.7,.9));
 col+=(hash(gl_FragCoord.xy)-.5)/255.;
 gl_FragColor=vec4(col,1.);
}`;
let LNX=null;                                              // estado partilhado com skyPulse()
const lxRGB=(s,fb)=>{s=(s||'').trim();let m;
 if((m=/^#([0-9a-f]{6})$/i.exec(s)))return[0,2,4].map(i=>parseInt(m[1].substr(i,2),16)/255);
 if((m=/^#([0-9a-f]{3})$/i.exec(s)))return[0,1,2].map(i=>parseInt(m[1][i]+m[1][i],16)/255);
 if((m=/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s)))return[+m[1]/255,+m[2]/255,+m[3]/255];
 return fb};

function lnxGL(cv){
 const o={alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'};
 const gl=cv.getContext('webgl',o)||cv.getContext('experimental-webgl',o);
 if(!gl)throw new Error('WebGL indisponível');
 let budget=IS_MOBILE?3.2e5:9e5,lost=false,lastW=0,lastH=0,cols=[[.2,.69,.92],[.66,.86,.96],[.11,.37,.55]],cn=0;
 const U={};
 const sh=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x)||'shader');return x};
 function setup(){
  const pr=gl.createProgram();
  gl.attachShader(pr,sh(gl.VERTEX_SHADER,LNX_VS));
  gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,`#define OCT ${IS_MOBILE?3:4}\n`+LNX_FS));
  gl.bindAttribLocation(pr,0,'p');gl.linkProgram(pr);
  if(!gl.getProgramParameter(pr,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(pr)||'link');
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  for(const n of['uRes','uPtr','uT','uH','uFlow','uA','uB','uAcc','uPulse'])U[n]=gl.getUniformLocation(pr,n);
  lastW=0;
 }
 setup();
 cv.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true});
 cv.addEventListener('webglcontextrestored',()=>{try{setup();size(true);lost=false}catch(e){console.warn('[sky]',e.message)}});
 function size(force){
  const w=innerWidth,h=innerHeight;
  if(!force&&w===lastW&&Math.abs(h-lastH)/Math.max(1,lastH)<.25)return;   // a barra de endereço do telemóvel não realoca o canvas
  lastW=w;lastH=h;
  const k=Math.min(Math.sqrt(budget/(w*h)),devicePixelRatio||1,2),W=Math.max(2,Math.round(w*k)),H=Math.max(2,Math.round(h*k));
  if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
  gl.viewport(0,0,W,H);
 }
 size(true);
 return{size,
  lighter(){if(budget>1.4e5){budget*=.72;size(true)}},
  render(st,t){
   if(lost)return false;
   if(cn--<=0){const cs=getComputedStyle(document.documentElement);   // o tema anima --a/--b durante 1,4 s
    cols=[lxRGB(cs.getPropertyValue('--a'),cols[0]),lxRGB(cs.getPropertyValue('--b'),cols[1]),lxRGB(cs.getPropertyValue('--acc'),cols[2])];cn=6}
   gl.uniform2f(U.uRes,cv.width,cv.height);gl.uniform2f(U.uPtr,st.ptr[0],st.ptr[1]);
   gl.uniform1f(U.uT,t);gl.uniform1f(U.uH,st.hour);gl.uniform1f(U.uFlow,st.flow);
   gl.uniform3f(U.uA,cols[0][0],cols[0][1],cols[0][2]);gl.uniform3f(U.uB,cols[1][0],cols[1][1],cols[1][2]);gl.uniform3f(U.uAcc,cols[2][0],cols[2][1],cols[2][2]);
   gl.uniform3f(U.uPulse,st.pulse[0],st.pulse[1],st.pulse[2]);
   gl.drawArrays(gl.TRIANGLES,0,3);return true;
  },
  dispose(){try{const x=gl.getExtension('WEBGL_lose_context');if(x)x.loseContext()}catch(e){}}};
}

/* botão "Usar a minha localização": uma onda de luz parte do botão pelo céu */
function skyPulse(el){
 if(!LNX||still||!el)return;
 const r=el.getBoundingClientRect();
 LNX.pulse=[(r.left+r.width/2)/innerWidth,1-(r.top+r.height/2)/innerHeight,0];
}
function lnxHome(root,h){                                  // "Estás aqui · cidade"
 const b=$('#lxHome',root);if(!b)return;
 $('small',b).textContent=h.approx?T2('Near you','Perto de ti'):T2('You’re here','Estás aqui');
 $('b',b).textContent=h.name;
 b.title=h.approx?T2('Approximate, from your time zone. Use “Use my location” for the exact spot.','Aproximado, a partir do teu fuso horário. Usa “Usar a minha localização” para o ponto exato.'):T2('Open the forecast for '+h.name,'Abrir a previsão de '+h.name);
 b.hidden=false;b.onclick=()=>show(h.lat,h.lon,h.name,h.sub);
 requestAnimationFrame(()=>requestAnimationFrame(()=>b.classList.add('in')));
}

/* ---------- motor da landing: céu WebGL + variáveis de scroll + palavras que se acendem ---------- */
const SL_PH=[[7,'Dawn','Amanhecer'],[11,'Morning','Manhã'],[15,'Midday','Meio-dia'],[17.5,'Afternoon','Tarde'],[19.5,'Golden hour','Hora dourada'],[21,'Dusk','Anoitecer'],[99,'Night','Noite']];
function slEngine(root){
 const cv=document.createElement('canvas');cv.id='slsky';cv.setAttribute('aria-hidden','true');document.body.prepend(cv);
 let eng=null,raf=0,dirty=true,last=0,slow=0,clkS='';
 try{eng=lnxGL(cv)}catch(e){cv.remove();root.classList.add('sl-nogl');console.warn('[sky]',e.message)}
 root.classList.add('sl-js');
 LNX={pulse:[0,0,9]};
 const st={hour:5.6,flow:0,ptr:[0,0],pulse:LNX.pulse};let pS=0,pt=[0,0],fl=0;
 const rv=$$('.sl-rv',root).filter(e=>!e.closest('[data-pin]')),pins=$$('[data-pin]',root),ly=$('[data-sec=layers]',root),clk=$('#slClk',root),ph=$('#slPh',root);
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{rootMargin:'0px 0px -10% 0px'});
 $$('.sl-rise',root).forEach(el=>io.observe(el));
 const mark=()=>{dirty=true};
 const onMove=e=>{pt=[e.clientX/innerWidth-.5,.5-e.clientY/innerHeight];mark()};
 addEventListener('scroll',mark,{passive:true});addEventListener('resize',()=>{if(eng)eng.size();mark()},{passive:true});
 if(!IS_MOBILE&&!still)addEventListener('pointermove',onMove,{passive:true});
 const cl=(x,a,b)=>Math.max(a,Math.min(b,x));
 function frame(now){
  if(!root.isConnected){stop();return}
  raf=requestAnimationFrame(frame);
  if(document.hidden||(still&&!dirty))return;
  const t=now/1000,dt=Math.min(.1,t-last);last=t;
  const vh=innerHeight,max=Math.max(1,document.documentElement.scrollHeight-vh),p=cl(scrollY/max,0,1);
  pS+=(p-pS)*(still?1:.12);
  const hour=5.6+20*pS;
  root.style.setProperty('--hr',((hour%24)/24).toFixed(4));
  root.style.setProperty('--hs',cl(scrollY/(vh*.85),0,1).toFixed(3));
  rv.forEach(el=>{const r=el.getBoundingClientRect();el.style.setProperty('--k',cl((vh*.86-r.top)/(vh*.42+r.height*.5),0,1).toFixed(3))});
  pins.forEach(s=>{const r=s.getBoundingClientRect(),k=cl((-r.top+vh*.1)/Math.max(1,r.height-vh*1.05),0,1),el=$('.sl-rv',s);if(el)el.style.setProperty('--k',k.toFixed(3))});
  if(ly){const r=ly.getBoundingClientRect();fl+=(cl(1-Math.abs(r.top+r.height/2-vh/2)/(vh*.95),0,1)-fl)*.08}
  const hh=Math.floor(hour%24),mm=Math.floor((hour%1)*60/5)*5,s=String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');
  if(s!==clkS){clkS=s;clk.textContent=s;const f=SL_PH.find(x=>hour<x[0]||(hour>=24&&x[0]===99))||SL_PH[6];ph.textContent=T2(f[1],f[2])}
  st.hour=hour;st.flow=fl;st.pulse=LNX.pulse;st.ptr[0]+=(pt[0]-st.ptr[0])*.06;st.ptr[1]+=(pt[1]-st.ptr[1])*.06;
  if(LNX.pulse[2]<8)LNX.pulse[2]+=dt*.9;
  if(eng){
   eng.render(st,t);
   if(dt>.034&&++slow>40){slow=0;eng.lighter()}else if(dt<=.034&&slow>0)slow--;    // se o telemóvel não aguenta, baixa a resolução
  }
  dirty=false;
 }
 function stop(){cancelAnimationFrame(raf);removeEventListener('scroll',mark);removeEventListener('pointermove',onMove);io.disconnect();if(eng)eng.dispose();cv.remove()}
 raf=requestAnimationFrame(frame);
 return stop;
}

let lnxCleanup=null;
async function globeStart(){
 const root=$('#lnx');if(!root)return;
 const old=$('#glsky');if(old)old.remove();
 if(lnxCleanup){lnxCleanup();lnxCleanup=null}
 lnxCleanup=slEngine(root);
 guessHome().then(h=>{if(h&&root.isConnected){lnxHome(root,h);ipmaUpdate(h);if(typeof slForecast==='function')slForecast(root,h)}}).catch(()=>{});
}