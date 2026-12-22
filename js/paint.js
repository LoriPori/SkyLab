/* Skylab · paint.js — instant first paint: the static hero in index.html is already on screen;
   if this device has a saved city, replace it with the cached forecast (or the early /boot reply)
   before the app scripts finish downloading. render()/landing() overwrite #main as usual. */
(function(){
  'use strict';
  var main=document.getElementById('main');
  if(!main)return;
  function g(k){try{var v=localStorage.getItem(k);return v==null?null:JSON.parse(v)}catch(e){return null}}
  var lang=g('lang')||((navigator.language||'').toLowerCase().indexOf('pt')===0?'pt':'en');
  var pt=lang==='pt';
  var skel=main.querySelector('.boot-land');
  if(skel&&pt){
    var h=skel.querySelector('h1'),p=skel.querySelector('p');
    if(h)h.innerHTML='O céu,<br><em>explicado.</em>';
    if(p)p.textContent='O tempo é a história. A ciência explica porquê.';
  }
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  var COND={0:['Clear sky','Céu limpo'],1:['Mostly clear','Quase limpo'],2:['Partly cloudy','Parcialmente nublado'],3:['Overcast','Encoberto'],45:['Fog','Nevoeiro'],48:['Freezing fog','Nevoeiro gelado'],51:['Light drizzle','Chuvisco fraco'],53:['Drizzle','Chuvisco'],55:['Heavy drizzle','Chuvisco forte'],56:['Freezing drizzle','Chuvisco gelado'],57:['Freezing drizzle','Chuvisco gelado'],61:['Light rain','Chuva fraca'],63:['Rain','Chuva'],65:['Heavy rain','Chuva forte'],66:['Freezing rain','Chuva gelada'],67:['Freezing rain','Chuva gelada'],71:['Light snow','Neve fraca'],73:['Snow','Neve'],75:['Heavy snow','Neve forte'],77:['Snow grains','Grãos de neve'],80:['Rain showers','Aguaceiros'],81:['Rain showers','Aguaceiros'],82:['Violent showers','Aguaceiros fortes'],85:['Snow showers','Aguaceiros de neve'],86:['Snow showers','Aguaceiros de neve'],95:['Thunderstorm','Trovoada'],96:['Thunderstorm with hail','Trovoada com granizo'],99:['Thunderstorm with hail','Trovoada com granizo']};
  function paint(place,data){
    if(!main.querySelector('.boot-skel')||!data||!data.current)return;
    var c=data.current,unit=g('unitPick')||(pt?'c':'f');
    var t=Math.round(unit==='c'?c.temperature_2m:c.temperature_2m*9/5+32);
    var cond=COND[c.weather_code]||['',''];
    main.innerHTML='<section class="boot-skel boot-wx" aria-label="'+esc(place.name)+'">'
      +'<div class="bs-brand"><i></i>SkyLab</div>'
      +'<div class="bw-place">'+esc(place.name||'')+'</div>'
      +(place.sub?'<div class="bw-sub">'+esc(place.sub)+'</div>':'')
      +'<div class="bw-temp">'+t+'<sup>°</sup></div>'
      +'<div class="bw-cond">'+esc(cond[pt?1:0])+'</div>'
      +'<div class="bw-note">'+(pt?'A carregar a previsão…':'Loading your forecast…')+'</div>'
      +'</section>';
  }
  try{
    if(/^#p=/.test(location.hash))return;
    var place=g('place');
    if(!place||!isFinite(place.lat)||!isFinite(place.lon))return;
    var wx=g('skylab_lastwx');
    if(wx&&wx.data&&wx.data.current&&wx.place&&Math.abs(wx.place.lat-place.lat)<.01&&Math.abs(wx.place.lon-place.lon)<.01){
      paint({name:wx.place.name||place.name,sub:wx.place.sub||place.sub},wx.data);
      return;
    }
    var bt=window.__skyBoot;
    if(bt&&bt.key===place.lat+','+place.lon&&bt.p&&typeof bt.p.then==='function'){
      bt.p.then(function(j){
        if(j&&j.data&&j.data.current&&main.querySelector('.boot-skel')){
          var p2={name:(j.rev&&j.rev.name)||place.name,sub:(j.rev&&j.rev.sub)||place.sub||''};
          paint(p2,j.data);
        }
      }).catch(function(){});
    }
  }catch(e){}
})();
