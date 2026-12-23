//! Skylab · wind particle engine — Rust → WebAssembly.
//!
//! Replaces the per-frame/per-tile maths of the wind layer in `js/radar.js`:
//!   1. `skylab_wind_field_build` — screen-space `(u,v)` field from the wind grid
//!      (Leaflet-compatible Web Mercator inverse + bilinear grid sampling);
//!   2. `skylab_wind_particles_init` / `skylab_wind_step` — particle advection + velocity bins;
//!   3. `skylab_wind_static` — accumulated streamlines for `prefers-reduced-motion`;
//!   4. `skylab_wind_color_tile` — 64×64 RGBA wind-colour tiles.
//!
//! No dependencies, no `wasm-bindgen`; plain `extern "C"` ABI over linear memory, same
//! pattern as `rust/nowcast`. JS allocates buffers with `skylab_alloc`, writes inputs,
//! calls the exports, reads outputs and frees with `skylab_free`.

mod field;
mod mercator;
mod particles;
mod tile;

use std::alloc::{alloc, dealloc, Layout};

use field::Grid;

#[no_mangle]
pub extern "C" fn skylab_wind_abi() -> u32 {
    1
}

/// Allocate `size` bytes (8-byte aligned). Returns 0 on failure.
#[no_mangle]
pub extern "C" fn skylab_alloc(size: u32) -> u32 {
    let size = if size == 0 { 1 } else { size } as usize;
    unsafe { alloc(Layout::from_size_align_unchecked(size, 8)) as u32 }
}

/// Free a buffer previously returned by `skylab_alloc` (same size).
#[no_mangle]
pub extern "C" fn skylab_free(ptr: u32, size: u32) {
    if ptr == 0 {
        return;
    }
    let size = if size == 0 { 1 } else { size } as usize;
    unsafe { dealloc(ptr as *mut u8, Layout::from_size_align_unchecked(size, 8)) };
}

#[inline]
unsafe fn slice_f32<'a>(ptr: u32, len: usize) -> &'a [f32] {
    std::slice::from_raw_parts(ptr as usize as *const f32, len)
}

#[inline]
unsafe fn slice_f32_mut<'a>(ptr: u32, len: usize) -> &'a mut [f32] {
    std::slice::from_raw_parts_mut(ptr as usize as *mut f32, len)
}

#[inline]
unsafe fn slice_u8_mut<'a>(ptr: u32, len: usize) -> &'a mut [u8] {
    std::slice::from_raw_parts_mut(ptr as usize as *mut u8, len)
}

fn grid_from<'a>(grid_ptr: u32, meta_ptr: u32, cells: usize) -> Option<Grid<'a>> {
    if grid_ptr == 0 || meta_ptr == 0 || cells < 4 {
        return None;
    }
    let meta = unsafe { slice_f32(meta_ptr, 8) };
    let data = unsafe { slice_f32(grid_ptr, cells * 2) };
    Grid::from_memory(meta, data)
}

/// Build the screen-space wind field.
/// `grid_ptr`: `u[cols*rows]` then `v[cols*rows]`; `meta_ptr`: 8 f32 `[cols,rows,st,w,s,n,e,flags]`;
/// `view_ptr`: 8 f32 `[origin_x, origin_y, layer_dx, layer_dy, zoom, W, H, wstep]`;
/// `out_ptr`: `fw*fh*2` f32 (`u` plane then `v` plane). Returns `fw | (fh << 16)`, 0 on error.
#[no_mangle]
pub extern "C" fn skylab_wind_field_build(
    grid_ptr: u32,
    meta_ptr: u32,
    view_ptr: u32,
    out_ptr: u32,
) -> u32 {
    if view_ptr == 0 || out_ptr == 0 {
        return 0;
    }
    let view = unsafe { slice_f32(view_ptr, 8) };
    let w = view[5].max(0.0);
    let h = view[6].max(0.0);
    let wstep = view[7].max(1.0);
    let fw = (w / wstep).ceil() as usize + 2;
    let fh = (h / wstep).ceil() as usize + 2;
    if fw == 0 || fh == 0 || fw > 32767 || fh > 32767 {
        return 0;
    }
    let meta = unsafe { slice_f32(meta_ptr, 8) };
    let cols = meta[0] as i32;
    let rows = meta[1] as i32;
    if cols < 2 || rows < 2 {
        return 0;
    }
    let cells = cols as usize * rows as usize;
    let Some(grid) = grid_from(grid_ptr, meta_ptr, cells) else {
        return 0;
    };
    let out = unsafe { slice_f32_mut(out_ptr, fw * fh * 2) };
    field::build_field(&grid, view, out)
}

/// Initialize `count` particles (state layout: 7 f32 arrays of `count`: x,y,ox,oy,age,max_age,speed).
/// Returns 1 on success.
#[no_mangle]
pub extern "C" fn skylab_wind_particles_init(
    state_ptr: u32,
    count: u32,
    w: f32,
    h: f32,
    seed: u32,
) -> u32 {
    let n = count as usize;
    if state_ptr == 0 || n == 0 {
        return 0;
    }
    let st = unsafe { slice_f32_mut(state_ptr, n * particles::STATE_STRIDE) };
    if particles::init(st, n, w, h, seed) {
        1
    } else {
        0
    }
}

/// Advance particles by `dt` (16.67 ms frame units). `seg_cap` is the segment capacity.
/// Returns the number of segments written; each segment is 5 f32 `[x0,y0,x1,y1,bin]`,
/// with `bin < 0` meaning "respawned this step, do not draw".
#[no_mangle]
pub extern "C" fn skylab_wind_step(
    field_ptr: u32,
    fw: u32,
    fh: u32,
    state_ptr: u32,
    count: u32,
    dt: f32,
    w: f32,
    h: f32,
    seg_ptr: u32,
    seg_cap: u32,
    seed: u32,
) -> u32 {
    let n = count as usize;
    let fw = fw as usize;
    let fh = fh as usize;
    if field_ptr == 0 || state_ptr == 0 || seg_ptr == 0 || n == 0 || fw < 2 || fh < 2 {
        return 0;
    }
    if (seg_cap as usize) < n {
        return 0;
    }
    let field = unsafe { slice_f32(field_ptr, fw * fh * 2) };
    let state = unsafe { slice_f32_mut(state_ptr, n * particles::STATE_STRIDE) };
    let seg = unsafe { slice_f32_mut(seg_ptr, n * particles::SEG_STRIDE) };
    particles::step(field, fw, fh, state, n, dt, w, h, seg, seed) as u32
}

/// Run `steps` integrations without fade, writing all segments sequentially into `seg`.
/// Returns total segments written.
#[no_mangle]
pub extern "C" fn skylab_wind_static(
    field_ptr: u32,
    fw: u32,
    fh: u32,
    state_ptr: u32,
    count: u32,
    steps: u32,
    w: f32,
    h: f32,
    seg_ptr: u32,
    seg_cap: u32,
    seed: u32,
) -> u32 {
    let n = count as usize;
    let fw = fw as usize;
    let fh = fh as usize;
    if field_ptr == 0 || state_ptr == 0 || seg_ptr == 0 || n == 0 || fw < 2 || fh < 2 {
        return 0;
    }
    let field = unsafe { slice_f32(field_ptr, fw * fh * 2) };
    let state = unsafe { slice_f32_mut(state_ptr, n * particles::STATE_STRIDE) };
    let seg = unsafe { slice_f32_mut(seg_ptr, seg_cap as usize * particles::SEG_STRIDE) };
    particles::static_streamlines(
        field,
        fw,
        fh,
        state,
        n,
        steps as usize,
        w,
        h,
        seg,
        seed,
    ) as u32
}

/// Render one `n×n` RGBA wind-colour tile for `(tx, ty)` at `zoom`.
/// Returns 1 on success.
#[no_mangle]
pub extern "C" fn skylab_wind_color_tile(
    grid_ptr: u32,
    meta_ptr: u32,
    tx: u32,
    ty: u32,
    zoom: u32,
    n: u32,
    out_ptr: u32,
) -> u32 {
    if out_ptr == 0 || n == 0 {
        return 0;
    }
    let meta = unsafe { slice_f32(meta_ptr, 8) };
    let cols = meta[0] as i32;
    let rows = meta[1] as i32;
    if cols < 2 || rows < 2 {
        return 0;
    }
    let cells = cols as usize * rows as usize;
    let Some(grid) = grid_from(grid_ptr, meta_ptr, cells) else {
        return 0;
    };
    let out = unsafe { slice_u8_mut(out_ptr, n as usize * n as usize * 4) };
    if tile::color_tile(&grid, tx, ty, zoom, n as usize, out) {
        1
    } else {
        0
    }
}
