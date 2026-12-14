# FIXME — Confirmed defects

Read-only audit of the whole repository (classic-script, shared-global-scope, no build step).
Each item: `id · severity · file:line — problem → fix`.
Path note: the **deployed repo is flat** (root `index.html`, `styles.css`, `fonts/`, `sw.js`,
`manifest.webmanifest`, `early.js`, icons). The nested local mirror (`CSS/`, `HTML/`, `WEB/`)
causes false "missing asset" reports — those are excluded here.

## HIGH (crash / broken feature)

- **H1 · skyscore.js:13,239** — `SKY_WHY` has no `moon` (or `daylight`) entry, but `skyHour` adds
  `moon` to `why` for the `stars` activity; line 239 does `SKY_WHY[k][pt?1:0]` →
  `TypeError: Cannot read properties of undefined`. Crashes the SkyScore card whenever
  Stargazing is selected at night. → Add `moon:['Moonlight','Luar']` and `daylight:['Daylight','Luz do dia']`
  to `SKY_WHY`, or guard `SKY_WHY[k]||[k,k]`.
- **H2 · account.js:728** — `const data` is declared at line 715 in the same `try`; `data=null` at 728
  throws `TypeError: Assignment to constant variable` *after* the server already deleted the account,
  so the UI is not reset and the user sees "Erro ao apagar a conta". → Rename the local response
  variable (e.g. `resData`) and set the global `data=null` explicitly.

## MEDIUM

- **M1 · tabs.js:802 (`aqTrend`)** — `aqColor(AQ_LV(a))` passes the whole `hourly.european_aqi`
  array; `array<=20` is `NaN`, so `AQ_LV` always returns `3` → sparkline is always red.
  → Pass a scalar: `AQ_LV(Number(data.current.european_aqi)||0)`.
- **M2 · tabs.js:114 (`loadStation`)** — defined but never called; `extras.station` is never set, so
  the NOAA ISD row `#station` in `todayPane` is always empty. → Call `loadStation()` when Today shows.
- **M3 · tabs.js:774/781 (`loadExtras`)** — `extras={key,air:'',pol:''}` reassigns the object and
  discards `station`/`stationKey`; station data is lost after visiting the Air tab. → Mutate fields.
- **M4 · sky-fx.js:58** — `const orb=$('#orb')` is cached at load (order 17) but `#orb` is created
  later by orb.js (order 26), so `orb` is permanently `null` and the sun/moon orb never positions.
  → Query lazily inside `setOrb`.
- **M5 · radar.js:285,516,688,721,724,732,896,903** — live `.textContent` strings
  (e.g. "Loading RainViewer…", "Layer unavailable right now.", "Clouds · OpenWeatherMap") are not in
  the PT dict, so they stay English in PT. → Add keys to `PT`.
- **M7 · search.js:63-65** — `tr('Back')`, `tr('No exact match for')`,
  `tr('Here are the closest cities we could find.')` missing from PT. → Add keys.
- **M8 · misc.js:57 (`favCard`)** — dereferences `dy.temperature_2m_max[0]` when `c` exists, but `dy`
  can be undefined if the multi-city response lacks `daily` → throws in `favPaint`. → Guard `dy`.
- **M9 · sw.js:18** — on cache miss `caches.match` resolves `undefined`, so `respondWith` rejects and
  the fetch fails instead of a controlled error. → `.then(r=>r||Response.error())`.
- **M10 · index.html:5 (CSP)** — `script-src` allows `accounts.google.com` but not
  `https://www.gstatic.com`, which Google Identity Services loads subresources from → sign-in can be
  blocked. → Add `https://www.gstatic.com` to `script-src` (and likely `style-src`/`font-src`).
- **M11 · cloudflare/worker.js:619 (`verifyTurnstile`)** — only rejects a mismatched action when
  `j.action` is present; a token without `action` passes → replay across flows. → Require
  `j.action===expectedAction` when `expectedAction` is supplied.
- **M12 · cloudflare/worker.js:1084** — `bodyOr(...).then(x=>x.body||{})` ignores a 413 response and
  falls through to the latest subscription. → Check `x.res` and return it.

## LOW

- **L1 · helpers.js:61,94** — polar day/night: `new Date(null)` → epoch, shows "Daylight 0h 0m".
  Guard null sunrise/sunset.
- **L2 · i18n.js:298** — language-toggle `title`/`ariaLabel` hardcodes the *opposite* language and
  isn't in `PT`. Build from current `LANG`.
- **L3 · data.js:62** — offline strings "You're offline" / "This forecast hasn't been saved…" missing
  from PT.
- **L4 · data.js:13,19,23** — `fetch` has no timeout/AbortController; a stall leaves `busy` forever.
- **L5 · render.js:12** — `radarInit()` async, no `.catch` → unhandled rejection.
- **L6 · hero.js:24** — `await ncEngineLoad()` outside try → unhandled rejection via `setTimeout`.
- **L7 · facts.js:225 (`qNew`)** — "few unseen" branch resets `seen=[]`, so `extra` questions can
  repeat next game.
- **L8 · sky-explained.js:675 (`initSparkTooltip`)** — adds a new `document` touchstart listener on
  every Sky open, never removed → listener leak.
- **L9 · tabs.js:833-862** — `harvest`/`pretty`/`normalize` are dead code (live path uses
  `speciesBar`/`pollenAtmospore`/`pollenOpenMeteo`).
- **L10 · radar.js:563-654,107** — dead NASA satellite code (`nasaISO`/`NASA_URL`/`WGR`/…).
- **L11 · radar.js:508 (`radarWarm`)** — `l.on('load',upd)` never removed.
- **L12 · search.js:81** — up to 10 concurrent Open-Meteo requests, no pool.
- **L13 · landing.js:58** — "World conditions are unavailable…" missing from PT.
- **L14 · interactions.js:153** — `$(...).click()` without null check.
- **L15 · warnings.js:246-253** — `hurrPaint` branches on `D.stale`/`D.partial` that `hurrFetch`
  never sets (unreachable).
- **L16 · warnings.js:286** — `maxBounds` uses `Infinity` longitudes; use finite `[[-85,-180],[85,180]]`.
- **L17 · globe.js:105,142-145** — `pinEl` (`#gpin`) used without null guard.
- **L18 · account.js:256 / mobile.js:168,226** — avatar URL interpolated into CSS `url("…")` with
  only `"` escaped → CSS injection. Use `img.src` or `CSS.escape`.
- **L19 · account.js:297,973** — `startUserWeatherLoop()` empty, `sendUserWeatherStatus()` never
  called (dead 10-min notification feature).
- **L20 · account.js:952** — `client.requestAccessToken(...)` outside try → unhandled rejection.
- **L21 · terminal.js:636** — `this.block(line)` runs before the empty-line check → blank block on Enter.
- **L22 · misc.js:267-270 (`pushToggle`)** — no catch on `pushEnable()` → unhandled rejection.
- **L23 · misc.js:311** — `hurrGet().then(...)` no `.catch` → unhandled rejection every 10 min.
- **L24 · misc.js:299,301** — "Installing Skylab…" / "Skylab installed" missing from PT.
- **L25 · mobile.js:87 (`dataFor('rain')`)** — `at=-1` when all probs non-finite → bad index.
- **L26 · mobile.js:283 (`weekConvert`)** — reads `d.sunrise[i]` without existence guard.
- **L27 · mobile.js:354** — `$('#hero.lnd')` never matches (hero class is `land`).
- **L28 · orb.js:34,39** — `H(ix[b]+1)`/`H(e+1)` can exceed `h.time` bounds. Clamp.
- **L29 · orb.js:134** — new `IntersectionObserver` per `engine()`, `E.stop()` doesn't disconnect.
- **L30 · start.js:11** — `pp.then(...)` no rejection handler.
- **L31 · index.html:170** — missing `</body>` before `</html>`.
- **L32 · index.html static strings** — "Tools & Preferences", "Locate Me", "Surprise Location",
  "Hurricane tracker", "Terminal View", "Clear", "Install App" missing from PT (dict has "Install app").
- **L33 · styles.css:31,129-138,1380,1934,1941-2074** — dead selectors for classes the JS never
  creates (`#orb.moon`, `.term-tabs/.term-tab`, `.m-stats/.m-pill`, `.api-stat`, old `.pv-*`).

## Verified NOT bugs (avoid re-checking)

- `IS_MOBILE?.14:.34` and `mode=='fog'?.22:.3` are valid ternaries (`?.` before a digit is not
  optional chaining).
- `index.html` script order matches `js/load-order.txt`; all cross-file globals are defined.
- `lsGet`/`wxLoad`/boot localStorage reads are wrapped in try/catch.
- `Date.prototype` locale override maps `'en'`→`LOC()` correctly.
- nowcast.js / nowcast_worker.js seconds-vs-ms handling is consistent.
- ipma.js frame/prefix/cache logic is consistent.

## Resolved

- **Portugal radar rain provider** — `radarLoadKind()` now dispatches the rain layer to `loadRainPT(stale)`
  for the Portugal scope and `loadRainGlobal(stale)` for the world scope.
- **Mobile orb tap target** — the mobile orb's continuous bobbing transform was applied to the clickable button itself, making its hit area move with the animation. The mobile button is now stationary while desktop motion remains unchanged.
- **Signup errors without useful feedback** — `account.js` now handles fetch failures separately and reports invalid/non-success API responses with an HTTP status when the server does not provide an error. The Cloudflare Worker is not present in this repository; server-side Turnstile or email-delivery failures still need to be diagnosed from Worker logs/configuration.
- **Landing PT ↔ EN / °C ↔ °F switch left `T2()` copy in the previous language** — `setLang` (js/i18n.js) and `setUnit` (js/interactions.js) only re-ran `landing()` when `#hero.land` existed (removed with the 2D globe), and `trText` cannot reverse `T2()` strings rendered in PT back to EN. Fix: re-run `landing()` when `main.classList.contains('lnd')`; `globeStart()` now seeds `altS`/tour position from current scroll so mid-page re-renders don't flash back to 0 km. All landing strings added to `PT`.
- **Landing geolocation denial destroyed the landing page** — `locate()` (js/data.js) replaces `main.innerHTML` before asking GPS, leaving a dead-end error screen on denial. Fix: landing CTAs, `#loc` and the `l` shortcut use `lxLocate()` (js/landing.js) on `#lnx`, showing `aria-busy` inline and a recovery toast + search focus while keeping the page intact.

- **GFS temp/pressure fell back to Open-Meteo (wind OK)** — the client judged tile freshness by the manifest's nominal run time (	s, 00/06/12/18Z), which lags the actual upload by ~3.5-5 h, so Date.now()-ts exceeded the 14 h limit and rejected fresh tiles ([Tiles] desatualizado). Fix: judge by the manifest's issued (actual upload ms) with a 24 h window (js/radar.js 	lFresh). Tiles (wind/temp/pmsl) then load directly; /pressure is no longer hit. Verified: manifest issued ~08:57Z, fields 200 (wind 2.3 MB, temp 1.0 MB, pmsl 0.9 MB).
- **Mobile temperature radar scale unreadable (stacked numbers)** — 	empLegend() now renders only the scale min/max on mobile (.mn/.mx end-aligned), full ticks on desktop.


## Landing-page scan — 2026-12-13

Scope for this pass: `js/landing.js` and `landing.css` only. The following defects were confirmed while tracing the landing forecast-score and live-data flows:

- **LAND-01 · MEDIUM · `js/landing.js` (`lxUpdateScore`, former lines 222–225)** — SkyScore searched hourly forecasts by `HH:MM` only. Near the end of the day, no remaining hour may be greater than the current clock; the search then returned `-1`, which was coerced to index `0`, causing the score panel to rank past hours as upcoming conditions. **Fixed:** compare complete Open-Meteo local timestamps and show an explicit no-future-hours state if the forecast has no matching timestamp.
- **LAND-02 · LOW · `js/landing.js` (`lxWorldLoad`, lines 181–184)** — when offline, the world-city request returns before changing the status label, which can continue to say `OPEN-METEO · LIVE` although no live data was loaded. Follow-up: set an offline status and preserve any already-rendered readings.
- **LAND-03 · LOW · `js/landing.js` (`lxInitTerminal`, lines 173–179)** — the landing terminal's initial `exec()` promise has a success handler but no rejection handler. A rejected command can produce an unhandled rejection and leave the terminal status at its loading text. Follow-up: catch the rejection and render the existing localized failure state.
