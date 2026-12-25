"""Compare downloaded observations with the hour counts in the Phase 0 audit."""
import sys

from dataset import connect, load_observations
from fetch import RAW, load_stations, years_for


def count_hours(path):
    query = """
        SELECT count(DISTINCT date_trunc('hour', TRY_CAST("DATE" AS TIMESTAMP))),
               max(TRY_CAST("DATE" AS TIMESTAMP))
        FROM read_parquet(?) WHERE TRY_CAST(temperature AS DOUBLE) IS NOT NULL
    """
    return connect().execute(query, [str(path)]).fetchone()


def main():
    failures = 0
    for station in load_stations():
        for year in years_for(station):
            path = RAW / "ghcnh" / f"{station['ghcn_id']}_{year}.parquet"
            expected = int(station[f"h{year}"])
            hours, newest = count_hours(path)
            tolerance = max(24, expected // 100)
            # The 2026 files keep growing, so only a shortfall counts against them.
            ok = hours >= expected - tolerance and (year == 2026 or hours <= expected + tolerance)
            failures += not ok
            matched = len(load_observations([path]))
            print(f"{'ok  ' if ok else 'FAIL'} {station['name']:22} {year} "
                  f"hours={hours} audit={expected} matched={matched} newest={newest}")
    if failures:
        sys.exit(f"{failures} station-years disagree with the audit")


if __name__ == "__main__":
    main()

# "Oft expectation fails, and most oft there
# Where most it promises"
# — William Shakespeare, All's Well That Ends Well, Act II, Scene 1
