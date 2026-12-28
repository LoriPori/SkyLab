# rust/nowcast — Skylab radar nowcast engine in Rust → WebAssembly

This crate is a 1:1 port of the maths in `js/nowcast_worker.js` (radar echo tracking →
motion field → echo objects → advection → verification). It compiles to
`js/nowcast_wasm.wasm`, which the worker loads lazily; the original JS engine stays as the
fallback. The same binary is copied to `cloudflare/nowcast_wasm.wasm` and imported by the
Cloudflare cron worker (`cloudflare/storm.js`) for server-side storm-cell push alerts.

## Build

```bash
rustup target add wasm32-unknown-unknown   # once per machine
npm run build:wasm                          # or: node tools/build-wasm.mjs
```

Output: `js/nowcast_wasm.wasm` (≈117 KB raw, ≈47 KB gzip; also copied to `cloudflare/nowcast_wasm.wasm`). No external crates, no
`wasm-bindgen`, no `wasm-opt` — `std` only, with `opt-level = 3`, `lto = true`,
`panic = "abort"`, `strip = true` in `Cargo.toml`.

## Files (where the JS lives, in Rust)

| File | JS origin (`nowcast_worker.js`) | What it does |
|---|---|---|
| `src/image.rs` | `down2`, `blur3`, `grads`, `bil`, `sample`, `sampleN`, `boxBlur`, `boxBlurWet`, `median`, `medSlope` | image + numeric helpers on flat `f32`/`u8` buffers |
| `src/motion.rs` | `pyramid`, `trackNode`, `globalShift`, `cleanFrames`, `field`, `fillField`, `smoothOnce`, `smoothField`, `nodeAt` | pyramidal Lucas–Kanade optical flow on a 16-px node grid |
| `src/objects.rs` | `openMask`, `box3`, `label`, `segment`, `globalTrend`, `segVelocity`, `objectLayer`, `trendField` | echo segmentation (morphological opening + connected components) and growth/decay trends |
| `src/advect.rs` | `plan`, `advect`, `boxBlurWet` cache | semi-Lagrangian advection, trend application, scale cascade |
| `src/verify.rs` | `scores`, `compare` | hindcast verification (CSI/POD/FAR/bias/MAE, skill vs persistence) |
| `src/track.rs` | (new — Plan 4) | storm-cell tracking across frames + ETA / alert candidates to the user's place |
| `src/decode.rs` | `decode` + palette (`js/nowcast.js`) | RainViewer RGBA → encoded dBZ bytes (76-entry palette hash table, grey-alpha fallback, wet/unknown/weak/max stats) |
| `src/paint.rs` | `canvasFrom` (`js/nowcast.js`) | encoded dBZ → RGBA with the radar palette + soft mosaic-edge fade |
| `src/lib.rs` | `DEF`, `runNowcast`, `onmessage` glue | options struct, pipeline orchestration, the C ABI |

## The JS ↔ WASM contract (no wasm-bindgen)

The module exports seven functions and one memory:

| Export | Meaning |
|---|---|
| `memory` | linear memory shared with JS |
| `skylab_abi() -> u32` | ABI version (currently `4`); the JS loader rejects anything else |
| `skylab_alloc(size) -> ptr` | allocate `size` bytes (8-byte aligned), `0` = out of memory. **Uninitialised**: never assume zeroed memory |
| `skylab_free(ptr, size)` | free a buffer (pass the same size) |
| `skylab_decode_frames(rgba_ptr, S, n, out_ptr, stats_ptr) -> u32` | RGBA frames → encoded dBZ bytes, `0` = ok |
| `skylab_paint_frames(dbz_ptr, S, n, out_ptr) -> u32` | encoded dBZ frames → RGBA (palette + edge fade), `0` = ok |
| `skylab_nowcast(...) -> u32` | run the whole pipeline, `0` = ok |

The only **import** is `env.now() -> f64` (milliseconds; the JS side passes
`performance.now`), used for the `msField` / `msAdvect` / `ms` timing stats.

Call layout (`js/nowcast_worker.js` → `runWasm`):

```
frames (n×S×S u8)  opts (32×f32)  stats (24×f32)  u,v (gw×gh f32)  valid (gw×gh u8)
forecast (horizon×S×S u8)  verify stats (48×f32)  debug prediction (S×S u8)
tracks (513×f32)  alerts (97×f32)
```

`skylab_nowcast` writes everything into those buffers; JS reads them back after the call
(views are re-created from `ex.memory.buffer` because Rust allocations may grow memory and
detach old `ArrayBuffer` views). The worker frees every buffer in a `finally`.

## Decode (ABI 3)

`skylab_decode_frames(rgba_ptr, S, n, out_ptr, stats_ptr)`:

```
rgba  (n×S×S×4 u8)  →  out (n×S×S u8, 0 = no echo, byte = dBZ + 11)  ·  stats (n×4 f32: wet, unknown, weak, maxDbz)
```

- 76 palette entries (`GREY[25]` + `COLOR[51]`, RRGGBBAA) hashed into a 128-slot table built at
  compile time; exact RGB match first, then `grey_by_alpha` for canvas-premultiplied grey pixels
  (alpha ±4, RGB ±20) — identical to `decode()` in `js/nowcast.js`.
- Every output byte is written (including skipped transparent pixels: the allocator does not zero
  memory), so decoding into a reused or dirty buffer is safe.
- `js/nowcast_worker.js` decodes the mosaic straight into linear memory and passes that pointer as
  `frames_ptr` to `skylab_nowcast` — no JS pixel loop and no JS-side copy of the frames. The worker
  builds the tile mosaic itself (OffscreenCanvas + createImageBitmap) when the browser supports it;
  otherwise the main thread builds the mosaic and transfers the RGBA buffers over.
- Node tests: `node tools/test-nowcast-decode.mjs` (wasm vs JS decode on palette/jitter/noise),
  `node tools/test-nowcast-worker.mjs` (worker pipeline: rgba path, tile mosaic, dry, errors),
  `node tools/test-nowcast-integration.mjs` (NC.forecast ↔ worker end-to-end).

## Paint (ABI 4)

`skylab_paint_frames(dbz_ptr, S, n, out_ptr)`:

```
dbz (n×S×S u8, 0 = no echo)  →  out (n×S×S×4 RGBA)
```

- Exact port of `canvasFrom()` in `js/nowcast.js`: palette colour + alpha from the same 76-entry
  table, alpha multiplied by `clamp(edge · 1.35, 0, 1)` with `edge = min(x, S−1−x, y, S−1−y) / max(4, S·0.055)`.
- Every output byte is written (no-echo pixels → transparent black), because `skylab_alloc` returns
  uninitialised memory.
- `js/nowcast_worker.js` calls it for the newest + forecast frames when the request sets `wantPaint`
  (`NC.forecast({paint:true})`), and encodes the RGBA frames to PNG blobs with OffscreenCanvas when
  available (else transfers the RGBA buffers). `tools/test-nowcast-decode.mjs` checks byte parity
  with the JS `canvasFrom()` formula.
- `cloudflare/storm.js` uses `skylab_decode_frames` + `skylab_nowcast` (not paint) in the cron
  worker; `tools/test-storm-server.mjs` covers the PNG tile path and end-to-end tracker → push.

## Rust concepts worth noticing (if you're learning)

- **Slices over raw memory**: inputs/outputs are `&[u8]` / `&mut [f32]` built with
  `slice::from_raw_parts_mut` inside the exported function. Safe Rust everywhere else.
- **Owned buffers**: `Vec<f32>`, `Vec<u8>` mirror the JS typed arrays; `clone()` where JS
  shared a reference (e.g. the smoothed motion field).
- **`Option<T>` instead of `null`**: `gmed: Option<(f32, f32)>`, `Scores.csi: Option<f32>`
  (JS `null`), written out as `f32::NAN` in the stats arrays.
- **No GC**: the `SmoothCache` (`HashMap<(usize, usize), Rc<Vec<f32>>>`) caches the cascade
  blur by base-buffer address + radius, the same trick as the JS `WeakMap`, with `Rc` so the
  lookup is a pointer clone instead of a 4 MB copy.
- **Structs + `impl`**: `Opt` replaces the `DEF` object; `Field`, `Plan`, `ObjLayer` replace
  the ad-hoc `{u, v, gw, gh, …}` objects.
- **`panic = "abort"`**: a panic traps the WASM call; the JS glue catches the `RuntimeError`
  and silently falls back to the JS engine (`wasmDead = true`).
- **Zero-copy data flow**: JS copies frames into linear memory once, Rust copies results
  back once per call — no per-pixel boundary crossings.

## Parity notes

- The JS engine works in `f64` with `Float32Array` storage; Rust uses `f32` throughout.
  Result: motion vectors agree to ~1e-4 px, forecast pixels differ at ~0.003 % of pixels
  (bin-boundary flips in nearest-neighbour sampling / `round()`), and verification scores
  are identical in tests.
- `engine: 'js'` in a worker message forces the JS path (used by parity tests).

## Changing options

`Opt` in `lib.rs` is parsed from the 32-float block built by `optBlock()` in
`js/nowcast_worker.js`. Slots 0..18 are the original nowcast options, `o[19]` is the tracking
flag and `o[20..29]` carry the Plan 4 inputs (place lat/lon, radius km, min dBZ, max ETA min,
frame interval min, mosaic zoom/cx/cy/grid). If you add a field, bump `skylab_abi()` and
`WASM_ABI`, and update both sides.

## Plan 4 tracking outputs (ABI 2)

- `tracks` buffer: `[count, (id, cx, cy, vx, vy, area, peakDbz, meanDbz, trendDbz, state, hits, misses, etaMin, missKm, bearing, dbzArrival) × ≤32]`
  - `cx,cy` in L0 (S/2) pixels; `vx,vy` in L0 px per radar frame; `state` 0 new / 1 mature / 2 dissipating; `etaMin < 0` = does not enter the alert radius.
- `alerts` buffer: `[count, (trackId, severity, etaMin, dbz, missKm, key) × ≤16]` — `severity` 1 moderate / 2 heavy, `key` is a 24-bit dedup hash.
- Node test: `node tools/test-nowcast-track.mjs` (synthetic moving cell → persistent ID, velocity, ETA and alert checks).
