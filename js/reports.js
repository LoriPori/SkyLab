/* Skylab · reports.js — crowdsourced reports: card, form and polling (lazy-loaded with the app group) */
const CR_KINDS=[   // [kind, emoji, English, Portuguese, phrase EN, phrase PT]
 ['rain','🌧️','Rain','Chuva','rain','chuva'],
 ['storm','⛈️','Thunderstorm','Trovoada','a thunderstorm','trovoada'],
 ['hail','🧊','Hail','Granizo','hail','granizo'],
 ['snow','❄️','Snow','Neve','snow','neve'],
 ['fog','🌫️','Fog','Nevoeiro','fog','nevoeiro'],
 ['wind','💨','Strong wind','Vento forte','strong wind','vento forte'],
 ['flood','🌊','Flooding','Inundação','flooding','inundações'],
 ['cloud','☁️','Cloudy','Nublado','cloudy skies','céu nublado'],
 ['clear','☀️','Clear sky','Céu limpo','clear skies','céu limpo']];
const CR_POLL_MS=120e3;
let crState={key:'',list:null,error:false},crTok=0;
const crSeen=new Map();   // local key → conditions already announced

const crKey=()=>place?place.lat+','+place.lon:'';

function crLine(r){
 const k=CR_KINDS.find(x=>x[0]===r.kind);if(!k)return'';
 const n=Number(r.users)|0;
 return`<li><span aria-hidden="true">${k[1]}</span>${n===1
  ?T2(`1 user reported ${k[4]}`,`1 utilizador reportou ${k[5]}`)
  :T2(`${n} users reported ${k[4]}`,`${n} utilizadores reportaram ${k[5]}`)}</li>`;
}
function crPaint(){
 const el=$('#crowd');if(!el)return;
 const{list,error}=crState;
 const body=error?`<p>${T2('Local reports are unavailable right now.','Os relatos locais não estão disponíveis de momento.')}</p>`
  :!list?`<p>${T2('Loading local reports…','A carregar relatos locais…')}</p>`
  :!list.length?`<p>${T2('No reports near here in the last hour.','Sem relatos por aqui na última hora.')}</p>`
  :`<ul>${list.map(crLine).join('')}</ul>`;
 el.innerHTML=`<div class="cr-info"><b>${T2('From people within 10 km','De pessoas num raio de 10 km')}</b>${body}</div>
  <button type="button" class="cr-btn">${T2('Report weather','Reportar o tempo')}</button>`;
}
async function crLoad(){
 if(!place)return;
 const key=crKey(),tok=++crTok,name=place.name;
 try{
  const j=await fetchJSON(`${WORKER}/reports?lat=${encodeURIComponent(place.lat)}&lon=${encodeURIComponent(place.lon)}`,undefined,8000);
  if(tok!==crTok||key!==crKey())return;
  if(!Array.isArray(j.reports))throw new Error('bad response');
  crState={key,list:j.reports,error:false};
  crAnnounce(key,name,j.reports);
 }catch(e){
  if(tok!==crTok||key!==crKey())return;
  crState={key,list:null,error:true};
 }
 crPaint();
}
/* in-app alert: only when a new condition reaches two people while the app is open */
function crAnnounce(key,name,list){
 const strong=list.filter(r=>r.users>=2&&r.kind!=='clear'&&r.kind!=='cloud');
 const before=crSeen.get(key);
 crSeen.set(key,new Set(strong.map(r=>r.kind)));
 if(!before)return;                                   // first load: the card already says it
 const fresh=strong.find(r=>!before.has(r.kind)),k=fresh&&CR_KINDS.find(x=>x[0]===fresh.kind);
 if(k&&typeof toast==='function')toast(T2(`${fresh.users} users reported ${k[4]} near ${name}`,`${fresh.users} utilizadores reportaram ${k[5]} perto de ${name}`));
}
function reportsMount(){
 const sheet=$('#sheet');if(!sheet||!place)return;
 let el=$('#crowd');
 if(!el){
  el=document.createElement('section');el.id='crowd';el.setAttribute('aria-live','polite');
  el.addEventListener('click',e=>{if(e.target.closest('.cr-btn'))crOpen()});
  sheet.insertBefore(el,$('#tk'));
 }
 if(crState.key!==crKey())crState={key:crKey(),list:null,error:false};
 crPaint();crLoad();
}

function crPosition(){
 return new Promise((res,rej)=>{
  if(!navigator.geolocation)return rej({code:0});
  navigator.geolocation.getCurrentPosition(p=>res(p.coords),rej,{enableHighAccuracy:false,timeout:12000,maximumAge:120000});
 });
}
function crOpen(){
 if(!isUserAuth()){
  toast(T2('Sign in to report: it keeps one voice per person.','Inicia sessão para reportar: assim conta uma voz por pessoa.'));
  authOpen();return;
 }
 let d=$('#crDialog');if(d)d.remove();
 d=document.createElement('dialog');d.id='crDialog';d.setAttribute('aria-labelledby','crTitle');
 d.innerHTML=`<h2 id="crTitle">${T2('What is it like where you are?','Como está o tempo onde estás?')}</h2>
  <p>${T2('Choose up to three. Your approximate location (about 1 km) is used, and the report lasts one hour.','Escolhe até três. É usada a tua localização aproximada (cerca de 1 km) e o relato dura uma hora.')}</p>
  <div class="cr-list" role="group" aria-labelledby="crTitle">${CR_KINDS.map(([k,i,en,pt])=>`<label><input type="checkbox" value="${k}"><span aria-hidden="true">${i}</span>${T2(en,pt)}</label>`).join('')}</div>
  <p class="cr-err" role="alert"></p>
  <div class="cr-actions"><button type="button" data-cr="cancel">${T2('Cancel','Cancelar')}</button><button type="button" data-cr="send" disabled>${T2('Send report','Enviar relato')}</button></div>`;
 const boxes=$$('input',d),send=$('[data-cr="send"]',d),err=$('.cr-err',d);
 d.addEventListener('change',e=>{
  const box=e.target;
  if(box.checked)boxes.forEach(b=>{if(b!==box&&(box.value==='clear'||b.value==='clear'))b.checked=false});
  if(boxes.filter(b=>b.checked).length>3){box.checked=false;err.textContent=T2('Three at most.','No máximo três.')}else err.textContent='';
  send.disabled=!boxes.some(b=>b.checked);
 });
 d.addEventListener('click',e=>{
  if(e.target===d||e.target.closest('[data-cr="cancel"]'))d.close();
  else if(e.target.closest('[data-cr="send"]'))crSend(d,boxes.filter(b=>b.checked).map(b=>b.value),send,err);
 });
 d.addEventListener('close',()=>d.remove());
 document.body.appendChild(d);d.showModal();
}
async function crSend(d,kinds,send,err){
 send.disabled=true;send.textContent=T2('Sending…','A enviar…');err.textContent='';
 const fail=m=>{err.textContent=m;send.disabled=false;send.textContent=T2('Send report','Enviar relato')};
 let pos;
 try{pos=await crPosition()}
 catch(e){return fail(e&&e.code===1
  ?T2('Allow location access for this site to send a report.','Permite o acesso à localização neste site para enviares um relato.')
  :T2('Your location could not be found. Please try again.','Não foi possível obter a tua localização. Tenta outra vez.'))}
 if(!d.open)return;                                   // cancelled while waiting for the position
 const lat=+pos.latitude.toFixed(2),lon=+pos.longitude.toFixed(2);
 try{
  const{response}=await fetchJSONTimed(`${WORKER}/api/reports`,{method:'POST',
   headers:{'Content-Type':'application/json','Authorization':`Bearer ${currentToken}`},
   body:JSON.stringify({lat,lon,kinds})},10000);
  if(response.status===401)return fail(T2('Your session has expired. Sign in again.','A tua sessão expirou. Inicia sessão novamente.'));
  if(response.status===429)return fail(T2('Too many reports. Try again in a few minutes.','Demasiados relatos. Tenta daqui a uns minutos.'));
  if(!response.ok)throw new Error('HTTP '+response.status);
 }catch(e){return fail(T2('The report could not be sent. Please try again.','Não foi possível enviar o relato. Tenta outra vez.'))}
 d.close();
 const far=place&&Math.hypot(lat-place.lat,(lon-place.lon)*Math.cos(lat*Math.PI/180))*111>10;
 toast(far?T2('Thank you. Saved for where you are, not for the city on screen.','Obrigado. Ficou registado onde estás, não na cidade no ecrã.')
          :T2('Thank you for your report.','Obrigado pelo teu relato.'));
 crLoad();
}
setInterval(()=>{if(document.visibilityState==='visible'&&$('#crowd'))crLoad()},CR_POLL_MS);

/* "Above all, don't lie to yourself."
   — Fyodor Dostoevsky, The Brothers Karamazov, Book II, Chapter 2 (trans. Constance Garnett) */
