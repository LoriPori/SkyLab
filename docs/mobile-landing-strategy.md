# Skylab — Mobile Landing Page: UI/UX Design Strategy

Status: approved v1 (2026-12-05). Scope: the mobile landing / "Now" entry surface of the
existing Skylab PWA (vanilla JS, no build, classic scripts, bilingual PT/EN).

## 0. Design-language audit (hard constraints)
The landing page must be indistinguishable from the rest of the app.
- **Surfaces**: glassmorphism `.card{background:rgba(255,255,255,.65);backdrop-filter:blur(18px);border-radius:26px}` over the animated **aurora** + soft **halo**.
- **Tokens**: `--acc`, `--ink` (#14314f family), `--mut`; mobile `--m-card/--m-ink/--m-mut/--m-gap`.
- **Type**: `var(--sans)`; big tabular hero number; small uppercase eyebrows.
- **Brand**: "Skylab — Weather & Science", "Look up. Breathe. Understand."; sources Open-Meteo / NOAA / IPMA.
- **Components**: bottom `.sheet`, `.m-card`, `.m-hours`, `.m-inst`, `.seg` (°C/°F), `.tab`, `.m-spark`.
- **Motion**: `rise`, `gw`, `crtFlick`, `orbBob`; honor `prefers-reduced-motion`.

## 1. Layout & Information Architecture
Thumb-zone-first single column inside the existing `.sheet`; ≤2 taps to a selected forecast.
1. **Hero "Now" card** — place, temperature (count-up), condition, hi/lo; `.seg` unit toggle pinned top-right.
2. **Primary CTA row** — `Locate me` (filled `--acc`) + `Search city` (glass). Highest-intent actions above the fold.
3. **Science one-liner** — "why it feels like this" to establish credibility early.
4. **Hourly strip** (`.m-hours`) — the scroll hook.
5. **Instruments grid** (`.m-inst`) — data-rich proof.
6. **Tabs** — Today / Week / Maps / UV / Air / Science for deep dives.
Progressive disclosure: landing = hero + CTAs; everything else one scroll/tab away. No nested modals on first paint. `Locate me` updates the hero in place (no navigation), preserving scroll. Friendly glass empty/error card with one recovery action.

## 2. Typography
- Display: hero 56–64px / 700 / `letter-spacing:-.02em` / tabular; condition 15–16px `--mut`.
- Section titles: 15–17px / 700. Eyebrows: 11px uppercase `.08em` `--mut`.
- Body 14–15px / 1.5; captions/sources 11–12px `--mut`.
- Scale: 12 / 14 / 16 / 20 / 28 / 56–64 (existing tokens only; no new families).
- Bilingual: cap ~34ch; reserve 2 lines for longer PT strings. `font-variant-numeric:tabular-nums` on all aligned numbers.

## 3. Color Theory
- Base: aurora + white glass; `--ink` text, `--mut` secondary.
- Accent `--acc`: CTA, active tab, unit toggle, key highlights — ≤10% of area.
- Semantic (reuse): green `#4fd18b` → yellow `#f0cf45` → orange `#f59a3a` → red `#e5652e` for AQI/UV/pollen.
- Depth: glass `rgba(255,255,255,.65)` + `box-shadow:0 10px 30px -18px rgba(5,25,55,.5)`; no new hues.
- Contrast: body ≥4.5:1 over the brightest aurora frame. Inherit theme/`.xmas` overrides; no hardcoded hex that fights themes.

## 4. Interactive Elements
- Tap: `:active{transform:scale(.97)}` 120ms on cards/buttons.
- Entry: count-up hero temp; `gw` bar/gauge fills; `.card` `rise` via IntersectionObserver (once), 60–80ms stagger.
- Tactile: `navigator.vibrate?.(10)` on unit toggle / locate success (guarded; off for reduced motion).
- Pull-to-refresh on the sheet → re-fetch with glass skeleton shimmer (no spinner).
- Unit toggle: 150ms spring on the number + haptic tick.
- Skeletons: glass shimmer matching card shape (no CLS).
- Reduced motion: disable count-up/parallax; keep opacity fades.

## 5. Accessibility, i18n, performance
WCAG AA; 44px targets; visible focus; `aria-*` on tabs/toggle; bilingual labels. All new strings added to the `PT` dict (MutationObserver auto-translates). No new deps; lazy-load heavy sections; `content-visibility:auto` for below-fold; keep DPR/animation budget.

## 6. Success metrics
Primary: place-select rate, first-forecast view time, tab depth, return rate. Guardrails: LCP <2.5s on 4G, zero CLS, crash-free sessions.

## 7. Deliverables
- This document.
- `docs/mobile-landing-system-prompt.md` — the Claude system prompt that ingests this strategy.