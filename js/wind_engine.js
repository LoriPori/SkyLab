/* Skylab · wind_engine.js — JS glue for rust/wind → js/wind_wasm.wasm.
   Mirrors js/nowcast_worker.js: plain extern "C" ABI, no wasm-bindgen. All wind maths
   (screen field build, particle advection, streamlines, colour tiles) runs in Rust;
   this file only allocates buffers, copies inputs/outputs and exposes small calls.
   Load order: after core.js, before radar.js (registered in SkyLazy app list). */
(function (g) {
  'use strict';
  const ABI = 1, WSTEP = 6, TILE_N = 64, RETRY_MS = 60000;
  /* Resolve the .wasm relative to this script (js/wind_engine.js), so sub-path deployments
     without a trailing slash and pages under sub-folders still find js/wind_wasm.wasm. */
  const SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  const WASM_BASE = SELF ? new URL('.', SELF) : new URL('js/', location.href);

  let ex = null, loading = null, failedAt = 0;

  // wasm linear-memory buffers (bytes tracked for skylab_free)
  let gridPtr = 0, gridBytes = 0, gridRef = null;
  let metaPtr = 0, viewPtr = 0;
  let fieldPtr = 0, fieldBytes = 0, fw = 0, fh = 0, curW = 0, curH = 0;
  let statePtr = 0, stateBytes = 0, pCount = 0;
  let segPtr = 0, segBytes = 0;
  let staticPtr = 0, staticBytes = 0;
  let tilePtr = 0, tileBytes = 0;
  let seed = 0x9e3779b9;

  const allocF32 = n => {
    const p = ex.skylab_alloc(n * 4);
    if (!p) throw new Error('wind wasm out of memory');
    return p;
  };
  const free = (ptr, bytes) => { if (ptr) ex.skylab_free(ptr, bytes); };
  const f32 = (ptr, n) => new Float32Array(ex.memory.buffer, ptr, n);
  const u8c = (ptr, n) => new Uint8ClampedArray(ex.memory.buffer, ptr, n);
  const nextSeed = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed || 1;
  };

  function load() {
    if (ex) return Promise.resolve(true);
    if (failedAt && Date.now() - failedAt < RETRY_MS) return Promise.reject(new Error('wind wasm unavailable'));
    if (loading) return loading;
    loading = (async () => {
      if (typeof WebAssembly === 'undefined' || typeof fetch !== 'function') throw new Error('no WebAssembly');
      const url = new URL('wind_wasm.wasm', WASM_BASE).href;
      const r = await fetch(url);
      if (!r.ok) throw new Error('wind wasm HTTP ' + r.status);
      const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
      const e = instance.exports;
      if (!e || typeof e.skylab_wind_abi !== 'function' || e.skylab_wind_abi() !== ABI) throw new Error('wind wasm ABI mismatch');
      ex = e;
      metaPtr = allocF32(8);
      viewPtr = allocF32(8);
      tileBytes = TILE_N * TILE_N * 4;
      tilePtr = ex.skylab_alloc(tileBytes);
      return true;
    })().catch(err => {
      failedAt = Date.now(); ex = null; loading = null;
      throw err;
    });
    return loading;
  }

  /** Upload the wind grid (u then v) + meta. No-op when the same grid object is already loaded. */
  function setGrid(grid) {
    if (!ex || !grid || !grid.u || !grid.v) return false;
    if (grid === gridRef) return true;
    const cols = grid.cols | 0, rows = grid.rows | 0;
    if (cols < 2 || rows < 2) return false;
    const cells = cols * rows, bytes = cells * 2 * 4;
    if (gridBytes < bytes) {
      free(gridPtr, gridBytes);
      gridPtr = allocF32(cells * 2);
      gridBytes = bytes;
    }
    const data = f32(gridPtr, cells * 2);
    data.set(grid.u);
    data.subarray(cells).set(grid.v);
    const m = f32(metaPtr, 8);
    m[0] = cols; m[1] = rows; m[2] = grid.st || 0;
    m[3] = grid.w || 0; m[4] = grid.s || 0; m[5] = grid.n || 0; m[6] = grid.e || 0;
    m[7] = grid.global ? 1 : 0;
    gridRef = grid;
    return true;
  }

  /** Rebuild the screen-space field. `v = {ox, oy, dx, dy, zoom, W, H}` (Leaflet pixel origin + layer offset). */
  function buildField(v) {
    if (!ex || !gridRef) return null;
    const W = Math.max(0, +v.W || 0), H = Math.max(0, +v.H || 0);
    const nfw = Math.ceil(W / WSTEP) + 2, nfh = Math.ceil(H / WSTEP) + 2;
    const need = nfw * nfh * 2, bytes = need * 4;
    if (fieldBytes < bytes) {
      free(fieldPtr, fieldBytes);
      fieldPtr = allocF32(need);
      fieldBytes = bytes;
    }
    const vw = f32(viewPtr, 8);
    vw[0] = +v.ox || 0; vw[1] = +v.oy || 0; vw[2] = +v.dx || 0; vw[3] = +v.dy || 0;
    vw[4] = +v.zoom || 0; vw[5] = W; vw[6] = H; vw[7] = WSTEP;
    const rc = ex.skylab_wind_field_build(gridPtr, metaPtr, viewPtr, fieldPtr);
    if (!rc) return null;
    fw = rc & 0xffff; fh = rc >>> 16; curW = W; curH = H;
    return { fw, fh, W, H };
  }

  /** Allocate/reseed particles for a view of W×H CSS pixels. */
  function initParticles(count, W, H) {
    if (!ex || !fieldPtr || count <= 0) return 0;
    const need = count * 7, bytes = need * 4;
    if (stateBytes < bytes) {
      free(statePtr, stateBytes);
      statePtr = allocF32(need);
      stateBytes = bytes;
    }
    const segNeed = count * 5 * 4;
    if (segBytes < segNeed) {
      free(segPtr, segBytes);
      segPtr = allocF32(count * 5);
      segBytes = segNeed;
    }
    pCount = count;
    return ex.skylab_wind_particles_init(statePtr, count, W, H, nextSeed()) ? count : 0;
  }

  /** Advance one frame; returns a Float32Array view of `count` segments `[x0,y0,x1,y1,bin]` (bin < 0 = skip). */
  function step(dt) {
    if (!ex || !pCount) return null;
    const got = ex.skylab_wind_step(fieldPtr, fw, fh, statePtr, pCount, dt, curW, curH, segPtr, pCount, nextSeed());
    if (!got) return null;
    return f32(segPtr, got * 5);
  }

  /** Run `steps` integrations without fade; returns all segments concatenated (same 5-float layout). */
  function staticStreamlines(steps) {
    if (!ex || !pCount) return null;
    const total = pCount * steps;
    const bytes = total * 5 * 4;
    if (staticBytes < bytes) {
      free(staticPtr, staticBytes);
      staticPtr = allocF32(total * 5);
      staticBytes = bytes;
    }
    const got = ex.skylab_wind_static(fieldPtr, fw, fh, statePtr, pCount, steps, curW, curH, staticPtr, total, nextSeed());
    if (!got) return null;
    return f32(staticPtr, got * 5);
  }

  /** Render one 64×64 RGBA wind-colour tile; returns a Uint8ClampedArray view (valid until the next wasm call). */
  function colorTile(tx, ty, zoom) {
    if (!ex || !gridRef) return null;
    if (!ex.skylab_wind_color_tile(gridPtr, metaPtr, tx >>> 0, ty >>> 0, zoom >>> 0, TILE_N, tilePtr)) return null;
    return u8c(tilePtr, tileBytes);
  }

  /** Drop particle/static buffers (keeps grid, field and tile buffers for reuse). */
  function resetParticles() {
    if (!ex) return;
    free(statePtr, stateBytes); statePtr = 0; stateBytes = 0; pCount = 0;
    free(segPtr, segBytes); segPtr = 0; segBytes = 0;
    free(staticPtr, staticBytes); staticPtr = 0; staticBytes = 0;
  }

  g.WindEngine = {
    load,
    ready: () => !!ex,
    setGrid,
    buildField,
    initParticles,
    step,
    staticStreamlines,
    colorTile,
    resetParticles,
    get count() { return pCount; },
    get dims() { return { fw, fh, W: curW, H: curH }; }
  };
})(window);
