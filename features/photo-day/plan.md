# SkyLab — Photo of the Day
## Implementation Plan v3 (Locked)

**Status:** Plan phase — approved decisions, awaiting execution go-ahead.
**Scope:** User-submitted daily photo with Wikimedia Commons fallback, 4-layer moderation, abuse bans linked to the existing worker, new landing hero, redesigned footer, public archive page.
**Non-goal:** No visual or behavioral differences between Christmas mode and normal mode for any photoday surface.

---

## 1. Locked decisions

| # | Decision | Value |
|---|---|---|
| 1 | Purge scope at midnight | **Keep the displayed photo.** Delete `rejected` immediately. Delete `pending` older than 7 days. |
| 2 | Selection cadence | **One photo per calendar day** (00:00 UTC), cached and served to all users until the next day. |
| 3 | Vision judge model | **`gpt-4o-mini`** (primary). Fallback: **`gemini-1.5-flash`** if GPT budget is unacceptable. Cost note in §4.3. |
| 4 | Content moderation API | **OpenAI `omni-moderation-latest`** (free, official). |
| 5 | Archive route | **Real page:** `photoday/archive.html`. Linked from footer. |
| 6 | Cron orchestration | **GitHub Actions** (same pattern as `gfs-tiles.yml`). |
| 7 | Wikimedia cache | **7-day rolling cache.** Always keep one entry per day as fallback. Refresh when ≤ 1 day remains. Delete the previous week's batch after refresh. Lazy refresh, never on-page-load. |
| 8 | Upload eligibility | Account **≥ 1 day old** + **verified email** or **Google sign-in**. |
| — | Ban mechanism | **Linked to existing worker ban list** (see §3.4). |
| — | xmas parity | `xmas.js` and `xmas.css` must not touch any `photoday-*` selector (see §11). |

---

## 2. Architecture overview

```
┌──────────────────────────────────────────────────────────────┐
│  BROWSER (static, GitHub Pages)                              │
│  ┌────────────┐  ┌─────────────┐  ┌──────────┐  ┌──────────┐ │
│  │photoday.js │  │photoday-    │  │photoday- │  │photoday- │ │
│  │ (data)     │  │hero.js (GSAP│  │upload.js │  │archive.js│ │
│  │            │  │ScrollTrigger│  │(nsfwjs)  │  │(grid)    │ │
│  └─────┬──────┘  └─────────────┘  └────┬─────┘  └────┬─────┘ │
│        │ Supabase REST                │ POST upload   │       │
└────────┼───────────────────────────────┼───────────────┼──────┘
         │                               │               │
         ▼                               ▼               ▼
┌──────────────────────────────────────────────────────────────┐
│  SUPABASE                                                    │
│  ┌──────────────────┐  ┌──────────────────┐  ┌────────────┐  │
│  │ Storage bucket   │  │ Tables (photos,  │  │ Edge Fns   │  │
│  │ photo-of-day     │  │ daily_photos,    │  │ upload,    │  │
│  │                  │  │ reports, log,    │  │ select,    │  │
│  │ submissions/     │  │ wikimedia_cache, │  │ wikimedia, │  │
│  │   {user}/{uuid}  │  │ moderation_log   │  │ cleanup    │  │
│  │ daily/{date}.webp│  │                  │  │            │  │
│  └──────────────────┘  └──────────────────┘  └─────┬──────┘  │
└─────────────────────────────────────────────────────┼────────┘
                                                      │
                          ┌───────────────────────────┴──────┐
                          │ GitHub Actions (cron 00:00 UTC)  │
                          │ - call select-daily              │
                          │ - commit photoday/manifest.json  │
                          └──────────────────────────────────┘
                                                      │
                          ┌───────────────────────────┴──────┐
                          │ EXISTING WORKER (bans)           │
                          │ GET  /bans/check?user_id=        │
                          │ POST /bans/strike                │
                          └──────────────────────────────────┘
```

---

## 3. Moderation & abuse (defense in depth)

The NSFW concern drives this section. **Never rely on the LLM judge alone** — it is slow, costs money, can leak to a third party, and hallucinates. Four layers plus an escalation ladder.

### 3.1 Layer table

| Layer | Where | Tech | Blocks |
|---|---|---|---|
| **L1 — Client pre-screen** | `photoday-upload.js` | `nsfwjs` (TF.js), lazy-loaded only when drawer opens | ~90% of obvious NSFW, zero server cost |
| **L2 — Upload gate** | Supabase Edge Fn `photoday-upload` | OpenAI `omni-moderation-latest` (image+text) | Most remaining. On flag: delete file, reject upload, record strike |
| **L3 — Selection judge** | Supabase Edge Fn `photoday-select-daily` | `gpt-4o-mini` vision → strict JSON | Enforces "is this a sky photo?" + quality ≥ 5 + safety re-check |
| **L4 — Community + admin** | `photoday-report.js` + dashboard | Report button → `photo_reports` → auto-hide at 2 reports → re-run selection | Anything the models missed |

**Order enforced:** L1 (client) → L2 (server, before storage) → L3 (cron) → L4 (live). Never L3 before L2: sending NSFW to the vision judge burns budget *and* may violate the provider's ToS.

### 3.2 Rate limits & eligibility (in `photoday-upload` Edge Function)

- **1 upload per account per 24 h** (hard cap, checked before accepting file)
- Account must be **≥ 1 day old** (`auth.users.created_at < now() - interval '1 day'`)
- Account must have **verified email** OR **Google provider** (`raw_app_meta_data->>'provider' = 'google'`)
- Enforce also via RLS on the `photos` insert policy

### 3.3 Strike ladder (linked to existing worker)

The existing worker is the source of truth for bans. The upload Edge Function integrates with it via a small adapter:

```ts
// supabase/functions/_shared/bans.ts
const WORKER = Deno.env.get("BAN_WORKER_URL")!;     // e.g. https://ban.skylab.dev
const TOKEN  = Deno.env.get("BAN_WORKER_TOKEN")!;

export async function checkBan(userId: string) {
  const r = await fetch(`${WORKER}/bans/check?user_id=${userId}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  if (!r.ok) return { banned: false, strikes: 0, until: null }; // fail-open on ban service, fail-closed on upload is too harsh
  return r.json() as Promise<{ banned: boolean; strikes: number; until: string | null }>;
}

export async function addStrike(userId: string, reason: string, evidence: object) {
  await fetch(`${WORKER}/bans/strike`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ user_id: userId, reason, evidence }),
  });
}
```

**Escalation ladder** (enforced by the worker, mirrored in our call site):
1. **1st rejection** → warning, upload blocked 24 h
2. **2nd rejection** → 7-day upload ban
3. **3rd rejection** → permanent ban + delete all submissions + Supabase Auth ban

### 3.4 Existing worker contract (must match)

| Endpoint | Method | Purpose | Response |
|---|---|---|---|
| `/bans/check?user_id=` | GET | Pre-upload check + strike count | `{ banned, strikes, until }` |
| `/bans/strike` | POST | Record a strike | `{ ok, banned, until }` |

> **Action needed from you:** confirm exact paths + auth header name used by the existing worker. If they differ, only `_shared/bans.ts` changes.

---

## 4. Selection pipeline

### 4.1 Flow (runs once per day, 00:00 UTC)

```
1. Query approved, non-displayed photos from last 30 days.
2. If empty → Wikimedia fallback (§5).
3. Shuffle with crypto.randomInt (unbiased).
4. For each candidate (max 10 attempts):
   a. Call gpt-4o-mini vision → {safe, weather_relevant, quality, reason}
   b. If !safe OR !weather_relevant OR quality < 5:
        - status = 'rejected'; log to moderation_log; addStrike(user_id, reason, judge)
        - continue
   c. Else: copy submissions/{user}/{uuid}.webp → daily/{YYYY-MM-DD}.webp
           insert into daily_photos; mark 'displayed'; STOP.
5. If all 10 rejected → Wikimedia fallback.
6. Write daily_photos row + mirror to photoday/manifest.json (committed by Action).
```

### 4.2 Judge prompt (tight, JSON-only)

```
You are a content and quality judge for a weather-education app.
Return ONLY valid JSON:
{"safe":bool,"weather_relevant":bool,"quality":0-10,"reason":str}

Reject (safe=false) for: nudity, sexual content, gore, hate symbols, minors.
Reject (weather_relevant=false) for: photos where the sky/atmosphere is not the subject.
"quality" = composition, legibility of the atmospheric feature, originality.
Do not explain outside the JSON.
```

### 4.3 Cost note (`gpt-4o-mini`)

- ~1,500 tokens per image judge call (image ≈ 1,100, prompt ≈ 300, output ≈ 50).
- Pricing ≈ $0.15 / 1M input tokens → **~$0.0002 per judge call**.
- **One judge per day** = ~$0.006 / month. Effectively free.
- If you hit the OpenAI free-tier wall or want absolute zero, swap to `gemini-1.5-flash` (free tier) — only `_shared/judge.ts` changes.

---

## 5. Wikimedia fallback & rolling cache

**Design:** a 7-day rolling buffer. Always keep one cached image per day ahead of today. Refresh when ≤ 1 day remains. Delete the previous week's batch after refresh.

### 5.1 Cache lifecycle

- Table `wikimedia_cache`: `id, fetched_at, page_id, title, artist, description, license, license_url, thumb_url, full_url, used_on (date, nullable)`
- On `select-daily` run:
  - If `daily_photos` has a user photo for today → mark today's cache row `used_on = null` (keep in buffer)
  - If fallback needed → pick the oldest-unused cache row for today
  - If `COUNT(unused cache rows) <= 1` → trigger `photoday-wikimedia` refresh (fetch next week's batch)
- On `photoday-wikimedia` run:
  - Fetch 7 candidates from Commons (rotating categories)
  - Insert as new cache rows with `fetched_at = now()`
  - Delete cache rows where `fetched_at < now() - interval '7 days'` AND `used_on IS NOT NULL` (used) OR `< now() - interval '14 days'` (never used, safety valve)

### 5.2 Commons query (Edge Function)

```
GET https://commons.wikimedia.org/w/api.php
  ?action=query
  &generator=categorymembers
  &gcmtitle=Category:{rotating}
  &gcmtype=file&gcmlimit=50
  &prop=imageinfo
  &iiprop=url|extmetadata
  &format=json
```

Rotating categories (round-robin per refresh): `Weather`, `Meteorological phenomena`, `Clouds`, `Storms`, `Atmospheric optics`, `Precipitation`, `Wind`.

Store from `extmetadata`:
- `Artist` → `wm_artist`
- `ImageDescription` (first sentence, strip HTML) → `wm_description`
- `LicenseShortName` → `wm_license`
- `LicenseUrl` → `wm_license_url`
- `DescriptionUrl` → `wm_page_url`

Skip candidates whose license is not in allowlist: `CC0`, `Public domain`, `CC-BY-*`, `CC-BY-SA-*`.

### 5.3 Attribution rendering

- **User photo:** `— {handle} · uploaded HH:MM`
- **Wikimedia:** `— {artist} · {license} · via Wikimedia Commons` with license + Commons page linked.
- Attribution container fades in **last** in the scroll animation.

---

## 6. Supabase schema, storage & RLS

### 6.1 Migrations

```
supabase/migrations/
├── 001_photoday_schema.sql
├── 002_photoday_rls.sql
└── 003_photoday_cleanup.sql
```

`001_photoday_schema.sql`:
```sql
create type photo_status as enum
  ('pending','approved','rejected','displayed','flagged','deleted');

create table photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  storage_path text not null,
  uploaded_at timestamptz default now(),
  status photo_status default 'pending',
  moderation jsonb,
  judge jsonb,
  report_count int default 0,
  display_date date,
  purge_after timestamptz
);

create table daily_photos (
  date date primary key,
  source text not null check (source in ('user','wikimedia')),
  photo_id uuid references photos(id),
  wm_page_id text, wm_title text, wm_artist text, wm_description text,
  wm_license text, wm_license_url text, wm_page_url text,
  wm_thumb_url text, wm_full_url text,
  chosen_at timestamptz default now()
);

create table photo_reports (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid references photos(id) on delete cascade,
  reporter_id uuid references auth.users(id),
  reason text check (reason in ('nsfw','not_weather','spam','copyright','other')),
  created_at timestamptz default now(),
  unique(photo_id, reporter_id)
);

create table moderation_log (
  id bigserial primary key,
  photo_id uuid references photos(id) on delete cascade,
  stage text, model text, verdict jsonb, created_at timestamptz default now()
);

create table wikimedia_cache (
  id uuid primary key default gen_random_uuid(),
  fetched_at timestamptz default now(),
  page_id text, title text, artist text, description text,
  license text, license_url text, page_url text,
  thumb_url text, full_url text,
  used_on date
);

create index on photos (status, display_date);
create index on wikimedia_cache (fetched_at, used_on);
```

`002_photoday_rls.sql`:
```sql
alter table photos enable row level security;
alter table daily_photos enable row level security;
alter table photo_reports enable row level security;
alter table moderation_log enable row level security;
alter table wikimedia_cache enable row level security;

-- photos: insert own, select own, select displayed for public archive
create policy "insert own" on photos
  for insert with check (auth.uid() = user_id);

create policy "select own or displayed" on photos
  for select using (auth.uid() = user_id or status = 'displayed');

-- daily_photos: public read, service-role writes only
create policy "public read" on daily_photos for select using (true);

-- reports: any authed user inserts, select own only
create policy "insert report" on photo_reports
  for insert with check (auth.uid() = reporter_id);
create policy "select own report" on photo_reports
  for select using (auth.uid() = reporter_id);

-- moderation_log + wikimedia_cache: no public access (service role only)
```

`003_photoday_cleanup.sql` (scheduled via GitHub Actions, not `pg_cron` — see §7):
```sql
-- rejected: immediate
delete from photos where status = 'rejected';

-- pending older than 7 days
delete from photos
  where status = 'pending'
    and uploaded_at < now() - interval '7 days';

-- wikimedia cache: delete previous week's used batch
delete from wikimedia_cache
  where fetched_at < now() - interval '7 days'
    and used_on is not null;

-- safety valve: never-used older than 14 days
delete from wikimedia_cache
  where fetched_at < now() - interval '14 days'
    and used_on is null;
```

### 6.2 Storage bucket

Bucket name: `photo-of-day` (private).

```
photo-of-day/
├── submissions/{user_id}/{uuid}.webp   # original, EXIF stripped, PRIVATE
└── daily/{YYYY-MM-DD}.webp             # copy of chosen, PUBLIC read
```

Storage policies:
- `insert` only into `submissions/{auth.uid()}/`
- Public read on `daily/*` only
- No public read on `submissions/*`
- EXIF stripped server-side in the upload Edge Function (`sharp` or `imagemagick` in Deno via `wasm-vips`)

---

## 7. GitHub Actions (cron)

Two workflows, mirroring `gfs-tiles.yml` structure:

### 7.1 `.github/workflows/photoday-select.yml`

```yaml
name: Photoday — select daily
on:
  schedule: [{ cron: "0 0 * * *" }]   # 00:00 UTC
  workflow_dispatch:

jobs:
  select:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Call select-daily Edge Function
        run: |
          curl -fsS -X POST "$SUPABASE_URL/functions/v1/photoday-select-daily" \
            -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
            -H "Content-Type: application/json"
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
      - name: Fetch manifest and commit
        run: |
          curl -fsS "$SUPABASE_URL/rest/v1/daily_photos?select=*&order=date.desc&limit=30" \
            -H "apikey: $SERVICE_ROLE_KEY" > photoday/manifest.json
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
      - name: Commit if changed
        run: |
          git config user.name "skylab-bot"
          git config user.email "bot@skylab.dev"
          git add photoday/manifest.json
          git diff --staged --quiet || git commit -m "photoday: $(date -u +%F)"
          git push
```

### 7.2 `.github/workflows/photoday-cleanup.yml`

```yaml
name: Photoday — cleanup
on:
  schedule: [{ cron: "5 0 * * *" }]   # 00:05 UTC
  workflow_dispatch:
jobs:
  cleanup:
    runs-on: ubuntu-latest
    steps:
      - name: Call cleanup Edge Function
        run: |
          curl -fsS -X POST "$SUPABASE_URL/functions/v1/photoday-cleanup" \
            -H "Authorization: Bearer $SERVICE_ROLE_KEY"
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
```

### 7.3 Required repo secrets

| Secret | Purpose |
|---|---|
| `SUPABASE_URL` | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function + REST auth |

---

## 8. Frontend modules

### 8.1 New files

```
js/
├── photoday.js            # data layer: fetch manifest, expose window.SkyLabPhoto
├── photoday-hero.js       # landing section + GSAP ScrollTrigger
├── photoday-upload.js     # form + L1 nsfwjs pre-screen
├── photoday-archive.js    # archive grid (used by photoday/archive.html)
├── photoday-report.js     # report modal
└── photoday-share.js      # optional: canvas share card

css/
├── photoday.css
└── footer.css

photoday/
├── manifest.json          # { today, archive[], wikimedia_fallback }
└── archive.html           # archive page shell

docs/
└── PHOTODAY.md            # ops runbook
```

### 8.2 Data contract (`photoday/manifest.json`)

```json
{
  "version": 1,
  "today": {
    "date": "2026-12-12",
    "source": "user" | "wikimedia",
    "media": { "full": "...", "thumb": "..." },
    "credit": {
      "kind": "user",
      "handle": "@ana",
      "uploaded_at": "2026-12-12T18:42:00Z"
    },
    "wikimedia": null
  },
  "wikimedia": {
    "artist": "Marc Trezzini",
    "description": "Crepuscular rays over the Tagus.",
    "license": "CC-BY-SA-4.0",
    "license_url": "https://creativecommons.org/licenses/by-sa/4.0",
    "page_url": "https://commons.wikimedia.org/wiki/File:...",
    "thumb_url": "...", "full_url": "..."
  },
  "archive": [
    { "date": "2026-12-11", "thumb": "...", "title": "..." }
  ]
}
```

### 8.3 Script load order (append to `load-order.txt`)

```
photoday.js
photoday-report.js
photoday-upload.js
photoday-hero.js
photoday-archive.js
photoday-share.js
```

### 8.4 Boot hook (`boot.js`)

```js
// after data.js + render.js are ready
if (window.SkyLabPhoto) {
  await SkyLabPhoto.load();
  if (document.getElementById('photoday')) PhotodayHero.mount();
  if (document.body.dataset.page === 'photoday-archive') PhotodayArchive.mount();
}
```

### 8.5 Terminal commands (`terminal.js`)

| Command | Action |
|---|---|
| `photo` | Prints today's title, source, credit, path |
| `photo archive` | Prints last 10 days |
| `photo submit` | Opens upload drawer |
| `photo report` | Opens report modal |

Output format identical in xmas and normal mode.

### 8.6 PWA (`sw.js`, `manifest.webmanifest`)

`sw.js` precache additions:
```
photoday/manifest.json
photoday/daily/{today}.webp   # resolved at build via manifest
```
Runtime cache: archive thumbs on first view.

`manifest.webmanifest` shortcut:
```json
{ "name": "Photo of the Day", "url": "/#photoday" }
```

---

## 9. Landing hero + scroll animation

Insert `<section class="photoday-hero" id="photoday">` **between the hero and the telemetry block**.

### 9.1 Markup

```html
<section class="photoday-hero" id="photoday" aria-label="Photo of the Day">
  <div class="photoday-hero__media">
    <img class="photoday-hero__img" alt="" loading="lazy" decoding="async">
  </div>
  <div class="photoday-hero__overlay"></div>
  <div class="photoday-hero__content">
    <p class="photoday-hero__eyebrow">Photo of the Day</p>
    <h2 class="photoday-hero__title"></h2>
    <p class="photoday-hero__credit"></p>
    <button class="photoday-hero__report" hidden>Report</button>
  </div>
</section>
```

### 9.2 GSAP choreography

- Initial: `scale: 1.12, opacity: 0.4, filter: blur(6px)`
- On enter: `scale → 1.0, opacity → 1, filter → blur(0)` over `1.2s ease: "power2.out"`
- Pin: `pin: true, scrub: 1, start: "top top", end: "+=80%"`
- Ken Burns during pin: `scale 1.0 → 1.06`
- **Attributions fade in last:** `title → credit` staggered `0.6s` after image settles
- Mobile (`matchMedia`): disable pin, reduce parallax, keep fade
- `prefers-reduced-motion: reduce`: all animations → `0.3s opacity` only

### 9.3 Fallback chain

1. `photoday.js` fetches `photoday/manifest.json`
2. If offline → `sw.js` cached manifest + today's image
3. If both fail → section is hidden entirely (no broken layout)

---

## 10. Footer redesign

New `css/footer.css` replacing the current single-line footer.

### 10.1 Structure

```
┌─────────────────────────────────────────────────────────────────┐
│ SkyLab                                                          │
│ The sky, explained.                                             │
│                                                                 │
│ EXPLORE          DATA             ABOUT             STAY        │
│ Weather          Open-Meteo       About             Install app │
│ Sky Science      IPMA             Privacy           Newsletter  │
│ Terminal         NOAA / GFS       Terms             GitHub      │
│ Photo archive →  Wikimedia        Security          Contact     │
│                  Commons          Status                         │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ © 2026 SkyLab · Made in Portugal · CC-BY-4.0 content            │
│ Data: Open-Meteo, IPMA, NOAA GFS, Wikimedia Commons             │
│ ● All systems normal                                            │
└─────────────────────────────────────────────────────────────────┘
```

### 10.2 Visual notes

- Faint star-field or gradient background matching hero
- `instrument-serif` for brand line, `schibsted-grotesk` for columns
- Generous padding, hover underlines
- Mobile: collapses to accordion
- Status pill is a placeholder slot (green dot), not wired yet
- **"Photo archive →"** lives in the EXPLORE column

---

## 11. xmas isolation (hard constraint)

**Rule:** `xmas.js` and `xmas.css` must not alter any `photoday-*` selector, any `#photoday` subtree, or the manifest data shown on the hero.

### 11.1 Concrete guards

- `xmas.js`: any global DOM walker must include
  ```js
  if (el.closest('#photoday, .photoday-hero, .photoday-archive')) return;
  ```
- `xmas.css`: scope every rule so it cannot leak. No `section {}`, no `body *`, no descendant selectors that match photoday ancestors without a `.xmas-on` root class.
- `xmas-terminal.js`: terminal `photo` command output is byte-identical in both modes.
- `sw.js` precache list identical in both modes (photoday media is not seasonal).
- `footer.css` is **not** seasonal.

### 11.2 QA step

- Toggle xmas on/off → `photoday-hero` visual diff must be pixel-identical (test via screenshot).
- Run `photo` terminal command in both modes → diff must be empty.

---

## 12. Privacy & docs

### 12.1 `privacy.js` — new section (rendered between "Data we collect" and "Cookies")

> **Photo of the Day**
> - **What we collect:** your account handle, the image you upload, the upload timestamp, and your IP at upload time (abuse prevention only).
> - **What we show publicly:** your handle and the upload time. We never show your location, email, or other account data.
> - **Automatic moderation:** uploads are screened by (a) an on-device ML model in your browser, (b) OpenAI's Moderation API, and (c) a vision model at selection time. Verdicts are logged for 90 days for legal and tuning purposes. We do not train models on your photos.
> - **Retention:** rejected photos are deleted immediately. Approved-but-not-displayed photos are deleted after 7 days. Displayed photos are kept for the public archive. You can delete any photo you uploaded at any time from your account.
> - **Licensing:** by uploading you grant SkyLab a non-exclusive, worldwide, royalty-free license to display the photo with your handle. You retain copyright.
> - **Wikimedia Commons fallback:** when no user photo is available, we display a Commons image under its original license, with artist, description, and license link credited.
> - **Takedown:** email `takedown@skylab.dev` — we respond within 72 h and remove within 24 h of verification.

### 12.2 `docs/PHOTODAY.md` — ops runbook contents

- Moderation pipeline overview (the 4 layers)
- Ban ladder + how to manually strike/ban via worker
- How to manually override today's pick (SQL snippet)
- Wikimedia license rules + allowlist
- Retention policy summary
- Takedown procedure
- Env vars list
- Rollback procedure (disable `photoday-select.yml`, point manifest to static fallback)

### 12.3 `SECURITY.md` — add

- Moderation policy summary
- Abuse contact email
- Link to `docs/PHOTODAY.md`

---

## 13. File manifest

### 13.1 New files

```
supabase/migrations/001_photoday_schema.sql
supabase/migrations/002_photoday_rls.sql
supabase/migrations/003_photoday_cleanup.sql
supabase/functions/_shared/bans.ts
supabase/functions/_shared/judge.ts
supabase/functions/_shared/supabase.ts
supabase/functions/photoday-upload/index.ts
supabase/functions/photoday-select-daily/index.ts
supabase/functions/photoday-wikimedia/index.ts
supabase/functions/photoday-cleanup/index.ts

.github/workflows/photoday-select.yml
.github/workflows/photoday-cleanup.yml

js/photoday.js
js/photoday-hero.js
js/photoday-upload.js
js/photoday-archive.js
js/photoday-report.js
js/photoday-share.js

css/photoday.css
css/footer.css

photoday/manifest.json
photoday/archive.html

docs/PHOTODAY.md
```

### 13.2 Modified files

| File | Change |
|---|---|
| `index.html` | Insert `<section id="photoday">` after hero; add 6 `<script>` tags; rewrite footer; add `<link>`s to `photoday.css` + `footer.css` |
| `load-order.txt` | Append 6 modules in dependency order |
| `boot.js` | Call `SkyLabPhoto.load()` + mount hero/archive |
| `styles.css` | `@import` photoday + footer (or `<link>` in index) |
| `privacy.js` | Add "Photo of the Day" section |
| `i18n.js` | Add `photoday.*` keys |
| `sw.js` | Precache `photoday/manifest.json` + today's daily image; runtime-cache archive thumbs |
| `manifest.webmanifest` | Add shortcut |
| `terminal.js` | Add `photo`, `photo archive`, `photo submit`, `photo report` |
| `sitemap.xml` | Add `photoday/archive.html` |
| `SETUP.md` | Supabase bucket + secrets + cron setup |
| `SECURITY.md` | Moderation + abuse contact |
| `xmas.js` | Add `#photoday` / `.photoday-*` exclusion guards |
| `xmas.css` | Scope so no rule can match photoday selectors |
| `xmas-terminal.js` | Verify `photo` output parity |

---

## 14. Step-by-step execution plan

Each phase is independently testable. I will not start a phase until the previous one's acceptance criteria pass.

### Phase 0 — Supabase foundation

**Steps:**
1. Write `001_photoday_schema.sql`, `002_photoday_rls.sql`, `003_photoday_cleanup.sql`.
2. Write `docs/PHOTODAY.md` skeleton (ops runbook).
3. Confirm bucket `photo-of-day` exists and is private.
4. Apply migrations via Supabase dashboard or CLI.

**Acceptance:**
- All tables exist, RLS enabled, insert-own works, public read on `daily_photos` works, no public read on `photos` or `wikimedia_cache`.
- Bucket policies allow `submissions/{auth.uid()}/*` insert only.

---

### Phase 1 — Edge Functions

**Steps:**
1. `_shared/supabase.ts` (service-role client).
2. `_shared/bans.ts` (worker adapter — endpoints TBD from you, fallback to fail-open on ban check).
3. `_shared/judge.ts` (GPT-4o-mini vision, JSON-only, Gemini fallback stub).
4. `photoday-upload/index.ts` — verify eligibility (account age, provider, ban state, rate limit), run `omni-moderation-latest`, strip EXIF, store, insert `photos` row, record strike on flag.
5. `photoday-select-daily/index.ts` — 10-attempt judge loop, copy to `daily/`, insert `daily_photos`, log, fallback to Wikimedia.
6. `photoday-wikimedia/index.ts` — 7-candidate fetch, insert into `wikimedia_cache`, delete old batch.
7. `photoday-cleanup/index.ts` — run `003_photoday_cleanup.sql` deletes.

**Acceptance:**
- Upload with a safe image → row created, status `pending`.
- Upload with a flagged image → file deleted, strike recorded on worker, account warned.
- Upload with a 0-day-old account → rejected by eligibility check.
- 2nd upload within 24 h → rejected by rate limit.
- `select-daily` with an empty queue → returns a Wikimedia pick and inserts `daily_photos` row.
- `select-daily` with one safe pending → marks `displayed`, copies to `daily/`.

---

### Phase 2 — GitHub Actions cron

**Steps:**
1. `photoday-select.yml` — 00:00 UTC, calls Edge Function, commits `photoday/manifest.json`.
2. `photoday-cleanup.yml` — 00:05 UTC, calls cleanup.
3. Add `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` repo secrets.
4. Trigger both workflows manually once to validate.

**Acceptance:**
- Manual dispatch produces a new `daily_photos` row + updated `photoday/manifest.json` commit.
- Second dispatch on same day → no-op (guarded by `daily_photos` primary key on `date`).
- Cleanup removes a rejected photo and an old Wikimedia batch row.

---

### Phase 3 — Frontend data layer

**Steps:**
1. `photoday.js` — fetch manifest, cache, expose `window.SkyLabPhoto`.
2. Wire in `boot.js` (guarded: only runs if elements exist).
3. Add `photo` / `photo archive` terminal commands in `terminal.js`.
4. Add `photoday.*` i18n keys.

**Acceptance:**
- `SkyLabPhoto.load()` returns today's object; console shows no errors.
- `photo` in terminal prints the title + credit.
- Works offline (uses `sw.js` cached manifest).

---

### Phase 4 — Landing hero + scroll animation

**Steps:**
1. `photoday-hero.js` — mount markup, GSAP choreography per §9.2.
2. `photoday.css` — hero + attribution styles.
3. Insert section in `index.html` after hero.
4. Mobile + `prefers-reduced-motion` branches.
5. Report button (hidden for Wikimedia).

**Acceptance:**
- Fullscreen, pinned for 80% scroll, Ken Burns active.
- Attributions fade in after image settles.
- Mobile pin disabled, fade kept.
- Reduced-motion → simple fade only.
- No CLS on load.

---

### Phase 5 — Footer redesign

**Steps:**
1. `footer.css`.
2. Rewrite `<footer>` in `index.html`.
3. Add "Photo archive →" link.

**Acceptance:**
- 4-column desktop, accordion mobile.
- All links resolve (or are `#` placeholders with `aria-disabled`).
- Lighthouse accessibility ≥ 95.

---

### Phase 6 — Archive page

**Steps:**
1. `photoday/archive.html` — shell page with grid container.
2. `photoday-archive.js` — fetch manifest, render grid, lazy-load thumbs.
3. `sitemap.xml` update.

**Acceptance:**
- Archive lists last N days, broken days skipped gracefully.
- Thumbs load lazily; full image on click (lightbox or new tab).
- Works on mobile.

---

### Phase 7 — Upload flow + client moderation

**Steps:**
1. `photoday-upload.js` — drawer form, file picker, preview.
2. Lazy-load `nsfwjs` on drawer open only.
3. Client pre-screen → if flagged, block before upload.
4. POST to `photoday-upload` Edge Function with auth token.
5. Surface server verdict + rate-limit + eligibility errors with clear messages.

**Acceptance:**
- Safe image → success toast + status `pending`.
- Client-flagged image → blocked, no network call.
- Server-flagged image → toast + account warning.
- Under-1-day account → blocked with explanation.
- Rate-limited → blocked with time-until-next message.

---

### Phase 8 — Report + share

**Steps:**
1. `photoday-report.js` — modal, 5 reasons, POST to `photo_reports`.
2. Auto-hide threshold (2 reports) via a small Edge Function or client check + flag.
3. `photoday-share.js` — canvas card reusing `skyscore` styles.

**Acceptance:**
- Report inserts one row per user (unique constraint enforced).
- 2 reports hide the photo and log to `moderation_log`.
- Share card downloads as PNG with correct attribution.

---

### Phase 9 — Privacy, docs, PWA

**Steps:**
1. `privacy.js` — add "Photo of the Day" section.
2. `docs/PHOTODAY.md` — complete runbook.
3. `SECURITY.md` — moderation + abuse contact.
4. `sw.js` — precache manifest + today's image; runtime-cache archive thumbs.
5. `manifest.webmanifest` — shortcut.
6. `SETUP.md` — env vars + secrets list.

**Acceptance:**
- Privacy page renders new section, matches §12.1 verbatim.
- Lighthouse PWA installable.
- Offline load shows cached today's photo.

---

### Phase 10 — xmas isolation + QA

**Steps:**
1. Add exclusion guards to `xmas.js`.
2. Audit `xmas.css` for leaking selectors.
3. Screenshot diff (xmas on/off) of `#photoday`.
4. Terminal `photo` output diff (xmas on/off).
5. Full run-through of Phases 0–9 acceptance criteria.
6. Update `VERSIONS.md`.

**Acceptance:**
- Pixel-identical `#photoday` hero in both modes.
- Identical terminal `photo` output.
- All previous acceptance criteria still pass.

---

## 15. Open items before Phase 0

| # | Item | Owner |
|---|---|---|
| 1 | Confirm existing worker ban endpoints + auth header name | you |
| 2 | Confirm `omni-moderation-latest` is enabled on your OpenAI org | you |
| 3 | Confirm `gpt-4o-mini` access (or green-light Gemini Flash fallback) | you |
| 4 | Confirm Supabase project URL + service-role key availability for Actions secrets | you |
| 5 | Confirm `takedown@skylab.dev` address (or substitute) | you |
| 6 | Confirm archive retention horizon (I assumed indefinite; say if you want a cap) | you |

Once 1–3 are confirmed, Phase 0 starts. Items 4–6 can be resolved during Phase 1 without blocking.

---

## 16. Environment variables

**Supabase Edge Functions:**
| Var | Purpose |
|---|---|
| `SUPABASE_URL` | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service role |
| `OPENAI_API_KEY` | moderation + judge |
| `BAN_WORKER_URL` | existing worker base URL |
| `BAN_WORKER_TOKEN` | worker auth token |
| `WIKIMEDIA_USER_AGENT` | Commons requires a UA (`SkyLabBot/1.0 (contact@skylab.dev)`) |

**GitHub Actions secrets:**
| Secret | Purpose |
|---|---|
| `SUPABASE_URL` | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service role |

---

## 17. Closing note

That's the full document. Copy it into `docs/PHOTODAY-PLAN.md` (or wherever you like) and it's ready to work from.

**Confirm items 1–3 from §15** (worker endpoints, OpenAI moderation access, GPT-4o-mini vs Gemini) and I'll start writing Phase 0 — the three migration files — as the first concrete code output.