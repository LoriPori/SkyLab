<div align="center">

<img src="icon-web.png" alt="SkyLab logo" width="110" height="110">

# SkyLab

### *The sky, explained to you.*

Not just *the* weather. The whole science behind it.

<br>

[![Live app](https://img.shields.io/badge/Open_the_live_app-loripori.github.io/SkyLab-2d8cff?style=for-the-badge)](https://loripori.github.io/SkyLab/)

<br>

![Vanilla JS](https://img.shields.io/badge/stack-vanilla%20JS-f7df1e?style=flat-square&logo=javascript&logoColor=black)
![Cloudflare Workers](https://img.shields.io/badge/backend-Cloudflare%20Workers-f38020?style=flat-square&logo=cloudflare&logoColor=white)
![D1](https://img.shields.io/badge/database-Cloudflare%20D1-f38020?style=flat-square&logo=sqlite&logoColor=white)
![PWA push](https://img.shields.io/badge/notifications-Web%20Push-5a0fc8?style=flat-square&logo=pwa&logoColor=white)
![Languages](https://img.shields.io/badge/languages-PT%20%7C%20EN-2ea44f?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)

![Last commit](https://img.shields.io/github/last-commit/loripori/SkyLab?style=flat-square&color=2d8cff)
![Repo size](https://img.shields.io/github/repo-size/loripori/SkyLab?style=flat-square&color=2d8cff)
![Stars](https://img.shields.io/github/stars/loripori/SkyLab?style=flat-square&color=f5c518)

<br>

<img src="screenshots/landing-page-desktop.png" alt="SkyLab on desktop" width="760">

</div>

---

## Table of contents

- [About](#about)
- [Why I built it](#why-i-built-it)
- [Features](#features)
- [Screenshots](#screenshots)
- [SkyLab Terminal](#skylab-terminal)
- [SkyLab API](#skylab-api)
- [Tech stack](#tech-stack)
- [How it works](#how-it-works)
- [SkyCAST v1](#skycast-v1)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Data sources and credits](#data-sources-and-credits)
- [Privacy and security](#privacy-and-security)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
- [Terms of Service](#terms-of-service)
- [About me](#about-me)
- [Contact](#contact-me)

---

## About

SkyLab is a weather project that informs you about the current weather and the **science behind it**. And it's incredibly fun!

Whether you're a regular citizen, a very dedicated student, or just a weather enthusiast, SkyLab fits you. It fetches high-quality data from open platforms like OpenWeatherMap and RainViewer, and puts it all in one place.

> [!NOTE]
> This app was built entirely with **free tools** and with the help of **Claude**, as I'm not an experienced coder. The framework, the backend, and the databases, though, were all designed and coordinated by me, the proud developer of what I believe is a good weather app. 

Feel free to explore it. SkyLab has a whole world of features worth discovering, so don't forget to read the rest!

## Why I built it

A couple of months ago, I opened my phone's built-in weather app. I checked the current weather, the next few hours, and decided what to wear for the day. Simple enough.

But the data was shallow. Little to no complex information, like **pressure variation**, was included. Then it hit me: I recognised an annoying pattern in *every single* weather app. They were all **too shallow**. 

SkyLab is the solution I found. By combining many kinds of data and patterns, it suits everyone: an all-in-one tool built for your daily needs. With SkyLab, you don't just see the weather; you actually **get informed** about it.

> **One app, many tools.** Check out the features!

## Features

<table>
<tr>
<td width="50%" valign="top">

### 🗺️ Maps and radars
- Global rain radar, provided by [RainViewer](https://www.rainviewer.com/)
- Cloud, wind, temperature with real-time isobars
- Satellite view by [NASA](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api)


</td>
<td width="50%" valign="top">

### 🔬 Forecast and science
- Hourly, weekly, and monthly forecasts
- Detailed pollen data
- A pattern-based tool that tells you why the weather is like it is
- Daily science facts and a *Myth or Fact* game

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 👤 Your account *(optional sign-in)*
- Favourite cities synced between devices
- Weather push notifications for your main city
- Storm-cell ETA push notifications (server-side cron scan using the same Rust tracker as the radar nowcast)
- Built-in terminal to analyse raw weather data. Check out the [Terminal](#skylab-terminal)
- Account deletion at any time

</td>
<td width="50%" valign="top">

### 🎁 Extras
- Full Portuguese / English coverage on every page and panel (main app, privacy, terms, Photo of the Day archive, modals, terminal chrome and help), with units that follow the language
- Clothing advisor orb (be careful with him!)

</td>
</tr>
</table>

### And much more!

## Screenshots

| Desktop | Mobile |
|:---:|:---:|
| <img src="screenshots/desktop-city.png" alt="Desktop city view"> | <img src="screenshots/mobile-city.png" alt="Mobile city view" width="260"> |
| **Radar** | **Terminal** |
| <img src="screenshots/radar.png" alt="Radar"> | <img src="screenshots/terminal.png" alt="Terminal"> |

## SkyLab Terminal

A command line built into the app, for people who want **raw atmospheric data**. Yeah, I recognize a weather nerd when I see one.

```text
fetch -loc "Lisbon"          # current conditions
calc dew_point               # atmospheric physics helpers
compare -loc1 Lisbon -loc2 Oymyakon
plot --var temperature       # ASCII sparkline
export --format csv          # also: cpp_struct
```

<details>
<summary><b>Full command list (click to expand)</b></summary>
    
#### Data'nd state

&bull; fetch - Pull Open-Meteo data from where you're at or from any other location; just add the name as an argument!<br>
&bull; clear - *POOF*, everything is gone!<br>
&bull; history - List the command history<br>
&bull; status - Show the active context, like the temperature or wind speed of a specific location

#### Brita Filter (Community show reference!)

&bull; view - A huge dump of information about the current weather for a specific location collapsed into a JSON block<br>
&bull; filter - Instead of view, receive a table of the forecast for specific arguments<br>
&bull; vars - Check out every single variable, with its own units<br>
&bull; now - Get a glimpse of what is going on now, at the location you chose<br>
&bull; daily - 7-day forecast for UV, temperature, wind speed, rain probability/amount, and the solar budget<br>
&bull; upper - Information and data about upper air layers<br>
&bull; sun - Sun-related data, like day length, sunrise/sunset and next solar event<br>
&bull; monthly - If you want to outline all your outfits for the month, just use this command

#### Some simple Math

&bull; calc - A command to calculate parameters, just type calc and see the metrics available<br>
&bull; simulate - Run physics simulations, like a thermal inversion, the Gaussian plume dispersion and a parcel sounding

#### Compare it!

&bull; compare - Fetch two places and compare their metrics<br>
&bull; delta - Compare the current values with past or future data

#### Visualization

&bull; plot - A very primitive graph of a certain metric over a certain amount of time<br>
&bull; stats - Min / max / mean / median / σ / trend for a variable over a window<br>
&bull; skewt - ASCII skew-T plus CAPE/CIN/LCL/LFC/EL diagnostics from the GFS profile column<br>
&bull; sounding - Vertical GFS profile table (use --raw for more decimals)<br>
&bull; traj - Back-trajectories (RK4, u/v/ω) with hourly lat/lon/pressure/T/RH table<br>
&bull; synoptic - Significant PMSL highs/lows and indicative 850 hPa fronts<br>
&bull; gfs - GFS tile manifest and SLA2 contract check

#### Atmosphere engine extras

&bull; calc cape / calc cin / calc lcl - Use `-loc &lt;city&gt;` (or `--gfs`) for the real GFS column and `--parcel sb|mu|ml`; `calc cape --test` runs known-answer checks<br>
&bull; photo - Show today's Photo of the Day, or open archive/submit/report

#### Exporting the data

&bull; export - A lonely command that accepts various arguments, like csv or even C++, if you are an Arduino maniac. Oh, forgot the JSON

#### System
&bull; help - List commands, or show the manual of one<br>
&bull; copy - Copy the output of the previous command to the clipboard<br>
&bull; theme - Switch look: modern (light), retro (green phosphor CRT), amber (amber CRT)<br>
&bull; mock - Use offline synthetic data instead of the live API<br>
&bull; echo - Print text<br>
&bull; date - Current UTC time and local time at the context location

### And some key combinations that trigger certain commands, all listed in the 'help' section in the terminal


</details>

## SkyLab API

A free, read-only JSON API for the same atmospheric calculations, SkyCAST station forecasts and GFS/GEFS model data that power the app. Every request is a `GET` authenticated with an API key from your SkyLab account (up to 3 keys, 60 requests per minute per key and per IP).

- **Calculations** — dew point, wet bulb, LCL, air density and four more thermodynamic helpers.
- **SkyCAST forecasts** — hourly 2 m temperature at 19 Portuguese stations, 24 h and 48 h ahead.
- **GFS profiles & GEFS ensemble** — vertical GFS soundings at any point, 31-member daily rain/temperature bands and 500 hPa spaghetti heights.
- **Verification** — rolling 30-day error of SkyCAST against raw GFS.

Full documentation, key management and an interactive endpoint explorer live at **[loripori.github.io/SkyLab/api.html](https://loripori.github.io/SkyLab/api.html)** ([`api.html`](api.html)). The docs are multilingual: EN is the source, PT is hand-translated in `js/api-i18n.js`, and the other ten languages (RU, ES, FR, DE, IT, NL, PL, TR, JA, ZH) ship as static dictionaries in `i18n/api/<lang>.json` (one JSON map per language, loaded on demand, translated as whole inline templates with `{{n}}` placeholders so links, bold and inline code survive). Strings added later that are not in a dictionary fall back to `POST /api/translate` on the main worker (Workers AI `@cf/openai/gpt-oss-20b`, batched JSON in/out, 30-day per-string edge cache), with English as the final fallback. The API runs on its own Cloudflare Worker (`cloudflare/api/`) and shares the main worker's D1 database for keys and the lockdown switch.

## Tech stack

| Layer | What I used |
|---|---|
| Front end | HTML, CSS and JavaScript, no frameworks |
| Back end | Cloudflare Worker + D1 (SQLite) |
| Hosting | GitHub Pages (front end), Cloudflare (worker) |
| Notifications | Web Push (VAPID) |
| Sign-in | Email code verification + Google |
| Forecast model | SkyCAST v1 (30-day same-hour bias correction, no learned parameters) · daily GitHub Actions → Supabase Storage |
| ML research | Python + LightGBM (`ml/`) · Phase 2a C4 frozen for Phase 2b |

## How it works

```mermaid
flowchart LR
   U[" You<br/>(browser / phone)"] -->|static files| GH["GitHub Pages"]
   U -->|API calls| W[" Cloudflare Worker"]
   W <--> D[(" D1<br/>accounts, prefs, push")]
    W --> OM["Open-Meteo"]
    W --> NASA["NASA GIBS"]
    W --> RV["RainViewer"]
    W --> OWM["OpenWeatherMap"]
    W --> IPMA["IPMA"]
    W --> NHC["NHC / GDACS"]
    W --> POL["PollenAPI"]
```

The worker sits between the app and every data provider. That keeps API keys private, caches responses, and protects the free quotas.

> **SkyCAST v1** (the point forecast shown on the landing page) is separate from the worker: a daily GitHub Action runs `ml/predict.py` and `ml/verify.py` and publishes to Supabase Storage. See [SkyCAST v1](#skycast-v1).

## SkyCAST v1

![SkyCAST v1.0.0](https://img.shields.io/badge/SkyCAST-v1.0.0-2d8cff?style=flat-square)
![status](https://img.shields.io/badge/status-live-2ea44f?style=flat-square)
![Phase 2a](https://img.shields.io/badge/Phase%202a-C4%20frozen-f5c518?style=flat-square)

SkyCAST v1 is the point forecast behind the landing page's **Forecast** section: hourly 2 m air temperature at 19 Portuguese stations, 24 h and 48 h ahead. It is a *location estimator*, not a neural net — for a station *s*, lead *ℓ* and UTC hour *h* it adds to the raw GFS forecast the mean error GFS made at that station and hour over the 30 verified days before the issue:

```text
ŷ(s, ℓ, h) = f_GFS(s, ℓ, h) + b̂(s, h)
b̂(s, h)    = mean( y − f_GFS )   over the 30 verified days before issue, same station and UTC hour
fallback   = raw GFS             when that cell has fewer than 10 samples
```

| | |
|---|---|
| **Model** | SkyCAST v1.0.0 — 30-day same-hour bias correction of GFS 2 m temperature |
| **Task** | 24 h and 48 h hourly 2 m temperature at 19 Portuguese stations |
| **Status** | live since 25 December 2026 16:39 UTC; served daily at 23:30 UTC |
| **Learned parameters** | none — deterministic arithmetic, recalibrated by the 30-day window every day |
| **Inputs** | GFS 2 m temperature (Open-Meteo previous-runs archive) + GHCNh hourly observations |

**Single-shot test** — H2 2026 (1 Jul → 21 Dec, 53,481 rows per lead), scored once before release:

| | Lead 1 (24 h) | Lead 2 (48 h) |
|---|---|---|
| Raw GFS MAE | 1.655 °C | 1.728 °C |
| **SkyCAST v1 MAE** | **1.308 °C** | **1.393 °C** |
| Skill vs raw GFS | 21.0 % | 19.4 % |

> [!NOTE]
> A LightGBM challenger (Phase 2) beat this rule at the 7 stations it had seen (~14 %) but lost at the 12 unseen stations (9–14 %), so the pre-registered gate rejected it and the simpler rule ships. Known weak spots: Porto Serra do Pilar is the one station where v1 is worse than raw GFS (+2.9 % / +1.8 %), and November at the seen stations is the one month × group cell that loses (1.375 vs 1.246 °C at 24 h).

**How it runs.** A daily GitHub Action (`.github/workflows/forecast.yml`) is separate from the Cloudflare Worker:

```mermaid
flowchart LR
   OM["Open-Meteo previous runs"] --> P["ml/predict.py"]
   GH["GHCNh observations"] --> P
   GH --> V["ml/verify.py"]
   P -->|"fc/history/YYYY-MM-DD.json, fc/latest.json"| SB[("Supabase Storage<br/>bucket gfs")]
   V -->|"fc/scores.json"| SB
   SB --> L["Landing · Forecast section"]
   SB -.->|"/fc/latest, /fc/scores"| W["Cloudflare Worker"]
```

`predict.py` writes each issue day once (`fc/history/<date>.json`, never rewritten) and mirrors it to `fc/latest.json`; `verify.py` scores stored forecasts once observations are at least 3 days old and rebuilds `fc/scores.json`. The landing section (`js/forecast.js`) reads the worker endpoints and falls back to the public bucket.

**What comes next — C4 live confirmation and 2c-A intervals.** Phase 2a (25 Dec 2026) produced **C4**: LightGBM on top of the v1 rule, 41 features (ECMWF IFS + ICON + GFS fields, station-anchored bias, normals, terrain, region), 12 train-role stations (7 live + 5 islands), frozen in `ml/artifacts_2a/recipe.json` (`recipe_sha256 2122af6c…`). On 26 Dec 2026 the pre-registered **Phase 2b historical gate** on H2 2025 was scored once: **C4 passed H1–H4** with **+24.72 % / +24.13 %** pooled skill vs v1 (lead 1 / lead 2; seen +29.17 %, islands +14.39 %, every station better than C0), while C1 and C2 failed. C4 is **not** promoted yet — a daily shadow workflow (`.github/workflows/phase2b-shadow.yml`, `ml/shadow_2b/`) now runs the 90-day live confirmation (2026-12-26 → 2027-03-25, scored 2027-03-28), so baseline 2 stays shipped. **Phase 2c-A** (26 Dec 2026) adds optional rolling 30-day conformal intervals for the daily mean to `fc/latest.json` and `fc/scores.json` (`ml/phase2c_intervals.py`, α = 0.2 / 0.1, pooled over the 19 stations, no interval when `n < 300`); additive, `v` stays 1, no worker change. Its §2c.4 calibration history was seeded on 27 Dec by deterministic replay (`ml/seed_2c_history.py`, exact parity), so the first live interval issue is 2026-12-28 and the 90-day interval gates A1–A3 are read at cutoff 2027-03-30 (alongside 2b's 2027-03-28 readout). The offline **2c-0 ceiling** (26 Dec 2026) found no usable conditional width signal (G5 flag lift 1.15× / 1.16× vs ≥ 1.5×), so **2c-B stops** and only 2c-A ships. Other workflows beside the daily job never touch `fc/`: an hourly archive of IPMA's open observations (`.github/workflows/ipma-archive.yml`, `ipma/`) and a weekly candidate refit with C4's frozen hyperparameters (`.github/workflows/train-weekly.yml`, `ml/`; candidates only, never promoted).

| Read more | |
|---|---|
| [Model card](docs/model/skycast-v1.md) | estimator, data lineage, evaluation, failure modes, change control |
| [Phase 2 report](docs/model/forecast-phase2-report.md) | baselines, LightGBM, the single-shot test that selected v1 |
| [Phase 2a report](docs/model/forecast-phase2a-report.md) | C4 recipe, experiments, hashes, post-2a addendum |
| [Phase 2b report](docs/model/forecast-phase2b-report.md) | H2 2025 historical gate: C4 passes H1–H4; daily live shadow |
| [Phase 2c report](docs/model/forecast-phase2c-report.md) | 2c-A intervals, 2c-0 ceiling null (2c-B stopped), deviations |
| [Phase 2b + 2c protocol](docs/model/forecast-phase2b-protocol.md) | pre-registered gates for promotion |
| [Phase 3](docs/model/forecast-phase3.md) · [Phase 4](docs/model/forecast-phase4.md) | daily job · landing section |
| [`ml/README.md`](ml/README.md) | pipeline commands, artifacts, weekly automation |

## Project structure

```text
SkyLab/
├── index.html # page structure
├── styles.css / landing.css / terminal-deck.css / xmas.css # styling
├── js/ # classic-script front-end modules (load order in js/load-order.txt)
├── sw.js # service worker (push notifications, offline shell)
├── cloudflare/worker.js # Cloudflare Worker (API, auth, proxies)
├── ml/ # forecast pipeline (Phase 1–3, SkyCAST v1, Phase 2a C4, 2b shadow, 2c-A intervals)
├── docs/model/ # model card, protocols, phase reports
├── photoday/ # Photo of the Day pages
├── terms.html # Terms of Service (EN / PT)
├── api.html # public API documentation (7-page docs site)
├── cloudflare/api/worker.js # public API worker (calculations, SkyCAST, scores)
├── js/api-docs.js # API docs routing, key manager, endpoint explorer
├── icon-web.png
└── screenshots/
```

## Run it locally

1. Clone the repository:
   ```bash
   git clone https://github.com/loripori/SkyLab.git
   cd SkyLab
   ```
2. Serve the folder with any static server:
   ```bash
   python -m http.server 8000
   ```
3. Open `http://localhost:8000`.

> [!IMPORTANT]
> The worker needs its own setup (Cloudflare account, D1 database, secrets).
> [SETUP.md](SETUP.md)

## Data sources and credits

SkyLab stands on the shoulders of these open services. Thank you!

| | Source | Used for |
|:-:|---|---|
| 🛰️ | [NASA GIBS / IMERG](https://earthdata.nasa.gov/gibs) | Precipitation and satellite imagery |
| 🌡️ | [Open-Meteo](https://open-meteo.com/) | Forecasts, current conditions, and the previous-runs archive used by SkyCAST |
| 🌧️ | [RainViewer](https://www.rainviewer.com/) | Radar tiles |
| ☁️ | [OpenWeatherMap](https://openweathermap.org/) | Cloud, wind and temperature tiles |
| 🌐 | [NOAA/NCEP GFS](https://www.nco.ncep.noaa.gov/pmb/products/gfs/) | Multi-level/multi-hour atmosphere tiles, wind, temperature, PMSL, skew-T profiles and back-trajectories (public domain) |
| 🌊 | [NOAA/NCEP GEFS](https://www.nco.ncep.noaa.gov/pmb/products/gens/) | 31-member ensemble tiles: chance of rain, temperature spread and 500 hPa spaghetti (public domain) |
| 📈 | [NOAA NCEI GHCNh](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-hourly) | Hourly station observations that train and verify SkyCAST (public domain) |
| 🌾 | [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) | ASOS hourly METARs for Lisboa Portela in the Phase 2a registry (NOAA/NWS, public domain) |
| 🛰️ | [Copernicus ERA5-Land / ERA5](https://climate.copernicus.eu/) (via Open-Meteo) | Climate normals for the Phase 2a features (attribution required) |
| ⚠️ | [IPMA](https://www.ipma.pt/) | Portuguese weather warnings; open observations archived hourly since Dec 2026 (Fonte: IPMA) |
| 🌀 | [NHC](https://www.nhc.noaa.gov/) and [GDACS](https://www.gdacs.org/) | Tropical storms |
| 🌼 | [Atmospore / PollenAPI](https://pollenapi.com/) | Pollen data |

> **Atmosphere engine notes:** soundings use NOAA/NCEP GFS 0.25° profile tiles; thermodynamics follow Bolton (1980) for saturation vapour pressure, dew point, LCL and θe, with a pseudo-adiabatic parcel integrated numerically at 5 hPa for CAPE/CIN. Back-trajectories integrate the GFS u/v/ω analyses backward in time with RK4. Synoptic fronts are an automatic, indicative detection from the 850 hPa θe thermal front parameter, not an official analysis.
>
> **SkyCAST notes:** v1 is trained and verified on NOAA GHCNh hourly observations (public domain) and Open-Meteo previous-runs forecasts (CC BY 4.0, non-commercial free tier). ERA5-Land/ERA5 normals and IEM ASOS data are used only in the Phase 2a research pipeline, not by v1. The site is non-commercial; the Open-Meteo licence must be revisited if that changes.

## Privacy and security

*All the information about your own privacy is in the website's [privacy page](https://loripori.github.io/SkyLab/#privacy).*

*SkyCAST payloads (`fc/latest.json`, `fc/scores.json`, `fc/history/`) are public, read-only forecasts; the `ipma/` and `ml/` prefixes in the same Supabase bucket hold the open IPMA observations archive and the training candidates. No account or personal data is stored there.*

> [!WARNING]
> Found a vulnerability? Please email the address in [Contact](#contact-me) instead of opening a public issue. Thanks!
> For more details, check out [SECURITY.md](SECURITY.md)

## Roadmap

- [x] Radars, forecast, accounts, push notifications
- [x] Terminal with real commands
- [x] A Christmas-themed mode?
- [x] Marine information?

## Contributing

SkyLab is a personal project, and I'm **not accepting code contributions** (pull requests). Any PR will be closed without review.

- Found a bug? Open an **issue** and tell me what happened.
- Have an idea? Open an **issue** too, I'm happy to read it.
- Want to experiment? You can fork it, within the terms of the [license](#license).

## License

Released under the **MIT License**. See the [`LICENSE`](LICENSE) file for details.

> [!NOTE]
> The license covers SkyLab's own code. The data comes from the third-party services listed in [credits](#data-sources-and-credits), and each has its own terms.

## Terms of Service

Using SkyLab means accepting the [Terms of Service](https://loripori.github.io/SkyLab/terms.html) — effective **14 December 2026**, available in English and Portuguese, and covering the site, app, terminal, accounts and Photo of the Day submissions. The short version:

| Topic | In short |
|---|---|
| Weather information | Provided "as is" for general information only; forecasts can be wrong, delayed or incomplete. Don't rely on SkyLab as the only source for emergency, safety, travel or medical decisions — check official warnings. |
| Eligibility and accounts | Intended for people aged 13 or older. Keep your credentials safe; report suspected unauthorised access to `skylab.support@gmail.com`. |
| Acceptable use | No unlawful or harmful content, harassment, scraping at scale, bypassing authentication or rate limits, or gaming the one-submission-per-day limit; no knowingly false or abusive reports. |
| Your content | You keep ownership of what you submit. You grant SkyLab a non-exclusive, worldwide, royalty-free licence to host, moderate and display it while it is on the Service; you confirm you hold the rights and consents needed. |
| Photo of the Day | One submission per user per day; selection is discretionary (automated checks, AI-assisted moderation, user reports, clean-up jobs, human review) and not guaranteed. Fallback images come from Wikimedia Commons with attribution. |
| Moderation and enforcement | SkyLab may hide, remove or restrict content and accounts; appeals go to `skylab.support@gmail.com` (discretionary review). |
| Copyright | Notices and counter-notices go to `skylab.support@gmail.com`; repeat infringement can lead to termination. |
| Third parties | SkyLab depends on OpenWeather, Supabase, Cloudflare, Google Gemini, GitHub and Wikimedia Commons; their own terms apply to those parts. |
| Liability | To the extent the law allows, no warranties and no liability for indirect or consequential loss; non-excludable consumer rights are unaffected. |
| Law and changes | Portuguese law governs, with mandatory consumer rules preserved. The Terms may change; the current version and effective date live on the Terms page. |
| Privacy | Personal data is handled under GDPR and Portuguese law (Law 58/2019); the [Privacy Policy](https://loripori.github.io/SkyLab/#privacy) has the details. |
| Contact | `skylab.support@gmail.com` — questions, appeals, copyright notices, counter-notices. |

> [!NOTE]
> This table is a plain-language summary, not the contract. The operative text is the [Terms of Service page](https://loripori.github.io/SkyLab/terms.html) ([`terms.html`](terms.html)), effective 14 December 2026.

## About me

I am an indie developer based in Portugal, where I work on several projects from robotics to websites. If you want to know what else I do, check out my other repositories. And if you liked this project, leaving a star is the best you can do.

## Contact me

| |
| ------- |
| [skylab.support@gmail.com](mailto:skylab.support@gmail.com) |
| [@loripori](https://github.com/loripori) |

---

<div align="center">

<sub>Made with love and curiosity in Lisbon (and some coffee aswell!) 🇵🇹<br>If SkyLab helped you understand the sky a bit better, a ⭐ on the repo is the best thank-you. Hope you enjoy the app, don't forget to share it with friends!</sub>

</div>
