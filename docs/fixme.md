# FIXME — Confirmed defects

Audit scope: the flat deployed application, its classic-script UI, the Cloudflare Worker, and the active landing experience. The entries below were reconciled against the current code on 2026-12-13. **No confirmed pending defects remain from this inventory.** Several historical entries were already fixed before this pass; they are recorded as resolved, not repeated as open work.

## Resolved

### High / medium

- **H1** — `js/skyscore.js`: added/verified `moon` and `daylight` reasons so nighttime Stargazing cannot dereference an absent translation.
- **H2** — `js/account.js`: account deletion uses a separate response variable and resets the shared weather data after success.
- **M1** — `js/tabs.js`: AQ trend color uses a scalar current AQI.
- **M2** — `js/tabs.js`: Today-tab initialization loads the weather station.
- **M3** — `js/tabs.js`: extras are mutated, preserving station state when changing tabs.
- **M4** — `js/sky-fx.js`: the orb element is looked up lazily when positioning it.
- **M5** — `js/i18n.js` / `js/radar.js`: the audited live radar status strings have Portuguese entries.
- **M6** — `js/radar.js`: Portugal rain scope dispatches to the Portugal provider.
- **M7** — `js/i18n.js` / `js/search.js`: fuzzy-search result-page strings have Portuguese entries.
- **M8** — `js/misc.js`: favourite cards tolerate missing daily forecast data.
- **M9** — `sw.js`: cache misses return `Response.error()` rather than rejecting `respondWith` with `undefined`.
- **M10** — `index.html`: Google Identity Services' `https://www.gstatic.com` host is allowed by CSP.
- **M11** — `cloudflare/worker.js`: Turnstile verification rejects a missing action as well as a mismatched action whenever an expected action is required.
- **M12** — `cloudflare/worker.js`: push-test returns the `bodyOr()` error response (including 413) instead of continuing with an empty body.

### Low / robustness

- **L1** — `js/helpers.js`: polar-day/night sunrise/sunset nulls no longer become epoch dates or a false zero-daylight reading; unavailable values display as unavailable.
- **L2** — `js/i18n.js`: the language toggle describes the destination language based on the current language.
- **L3** — `js/i18n.js` / `js/data.js`: offline forecast strings are translated.
- **L4** — `js/data.js`: weather, reverse-geocode, and geocoding requests have abort timeouts.
- **L5** — `js/render.js`, `js/tabs.js`, and `js/radar.js`: asynchronous radar initialization has rejection handlers at the render, tab-init, and scope-change call sites.
- **L6** — `js/hero.js`: nowcast engine-load rejection is contained.
- **L7** — `js/facts.js`: quiz history is retained when a game needs recycled questions; questions outside the preceding game are preferred, with a fallback to fill all 30 question slots when necessary.
- **L8** — `js/sky-explained.js`: spark-tooltip outside-touch handling uses one delegated document listener rather than adding a closure for each open.
- **L9** — `js/tabs.js`: removed the unused legacy pollen parser/normalizer; retained `pLevel` and `LVL`, which the active Open-Meteo path uses.
- **L10** — `js/radar.js`: removed unused IMERG probe/animation/legend code; retained the shared NASA GIBS satellite layer helpers used by the live satellite tab.
- **L11** — `js/radar.js`: radar frame load handlers are removed on re-warm and radar stop.
- **L12** — `js/search.js`: result forecast requests run in batches of three rather than launching up to ten concurrently.
- **L13** — `js/i18n.js`: the world-unavailable landing message is translated.
- **L14** — `js/interactions.js`: the click target is null-checked before activation.
- **L15** — `cloudflare/worker.js` response handling in `js/warnings.js`: stale and partial metadata emitted by `/storms` is preserved so the UI's existing notices are reachable.
- **L16** — `js/warnings.js`: hurricane-map bounds use finite longitude limits.
- **L17** — reviewed as a stale inventory item: the current `js/globe.js` has no `pinEl`/`#gpin` reference or unguarded pin operation to fix.
- **L18** — `js/account.js` / `js/mobile.js`: avatar CSS is built only from canonical HTTPS URLs and escaped before being inserted into markup.
- **L19** — `js/account.js` / `js/misc.js`: the signed-in weather notification interval runs every ten minutes only while push notifications are enabled and browser permission is already granted; enabling/disabling push starts/stops it, and it no longer requests geolocation as a side effect.
- **L20** — `js/account.js`: synchronous throws and promise rejections from Google token acquisition are handled and shown in the auth UI.
- **L21** — `js/terminal.js`: an empty command is checked before creating an output block.
- **L22** — `js/misc.js`: push-toggle failures are caught, surfaced to the user, and followed by a UI refresh.
- **L23** — `js/misc.js`: initial and periodic hurricane fetches have rejection handlers.
- **L24** — `js/i18n.js`: PWA installation messages are translated.
- **L25** — `js/mobile.js`: the rain tile handles a forecast with no finite probability values.
- **L26** — `js/mobile.js`: weekly sunrise and sunset details are independently guarded.
- **L27** — reviewed as already corrected: the current mobile code does not contain the obsolete `#hero.lnd` lookup; the active hero class is `land`.
- **L28** — `js/orb.js`: clothing-advisor hour lookups clamp to the last forecast hour.
- **L29** — `js/orb.js`: the orb's IntersectionObserver disconnects on stop, including removal of its canvas.
- **L30** — `js/start.js`: cloud-preference sync rejection is handled.
- **L31** — `index.html`: `</body>` precedes `</html>`.
- **L32** — `js/i18n.js`: the audited static header/tool labels have Portuguese dictionary entries.
- **L33** — `styles.css`: removed confirmed orphaned `#orb.moon` and `.term-tabs` rules. Kept `.pv-*` and mobile hero selectors that still have live producers; the prior inventory's blanket classification of these selectors as dead was too broad.

### Landing scan

- **LAND-01** — `js/landing.js`: SkyScore compares full forecast timestamps and displays an explicit empty state when no future forecast hours remain.
- **LAND-02** — `js/landing.js`: the world-city status changes to a localized offline state without overwriting already rendered readings.
- **LAND-03** — `js/landing.js`: the first terminal command has a rejection handler that renders the localized request-failed status.

## 2026-12-19 changes (implemented)

- **UV-01** — `js/tabs.js`: the UV hero category could inherit the daily peak when the current UV was 0, showing "Moderate"/"High" for a zero reading. `risk` now uses the measured current UV when it is daytime and measured (and `uvLevel(0)` is explicitly "Low").
- **UV-02** — `js/tabs.js` / `styles.css`: removed the sun emoji from the UV gauge and emoji icons from the "What to take" cards; replaced with inline SVG icons (and added `.uv-gi-icon svg` sizing).
- **UV-03** — `js/tabs.js`: the "What to take" recommendations were based on the daily peak (`peak`) and static text. They are now recomputed from the current UV level in `uvGear()`.
- **UV-04** — `js/tabs.js` / `styles.css`: added `uvRefresh()`, which patches the hero/gauge/timer/gear in place without rebuilding the UV pane.
- **UV-05** — `js/interactions.js`: the skin-type picker now persists `uvPhototype` and calls `uvRefresh()` instead of `setTab('uv')`, avoiding a full tab/page re-render.
- **UV-06** — `styles.css`: increased padding on the "Time until burn" text (`.uv-timer-val` / `.uv-timer-val small`).
- **LAND-04** — `js/landing.js`: when the unlogged 5-command preview limit is reached, the command is echoed with a localized note before the sign-in prompt. (The preview cap itself is retained intentionally.)
- **CTY-01** — `js/render.js` / `js/radar.js`: fixed intermittent reloading in City View. When data refreshes (`!fresh`) while the Radar tab is active, `render()` keeps the live `#pane`/map mounted and only refreshes the hero/title/ticker instead of calling `setTab('radar')`, which previously tore down and rebuilt the Leaflet map and reloaded every frame. `radarInit` also gained an idempotency guard (`radarKey`) for an unchanged location+scope.
- **XMAS-01** — `xmas.js`: the Santa globe RAF loop now caps redraws to ~25 fps and does no work when the tab is hidden or reduced-motion, reducing mobile CPU/battery use and jank.
- **TX-01** — `js/warnings.js`: `hurrMap` now centers on the closest active hurricane to the user's location (or the strongest storm when no location is available) with a distance-derived zoom, instead of `fitBounds`/a default coordinate.
- **RAD-01** — `styles.css` / `js/radar.js`: removed radar-layer crossfades (`.rlayer`, `.rtemp`, `.isoln`/label animations, cloudy background/filter transitions, Leaflet tile fade). `radarShow()` now swaps frames in one tick (old frame stays until the new one is ready, then no overlap), `tempRender()` swaps the temperature overlay without a 1.1 s fade, and `isoDraw()` replaces isobar groups immediately so GFS forecast scrubbing does not leave overlapping/fading pressure lines.
- **RAD-02** — `js/nowcast.js` / `js/nowcast_worker.js`: nowcast now decodes RainViewer's semi-transparent grey returns (dBZ -10…14, alpha-matched for canvas premultiply round-trips) instead of discarding every partial-alpha pixel. Encoded frames use a dBZ offset (0 = no echo), grey returns feed LK motion/objects/advection, canvas painting preserves their palette alpha, max zoom is capped at RainViewer's z7 limit, and the forecast cache key includes horizon/verify/wantRaw.
- **M3-01** — `js/atmos.js`: added shared profile-column extraction (`columnAt`) from the M1 profile tiles with time interpolation and below-ground level masking using surface pressure, plus pure thermodynamics (`esHPa`, `tdFromE`, `lclTempK`, `thetaK`, `thetaEVal`, `rhFromQT`, `qFromTd`), pseudo-adiabatic parcel ascent, and `diagnose()` for CAPE/CIN/LCL/LFC/EL/freezing level/PWAT/0–6 km shear/700–500 lapse rate and `thermoTest()` known-answer checks.
- **M3-02** — `js/tabs.js` / `styles.css`: Science tab now has a canvas skew-T card (T/Td, dry/moist adiabats, mixing-ratio lines, wind barbs, CAPE/CIN shading, LCL/LFC/EL/0 °C markers) tied to a GFS forecast-hour selector, plus a convection/stability diagnostics card with SB/MU/ML parcel selector, severity chips, plain-language PT/EN interpretation, loading/error/offline states and mobile-safe styles.
- **M3-03** — `js/terminal.js`: `calc cape|cin|lcl` now use the real GFS profile column when `-loc`/`--gfs`/`--parcel` is given and state their source; added `calc cape --test` known-answer checks, `calc cin`, `skewt` (ASCII skew-T + diagnostics) and `sounding [--raw]`, with strict flag/argument validation.
- **M4-01** — `js/atmos.js`: added GFS history tile sampling (`historyTile`, `histSample`), RK4 Lagrangian back-trajectories (`trajectories`, 15 min steps, u/v/ω, 6-hourly analyses interpolated in space/time/ln p) and rule-based air-mass explanation (`explainTraj`, curated region table, confidence from reached duration, level spread and speed).
- **M4-02** — `js/tabs.js` / `js/sky-explained.js` / `styles.css`: added the "Where did this air come from?" card to Science and Sky Explained with 24/48/72/96 h and height/temperature/humidity colour selectors, canvas trajectory map with 12 h ticks, PT/EN explanation with confidence, accessible 6-hourly table, loading/error/offline states and mobile layout.
- **M4-03** — `js/terminal.js`: added `traj [-loc <city>] --back <hours> [--level <hPa>]` command (validated range 6–120 h / 200–1000 hPa), quick-command chip and help tip.
- **M4-04** — `PYTHON/gfs_tiles.py`: increased `HIST_N` from 16 to 17 analyses so future history tiles cover the full 96 h offered by the trajectory UI (client still caps honestly to the manifest's available span).

## 2026-12-19 bug sweep

- **BUG-01 (high)** — `js/tabs.js`: switching city while a skew-T or trajectory request was in flight could render the previous city's data in the new card and store the wrong coordinates in trajectory state. Both loaders now capture lat/lon before awaiting and discard results if the active `place` changed. Also guarded the trajectory cache-restore path against a null `place`.
- **BUG-02 (medium)** — `js/tabs.js`: the SB/MU/ML parcel buttons always rendered SB as pressed after a tab re-render even when `sciAtm.parcel` was still MU/ML, so the highlighted button disagreed with the parcel used for diagnostics. Buttons now render `aria-pressed` from state.
- **BUG-03 (medium)** — `js/atmos.js`: `explainTraj()` averaged missing origin temperature/humidity/height as 0, biasing the "warmer/cooler/drier" statements. It now averages only finite values and renders `—` when unavailable.
- **BUG-04 (low)** — `js/atmos.js`: `parseTile()` rejected valid `ArrayBuffer`s created in another realm via `instanceof ArrayBuffer` (broke Node/worker-like harnesses). Replaced with a structural `byteLength` check.
- **BUG-05 (low)** — `js/tabs.js`: trajectory colour scaling called `Math.min(...vals)` on an empty array when a path had no finite T/RH/z values, producing `Infinity` bounds. Added empty-array fallbacks.
- **BUG-06 (low)** — `js/tabs.js` / `PYTHON/gfs_tiles.py`: the trajectory UI offered 96 h while history tiles only spanned 90 h (16 analyses). The client now reports the cap explicitly, and the pipeline retains 17 analyses (96 h) on its next run.
- **M5-01** — `js/atmos.js`: added synoptic analysis module — `synopticExtrema()` (box-smoothed PMSL, union-find prominence, value thresholds, minimum separation, refined position/value), `synopticFronts()` (850 hPa θe thermal front parameter, connected components, minimum length, warm/cold classification by thermal advection) and `synopticRegion()` (1° regional grid from profile tiles + global PMSL from v1/map fields, cached).
- **M5-02** — `js/radar.js` / `styles.css`: A/B pressure markers now come from `SkyAtm.synopticExtrema()` (old logic kept only as fallback); added an off-by-default **Fronts** toggle on the radar map with warm/cold dashed polylines, a legend and an “automatic detection — indicative” note; reloads when the GFS hour changes.
- **M5-03** — `js/tabs.js` / `js/sky-explained.js` / `js/terminal.js`: added a synoptic analysis card to Sky Explained (nearest A/B centres, distances/directions, detected fronts, honest fallback when data is missing) and a `synoptic [-loc] [--at]` terminal command.
- **BUG-07 (high)** — `js/tabs.js`: SB/MU/ML parcel buttons did not switch because the click handler was only attached to the skew-T card, while the buttons live in the diagnostics card. Delegated the handler to both cards, added explanatory tooltips/legend, and made each skew-T load token-based so rapid parcel/hour changes cannot overwrite a newer result.
- **BUG-08 (high)** — `js/terminal.js`: `sounding` (and `skewt`/`traj` formatting) failed with “fmt is not defined” because the new commands are registered outside the `SkyTerm` IIFE where `fmt` lives. Added a local `tFmt` helper for the new commands.
- **BUG-09 (medium)** — `styles.css`: Science tab card headings used a serif 24 px style in the new cards while existing cards use the global uppercase 12 px `h3` style. Unified `.sci-atm-h h3` with the global card heading style on desktop and mobile.
- **BUG-10 (medium)** — `js/tabs.js`: skew-T CAPE/CIN shading was drawn as disconnected per-segment quads and intersections were hard to read. Now uses contiguous filled polygons per region, explicit LFC/EL/LCL dots with temperature labels at the parcel/environment intersections, and labels the wind barbs on the right.
- **BUG-11 (medium)** — `js/tabs.js`: trajectory map stretched the bounding box to the canvas aspect (flat/compressed look), ignored latitude scaling and had no geographic context. Now uses an aspect-preserving cos(lat) equirectangular projection, higher-resolution canvas, world-atlas coastlines/borders, proper graticule and labels.
- **M6-01** — `js/tabs.js`: i18n polish — Portuguese compass directions in the synoptic card (`SO/O/NO`), localized skew-T wind-barb label, and data age/cycle shown in the trajectory and synoptic cards.
- **M6-02** — `js/atmos.js` / `js/tabs.js`: offline polish — v1 GFS fields (used for synoptic PMSL) are now cached in the existing Cache API bucket alongside profile/history tiles, and the skew-T/synoptic cards show offline-specific messages instead of generic errors when tiles are unavailable.
- **M6-03** — `styles.css` / `js/tabs.js` / `README.md`: mobile polish for the Fronts toggle/legend, atmosphere tables and new cards (44 px touch target, wrapping, no overflow); debounced canvas redraw on resize/orientation change for skew-T and trajectory maps; README credits updated with NOAA/NCEP GFS, Bolton (1980), pseudo-adiabatic parcel, indicative TFP fronts and the new terminal commands.
- **M6-04** — `photoday/archive.html` / `js/photoday-archive.js` / `css/photoday.css` / `js/i18n.js` / `js/photoday-*.js` / `js/radar.js` / `js/tabs.js` / `js/landing.js` / `js/helpers.js` / `js/hero.js` / `js/sky-explained.js` / `js/account.js` / `js/terminal.js` / `js/xmas.js` / `early.js` / `sw.js`: full PT/EN completeness pass — archive page language switch with translated header, empty and offline states and localized dates; missing PT entries for footer, landing place names, Photo of the Day modals, radar labels/attribution, air-quality/Skew-T labels and account placeholders; locale-aware dates everywhere via `LOC()`; localized trajectory stop reasons; terminal chrome, help summaries and quick-command outputs translated; meta/OG/Twitter descriptions update on language change; service-worker cache bumped to v32.

## Verification notes

- Historical checklist entries were not assumed to be pending: each was checked against the current implementation. In particular, the current source already contained several fixes (including H1/H2, M1–M10 except the specific M11/M12 Worker changes in this pass, L2/L3/L5/L13/L14/L21/L23/L24/L27/L31 and LAND-02).
- `node --check` passes for every `js/*.js` file and `cloudflare/worker.js`; `git diff --check` passes.
- No browser-driven integration suite or deployed Worker test harness is configured in this repository; those paths were validated by source inspection and syntax checks rather than live service calls.

## 2026-12-23 Plan 3 / Plan 4 bug sweep

### Sweep 1
- **TRACK-01 (medium)** — `js/radar.js`: storm-cell overlay drew `L.circleMarker` with a pixel radius derived from cell area, so cell footprints were not geographic and did not scale with map zoom; the motion arrow also assumed a 10-minute frame interval. Now uses `L.circle` with radius in metres (`area` in L0 px → km via `res.kmPerPx`) and a 15-minute arrow scaled by `res.dtMin`.
- **TRACK-02 (low)** — `js/nowcast.js`: the `dry` and `nomotion` early returns omitted `tracks`/`alerts`, unlike the success result. Both now return empty arrays so callers never read `undefined`.
- **TRACK-03 (low)** — `rust/nowcast/src/track.rs`: `Geo::from_opt` derived `km_per_px` from the Mercator midpoint latitude while `nowcast.js` uses the arithmetic mean of the north/south bounds. Matched the JS formula so Rust ETA speeds and overlay distances agree.

### Sweep 2
- **WIND-01 (medium)** — `js/wind_engine.js`: the wasm URL was built as `new URL('js/wind_wasm.wasm', location.href)`, which resolves wrongly on a sub-path deployment without a trailing slash or a page under a sub-folder. Now resolved relative to `document.currentScript.src` with a `js/` fallback.
- **WIND-02 (low)** — `js/wind_engine.js` / `js/radar.js`: a failed wasm load latched permanently and warned on every view change. Added a 60 s retry cooldown and a warn-once guard in `updateWindVectors`.
- **WIND-03 (low)** — `js/radar.js`: `windColour()` could generate wasm colour tiles against a stale grid if `setGrid` failed for the current grid. `createTile` now checks `setGrid(g)` before using wasm and falls back to the JS tile loop.

## 2026-12-23 deep sweep (all files / relations)

- **ALERT-01 (low)** — `js/alerts.js`: `skyNotify()` defaulted notification `icon`/`badge` to `manifest-icon-192.png`, which does not exist in the flat site (assets are `icon-192.png` / `icon-512.png`, per `manifest.webmanifest`). Fixed to `icon-192.png` so storm-cell notifications and all other local notifications no longer request a 404 image.

## 2026-12-24 nowcast decode + mosaic → worker/Rust (ABI 3)

- **NC-01 (medium)** — `js/nowcast_worker.js`: error replies were posted as `{error}` without the request `id`, so `call()` in `js/nowcast.js` never settled and the promise hung until the 90 s timeout whenever a worker-side failure happened (now reachable via worker-side tile fetches). Error replies now carry `id`.
- **NC-02 (medium, landmine)** — `rust/nowcast/src/decode.rs`: `skylab_alloc` returns **uninitialised** memory (the allocator hands back chunks that still hold stale headers), and the decode loop skipped transparent pixels with `continue`, leaving garbage in the output. `decode_frames` now zero-fills each output frame before the loop; `tools/test-nowcast-decode.mjs` dirties the output buffer with `0xEE` first to lock this in.
- **NC-03 (low)** — `js/nowcast.js`: the `'flow'` stage callback was emitted before the worker call; with the mosaic moved into the worker that would show "tracking rain cells" while tiles were still downloading. The worker now posts `stage:'flow'` itself after decode; main forwards `stage` messages to the caller's `onStage`.

## 2026-12-28 bug sweep (terminal + API docs)

- **TERM-01 (high)** — `js/core.js` / `js/landing.js` / `js/terminal.js`: `terminal.js` is lazy-loaded, and `#termBtn`, the footer `[data-term]` link and the mobile Terminal row only worked after it had already loaded (e.g. after the landing terminal section entered view). Clicking the top-bar Terminal button before that did nothing. Added `termOpenLazy()` in `core.js` with a delegated `#termBtn, [data-term]` click handler that ensures the `terminal` bundle loads and then opens it; `lxOpenTerminal()` now uses the same helper, and `termOpen()` is idempotent while already open.
- **SEC-01 (high, CodeQL `js/clear-text-storage-of-sensitive-data`)** — `js/api-docs.js`: the API demo key was written to `sessionStorage` in clear text (input listener at old line 94 and after key creation at old line 192). Removed all `sessionStorage` reads/writes; the key now lives only in the password input for the current page lifetime. Updated the endpoint-explorer hint to say it is memory-only, bumped `api.html` asset queries to `?v=3`, and bumped the SW cache to `skylab-v52`.
- **API-01 (low)** — `js/api-docs.js`: endpoint-explorer requests had no timeout; added `AbortSignal.timeout(15000)` so a stalled API call surfaces as an error instead of hanging the button in its disabled state.
- **SW-01 (medium)** — `sw.js`: the offline fallback for network-first requests always returned `index.html`, so a failed `api-docs.js`, `api.css`, seasonal asset or `photoday/manifest.json` fetch could resolve to HTML (wrong MIME type). Navigations/HTML still fall back to `index.html`; non-page assets now fall back to the cached response (ignoring query strings) or `Response.error()`.
- **API-02 (low)** — `js/api-docs.js`: the endpoint explorer accepted any string as the API key and sent it. Added client-side format validation (`sky_` + 48 lowercase hex chars) before sending, with an inline error, `aria-invalid`, and focus back on the key field; the input also carries a `pattern`/`title` and the hint documents the format.
- **API-03 (low, UX clarity)** — `js/api-docs.js` / `api.html`: the browser check is a format check only, not authentication; clarified the hint and invalid-format message, and a 401 from the API is now labelled as "the API rejected this key (unknown or revoked)" with `aria-invalid` on the key field. Random format-valid keys are still expected to reach the worker and be rejected with 401 (verified against the deployed API worker).

## 2026-12-28 second bug sweep

- **LOCK-01 (high)** — `cloudflare/api/worker.js`: the new lockdown cache initialised `on = false` on every refresh, so if D1 was temporarily unreachable after the 5 s cache expired, the API worker failed open and ignored an active lockdown. It now retains the previous cached state on read errors (matching the main worker).
- **API-04 (medium)** — `cloudflare/api/worker.js`: if the `api_keys` table did not exist yet (fresh D1 before the first key is created), the key lookup threw and returned `502` instead of an auth failure. Missing-table errors are now treated as an unknown key (`401`); other DB errors still propagate.
- **API-05 (low)** — `cloudflare/api/worker.js`: a whitespace-only `t` query value was coerced by `Number()` to `0` and accepted. Parameter validation now rejects null/blank/non-finite values explicitly.
- **PRIV-01 (low)** — `js/privacy.js`: sections “Photo of the Day” and “Notifications” both used number `04`, leaving the following cards off by one. Renumbered sections 4–9.
- **FC-01 (low)** — `js/forecast.js`: forecast/score fetches had no timeout (a stalled request could leave `lxFcBusy` pending indefinitely), and an all-invalid station row divided by zero to produce `NaN` means. Added a 10 s abort timeout and guarded empty buckets.
- **TERM-02 (low)** — `js/core.js`: `termOpenLazy()` silently succeeded if the lazy bundle loaded without defining `termOpen`; it now throws into the catch path and shows the localized failure toast.
- **DOC-01 (low)** — `README.md`: API calculation list said “air pressure”; corrected to “air density” (the API exposes `air_density`).
- **SEC-02 (low)** — `js/api-docs.js`: `signedOut()` now clears the one-time key reveal element as well as hiding it.
- Bumped `api.html` docs asset queries to `?v=6` and SW cache to `skylab-v56`.

## 2026-12-28 security audit remediation (resumed)

- **SEC-03 (high)** — `supabase/functions/_shared/http.ts`, `photoday-cleanup`, `photoday-select-daily`, `photoday-wikimedia`, `.github/workflows/photoday-*.yml`: scheduled/admin Edge Functions now require a shared `x-cron-secret` (`CRON_SECRET`) checked with constant-time hash comparison; fail closed if unset. Documented `CRON_SECRET` in `SETUP.md`.
- **SEC-04 (high)** — `supabase/functions/_shared/image.ts`, `photoday-upload/index.ts`, `js/photoday-upload.js`: server-side magic-byte sniffing for JPEG/PNG/WebP before storage, with an early `Content-Length` check and localized `bad_image` error.
- **SEC-05 (medium)** — `supabase/functions/_shared/gemini.ts`, `photoday-select-daily/index.ts`: upload moderation remains fail-open (queue only), but the daily selection judge now fails closed (`error: true`) and skips unreviewed candidates without striking users.
- **SEC-06 (medium)** — `cloudflare/worker.js`, `supabase/functions/photoday-upload/index.ts`: `/api/auth/me` now exposes `email_verified`; upload checks it strictly.
- **SEC-07 (medium)** — `.github/workflows/phase2b-shadow.yml`, `.github/workflows/phase2d-backfill.yml`: workflow inputs are passed via environment variables and validated (date, integer ranges, enum) instead of being interpolated into shell commands.
- **SEC-08 (medium)** — `cloudflare/.wrangler/cache/wrangler-account.json`, `supabase/.temp/*`, `.gitignore`: untracked local CLI caches (account ID/email) and ignored `.wrangler/` and `supabase/.temp/`.
- **SEC-09 (medium)** — `api.html`, `photoday/archive.html`, `early.js`: added CSP to docs/archive pages, allowed the noscript inline `<style>` in `api.html`, and removed untrusted `/boot` HTML injection from `early.js`.
- **API-06 (medium)** — `cloudflare/api/worker.js`, `api.html`, `js/api-docs.js`, `README.md`, `js/landing.js`: added documentable `/public/v1/gfs/profile`, `/public/v1/ensemble`, `/public/v1/ensemble/z500` endpoints (SLA2 tile decoder, coordinate validation, cache), expanded docs and endpoint-explorer grouping; fixed API worker lockdown fail-open and blank numeric params (LOCK-01/API-05).
- **WASM-01 (medium)** — `rust/nowcast/src/lib.rs`, `rust/wind/src/lib.rs`, `js/nowcast_wasm.wasm`, `js/wind_wasm.wasm`: bounds/checked arithmetic on all FFI sizes and buffers; rebuilt and verified both wasm binaries.

## 2026-12-28 server-side storm push + Rust frame painting (ABI 4)

- **PAINT-01 (performance)** — `rust/nowcast/src/paint.rs`, `rust/nowcast/src/lib.rs`: forecast-frame painting (`canvasFrom()`: palette lookup, alpha, soft mosaic-edge fade) moved into Rust as `skylab_paint_frames(dbz_ptr, S, n, out_ptr)`; ABI bumped to 4.
- **PAINT-02 (performance)** — `js/nowcast_worker.js`: the worker paints the newest + forecast frames in Rust when the request sets `wantPaint` (`NC.forecast({paint:true})` from the radar) and, when OffscreenCanvas supports `convertToBlob`, encodes them as PNG blobs in the worker; otherwise the RGBA buffers are transferred. The main thread no longer runs the 6 × S² pixel loop; `NC.frameURL()` consumes the painted frames and the JS `canvasFrom()` remains only as the JS-engine fallback.
- **STORM-01 (feature, Plan 4 Phase 2)** — `cloudflare/storm.js`: server-side storm-cell alert scan. Decodes RainViewer PNG tiles in the worker (DecompressionStream inflate + PNG unfilter, RGB/RGBA, all filter types), builds the 2×2 z7 mosaic, decodes to dBZ and runs the same Rust tracker (`skylab_nowcast` with `opts.track`) as the browser; composes localized EN/PT Web Push payloads.
- **STORM-02 (ops)** — `cloudflare/worker.js`, `cloudflare/wrangler.toml`, `cloudflare/nowcast_wasm.wasm`, `tools/build-wasm.mjs`: `CompiledWasm` import of the tracker, cron changed to every 10 min with weather push/journal still on the half hour, tiles fetched through the worker's cached `/rv/` proxy via `WORKER_ORIGIN`, 30-minute per-device cooldown in `push_storm_seen`, 20 s scan budget. `tools/test-storm-server.mjs` covers PNG decoding, wasm parity, end-to-end tracker → push, cooldown and dry radar.

## 2026-12-28 Cloudflare Pages build failure

- **DEPLOY-01 (high)** — `tools/build.mjs`, `dist/`: Cloudflare Pages rejected the deploy with `Pages only supports files up to 25 MiB in size` (`dist/ml/data/dataset_2a.parquet` is 51.6 MiB). `tools/build.mjs` copied the whole repo except its SKIP set, which omitted `ml/`, so `npm run build` copied 1,656 ML files (including ~100 MiB of datasets) into the deploy directory. Added `ml` to `SKIP`, added a hard guard that fails the build if any copied asset exceeds 25 MiB, and rebuilt `dist/` (190 files, 54 MiB, largest asset 5.2 MiB). The committed `dist/` was also stale (missing `security.html` / `js/security.js`, older `index.html`); the rebuild brings it in sync with the repo root.
- **DEPLOY-02 (high)** — Cloudflare Pages project config + `.gitignore` + `SETUP.md`: the Pages project had an empty build command and output directory `/`, so it deployed the entire repo root (including the committed `dist/` with ML data). Switched the project to `build_command = "npm run build"` / `destination_dir = "dist"` (root dir empty), untracked `dist/` (`git rm -r --cached dist`) and added `dist/` to `.gitignore`. Pages now builds a fresh minified `dist/` on every push (190 files, largest 5.2 MiB). SETUP.md notes that `dist/` is generated and must not be committed.
- **LAND-01 (medium)** — `styles.css`, `js/landing.js`: the inline landing terminal grew its output box when it lazy-loaded near the section (`min-height:250px; max-height:420px` on `.term-body.cli`), so the section height jumped mid-scroll and the page shifted ("clunky"). Fixed the inline terminal body to a constant height (336px desktop / 300px mobile, `scrollbar-gutter:stable`), added `min-height:0` on `.cli-out`, and warm the terminal bundle + Lisbon context during browser idle (`requestIdleCallback`, skipped on save-data/2G) instead of only when the section approaches; the IntersectionObserver margin was widened to 700px. Also made `lxInitTerminal()` re-bind if the landing DOM is re-rendered (returning to landing previously left the old detached terminal instance in `lxLandingTerminal`). SW cache bumped to `skylab-v60`.

## 2026-12-30 radar flicker on mobile

- **RADAR-01 (medium)** — `js/radar.js`, `styles.css`: on mobile the changing radar overlay (rain/nowcast/satellite frames) blinked to the base map each time the time slider moved or playback advanced. Two causes: (1) Leaflet's `GridLayer.setOpacity()` re-applies its per-tile 200 ms fade-in (`_updateOpacity`) even with `fadeAnimation:false`, so a frame whose tiles had just finished loading was shown at opacity 0 and ramped up while the previous frame was already hidden — on desktop frames are preloaded long before they are shown, on mobile they often are not; (2) `radarShow()` only waited for tile layers (`_loading`), not for image overlays (nowcast/IPMA), which could be switched before the image finished decoding. Forced radar tile opacity to 1 in CSS (the `.rlayer` container owns the frame opacity), added `radarLayerReady()` (checks `_loading` and `_image.complete`) and used it in `radarShow()` and `radarTick()`, with an `error` listener so a failed image still swaps the frame. SW cache bumped to `skylab-v70`.
- **DOC-02 (low)** — `api.html`: curl examples used bash `\` line continuations, which fail when pasted into Windows shells (`curl: (3) URL rejected: Bad hostname`); replaced with single-line commands and added a note to use `curl.exe` and one line on Windows.
