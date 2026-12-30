# TODO — Fix checklist

Derived from `fixme.md`. This checklist is reconciled against the current code on 2026-12-13. All confirmed defect entries are resolved; historical checklist items are not assumed to be pending without verifying their implementation.

## P0 — crashes / broken features
- [x] **H1** `js/skyscore.js` — provide `moon`/`daylight` SkyScore reasons.
- [x] **H2** `js/account.js` — keep account-deletion response local and clear global weather state.

## P1 — visible wrong behaviour
- [x] **Mobile orb** — keep the mobile tap target stationary.
- [x] **Signup error feedback** — report connection failures and invalid/non-success responses.
- [x] **M1** AQ trend passes scalar AQI to the level/color logic.
- [x] **M2** Load the weather station on Today.
- [x] **M3** Preserve extras/station fields when switching tabs.
- [x] **M4** Look up the orb lazily for sky effects.
- [x] **M5** Translate audited live radar status strings.
- [x] **M6** Dispatch Portugal rain to the Portugal provider.
- [x] **M7** Translate fuzzy-search result-page strings.
- [x] **M8** Guard missing daily data in favourite cards.
- [x] **LAND-01** Compare full forecast timestamps in SkyScore.
- [x] **LAND-02** Show offline status in the landing world-city section.

## P1 — i18n gaps
- [x] **L2** Language-toggle label reflects the current language.
- [x] **L3** Translate offline forecast messages.
- [x] **L13** Translate the landing world-unavailable message.
- [x] **L24** Translate PWA install messages.
- [x] **L32** Translate the audited static header/tool labels.
- [x] Landing language/unit changes rerender the landing experience; GPS denial preserves it.

## P2 — security / Worker responses
- [x] **M9** Service-worker cache miss returns a controlled error response.
- [x] **M10** Add Google Identity Services' static host to CSP.
- [x] **M11** Require the expected Turnstile action.
- [x] **M12** Return `bodyOr()` errors from the push-test route.
- [x] **L18** Safely construct and insert account avatar URLs.

## P3 — robustness / unhandled rejections
- [x] **L1** Guard polar sunrise/sunset nulls.
- [x] **L4** Add request timeouts to weather and geocoding data fetches.
- [x] **L5** Catch radar initialization rejection at render, tab-init, and scope-change call sites.
- [x] **L6** Catch nowcast engine-load rejection.
- [x] **L14** Null-check the click target.
- [x] **L19** Run the signed-in weather notification loop only while push is enabled/granted; stop it on disable and avoid a geolocation side effect.
- [x] **L20** Catch Google access-token acquisition errors.
- [x] **L21** Avoid terminal output blocks for empty commands.
- [x] **L22** Catch push-toggle errors and refresh push UI.
- [x] **L23** Catch initial and periodic hurricane requests.
- [x] **L25** Handle missing finite rain-probability values.
- [x] **L26** Guard optional weekly sunrise/sunset entries.
- [x] **L28** Clamp clothing-advisor forecast indices.
- [x] **L30** Catch cloud preference-sync rejection.
- [x] **L31** Close the document body before the HTML element.
- [x] **LAND-03** Catch rejection from the landing terminal's initial command.

## P4 — leaks / dead code / cleanup
- [x] **L7** Retain quiz history, prefer questions outside the preceding game, and fill the 30-question game when reuse is unavoidable.
- [x] **L8** Use one delegated spark-tooltip touch listener rather than one listener per open.
- [x] **L9** Remove unused legacy pollen parser/normalizer while keeping active helpers.
- [x] **L10** Remove unused NASA IMERG animation helpers while keeping live satellite-layer support.
- [x] **L11** Remove radar frame-load handlers on re-warm/stop.
- [x] **L12** Limit concurrent city-search forecast requests to batches of three.
- [x] **L15** Preserve stale/partial storm metadata so notices can render.
- [x] **L16** Use finite hurricane-map longitude bounds.
- [x] **L17** Confirmed stale inventory item: the current globe code has no pin-element lookup to guard.
- [x] **L27** Confirmed already corrected: no obsolete `#hero.lnd` selector remains.
- [x] **L29** Disconnect the orb observer on stop/removal.
- [x] **L33** Remove confirmed orphaned orb/terminal selectors; retain still-used privacy and mobile selectors.

## Validation / process
- [x] Reconcile the full `fixme.md` list against current source and update the inventory.
- [x] Run `node --check` for every `js/*.js` file and `cloudflare/worker.js`.
- [x] Run `git diff --check`.
- [x] Add a "known landmines" section to `agent.md` as new ones are found (updated 2026-12-23 with Plan 3/4 wasm landmines).

## 2026-12-19 feature / bug pass
- [x] **UV-01** `js/tabs.js`: fixed the UV hero category so a measured UV of 0 shows "Low" instead of inheriting the daily peak (`risk` uses the current value when daytime and measured; `uvLevel(0)` is explicitly Low).
- [x] **UV-02** `js/tabs.js` / `styles.css`: removed the sun emoji from the UV wheel/gauge and emoji icons from the "What to take" cards, replacing them with inline SVG icons.
- [x] **UV-03** `js/tabs.js`: "What to take" recomputes SPF and sunglasses/shade advice from the *current* UV level (`uvGear`) instead of the stale daily peak; `uvRefresh()` patches hero/gauge/timer/gear in place without rebuilding the pane.
- [x] **UV-04** `styles.css`: increased internal padding on the "Time until burn" text (`.uv-timer-val` / `.uv-timer-val small`).
- [x] **UV-05** `js/interactions.js` / `js/tabs.js`: the skin-type picker updates state and re-renders affected UV nodes via `uvRefresh()` instead of calling `setTab('uv')` (no full refresh).
- [x] **LAND-04** `js/landing.js`: when the unlogged 5-command preview limit is hit, the command is echoed with a localized note before the sign-in prompt (the cap is retained by design).
- [x] **CTY-01** `js/render.js` / `js/radar.js`: fixed intermittent reloading in City View. When data refreshes (`!fresh`) while the Radar tab is active, `render()` now keeps the live `#pane`/map mounted and only refreshes the hero/title/ticker instead of calling `setTab('radar')`, which previously tore down and rebuilt the Leaflet map and reloaded every frame. `radarInit` also gained an idempotency guard (`radarKey`) for an unchanged location+scope.
- [x] **XMAS-01** `xmas.js`: the Santa globe loop is throttled to ~25 fps and skipped when hidden/reduced-motion, cutting mobile CPU/battery use and jank.
- [x] **TX-01** `js/warnings.js`: the hurricane map centers on the closest active hurricane to the user's location (or the strongest storm without a location) rather than a default/blank coordinate.
- [x] **RAD-01** `styles.css` / `js/radar.js`: replaced radar-layer crossfades with instant blocky frame swaps across rain/IPMA/RainViewer/nowcast/sat/cloud/wind/temp tabs; temperature overlays and isobar groups (including GFS forecast scrubbing) swap atomically without overlapping fades.
- [x] **RAD-02** `js/nowcast.js` / `js/nowcast_worker.js`: decode RainViewer grey returns (-10…14 dBZ), feed them through optical flow/advection, preserve grey alpha when painting, cap nowcast zoom at 7, and key the forecast cache by horizon/verify/wantRaw.
- [x] **M3-01** `js/atmos.js`: profile column extraction + time interpolation + mountain masking; Bolton thermodynamics, pseudo-adiabatic parcel, CAPE/CIN/LCL/LFC/EL/freezing/PWAT/shear/lapse diagnostics and known-answer tests.
- [x] **M3-02** `js/tabs.js` / `styles.css`: Science tab skew-T canvas card + GFS hour selector + diagnostics card with SB/MU/ML parcels and plain-language explanation; mobile layout.
- [x] **M3-03** `js/terminal.js`: GFS-column `calc cape/cin/lcl` with `-loc/--gfs/--parcel` and `--test`; new `skewt` ASCII command and `sounding [--raw]`.
- [x] **M4-01** `js/atmos.js`: history tile sampler + RK4 back-trajectories + explanation engine.
- [x] **M4-02** `js/tabs.js` / `js/sky-explained.js` / `styles.css`: trajectory card in Science and Sky Explained with canvas map, explanation, table and controls.
- [x] **M4-03** `js/terminal.js`: `traj` command + quick chip.
- [x] **M4-04** `PYTHON/gfs_tiles.py`: history retention 17 analyses (96 h); client caps to manifest span.
- [x] **BUG-01..06** Bug sweep fixes recorded in `docs/fixme.md` (location race, parcel button state, missing-value averaging, realm-safe tile check, empty colour range, 96 h span honesty).
- [x] **M5-01** `js/atmos.js`: synoptic extrema + 850 hPa fronts + cached regional synoptic grid.
- [x] **M5-02** `js/radar.js` / `styles.css`: A/B via shared synoptic extrema; optional indicative Fronts layer with legend.
- [x] **M5-03** `js/tabs.js` / `js/sky-explained.js` / `js/terminal.js`: Sky Explained synoptic card with fallback; terminal `synoptic` command.
- [x] **BUG-07..11** Fixed SB/MU/ML clicks and load races, terminal `fmt` scope error, Science heading typography, skew-T shading/intersection markers, trajectory map aspect/coastlines.
- [x] **M6-01..03** Polish: PT compass/wind labels + data age, Cache API for v1 GFS fields + offline messages, mobile styles/touch targets, resize redraws, README credits/commands.
- [x] **M6-04** Full i18n coverage pass: PT/EN language switch added to `photoday/archive.html` (static header, empty/offline states, localized dates), complete PT dictionary for footer/landing/radar/photoday/account/helpers labels, locale-aware dates via `LOC()`, localized terminal chrome/help summaries/quick-command output, archive top-bar + mobile styles, service-worker cache bumped.

## 2026-12-23 Plan 3 / Plan 4 bug sweep
- [x] **TRACK-01** `js/radar.js`: geographic storm-cell circles (`L.circle` in metres) and `dtMin`-aware motion arrows.
- [x] **TRACK-02** `js/nowcast.js`: empty `tracks`/`alerts` arrays on `dry`/`nomotion` early returns.
- [x] **TRACK-03** `rust/nowcast/src/track.rs`: match `nowcast.js` centre-latitude formula for `km_per_px`.
- [x] **WIND-01** `js/wind_engine.js`: resolve `wind_wasm.wasm` relative to the script URL.
- [x] **WIND-02** `js/wind_engine.js` / `js/radar.js`: retry cooldown for failed wasm load + warn once.
- [x] **WIND-03** `js/radar.js`: verify `setGrid` before generating wasm colour tiles.
- [x] Add Plan 3/4 wasm landmines to `docs/agent.md` known-landmines section.
- [x] Add two-cell / merge tracking coverage to `tools/test-nowcast-track.mjs`.
- [x] Plan 4 Phase 2: server-side cron push using the same Rust tracker — implemented 2026-12-28 (STORM-01/02 below).

## 2026-12-23 deep sweep
- [x] **ALERT-01** `js/alerts.js`: use existing `icon-192.png` for `skyNotify()` icon/badge defaults (was missing `manifest-icon-192.png`).
- [x] Verified: `node --check` all `js/*.js` + `cloudflare/worker.js` + `tools/*.mjs`; `npm run build`; both wasm Node tests; headless landing boot with no JS exceptions; `wind_engine.js` glue exercised against compiled wasm in a simulated browser context.

## 2026-12-24 nowcast decode + mosaic → worker/Rust (ABI 3)
- [x] **NC-01** `js/nowcast_worker.js`: include `id` in error replies so pending `call()` promises reject instead of hanging 90 s.
- [x] **NC-02** `rust/nowcast/src/decode.rs`: zero-fill output frames (wasm allocator memory is not zeroed); parity test dirties the buffer first.
- [x] **NC-03** `js/nowcast_worker.js` / `js/nowcast.js`: `flow` stage posted by the worker after decode; main forwards stage messages.
- [x] `rust/nowcast/src/decode.rs` + `skylab_decode_frames(rgba_ptr, S, n, out_ptr, stats_ptr)`; ABI bumped to 3; `WASM_ABI = 3`; wasm rebuilt (116.2 KB raw / 47.5 KB gzip).
- [x] Worker builds the tile mosaic itself (OffscreenCanvas + createImageBitmap, progress via `stage` messages) and decodes straight into linear memory; `frames_ptr` handed to `skylab_nowcast` with no JS copy.
- [x] Main-thread fallback when the worker has no OffscreenCanvas: mosaic built in `nowcast.js` and RGBA buffers transferred (`postMessage(msg, [bufs])`); decode still in wasm.
- [x] `js/nowcast.js` `build()` no longer runs `decode()`; reads `now/wet/max/unknown/raw` from the worker reply; dry newest frame short-circuits in the worker (`{dry:true}`).
- [x] Tests: `tools/test-nowcast-decode.mjs`, `tools/test-nowcast-worker.mjs`, `tools/test-nowcast-integration.mjs`; `tools/test-nowcast-track.mjs` ABI check updated to 3.
- [x] `sw.js` cache bumped to `skylab-v46`; `rust/nowcast/README.md` documents ABI 3 + decode.
- [x] Next performance step: move `NC.canvasFrom()` (forecast frame painting, 6 × S² JS pixel loop on the main thread) into the worker/Rust too — done 2026-12-28 (PAINT-01..03 below, ABI 4).

## 2026-12-28 bug sweep
- [x] **TERM-01** `js/core.js` / `js/landing.js` / `js/terminal.js`: lazy-load terminal on `#termBtn` / `[data-term]` clicks; idempotent `termOpen()`.
- [x] **SEC-01** `js/api-docs.js`: stop storing API keys in `sessionStorage`; memory-only input value; versioned docs assets + SW cache bump.
- [x] **API-01** `js/api-docs.js`: add timeout to endpoint-explorer requests.
- [x] **SW-01** `sw.js`: offline fallback returns cached asset/`Response.error()` instead of `index.html` for non-page network-first requests.
- [x] **API-02** `js/api-docs.js` / `api.html`: validate the API key format (`sky_[a-f0-9]{48}`) before "Send request"; reject invalid input client-side with a clear message and focus the field.
- [x] **API-03** `js/api-docs.js` / `api.html`: distinguish client format validation from server key verification; label 401 responses clearly.

## 2026-12-28 second bug sweep
- [x] **LOCK-01** `cloudflare/api/worker.js`: retain last lockdown state on D1 read errors (no fail-open after cache expiry).
- [x] **API-04** `cloudflare/api/worker.js`: missing `api_keys` table returns 401 instead of 502.
- [x] **API-05** `cloudflare/api/worker.js`: reject blank/whitespace numeric parameters.
- [x] **PRIV-01** `js/privacy.js`: fix duplicate section numbering.
- [x] **FC-01** `js/forecast.js`: add fetch timeout and zero-count guards.
- [x] **TERM-02** `js/core.js`: surface lazy terminal init failure.
- [x] **DOC-01** `README.md`: air pressure → air density.
- [x] **SEC-02** `js/api-docs.js`: clear key reveal on sign-out.

## 2026-12-28 public API model endpoints (Claude audit no1)
- [x] **API-06** `cloudflare/api/worker.js`: port the `SLA2` tile decoder (gzip + per-row uint16 delta decoding + bilinear sampling) from `js/atmos.js` into the public API worker; add `GFS_BASE` to `cloudflare/api/wrangler.toml`; cache manifests (5 min) and decoded tiles (LRU 6).
- [x] **API-07** `cloudflare/api/worker.js`: add `GET /public/v1/gfs/profile?lat&lon&hour` (surface + 7 pressure levels 925–200 hPa, 0–72 h with interpolation), `GET /public/v1/ensemble?lat&lon&tz` (31-member daily rain chance ≥ 1 mm and TMAX/TMIN percentiles, up to 192 h) and `GET /public/v1/ensemble/z500?lat&lon&hour` (31-member 500 hPa heights + stats).
- [x] **API-08** `api.html` / `js/api-docs.js` / `README.md`: add the "GFS profiles & ensemble" docs page, group the three new paths in the OpenAPI endpoint explorer, document parameters, response fields, units, caching and errors.

## 2026-12-28 security audit remediation
- [x] **SEC-03** `requireCron` + `CRON_SECRET` for scheduled photoday functions; workflows send header; SETUP.md documents it.
- [x] **SEC-04** server-side image byte sniffing (`sniffImage`) + `bad_image` UI error.
- [x] **SEC-05** daily selection judge fails closed; unreviewed uploads skipped without strikes.
- [x] **SEC-06** `email_verified` exposed by `/api/auth/me` and checked strictly at upload.
- [x] **SEC-07** validate workflow inputs via env vars (no shell interpolation).
- [x] **SEC-08** untrack `.wrangler/` and `supabase/.temp/` caches, ignore them.
- [x] **SEC-09** CSP on api.html/archive.html (incl. noscript style) + remove `/boot` HTML injection.
- [x] **API-06** GFS/GEFS public API endpoints + docs/explorer grouping.
- [x] **WASM-01** checked FFI bounds in Rust + wasm rebuild (`skylab-v58`).

## 2026-12-28 server-side storm push + Rust frame painting (ABI 4)
- [x] **PAINT-01** `rust/nowcast/src/paint.rs` + `skylab_paint_frames(dbz_ptr, S, n, out_ptr)` (ABI 4): exact port of `canvasFrom()` (76-entry palette + soft mosaic-edge fade); every output byte is written (transparent pixels too).
- [x] **PAINT-02** `js/nowcast_worker.js`: `paintWasm()` paints `now` + forecast frames in Rust when `wantPaint`; PNG blobs via `OffscreenCanvas.convertToBlob` when available, RGBA buffers otherwise (transferred). `WASM_ABI = 4`; paint failures leave `painted` unset without killing the wasm engine.
- [x] **PAINT-03** `js/nowcast.js` / `js/radar.js`: `NC.frameURL(res, step)` uses the worker's painted frames (blob or RGBA → canvas) and drops the RGBA reference after URL creation; radar requests `paint: true` (in the forecast cache key); `canvasFrom()` stays as the JS-engine fallback.
- [x] **STORM-01** `cloudflare/storm.js`: server-side storm-cell push for the worker cron — PNG tile decode (`DecompressionStream` + PNG unfilter, RGB/RGBA), 2×2 z7 mosaic, `skylab_decode_frames` + `skylab_nowcast` tracking via the same `js/nowcast_wasm.wasm` (synced copy `cloudflare/nowcast_wasm.wasm`), localized EN/PT push copy.
- [x] **STORM-02** `cloudflare/worker.js` / `cloudflare/wrangler.toml`: `CompiledWasm` import of the tracker, cron every 10 min (`scheduled()` keeps weather push/journal on the half hour), `WORKER_ORIGIN` so tiles go through the cached `/rv/` proxy, `push_storm_seen` table + 30 min per-device cooldown, 20 s scan budget.
- [x] Tests: `tools/test-storm-server.mjs` (PNG filter types, wasm parity, end-to-end tracker → push, cooldown, dry radar, CompiledWasm Module path); paint parity in `tools/test-nowcast-decode.mjs`, worker and integration tests; `tools/build-wasm.mjs` syncs the cloudflare copy; `sw.js` cache bumped to `skylab-v59`.

## 2026-12-28 multilingual API docs (hybrid i18n)
- [x] **I18N-01** `js/api-i18n.js`: language bar with 12 tinted country-code chips (EN, PT, RU, ES, FR, DE, IT, NL, PL, TR, JA, ZH); choice persisted in `skylab_api_lang` and auto-detected from `navigator.language`.
- [x] **I18N-02** `js/api-i18n.js`: hand-authored European Portuguese dictionary (UI strings + 60 whole-sentence templates with `⟦N⟧` placeholders for inline `<code>`), instant and offline; Chrome built-in Translator API (on-device language packs, 30 s cap, cached in `skylab_api_i18n_v9`) handles the other 10 languages with an English fallback and status note on unsupported browsers.
- [x] **I18N-03** `api.html` / `css/api.css` / `js/api-docs.js`: `#langbar` between header and layout, chips with per-language `--tint` via `color-mix` (light + dark), dynamic UI re-translated after key/pager/endpoint renders; `sw.js` treats `js/api-i18n.js` as an API asset (network-first).

## 2026-12-28 Cloudflare Pages build failure
- [x] **DEPLOY-01** `tools/build.mjs`: skip `ml/` in the build and fail on any asset over 25 MiB; rebuilt `dist/` without `dist/ml` (1,656 stale ML files removed from the deploy output).
- [x] **DEPLOY-02** Pages project: build command `npm run build`, output `dist`; untrack `dist/` and ignore it; document in SETUP.md.

## 2026-12-29 landing terminal layout shift
- [x] **LAND-01** `styles.css`: fixed height for `.lx-inline-terminal .term-body.cli` (336px desktop, 300px mobile) + `scrollbar-gutter:stable` so terminal output never changes section height.
- [x] **LAND-01** `js/landing.js`: idle preload of the terminal bundle/context, 700px observer margin, re-init on landing re-render.

## 2026-12-29 API docs i18n rewrite + header language picker
- [x] **I18N-04** `cloudflare/worker.js` / `cloudflare/wrangler.toml`: add `POST /api/translate` (Origin-gated, 120 req/10 min per IP, 160 strings / 24k chars per call) backed by Workers AI `@cf/meta/m2m100-1.2b` with 30-day per-string edge cache (`caches.default`); `[ai] binding = "AI"` added. Deployed `aged-mountain-a883` (aea8039a).
- [x] **I18N-05** `js/api-i18n.js`: replace Chrome built-in Translator (which never produced translations) and the innerHTML-rewriting template engine with in-place text-node translation — links, bold, inline `<code>` and tables are never rewritten; PT dictionary extended with fragment entries (normalized keys) and PT falls back to the worker endpoint for dynamic strings (OpenAPI summaries/descriptions).
- [x] **I18N-06** `api.html` / `css/api.css`: language picker moved into the header under the base URL and restyled with palette tokens only (`--iso` tinted chips via `--mix`, active chip `--high`/`--high-ink`); removed rainbow tints and the separate `.langbar` strip.
- [x] **I18N-07** `js/api-docs.js`: dynamic strings split into stable text nodes so PT translates them (key list, signed-in counts, load errors, `(optional)`), guarded async title translation, translate newly shown pages, and restore every page when switching back to English.

## 2026-12-29 API docs i18n unit-level engine + static dictionaries
- [x] **I18N-08** `cloudflare/worker.js`: replace `@cf/meta/m2m100-1.2b` with `@cf/openai/gpt-oss-20b` — JSON-object batch prompt, 16 strings / 6000 chars per call, 4 concurrent batches, recursive split on failure, strict placeholder-order validation (`placeholderSeq`) so a marker lost or reordered keeps the English source; cache keyed by model tag + lang + sha256 (30 days, `caches.default`). Removed the temporary model override. Deployed `aged-mountain-a883` (7fa3a96a).
- [x] **I18N-09** `js/api-i18n.js`: rewrite the engine around inline runs — each run of text + inline `A/STRONG/EM/CODE/…` is serialized to one template with `{{n}}` element tokens, translated as a whole, and rebuilt from the translated template with the original elements cloned (attributes kept); `parseTranslation` rejects any translation whose markers are missing, duplicated or reordered; records allow `restoreAll()` on language switch/EN; jobs serialized by sequence number + `AbortController`; hidden pages prefetched.
- [x] **I18N-10** `js/api-i18n.js`: `data-i18n-skip` inline spans (key hints, dates, counts, param names) are opaque tokens inside the run instead of run boundaries, so sentences like "Signed in. {{0}} of 3 keys in use…" or "ends in {{0}} · created {{1}}" translate as one unit; attributes (`placeholder`, `title`, `aria-label`) translated too.
- [x] **I18N-11** `js/api-i18n.js` / `i18n/api/{ru,es,fr,de,it,nl,pl,tr,ja,zh}.json`: static per-language dictionaries (325 templates each, generated from the worker endpoint and placeholder-checked) loaded on demand via `loadDict()`; PT embedded dictionary extended to full coverage (0 missing of 303 live templates + dynamic UI); `i18n/api/` served network-first by `sw.js` and copied by `tools/build.mjs`.
- [x] **I18N-12** `js/api-docs.js`: fix `$()` helper — `Object.assign(el, { dataset })` threw "Cannot set property dataset", which broke the signed-in key list and the whole endpoint explorer in every language; now `dataset` entries are assigned onto `el.dataset`; dynamic strings marked with `data-i18n-skip` spans for raw values.
- [x] **I18N-13** Verified in headless Chrome: all 8 pages × EN/PT/RU/JA translate with identical DOM structure (links, `<code>`, tables, steps preserved), RU→DE→JA→PT→FR→EN→ZH→RU switching restores and re-translates cleanly, signed-in key panel + 14 endpoint cards translate with raw values intact; `api.html` assets bumped to `?v=12`, `sw.js` cache `skylab-v64`.

## 2026-12-30 radar flicker on mobile
- [x] **RADAR-01** `styles.css`: keep `.rlayer .leaflet-tile` opacity at 1 so Leaflet's 200 ms per-tile fade can't dip the incoming frame.
- [x] **RADAR-01** `js/radar.js`: `radarLayerReady()` gate for `radarShow()`/`radarTick()` covering both tile layers and image overlays.
- [x] **DOC-02** `api.html`: single-line curl examples + Windows hint.
