const GLOBE_JS=["https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js","https://cdn.jsdelivr.net/npm/d3-geo@3.1.1/dist/d3-geo.min.js","https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js"];let globeP=null,landGeo=null;const addScript=t=>new Promise((o,e)=>{const r=document.createElement("script");r.src=t,r.onload=o,r.onerror=()=>e(new Error("script "+t)),document.head.appendChild(r)});function globeLoad(){return globeP||(globeP=(async()=>{for(const o of GLOBE_JS)await addScript(o);const t=await fetchJSON("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json");landGeo=topojson.feature(t,t.objects.land)})().catch(t=>{throw globeP=null,t}))}async function guessHome(){try{if(navigator.permissions&&navigator.geolocation&&(await navigator.permissions.query({name:"geolocation"})).state=="granted"){const o=await new Promise((m,f)=>navigator.geolocation.getCurrentPosition(m,f,{timeout:6e3,maximumAge:6e5})),e=+o.coords.latitude.toFixed(3),r=+o.coords.longitude.toFixed(3),d=await reverse(e,r);return{lat:e,lon:r,name:d.name,sub:d.sub}}}catch{}try{const t=Intl.DateTimeFormat().resolvedOptions().timeZone||"";if(t.includes("/")){const o=await geo(t.split("/").pop().replace(/_/g," "),1);if(o[0])return{...o[0],approx:!0}}}catch{}return null}function subsolar(t=new Date){const o=(t-Date.UTC(t.getUTCFullYear(),0,0))/864e5;return[(12-(t.getUTCHours()+t.getUTCMinutes()/60+t.getUTCSeconds()/3600))*15,-23.44*Math.cos(2*Math.PI/365*(o+10))]}const LNX_VS="attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}",LNX_FS=`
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
 float hb=s0>-.05?uH:uH+12.;                           // de noite o astro \xE9 a lua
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
 float w=fbm(vec2(p.x*1.1-uT*.04,p.y*2.2));                          // fitas de vento (cresce na sec\xE7\xE3o das camadas)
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
}`;let LNX=null;const lxRGB=(t,o)=>{t=(t||"").trim();let e;return(e=/^#([0-9a-f]{6})$/i.exec(t))?[0,2,4].map(r=>parseInt(e[1].substr(r,2),16)/255):(e=/^#([0-9a-f]{3})$/i.exec(t))?[0,1,2].map(r=>parseInt(e[1][r]+e[1][r],16)/255):(e=/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(t))?[+e[1]/255,+e[2]/255,+e[3]/255]:o};function lnxGL(t){const o={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"low-power"},e=t.getContext("webgl",o)||t.getContext("experimental-webgl",o);if(!e)throw new Error("WebGL indispon\xEDvel");let r=IS_MOBILE?32e4:9e5,d=!1,m=0,f=0,s=[[.2,.69,.92],[.66,.86,.96],[.11,.37,.55]],u=0;const i={},b=(n,l)=>{const a=e.createShader(n);if(e.shaderSource(a,l),e.compileShader(a),!e.getShaderParameter(a,e.COMPILE_STATUS))throw new Error(e.getShaderInfoLog(a)||"shader");return a};function w(){const n=e.createProgram();if(e.attachShader(n,b(e.VERTEX_SHADER,LNX_VS)),e.attachShader(n,b(e.FRAGMENT_SHADER,`#define OCT ${IS_MOBILE?3:4}
`+LNX_FS)),e.bindAttribLocation(n,0,"p"),e.linkProgram(n),!e.getProgramParameter(n,e.LINK_STATUS))throw new Error(e.getProgramInfoLog(n)||"link");e.useProgram(n),e.bindBuffer(e.ARRAY_BUFFER,e.createBuffer()),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.enableVertexAttribArray(0),e.vertexAttribPointer(0,2,e.FLOAT,!1,0,0);for(const l of["uRes","uPtr","uT","uH","uFlow","uA","uB","uAcc","uPulse"])i[l]=e.getUniformLocation(n,l);m=0}w(),t.addEventListener("webglcontextlost",n=>{n.preventDefault(),d=!0}),t.addEventListener("webglcontextrestored",()=>{try{w(),A(!0),d=!1}catch(n){console.warn("[sky]",n.message)}});function A(n){const l=innerWidth,a=innerHeight;if(!n&&l===m&&Math.abs(a-f)/Math.max(1,f)<.25)return;m=l,f=a;const S=Math.min(Math.sqrt(r/(l*a)),devicePixelRatio||1,2),y=Math.max(2,Math.round(l*S)),v=Math.max(2,Math.round(a*S));(t.width!==y||t.height!==v)&&(t.width=y,t.height=v),e.viewport(0,0,y,v)}return A(!0),{size:A,lighter(){r>14e4&&(r*=.72,A(!0))},render(n,l){if(d)return!1;if(u--<=0){const a=getComputedStyle(document.documentElement);s=[lxRGB(a.getPropertyValue("--a"),s[0]),lxRGB(a.getPropertyValue("--b"),s[1]),lxRGB(a.getPropertyValue("--acc"),s[2])],u=6}return e.uniform2f(i.uRes,t.width,t.height),e.uniform2f(i.uPtr,n.ptr[0],n.ptr[1]),e.uniform1f(i.uT,l),e.uniform1f(i.uH,n.hour),e.uniform1f(i.uFlow,n.flow),e.uniform3f(i.uA,s[0][0],s[0][1],s[0][2]),e.uniform3f(i.uB,s[1][0],s[1][1],s[1][2]),e.uniform3f(i.uAcc,s[2][0],s[2][1],s[2][2]),e.uniform3f(i.uPulse,n.pulse[0],n.pulse[1],n.pulse[2]),e.drawArrays(e.TRIANGLES,0,3),!0},dispose(){try{const n=e.getExtension("WEBGL_lose_context");n&&n.loseContext()}catch{}}}}function skyPulse(t){if(!LNX||still||!t)return;const o=t.getBoundingClientRect();LNX.pulse=[(o.left+o.width/2)/innerWidth,1-(o.top+o.height/2)/innerHeight,0]}function lnxHome(t,o){const e=$("#lxHome",t);e&&($("small",e).textContent=o.approx?T2("Near you","Perto de ti"):T2("You\u2019re here","Est\xE1s aqui"),$("b",e).textContent=o.name,e.title=o.approx?T2("Approximate, from your time zone. Use \u201CUse my location\u201D for the exact spot.","Aproximado, a partir do teu fuso hor\xE1rio. Usa \u201CUsar a minha localiza\xE7\xE3o\u201D para o ponto exato."):T2("Open the forecast for "+o.name,"Abrir a previs\xE3o de "+o.name),e.hidden=!1,e.onclick=()=>show(o.lat,o.lon,o.name,o.sub),requestAnimationFrame(()=>requestAnimationFrame(()=>e.classList.add("in"))))}const SL_PH=[[7,"Dawn","Amanhecer"],[11,"Morning","Manh\xE3"],[15,"Midday","Meio-dia"],[17.5,"Afternoon","Tarde"],[19.5,"Golden hour","Hora dourada"],[21,"Dusk","Anoitecer"],[99,"Night","Noite"]];function slEngine(t){const o=document.createElement("canvas");o.id="slsky",o.setAttribute("aria-hidden","true"),document.body.prepend(o);let e=null,r=0,d=!0,m=0,f=0,s="";try{e=lnxGL(o)}catch(c){o.remove(),t.classList.add("sl-nogl"),console.warn("[sky]",c.message)}t.classList.add("sl-js"),LNX={pulse:[0,0,9]};const u={hour:5.6,flow:0,ptr:[0,0],pulse:LNX.pulse};let i=0,b=[0,0],w=0;const A=$$(".sl-rv",t).filter(c=>!c.closest("[data-pin]")),n=$$("[data-pin]",t),l=$("[data-sec=layers]",t),a=$("#slClk",t),S=$("#slPh",t),y=new IntersectionObserver(c=>c.forEach(h=>{h.isIntersecting&&(h.target.classList.add("in"),y.unobserve(h.target))}),{rootMargin:"0px 0px -10% 0px"});$$(".sl-rise",t).forEach(c=>y.observe(c));const v=()=>{d=!0},L=c=>{b=[c.clientX/innerWidth-.5,.5-c.clientY/innerHeight],v()};addEventListener("scroll",v,{passive:!0}),addEventListener("resize",()=>{e&&e.size(),v()},{passive:!0}),!IS_MOBILE&&!still&&addEventListener("pointermove",L,{passive:!0});const E=(c,h,C)=>Math.max(h,Math.min(C,c));function M(c){if(!t.isConnected){F();return}if(r=requestAnimationFrame(M),document.hidden||still&&!d)return;const h=c/1e3,C=Math.min(.1,h-m);m=h;const g=innerHeight,I=Math.max(1,document.documentElement.scrollHeight-g),k=E(scrollY/I,0,1);i+=(k-i)*(still?1:.12);const P=5.6+20*i;if(t.style.setProperty("--hr",(P%24/24).toFixed(4)),t.style.setProperty("--hs",E(scrollY/(g*.85),0,1).toFixed(3)),A.forEach(p=>{const x=p.getBoundingClientRect();p.style.setProperty("--k",E((g*.86-x.top)/(g*.42+x.height*.5),0,1).toFixed(3))}),n.forEach(p=>{const x=p.getBoundingClientRect(),U=E((-x.top+g*.1)/Math.max(1,x.height-g*1.05),0,1),R=$(".sl-rv",p);R&&R.style.setProperty("--k",U.toFixed(3))}),l){const p=l.getBoundingClientRect();w+=(E(1-Math.abs(p.top+p.height/2-g/2)/(g*.95),0,1)-w)*.08}const H=Math.floor(P%24),_=Math.floor(P%1*60/5)*5,T=String(H).padStart(2,"0")+":"+String(_).padStart(2,"0");if(T!==s){s=T,a.textContent=T;const p=SL_PH.find(x=>P<x[0]||P>=24&&x[0]===99)||SL_PH[6];S.textContent=T2(p[1],p[2])}u.hour=P,u.flow=w,u.pulse=LNX.pulse,u.ptr[0]+=(b[0]-u.ptr[0])*.06,u.ptr[1]+=(b[1]-u.ptr[1])*.06,LNX.pulse[2]<8&&(LNX.pulse[2]+=C*.9),e&&(e.render(u,h),C>.034&&++f>40?(f=0,e.lighter()):C<=.034&&f>0&&f--),d=!1}function F(){cancelAnimationFrame(r),removeEventListener("scroll",v),removeEventListener("pointermove",L),y.disconnect(),e&&e.dispose(),o.remove()}return r=requestAnimationFrame(M),F}let lnxCleanup=null;async function globeStart(){const t=$("#lnx");if(!t)return;const o=$("#glsky");o&&o.remove(),lnxCleanup&&(lnxCleanup(),lnxCleanup=null),lnxCleanup=slEngine(t),guessHome().then(e=>{e&&t.isConnected&&(lnxHome(t,e),ipmaUpdate(e),typeof slForecast=="function"&&slForecast(t,e))}).catch(()=>{})}
