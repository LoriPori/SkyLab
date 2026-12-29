# Security Policy

SkyLab handles user accounts, so security reports are taken seriously. Thank you for helping keep the project and its users safe.

## Reporting a vulnerability

**Please do not open a public issue or pull request for a security problem.**

Email **skylab.support@gmail.com** with the subject line `Security: <short summary>` and include:

- a description of the issue and its potential impact
- steps to reproduce, or a proof of concept
- the affected component (front end, worker, a specific endpoint)
- your name or handle if you would like to be credited

You can expect:

- an acknowledgement within **7 days**
- a status update once the report has been assessed
- a fix, or an explanation if the report is not considered a vulnerability
- credit in the release notes if you want it

SkyLab is a personal project maintained by one person, so response times may vary. Reports are handled on a best-effort basis.

## Supported versions

Only the latest version, deployed at <https://loripori.github.io/SkyLab/>, receives security fixes.

## Scope

In scope:

- the web app (`index.html`, `js/*.js`, `early.js`, `sw.js`) and the `photoday/` pages
- the Cloudflare Worker (`cloudflare/worker.js`) and its `/api/*` endpoints
- authentication, sessions, email verification and push subscriptions
- exposure of user data stored in the database
- the forecast pipeline (`ml/`) and its GitHub Actions workflows: exposure of the `SUPABASE_SERVICE_KEY` secret, or unauthorised writes to the Supabase `gfs` bucket prefixes `fc/`, `ipma/` and `ml/`

Out of scope:

- vulnerabilities in third-party services (Open-Meteo, NASA GIBS, RainViewer, OpenWeatherMap, IPMA, NHC, GDACS, PollenAPI, Google, Cloudflare, Supabase, GitHub, Iowa Environmental Mesonet / NOAA); please report those to the provider
- denial-of-service through sheer traffic volume
- automated scanner output with no demonstrated impact
- missing security headers on static GitHub Pages files that the project cannot control
- social engineering, physical attacks, or attacks needing a compromised device

## Testing guidelines

Please:

- test only against your own account and data
- avoid accessing, changing or deleting other users' data
- avoid degrading the service for other people
- give a reasonable amount of time to fix the issue before disclosing it

Automated scanning against the production worker may trigger rate limits and temporary blocks. This is expected behaviour, not a bug.

## Security measures in place

A summary of the main protections, so you know what has already been considered:

- **Passwords** are salted and hashed with PBKDF2-SHA256, and checked against known data breaches (k-anonymity, so the full password never leaves the worker).
- **Session tokens** are random 256-bit values; only a hash is stored in the database, and sessions expire after 14 days.
- **Email verification** uses single-use, time-limited codes with an attempt limit. Accounts are created only after the code is confirmed.
- **Google sign-in** tokens are validated server-side against the configured client ID.
- **Rate limiting** applies to authentication and other sensitive endpoints, and repeated abuse leads to progressive temporary blocks.
- **CORS and origin checks** restrict `/api/*` to the official site.
- **Security headers** are set on every response, and error messages are kept generic.
- **Input validation** and size limits apply to all request bodies.
- **Account deletion** removes the user, sessions, preferences and push subscriptions.
- **Forecast storage** is public-read only: the Supabase `gfs` bucket serves forecast payloads (`fc/`), the open IPMA observations archive (`ipma/`) and training candidates (`ml/`). Writes need the service key, which exists only as a GitHub Actions secret; no user data is stored there.
- **ML model integrity** (`ml/model_guard.py`): LightGBM ≤ 4.7.0 has an unpatched text-model parser vulnerability (CVE-2026-92786 / GHSA-fhjh-xqqj-cjf5, CVSS 8.5: crafted `left_child`/`right_child`/`split_feature` values can cause out-of-bounds writes during SHAP prediction or out-of-bounds reads during ordinary prediction). No patched LightGBM release exists as of 26 Dec 2026. SkyLab mitigates this by (a) loading only models produced by its own training code, (b) pinning the frozen C4 boosters with SHA-256 in `ml/artifacts_2a/recipe.json`, (c) validating every text model's hash, array lengths, node/leaf indices and tree topology before `lgb.Booster(model_file=...)` in `ml/phase2a_c4.py` and `ml/evaluate.py`, and (d) never calling SHAP / `pred_contrib=True`. LightGBM is a CI/research dependency only; it is not shipped to browsers or the worker. This advisory should be reviewed again when a patched LightGBM version is released.

## Photo of the Day — moderation and abuse

User-submitted photographs are screened before publication with a layered, defence-in-depth pipeline:

1. **Client-side check** — an on-device ML model runs when available; if the model cannot load, the upload fails open to server-side moderation rather than blocking legitimate submissions.
2. **Upload moderation** — the `photoday-upload` Edge Function screens the image with Google Gemini (`gemini-2.0-flash`); rejected uploads are deleted immediately.
3. **Selection judge** — `photoday-select-daily` re-screens candidates for safety, weather relevance and quality before publishing; rejected candidates are deleted and strike the uploader. If the judge is unavailable, that candidate is skipped (no strike) and a Wikimedia Commons image is used instead.
4. **Community reports and takedowns** — signed-in users can report a photo (`nsfw`, `not_weather`, `spam`, `copyright`, `other`). Two reports flag/hide a photo for review. Automated verdicts are logged for 90 days; photos are never used to train models.

**Strike ladder:** 1st rejection → 24 h upload block, 2nd → 7 days, 3rd → permanent ban (stored in `photoday_users`, separate from the worker's IP ban system).

**Abuse, copyright and takedown contact:** **skylab.support@gmail.com** (subject `Photoday: <reason>`). Verified takedowns are removed within 24 h; moderation and legal notices follow the [Terms of Service](https://loripori.github.io/SkyLab/terms.html). Full operator procedures: [`docs/PHOTODAY.md`](docs/PHOTODAY.md).

## Deployment secrets

- **`CRON_SECRET`** must be set both as a Supabase Edge Function secret (`supabase secrets set CRON_SECRET=...`) and as a GitHub Actions secret. The three scheduled/admin functions (`photoday-cleanup`, `photoday-select-daily`, `photoday-wikimedia`) refuse to run without it and require the `x-cron-secret` header, so they fail closed if the secret is missing.
- **`ALLOW_LOCAL_ORIGINS=1`** (Cloudflare Worker variable) enables `http://localhost:*` / `127.0.0.1:5500` CORS origins for local development. Leave it unset in production.

## Safe harbour

Good-faith research that follows this policy will not be pursued legally. If you are unsure whether something is allowed, ask first by email.
