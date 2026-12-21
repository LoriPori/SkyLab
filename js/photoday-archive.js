/* Skylab · photoday-archive.js — archive grid + PT/EN switch (used by photoday/archive.html). */
(function(){
  'use strict';
  const esc = s => String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const IS_ARCHIVE = document.body && document.body.dataset.page === 'photoday-archive';
  const LANG_KEY = 'lang';

  function savedLang(){
    try{
      let v = localStorage.getItem(LANG_KEY);
      try{ v = JSON.parse(v); }catch(e){}
      return v === 'pt' || v === 'en' ? v : 'en';
    }catch(e){ return 'en'; }
  }
  let lang = savedLang();
  const t = (en, pt) => lang === 'pt' ? pt : en;

  function fmtDate(iso){
    if(!iso) return '';
    try{
      const d = new Date(String(iso).length <= 10 ? iso + 'T12:00:00' : iso);
      if(isNaN(d)) return String(iso);
      return d.toLocaleDateString(lang === 'pt' ? 'pt-PT' : 'en', {day:'numeric', month:'short', year:'numeric'});
    }catch(e){ return String(iso); }
  }

  function applyStatic(){
    if(!IS_ARCHIVE) return;
    document.querySelectorAll('[data-en][data-pt]').forEach(el => {
      el.textContent = el.getAttribute(lang === 'pt' ? 'data-pt' : 'data-en');
    });
    document.querySelectorAll('[data-en-aria][data-pt-aria]').forEach(el => {
      el.setAttribute('aria-label', el.getAttribute(lang === 'pt' ? 'data-pt-aria' : 'data-en-aria'));
    });
    document.documentElement.lang = lang;
    document.title = t('Skylab · Photo of the Day archive','Skylab · Arquivo da Foto do Dia');
    document.querySelectorAll('[data-archive-lang]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.archiveLang === lang));
    });
  }

  function setLang(next){
    const l = next === 'pt' ? 'pt' : 'en';
    if(l === lang){ applyStatic(); return; }
    lang = l;
    try{ localStorage.setItem(LANG_KEY, JSON.stringify(lang)); }catch(e){}
    applyStatic();
    if(IS_ARCHIVE) mount();
  }

  async function mount(){
    const grid = document.getElementById('photoday-archive-grid');
    if(!grid) return;
    if(!window.SkyLabPhoto){ grid.textContent = t('Archive unavailable.','Arquivo indisponível.'); return; }

    await window.SkyLabPhoto.load();
    if(!window.SkyLabPhoto.data && navigator.onLine === false){
      grid.innerHTML = `<div class="pd-empty-state"><h3>${esc(t('You appear to be offline','Pareces estar sem ligação'))}</h3><p>${esc(t('The photo archive needs a connection the first time you open it.','O arquivo de fotos precisa de ligação na primeira vez que o abres.'))}</p></div>`;
      return;
    }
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
          <h3>${esc(t('No archived photos yet','Ainda não há fotos arquivadas'))}</h3>
          <p>${esc(t('The first Photo of the Day is live on the homepage. Check back tomorrow to see it here.','A primeira Foto do Dia está na página inicial. Volta amanhã para a ver aqui.'))}</p>
          <a href="../" class="pd-back-btn" style="margin-top: 16px;">${esc(t('Go to Homepage','Ir para a página inicial'))}</a>
        </div>
      `;
      return;
    }

    grid.innerHTML = arch.map(d => `
      <a class="photoday-archive__item" href="${esc(d.thumb)}" target="_blank" rel="noopener" aria-label="${esc(fmtDate(d.date))}">
        <img src="${esc(d.thumb)}" alt="${esc(t('Photo of the Day','Foto do Dia') + ' · ' + fmtDate(d.date))}" loading="lazy" decoding="async">
        <span>${esc(fmtDate(d.date))}</span>
      </a>
    `).join('');
  }

  if(IS_ARCHIVE){
    applyStatic();
    document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-archive-lang]');
      if(b) setLang(b.dataset.archiveLang);
    });
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true});
    else mount();
  }

  window.PhotodayArchive = { mount, setLang, get lang(){ return lang; } };
})();
