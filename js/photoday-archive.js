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
    
    // If there are no archived photos yet, show a beautiful empty state
    if(!arch.length){ 
      grid.innerHTML = `
        <div class="pd-empty-state">
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.6; margin-bottom: 16px;">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
            <circle cx="8.5" cy="8.5" r="1.5"></circle>
            <polyline points="21 15 16 10 5 21"></polyline>
          </svg>
          <h3>No archived photos yet</h3>
          <p>The first Photo of the Day is live on the homepage. Check back tomorrow to see it here.</p>
          <a href="../" class="pd-back-btn" style="margin-top: 16px;">Go to Homepage</a>
        </div>
      `; 
      return; 
    }
    
    grid.innerHTML = arch.map(d => `
      <a class="photoday-archive__item" href="${esc(d.thumb)}" target="_blank" rel="noopener" aria-label="${esc(d.date)}">
        <img src="${esc(d.thumb)}" alt="" loading="lazy" decoding="async">
        <span>${esc(d.date)}</span>
      </a>
    `).join('');
  }

  if(document.body.dataset.page === 'photoday-archive'){
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
    else mount();
  }
  
  window.PhotodayArchive = { mount };
})();