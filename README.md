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
- [Tech stack](#tech-stack)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Data sources and credits](#data-sources-and-credits)
- [Privacy and security](#privacy-and-security)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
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

## Tech stack

| Layer | What I used |
|---|---|
| Front end | HTML, CSS and JavaScript, no frameworks |
| Back end | Cloudflare Worker + D1 (SQLite) |
| Hosting | GitHub Pages (front end), Cloudflare (worker) |
| Notifications | Web Push (VAPID) |
| Sign-in | Email code verification + Google |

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

## Project structure

```text
SkyLab/
├── index.html # page structure
├── styles.css # all styling
├── app.js # all front-end logic
├── sw.js # service worker (push notifications)
├── worker.js # Cloudflare Worker (API, auth, proxies)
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
| 🌡️ | [Open-Meteo](https://open-meteo.com/) | Forecasts and current conditions |
| 🌧️ | [RainViewer](https://www.rainviewer.com/) | Radar tiles |
| ☁️ | [OpenWeatherMap](https://openweathermap.org/) | Cloud, wind and temperature tiles |
| 🌐 | [NOAA/NCEP GFS](https://www.nco.ncep.noaa.gov/pmb/products/gfs/) | Multi-level/multi-hour atmosphere tiles, wind, temperature, PMSL, skew-T profiles and back-trajectories (public domain) |
| 🌊 | [NOAA/NCEP GEFS](https://www.nco.ncep.noaa.gov/pmb/products/gens/) | 31-member ensemble tiles: chance of rain, temperature spread and 500 hPa spaghetti (public domain) |
| ⚠️ | [IPMA](https://www.ipma.pt/) | Portuguese weather warnings |
| 🌀 | [NHC](https://www.nhc.noaa.gov/) and [GDACS](https://www.gdacs.org/) | Tropical storms |
| 🌼 | [Atmospore / PollenAPI](https://pollenapi.com/) | Pollen data |

> **Atmosphere engine notes:** soundings use NOAA/NCEP GFS 0.25° profile tiles; thermodynamics follow Bolton (1980) for saturation vapour pressure, dew point, LCL and θe, with a pseudo-adiabatic parcel integrated numerically at 5 hPa for CAPE/CIN. Back-trajectories integrate the GFS u/v/ω analyses backward in time with RK4. Synoptic fronts are an automatic, indicative detection from the 850 hPa θe thermal front parameter, not an official analysis.

## Privacy and security

*All the information about your own privacy is in the website's [privacy page](https://loripori.github.io/SkyLab/#privacy).*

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

## Terms of Service page

The bilingual Terms page is a draft for legal review; it is not legal advice. Before publication, replace every bracketed placeholder in `terms.html` in both language blocks with the approved value:

- `[EFFECTIVE_DATE]` — date the Terms take effect.
- `[MINIMUM_AGE]` — approved minimum age.
- `[LIABILITY_CAP]` — approved liability cap and currency/measurement period, or revise the clause to match counsel's advice.
- `[GOVERNING_LAW]` — governing law.
- `[COURTS_OR_DISPUTE_FORUM]` — competent court or dispute forum.
- `[DISPUTE_PROCESS]` — any mandatory pre-litigation process, or state that none applies after review.

The known support address `skylab.support@gmail.com` is used for account, appeal, copyright, and Terms correspondence. Confirm it is appropriate for legal notices before publication. Review all third-party terms links and the translated EU-Portuguese text before release.

Files changed for this work: `terms.html`, `css/terms.css`, `js/terms.js`, `js/privacy.js`, `index.html`, and this README. The footer is embedded in `index.html` (there is no `skylab-footer.html` in this repository); its Terms link is `terms.html` from the root. If the same footer is placed in a `photoday/` page, use `../terms.html`.

Language persistence uses the existing `localStorage` key `lang`, shared with SkyLab's main language setting; its value is JSON-serialized, matching `lsGet`/`lsSet` in `js/core.js`. The Terms page and the Photo of the Day archive (`photoday/archive.html`) both include the same PT/EN switch and default to English when there is no saved preference; a saved `en` or `pt` choice is used on later visits. The PT `hreflang` alternate uses the `#terms-pt` fragment to address the Portuguese-language block. No language query parameter is used because the existing Privacy control has none. The Privacy switch now persists its selection through the same `lang` key and updates `<html lang>`; the visible segmented control markup is unchanged.

The Terms page uses external `css/terms.css` and `js/terms.js` only, with no inline scripts, event handlers, or styles. Its CSP permits only same-origin scripts, styles, fonts, workers, and connections, denies frames and objects, and does not allow `unsafe-inline` or `unsafe-eval`. The main site's existing CSP is separate and still contains its pre-existing allowances.
