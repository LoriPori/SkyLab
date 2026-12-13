/* Skylab · photoday.js — manifest fetch + SkyLabPhoto global. */
(function(){
  'use strict';
  
  // Fix relative path for archive page
  const MANIFEST_URL = document.body.dataset.page === 'photoday-archive' ? 'manifest.json' : 'photoday/manifest.json';

  window.SkyLabPhoto = {
    data: null, _loadedAt: 0,
    async load(force){
      if(!force && this.data && (Date.now() - this._loadedAt) < 5 * 60e3) return this.data;
      try{
        const r = await fetch(MANIFEST_URL, {cache:'no-cache'});
        if(!r.ok) throw new Error('manifest ' + r.status);
        this.data = await r.json();
        this._loadedAt = Date.now();
        return this.data;
      }catch(e){ console.warn('[photoday]', e); return this.data; }
    },
    today(){ return (this.data && this.data.today) || null; },
    archive(){ return (this.data && Array.isArray(this.data.archive)) ? this.data.archive : []; },
    wikimedia(){ return (this.data && this.data.wikimedia) || null; },
    isUser(){ const t = this.today(); return !!(t && t.source === 'user'); },
    isWikimedia(){ const t = this.today(); return !!(t && t.source === 'wikimedia'); },
  };
})();