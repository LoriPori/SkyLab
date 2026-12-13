/* Skylab · photoday-archive.js — archive grid (used by photoday/archive.html). */
(function(){
  'use strict';
  const esc = s => String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function mount(){
    const grid = document.getElementById('photoday-archive-grid');
    if(!grid) return;
    if(!window.SkyLabPhoto){ grid.textContent = 'Archive unavailable.'; return; }
    await window.SkyLabPhoto.load();
    const arch = window.SkyLabPhoto.archive();
    if(!arch.length){ 
      grid.innerHTML = '<p style="color:rgba(255,255,255,.7); grid-column: 1/-1; text-align: center; padding: 40px; font-size: 15px;">No archived photos yet. Check back tomorrow!</p>'; 
      return; 
    }
    grid.innerHTML = arch.map(d => `<a class="photoday-archive__item" href="${esc(d.thumb)}" target="_blank" rel="noopener" aria-label="${esc(d.date)}"><img src="${esc(d.thumb)}" alt="" loading="lazy" decoding="async"><span>${esc(d.date)}</span></a>`).join('');
  }
  if(document.body.dataset.page === 'photoday-archive'){
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
    else mount();
  }
  window.PhotodayArchive = { mount };
})();