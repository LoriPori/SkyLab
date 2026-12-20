/* Skylab · skyscore.js — SkyScore engine + climate diary · load order 27/28 (classic script, shared global scope) */
/* ═══════════ SKYSCORE — motor de pontuação (colar IGUAL no app.js e no worker.js) ═══════════ */
const SKY_ACTS=['run','bike','hike','allergy','photo','surf','stars'];
const SKY_ICONS={
 run:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="15.5" cy="4.5" r="2"/><path d="M13.5 8.5 11 13.5l3.5 2.5 1 4.5"/><path d="M11 13.5 8 18l-3.5.5"/><path d="M13.5 8.5 9.5 10 8 13"/><path d="M13.5 8.5l3.5 2.5 3-1"/></svg>',
 bike:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h5.5l4 8M9 9l3.5 8h-7M14.5 9 13 6h2.5"/></svg>',
 hike:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20 9.5 7l3.5 7 2-3.5L21 20z"/><path d="M8 11l1.5 1.5L11 11"/></svg>',
 allergy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.4"/><path d="M12 9.6C10.2 8 10.2 4.5 12 3c1.8 1.5 1.8 5 0 6.6zM14.4 12c1.6-1.8 5.1-1.8 6.6 0-1.5 1.8-5 1.8-6.6 0zM12 14.4c1.8 1.6 1.8 5.1 0 6.6-1.8-1.5-1.8-5 0-6.6zM9.6 12C8 13.8 4.5 13.8 3 12c1.5-1.8 5-1.8 6.6 0z"/></svg>',
 photo:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5h3L8.7 5h6.6L17 7.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/></svg>',
 surf:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 17c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0c1.6-1.6 3.2-2.2 5-2"/><path d="M2 12c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0c1.6-1.6 3.2-2.2 5-2"/><path d="M5 7.5c2.5-2.5 5-2.5 7.5 0"/></svg>',
 stars:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.5 3.5v4M16.5 5.5h4M5.5 15.5v3M4 17h3"/><path d="m11 4 1.8 4.4 4.7.4-3.6 3.1 1.1 4.6L11 13.4l-4 2.1 1.1-4.6-3.6-3.1 4.7-.4z" transform="translate(1 3) scale(.9)"/></svg>'};
const SKY_NAME={run:['Running','Corrida'],bike:['Cycling','Ciclismo'],hike:['Hiking','Caminhada'],allergy:['Allergies','Alergias'],photo:['Photography','Fotografia'],surf:['Surf','Surf'],stars:['Stargazing','Astronomia']};
const SKY_WHY={cold:['Too cold','Frio demais'],hot:['Too hot','Calor a mais'],humid:['Muggy air','Ar abafado'],rain:['Rain risk','Risco de chuva'],storm:['Thunderstorms','Trovoadas'],wind:['Strong wind','Vento forte'],air:['Poor air quality','Ar poluído'],pollen:['Pollen','Pólen'],dispersal:['Dry wind spreads pollen','Vento seco espalha pólen'],mold:['Damp air (mould)','Ar húmido (bolores)'],dark:['Outside the best light','Fora da melhor luz'],cloud:['Cloud cover','Nebulosidade'],haze:['Hazy air','Ar enevoado'],small:['Waves too small','Ondas pequenas'],big:['Waves too big','Ondas grandes'],short:['Short-period swell','Período curto'],alert:['Weather alert','Aviso meteorológico'],moon:['Moonlight','Luar'],daylight:['Daylight','Luz do dia'],fog:['Fog','Nevoeiro'],snow:['Snow or ice','Neve ou gelo'],twilight:['Still twilight','Ainda crepúsculo']};
const SKY_POS={temp:['Ideal temperature','Temperatura ideal'],dry:['Dry','Sem chuva'],calm:['Light wind','Vento fraco'],air:['Clean air','Ar limpo'],pol:['Low pollen','Pólen baixo'],waves:['Good waves','Boas ondas'],sky:['Good light','Boa luz'],dark:['Dark sky','Céu escuro']};
const SKY_SAY={
 run:[[90,'A day for personal bests.','Dia para bater recordes.'],[75,'Great running weather.','Ótimo tempo para correr.'],[55,'Fine for a run, with a catch.','Dá para correr, com um senão.'],[35,'Not ideal for running.','Não é o ideal para correr.'],[0,'Skip the run today.','Hoje é melhor não correr.']],
 bike:[[90,'Perfect ride.','Passeio perfeito.'],[75,'Great day to ride.','Ótimo dia para pedalar.'],[55,'Rideable.','Dá para pedalar.'],[35,'Tough ride.','Pedalada difícil.'],[0,'Leave the bike home.','Deixa a bicicleta em casa.']],
 hike:[[90,'Trail day of the year.','Dia de trilho por excelência.'],[75,'Great hiking weather.','Ótimo tempo para caminhar.'],[55,'Fine for an easy hike.','Dá para uma caminhada leve.'],[35,'Not great on the trail.','Fraco para o trilho.'],[0,'Stay off the trail.','Fica longe do trilho.']],
 allergy:[[85,'An easy day for allergies.','Dia tranquilo para alergias.'],[65,'Mild: carry your meds.','Moderado: leva a medicação.'],[40,'Tough day for allergies.','Dia difícil para alergias.'],[0,'Rough: limit time outside.','Duro: reduz o tempo no exterior.']],
 photo:[[85,'Golden light with character.','Luz dourada com carácter.'],[65,'Decent light.','Luz razoável.'],[40,'Flat light.','Luz sem graça.'],[0,'Nothing to shoot today.','Hoje não há luz para fotografar.']],
 surf:[[85,'Session of the week.','A sessão da semana.'],[65,'Good waves.','Boas ondas.'],[40,'Marginal surf.','Surf marginal.'],[0,'Not worth paddling out.','Não compensa ir à água.']],
 stars:[[85,'Superb dark sky.','Céu escuro e limpo.'],[65,'Good for stargazing.','Bom para observar estrelas.'],[40,'Patchy sky.','Céu irregular.'],[0,'Nothing to see tonight.','Hoje não há nada para ver.']]};
const skyClamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const skyHM=m=>{m=((Math.round(m)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const skyMin=s=>+s.slice(11,13)*60+ +s.slice(14,16);
const SKY_SYN=29.530588;
const skyAge=ms=>(((ms-Date.UTC(2000,0,6,18,14))/864e5)%SKY_SYN+SKY_SYN)%SKY_SYN;                  // idade da Lua (dias)
const skyIllum=age=>Math.round((1-Math.cos(2*Math.PI*age/SKY_SYN))/2*100);
function skyMoon(ds){return skyIllum(skyAge(Date.parse(ds.slice(0,10)+'T12:00:00Z')))}
/* 1 = Lua acima do horizonte, 0 = abaixo. Trânsito ≈ 12 h + idade×24/29,53 (hora solar); está visível ≈ ±6 h à volta */
function skyMoonUp(ms,solarHr){const tr=(12+24*skyAge(ms)/SKY_SYN)%24,d=Math.abs(((solarHr-tr+36)%24)-12);return skyClamp((6.8-d)/1.6,0,1)}
function skySay(a,s,pt){const L=SKY_SAY[a];for(const r of L)if(s>=r[0])return pt?r[2]:r[1];return''}
/* sensação térmica (ºC): vento-frio (Environment Canada) até 10 º · índice de calor (NWS/Rothfusz) a partir dos 26 º */
function skyFeels(t,rh,w){
 if(t<=10&&w>4.8){const v=Math.pow(w,.16);return Math.min(t,13.12+.6215*t-11.37*v+.3965*t*v)}
 if(t>=26&&rh!=null&&rh>=40){const T=t*9/5+32,R=rh,hi=-42.379+2.04901523*T+10.14333127*R-.22475541*T*R-.00683783*T*T-.05481717*R*R+.00122874*T*T*R+.00085282*T*R*R-.00000199*T*T*R*R;return Math.max(t,(hi-32)*5/9)}
 return t;
}
/* gravidade da precipitação (0..1,3): pelos mm/h quando existem, senão pelo código WMO */
const SKY_RAINSEV={51:.5,53:.6,55:.75,56:1,57:1.15,61:.6,63:.85,65:1.1,66:1.1,67:1.3,80:.6,81:.85,82:1.2};
const SKY_SNOWSEV={71:.5,73:.75,75:1.05,77:.5,85:.6,86:1.05};
function skyRainSev(c,mm){const cs=SKY_RAINSEV[c]||0,ms=mm!=null&&mm>=.2?(mm<1?.4:mm<2.5?.65:mm<7.6?.95:1.2):0;return Math.max(cs,ms)||.5}   // vale o mais grave dos dois sinais: nunca subestima
/* f: {t,pop,code,day,wind,gust,rh,dp,hr,aqi,a0,pol,allergy,moon,mu,tw,gold,wh,wp,alert} + opcionais {cc,prec,at}
   Devolve {s,p}: s = 0..100, p = pontos retirados por fator (a soma de p é 100−s). */
function skyHour(a,f){
 const p={},add=(k,v)=>{if(v>0.01)p[k]=(p[k]||0)+v},caps=[];
 const t=f.t,pop=skyClamp(f.pop||0,0,100),w=f.wind||0,g=Math.max(f.gust||0,w),c=f.code,rh=f.rh||0,cc=f.cc,hasCC=cc!=null&&isFinite(cc);
 const storm=c>=95,snow=(c>=71&&c<=77)||c===85||c===86,wet=(c>=51&&c<=67)||(c>=80&&c<=86),fog=c===45||c===48,precip=c>=51&&c<=86;
 if(a==='run'||a==='bike'||a==='hike'){
  const ft=f.at!=null?f.at:skyFeels(t,f.rh,w),mult={run:.9,bike:1.15,hike:1}[a];
  const B={run:[5,17,2.5,2.5],bike:[12,25,3,2.2],hike:[8,23,2.2,2.2]}[a];     // [frio, calor, k frio, k calor] — penalização cresce mais depressa nos extremos
  let hot=false;
  if(ft<B[0]){const d=B[0]-ft;add('cold',d*B[2]+d*d*.12)}else if(ft>B[1]){const d=ft-B[1];hot=true;add('hot',d*B[3]+d*d*.14)}
  if(f.dp!=null&&f.dp>16)add('humid',(f.dp-16)*(hot?1.2:2.4));                 // com calor o índice de calor já conta a humidade
  if(!f.day)add('dark',a==='hike'?70:30);
  const pe=Math.pow(pop/100,1.4),mm=f.prec!=null&&f.prec>=.2?f.prec:null;      // probabilidade "efetiva": 30 % pesa pouco, 80 % pesa muito
  if(snow)add('snow',Math.max(pe,.75)*(SKY_SNOWSEV[c]||.6)*70*mult);
  else if(wet||mm!=null)add('rain',Math.max(pe,.75)*skyRainSev(c,mm)*70*mult);
  else add('rain',pe*30*mult);
  if(storm)add('storm',60);
  if(fog)add('fog',a==='bike'?28:a==='hike'?12:8);
  const W={run:[20,.8,35,.5],bike:[15,1.3,30,.6],hike:[25,.7,40,.6]}[a];        // [vento médio, k, rajada, k]
  add('wind',Math.max(0,w-W[0])*W[1]+Math.max(0,g-W[2])*W[3]);
  if(f.aqi!=null)add('air',Math.max(0,f.aqi-30)*(a==='hike'?.4:.7));
  if(f.allergy&&f.pol!=null&&isFinite(f.pol))add('pollen',[0,6,16,30][skyClamp(Math.round(f.pol),0,3)]);
  // limites de segurança: nenhuma soma de "bónus" pode compensar uma condição perigosa
  if(g>=90)caps.push([5,'wind']);else if(g>=70)caps.push([a==='bike'?8:15,'wind']);else if(g>=55)caps.push([a==='bike'?25:40,'wind']);
  if(ft>=38)caps.push([15,'hot']);else if(ft>=35)caps.push([35,'hot']);
  if(ft<=-15)caps.push([15,'cold']);else if(ft<=-8)caps.push([40,'cold']);
  if(f.aqi!=null){if(f.aqi>=100)caps.push([25,'air']);else if(f.aqi>=80)caps.push([45,'air'])}
 }else if(a==='allergy'){
  if(f.pol==null&&!(f.aqi!=null&&f.a0))return null;                            // só o ar de hoje não chega para pontuar os dias seguintes
  if(f.pol!=null){
   const L=skyClamp(Math.round(f.pol),0,3);let pp=[0,22,50,78][L];
   if(L>0){
    if(f.hr>=11&&f.hr<=17)pp+=8;                                               // o pólen costuma ter o pico a meio do dia
    if(pop>=60||wet)pp*=.6;                                                    // a chuva "lava" o ar
    else if(g>=25&&rh<60)add('dispersal',12);                                  // vento seco espalha-o
   }
   add('pollen',pp);
  }
  if(f.aqi!=null)add('air',Math.max(0,f.aqi-25)*.8);
  if(rh>=85)add('mold',6);
 }else if(a==='photo'){
  if(!f.gold)add('dark',70);
  if(storm)add('storm',50);
  if(snow)add('snow',35);
  if(wet||pop>=60)add('rain',45);
  if(hasCC){add('cloud',cc<10?14:cc<25?6:cc<=70?0:cc<=85?(cc-70)*1.2:18+(cc-85)*1.5);if(fog)add('haze',25)}   // nuvens dispersas dão cor; céu limpo é "sem graça"; encoberto é plano
  else add('cloud',c===2?0:c===1?4:c===0?14:c===3?38:fog?30:0);
  add('haze',Math.max(0,rh-85)*.8);
  add('wind',Math.max(0,g-35)*.6);
 }else if(a==='surf'){
  if(f.wh==null)return null;
  const h=f.wh,pr=f.wp||0;
  if(h<1.2)add('small',h<.4?70:h<.8?48:25);else if(h>2.5)add('big',h<=3.5?18:h<=4.5?40:65);
  if(pr&&pr<9)add('short',(9-pr)*4);                                           // mar de vento (<9 s) tem pouca força
  add('wind',Math.max(0,w-18)*1.6);
  add('rain',pop*.15);
  if(storm)add('storm',40);
  if(!f.day)add('dark',40);
  if(g>=70)caps.push([15,'wind']);
 }else if(a==='stars'){
  if(f.day)add('daylight',80);
  if(f.tw>0)add('twilight',f.tw*40);                                           // crepúsculo: até ~90 min depois do pôr do sol / antes do nascer
  let cl=hasCC?(cc<=10?cc*.5:5+(cc-10)*.72):c===0?0:c===1?6:c===2?25:c===3?60:0;
  if(fog)cl=Math.max(cl,55);if(precip||storm)cl=Math.max(cl,70);
  add('cloud',cl);
  add('moon',(f.moon||0)*.28*(f.mu!=null?.08+.92*f.mu:1));                    // só atrapalha se a Lua estiver acima do horizonte
  add('humid',Math.max(0,rh-75)*.5);
  add('wind',Math.max(0,g-30)*.4);
 }
 if(storm&&a!=='allergy')caps.push([15,'storm']);
 if(f.alert&&a!=='allergy')caps.push([f.alert>=3?8:f.alert===2?25:55,'alert']);   // vermelho / laranja / amarelo
 let sum=0;for(const k in p)sum+=p[k];
 let s=skyClamp(Math.round(100-sum),0,100),lim=100,lk='';
 for(const x of caps)if(x[0]<lim){lim=x[0];lk=x[1]}
 if(s>lim){p[lk]=(p[lk]||0)+(s-lim);s=lim}                                     // o corte fica atribuído ao fator que o causou
 return{s,p};
}
/* H: {time,t,pop,code,day,wind,gust,rh,dp [,cc,prec,at]}; ctx: {today,nowIdx,sr[],ss[],pol[],aqi,[aqiDay[]],allergy,sea,warns,off}; d = 0..6
   O dia pontua-se pelas horas ÚTEIS (luz do dia nas atividades ao ar livre; noite escura nas estrelas) e mistura a melhor janela com a média. */
const SKY_WIN={run:2,bike:2,hike:3,surf:2,allergy:2,photo:1,stars:3};
const SKY_BLEND={run:.6,bike:.6,hike:.6,surf:.6,photo:.8,stars:.7,allergy:.3};      // peso da melhor janela (o resto é a média do dia)
const SKY_CONF=[.96,.92,.86,.78,.70,.62,.55];                                       // confiança da previsão por dias de antecedência
function skyDay(a,H,d,ctx){
 const dates=[];for(const x of H.time){const k=x.slice(0,10);if(dates[dates.length-1]!==k)dates.push(k)}
 const t0=Math.max(0,dates.indexOf(ctx.today)),di=t0+d,date=dates[di];if(!date)return null;
 const pick=(arr,j)=>arr&&arr[j]!=null&&isFinite(arr[j])?arr[j]:null;
 const sunAt=k=>[ctx.sr&&ctx.sr[k]?skyMin(ctx.sr[k]):null,ctx.ss&&ctx.ss[k]?skyMin(ctx.ss[k]):null];
 const [sr,ss]=sunAt(d),now=ctx.nowIdx||0,idx=[];
 if(a==='stars'){                                  // a noite de d vai do pôr do sol de d ao nascer do sol de d+1
  const cur=d===0&&H.time[now]&&H.time[now].slice(0,10)===date&&+H.time[now].slice(11,13)<12&&!H.day[now];
  const lo=cur?H.time[now]:date+'T12:00',hi=cur?date+'T12:00':(dates[di+1]?dates[di+1]+'T12:00':'9999');
  for(let j=0;j<H.time.length;j++)if(H.time[j]>=lo&&H.time[j]<hi&&!H.day[j]&&(d>0||j>=now))idx.push(j);
 }else for(let j=0;j<H.time.length;j++)if(H.time[j].slice(0,10)===date&&(d>0||j>=now))idx.push(j);
 const moon0=skyMoon(date),pol=ctx.pol&&ctx.pol[d]!=null?ctx.pol[d]:null;
 /* qualidade do ar: previsão por dia se existir; senão o valor de hoje, que só se mantém (a 60 %) amanhã e depois deixa de valer */
 const aq=ctx.aqiDay&&ctx.aqiDay[d]!=null?ctx.aqiDay[d]:d===0?ctx.aqi:d===1&&ctx.aqi!=null?ctx.aqi*.6:null;
 const over=a!=='stars'&&a!=='allergy'&&d===0&&!idx.some(j=>H.day[j]);
 const rows=[];
 for(const j of idx){
  const tm=H.time[j],hr=+tm.slice(11,13),day=!!H.day[j];
  if(H.t[j]==null)continue;
  if((a==='run'||a==='bike'||a==='hike'||a==='surf')&&(hr<6||hr>=22))continue;
  const gold=ss!=null&&sr!=null&&(hr===Math.floor((ss-25)/60)||hr===Math.floor((sr+20)/60));
  let wh=null,wp=null,moon=moon0,mu=null,tw=0;
  if(a==='surf'&&ctx.sea){const k=ctx.sea.idx[tm];if(k!=null){wh=ctx.sea.wh[k];wp=ctx.sea.wp[k]}}
  if(a==='stars'){
   const k=dates.indexOf(tm.slice(0,10))-t0,[rs,rss]=sunAt(k),mid=hr*60+30,ms=Date.parse(tm+':00Z'),noon=rs!=null&&rss!=null?(rs+rss)/2:720;
   moon=skyIllum(skyAge(ms));mu=skyMoonUp(ms,(mid-noon)/60+12);
   const m=hr>=12?(rss!=null?mid-rss:null):(rs!=null?rs-mid:null);
   tw=m==null||m>=90?0:1-skyClamp(m,0,90)/90;
  }
  const alert=skyAlertAt(ctx,d,tm);
  const r=skyHour(a,{t:H.t[j],pop:H.pop[j],code:H.code[j],day,wind:H.wind[j],gust:H.gust[j],rh:H.rh[j],dp:H.dp[j],hr,aqi:aq,a0:d===0,pol,allergy:ctx.allergy,moon,mu,tw,gold,wh,wp,alert,cc:pick(H.cc,j),prec:pick(H.prec,j),at:pick(H.at,j)});
  if(r&&!(a==='photo'&&!gold)&&!(a==='allergy'&&!day))rows.push({j,hr,day,r});
 }
 if(!rows.length)return{a,d,date,s:null,over};
 const dayOnly=a==='run'||a==='bike'||a==='hike'||a==='surf';
 let use=dayOnly?rows.filter(x=>x.day):rows;if(!use.length)use=rows;               // a noite não entra na nota do dia (só no gráfico hora a hora)
 const W=SKY_WIN[a];let best=null;
 for(let i=0;i<use.length;i++){                                                    // janelas de horas CONSECUTIVAS
  const win=[use[i]];for(let k=i+1;k<use.length&&win.length<W&&use[k].j===win[win.length-1].j+1;k++)win.push(use[k]);
  if(win.length<Math.min(W,use.length))continue;
  const avg=win.reduce((x,y)=>x+y.r.s,0)/win.length;
  if(!best||avg>best.avg)best={avg,win};
 }
 if(!best)for(const x of use)if(!best||x.r.s>best.avg)best={avg:x.r.s,win:[x]};
 const BL=SKY_BLEND[a],mean=use.reduce((x,y)=>x+y.r.s,0)/use.length;
 const s=Math.round(BL*best.avg+(1-BL)*mean);
 const avgP=rs=>{const o={};for(const x of rs)for(const k in x.r.p)o[k]=(o[k]||0)+x.r.p[k]/rs.length;return o};
 const pm=avgP(use),pw=avgP(best.win),p={};                                         // razões pesadas como a nota: somam ≈ 100−s
 for(const k of new Set([...Object.keys(pm),...Object.keys(pw)]))p[k]=BL*(pw[k]||0)+(1-BL)*(pm[k]||0);
 const why=Object.entries(p).filter(e=>e[1]>=5).sort((x,y)=>y[1]-x[1]).slice(0,3).map(e=>e[0]);
 const pos=[];
 if(a==='run'||a==='bike'||a==='hike'){
  if(!p.cold&&!p.hot)pos.push('temp');if((p.rain||0)<8)pos.push('dry');if((p.wind||0)<3)pos.push('calm');if(aq!=null&&(p.air||0)<2)pos.push('air');
 }else if(a==='allergy'){if(pol===0)pos.push('pol');if(aq!=null&&(p.air||0)<2)pos.push('air');if((p.rain||0)<8&&pol==null)pos.push('dry')}
 else if(a==='photo'){if(!p.cloud&&!p.rain&&!p.storm)pos.push('sky')}
 else if(a==='surf'){if(!p.small&&!p.big&&!p.short)pos.push('waves');if(!p.wind)pos.push('calm')}
 else if(a==='stars'){if(!p.cloud&&!p.daylight&&!p.moon)pos.push('dark')}
 const h0=best.win[0],h1=best.win[best.win.length-1];
 let win;
 if(a==='photo'&&ss!=null&&sr!=null)win=h0.hr===Math.floor((sr+20)/60)?[skyHM(sr),skyHM(sr+45)]:[skyHM(ss-45),skyHM(ss)];   // nascer OU pôr do sol, conforme o melhor
 else win=[String(h0.hr).padStart(2,'0')+':00',String((h1.hr+1)%24).padStart(2,'0')+':00'];
 const pts={};for(const k of why)pts[k]=Math.round(p[k]);
 /* confiança: cai com os dias de antecedência e quando a chuva está "50/50" na melhor janela */
 const unc=best.win.reduce((x,y)=>{const q=skyClamp((H.pop[y.j]||0)/100,0,1);return x+4*q*(1-q)},0)/best.win.length;
 const conf=+(SKY_CONF[Math.min(d,6)]*(1-.12*unc)).toFixed(2),sp=Math.round((1-conf)*30);
 return{a,d,date,s,win,t:H.t[h0.j],pop:H.pop[h0.j],why:why.filter(k=>!(s>=90)),pts,pos:pos.slice(0,2),over,pol,hrs:rows.map(x=>[x.hr,x.r.s]),
  best:Math.round(best.avg),cov:use.length,conf,rng:[Math.max(0,s-sp),Math.min(100,s+sp)]};
}

/* 'AAAA-MM-DDTHH:MM' está na hora do local; com utc_offset_seconds convertemos para UTC (antes lia-se na hora do navegador e os avisos desfasavam para quem vê de outro fuso) */
function skyTs(time,off){return off!=null&&isFinite(off)?Date.parse(time.slice(0,16)+':00Z')-off*1000:Date.parse(time)}
