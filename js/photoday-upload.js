/* Skylab · photoday-upload.js — upload drawer + lazy nsfwjs client pre-screen (L1). */
(function(){
  'use strict';
  const EDGE = window.SKYLAB_PHOTODAY_EDGE || 'https://pxwlmgzepmgjccecjkkf.supabase.co/functions/v1';
  const _t = (en, pt) => (typeof LANG !== 'undefined' && LANG === 'pt') ? pt : en;
  const NSFW_THRESHOLD = 0.5;
  let model = null, modelLoading = null, openEl = null;

  const loadScript = (src, integrity) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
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
      if(!window.tf) await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.20.0/dist/tf.min.js',
        'sha384-xc4sZTUOM2obsQR75Be0zGbt7Gb6mOVFJN4yBm30Xn0YQLDWIY+yrtFmLmIank6w');
      if(!window.nsfwjs) await loadScript('https://cdn.jsdelivr.net/npm/nsfwjs@2.4.2/dist/nsfwjs.min.js',
        'sha384-UNkr/FYUNN09PGfbBsfDOiD5ji8GMoWCNSLXL6mSlJ5N2PgXxaprH5zAisHyp2c6');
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
    account_too_new:['Your account must be at least 1 day old to upload.','A tua conta tem de ter pelo menos 1 dia para enviar.'],
    unverified:['Please verify your email (or sign in with Google) before uploading.','Confirma o teu email (ou inicia sessão com o Google) antes de enviar.'],
    banned:['This account is banned from uploading.','Esta conta está impedida de enviar.'],
    rate_limited:['You can only upload 1 photo per 24 hours.','Só podes enviar 1 foto a cada 24 horas.'],
    flagged:['This photo was rejected by content moderation.','Esta foto foi rejeitada pela moderação de conteúdo.'],
    no_file:['No file chosen.','Nenhum ficheiro escolhido.'], too_large:['Image is too large (max 20 MB).','A imagem é demasiado grande (máx. 20 MB).'],
    bad_image:['Invalid image format. Please choose a JPEG, PNG or WebP image.','Formato de imagem inválido. Escolhe uma imagem JPEG, PNG ou WebP.'],
    nsfw_detected:['This image looks inappropriate and was blocked on your device.','Esta imagem parece inapropriada e foi bloqueada no teu dispositivo.'],
    not_logged_in:['Sign in to upload.','Inicia sessão para enviar.'], unauthorized:['Sign in to upload.','Inicia sessão para enviar.'],
    "invalid JWT":['Server rejected the session token. Please sign out and sign in again.','O servidor rejeitou a sessão. Termina sessão e inicia-a de novo.'],
    db_failed:['Database error. Please try again.','Erro na base de dados. Tenta novamente.'],
    storage_failed:['Storage error. Please try again.','Erro no armazenamento. Tenta novamente.'],
    internal:['Server error. Please try again.','Erro no servidor. Tenta novamente.']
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
        <h2 class="pd-h">${_t('Submit a photo','Enviar uma foto')}</h2>
        <p class="pd-sub">${_t('One upload per 24 h · account ≥ 1 day old · email verified or Google. Moderated on-device, then server-side, then by Gemini at selection time.','Um envio por 24 h · conta com ≥ 1 dia · email verificado ou Google. Moderada no dispositivo, depois no servidor e depois pelo Gemini na seleção.')}</p>
        <label class="pd-drop" id="pdDrop"><input type="file" accept="image/*" id="pdFile"><span id="pdDropText">${_t('Click or drag an image here','Clica ou arrasta uma imagem para aqui')}</span></label>
        <img class="pd-preview" id="pdPreview" alt="" hidden>
        <div class="pd-err" id="pdErr" hidden></div>
        <div class="pd-actions"><button class="pd-cancel" type="button">${_t('Cancel','Cancelar')}</button><button class="pd-go" id="pdGo" type="button" disabled>${_t('Upload','Enviar')}</button></div>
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
        if(!f){ chosen = null; goBtn.disabled = true; prev.hidden = true; dropTxt.textContent = _t('Click or drag an image here','Clica ou arrasta uma imagem para aqui'); return; }
        if(!f.type.startsWith('image/')){ showErr(_t('Not an image.','Não é uma imagem.')); return; }
        if(f.size > 20 * 1024 * 1024){ showErr(_t(ERR.too_large[0],ERR.too_large[1])); return; }
        dropTxt.textContent = _t('Preparing image…','A preparar a imagem…');
        goBtn.disabled = true;
        try {
          chosen = await resizeImage(f);
          goBtn.disabled = false;
          prev.src = URL.createObjectURL(chosen); prev.hidden = false;
          dropTxt.textContent = chosen.name;
        } catch (e) {
          showErr(_t('Could not read this image. Try another file.','Não foi possível ler esta imagem. Tenta outro ficheiro.'));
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
        goBtn.disabled = true; goBtn.textContent = _t('Checking…','A verificar…');
        try{
          goBtn.textContent = _t('Uploading…','A enviar…');
          await upload(chosen);
          toast(_t('Submitted for review. Thank you!','Enviada para revisão. Obrigado!'));
          close();
        }catch(e){ 
          console.error('[upload failed]', e);
          const msg = e.code === 'flagged' && e.reason ? _t('Rejected: ','Rejeitada: ')+e.reason : (ERR[e.code] ? _t(ERR[e.code][0],ERR[e.code][1]) : (e.message || _t('Upload failed.','Falha no envio.')));
          showErr(msg); 
          goBtn.disabled = false; goBtn.textContent = _t('Upload','Enviar');
        }
      });
    }
  };
})();