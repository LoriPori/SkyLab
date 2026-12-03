/* Skylab · xmas.js — tema de Natal (v3 "Azulejo"). Só é carregado entre 1 de dezembro e 1 de janeiro (early.js decide).
   Não mexe no resto da app: acrescenta neve (losangos), o friso no topo, o botão do Pai Natal, neve no globo, a faixa de azulejo do rodapé e as frases do orbe. */
(function(){
 if(window.SkyXmas)return;
 var doc=document,html=doc.documentElement,mobile=function(){return html.classList.contains('is-mobile')};
 /* relógio (falso, se ?xmasdate=… estiver ativo) — serve para testar contagens e o Pai Natal fora de época */
 var SKEW=0;try{var fd=sessionStorage.getItem('xmasdate');if(fd&&!isNaN(Date.parse(fd)))SKEW=Date.parse(fd)-Date.now()}catch(e){}
 var NOW=function(){return Date.now()+SKEW};
 var still=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 function lang(){try{if(typeof LANG!=='undefined')return LANG}catch(e){}try{var l=JSON.parse(localStorage.getItem('lang'));if(l)return l}catch(e){}return(navigator.language||'').toLowerCase().indexOf('pt')===0?'pt':'en'}
 var T2=function(en,pt){return lang()==='pt'?pt:en};
 var STAR='<svg class="xm-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="currentColor"><rect x="4" y="4" width="16" height="16"/><rect x="4" y="4" width="16" height="16" transform="rotate(45 12 12)"/></g></svg>';   // estrela de oito pontas, a mesma da parede
 function el(tag,cls,h){var e=doc.createElement(tag);if(cls)e.className=cls;if(h!=null)e.innerHTML=h;return e}

 /* ---------- frases ---------- */
 var LINES={en:['Cold outside? A perfect excuse for hot chocolate.','Somewhere, a very punctual sleigh is checking the forecast.','Every snowflake is unique. Santa checked.','Wrap up warm: the elves say it is mitten weather.','Cookies for Santa, carrots for the reindeer.','Snow muffles sound, which is why the world feels so quiet today.','North Pole forecast: festive, with a high chance of cheer.','Hanging lights outside? Check the wind first.','The first commercial Christmas card appeared in London in 1843.','Rudolph reports a 100% chance of a guiding light tonight.','Merry Christmas from all of us at Skylab!'],
  pt:['Frio lá fora? A desculpa perfeita para um chocolate quente.','Algures, um trenó muito pontual está a ver a previsão.','Cada floco de neve é único. O Pai Natal já confirmou.','Agasalha-te: os duendes dizem que é tempo de luvas.','Bolachas para o Pai Natal, cenouras para as renas.','A neve abafa o som, e é por isso que o mundo parece tão calmo hoje.','Previsão do Polo Norte: festiva, com grande probabilidade de alegria.','Vais pôr luzes na rua? Vê primeiro como está o vento.','O primeiro cartão de Natal comercial surgiu em Londres, em 1843.','O Rudolfo garante 100% de probabilidade de luz-guia esta noite.','Feliz Natal de toda a equipa do Skylab!']};
 function countdown(){
  var n=new Date(NOW()),y=n.getFullYear(),m=n.getMonth(),d=n.getDate(),pt=lang()==='pt';
  if(m===0&&d===1)return pt?'Feliz Ano Novo '+y+'!':'Happy New Year '+y+'!';
  if(m===11&&d===31)return pt?'Último dia do ano. Boas entradas!':'Last day of the year. Happy new year!';
  if(m===11&&d===25)return pt?'Feliz Natal!':'Merry Christmas!';
  if(m===11&&d===24)return pt?'Véspera de Natal: o Pai Natal parte esta noite!':'Christmas Eve: Santa takes off tonight!';
  if(m===11&&d>25){var k=Math.round((new Date(y+1,0,1)-new Date(y,m,d))/864e5);return pt?'Faltam '+k+' dias para '+(y+1):k+' days until '+(y+1)}
  var k2=Math.round((new Date(y,11,25)-new Date(y,m,d))/864e5);return pt?'Faltam '+k2+' dias para o Natal':k2+' days until Christmas';
 }
 var li=Math.floor(Math.random()*11);
 /* frases na "voz" do orbe (o orbe 3D do conselheiro de roupa) */
 var ORBL={en:['Ho ho ho! Do you like my hat?','I am a very round elf today.','Dress warm, and keep a spare mitten for the reindeer.','Santa asked me for tonight’s forecast. I told him: festive.','I wished for snow. Check the forecast to see if it worked.','Tap me again. I have more jingles than jackets.','Merry Christmas! I would hug you, but I am a sphere.','This hat is 100% wool and 0% real. Do not tell the elves.'],
  pt:['Ho ho ho! Gostas do meu gorro?','Hoje sou um duende muito redondo.','Veste-te bem, e guarda uma luva a mais para as renas.','O Pai Natal pediu-me a previsão desta noite. Disse-lhe: festiva.','Pedi neve. Vê a previsão para ver se resultou.','Toca outra vez. Tenho mais guizos do que casacos.','Feliz Natal! Dava-te um abraço, mas sou uma esfera.','Este gorro é 100% lã e 0% verdade. Não contes aos duendes.']};
 function lines(l){l=l||lang();return LINES[l].concat(ORBL[l],[countdown()])}

 /* ---------- neve (ecrã inteiro + globo da página inicial) ---------- */
 var cv,cx,flakes=[],W=0,H=0,gcv=null,gfl=[],last=0;
 function mk(w,h,top){return{x:Math.random()*w,y:top?-8:Math.random()*h,r:.8+Math.random()*2.4,v:18+Math.random()*34,p:Math.random()*6.28,s:.4+Math.random()*.9}}
 function resize(){
  if(!cv)return;var dpr=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*dpr;cv.height=H*dpr;cx.setTransform(dpr,0,0,dpr,0,0);
  var n=still?0:(mobile()?32:64);while(flakes.length<n)flakes.push(mk(W,H));flakes.length=n;
 }
 function paintFlakes(c,arr,w,h,dt,t,clip){
  for(var i=0;i<arr.length;i++){var f=arr[i];f.y+=f.v*dt*(clip?.55:1);f.x+=Math.sin(t*.9+f.p)*f.s*22*dt;
   if(f.y>h+6){arr[i]=mk(w,h,true);f=arr[i]}if(f.x<-6)f.x=w+6;if(f.x>w+6)f.x=-6;
   if(clip){var dx=f.x-w/2,dy=f.y-h/2;if(dx*dx+dy*dy>w*w/4)continue}
   c.globalAlpha=.5+f.r/6;c.beginPath();c.moveTo(f.x,f.y-f.r*1.35);c.lineTo(f.x+f.r,f.y);c.lineTo(f.x,f.y+f.r*1.35);c.lineTo(f.x-f.r,f.y);c.closePath();c.fill()}   // losango, como o desenho dos azulejos
  c.globalAlpha=1;
 }
 function loop(ts){
  requestAnimationFrame(loop);
  if(doc.hidden||ts-last<33)return;var dt=Math.min(.1,(ts-last)/1000);last=ts;var t=ts/1000;
  cx.clearRect(0,0,W,H);cx.fillStyle='#fff';paintFlakes(cx,flakes,W,H,dt,t,false);
  var g=doc.getElementById('gwrap');
  if(g){
   if(!gcv||!g.contains(gcv)){gcv=el('canvas','xm-gs');gcv.setAttribute('aria-hidden','true');g.appendChild(gcv);gfl=[]}
   var r=g.getBoundingClientRect(),s=Math.round(r.width);
   if(s>20){if(gcv.width!==s){gcv.width=s;gcv.height=s;gfl=[];for(var i=0;i<(mobile()?14:24);i++)gfl.push(mk(s,s))}
    var c=gcv.getContext('2d');c.clearRect(0,0,s,s);
    c.save();c.beginPath();c.arc(s/2,s/2,s/2,0,6.283);c.clip();c.fillStyle='#fff';paintFlakes(c,gfl,s,s,dt,t,true);c.restore()}
  }else gcv=null;
 }
 function startSnow(){
  cv=el('canvas');cv.id='xm-snow';cv.setAttribute('aria-hidden','true');doc.body.appendChild(cv);cx=cv.getContext('2d');
  resize();addEventListener('resize',resize);if(!still)requestAnimationFrame(loop);
 }

 /* ---------- rodapé: faixa de azulejo branco atrás do rodapé (ver xmas.css) ---------- */
 function buildField(){
  var ft=doc.querySelector('footer');if(!ft||ft.parentNode.classList.contains('xm-field'))return;
  var f=el('div','xm-field');ft.parentNode.insertBefore(f,ft);
  f.appendChild(el('div','xm-bg'));
  f.appendChild(ft);
 }

/* ---------- cartão de Natal (só a 25 de dezembro): flutua por cima da página, não ocupa espaço nem empurra nada ---------- */
 function greet(){
  var n=new Date(NOW());if(!(n.getMonth()===11&&n.getDate()===25))return;
  var key='xmGreet'+n.getFullYear(),store=SKEW?sessionStorage:localStorage;   // com data falsa (teste) usa a sessão, para poderes ver outra vez
  try{if(store.getItem(key))return;store.setItem(key,'1')}catch(e){}
  var g=el('div','xm-greet','<button type="button" class="xm-gx" aria-label="Close · Fechar">×</button>'
   +'<div class="xm-gt"><b>Feliz Natal!</b><span>O criador do SkyLab deseja a ti e aos teus um Feliz Natal.</span></div>'
   +'<div class="xm-gt en"><b>Merry Christmas!</b><span>The SkyLab dev wishes you and yours a Merry Christmas.</span></div>');
  g.setAttribute('role','status');
  var close=function(){g.classList.add('out');setTimeout(function(){g.remove()},500)};
  g.querySelector('.xm-gx').onclick=close;
  setTimeout(function(){doc.body.appendChild(g);requestAnimationFrame(function(){g.classList.add('in')});setTimeout(close,20000)},1800);
 }

  /* ---------- Pai Natal: simulação (a rota segue a meia-noite local de dia 24 para 25) ---------- */
 var modal=null,raf=0,preview=null,tick=0;
 function xmasYear(){var n=new Date(NOW());return n.getMonth()===0?n.getFullYear()-1:n.getFullYear()}
 function startMs(){return Date.UTC(xmasYear(),11,24,10,0,0)}
 var wrapLon=function(x){return((x+540)%360)-180};
 function pos(th){var t=Math.max(0,Math.min(26,th));return{lon:wrapLon(210-15*t),lat:34*Math.sin(t*.85)*Math.cos(t*.11)+6*Math.sin(t*2.1)}}
 function myLon(){try{var p=JSON.parse(localStorage.getItem('place'));if(p&&isFinite(p.lon))return{lon:+p.lon,lat:+p.lat,name:p.name}}catch(e){}return{lon:-new Date().getTimezoneOffset()/4,lat:null,name:null}}
 function fmtDur(ms){var s=Math.max(0,Math.floor(ms/1000)),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),pt=lang()==='pt';
  return(d?d+(pt?' d ':'d '):'')+h+(pt?' h ':'h ')+String(m).padStart(2,'0')+(pt?' min':'m')}
 function thNow(){return preview!==null?preview:(NOW()-startMs())/3.6e6}
 function draw(){
  var c=doc.getElementById('xm-g');if(!c)return;var dpr=Math.min(2,devicePixelRatio||1),S=Math.round(c.clientWidth*dpr);if(!S)return;
  if(c.width!==S||c.height!==S){c.width=S;c.height=S}   // (o canvas nasce com 300×150: só comparar a largura deixava-o esticado em ecrãs 1×)
  var g=c.getContext('2d'),R=S/2,th=thNow(),p=th<0?{lon:0,lat:90}:pos(th);
  g.clearRect(0,0,S,S);
  var ok=typeof d3!=='undefined'&&d3.geoOrthographic&&typeof landGeo!=='undefined'&&landGeo;
  var oc=g.createRadialGradient(R*.7,R*.6,R*.1,R,R,R);oc.addColorStop(0,'#1a2d7c');oc.addColorStop(1,'#1a2d7c');g.fillStyle=oc;g.beginPath();g.arc(R,R,R-1,0,6.283);g.fill();
  var proj=null;
  if(ok){
   proj=d3.geoOrthographic().scale(R-3).translate([R,R]).rotate([-p.lon,-(th<0?60:p.lat*.55)]).clipAngle(90);
   var path=d3.geoPath(proj,g);
   g.beginPath();path(d3.geoGraticule10());g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=1;g.stroke();
   g.beginPath();path(landGeo);g.fillStyle='#f5f3ee';g.fill();g.strokeStyle='rgba(20,36,107,.55)';g.stroke();
   if(th>0){var co=[];for(var k=0;k<=40;k++){var q=pos(th-k*.16);if(th-k*.16<0)break;co.push([q.lon,q.lat])}
    if(co.length>1){g.beginPath();path({type:'LineString',coordinates:co});g.strokeStyle='#e0a93b';g.lineWidth=2.4*dpr;g.setLineDash([5*dpr,4*dpr]);g.stroke();g.setLineDash([])}}
   var me=myLon();if(me.lat!=null&&d3.geoDistance([p.lon,p.lat],[me.lon,me.lat])<1.5){var pp=proj([me.lon,me.lat]);if(pp){g.fillStyle='#c42a2f';g.strokeStyle='#f5f3ee';g.lineWidth=2*dpr;g.beginPath();g.arc(pp[0],pp[1],5*dpr,0,6.283);g.fill();g.stroke()}}
  }else{
   g.strokeStyle='rgba(255,255,255,.2)';for(var i=1;i<6;i++){g.beginPath();g.arc(R,R,R*i/6,0,6.283);g.stroke()}
  }
  var sx=R,sy=R;
  if(th<0){sx=R;sy=R*.28}
  /* marcador do Pai Natal: estrela de oito pontas (dois quadrados), vermelho-lacre com contorno claro */
  var ko=9*dpr,ki=ko*.766,sp=new Path2D();
  for(var j=0;j<16;j++){var an=j*Math.PI/8-Math.PI/2,rr=j%2?ki:ko;sp[j?'lineTo':'moveTo'](sx+Math.cos(an)*rr,sy+Math.sin(an)*rr)}sp.closePath();
  g.fillStyle='#c42a2f';g.strokeStyle='#f5f3ee';g.lineWidth=2*dpr;g.lineJoin='miter';g.fill(sp);g.stroke(sp);
  if(preview!==null){preview+=.045;if(preview>26){preview=null;status()}}
 }
 function status(){
  var s=doc.getElementById('xm-s');if(!s)return;var pt=lang()==='pt',now=NOW(),th=(now-startMs())/3.6e6,me=myLon(),eta=Date.UTC(xmasYear(),11,25,0,0,0)-me.lon/15*3.6e6,html='';
  var tl=T2('your location','a tua localização'),where=me.name||tl;
  if(preview!==null){var q=pos(preview);html='<div class="xm-n">'+T2('Route preview','Pré-visualização da rota')+'</div>'+T2('Santa is over','O Pai Natal está sobre')+' <b>'+q.lat.toFixed(1)+'°, '+q.lon.toFixed(1)+'°</b>';}
  else if(th<0){html='<div class="xm-n">'+T2('Santa is at the North Pole','O Pai Natal está no Polo Norte')+'</div>'+T2('Take-off in','Descola daqui a')+' <b>'+fmtDur(startMs()-now)+'</b><br>'+T2('He reaches','Chega a')+' '+where+' '+T2('in','daqui a')+' <b>'+fmtDur(eta-now)+'</b>'}
  else if(th<=26){var q2=pos(th),n=Math.floor(th/26*2.4e9);html='<div class="xm-n">'+T2('Santa is on his way!','O Pai Natal vai a caminho!')+'</div>'+T2('Now over','Agora sobre')+' <b>'+q2.lat.toFixed(1)+'°, '+q2.lon.toFixed(1)+'°</b><br>'+T2('Presents delivered (estimate)','Prendas entregues (estimativa)')+': <b>'+n.toLocaleString(pt?'pt-PT':'en')+'</b><br>'+(eta>now?T2('Reaches','Chega a')+' '+where+' '+T2('in','daqui a')+' <b>'+fmtDur(eta-now)+'</b>':T2('He already visited','Já passou por')+' '+where+' ')}
  else html='<div class="xm-n">'+T2('Santa is back home!','O Pai Natal já voltou a casa!')+'</div>'+T2('All the presents are delivered. See you next year!','Todas as prendas foram entregues. Até para o ano!');
  s.innerHTML=html;
 }
 function frame(){raf=requestAnimationFrame(frame);if(!still||preview!==null)draw()}
 function openSanta(){
  if(!modal){
   modal=el('div','xm-modal');modal.hidden=true;modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','Santa tracker');
   modal.innerHTML='<div class="xm-box"><button class="xm-x" type="button" aria-label="Close">×</button><h2></h2><canvas id="xm-g" role="img" aria-label="Santa position on a globe"></canvas><div class="xm-st" id="xm-s" aria-live="polite"></div><a class="xm-no" id="xm-no" href="https://www.noradsanta.org/" target="_blank" rel="noopener"></a><div class="xm-btns"><button type="button" id="xm-pv"></button></div><p class="xm-note" id="xm-nt"></p></div>';
   doc.body.appendChild(modal);
   modal.addEventListener('click',function(e){if(e.target===modal||e.target.closest('.xm-x'))closeSanta()});
   modal.querySelector('#xm-pv').onclick=function(){preview=0;status();if(still)draw()};
   addEventListener('keydown',function(e){if(e.key==='Escape'&&modal&&!modal.hidden)closeSanta()});
  }
  modal.querySelector('h2').textContent=T2('Track Santa','Segue o Pai Natal');
  modal.querySelector('#xm-pv').textContent=T2('Preview the route','Ver a rota');
  modal.querySelector('#xm-no').innerHTML='<b>'+T2('Live Santa tracker (NORAD) ↗','Rastreio ao vivo do Pai Natal (NORAD) ↗')+'</b><small>'+T2('The real thing: live map, Santa Cams and a phone hotline on Dec 24','O oficial: mapa ao vivo, Santa Cams e linha telefónica no dia 24 de dezembro')+'</small>';
  modal.querySelector('#xm-nt').textContent=T2('The globe above is our own playful simulation (Santa follows midnight around the world on Dec 24–25). It is not real tracking data: for that, use NORAD Tracks Santa.','O globo acima é uma simulação nossa, para brincar (o Pai Natal segue a meia-noite à volta do mundo nos dias 24 e 25 de dezembro). Não são dados reais: para isso, usa o NORAD Tracks Santa.');
  modal.hidden=false;html.classList.add('m-lock');
  try{if(typeof globeLoad==='function')globeLoad().then(function(){draw()}).catch(function(){})}catch(e){}
  status();draw();cancelAnimationFrame(raf);frame();clearInterval(tick);tick=setInterval(status,1000);
  modal.querySelector('.xm-x').focus();
 }
 function closeSanta(){if(!modal)return;modal.hidden=true;preview=null;html.classList.remove('m-lock');cancelAnimationFrame(raf);clearInterval(tick)}

/* O orbe diz, de vez em quando, uma frase de Natal (mostra-a ~8 s e devolve o conselho de roupa que lá estava). Não interrompe toques nem raiva. */
 var quipT=0,quipR=0,lastQ='';
 function quip(){
  var o=doc.getElementById('orb'),p=doc.getElementById('orbT'),b=doc.getElementById('orbB');
  if(!o||!p||!b||doc.hidden||still)return;
  var r=o.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return;
  if(/(^|\s)(angry|swell|boom|respawn|squish|ping)(\s|$)/.test(o.className)||p.querySelector('.orb-dots')||b.classList.contains('mad'))return;
  var L=ORBL[lang()==='pt'?'pt':'en'],t;do{t=L[Math.floor(Math.random()*L.length)]}while(t===lastQ&&L.length>1);lastQ=t;
  var prev=p.textContent,pop=function(){b.classList.remove('pop');void b.offsetWidth;b.classList.add('pop')};
  p.textContent=t;pop();o.classList.add('squish');setTimeout(function(){o.classList.remove('squish')},520);
  clearTimeout(quipR);quipR=setTimeout(function(){if(p.textContent===t){p.textContent=prev;pop()}},8000);
 }

 /* ---------- botões ---------- */
 function addButtons(){
  var ha=doc.querySelector('.header-actions');
  if(ha&&!doc.getElementById('xmSanta')){var b=el('button','pill xm-santa',STAR+'<span class="xm-l"></span>');b.id='xmSanta';b.type='button';b.querySelector('.xm-l').textContent=T2('Track Santa','Pai Natal');b.onclick=openSanta;ha.insertBefore(b,doc.getElementById('hbtn')||ha.firstChild)}
  if(!doc.getElementById('xmFab')){var f=el('button','xm-fab',STAR+'<span></span>');f.id='xmFab';f.type='button';f.lastChild.textContent=T2('Track Santa','Pai Natal');f.onclick=openSanta;doc.body.appendChild(f)}
 }
 function relabel(){var a=doc.querySelector('#xmSanta .xm-l'),b=doc.querySelector('#xmFab span:last-child');if(a)a.textContent=T2('Track Santa','Pai Natal');if(b)b.textContent=T2('Track Santa','Pai Natal');}

 function init(){
  html.classList.add('xmas');
  doc.body.appendChild(el('div','xm-lights'));
  startSnow();buildField();addButtons();greet();
  setTimeout(quip,14000);quipT=setInterval(quip,45000);
  new MutationObserver(relabel).observe(html,{attributes:true,attributeFilter:['lang']});
 }
 /* ---------- depuração: ?xmasdebug=1 (ou SkyXmas.debug() na consola) ---------- */
 var dbg=null,dbgT=0,errs=[];
 addEventListener('error',function(e){errs.push((e.message||'erro')+' @'+String(e.filename||'').split('/').pop()+':'+(e.lineno||0));errs=errs.slice(-3)});
 function debug(on){
  if(on===false){if(dbg){dbg.remove();dbg=null;clearInterval(dbgT)}return}
  if(dbg)return;dbg=el('pre','xm-dbg');doc.body.appendChild(dbg);var f=0,t0=performance.now(),fps=0;
  (function c(){f++;var t=performance.now();if(t-t0>=1000){fps=Math.round(f*1000/(t-t0));f=0;t0=t}if(dbg)requestAnimationFrame(c)})();
  function upd(){var q=function(s){return doc.querySelector(s)?'✔':'✘'},tm=new Date(NOW());
   dbg.textContent=['xmas.js activo · '+(mobile()?'mobile':'desktop')+' · lang '+lang(),'data usada: '+tm.toISOString().slice(0,16)+'Z'+(SKEW?' (FALSA)':' (real)'),'sessionStorage xmas='+(sessionStorage.getItem('xmas')||'-')+' xmasdate='+(sessionStorage.getItem('xmasdate')||'-'),
    'neve '+q('#xm-snow')+' · friso '+q('.xm-lights')+' · botão '+q('#xmSanta')+'/'+q('#xmFab'),'faixa do rodapé '+q('.xm-field footer')+' · neve no globo '+q('.xm-gs')+' · fonte '+(document.fonts&&document.fonts.check('20px "IM Fell Double Pica"')?'✔':'✘'),
    'fps '+fps+' · flocos '+flakes.length,'erros: '+(errs.length?errs.join(' | '):'nenhum')].join('\n')}
  upd();dbgT=setInterval(upd,1000);
 }
 try{if(/[?&]xmasdebug=1/.test(location.search))addEventListener('DOMContentLoaded',function(){debug()});if(doc.readyState!=='loading'&&/[?&]xmasdebug=1/.test(location.search))debug()}catch(e){}
 window.SkyXmas={lines:lines,open:openSanta,debug:debug,now:function(){return new Date(NOW())}};
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init);else init();
})();
