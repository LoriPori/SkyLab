/* Skylab · photoday-upload.js — upload drawer + lazy nsfwjs client pre-screen (L1). */
(function(){
  'use strict';
  const EDGE = window.SKYLAB_PHOTODAY_EDGE || 'https://pxwlmgzepmgjccecjkkf.supabase.co/functions/v1';
  const NSFW_THRESHOLD = 0.5;
  let model = null, modelLoading = null, openEl = null;

  const loadScript = src => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = res; s.onerror = () => { s.remove(); rej(new Error('load ' + src)); };
    document.head.appendChild(s);
  });

  function canEval() { try { eval('1'); return true; } catch (e) { return false; } }

  async function ensureModel(){
    if(model) return model;
    if(modelLoading) return modelLoading;
    if(!canEval()) {
      console.warn('[photoday] Browser CSP blocks eval. Skipping client-side model.');
      modelLoading = Promise.reject(new Error('CSP blocks eval'));
      return modelLoading;
    }
    modelLoading = (async () => {
      if(!window.tf) await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.20.0/dist/tf.min.js');
      if(!window.nsfwjs) await loadScript('https://cdn.jsdelivr.net/npm/nsfwjs@2.4.2/dist/nsfwjs.min.js');
      model = await window.nsfwjs.load();
      return model;
    })().catch(e => { modelLoading = null; throw e; });
    return modelLoading;
  }

  async function preScreen(file){
    try {
      const m = await ensureModel();
      const url = URL.createObjectURL(file);
      try{
        const img = new Image();
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
        const preds = await m.classify(img);
        const bad = preds.filter(p => ['Porn','Hentai','Sexy'].includes(p.className)).reduce((s,p) => s + p.probability, 0);
        return {ok: bad < NSFW_THRESHOLD};
      } finally { URL.revokeObjectURL(url); }
    } catch (e) {
      console.warn('[photoday] Client pre-screen blocked or failed. Falling back to server moderation.', e);
      return {ok: true}; 
    }
  }

  function toast(msg, err){
    const t = document.createElement('div'); t.textContent = msg;
    t.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:12px 20px;border-radius:999px;z-index:3000;background:${err?'#9e1b25':'#14314f'};color:#fff;font:600 13.5px var(--sans);box-shadow:0 12px 30px -8px rgba(0,0,0,.4)`;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3600);
  }

  const ERR = {
    account_too_new:'Your account must be at least 1 day old to upload.',
    unverified:'Please verify your email (or sign in with Google) before uploading.',
    banned:'This account is banned from uploading.',
    rate_limited:'You can only upload 1 photo per 24 hours.',
    flagged:'This photo was rejected by content moderation.',
    no_file:'No file chosen.', too_large:'Image is too large (max 20 MB).',
    nsfw_detected:'This image looks inappropriate and was blocked on your device.',
    not_logged_in:'Sign in to upload.', unauthorized:'Sign in to upload.',
    "invalid JWT": "Server rejected the session token. Please sign out and sign in again.",
    db_failed: "Database error. Please try again.",
    storage_failed: "Storage error. Please try again.",
    internal: "Server error. Please try again."
  };

  async function upload(file){
    const pre = await preScreen(file);
    if(!pre.ok){ const e = new Error('nsfw_detected'); e.code = 'nsfw_detected'; throw e; }
    
    // Read the token from the app's global state
    const token = typeof currentToken !== 'undefined' ? currentToken : localStorage.getItem('skylab_auth_token');
    if(!token){ const e = new Error('not_logged_in'); e.code = 'not_logged_in'; throw e; }
    
    const fd = new FormData(); fd.append('file', file);
    const r = await fetch(EDGE + '/photoday-upload', {method:'POST', headers:{authorization:'Bearer ' + token}, body: fd});
    
    let body = null; 
    try { body = await r.json(); } catch(e) {}
    
    if(!r.ok){ 
      const code = (body && (body.error || body.message)) || 'upload_failed'; 
      const e = new Error(code); e.code = code; throw e; 
    }
    return body;
  }

  window.PhotodayUpload = {
    open(){
      if(openEl) openEl.remove();
      openEl = document.createElement('div');
      openEl.className = 'photoday-drawer';
      openEl.innerHTML = `<div class="pd-box" role="dialog" aria-modal="true">
        <h2 class="pd-h">Submit a photo</h2>
        <p class="pd-sub">One upload per 24 h · account ≥ 1 day old · email verified or Google. Moderated on-device, then server-side, then by Gemini at selection time.</p>
        <label class="pd-drop" id="pdDrop"><input type="file" accept="image/*" id="pdFile"><span id="pdDropText">Click or drag an image here</span></label>
        <img class="pd-preview" id="pdPreview" alt="" hidden>
        <div class="pd-err" id="pdErr" hidden></div>
        <div class="pd-actions"><button class="pd-cancel" type="button">Cancel</button><button class="pd-go" id="pdGo" type="button" disabled>Upload</button></div>
      </div>`;
      document.body.appendChild(openEl);
      requestAnimationFrame(() => openEl.classList.add('on'));
      const fileIn = openEl.querySelector('#pdFile');
      const drop = openEl.querySelector('#pdDrop');
      const dropTxt = openEl.querySelector('#pdDropText');
      const prev = openEl.querySelector('#pdPreview');
      const errBox = openEl.querySelector('#pdErr');
      const goBtn = openEl.querySelector('#pdGo');
      const close = () => { openEl.classList.remove('on'); setTimeout(() => openEl && openEl.remove(), 240); openEl = null; };
      let chosen = null;
      const showErr = msg => { errBox.textContent = msg; errBox.hidden = false; };
      const resizeImage = async (file) => {
        const url = URL.createObjectURL(file);
        try {
          const img = new Image();
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
          const MAX = 1600;
          let w = img.naturalWidth, h = img.naturalHeight;
          if (w > MAX || h > MAX) {
            const ratio = Math.min(MAX / w, MAX / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
          return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
        } finally {
          URL.revokeObjectURL(url);
        }
      };

      const setFile = async f => {
        errBox.hidden = true;
        if(!f){ chosen = null; goBtn.disabled = true; prev.hidden = true; dropTxt.textContent = 'Click or drag an image here'; return; }
        if(!f.type.startsWith('image/')){ showErr('Not an image.'); return; }
        if(f.size > 20 * 1024 * 1024){ showErr(ERR.too_large); return; }
        dropTxt.textContent = 'Preparing image…';
        goBtn.disabled = true;
        try {
          chosen = await resizeImage(f);
          goBtn.disabled = false;
          prev.src = URL.createObjectURL(chosen); prev.hidden = false;
          dropTxt.textContent = chosen.name;
        } catch (e) {
          showErr('Could not read this image. Try another file.');
        }
      };
      fileIn.addEventListener('change', () => setFile(fileIn.files && fileIn.files[0]));
      ['dragenter','dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('hot'); }));
      ['dragleave','drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('hot'); }));
      drop.addEventListener('drop', e => { if(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });
      openEl.querySelector('.pd-cancel').addEventListener('click', close);
      openEl.addEventListener('click', e => { if(e.target === openEl) close(); });
      goBtn.addEventListener('click', async () => {
        if(!chosen) return;
        goBtn.disabled = true; goBtn.textContent = 'Checking…';
        try{
          goBtn.textContent = 'Uploading…';
          await upload(chosen);
          toast('Submitted for review. Thank you!');
          close();
        }catch(e){ 
          console.error('[upload failed]', e);
          const msg = e.code === 'flagged' && e.reason ? `Rejected: ${e.reason}` : (ERR[e.code] || e.message || 'Upload failed.');
          showErr(msg); 
          goBtn.disabled = false; goBtn.textContent = 'Upload'; 
        }
      });
    }
  };
})();