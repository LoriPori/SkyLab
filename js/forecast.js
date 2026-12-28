/* Skylab · forecast.js — SkyLab Forecast landing section (Phase 4, stations only).
   Shows the next two days at 19 Portuguese stations (GFS + 30-day same-hour bias),
   the 30-day error against GFS and a daily MAE chart. Data: /fc/latest and /fc/scores
   on the worker, falling back to the public Supabase bucket. Failure is a normal state. */
const FC_WORKER='https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/fc';
const FC_BUCKET='https://pxwlmgzepmgjccecjkkf.supabase.co/storage/v1/object/public/gfs/fc';
const FC_CACHE_KEY='lxForecastCache', FC_TTL=10*60e3, FC_DEFAULT_STATION='POI0000LPMT';

/* ---- formatting (unit-aware: T() converts absolute °C, differences only scale) ---- */
function fcDec(v,d=1){const s=(+v).toFixed(d);return LANG==='pt'?s.replace('.',','):s}
function fcAbs(c){return fcDec(unit=='c'?c:c*9/5+32,1)+'°'}
function fcDT(c){const v=unit=='c'?c:c*9/5,a=Math.abs(v),s=fcDec(a,1)+' '+deg();return a<.05?s:(v>0?'+':'-')+s}
function fcDate(iso){return new Date(iso+'T12:00:00Z').toLocaleDateString(LOC(),{weekday:'short',day:'numeric',month:'short'})}
function fcShort(iso){return new Date(iso+'T12:00:00Z').toLocaleDateString(LOC(),{day:'numeric',month:'short'})}
function fcDay(iso,days){const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}

/* ---- pure data shaping (no DOM; covered by tools/test-forecast-ui.mjs) ---- */
function fcDayMeans(latest){
  const byId=new Map();
  for(const row of (latest&&latest.stations)||[]){
    let s=byId.get(row.id);
    if(!s){s={id:row.id,name:row.name,lead:{}};byId.set(row.id,s)}
    const c=s.lead[row.lead]||(s.lead[row.lead]={gfs:0,temp:0,bias:0,n:0,fb:0,date:''});
    const g=+row.gfs,t=+row.temp;
    if(!isFinite(g)||!isFinite(t))continue;
    c.gfs+=g;c.temp+=t;c.n++;c.date=String(row.valid_time||'').slice(0,10);
    if(row.fallback)c.fb++;else c.bias+=(+row.bias||0);
  }
  return [...byId.values()].map(s=>{
    for(const k of Object.keys(s.lead)){
      const c=s.lead[k];
      c.gfs=c.n?c.gfs/c.n:0;c.temp=c.n?c.temp/c.n:0;
      c.bias=c.n>c.fb?c.bias/(c.n-c.fb):null;
    }
    return s;
  }).sort((a,b)=>a.name.localeCompare(b.name,'pt'));
}
function fcSeries(scores,lead){
  return ((scores&&scores.daily)||[])
    .filter(r=>r.lead===lead&&r.mae_gfs!=null&&r.mae_skylab!=null&&isFinite(r.mae_gfs)&&isFinite(r.mae_skylab))
    .sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0)
    .map(r=>({date:r.date,gfs:+r.mae_gfs,sky:+r.mae_skylab}));
}
function fcStale(latest,now){
  if(!latest||!latest.issue)return true;
  const issue=Date.parse(latest.issue+'T00:00:00Z');
  if(!isFinite(issue))return true;
  const d=new Date(now||Date.now());
  const today=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
  return today-issue>1.5*864e5;
}
function fcChartSVG(series){
  const W=640,H=230,L=40,R=12,T=14,B=28,pw=W-L-R,ph=H-T-B;
  const ts=series.map(p=>Date.parse(p.date+'T00:00:00Z')),t0=ts[0],t1=ts[ts.length-1];
  const vals=series.flatMap(p=>[p.gfs,p.sky]);
  const lo=Math.min(...vals),hi=Math.max(...vals);
  const pad=Math.max(.04,(hi-lo)*.18),y0=Math.max(0,lo-pad),y1=hi+pad;
  const x=t=>t1===t0?L+pw/2:L+(t-t0)/(t1-t0)*pw;
  const y=v=>T+(y1-v)/(y1-y0)*ph;
  const cv=v=>unit=='c'?v:v*9/5;
  const grid=[y0,(y0+y1)/2,y1].map(v=>`<line class="grid" x1="${L}" x2="${W-R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L-7}" y="${(y(v)+3.5).toFixed(1)}" text-anchor="end">${fcDec(cv(v),1)}</text>`).join('');
  const path=k=>series.map((p,i)=>`${i?'L':'M'}${x(ts[i]).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');
  const dots=k=>series.length<=45?series.map((p,i)=>`<circle cx="${x(ts[i]).toFixed(1)}" cy="${y(p[k]).toFixed(1)}" r="${k==='sky'?2.4:1.8}"/>`).join(''):'';
  const xt=[0,series.length-1].filter((v,i,a)=>a.indexOf(v)===i).map(i=>`<text x="${x(ts[i]).toFixed(1)}" y="${H-8}" text-anchor="${i===0?'start':'end'}">${fcShort(series[i].date)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escH(T2('Daily mean absolute error, GFS and SkyLab, '+deg(),'Erro absoluto médio diário, GFS e SkyLab, '+deg()))}">${grid}<path class="gfs" d="${path('gfs')}"/><path class="sky" d="${path('sky')}"/><g fill="#8a958e">${dots('gfs')}</g><g fill="#236c61">${dots('sky')}</g>${xt}</svg>`;
}

/* ---- static section markup ---- */
function lxFcSection(){
  const day=(lead,en,pt)=>`<article class="lx-fc-day" data-fc-lead="${lead}"><p class="lx-fc-day-h"><span>${T2(en,pt)}</span><small data-fc-date></small></p><strong class="lx-fc-temp" data-fc-temp>—</strong><dl><div><dt>GFS</dt><dd data-fc-gfs>—</dd></div><div><dt>${T2('CORRECTION','CORREÇÃO')}</dt><dd data-fc-bias>—</dd></div></dl><small class="lx-fc-fallback" data-fc-note></small></article>`;
  return `<section class="lx-fc lx-section" id="lxForecast" aria-labelledby="lxFcTitle" data-state="loading">
   <div class="lx-fc-inner">
    <div class="lx-fc-copy">
     <p class="lx-overline">${T2('SKYLAB FORECAST · STATION TRIAL','SKYLAB FORECAST · TESTE EM ESTAÇÕES')}</p>
     <h2 id="lxFcTitle">${T2('A small correction to the global model.','Uma pequena correção ao modelo global.')}</h2>
     <p class="lx-fc-lede">${T2('GFS gives a temperature for each place. At 19 Portuguese stations we add the average error the model has made there, for that hour, over the last 30 days — then check every saved forecast against what was actually measured.','O GFS dá uma temperatura para cada lugar. Em 19 estações portuguesas somamos o erro médio que o modelo aí cometeu, para aquela hora, nos últimos 30 dias — e depois comparamos cada previsão guardada com o que foi realmente medido.')}</p>
     <div class="lx-fc-pick"><label for="lxFcStation">${T2('STATION','ESTAÇÃO')}</label><select id="lxFcStation" class="lx-fc-select" aria-label="${T2('Station','Estação')}"></select></div>
     <div class="lx-fc-days">${day(1,'TOMORROW · 24 h','AMANHÃ · 24 h')}${day(2,'DAY AFTER · 48 h','DEPOIS DE AMANHÃ · 48 h')}</div>
    </div>
    <div class="lx-fc-score">
     <p class="lx-fc-kicker">${T2('LAST 30 DAYS · ERROR AGAINST GFS','ÚLTIMOS 30 DIAS · ERRO FACE AO GFS')}</p>
     <p class="lx-fc-skill" id="lxFcSkill">—<small id="lxFcSkillSub">${T2('Loading the last 30 days…','A carregar os últimos 30 dias…')}</small></p>
     <div class="lx-fc-chart" id="lxFcChart"></div>
     <div class="lx-fc-legend"><span class="sky"><i></i>SkyLab</span><span class="gfs"><i></i>GFS</span></div>
     <p class="lx-fc-foot" id="lxFcFoot">${T2('Daily mean absolute error at the 19 stations, 24 h ahead. Lower is better.','Erro absoluto médio diário nas 19 estações, com 24 h de antecedência. Mais baixo é melhor.')}</p>
    </div>
    <p class="lx-fc-note">${T2('Forecasts are issued once a day and saved before their hour arrives; observations come from NOAA GHCNh about three days later. The map stays GFS-only while the correction is tested at stations.','As previsões são emitidas uma vez por dia e guardadas antes de chegar a hora; as observações vêm da NOAA GHCNh cerca de três dias depois. O mapa fica só com GFS enquanto a correção é testada em estações.')}</p>
   </div>
  </section>`;
}

/* ---- painting ---- */
function lxFcPaintDays(sec,stations,stale){
  const sel=$('#lxFcStation',sec),id=sel?sel.value:'';
  const s=stations.find(x=>x.id===id)||stations[0];
  for(const lead of [1,2]){
    const card=$(`[data-fc-lead="${lead}"]`,sec);if(!card)continue;
    const c=s&&s.lead[lead];
    const set=(q,t)=>{const el=$(q,card);if(el)el.textContent=t};
    set('[data-fc-date]',c&&c.date?fcDate(c.date):'');
    set('[data-fc-temp]',c?fcAbs(stale?c.gfs:c.temp):'—');
    set('[data-fc-gfs]',c?fcAbs(c.gfs):'—');
    set('[data-fc-bias]',!c||stale||c.bias==null?'—':fcDT(c.bias));
    set('[data-fc-note]',!c?'':stale?T2('No fresh forecast today — showing GFS only.','Sem previsão nova hoje — mostrando apenas o GFS.')
      :c.fb>0?T2(c.fb+' of '+c.n+' hours fall back to raw GFS',c.fb+' de '+c.n+' horas ficam em GFS puro')
      :T2('Corrected at every hour','Corrigida em todas as horas'));
  }
}
function lxFcPaintScores(sec,scores,latest){
  const skill=$('#lxFcSkill',sec),chart=$('#lxFcChart',sec),foot=$('#lxFcFoot',sec);
  const o1=scores&&scores.overall&&scores.overall.lead1,o2=scores&&scores.overall&&scores.overall.lead2;
  const cv=v=>unit=='c'?v:v*9/5;
  if(o1&&isFinite(o1.mae_gfs)&&isFinite(o1.mae_skylab)&&o1.mae_gfs>0){
    const pct=Math.round((1-o1.mae_skylab/o1.mae_gfs)*100);
    const head=pct>=0?T2(pct+'% lower error than GFS',pct+'% menos erro que o GFS'):T2(Math.abs(pct)+'% higher error than GFS',Math.abs(pct)+'% mais erro que o GFS');
    let sub=T2('24 h · '+fcDec(cv(o1.mae_skylab),2)+' '+deg()+' vs '+fcDec(cv(o1.mae_gfs),2)+' '+deg()+' · '+o1.n+' hours','24 h · '+fcDec(cv(o1.mae_skylab),2)+' '+deg()+' vs '+fcDec(cv(o1.mae_gfs),2)+' '+deg()+' · '+o1.n+' horas');
    if(o2&&isFinite(o2.mae_gfs)&&o2.mae_gfs>0){
      const p2=Math.round((1-o2.mae_skylab/o2.mae_gfs)*100);
      sub+=T2(' · 48 h '+p2+'%',' · 48 h '+p2+'%');
    }
    if(skill)skill.innerHTML=escH(head)+'<small>'+escH(sub)+'</small>';
    const series=fcSeries(scores,1);
    sec.dataset.scored=series.length?'1':'0';
    if(chart){if(series.length){chart.removeAttribute('data-empty');chart.innerHTML=fcChartSVG(series)}else{chart.dataset.empty='1';chart.innerHTML=lxFcChartEmpty(scores)}}
    if(foot)foot.textContent=T2('Daily mean absolute error at the 19 stations, 24 h ahead. Lower is better.','Erro absoluto médio diário nas 19 estações, com 24 h de antecedência. Mais baixo é melhor.');
  }else{
    const first=latest&&latest.issue?fcDate(fcDay(latest.issue,4)):'';
    if(skill)skill.innerHTML=escH(T2('Not scored yet','Ainda sem pontuação'))+'<small>'+escH(first?T2('Observations arrive about three days late. The first comparison appears on '+first+'.','As observações chegam com cerca de três dias de atraso. A primeira comparação aparece a '+first+'.'):T2('Observations arrive about three days late; the first comparison appears a few days after the first issue.','As observações chegam com cerca de três dias de atraso; a primeira comparação aparece alguns dias depois da primeira emissão.'))+'</small>';
    sec.dataset.scored='0';
    if(chart){chart.dataset.empty='1';chart.innerHTML=lxFcChartEmpty(scores)}
    if(foot)foot.textContent=T2('Daily mean absolute error at the 19 stations, 24 h ahead. Lower is better.','Erro absoluto médio diário nas 19 estações, com 24 h de antecedência. Mais baixo é melhor.');
  }
}
function lxFcChartEmpty(scores){
  const scored=scores&&scores.scored_until?T2('Scored to '+fcShort(scores.scored_until)+'.','Pontuado até '+fcShort(scores.scored_until)+'.'):'';
  return '<p class="lx-fc-empty">'+escH(T2('No scored days yet. Scoring starts three days after each issue, one point per day.','Ainda não há dias pontuados. A pontuação começa três dias depois de cada emissão, um ponto por dia.'))+(scored?' '+escH(scored):'')+'</p>';
}
function lxFcPaint(sec,latest,scores,source){
  if(!sec)return;
  const stations=fcDayMeans(latest),stale=fcStale(latest);
  const sel=$('#lxFcStation',sec);
  if(sel){
    const keep=sel.value||lsGet('lxFcStation')||FC_DEFAULT_STATION;
    sel.innerHTML=stations.map(s=>`<option value="${escH(s.id)}">${escH(s.name)}</option>`).join('');
    sel.value=stations.some(s=>s.id===keep)?keep:(stations[0]?stations[0].id:'');
    sel.onchange=()=>{lsSet('lxFcStation',sel.value);lxFcPaintDays(sec,stations,stale)};
  }
  sec.dataset.state=stale?'stale':(source==='cached'?'cached':'live');
  lxFcPaintDays(sec,stations,stale);
  lxFcPaintScores(sec,scores,latest);
}
function lxFcPaintError(sec){
  if(!sec)return;
  sec.dataset.state='error';
  const skill=$('#lxFcSkill',sec),chart=$('#lxFcChart',sec);
  if(skill)skill.innerHTML=escH(T2('Forecast unavailable','Previsão indisponível'))+'<small>'+escH(T2('The forecast file could not be loaded right now. GFS forecasts elsewhere on Skylab are unaffected.','Não foi possível carregar o ficheiro da previsão agora. As previsões GFS no resto do Skylab não são afetadas.'))+'</small>';
  if(chart)chart.innerHTML='<p class="lx-fc-empty">'+escH(T2('No chart until the forecast is reachable.','Sem gráfico enquanto a previsão não estiver acessível.'))+'</p>';
}

/* ---- loading (worker first, public bucket second, localStorage cache for instant repaint) ---- */
let lxFcToken=0,lxFcBusy=null;
async function lxFcGet(path){
  let err;
  for(const base of [FC_WORKER,FC_BUCKET]){
    try{const r=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}catch(e){err=e}
  }
  throw err;
}
function lxFcLoad(sec,force){
  if(!sec)return Promise.resolve();
  const cache=lsGet(FC_CACHE_KEY);
  if(!force&&cache&&cache.latest&&Date.now()-cache.t<FC_TTL)return Promise.resolve();
  if(lxFcBusy)return lxFcBusy;
  const token=++lxFcToken;
  lxFcBusy=(async()=>{
    try{
      const [latest,scores]=await Promise.all([lxFcGet('/latest.json'),lxFcGet('/scores.json').catch(()=>null)]);
      if(token!==lxFcToken||!sec.isConnected)return;
      lsSet(FC_CACHE_KEY,{t:Date.now(),latest,scores});
      lxFcPaint(sec,latest,scores,'live');
    }catch(e){
      if(token!==lxFcToken||!sec.isConnected)return;
      const old=lsGet(FC_CACHE_KEY);
      if(old&&old.latest)lxFcPaint(sec,old.latest,old.scores||null,'cached');else lxFcPaintError(sec);
    }finally{lxFcBusy=null}
  })();
  return lxFcBusy;
}
function lxFcMount(root){
  const sec=$('#lxForecast',root||document);
  if(!sec)return;
  const cache=lsGet(FC_CACHE_KEY);
  if(cache&&cache.latest)lxFcPaint(sec,cache.latest,cache.scores||null,'cached');
  lxFcLoad(sec,false);
}
