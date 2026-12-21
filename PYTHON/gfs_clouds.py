#!/usr/bin/env python3
"""Skylab · tiles de nuvens GFS (0,5°) → Supabase Storage.

Para cada ciclo do GFS (00/06/12/18 UTC) descarrega, por intervalos de bytes (.idx), apenas 4 campos de
cobertura de nuvens nas horas +3 … +72 (de 3 em 3 h):

    LCDC  nuvens baixas   (low cloud layer)
    MCDC  nuvens médias   (middle cloud layer)
    HCDC  nuvens altas    (high cloud layer)
    TCDC  cobertura total (entire atmosphere)

e grava um ficheiro por hora:  <ciclo>/c/<hhh>.bin.gz  (bucket público do Supabase, o mesmo do gfs_tiles.py)
mais o manifesto  clouds.json  (escrito por último: o cliente nunca vê um ciclo incompleto).

Formato do .bin (antes de gzip):
    16 bytes de cabeçalho: "SKC1" · W u16 · H u16 · C u8 (=4) · flags u8 (bit0 = delta por linha) · 6 reservados
    C planos de H×W bytes (0–100 %), ordem: baixas, médias, altas, total.
    Linha 0 = norte (90°N), coluna 0 = 0° de longitude; a coluna W-1 repete a coluna 0 (360°), por isso W = 721 e H = 361.
    Com delta, cada plano guarda a diferença entre colunas vizinhas (módulo 256); o cliente faz a soma acumulada.

É idempotente: se clouds.json já aponta para o ciclo mais recente completo, sai em segundos (FORCE=1 reenvia).
Variáveis: SUPABASE_URL, SUPABASE_SERVICE_KEY, (opcional) SUPABASE_BUCKET=gfs, FORCE=1.
"""
import gzip
import json
import os
import struct
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
import requests

AWS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
STEP = "0p50"                      # 0p25 também existe (4× maior); o cliente acrescenta detalhe por ruído
W, H = 721, 361                    # 360/0,5 + 1 colunas (a última repete a primeira) · 180/0,5 + 1 linhas
HOURS = list(range(3, 73, 3))      # +3 h … +72 h
FIELDS = [                          # (param, texto do nível) — a ordem define os planos
    ("LCDC", "low cloud layer"),
    ("MCDC", "middle cloud layer"),
    ("HCDC", "high cloud layer"),
    ("TCDC", "entire atmosphere"),
]
UA = {"User-Agent": "SkyLab/1.0 (+https://loripori.github.io/SkyLab)"}
SESSION = requests.Session()
SESSION.headers.update(UA)


def log(*a):
    print(*a, flush=True)


def grib_url(run: datetime, hh: int) -> str:
    d = run.strftime("%Y%m%d")
    c = run.strftime("%H")
    return f"{AWS}/gfs.{d}/{c}/atmos/gfs.t{c}z.pgrb2.{STEP}.f{hh:03d}"


def retry(fn, tries=4, wait=3.0):
    last = None
    for i in range(tries):
        try:
            return fn()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(wait * (i + 1))
    raise last


def fetch_idx(url: str):
    r = retry(lambda: SESSION.get(url + ".idx", timeout=60))
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.text


def parse_idx(text: str):
    """linhas 'n:offset:d=AAAAMMDDHH:PARAM:nível:previsão:' → [(offset, param, nível, previsão)]"""
    rows = []
    for ln in text.splitlines():
        p = ln.split(":")
        if len(p) < 6:
            continue
        rows.append((int(p[1]), p[3], p[4], p[5]))
    return rows


def pick_ranges(rows):
    """devolve {índice do campo: (início, fim|None)} — fim = byte anterior ao início da mensagem seguinte"""
    out = {}
    for k, (param, level) in enumerate(FIELDS):
        cands = [i for i, r in enumerate(rows) if r[1] == param and r[2] == level]
        if not cands:
            continue
        # se houver médias e instantâneos, prefere a média (mais estável); senão o primeiro
        avg = [i for i in cands if "ave" in rows[i][3]]
        i = (avg or cands)[0]
        start = rows[i][0]
        nxt = [r[0] for r in rows if r[0] > start]
        out[k] = (start, (min(nxt) - 1) if nxt else None)
    return out


def decode_grib(buf: bytes) -> np.ndarray:
    """1 mensagem GRIB2 → matriz (H0, W0) float32, linha 0 = norte, coluna 0 = 0° E"""
    import eccodes as ec

    with tempfile.NamedTemporaryFile(suffix=".grib2") as f:
        f.write(buf)
        f.flush()
        with open(f.name, "rb") as fh:
            gid = ec.codes_grib_new_from_file(fh)
            if gid is None:
                raise ValueError("GRIB vazio")
            try:
                ni, nj = ec.codes_get(gid, "Ni"), ec.codes_get(gid, "Nj")
                vals = ec.codes_get_values(gid).astype(np.float32).reshape(nj, ni)
                if ec.codes_get(gid, "jScansPositively") == 1:
                    vals = vals[::-1]
                lon0 = ec.codes_get(gid, "longitudeOfFirstGridPointInDegrees")
                if abs(lon0) > 1e-6 and abs(lon0 - 360) > 1e-6:       # grelha a começar noutro meridiano
                    vals = np.roll(vals, -int(round(((lon0 % 360) / 360) * ni)), axis=1)
            finally:
                ec.codes_release(gid)
    return np.nan_to_num(vals, nan=0.0, posinf=0.0, neginf=0.0)


def to_plane(a: np.ndarray) -> np.ndarray:
    """(361,720) % → uint8 (361,721), coluna 360° = coluna 0°"""
    h0, w0 = a.shape
    if (h0, w0) != (H, W - 1):
        raise ValueError(f"grelha inesperada {a.shape}")
    q = np.clip(np.rint(a), 0, 100).astype(np.uint8)
    return np.concatenate([q, q[:, :1]], axis=1)


def pack(planes) -> bytes:
    arr = np.stack(planes)                                           # (4, H, W) uint8
    d = arr.copy()
    d[:, :, 1:] = arr[:, :, 1:] - arr[:, :, :-1]                      # módulo 256 (uint8 dá a volta)
    head = b"SKC1" + struct.pack("<HHBB", W, H, len(planes), 1) + b"\0" * 6
    return gzip.compress(head + d.tobytes(), compresslevel=9, mtime=0)


def build_hour(run: datetime, hh: int):
    url = grib_url(run, hh)
    idx = fetch_idx(url)
    if idx is None:
        raise FileNotFoundError(url)
    ranges = pick_ranges(parse_idx(idx))

    def get(rng):
        start, end = rng
        hdr = {"Range": f"bytes={start}-{end}" if end is not None else f"bytes={start}-"}
        r = retry(lambda: SESSION.get(url, headers=hdr, timeout=120))
        r.raise_for_status()
        return r.content

    planes = [None] * len(FIELDS)
    for k, rng in ranges.items():
        planes[k] = to_plane(decode_grib(get(rng)))
    if planes[3] is None and all(p is not None for p in planes[:3]):  # total em falta: sobreposição aleatória
        lo, me, hi = [p.astype(np.float32) / 100 for p in planes[:3]]
        planes[3] = np.rint((1 - (1 - lo) * (1 - me) * (1 - hi)) * 100).astype(np.uint8)
    if any(p is None for p in planes):
        miss = [FIELDS[k][0] for k, p in enumerate(planes) if p is None]
        raise ValueError(f"f{hh:03d}: campos em falta {miss}")
    return pack(planes)


# ---------- Supabase Storage ----------
class Store:
    def __init__(self):
        self.base = os.environ["SUPABASE_URL"].rstrip("/")
        self.key = os.environ["SUPABASE_SERVICE_KEY"]
        self.bucket = os.environ.get("SUPABASE_BUCKET", "gfs")
        self.h = {"Authorization": f"Bearer {self.key}", "apikey": self.key}

    def public(self, path):
        return f"{self.base}/storage/v1/object/public/{self.bucket}/{path}"

    def get_json(self, path):
        r = SESSION.get(self.public(path) + f"?t={int(time.time())}", timeout=30)
        return r.json() if r.status_code == 200 else None

    def put(self, path, data: bytes, ctype="application/octet-stream"):
        url = f"{self.base}/storage/v1/object/{self.bucket}/{path}"
        h = {**self.h, "Content-Type": ctype, "x-upsert": "true", "Cache-Control": "max-age=300"}
        r = retry(lambda: SESSION.post(url, headers=h, data=data, timeout=120))
        r.raise_for_status()

    def prune(self, keep_run: str):
        """apaga <ciclo>/c/* de ciclos antigos (não toca em mais nada do bucket)"""
        r = SESSION.post(f"{self.base}/storage/v1/object/list/{self.bucket}", headers=self.h,
                         json={"prefix": "", "limit": 200}, timeout=30)
        if r.status_code != 200:
            return
        for it in r.json():
            run = it.get("name", "")
            if len(run) != 10 or not run.isdigit() or run == keep_run:
                continue
            lr = SESSION.post(f"{self.base}/storage/v1/object/list/{self.bucket}", headers=self.h,
                              json={"prefix": f"{run}/c", "limit": 200}, timeout=30)
            names = [f"{run}/c/{x['name']}" for x in (lr.json() if lr.status_code == 200 else []) if x.get("name")]
            if names:
                SESSION.delete(f"{self.base}/storage/v1/object/{self.bucket}", headers=self.h,
                               json={"prefixes": names}, timeout=30)
                log(f"prune {run}: {len(names)} ficheiros")


def latest_run(now: datetime):
    """ciclo mais recente cujo f072 já existe na AWS"""
    t = now.replace(minute=0, second=0, microsecond=0)
    t -= timedelta(hours=t.hour % 6)
    for _ in range(6):
        if fetch_idx(grib_url(t, HOURS[-1])) is not None:
            return t
        t -= timedelta(hours=6)
    return None


def main():
    store = Store()
    run = latest_run(datetime.now(timezone.utc))
    if run is None:
        log("nenhum ciclo completo disponível ainda")
        return 0
    tag = run.strftime("%Y%m%d%H")
    cur = store.get_json("clouds.json")
    if cur and cur.get("run") == tag and os.environ.get("FORCE") != "1":
        log(f"ciclo {tag} já guardado")
        return 0
    log(f"a construir nuvens do ciclo {tag}")
    t0 = time.time()

    def work(hh):
        data = build_hour(run, hh)
        store.put(f"{tag}/c/{hh:03d}.bin.gz", data)
        return hh, len(data)

    with ThreadPoolExecutor(max_workers=4) as ex:
        res = list(ex.map(work, HOURS))
    log("horas:", ", ".join(f"f{h:03d}={n // 1024}k" for h, n in res))
    manifest = {"v": 1, "run": tag, "issued": int(run.timestamp() * 1000), "w": W, "h": H, "step": 0.5,
                "hours": HOURS, "ts": int(time.time() * 1000)}
    store.put("clouds.json", json.dumps(manifest).encode(), "application/json")
    store.prune(tag)
    log(f"feito em {time.time() - t0:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())

# "Twice two makes four seems to me simply a piece of insolence. Twice two makes four is a pert coxcomb
#  who stands with arms akimbo barring your path and spitting."
# — Fyodor Dostoevsky, Notes from Underground, Part I (trans. Constance Garnett; wording varies between translations)
