# AGENT — Working in this repository

Guidance for an AI/engineer agent modifying Skylab. Read this before editing.

## What this is
Vanilla-JS weather web app (no framework, **no build step**). Classic `<script>` files share one
global scope; load order is defined in `js/load-order.txt` and mirrored in `index.html`.
Deployed to GitHub Pages from the **flat** repo `LoriPori/SkyLab` (root `index.html`, `styles.css`,
`fonts/`, `js/`, `sw.js`, `manifest.webmanifest`, `early.js`, icons).

## Structure: local mirror vs deployed (IMPORTANT)
The local working folder is **nested** (`HTML/`, `CSS/`, `WEB/`, `MD/`, `js/`), but the remote is
**flat**. Do not assume local paths equal deployed paths.
- Local `HTML/index.html` → remote `index.html`
- Local `CSS/styles.css`   → remote `styles.css`
- Local `CSS/xmas.css`     → remote `xmas.css`
- Local `WEB/manifest.webmanifest` → remote `manifest.webmanifest`
- Local `js/*`             → remote `js/*`

Because of this, "missing asset" reports (fonts, icons, `early.js`, `sw.js`) are usually **mirror
artifacts, not deployed bugs**. Verify against the flat remote before "fixing" a path.

## How to change code safely
1. Read the target file and its neighbours; match existing style (dense, terse, `const`/arrow fns,
   no semicolons-optional — follow the file).
2. Keep classic-script globals intact; don't introduce modules/imports.
3. After editing, run `node --check js/<file>` (and `node --check js/i18n.js` for dict edits).
4. Commit only the files you changed.

## i18n system (critical)
- Source strings are **English**; `js/i18n.js` holds the `PT` dict + `PT_RX` regex table.
- A `MutationObserver` auto-translates text nodes/attributes **only for strings present in `PT`**.
  So a new user-facing English string will stay English in PT until you add it to `PT`.
- Use `tr('...')` for JS-set strings, or add the key to `PT`. `T2(en,pt)` for inline both-language.
- `LOC()` returns the locale (`pt-PT`/`en`); `LANG` is `'pt'`/`'en'`.

## Deploy / push workflow (flat remote, nested local)
Do **not** `git init` in the nested folder and push the whole tree (it would restructure the site).
Instead, build the commit from a temp clone of the remote and copy only changed files to their
flat paths:
```
$tmp = "$env:TEMP\kilo\skylab_push"
git clone --depth 1 https://github.com/LoriPori/SkyLab.git $tmp
Copy-Item -LiteralPath "js\tabs.js" -Destination "$tmp\js\tabs.js" -Force   # repeat per file
git -C $tmp add js/tabs.js
git -C $tmp commit -m "..."
git -C $tmp push origin main
Remove-Item -Recurse -Force $tmp
```
The remote baseline already matches the local files (apart from your edits), so the pushed diff is
exactly your change.

## Conventions & gotchas
- Service worker (`js/sw.js`) is **network-first**; bump the cache `C` version when shell files change.
- `data` is a **global** (current weather). Never shadow it with `const data` inside a function that
  also assigns the global (see H2).
- Pollutant/AQI values are **µg/m³ for every species**; compare to WHO limits via ratio
  (length, colour and "main pollutant" all use the same ratio scale).
- Timestamps: `idx0()` aligns hourly arrays to `data.current.time`; the air-quality API has its own
  `current.time` — align to that for AQI series.
- i18n date/time: use `LOC()`, not hardcoded `'en'`.

## Known landmines (see fixme.md for full list)
- `SKY_WHY` must contain every key added to a score's `why` (e.g. `moon`) — H1.
- Don't cache DOM lookups at module load for nodes created later (e.g. `#orb`) — M4.
- `extras` is reassigned in `loadExtras`; mutate fields to preserve `station` — M3.
- Avatar URLs go into CSS `url()` — escape or use `img.src` — L18.
- `rust/nowcast` ABI is **4**: 32-float opts block + `tracks`/`alerts` buffers + `skylab_decode_frames` + `skylab_paint_frames`; bump `skylab_abi()` and `WASM_ABI` together (and `STORM_WASM_ABI` in `cloudflare/storm.js`).
- `skylab_alloc` returns **uninitialised** memory — any wasm output buffer must be fully written (see `decode.rs` zero-fill / `paint.rs`) or read only up to the count written.
- Worker error replies must include the request `id` (`postMessage({id, error})`), or `call()` in `nowcast.js` waits for the 90 s timeout.
- Nowcast mosaic/decode run in the worker: `NC.forecast` sends a tile spec (`tiles`) when the worker supports OffscreenCanvas, otherwise transfers RGBA buffers (`rgba`); `frames` is the legacy pre-encoded path. Stage progress arrives as `{type:'stage', id, stage, done, total}`.
- Forecast-frame painting runs in Rust (`skylab_paint_frames`) only when the request sets `wantPaint` (`NC.forecast({paint:true})`, used by the radar); the reply's `painted` frames are PNG Blobs (worker OffscreenCanvas) or RGBA buffers (transferred). `NC.frameURL()` drops `step.paint` after making the URL; `canvasFrom()` is the JS-engine fallback only.
- `cloudflare/nowcast_wasm.wasm` is a copy of `js/nowcast_wasm.wasm` used by the cron worker's server-side storm tracker (`cloudflare/storm.js`, imported via the `CompiledWasm` rule); `npm run build:wasm` writes both and `tools/test-storm-server.mjs` asserts they are byte-identical.
- Worker cron is `*/10 * * * *`; `scheduled()` gates the weather push / journal jobs on `minute % 30 === 0` and runs the storm scan every 10 min. The storm scan fetches tiles through `WORKER_ORIGIN + /rv/...` (shared edge cache + RainViewer retry) and stores a 30-minute per-device cooldown in `push_storm_seen` (auto-created; no ALTER migration).
- Nowcast tracker coordinates are **L0 (S/2) pixels**; full-res S px = 2×L0, and cell radius uses `res.kmPerPx`.
- `rust/wind` wasm URL is resolved from `js/wind_engine.js`'s own script URL — don't hardcode `location.href`.
- `windColour()` must confirm `WindEngine.setGrid(currentGrid)` before wasm tiles; otherwise fall back to the JS loop.
- Rebuild wasm with `npm run build:wasm` (needs `cargo` on PATH; writes `js/nowcast_wasm.wasm`, `js/wind_wasm.wasm` and `cloudflare/nowcast_wasm.wasm`) and bump `sw.js` cache when `js/*` or wasm changes.

## Definition of done
- `node --check` passes for every touched JS file.
- No new i18n string without a `PT` entry.
- `docs/fixme.md` / `docs/todo.md` updated if you fix or find something.