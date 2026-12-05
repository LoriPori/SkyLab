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
uniform float uT,uAlt,uNight,uEarthTex;
uniform vec3 uA,uB,uAcc,uPulse;
uniform sampler2D uEarthDay,uEarthData;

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
 float sunVis=1.-smoothstep(.26,.56,alt);             // acima da estratosfera o disco dissolve-se: só estrelas e o limbo da Terra
 col+=sunC*(mix(.5,.2,night)*exp(-ds*5.5)+mix(.32,.1,night)*exp(-ds*1.7))*(1.-.6*sp)*sunVis;
 col=mix(col,sunC,smoothstep(rad,rad*.82,ds)*sunVis);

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

 /* Terra real vista de órbita: esfera 3D inclinada com NASA Blue Marble, nuvens reais, brilho especular nos oceanos,
    terminador dia/noite e luzes das cidades (surface-data: R=nuvens, G=oceano, B=luzes) */
 float ev=smoothstep(.54,.88,alt);
 if(ev>.001){
  float R=1.42*min(1.,max(.34,asp*.82));                 // em ecrãs verticais aproxima a órbita para caberem os continentes
  float topY=mix(-.76,mix(-.33,-.30,smoothstep(.8,1.4,asp)),ev);   // limbo sobe até ao quarto inferior, abaixo dos créditos
  vec2 ec=vec2(uPtr.x*.015*ev,topY-R);
  vec2 ep=(p-ec)/R;
  float rr=dot(ep,ep),r2=min(rr,.9995);
  float de=(sqrt(rr)-1.)*R;
  float pxw=1.6/uRes.y;
  vec3 sunDir=normalize(mix(normalize(vec3(uSun.x*1.5,.42,.82)),normalize(vec3(-.72,.28,-.42)),smoothstep(.2,.85,night)));
  float nz=sqrt(1.-r2);
  float face=clamp(dot(vec3(ep,min(nz,1.)),sunDir),0.,1.);
  vec3 atm=mix(vec3(.32,.62,1.),vec3(.22,.44,.86),night*.6);
  float halo=exp(-max(de,0.)*(24./max(R,.3)))*(.3+.7*face);
  float ozone=exp(-abs(de)*(110./max(R,.3)))*(.35+.65*face);
  col+=(atm*halo*.75+vec3(.55,.85,1.)*ozone*.35)*ev;
  // coordenadas esféricas e amostras fora de ramos divergentes (derivadas de mipmap limpas no limbo)
  vec3 N=vec3(ep.x,ep.y,nz);
  float cr=cos(-.14),sr=sin(-.14);                       // roll subtil (~8°) + câmara centrada a ~30° N sobre o Atlântico
  N=vec3(N.x*cr-N.y*sr,N.x*sr+N.y*cr,N.z);
  float clt=cos(-.48),slt=sin(-.48);
  vec3 Nw=vec3(N.x,N.y*clt+N.z*slt,-N.y*slt+N.z*clt);
  float lat=asin(clamp(Nw.y,-1.,1.));
  float rot=-.64+t*.004+alt*.10+uPtr.x*.05;              // Américas à esquerda, Atlântico ao centro, Europa e África à direita
  float lon=atan(Nw.x,Nw.z)+rot;
  vec2 euv=vec2(fract(lon/6.2831853+.5),lat/3.14159265+.5);
  vec2 cuv=vec2(fract((lon+t*.007)/6.2831853+.5),euv.y);
  vec3 texSurf=texture2D(uEarthDay,euv).rgb;
  vec3 sdat=texture2D(uEarthData,cuv).rgb;
  float inside=smoothstep(pxw,-pxw,de);
  if(inside>.001){
   float dif=dot(N,sunDir);
   float dayL=smoothstep(-.12,.32,dif);
   float darkL=1.-smoothstep(-.14,.16,dif);
   vec3 H=normalize(sunDir+vec3(0.,0.,1.));
   float specN=pow(max(dot(N,H),0.),42.)*smoothstep(0.,.2,dif);

   // fallback procedural nítido (com calotes polares) enquanto as texturas carregam ou se estiver offline
   float ld=fbm(vec2(lon*1.4,lat*2.8)*1.6+3.7)+.18*fbm(vec2(lon*6.,lat*12.));
   float landM=smoothstep(.56,.59,ld),iceM=smoothstep(1.18,1.28,abs(Nw.y));
   vec3 fbSurf=mix(vec3(.025,.13,.3),mix(vec3(.18,.34,.2),vec3(.62,.54,.38),smoothstep(.6,.72,ld)),landM);
   fbSurf=mix(fbSurf,vec3(.9,.95,1.),iceM);
   float fbCl=smoothstep(.5,.74,fbm(vec2(lon*3.+t*.01,lat*6.)))*.65;

   vec3 surf=mix(fbSurf,texSurf,uEarthTex);
   float waterM=mix(1.-landM,sdat.g,uEarthTex);
   float clouds=mix(fbCl,smoothstep(.1,.82,sdat.r)*.82,uEarthTex);
   float cities=smoothstep(.06,.46,sdat.b)*uEarthTex;

   surf*=mix(.16,1.08,dayL);                             // luz solar difusa + sombra noturna
   surf+=vec3(.012,.028,.065)*(1.-dayL);                 // brilho azulado ténue do lado da noite
   surf+=vec3(1.,.9,.68)*specN*waterM*.32;               // reflexo do Sol só na água
   surf+=vec3(1.,.74,.34)*cities*darkL*1.65;             // luzes das cidades no hemisfério noturno
   vec3 cloudCol=mix(vec3(.05,.08,.16),vec3(.96,.98,1.)*mix(.18,.94,dayL),1.-darkL*.7);
   vec3 e=mix(surf,cloudCol,clouds*(1.-cities*darkL*.55));

   float fres=pow(1.-nz,2.4);
   e+=atm*fres*(.25+.85*dayL)*.48;                       // dispersão de Rayleigh no limbo
   e+=vec3(1.,.38,.14)*exp(-abs(dif)*8.)*fres*.45;       // arco crepuscular dourado no terminador
   e+=vec3(.45,.78,1.)*exp(-(1.-nz)*26.)*(.2+.5*dayL)*.28;
   e*=1.-.32*pow(1.-nz,3.);                              // escurecimento do limbo para dar volume de esfera
   e/=1.+max(max(e.r,e.g),e.b)*.12;                      // roll-off suave de altas luzes (sem estouro a branco puro)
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
function lnxGL(cv,onTex){
 let gl=null,prog=null,buf=null,lost=false,budget=IS_MOBILE?4.2e5:1.05e6,lastW=0,lastH=0,cols=[[.17,.69,.92],[.66,.86,.96],[.11,.37,.55]],cn=0;
 let texD=null,texS=null,imgD=null,imgS=null,aniso=null,earthReq=false;
 const U={};
 function uploadEarth(img,unit,old){
  if(old)gl.deleteTexture(old);
  const tx=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tx);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);            // 2048×1024 (potência de 2): longitude contínua sem emenda
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(8,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)||1));
  return tx;
 }
 function ensureEarth(){
  if(earthReq)return;earthReq=true;
  const get=src=>new Promise(res=>{const im=new Image();im.decoding='async';im.onload=()=>res(im);im.onerror=()=>res(null);im.src=src});
  get('imgs/earth/blue-marble.webp').then(im=>{if(im&&gl){imgD=im;if(!lost)texD=uploadEarth(im,0,texD);if(onTex)onTex()}});
  get('imgs/earth/surface-data.webp').then(im=>{if(im&&gl){imgS=im;if(!lost)texS=uploadEarth(im,1,texS);if(onTex)onTex()}});
 }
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
  for(const n of['uRes','uPtr','uSun','uT','uAlt','uNight','uEarthTex','uA','uB','uAcc','uPulse','uEarthDay','uEarthData'])U[n]=gl.getUniformLocation(prog,n);
  gl.uniform1i(U.uEarthDay,0);gl.uniform1i(U.uEarthData,1);
  aniso=gl.getExtension('EXT_texture_filter_anisotropic')||gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  texD=null;texS=null;lastW=0;
 }
 const o={alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power'};
 gl=cv.getContext('webgl',o)||cv.getContext('experimental-webgl',o);
 if(!gl)throw new Error('WebGL indisponível');
 setup();
 cv.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true});
 cv.addEventListener('webglcontextrestored',()=>{try{setup();if(imgD)texD=uploadEarth(imgD,0,null);if(imgS)texS=uploadEarth(imgS,1,null);lost=false}catch(e){console.warn('[sky]',e.message)}});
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
  size,ensureEarth,
  earthReady(){return!!(texD&&texS)},
  lighter(){if(budget>1.6e5){budget*=.72;size(true)}},
  render(st,t){
   if(lost)return false;
   if(cn--<=0){                                            // lê as cores do tema de tempos a tempos (a transição --a/--b dura 1,4 s)
    const cs=getComputedStyle(document.documentElement);
    cols=[lxRGB(cs.getPropertyValue('--a'),cols[0]),lxRGB(cs.getPropertyValue('--b'),cols[1]),lxRGB(cs.getPropertyValue('--acc'),cols[2])];cn=6;
   }
   if(texD){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texD)}
   if(texS){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texS)}
   gl.uniform2f(U.uRes,cv.width,cv.height);
   gl.uniform2f(U.uPtr,st.ptrS[0],st.ptrS[1]);
   gl.uniform2f(U.uSun,st.day.sun[0],st.day.sun[1]);
   gl.uniform1f(U.uT,t);gl.uniform1f(U.uAlt,st.altS);gl.uniform1f(U.uNight,st.day.night);
   gl.uniform1f(U.uEarthTex,st.earthS||0);
   gl.uniform3f(U.uA,cols[0][0],cols[0][1],cols[0][2]);
   gl.uniform3f(U.uB,cols[1][0],cols[1][1],cols[1][2]);
   gl.uniform3f(U.uAcc,cols[2][0],cols[2][1],cols[2][2]);
   gl.uniform3f(U.uPulse,st.pulse[0],st.pulse[1],st.pulse[2]);
   gl.drawArrays(gl.TRIANGLES,0,3);
   return true;
  },
  dispose(){try{if(texD)gl.deleteTexture(texD);if(texS)gl.deleteTexture(texS);texD=texS=null;const x=gl.getExtension('WEBGL_lose_context');if(x)x.loseContext()}catch(e){}}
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
 b.title=h.approx?T2('Approximate, from your time zone. Use “Use my location” for the exact spot.','Aproximado, a partir do teu fuso horário. Usa “Usar a minha localização” para o ponto exato.'):T2('Open the forecast for '+h.name,'Abrir a previsão de '+h.name);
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

 const p0=Math.min(1,Math.max(0,scrollY/Math.max(1,html.scrollHeight-innerHeight)));   // re-render a meio (idioma/unidades) não faz o céu voltar a 0 km
 const st={alt:p0,altS:p0,earthS:0,ptr:[0,0],ptrS:[0,0],pulse:[.5,.5,-1],day:lxDay()};
 LNX=st;
 const meter=$('#lxMeter',root),kmEl=$('#lxKm',root),lyEl=$('#lxLy',root);
 if(meter)document.body.appendChild(meter);               // fora do <main>: position:fixed sem surpresas de ancestrais
 const px=$$('[data-px]',root).map(el=>({el,k:parseFloat(el.dataset.px)||0,top:0,h:0,y:NaN}));
 const secs=$$('[data-sec]',root).map(el=>({el,top:0,h:0,p:-1}));
 const hero=$('.lx-hin',root);
 let maxS=1,vh=innerHeight,lastKm=-1,hp=-1,raf=0,GL=null,lastT=performance.now(),frames=0,acc=0,dead=false;

 /* tour lateral: desktop largo = secção fixa conduzida pelo scroll vertical; telemóvel/estreito/reduced-motion = swipe nativo com snap */
 const tour=$('#lxTour',root),tview=$('#lxTView',root),track=$('#lxTrack',root),slides=$$('.lx-slide',root),ttabs=$$('.lx-ttab',root),tiEl=$('#lxTi',root),tprog=$('#lxTProg',root),prevB=$('#lxPrev',root),nextB=$('#lxNext',root);
 const N=slides.length;
 let nativeT=null,tourTop=0,tourLen=1,maxX=0,tx=NaN,lastTi=-1,tProg=-1,tourPin=null;
 function syncTour(idx,prog){
  if(idx!==lastTi){
   lastTi=idx;
   if(tiEl)tiEl.textContent=String(idx+1).padStart(2,'0');
   ttabs.forEach((b,j)=>b.setAttribute('aria-current',j===idx?'true':'false'));
   if(nativeT&&ttabs[idx]&&ttabs[idx].parentElement){const bar=ttabs[idx].parentElement,b=ttabs[idx];if(bar.scrollTo)bar.scrollTo({left:b.offsetLeft-bar.offsetLeft-(bar.clientWidth-b.offsetWidth)/2,behavior:still?'instant':'smooth'})}
   if(prevB)prevB.disabled=idx<=0;
   if(nextB)nextB.disabled=idx>=N-1;
   slides.forEach((s,j)=>{
    const off=!nativeT&&j!==idx;s.classList.toggle('on',j===idx);
    if(nativeT)s.removeAttribute('aria-hidden');else s.setAttribute('aria-hidden',off?'true':'false');
    $$('a,button',s).forEach(el=>{el.tabIndex=off?-1:0});
   });
  }
  if(Math.abs(prog-tProg)>.002){tProg=prog;if(tprog)tprog.style.transform='scaleX('+prog.toFixed(4)+')'}
 }
 function goSlide(i){
  if(!N)return;i=Math.max(0,Math.min(N-1,i));
  if(nativeT){const x=slides[i].offsetLeft-slides[0].offsetLeft;if(tview.scrollTo)tview.scrollTo({left:x,behavior:still?'instant':'smooth'});else tview.scrollLeft=x}
  else window.scrollTo({top:tourTop+(N>1?i/(N-1):0)*tourLen,behavior:still?'instant':'smooth'});
 }
 function onTScroll(){
  if(!nativeT||!N)return;
  const x=tview.scrollLeft,offs=slides.map(s=>s.offsetLeft-slides[0].offsetLeft);
  let best=0,bd=Infinity;
  for(let j=0;j<N;j++){const d=Math.abs(offs[j]-x);if(d<bd){bd=d;best=j}}
  let pr=0;                                                // progresso por índice de slide (0 no 1.º, 1 no último, mesmo com scrollLeft limitado no fim)
  if(N>1&&x>0){
   if(x>=offs[N-1])pr=1;
   else for(let j=0;j<N-1;j++){if(x>=offs[j]&&x<=offs[j+1]){pr=(j+(x-offs[j])/Math.max(1,offs[j+1]-offs[j]))/(N-1);break}}
  }
  syncTour(best,Math.min(1,Math.max(0,pr)));
 }
 function onTKey(e){
  if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
  if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.nodeName))return;
  e.preventDefault();goSlide(Math.max(0,lastTi)+(e.key==='ArrowRight'?1:-1));
 }
 if(tour&&N){
  if(prevB)prevB.onclick=()=>goSlide(Math.max(0,lastTi)-1);
  if(nextB)nextB.onclick=()=>goSlide(Math.max(0,lastTi)+1);
  ttabs.forEach((b,j)=>{b.onclick=()=>goSlide(j)});
  tview.addEventListener('scroll',onTScroll,{passive:true});
  tour.addEventListener('keydown',onTKey);
 }

 /* reveals: cada [data-rv] ganha .in quando entra no ecrã */
 const rv=$$('[data-rv]',root);let io=null;
 if(still||!('IntersectionObserver'in window))rv.forEach(e=>e.classList.add('in'));
 else{
  io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.16,rootMargin:'0px 0px -6% 0px'});
  rv.forEach(e=>io.observe(e));
 }

 /* WebGL (opcional) */
 const cv=document.createElement('canvas');cv.id='glsky';cv.setAttribute('aria-hidden','true');
 try{GL=lnxGL(cv,()=>kick());document.body.appendChild(cv)}catch(e){console.warn('[sky]',e.message);GL=null}
 if(GL){                                                 // texturas da Terra fora do caminho crítico do primeiro paint
  if(p0>.3)GL.ensureEarth();
  else if('requestIdleCallback'in window)requestIdleCallback(()=>{if(!dead)GL.ensureEarth()},{timeout:2200});
  else setTimeout(()=>{if(!dead)GL.ensureEarth()},1100);
 }

 function measure(){
  const sy=scrollY;vh=innerHeight;
  if(tour&&N){
   const nat=still||IS_MOBILE||innerWidth<900;
   if(nat!==nativeT){
    const cur=Math.max(0,lastTi);
    nativeT=nat;root.classList.toggle('lx-native',nat);tx=NaN;lastTi=-1;
    if(nat){if(track)track.style.transform='';if(tview&&slides[cur])tview.scrollLeft=slides[cur].offsetLeft-slides[0].offsetLeft}
    else if(tview)tview.scrollLeft=0;
   }
  }
  maxS=Math.max(1,document.documentElement.scrollHeight-vh);
  for(const o of px){const r=o.el.getBoundingClientRect();o.top=r.top+sy-(isNaN(o.y)?0:o.y);o.h=r.height}
  for(const s of secs){const r=s.el.getBoundingClientRect();s.top=r.top+sy;s.h=r.height}
  if(tour&&N){
   tourTop=tour.getBoundingClientRect().top+sy;
   if(!nativeT){tourLen=Math.max(1,tour.offsetHeight-vh);maxX=Math.max(0,slides[N-1].offsetLeft-slides[0].offsetLeft||track.scrollWidth-tview.clientWidth)}
  }
  if(nativeT)onTScroll();
 }
 function scrollAlt(sy){
  const p=Math.min(1,Math.max(0,sy/maxS));
  if(!nativeT||!tour||N<2)return p;
  // em swipe nativo o tour não tem pista vertical: o swipe horizontal entre slides conduz a subida do céu,
  // ligado de forma contínua ao scroll vertical antes e depois da secção
  const yIn=Math.max(1,tourTop-vh*.55),yOut=Math.max(yIn+1,tourTop+tour.offsetHeight-vh*.45);
  const a0=Math.min(.5,yIn/maxS),a1=Math.min(.86,Math.max(a0+.38,yOut/maxS));
  if(sy<=yIn)return (sy/yIn)*a0;
  if(sy<yOut)return a0+(a1-a0)*Math.max(0,tProg);
  return a1+(1-a1)*Math.min(1,(sy-yOut)/Math.max(1,maxS-yOut));
 }
 let firstTick=true;
 function update(dt,t){
  const sy=scrollY,p=scrollAlt(sy),k=still?1:1-Math.exp(-dt/160);
  st.alt=p;
  if(firstTick){st.altS=p;firstTick=false}else{st.altS+=(p-st.altS)*k;if(Math.abs(p-st.altS)<1e-4)st.altS=p}
  if(!still){st.ptrS[0]+=(st.ptr[0]-st.ptrS[0])*k*.5;st.ptrS[1]+=(st.ptr[1]-st.ptrS[1])*k*.5}
  if(st.pulse[2]>=0){st.pulse[2]+=dt/1000;if(st.pulse[2]>3)st.pulse[2]=-1}
  if(GL){
   if(st.altS>.28)GL.ensureEarth();
   const et=GL.earthReady()?1:0;st.earthS+=(et-st.earthS)*(still?1:1-Math.exp(-dt/320));
  }
  if(meter){                                               // medidor de altitude
   meter.classList.toggle('up',sy>24);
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
  if(tour&&N&&!nativeT){
   const tp=Math.min(1,Math.max(0,(sy-tourTop)/tourLen)),target=-tp*maxX,kt=1-Math.exp(-dt/80);
   if(isNaN(tx))tx=target;else{tx+=(target-tx)*kt;if(Math.abs(target-tx)<.15)tx=target}
   track.style.transform='translate3d('+tx.toFixed(1)+'px,0,0)';
   const pr=Math.min(1,Math.max(0,-tx/Math.max(1,maxX)));
   syncTour(Math.round(pr*(N-1)),pr);
   const pin=sy>=tourTop-2&&sy<=tourTop+tourLen+2;
   if(pin!==tourPin){tourPin=pin;tour.classList.toggle('pin',pin)}
  }
  if(GL){
   if(GL.render(st,still?8:t)&&!cv.classList.contains('on'))requestAnimationFrame(()=>cv.classList.add('on'));
  }
 }
 function teardown(){
  dead=true;if(raf)cancelAnimationFrame(raf);
  removeEventListener('scroll',kick);removeEventListener('resize',onResize);removeEventListener('pointermove',onPtr);
  document.removeEventListener('visibilitychange',kick);
  if(io)io.disconnect();if(ro)ro.disconnect();
  if(tview)tview.removeEventListener('scroll',onTScroll);
  if(tour)tour.removeEventListener('keydown',onTKey);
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
 measure();onTScroll();
 requestAnimationFrame(()=>{measure();onTScroll();kick()});
}