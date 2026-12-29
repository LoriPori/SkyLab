/* Skylab · xmas.js — tema de Natal. Só é carregado entre 1 de dezembro e 1 de janeiro (early.js decide).
   Não mexe no resto da app: acrescenta neve, luzes, faixa de frases, botão do Pai Natal, neve no globo, o chão de neve interativo do rodapé e o Dia de Natal. */
(function(){
 var seasonalChoice=new URLSearchParams(location.search).get('xmas');
 if(seasonalChoice!==null&&/^(0|false|off|no)$/i.test(seasonalChoice))return;
 if(window.SkyXmas)return;
 var doc=document,html=doc.documentElement,mobile=function(){return html.classList.contains('is-mobile')};
 /* relógio (falso, se ?xmasdate=… estiver ativo) — serve para testar contagens e o Pai Natal fora de época */
 var SKEW=0;try{var fd=sessionStorage.getItem('xmasdate');if(fd&&!isNaN(Date.parse(fd)))SKEW=Date.parse(fd)-Date.now()}catch(e){}
 var NOW=function(){return Date.now()+SKEW};
 var still=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 function lang(){try{if(typeof LANG!=='undefined')return LANG}catch(e){}try{var l=JSON.parse(localStorage.getItem('lang'));if(l)return l}catch(e){}return(navigator.language||'').toLowerCase().indexOf('pt')===0?'pt':'en'}
 var T2=function(en,pt){return lang()==='pt'?pt:en};
 var HAT='<svg class="xm-ic" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 23C5 13 11 5 22 5c-1 3 0 6 3 8l2 10z" fill="#d6303a"/><path d="M5 22h22a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z" fill="#fff" stroke="#c9d8e6" stroke-width="1"/><circle cx="24.500" cy="6" r="3.800" fill="#fff" stroke="#c9d8e6" stroke-width="1"/></svg>';
 function el(tag,cls,h){var e=doc.createElement(tag);if(cls)e.className=cls;if(h!=null)e.innerHTML=h;return e}
 /* Photo of the Day is not seasonal (Implementation Plan v3 §11): no DOM walker,
    snow flake or top light strip may alter anything inside it. */
 var EXCLUDE='#photoday, .photoday-hero, .photoday-archive';
 function excluded(node){try{return !!(node&&node.closest&&node.closest(EXCLUDE))}catch(e){return false}}
 function excludedRects(){
  var out=[],nodes=doc.querySelectorAll(EXCLUDE);
  for(var i=0;i<nodes.length;i++){
   var r=nodes[i].getBoundingClientRect();
   if(r.width>0&&r.height>0)out.push(r);
  }
  return out;
 }
 function hitsExcluded(x,y,z,rects){
  for(var i=0;i<rects.length;i++){
   var r=rects[i];
   if(x+z/2>r.left&&x-z/2<r.right&&y+z/2>r.top&&y-z/2<r.bottom)return true;
  }
  return false;
 }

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
 var cv,cx,flakes=[],W=0,H=0,gcv=null,gfl=[],last=0,sprites,mouse={x:-999,y:-999};
 function sprite(crystal){var c=el('canvas');c.width=c.height=32;var g=c.getContext('2d');
  if(crystal){g.translate(16,16);g.strokeStyle='#fff';g.lineWidth=2;g.lineCap='round';for(var i=0;i<6;i++){g.rotate(Math.PI/3);g.beginPath();g.moveTo(0,0);g.lineTo(0,-14);g.moveTo(-4,-12);g.lineTo(0,-8);g.lineTo(4,-12);g.stroke()}}
  else{var r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'#fff');r.addColorStop(.45,'rgba(255,255,255,.9)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,32,32)}
  return c}
 /* z = profundidade: os flocos próximos são maiores e mais rápidos; alguns são cristais que rodam */
 function mk(w,h,top){var z=Math.pow(Math.random(),1.6);return{x:Math.random()*w,y:top?-12:Math.random()*h,z:z,r:1+z*3.2,v:16+z*52,p:Math.random()*6.28,s:.4+Math.random()*.9,c:z>.82&&Math.random()<.6,a:Math.random()*6.28}}
 function resize(){
  if(!cv)return;var dpr=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*dpr;cv.height=H*dpr;cx.setTransform(dpr,0,0,dpr,0,0);
  var n=still?0:(mobile()?80:200);while(flakes.length<n)flakes.push(mk(W,H));flakes.length=n;
 }
 function paintFlakes(c,arr,w,h,dt,t,globe,skip){
  var wind=Math.sin(t*.13)*16+Math.sin(t*.37)*9,box=!globe&&floor.cv?floor.cv.getBoundingClientRect():null;
  for(var i=0;i<arr.length;i++){var f=arr[i];f.y+=f.v*dt*(globe?.55:1);f.x+=(Math.sin(t*.9+f.p)*f.s*18+(globe?0:wind*(.3+f.z)))*dt;f.a+=dt*f.s;
   if(!globe){var mx=f.x-mouse.x,my=f.y-mouse.y,d=mx*mx+my*my;if(d<4900&&d>1){var k=(1-Math.sqrt(d)/70)*140*dt/Math.sqrt(d);f.x+=mx*k;f.y+=my*k}}
   if(box&&f.z>.45&&box.top<H&&f.y>=box.top+floor.surface(f.x-box.left)&&f.y<box.bottom){floor.add(f.x-box.left,f.r*.35);arr[i]=mk(w,h,true);continue}
   if(f.y>h+12){arr[i]=mk(w,h,true);continue}if(f.x<-12)f.x=w+12;if(f.x>w+12)f.x=-12;
   if(globe){var dx=f.x-w/2,dy=f.y-h/2;if(dx*dx+dy*dy>w*w/4)continue}
   c.globalAlpha=.45+f.z*.55;var z=f.r*(f.c?3.6:2.4);
   if(skip&&hitsExcluded(f.x,f.y,z,skip))continue;
   if(f.c){c.save();c.translate(f.x,f.y);c.rotate(f.a);c.drawImage(sprites[1],-z/2,-z/2,z,z);c.restore()}else c.drawImage(sprites[0],f.x-z/2,f.y-z/2,z,z)}
  c.globalAlpha=1;
 }
 function loop(ts){
  requestAnimationFrame(loop);
  if(doc.hidden){last=ts;return}if(ts-last<15)return;var real=Math.min(.05,(ts-last)/1000),dt=still?0:real;last=ts;var t=ts/1000;
  var skip=excludedRects(),lights=doc.querySelector('.xm-lights');
  if(lights)lights.style.visibility=(skip.some(function(r){return r.top<20&&r.bottom>0})?'hidden':'');
  cx.clearRect(0,0,W,H);paintFlakes(cx,flakes,W,H,dt,t,false,skip);floor.step(real);
  var g=doc.getElementById('gwrap');
  if(g){
   if(!gcv||!g.contains(gcv)){gcv=el('canvas','xm-gs');gcv.setAttribute('aria-hidden','true');g.appendChild(gcv);gfl=[]}
   var s=Math.round(g.getBoundingClientRect().width);
   if(s>20){if(gcv.width!==s||!gfl.length){gcv.width=s;gcv.height=s;gfl=[];for(var i=0;i<(mobile()?30:50);i++)gfl.push(mk(s,s))}
    var c=gcv.getContext('2d');c.clearRect(0,0,s,s);
    var gr=c.createRadialGradient(s*.5,-s*.1,s*.05,s*.5,s*.1,s*.62);gr.addColorStop(0,'rgba(255,255,255,.85)');gr.addColorStop(.55,'rgba(255,255,255,.25)');gr.addColorStop(1,'rgba(255,255,255,0)');
    c.save();c.beginPath();c.arc(s/2,s/2,s/2,0,6.283);c.clip();c.fillStyle=gr;c.fillRect(0,0,s,s);paintFlakes(c,gfl,s,s,dt,t,true);c.restore()}
  }else gcv=null;
 }
 function startSnow(){
  sprites=[sprite(false),sprite(true)];
  cv=el('canvas');cv.id='xm-snow';cv.setAttribute('aria-hidden','true');doc.body.appendChild(cv);cx=cv.getContext('2d');
  resize();addEventListener('resize',resize);
  addEventListener('pointermove',function(e){mouse.x=e.clientX;mouse.y=e.clientY},{passive:true});
  requestAnimationFrame(loop);
 }

 /* ---------- chão de neve do rodapé: acumulação, bolas que rolam, empilham e olham para o cursor ---------- */
 var floor=(function(){
  var FH=230,C=4,MAX=46,c,g,w=0,h=[],balls=[],roll=null,drag=null,grab={x:0,y:0},lx=null;
  var col=function(x){return Math.max(0,Math.min(h.length-1,Math.round(x/C)))};
  function surface(x){return FH-(h[col(x)]||0)}
  function add(x,a){var i=col(x);if(h[i]<MAX)h[i]+=a}
  function size(){var dpr=Math.min(2,devicePixelRatio||1),nw=c.clientWidth;if(!nw||nw===w)return;var old=h;w=nw;c.width=w*dpr;c.height=FH*dpr;g.setTransform(dpr,0,0,dpr,0,0);
   h=[];for(var i=0;i<=Math.ceil(w/C);i++)h.push(old.length?old[Math.min(old.length-1,i)]:18+Math.sin(i*.07)*5+Math.sin(i*.19)*2);
   balls.forEach(function(b){b.x=Math.min(b.x,w-b.r)})}
  var child=function(b){for(var i=0;i<balls.length;i++)if(balls[i].on===b)return balls[i];return null};
  var level=function(b){var n=0;while(b.on){b=b.on;n++}return n};
  var above=function(a,b){while(a){if(a===b)return true;a=a.on}return false};
  function local(e){var r=c.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
  function hit(p,pad){for(var i=balls.length-1;i>=0;i--){var b=balls[i];if(Math.hypot(p.x-b.x,p.y-b.y)<b.r+pad)return b}return null}
  function stack(b,o){b.on=o;b.off=Math.max(-o.r*.2,Math.min(o.r*.2,b.x-o.x));b.vx=b.vy=0}
  var puffs=[],ptr=null,clamp=function(v,a,b){return Math.max(a,Math.min(b,v))};
  function make(x){
   if(balls.length>=15){var old=balls.filter(function(b){return !b.on&&!child(b)})[0];if(!old)return null;balls.splice(balls.indexOf(old),1)}
   var b={x:x,y:surface(x)-7,r:7,vx:0,vy:0,a:0,on:null,off:0};balls.push(b);return b}
  /* retira neve sob um ponto e devolve a quantidade retirada (profundidade mínima: 4 px) */
  function dig(x,rad,depth){var sum=0;for(var i=col(x-rad);i<=col(x+rad);i++){var q=(i*C-x)/rad,t=Math.min(Math.max(0,h[i]-4),depth*Math.max(0,1-q*q));h[i]-=t;sum+=t}return sum}
  /* apoio: o ponto mais alto da neve sob o círculo, com a normal do contacto */
  function support(b){var best={y:1e9,nx:0,ny:-1};for(var i=col(b.x-b.r*.9);i<=col(b.x+b.r*.9);i++){var dx=b.x-i*C;if(Math.abs(dx)>=b.r)continue;var up=Math.sqrt(b.r*b.r-dx*dx),y=FH-h[i]-up;if(y<best.y)best={y:y,nx:dx/b.r,ny:-up/b.r}}
   best.y+=Math.min(3,b.r*.12);return best}
  /* uma bola que passa abre um sulco e cresce com a neve que apanha */
  function carve(b,dist){if(dist<.05)return;var got=dig(b.x,b.r*.85,Math.min(3,dist*.22));b.r=Math.min(30,Math.sqrt(b.r*b.r+got*C*1.6/Math.PI));}
  /* o cursor afasta a neve: os grãos saltam e voltam a assentar, sem se perder neve */
  function brush(p,dx){var got=dig(p.x,16,Math.min(5,Math.abs(dx)*.3));if(got<.3)return;var n=Math.min(6,1+Math.floor(got/3));
   for(var i=0;i<n;i++){if(puffs.length>160){add(p.x+(dx<0?-24:24),got/n);continue}puffs.push({x:p.x,y:surface(p.x)-2,vx:(dx<0?-1:1)*(30+Math.random()*110),vy:-60-Math.random()*130,a:got/n})}}
  function move(e){
   var p=local(e),dx=lx===null?0:p.x-lx;lx=p.x;
   if(drag){ptr=p;return}
   if(e.pointerType!=='touch'&&p.y>=surface(p.x)-6)brush(p,dx)}
  function down(e){
   if(e.button!==0)return;var p=local(e),b=hit(p,6);
   if(!b){if(p.y<surface(p.x)-20)return;b=make(p.x);if(!b)return;dig(p.x,10,3)}
   if(child(b))return;
   drag=b;b.on=null;b.vx=b.vy=0;ptr=p;grab.x=clamp(b.x-p.x,-b.r,b.r);grab.y=clamp(b.y-p.y,-b.r,b.r);
   try{c.setPointerCapture(e.pointerId)}catch(x){}e.preventDefault()}
  function up(){drag=null;ptr=null}
  function block(b){for(var n=0;n<3;n++)balls.forEach(function(o){if(o===b||!(o.on||child(o)))return;var dx=b.x-o.x,dy=b.y-o.y,d=Math.hypot(dx,dy),m=(b.r+o.r)*.9;if(d>=m)return;
   if(!d){dy=-1;d=1}b.x=clamp(o.x+dx/d*m,b.r,w-b.r);b.y=o.y+dy/d*m;var y=support(b).y;if(b.y>y){b.y=y;b.x=clamp(o.x+(dx<0?-1:1)*Math.sqrt(Math.max(0,m*m-(y-o.y)*(y-o.y))),b.r,w-b.r)}})}
  function hold(b,dt){
   var ox=b.x,oy=b.y,tx=clamp(ptr.x+grab.x,b.r,w-b.r),ty=ptr.y+grab.y,n=Math.max(1,Math.ceil(Math.hypot(tx-ox,ty-oy)/4));
   /* avança em passos curtos para um movimento rápido não saltar por cima de um boneco */
   for(var i=0;i<Math.min(n,60);i++){var ux=tx-b.x,uy=ty-b.y,k=Math.min(1,4/(Math.hypot(ux,uy)||1));b.x+=ux*k;b.y+=uy*k;block(b)}
   var s=support(b),touching=b.y>=s.y-2;if(touching){b.y=s.y;carve(b,Math.abs(b.x-ox))}
   b.a+=(b.x-ox)/b.r;
   b.vx+=(clamp((b.x-ox)/dt,-900,900)-b.vx)*.25;b.vy+=(clamp((b.y-oy)/dt,-900,900)-b.vy)*.25}
  function fly(b,dt){
   var ox=b.x;b.vy+=1100*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;
   if(b.x<b.r||b.x>w-b.r){b.x=clamp(b.x,b.r,w-b.r);b.vx*=-.4}
   var s=support(b);if(b.y>=s.y){b.y=s.y;var vn=b.vx*s.nx+b.vy*s.ny;
    if(vn<0){var e=vn<-220?1.2:1;b.vx-=e*vn*s.nx;b.vy-=e*vn*s.ny}
    b.vx*=Math.pow(.3,dt);if(Math.abs(b.vx)<5)b.vx=0;carve(b,Math.abs(b.x-ox))}
   b.a+=(b.x-ox)/b.r}
  function follow(b,dt){var o=b.on;if(balls.indexOf(o)<0){b.on=null;return}var k=Math.min(1,dt*18);b.x+=(o.x+b.off-b.x)*k;b.y+=(o.y-(o.r+b.r)*.84-b.y)*k;b.vx=o.vx;b.vy=o.vy}
  var root=function(b){while(b.on)b=b.on;return b};
  /* colisões com massa (r²): empurrão, ressalto, neve que cola e pancadas fortes que derrubam */
  function collide(){
   for(var i=0;i<balls.length;i++)for(var j=i+1;j<balls.length;j++){
    var a=balls[i],b=balls[j];if(root(a)===root(b))continue;
    var dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||.01,over=a.r+b.r-d;if(over<=0)continue;
    var nx=dx/d,ny=dy/d,rv=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny,top=a.y<b.y?a:b,low=top===a?b:a;
    if(rv<-320){if(a!==drag)a.on=null;if(b!==drag)b.on=null}
    else if(top!==drag&&low!==drag&&!top.on&&!child(low)&&level(low)<2&&!child(top)&&Math.abs(nx)<.6&&top.r<=low.r*1.15){top.on=low;top.off=clamp(top.x-low.x,-low.r*.2,low.r*.2);continue}
    if(top!==drag&&!top.on&&Math.abs(nx)<.6){var side=top.x<low.x?-1:1;top.x+=side*2;top.vx+=side*40}
    var ia=a===drag||a.on||child(a)?0:1/(a.r*a.r),ib=b===drag||b.on||child(b)?0:1/(b.r*b.r),sum=ia+ib;if(!sum)continue;
    a.x-=nx*over*ia/sum;a.y-=ny*over*ia/sum;b.x+=nx*over*ib/sum;b.y+=ny*over*ib/sum;
    if(rv<0){var J=-1.2*rv/sum;a.vx-=J*ia*nx;a.vy-=J*ia*ny;b.vx+=J*ib*nx;b.vy+=J*ib*ny}}
  }
  function simulate(dt){
   for(var k=0;k<4;k++){var t=dt/4;if(!t)return;
    balls.slice().sort(function(a,b){return level(a)-level(b)}).forEach(function(b){if(b===drag)hold(b,t);else if(b.on)follow(b,t);else fly(b,t)});
    collide()}
   for(var i=puffs.length-1;i>=0;i--){var q=puffs[i];q.vy+=700*dt;q.x=clamp(q.x+q.vx*dt,0,w);q.y+=q.vy*dt;if(q.vy>0&&q.y>=surface(q.x)){add(q.x,q.a/1);puffs.splice(i,1)}}
  }
  function disc(x,y,r,f){g.fillStyle=f;g.beginPath();g.arc(x,y,r,0,6.283);g.fill()}
  function line(a,col_,lw){g.strokeStyle=col_;g.lineWidth=lw;g.lineCap='round';g.beginPath();g.moveTo(a[0],a[1]);for(var i=2;i<a.length;i+=2)g.lineTo(a[i],a[i+1]);g.stroke()}
  function drawBall(b,look,party){
   var r=b.r,x=b.x,y=b.y,kid=child(b),head=b.on&&!kid,lv=level(b);
   if(b.on&&kid)[-1,1].forEach(function(s){var ex=x+s*(r+20),ey=y-12;line([x+s*r*.8,y,ex,ey],'#6b4a2b',2.6);line([ex-s*7,ey+4,ex-s*5,ey-7],'#6b4a2b',1.8)});
   var gr=g.createRadialGradient(x-r*.35,y-r*.4,r*.1,x,y,r);gr.addColorStop(0,'#fff');gr.addColorStop(.7,'#f1f7fe');gr.addColorStop(1,'#bcd2ea');disc(x,y,r,gr);
   if(!b.on&&!kid)for(var i=0;i<4;i++){var a=b.a+i*1.7;disc(x+Math.cos(a)*r*.55,y+Math.sin(a)*r*.55,Math.max(1,r*.08),'#d3e3f4')}
   if(b.on&&kid){for(var j=-1;j<2;j++)disc(x,y+j*r*.36,r*.09,'#26303b');g.fillStyle='#c0392b';g.fillRect(x-r*.62,y-r*.98,r*1.24,r*.26)}
   if(!head)return;
   var dx=look.x-x,dy=look.y-y,d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d,t=Math.min(1,d/90),ox=ux*t*r*.22,oy=uy*t*r*.18;
   [-1,1].forEach(function(s){var ex=x+s*r*.34+ox*.6,ey=y-r*.2+oy*.6;disc(ex,ey,r*.2,'#e8f1fb');disc(ex+ux*r*.08*t,ey+uy*r*.08*t,r*.12,'#1d2530')});
   var bx=x+ox,by=y+r*.1+oy,nx=ux*t,ny=uy*t*.5+(1-t)*.6;g.fillStyle='#ff8a1f';g.beginPath();g.moveTo(bx-ny*r*.13,by+nx*r*.13);g.lineTo(bx+ny*r*.13,by-nx*r*.13);g.lineTo(bx+nx*r*.8,by+ny*r*.8);g.fill();
   for(var m=-2;m<3;m++)disc(x+m*r*.17+ox*.5,y+r*.55-m*m*r*.03+oy*.3,r*.055,'#26303b');
   if(party){g.fillStyle='#d6303a';g.beginPath();g.moveTo(x-r*.75,y-r*.66);g.quadraticCurveTo(x,y-r*2.1,x+r*.95,y-r*1.2);g.lineTo(x+r*.75,y-r*.66);g.fill();line([x-r*.75,y-r*.68,x+r*.75,y-r*.68],'#fff',r*.28);disc(x+r*.95,y-r*1.2,r*.2,'#fff')}
   else if(lv>1){g.fillStyle='#26303b';g.fillRect(x-r*.55,y-r*1.55,r*1.1,r*.72);g.fillRect(x-r*.85,y-r*.88,r*1.7,r*.16);g.fillStyle='#1f7a4d';g.fillRect(x-r*.55,y-r*1.05,r*1.1,r*.17)}
  }
  function step(dt){
   if(!c||!c.isConnected)return;size();if(!w)return;
   if(!still&&Math.random()<dt*9)add(Math.random()*w,.9);
   for(var i=0;i<h.length-1;i++){var df=h[i]-h[i+1];if(df>2.2||df<-2.2){var mv=(df-(df>0?2.2:-2.2))*.25;h[i]-=mv;h[i+1]+=mv}}
   simulate(dt);
   var box=c.getBoundingClientRect();if(box.top>innerHeight||box.bottom<0)return;
   g.clearRect(0,0,w,FH);g.beginPath();g.moveTo(0,FH);for(var k=0;k<h.length;k++)g.lineTo(k*C,FH-h[k]);g.lineTo(w,FH);g.closePath();
   var gr=g.createLinearGradient(0,FH-MAX,0,FH);gr.addColorStop(0,'#fff');gr.addColorStop(1,'#e1ecf8');g.fillStyle=gr;g.fill();
   var look={x:mouse.x-box.left,y:mouse.y-box.top};if(mouse.x<0)look={x:w/2,y:0};
   puffs.forEach(function(q){disc(q.x,q.y,2.2,'#fff')});
   var party=isDay();balls.slice().sort(function(a,b){return level(a)-level(b)}).forEach(function(b){drawBall(b,look,party)});
  }
  function mount(canvas){c=canvas;g=c.getContext('2d');c.style.height=FH+'px';
   c.addEventListener('pointermove',move);c.addEventListener('pointerdown',down);c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
   c.addEventListener('lostpointercapture',up);c.addEventListener('pointerleave',function(){lx=null});
   /* no telemóvel: só bloqueia o deslizar da página quando o dedo está numa bola ou na neve */
   c.addEventListener('touchstart',function(e){var p=local(e.touches[0]);if(hit(p,8)||p.y>surface(p.x)-16)e.preventDefault()},{passive:false})}
  return{mount:mount,step:step,surface:surface,add:add,get cv(){return c}};
 })();

 function buildField(){
  var ft=doc.querySelector('footer');if(!ft||excluded(ft)||ft.parentNode.classList.contains('xm-field'))return;
  var f=el('div','xm-field'+(ft.classList.contains('skylab-footer')?' xm-field--skylab':''));ft.parentNode.insertBefore(f,ft);
  f.appendChild(el('div','xm-bg'));
  var c=el('canvas','xm-floor');c.setAttribute('role','img');c.setAttribute('aria-label',T2('Snow you can play with: hold the left button to make and carry snowballs, then stack them into snowmen','Neve para brincar: mantém o botão esquerdo para fazer e levar bolas de neve e empilha-as em bonecos de neve'));
  f.appendChild(c);f.appendChild(ft);floor.mount(c);
 }

/* ---------- Dia de Natal (só a 25 de dezembro): tema próprio, ecrã de festa com árvore e prendas, botão para o reabrir ---------- */
 function isDay(){var n=new Date(NOW());return n.getMonth()===11&&n.getDate()===25}
 var day=null;
 function closeDay(){if(!day)return;day.remove();day=null;html.classList.remove('m-lock')}
 function openDay(){
  if(day)return;var gifts=[T2('May your sky be clear and your house be warm.','Que o teu céu esteja limpo e a tua casa quente.'),T2('May there always be room for one more at your table.','Que haja sempre lugar para mais um à tua mesa.'),T2('May the year ahead bring you more sunshine than forecast.','Que o ano que vem te traga mais sol do que o previsto.')];
  var tree='<svg class="xm-tree" viewBox="0 0 120 140" aria-hidden="true"><rect x="52" y="118" width="16" height="18" fill="#6b4a2b"/><path d="M60 16L92 58H76l28 36H86l28 30H6l28-30H16l28-36H28z" fill="#1f7a4d"/>';
  [[60,40],[48,56],[73,62],[57,76],[38,88],[80,86],[64,100],[28,114],[50,112],[90,114]].forEach(function(p,i){tree+='<circle class="xm-bulb b'+(i%3)+'" cx="'+p[0]+'" cy="'+p[1]+'" r="4" fill="'+['#ff5a52','#ffd86b','#9fdcff'][i%3]+'"/>'});
  tree+='<path d="M60 2l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z" fill="#ffd86b"/></svg>';
  day=el('div','xm-modal xm-day','<div class="xm-box"><button type="button" class="xm-x" aria-label="'+T2('Close','Fechar')+'">×</button><small>'+T2('25 December','25 de dezembro')+'</small><h2>'+T2('Merry Christmas!','Feliz Natal!')+'</h2>'+tree
   +'<p>'+T2('The SkyLab dev wishes you and yours a Merry Christmas.','O criador do SkyLab deseja a ti e aos teus um Feliz Natal.')+'</p><div class="xm-gifts">'
   +gifts.map(function(_,i){return'<button type="button" data-g="'+i+'" aria-label="'+T2('Open present','Abrir prenda')+' '+(i+1)+'"><i class="xm-gift"></i></button>'}).join('')
   +'</div><p class="xm-wish" aria-live="polite">'+T2('Open a present.','Abre uma prenda.')+'</p><div class="xm-btns"><button type="button" class="pri">'+T2('Go and build a snowman','Ir fazer um boneco de neve')+'</button></div></div>');
  day.setAttribute('role','dialog');day.setAttribute('aria-modal','true');day.setAttribute('aria-label',T2('Christmas Day','Dia de Natal'));
  day.onclick=function(e){
   var b=e.target.closest('button');
   if(e.target===day||(b&&b.classList.contains('xm-x')))return closeDay();
   if(!b)return;
   if(b.hasAttribute('data-g')){b.classList.add('open');day.querySelector('.xm-wish').textContent=gifts[+b.getAttribute('data-g')];if(day.querySelectorAll('[data-g].open').length===3)day.querySelector('.xm-box').classList.add('lit');return}
   closeDay();if(floor.cv)floor.cv.scrollIntoView({behavior:still?'auto':'smooth',block:'center'})};
  doc.body.appendChild(day);html.classList.add('m-lock');day.querySelector('.xm-x').focus();
 }
 function greet(){
  if(!isDay()||doc.getElementById('xmDay'))return;html.classList.add('xd');
  var b=el('button','xm-daybtn',HAT+'<span>'+T2('Christmas Day','Dia de Natal')+'</span>');b.type='button';b.id='xmDay';b.onclick=openDay;doc.body.appendChild(b);
  var key='xmGreet'+new Date(NOW()).getFullYear();
  try{var store=SKEW?sessionStorage:localStorage;if(store.getItem(key))return;store.setItem(key,'1')}catch(e){}
  setTimeout(openDay,900);
 }
 addEventListener('keydown',function(e){if(e.key==='Escape')closeDay()});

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
var raf=0,tick=0;
 function draw(){
   var c=doc.getElementById('xm-g');if(!c)return;var dpr=Math.min(2,devicePixelRatio||1),S=Math.round(c.clientWidth*dpr);if(!S)return;
   if(c.width!==S){c.width=S;c.height=S}
   var g=c.getContext('2d'),R=S/2,th=thNow(),p=th<0?{lon:0,lat:90}:pos(th);
   g.clearRect(0,0,S,S);
   var ok=typeof d3!=='undefined'&&d3.geoOrthographic&&typeof landGeo!=='undefined'&&landGeo;
   var oc=g.createRadialGradient(R*.7,R*.6,R*.1,R,R,R);oc.addColorStop(0,'#2b6cb0');oc.addColorStop(1,'#0b2a52');g.fillStyle=oc;g.beginPath();g.arc(R,R,R-1,0,6.283);g.fill();
   var proj=null;
   if(ok){
    proj=d3.geoOrthographic().scale(R-3).translate([R,R]).rotate([-p.lon,-(th<0?60:p.lat*.55)]).clipAngle(90);
    var path=d3.geoPath(proj,g);
    g.beginPath();path(d3.geoGraticule10());g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=1;g.stroke();
    g.beginPath();path(landGeo);g.fillStyle='#f3faff';g.fill();g.strokeStyle='rgba(120,170,210,.7)';g.stroke();
    if(th>0){var co=[];for(var k=0;k<=40;k++){var q=pos(th-k*.16);if(th-k*.16<0)break;co.push([q.lon,q.lat])}
     if(co.length>1){g.beginPath();path({type:'LineString',coordinates:co});g.strokeStyle='#ffd86b';g.lineWidth=2.4*dpr;g.setLineDash([5*dpr,4*dpr]);g.stroke();g.setLineDash([])}}
    var me=myLon();if(me.lat!=null&&d3.geoDistance([p.lon,p.lat],[me.lon,me.lat])<1.5){var pp=proj([me.lon,me.lat]);if(pp){g.fillStyle='#c0392b';g.strokeStyle='#fff';g.lineWidth=2*dpr;g.beginPath();g.arc(pp[0],pp[1],5*dpr,0,6.283);g.fill();g.stroke()}}
   }else{
    g.strokeStyle='rgba(255,255,255,.2)';for(var i=1;i<6;i++){g.beginPath();g.arc(R,R,R*i/6,0,6.283);g.stroke()}
   }
   var sx=R,sy=R;
   if(th<0){sx=R;sy=R*.28}
   else if(proj){var sp=proj([p.lon,p.lat]);if(sp){sx=sp[0];sy=sp[1]}}
   var gl=g.createRadialGradient(sx,sy,0,sx,sy,34*dpr);gl.addColorStop(0,'rgba(255,230,140,.9)');gl.addColorStop(1,'rgba(255,230,140,0)');g.fillStyle=gl;g.beginPath();g.arc(sx,sy,34*dpr,0,6.283);g.fill();
   var k=1.1*dpr;g.save();g.translate(sx-16*k,sy-16*k);g.scale(k,k);
   g.fillStyle='#d6303a';g.fill(new Path2D('M5 23C5 13 11 5 22 5c-1 3 0 6 3 8l2 10z'));
   g.fillStyle='#fff';g.strokeStyle='#9fb6cc';g.lineWidth=1;var br=new Path2D('M5 22h22a3 3 0 0 1 0 6H5a3 3 0 0 1 0-6z');g.fill(br);g.stroke(br);
   g.beginPath();g.arc(24.5,6,3.8,0,6.283);g.fill();g.stroke();g.restore();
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
 var lastDraw=0;
  function frame(){
   raf=requestAnimationFrame(frame);
   if(document.hidden)return;   /* backgrounded: rAF is already throttled by the browser */
   if(preview===null&&still)return;   /* reduced motion: single static frame drawn on demand */
   if(performance.now()-lastDraw<40)return;   /* cap to ~25 fps: full globe redraws are expensive on mobile */
   lastDraw=performance.now();
   draw();
  }
 function openSanta(){
  if(!modal){
   modal=el('div','xm-modal');modal.hidden=true;modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label',T2('Santa tracker','Segue o Pai Natal'));
   modal.innerHTML='<div class="xm-box"><button class="xm-x" type="button" aria-label="' + T2('Close','Fechar') + '">×</button><h2></h2><canvas id="xm-g" role="img" aria-label="' + T2('Santa position on a globe','Posição do Pai Natal num globo') + '"></canvas><div class="xm-st" id="xm-s" aria-live="polite"></div><a class="xm-no" id="xm-no" href="https://www.noradsanta.org/" target="_blank" rel="noopener"></a><div class="xm-btns"><button type="button" id="xm-pv"></button></div><p class="xm-note" id="xm-nt"></p></div>';
   doc.body.appendChild(modal);
   modal.addEventListener('click',function(e){if(e.target===modal||e.target.closest('.xm-x'))closeSanta()});
   modal.querySelector('#xm-pv').onclick=function(){preview=0;status();if(still)draw()};
   addEventListener('keydown',function(e){if(e.key==='Escape'&&modal&&!modal.hidden)closeSanta()});
  }
  modal.setAttribute('aria-label',T2('Santa tracker','Segue o Pai Natal'));
  modal.querySelector('.xm-x').setAttribute('aria-label',T2('Close','Fechar'));
  modal.querySelector('#xm-g').setAttribute('aria-label',T2('Santa position on a globe','Posição do Pai Natal num globo'));
  modal.querySelector('h2').innerHTML=T2('Track Santa','Segue o Pai Natal')+HAT;
  modal.querySelector('#xm-pv').textContent=T2('Preview the route','Ver a rota');
  modal.querySelector('#xm-no').innerHTML='<b>'+T2('Live Santa tracker (NORAD) ↗','Rastreio ao vivo do Pai Natal (NORAD) ↗')+'</b><small>'+T2('The real thing: live map, Santa Cams and a phone hotline on Dec 24','O oficial: mapa ao vivo, Santa Cams e linha telefónica no dia 24 de dezembro')+'</small>';
  modal.querySelector('#xm-nt').textContent=T2('The globe above is our own playful simulation (Santa follows midnight around the world on Dec 24–25). It is not real tracking data: for that, use NORAD Tracks Santa.','O globo acima é uma simulação nossa, para brincar (o Pai Natal segue a meia-noite à volta do mundo nos dias 24 e 25 de dezembro). Não são dados reais: para isso, usa o NORAD Tracks Santa.');
  modal.hidden=false;html.classList.add('m-lock');
  try{if(typeof globeLoad==='function')globeLoad().then(function(){draw()}).catch(function(){})}catch(e){}
  status();draw();cancelAnimationFrame(raf);
  if(!(still&&preview===null))frame();   /* reduced motion: single static frame, no loop */
  clearInterval(tick);tick=setInterval(status,1000);
  modal.querySelector('.xm-x').focus();
 }
 function closeSanta(){if(!modal)return;modal.hidden=true;preview=null;html.classList.remove('m-lock');cancelAnimationFrame(raf);clearInterval(tick)}

/* ---------- gorro animado nos orbes ---------- */
 /* Não é uma imagem colada: é um SVG vivo (copa, aba e borla são partes separadas) dentro do próprio orbe. Desenhado no mesmo quadrado 112×112 do orbe,
    por isso herda o balanço, o "aperto" ao tocar, a tremedeira, o inchaço e a explosão (ver xmas.css). */
 var hatN=0;
 function hatSVG(){
  var i=++hatN,r='xr'+i,p='xp'+i;
  return'<svg viewBox="0 0 112 112" aria-hidden="true" focusable="false"><defs><linearGradient id="'+r+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ee4a54"/><stop offset="1" stop-color="#a3121d"/></linearGradient>'
   +'<radialGradient id="'+p+'" cx=".38" cy=".34" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#f2f7fc"/><stop offset="1" stop-color="#c9d8e6"/></radialGradient></defs>'
   +'<g transform="rotate(8 56 28)"><g class="xm-hh">'
   +'<path d="M11 26C11 6 22-20 46-36C64-48 92-46 106-26C111-18 112-8 109 2C107 8 104 14 102 20L98 27Q56 52 11 26Z" fill="url(#'+r+')"/>'
   +'<path d="M70-44C92-42 106-30 109 0C109 8 105 16 102 21L98 27C100 6 92-24 70-44Z" fill="#6e0710" opacity=".3"/>'
   +'<path d="M18 10C24-8 36-22 52-32" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" opacity=".38"/>'
   +'<path d="M9 25A47 13 0 0 0 103 25" fill="none" stroke="#c4d3e2" stroke-width="15.500" stroke-linecap="round"/>'
   +'<path d="M9 25A47 13 0 0 0 103 25" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"/>'
   +'<path d="M13 21A44 11 0 0 0 99 21" fill="none" stroke="#eef4fa" stroke-width="3" stroke-linecap="round" opacity=".9"/>'
   +'<g class="xm-pp"><circle cx="108" cy="6" r="10.500" fill="url(#'+p+')"/></g>'
   +'</g></g></svg>';
 }
 var dressQ=0;
 function dress(){
  dressQ=0;
  var o=doc.getElementById('orb');if(o&&!excluded(o)&&!o.querySelector('.xm-oh'))o.appendChild(el('i','xm-oh',hatSVG()));
  var l=doc.querySelector('#logo .lg');if(l&&!excluded(l)&&!l.querySelector('.xm-lh'))l.appendChild(el('i','xm-lh',hatSVG()));
 }
 function dressSoon(){if(!dressQ)dressQ=requestAnimationFrame(dress)}   // a app volta a desenhar o orbe quando muda de separador/lugar: agrupa os pedidos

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
  if(ha&&!excluded(ha)&&!doc.getElementById('xmSanta')){var b=el('button','pill xm-santa',HAT+'<span class="xm-l"></span>');b.id='xmSanta';b.type='button';b.querySelector('.xm-l').textContent=T2('Track Santa','Pai Natal');b.onclick=openSanta;ha.insertBefore(b,doc.getElementById('hbtn')||ha.firstChild)}
  if(!doc.getElementById('xmFab')){var f=el('button','xm-fab',HAT+'<span></span>');f.id='xmFab';f.type='button';f.lastChild.textContent=T2('Track Santa','Pai Natal');f.onclick=openSanta;doc.body.appendChild(f)}
 }
 function relabel(){var a=doc.querySelector('#xmSanta .xm-l'),b=doc.querySelector('#xmFab span:last-child');if(a)a.textContent=T2('Track Santa','Pai Natal');if(b)b.textContent=T2('Track Santa','Pai Natal');}

 function init(){
  html.classList.add('xmas');
  doc.body.appendChild(el('div','xm-lights'));
  startSnow();buildField();addButtons();greet();setInterval(greet,60000);
  var m=doc.getElementById('main');if(m){new MutationObserver(dressSoon).observe(m,{childList:true,subtree:true})}
  dress();setTimeout(quip,14000);quipT=setInterval(quip,45000);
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
    'neve '+q('#xm-snow')+' · luzes '+q('.xm-lights')+' · botão '+q('#xmSanta')+'/'+q('#xmFab'),'rodapé enterrado '+q('.xm-field footer')+' · neve no globo '+q('.xm-gs')+' · fonte '+(document.fonts&&document.fonts.check('700 20px "Mountains of Christmas"')?'✔':'✘'),
    'fps '+fps+' · flocos '+flakes.length,'erros: '+(errs.length?errs.join(' | '):'nenhum')].join('\n')}
  upd();dbgT=setInterval(upd,1000);
 }
 try{if(/[?&]xmasdebug=1/.test(location.search))addEventListener('DOMContentLoaded',function(){debug()});if(doc.readyState!=='loading'&&/[?&]xmasdebug=1/.test(location.search))debug()}catch(e){}
 window.SkyXmas={lines:lines,open:openSanta,debug:debug,now:function(){return new Date(NOW())}};
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',init);else init();
})();

/*
 * "At Christmas I no more desire a rose
 *  Than wish a snow in May's new-fangled mirth;
 *  But like of each thing that in season grows."
 *  — William Shakespeare, Love's Labour's Lost, Act I, Scene I
 */