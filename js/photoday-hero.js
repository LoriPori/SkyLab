/* Skylab · photoday-hero.js — populates the Photo of the Day section */
(function(){
  'use strict';
  const safe = s => String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const _t = (en, pt) => (typeof LANG !== 'undefined' && LANG === 'pt') ? pt : en;
  const fmtT = iso => { try{ return new Date(iso).toLocaleTimeString(typeof LOC === 'function' ? LOC() : [], {hour:'2-digit',minute:'2-digit'}); }catch{ return ''; } };

  function render(el, data){
    const isWM = data.source === 'wikimedia';
    const wm = data.wikimedia || {};
    const img = (data.media && data.media.full) || wm.full_url || '';
    if(!img){ el.remove(); return; }
    
    const title = (isWM && wm.description) ? wm.description : _t('Photo of the Day','Foto do Dia');
    const credit = isWM
      ? `— <a href="${safe(wm.page_url||'#')}" target="_blank" rel="noopener">${safe(wm.artist||'Wikimedia')}</a> · ${safe(wm.license||'')} · ${_t('via Wikimedia Commons','via Wikimedia Commons')}`
      : `— ${safe(data.credit && data.credit.handle || _t('Anonymous','Anónimo'))} · ${_t('uploaded','enviada')} ${safe(fmtT(data.credit && data.credit.uploaded_at))}`;
      
    el.innerHTML = `
      <div class="photoday-hero__media"><img class="photoday-hero__img" alt="${safe(title)}" loading="lazy" decoding="async" src="${safe(img)}"></div>
      <div class="photoday-hero__overlay"></div>
      <div class="photoday-hero__content">
        <p class="photoday-hero__eyebrow">${_t('Photo of the Day','Foto do Dia')}</p>
        <h2 class="photoday-hero__title">${safe(title)}</h2>
        <p class="photoday-hero__credit">${credit}</p>
        ${isWM ? '' : `<button class="photoday-hero__report" type="button">${_t('Report','Denunciar')}</button>`}
      </div>`;
    el.hidden = false;
    animate(el);
    if(!isWM) bindReport(el, data);
  }

  function animate(el){
    if(!window.gsap) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const img = el.querySelector('.photoday-hero__img');
    const title = el.querySelector('.photoday-hero__title');
    const credit = el.querySelector('.photoday-hero__credit');
    
    if(reduce){ gsap.set([title,credit], {opacity:1}); gsap.from(img, {opacity:0, duration:0.3}); return; }
    
    // Simple scale and fade, NO pinning
    gsap.set(img, {scale:1.1, opacity:0.6});
    gsap.set([title, credit], {opacity:0, y:15});
    
    const tl = gsap.timeline({scrollTrigger:{trigger:el, start:'top 90%', toggleActions:'play none none none'}});
    tl.to(img, {scale:1, opacity:1, duration:1.2, ease:'power2.out'})
      .to(title, {opacity:1, y:0, duration:0.6, ease:'power2.out'}, '-=0.6')
      .to(credit, {opacity:1, y:0, duration:0.6, ease:'power2.out'}, '-=0.4');
  }

  function bindReport(el, data){
    const btn = el.querySelector('.photoday-hero__report');
    if(!btn) return;
    btn.addEventListener('click', () => {
      if(window.PhotodayReport && data.photo_id) window.PhotodayReport.open({photo_id: data.photo_id, ...data});
    });
  }

  async function mount(){
    const el = document.getElementById('photoday');
    if(!el) return; 

    if(!window.SkyLabPhoto) return;
    await window.SkyLabPhoto.load();
    const today = window.SkyLabPhoto.today();
    if(!today) return;

    render(el, today);
    if(window.ScrollTrigger) setTimeout(() => ScrollTrigger.refresh(), 100);
  }

  window.PhotodayHero = { mount };
})();