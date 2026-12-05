/* Skylab · landing.js — landing page (WebGL sky) + city list · load order 14/28 (classic script, shared global scope) */
/* ═══════════ LANDING — hero, o que é o Skylab, localizar, facto do dia, fontes e privacidade. O céu em WebGL vive em globe.js ═══════════ */
/* ============ landing ============ */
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

/* título/cabeçalhos: cada palavra numa máscara, para entrar palavra a palavra quando o elemento fica visível */
const lxWords=(txt,start=0)=>txt.split(' ').map((w,i)=>`<span class="w"><i style="--i:${start+i}">${w}</i></span>`).join(' ');
const LX_PIN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const LX_SHUF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
const LX_SOURCES=[
 ['Open-Meteo','https://open-meteo.com/',['Forecasts, sea and climate history','Previsões, mar e histórico climático']],
 ['NOAA GFS','https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast',['Wind, temperature and pressure maps','Mapas de vento, temperatura e pressão']],
 ['NASA GIBS · IMERG','https://earthdata.nasa.gov/gibs',['Global rain radar','Radar de chuva global']],
 ['RainViewer','https://www.rainviewer.com/',['Rain radar tiles','Radar de chuva']],
 ['IPMA','https://www.ipma.pt/',['Weather warnings for Portugal','Avisos meteorológicos de Portugal']],
 ['Atmospore','https://atmospore.com/',['Pollen data','Dados de pólen']]];
const LX_RIBBON=[['Radar','Radar'],['Wind','Vento'],['Pressure','Pressão'],['Temperature','Temperatura'],['Pollen','Pólen'],['UV','UV'],['Sea & surf','Mar e surf'],['Warnings','Avisos'],['SkyScore','SkyScore'],['Terminal','Terminal']];

function lxFactHTML(){                                      // reutiliza o facto do dia existente (facts.js); só muda o estilo
 try{if(typeof dailyHTML==='function')return dailyHTML()||''}catch(e){console.warn('[landing] facto do dia',e.message)}
 return'';
}
function lxHTML(){
 const rib=LX_RIBBON.map((w,i)=>`<span class="lx-rw${i%2?' o':''}">${T2(w[0],w[1])}</span><i class="lx-rd"></i>`).join('');
 const cards=[
  ['wind',T2('Live, everywhere','Em direto, em todo o lado'),T2('Current conditions, hourly and 7-day forecasts, and radar, wind, temperature and pressure maps for the whole planet.','Condições atuais, previsões por hora e a 7 dias, e mapas de radar, vento, temperatura e pressão de todo o planeta.')],
  ['layers',T2('Explained, not just shown','Explicado, não só mostrado'),T2('Sky Explained turns the pressure patterns above you into a short story: why it’s warm, why it will rain, what’s coming next.','O Céu Explicado transforma os padrões de pressão por cima de ti numa pequena história: porque está calor, porque vai chover, o que aí vem.')],
  ['drop',T2('Made for your day','Feito para o teu dia'),T2('Pollen and air quality, sea and surf, UV, severe-weather warnings, and a SkyScore for running, photos or surf.','Pólen e qualidade do ar, mar e surf, UV, avisos de tempo severo e um SkyScore para correr, fotografar ou surfar.')]
 ].map((c,i)=>`<article class="lx-card" data-rv data-px="${[.05,-.03,.08][i]}" style="--d:${i*.12}s"><span class="lx-ico">${ic(c[0])}</span><h3>${c[1]}</h3><p>${c[2]}</p></article>`).join('');
 const src=LX_SOURCES.map(s=>`<li><a href="${s[1]}" target="_blank" rel="noopener noreferrer"><b>${s[0]}</b><small>${T2(s[2][0],s[2][1])}</small></a></li>`).join('');
 const today=new Date().toLocaleDateString(LOC(),{day:'numeric',month:'long'});
 return`<div class="lx" id="lnx">
<section class="lx-s lx-hero" data-sec>
 <div class="lx-hin">
  <p class="lx-eye" data-rv><i class="lg"></i>${T2('Weather, with the science left in','Meteorologia, com a ciência à vista')}</p>
  <h1 class="lx-h1" data-rv>${lxWords(T2('The sky, explained.','O céu, explicado.'))}</h1>
  <p class="lx-lead" data-rv style="--d:.35s">${T2('Live weather for anywhere on Earth, with the science behind what you’re looking at.','Meteorologia em direto para qualquer ponto da Terra, com a ciência por detrás do que estás a ver.')}</p>
  <div class="lx-cta" data-rv style="--d:.5s">
   <button class="pill big solid" id="lc" data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button>
   <button class="pill big" id="ls" data-surprise>${LX_SHUF}<span>${T2('Surprise me','Surpreende-me')}</span></button>
  </div>
  <button class="lx-home" id="lxHome" hidden><i class="lx-hd"></i><span><small></small><b></b></span></button>
 </div>
 <div class="lx-cue" data-rv style="--d:1.1s"><span>${T2('Scroll to rise','Desce para subir')}</span><i></i></div>
</section>
<section class="lx-s lx-why" data-sec>
 <p class="lx-k" data-rv><b>01</b>${T2('What is Skylab','O que é o Skylab')}</p>
 <h2 class="lx-h2" data-rv>${lxWords(T2('Every forecast has a reason.','Cada previsão tem uma razão.'))}</h2>
 <p class="lx-p" data-rv style="--d:.15s">${T2('Skylab shows you what the weather is doing, and why. Pressure, fronts, jet streams and sea breezes, in plain words right next to the numbers.','O Skylab mostra-te o que o tempo está a fazer e porquê. Pressão, frentes, correntes de jato e brisas marítimas, em palavras simples ao lado dos números.')}</p>
 <div class="lx-cards">${cards}</div>
</section>
<div class="lx-rib" aria-hidden="true"><div class="lx-rt" id="lxRib">${rib}${rib}</div></div>
<section class="lx-s lx-loc" data-sec>
 <div class="lx-box" data-rv>
  <div class="lx-rings" data-px="-.07" aria-hidden="true"><i style="--n:0"></i><i style="--n:1"></i><i style="--n:2"></i><span class="lx-pin">${LX_PIN}</span></div>
  <div class="lx-bt">
   <p class="lx-k"><b>02</b>${T2('Your sky','O teu céu')}</p>
   <h2 class="lx-h2">${lxWords(T2('Start with your own sky.','Começa pelo teu céu.'))}</h2>
   <p class="lx-p">${T2('One tap and Skylab finds the forecast where you are. Your position is only asked for when you press the button.','Um toque e o Skylab encontra a previsão onde estás. A tua posição só é pedida quando carregas no botão.')}</p>
   <button class="pill big solid" data-locate>${LX_PIN}<span>${T2('Use my location','Usar a minha localização')}</span></button>
   <p class="lx-note">${T2('Or search any city at the top.','Ou pesquisa uma cidade no topo.')}</p>
  </div>
 </div>
</section>
<section class="lx-s lx-fact" data-sec>
 <p class="lx-k" data-rv><b>03</b>${T2('Science fact of the day','Facto científico do dia')}<em>${today}</em></p>
 <div class="lx-fcard" data-rv>${lxFactHTML()}</div>
 <p class="lx-note" data-rv>${T2('A new one every midnight.','Um novo todas as meias-noites.')}</p>
</section>
<section class="lx-s lx-end" data-sec>
 <p class="lx-k" data-rv>${T2('Sources','Fontes')}</p>
 <ul class="lx-src" data-rv>${src}</ul>
 <a class="lx-priv priv-link" href="#privacy" data-rv>${T2('Privacy','Privacidade')}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
</section>
<div class="lx-meter" id="lxMeter" aria-hidden="true"><i class="lx-mt"></i><i class="lx-md"></i><span class="lx-ml"><b id="lxKm">0 km</b><small id="lxLy">${T2('Troposphere','Troposfera')}</small></span></div>
</div>`;
}
function landing(){
 clearInterval(tickT);lastKey='';data=null;place=null;ipmaUpdate(null);
 const hr=new Date().getHours(),night=hr<6||hr>=20,k=night?'night':'clear';
 landTheme(night,k);if(mode!==k)fxSet(k);
 document.title=tr('Skylab — Weather & Science');
 main.className='lnd lnx';
 main.innerHTML=lxHTML();
 $$('[data-locate]',main).forEach(b=>{b.onclick=()=>{if(typeof skyPulse==='function')skyPulse(b);locate()}});
 const sb=$('#ls');if(sb)sb.onclick=surprise;
 globeStart();
}
const EXTREMES=[['Oymyakon','Sakha, Russia',63.46,142.79],['Cherrapunji','Meghalaya, India',25.27,91.72],['Ushuaia','Tierra del Fuego, Argentina',-54.8,-68.3],['Singapore','Singapore',1.35,103.82],['Reykjavík','Iceland',64.15,-21.94],['Dubai','United Arab Emirates',25.2,55.27],['Quito','Ecuador',-.18,-78.47],['Cairo','Egypt',30.04,31.24],['Vancouver','Canada',49.28,-123.12],['Nairobi','Kenya',-1.29,36.82]];
function surprise(){const p=EXTREMES[Math.floor(Math.random()*EXTREMES.length)];show(p[2],p[3],p[0],p[1])}