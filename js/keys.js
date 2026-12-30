/* SkyLab · keys.js — API keys and usage page (#keys). */
(()=>{
const URL_KEYS='https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/api/keys';
const el=(tag,cls,...kids)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids);return n;};
const btn=(cls,text,fn)=>{const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;};
let page,fresh='';

async function call(method,query='',body){
  const r=await fetch(URL_KEYS+query,{method,headers:{Authorization:'Bearer '+currentToken,'Content-Type':'application/json'},
    body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(r.status===401?T2('Your session has ended. Sign in again.','A sessão terminou. Inicia sessão de novo.'):d.error||'HTTP '+r.status);
  return d;
}
const lastDays=n=>Array.from({length:n},(_,i)=>new Date(Date.now()-(n-1-i)*864e5).toISOString().slice(0,10));
const stat=(label,value)=>el('div','ky-stat',el('span','',label),el('b','',String(value)));

function keyCard(k){
  const usage=new Map((k.usage||[]).map(u=>[u.day,u]));
  const month=lastDays(30).map(d=>usage.get(d)||{requests:0,errors:0});
  const two=lastDays(14),max=Math.max(1,...two.map(d=>usage.get(d)?.requests||0));
  const bars=el('div','ky-bars',...two.map(d=>{const i=el('i'),n=usage.get(d)?.requests||0;i.style.height=Math.max(4,n/max*100)+'%';i.title=d+': '+n;return i;}));
  const used=[...usage.keys()].sort().pop();
  const del=btn('ky-revoke',T2('Revoke','Revogar'),async()=>{
    if(!del.dataset.sure){del.dataset.sure=1;del.textContent=T2('Confirm revoke','Confirmar');return;}
    del.disabled=true;
    try{await call('DELETE','?id='+encodeURIComponent(k.id));fresh='';load();}
    catch(e){del.disabled=false;del.textContent=e.message;}
  });
  return el('article','ky-card',
    el('header','',el('div','',el('h2','',k.name),el('code','','sky_••••'+k.hint)),del),
    el('div','ky-stats',
      stat(T2('Today','Hoje'),usage.get(two[13])?.requests||0),
      stat(T2('30 days','30 dias'),month.reduce((s,d)=>s+d.requests,0)),
      stat(T2('Errors (30 days)','Erros (30 dias)'),month.reduce((s,d)=>s+d.errors,0)),
      stat(T2('Last used','Último uso'),used||'—')),
    bars,
    el('small','',T2('Created ','Criada a ')+String(k.created_at).slice(0,10)+T2(' · last 14 days, UTC',' · últimos 14 dias, UTC')));
}

async function load(){
  const body=page.querySelector('.ky-body');
  if(!currentToken){body.replaceChildren(el('p','',T2('Sign in to manage your API keys.','Inicia sessão para gerir as tuas chaves de API.')));return;}
  body.replaceChildren(el('p','',T2('Loading…','A carregar…')));
  try{
    const {keys=[],max=3}=await call('GET');
    const input=el('input');input.maxLength=40;input.placeholder=T2('Key name','Nome da chave');input.setAttribute('aria-label',input.placeholder);
    const msg=el('p','ky-msg');msg.setAttribute('role','status');
    const add=btn('ky-add',T2('Create key','Criar chave'),async()=>{
      add.disabled=true;
      try{fresh=(await call('POST','',{name:input.value})).key;load();}
      catch(e){msg.textContent=e.message;add.disabled=false;}
    });
    add.disabled=keys.length>=max;
    const parts=[el('div','ky-new',input,add),msg,el('p','ky-count',keys.length+' / '+max+T2(' keys in use',' chaves em uso'))];
    if(fresh){
      const copy=btn('ky-add',T2('Copy','Copiar'),async()=>{try{await navigator.clipboard.writeText(fresh);copy.textContent=T2('Copied','Copiada');}catch{copy.textContent=T2('Select and copy it','Seleciona e copia');}});
      parts.push(el('div','ky-fresh',el('b','',T2('Copy it now. It will not be shown again.','Copia já. Não volta a ser mostrada.')),el('code','',fresh),copy));
    }
    parts.push(...(keys.length?keys.map(keyCard):[el('p','',T2('No keys yet.','Ainda não tens chaves.'))]));
    body.replaceChildren(...parts);
  }catch(e){body.replaceChildren(el('p','',e.message),btn('ky-add',T2('Try again','Tentar de novo'),load));}
}

function sync(){
  const open=location.hash==='#keys';
  document.documentElement.classList.toggle('ky-open',open);
  if(!open){fresh='';page?.remove();page=null;return;}
  if(page)return;
  const back=btn('ky-back',T2('← Back','← Voltar'),()=>{history.pushState(null,'',location.pathname+location.search);sync();});
  const docs=el('a','',T2('API documentation','Documentação da API'));docs.href='api.html';
  page=el('div','',el('div','ky-wrap',back,el('h1','',T2('API keys','Chaves de API')),docs,el('div','ky-body')));
  page.id='keysPage';page.setAttribute('role','dialog');page.setAttribute('aria-modal','true');
  document.body.append(page);back.focus({preventScroll:true});load();
}
addEventListener('hashchange',sync);addEventListener('popstate',sync);
document.addEventListener('click',e=>{
  if(!e.target.closest?.('[data-keys-open]'))return;
  if(typeof authClose==='function')authClose();
  location.hash='keys';
});
addEventListener('DOMContentLoaded',sync);
})();

/* "'Tis in my memory lock'd,
   And you yourself shall keep the key of it." — William Shakespeare, Hamlet, Act 1, Scene 3 */
