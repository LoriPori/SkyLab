# Skylab — Version History

Semantic versioning: **MAJOR.MINOR.PATCH**.
- **MAJOR** — visual/structural redesign or a breaking change to the shell.
- **MINOR** — new feature or surface (new tab, card, data source).
- **PATCH** — bug fixes, copy, i18n, performance.

Live site: <https://loripori.github.io/SkyLab/> (deployed from `main`).
Branches: `main` (production), `bugfix` (fixes), `features` (new work).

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
- See `docs/fixme.md` and `docs/todo.md`.