"""Storage for the daily forecast files.

Uses the same Supabase bucket and secrets as PYTHON/gfs_tiles.py
(SUPABASE_URL, SUPABASE_SERVICE_KEY) under the FC_PREFIX prefix (default
"fc"). FC_LOCAL_DIR points the store at a folder instead, for tests and dry
runs; the directory layout is the same either way:

    fc/latest.json            most recent forecast batch
    fc/scores.json            rolling 30-day verification
    fc/history/<date>.json    one immutable file per issue day
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

BUCKET = os.environ.get("SUPABASE_BUCKET", "gfs")
PREFIX = os.environ.get("FC_PREFIX", "fc").strip("/")
USER_AGENT = "SkyLab-Forecast/1.0 (+https://loripori.github.io/SkyLab)"


class StorageError(RuntimeError):
    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


class SupabaseStore:
    """Minimal Storage client: put, get (public URL) and list."""

    def __init__(self, url, key, bucket=BUCKET, prefix=PREFIX):
        self.url = url.rstrip("/")
        self.key = key
        self.bucket = bucket
        self.prefix = prefix.strip("/")

    def _path(self, key):
        return f"{self.prefix}/{key}".strip("/")

    def _request(self, method, path, body=None, content_type=None, extra=None):
        headers = {"Authorization": "Bearer " + self.key, "apikey": self.key,
                   "User-Agent": USER_AGENT}
        if content_type:
            headers["Content-Type"] = content_type
        headers.update(extra or {})
        last = None
        for attempt in range(4):
            request = urllib.request.Request(self.url + path, data=body,
                                             headers=headers, method=method)
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    return response.read()
            except urllib.error.HTTPError as error:
                if error.code < 500 and error.code != 429:
                    raise StorageError(
                        f"Supabase {method} {path}: HTTP {error.code} "
                        f"{error.read()[:200]!r}", error.code) from error
                last = error
            except Exception as error:  # network errors are retried
                last = error
            time.sleep(2 * (attempt + 1))
        raise StorageError(f"Supabase {method} {path}: {last}")

    def put(self, key, data, content_type="application/json", cache="300", upsert=True):
        headers = {"cache-control": f"max-age={cache}",
                   "x-upsert": "true" if upsert else "false"}
        self._request("POST", f"/storage/v1/object/{self.bucket}/{self._path(key)}",
                      data, content_type, headers)

    def get(self, key):
        url = (f"{self.url}/storage/v1/object/public/{self.bucket}/"
               f"{self._path(key)}")
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code in (400, 404):
                return None
            raise StorageError(f"Supabase GET {key}: HTTP {error.code}",
                               error.code) from error

    def ls(self, prefix=""):
        path = self._path(prefix)
        body = json.dumps({"prefix": path, "limit": 1000, "offset": 0}).encode()
        raw = self._request("POST", f"/storage/v1/object/list/{self.bucket}",
                            body, "application/json")
        return [item["name"] for item in json.loads(raw or b"[]")
                if item.get("id") and item.get("name")]


class LocalStore:
    """Folder-backed store with the same key layout, for tests and dry runs."""

    def __init__(self, root):
        self.root = Path(root)

    def put(self, key, data, content_type="application/json", cache="300", upsert=True):
        path = self.root / key
        if not upsert and path.exists():
            raise StorageError(f"{key} already exists", 409)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def get(self, key):
        path = self.root / key
        return path.read_bytes() if path.is_file() else None

    def ls(self, prefix=""):
        folder = self.root / prefix if prefix else self.root
        if not folder.is_dir():
            return []
        return sorted(p.name for p in folder.iterdir() if p.is_file())


def store_from_env():
    local = os.environ.get("FC_LOCAL_DIR")
    if local:
        return LocalStore(local)
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SystemExit(
            "Set SUPABASE_URL and SUPABASE_SERVICE_KEY, or FC_LOCAL_DIR for a "
            "local run.")
    return SupabaseStore(url, key)


def store_for(prefix):
    """Store rooted at `prefix` in the same bucket (e.g. "ipma", "ml").

    Same environment contract as store_from_env(): FC_LOCAL_DIR for local runs
    (files land under <FC_LOCAL_DIR>/<prefix>/...), otherwise the Supabase
    bucket with the given prefix.
    """
    prefix = prefix.strip("/")
    local = os.environ.get("FC_LOCAL_DIR")
    if local:
        return LocalStore(Path(local) / prefix)
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SystemExit(
            "Set SUPABASE_URL and SUPABASE_SERVICE_KEY, or FC_LOCAL_DIR for a "
            "local run.")
    return SupabaseStore(url, key, prefix=prefix)

# "How poor are they that have not patience!"
# — William Shakespeare, Othello, Act II, Scene 3
