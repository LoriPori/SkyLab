# SkyLab Forecast: Phase 1 and 2

Builds the training table for the GFS correction model, measures the
baselines, tunes LightGBM on H1 2026 and scores it once on H2 2026. Run from `ml/`:

```sh
uv sync
uv run pytest          # leakage, quarantine, matching, scoring and split guards
uv run python fetch.py # add --refresh to download again
uv run python check.py # raw hour counts against the audit
uv run python dataset.py
uv run python baselines.py # raw GFS and the two 30-day corrections
uv run python train.py     # ~3.5 min; tunes on H1 2026, freezes artifacts/
uv run python evaluate.py  # single-shot test on H2 2026 -> artifacts/scores.json
```

`coast.py` is a one-off: it downloads the Natural Earth 10m coastline, writes
`coast_km` into `stations.csv` and needs re-running only if the station list
changes.

Outputs:
- `data/dataset.parquet` — one row per station, valid hour and lead
  (1 = 24 h, 2 = 48 h). Target `error = obs_temp - gfs_temp`.
- `artifacts/config.json` — frozen features, params, rounds, tune scores and
  the dataset SHA-256 (committed). `evaluate.py` refuses to run if the
  dataset changed since training.
- `artifacts/scores.json`, `artifacts/baselines.json`, `artifacts/loso.json`
  (committed); model `.txt` files and `predictions.parquet` (ignored).

Rules built in:

- Recent-bias features stop 3 days before the forecast is issued.
- Test-only stations contribute rows only from July 2026.
- An observation must lie within 10 minutes of the hour.
- `coast_km` is a static station feature (ablation showed a negligible effect).
- `train.py` never reads the test partition; `evaluate.py` is the only reader.
- Two models per lead: M1 with the recent-bias columns, M0 without (a point
  between stations has no history). M1 is also scored with the bias columns
  blanked, as a grid proxy.

Phase 2 result (24 Dec 2026): **gate failed** — M1 beats raw GFS by 20.3 % /
20.9 % pooled and beats baseline 2 on the 7 seen stations (~14 %), but loses
to baseline 2 on the 12 unseen stations; G3 flagged (M0 does not beat raw on
unseen stations with history blanked). Per plan, the 30-day same-hour
correction ships; the grid stays GFS-only. Full report:
`docs/forecast-phase2-report.md`.

Data: NOAA NCEI GHCNh; weather data by Open-Meteo.com (CC BY 4.0).

<!--
"But if we are to give everything its due, twice two makes five
is sometimes a very charming thing too."
— Fyodor Dostoevsky, Notes from Underground, trans. Constance Garnett
-->
