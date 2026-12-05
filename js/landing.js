/* Skylab · landing.js — landing "Um dia, um céu" (WebGL + scroll) · load order 14/28 (classic script, shared global scope) */
/* A página é um dia inteiro: ao fazer scroll o sol percorre o céu do amanhecer à madrugada. O céu é WebGL (globe.js)
   e usa as cores do tema (--a/--b/--acc). Sem cartões: tipografia sobre o céu + o produto em direto (previsão real, escala de 24 h). */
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

/* ---------- helpers de texto ---------- */
const slWords=t=>t.split(' ').map((w,i)=>`<span class="sl-wd"><i style="--i:${i}">${escH(w)}</i></span>`).join(' ');
function slRv(txt,cls=''){                                     // revelação palavra a palavra ligada ao scroll; *palavras* = destaque
 let n=0;const out=[];
 txt.split('*').forEach((s,j)=>s.split(/\s+/).filter(Boolean).forEach(w=>out.push(`<span class="w${j%2?' k':''}" style="--i:${n++}">${escH(w)}</span>`)));
 return`<p class="sl-rv ${cls}" style="--n:${n}">${out.join(' ')}</p>`;
}

/* ---------- facto do dia (reutiliza DAILY / dailyFact) ---------- */
const lxFacts=()=>typeof DAILY!=='undefined'&&Array.isArray(DAILY)&&DAILY.length&&Array.isArray(DAILY[0])?DAILY:null;
function lxFactIdx(){const F=lxFacts();return F?((dayN()%F.length)+F.length)%F.length:-1}
function lxFactHTML(idx){
 try{
  if(typeof dailyFact==='function'){
   const F=lxFacts(),f=idx==null||!F?dailyFact():F[((idx%F.length)+F.length)%F.length],dt=new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'});
   const title=LANG==='pt'&&f[3]?f[3][0]:f[1],text=LANG==='pt'&&f[3]?f[3][1]:f[2];
   return`<div class="dayf sl-df" id="dayf" data-d="${dayN()}"><h3>${escH(title)}</h3><p>${escH(text)}</p><p class="sl-fcat">${escH(tr(f[0]))} · ${dt}</p></div>`;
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
 body.classList.remove('sl-swap');void body.offsetWidth;body.classList.add('sl-swap');
 body.innerHTML=lxFactHTML(lxFactCur);
 if(cnt)cnt.textContent=String(lxFactCur+1).padStart(2,'0');
}
function lxFactReset(){
 const body=$('.lx-fbody');if(!body)return false;
 lxFactCur=null;const idx=lxFactIdx(),cnt=$('#lxFi');
 body.innerHTML=lxFactHTML();
 if(cnt&&idx>=0)cnt.textContent=String(idx+1).padStart(2,'0');
 return true;
}

/* ---------- markup ---------- */
function lxHTML(){
 lxFactCur=null;
 const fIdx=lxFactIdx(),fTot=lxFacts()?lxFacts().length:0;
 const cta=`<div class="sl-cta"><button type="button" class="sl-btn" data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button><button type="button" class="sl-link" data-surprise>${LX_SHUF}<span>${T2('Surprise me','Surpreende-me')}</span></button></div>`;
 const world=LX_WORLD.map((c,i)=>`<button type="button" class="sl-wi" data-wi="${i}" aria-label="${escH(tr(c[0]))} — ${T2('open forecast','abrir previsão')}"><span>${escH(tr(c[0]))}</span><b>—°</b></button>`).join('');
 const layers=[
  [T2('Rain radar','Radar de chuva'),T2('Global, from NASA IMERG and RainViewer — and a 60-minute nowcast extrapolated with optical flow.','Global, da NASA IMERG e do RainViewer — e uma previsão a 60 minutos extrapolada com fluxo ótico.')],
  [T2('Wind, streamline by streamline','O vento, linha a linha'),T2('NOAA GFS at 0.25°, drawn as particles that follow the real flow.','NOAA GFS a 0,25°, desenhado em partículas que seguem o fluxo real.')],
  [T2('Pressure and fronts','Pressão e frentes'),T2('Isobars, highs and lows, so you can see the weather being made.','Isóbaras, altas e baixas — para veres o tempo a nascer.')],
  [T2('Air, pollen, UV, sea','Ar, pólen, UV, mar'),T2('Surf and tides, air quality, pollen and official warnings.','Ondulação e marés, qualidade do ar, pólen e avisos oficiais.')]
 ].map((l,i)=>`<li class="sl-rise" style="--d:${i}"><h3>${l[0]}</h3><p>${l[1]}</p></li>`).join('');
 const spans=[['',7/24,2/24],['b',18.17/24,.83/24],['c',23/24,1/24],['c',0,2/24]].map(s=>`<i class="${s[0]}" style="--l:${(s[1]*100).toFixed(2)}%;--w:${(s[2]*100).toFixed(2)}%"></i>`).join('');
 const wins=[['',T2('Running','Corrida'),'07:00–09:00','9.0'],['b',T2('Golden-hour photos','Fotografia ao pôr do sol'),'18:10–19:00','7.8'],['c',T2('Stargazing','Observação de estrelas'),'23:00–02:00','8.4']]
  .map(w=>`<li class="sl-rise"><span class="dot ${w[0]}"></span><h3>${w[1]}</h3><small>${w[2]}</small><b>${w[3]}</b></li>`).join('');
 const src=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer" title="${T2(s[2][0],s[2][1])}">${s[0]}</a></li>`).join('');
 return`<div class="sl" id="lnx">
<div class="sl-clock" aria-hidden="true"><b id="slClk">06:00</b><span id="slPh"></span></div>
<section class="sl-s sl-hero" aria-labelledby="slTitle">
 <div class="sl-hl">
  <h1 class="sl-h1" id="slTitle">${slWords(T2('The sky, explained.','O céu, explicado.'))}</h1>
  <p class="sl-lead sl-rise" style="--d:3">${T2('Live weather for anywhere on Earth — with the science behind what you’re looking at.','Meteorologia em direto para qualquer ponto da Terra — com a ciência por detrás do que estás a ver.')}</p>
  <div class="sl-rise" style="--d:4">${cta}
   <button type="button" class="sl-home" id="lxHome" hidden>${LX_PIN}<span><small></small><b></b></span>${LX_ARROW}</button>
   <p class="sl-note">${T2('Location is only requested when you press the button.','A tua localização só é pedida quando carregas no botão.')}</p></div>
 </div>
 <div class="sl-now sl-rise" id="slNow" style="--d:5" hidden>
  <p class="sl-place" id="slPl"></p>
  <div class="sl-t"><span id="slTn">—</span><sup>°</sup></div>
  <p class="sl-c" id="slCn"></p>
  <input type="range" id="slTr" min="0" max="24" value="0" aria-label="${T2('Travel through the next 24 hours','Viajar pelas próximas 24 horas')}">
  <p class="sl-tl" id="slTl" aria-live="polite">${T2('Drag to travel through the next 24 hours','Arrasta para viajar pelas próximas 24 horas')}</p>
 </div>
 <div class="sl-world sl-rise" id="lxWorldList" style="--d:6" aria-label="${T2('Live right now','Em direto agora')}">${world}</div>
</section>

<section class="sl-s sl-layers" data-sec="layers" aria-labelledby="slLy">
 <div class="sl-lt"><h2 class="sl-h2 sl-rise" id="slLy">${T2('Every layer of the atmosphere, live.','Todas as camadas da atmosfera, em direto.')}</h2></div>
 <ul class="sl-list">${layers}</ul>
</section>

<section class="sl-pin" data-pin aria-labelledby="slEx"><div class="sl-pin-in">
 <h2 class="sl-vh" id="slEx">${T2('Explained, not just shown.','Explicado, não só mostrado.')}</h2>
 ${slRv(T2('It’s mild because Atlantic air is arriving ahead of a *warm front*, while *falling pressure* brings cloud in from the west by late afternoon.','Está ameno porque o ar do Atlântico chega à frente de uma *frente quente*, enquanto a *descida da pressão* traz nuvens de oeste ao fim da tarde.'),'sl-big')}
 <p class="sl-read sl-rise"><span>${T2('Sample · Sky Explained','Exemplo · Céu Explicado')}</span><span>${pf(1008)}</span><span>${pdS(-2.4)} / 3 h</span><span>${T2('Warm front · W','Frente quente · O')}</span></p>
</div></section>

<section class="sl-s sl-day" aria-labelledby="slDy">
 <h2 class="sl-h2 sl-rise" id="slDy">${T2('Made for your day.','Feito para o teu dia.')}</h2>
 <p class="sl-lead sl-rise" style="--d:1">${T2('SkyScore finds the best hours to run, shoot the sunset or look at the stars. The line below follows the sun as you scroll.','O SkyScore encontra as melhores horas para correr, fotografar o pôr do sol ou ver as estrelas. A linha abaixo segue o sol enquanto fazes scroll.')}</p>
 <div class="sl-ruler sl-rise" style="--d:2" aria-hidden="true">${spans}<u class="sl-ph"></u></div>
 <div class="sl-ticks" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
 <ul class="sl-wins" aria-label="SkyScore · ${T2('Sample','Exemplo')}">${wins}</ul>
</section>

<section class="sl-s sl-fact" aria-labelledby="slFt">
 <h2 class="sl-h2 sl-rise" id="slFt">${T2('For the curious.','Para os curiosos.')}</h2>
 <div class="lx-fbody sl-fbody sl-rise" style="--d:1">${lxFactHTML()}</div>
 ${fTot?`<div class="sl-fnav sl-rise" style="--d:2">${fIdx>=0?`<span class="sl-fc"><b id="lxFi">${String(fIdx+1).padStart(2,'0')}</b> / ${String(fTot).padStart(2,'0')}</span>`:''}<button type="button" class="sl-link" data-fact-next>${LX_SHUF}<span>${T2('Another fact','Outro facto')}</span></button></div>`:''}
 <p class="sl-term sl-rise" style="--d:3"><span>$</span> compare -loc1 Lisbon -loc2 Oymyakon<br><em>ΔT 41.2 °C · Δp +${pdS(13)}</em> <small>${T2('Skylab Terminal · sample','Terminal Skylab · exemplo')}</small></p>
</section>

<section class="sl-s sl-close" aria-labelledby="slEnd">
 <h2 class="sl-h2 sl-rise" id="slEnd">${T2('Now, look up at your own sky.','Agora, olha para o teu céu.')}</h2>
 <p class="sl-lead sl-rise" style="--d:1">${T2('Free, privacy-first, and built on open data.','Gratuito, focado na privacidade e feito com dados abertos.')}</p>
 <div class="sl-rise" style="--d:2">${cta}</div>
 <div class="sl-foot"><ul class="sl-src">${src}</ul><p><button type="button" data-priv>${T2('Privacy','Privacidade')}</button><span aria-hidden="true">·</span><a href="mailto:skylab.support@gmail.com">${T2('Contact','Contacto')}</a></p></div>
</section>
</div>`;
}

/* ---------- ações: pesquisa, geolocalização, cidades em direto ---------- */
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
 const list=$('#lxWorldList',root);if(!list)return;
 list.onclick=e=>{const b=e.target.closest('[data-wi]');if(!b)return;const c=LX_WORLD[+b.dataset.wi];if(c)show(c[2],c[3],c[0],c[1])};
 if(!navigator.onLine||(navigator.connection&&navigator.connection.saveData))return;
 const tok=++lxWorldTok;
 const u=`https://api.open-meteo.com/v1/forecast?latitude=${LX_WORLD.map(c=>c[2].toFixed(2)).join(',')}&longitude=${LX_WORLD.map(c=>c[3].toFixed(2)).join(',')}&current=temperature_2m,weather_code,is_day&timezone=auto`;
 try{
  const r=await fetch(u);if(!r.ok)throw new Error('open-meteo '+r.status);
  const j=await r.json(),arr=Array.isArray(j)?j:[j];
  if(tok!==lxWorldTok||!root.isConnected||arr.length<LX_WORLD.length||!arr[0]||!arr[0].current)return;
  list.innerHTML=LX_WORLD.map((c,i)=>{const cu=arr[i].current,t=T(cu.temperature_2m),nm=tr(c[0]);
   return`<button type="button" class="sl-wi" data-wi="${i}" aria-label="${escH(nm)}, ${t}° — ${T2('open forecast','abrir previsão')}"><span>${escH(nm)}</span><b>${t}°</b></button>`}).join('');
 }catch(e){/* silencioso */}
}

/* o produto a funcionar: previsão real do sítio aproximado do visitante + escala de 24 h que recolore o céu */
let slFcTok=0;
async function slForecast(root,h){
 const box=$('#slNow',root);if(!box||!h||!navigator.onLine)return;
 const tok=++slFcTok;
 try{
  const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${(+h.lat).toFixed(2)}&longitude=${(+h.lon).toFixed(2)}&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day&forecast_days=2&timezone=auto`);
  if(!r.ok)throw new Error('open-meteo '+r.status);
  const j=await r.json();if(tok!==slFcTok||!root.isConnected||!j.current||!j.hourly)return;
  const c=j.current,H=j.hourly,i0=Math.max(0,H.time.findIndex(t=>t>=c.time.slice(0,13))),tr_=$('#slTr',root),lab=$('#slTl',root);
  const stops=H.temperature_2m.slice(i0,i0+25).map((t,i,a)=>`${tempColor(t)} ${(i/(a.length-1)*100).toFixed(1)}%`).join(',');
  tr_.style.background=`linear-gradient(90deg,${stops})`;
  $('#slPl',root).textContent=h.name||'';
  const paint=v=>{
   const k=i0+v,t=v?H.temperature_2m[k]:c.temperature_2m,code=v?H.weather_code[k]:c.weather_code,day=v?H.is_day[k]:c.is_day;
   $('#slTn',root).textContent=T(t);$('#slCn',root).innerHTML=`${emoji(code,day)} ${LABEL[code]||''}`;
   lab.textContent=v?new Date(H.time[k]).toLocaleString(LOC(),{weekday:'short',hour:'numeric'}):T2('Now','Agora');
   theme(t,cat(code,day));
  };
  tr_.oninput=()=>paint(+tr_.value);paint(0);box.hidden=false;
 }catch(e){/* silencioso: a escala fica escondida */}
}

function landing(){
 clearInterval(tickT);lastKey='';data=null;place=null;ipmaUpdate(null);
 const hr=new Date().getHours(),night=hr<6||hr>=20;
 theme(16,night?'night':'clear');                           // paleta da app (temperatura → cor); a previsão real refina-a
 document.title=tr('Skylab — Weather & Science');
 main.className='lnd lnx sl';
 main.innerHTML=lxHTML();
 $$('[data-locate]',main).forEach(b=>{b.onclick=()=>lxLocate(b)});
 $$('[data-surprise]',main).forEach(b=>{b.onclick=surprise});
 $$('[data-fact-next]',main).forEach(b=>{b.onclick=()=>lxFactNext(b)});
 const root=$('#lnx');if(root)lxWorldLoad(root);
 globeStart();
}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];
function surprise(){const p=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(p[2],p[3],p[0],p[1])}