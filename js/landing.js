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
function lxHumidityMarks(){return Array.from({length:11},(_,i)=>{const a=(140+i*26)*Math.PI/180,major=i%2===0,r1=major?52:56,r2=major?64:61,x1=90+Math.cos(a)*r1,y1=78+Math.sin(a)*r1,x2=90+Math.cos(a)*r2,y2=78+Math.sin(a)*r2;return`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${major?'major':'minor'}"/>`}).join('')}
function lxFactHTML(){
 try{if(typeof dailyFact==='function'){const f=dailyFact(),pt=LANG==='pt',title=pt&&f[3]?f[3][0]:f[1],body=pt&&f[3]?f[3][1]:f[2];return`<article class="lx-fact-copy"><p class="lx-fact-tag">${escH(tr(f[0]))} · ${new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'})}</p><h3>${escH(title)}</h3><p>${escH(body)}</p></article>`}}catch(e){console.warn('[landing] daily fact',e.message)}
 return`<article class="lx-fact-copy"><p class="lx-fact-tag">${T2('Atmospheric science · Daily','Ciência atmosférica · Diário')}</p><h3>${T2('Look closer at the clouds.','Olha com atenção para as nuvens.')}</h3><p>${T2('The daily science note could not be loaded. Your forecast is still ready to explore.','Não foi possível carregar a nota científica de hoje. A tua previsão continua disponível.')}</p></article>`;
}
function lxHTML(){
 const image=lxChristmas()?'imgs/landing/winter-landing-image.png':'imgs/landing/landing-image.jpg';
 const worlds=LX_WORLD.map((c,i)=>`<button class="lx-city" type="button" data-lx-city="${i}"><span>${escH(tr(c[0]))}</span><b data-temp="${i}">—°</b></button>`).join('');
 const sources=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer"><span>${s[0]}</span><small>${T2(s[2][0],s[2][1])}</small>${LX_ARROW}</a></li>`).join('');
 const fact=lxFactHTML();
 const christmas='';
 return`<div class="lx-landing" id="lnx">
  <section class="lx-hero" aria-labelledby="lxTitle"><img class="lx-hero-photo" src="${image}" alt="" fetchpriority="high" decoding="async">
  <div class="lx-hero-brand"><span class="lx-mark" aria-hidden="true"><svg viewBox="0 0 36 36"><ellipse cx="18" cy="18" rx="15" ry="6.5" transform="rotate(-34 18 18)" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="18" cy="18" r="2.3" fill="currentColor"/><path d="m9 8 1.2 2.4L13 11l-2.8.8L9 14l-1.1-2.2L5 11l2.9-.6z" fill="currentColor"/></svg></span><span>SkyLab</span></div>
   <div class="lx-hero-content"><h1 id="lxTitle">${T2('The sky,','O céu,')}<br><em>${T2('explained.','explicado.')}</em></h1><p>${T2('Weather is the story. Science is the why.','O tempo é a história. A ciência explica porquê.')}</p><div class="lx-hero-actions"><button class="lx-primary" type="button" data-lx-scroll>${T2('Explore your sky','Explora o teu céu')} ${LX_ARROW}</button><button class="lx-ghost" type="button" data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button></div><small>${T2('Live forecasts · open science · anywhere on Earth','Previsões em direto · ciência aberta · em qualquer ponto da Terra')}</small></div>
   <button class="lx-scroll" type="button" data-lx-scroll aria-label="${T2('Scroll to discover','Desce para descobrir')}">${LX_DOWN}</button><div class="lx-hero-caption">${T2('A changing sky, observed from the ground up.','Um céu em mudança, observado a partir da Terra.')}</div>
  </section>
  <section class="lx-intro lx-section" id="lxScience"><div class="lx-atmosphere"></div><div><h2>${T2('A forecast tells you what. We show you why.','A previsão diz-te o que acontece. Nós explicamos porquê.')}</h2><p>${T2('Follow pressure as it falls, watch a front cross the map, and see Atlantic air shape the day ahead. Skylab brings real forecast fields together with clear explanations of the forces moving overhead.','Segue a descida da pressão, vê uma frente atravessar o mapa e descobre como o ar do Atlântico molda o dia. O Skylab junta campos meteorológicos reais a explicações claras sobre os fenómenos que acontecem no céu.')}</p><button class="lx-text-link" type="button" data-lx-find>${T2('Start with a place','Começa por escolher um lugar')} ${LX_ARROW}</button></div></section>
  <section class="lx-telemetry lx-section" aria-labelledby="lxTelemetryTitle"><div class="lx-section-heading"><div><p class="lx-overline">${T2('OBSERVATION · LISBON SAMPLE','OBSERVAÇÃO · EXEMPLO DE LISBOA')}</p><h2 id="lxTelemetryTitle">${T2('Telemetry','Telemetria')}</h2></div><p>${T2('A live reading from Lisbon, fetched from Open-Meteo. It is a city sample, not your device location.','Leitura em direto para Lisboa, obtida no Open-Meteo. É um exemplo de cidade, não a localização do teu dispositivo.')}</p></div><div class="lx-instruments" aria-live="polite"></div><p class="lx-data-status" id="lxDataStatus" role="status">${T2('Loading current conditions for Lisbon…','A carregar as condições atuais de Lisboa…')}</p></section>
  <section class="lx-score lx-section" aria-labelledby="lxScoreTitle"><div class="lx-score-copy"><p class="lx-overline">${T2('A BETTER WAY TO PLAN OUTSIDE','UMA FORMA MELHOR DE PLANEAR LÁ FORA')}</p><h2 id="lxScoreTitle">${T2('Good skies have good timing.','O melhor céu também é uma questão de horas.')}</h2><p>${T2('SkyScore compares changing sky conditions to find useful windows for the things you love doing outside — from a calm run to a clear night for stargazing.','O SkyScore compara as condições do céu ao longo do dia e encontra boas janelas para as atividades de que gostas — de uma corrida sem chuva a uma noite limpa para observar as estrelas.')}</p><button class="lx-text-link" type="button" data-lx-find>${T2('Find your local forecast','Vê a previsão para a tua zona')} ${LX_ARROW}</button></div><div class="lx-score-art"></div></section>
  <section class="lx-layers lx-section" aria-labelledby="lxLayersTitle"><div class="lx-layer-heading"><p class="lx-overline">${T2('ONE SKY · MANY SIGNALS','UM CÉU · MUITOS SINAIS')}</p><h2 id="lxLayersTitle">${T2('Look beneath the forecast.','Vê para lá da previsão.')}</h2></div><div class="lx-layer-list"><button class="lx-layer active" type="button" data-layer="radar"><span class="lx-layer-symbol lx-radar-symbol"><i></i></span><span><b>${T2('Rain radar & nowcast','Radar de chuva e previsão imediata')}</b><small>${T2('See rain moving now, then follow a 60-minute optical-flow estimate.','Vê a chuva em movimento e acompanha uma estimativa de 60 minutos por fluxo ótico.')}</small></span><span class="lx-layer-source">NASA · RAINVIEWER</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="wind"><span class="lx-layer-symbol lx-wind-symbol" aria-hidden="true"><i></i><i></i><i></i></span><span><b>${T2('Wind & air masses','Vento e massas de ar')}</b><small>${T2('Trace the flow and see where the air arriving over you began.','Segue o fluxo e descobre de onde vem o ar que está a chegar.')}</small></span><span class="lx-layer-source">NOAA / GFS</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="pressure"><span class="lx-layer-symbol lx-pressure-symbol">1013</span><span><b>${T2('Pressure, fronts & isobars','Pressão, frentes e isóbaras')}</b><small>${T2('Read the highs and lows shaping tomorrow’s weather.','Lê as altas e baixas pressões que moldam o tempo de amanhã.')}</small></span><span class="lx-layer-source">GFS 0.25°</span>${LX_ARROW}</button><button class="lx-layer" type="button" data-layer="more"><span class="lx-layer-symbol lx-more-symbol">+</span><span><b>${T2('Air, pollen, UV & sea','Ar, pólen, UV e mar')}</b><small>${T2('Explore air quality, pollen, sunshine, swell and official warnings.','Explora a qualidade do ar, pólen, radiação UV, ondulação e avisos oficiais.')}</small></span><span class="lx-layer-source">OPEN DATA</span>${LX_ARROW}</button></div><div class="lx-cities"><div class="lx-cities-head"><span>${T2('A planet in the same moment','O planeta neste mesmo instante')}</span><span>OPEN-METEO · LIVE</span></div><div class="lx-city-row" id="lxWorld">${worlds}</div></div></section>
  <section class="lx-fact-section lx-section" aria-labelledby="lxFactTitle"><div class="lx-fact-date"><span id="lxFactTitle">${T2('THE DAILY SKY NOTE','NOTA DIÁRIA DO CÉU')}</span><i aria-hidden="true"></i><small>${new Date().toLocaleDateString(LOC(),{day:'2-digit',month:'short'}).toUpperCase()}</small></div><div class="lx-fact-body" id="lxFactBody" data-fact="${typeof dayN==='function'&&lxFacts()?Math.abs(dayN()%lxFacts().length):0}">${fact}</div></section>
  <section class="lx-terminal lx-section" aria-labelledby="lxTermTitle"><div class="lx-terminal-copy"><p class="lx-overline">${T2('FOR THE CURIOUS & THE COMMAND LINE','PARA CURIOSOS E FÃS DA LINHA DE COMANDOS')}</p><h2 id="lxTermTitle">${T2('The sky has a command line.','O céu também tem uma linha de comandos.')}</h2><p>${T2('Compare places, inspect atmospheric fields and experiment with a hands-on weather lab.','Compara lugares, consulta campos atmosféricos e experimenta um laboratório meteorológico interativo.')}</p><button class="lx-terminal-launch" type="button" data-lx-terminal><span>$_</span> ${T2('Open the full Terminal','Abrir o Terminal completo')} ${LX_ARROW}</button></div><div class="lx-terminal-window"></div></section>
  <section class="lx-sources lx-section" aria-labelledby="lxSourcesTitle"><div class="lx-sources-head"><p class="lx-overline">${T2('OPEN DATA · OPEN SCIENCE','DADOS ABERTOS · CIÊNCIA ABERTA')}</p><h2 id="lxSourcesTitle">${T2('Good science has good sources.','Boa ciência começa em boas fontes.')}</h2><p>${T2('Our thanks to the public agencies, researchers and open-data teams that make a closer look at the atmosphere possible.','Agradecemos às entidades públicas, investigadores e equipas de dados abertos que nos permitem observar a atmosfera com mais detalhe.')}</p></div><ul class="lx-source-list">${sources}</ul><div class="lx-live-world">${LX_PIN}<button type="button" data-locate>${T2('Find the forecast where you are','Encontra a previsão para onde estás')} ${LX_ARROW}</button></div></section>
  <div class="lx-bottomline"><span>SkyLab — Weather & Science</span><span>${T2('Explore · Understand · Look up','Explora · Compreende · Olha para o céu')}</span></div>
  ${christmas}
 </div>`;
}

let lxLocBusy=false,lxWorldToken=0,lxTelemetryToken=0,lxRouteObserver=null,lxScrollTick=null,lxRevealObserver=null;
function lxChristmas(){const d=new Date(),choice=new URLSearchParams(location.search).get('xmas');if(choice!==null)return !/^(0|false|off|no)$/i.test(choice);return document.documentElement.classList.contains('xmas')||d.getMonth()===11||(d.getMonth()===0&&d.getDate()===1)}
function lxSeasonalAssets(){if(!lxChristmas()){document.documentElement.classList.remove('xmas');return}document.documentElement.classList.add('xmas');if(!document.querySelector('[data-lx-xmas-css]')){const link=document.createElement('link');link.rel='stylesheet';link.href='xmas.css';link.dataset.lxXmasCss='';document.head.appendChild(link)}if(!window.SkyXmas&&!document.querySelector('[data-lx-xmas-js]')){const script=document.createElement('script');script.src='js/xmas.js';script.dataset.lxXmasJs='';document.body.appendChild(script)}}
function lxFocusSearch(){if(!q)return;const go=()=>{q.focus({preventScroll:true});const box=q.closest('.search');if(box){box.classList.remove('lx-flash');void box.offsetWidth;box.classList.add('lx-flash')}};if(scrollY>10){window.scrollTo({top:0,behavior:'smooth'});setTimeout(go,350)}else go()}
function lxLocate(btn){if(lxLocBusy)return;if(!navigator.geolocation){toast(T2('This browser can’t share your location. Search for a city instead.','Este navegador não consegue partilhar a tua localização. Pesquisa antes uma cidade.'));lxFocusSearch();return}if(typeof skyPulse==='function'&&btn)skyPulse(btn);lxLocBusy=true;$$('[data-locate]').forEach(b=>{b.disabled=true;b.dataset.old=b.innerHTML;b.classList.add('busy');b.textContent=T2('Finding you…','A localizar-te…')});const reset=()=>{lxLocBusy=false;$$('[data-locate]').forEach(b=>{b.disabled=false;b.classList.remove('busy');if(b.dataset.old)b.innerHTML=b.dataset.old;delete b.dataset.old})};try{navigator.geolocation.getCurrentPosition(p=>{reset();show(+p.coords.latitude.toFixed(3),+p.coords.longitude.toFixed(3))},e=>{reset();toast(e.code===1?T2('Location access is blocked. Search for a city instead.','O acesso à localização está bloqueado. Pesquisa uma cidade.'):T2('Couldn’t get your location. Try again or search for a city.','Não foi possível obter a localização. Tenta novamente ou pesquisa uma cidade.'))},{enableHighAccuracy:false,timeout:12000,maximumAge:600000})}catch(e){reset();locate()}}
async function lxWorldLoad(root){const list=$('#lxWorld',root);if(!list||!navigator.onLine)return;const token=++lxWorldToken,url=`https://api.open-meteo.com/v1/forecast?latitude=${LX_WORLD.map(c=>c[2].toFixed(2)).join(',')}&longitude=${LX_WORLD.map(c=>c[3].toFixed(2)).join(',')}&current=temperature_2m&timezone=auto`;try{const r=await fetch(url);if(!r.ok)throw Error('Open-Meteo '+r.status);const j=await r.json(),arr=Array.isArray(j)?j:[j];if(token!==lxWorldToken||!root.isConnected)return;arr.forEach((v,i)=>{const el=$(`[data-temp="${i}"]`,list);if(el&&v.current)el.textContent=`${T(v.current.temperature_2m)}°`})}catch(e){const status=$('.lx-cities-head span:last-child',root);if(status)status.textContent=T2('LIVE DATA UNAVAILABLE','DADOS EM DIRETO INDISPONÍVEIS')}}
async function lxTelemetry(root){const status=$('#lxDataStatus',root);if(!status||!navigator.onLine){if(status)status.textContent=T2('Live readings are unavailable offline.','As leituras em direto não estão disponíveis sem ligação.');return}const token=++lxTelemetryToken;try{const url='https://api.open-meteo.com/v1/forecast?latitude=38.7223&longitude=-9.1393&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m&timezone=Europe%2FLisbon';const r=await fetch(url);if(!r.ok)throw Error('Open-Meteo '+r.status);const j=await r.json();if(token!==lxTelemetryToken||!root.isConnected||!j.current)throw Error('No current reading');const c=j.current,t=c.temperature_2m,p=c.pressure_msl,w=c.wind_speed_10m,h=c.relative_humidity_2m,when=new Date(c.time),windCardinal=lxDirection(c.wind_direction_10m);$('#lxTemp',root).innerHTML=`${T(t)}<sup>°</sup>`;$('#lxCondition',root).textContent=typeof LABEL!=='undefined'?(LABEL[c.weather_code]||T2('Current conditions','Condições atuais')):T2('Current conditions','Condições atuais');$('#lxPressure',root).innerHTML=`${Math.round(p)}<small> hPa</small>`;$('#lxWind',root).innerHTML=`${Math.round(w)}<small> km/h</small>`;$('#lxHumidity',root).innerHTML=`${Math.round(h)}<small>%</small>`;$('#lxWindCardinal',root).textContent=windCardinal;$('#lxWindDir',root).textContent=`${windCardinal} · ${T2('from','de')} ${Math.round(c.wind_direction_10m)}°`;$('#lxTime',root).textContent=when.toLocaleTimeString(LOC(),{hour:'2-digit',minute:'2-digit'});$('#lxTempFill',root).style.height=`${Math.max(4,Math.min(96,(t+10)/50*100))}%`;const offset=207-Math.max(0,Math.min(207,(p-960)/100*207));$('#lxPressureArc',root).setAttribute('stroke-dashoffset',offset);const angle=-90+Math.max(0,Math.min(1,(p-960)/100))*180,rad=angle*Math.PI/180,nx=90+47*Math.cos(rad),ny=88+47*Math.sin(rad);$('#lxPressureNeedle',root).setAttribute('d',`M90 88 ${nx.toFixed(1)} ${ny.toFixed(1)}`);const humidityAngle=Math.max(0,Math.min(100,h))*2.6;$('#lxHumidityNeedle',root).setAttribute('transform',`rotate(${humidityAngle.toFixed(1)} 90 77)`);$('#lxHumidityArc',root).setAttribute('stroke-dasharray',`${Math.max(1,Math.min(100,h))} 100`);status.textContent=`${T2('Latest available reading','Última leitura disponível')} · ${when.toLocaleString(LOC(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} · Open-Meteo`;status.classList.add('loaded')}catch(e){if(!root.isConnected)return;status.textContent=T2('Live readings could not be loaded. Check your connection and try again.','Não foi possível carregar as leituras em direto. Verifica a ligação e tenta novamente.');status.classList.add('error')}}
function lxDirection(d){const dirs=[T2('N','N'),T2('NE','NE'),T2('E','E'),T2('SE','SE'),T2('S','S'),T2('SW','SO'),T2('W','O'),T2('NW','NO')];return dirs[Math.round((d%360)/45)%8]}
function lxFactNext(){const F=lxFacts();if(!F)return;const el=$('#lxFactBody');if(!el)return;let idx=Number(el.dataset.fact);if(!Number.isFinite(idx))idx=typeof dayN==='function'?dayN()%F.length:0;idx=(idx+1)%F.length;const f=F[idx];el.dataset.fact=String(idx);const pt=LANG==='pt';el.innerHTML=`<article class="lx-fact-copy"><p class="lx-fact-tag">${escH(tr(f[0]))} · ${new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'})}</p><h3>${escH(pt&&f[3]?f[3][0]:f[1])}</h3><p>${escH(pt&&f[3]?f[3][1]:f[2])}</p></article>`;el.classList.remove('changing');void el.offsetWidth;el.classList.add('changing')}
function lxScrollReveal(root){document.body.classList.add('landing-shell');const footer=document.querySelector('footer');if(footer)footer.hidden=false;let navHasArrived=false;lxScrollTick=()=>{if(scrollY>120)navHasArrived=true;document.body.classList.toggle('lx-scrolled',navHasArrived)};window.removeEventListener('scroll',lxScrollTick);window.addEventListener('scroll',lxScrollTick,{passive:true});lxScrollTick();if(lxRouteObserver)lxRouteObserver.disconnect();lxRouteObserver=new MutationObserver(()=>{if(!main.classList.contains('lnd')){document.body.classList.remove('landing-shell','lx-scrolled');if(footer)footer.hidden=false;window.removeEventListener('scroll',lxScrollTick);if(lxRevealObserver)lxRevealObserver.disconnect();lxRouteObserver.disconnect();lxRouteObserver=null}});lxRouteObserver.observe(main,{attributes:true,attributeFilter:['class']});root.querySelectorAll('.lx-section').forEach(x=>x.classList.add('lx-watch'));if('IntersectionObserver'in window){if(lxRevealObserver)lxRevealObserver.disconnect();lxRevealObserver=new IntersectionObserver(items=>items.forEach(item=>{if(item.isIntersecting){item.target.classList.add('is-in');lxRevealObserver.unobserve(item.target)}}),{threshold:.12});root.querySelectorAll('.lx-watch').forEach(x=>lxRevealObserver.observe(x))}}
function landing(){clearInterval(tickT);lastKey='';data=null;place=null;ipmaUpdate(null);lxSeasonalAssets();const hr=new Date().getHours(),night=hr<6||hr>=20;if(typeof landTheme==='function')landTheme(16,night?'night':'clear');document.title=tr('Skylab — Weather & Science');main.className='lnd lx';main.innerHTML=lxHTML();const root=$('#lnx');lxScrollReveal(root);lxWorldLoad(root);lxTelemetry(root);main.removeEventListener('click',lxClick);main.addEventListener('click',lxClick);}
function lxClick(e){const b=e.target.closest('button');if(!b)return;if(b.matches('[data-locate]'))lxLocate(b);else if(b.matches('[data-lx-find]'))lxFocusSearch();else if(b.matches('[data-lx-scroll]'))$('#lxScience')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});else if(b.matches('[data-lx-city]')){const c=LX_WORLD[+b.dataset.lxCity];if(c)show(c[2],c[3],c[0],c[1])}else if(b.matches('[data-fact-next]'))lxFactNext();else if(b.matches('[data-lx-terminal]')){if(typeof termOpen==='function')termOpen();else if($('#termBtn'))$('#termBtn').click()}else if(b.matches('[data-lx-santa]')){if(window.SkyXmas&&typeof SkyXmas.open==='function')SkyXmas.open()}else if(b.matches('.lx-layer')){const list=$$('.lx-layer',main),idx=list.indexOf(b);list.forEach((x,i)=>{x.classList.toggle('active',i===idx);x.setAttribute('aria-pressed',String(i===idx))});const label=$('.lx-layer-source',b);if(label){const names=[['NASA · RAINVIEWER','NASA · RAINVIEWER'],['NOAA / GFS','NOAA / GFS'],['GFS 0.25°','GFS 0,25°'],['OPEN DATA','DADOS ABERTOS']];label.textContent=LANG==='pt'?names[idx][1]:names[idx][0]}}}
function surprise(){const c=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(c[2],c[3],c[0],c[1])}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];

// Landing redesign pass: real instrument readouts, working terminal, and slower arrival.
let lxLandingTerminal = null;
let lxWorldInterval = null;
let lxTelemetryInterval = null;
let lxPendingScrollFrame = 0;

function lxGaugeMarks() {
  return Array.from({ length: 21 }, function (_, i) {
    const a = (180 - i * 9) * Math.PI / 180;
    const major = i % 4 === 0;
    const r1 = major ? 54 : 57;
    const r2 = 63;
    const x1 = 90 + Math.cos(a) * r1, y1 = 92 - Math.sin(a) * r1;
    const x2 = 90 + Math.cos(a) * r2, y2 = 92 - Math.sin(a) * r2;
    let label = '';
    if (major) {
      const value = 960 + i * 5;
      const lx = 90 + Math.cos(a) * 75, ly = 92 - Math.sin(a) * 75;
      label = '<text class="lx-gauge-label" x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" dominant-baseline="middle">' + value + '</text>';
    }
    return '<line class="' + (major ? 'major' : 'minor') + '" x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '"/>' + label;
  }).join('');
}
function lxHygroMarks() {
  return Array.from({ length: 21 }, function (_, i) {
    const a = (140 + i * 13) * Math.PI / 180;
    const major = i % 4 === 0;
    const r1 = major ? 51 : 56, r2 = 63;
    const x1 = 90 + Math.cos(a) * r1, y1 = 77 + Math.sin(a) * r1;
    const x2 = 90 + Math.cos(a) * r2, y2 = 77 + Math.sin(a) * r2;
    return '<line class="' + (major ? 'major' : 'minor') + '" x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '"/>';
  }).join('');
}
function lxWxIcon(code) {
  let mark = '<path d="M22 48h39a17 17 0 0 0 0-34 24 24 0 0 0-46 6A15 15 0 0 0 22 48Z"/>';
  if (code === 0 || code === 1) mark += '<circle cx="49" cy="18" r="13"/><path d="M49 0v5m0 26v5M31 18h5m26 0h5m-38-12 4 4m30 16 4 4m0-24-4 4m-30 16-4 4"/>';
  else if (code >= 71 && code <= 86) mark += '<path d="m27 58-3 6m18-6-3 6m18-6-3 6"/>';
  else if (code >= 95) mark += '<path d="m43 52-7 11h8l-4 9 14-15h-9l4-5"/>';
  else if (code >= 51 || code >= 61) mark += '<path d="m28 56-3 8m19-8-3 8m19-8-3 8"/>';
  else mark += '<path d="M22 58h42m-48 9h30"/>';
  return '<svg viewBox="0 0 82 76" aria-hidden="true" focusable="false">' + mark + '</svg>';
}
function lxInstrumentsMarkup() {
  return '<article class="lx-instrument lx-thermo"><div class="lx-instrument-head"><span>' + T2('Air temperature', 'Temperatura do ar') + '</span><small>' + T2('2 m above ground', '2 m acima do solo') + '</small></div><div class="lx-instrument-stage lx-temp-stage"><svg class="lx-thermo-svg" viewBox="0 0 180 190" role="img" aria-label="' + T2('A live thermometer with a scaled fluid column', 'Um termómetro em direto com escala de temperatura') + '"><defs><linearGradient id="lxTempGlass" x1="0" x2="1"><stop offset="0" stop-color="#f8eee0"/><stop offset=".55" stop-color="#fffaf0"/><stop offset="1" stop-color="#d8dfd8"/></linearGradient><linearGradient id="lxTempFluid" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stop-color="#e27a4d"/><stop offset="1" stop-color="#f0b858"/></linearGradient></defs><path class="lx-thermo-shell" d="M76 137V46a14 14 0 0 1 28 0v91a24 24 0 1 1-28 0Z"/><path class="lx-thermo-liquid" id="lxTempMercury" d="M90 138V69"/><circle class="lx-thermo-bulb" cx="90" cy="150" r="16"/><g class="lx-thermo-scale"><line x1="108" y1="50" x2="119" y2="50"/><line x1="108" y1="77" x2="119" y2="77"/><line x1="108" y1="104" x2="119" y2="104"/><line x1="108" y1="131" x2="119" y2="131"/><text x="126" y="53">40°</text><text x="126" y="80">20°</text><text x="126" y="107">0°</text><text x="126" y="134">−20°</text></g><circle cx="90" cy="150" r="6" fill="#fff3d4" opacity=".8"/></svg><div class="lx-reading-stack"><strong id="lxTemp">—<sup>°</sup></strong><span id="lxCondition">' + T2('Connecting to live data…', 'A ligar aos dados em direto…') + '</span></div></div><div class="lx-instrument-foot"><span>' + T2('Air at screen height', 'Ar à altura do observador') + '</span><span id="lxTime">—</span></div></article>' +
  '<article class="lx-instrument lx-pressure"><div class="lx-instrument-head"><span>' + T2('Sea-level pressure', 'Pressão ao nível do mar') + '</span><small>hPa</small></div><div class="lx-instrument-stage lx-pressure-stage"><svg class="lx-pressure-dial" viewBox="0 0 180 136" role="img" aria-label="' + T2('Pressure dial from 960 to 1060 hectopascals', 'Mostrador de 960 a 1060 hectopascais') + '"><path class="lx-gauge-base" d="M27 92a63 63 0 0 1 126 0"/><path class="lx-gauge-progress" id="lxPressureArc" pathLength="100" d="M27 92a63 63 0 0 1 126 0"/><g class="lx-gauge-ticks">' + lxGaugeMarks() + '</g><path class="lx-gauge-needle" id="lxPressureNeedle" d="M90 92 90 45"/><circle class="lx-gauge-hub" cx="90" cy="92" r="6"/><text class="lx-gauge-unit" x="90" y="118" text-anchor="middle">SEA LEVEL</text></svg><strong id="lxPressure">—<small> hPa</small></strong></div><div class="lx-instrument-foot"><span>' + T2('Atmospheric pressure', 'Pressão atmosférica') + '</span><span>Open-Meteo</span></div></article>' +
  '<article class="lx-instrument lx-wind"><div class="lx-instrument-head"><span>' + T2('Wind · windsock', 'Vento · manga de vento') + '</span><small>' + T2('10 m above ground', '10 m acima do solo') + '</small></div><div class="lx-instrument-stage lx-wind-stage"><svg class="lx-windsock" viewBox="0 0 320 178" role="img" aria-label="' + T2('A windsock that turns with the measured wind direction', 'Uma manga de vento que acompanha a direção medida') + '"><defs><linearGradient id="lxSockFabric" x1="0" x2="1"><stop stop-color="#f7f1e4"/><stop offset="1" stop-color="#d9e3dd"/></linearGradient></defs><path class="lx-sock-mast" d="M72 12v151m0-132h22m-22 128h22"/><circle class="lx-sock-bearing" cx="72" cy="31" r="8"/><g id="lxSock" class="lx-sock-assembly"><path class="lx-sock-body" d="M80 31h182c18 0 31 15 31 33s-13 33-31 33H80z"/><path class="lx-sock-stripe" d="M80 31h38v66H80zm76 0h38v66h-38zm76 0h30c18 0 31 15 31 33s-13 33-31 33h-30z"/><path class="lx-sock-seam" d="M118 33v62m38-62v62m38-62v62m38-62v62"/></g><path class="lx-wind-lines" d="M16 48h38m-46 17h46m-38 17h38"/><text x="92" y="127">' + T2('WIND FROM', 'VENTO DE') + ' <tspan id="lxWindCardinal">—</tspan></text><path class="lx-wind-meter-base" d="M92 146h180"/><path class="lx-wind-meter-fill" id="lxWindMeter" d="M92 146h0"/></svg><div class="lx-reading-stack lx-wind-reading"><strong id="lxWind">—<small> km/h</small></strong><span id="lxWindDir">' + T2('Waiting for wind direction', 'À espera da direção do vento') + '</span></div></div><div class="lx-instrument-foot"><span>' + T2('Speed · direction · gust flow', 'Velocidade · direção · rajadas') + '</span><span>Open-Meteo</span></div></article>' +
  '<article class="lx-instrument lx-humidity"><div class="lx-instrument-head"><span>' + T2('Relative humidity · hygrometer', 'Humidade relativa · higrómetro') + '</span><small>' + T2('Near-surface air', 'Ar junto à superfície') + '</small></div><div class="lx-instrument-stage lx-humidity-stage"><svg class="lx-hygrometer" viewBox="0 0 180 150" role="img" aria-label="' + T2('A calibrated analog hygrometer from 0 to 100 percent', 'Um higrómetro analógico calibrado de 0 a 100 por cento') + '"><defs><radialGradient id="lxHygroFace" cx=".35" cy=".25"><stop stop-color="#fffdf3"/><stop offset="1" stop-color="#e0e6dc"/></radialGradient></defs><circle class="lx-hygro-case" cx="90" cy="77" r="66"/><circle class="lx-hygro-inset" cx="90" cy="77" r="58"/><path class="lx-hygro-arc-base" d="M50.2 110.4a52 52 0 1 1 79.6 0"/><path class="lx-hygro-arc" id="lxHumidityArc" pathLength="100" d="M50.2 110.4a52 52 0 1 1 79.6 0"/><g class="lx-hygro-ticks">' + lxHygroMarks() + '</g><g class="lx-hygro-labels"><text x="41" y="118">0</text><text x="24" y="67">20</text><text x="59" y="30">40</text><text x="116" y="30">60</text><text x="148" y="67">80</text><text x="133" y="118">100</text></g><text class="lx-hygro-title" x="90" y="65">RELATIVE</text><text class="lx-hygro-title" x="90" y="78">HUMIDITY</text><path class="lx-hygro-needle" id="lxHumidityNeedle" d="M90 77 57.1 104.6"/><circle class="lx-hygro-hub" cx="90" cy="77" r="5"/></svg><strong id="lxHumidity">—<small>%</small></strong></div><div class="lx-instrument-foot"><span>' + T2('Water vapour in the air', 'Vapor de água no ar') + '</span><span>Open-Meteo</span></div></article>';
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
      figure.innerHTML = '<img src="imgs/landing/desert.png" alt="' + T2('The Milky Way above a quiet desert, revealing a sky that reaches beyond the forecast.', 'A Via Láctea sobre um deserto tranquilo, mostrando um céu que vai além da previsão.') + '" loading="lazy" decoding="async"><figcaption><span>FIELD NOTE · DARK-SKY OBSERVATION</span><b>' + T2('The atmosphere is only the beginning.', 'A atmosfera é só o começo.') + '</b><small>' + T2('A clear night lets us look far beyond the weather.', 'Uma noite limpa deixa-nos olhar para lá do tempo.') + '</small></figcaption><i class="lx-photo-orbit" aria-hidden="true"></i>';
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

  const instruments = $('.lx-instruments', root);
  if (instruments) instruments.innerHTML = lxInstrumentsMarkup();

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
    oldTerm.innerHTML = '<div class="lx-term-top"><span><i></i><i></i><i></i></span><b>SKYLAB TERMINAL</b><small>LIVE · OPEN-METEO</small></div><div class="lx-term-session"><span>' + T2('Connected to the real Skylab command engine', 'Ligado ao motor real de comandos do Skylab') + '</span><span id="lxTermState">' + T2('Loading Lisbon context…', 'A carregar o contexto de Lisboa…') + '</span></div><div class="term-body cli lx-term-body" id="lxTermBody"><div class="cli-out lx-term-output" id="lxTermOutput" aria-live="polite"></div><div class="cli-prompt"><label class="cli-ps1" id="lxTermPs1" for="lxTermInput"></label><div class="cli-inw"><div class="cli-hl" aria-hidden="true"><span></span></div><input id="lxTermInput" class="lx-term-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="' + T2('Type a Skylab Terminal command', 'Escreve um comando do Terminal Skylab') + '"></div></div></div><div class="lx-term-quick" role="group" aria-label="' + T2('Example commands', 'Exemplos de comandos') + '"><span>' + T2('TRY', 'EXPERIMENTA') + '</span><button type="button" data-lx-command="now">now</button><button type="button" data-lx-command="daily">daily</button><button type="button" data-lx-command="calc dew_point">calc dew_point</button><button type="button" data-lx-command="help">help</button></div><div class="lx-term-foot">' + T2('Type any command · ↑ and ↓ browse history · Tab completes commands', 'Escreve um comando · ↑ e ↓ percorrem o histórico · Tab completa comandos') + '</div>';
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
  lxInitTerminal(root);
}
function lxInitTerminal(root) {
  if (!window.SkyTerm || !SkyTerm.Terminal) return;
  const outEl = $('#lxTermOutput', root), inEl = $('#lxTermInput', root);
  if (!outEl || !inEl) return;
  lxLandingTerminal = new SkyTerm.Terminal({ outEl: outEl, inEl: inEl, psEl: $('#lxTermPs1', root), scrollEl: $('#lxTermBody', root) });
  const request = lxLandingTerminal.exec('fetch -loc 38.7223,-9.1393');
  request.then(function () { const state = $('#lxTermState', root); if (state) state.textContent = lxLandingTerminal.ctx ? T2('LISBON · CONTEXT READY', 'LISBOA · CONTEXTO PRONTO') : T2('REQUEST FAILED · TRY FETCH -LOC LISBON', 'ERRO NA CONSULTA · TENTA FETCH -LOC LISBON'); });
}
async function lxWorldLoad(root) {
  const list = $('#lxWorld', root), state = $('.lx-cities-head span:last-child', root);
  if (!list) return;
  if (!navigator.onLine) { if (state) state.textContent = T2('OFFLINE · LIVE DATA PAUSED', 'SEM LIGAÇÃO · DADOS EM DIRETO PAUSADOS'); return; }
  const token = ++lxWorldToken;
  if (state) state.textContent = T2('CONNECTING TO SIX STATIONS…', 'A LIGAR A SEIS ESTAÇÕES…');
  const results = await Promise.allSettled(LX_WORLD.map(async function (city, i) {
    const controller = new AbortController(), timer = setTimeout(function () { controller.abort(); }, 12000);
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + city[2] + '&longitude=' + city[3] + '&current=temperature_2m,weather_code&timezone=auto';
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('Open-Meteo ' + response.status);
      const data = await response.json();
      return { index: i, current: data.current };
    } finally { clearTimeout(timer); }
  }));
  if (token !== lxWorldToken || !root.isConnected) return;
  let loaded = 0;
  results.forEach(function (result, i) {
    const button = $('.lx-city[data-lx-city="' + i + '"]', list);
    if (!button) return;
    const temp = $('[data-temp="' + i + '"]', button), condition = $('[data-city-condition]', button), icon = $('.lx-city-icon', button);
    if (result.status === 'fulfilled' && result.value.current) {
      const c = result.value.current;
      if (temp) temp.textContent = T(c.temperature_2m) + '°';
      const label = typeof LABEL !== 'undefined' ? (LABEL[c.weather_code] || T2('Current conditions', 'Condições atuais')) : T2('Current conditions', 'Condições atuais');
      if (condition) condition.textContent = label;
      if (icon) { icon.dataset.code = String(c.weather_code); icon.innerHTML = lxWxIcon(c.weather_code); }
      loaded++;
    } else {
      if (temp) temp.textContent = '—°';
      if (condition) condition.textContent = T2('Live reading unavailable', 'Leitura em direto indisponível');
    }
  });
  if (state) state.textContent = loaded === LX_WORLD.length ? T2('OPEN-METEO · 6 LIVE CITIES', 'OPEN-METEO · 6 CIDADES EM DIRETO') : T2('OPEN-METEO · ' + loaded + ' OF 6 CITIES LIVE', 'OPEN-METEO · ' + loaded + ' DE 6 CIDADES EM DIRETO');
}
function lxUpdateScore(hourly, currentTime) {
  const rows = [0, 1].map(function (i) {
    return { when: $('#lxScoreWhen' + i), activity: $('#lxScoreActivity' + i), value: $('#lxScoreValue' + i) };
  });
  if (!hourly || !hourly.time || !rows[0].when) return;
  const localClock = currentTime ? currentTime.slice(11, 16) : new Date().toTimeString().slice(0, 5);
  const start = hourly.time.findIndex(function (time) { return time.slice(11, 16) >= localClock; });
  const first = Math.max(0, start);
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
async function lxTelemetry(root) {
  const status = $('#lxDataStatus', root);
  if (!status || !navigator.onLine) { if (status) status.textContent = T2('Live readings are unavailable offline.', 'As leituras em direto não estão disponíveis sem ligação.'); return; }
  const token = ++lxTelemetryToken;
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=38.7223&longitude=-9.1393&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,precipitation_probability,wind_speed_10m,cloud_cover,uv_index&timezone=Europe%2FLisbon&forecast_days=2';
    const response = await fetch(url);
    if (!response.ok) throw new Error('Open-Meteo ' + response.status);
    const data = await response.json(), c = data.current;
    if (token !== lxTelemetryToken || !root.isConnected || !c) throw new Error('No current reading');
    const t = Number(c.temperature_2m), p = Number(c.pressure_msl), w = Number(c.wind_speed_10m), h = Number(c.relative_humidity_2m);
    const direction = Number(c.wind_direction_10m), windCardinal = lxDirection(direction), when = new Date(c.time);
    $('#lxTemp', root).innerHTML = T(t) + '<sup>°</sup>';
    $('#lxCondition', root).textContent = typeof LABEL !== 'undefined' ? (LABEL[c.weather_code] || T2('Current conditions', 'Condições atuais')) : T2('Current conditions', 'Condições atuais');
    $('#lxPressure', root).innerHTML = T(Math.round(p)) + '<small> hPa</small>';
    $('#lxWind', root).innerHTML = T(Math.round(w)) + '<small> km/h</small>';
    $('#lxHumidity', root).innerHTML = T(Math.round(h)) + '<small>%</small>';
    $('#lxWindCardinal', root).textContent = windCardinal;
    $('#lxWindDir', root).textContent = windCardinal + ' · ' + T2('from', 'de') + ' ' + Math.round(direction) + '°';
    $('#lxTime', root).textContent = when.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });
    const tempFraction = Math.max(0, Math.min(1, (t + 20) / 60)), tempY = 138 - tempFraction * 94;
    const tempFluid = $('#lxTempMercury', root);
    if (tempFluid) tempFluid.setAttribute('d', 'M90 138 V' + tempY.toFixed(1));
    const pressureFraction = Math.max(0, Math.min(1, (p - 960) / 100));
    const angle = (180 - pressureFraction * 180) * Math.PI / 180;
    $('#lxPressureNeedle', root).setAttribute('d', 'M90 92 ' + (90 + Math.cos(angle) * 48).toFixed(1) + ' ' + (92 - Math.sin(angle) * 48).toFixed(1));
    $('#lxPressureArc', root).setAttribute('stroke-dasharray', '100');
    $('#lxPressureArc', root).setAttribute('stroke-dashoffset', String(100 - pressureFraction * 100));
    const humidityFraction = Math.max(0, Math.min(100, h)), humidityAngle = (140 + humidityFraction * 2.6) * Math.PI / 180;
    $('#lxHumidityNeedle', root).setAttribute('d', 'M90 77 ' + (90 + Math.cos(humidityAngle) * 43).toFixed(1) + ' ' + (77 + Math.sin(humidityAngle) * 43).toFixed(1));
    $('#lxHumidityArc', root).setAttribute('stroke-dasharray', humidityFraction + ' 100');
    $('#lxHumidityArc', root).setAttribute('stroke-dashoffset', '0');
    const sock = $('#lxSock', root);
    if (sock) sock.setAttribute('transform', 'rotate(' + ((direction + 90) % 360).toFixed(1) + ' 72 31)');
    const windMeter = $('#lxWindMeter', root);
    if (windMeter) windMeter.setAttribute('d', 'M92 146h' + (Math.max(0, Math.min(180, w * 4.5))).toFixed(1));
    const windLines = $('.lx-wind-lines', root);
    if (windLines) windLines.style.opacity = String(Math.max(.28, Math.min(1, w / 35)));
    lxUpdateScore(data.hourly, c.time);
    status.textContent = T2('LATEST READING', 'LEITURA MAIS RECENTE') + ' · ' + when.toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · Open-Meteo';
    status.classList.add('loaded');
    const termState = $('#lxTermState', root);
    if (termState && !lxLandingTerminal) termState.textContent = T2('Ready for a command', 'Pronto para um comando');
  } catch (error) {
    if (!root.isConnected) return;
    status.textContent = T2('Live readings could not be loaded. Check your connection and try again.', 'Não foi possível carregar as leituras em direto. Verifica a ligação e tenta novamente.');
    status.classList.add('error');
    const scoreStatus = $('#lxScoreStatus', root);
    if (scoreStatus) scoreStatus.textContent = T2('SkyScore is waiting for a verified live forecast.', 'O SkyScore aguarda uma previsão em direto validada.');
  }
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
  lxWorldInterval = setInterval(function () { if (root.isConnected) lxWorldLoad(root); }, 600000);
  lxTelemetryInterval = setInterval(function () { if (root.isConnected) lxTelemetry(root); }, 600000);
}
function lxLandingClick(e) {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.matches('[data-locate]')) lxLocate(button);
  else if (button.matches('[data-lx-find]')) lxFocusSearch();
  else if (button.matches('[data-lx-scroll]')) $('#lxScience')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  else if (button.matches('[data-lx-city]')) {
    const city = LX_WORLD[+button.dataset.lxCity];
    if (city) show(city[2], city[3], city[0], city[1]);
  } else if (button.matches('[data-lx-command]')) {
    const input = $('#lxTermInput');
    if (input && lxLandingTerminal && !lxLandingTerminal.busy) {
      input.value = button.dataset.lxCommand;
      lxLandingTerminal.exec(input.value);
      input.value = '';
      input.focus();
    }
  } else if (button.matches('[data-lx-terminal]')) {
    if (window.SkyXmas && typeof SkyXmas.open === 'function') SkyXmas.open();
    else if (typeof termOpen === 'function') termOpen();
    else if ($('#termBtn')) $('#termBtn').click();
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
    script.src = 'js/xmas.js'; script.dataset.lxXmasJs = '';
    document.body.appendChild(script);
  }
};
