import pandas as pd

from dataset import build_station, connect, load_observations, recent_bias
from fetch import load_stations

STATION = {"ghcn_id": "X", "role": "train", "lat": "38", "lon": "-8",
           "elevation": "10", "coast_km": "20"}


def series(start="2026-01-01", end="2026-08-31 23:00"):
    hours = pd.date_range(start, end, freq="h")
    return pd.Series(1.0, index=hours)


def forecast(hours):
    base = dict(gfs_temp=15.0, gfs_rh=50.0, gfs_wind=5.0, gfs_cloud=0.0, gfs_pressure=1015.0)
    return pd.concat([pd.DataFrame(base, index=range(len(hours))).assign(valid_time=hours, lead=n)
                      for n in (1, 2)], ignore_index=True)


def test_bias_never_sees_past_the_cutoff():
    error = series()
    valid = pd.Series([pd.Timestamp("2026-05-20 12:00")])
    for lead in (1, 2):
        cutoff = valid[0] - pd.Timedelta(days=lead + 3)
        poisoned = error.copy()
        poisoned[poisoned.index > cutoff] = 1000.0
        overall, same_hour = recent_bias(poisoned, valid, lead)
        assert overall[0] == 1.0 and same_hour[0] == 1.0


def test_bias_does_use_the_cutoff_hour():
    error = series()
    valid = pd.Series([pd.Timestamp("2026-05-20 12:00")])
    error[pd.Timestamp("2026-05-16 12:00")] = 1000.0
    assert recent_bias(error, valid, 1)[0][0] > 1.0


def test_test_only_stations_are_quarantined():
    hours = series().index
    observed = pd.Series(16.0, index=hours)
    rows = build_station({**STATION, "role": "test"}, observed, forecast(hours))
    assert set(rows["partition"]) == {"test"}
    assert rows["valid_time"].min() == pd.Timestamp("2026-07-01")


def test_report_on_the_hour_wins_and_half_hours_are_ignored(tmp_path):
    path = (tmp_path / "obs.parquet").as_posix()
    connect().execute(f"""
        COPY (SELECT * FROM (VALUES
            ('2026-01-01T09:52:00', 9.0), ('2026-01-01T10:00:00', 10.0),
            ('2026-01-01T11:30:00', 30.0), ('2026-01-01T12:55:00', 13.0)
        ) t("DATE", temperature)) TO '{path}' (FORMAT PARQUET)""")
    observed = load_observations([path])
    assert list(observed) == [10.0, 13.0]
    assert observed.index[1] == pd.Timestamp("2026-01-01 13:00")


def test_station_list_matches_the_audit():
    roles = [s["role"] for s in load_stations()]
    assert (roles.count("train"), roles.count("test")) == (7, 12)

# "Above all, don't lie to yourself."
# — Fyodor Dostoevsky, The Brothers Karamazov, trans. Constance Garnett
