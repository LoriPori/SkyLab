/* Skylab · landing.js — photographic science landing, no WebGL or scroll-tied scene */
const CITIES=[['Tokyo','Japan',35.68,139.69],['New York','United States',40.71,-74.01],['Sydney','Australia',-33.87,151.21],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Lisbon','Portugal',38.72,-9.14]];
const LX_WORLD=[0,1,2,3,4,5].map(i=>CITIES[i]);
const LX_SOURCES=[
 ['Open-Meteo','https://open-meteo.com/',['Forecasts, marine data and climate history','Previsões, dados marítimos e histórico climático']],
 ['NOAA / NCEP GFS','https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast',['Global forecast model and atmospheric fields','Modelo global de previsão e campos atmosféricos']],
 ['NASA GIBS','https://earthdata.nasa.gov/gibs',['Satellite imagery and precipitation products','Imagens de satélite e produtos de precipitação']],
 ['RainViewer','https://www.rainviewer.com/',['Rain radar tiles and nowcasting','Camadas de radar de chuva e previsão imediata']],
 ['IPMA','https://www.ipma.pt/',['Official Portuguese forecasts and warnings','Previsões e avisos oficiais de Portugal']],
 ['Atmospore','https://atmospore.com/',['Pollen information','Informação sobre pólen']],
 ['Copernicus Climate Change Service','https://climate.copernicus.eu/climate-reanalysis',['ERA5 climate reanalysis','Reanálise climática ERA5']]
];
const LX_PIN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const LX_ARROW='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const LX_DOWN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const LX_SHUFFLE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4M20 7H4m4 14-4-4 4-4m-4 4h16"/></svg>';
const lxFacts=()=>typeof DAILY!=='undefined'&&Array.isArray(DAILY)&&DAILY.length&&Array.isArray(DAILY[0])?DAILY:null;
function lxFactHTML(){
 try{if(typeof dailyFact==='function'){const f=dailyFact(),pt=LANG==='pt',title=pt&&f[3]?f[3][0]:f[1],body=pt&&f[3]?f[3][1]:f[2];return`<article class="lx-fact-copy"><p class="lx-fact-tag">${escH(tr(f[0]))} · ${new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'})}</p><h3>${escH(title)}</h3><p>${escH(body)}</p></article>`}}catch(e){console.warn('[landing] daily fact',e.message)}
 return`<article class="lx-fact-copy"><p class="lx-fact-tag">${T2('Atmospheric science · Daily','Ciência atmosférica · Diário')}</p><h3>${T2('Look closer at the clouds.','Olha com atenção para as nuvens.')}</h3><p>${T2('The daily science note could not be loaded. Your forecast is still ready to explore.','Não foi possível carregar a nota científica de hoje. A tua previsão continua disponível.')}</p></article>`;
}
function lxApiSection(){
 return `<section class="lx-api lx-section" id="lxApi" aria-labelledby="lxApiTitle"><div class="lx-api-inner">
  <div class="lx-api-copy">
   <p class="lx-overline">${T2('FOR DEVELOPERS · PUBLIC API','PARA PROGRAMADORES · API PÚBLICA')}</p>
   <h2 id="lxApiTitle">${T2('The sky, as JSON.','O céu, em JSON.')}</h2>
   <p>${T2('Atmospheric calculations, SkyCAST station forecasts, GFS profiles and GEFS ensemble data, served as plain JSON. Every endpoint is one GET request with your key in the X-API-Key header — free with a SkyLab account, 60 requests a minute.','Cálculos atmosféricos, previsões das estações SkyCAST, perfis GFS e dados do conjunto GEFS, servidos em JSON simples. Cada endpoint é um pedido GET com a tua chave no cabeçalho X-API-Key — gratuito com uma conta SkyLab, 60 pedidos por minuto.')}</p>
   <ul class="lx-api-list">
    <li>${T2('Dew point, wet bulb, LCL, air density and potential temperature','Ponto de orvalho, bolbo húmido, LCL, densidade do ar e temperatura potencial')}</li>
    <li>${T2('24 h and 48 h SkyCAST temperatures for 19 Portuguese stations','Temperaturas SkyCAST a 24 h e 48 h para 19 estações portuguesas')}</li>
    <li>${T2('GFS vertical soundings and 31-member GEFS rain, temperature and 500 hPa guidance','Perfis verticais GFS e orientação do conjunto GEFS de 31 membros para chuva, temperatura e 500 hPa')}</li>
    <li>${T2('30-day verification scores and a live OpenAPI description','Pontuações de verificação de 30 dias e uma descrição OpenAPI em direto')}</li>
   </ul>
   <a class="lx-api-cta" href="api.html">${T2('Read the API docs','Ler a documentação da API')} ${LX_ARROW}</a>
  </div>
  <div class="lx-api-card" role="group" aria-label="${T2('Example API request and JSON response','Exemplo de pedido à API e resposta JSON')}">
   <div class="lx-term-top"><span><i></i><i></i><i></i></span><b>GET /public/v1/calc/dew_point</b><small>200 OK</small></div>
   <pre class="lx-api-code" translate="no"><span class="c"># request</span>
<span class="k">curl</span> -H <span class="s">"X-API-Key: sky_…"</span> \\
  $SKYLAB_API/public/v1/calc/dew_point?t=<span class="n">21</span>&amp;rh=<span class="n">65</span>

<span class="c"># response</span>
{
  <span class="k">"metric"</span>: <span class="s">"dew_point"</span>,
  <span class="k">"value"</span>: <span class="n">14.1702</span>,
  <span class="k">"unit"</span>: <span class="s">"°C"</span>,
  <span class="k">"inputs"</span>: { <span class="k">"t"</span>: <span class="n">21</span>, <span class="k">"rh"</span>: <span class="n">65</span> }
}</pre>
   <div class="lx-api-base"><span>${T2('BASE URL','URL BASE')}</span><code>https://skylab-api.lourencoalvesfonseca2011.workers.dev/public/v1</code></div>
  </div>
 </div></section>`;
}
function lxHTML(){
 const image=lxChristmas()?'imgs/landing/winter-landing-image.png':'imgs/landing/landing-image.jpg';
 const heroWebp=lxChristmas()?'imgs/landing/hero-winter.webp':'imgs/landing/hero-summer.webp';
 const worlds=LX_WORLD.map((c,i)=>`<button class="lx-city" type="button" data-lx-city="${i}"><span>${escH(tr(c[0]))}</span><b data-temp="${i}">—°</b></button>`).join('');
 const sources=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer"><span>${s[0]}</span><small>${T2(s[2][0],s[2][1])}</small>${LX_ARROW}</a></li>`).join('');
 const fact=lxFactHTML();
 const christmas='';
 return`<div class="lx-landing" id="lnx">
  <section class="lx-hero" aria-labelledby="lxTitle"><picture class="lx-hero-media"><source type="image/webp" srcset="${heroWebp}"><img class="lx-hero-photo" src="${image}" alt="" width="1376" height="768" fetchpriority="high" decoding="async"></picture>
  <div class="lx-hero-brand"><span class="lx-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><ellipse cx="18" cy="18" rx="15" ry="6.5" transform="rotate(-34 18 18)" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="18" cy="18" r="2.3" fill="currentColor"/><path d="m9 8 1.2 2.4L13 11l-2.8.8L9 14l-1.1-2.2L5 11l2.9-.6z" fill="currentColor"/></svg></span><span>SkyLab</span></div>
   <button class="lx-hero-account" type="button" data-lx-account><span>${lxAccountLabel()}</span></button>
   <div class="lx-hero-content"><h1 id="lxTitle">${T2('The sky,','O céu,')}<br><em>${T2('explained.','explicado.')}</em></h1><p>${T2('Weather is the story. Science is the why.','O tempo é a história. A ciência explica porquê.')}</p><div class="lx-hero-actions"><button class="lx-primary" type="button" data-lx-scroll>${T2('Explore your sky','Explora o teu céu')} ${LX_ARROW}</button><button class="lx-ghost" type="button" data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button></div><small>${T2('Live forecasts · open science · anywhere on Earth','Previsões em direto · ciência aberta · em qualquer ponto da Terra')}</small></div>
   <button class="lx-scroll" type="button" data-lx-scroll aria-label="${T2('Scroll to discover','Desce para descobrir')}">${LX_DOWN}</button><div class="lx-hero-caption">${T2('A changing sky, observed from the ground up.','Um céu em mudança, observado a partir da Terra.')}</div>
  </section>
  <section class="lx-intro lx-section" id="lxScience"><div class="lx-atmosphere" id="about"></div><div><h2>${T2('A forecast tells you what. We show you why.','A previsão diz-te o que acontece. Nós explicamos porquê.')}</h2><p>${T2('Follow pressure as it falls, watch a front cross the map, and see Atlantic air shape the day ahead. Skylab brings real forecast fields together with clear explanations of the forces moving overhead.','Segue a descida da pressão, vê uma frente atravessar o mapa e descobre como o ar do Atlântico molda o dia. O Skylab junta campos meteorológicos reais a explicações claras sobre os fenómenos que acontecem no céu.')}</p><button class="lx-text-link" type="button" data-lx-find>${T2('Start with a place','Começa por escolher um lugar')} ${LX_ARROW}</button></div></section>
  <section class="lx-telemetry lx-section" aria-labelledby="lxTelemetryTitle"><div class="lx-section-heading"><div><p class="lx-overline">${T2('OBSERVATION · LISBON SAMPLE','OBSERVAÇÃO · EXEMPLO DE LISBOA')}</p><h2 id="lxTelemetryTitle">${T2('Telemetry','Telemetria')}</h2></div><p>${T2('A live reading from Lisbon, fetched from Open-Meteo. It is a city sample, not your device location.','Leitura em direto para Lisboa, obtida no Open-Meteo. É um exemplo de cidade, não a localização do teu dispositivo.')}</p></div><div class="lx-readout" aria-live="polite"></div><p class="lx-data-status" id="lxDataStatus" role="status">${T2('Loading current conditions for Lisbon…','A carregar as condições atuais de Lisboa…')}</p></section>
  <section class="photoday-hero" id="photoday" aria-label="${T2('Photo of the Day','Foto do Dia')}" hidden></section>
  <section class="lx-score lx-section" aria-labelledby="lxScoreTitle"><div class="lx-score-copy"><p class="lx-overline">${T2('A BETTER WAY TO PLAN OUTSIDE','UMA FORMA MELHOR DE PLANEAR LÁ FORA')}</p><h2 id="lxScoreTitle">${T2('Good skies have good timing.','O melhor céu também é uma questão de horas.')}</h2><p>${T2('SkyScore compares changing sky conditions to find useful windows for the things you love doing outside — from a calm run to a clear night for stargazing.','O SkyScore compara as condições do céu ao longo do dia e encontra boas janelas para as atividades de que gostas — de uma corrida sem chuva a uma noite limpa para observar as estrelas.')}</p><button class="lx-text-link" type="button" data-lx-find>${T2('Find your local forecast','Vê a previsão para a tua zona')} ${LX_ARROW}</button></div><div class="lx-score-art"></div></section>
  <section class="lx-layers lx-section" aria-labelledby="lxLayersTitle"><div class="lx-layer-heading"><p class="lx-overline">${T2('ONE SKY · MANY SIGNALS','UM CÉU · MUITOS SINAIS')}</p><h2 id="lxLayersTitle">${T2('Look beneath the forecast.','Vê para lá da previsão.')}</h2></div><div class="lx-layer-list"><button class="lx-layer active" type="button" data-layer="radar"><span class="lx-layer-symbol lx-radar-symbol"><i></i></span><span><b>${T2('Rain radar & nowcast','Radar de chuva e previsão imediata')}</b><small>${T2('See rain moving now, then follow a 60-minute optical-flow estimate.','Vê a chuva em movimento e acompanha uma estimativa de 60 minutos por fluxo ótico.')}</small></span><span class="lx-layer-source">NASA · RAINVIEWER</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="wind"><span class="lx-layer-symbol lx-wind-symbol" aria-hidden="true"><i></i><i></i><i></i></span><span><b>${T2('Wind & air masses','Vento e massas de ar')}</b><small>${T2('Trace the flow and see where the air arriving over you began.','Segue o fluxo e descobre de onde vem o ar que está a chegar.')}</small></span><span class="lx-layer-source">NOAA / GFS</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="pressure"><span class="lx-layer-symbol lx-pressure-symbol">1013</span><span><b>${T2('Pressure, fronts & isobars','Pressão, frentes e isóbaras')}</b><small>${T2('Read the highs and lows shaping tomorrow’s weather.','Lê as altas e baixas pressões que moldam o tempo de amanhã.')}</small></span><span class="lx-layer-source">GFS 0.25°</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="more"><span class="lx-layer-symbol lx-more-symbol">+</span><span><b>${T2('Air, pollen, UV & sea','Ar, pólen, UV e mar')}</b><small>${T2('Explore air quality, pollen, sunshine, swell and official warnings.','Explora a qualidade do ar, pólen, radiação UV, ondulação e avisos oficiais.')}</small></span><span class="lx-layer-source">OPEN DATA</span>${LX_ARROW}</button></div><div class="lx-cities"><div class="lx-cities-head"><span>${T2('A planet in the same moment','O planeta neste mesmo instante')}</span><span>OPEN-METEO · LIVE</span></div><div class="lx-city-row" id="lxWorld">${worlds}</div></div></section>
  <section class="lx-fact-section lx-section" aria-labelledby="lxFactTitle"><div class="lx-fact-date"><span id="lxFactTitle">${T2('THE DAILY SKY NOTE','NOTA DIÁRIA DO CÉU')}</span><i aria-hidden="true"></i><small>${new Date().toLocaleDateString(LOC(),{day:'2-digit',month:'short'}).toUpperCase()}</small></div><div class="lx-fact-body" id="lxFactBody" data-fact="${typeof dayN==='function'&&lxFacts()?Math.abs(dayN()%lxFacts().length):0}">${fact}</div></section>
  <section class="lx-terminal lx-section" aria-labelledby="lxTermTitle"><div class="lx-terminal-copy"><p class="lx-overline">${T2('FOR THE CURIOUS & THE COMMAND LINE','PARA CURIOSOS E FÃS DA LINHA DE COMANDOS')}</p><h2 id="lxTermTitle">${T2('The sky has a command line.','O céu também tem uma linha de comandos.')}</h2><p>${T2('Compare places, inspect atmospheric fields and experiment with a hands-on weather lab.','Compara lugares, consulta campos atmosféricos e experimenta um laboratório meteorológico interativo.')}</p><button class="lx-terminal-launch" type="button" data-lx-terminal><span>$_</span> ${T2('Open the full Terminal','Abrir o Terminal completo')} ${LX_ARROW}</button></div><div class="lx-terminal-window"></div></section>
  ${typeof lxFcSection==='function'?lxFcSection():''}
  ${lxApiSection()}
  <section class="lx-sources lx-section" aria-labelledby="lxSourcesTitle"><div class="lx-sources-head"><p class="lx-overline">${T2('OPEN DATA · OPEN SCIENCE','DADOS ABERTOS · CIÊNCIA ABERTA')}</p><h2 id="lxSourcesTitle">${T2('Good science has good sources.','Boa ciência começa em boas fontes.')}</h2><p>${T2('Our thanks to the public agencies, researchers and open-data teams that make a closer look at the atmosphere possible.','Agradecemos às entidades públicas, investigadores e equipas de dados abertos que nos permitem observar a atmosfera com mais detalhe.')}</p></div><ul class="lx-source-list">${sources}</ul><div class="lx-live-world">${LX_PIN}<button type="button" data-locate>${T2('Find the forecast where you are','Encontra a previsão para onde estás')} ${LX_ARROW}</button></div></section>
  <div class="lx-bottomline"><span>${T2('SkyLab — Weather & Science','SkyLab — Tempo e Ciência')}</span><span>${T2('Explore · Understand · Look up','Explora · Compreende · Olha para o céu')}</span></div>
  ${christmas}
 </div>`;
}

let lxLocBusy=false,lxWorldToken=0,lxTelemetryToken=0,lxRouteObserver=null,lxScrollTick=null,lxRevealObserver=null;
function lxChristmas(){const d=new Date(),choice=new URLSearchParams(location.search).get('xmas');if(choice!==null)return !/^(0|false|off|no)$/i.test(choice);return document.documentElement.classList.contains('xmas')||d.getMonth()===11||(d.getMonth()===0&&d.getDate()===1)}
function lxSeasonalAssets(){if(!lxChristmas()){document.documentElement.classList.remove('xmas');return}document.documentElement.classList.add('xmas');if(!document.querySelector('[data-lx-xmas-css]')){const link=document.createElement('link');link.rel='stylesheet';link.href='xmas.css';link.dataset.lxXmasCss='';document.head.appendChild(link)}if(!window.SkyXmas&&!document.querySelector('[data-lx-xmas-js]')){const script=document.createElement('script');script.src='xmas.js';script.dataset.lxXmasJs='';document.body.appendChild(script)}}
function lxFocusSearch(){if(!q)return;const go=()=>{q.focus({preventScroll:true});const box=q.closest('.search');if(box){box.classList.remove('lx-flash');void box.offsetWidth;box.classList.add('lx-flash')}};if(scrollY>10){window.scrollTo({top:0,behavior:'smooth'});setTimeout(go,350)}else go()}
function lxLocate(btn){if(lxLocBusy)return;if(!navigator.geolocation){toast(T2('This browser can’t share your location. Search for a city instead.','Este navegador não consegue partilhar a tua localização. Pesquisa antes uma cidade.'));lxFocusSearch();return}if(typeof skyPulse==='function'&&btn)skyPulse(btn);lxLocBusy=true;$$('[data-locate]').forEach(b=>{b.disabled=true;b.dataset.old=b.innerHTML;b.classList.add('busy');b.textContent=T2('Finding you…','A localizar-te…')});const reset=()=>{lxLocBusy=false;$$('[data-locate]').forEach(b=>{b.disabled=false;b.classList.remove('busy');if(b.dataset.old)b.innerHTML=b.dataset.old;delete b.dataset.old})};try{navigator.geolocation.getCurrentPosition(p=>{reset();show(+p.coords.latitude.toFixed(3),+p.coords.longitude.toFixed(3))},e=>{reset();toast(e.code===1?T2('Location access is blocked. Search for a city instead.','O acesso à localização está bloqueado. Pesquisa uma cidade.'):T2('Couldn’t get your location. Try again or search for a city.','Não foi possível obter a localização. Tenta novamente ou pesquisa uma cidade.'))},{enableHighAccuracy:false,timeout:12000,maximumAge:600000})}catch(e){reset();locate()}}
async function lxWorldLoad(root){const list=$('#lxWorld',root);if(!list||!navigator.onLine)return;const token=++lxWorldToken,url=`https://api.open-meteo.com/v1/forecast?latitude=${LX_WORLD.map(c=>c[2].toFixed(2)).join(',')}&longitude=${LX_WORLD.map(c=>c[3].toFixed(2)).join(',')}&current=temperature_2m&timezone=auto`;try{const r=await fetch(url);if(!r.ok)throw Error('Open-Meteo '+r.status);const j=await r.json(),arr=Array.isArray(j)?j:[j];if(token!==lxWorldToken||!root.isConnected)return;arr.forEach((v,i)=>{const el=$(`[data-temp="${i}"]`,list);if(el&&v.current)el.textContent=`${T(v.current.temperature_2m)}°`})}catch(e){const status=$('.lx-cities-head span:last-child',root);if(status)status.textContent=T2('LIVE DATA UNAVAILABLE','DADOS EM DIRETO INDISPONÍVEIS')}}
function lxDirection(d){const dirs=[T2('N','N'),T2('NE','NE'),T2('E','E'),T2('SE','SE'),T2('S','S'),T2('SW','SO'),T2('W','O'),T2('NW','NO')];return dirs[Math.round((d%360)/45)%8]}
function lxFactNext(){const F=lxFacts();if(!F)return;const el=$('#lxFactBody');if(!el)return;let idx=Number(el.dataset.fact);if(!Number.isFinite(idx))idx=typeof dayN==='function'?dayN()%F.length:0;idx=(idx+1)%F.length;const f=F[idx];el.dataset.fact=String(idx);const pt=LANG==='pt';el.innerHTML=`<article class="lx-fact-copy"><p class="lx-fact-tag">${escH(tr(f[0]))} · ${new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'})}</p><h3>${escH(pt&&f[3]?f[3][0]:f[1])}</h3><p>${escH(pt&&f[3]?f[3][1]:f[2])}</p></article>`;el.classList.remove('changing');void el.offsetWidth;el.classList.add('changing')}
function lxScrollReveal(root){document.body.classList.add('landing-shell');const footer=document.querySelector('footer');if(footer)footer.hidden=false;let navHasArrived=false;lxScrollTick=()=>{if(scrollY>120)navHasArrived=true;document.body.classList.toggle('lx-scrolled',navHasArrived)};window.removeEventListener('scroll',lxScrollTick);window.addEventListener('scroll',lxScrollTick,{passive:true});lxScrollTick();if(lxRouteObserver)lxRouteObserver.disconnect();lxRouteObserver=new MutationObserver(()=>{if(!main.classList.contains('lnd')){document.body.classList.remove('landing-shell','lx-scrolled');if(footer)footer.hidden=false;window.removeEventListener('scroll',lxScrollTick);if(lxRevealObserver)lxRevealObserver.disconnect();lxRouteObserver.disconnect();lxRouteObserver=null}});lxRouteObserver.observe(main,{attributes:true,attributeFilter:['class']});root.querySelectorAll('.lx-section').forEach(x=>x.classList.add('lx-watch'));if('IntersectionObserver'in window){if(lxRevealObserver)lxRevealObserver.disconnect();lxRevealObserver=new IntersectionObserver(items=>items.forEach(item=>{if(item.isIntersecting){item.target.classList.add('is-in');lxRevealObserver.unobserve(item.target)}}),{threshold:.12});root.querySelectorAll('.lx-watch').forEach(x=>lxRevealObserver.observe(x))}}
function landing(){clearInterval(tickT);lastKey='';data=null;place=null;ipmaUpdate(null);lxSeasonalAssets();const hr=new Date().getHours(),night=hr<6||hr>=20;if(typeof landTheme==='function')landTheme(16,night?'night':'clear');document.title=tr('Skylab — Weather & Science');main.className='lnd lx';main.innerHTML=lxHTML();const root=$('#lnx');lxScrollReveal(root);lxWorldLoad(root);lxTelemetry(root);main.removeEventListener('click',lxClick);main.addEventListener('click',lxClick);}
function lxClick(e){const b=e.target.closest('button');if(!b)return;if(b.matches('[data-locate]'))lxLocate(b);else if(b.matches('[data-lx-find]'))lxFocusSearch();else if(b.matches('[data-lx-scroll]'))$('#lxScience')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});else if(b.matches('[data-lx-city]')){const c=LX_WORLD[+b.dataset.lxCity];if(c)show(c[2],c[3],tr(c[0]),tr(c[1]))}else if(b.matches('[data-fact-next]'))lxFactNext();else if(b.matches('[data-lx-terminal]')){if(typeof termOpen==='function')termOpen();else if($('#termBtn'))$('#termBtn').click()}else if(b.matches('[data-lx-santa]')){if(window.SkyXmas&&typeof SkyXmas.open==='function')SkyXmas.open()}else if(b.matches('.lx-layer')){const list=$$('.lx-layer',main),idx=list.indexOf(b);list.forEach((x,i)=>{x.classList.toggle('active',i===idx);x.setAttribute('aria-pressed',String(i===idx))});const label=$('.lx-layer-source',b);if(label){const names=[['NASA · RAINVIEWER','NASA · RAINVIEWER'],['NOAA / GFS','NOAA / GFS'],['GFS 0.25°','GFS 0,25°'],['OPEN DATA','DADOS ABERTOS']];label.textContent=LANG==='pt'?names[idx][1]:names[idx][0]}}}
function surprise(){const c=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(c[2],c[3],tr(c[0]),tr(c[1]))}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];

// Landing redesign pass: real instrument readouts, working terminal, and slower arrival.
let lxLandingTerminal = null;
const LX_TERMINAL_PREVIEW_KEY = 'lxTermPreviewCount';
const LX_TERMINAL_USER_COUNT_KEY = 'lxTermUserCount';
const LX_TERMINAL_HANDOFF_KEY = 'lxTermHandoffDone';
const LX_TERMINAL_PREVIEW_MAX = 5;
function lxTerminalStoredCount(key){
  const value=Number(lsGet(key));
  return Number.isFinite(value)?Math.max(0,Math.floor(value)):0;
}
function lxTerminalPreviewCount(){return lxTerminalStoredCount(LX_TERMINAL_PREVIEW_KEY)}
function lxTerminalAuthenticated(){return typeof isUserAuth==='function'&&isUserAuth()}
function lxTerminalUserKey(){
  const user=typeof currentUser!=='undefined'&&currentUser?String(currentUser.id||currentUser.username||'user'):'guest';
  return user.toLowerCase();
}
function lxTerminalUserCountKey(){return LX_TERMINAL_USER_COUNT_KEY+':'+lxTerminalUserKey()}
function lxTerminalHandoffKey(){return LX_TERMINAL_HANDOFF_KEY+':'+lxTerminalUserKey()}
function lxUpdateTerminalAccess(root){
  const label=$('#lxTermAccess',root||document);
  if(!label)return;
  const count=lxTerminalPreviewCount(),left=Math.max(0,LX_TERMINAL_PREVIEW_MAX-count);
  label.textContent=lxTerminalAuthenticated()
    ?T2('FULL ACCESS · WINDOW OPENS AFTER COMMAND 5','ACESSO TOTAL · JANELA ABRE APÓS O COMANDO 5')
    :left>0?T2('GUEST PREVIEW · '+left+' COMMAND'+(left===1?'':'S')+' LEFT','TESTE · RESTAM '+left+' COMANDO'+(left===1?'':'S'))
    :T2('PREVIEW USED · SIGN IN FOR FULL ACCESS','TESTE ESGOTADO · INICIA SESSÃO PARA ACEDER');
}
async function lxSubmitLandingCommand(raw,terminal,root){
  const line=String(raw||'').trim();
  if(!line||!terminal||terminal.busy)return false;
  const authenticated=lxTerminalAuthenticated();
  const count=authenticated?lxTerminalStoredCount(lxTerminalUserCountKey()):lxTerminalPreviewCount();
  if(!authenticated&&count>=LX_TERMINAL_PREVIEW_MAX){
    // ecoa o comando para a saída e avisa o utilizador; o cap de 5 comandos para visitantes permanece
    terminal.block(line).dim(T2('· preview limit · sign in to continue in the full Terminal','· limite de teste · inicia sessão para continuar no Terminal completo'));
    if(typeof authOpen==='function')authOpen();
    toast(T2('Preview limit reached. Sign in to continue in the full Terminal.','Limite de teste atingido. Inicia sessão para continuar no Terminal completo.'));
    lxUpdateTerminalAccess(root);
    return false;
  }
  const next=count+1;
  lsSet(authenticated?lxTerminalUserCountKey():LX_TERMINAL_PREVIEW_KEY,next);
  lxUpdateTerminalAccess(root);
  await terminal.exec(line);
  if(authenticated&&next===LX_TERMINAL_PREVIEW_MAX&&!lsGet(lxTerminalHandoffKey())){
    if(termOpen(terminal.history.slice()))lsSet(lxTerminalHandoffKey(),true);
  }
  return true;
}
let lxWorldInterval = null;
let lxTelemetryInterval = null;
let lxPendingScrollFrame = 0;

function lxWxIcon(code) {
  let mark = '<path d="M22 48h39a17 17 0 0 0 0-34 24 24 0 0 0-46 6A15 15 0 0 0 22 48Z"/>';
  if (code === 0 || code === 1) mark += '<circle cx="49" cy="18" r="13"/><path d="M49 0v5m0 26v5M31 18h5m26 0h5m-38-12 4 4m30 16 4 4m0-24-4 4m-30 16-4 4"/>';
  else if (code >= 71 && code <= 86) mark += '<path d="m27 58-3 6m18-6-3 6m18-6-3 6"/>';
  else if (code >= 95) mark += '<path d="m43 52-7 11h8l-4 9 14-15h-9l4-5"/>';
  else if (code >= 51 || code >= 61) mark += '<path d="m28 56-3 8m19-8-3 8m19-8-3 8"/>';
  else mark += '<path d="M22 58h42m-48 9h30"/>';
  return '<svg viewBox="0 0 82 76" aria-hidden="true" focusable="false">' + mark + '</svg>';
}
function lxReadoutMarkup() {
  const row = function (key, label, valueId, unit, noteId, note) {
    return '<div class="lx-reading" data-reading="' + key + '"><dt>' + label + '</dt>' +
      '<dd class="lx-val"><span id="' + valueId + '">—</span>' + (unit ? '<small>' + unit + '</small>' : '') + '</dd>' +
      '<dd class="lx-note" id="' + noteId + '">' + note + '</dd></div>';
  };
  const wait = T2('Connecting to live data…', 'A ligar aos dados em direto…');
  return '<p class="lx-readout-lede" id="lxReadLede">' + T2('Reading the sky over Lisbon…', 'A ler o céu sobre Lisboa…') +
    '<small id="lxReadTime">' + wait + '</small></p>' +
    '<dl class="lx-readings">' +
    row('temp', T2('Air temperature', 'Temperatura do ar'), 'lxTemp', '', 'lxTempNote', wait) +
    row('pressure', T2('Sea-level pressure', 'Pressão ao nível do mar'), 'lxPressure', 'hPa', 'lxPressureNote', wait) +
    row('wind', T2('Wind', 'Vento'), 'lxWind', 'km/h', 'lxWindNote', wait) +
    row('humidity', T2('Relative humidity', 'Humidade relativa'), 'lxHumidity', '%', 'lxHumidityNote', wait) +
    row('rain', T2('Rain in the last hour', 'Chuva na última hora'), 'lxRain', 'mm', 'lxRainNote', wait) +
    '</dl>';
}
function lxWindWord(kmh) {
  const scale = [
    [1, 'Calm', 'Calmo'], [6, 'Light air', 'Aragem'], [12, 'Light breeze', 'Brisa fraca'], [20, 'Gentle breeze', 'Brisa suave'],
    [29, 'Moderate breeze', 'Brisa moderada'], [39, 'Fresh breeze', 'Brisa fresca'], [50, 'Strong breeze', 'Brisa forte']
  ];
  for (let i = 0; i < scale.length; i++) if (kmh < scale[i][0]) return T2(scale[i][1], scale[i][2]);
  return T2('Near gale or stronger', 'Vento forte ou mais');
}
function lxWeatherMarkup(code, temp, condition) {
  return '<span class="lx-city-icon" aria-hidden="true">' + lxWxIcon(code) + '</span><span class="lx-city-copy"><span>' + escH(tr(temp[0])) + '</span><small data-city-condition>' + escH(condition) + '</small></span><b data-temp="' + temp[1] + '">—°</b>';
}
function lxUpgradeLanding(root) {
  if (!root) return;
  const intro = $('.lx-intro', root);
  if (intro) {
    const oldImage = $('.lx-atmosphere', intro);
    if (oldImage) {
      const figure = document.createElement('figure');
      figure.className = 'lx-desert-feature';
      figure.innerHTML = '<img src="imgs/landing/desert.webp" alt="' + T2('The Milky Way above a quiet desert, revealing a sky that reaches beyond the forecast.', 'A Via Láctea sobre um deserto tranquilo, mostrando um céu que vai além da previsão.') + '" width="1376" height="768" loading="lazy" decoding="async"><figcaption><span>' + T2('FIELD NOTE · DARK-SKY OBSERVATION', 'NOTA DE CAMPO · OBSERVAÇÃO DO CÉU NOTURNO') + '</span><b>' + T2('The atmosphere is only the beginning.', 'A atmosfera é só o começo.') + '</b><small>' + T2('A clear night lets us look far beyond the weather.', 'Uma noite limpa deixa-nos olhar para lá do tempo.') + '</small></figcaption><i class="lx-photo-orbit" aria-hidden="true"></i>';
      oldImage.replaceWith(figure);
    }
    const introCopy = intro.querySelector(':scope > div:last-child');
    if (introCopy && !$('.lx-overline', introCopy)) {
      const label = document.createElement('p');
      label.className = 'lx-overline';
      label.textContent = T2('WEATHER IS A STORY · SCIENCE IS THE WHY', 'O TEMPO É A HISTÓRIA · A CIÊNCIA EXPLICA PORQUÊ');
      introCopy.prepend(label);
    }
  }

  const readout = $('.lx-readout', root);
  if (readout) readout.innerHTML = lxReadoutMarkup();

  const scoreArt = $('.lx-score-art', root);
  if (scoreArt) {
    scoreArt.innerHTML = '<p class="lx-score-live-label">' + T2('LISBON · NEXT 24 HOURS', 'LISBOA · PRÓXIMAS 24 HORAS') + '<span><i></i>' + T2('LIVE MODEL DATA', 'DADOS DO MODELO EM DIRETO') + '</span></p><div class="lx-score-timeline" id="lxScoreTimeline" aria-hidden="true"></div><div class="lx-score-window"><b id="lxScoreWhen0">—</b><span id="lxScoreActivity0">' + T2('Calculating outdoor windows…', 'A calcular janelas para atividades ao ar livre…') + '</span><strong><i id="lxScoreValue0">—</i><small>/ 10</small></strong></div><div class="lx-score-window"><b id="lxScoreWhen1">—</b><span id="lxScoreActivity1">' + T2('Waiting for live forecast', 'À espera da previsão em direto') + '</span><strong><i id="lxScoreValue1">—</i><small>/ 10</small></strong></div><small class="lx-score-method" id="lxScoreStatus">' + T2('Using rain, wind, cloud and thermal comfort for the next local hours.', 'A usar chuva, vento, nuvens e conforto térmico para as próximas horas locais.') + '</small>';
  }

  $$('.lx-city', root).forEach(function (button, i) {
    const city = LX_WORLD[i];
    if (!city) return;
    button.innerHTML = '<span class="lx-city-icon" aria-hidden="true">' + lxWxIcon(-1) + '</span><span class="lx-city-copy"><span>' + escH(tr(city[0])) + '</span><small data-city-condition>' + T2('Loading current conditions', 'A carregar as condições atuais') + '</small></span><b data-temp="' + i + '">—°</b>';
  });

  const factNext = $('.lx-fact-next', root);
  if (factNext) factNext.remove();
  const factLabel = $('.lx-fact-date', root);
  if (factLabel && !$('.lx-fact-today', factLabel)) {
    const daily = document.createElement('small');
    daily.className = 'lx-fact-today';
    daily.textContent = T2('One fact for today · new tomorrow', 'Um facto para hoje · novo amanhã');
    factLabel.appendChild(daily);
  }

  const oldTerm = $('.lx-terminal-window', root);
  if (oldTerm) {
    oldTerm.className = 'lx-terminal-window term-drawer lx-inline-terminal';
    oldTerm.setAttribute('aria-label', T2('Interactive Skylab command line with live weather data', 'Linha de comandos interativa do Skylab com dados meteorológicos em direto'));
    oldTerm.innerHTML = '<div class="lx-term-top"><span><i></i><i></i><i></i></span><b>SKYLAB TERMINAL</b><small>' + T2('LIVE · OPEN-METEO', 'EM DIRETO · OPEN-METEO') + '</small></div><div class="lx-term-session"><span id="lxTermAccess"></span><span id="lxTermState">' + T2('Loading Lisbon context…', 'A carregar o contexto de Lisboa…') + '</span></div><div class="term-body cli lx-term-body" id="lxTermBody"><div class="cli-out lx-term-output" id="lxTermOutput" aria-live="polite"></div><div class="cli-prompt"><label class="cli-ps1" id="lxTermPs1" for="lxTermInput"></label><div class="cli-inw"><div class="cli-hl" aria-hidden="true"><span></span></div><input id="lxTermInput" class="lx-term-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="' + T2('Type a Skylab Terminal command', 'Escreve um comando do Terminal Skylab') + '"></div></div></div><div class="lx-term-quick" role="group" aria-label="' + T2('Example commands', 'Exemplos de comandos') + '"><span>' + T2('TRY', 'EXPERIMENTA') + '</span><button type="button" data-lx-command="now">now</button><button type="button" data-lx-command="daily">daily</button><button type="button" data-lx-command="calc dew_point">calc dew_point</button><button type="button" data-lx-command="help">help</button></div><div class="lx-term-foot">' + T2('Type any command · ↑ and ↓ browse history · Tab completes commands', 'Escreve um comando · ↑ e ↓ percorrem o histórico · Tab completa comandos') + '</div>';
  }

  const santa = $('.lx-santa', root);
  if (santa) santa.remove();
  const existingNote = $('.lx-seasonal-note', root);
  if (existingNote) existingNote.remove();
  if (lxChristmas()) {
    const note = document.createElement('p');
    note.className = 'lx-seasonal-note';
    note.innerHTML = '<button class="lx-hat-trigger" type="button" data-lx-santa aria-label="' + T2('Open the Santa seasonal message', 'Abrir a mensagem sazonal do Pai Natal') + '"><svg viewBox="0 0 180 130" aria-hidden="true"><path d="M27 91Q45 32 121 23q-4 25 21 41l12 28Q93 100 27 91Z" fill="#bd3739"/><path d="M26 88q53 9 129 1l8 18q-69 17-137 0Z" fill="#f7f2e7"/><path d="M121 23q10 3 19 14l-12 9q-8-10-7-23Z" fill="#f7f2e7"/><circle cx="122" cy="23" r="12" fill="#fffaf0"/><path d="M43 83q40-27 79-32" fill="none" stroke="#ec8a79" stroke-width="3"/></svg></button><span><b>' + T2('A little wonder for the winter sky.', 'Um pouco de magia para o céu de inverno.') + '</b><small>' + T2('Wishing you a warm Christmas and clear skies ahead.', 'Desejamos-te um Natal acolhedor e céus limpos.') + '</small></span></p>';
    const sources = $('.lx-sources', root);
    if (sources) sources.after(note);
  }

  lxScrollReveal(root);
  lxWorldLoad(root);
  lxTelemetry(root);
  lxObserveTerminal(root);
  lxObservePhotoday(root);
  if (typeof lxFcMount === 'function') lxFcMount(root);
}
function lxEnsureTerminal(root) {
  if (typeof SkyTerm !== 'undefined') { lxInitTerminal(root); return Promise.resolve(); }
  if (typeof SkyLazy === 'undefined') return Promise.resolve();
  return SkyLazy.ensure('terminal').then(function () { lxInitTerminal(root); }).catch(function () {});
}
function lxObserveTerminal(root) {
  const win = $('.lx-terminal-window', root);
  if (!win) return;
  if (typeof SkyTerm !== 'undefined') { lxInitTerminal(root); return; }
  let started = false;
  const trigger = function () {
    if (started) return;
    started = true;
    lxEnsureTerminal(root);
  };
  win.addEventListener('pointerdown', trigger);
  win.addEventListener('focusin', trigger);
  /* Warm the bundle and the Lisbon context while the browser is idle, so the inline terminal is
     already populated before the section scrolls into view. Loading it only when the section
     approached meant the output appeared mid-scroll and the window grew under the reader.
     Slow / save-data connections still wait for the observer below. */
  const conn = navigator.connection;
  const slow = !!(conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')));
  if (!slow) {
    const warm = function () {
      if (!started && root.isConnected && main.classList.contains('lnd')) trigger();
    };
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2500 });
    else setTimeout(warm, 1400);
  }
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting) { io.disconnect(); trigger(); } });
    }, { rootMargin: '700px 0px' });
    io.observe(win);
  } else setTimeout(trigger, 1200);
}
function lxMountPhotoday() {
  if (window.PhotodayHero && typeof window.PhotodayHero.mount === 'function') window.PhotodayHero.mount();
}
function lxEnsurePhotoday() {
  if (window.PhotodayHero) { lxMountPhotoday(); return Promise.resolve(); }
  if (typeof SkyLazy === 'undefined') return Promise.resolve();
  return SkyLazy.ensure('photoday').then(lxMountPhotoday).catch(function () {});
}
function lxObservePhotoday(root) {
  const el = $('#photoday', root);
  if (!el) return;
  if (window.PhotodayHero) { lxMountPhotoday(); return; }
  /* The section starts with [hidden] (zero size), so observing it directly never fires an intersection.
     Watch the visible section right before it instead, with the same 400px margin. */
  let anchor = el.previousElementSibling;
  while (anchor && anchor.hidden) anchor = anchor.previousElementSibling;
  if (!anchor) anchor = el.parentNode;
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting) { io.disconnect(); lxEnsurePhotoday(); } });
    }, { rootMargin: '400px 0px' });
    io.observe(anchor);
  } else setTimeout(lxEnsurePhotoday, 1200);
}
function lxInitTerminal(root) {
  if (!root || !root.isConnected) return;
  /* SkyTerm is a top-level `const` in terminal.js (a global lexical binding, not a window property),
     so `window.SkyTerm` is always undefined. Checking it here silently skipped this whole init:
     the input had no keydown handler and its transparent text had no highlight layer. */
  if (typeof SkyTerm === 'undefined' || typeof SkyTerm.Terminal !== 'function') return;
  const outEl = $('#lxTermOutput', root), inEl = $('#lxTermInput', root);
  if (!outEl || !inEl) return;
  if (lxLandingTerminal && lxLandingTerminal.outEl === outEl) return;
  lxLandingTerminal = new SkyTerm.Terminal({ outEl: outEl, inEl: inEl, psEl: $('#lxTermPs1', root), scrollEl: $('#lxTermBody', root), historyKey: 'lxTermHistory', submitHandler: function (line, terminal) { return lxSubmitLandingCommand(line, terminal, root); } });
  lxUpdateTerminalAccess(root);
  const bodyEl = $('#lxTermBody', root);
  if (bodyEl) bodyEl.addEventListener('click', function () {
    if (lxLandingTerminal && !lxLandingTerminal.busy && !getSelection().toString()) inEl.focus();
  });
  const request = lxLandingTerminal.exec('fetch -loc 38.7223,-9.1393', { recordHistory: false });
  request.then(function () { const state = $('#lxTermState', root); if (state) state.textContent = lxLandingTerminal.ctx ? T2('LISBON · CONTEXT READY', 'LISBOA · CONTEXTO PRONTO') : T2('REQUEST FAILED · TRY FETCH -LOC LISBON', 'ERRO NA CONSULTA · TENTA FETCH -LOC LISBON'); }).catch(function () { const state = $('#lxTermState', root); if (state) state.textContent = T2('REQUEST FAILED · TRY FETCH -LOC LISBON', 'ERRO NA CONSULTA · TENTA FETCH -LOC LISBON'); });
}
const LX_WORLD_CACHE_KEY='lxWorldCache', LX_WORLD_TTL=5*60e3;
let lxWorldPending=null;
function lxWorldPaint(root, list, vals) {
  let loaded = 0;
  vals.forEach(function (v, i) {
    const button = $('.lx-city[data-lx-city="' + i + '"]', list);
    if (!button) return;
    const temp = $('[data-temp="' + i + '"]', button), condition = $('[data-city-condition]', button), icon = $('.lx-city-icon', button);
    if (v && isFinite(v.t)) {
      if (temp) temp.textContent = T(v.t) + '°';
      const label = typeof LABEL !== 'undefined' ? (LABEL[v.c] || T2('Current conditions', 'Condições atuais')) : T2('Current conditions', 'Condições atuais');
      if (condition) condition.textContent = label;
      if (icon) { icon.dataset.code = String(v.c); icon.innerHTML = lxWxIcon(v.c); }
      loaded++;
    } else {
      if (temp) temp.textContent = '—°';
      if (condition) condition.textContent = T2('Live reading unavailable', 'Leitura em direto indisponível');
    }
  });
  return loaded;
}
async function lxWorldLoad(root, force) {
  const list = $('#lxWorld', root), state = $('.lx-cities-head span:last-child', root);
  if (!list) return;
  const cache = lsGet(LX_WORLD_CACHE_KEY);
  const hasCache = !!(cache && Array.isArray(cache.vals));
  if (hasCache) {
    const cachedLoaded = lxWorldPaint(root, list, cache.vals);
    if (state && !navigator.onLine) state.textContent = cachedLoaded ? T2('OFFLINE · CACHED READINGS', 'SEM LIGAÇÃO · LEITURAS GUARDADAS') : T2('OFFLINE · LIVE DATA PAUSED', 'SEM LIGAÇÃO · DADOS EM DIRETO PAUSADOS');
    else if (state && navigator.onLine && Date.now() - cache.t < LX_WORLD_TTL) state.textContent = cachedLoaded === LX_WORLD.length ? T2('OPEN-METEO · 6 LIVE CITIES', 'OPEN-METEO · 6 CIDADES EM DIRETO') : T2('OPEN-METEO · ' + cachedLoaded + ' OF 6 CITIES LIVE', 'OPEN-METEO · ' + cachedLoaded + ' DE 6 CIDADES EM DIRETO');
  }
  if (!navigator.onLine) { if (state && !hasCache) state.textContent = T2('OFFLINE · LIVE DATA PAUSED', 'SEM LIGAÇÃO · DADOS EM DIRETO PAUSADOS'); return; }
  if (!force && hasCache && Date.now() - cache.t < LX_WORLD_TTL) return;
  if (lxWorldPending) return lxWorldPending;
  const token = ++lxWorldToken;
  if (state) state.textContent = T2('CONNECTING TO SIX STATIONS…', 'A LIGAR A SEIS ESTAÇÕES…');
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + LX_WORLD.map(function (c) { return c[2].toFixed(2); }).join(',') + '&longitude=' + LX_WORLD.map(function (c) { return c[3].toFixed(2); }).join(',') + '&current=temperature_2m,weather_code&timezone=auto';
  lxWorldPending = (async function () {
    try {
      const controller = new AbortController(), timer = setTimeout(function () { controller.abort(); }, 12000);
      let response;
      try { response = await fetch(url, { signal: controller.signal }); } finally { clearTimeout(timer); }
      if (!response.ok) throw new Error('Open-Meteo ' + response.status);
      const json = await response.json(), arr = Array.isArray(json) ? json : [json];
      if (token !== lxWorldToken || !root.isConnected) return;
      const vals = arr.map(function (item) { return item && item.current ? { t: item.current.temperature_2m, c: item.current.weather_code } : null; });
      lsSet(LX_WORLD_CACHE_KEY, { t: Date.now(), vals: vals });
      const loaded = lxWorldPaint(root, list, vals);
      if (state) state.textContent = loaded === LX_WORLD.length ? T2('OPEN-METEO · 6 LIVE CITIES', 'OPEN-METEO · 6 CIDADES EM DIRETO') : T2('OPEN-METEO · ' + loaded + ' OF 6 CITIES LIVE', 'OPEN-METEO · ' + loaded + ' DE 6 CIDADES EM DIRETO');
    } catch (e) {
      if (state) state.textContent = T2('LIVE DATA UNAVAILABLE', 'DADOS EM DIRETO INDISPONÍVEIS');
    } finally { lxWorldPending = null; }
  })();
  return lxWorldPending;
}
function lxUpdateScore(hourly, currentTime) {
  const rows = [0, 1].map(function (i) {
    return { when: $('#lxScoreWhen' + i), activity: $('#lxScoreActivity' + i), value: $('#lxScoreValue' + i) };
  });
  if (!hourly || !hourly.time || !rows[0].when) return;
  // Compare complete local timestamps: comparing only HH:MM wraps incorrectly at midnight.
  const first = currentTime ? hourly.time.findIndex(function (time) { return time >= currentTime; }) : 0;
  if (first < 0) {
    rows.forEach(function (row) {
      if (!row.when) return;
      row.when.textContent = T2('No future forecast hours available', 'Não há horas futuras na previsão');
      row.activity.textContent = T2('Try the forecast again later', 'Consulta a previsão mais tarde');
      row.value.textContent = '—';
    });
    const status = $('#lxScoreStatus');
    if (status) status.textContent = T2('No future forecast hours are available.', 'Não há horas futuras na previsão.');
    return;
  }
  const end = Math.min(hourly.time.length, first + 24);
  const clamp = function (v) { return Math.max(0, Math.min(10, v)); };
  const sets = [
    { name: T2('Outdoor run', 'Corrida ao ar livre'), score: function (t, r, w) { return clamp(10 - r * .055 - w * .045 - Math.max(0, t - 26) * .28 - Math.max(0, 5 - t) * .22); }, hours: function () { return true; } },
    { name: T2('Easy walk', 'Passeio a pé'), score: function (t, r, w) { return clamp(10 - r * .06 - w * .035 - Math.max(0, t - 30) * .2 - Math.max(0, 2 - t) * .2); }, hours: function () { return true; } },
    { name: T2('Stargazing', 'Observação das estrelas'), score: function (t, r, w, c) { return clamp(10 - c * .085 - r * .03 - w * .025); }, hours: function (h) { return h >= 20 || h < 5; } }
  ];
  const best = sets.map(function (set) {
    let pick = null;
    for (let i = first; i < end; i++) {
      const h = Number(hourly.time[i].slice(11, 13));
      if (!set.hours(h)) continue;
      const t = hourly.temperature_2m[i], r = hourly.precipitation_probability[i], w = hourly.wind_speed_10m[i], c = hourly.cloud_cover[i];
      if (![t, r, w, c].every(Number.isFinite)) continue;
      const score = set.score(t, r, w, c);
      if (!pick || score > pick.score) pick = { set: set, score: score, time: hourly.time[i] };
    }
    return pick;
  }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, 2);
  const bars = $('#lxScoreTimeline');
  if (bars) {
    bars.innerHTML = '';
    for (let i = first; i < end; i++) {
      const t = hourly.temperature_2m[i], r = hourly.precipitation_probability[i], w = hourly.wind_speed_10m[i], c = hourly.cloud_cover[i];
      const score = [t, r, w, c].every(Number.isFinite) ? clamp(10 - r * .05 - w * .035 - c * .018 - Math.max(0, t - 28) * .18) : 0;
      const bar = document.createElement('i');
      bar.style.setProperty('--score-height', (12 + score * 7) + 'px');
      bar.className = score >= 7 ? 'good' : score >= 4 ? 'fair' : 'low';
      bar.title = hourly.time[i].slice(11, 16) + ' · ' + score.toFixed(1) + '/10';
      bars.appendChild(bar);
    }
  }
  rows.forEach(function (row, i) {
    const item = best[i];
    if (!row.when) return;
    if (!item) {
      row.when.textContent = T2('No clear window found', 'Não foi encontrada uma janela favorável');
      row.activity.textContent = T2('Try the forecast again later', 'Consulta a previsão mais tarde');
      row.value.textContent = '—';
      return;
    }
    row.when.textContent = item.time.slice(11, 16) + ' · ' + T2('Lisbon time', 'hora de Lisboa');
    row.activity.textContent = item.set.name;
    row.value.textContent = item.score.toFixed(1);
  });
  const status = $('#lxScoreStatus');
  if (status) status.textContent = T2('Live Open-Meteo forecast · scored from rain, wind, cloud cover and temperature. A guide, not a safety alert.', 'Previsão Open-Meteo em direto · calculada com chuva, vento, nuvens e temperatura. É uma orientação, não um aviso de segurança.');
}
const LX_TELEMETRY_CACHE_KEY='lxTelemetryCache', LX_TELEMETRY_TTL=5*60e3;
let lxTelemetryPending=null;
function lxTelemetryPaint(root, data) {
  const status = $('#lxDataStatus', root);
  const setText = function (id, text) { const el = $('#' + id, root); if (el) el.textContent = text; };
  const c = data.current;
  if (!status || !c) return;
  const t = Number(c.temperature_2m), feels = Number(c.apparent_temperature), p = Number(c.pressure_msl);
  const w = Number(c.wind_speed_10m), h = Number(c.relative_humidity_2m), rain = Number(c.precipitation);
  const direction = Number(c.wind_direction_10m), cardinal = lxDirection(direction), when = new Date(c.time);
  const clock = when.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });
  const condition = (typeof LABEL !== 'undefined' && LABEL[c.weather_code]) ? LABEL[c.weather_code] : T2('Current conditions', 'Condições atuais');

  setText('lxTemp', T(t) + '°');
  setText('lxPressure', String(Math.round(p)));
  setText('lxWind', String(Math.round(w)));
  setText('lxHumidity', String(Math.round(h)));
  setText('lxRain', rain.toFixed(1).replace('.', LANG === 'pt' ? ',' : '.'));

  const lede = $('#lxReadLede', root);
  if (lede) {
    const head = T2('Lisbon, ' + clock + '. ' + condition + ', ' + T(t) + '°, wind from ' + cardinal + '.',
      'Lisboa, ' + clock + '. ' + condition + ', ' + T(t) + '°, vento de ' + cardinal + '.');
    lede.firstChild.nodeValue = head;
  }
  setText('lxReadTime', T2('Open-Meteo · latest reading', 'Open-Meteo · última leitura'));

  const diff = Math.round(feels - t);
  setText('lxTempNote', Math.abs(diff) >= 2
    ? T2('Feels like ' + T(feels) + '° once wind and humidity are counted. Measured 2 m above the ground.', 'Sente-se como ' + T(feels) + '° com o vento e a humidade. Medida a 2 m do solo.')
    : T2('About what it feels like. Measured 2 m above the ground.', 'Muito perto do que se sente. Medida a 2 m do solo.'));

  let trend = '';
  const idx = data.hourly && data.hourly.time ? data.hourly.time.indexOf(c.time.slice(0, 13) + ':00') : -1;
  if (idx >= 3 && Number.isFinite(data.hourly.pressure_msl[idx - 3])) {
    const d = p - data.hourly.pressure_msl[idx - 3], ad = Math.abs(d).toFixed(1).replace('.', LANG === 'pt' ? ',' : '.');
    trend = Math.abs(d) < .5 ? T2(' Steady over the last 3 h.', ' Estável nas últimas 3 h.')
      : d < 0 ? T2(' Falling ' + ad + ' hPa in 3 h.', ' A descer ' + ad + ' hPa em 3 h.') : T2(' Rising ' + ad + ' hPa in 3 h.', ' A subir ' + ad + ' hPa em 3 h.');
  }
  setText('lxPressureNote', (p < 1005 ? T2('Low pressure: air tends to rise, so clouds and rain are more likely.', 'Pressão baixa: o ar tende a subir, por isso nuvens e chuva são mais prováveis.')
    : p > 1022 ? T2('High pressure: air tends to sink, which usually keeps the sky settled.', 'Pressão alta: o ar tende a descer, o que costuma manter o céu estável.')
    : T2('A typical value near the 1013 hPa average.', 'Valor típico, perto da média de 1013 hPa.')) + trend);

  setText('lxWindNote', lxWindWord(w) + ' · ' + T2('from ', 'de ') + cardinal + ' (' + Math.round(direction) + '°).');
  setText('lxHumidityNote', h < 30 ? T2('Dry air.', 'Ar seco.') + ' ' + T2('Little water vapour compared with what it could hold.', 'Pouco vapor de água para o que o ar aguentaria.')
    : h < 60 ? T2('Comfortable air.', 'Ar confortável.') + ' ' + T2('Roughly half of the water vapour it could hold.', 'Cerca de metade do vapor que o ar aguentaria.')
    : h < 80 ? T2('Humid air.', 'Ar húmido.') + ' ' + T2('Close to two thirds of the vapour it could hold.', 'Perto de dois terços do vapor que o ar aguentaria.')
    : T2('Very humid air.', 'Ar muito húmido.') + ' ' + T2('Near saturation, where fog and drizzle form.', 'Perto da saturação, onde se formam nevoeiro e chuvisco.'));
  setText('lxRainNote', rain <= 0 ? T2('No rain at the moment.', 'Sem chuva neste momento.')
    : rain < .5 ? T2('Drizzle or a few drops.', 'Chuvisco ou uns pingos.')
    : rain < 2.5 ? T2('Light rain.', 'Chuva fraca.') : rain < 7.6 ? T2('Moderate rain.', 'Chuva moderada.') : T2('Heavy rain.', 'Chuva forte.'));

  lxUpdateScore(data.hourly, c.time);
  status.textContent = T2('LATEST READING', 'LEITURA MAIS RECENTE') + ' · ' + when.toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · Open-Meteo';
  status.classList.remove('error');
  status.classList.add('loaded');
  const termState = $('#lxTermState', root);
  if (termState && !lxLandingTerminal) termState.textContent = T2('Ready for a command', 'Pronto para um comando');
}
async function lxTelemetry(root, force) {
  const status = $('#lxDataStatus', root);
  if (!status) return;
  const cache = lsGet(LX_TELEMETRY_CACHE_KEY);
  const hasCache = !!(cache && cache.data && cache.data.current);
  if (hasCache) { try { lxTelemetryPaint(root, cache.data); } catch (e) {} }
  if (!navigator.onLine) { if (status && !hasCache) status.textContent = T2('Live readings are unavailable offline.', 'As leituras em direto não estão disponíveis sem ligação.'); return; }
  if (!force && hasCache && Date.now() - cache.t < LX_TELEMETRY_TTL) return;
  if (lxTelemetryPending) return lxTelemetryPending;
  const token = ++lxTelemetryToken;
  lxTelemetryPending = (async function () {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=38.7223&longitude=-9.1393&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,precipitation_probability,wind_speed_10m,cloud_cover,uv_index,pressure_msl&timezone=Europe%2FLisbon&forecast_days=2';
      const response = await fetch(url);
      if (!response.ok) throw new Error('Open-Meteo ' + response.status);
      const data = await response.json();
      if (token !== lxTelemetryToken || !root.isConnected || !data || !data.current) throw new Error('No current reading');
      lsSet(LX_TELEMETRY_CACHE_KEY, { t: Date.now(), data: data });
      lxTelemetryPaint(root, data);
    } catch (error) {
      if (!root.isConnected) return;
      status.textContent = T2('Live readings could not be loaded. Check your connection and try again.', 'Não foi possível carregar as leituras em direto. Verifica a ligação e tenta novamente.');
      status.classList.add('error');
      const msg = T2('Unavailable right now.', 'Indisponível neste momento.');
      ['lxTempNote', 'lxPressureNote', 'lxWindNote', 'lxHumidityNote', 'lxRainNote'].forEach(function (id) { const el = $('#' + id, root); if (el) el.textContent = msg; });
      const rt = $('#lxReadTime', root); if (rt) rt.textContent = msg;
      const scoreStatus = $('#lxScoreStatus', root);
      if (scoreStatus) scoreStatus.textContent = T2('SkyScore is waiting for a verified live forecast.', 'O SkyScore aguarda uma previsão em direto validada.');
    } finally { lxTelemetryPending = null; }
  })();
  return lxTelemetryPending;
}
function lxScrollReveal(root) {
  document.body.classList.add('landing-shell');
  const footer = document.querySelector('footer');
  if (footer) footer.hidden = false;
  window.removeEventListener('scroll', lxScrollTick);
  if (lxRouteObserver) lxRouteObserver.disconnect();
  lxRouteObserver = new MutationObserver(function () {
    if (!main.classList.contains('lnd')) {
      document.body.classList.remove('landing-shell', 'lx-scrolled');
      if (footer) footer.hidden = false;
      window.removeEventListener('scroll', lxScrollTick);
      if (lxRevealObserver) lxRevealObserver.disconnect();
      if (lxWorldInterval) clearInterval(lxWorldInterval);
      if (lxTelemetryInterval) clearInterval(lxTelemetryInterval);
      lxRouteObserver.disconnect();
      lxRouteObserver = null;
    }
  });
  lxRouteObserver.observe(main, { attributes: true, attributeFilter: ['class'] });
  const hero = $('.lx-hero', root);
  const intro = $('.lx-intro', root);
  const navThreshold = (hero ? hero.offsetHeight : innerHeight) + Math.min(180, innerHeight * .16);
  lxScrollTick = function () {
    if (lxPendingScrollFrame) return;
    lxPendingScrollFrame = requestAnimationFrame(function () {
      lxPendingScrollFrame = 0;
      if (scrollY >= navThreshold) document.body.classList.add('lx-scrolled');
      else document.body.classList.remove('lx-scrolled');
      const photo = $('.lx-desert-feature img', root);
      if (photo && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const rect = photo.getBoundingClientRect();
        const progress = Math.max(0, Math.min(1, (innerHeight - rect.top) / (innerHeight + rect.height)));
        photo.style.setProperty('--lx-photo-shift', ((progress - .5) * 20).toFixed(1) + 'px');
      }
    });
  };
  window.addEventListener('scroll', lxScrollTick, { passive: true });
  lxScrollTick();
  root.querySelectorAll('.lx-section').forEach(function (section, i) {
    section.classList.add('lx-watch');
    section.dataset.motion = ['left', 'rise', 'right', 'scale'][i % 4];
  });
  if ('IntersectionObserver' in window) {
    if (lxRevealObserver) lxRevealObserver.disconnect();
    lxRevealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          lxRevealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: .12, rootMargin: '0px 0px -10% 0px' });
    root.querySelectorAll('.lx-watch').forEach(function (section) { lxRevealObserver.observe(section); });
  } else root.querySelectorAll('.lx-watch').forEach(function (section) { section.classList.add('is-in'); });
  if (lxWorldInterval) clearInterval(lxWorldInterval);
  if (lxTelemetryInterval) clearInterval(lxTelemetryInterval);
  lxWorldInterval = setInterval(function () { if (root.isConnected && !document.hidden) lxWorldLoad(root); }, 600000);
  lxTelemetryInterval = setInterval(function () { if (root.isConnected && !document.hidden) lxTelemetry(root); }, 600000);
}
function lxOpenTerminal() {
  if (typeof termOpenLazy === 'function') { termOpenLazy(); return; }
  const go = function () {
    if (typeof termOpen === 'function') termOpen();
    else if ($('#termBtn')) $('#termBtn').click();
  };
  if (typeof termOpen === 'function' || typeof SkyLazy === 'undefined') { go(); return; }
  SkyLazy.ensure('terminal').then(go).catch(function () {
    toast(T2('Terminal could not be loaded. Try again.', 'Não foi possível carregar o terminal. Tenta outra vez.'));
  });
}
function lxOpenSanta() {
  if (window.SkyXmas && typeof SkyXmas.open === 'function') { SkyXmas.open(); return; }
  lxSeasonalAssets();   // o xmas.js carrega sob pedido: espera por ele e abre o modal
  let tries = 0;
  const wait = setInterval(function () {
    tries++;
    if (window.SkyXmas && typeof SkyXmas.open === 'function') { clearInterval(wait); SkyXmas.open(); }
    else if (tries > 40) { clearInterval(wait); toast(T2('Santa could not be loaded. Try again.', 'Não foi possível carregar o Pai Natal. Tenta outra vez.')); }
  }, 150);
}
function lxAccountLabel() {
  return (typeof currentUser !== 'undefined' && currentUser && currentUser.username) ? escH(currentUser.username) : T2('Sign in', 'Entrar');
}
function lxLandingClick(e) {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.matches('[data-locate]')) lxLocate(button);
  else if (button.matches('[data-lx-find]')) lxFocusSearch();
  else if (button.matches('[data-lx-scroll]')) $('#lxScience')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  else if (button.matches('[data-lx-city]')) {
    const city = LX_WORLD[+button.dataset.lxCity];
    if (city) show(city[2], city[3], tr(city[0]), tr(city[1]));
  } else if (button.matches('[data-lx-command]')) {
    const input = $('#lxTermInput');
    if (input && lxLandingTerminal && !lxLandingTerminal.busy) {
      input.value = button.dataset.lxCommand;
      lxLandingTerminal.submit(input.value);
      input.value = '';
      input.focus();
    }
  } else if (button.matches('[data-lx-terminal]')) {
    lxOpenTerminal();
  } else if (button.matches('[data-lx-santa]')) {
    lxOpenSanta();
  } else if (button.matches('[data-lx-account]')) {
    if (typeof authOpen === 'function') authOpen(); else if ($('#authBtn')) $('#authBtn').click();
  } else if (button.matches('.lx-layer')) {
    const layers = $$('.lx-layer', main), index = layers.indexOf(button);
    layers.forEach(function (item, i) {
      item.classList.toggle('active', i === index);
      item.setAttribute('aria-pressed', String(i === index));
    });
    const label = $('.lx-layer-source', button);
    if (label) {
      const names = [['NASA · RAINVIEWER', 'NASA · RAINVIEWER'], ['NOAA / GFS', 'NOAA / GFS'], ['GFS 0.25°', 'GFS 0,25°'], ['OPEN DATA', 'DADOS ABERTOS']];
      label.textContent = LANG === 'pt' ? names[index][1] : names[index][0];
    }
  }
}
lxClick = lxLandingClick;
document.addEventListener('visibilitychange', function () {
  if (document.hidden || !main.classList.contains('lnd')) return;
  const root = $('#lnx');
  if (!root) return;
  lxWorldLoad(root); lxTelemetry(root);
});
const lxBaseLanding = landing;
landing = function () {
  lxBaseLanding();
  const root = $('#lnx');
  lxUpgradeLanding(root);
};
lxSeasonalAssets = function () {
  if (!lxChristmas()) {
    document.documentElement.classList.remove('xmas');
    const seasonalCss = document.querySelector('[data-lx-xmas-css]');
    if (seasonalCss) seasonalCss.remove();
    return;
  }
  document.documentElement.classList.add('xmas');
  if (!document.querySelector('[data-lx-xmas-css]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = 'xmas.css'; link.dataset.lxXmasCss = '';
    document.head.appendChild(link);
  }
  if (!window.SkyXmas && !document.querySelector('[data-lx-xmas-js]')) {
    const script = document.createElement('script');
    script.src = 'xmas.js'; script.dataset.lxXmasJs = '';
    document.body.appendChild(script);
  }
};