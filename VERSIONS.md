# Skylab — Version History

Semantic versioning: **MAJOR.MINOR.PATCH**.
- **MAJOR** — visual/structural redesign or a breaking change to the shell.
- **MINOR** — new feature or surface (new tab, card, data source).
- **PATCH** — bug fixes, copy, i18n, performance.

Live site: <https://loripori.github.io/SkyLab/> (deployed from `main`).
Branches: `main` (production), `bugfix` (fixes), `features` (new work).

---

## v1.2.1 — 2026-12-26 — "Forecast" release

Official GitHub release tag `v1.2.1` (`4762f5f`), covering **144 commits since
`v1.0.0`** (310 files, +78,841 / −1,485). Adds SkyLab Forecast to the shell and
a large weather-data, content and platform pass on top of the Horizon landing.

### Highlights
- **SkyLab Forecast goes live** — daily 24 h / 48 h GFS temperature forecasts at
  19 Portuguese stations with a 30-day same-hour bias correction, immutable
  history, public verification and a landing section (`/fc/latest`, `/fc/scores`).
- **Phase 2a / 2b** — C4 (LightGBM, 41 features, 12 train-role stations) passed
  the pre-registered H2 2025 historical gate (+24.72 % / +24.13 % vs v1) and
  advances to a 90-day live shadow; v1 remains the shipped point forecast.
- **GEFS ensemble & next-gen radar** — 31-member point tiles, Z500 spaghetti,
  chance of rain, wind colour tiles, GFS clouds, Rust RGBA→dBZ decoding and
  atmosphere-engine synoptic analysis.
- **Photo of the Day** — automated daily selection from Wikimedia with cleanup,
  moderation handling, client-side resizing and a contained card layout.
- **Trust & security** — bilingual Terms of Service, redesigned accessible terms
  index, least-privilege workflow permissions, and `model_guard.py` mitigating
  CVE-2026-92786.

### Forecast pipeline
- `ml/predict.py` + `ml/verify.py` + `ml/publish.py` run daily at 23:30 UTC
  (`.github/workflows/forecast.yml`), publishing `fc/history/<day>.json`
  (immutable), `fc/latest.json` and `fc/scores.json` to the Supabase `gfs`
  bucket; Cloudflare worker routes `/fc/latest` and `/fc/scores` proxy them.
- Landing `#lxForecast` station picker, 24 h/48 h cards, 30-day skill vs GFS,
  daily MAE chart, worker-first loading with public-bucket fallback.
- Phase 2a C4 frozen in `ml/artifacts_2a/recipe.json` (`recipe_sha256 2122af6c…`);
  Lisboa Portela (`IEMLPPT`) added via IEM ASOS as the 25th train-role station.
- Daily C4 shadow workflow (`.github/workflows/phase2b-shadow.yml`, 23:45 UTC),
  hourly IPMA open-observations archive (`.github/workflows/ipma-archive.yml`)
  and weekly candidate refit (`.github/workflows/train-weekly.yml`) never touch
  `fc/`.

### Platform
- `.gitattributes -text` preserves byte-exact frozen LightGBM boosters in git
  (SHA-256 pinned in the recipe); `model_guard.py` validates hash and topology
  before loading (CVE-2026-92786, no upstream patch).
- Service worker cache bumps, `wrangler.toml` logging/tracing restructure,
  worker auth origin header, PhotoDay cleanup least-privilege permissions.

### Model status
- SkyCAST v1.0.0 remains shipped; C4 is in live confirmation (cutoff
  2027-03-28), not promoted. 2c-A adds optional rolling 30-day conformal
  intervals additively (`v` stays 1); the offline 2c-0 ceiling stopped 2c-B.
- Full model lineage: `docs/model/skycast-v1.md`, `docs/model/forecast-phase2b-report.md`,
  `docs/model/forecast-phase2c-report.md`.

---

## v2.0.0 — 2026-12-06 — "Horizon" release

The landing page rebuilt as a printed field almanac, anchored by two photographs of the
same field in two seasons and moved by GSAP + ScrollTrigger + Lenis.

### Landing
- **New entry surface** (`js/landing.js`, `CSS/landing.css`, ~1.4k lines replacing the
  "Instrument" mobile landing): full-bleed photographic hero with **winter and
  summer variants** (`imgs/landing/landing-image.jpg` / `winter-landing-image.png`,
  plus WebP derivatives), warm-paper palette, Instrument Serif display, Schibsted
  Grotesk UI, Fira Code for every measurement.
- **Sections:** purpose (with the desert dark-sky field note), live forecast, telemetry,
  interactive terminal, phenomena gallery, sources & thanks, winter-only Santa band,
  colophon.
- **Live forecast** resolves an approximate location from `Intl` time zone → Open-Meteo
  geocoding, or from geolocation when permission is already granted; "Use precise
  location" refines it in place without leaving the page. Nothing prompts on load.
- **Pinned lateral pass:** the three forecast plates (now / next 12 h / next 3 days)
  travel horizontally under a pinned viewport; a hairline progress rail names the plate.
  The track is a progressive enhancement — without GSAP, reduced motion, or on mobile the
  plates stack.
- **Telemetry without instruments:** ten values printed in a two-column table (pressure
  tendency and dew point annotated as derived), tabular numerals, no dials or gauges.
- **Interactive terminal** reuses the real `SkyTerm.Terminal` engine, seeds itself with
  `fetch -loc` for the resolved station, and offers four example commands.
- **Santa band** (December only) opens the existing `SkyXmas` modal; the sleigh marker
  follows a bezier route scrubbed by scroll, labelled with the visitor's real latitude.
- **Motion:** Lenis smooth scroll (desktop, motion allowed), GSAP entrance choreography,
  masked heading reveals, clip-path figure reveals, photo parallax, a route scrub, and a
  right-edge section rail that tracks light/dark bands. Full `prefers-reduced-motion` path.
- Seasonal overlays (snow canvas, garland, logo hat, footer parade) are suppressed on the
  landing only; winter is carried by the photography and the Santa band.

### Platform
- Vendored `gsap`, `ScrollTrigger` and `lenis` under `js/vendor/` (CSP-safe, offline-ready);
  load order updated in `index.html` and `js/load-order.txt`.
- `i18n.js` now honours `[translate="no"]`, so CLI command literals stay literal in PT.
- Service worker cache bumped to `v24` and `landing.css` added to the shell.
- `landing()` now tears down Lenis, ScrollTrigger pins, the rail and the route observer
  when a city opens the forecast view.

---

## v1.0.0 — 2026-12-05 — "Instrument" release

First public versioned release. A precision-instrument redesign of the entry
surface plus a large reliability pass across data, radar and sync.

### Highlights
- **New mobile landing page** rebuilt as a Swiss meteorological instrument
  (barograph + warm-front canvas, SkyScore outdoor windows, live world cities,
  four interactive layers, daily atmospheric-science fact, open-data sources).
  Self-hosted Instrument Serif / Schibsted Grotesk / Fira Code; mineral/white
  palette with cobalt, amber and vermilion accents; WCAG-AA contrast.
- **Live GFS tiles** (wind / temperature / pressure) served from Supabase via the
  Cloudflare worker, generated 6-hourly by the `gfs-tiles` GitHub Action.
- **Offline-first preference sync** using CRDTs (per-field HLC registers +
  add/remove OR-set for favourites) — two offline devices converge without
  overwriting each other.
- **Christmas mode**: seasonal terminal themes (bright / dark / amber) that
  override legacy themes, plus the Santa tracker with a hat that follows the
  route and a UTF-8-safe modal.

### Data & correctness
- Fixed GFS freshness check (uses the manifest `issued` upload time, 24 h window)
  so temperature/pressure use tiles instead of falling back to Open-Meteo.
- Air-quality card now shows a 24 h trend, a WHO-referenced pollutant breakdown
  with real values, and a dominant-pollutant callout (bars/colour/dominant share
  one health scale).
- Mobile temperature-radar scale reduced to min/max so labels no longer overlap.
- Fixed `moveInd` ReferenceError, account-deletion `const data` crash, and the
  Santa modal mojibake (UTF-8 restored).

### Platform
- Service worker cache bumped through v17–v23 to ship the above.
- `docs/` added: bug-sweep (`fixme.md`), agent guide (`agent.md`), checklist
  (`todo.md`), mobile-landing strategy and its Claude system prompt.

### Known limitations
- `/pressure` depends on NOAA NOMADS; if unreachable it 502s and the site falls
  back to Open-Meteo (pressure still renders).
- Scheduled GitHub Actions disable after 60 days of repo inactivity.
- GFS tiles are only as fresh as the last successful Action run.

---

## Unreleased
- Post-`v1.2.1` model work (merged in PR #12): 2c-0 ceiling study
  (`ml/phase2c_ceiling.py` → `artifacts_2c/ceiling.json`; G5 flag lift 1.15× /
  1.16× stops 2c-B), 2c-A calibration-history seed (`ml/seed_2c_history.py`,
  29 immutable `fc/history` files, exact parity), confirm-window readout and
  tripwire (`ml/phase2c_live.py`), dormant C4 cutover tooling
  (`ml/cutover_c4.py`), and a closed CPU-only LightGBM decision.
- Photo of the Day Phases 9–10 closed out: `docs/PHOTODAY.md` operations
  runbook, Photo of the Day moderation/abuse section in `SECURITY.md`,
  environment variables and secrets in `SETUP.md`, PWA archive shortcut in
  `manifest.webmanifest`, offline photo caching in `sw.js`, privacy notice
  licensing/takedown bullets, and Christmas-mode isolation guards in
  `xmas.js` (verified by screenshot and terminal-output diffs).
- See `docs/fixme.md` and `docs/todo.md`.