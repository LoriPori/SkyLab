"""Push/pull the git-ignored training inputs to Supabase Storage (prefix ml/).

GitHub runners do not have the local ml/data folder, so the raw inputs and the
normals table are kept in the `gfs` bucket under `ml/cache/inputs.tar.gz`
(same secrets as forecast.yml; FC_LOCAL_DIR for local runs):

  data/raw/ghcnh             GHCNh parquet for every station
  data/raw_2a/openmeteo      previous-runs archive (75 files, 25 stations x 3)
  data/raw_2a/iem            IEM ASOS LPPT parquet
  data/normals.parquet       hourly normals (25 stations)
  artifacts_2a/c4_lead1.txt  frozen C4 boosters (git-ignored)
  artifacts_2a/c4_lead2.txt

Usage (from ml/):
  uv run python sync_cache.py push   # pack working tree -> ml/cache/inputs.tar.gz
  uv run python sync_cache.py pull   # unpack ml/cache/inputs.tar.gz into ml/
"""
from __future__ import annotations

import io
import sys
import tarfile
from pathlib import Path, PurePosixPath

from publish import store_for

ROOT = Path(__file__).parent
CACHE_KEY = "cache/inputs.tar.gz"
ITEMS = [
    "data/raw/ghcnh",
    "data/raw_2a/openmeteo",
    "data/raw_2a/iem",
    "data/normals.parquet",
    "artifacts_2a/c4_lead1.txt",
    "artifacts_2a/c4_lead2.txt",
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
    if action == "push":
        data, count = pack()
        store.put(CACHE_KEY, data, content_type="application/gzip",
                  cache="3600", upsert=True)
        print(f"pushed {CACHE_KEY}: {count} files, {len(data) / 1e6:.1f} MB")
    elif action == "pull":
        data = store.get(CACHE_KEY)
        if not data:
            raise SystemExit(
                f"{CACHE_KEY} not found in the ml/ store; run `sync_cache.py push` "
                "locally with credentials, or dispatch the workflow with seed_cache=true")
        names = unpack(data)
        print(f"pulled {CACHE_KEY}: {len(names)} files, {len(data) / 1e6:.1f} MB")
    else:
        raise SystemExit(f"unknown action {action!r} (use push or pull)")


if __name__ == "__main__":
    main()
