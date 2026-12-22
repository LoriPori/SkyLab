/* Skylab · crdt.js — offline-first CRDT for preference sync (load order: after core.js).
   Replaces the old "whole document, last-write-wins by _ts" scheme with:
     • per-field LWW registers stamped with a Hybrid Logical Clock (HLC) + device id tiebreaker
     • an add/remove set (OR-set) for favourites (adds + tombstones, HLC-stamped)
   Merge is commutative, associative and idempotent, so two devices editing offline converge
   without overwriting each other. The CRDT is stored as one opaque blob (key "_crdt") and is
   projected back onto the legacy SYNC_KEYS on every change, so the rest of the app is untouched. */
(function(){
  'use strict';

  var KEY = 'crdt', LAST = 'crdtLast', DEVID = 'devId';
  var doc = null, lastProj = null;

  function lsGet(k){ try{ var v = localStorage.getItem(k); return v==null?null:JSON.parse(v); }catch(e){ return null; } }
  function lsSet(k,v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
  function devId(){
    var id = lsGet(DEVID);
    if(!id){ id = (Date.now().toString(36) + Math.random().toString(36).slice(2,8)); lsSet(DEVID, id); }
    return id;
  }

  /* ---- Hybrid Logical Clock ---- */
  function hcmp(a,b){ return a.t>b.t || (a.t===b.t && (a.c>b.c || (a.c===b.c && a.id>b.id))); }
  function hmax(a,b){ return hcmp(a,b)?a:b; }
  function hcopy(h){ return {t:h.t, c:h.c, id:h.id}; }
  function tick(){                                   /* local event */
    var l = doc.hlc, t = Date.now();
    doc.hlc = t>l.t ? {t:t,c:0,id:l.id} : {t:l.t,c:l.c+1,id:l.id};
    return hcopy(doc.hlc);
  }
  function mergeHlc(m){                               /* received clock */
    if(!m) return;
    var l = doc.hlc, t = Math.max(l.t, m.t), c;
    if(t===l.t && t===m.t) c = Math.max(l.c, m.c) + 1;
    else if(t===l.t) c = l.c + 1;
    else if(t===m.t) c = m.c + 1;
    else c = 0;
    doc.hlc = {t:t, c:c, id:l.id};
  }

  /* ---- init / persistence ---- */
  function init(){
    if(doc) return;
    doc = lsGet(KEY);
    if(!doc || doc.v!==1){
      doc = { v:1, hlc:{t:0,c:0,id:devId()}, fields:{}, favs:{adds:{}, rms:{}} };
    }
    if(!doc.favs){ doc.favs = {adds:{}, rms:{}}; }
    if(!doc.fields){ doc.fields = {}; }
    lastProj = lsGet(LAST);
    save();
  }
  function save(){ lsSet(KEY, doc); }

  /* ---- registers ---- */
  function setReg(k, v, stamp){
    var h = stamp || tick();
    var cur = doc.fields[k];
    if(!cur || hcmp(h, cur.h)) doc.fields[k] = { h:h, v:v };
  }
  function getReg(k){ var r = doc.fields[k]; return r ? r.v : undefined; }

  /* ---- OR-set (favourites) ---- */
  function favId(f){ return (typeof f==='string') ? f : (f.name + '|' + (f.sub||'')); }
  function fAdd(f, stamp){
    var id = favId(f), h = stamp || tick();
    var cur = doc.favs.adds[id];
    if(!cur || hcmp(h, cur.h)) doc.favs.adds[id] = { h:h, v:f };
    if(doc.favs.rms[id] && hcmp(h, doc.favs.rms[id].h)) delete doc.favs.rms[id];
  }
  function fRemove(id, stamp){
    var h = stamp || tick(), cur = doc.favs.rms[id];
    if(!cur || hcmp(h, cur.h)) doc.favs.rms[id] = { h:h };
  }
  function fPresent(id){
    var a = doc.favs.adds[id], r = doc.favs.rms[id];
    return !!a && (!r || hcmp(a.h, r.h));
  }
  function favList(){
    var out = [];
    for(var id in doc.favs.adds){ if(fPresent(id)) out.push(doc.favs.adds[id].v); }
    return out;
  }

  /* ---- capture local edits (legacy keys -> CRDT) ---- */
  function capture(){
    init();
    var cur = {}, changed = false, i, k;
    for(i=0;i<SYNC_KEYS.length;i++){
      k = SYNC_KEYS[i]; if(k==='favs') continue;
      var v = lsGet(k);
      cur[k] = v;
      var lp = (lastProj && (k in lastProj)) ? lastProj[k] : undefined;
      if(JSON.stringify(v) !== JSON.stringify(lp)){
        if(v!==null && v!==undefined){ setReg(k, v); changed = true; }
        else if(lp!==undefined){ delete doc.fields[k]; changed = true; }
      }
    }
    /* favourites: diff id maps */
    var nowIds = {}, arr = lsGet('favs') || [];
    for(i=0;i<arr.length;i++) nowIds[favId(arr[i])] = arr[i];
    cur.favs = nowIds;
    var prevIds = (lastProj && lastProj.favs) ? lastProj.favs : {};
    for(var id in nowIds){ if(!(id in prevIds)){ fAdd(nowIds[id]); changed = true; } }
    for(var pid in prevIds){ if(!(pid in nowIds)){ fRemove(pid); changed = true; } }
    lastProj = cur; lsSet(LAST, lastProj);
    if(changed) save();
    return changed;
  }

  /* ---- merge remote doc -> local, then project ---- */
  function merge(remote){
    init();
    if(!remote || remote.v!==1) return false;
    capture();                                   /* local edits not yet pushed must enter the doc before projecting, otherwise project() would wipe them */
    var changed = false;
    mergeHlc(remote.hlc);
    if(remote.fields){
      for(var k in remote.fields){
        var rf = remote.fields[k], cur = doc.fields[k];
        if(!cur || hcmp(rf.h, cur.h)){ doc.fields[k] = { h:hcopy(rf.h), v:rf.v }; changed = true; }
      }
    }
    if(remote.favs){
      var ra = remote.favs.adds || {}, rr = remote.favs.rms || {};
      for(var id in ra){ var a = ra[id], cur2 = doc.favs.adds[id]; if(!cur2 || hcmp(a.h, cur2.h)){ doc.favs.adds[id] = { h:hcopy(a.h), v:a.v }; changed = true; } }
      for(var id2 in rr){ var r = rr[id2], cur3 = doc.favs.rms[id2]; if(!cur3 || hcmp(r.h, cur3.h)){ doc.favs.rms[id2] = { h:hcopy(r.h) }; changed = true; } }
    }
    if(changed){ save(); project(); }
    return changed;
  }

  /* ---- migrate a legacy (per-key, _ts) server document ---- */
  function mergeLegacy(legacy){
    init();
    if(!legacy) return false;
    capture();
    var changed = false, zero = {t:0,c:0,id:''};
    for(var i=0;i<SYNC_KEYS.length;i++){
      var k = SYNC_KEYS[i];
      if(!(k in legacy) || legacy[k]==null) continue;
      if(k==='favs'){
        var arr = Array.isArray(legacy[k]) ? legacy[k] : [];
        for(var j=0;j<arr.length;j++){ if(!doc.favs.adds[favId(arr[j])]) { fAdd(arr[j], zero); changed = true; } }
      }else{
        if(!doc.fields[k]){ setReg(k, legacy[k], zero); changed = true; }
      }
    }
    if(changed){ save(); project(); }
    return changed;
  }

  /* ---- project CRDT -> legacy keys (does not re-trigger a push) ---- */
  function project(){
    window.__crdtApplying = true;
    try{
      for(var i=0;i<SYNC_KEYS.length;i++){
        var k = SYNC_KEYS[i];
        if(k==='favs'){ lsSet('favs', favList()); continue; }
        if(doc.fields[k]){ var v = doc.fields[k].v; if(JSON.stringify(lsGet(k))!==JSON.stringify(v)) lsSet(k, v); }
        else { if(lsGet(k)!==null) lsSet(k, null); }
      }
      lastProj = {};
      for(var m=0;m<SYNC_KEYS.length;m++){
        var kk = SYNC_KEYS[m];
        if(kk==='favs'){ var map={}, fa=lsGet('favs')||[]; for(var q=0;q<fa.length;q++) map[favId(fa[q])]=fa[q]; lastProj.favs=map; }
        else lastProj[kk] = lsGet(kk);
      }
      lsSet(LAST, lastProj);
    }finally{ window.__crdtApplying = false; }
  }

  function docOut(){ init(); return doc; }

  /* forget the in-memory + local CRDT (used on logout / account deletion so the next account starts clean) */
  function reset(){
    doc = null; lastProj = null;
    try{ localStorage.removeItem(KEY); localStorage.removeItem(LAST); }catch(e){}
    init();
  }

  init();
  window.CRDT = { capture:capture, merge:merge, mergeLegacy:mergeLegacy, project:project, doc:docOut, init:init, reset:reset };
})();