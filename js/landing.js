/* Skylab · landing.js — landing page (WebGL sky + lateral feature tour + live world) · load order 14/28 (classic script, shared global scope) */
/* ═══════════ LANDING — hero editorial, tour lateral de funcionalidades, facto do dia e subida até à linha de Kármán. O céu WebGL e o scroll vivem em globe.js ═══════════ */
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

const lxWords=(txt,start=0)=>txt.split(' ').map((w,i)=>`<span class="w"><i style="--i:${start+i}">${w}</i></span>`).join(' ');
const LX_PIN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const LX_SHUF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
const LX_SEARCH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const LX_ARROW='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const LX_SOURCES=[
 ['Open-Meteo','https://open-meteo.com/',['Forecasts, sea and climate history','Previsões, mar e histórico climático']],
 ['NOAA GFS','https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast',['Wind, temperature and pressure maps','Mapas de vento, temperatura e pressão']],
 ['NASA GIBS · IMERG','https://earthdata.nasa.gov/gibs',['Global rain radar','Radar de chuva global']],
 ['RainViewer','https://www.rainviewer.com/',['Rain radar tiles','Radar de chuva']],
 ['IPMA','https://www.ipma.pt/',['Weather warnings for Portugal','Avisos meteorológicos de Portugal']],
 ['Atmospore','https://atmospore.com/',['Pollen data','Dados de pólen']]];
const LX_WORLD=[0,2,3,4,8].map(i=>CITIES[i]);                 // Tokyo · Sydney · Reykjavík · Dubai · Oymyakon

/* ---------- visuais do tour (linhas finas e tipografia — sem cartões de vidro nem esferas) ---------- */
const LX_VIS_MAP=`<svg class="lx-iso" viewBox="0 0 540 320" fill="none" aria-hidden="true">
 <g class="iso-l">
  <path d="M40 260C10 170 70 60 180 52c110-8 190 80 168 168-22 88-140 118-228 84-32-12-62-24-80-44z"/>
  <path d="M82 244c-24-72 24-146 104-152 80-6 142 58 124 124-18 66-106 90-174 64-26-10-44-22-54-36z"/>
  <path d="M128 222c-14-44 16-88 64-92 48-4 86 36 76 78-10 42-66 56-108 40-16-6-26-14-32-26z"/>
  <path d="M366 58c62-34 140-8 152 52 12 60-48 108-112 96-64-12-96-74-64-118 8-12 14-20 24-30z"/>
  <path d="M398 86c34-18 76-4 82 28 6 32-26 58-60 50-34-8-52-40-34-64 4-6 8-10 12-14z"/>
 </g>
 <g class="iso-f">
  <path d="M22 282C90 210 210 206 316 238s160 20 206-42"/>
  <path d="M12 114C96 150 190 20 304 26s168 96 224 160"/>
  <path d="M60 306c90-44 192-34 282-6s146 4 190-30"/>
 </g>
 <g class="iso-t">
  <text x="182" y="196" class="iso-hl">L</text><text x="436" y="128" class="iso-hl">H</text>
  <text x="56" y="196">1004</text><text x="98" y="184">1008</text><text x="232" y="150">1012</text>
  <text x="472" y="78">1024</text><text x="452" y="170">1020</text>
 </g>
</svg>`;

function lxSlidesHTML(){
 const ex=T2('Example','Exemplo');
 const slides=[
  {tab:T2('Forecasts & maps','Previsões e mapas'),title:T2('Live, everywhere.','Em direto, em todo o lado.'),
   body:T2('Hourly and 7-day forecasts, global rain radar, wind streamlines and 0.25° pressure isobars — from your street to the whole planet.','Previsões por hora e a 7 dias, radar de chuva global, linhas de vento e isóbaras de pressão a 0,25° — da tua rua ao planeta inteiro.'),
   specs:[T2('Rain radar','Radar de chuva'),'NOAA GFS 0.25°',T2('Hourly & 7-day','Por hora e 7 dias')],
   vis:`<div class="lx-vis lx-vis-map"><div class="lx-vcap"><span>NOAA GFS · 0.25°</span><span>${T2('Mean sea-level pressure','Pressão ao nível do mar')}</span></div>${LX_VIS_MAP}<div class="lx-vleg"><span><i class="lg-low"></i>L · ${T2('Low pressure','Baixa pressão')}</span><span><i class="lg-high"></i>H · ${T2('High pressure','Alta pressão')}</span><span><i class="lg-front"></i>${T2('Fronts','Frentes')}</span><span class="mono">hPa</span></div></div>`},
  {tab:T2('Sky Explained','Céu Explicado'),title:T2('Explained, not just shown.','Explicado, não só mostrado.'),
   body:T2('Pressure, fronts, jet streams and sea breezes translated into plain language — why it’s warm, why it will rain, and what comes next.','Pressão, frentes, correntes de jato e brisas marítimas traduzidas em palavras simples — porque está calor, porque vai chover e o que aí vem.'),
   specs:[T2('Synoptic patterns','Padrões sinóticos'),T2('Plain language','Linguagem simples'),'24 h'],
   vis:`<div class="lx-vis lx-vis-exp"><div class="lx-vcap"><span>${ex} · ${T2('Why it feels like this','Porque se sente assim')}</span><span class="lx-live-tag">${T2('Plain language','Linguagem simples')}</span></div><p class="lx-quote">${T2('Mild Atlantic air arrives ahead of a warm front, while falling pressure brings cloud in from the west by late afternoon.','Ar ameno do Atlântico chega à frente de uma frente quente, enquanto a descida da pressão traz nuvens de oeste ao fim da tarde.')}</p><dl class="lx-read"><div><dt>${T2('Pressure','Pressão')}</dt><dd>1008 <small>hPa</small></dd></div><div><dt>${T2('3 h trend','Tendência 3 h')}</dt><dd class="lx-cyan">−2.4 <small>hPa</small></dd></div><div><dt>${T2('Front','Frente')}</dt><dd class="lx-gold">${T2('Warm · W','Quente · O')}</dd></div></dl><div class="lx-chips"><span>${T2('Warm front','Frente quente')}</span><span>${T2('Atlantic air','Ar do Atlântico')}</span><span>${T2('PM cloud','Nuvens à tarde')}</span></div></div>`},
  {tab:T2('Your day','O teu dia'),title:T2('Made for your day.','Feito para o teu dia.'),
   body:T2('Air quality and pollen, UV, sea and surf, official warnings — and a SkyScore for the best hours to run, shoot photos or stargaze.','Qualidade do ar e pólen, UV, mar e surf, avisos oficiais — e um SkyScore com as melhores horas para correr, fotografar ou observar as estrelas.'),
   specs:['SkyScore',T2('Air & pollen','Ar e pólen'),T2('UV & surf','UV e surf'),T2('Warnings','Avisos')],
   vis:`<div class="lx-vis lx-vis-score"><div class="lx-vcap"><span>${ex} · SkyScore</span><span>${T2('Best window','Melhor janela')}</span></div><div class="lx-sr is-best"><span class="lx-sn">${T2('Running','Corrida')}<small>07:00–09:00</small></span><span class="lx-sb"><i style="--w:90%"></i></span><b>9.0</b></div><div class="lx-sr"><span class="lx-sn">${T2('Photography','Fotografia')}<small>18:10–19:00</small></span><span class="lx-sb"><i style="--w:78%"></i></span><b>7.8</b></div><div class="lx-sr"><span class="lx-sn">${T2('Stargazing','Observação de estrelas')}<small>23:00–02:00</small></span><span class="lx-sb"><i style="--w:84%"></i></span><b>8.4</b></div><div class="lx-sfoot"><span>${T2('Best today','Melhor hoje')}</span><b>${T2('Running','Corrida')} · 07:00–09:00</b></div></div>`},
  {tab:T2('Terminal & lab','Terminal e laboratório'),title:T2('For the curious.','Para os curiosos.'),
   body:T2('Compare Earth’s extremes, simulate atmospheric physics, or query raw telemetry in the built-in Skylab Terminal.','Compara os extremos da Terra, simula física da atmosfera ou consulta dados brutos no Terminal Skylab integrado.'),
   specs:[T2('CLI terminal','Terminal CLI'),T2('Physics lab','Laboratório de física'),T2('CSV export','Exportação CSV')],
   act:`<button type="button" class="lx-sact" data-surprise>${T2('Jump somewhere unexpected','Salta para um sítio inesperado')}${LX_ARROW}</button>`,
   vis:`<div class="lx-vis lx-vis-term" aria-hidden="true"><div class="lx-term-h"><span>skylab · cli</span><span>telemetry</span></div><div class="lx-tl"><span>$</span> compare -loc1 Lisbon -loc2 Oymyakon</div><div class="lx-to">Lisbon      16.4 °C · 1018 hPa<br>Oymyakon   −24.8 °C · 1031 hPa<br><em>ΔT 41.2 °C · Δp +13 hPa</em></div><div class="lx-tl"><span>$</span> simulate parcel_sounding <i class="lx-caret"></i></div></div>`}
 ];
 return slides.map((s,i)=>`<article class="lx-slide" data-slide="${i}" role="group" aria-roledescription="slide" aria-label="${i+1} / ${slides.length}">
  <div class="lx-scopy">
   <span class="lx-snum">${String(i+1).padStart(2,'0')}</span>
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

function lxHTML(){
 lxFactCur=null;
 const fIdx=lxFactIdx(),fTot=lxFacts()?lxFacts().length:0;
 const tabs=[T2('Forecasts & maps','Previsões e mapas'),T2('Sky Explained','Céu Explicado'),T2('Your day','O teu dia'),T2('Terminal & lab','Terminal e laboratório')]
  .map((t,i)=>`<button type="button" class="lx-ttab" data-ti="${i}" aria-current="${i===0?'true':'false'}"><span class="lx-ti" aria-hidden="true">${String(i+1).padStart(2,'0')}</span><span>${t}</span></button>`).join('');
 const src=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer" title="${T2(s[2][0],s[2][1])}">${s[0]}</a></li>`).join('');
 const cta=(hero)=>`<div class="lx-cta${hero?'':' lx-ctac'}" data-rv style="--d:${hero?'.36s':'.22s'}">
   <button type="button" class="lx-btn lx-btn-p"${hero?' id="lc"':''} data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button>
   <button type="button" class="lx-btn lx-btn-g" data-search>${LX_SEARCH}<span>${T2('Search a city','Pesquisar uma cidade')}</span>${hero?'<kbd aria-hidden="true">/</kbd>':''}</button>
   <button type="button" class="lx-link"${hero?' id="ls"':''} data-surprise>${LX_SHUF}<span>${T2('Surprise me','Surpreende-me')}</span></button>
  </div>`;
 return`<div class="lx" id="lnx">
<section class="lx-s lx-hero" data-sec aria-labelledby="lxTitle">
 <div class="lx-hin">
  <p class="lx-eye" data-rv><b>00</b>${T2('Weather & atmospheric science','Meteorologia e ciência da atmosfera')}</p>
  <h1 class="lx-h1" id="lxTitle" data-rv>${lxWords(T2('The sky, explained.','O céu, explicado.'))}</h1>
  <p class="lx-lead" data-rv style="--d:.24s">${T2('Live weather for anywhere on Earth — with the science behind what you’re looking at.','Meteorologia em direto para qualquer ponto da Terra — com a ciência por detrás do que estás a ver.')}</p>
  ${cta(true)}
  <div class="lx-meta" data-rv style="--d:.48s">
   <button type="button" class="lx-home" id="lxHome" hidden>${LX_PIN}<span><small></small><b></b></span>${LX_ARROW}</button>
   <p class="lx-pnote">${T2('Location is only requested when you press the button.','A tua localização só é pedida quando carregas no botão.')}</p>
  </div>
 </div>
 <div class="lx-world" id="lxWorld" aria-hidden="true">
  <span class="lx-wl">${T2('Live right now','Em direto agora')}</span>
  <div class="lx-wlist" id="lxWorldList"></div>
 </div>
 <div class="lx-cue" aria-hidden="true"><span>${T2('Scroll to ascend','Desce para subir')}</span><i></i></div>
</section>
<section class="lx-tour" id="lxTour" data-sec aria-labelledby="lxTourTitle">
 <div class="lx-tpin">
  <header class="lx-thead" data-rv>
   <div class="lx-thl">
    <p class="lx-k"><b>01</b>${T2('Inside Skylab','Dentro do Skylab')}</p>
    <h2 class="lx-h2" id="lxTourTitle">${T2('One sky. Every layer.','Um céu. Todas as camadas.')}</h2>
   </div>
   <div class="lx-tnav">
    <span class="lx-tcount" aria-hidden="true"><b id="lxTi">01</b><span>/ 04</span></span>
    <button type="button" class="lx-tarrow" id="lxPrev" aria-label="${T2('Previous feature','Funcionalidade anterior')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg></button>
    <button type="button" class="lx-tarrow" id="lxNext" aria-label="${T2('Next feature','Próxima funcionalidade')}">${LX_ARROW}</button>
   </div>
  </header>
  <div class="lx-tview" id="lxTView" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${T2('Skylab features','Funcionalidades do Skylab')}">
   <div class="lx-track" id="lxTrack">${lxSlidesHTML()}</div>
  </div>
  <div class="lx-tfoot">
   <div class="lx-tbar" aria-hidden="true"><i id="lxTProg"></i></div>
   <div class="lx-ttabs" role="group" aria-label="${T2('Skylab features','Funcionalidades do Skylab')}">${tabs}</div>
  </div>
 </div>
</section>
<section class="lx-s lx-fact" data-sec aria-label="${tr('Fact of the day')}">
 <div class="lx-fgrid">
  <div class="lx-fside" data-rv>
   <p class="lx-k"><b>02</b>${T2('Science, daily','Ciência, todos os dias')}</p>
   <p class="lx-fnote">${T2('A new one every midnight.','Um novo todas as meias-noites.')}</p>
   ${fTot?`<div class="lx-fnav">${fIdx>=0?`<span class="lx-fcount" aria-hidden="true"><b id="lxFi">${String(fIdx+1).padStart(2,'0')}</b> / ${String(fTot).padStart(2,'0')}</span>`:''}<button type="button" class="lx-fbtn" data-fact-next aria-label="${T2('Show another fact','Mostrar outro facto')}">${LX_SHUF}<span>${T2('Another fact','Outro facto')}</span></button></div>`:''}
  </div>
  <div class="lx-fbody" data-rv style="--d:.12s">${lxFactHTML()}</div>
 </div>
</section>
<section class="lx-s lx-end" data-sec aria-labelledby="lxEndTitle">
 <div class="lx-kbadge" aria-hidden="true"><i></i><span><b>100 km</b> ${T2('Kármán line','Linha de Kármán')}</span><i></i></div>
 <div class="lx-ein">
  <p class="lx-k lx-kc" data-rv><b>03</b>${T2('Above the atmosphere','Acima da atmosfera')}</p>
  <h2 class="lx-h2" id="lxEndTitle" data-rv>${lxWords(T2('Now, look up at your own sky.','Agora, olha para o teu céu.'))}</h2>
  <p class="lx-elead" data-rv style="--d:.14s">${T2('Free, privacy-first, and built on open data. Choose a place to begin.','Gratuito, focado na privacidade e feito com dados abertos. Escolhe um sítio para começar.')}</p>
  ${cta(false)}
  <div class="lx-credits" data-rv style="--d:.36s">
   <p class="lx-cl">${T2('Built on open science','Feito com ciência aberta')}</p>
   <ul class="lx-src">${src}</ul>
   <p class="lx-legal"><button type="button" data-priv>${T2('Privacy','Privacidade')}</button><span aria-hidden="true">·</span><a href="mailto:skylab.support@gmail.com">${T2('Contact','Contacto')}</a></p>
  </div>
 </div>
 <p class="lx-orbit" aria-hidden="true">${T2('NASA Blue Marble · live day/night terminator','NASA Blue Marble · terminador dia/noite em direto')}</p>
</section>
<div class="lx-meter" id="lxMeter" aria-hidden="true">
 <span class="lx-mtop">100</span>
 <span class="lx-mrail"><i class="lx-mfill"></i><i class="lx-md"></i></span>
 <span class="lx-mbot">0</span>
 <span class="lx-ml"><b id="lxKm">0 km</b><small id="lxLy">${T2('Troposphere','Troposfera')}</small></span>
</div>
</div>`;
}

/* ---------- ações da landing: pesquisa no topo, geolocalização sem destruir a página, mundo em direto ---------- */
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
 const wrapEl=$('#lxWorld',root),list=$('#lxWorldList',root);
 if(!wrapEl||!list)return;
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
  wrapEl.classList.add('on');wrapEl.setAttribute('aria-hidden','false');
  list.onclick=e=>{const b=e.target.closest('[data-wi]');if(!b)return;const c=LX_WORLD[+b.dataset.wi];if(c)show(c[2],c[3],c[0],c[1])};
 }catch(e){/* silencioso: o mundo em direto é opcional */}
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
 $$('[data-search]',main).forEach(b=>{b.onclick=lxFocusSearch});
 $$('[data-fact-next]',main).forEach(b=>{b.onclick=()=>lxFactNext(b)});
 const root=$('#lnx');if(root)lxWorldLoad(root);
 globeStart();
}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];
function surprise(){const p=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(p[2],p[3],p[0],p[1])}
