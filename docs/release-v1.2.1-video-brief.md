# SkyLab v1.2.1 — Official Release Video Brief (for Claude / Remotion)

> Context handoff for generating the official ~45 s release video with Remotion.
> Everything below is factual as of **27 December 2026**, the day after the
> `v1.2.1` official release. Use it as the single source of truth for copy,
> claims and assets; do not invent features or numbers.

---

## 1. What SkyLab is

**Tagline:** *SkyLab — the sky, explained.*

**Intention:** most weather apps show numbers and icons. SkyLab is built to
**explain** the sky — why the weather is what it is, what the models disagree
about, how confident a forecast is, and how it performed yesterday. It is a
personal, non-commercial weather web app: a precision instrument meets a field
almanac, with a live forecast, an ensemble, radar, a sky-explained engine, an
interactive terminal and daily sky photography.

**Tone:** welcoming, curious, confident, slightly poetic — never smug or
attackingly comparative. A good hook: *"Most weather apps tell you what the sky
will do. SkyLab tells you why."* Not "better than every competitor".

**Brand look:** dark atmospheric terminal + warm-paper "Horizon" landing.
Fonts vendored in `fonts/` (Instrument Serif display, Schibsted Grotesk UI,
Fira Code for measurements). Palette: warm paper, mineral whites, cobalt,
amber, vermilion; deep night blue for terminal/radar scenes.

---

## 2. Recent changes — what v1.2.1 actually shipped

GitHub release **`v1.2.1`** (tag `4762f5f`, published 2026-12-27 00:04 UTC),
covering **144 commits since `v1.0.0`** (310 files, +78,841 / −1,485 lines),
plus the post-tag merge PR #12 (`a7595e5`). Previous version entries in
`VERSIONS.md`: `v2.0.0` "Horizon" (2026-12-06) and `v1.0.0` "Instrument"
(2026-12-05).

### 2.1 SkyLab Forecast goes live (the headline feature)

- Daily **24 h / 48 h temperature forecast for 19 Portuguese stations**, live
  since 2026-12-25 16:39 UTC. Public endpoints `/fc/latest` and `/fc/scores`
  (Cloudflare Worker proxying the Supabase `gfs` bucket).
- **SkyCAST v1.0.0** point rule: `GFS temperature + 30-day same-hour bias
  correction`, with a raw-GFS fallback when bias is unavailable. The bias uses
  only observations at least 3 days old, so it never leaks the future.
- **Public verification:** every day the app scores its own forecast against
  GHCNh observations over a rolling 30-day window and shows **30-day skill vs
  raw GFS**, daily MAE chart, per-station accuracy and losing days. Immutable
  `fc/history/<date>.json` archive.
- **Landing section `#lxForecast`**: station picker, 24 h / 48 h cards, skill
  summary and chart, worker-first loading with public-bucket fallback.
- **Prediction intervals (Phase 2c-A, additive):** rolling 30-day conformal
  **80 % and 90 % intervals** around the daily mean, pooled over the 19
  stations; served as extra `intervals` fields in `fc/latest.json` and coverage
  metrics in `fc/scores.json`. Point forecast and contract version unchanged.

### 2.2 The model behind the curtain (honest framing)

- **C4** is a frozen LightGBM candidate (41 features: GFS, ECMWF IFS, ICON,
  terrain, normals, station-anchored bias; 12 train-role stations including 5
  Atlantic islands). On the pre-registered H2 2025 historical gate it beat the
  shipped rule by **+24.72 % / +24.13 %** pooled skill (lead 1 / lead 2), every
  station better.
- **Important accuracy rule for the script:** C4 is **not promoted yet**. It is
  in a 90-day live confirmation shadow (cutoff 2027-03-28). The shipped point
  forecast is still SkyCAST v1.0.0. Never say "our AI model is live" — say
  *"a live forecast that scores itself publicly, with a stronger model being
  validated in the background"*.
- An offline 2c-0 ceiling study found no useful ex-ante risk signal, so the
  ex-ante risk track (2c-B) stopped by pre-registration; only the intervals
  ship. CPU-only training is a closed decision — no GPU claims.

### 2.3 GEFS ensemble & next-gen radar

- **31-member GEFS ensemble**: point tiles, Z500 spaghetti plots, chance of
  rain and wind colour tiles, plus GFS clouds workflow.
- **Radar & nowcast**: multi-hour NOAA radar tiles, Rust-based RGBA→dBZ
  decoding, nowcast grey returns and echo-object segmentation/verification,
  IPMA rain scope for Portugal, atmosphere-engine synoptic analysis.
- **Atmosphere science:** the "Sky Explained" engine turns raw fields into
  readable explanations (pressure tendency, dew point, air-quality trends,
  seasonal phenomena).

### 2.4 Horizon landing, Photo of the Day & UI

- **Horizon landing redesign** (`v2.0.0`): seasonal hero photography, live
  panels, interactive terminal, phenomena gallery, pinned GSAP + ScrollTrigger
  + Lenis motion with a full `prefers-reduced-motion` path, vendored CSP-safe
  libraries.
- **Photo of the Day**: automated daily Wikimedia selection with cleanup,
  moderation handling, client-side resizing and a contained 900 px card.
- **Terminal & themes** (`terminal-deck.css`, clock-wise theme wheel, Christmas
  snow), About page, CRDT-backed offline preference sync, bilingual Terms of
  Service with a redesigned accessible terms index, compact footer.

### 2.5 Platform & trust

- Hourly open-observation archive for IPMA (`ipma-archive.yml`) and weekly
  frozen-hyperparameter candidate refits (`train-weekly.yml`) — neither touches
  the live forecast.
- Security hardening: `model_guard.py` validates SHA-256 and LightGBM text-model
  topology before loading (CVE-2026-92786 mitigation), least-privilege workflow
  permissions, worker auth origin header, service-worker cache bumps through
  v24.
- **Open lineage:** `docs/model/skycast-v1.md` model card, pre-registered
  protocols, public verification, version history in `VERSIONS.md`.

---

## 3. Assets available in the repo

| Path | What it is |
|---|---|
| `icon-192.png`, `icon-512.png`, `icon-web.png` | SkyLab logo / app icon |
| `imgs/` (76 files: png/webp/jpg/gif/avif) | hero photography, seasonal landing images, weather art |
| `facts/` (18 png, 2 gif) | atmospheric-science fact cards / diagrams |
| `screenshots/` (5 png) | app UI screenshots |
| `code.png`, `terminal.png`, `hurricane.png` | terminal / code / storm visuals |
| `portugal-icon.png` | Portugal marker for the 19-station map |
| `fonts/` (6 woff2) | Instrument Serif, Schibsted Grotesk, Fira Code |
| `landing.css`, `terminal-deck.css`, `xmas.css` | real design tokens, colours and motion vocabulary |
| `docs/model/skycast-v1.md`, `VERSIONS.md` | exact numbers and release history |

Use real screenshots and brand fonts where possible; let the logo animate
cleanly (mask reveal, subtle glow, orbital arc) rather than appearing as a flat
stamp.

---

## 4. Suggested 45-second structure

Total **45 s**. Remotion at 30 fps = 1350 frames. Sections are hard-cut or
cross-dissolved on the beat; keep a consistent 0.3 s transition.

| # | Section | Time | Purpose / description |
|---|---|---|---|
| 1 | **Intro — curiosity & logo** | 0:00–0:10 (10 s) | Hook that frames the app's intention rather than bragging: *"Most weather apps show you the sky. SkyLab explains it."* Then the logo reveal from a night-sky gradient with orbital lines, light sweeps, and the tagline. Welcoming, confident, curious. |
| 2 | **The Forecast that checks itself** | 0:10–0:19 (9 s) | The headline: daily 24 h / 48 h forecast for 19 Portuguese stations, corrected by 30 days of same-hour error, and **scored in public against raw GFS**. Visuals: station map lighting up, temperature cards, a skill curve climbing over the GFS line, "+30-day skill" callout. |
| 3 | **The whole atmosphere, not one number** | 0:19–0:27 (8 s) | 31 GEFS members, chance of rain, Z500 spaghetti, multi-hour radar with dBZ decoding, nowcast echoes, synoptic analysis. Visuals: layered ensemble spaghetti, radar sweep, pressure/wind contours. Message: *"Uncertainty isn't a footnote — it's part of the story."* Optionally tease the 80 % / 90 % interval band here. |
| 4 | **A field almanac for the curious** | 0:27–0:35 (8 s) | The Horizon landing: seasonal photography, live telemetry, sky-explained facts, interactive terminal (`fetch -loc`), Photo of the Day. Visuals: scroll through the warm-paper landing, terminal typing, photo card settling. Message: *"Built to make you understand the sky, not just check it."* |
| 5 | **Craft you can trust** | 0:35–0:40 (5 s) | Fast montage: bilingual Terms, offline preference sync, open data lineage, model card, verification archive, security badge. Message: *"Open data. Public scores. Honest about what's shipped and what's still being tested."* Keep it breathless and visual, no dense text. |
| 6 | **Outro — signature** | 0:40–0:45 (5 s) | Night sky resolves into the logo, release tag **v1.2.1**, and the closing line held on screen: **"SkyLab — the sky, explained."** |

### Alternative if the voiceover is shorter (~35–38 s)

Merge sections 4 and 5 into one 6 s "Craft & curiosity" beat and give the
extra seconds to section 2 (Forecast) or section 1 (Intro). Never shorten the
final tagline hold below 3 s.

---

## 5. Voiceover guidance (ElevenLabs)

Remotion cannot synthesise speech itself. Generate the VO externally with
ElevenLabs using a warm, unhurried, curious voice (~135–150 wpm) and drop the
result in `public/voiceover.mp3`, wired with `<Audio src={staticFile('voiceover.mp3')} />`.
Approximate script timed to the sections above (~95–105 words ≈ 40–44 s):

> **[0:00–0:10]** Most weather apps show you the sky. SkyLab explains it.
> Meet SkyLab — a place where the forecast is only the beginning.
>
> **[0:10–0:19]** Every day, nineteen Portuguese stations get a twenty-four and
> forty-eight hour forecast, corrected by thirty days of real error — and then
> scored in public, against raw GFS.
>
> **[0:19–0:27]** Thirty-one ensemble members. Radar echoes. Pressure,
> wind, and the space between possible futures. Because uncertainty isn't a
> footnote — it's part of the story.
>
> **[0:27–0:35]** A field almanac with a live terminal, atmospheric science,
> and a photograph of the sky each day. Made for curiosity, not just checks.
>
> **[0:35–0:40]** Open data. Public scores. Honest about what's shipped — and
> what's still being tested.
>
> **[0:40–0:45]** SkyLab. The sky, explained.

Let the last 3–4 s breathe over the closing line; do not talk over the final
tagline.

---

## 6. Claims to avoid (accuracy guardrails)

- Do **not** say C4 / the LightGBM model is the shipped forecast — it is in
  live confirmation shadow; v1 is shipped.
- Do **not** claim IPMA API access or proprietary hourly data — the app uses
  GFS, ECMWF IFS, ICON, GEFS, NOAA radar, GHCNh, Open-Meteo previous runs and
  IPMA's open `observations.json` archive.
- Do **not** show fake accuracy percentages; use **+24.72 % / +24.13 %** only
  if explicitly labelled "H2 2025 historical gate, candidate model".
- Do **not** claim GPU/AI hype or perfect prediction; the product's voice is
  precision, transparency and explanation.
