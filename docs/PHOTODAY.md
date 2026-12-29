# SkyLab — Photo of the Day: operations runbook

29 December 2026 · Phase 9–10 close-out · source of truth for the **implemented** pipeline (the original locked design is `features/photo-day/plan.md`; deviations are listed at the end).

## 1. Architecture at a glance

| Piece | Location | Role |
|---|---|---|
| Schema & RLS | `supabase/migrations/001_photoday_schema.sql`, `002_photoday_rls.sql`, `003_photoday_cleanup.sql` | `photos`, `daily_photos`, `photo_reports`, `moderation_log`, `wikimedia_cache`, `photoday_users`; bucket `photo-of-day` (`daily/` public read, `submissions/` private) |
| Edge Functions | `supabase/functions/photoday-{upload,select-daily,manifest,report,cleanup,wikimedia}/index.ts` | upload, judging, selection, manifest, reports, retention, Commons cache |
| Shared helpers | `supabase/functions/_shared/{gemini,judge,strikes,bans,http,supabase,image}.ts` | Gemini calls, strike ladder, auth/cron checks |
| Automation | `.github/workflows/photoday-select.yml` (00:00 UTC), `photoday-cleanup.yml` (00:05 UTC) | select + refresh Commons cache + commit `photoday/manifest.json`; cleanup |
| Front end | `js/photoday*.js`, `photoday/archive.html`, `css/photoday.css` | hero, upload drawer, report/share modals, archive, terminal `photo` command |
| Offline | `sw.js` cache `skylab-photoday` (kept across seasonal resets) | manifest + today's photo + recent archive thumbs |

**Identity:** uploads authenticate through the existing Cloudflare Worker (`/api/auth/me`), **not** Supabase Auth. `photos.user_id` is `text` (the Cloudflare user id), with no FK to `auth.users`.

## 2. Moderation pipeline (4 layers)

1. **Client-side check** (`js/photoday-upload.js`) — an on-device ML model runs when its CDN is reachable. Its CDN is currently dead, so it fails open to server moderation rather than blocking uploads.
2. **Upload gate** (`photoday-upload` → `_shared/gemini.ts`, `gemini-2.0-flash`) — safety + weather-relevance screening. Fail-closed: if Gemini is unavailable the upload returns `500 moderation_failed`; if unsafe it is deleted immediately and the uploader gets a strike (`upload_moderation_flag`). Client-side `<canvas>` resizing keeps large phone photos under the payload limit.
3. **Selection judge** (`photoday-select-daily` → `_shared/judge.ts`, `gemini-1.5-flash`) — shuffles up to 10 of the last 30 days' `pending`/`approved` candidates, requires `safe && weather_relevant && quality >= 5`; logs the verdict to `moderation_log` (`stage: 'select'`), publishes `daily/<today>.webp`, marks the photo `displayed`. If the judge errors for a candidate, skip it **without** rejecting or striking; fall back to Wikimedia if none passes.
4. **Community reports** (`photoday-report`) — signed-in users report with reason `nsfw`, `not_weather`, `spam`, `copyright`, `other`; one report per `(photo_id, reporter_id)`. Two reports set `photos.status = 'flagged'` (hidden from selection). Automated verdicts are kept in `moderation_log` for 90 days for tuning and legal compliance; user photos are never used for model training.

## 3. Ban ladder and manual strike / unban

`supabase/functions/_shared/strikes.ts` stores the ladder in `photoday_users` (separate from the worker's IP ban table `sec_bans`):

| Strike | Consequence |
|---|---|
| 1st rejection | 24 h upload block (`banned_until = now + 1 d`) |
| 2nd rejection | 7 day block |
| 3rd rejection | Permanent (`banned_until = 'infinity'`) |

The legacy `_shared/bans.ts` adapter (worker `/bans/check`, `/bans/strike` with `BAN_WORKER_URL` / `BAN_WORKER_TOKEN`) is no longer used by the active upload/selection path.

Inspect state:

```sql
select user_id, strike_count, banned_until, last_strike_at, reasons
from photoday_users order by last_strike_at desc nulls last limit 20;
```

Issue or clear a strike manually (service role / SQL editor):

```sql
-- add a strike and a 24 h ban
update photoday_users
set strike_count = strike_count + 1,
    banned_until = now() + interval '1 day',
    last_strike_at = now()
where user_id = '<user_id>';

-- lift a ban (keep strike history)
update photoday_users set banned_until = null where user_id = '<user_id>';
```

## 4. Manually override today's pick

`photoday-select-daily` is idempotent: if `daily_photos` already has a row for `today`, it returns `skipped: true`. To override:

1. Copy the replacement image into the public bucket as `daily/<YYYY-MM-DD>.webp` (`contentType: image/webp`, `upsert: true`).
2. Update the row (user photo) or replace the source and credit fields (Wikimedia):

```sql
-- switch today to a specific approved user photo
update daily_photos
set source = 'user', photo_id = '<photo_uuid>',
    wm_page_id = null, wm_title = null, wm_artist = null,
    wm_description = null, wm_license = null, wm_license_url = null,
    wm_page_url = null, wm_thumb_url = null, wm_full_url = null,
    chosen_at = now()
where date = current_date;

update photos set status = 'displayed', display_date = current_date where id = '<photo_uuid>';
```

3. Regenerate `photoday/manifest.json` by dispatching **Photoday — select daily** (it will skip selection and rebuild the manifest), or call `photoday-manifest` directly with the service key. Verify `photoday/manifest.json` starts with `{` and has `today.date == current_date`.

## 5. Wikimedia Commons fallback — licence rules

`photoday-wikimedia` pulls from categories `Clouds`, `Storms`, `Atmospheric optics`, `Weather`, `Sunset`, `Sky`, `Sunrise` (shuffled, up to 7 new cache rows per run) and accepts **only** licences matching:

```
^(CC0|Public[\s-]?domain|CC[\s-]BY([\s-]SA)?([\s-]v?\d+(\.\d+)?)?)$
```

CC BY-NC, ND, all-rights-reserved and unlicensed images are rejected. Every displayed Commons image credits artist, description, licence and Commons page link in the hero and archive. `WIKIMEDIA_USER_AGENT` defaults to `SkyLabBot/1.0 (contact@skylab.dev)`. Cached unused rows expire after 14 days, used rows after 7 days.

## 6. Retention policy

| Data | Retention |
|---|---|
| Rejected photos | Deleted immediately (`photoday-cleanup` deletes all `status='rejected'` and their storage objects) |
| `pending` / `approved` photos not selected | Deleted after 7 days |
| `displayed` photos | Kept indefinitely in the public archive |
| `moderation_log` verdicts | 90 days (privacy notice) |
| `wikimedia_cache` | 7 days after `used_on`, or 14 days if unused |
| `photo_reports` | Retained with the photo; cascades on photo deletion |

`003_photoday_cleanup.sql` is the SQL equivalent of `photoday-cleanup` for manual runs.

## 7. Takedown procedure

1. Receive a request at **skylab.support@gmail.com** with subject `Photoday: <reason>` (copyright, privacy, unsafe content).
2. Identify the photo: `date`, `photo_id` or Commons page URL. For user photos, get `storage_path` from `photos`.
3. Hide immediately: `update photos set status='deleted' where id='<photo_id>';` and delete the storage object; delete/refresh `daily/<date>.webp` and rebuild `photoday/manifest.json` (or switch that date to a Commons fallback).
4. Acknowledge within 72 h and complete verified removal within 24 h, per the privacy notice and Terms of Service.
5. For repeated abuse, strike/ban the uploader (§3) and note the reason in `photoday_users.reasons`.

## 8. Environment variables and secrets

**Supabase Edge Function secrets** (`supabase secrets set <NAME>=...`):

| Name | Purpose |
|---|---|
| `PROJECT_URL`, `PROJECT_SERVICE_ROLE_KEY` | Supabase REST/storage admin access |
| `GEMINI_API_KEY` | Upload moderation (`gemini-2.0-flash`) and selection judge (`gemini-1.5-flash`) |
| `CRON_SECRET` | Required `x-cron-secret` header for `photoday-select-daily`, `photoday-wikimedia`, `photoday-cleanup` (fail closed) |
| `AUTH_WORKER_URL`, `BAN_WORKER_TOKEN` | Cloudflare Worker auth adapter (`/api/auth/me`); `BAN_WORKER_URL`/`BAN_WORKER_TOKEN` for the legacy ban adapter |
| `WIKIMEDIA_USER_AGENT` | Required by Wikimedia Commons API |
| `OPENAI_API_KEY` | Legacy/unused in the active Gemini path |

**GitHub Actions secrets** (same `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` used by the forecast workflows): `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `CRON_SECRET` — used to call the cron Edge Functions and commit `photoday/manifest.json` (`permissions: contents: write` on `photoday-select.yml`, `contents: read` on `photoday-cleanup.yml`).

Deploy functions with `supabase functions deploy <name>`; apply migrations in order `001` → `003`. Create the `photo-of-day` bucket as **private** and apply `002_photoday_rls.sql` for public read of `daily/`.

## 9. Rollback

1. Disable the selector: `.github/workflows/photoday-select.yml` → `workflow_dispatch` only, or deactivate the scheduled workflow in GitHub Actions.
2. Point the manifest at a static fallback: replace `photoday/manifest.json` with a known-good Wikimedia entry (the repo tracks the latest generated manifest, so reverting that file is enough), and ensure `daily/<date>.webp` exists in the bucket. The front end reads `photoday/manifest.json` with `cache: 'no-cache'` and the service worker keeps a network-first cached copy as offline fallback.
3. Optionally disable `photoday-cleanup.yml` as well while investigating, so nothing is purged.

## 10. Phase 9–10 acceptance checklist (29 Dec 2026)

- [x] `js/privacy.js` — bilingual Photo of the Day section (collection/display, automated moderation, retention, Commons fallback, licensing, takedown) between "With an account" and "Notifications".
- [x] `SECURITY.md` — moderation policy, strike ladder, abuse contact, link to this runbook.
- [x] `SETUP.md` — Photo of the Day env vars, secrets and deploy commands.
- [x] `manifest.webmanifest` — Photo of the Day archive shortcut.
- [x] `sw.js` (`skylab-v62`) — `photoday/manifest.json` precached, `skylab-photoday` cache for today's photo and up to 30 archive thumbs, preserved by `KEEP` across seasonal cache resets; offline load shows cached today's photo.
- [x] `xmas.js` — `EXCLUDE` guards on DOM walkers and snow/light-strip painting for `#photoday, .photoday-hero, .photoday-archive`.
- [x] `xmas.css` — audited: all rules are scoped under `html.xmas` or `.xm-*` / `#xm-*`; none match `#photoday` or `.photoday-*`.
- [x] QA: `#photoday` screenshot diff and terminal `photo` output diff (xmas on/off) — see §11.
- [x] `VERSIONS.md` — Unreleased entry.

## 11. QA results (xmas isolation)

Verified with headless Chrome (CDP, 1400x1000, DPR 1) against a local static server on 29 Dec 2026, comparing `?xmas=0` and `?xmas=1`:

- **Geometry and computed styles — identical.** `#photoday` rect `x=241 y=2826 900x506`; content box, child positions and section geometry match to the sub-pixel; computed styles (font family/size/weight, colour, opacity, transform, text-shadow, letter-spacing) of `.photoday-hero__eyebrow`, `.photoday-hero__title` and `.photoday-hero__credit` are byte-identical in both modes.
- **Screenshot diff — glyph antialiasing only.** `#photoday` screenshots (900x506, page coordinates, PNG decoded and compared per pixel): 7251 of 455400 pixels differ, all inside the text block (bbox `[39,375]-[431,464]`, max channel delta 131). The differing pixels are text edges: in `?xmas=0` the text uses LCD subpixel antialiasing (mean chroma 53.0, R/B fringes), in `?xmas=1` Chrome falls back to grayscale antialiasing (mean chroma 9.4). The hero's photo, gradient and rounded corners are pixel-identical; no snow, light-strip, Santa or button pixel lands on the hero. The switch is a page-wide rendering mode of the Christmas theme (fixed gradient background plus fixed full-viewport canvases), not an overlay or a style change: hiding the snow canvas, hiding the light strip, hiding both, neutralising the aurora filter or overriding `background-attachment` / `background-color` does not remove it, and `--disable-lcd-text` in **both** modes leaves 39 pixels differing by 1/255 (blending rounding). Not worked around in `xmas.css`: the switch is Chromium-level and any override would change text rendering for the whole page.
- **Overlay exclusion in `xmas.js`.** `EXCLUDE = '#photoday, .photoday-hero, .photoday-archive'`: snowflakes whose bounding box overlaps the hero are skipped in `paintFlakes`, the light strip is hidden whenever the hero's top edge is within the first 20 px of the viewport, and the DOM walkers (`buildField`, `dress`, `addButtons`) skip excluded nodes. At the centred-hero scroll position the light strip is visible (it does not overlap the hero) and the captured frame shows no overlay pixels inside the hero.
- **Terminal `photo` command — byte-identical with xmas on/off:**
  `2026-12-28 — 3T Ranch, Douglas, Arizona` / `credit: Kevin Dooley · CC BY 2.0` / `url: https://commons.wikimedia.org/wiki/File:3T_Ranch_09-25-21_by_Kevin_Dooley.jpg`.
- `node --check js/privacy.js xmas.js sw.js` — pass; `manifest.webmanifest` valid JSON; `git diff xmas.css` empty (no theme changes).

## 12. Deviations from `features/photo-day/plan.md`

| Plan | Shipped |
|---|---|
| OpenAI `omni-moderation-latest` + `gpt-4o-mini` | Google Gemini (`gemini-2.0-flash` upload / `gemini-1.5-flash` judge) |
| Worker ban endpoints for strikes | Supabase `photoday_users` strike ladder |
| `nsfwjs` client-side moderation | Fails open when CDN is unavailable; server Gemini does 100% of moderation |
| Supabase Auth user IDs | Cloudflare Worker `/api/auth/me`, `user_id` stored as `text` |
| `takedown@skylab.dev` | `skylab.support@gmail.com` (same address as all other legal/security contact) |
| Full client-side image resize before upload | Canvas resize implemented; large phone photos handled within Gemini payload limits |
| Share action | Stub |
