# SkyLab Forecast — Phase 4 (landing section)

25 December 2026. Status: implemented and live; the worker `/fc` routes were
deployed on 26 December 2026 (the section still falls back to the public
bucket if the worker is unavailable). The 2c-A `intervals` fields are additive
and ignored by this section until 2c-C.

## What is on the landing

One section, `#lxForecast`, between the daily sky note/terminal and the sources
block, styled like the rest of the almanac (paper, serif heading, mono
labels). It is built by `js/forecast.js` (`lxFcSection()` returns the markup,
`lxFcMount(root)` fetches and paints) and inserted by `js/landing.js` in
`lxHTML()` / `lxUpgradeLanding()`.

- **Left — tomorrow at a station.** A station selector (19 stations, default
  Montijo, choice kept in `localStorage.lxFcStation`) and two cards: tomorrow
  (24 h lead) and the day after (48 h). Each shows the SkyLab temperature
  (mean of the 24 hours), the raw GFS value and the correction, plus how many
  hours fell back to raw GFS.
- **Right — last 30 days against GFS.** The pooled skill from `fc/scores.json`
  (`24 h` and `48 h`), a daily MAE chart (GFS dashed, SkyLab solid, 24 h lead)
  and a one-line footnote.
- **Bottom note** — how forecasts are issued and scored, and that the map stays
  GFS-only.

## States

| `#lxForecast[data-state]` | When | What it shows |
|---|---|---|
| `loading` | before the first paint | skeleton (`—`) |
| `live` | fresh `latest.json` from worker or bucket | full section |
| `cached` | served from `localStorage.lxForecastCache` (10 min TTL) | full section, refreshed in the background |
| `stale` | `issue` older than yesterday (a run was missed) | GFS values only, correction `—`, note "No fresh forecast today" |
| `error` | both endpoints failed and no cache | "Forecast unavailable", GFS elsewhere unaffected |

`data-scored="0"` hides the legend and shows the empty chart state ("No scored
days yet… first comparison on 29 Dec"): `fc/scores.json` is empty until
observations are 3 days old.

## Data and fallback

`lxFcGet()` tries `FC_WORKER + path` (`…workers.dev/fc/latest.json`,
`…/fc/scores.json`) and falls back to the public Supabase bucket
(`…/object/public/gfs/fc/…`). Both are GET, no credentials, no new Cloudflare
variable. `fc/latest.json` is 912 rows (19 stations × 2 leads × 24 h); the
aggregation is `fcDayMeans()` — daily mean of `gfs` and `temp`, bias averaged
over corrected hours only, fallback count per lead.

## Files

| File | Change |
|---|---|
| `js/forecast.js` | new — section markup, pure shaping helpers (`fcDayMeans`, `fcSeries`, `fcStale`, `fcChartSVG`), painting, fetch/cache |
| `js/landing.js` | inserts `${lxFcSection()}` before `.lx-sources`; calls `lxFcMount(root)` in `lxUpgradeLanding` |
| `index.html` | `<script src="js/forecast.js" defer>` before `landing.js` |
| `js/load-order.txt` | `forecast.js` before `landing.js` |
| `styles.css` | `.lx-fc*` rules at the end (desktop two columns, single column ≤ 1000 px, stacked cards ≤ 700 px, xmas background) |
| `sw.js` | `skylab-v47`, `js/forecast.js` in `SHELL` |
| `tools/test-forecast-ui.mjs` | new — Node VM tests for the helpers, chart geometry, °C/°F, PT/EN copy, empty/error states |

## Checks run

- `node --check js/forecast.js js/landing.js sw.js` — pass.
- `node tools/test-forecast-ui.mjs` — all assertions pass.
- Headless Chrome against the local server: the landing renders
  `data-state="live"` from the bucket fallback (worker not deployed yet), with
  the 19-station selector, Montijo default, tomorrow 10.8 °C vs GFS 11.9 °C
  (−1.1 °C), and the "not scored yet — first comparison 29 Dec" state.
- Screenshots checked at 1400 px (EN/PT), 500 px and with synthetic 14-day
  scores for the chart layout.

## Not in this phase

- Radar temperature switch (GFS / SkyLab / Difference): needs a corrected grid,
  which Phase 2b (see `docs/model/forecast-phase2b-protocol.md`) has to earn first.
  The map stays GFS-only.
- No `sw.js` change is needed for data: `/fc/*` is fetched cross-origin and
  never cached by the service worker.
