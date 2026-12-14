# TODO — Fix checklist

Derived from `fixme.md`. Work top-down; tick items as they land. Keep each fix minimal and
verify with `node --check js/<file>` before committing.

## P0 — crashes / broken features
- [x] **H1** skyscore.js — add `moon`/`daylight` to `SKY_WHY` (or guard `SKY_WHY[k]||[k,k]`).
- [x] **H2** account.js:715/728 — rename local `data`→`resData`; set global `data=null`.

## P1 — visible wrong behaviour
- [x] **Mobile orb** — keep the orb's mobile tap target stationary by disabling its floating transform animation on mobile.
- [x] **Signup error feedback** — show localized connection errors and actionable status for invalid or unsuccessful API responses.
- [x] **M1** tabs.js:802 — pass scalar to `AQ_LV` in `aqTrend` (sparkline colour).
- [x] **M2** tabs.js — call `loadStation()` so `#station` populates.
- [x] **M3** tabs.js:774/781 — mutate `extras` instead of reassigning.
- [x] **M4** sky-fx.js:58 — lazy `$('#orb')` inside `setOrb`.
- [x] **M6** radar.js:693 — wire `loadRainPT` for `radarScope==='pt'` (or delete dead path).
- [x] **M8** misc.js:57 — guard `dy` in `favCard`.
- [x] **M9** sw.js:18 — return `Response.error()` on cache miss.

## P1 — i18n gaps (add keys to `PT` in js/i18n.js)
- [x] **M5** radar.js live strings (RainViewer/layer/clouds).
- [x] **M7** search.js: "Back", "No exact match for", "Here are the closest cities we could find."
- [x] **L3** data.js offline strings.
- [x] **L13** landing.js world-unavailable string.
- [x] **L24** misc.js install strings.
- [ ] **L32** index.html static strings (Tools & Preferences, Locate Me, Surprise Location,
      Hurricane tracker, Terminal View, Clear, Install App).
- [x] **L2** i18n.js:298 language-toggle label built from current `LANG`.
- [x] **Landing i18n/units** `setLang`/`setUnit` now re-render `main.lnd` (WebGL landing PT ↔ EN works); landing GPS denial keeps the page (`lxLocate`).

## P2 — security
- [x] **M10** index.html CSP — add `https://www.gstatic.com`.
- [ ] **M11** worker.js:619 — require Turnstile `action` match.
- [ ] **M12** worker.js:1084 — honour 413 (`x.res`).
- [ ] **L18** account.js/mobile.js — avatar CSS injection → `img.src`/`CSS.escape`.

## P3 — robustness / unhandled rejections
- [ ] **L4** data.js — AbortController timeout on fetches.
- [x] **L5** render.js:12 — `.catch` on `radarInit()`.
- [ ] **L6** hero.js:24 — try/catch around `ncEngineLoad`.
- [ ] **L20** account.js:952 — try/catch `requestAccessToken`.
- [ ] **L22** misc.js `pushToggle` — try/catch.
- [ ] **L23** misc.js:311 — `.catch` on `hurrGet`.
- [ ] **L30** start.js:11 — `.catch` on `pp`.
- [x] **L14** interactions.js:153 — null-check before `.click()`.
- [ ] **L25** mobile.js:87 — return early when `at<0`.
- [ ] **L26** mobile.js:283 — guard `d.sunrise`.
- [ ] **L28** orb.js:34,39 — clamp hour index.
- [x] **L21** terminal.js:636 — empty-line check before `block()`.
- [x] **L31** index.html:170 — add `</body>`.

## P4 — leaks / dead code / cleanup
- [ ] **L8** sky-explained.js — single document listener / remove on leave.
- [ ] **L29** orb.js:134 — disconnect observer in `E.stop()`.
- [ ] **L11** radar.js:508 — `l.off('load',upd)`.
- [ ] **L9** tabs.js — remove dead `harvest`/`pretty`/`normalize`.
- [ ] **L10** radar.js — remove dead NASA satellite code.
- [ ] **L15** warnings.js — populate or drop stale/partial branches.
- [ ] **L16** warnings.js:286 — finite `maxBounds`.
- [ ] **L17** globe.js — null-guard `pinEl`.
- [ ] **L27** mobile.js:354 — fix `#hero.lnd`→`#hero.land`.
- [ ] **L33** styles.css — drop dead selectors.
- [ ] **L7** facts.js:225 — keep `seen` history.
- [ ] **L12** search.js:81 — concurrency pool.
- [ ] **L19** account.js — implement or remove dead weather-loop.

## Docs / process
- [ ] Re-run the four-way audit after P0–P1 land; update `fixme.md`.
- [ ] Add a "known landmines" section to `agent.md` as new ones are found.


## Landing-page scan
- [x] **LAND-01** `js/landing.js` — compare full timestamps in `lxUpdateScore`; avoid scoring past hours at late-day/midnight boundaries and report when no future forecast hours remain.
- [ ] **LAND-02** `js/landing.js` — show offline state in `lxWorldLoad` instead of leaving the live label unchanged.
- [ ] **LAND-03** `js/landing.js` — catch rejection from the landing terminal's initial `exec()` promise.
