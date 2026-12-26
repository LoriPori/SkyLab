# SkyLab Forecast — Phase 0 data audit

24 December 2026 (rev. 2) · Phase 0 only (stations, coverage, gaps, sources, access). No dataset, no model, no app changes.
Every figure below was measured live against the real endpoints on 24 Dec 2026 between 19:50 and 20:30 UTC.
**Rev. 2 changes:** coverage is now counted from raw hourly data for all 24 mainland stations with data (not read from the GHCNh inventory); the training set drops from 8 to 7 stations (Coimbra/Cernache fails the raw count); the 12 test-only stations are quarantined; observation lag corrected to ~3 days; live-prediction request corrected; mainland counts corrected to 24 with / 24 without data.

---

## 0. Verdict

**Gate as written:** *"enough well-distributed stations with at least two years of data."*

**Result: conditionally passed — 7 mainland stations (5 solid, 2 partial), and they are coastal-weighted.**

- **7 mainland stations** have ≥ 50 % of the year's hours with 2 m temperature in **both 2024 and 2025** (counted from the raw hourly files, not from the inventory):
  - **≥ 95 % both years (5):** Beja 99 / 99 %, Porto/Pedras Rubras 99 / 99 %, Faro 99 / 99 %, Montijo 96 / 95 %, Monte Real 95 / 95 %.
  - **Partial (2):** Cascais 60 / 61 % — **daytime only** (0 h at 00–05 UTC in 2025, 413 h at 06 UTC, 10 h at 23 UTC); Ovar 58 / 68 % — full days but roughly a third of hours missing.
- **Coimbra/Cernache fails.** The inventory says 100 % in 2024 and 2025, but the raw files contain **1 hour in 2024 and 1 hour in 2025** (each year's temperature span is that single hour). It has 4,304 h in 2026 and joins the test-only group.
- **2026 has 19 mainland stations with ≥ 4,000 h**: the 7 above plus **12 test-only stations** (4,252–5,536 h each, Jan–Dec 2026). **All 12 have tuning-period data (H1 2026: 1,706–3,488 h) and most have stray 2024/2025 hours** (Porto/Serra do Pilar has 2,216 h in 2025). They must be **excluded entirely from training and tuning** and used only in the Jul–Dec 2026 test.
- **The GHCNh observation lag is ≈ 3 days**, not 1–2. Newest reading at 24 Dec 20:12 UTC is 21 Dec 19:30 UTC. "Recent error" features must be built with that same staleness in training and in production.
- The forecast side is solid: Open-Meteo Previous Runs gives GFS 2 m temperature back to **March 2021** and other variables from **January 2024**; `forecast_days=3` returns future hours for both lead offsets (verified).

Geography is still the weak part: of the 7, only Beja is inland; Porto, Faro, Cascais, Montijo, Monte Real and Ovar are coastal or estuary sites; no mountain and no north-east interior station has two years.

---

## 1. Method

| What | How |
|---|---|
| GHCNh station list | `ghcnh-station-list.csv` (2.2 MB, 38 870 stations); filtered `ISO_CODE = PT` |
| GHCNh raw coverage | downloaded the by-year `.psv` for **every mainland station with data (24) × 2024, 2025, 2026** (60 files, 194 MB) and counted **distinct hours with a valid temperature** per station-year; 2026 split into H1 (Jan–Jun) and H2 (Jul–Dec) |
| GHCNh inventory | downloaded the 2024–2026 inventory archives and compared them with the raw counts (they disagree — see §2.1) |
| GHCNh format/source | parsed real PSV headers/rows (columns, units, quality codes, source codes, report types, rows per hour) |
| IPMA live feed | fetched and parsed `stations.json`, `observations.json`, `obs-surface.geojson` |
| Open-Meteo | real calls: 2021-03-23 (history start), 2-year day1+day2 range, `forecast_days=3` future-hour check, elevation override, batch coordinates |
| Terms | IPMA API terms/disclaimer, Open-Meteo terms, GHCNh documentation v1.1.0 and source list |

---

## 2. Sources

### 2.1 NOAA GHCNh — the archive (training truth + scoring truth)

Replaces the old ISD/Global Hourly product (ISD end-of-life 29 Aug 2025). Hourly/synoptic land observations from many national services, harmonised into one period-of-record file per station.

**Base URL (no key, no auth):** `https://www.ncei.noaa.gov/oa/global-historical-climatology-network/`

| What | URL | Size / notes |
|---|---|---|
| Station list | `…/hourly/doc/ghcnh-station-list.csv` | 2.2 MB · `GHCN_ID, LATITUDE, LONGITUDE, ELEVATION, STATE, NAME, GSN, HCN/CRN, WMO_ID, ICAO, ISO_CODE` |
| Per-year Parquet | `…/hourly/access/by-year/<YYYY>/parquet/GHCNh_<ID>_<YYYY>.parquet` | 0.1–0.7 MB per station-year — DuckDB reads directly |
| Per-year PSV | `…/hourly/access/by-year/<YYYY>/psv/GHCNh_<ID>_<YYYY>.psv` | pipe-separated, one row per observation |
| Period of record PSV | `…/hourly/access/by-station/GHCNh_<ID>_por.psv` | all years for one station (1 MB–600 MB) |
| Yearly archive tar | `…/hourly/archive/ghcn-hourly_v1.a.b_d<YYYY>_c<YYYYMMDD>.tar.gz` | every station for a year |
| Inventory | `…/hourly/inventory/ghcn-hourly_v1.1.0_d<YYYY>-inv.tar.gz` | 7–9 MB tar of per-station JSON |
| Docs | `…/hourly/doc/ghcnh_DOCUMENTATION.pdf`, `ghcnh-source-list.pdf`, `ghcnh-columns.pdf` | v1.1.0, updated 10 Mar 2026 |

**Format (PSV):** `STATION | Station_name | DATE | Year | Month | Day | Hour | Minute | LATITUDE | LONGITUDE | ELEVATION | <element> | <element>_Measurement_Code | <element>_Quality_Code | <element>_Report_Type | <element>_Source_Code | <element>_Source_Station_ID | …`
Elements: `temperature` (°C, 0.1), `dew_point_temperature`, `relative_humidity`, `wet_bulb_temperature`, `wind_speed` (m/s), `wind_direction`, `wind_gust`, `station_level_pressure`, `sea_level_pressure` (hPa), `precipitation`, `sky_cover_*`, present weather, visibility.

**Freshness (measured 24 Dec 2026, 20:12 UTC):**
- by-year 2026 Parquet rewritten **2026-12-24 02:00 UTC** (daily refresh).
- newest observation in the 2026 files: **2026-12-21 19:00–19:30 UTC** (Beja 19:00, Faro/Cascais 19:30; inventory `endDate` 2026-12-21 19:59:59).
- → **observation lag ≈ 3 days** (2¼–3¼ days depending on the hour of the daily refresh; measured 3 d 0 h at 20:12 UTC). Plan for "T0 − 3 days" as the freshest observation available at forecast issue time, and read the actual newest timestamp at fetch time rather than assuming a fixed offset.

**Inventory `coverage` is not a share of the year — do not use it to pick stations.** It is the share of hours *inside that element's own start–end window*. Three measured counter-examples:
- **Coimbra/Cernache 2024:** 1 temperature hour in the year → element window = that one hour → `coverage = 100 %`.
- **OTA 2024 and 2026:** 1 hour each → `100 %` both years.
- **Cascais 2024:** `100 %`, but the element window is 01 Jan 08:00 → 31 Dec 18:59 (daytime only) and the file has 5,287 h = **60.2 % of the year**.
Only raw hour counts are trustworthy for the gate.

**Where the Portuguese data comes from** (GHCNh source codes):

| Code | Source | What it means for Portugal |
|---|---|---|
| 223 | USAF/14th Weather Squadron database, ICAO-indexed | airport stations (`POI…`, `POMU…`), report types FM15/FM16 (METAR/SPECI) |
| 220 | USAF/14th Weather Squadron database, WMO-indexed | legacy synoptic stations (`POM…`), FM12 SYNOP — almost nothing in 2024–2025 |
| 412 | NOAA/NCEI-decoded SYNOP/FM12 or BURF, "Global, **2026 ongoing**" | the reason the old stations reappear in 2026 |
| 999 | rows without source attribution | minor |

**Licence:** U.S. Government open data, free to use; NCEI asks for citation:
Menne, M.J., Noone, S., Casey, N.W., Dunn, R.H., McNeill, S., Kantor, D., Thorne, P.W., Orcutt, K., Cunningham, S., Risavi, N. (2023). *Global Historical Climatology Network-Hourly (GHCNh)*. NOAA NCEI. doi:10.25921/jp3d-3v19.

### 2.2 IPMA open data — the live network ("active stations")

| Endpoint | Content | Measured |
|---|---|---|
| `https://api.ipma.pt/open-data/observation/meteorology/stations/stations.json` | GeoJSON station metadata: `idEstacao`, `localEstacao`, coordinates | **227 stations** (177 mainland, 50 islands); **no elevation, no WMO/ICAO** |
| `…/stations/observations.json` | hourly observations, **last 24 h**, keyed by `YYYY-mm-ddThh:mi` → `idEstacao` → values | 24 timestamps (2026-12-23T20:00 → 2026-12-24T19:00 UTC), 227 stations, 1.05 MB |
| `…/stations/obs-surface.geojson` | same observations as features, **last 3 h** | 557 features = 197 stations × up to 3 hours, 428 KB |

Fields: `temperatura` (°C, hourly mean at 1.5 m), `humidade` (%, hourly mean), `intensidadeVento` (m/s) / `intensidadeVentoKM` (km/h) at 10 m, `idDireccVento` (16-point class), `precAcumulada`, `pressao` (hPa, reduced to MSL), `radiacao` (kJ/m²). **`-99.0` = no data.** Hourly update rate (IPMA docs).

**Snapshot at 2026-12-24 19:00 UTC:** 227 rows, 37 `null` rows; non-missing: temperature **184**, humidity 183, wind 175, direction 190, precipitation 171, pressure **77**, radiation 119. Over the full 24 h, **194 stations** reported at least one temperature (median 24/24 hours).

**Terms (api.ipma.pt):** free to copy/import/use for **personal or public use, provided the use is not for lucrative or offensive purposes**; source must always be cited ("IPMA"); content is "informações de carácter geral e meramente indicativo", no warranty; IPMA **requests an email to webmaster@ipma.pt** stating the use. Only 24 h of history are served.

### 2.3 Open-Meteo Previous Runs API — the forecast side (inputs + GFS baseline)

`https://previous-runs-api.open-meteo.com/v1/forecast`

- Returns **past model runs at fixed lead offsets**: `temperature_2m_previous_day1` = value predicted **24 h before valid time**, `_previous_day2` = **48 h before**, up to day 7. `_previous_day0` is the current run.
- **Coverage:** GFS 2 m temperature from **March 2021** (verified `start_date=2021-03-23`); most other variables/models from **January 2024**.
- **Variables (hourly):** temperature 2 m, relative humidity 2 m, dew point, apparent temperature, precipitation/rain/showers/snowfall, weather code, sea-level & surface pressure, cloud cover, wind speed/direction 10 m (day 0–7 offsets each).
- **Verified:** one request for Beja (38.078, −7.932) over 2024-01-01 → 2025-12-31 with day1 + day2 returned **17 544 h**, 17 100 non-null day1 (97.5 %), 17 076 day2 (97.3 %), 503 KB, 1.5 s. Two coordinates in one call work (JSON array). `&elevation=<m>` is honoured (Penhas Douradas: default grid elevation 1350 m vs 1388 m station → ≈ −0.3 °C).
- **Limits / licence:** free tier **non-commercial only**, **< 10 000 calls/day, 5 000/hour, 600/min**, data **CC BY 4.0** with attribution.

---

## 3. Audit results

### 3.1 GHCNh Portugal inventory

- Station list: **38 870** stations; `ISO_CODE = PT`: **76** identifiers = **48 mainland + 24 islands + 4 mislabelled** (`POA00952970` Hook Reef, Australia; `POU00001719` A Caiza, `POU0001730E` O Rosal, `POU0004541X` El Granado — Spain). Exclude the 4.
- **Mainland: 24 stations have at least one hour of temperature in 2024–2026, and 24 have none** (no file or 0 % — including Sines (POINT) `POA00085421` and Aveiro (PAFB) `POA00085470`, 0 in every year).
- Station-year files present (all PT, incl. islands): 43 (2024), 38 (2025), 39 (2026).

### 3.2 Mainland coverage — distinct hours with temperature, counted from the raw PSV files

Year hours: 8 784 (2024), 8 760 (2025), 8 520 (2026 through 21 Dec 19:00). "2026 H1 / H2" = Jan–Jun / Jul–Dec hours.

| GHCNh ID | Name | ICAO | Lat | Lon | Elev m | 2024 h | 2025 h | 2026 h | 2026 H1 / H2 |
|---|---|---|---|---|---|---|---|---|---|
| POMU0068545 | PORTO (PEDRAS RUBRAS) | LPPR | 41.230 | −8.680 | 79.0 | 8 725 | 8 696 | 8 411 | 4 320 / 4 091 |
| POMU0068554 | FARO | LPFR | 37.020 | −7.920 | 37.0 | 8 718 | 8 632 | 8 402 | 4 315 / 4 087 |
| POI0000LPBJ | BEJA | LPBJ | 38.079 | −7.932 | 193.9 | 8 660 | 8 687 | 8 392 | 4 308 / 4 084 |
| POI0000LPMT | MONTIJO | LPMT | 38.704 | −9.036 | 14.0 | 8 394 | 8 330 | 7 858 | 4 095 / 3 763 |
| POI0000LPMR | MONTE REAL | LPMR | 39.831 | −8.887 | 57.0 | 8 367 | 8 327 | 7 450 | 3 685 / 3 765 |
| POI0000LPOV | OVAR | LPOV | 40.916 | −8.646 | 17.1 | 5 081 | 5 915 | 4 966 | 2 917 / 2 049 |
| POI0000LPCS | CASCAIS | LPCS | 38.725 | −9.355 | 99.1 | 5 287 | 5 318 | 5 292 | 2 652 / 2 640 |
| POI0000LPST | SINTRA | LPST | 38.831 | −9.340 | 134.1 | 2 462 | 2 403 | 2 229 | 1 187 / 1 042 |
| POI0000LPAR | ALVERCA | LPAR | 38.883 | −9.030 | 3.3 | 2 131 | 2 175 | 2 022 | 1 080 / 942 |
| POM00008546 | PORTO/SERRA DO PILAR | — | 41.133 | −8.600 | 100.0 | 367 | 2 216 | 5 536 | 3 488 / 2 048 |
| POM00008579 | LISBOA/GAGO COUTINHO | — | 38.767 | −9.133 | 105.0 | 1 766 | 212 | 0 | 0 / 0 |
| POM00008568 | PENHAS DOURADAS | — | 40.417 | −7.550 | 1388.0 | 295 | 226 | 5 141 | 2 705 / 2 436 |
| POM00008535 | LISBOA/GEOF | — | 38.717 | −9.150 | 95.0 | 33 | 120 | 4 638 | 2 153 / 2 485 |
| POMU0068575 | BRAGANCA | LPBG | 41.820 | −6.670 | 718.0 | 13 | 41 | 4 472 | 1 909 / 2 563 |
| POM00008570 | CASTELO BRANCO | — | 39.833 | −7.483 | 384.0 | 16 | 34 | 4 559 | 2 151 / 2 408 |
| POM00008551 | VIANA DO CASTELO-CHAPE | — | 41.633 | −8.800 | 48.0 | 35 | 3 | 4 640 | 2 149 / 2 491 |
| POM00008531 | CABO CARVOEIRO | — | 39.350 | −9.400 | 34.0 | 7 | 17 | 773 | 328 / 445 |
| POMU0068566 | VILA REAL | LPVR | 41.320 | −7.730 | 479.0 | 11 | 3 | 4 599 | 2 143 / 2 456 |
| POM00008541 | SINES/MONTES CHAOS | — | 37.950 | −8.867 | 103.0 | 6 | 2 | 4 661 | 2 153 / 2 508 |
| POM00008560 | VISEU | — | 40.717 | −7.883 | 644.0 | 6 | 0 | 4 252 | 1 706 / 2 546 |
| POM00008548 | COIMBRA/CERNACHE | LPCO | 40.150 | −8.467 | 179.0 | 1 | 1 | 4 304 | 1 960 / 2 344 |
| POM00008533 | SAGRES | — | 37.000 | −8.950 | 26.0 | 2 | 0 | 4 263 | 1 945 / 2 318 |
| POI0000LPOT | OTA | LPOT | 39.117 | −8.983 | 49.0 | 1 | 0 | 1 | 1 / 0 |
| POM00008571 | PORTALEGRE | — | 39.283 | −7.417 | 590.0 | 1 | 0 | 4 543 | 2 132 / 2 411 |

The other 24 mainland stations have no data in 2024–2026 (no inventory file or 0 %): Tancos, Cabo Carvoeiro/08530, Viana do Castelo/08543, Coimbra/08549, Coruche, Faro-Cidade, Sagres-Portugal, Évora, Beja-Portugal, Portalegre-Portugal, Campo Maior, Guarda, Moncorvo ×2, Montalegre, Serra da Estrela, Vila Fernando, Viseu/74, Oporto, Lisboa-Portela, Lisbon, Cabo Carvoeiro-Berlenga, Sines (POINT), Aveiro (PAFB).

> **Later note (25 Dec 2026):** Lisboa-Portela was recovered from the Iowa
> Environmental Mesonet ASOS archive as `IEMLPPT` (24.0 / 23.8 / 23.9 h/day,
> 1 °C METAR resolution) and added to the Phase 2a registry as the 25th
> station — see `docs/model/forecast-phase2a-report.md` §13.1. The GHCNh finding
> above stands.

### 3.3 The 7 stations that pass the two-year gate

| Station | Elev | 2024 | 2025 | 2026 | Character |
|---|---|---|---|---|---|
| Beja (LPBJ) | 194 m | 8 660 h (98.6 %) | 8 687 h (99.2 %) | 8 392 h | inland Alentejo — the only interior station |
| Porto / Pedras Rubras (LPPR) | 79 m | 8 725 h (99.3 %) | 8 696 h (99.3 %) | 8 411 h | north coast |
| Faro (LPFR) | 37 m | 8 718 h (99.2 %) | 8 632 h (98.5 %) | 8 402 h | south coast |
| Montijo (LPMT) | 14 m | 8 394 h (95.6 %) | 8 330 h (95.1 %) | 7 858 h | Tagus estuary |
| Monte Real (LPMR) | 57 m | 8 367 h (95.3 %) | 8 327 h (95.1 %) | 7 450 h | central coast |
| Cascais (LPCS) | 99 m | 5 287 h (60.2 %) | 5 318 h (60.7 %) | 5 292 h | Lisbon coast, **daytime only**: 06–21 UTC (0 h at 00–05 UTC in 2025; 10 h at 23 UTC), two reports per hour (:00/:30) |
| Ovar (LPOV) | 17 m | 5 081 h (57.8 %) | 5 915 h (67.5 %) | 4 966 h | north coast; 24 h coverage but ~⅓ of hours missing |

**Coimbra/Cernache (LPCO)** was in the 8-station list of rev. 1 from the inventory; raw counting shows **1 h in 2024 and 1 h in 2025** (4,304 h in 2026 only) → not training-eligible, moved to the test-only group.

**Gaps:** no station above 200 m with two years; no Bragança / Vila Real / Viseu / Guarda / Castelo Branco / Portalegre / Penhas Douradas; Alentejo interior has one station (Beja); south-west (Sagres/Sines) none until 2026; Cascais has no night data; Ovar misses a third of hours. 6 of 7 are coastal or estuary sites.

### 3.4 The 12 test-only stations (protect them)

All 2026 stations with ≥ 4,000 h that are **not** in the training core. All have data in the tuning period (H1 2026) and most have stray 2024/2025 hours.

| Station | 2026 H1 | 2026 H2 | 2026 total | stray 2024 h | stray 2025 h |
|---|---|---|---|---|---|
| PORTO/SERRA DO PILAR | 3 488 | 2 048 | 5 536 | 367 | 2 216 |
| PENHAS DOURADAS | 2 705 | 2 436 | 5 141 | 295 | 226 |
| LISBOA/GEOF | 2 153 | 2 485 | 4 638 | 33 | 120 |
| CASTELO BRANCO | 2 151 | 2 408 | 4 559 | 16 | 34 |
| BRAGANCA | 1 909 | 2 563 | 4 472 | 13 | 41 |
| VILA REAL | 2 143 | 2 456 | 4 599 | 11 | 3 |
| VIANA DO CASTELO-CHAPE | 2 149 | 2 491 | 4 640 | 35 | 3 |
| SINES/MONTES CHAOS | 2 153 | 2 508 | 4 661 | 6 | 2 |
| COIMBRA/CERNACHE | 1 960 | 2 344 | 4 304 | 1 | 1 |
| SAGRES | 1 945 | 2 318 | 4 263 | 2 | 0 |
| VISEU | 1 706 | 2 546 | 4 252 | 6 | 0 |
| PORTALEGRE | 2 132 | 2 411 | 4 543 | 1 | 0 |

**Rule:** these 12 stations are **excluded from training (2024–2025) and from tuning (Jan–Jun 2026)** — drop every row of these station IDs in those partitions, including the stray hours above. They are used **only** in the Jul–Dec 2026 test (H2 hours: 2,048–2,563 each), where they are the genuine unseen-station check. OTA (`POI0000LPOT`) has 1 h in 2024 and 1 h in 2026 → **unusable, exclude**.

### 3.5 What changed in 2026 (and why it matters for the split)

The legacy WMO stations went from ~0–3 % to 50–65 % of the year in 2026 because GHCNh added **source 412** ("SYNOP/FM12 or BURF Surface Land Observations decoded by NOAA/NCEI", *Global, 2026 ongoing*). Example: Lisboa/Geofísico 33 h (2024) → 120 h (2025) → 4 638 h (2026, 9 Jan–21 Dec, 4 621 rows source 412, report type `FM94_1`).

Consequences:
- The **test period (Jul–Dec 2026)** is the first period with 19 mainland stations — 7 seen + 12 unseen. Good for the hold-out-stations check.
- The 12 unseen stations come from a **different upstream source/report type** (412) than the 2024–2025 training data (223/220). That is a domain shift on top of new stations; score the 7 seen and the 12 unseen **separately**.
- The 12 have **tuning-period data too** (H1 2026) — hence the quarantine in §3.4. Without it the "unseen" test would leak.

### 3.6 IPMA live network snapshot (24 Dec 2026, 19:00 UTC)

| Metric | Value |
|---|---|
| Stations in metadata | 227 (177 mainland, 50 Azores/Madeira) |
| Stations reporting at the latest hour | 227 rows, 37 `null`, **184 with temperature** |
| Stations with ≥ 1 temperature in the 24 h window | **194** (median 24/24 hours) |
| Variables at latest hour | temp 184 · humidity 183 · wind 175 · direction 190 · precip 171 · **pressure 77** · radiation 119 |
| History available | **24 h** (`observations.json`); 3 h (`obs-surface.geojson`) |
| Metadata gaps | no elevation, no WMO/ICAO code, no station start/end dates |

IPMA is a **dense live network** (177 mainland points vs 24 GHCNh mainland stations with any data) but **not an archive**. It can say which stations are active now and feed a live trial; it cannot train a model unless we archive it ourselves from today forward.

### 3.7 Cross-checks done

- Raw-hour counts for all 24 mainland stations with data × 3 years (§3.2) — this replaces the inventory as the basis of the gate.
- Inventory vs raw mismatches explained: Coimbra/Cernache 2024–25 (1 h → 100 %), OTA 2024/2026 (1 h → 100 %), Cascais (100 % within a daytime-only window, 60 % of the year).
- Rows per hour: Faro 2025 = 17 203 rows for 8 632 hours, Porto 17 336 for 8 696, Cascais 10 347 for 5 318 (two reports per hour, :00 and :30); Beja 9 238 for 8 687 (~1.06).
- Beja 2025 PSV: sources 223 (9 115) + 999 (121); report types FM15 8 662, FM16 550, FM12 24; QC codes 1 (9 109), blank (121), 4 (4), 2 (2).
- Open-Meteo: 2021-03-23 works for 2 m temperature; 2-year day1+day2 works; `forecast_days=3` returns future hours with both offsets populated; `&elevation=` shifts values as expected.
- IPMA timestamps align with UTC (latest key 19:00 at 19:54 UTC).

---

## 4. Gate assessment and options

| Reading of the gate | Verdict |
|---|---|
| "≥ 2 years of hourly temperature at a usable station" | **Pass** — 7 mainland stations; 5 at ≥ 95 % of hours in 2024 and 2025; Cascais daytime-only (60 %), Ovar 58–68 % |
| "Enough **well-distributed** stations" | **Weak** — 6 of 7 coastal/estuary, 1 inland, no mountains, no NE interior |
| "Test on data the model has never seen" | **Pass only with the §3.4 quarantine** — 12 unseen stations, each with 2,048–2,563 h in H2 2026; all have H1 2026 data that must be withheld |

**Options**

1. **Proceed now with 7 training stations (recommended).** Train 2024–2025 on the 7 (Cascais daylight-only, Ovar partial), tune Jan–Jun 2026 on the 7 only, test Jul–Dec 2026 on the 7 seen + 12 unseen stations, reported separately. The 0.1° grid product of Phase 3 is an interpolation from ≤ 19 stations — label it as such.
2. **Wait for a second year of the 19-station network (2026–2027).** Stronger training set, but delays v1 by ~12 months and the source-412 discontinuity remains.
3. **Add a second archive** (ECA&D daily, Meteostat) to densify the station set — extra licence and a different bias structure.

Recommendation: **option 1**, with the report stating "7 stations, coastal bias, 12 quarantined unseen stations" and the 10 % MAE target measured on that set. If the unseen-station score collapses, that is the signal to move to option 2.

---

## 5. How the model can access the active stations

"Active" has two meanings, and the pipeline needs both:

- **Live-active (IPMA):** station present at the latest timestamp of `observations.json` (227/227 at the snapshot; 194 with temperature in the last 24 h).
- **Archive-active (GHCNh):** station with data in the current-year file (from the raw count: 19 mainland stations with ≥ 4,000 h in 2026, 23 with any hour), newest timestamp within ~3 days.

### 5.1 Live path — IPMA polling (hourly)

```
GET https://api.ipma.pt/open-data/observation/meteorology/stations/stations.json       # weekly (metadata)
GET https://api.ipma.pt/open-data/observation/meteorology/stations/observations.json   # hourly, 1.05 MB
GET https://api.ipma.pt/open-data/observation/meteorology/stations/obs-surface.geojson # optional, 428 KB
```

- One GitHub Action step per hour: fetch `observations.json`, keep the **new** timestamp keys (compare with the last archived key), flatten to rows `(station_id, time_utc, temperatura, humidade, vento_ms, vento_kmh, dir, precip, pressao, radiacao)` and append to Parquet in Supabase Storage. Replace `-99.0` and `null` with NULL.
- IPMA serves only 24 h, so **the archive only grows if we poll**. Starting now builds the live archive for 177 mainland stations.
- Metadata: `idEstacao`, `localEstacao`, lat/lon; **no elevation** — take it from the GHCNh station list when matched, or a DEM once per station.
- Attribution "IPMA" in the app footer/privacy and the dataset README; send the requested email to webmaster@ipma.pt before the first run; keep the use non-commercial.

### 5.2 Archive path — GHCNh backfill and daily scoring

```
# station list (once, 2.2 MB)
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh-station-list.csv

# per-station per-year data — DuckDB reads these URLs directly
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/<YYYY>/parquet/GHCNh_<ID>_<YYYY>.parquet
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/<YYYY>/psv/GHCNh_<ID>_<YYYY>.psv

# full history for one station
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-station/GHCNh_<ID>_por.psv
```

- **Backfill:** 7 training stations × 3 years (2024–2026) + 12 test-only × 2026 = 33 Parquet files (~0.1–0.7 MB each, ~10 MB). DuckDB: `SELECT * FROM read_parquet('…/GHCNh_POI0000LPBJ_2025.parquet')`.
- **Daily:** HEAD/GET the current-year Parquet for the active IDs (or list `?list-type=2&prefix=hourly/access/by-year/<YYYY>/parquet/GHCNh_<ID>_`) and download only when `LastModified`/`ETag` changed. The files refresh ~02:00 UTC, but **the newest observation is ~3 days old** — the daily job must read the actual newest timestamp, not assume "yesterday".
- **Station selection:** never use inventory `coverage`; count distinct hours with temperature from the raw file (as in §3.2). The 7 / 12 split above is the result of that count on today's files.
- No key, no rate limit observed; one sequential pass, conditional requests.

### 5.3 Forecast path — Open-Meteo Previous Runs

**Training (historical):** one request per station covers the whole window with both lead days:

```
https://previous-runs-api.open-meteo.com/v1/forecast
  ?latitude=38.0789&longitude=-7.9324
  &hourly=temperature_2m_previous_day1,temperature_2m_previous_day2,
          relative_humidity_2m_previous_day1,relative_humidity_2m_previous_day2,
          wind_speed_10m_previous_day1,wind_speed_10m_previous_day2,
          cloud_cover_previous_day1,cloud_cover_previous_day2,
          pressure_msl_previous_day1,pressure_msl_previous_day2
  &start_date=2024-01-01&end_date=2025-12-31&models=gfs_seamless&timezone=UTC
  &elevation=<station elevation m>
```

Each row is `(station, valid hour, lead)` with `lead = 1` → `_previous_day1` (24 h ahead) and `lead = 2` → `_previous_day2` (48 h ahead). 7 stations → 7 calls for the whole training window (verified: 17 544 h, 1.5 s, 503 KB each).

**Live prediction (future hours only — do NOT use `past_days`):**

```
…/v1/forecast?latitude=…&longitude=…&hourly=temperature_2m_previous_day1,temperature_2m_previous_day2,…
  &forecast_days=3&models=gfs_seamless&timezone=UTC&elevation=<station m>
```

- `forecast_days=3` returns today 00:00 → day+2 23:00 UTC (72 h). **Read only the hours after the issue time T0:**
  - **24 h ahead:** `_previous_day1` at valid hours in (T0, T0 + 24 h] — the value predicted 24 h before that valid time, i.e. from the run available at T0.
  - **48 h ahead:** `_previous_day2` at valid hours in (T0 + 24 h, T0 + 48 h] — predicted 48 h before that valid time, also from the run available at T0.
- Verified 24 Dec 2026 20:12 UTC: 72 hours returned (24 Dec 00:00 → 26 Dec 23:00); all 51 future hours populated for both offsets. `past_days` returns only hours that have already passed and is for hindcast checks, not for live prediction.
- `models=gfs_seamless` and `gfs_global` returned identical values at Beja; freeze one.
- Elevation: the API returns the grid-cell elevation (Lisbon 80 m vs 95 m station; Penhas Douradas 1350 vs 1388 m). Pass `&elevation=` (one elevation per request → one call per station) or keep the difference as a feature.
- Daily run: 7–19 calls/day, far inside 10 000/day. Attribution "Weather data by Open-Meteo.com" (CC BY 4.0).

### 5.4 Joining the three datasets

No shared key across all three — keep a small versioned mapping file (`ml/stations.csv`, created in Phase 1):

| Source | Key available | Join route |
|---|---|---|
| GHCNh | `GHCN_ID`, `ICAO`, `WMO_ID` (often empty for ICAO-indexed airports) | master list |
| Open-Meteo | lat/lon only (point query) | use GHCNh lat/lon + elevation |
| IPMA | `idEstacao` (integer), name, lat/lon (no ICAO/WMO) | nearest IPMA station to the GHCNh coordinates; names confirm |

Measured for the 7 training stations (nearest IPMA station):

| GHCNh station | Nearest IPMA station | Distance |
|---|---|---|
| Porto / Pedras Rubras (LPPR) | Porto, Pedras Rubras (Aeródromo) · 1200545 | 0.4 km |
| Montijo (LPMT) | Barreiro, Lavradio | 3.4 km |
| Faro (LPFR) | Faro (Aeródromo) · 1200554 | 4.6 km |
| Cascais (LPCS) | Oeiras / Vila Fria (CMO) | 5.3 km |
| Ovar (LPOV) | Espinho/Aeródromo | 6.4 km |
| Monte Real (LPMR) | Leiria (Aeródromo) | 8.2 km |
| Beja (LPBJ) | Beja · 1200562 | 8.3 km |

Test-only stations: Coimbra/Cernache ↔ Coimbra (Aeródromo) 1200548 (0.0 km); Lisboa/Geof ↔ Lisboa (Geofísico) 1200535 (≈ 0.2 km).

Notes:
- GHCNh coordinates are rounded (2–3 decimals), which explains most 4–5 km offsets; name + ICAO confirm identity.
- WMO-number shortcut (`IPMA idEstacao − 1 200 000` vs last 3 digits of GHCNh `WMO_ID`) matches only 13 of 32 IPMA `1200xxx` stations — a hint, not a key.
- Only 7 of 177 IPMA mainland stations sit within ~8 km of a training station. For scoring prefer GHCNh itself (same QC, same source, daily); use IPMA for the live trial and the future archive; do not mix IPMA temperatures into the training target (hourly mean at 1.5 m vs METAR instantaneous, different siting).

### 5.5 What a run would fetch

| Job | Requests | Volume |
|---|---|---|
| One-off backfill (2024–2026) | 1 station list + 7 × 3 GHCNh parquet + 12 × 1 GHCNh parquet + 7 Open-Meteo calls | ~15 MB, ~1 min |
| Daily scoring + prediction | ≤ 19 GHCNh HEAD/GET (only changed) + 7–19 Open-Meteo calls | < 5 MB |
| Hourly live poll (optional, starts now) | 1 IPMA `observations.json` per hour | 1 MB/h → ~9 GB/year raw JSON, far less as Parquet |

---

## 6. Data-quality notes for Phase 1

1. **Observation lag ≈ 3 days — and "recent error" features must match it.** At issue time T0, GHCNh's newest observation is ≈ T0 − 3 days (measured 21 Dec 19:30 UTC at 24 Dec 20:12 UTC). Build every "recent error" feature from observations timestamped **≤ T0 − 3 days** (or ≤ the newest timestamp actually present in the archive at fetch time), both when generating the training rows and at prediction time. If training used errors up to T0, the model would learn from information it does not have in production. Do not substitute fresher IPMA observations for these features unless training can see the same freshness (it cannot — no IPMA archive exists).
2. **Two rows per hour** at several airports: Faro 2025 = 17 203 rows for 8 632 h, Porto 17 336 for 8 696, Cascais 10 347 for 5 318 (:00 and :30); Beja 9 238 for 8 687. Pick one rule (e.g. keep `Minute = 0`, or the last report in the hour) and test sensitivity.
3. **Inventory `coverage` is misleading** (§2.1): count raw hours. Never gate on the inventory number.
4. **Coverage differs by variable (raw 2025 counts at the 8 candidates):** temperature/humidity/wind are 8,314–8,696 h at the five solid stations and 5,318–5,915 h at Cascais/Ovar; **sea-level pressure is sparse** — Montijo 2,849 h, Monte Real 2,855 h, Beja 321 h, Porto 32 h, Faro 25 h, Cascais/Ovar 0 h; **precipitation is absent** in 2025 (0 h; Beja has 7 rows of 24 h precip) and appears in 2026 (Porto: 4,568 hourly values); radiation does not exist in GHCNh. Pressure, cloud and precipitation inputs must come from GFS, not from the station.
5. **Quality codes vary by source.** At Beja 2025: code `1` on 9 109 of 9 236 rows, blanks 121, `4` 4, `2` 2. Start by keeping all non-missing values, then test dropping non-`1`.
6. **Elevation mismatch** between the GFS grid cell and the station (Lisbon 80 vs 95 m; Penhas Douradas 1350 vs 1388 m) is a systematic bias source; use `&elevation=` or add it as a feature.
7. **Source discontinuity in 2026** (source 412 for the old stations, report type `FM94_1`): do not compare 2025 and 2026 residuals for those stations without checking the source flag; the 12 unseen test stations are entirely from this new source.
8. **Siting:** 6 of 7 training stations are coastal/estuary airports; Cascais has almost no night data (0 h at 00–05 UTC in 2025); Ovar misses ~⅓ of hours. Leave-one-station-out will be pessimistic — that is the honest number.
9. **Time zone:** everything in UTC (GHCNh `DATE`, Open-Meteo with `timezone=UTC`, IPMA keys UTC). Store UTC; derive local hour / day-of-year from longitude or `Europe/Lisbon`.

---

## 7. Hand-off to Phase 1 (no code written yet)

1. Freeze `ml/stations.csv`:
   - **train/tune = 7**: Beja, Porto/Pedras Rubras, Faro, Montijo, Monte Real, Cascais (flag `daytime_only=1`), Ovar (flag `partial=1`).
   - **test-only = 12**: Coimbra/Cernache, Portalegre, Porto/Serra do Pilar, Penhas Douradas, Lisboa/Geof, Castelo Branco, Bragança, Vila Real, Viana do Castelo-Chape, Sagres, Viseu, Sines/Montes Chaos (flags `train=0, tune=0, test=1`).
   - exclude OTA (2 hours total in 3 years) and the 24 mainland stations with no data.
   - columns: GHCN_ID, ICAO, name, lat, lon, elevation, nearest IPMA id, distance, flags.
2. Fetch: GHCNh by-year Parquet for 7 × 2024–2026 and 12 × 2026; Open-Meteo previous-runs day1/day2 per station with `elevation=`.
3. Enforce the quarantine: drop all rows of the 12 test-only station IDs from the train and tune partitions (including their 2024/2025 stray hours and all H1 2026 hours).
4. Enforce the lag: cut every "recent error" feature at `issue_time − 3 days` (or at the newest timestamp actually present in the archive).
5. Confirm with the user: (a) option 1/2/3 from §4; (b) whether IPMA live polling should start now and send the courtesy email; (c) `gfs_seamless` vs `gfs_global` for the frozen forecast source.
6. Re-run the raw-hour count after the first fetch as a test: assert distinct hours per station-year equal §3.2 (tolerance ± a few hours for late arrivals).

---

## Appendix — exact URLs used in this audit

```
# GHCNh
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh-station-list.csv
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/inventory/ghcn-hourly_v1.1.0_d2024-inv.tar.gz
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/inventory/ghcn-hourly_v1.1.0_d2025-inv.tar.gz
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/inventory/ghcn-hourly_v1.1.0_d2026-inv.tar.gz
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/2025/psv/GHCNh_POM00008535_2025.psv
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/2026/psv/GHCNh_POM00008535_2026.psv
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/access/by-year/2025/psv/GHCNh_POI0000LPBJ_2025.psv
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh_DOCUMENTATION.pdf
https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly/doc/ghcnh-source-list.pdf
https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly
https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ncdc:C01688/html

# IPMA
https://api.ipma.pt/open-data/observation/meteorology/stations/stations.json
https://api.ipma.pt/open-data/observation/meteorology/stations/observations.json
https://api.ipma.pt/open-data/observation/meteorology/stations/obs-surface.geojson
https://api.ipma.pt/   (terms: "Termos e condições", "Declaração de Exoneração de Responsabilidade", copyright statement)

# Open-Meteo
https://previous-runs-api.open-meteo.com/v1/forecast?latitude=38.078&longitude=-7.932&hourly=temperature_2m_previous_day1,temperature_2m_previous_day2&start_date=2024-01-01&end_date=2025-12-31&models=gfs_seamless&timezone=UTC
https://previous-runs-api.open-meteo.com/v1/forecast?latitude=38.078&longitude=-7.932&hourly=temperature_2m_previous_day1,temperature_2m_previous_day2&forecast_days=3&models=gfs_seamless&timezone=UTC
https://previous-runs-api.open-meteo.com/v1/forecast?latitude=38.7167&longitude=-9.15&hourly=temperature_2m&start_date=2021-03-23&end_date=2021-03-24&models=gfs_seamless&timezone=UTC
https://open-meteo.com/en/docs/previous-runs-api
https://open-meteo.com/en/terms
```
