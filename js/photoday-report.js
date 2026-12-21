/* Skylab · photoday-report.js — report modal → photoday-report Edge Function. */
(function(){
  'use strict';
  const EDGE = window.SKYLAB_PHOTODAY_EDGE || 'https://pxwlmgzepmgjccecjkkf.supabase.co/functions/v1';
  const _t = (en, pt) => (typeof LANG !== 'undefined' && LANG === 'pt') ? pt : en;
  const REASONS = [['nsfw',['Not safe for work','Conteúdo impróprio']],['not_weather',['Not a weather / sky photo','Não é uma foto de tempo/céu']],['spam',['Spam','Spam']],['copyright',['Copyright issue','Problema de direitos de autor']],['other',['Something else','Outra coisa']]];
  let openEl = null;

  function toast(msg, err){
    const t = document.createElement('div'); t.textContent = msg;
    t.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:12px 20px;border-radius:999px;z-index:3000;background:${err?'#9e1b25':'#14314f'};color:#fff;font:600 13.5px var(--sans);box-shadow:0 12px 30px -8px rgba(0,0,0,.4)`;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3400);
  }

  async function submit(photoId, reason){
    const token = typeof currentToken !== 'undefined' ? currentToken : localStorage.getItem('skylab_auth_token');
    if(!token){ toast(_t('Sign in to report','Inicia sessão para denunciar'), true); return false; }
    try{
      const r = await fetch(EDGE + '/photoday-report', {
        method:'POST',
        headers:{authorization:'Bearer ' + token, 'content-type':'application/json'},
        body: JSON.stringify({photo_id: photoId, reason}),
      });
      if(r.status === 401){ toast(_t('Sign in to report','Inicia sessão para denunciar'), true); return false; }
      if(!r.ok){ toast(_t('Could not submit','Não foi possível enviar'), true); return false; }
      toast(_t('Report submitted. Thank you.','Denúncia enviada. Obrigado.')); return true;
    }catch{ toast(_t('Network error','Erro de rede'), true); return false; }
  }

  window.PhotodayReport = {
    open(data){
      if(!data || !data.photo_id) return;
      if(openEl) openEl.remove();
      openEl = document.createElement('div');
      openEl.className = 'photoday-drawer';
      openEl.innerHTML = `<div class="pd-box" role="dialog" aria-modal="true">
        <h2 class="pd-h">${_t('Report photo','Denunciar foto')}</h2>
        <p class="pd-sub">${_t("What's wrong with this photo?",'O que está mal nesta foto?')}</p>
        <div class="pd-actions" style="flex-direction:column;align-items:stretch">
          ${REASONS.map(([k,l]) => `<button class="pd-go pd-reason" data-r="${k}" type="button" style="text-align:left;margin-bottom:6px">${_t(l[0],l[1])}</button>`).join('')}
        </div>
        <div class="pd-actions"><button class="pd-cancel" type="button">${_t('Cancel','Cancelar')}</button></div>
      </div>`;
      document.body.appendChild(openEl);
      requestAnimationFrame(() => openEl.classList.add('on'));
      const close = () => { openEl.classList.remove('on'); setTimeout(() => openEl && openEl.remove(), 240); openEl = null; };
      openEl.querySelector('.pd-cancel').addEventListener('click', close);
      openEl.addEventListener('click', e => { if(e.target === openEl) close(); });
      openEl.querySelectorAll('.pd-reason').forEach(b => b.addEventListener('click', async () => {
        if(await submit(data.photo_id, b.dataset.r)) close();
      }));
    }
  };
})();