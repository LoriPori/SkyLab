const C='skylab-v60';   // sobe sempre que mudares index.html / styles.css / js/: apaga a cache antiga no 'activate'
const KEEP=/^skylab-atmos/;   // cache dos tiles GFS (gerida pelo js/atmos.js, não pelo SW): nunca a apagues aqui
/* Critical shell precached on install; every other same-origin static asset is cached on first use. */
const SHELL=['./','index.html','styles.css','landing.css','terminal-deck.css','early.js','js/core.js','js/crdt.js','js/theme.js','js/i18n.js','js/data.js','js/forecast.js','js/landing.js','js/warnings.js','js/account.js','js/start.js','js/nowcast_worker.js','js/nowcast_wasm.wasm','js/wind_wasm.wasm','fonts/schibsted-grotesk.woff2'];
self.addEventListener('install',e=>{
 self.skipWaiting();
 e.waitUntil(caches.open(C).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))));
});
self.addEventListener('activate',e=>e.waitUntil(
  caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&!KEEP.test(k)).map(k=>caches.delete(k)))).then(()=>clients.claim())
));
const isHtmlRequest=(req,u)=>req.mode==='navigate'||/\.html?$/i.test(u.pathname)||u.pathname.endsWith('/')||u.pathname.endsWith('/photoday/manifest.json');
/* Seasonal assets change often; keep them fresh so a pushed xmas update isn't stuck behind the cache. */
const isSeasonal=u=>/\/xmas\.(js|css)$/i.test(u.pathname);
/* API docs page + its CSS/JS must always come from the same deploy (api.html is network-first). */
const isApiAsset=u=>/\/api-(?:docs|i18n)\.js$|\/css\/api\.css$/.test(u.pathname);
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin)return; // never cache weather, radar or pollen
 /* HTML + the daily photo manifest stay fresh (network-first, cached copy as offline fallback). */
 /* cache:'no-store' bypasses GitHub Pages' 10-min HTTP cache: a freshly deployed index.html must never pair with assets from another deployment */
 if(isHtmlRequest(e.request,u)||isSeasonal(u)||isApiAsset(u)){
  const isPage=e.request.mode==='navigate'||u.pathname.endsWith('/')||/\.html?$/i.test(u.pathname);
  e.respondWith(fetch(e.request,{cache:'no-store'}).then(r=>{
    if(r.ok&&r.status===200){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp)).catch(()=>{})}
    return r;
   }).catch(async()=>{
    const hit=await caches.match(e.request);
    if(hit) return hit;
    if(isPage) return (await caches.match('index.html'))||Response.error();
    return (await caches.match(e.request,{ignoreSearch:true}))||Response.error();
   }));
  return;
 }
 /* Versioned static assets (JS, CSS, fonts, images, icons) are served cache-first. */
 e.respondWith(caches.match(e.request).then(hit=>{
   if(hit) return hit;
   return fetch(e.request).then(r=>{
     if(r.ok&&r.status===200){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp)).catch(()=>{})}
     return r;
   });
  }));
});

/* ---- notificações push ---- */
self.addEventListener('push',e=>{
  let d={};try{d=e.data?e.data.json():{}}catch(_){}
  e.waitUntil(self.registration.showNotification(d.title||'Skylab',{
    body:d.body||'',icon:'icon-web.png',badge:'icon-web.png',
    tag:d.tag||'skylab-weather',data:{url:d.url||'./'}
  }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  let target;
  try{
    target=new URL((e.notification.data&&e.notification.data.url)||'./',location.href);
    if(target.origin!==location.origin) target=new URL('./',location.href);
  }catch(_){ target=new URL('./',location.href); }   // só abre páginas do próprio site
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async list=>{
    const client=list.find(c=>'focus' in c);
    if(client){
      if('navigate' in client){
        try{
          const navigated=await client.navigate(target.href);
          if(navigated)return navigated.focus();
        }catch(_){}
      }
      return client.focus();
    }
    return clients.openWindow(target.href);
  }));
});
