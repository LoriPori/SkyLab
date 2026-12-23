/* Skylab · about.js — about page (#about) · load after privacy.js (classic script, shared global scope) */
function aboutHTML(){
 const card=(t,body)=>`<section class="pv-card card"><h2>${t}</h2>${body}</section>`;
 const src=[['Open-Meteo',T2('forecasts','previsões')],['NOAA GFS',T2('wind, temperature, isobars','vento, temperatura, isóbaras')],['IPMA',T2('Portuguese radar and warnings','radar e avisos em Portugal')],['RainViewer',T2('global rain radar','radar global de chuva')],['OpenWeatherMap',T2('map layers','camadas do mapa')],['NASA GIBS',T2('satellite imagery','imagens de satélite')]];
 return `<div class="ab-shell"><a href="#" class="pv-back" data-about-close>← ${T2('Back to SkyLab','Voltar ao SkyLab')}</a>
<section class="pv-hero"><p class="pv-kicker">${T2('About Skylab','Sobre o Skylab')}</p><h1>${T2('Weather, with context.','O tempo, com contexto.')}</h1>
<p class="pv-lead">${T2('A forecast tells you what the sky will do. Skylab also tries to show you why, with live maps, pressure patterns and a little atmospheric science.','Uma previsão diz o que o céu vai fazer. O Skylab tenta mostrar também porquê, com mapas em direto, padrões de pressão e um pouco de ciência da atmosfera.')}</p></section>
${card(T2('Read the sky','Ler o céu'),`<p>${T2('Follow wind, rain, cloud and temperature on the radar, and point at the wind or temperature map to read local values. Explore the week, the sea, UV, air quality and pollen, or open the SkyLab Terminal if you prefer to type.','Segue o vento, a chuva, as nuvens e a temperatura no radar e aponta para o mapa do vento ou da temperatura para ler os valores locais. Explora a semana, o mar, o UV, a qualidade do ar e o pólen, ou abre o SkyLab Terminal se preferires escrever.')}</p>`)}
${card(T2('Where the numbers come from','De onde vêm os números'),`<dl class="ab-src">${src.map(([n,d])=>`<div><dt>${n}</dt><dd>${d}</dd></div>`).join('')}</dl>`)}
${card(T2('Who makes it','Quem o faz'),`<p>${T2('Skylab is an independent personal project by Lourenço, in Lisbon, Portugal. It is open source under the MIT licence.','O Skylab é um projeto pessoal independente do Lourenço, em Lisboa. É de código aberto, sob a licença MIT.')}</p><p><a href="https://github.com/loripori/SkyLab" target="_blank" rel="noopener noreferrer">GitHub</a> · <a href="mailto:skylab.support@gmail.com">${T2('Contact','Contacto')}</a> · <a href="#privacy">${T2('Privacy','Privacidade')}</a> · <a href="terms.html">${T2('Terms','Termos')}</a></p>`)}
</div>`;
}
function aboutSync(){
 let p=document.getElementById('aboutPage');
 const open=location.hash==='#about';
 if(!p){
  if(!open)return;
  p=document.createElement('div');p.id='aboutPage';p.setAttribute('role','dialog');p.setAttribute('aria-modal','true');document.body.appendChild(p);
  p.addEventListener('click',e=>{if(e.target.closest('[data-about-close]')){e.preventDefault();closeAbout()}});
  p.hidden=true;
 }
 const wasOpen=!p.hidden;
 p.hidden=!open;
 document.documentElement.classList.toggle('ab-open',open);
 if(open&&!wasOpen){
  p.setAttribute('aria-label',T2('About Skylab','Sobre o Skylab'));p.innerHTML=aboutHTML();p.scrollTop=0;
  p.querySelector('.pv-back').focus({preventScroll:true});
 }
}
function closeAbout(){history.pushState(null,'',location.pathname+location.search);aboutSync()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&location.hash==='#about'){e.preventDefault();closeAbout()}});
window.addEventListener('hashchange',aboutSync);
window.addEventListener('popstate',aboutSync);
if(location.hash==='#about')setTimeout(aboutSync,0);

/* "Above all, don’t lie to yourself."
   — Fyodor Dostoevsky, The Brothers Karamazov (trans. Constance Garnett) */