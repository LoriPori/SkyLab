/* Skylab · landing.js — landing page (Barograph & Telemetry Instrument) · load order 14/28 (classic script, shared global scope) */
/* ═══════════ LANDING — instrumento meteorológico de precisão, estações em direto, camadas interativas e facto diário ═══════════ */
const CITIES=[['Tokyo','Japan',35.68,139.69],['New York','United States',40.71,-74.01],['Sydney','Australia',-33.87,151.21],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Rio de Janeiro','Brazil',-22.91,-43.17],['Cape Town','South Africa',-33.92,18.42],['Mumbai','India',19.08,72.88],
// extremos da Terra (5.º elemento = etiqueta EN/PT)
["Oymyakon","Sakha, Russia",63.46,142.79,["Coldest permanent village","A aldeia mais fria"]],
["Verkhoyansk","Sakha, Russia",67.55,133.39,["Biggest yearly swing","Maior amplitude anual"]],
["Vostok Station","Antarctica",-78.46,106.84,["Coldest ever measured","O mais frio alguma vez medido"]],
["Furnace Creek","California, United States",36.46,-116.87,["Hottest air on record","O ar mais quente registado"]],
["Dallol","Afar, Ethiopia",14.24,40.3,["Hottest on average","A mais quente em média"]],
["Mawsynram","Meghalaya, India",25.3,91.58,["Rainiest on average","A mais chuvosa em média"]],
["Arica","Chile",-18.48,-70.31,["Among the driest","Entre as mais secas"]],
["La Rinconada","Peru",-14.63,-69.45,["Highest town","A vila mais alta"]],
["Longyearbyen","Svalbard, Norway",78.22,15.65,["Northernmost town","A cidade mais a norte"]],
["Ushuaia","Argentina",-54.8,-68.3,["Southernmost city","A cidade mais a sul"]],
["Tristan da Cunha","Tristan da Cunha",-37.11,-12.28,["Most remote island","A ilha mais remota"]]];

const LX_PIN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const LX_SHUF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
const LX_ARROW='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

const LX_SOURCES=[
 ['Open-Meteo','https://open-meteo.com/',['Forecasts, sea and climate history','Previsões, mar e histórico climático']],
 ['NOAA GFS','https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast',['Wind, temperature and pressure maps','Mapas de vento, temperatura e pressão']],
 ['NASA GIBS · IMERG','https://earthdata.nasa.gov/gibs',['Global rain radar','Radar de chuva global']],
 ['RainViewer','https://www.rainviewer.com/',['Rain radar tiles','Radar de chuva']],
 ['IPMA','https://www.ipma.pt/',['Weather warnings for Portugal','Avisos meteorológicos de Portugal']],
 ['Atmospore','https://atmospore.com/',['Pollen data','Dados de pólen']]];

const LX_WORLD=[0,2,3,4,8].map(i=>CITIES[i]);                 // Tokyo · Sydney · Reykjavík · Dubai · Oymyakon

const lxSkyScoreRows=(sampleNote)=>`
 <div class="lx-sr is-best"><span class="lx-sn">${T2('Running','Corrida')}<small>07:00–09:00</small></span><b>9.0</b><span class="lx-sb"><i style="--w:90%"></i></span></div>
 <div class="lx-sr is-warm"><span class="lx-sn">${T2('Photography','Fotografia')}<small>18:10–19:00</small></span><b>7.8</b><span class="lx-sb"><i style="--w:78%"></i></span></div>
 <div class="lx-sr"><span class="lx-sn">${T2('Stargazing','Observação de estrelas')}<small>23:00–02:00</small></span><b>8.4</b><span class="lx-sb"><i style="--w:84%"></i></span></div>
 ${sampleNote?`<div class="lx-sfoot"><span>${T2('Best today','Melhor hoje')}</span><b>${T2('Running','Corrida')} · 07:00–09:00</b></div>`:''}`;

function lxPanelsHTML(){
 const ex=T2('Sample','Exemplo');
 const panels=[
  {tab:T2('Forecasts & maps','Previsões e mapas'),
   title:T2('Live, everywhere.','Em direto, em todo o lado.'),
   body:T2('Hourly and 7-day forecasts, global rain radar, wind streamlines and 0.25° pressure isobars — from your street to the whole planet.','Previsões por hora e a 7 dias, radar de chuva global, linhas de vento e isóbaras de pressão a 0,25° — da tua rua ao planeta inteiro.'),
   specs:[T2('Rain radar','Radar de chuva'),'NOAA GFS 0.25°',T2('Hourly & 7-day','Por hora e 7 dias')],
   vis:`<div class="lx-vis lx-vis-map">
    <div class="lx-vcap"><span>NOAA GFS · 0.25°</span><span>${T2('Mean sea-level pressure','Pressão ao nível do mar')}</span></div>
    <canvas id="lxIso" class="lx-iso-cv" role="img" aria-label="${T2('Sample synoptic pressure chart showing L 1004 hPa, H 1024 hPa and a warm front','Exemplo de carta sinótica de pressão com B 1004 hPa, A 1024 hPa e frente quente')}"></canvas>
    <div class="lx-vleg"><span><i class="lg-low"></i>L · ${T2('Low pressure','Baixa pressão')}</span><span><i class="lg-high"></i>H · ${T2('High pressure','Alta pressão')}</span><span><i class="lg-front"></i>${T2('Fronts','Frentes')}</span><span class="mono">${pU()}</span></div>
   </div>`},
  {tab:T2('Sky Explained','Céu Explicado'),
   title:T2('Explained, not just shown.','Explicado, não só mostrado.'),
   body:T2('Pressure, fronts, jet streams and sea breezes translated into plain language — why it’s warm, why it will rain, and what comes next.','Pressão, frentes, correntes de jato e brisas marítimas traduzidas em palavras simples — porque está calor, porque vai chover e o que aí vem.'),
   specs:[T2('Synoptic patterns','Padrões sinóticos'),T2('Plain language','Linguagem simples'),'24 h'],
   vis:`<div class="lx-vis lx-vis-exp">
    <div class="lx-vcap"><span>${ex} · ${T2('Why it feels like this','Porque se sente assim')}</span><span class="lx-live-tag">${T2('Plain language','Linguagem simples')}</span></div>
    <p class="lx-quote">${T2('Mild Atlantic air arrives ahead of a warm front, while falling pressure brings cloud in from the west by late afternoon.','Ar ameno do Atlântico chega à frente de uma frente quente, enquanto a descida da pressão traz nuvens de oeste ao fim da tarde.')}</p>
    <dl class="lx-read">
     <div><dt>${T2('Pressure','Pressão')}</dt><dd>${pN(1008)} <small>${pU()}</small></dd></div>
     <div><dt>${T2('3 h trend','Tendência 3 h')}</dt><dd class="lx-cobalt">${pdS(-2.4)}</dd></div>
     <div><dt>${T2('Front','Frente')}</dt><dd class="lx-verm">${T2('Warm · W','Quente · O')}</dd></div>
    </dl>
    <div class="lx-chips"><span class="is-front">${T2('Warm front','Frente quente')}</span><span>${T2('Atlantic air','Ar do Atlântico')}</span><span>${T2('PM cloud','Nuvens à tarde')}</span></div>
   </div>`},
  {tab:T2('Your day','O teu dia'),
   title:T2('Made for your day.','Feito para o teu dia.'),
   body:T2('Air quality and pollen, UV, sea and surf, official warnings — and a SkyScore for the best hours to run, shoot photos or stargaze.','Qualidade do ar e pólen, UV, mar e surf, avisos oficiais — e um SkyScore com as melhores horas para correr, fotografar ou observar as estrelas.'),
   specs:['SkyScore',T2('Air & pollen','Ar e pólen'),T2('UV & surf','UV e surf'),T2('Warnings','Avisos')],
   vis:`<div class="lx-vis lx-vis-score">
    <div class="lx-vcap"><span>${ex} · SkyScore</span><span>${T2('Best window','Melhor janela')}</span></div>
    ${lxSkyScoreRows(true)}
   </div>`},
  {tab:T2('Terminal & lab','Terminal e laboratório'),
   title:T2('For the curious.','Para os curiosos.'),
   body:T2('Compare Earth’s extremes, simulate atmospheric physics, or query raw telemetry in the built-in Skylab Terminal.','Compara os extremos da Terra, simula física da atmosfera ou consulta dados brutos no Terminal Skylab integrado.'),
   specs:[T2('CLI terminal','Terminal CLI'),T2('Physics lab','Laboratório de física'),T2('CSV export','Exportação CSV')],
   act:`<button type="button" class="lx-sact" data-surprise><span>${T2('Jump somewhere unexpected','Salta para um sítio inesperado')}</span>${LX_ARROW}</button>`,
   vis:`<div class="lx-vis lx-vis-term">
    <div class="lx-term-h"><span>skylab · cli</span><span>${T2('Telemetry sample','Amostra de telemetria')}</span></div>
    <div class="lx-tl"><span>$</span> compare -loc1 Lisbon -loc2 Oymyakon</div>
    <div class="lx-to">Lisbon      16.4 °C · ${pf(1018)}<br>Oymyakon   −24.8 °C · ${pf(1031)}<br><em>ΔT 41.2 °C · Δp +${pdS(13)}</em></div>
    <div class="lx-tl"><span>$</span> simulate parcel_sounding <i class="lx-caret" aria-hidden="true"></i></div>
   </div>`}
 ];
 return panels.map((s,i)=>`<article class="lx-panel" id="lxPanel${i}" role="tabpanel" aria-labelledby="lxTab${i}"${i?' hidden':''}>
  <div class="lx-scopy">
   <h3 class="lx-stitle">${s.title}</h3>
   <p class="lx-sbody">${s.body}</p>
   <p class="lx-specs">${s.specs.map(x=>`<span>${x}</span>`).join('')}</p>
   ${s.act||''}
  </div>
  ${s.vis}
 </article>`).join('');
}

const lxFacts=()=>typeof DAILY!=='undefined'&&Array.isArray(DAILY)&&DAILY.length&&Array.isArray(DAILY[0])?DAILY:null;
function lxFactIdx(){const F=lxFacts();return F?((dayN()%F.length)+F.length)%F.length:-1}
function lxFactHTML(idx){
 try{
  if(typeof dailyFact==='function'){
   const F=lxFacts(),f=idx==null||!F?dailyFact():F[((idx%F.length)+F.length)%F.length],dt=new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'});
   const title=LANG==='pt'&&f[3]?f[3][0]:f[1],text=LANG==='pt'&&f[3]?f[3][1]:f[2];
   return`<div class="dayf lx-dayf" id="dayf" data-d="${dayN()}"><div class="dtag"><span>${tr('Fact of the day')} · ${escH(tr(f[0]))}</span><em>${dt}</em></div><h3>${escH(title)}</h3><p>${escH(text)}</p></div>`;
  }
  if(typeof dailyHTML==='function')return dailyHTML()||'';
 }catch(e){console.warn('[landing] facto do dia',e.message)}
 return'';
}
let lxFactCur=null;
function lxFactNext(btn){
 const body=$('.lx-fbody'),cnt=$('#lxFi'),F=lxFacts();if(!body||!F)return;
 if(lxFactCur==null)lxFactCur=lxFactIdx();
 lxFactCur=(lxFactCur+1)%F.length;
 body.classList.remove('lx-swap');void body.offsetWidth;body.classList.add('lx-swap');
 body.innerHTML=lxFactHTML(lxFactCur);
 if(cnt)cnt.textContent=String(lxFactCur+1).padStart(2,'0');
 if(btn){btn.classList.remove('spin');void btn.offsetWidth;btn.classList.add('spin')}
}
function lxFactReset(){
 const body=$('.lx-fbody');if(!body)return false;
 lxFactCur=null;
 const idx=lxFactIdx(),cnt=$('#lxFi');
 body.innerHTML=lxFactHTML();
 if(cnt&&idx>=0)cnt.textContent=String(idx+1).padStart(2,'0');
 return true;
}

/* ---------- gráficos de precisão (Canvas devicePixelRatio: barógrafo do herói + carta sinótica) ---------- */
function lxDrawBaro(cv){
 if(!cv)return;
 const r=cv.getBoundingClientRect();
 const w=Math.max(260,Math.round(r.width||360)),h=Math.max(130,Math.round(r.height||168));
 const dpr=Math.min(2,window.devicePixelRatio||1);
 cv.width=w*dpr;cv.height=h*dpr;
 const g=cv.getContext('2d');if(!g)return;
 g.setTransform(dpr,0,0,dpr,0,0);
 g.clearRect(0,0,w,h);

 const pad={l:10,r:10,t:12,b:14},gw=w-pad.l-pad.r,gh=h-pad.t-pad.b;
 g.strokeStyle='#dce5ef';g.lineWidth=1;
 for(let i=0;i<=8;i++){const y=pad.t+gh*(i/8);g.beginPath();g.moveTo(pad.l,y);g.lineTo(pad.l+gw,y);g.stroke()}
 for(let i=0;i<=12;i++){const x=pad.l+gw*(i/12);g.beginPath();g.moveTo(x,pad.t);g.lineTo(x,pad.t+gh);g.stroke()}

 // linhas isobáricas secundárias suaves
 g.strokeStyle='rgba(21,84,154,.28)';g.lineWidth=1;
 g.beginPath();
 for(let i=0;i<=60;i++){
  const u=i/60,x=pad.l+u*gw,y=pad.t+gh*(0.38-0.18*Math.sin(u*Math.PI*1.35)-0.12*u);
  i?g.lineTo(x,y):g.moveTo(x,y);
 }
 g.stroke();

 // curva principal do barógrafo (descida até 1008 hPa)
 g.strokeStyle='#15549a';g.lineWidth=2.2;g.lineCap='round';g.lineJoin='round';
 g.beginPath();
 for(let i=0;i<=72;i++){
  const u=i/72,x=pad.l+u*gw;
  const v=0.22+0.44*Math.pow(Math.sin(Math.PI*Math.min(1,u*1.12)),1.5)-0.14*Math.max(0,u-0.65);
  const y=pad.t+gh*Math.min(.88,Math.max(.12,v));
  i?g.lineTo(x,y):g.moveTo(x,y);
 }
 g.stroke();

 // frente quente vermelhão com semicírculos meteorológicos
 const fx=u=>pad.l+gw*(0.42+u*0.56),fy=u=>pad.t+gh*(0.88-0.58*Math.sin(u*Math.PI*0.64)-0.12*u);
 g.strokeStyle='#c2410c';g.lineWidth=2;
 g.beginPath();
 for(let i=0;i<=48;i++){const u=i/48;i?g.lineTo(fx(u),fy(u)):g.moveTo(fx(u),fy(u))}
 g.stroke();
 g.fillStyle='#c2410c';
 for(const u of [.12,.30,.48,.66,.84]){
  const du=.02,x0=fx(u),y0=fy(u),dx=fx(u+du)-x0,dy=fy(u+du)-y0,ang=Math.atan2(dy,dx);
  g.beginPath();g.arc(x0,y0,4.5,ang+Math.PI,ang,false);g.closePath();g.fill();
 }
}

function lxDrawIso(cv){
 if(!cv)return;
 const r=cv.getBoundingClientRect();
 const w=Math.max(300,Math.round(r.width||480)),h=Math.max(180,Math.round(r.height||240));
 const dpr=Math.min(2,window.devicePixelRatio||1);
 cv.width=w*dpr;cv.height=h*dpr;
 const g=cv.getContext('2d');if(!g)return;
 g.setTransform(dpr,0,0,dpr,0,0);
 g.clearRect(0,0,w,h);

 // grelha cartográfica leve
 g.strokeStyle='#e4ecf4';g.lineWidth=1;
 for(let i=1;i<6;i++){const y=h*(i/6);g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
 for(let i=1;i<8;i++){const x=w*(i/8);g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}

 // isóbaras à volta de L (esquerda) e H (direita)
 const lx=w*0.33,ly=h*0.48,hx=w*0.76,hy=h*0.44;
 g.strokeStyle='rgba(21,84,154,.45)';g.lineWidth=1.2;
 [0.16,0.26,0.36,0.47].forEach((sc)=>{
  g.beginPath();g.ellipse(lx,ly,w*sc*0.72,h*sc*0.86,-0.25,0,Math.PI*2);g.stroke();
 });
 [0.14,0.23,0.33].forEach((sc)=>{
  g.beginPath();g.ellipse(hx,hy,w*sc*0.64,h*sc*0.72,0.18,0,Math.PI*2);g.stroke();
 });

 // frente quente a tracejado em vermelhão
 g.save();
 g.strokeStyle='#c2410c';g.lineWidth=1.8;g.setLineDash([6,5]);
 g.beginPath();g.moveTo(w*0.12,h*0.86);g.bezierCurveTo(w*0.32,h*0.64,w*0.48,h*0.58,w*0.66,h*0.74);g.stroke();
 g.restore();

 // etiquetas L / H e valores hPa
 g.font='600 24px "Instrument Serif",Georgia,serif';g.textAlign='center';g.textBaseline='middle';
 g.fillStyle='#c2410c';g.fillText('L',lx,ly-6);
 g.fillStyle='#15549a';g.fillText('H',hx,hy-6);
 g.font='500 11px "Fira Code",monospace';g.fillStyle='#475c72';
 g.fillText(pN(1004),lx,ly+16);
 g.fillText(pN(1024),hx,hy+16);
 g.fillText(pN(1012),w*0.54,h*0.30);
}

function lxHTML(){
 lxFactCur=null;
 const fIdx=lxFactIdx(),fTot=lxFacts()?lxFacts().length:0;
 const tabs=[T2('Forecasts & maps','Previsões e mapas'),T2('Sky Explained','Céu Explicado'),T2('Your day','O teu dia'),T2('Terminal & lab','Terminal e laboratório')]
  .map((t,i)=>`<button type="button" class="lx-ttab" id="lxTab${i}" role="tab" aria-selected="${i===0?'true':'false'}" aria-controls="lxPanel${i}" data-ti="${i}">${t}</button>`).join('');
 const src=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer" title="${T2(s[2][0],s[2][1])}">${s[0]}</a></li>`).join('');
 const cta=(hero)=>`<div class="lx-cta${hero?'':' lx-ctac'}">
   <button type="button" class="lx-btn lx-btn-p"${hero?' id="lc"':''} data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button>
   <button type="button" class="lx-link"${hero?' id="ls"':''} data-surprise>${LX_SHUF}<span>${T2('Surprise me','Surpreende-me')}</span></button>
  </div>`;
 const worldPlaceholders=LX_WORLD.map((c,i)=>`<button type="button" class="lx-wi" data-wi="${i}" aria-label="${escH(tr(c[0]))} — ${T2('open forecast','abrir previsão')}"><span class="lx-wn">${escH(tr(c[0]))}</span><span class="lx-wt">—°</span></button>`).join('');
 return`<div class="lx" id="lnx">
<section class="lx-fold" aria-labelledby="lxTitle">
 <div class="lx-plate lx-hero-plate">
  <div class="lx-hmain">
   <h1 class="lx-h1" id="lxTitle">${T2('The sky, explained.','O céu, explicado.')}</h1>
   <p class="lx-lead">${T2('Live weather for anywhere on Earth — with the science behind what you’re looking at.','Meteorologia em direto para qualquer ponto da Terra — com a ciência por detrás do que estás a ver.')}</p>
   ${cta(true)}
   <div class="lx-meta">
    <button type="button" class="lx-home" id="lxHome" hidden>${LX_PIN}<span><small></small><b></b></span>${LX_ARROW}</button>
    <p class="lx-pnote">${T2('Location is only requested when you press the button.','A tua localização só é pedida quando carregas no botão.')}</p>
   </div>
  </div>
  <div class="lx-world on" id="lxWorld">
   <span class="lx-wl">${T2('Live right now','Em direto agora')}</span>
   <div class="lx-wlist" id="lxWorldList">${worldPlaceholders}</div>
  </div>
 </div>
 <div class="lx-stack">
  <section class="lx-plate lx-baro-plate" aria-label="${T2('Synoptic barograph sample','Amostra de barógrafo sinótico')}">
   <div class="lx-phead"><span>NOAA GFS · 0.25°</span><span class="lx-sample">${T2('Sample','Exemplo')}</span></div>
   <canvas id="lxBaro" class="lx-baro-cv" role="img" aria-label="${T2('Sample barograph pressure trace dropping to 1008 hPa ahead of a warm front','Amostra de curva barográfica a descer para 1008 hPa antes de uma frente quente')}"></canvas>
   <p class="lx-baro-read"><span>${pf(1008)}</span> · <span>${pdS(-2.4)} / 3h</span> · <span class="lx-verm">${T2('Warm Front','Frente Quente')}</span></p>
  </section>
  <section class="lx-plate lx-score-plate" aria-label="${T2('SkyScore outdoor windows sample','Amostra de janelas exteriores SkyScore')}">
   <div class="lx-phead"><strong class="lx-ptitle">SkyScore</strong><span class="lx-psub">${T2('outdoor windows','janelas exteriores')}</span></div>
   <div class="lx-score-list">${lxSkyScoreRows(false)}</div>
  </section>
 </div>
</section>

<section class="lx-layers" id="lxTour" aria-labelledby="lxTourTitle">
 <div class="lx-lhead">
  <h2 class="lx-h2" id="lxTourTitle">${T2('One sky. Every layer.','Um céu. Todas as camadas.')}</h2>
  <div class="lx-ttabs" role="tablist" aria-label="${T2('Skylab features','Funcionalidades do Skylab')}">${tabs}</div>
 </div>
 <div class="lx-plate lx-bench" id="lxTView">${lxPanelsHTML()}</div>
</section>

<section class="lx-fact" aria-labelledby="lxFactTitle">
 <div class="lx-plate lx-fact-plate">
  <div class="lx-fside">
   <h2 class="lx-h2 lx-h2-sm" id="lxFactTitle">${T2('Daily atmospheric science','Ciência da atmosfera, todos os dias')}</h2>
   <p class="lx-fnote">${T2('A new one every midnight.','Um novo todas as meias-noites.')}</p>
   ${fTot?`<div class="lx-fnav">${fIdx>=0?`<span class="lx-fcount"><b id="lxFi">${String(fIdx+1).padStart(2,'0')}</b> / ${String(fTot).padStart(2,'0')}</span>`:''}<button type="button" class="lx-fbtn" data-fact-next aria-label="${T2('Show another fact','Mostrar outro facto')}">${LX_SHUF}<span>${T2('Another fact','Outro facto')}</span></button></div>`:''}
  </div>
  <div class="lx-fbody">${lxFactHTML()}</div>
 </div>
</section>

<section class="lx-close" aria-labelledby="lxEndTitle">
 <div class="lx-plate lx-close-plate">
  <div class="lx-close-main">
   <h2 class="lx-h2" id="lxEndTitle">${T2('Now, look up at your own sky.','Agora, olha para o teu céu.')}</h2>
   <p class="lx-elead">${T2('Free, privacy-first, and built on open data. Choose a place to begin.','Gratuito, focado na privacidade e feito com dados abertos. Escolhe um sítio para começar.')}</p>
   ${cta(false)}
  </div>
  <div class="lx-credits">
   <p class="lx-cl">${T2('Built on open science','Feito com ciência aberta')}</p>
   <ul class="lx-src">${src}</ul>
   <p class="lx-legal"><button type="button" data-priv>${T2('Privacy','Privacidade')}</button><span aria-hidden="true">·</span><a href="mailto:skylab.support@gmail.com">${T2('Contact','Contacto')}</a></p>
  </div>
 </div>
</section>
</div>`;
}

/* ---------- ações da landing: pesquisa no topo, geolocalização, abas do instrumento, mundo em direto ---------- */
function lxFocusSearch(){
 if(!q)return;
 const go=()=>{q.focus({preventScroll:true});const box=q.closest('.search');if(box&&!still){box.classList.remove('lx-flash');void box.offsetWidth;box.classList.add('lx-flash')}};
 if(scrollY>10){window.scrollTo({top:0,behavior:still?'instant':'smooth'});setTimeout(go,still?0:320)}else go();
}
let lxLocBusy=false;
function lxLocate(btn){
 if(lxLocBusy)return;
 if(!navigator.geolocation){toast(T2('This browser can’t share your location. Search for a city instead.','Este navegador não consegue partilhar a tua localização. Pesquisa antes uma cidade.'));lxFocusSearch();return}
 if(typeof skyPulse==='function'&&btn)skyPulse(btn);
 lxLocBusy=true;
 const btns=$$('[data-locate]');
 btns.forEach(b=>{const s=$('span',b);if(s&&!b.dataset.lbl)b.dataset.lbl=s.textContent;b.classList.add('busy');b.setAttribute('aria-busy','true');if(s)s.textContent=T2('Finding you…','A localizar-te…')});
 const reset=()=>{lxLocBusy=false;$$('[data-locate]').forEach(b=>{b.classList.remove('busy');b.removeAttribute('aria-busy');const s=$('span',b);if(s&&b.dataset.lbl){s.textContent=b.dataset.lbl;delete b.dataset.lbl}})};
 try{
  navigator.geolocation.getCurrentPosition(
   p=>{reset();show(+p.coords.latitude.toFixed(3),+p.coords.longitude.toFixed(3))},
   e=>{reset();if(!$('#lnx'))return;
    toast(e.code===1?T2('Location access is blocked. Search for a city instead.','Acesso à localização bloqueado. Pesquisa antes uma cidade.'):T2('Couldn’t get your location. Try again or search a city.','Não foi possível obter a tua localização. Tenta outra vez ou pesquisa uma cidade.'));
    if(e.code===1)lxFocusSearch();
   },
   {enableHighAccuracy:false,timeout:12000,maximumAge:600000});
 }catch(e){reset();locate()}
}
let lxWorldTok=0;
async function lxWorldLoad(root){
 const list=$('#lxWorldList',root);
 if(!list)return;
 list.onclick=e=>{const b=e.target.closest('[data-wi]');if(!b)return;const c=LX_WORLD[+b.dataset.wi];if(c)show(c[2],c[3],c[0],c[1])};
 if(!navigator.onLine||(navigator.connection&&navigator.connection.saveData))return;
 const tok=++lxWorldTok;
 const u=`https://api.open-meteo.com/v1/forecast?latitude=${LX_WORLD.map(c=>c[2].toFixed(2)).join(',')}&longitude=${LX_WORLD.map(c=>c[3].toFixed(2)).join(',')}&current=temperature_2m,weather_code,is_day&timezone=auto`;
 try{
  const r=await fetch(u);if(!r.ok)throw new Error('open-meteo '+r.status);
  const j=await r.json(),arr=Array.isArray(j)?j:[j];
  if(tok!==lxWorldTok||!root.isConnected||arr.length<LX_WORLD.length||!arr[0]||!arr[0].current)return;
  list.innerHTML=LX_WORLD.map((c,i)=>{
   const cu=arr[i].current,t=T(cu.temperature_2m),nm=tr(c[0]);
   return`<button type="button" class="lx-wi" data-wi="${i}" aria-label="${escH(nm)}, ${t}° — ${T2('open forecast','abrir previsão')}"><span class="lx-wn">${escH(nm)}</span><span class="lx-wt">${emoji(cu.weather_code,cu.is_day)}${t}°</span></button>`;
  }).join('');
 }catch(e){/* silencioso: mantém lista de cidades clicáveis */}
}

function lxWireLayers(root){
 const tabs=$$('.lx-ttab',root),panels=$$('.lx-panel',root);
 if(!tabs.length||!panels.length)return;
 const pick=idx=>{
  tabs.forEach((b,j)=>{b.setAttribute('aria-selected',j===idx?'true':'false')});
  panels.forEach((p,j)=>{p.hidden=j!==idx});
  if(idx===0)lxDrawIso($('#lxIso',root));
 };
 tabs.forEach((b,j)=>{
  b.onclick=()=>pick(j);
  b.onkeydown=e=>{
   if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
   e.preventDefault();
   const next=(j+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
   tabs[next].focus();pick(next);
  };
 });
}

function landing(){
 clearInterval(tickT);lastKey='';data=null;place=null;ipmaUpdate(null);
 const hr=new Date().getHours(),night=hr<6||hr>=20,k=night?'night':'clear';
 landTheme(night,k);if(mode!==k)fxSet(k);
 document.title=tr('Skylab — Weather & Science');
 main.className='lnd lnx';
 main.innerHTML=lxHTML();
 $$('[data-locate]',main).forEach(b=>{b.onclick=()=>lxLocate(b)});
 $$('[data-surprise]',main).forEach(b=>{b.onclick=surprise});
 $$('[data-fact-next]',main).forEach(b=>{b.onclick=()=>lxFactNext(b)});
 const root=$('#lnx');
 if(root){
  lxWireLayers(root);
  lxWorldLoad(root);
  requestAnimationFrame(()=>{
   lxDrawBaro($('#lxBaro',root));
   lxDrawIso($('#lxIso',root));
  });
 }
 globeStart();
}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];
function surprise(){const p=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(p[2],p[3],p[0],p[1])}
