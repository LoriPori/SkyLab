/* Skylab · photoday-hero.js — landing hero + GSAP ScrollTrigger. Self-boots. */
(function(){
  'use strict';
  const SEL = '#photoday';
  const safe = s => String(s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtT = iso => { try{ return new Date(iso).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }catch{ return ''; } };

  function render(el, data){
    const isWM = data.source === 'wikimedia';
    const wm = data.wikimedia || {};
    const img = (data.media && data.media.full) || wm.full_url || '';
    if(!img){ el.hidden = true; return; }
    const title = (isWM && wm.description) ? wm.description : 'Photo of the Day';
    const credit = isWM
      ? `— <a href="${safe(wm.page_url||'#')}" target="_blank" rel="noopener">${safe(wm.artist||'Wikimedia')}</a> · ${safe(wm.license||'')} · via Wikimedia Commons`
      : `— ${safe(data.credit && data.credit.handle || 'Anonymous')} · uploaded ${safe(fmtT(data.credit && data.credit.uploaded_at))}`;
    el.innerHTML = `
      <div class="photoday-hero__media"><img class="photoday-hero__img" alt="" loading="lazy" decoding="async" src="${safe(img)}"></div>
      <div class="photoday-hero__overlay"></div>
      <div class="photoday-hero__content">
        <p class="photoday-hero__eyebrow">Photo of the Day</p>
        <h2 class="photoday-hero__title">${safe(title)}</h2>
        <p class="photoday-hero__credit">${credit}</p>
        ${isWM ? '' : '<button class="photoday-hero__report" type="button">Report</button>'}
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
    gsap.set(img, {scale:1.12, opacity:0.4, filter:'blur(6px)'});
    gsap.set([title, credit], {opacity:0, y:18});
    const tl = gsap.timeline({scrollTrigger:{trigger:el, start:'top 82%', toggleActions:'play none none none'}});
    tl.to(img, {scale:1, opacity:1, filter:'blur(0px)', duration:1.2, ease:'power2.out'})
      .to(title, {opacity:1, y:0, duration:0.7, ease:'power2.out'}, '+=0.5')
      .to(credit, {opacity:1, y:0, duration:0.7, ease:'power2.out'}, '-=0.4');
    if(window.ScrollTrigger && !matchMedia('(max-width: 768px)').matches){
      ScrollTrigger.create({trigger:el, start:'top top', end:'+=80%', pin:true, scrub:1});
      gsap.to(img, {scale:1.06, ease:'none', scrollTrigger:{trigger:el, start:'top top', end:'+=80%', scrub:1}});
    }
  }

  function bindReport(el, data){
    const btn = el.querySelector('.photoday-hero__report');
    if(!btn) return;
    btn.addEventListener('click', () => {
      if(window.PhotodayReport && data.photo_id) window.PhotodayReport.open({photo_id: data.photo_id, ...data});
    });
  }

  async function boot(){
    const el = document.querySelector(SEL);
    if(!el) return;
    if(!window.SkyLabPhoto){ el.hidden = true; return; }
    await window.SkyLabPhoto.load();
    const t = window.SkyLabPhoto.today();
    if(!t){ el.hidden = true; return; }
    render(el, t);
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once:true});
  else boot();
  window.PhotodayHero = { mount: boot };
})();