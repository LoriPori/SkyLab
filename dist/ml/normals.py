"""WP4 normals: hourly 2 m temperature climatology per station.

D2 (cleared): IPMA normals are primary; ERA5-Land hourly (2000-2020, Open-Meteo
archive API) is the fallback for stations without IPMA normals.  Each row
carries `source` ("ipma" or "era5-land"), and `combine_sources` refuses to
give one station two sources.

Pure fitting code lives here so it is fully testable offline.

Calendar convention (leap-safe): every row is keyed by (month, day, hour_of_day),
NOT raw day_of_year.  Raw `dt.day_of_year` shifts March-December by one day in
leap years (2024 is a leap year) and maps 31 December to 366.  Instead:
  - `doy` is a canonical 1..366 label: Jan 1 = 1 ... Feb 28 = 59, Feb 29 = 60,
    Mar 1 = 61 ... Dec 31 = 366 (identical in leap and non-leap years).
  - harmonic phase `t` is a continuous position on a 365-day non-leap year:
    Jan 1 = 0, Feb 28 = 58, Feb 29 = 58.5, Mar 1 = 59 ... Dec 31 = 364, with
    PERIOD = 365.0 so 31 December meets 1 January with no seam.

Deviation from the plan's wording ("31-day centred window, two harmonics"):
we fit the two-harmonic Fourier series directly over all years per hour of day
rather than fitting inside a 31-day sliding window.  A global 2-harmonic fit is
already smooth and periodic with the same number of degrees of freedom per
season; recorded in the plan.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

PERIOD = 365.0
HARMONICS = 2
SOURCES = ("ipma", "era5-land", "era5")
MONTH_DAYS = (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
CUM_DAYS = np.cumsum((0,) + MONTH_DAYS[:-1])  # days before month in a non-leap year


def _calendar():
    """(key, month, day, t) for all 366 calendar days, ordered by key 1..366."""
    out = []
    for month in range(1, 13):
        last = 29 if month == 2 else MONTH_DAYS[month - 1]
        for day in range(1, last + 1):
            if (month, day) == (2, 29):
                out.append((60, 2, 29, 58.5))
            else:
                non_leap_doy = int(CUM_DAYS[month - 1]) + day  # 1..365
                t = float(CUM_DAYS[month - 1] + day - 1)
                key = non_leap_doy + (1 if (month, day) > (2, 29) else 0)
                out.append((key, month, day, t))
    return sorted(out, key=lambda r: r[0])


CALENDAR = _calendar()
CAL_DF = pd.DataFrame(CALENDAR, columns=["doy", "month", "day", "t"])
GRID_T = CAL_DF["t"].to_numpy()
GRID_KEYS = CAL_DF["doy"].to_numpy()


def fit_t(month, day):
    """Continuous position on a 365-day year; Feb 29 sits at 58.5."""
    month_arr = np.asarray(month, dtype=int)
    day_arr = np.asarray(day, dtype=int)
    base = CUM_DAYS[month_arr - 1] + (day_arr - 1)
    return np.where((month_arr == 2) & (day_arr == 29), 58.5, base.astype(float))


def design_matrix(t, harmonics=HARMONICS, period=PERIOD):
    t = np.asarray(t, dtype=float)
    cols = [np.ones_like(t)]
    for k in range(1, harmonics + 1):
        angle = 2 * np.pi * k * t / period
        cols += [np.cos(angle), np.sin(angle)]
    return np.column_stack(cols)


def fit_harmonics(t, values, harmonics=HARMONICS, period=PERIOD):
    """Least-squares Fourier fit of temperature vs day position for one hour."""
    t = np.asarray(t, dtype=float)
    values = np.asarray(values, dtype=float)
    mask = np.isfinite(t) & np.isfinite(values)
    if mask.sum() < (2 * harmonics + 1) * 4:
        raise ValueError(f"too few samples ({mask.sum()}) to fit {harmonics} harmonics")
    coef, *_ = np.linalg.lstsq(design_matrix(t[mask], harmonics, period),
                               values[mask], rcond=None)
    return coef


def predict_harmonics(t, coef, harmonics=HARMONICS, period=PERIOD):
    return design_matrix(t, harmonics, period) @ coef


def build_station_normals(hourly, harmonics=HARMONICS):
    """hourly: DataFrame with columns `hour` (UTC timestamps) and `temp`.

    Returns a frame with columns month, day, hour_of_day, doy, normal:
    366 * 24 rows, no NaNs, doy in 1..366.
    """
    frame = hourly.dropna(subset=["temp"]).copy()
    ts = pd.to_datetime(frame["hour"])
    hours_arr = ts.dt.hour.to_numpy()
    t_arr = fit_t(ts.dt.month.to_numpy(), ts.dt.day.to_numpy())
    temps = frame["temp"].to_numpy(dtype=float)
    rows = []
    for h in range(24):
        mask = hours_arr == h
        coef = fit_harmonics(t_arr[mask], temps[mask], harmonics)
        vals = predict_harmonics(GRID_T, coef, harmonics)
        rows.append(pd.DataFrame({
            "month": CAL_DF["month"], "day": CAL_DF["day"],
            "hour_of_day": h, "doy": GRID_KEYS, "normal": vals,
        }))
    out = pd.concat(rows, ignore_index=True)
    if len(out) != 366 * 24 or not np.isfinite(out["normal"]).all():
        raise ValueError("normal table is incomplete")
    return out


def with_provenance(table, station_id, source):
    if source not in SOURCES:
        raise ValueError(f"unknown normals source {source!r}")
    out = table.copy()
    out["station_id"] = station_id
    out["source"] = source
    return out


def combine_sources(tables):
    """Merge per-station normal tables; each station must have exactly one source."""
    frames = [t for t in tables if t is not None and len(t)]
    if not frames:
        raise ValueError("no normal tables to combine")
    out = pd.concat(frames, ignore_index=True)
    if out.duplicated(subset=["station_id", "hour_of_day", "doy"]).any():
        raise ValueError("a station has more than one normals source")
    sources = out.groupby("station_id")["source"].nunique()
    if (sources > 1).any():
        raise ValueError("a station has more than one normals source")
    return out.sort_values(["station_id", "hour_of_day", "doy"]).reset_index(drop=True)


def normal_for_timestamps(table, station_id, valid_time):
    """Vectorised lookup of normal(station, month, day, UTC hour)."""
    sub = table[table["station_id"] == station_id]
    if len(sub) != 366 * 24:
        raise ValueError(f"expected 8784 normal rows for {station_id}, got {len(sub)}")
    ts = pd.to_datetime(pd.Series(list(valid_time)))
    idx = pd.MultiIndex.from_arrays(
        [ts.dt.month.to_numpy(), ts.dt.day.to_numpy(), ts.dt.hour.to_numpy()],
        names=["month", "day", "hour_of_day"])
    series = sub.set_index(["month", "day", "hour_of_day"])["normal"]
    return series.reindex(idx).to_numpy(dtype=float)


def normal_series_for(table, station_id, timestamps):
    """A pd.Series of normals indexed by unique UTC timestamps (input may repeat timestamps)."""
    ts = pd.DatetimeIndex(timestamps).unique()
    values = normal_for_timestamps(table, station_id, ts)
    return pd.Series(values, index=ts)


# --- ERA5-Land download (runs after WP2 fetch; Open-Meteo archive API) -------

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
MODEL_SOURCE = "era5-land"
DEFAULT_SPANS = (("2000-01-01", "2006-12-31"),
                 ("2007-01-01", "2013-12-31"),
                 ("2014-01-01", "2020-12-31"))


def era5_params(station, start, end, model="era5_land"):
    return {
        "latitude": station["lat"], "longitude": station["lon"],
        "elevation": station["elevation"],
        "hourly": "temperature_2m", "models": model,
        "start_date": start, "end_date": end, "timezone": "UTC",
    }


def parse_era5_chunks(payloads):
    """Concatenate hourly {time, temperature_2m} payloads and dedupe timestamps."""
    frames = []
    for payload in payloads:
        hourly = payload.get("hourly", {})
        times = hourly.get("time") or []
        temps = hourly.get("temperature_2m") or []
        if len(times) != len(temps):
            raise ValueError("ERA5-Land time/temperature length mismatch")
        frames.append(pd.DataFrame({"hour": pd.to_datetime(times),
                                    "temp": pd.to_numeric(pd.Series(temps), errors="coerce")}))
    out = pd.concat(frames, ignore_index=True)
    out = out.drop_duplicates(subset=["hour"]).sort_values("hour").reset_index(drop=True)
    # 2000-2020 is 21 years with 6 leap days: 21 * 8760 + 6 * 24 = 184,104 hours
    return out


# --- Resumable ERA5-Land fetch and D2 table assembly ------------------------

LICENCE = ("ERA5-Land hourly data from the Copernicus Climate Change Service "
           "(C3S), accessed via Open-Meteo (CC BY 4.0); IPMA normals where supplied")
MIN_NONNULL_SHARE = 0.99


class HourlyQuotaExhausted(RuntimeError):
    def __init__(self, retry_after):
        super().__init__(f"hourly quota exhausted; retry after {retry_after} s")
        self.retry_after = retry_after


def span_specs(station, spans=DEFAULT_SPANS):
    sid = station["ghcn_id"]
    return [(s, e, f"{sid}_{s}_{e}.json") for s, e in spans]


def download_era5(client, params, attempts=5):
    """Download one span, retrying throttling, 5xx and transient network errors.

    Open-Meteo occasionally drops a TLS handshake on a long-lived connection
    (httpx.TransportError: ConnectTimeout / ReadTimeout / RemoteProtocolError).
    Those are transport-level exceptions rather than HTTP status codes, so they
    need their own retry branch; otherwise one dropped handshake fails a whole
    station and aborts the normals build.
    """
    import httpx
    import time
    for attempt in range(attempts):
        try:
            r = client.get(ARCHIVE_URL, params=params)
        except httpx.TransportError as err:
            if attempt < attempts - 1:
                delay = 5 * 2 ** attempt
                print(f"    network error ({type(err).__name__}); retrying in {delay} s",
                      flush=True)
                time.sleep(delay)
                continue
            raise RuntimeError(
                f"ERA5-Land download failed after {attempts} attempts: {err}") from err
        if r.status_code == 429 and "Hourly" in r.text:
            raise HourlyQuotaExhausted(int(float(r.headers.get("retry-after", "60"))))
        if r.status_code == 429 or r.status_code >= 500:
            if attempt < attempts - 1:
                time.sleep(5 * 2 ** attempt)
            continue
        r.raise_for_status()
        return r
    raise RuntimeError("ERA5-Land download failed after retries")


def fetch_station_spans(client, station, directory, refresh=False, wait=True,
                        spans=DEFAULT_SPANS, model="era5_land"):
    """Download missing 7-year span JSONs for one station (default ERA5-Land).

    Each span is cached on disk atomically so partial progress survives an
    hourly quota reset.  Non-default models (fallback `era5`) get their model
    name in the filename so a cached all-null ERA5-Land file is never mistaken
    for the fallback data.
    """
    import time
    from fetch import save
    directory = Path(directory)
    paths = []
    for start, end, name in span_specs(station, spans):
        if model != "era5_land":
            name = f"{station['ghcn_id']}_{model}_{start}_{end}.json"
        path = directory / name
        if refresh or not path.exists():
            params = era5_params(station, start, end, model=model)
            network_retries = 2
            while True:
                try:
                    resp = download_era5(client, params)
                    save(path, resp.content)
                    print(f"    {name} cost={resp.headers.get('x-ratelimit-cost')} "
                          f"rem={resp.headers.get('x-ratelimit-remaining')}", flush=True)
                    break
                except HourlyQuotaExhausted as err:
                    if not wait:
                        raise
                    print(f"    hourly quota hit on {name}; sleeping {err.retry_after + 10} s",
                          flush=True)
                    time.sleep(err.retry_after + 10)
                except RuntimeError as err:
                    if network_retries <= 0:
                        raise
                    network_retries -= 1
                    print(f"    transient download error on {name}: {err}; retrying",
                          flush=True)
                    time.sleep(10)
            time.sleep(1)
        paths.append(path)
    return paths


def station_normal_from_spans(station, span_paths, min_share=MIN_NONNULL_SHARE, source="era5-land"):
    import json
    payloads = [json.loads(Path(p).read_text(encoding="utf-8")) for p in span_paths]
    hourly = parse_era5_chunks(payloads)
    expected = 184104  # 2000-01-01T00 .. 2020-12-31T23 inclusive
    if len(hourly) != expected or hourly["hour"].iloc[0] != pd.Timestamp("2000-01-01") or \
            hourly["hour"].iloc[-1] != pd.Timestamp("2020-12-31 23:00:00"):
        raise ValueError(f"{station['ghcn_id']}: incomplete 2000-2020 coverage ({len(hourly)} h)")
    nonnull_share = hourly["temp"].notna().mean()
    if nonnull_share < min_share:
        raise ValueError(f"{station['ghcn_id']}: only {nonnull_share:.3f} non-null ERA5 hours")
    table = build_station_normals(hourly)
    return with_provenance(table, station["ghcn_id"], source), {
        "ghcn_id": station["ghcn_id"], "hours": len(hourly), "source": source,
        "nonnull_share": round(float(nonnull_share), 5)}


def ipma_for_d2(ipma_table):
    """Validate an IPMA normals table and normalise to the month/day schema."""
    df = ipma_table.copy()
    if "month" not in df.columns or "day" not in df.columns:
        lookup = CAL_DF.set_index("doy")
        df["month"] = df["doy"].map(lookup["month"])
        df["day"] = df["doy"].map(lookup["day"])
    df["source"] = "ipma"
    return df


def build_normals_table(era5_tables, ipma_table=None):
    """D2: IPMA normals primary where available, ERA5-Land for the rest.

    era5_tables: {station_id: era5_normal_table}.  ipma_table: optional long
    table (on month/day/hour_of_day or doy schema with station_id and normal).
    """
    ipma = ipma_for_d2(ipma_table) if ipma_table is not None and len(ipma_table) else None
    ipma_ids = set()
    if ipma is not None:
        counts = ipma.dropna(subset=["normal"]).groupby("station_id").size()
        ipma_ids = set(counts[counts == 366 * 24].index)
    cols = ["month", "day", "hour_of_day", "doy", "normal", "station_id", "source"]
    parts, sources = [], {}
    all_ids = sorted(set(era5_tables) | ipma_ids)
    for sid in all_ids:
        if sid in ipma_ids:
            parts.append(ipma[ipma["station_id"] == sid][cols])
            sources[sid] = "ipma"
        else:
            parts.append(era5_tables[sid][cols])
            sources[sid] = str(era5_tables[sid]["source"].iloc[0])
    return combine_sources(parts), sources


def spot_checks(table):
    """Plan WP4 acceptance spot checks: Porto Jan ≈ 9 °C, Faro Jul ≈ 24 °C.

    Porto Pedras Rubras POMU0068545 and Faro POMU0068554 are train-role stations.
    """
    def month_mean(sid, month):
        sub = table[(table["station_id"] == sid) & (table["month"] == month)]
        return float(sub["normal"].mean()) if len(sub) else None
    porto_jan = month_mean("POMU0068545", 1)
    faro_jul = month_mean("POMU0068554", 7)
    return {
        "porto_pedras_rubras_jan_c": porto_jan,
        "faro_jul_c": faro_jul,
        "porto_ok": porto_jan is not None and 7.0 <= porto_jan <= 11.0,
        "faro_ok": faro_jul is not None and 21.0 <= faro_jul <= 27.0,
    }


def main():
    import json
    import sys
    import httpx
    from dataset_2a import write_parquet
    from fetch_2a import load_registry

    root = Path(__file__).parent
    span_dir = root / "data" / "raw_2a" / "era5_land"
    span_dir.mkdir(parents=True, exist_ok=True)
    refresh = "--refresh" in sys.argv
    wait = "--no-wait" not in sys.argv
    stations = sorted(load_registry(), key=lambda s: (s["role"] != "train", s["ghcn_id"]))
    era5_tables, meta, failures = {}, [], []
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        for s in stations:
            sid = s["ghcn_id"]
            try:
                try:
                    paths = fetch_station_spans(client, s, span_dir, refresh=refresh,
                                                wait=wait, model="era5_land")
                    table, info = station_normal_from_spans(s, paths, source="era5-land")
                except ValueError as land_err:
                    # ERA5-Land land mask excludes some island/coastal cells (measured
                    # on Santa Maria POMU0068515: 0 non-null h out of 184,104). Fall
                    # back to global ERA5 (same 0.25 deg family) for THIS station only.
                    print(f"  ERA5-Land unusable for {s['name']}: {land_err}; "
                          f"falling back to global ERA5", flush=True)
                    paths = fetch_station_spans(client, s, span_dir, refresh=refresh,
                                                wait=wait, model="era5")
                    table, info = station_normal_from_spans(s, paths, source="era5")
                era5_tables[sid] = table
                meta.append(info)
                print(f"  ok {s['name']} ({sid}) [{info['source']}]", flush=True)
            except (HourlyQuotaExhausted, ValueError, RuntimeError, httpx.HTTPError) as err:
                print(f"  FAILED {s['name']} ({sid}): {err}", flush=True)
                failures.append(sid)
    if failures or len(era5_tables) != len(stations):
        missing = sorted(set(s["ghcn_id"] for s in stations) - set(era5_tables))
        raise SystemExit(f"incomplete normals: missing {missing}")
    ipma_path = root / "data" / "normals_ipma.parquet"
    ipma_table = pd.read_parquet(ipma_path) if ipma_path.exists() else None
    combined, sources = build_normals_table(era5_tables, ipma_table)
    out_path = root / "data" / "normals.parquet"
    write_parquet(combined, out_path)
    checks = spot_checks(combined)
    summary = {
        "stations": len(combined["station_id"].unique()), "rows": len(combined),
        "normals_source": sources, "spot_checks": checks, "licence": LICENCE,
        "era5_nonnull_min": min(m["nonnull_share"] for m in meta),
        "stations_on_era5_fallback": sorted(k for k, v in sources.items() if v == "era5"),
        "method": "2-harmonic Fourier fit per UTC hour on non-leap reference grid",
    }
    (root / "artifacts_2a" / "normals_2a.json").write_text(
        json.dumps(summary, indent=1, allow_nan=False), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "normals_source"}, indent=1))


if __name__ == "__main__":
    main()
