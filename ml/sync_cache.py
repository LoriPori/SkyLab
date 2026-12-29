"""Push/pull the git-ignored training inputs to Supabase Storage (prefix ml/).

GitHub runners do not have the local ml/data folder, so the raw inputs and the
normals table are kept in the `gfs` bucket under `ml/cache/inputs.tar.gz`
(same secrets as forecast.yml; FC_LOCAL_DIR for local runs):

  data/raw/ghcnh             GHCNh parquet for every station
  data/raw_2a/openmeteo      previous-runs archive (75 files, 25 stations x 3)
  data/raw_2a/iem            IEM ASOS LPPT parquet
  data/normals.parquet       hourly normals (25 stations)

The frozen C4 boosters (artifacts_2a/c4_lead{1,2}.txt) are tracked in git and
sha256-pinned in artifacts_2a/recipe.json, so they are not part of this cache.

The bulky raw downloads (including the 78 ERA5-Land span JSONs, ~110 MB) are
kept in a SEPARATE seed-resume tarball `ml/cache/seed_inputs.tar.gz` so weekly
runs do not download them, while a failed or interrupted seed resumes from what
was already fetched instead of waiting on the hourly quota again.

Usage (from ml/):
  uv run python sync_cache.py push      # pack working tree -> inputs.tar.gz
  uv run python sync_cache.py pull      # unpack inputs.tar.gz into ml/
  uv run python sync_cache.py push-seed # pack raw downloads -> seed_inputs.tar.gz
  uv run python sync_cache.py pull-seed # unpack seed_inputs.tar.gz into ml/

The Phase 2c/2d development scores also need `data/raw/openmeteo` (19 GFS
previous-runs JSONs, 3.7 MB tar.gz). It lives in its own tiny tarball
`ml/cache/dev_inputs.tar.gz` (`push-dev` / `pull-dev`) so the main inputs
tarball stays under the Supabase Storage object-size limit.
"""
from __future__ import annotations

import io
import sys
import tarfile
from pathlib import Path, PurePosixPath

from publish import store_for

ROOT = Path(__file__).parent
CACHE_KEY = "cache/inputs.tar.gz"
CACHE_SEED_KEY = "cache/seed_inputs.tar.gz"
ITEMS = [
    "data/raw/ghcnh",
    "data/raw_2a/openmeteo",
    "data/raw_2a/iem",
    "data/normals.parquet",
]
DEV_KEY = "cache/dev_inputs.tar.gz"
DEV_ITEMS = ["data/raw/openmeteo"]
SEED_ITEMS = [
    "data/raw/ghcnh",
    "data/raw_2a/openmeteo",
    "data/raw_2a/iem",
    "data/raw_2a/era5_land",
]


def pack(root=ROOT, items=ITEMS):
    """Tar.gz bytes of every existing item, with paths relative to `root`."""
    root = Path(root)
    buffer = io.BytesIO()
    count = 0
    with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
        for item in items:
            base = root / item
            if base.is_file():
                paths = [base]
            elif base.is_dir():
                paths = sorted(p for p in base.rglob("*") if p.is_file())
            else:
                continue
            for path in paths:
                arcname = path.relative_to(root).as_posix()
                tar.add(path, arcname=arcname, recursive=False)
                count += 1
    return buffer.getvalue(), count


def unpack(data, root=ROOT, items=ITEMS):
    """Extract a cache tarball into `root`; returns the extracted relative paths."""
    root = Path(root).resolve()
    extracted = []
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for member in tar.getmembers():
            if not member.isfile():
                continue
            name = PurePosixPath(member.name)
            if name.is_absolute() or ".." in name.parts:
                raise ValueError(f"unsafe cache member: {member.name!r}")
            text = name.as_posix()
            if not any(text == item or text.startswith(item + "/") for item in items):
                continue
            target = (root / text).resolve()
            if root not in target.parents:
                raise ValueError(f"cache member escapes root: {member.name!r}")
            target.parent.mkdir(parents=True, exist_ok=True)
            source = tar.extractfile(member)
            target.write_bytes(source.read())
            extracted.append(text)
    return extracted


def main():
    action = sys.argv[1] if len(sys.argv) > 1 else "pull"
    store = store_for("ml")
    if action in ("push", "pull"):
        key, items = CACHE_KEY, ITEMS
    elif action in ("push-seed", "pull-seed"):
        key, items = CACHE_SEED_KEY, SEED_ITEMS
    elif action in ("push-dev", "pull-dev"):
        key, items = DEV_KEY, DEV_ITEMS
    else:
        raise SystemExit(f"unknown action {action!r} "
                         "(use push, pull, push-seed, pull-seed, push-dev or pull-dev)")
    if action.startswith("push"):
        data, count = pack(items=items)
        if not count:
            print(f"nothing to push for {key}")
            return
        store.put(key, data, content_type="application/gzip",
                  cache="3600", upsert=True)
        print(f"pushed {key}: {count} files, {len(data) / 1e6:.1f} MB")
    else:
        data = store.get(key)
        if not data:
            if action == "pull-seed":
                print(f"{key} not found; starting with an empty seed cache")
                return
            raise SystemExit(
                f"{key} not found in the ml/ store; run `sync_cache.py push` "
                "locally with credentials, or dispatch the workflow with seed_cache=true")
        names = unpack(data, items=items)
        print(f"pulled {key}: {len(names)} files, {len(data) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
