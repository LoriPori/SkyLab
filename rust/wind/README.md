# rust/wind — Skylab wind particle engine in Rust → WebAssembly

Replaces the per-frame / per-tile maths of the wind layer in `js/radar.js`
(`windBuild`, `windAt`, `windStep`, `windColour`'s 64×64 loop). Compiles to
`js/wind_wasm.wasm`, loaded by `js/wind_engine.js`; the original JS path stays as a fallback
when WebAssembly or the `.wasm` is unavailable.

## Build / test

```bash
rustup target add wasm32-unknown-unknown   # once per machine
npm run build:wasm                          # builds nowcast + wind → js/*_wasm.wasm
node tools/test-wind-wasm.mjs               # Node parity/smoke test (no browser needed)
```

`tools/test-wind-wasm.mjs` compares the wasm screen field and colour tiles against a JS port
of `windSample()`/`windColour()` and steps particles for 40 frames. Rust unit tests live in
`src/*.rs` + `tests/native.rs` (`cargo test` needs a native linker).

## Files

| File | What it does |
|---|---|
| `src/lib.rs` | ABI exports + linear-memory buffer handling |
| `src/mercator.rs` | Leaflet-compatible Web Mercator inverse (world px → lat/lon) |
| `src/field.rs` | `Grid::sample` (port of `windSample`) + `build_field` (port of `windBuild`) |
| `src/particles.rs` | SoA particle state, advection, velocity bins, static streamlines |
| `src/tile.rs` | 64×64 RGBA wind-colour tile generator + `WCOL_LUT` |

## ABI (version 1)

| Export | Meaning |
|---|---|
| `skylab_wind_abi() -> u32` | ABI version (1) |
| `skylab_alloc(size) -> ptr` / `skylab_free(ptr, size)` | 8-byte aligned buffers in linear memory |
| `skylab_wind_field_build(grid_ptr, meta_ptr, view_ptr, out_ptr) -> u32` | builds screen field; returns `fw \| (fh << 16)` |
| `skylab_wind_particles_init(state_ptr, count, w, h, seed) -> u32` | seeds `count` particles |
| `skylab_wind_step(field_ptr, fw, fh, state_ptr, count, dt, w, h, seg_ptr, seg_cap, seed) -> u32` | advances one frame; segments `[x0,y0,x1,y1,bin]`, `bin < 0` = skip |
| `skylab_wind_static(field_ptr, fw, fh, state_ptr, count, steps, w, h, seg_ptr, seg_cap, seed) -> u32` | accumulated streamlines for reduced motion |
| `skylab_wind_color_tile(grid_ptr, meta_ptr, tx, ty, zoom, n, out_ptr) -> u32` | one `n×n` RGBA tile (64) |

Buffer layouts:
- grid: `u[cols*rows]` then `v[cols*rows]` (f32); meta 8 f32 `[cols, rows, st, w, s, n, e, flags]`, `flags & 1` = global tile grid.
- view: 8 f32 `[origin_x, origin_y, layer_dx, layer_dy, zoom, W, H, wstep]` — Leaflet pixel origin + `containerPointToLayerPoint([0,0])`.
- field out: `fw*fh` `u` followed by `fw*fh` `v` (f32).
- particle state: 7 arrays of `count` f32 `[x, y, ox, oy, age, max_age, speed]`.
- segments: 5 f32 each `[x0, y0, x1, y1, bin]`, bins `<12`, `<35`, `<60`, `>=60` km/h (same as `WBK` in `radar.js`).
