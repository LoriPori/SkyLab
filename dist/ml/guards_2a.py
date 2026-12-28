"""Guards for Phase 2a: rows that must never enter a training or selection frame.

Invariants (docs/model/forecast-phase2a-plan.md §1):

- the 12 test-only stations of ``stations.csv`` are Phase 2b's unseen-12 group;
- H2 2025 is Phase 2b's historical test;
- the live window (valid dates from 2026-12-26) is Phase 2b / 2c confirmation.

Period boundaries are evaluated on local dates (``Europe/Lisbon``), the same
day convention as the scoring tables: a UTC timestamp on the previous evening
belongs to the next local day.
"""
from __future__ import annotations

import csv
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).parent

# Half-open local-date ranges [start, end); ``end = None`` means open-ended.
FORBIDDEN_PERIODS: tuple[tuple[date, date | None], ...] = (
    (date(2025, 7, 1), date(2026, 1, 1)),   # H2 2025: Phase 2b historical test
    (date(2026, 12, 26), None),             # live window and later
)


def load_stations(path: Path | None = None) -> list[dict[str, str]]:
    path = path or ROOT / "stations.csv"
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def forbidden_stations(path: Path | None = None) -> frozenset[str]:
    """The 12 test-only stations: never trained on, never selected on."""
    return frozenset(s["ghcn_id"] for s in load_stations(path) if s["role"] == "test")


FORBIDDEN_STATIONS = forbidden_stations()


def local_date(values) -> pd.Series:
    """UTC timestamps (or date strings) to ``Europe/Lisbon`` calendar dates."""
    ts = pd.to_datetime(pd.Series(values))
    if ts.dt.tz is None:
        ts = ts.dt.tz_localize("UTC")
    return ts.dt.tz_convert("Europe/Lisbon").dt.date


def forbidden_mask(frame: pd.DataFrame) -> pd.Series:
    """Boolean mask of rows that violate the Phase 2a invariants."""
    for column in ("station_id", "valid_time"):
        if column not in frame.columns:
            raise ValueError(f"frame is missing column {column!r}")
    if frame.empty:
        return pd.Series(False, index=frame.index, dtype=bool)
    days = local_date(frame["valid_time"])
    bad_station = frame["station_id"].isin(FORBIDDEN_STATIONS)
    bad_period = pd.Series(False, index=frame.index, dtype=bool)
    for start, end in FORBIDDEN_PERIODS:
        hit = days >= start
        if end is not None:
            hit &= days < end
        bad_period |= hit
    return bad_station | bad_period


def assert_trainable(frame: pd.DataFrame) -> None:
    """Raise ``ValueError`` if any row belongs to a forbidden station or period."""
    bad = forbidden_mask(frame)
    if not bad.any():
        return
    rows = frame.loc[bad]
    stations = sorted(set(rows["station_id"]))
    days = local_date(rows["valid_time"])
    raise ValueError(
        f"{len(rows)} forbidden row(s): stations {stations}, "
        f"local dates {days.min()} .. {days.max()}"
    )
