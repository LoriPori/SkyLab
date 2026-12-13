/* Skylab · photoday-report.js — report modal → photoday-report Edge Function. */
(function(){
  'use strict';
  const EDGE = window.SKYLAB_PHOTODAY_EDGE || 'https://pxwlmgzepmgjccecjkkf.supabase.co/functions/v1';
  const REASONS = [['nsfw','Not safe for work'],['not_weather','Not a weather / sky photo'],['spam','Spam'],['copyright','Copyright issue'],['other','Something else']];
  let openEl = null;

  function toast(msg, err){
    const t = document.createElement('div'); t.textContent = msg;
    t.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:12px 20px;border-radius:999px;z-index:3000;background:${err?'#9e1b25':'#14314f'};color:#fff;font:600 13.5px var(--sans);box-shadow:0 12px 30px -8px rgba(0,0,0,.4)`;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3400);
  }

  async function submit(photoId, reason){
    const token = typeof currentToken !== 'undefined' ? currentToken : localStorage.getItem('skylab_auth_token');
    if(!token){ toast('Sign in to report', true); return false; }
    try{
      const r = await fetch(EDGE + '/photoday-report', {
        method:'POST',
        headers:{authorization:'Bearer ' + token, 'content-type':'application/json'},
        body: JSON.stringify({photo_id: photoId, reason}),
      });
      if(r.status === 401){ toast('Sign in to report', true); return false; }
      if(!r.ok){ toast('Could not submit', true); return false; }
      toast('Report submitted. Thank you.'); return true;
    }catch{ toast('Network error', true); return false; }
  }

  window.PhotodayReport = {
    open(data){
      if(!data || !data.photo_id) return;
      if(openEl) openEl.remove();
      openEl = document.createElement('div');
      openEl.className = 'photoday-drawer';
      openEl.innerHTML = `<div class="pd-box" role="dialog" aria-modal="true">
        <h2 class="pd-h">Report photo</h2>
        <p class="pd-sub">What's wrong with this photo?</p>
        <div class="pd-actions" style="flex-direction:column;align-items:stretch">
          ${REASONS.map(([k,l]) => `<button class="pd-go pd-reason" data-r="${k}" type="button" style="text-align:left;margin-bottom:6px">${l}</button>`).join('')}
        </div>
        <div class="pd-actions"><button class="pd-cancel" type="button">Cancel</button></div>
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