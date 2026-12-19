#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Skylab · gfs_tiles.py  (v2)
NOAA/NCEP GFS 0,25° → tiles binários compactos → Supabase Storage

Corre no GitHub Actions (.github/workflows/gfs-tiles.yml), várias vezes por ciclo (o script é idempotente).

PARTE 1 — "v1" (INALTERADA, é o que o site usa hoje): análise f000, 3 ficheiros globais 1440×721
  wind.bin.gz (u,v 10 m) · temp.bin.gz (2 m) · pmsl.bin.gz — formato headerless, manifest {"v":1,...}.

PARTE 2 — "atmos" (NOVA, bloco aditivo `atmos` no mesmo manifest; clientes antigos ignoram-no):
  · mapas por hora   m<HHH>_<wind|temp|pmsl>   f006…f072, ficheiros globais (wind/temp 0,5°, pmsl 0,75°)
  · perfis           p_r<R>c<C>   tiles regionais 30°×30° a 1,0° (halo de 1 célula), 13 horas (f000…f072 de 6 em 6 h),
                                   superfície + 7 níveis (925/850/700/500/400/300/200 hPa) × T,Q,U,V,ω,Z
  · histórico        h_r<R>c<C>   mesmos tiles, 16 análises (as últimas 90 h, de 6 em 6 h), só T,Q,U,V,ω
  Chaves no Supabase: <ciclo>/a/<nome>.bin.gz   ·   URL do site: /gfs/a/<ciclo>/<nome>.bin

══════════ CONTRATO DO FICHEIRO "SLA2" (antes do gzip; little-endian) ══════════
  off  tam  campo
   0    4   magic  "SLA2"
   4    1   versão (2)
   5    1   tipo: 1 = mapa, 2 = perfil, 3 = histórico
   6    2   reservado (0)
   8    4   payloadBytes (bytes de dados a seguir ao cabeçalho, já descomprimidos)
  12    4   ciclo AAAAMMDDHH (uint32)
  16    4   lat0 (float32, latitude da 1.ª linha)      linhas sul→norte
  20    4   lon0 (float32, longitude da 1.ª coluna; pode ser < 0 ou ≥ 360: o cliente faz módulo 360)
  24    4   passo da grelha em graus (float32)
  28    2   nx    30  2  ny    32  2  nt    34  2  nplanes
  36   2·nt  horas (int16): previsão = horas desde o ciclo; histórico = horas relativas (−90…0)
  ..   12·nplanes  tabela de planos: uint8 id da variável · uint8 0 · uint16 nível hPa (0 = superfície) · float32 sc · float32 off
  dados: [t][plano][linha][coluna], uint16, CADA LINHA em delta  d[0]=q[0], d[i]=(q[i]-q[i-1]) mod 65536
  valor real = q/sc − off
  Verificação (nos dois lados): nx·ny·nt·nplanes·2 == payloadBytes  e  tamanho total == 36+2·nt+12·nplanes+payloadBytes.
  O ficheiro inteiro (cabeçalho + dados) segue em gzip "cru" (o worker não põe Content-Encoding).
  Ids de variável: T=1 Q=2 U=3 V=4 W=5 Z=6 · T2=10 TD2=11 PS=12 U10=13 V10=14 CAPE=15 PWAT=16 PMSL=17
  Unidades: T,T2,TD2 °C · Q g/kg · U,V,U10,V10 m/s · W (ω) Pa/s · Z gpm · PS,PMSL hPa · CAPE J/kg · PWAT mm
  Quantização FIXA por (variável, nível): nunca depende dos dados do tile (permite reaproveitar o histórico sem perdas).

Variáveis de ambiente:
  SUPABASE_URL, SUPABASE_SERVICE_KEY  (secrets do GitHub) · SUPABASE_BUCKET (opcional, "gfs")
  FORCE=1        reenvia tudo, mesmo que o ciclo já esteja guardado
  ATMOS=0        desliga a parte nova (fica só o v1)
  OUT_DIR=…      modo local: usa uma pasta em vez do Supabase (simula o bucket: manifest, histórico, limpeza)
  SYNTHETIC=1    (só testes) dados inventados em vez do NOAA; GFS_NOW=AAAA-MM-DDTHH:MM fixa a "hora actual"
Código de saída: 0 = tudo bem · 1 = falhou o v1 · 2 = v1 publicado mas a parte atmos falhou (o job fica vermelho).
"""
import gzip
import json
import os
import struct
import sys
import tempfile
import time
import datetime as dt
import urllib.error
import urllib.request
from collections import namedtuple
from concurrent.futures import ThreadPoolExecutor

import numpy as np

W, H, ST = 1440, 721, 0.25
NOAA = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
UA = "SkyLab-tiles/2.0 (+https://loripori.github.io/SkyLab)"
KEEP_RUNS = 3

# ───────────────────────── v1 (inalterado) ─────────────────────────
# (variável, nível) do .idx  →  nome interno
WANT = {
    ("UGRD", "10 m above ground"): "u",
    ("VGRD", "10 m above ground"): "v",
    ("TMP", "2 m above ground"): "t",
    ("PRMSL", "mean sea level"): "p",
}
FIELDS = {
    "wind": dict(file="wind.bin", planes=2, off=128.0, sc=100.0),
    "temp": dict(file="temp.bin", planes=1, off=100.0, sc=100.0),
    "pmsl": dict(file="pmsl.bin", planes=1, off=-800.0, sc=100.0),
}


def log(*a):
    print("[gfs]", *a, flush=True)


# ───────────────────────── rede ─────────────────────────
def http(url, rng=None, tries=4):
    last = None
    for n in range(tries):
        try:
            h = {"User-Agent": UA}
            if rng:
                h["Range"] = rng
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):      # o S3 público devolve 403 para chaves que não existem
                raise
            last = e
        except Exception as e:            # noqa: BLE001
            last = e
        time.sleep(2 * (n + 1))
    raise last


def cycle_urls(c, fh=0):
    ymd, hh = c.strftime("%Y%m%d"), c.strftime("%H")
    base = f"{NOAA}/gfs.{ymd}/{hh}/atmos/gfs.t{hh}z.pgrb2.0p25.f{fh:03d}"
    return base, base + ".idx"


def idx_rows(txt):
    rows = []
    for line in txt.splitlines():
        p = line.split(":")
        if len(p) >= 6:
            rows.append((int(p[1]), p[3], p[4], p[5]))
    return rows


def parse_idx(txt):
    rows = idx_rows(txt)
    out = {}
    for i, (off, var, lev, ft) in enumerate(rows):
        k = WANT.get((var, lev))
        if k and ft.startswith("anl") and k not in out:
            end = rows[i + 1][0] - 1 if i + 1 < len(rows) else None
            out[k] = (off, end)
    miss = [k for k in "uvtp" if k not in out]
    if miss:
        raise RuntimeError(f"campos em falta no .idx: {miss}")
    return out


def base_cycle(now):
    base = (now - dt.timedelta(hours=3, minutes=30)).replace(minute=0, second=0, microsecond=0)
    return base.replace(hour=base.hour - base.hour % 6)


def find_cycle(now):
    base = base_cycle(now)
    for n in range(6):                                   # o ciclo só aparece ~3,5–5 h depois da hora nominal
        c = base - dt.timedelta(hours=6 * n)
        grib, idx = cycle_urls(c)
        try:
            return c, grib, parse_idx(http(idx).decode("utf-8", "replace"))
        except urllib.error.HTTPError:
            log("ciclo", c.strftime("%Y%m%d %HZ"), "ainda não publicado")
        except RuntimeError as e:
            log("ciclo", c.strftime("%Y%m%d %HZ"), str(e))
    raise SystemExit("nenhum ciclo GFS disponível")


# ───────────────────────── descodificação ─────────────────────────
def to_grid(msg, allow_nan=False):
    """Mensagem GRIB → array (H, W): linha 0 = 90°S, coluna 0 = 0°E. allow_nan: mantém NaN (campos por nível, abaixo do solo)."""
    a = np.ma.filled(msg.values.astype("float64"), np.nan)
    if a.shape != (H, W):
        raise RuntimeError(f"grelha inesperada {a.shape}, esperava {(H, W)}")
    if int(msg["jScansPositively"]) == 0:                # GFS vem norte→sul; queremos sul→norte
        a = a[::-1]
    lon1 = float(msg["longitudeOfFirstGridPointInDegrees"])
    sh = int(round(((0.0 - lon1) % 360.0) / ST)) % W
    if sh:
        a = np.roll(a, -sh, axis=1)
    if allow_nan:
        return a.astype("float32")
    bad = int(np.isnan(a).sum())
    if bad:
        if bad > W * H * 0.001:
            raise RuntimeError(f"{bad} valores em falta")
        m = np.nanmean(a, axis=1, keepdims=True)
        a = np.where(np.isnan(a), m, a)
    return a


def read_fields(grib_url, ranges):
    import pygrib
    fd, path = tempfile.mkstemp(suffix=".grb2")
    os.close(fd)
    order = []
    try:
        with open(path, "wb") as f:
            for k, (a, b) in ranges.items():
                rng = f"bytes={a}-{b}" if b is not None else f"bytes={a}-"
                f.write(http(grib_url, rng))
                order.append(k)
        out = {}
        g = pygrib.open(path)
        for k, msg in zip(order, g):
            out[k] = to_grid(msg)
        g.close()
        if len(out) != 4:
            raise RuntimeError("mensagens GRIB a menos")
        return out
    finally:
        os.unlink(path)


# ───────────────────────── codificação v1 ─────────────────────────
def quant(a, off, sc):
    q = np.rint((a + off) * sc)
    if q.min() < 0 or q.max() > 65535:
        raise RuntimeError(f"valores fora da gama de quantização ({a.min():.2f}…{a.max():.2f})")
    return q.astype(np.uint16)


def delta_rows(q):
    d = q.copy()
    d[:, 1:] = ((q[:, 1:].astype(np.int32) - q[:, :-1].astype(np.int32)) & 0xFFFF).astype(np.uint16)
    return d


def encode(planes, off, sc):
    raw = b"".join(delta_rows(quant(p, off, sc)).astype("<u2").tobytes() for p in planes)
    return gzip.compress(raw, compresslevel=9, mtime=0)


def decode(gz, n_planes, off, sc):
    q = np.frombuffer(gzip.decompress(gz), dtype="<u2").reshape(n_planes, H, W).astype(np.uint64)
    return [((np.cumsum(q[k], axis=1) & 0xFFFF).astype(np.float64) / sc) - off for k in range(n_planes)]


def sanity(u, v, t, p):
    sp = np.hypot(u, v)
    checks = [
        (sp.max() < 150, f"vento máx {sp.max():.1f} m/s"),
        (sp.mean() > 1.5, f"vento médio {sp.mean():.2f} m/s"),
        (-95 < t.min() and t.max() < 65, f"temperatura {t.min():.1f}…{t.max():.1f} °C"),
        (-30 < t.mean() < 30, f"temperatura média {t.mean():.1f} °C"),
        (850 < p.min() and p.max() < 1090, f"pressão {p.min():.1f}…{p.max():.1f} hPa"),
        (990 < p.mean() < 1030, f"pressão média {p.mean():.1f} hPa"),
    ]
    for ok, txt in checks:
        log(("ok  " if ok else "ERRO"), txt)
    if not all(ok for ok, _ in checks):
        raise RuntimeError("verificação de sanidade falhou: não publico estes dados")


def build(fields, run_dt):
    u, v = fields["u"], fields["v"]
    t, p = fields["t"] - 273.15, fields["p"] / 100.0
    sanity(u, v, t, p)
    src = {"wind": [u, v], "temp": [t], "pmsl": [p]}
    files = {}
    for name, d in FIELDS.items():
        gz = encode(src[name], d["off"], d["sc"])
        back = decode(gz, d["planes"], d["off"], d["sc"])
        err = max(float(np.abs(b - o).max()) for b, o in zip(back, src[name]))
        if err > 0.6 / d["sc"]:
            raise RuntimeError(f"{name}: erro de ida-e-volta {err} > {0.6 / d['sc']}")
        files[name] = gz
        log(f"{name}: {len(gz) / 1024:.0f} KB (erro máx {err:.5f})")
    run = run_dt.strftime("%Y%m%d%H")
    man = {
        "v": 1, "run": run, "ts": int(run_dt.replace(tzinfo=dt.timezone.utc).timestamp() * 1000),
        "issued": int(time.time() * 1000), "w": W, "h": H, "st": ST, "lat0": -90, "lon0": 0,
        "src": "NOAA/NCEP GFS 0.25°",
    }
    for name, d in FIELDS.items():
        man[name] = {"f": d["file"], "planes": d["planes"], "off": d["off"], "sc": d["sc"]}
    return run, files, man


# ═════════════════════════ ATMOS (novo) ═════════════════════════
Plane = namedtuple("Plane", "key code level off sc")

LEVELS = [925, 850, 700, 500, 400, 300, 200]
HOURS = list(range(0, 73, 6))                 # f000…f072
HIST_N = 17                                   # análises no histórico (96 h + análise atual)
RES, TILE, HALO = 1, 30, 1                    # grelha de perfis: 1,0° · tiles 30°×30° · halo de 1 célula
NLAT, NLON = 181, 360
NTR, NTC = 180 // TILE, 360 // TILE           # 6 × 12 tiles
FH_LAST = HOURS[-1]
VARID = {"T": 1, "Q": 2, "U": 3, "V": 4, "W": 5, "Z": 6,
         "T2": 10, "TD2": 11, "PS": 12, "U10": 13, "V10": 14, "CAPE": 15, "PWAT": 16, "PMSL": 17}
LVAR = [("T", "TMP"), ("Q", "SPFH"), ("U", "UGRD"), ("V", "VGRD"), ("W", "VVEL"), ("Z", "HGT")]
# (código, nome no .idx, nível no .idx, off, sc)
SURF = [("T2", "TMP", "2 m above ground", 100, 100), ("TD2", "DPT", "2 m above ground", 100, 100),
        ("PS", "PRES", "surface", 0, 50), ("U10", "UGRD", "10 m above ground", 200, 100),
        ("V10", "VGRD", "10 m above ground", 200, 100), ("CAPE", "CAPE", "surface", 0, 8),
        ("PWAT", "PWAT", "entire atmosphere (considered as a single layer)", 0, 500)]
LQ = {"T": (100, 100), "U": (200, 100), "V": (200, 100), "W": (50, 1000), "Z": (500, 4)}   # off, sc


def lvl_scale(code, lev):
    if code == "Q":                                   # g/kg: resolução 1 mg/kg em baixo, 0,1 mg/kg a 400 hPa e acima
        return (0, 1000 if lev >= 500 else 10000)
    return LQ[code]


def make_planes():
    pl = [Plane(k, k, 0, off, sc) for k, _, _, off, sc in SURF]
    for lev in LEVELS:
        for code, _ in LVAR:
            off, sc = lvl_scale(code, lev)
            pl.append(Plane(f"{code}{lev}", code, lev, off, sc))
    return pl


PROFILE_PLANES = make_planes()
HIST_IDX = [i for i, p in enumerate(PROFILE_PLANES) if p.level > 0 and p.code in "TQUVW"]
HIST_PLANES = [PROFILE_PLANES[i] for i in HIST_IDX]
MAP_PLANES = {
    "wind": [Plane("U10", "U10", 0, 128, 100), Plane("V10", "V10", 0, 128, 100)],
    "temp": [Plane("T2", "T2", 0, 100, 100)],
    "pmsl": [Plane("PMSL", "PMSL", 0, -800, 100)],
}
MAP_STRIDE = {"wind": 2, "temp": 2, "pmsl": 3}   # 0,5° · 0,5° · 0,75°


def atmos_want(keys=None):
    w = {("PRMSL", "mean sea level"): "PMSL"}
    for k, var, lev, _, _ in SURF:
        w[(var, lev)] = k
    for lev in LEVELS:
        for code, var in LVAR:
            w[(var, f"{lev} mb")] = f"{code}{lev}"
    return {k: v for k, v in w.items() if keys is None or v in keys}


def pick(rows, want, fh):
    tag = "anl" if fh == 0 else f"{fh} hour fcst"
    out = {}
    for i, (off, var, lev, ft) in enumerate(rows):
        k = want.get((var, lev))
        if k and ft.startswith(tag) and k not in out:
            out[k] = (off, rows[i + 1][0] - 1 if i + 1 < len(rows) else None)
    miss = sorted(set(want.values()) - set(out))
    if miss:
        raise RuntimeError(f"f{fh:03d}: campos em falta no .idx: {miss}")
    return out


def convert(code, a):
    if code in ("T", "T2", "TD2"):
        return a - 273.15
    if code == "Q":
        return a * 1000.0
    if code in ("PS", "PMSL"):
        return a / 100.0
    return a


class NoaaSrc:
    """Campos GFS 0,25° em unidades GRIB (K, Pa, kg/kg…) → {chave: float32 (721,1440), NaN permitido nos níveis}."""

    def __init__(self):
        self._idx = {}

    def find(self, now, fh):
        base = base_cycle(now)
        for n in range(8):
            c = base - dt.timedelta(hours=6 * n)
            try:
                self._rows(c, fh)
                return c
            except urllib.error.HTTPError:
                log("ciclo", c.strftime("%Y%m%d %HZ"), f"f{fh:03d} ainda não publicado")
        raise RuntimeError(f"nenhum ciclo GFS com f{fh:03d} disponível")

    def _rows(self, c, fh):
        k = (c, fh)
        if k not in self._idx:
            self._idx[k] = idx_rows(http(cycle_urls(c, fh)[1]).decode("utf-8", "replace"))
        return self._idx[k]

    def hour(self, c, fh, keys=None):
        import pygrib
        want = atmos_want(keys)
        ranges = pick(self._rows(c, fh), want, fh)
        grib = cycle_urls(c, fh)[0]
        items = sorted(ranges.items(), key=lambda kv: kv[1][0])
        groups = []                                       # junta mensagens contíguas num só pedido
        for k, (a, b) in items:
            if groups and groups[-1][1] is not None and groups[-1][1] + 1 == a:
                groups[-1][1] = b
                groups[-1][2].append(k)
            else:
                groups.append([a, b, [k]])

        def get(g):
            return http(grib, f"bytes={g[0]}-{g[1]}" if g[1] is not None else f"bytes={g[0]}-")

        with ThreadPoolExecutor(6) as ex:
            blobs = list(ex.map(get, groups))
        order = [k for g in groups for k in g[2]]
        lev_of = {v: lv for (var, lvs), v in want.items() for lv in [int(lvs.split()[0]) if lvs.endswith(" mb") else 0]}
        fd, path = tempfile.mkstemp(suffix=".grb2")
        os.close(fd)
        try:
            with open(path, "wb") as f:
                for b in blobs:
                    f.write(b)
            out = {}
            g = pygrib.open(path)
            for k, msg in zip(order, g):
                if lev_of.get(k) and int(msg.level) != lev_of[k]:
                    raise RuntimeError(f"{k}: nível {msg.level} ≠ {lev_of[k]} (ordem das mensagens GRIB trocada)")
                out[k] = to_grid(msg, allow_nan=lev_of.get(k, 0) > 0)
            g.close()
            if len(out) != len(order):
                raise RuntimeError("mensagens GRIB a menos")
            return out
        finally:
            os.unlink(path)


class SynthSrc:
    """SÓ PARA TESTES (SYNTHETIC=1): campos suaves e inventados, determinísticos pelo instante de validade."""
    ZSTD = {925: 762, 850: 1457, 700: 3012, 500: 5574, 400: 7185, 300: 9164, 200: 11784}

    def find(self, now, fh):
        return base_cycle(now) - dt.timedelta(hours=6)

    def hour(self, c, fh, keys=None):
        valid_h = (c - dt.datetime(2026, 1, 1)).total_seconds() / 3600.0 + fh
        la = np.radians(np.linspace(-90, 90, H))[:, None]
        lo = np.radians(np.arange(W) * ST)[None, :] + valid_h * 0.02
        cl = np.cos(la) * np.ones_like(lo)
        sl = np.sin(la) * np.ones_like(lo)
        mountain = (np.degrees(la) > 25) & (np.degrees(la) < 40) & (np.degrees(lo) % 360 > 80) & (np.degrees(lo) % 360 < 100)
        ps = np.where(mountain, 60000.0, 101300.0 + 800 * np.sin(2 * lo) * cl)
        t2 = 273.15 + 28 * cl ** 1.5 - 8 + 3 * np.sin(3 * lo) * cl + np.where(mountain, -18, 0)
        f = {"T2": t2, "TD2": t2 - 5 - 3 * (1 - cl), "PS": ps, "U10": 8 * np.sin(2 * la) * cl + 3 * np.cos(lo),
             "V10": 5 * np.sin(3 * lo) * cl, "CAPE": 900 * np.clip(cl, 0, 1) ** 3 * (1 + np.sin(2 * lo)),
             "PWAT": 35 * cl ** 2 + 2, "PMSL": 101300.0 + 2200 * np.sin(la * 2 + lo) * cl}
        for lev, z in self.ZSTD.items():
            f[f"Z{lev}"] = z + 60 * sl * cl + 30 * np.cos(2 * lo) * cl - 40 * (1 - cl)
            f[f"T{lev}"] = t2 - 6.5e-3 * z - 2 * np.cos(3 * lo)
            f[f"Q{lev}"] = (0.012 * np.exp(-z / 2500.0) * cl ** 2 + 1e-5)
            f[f"U{lev}"] = (10 + z / 400.0) * np.sin(2 * la) * cl + 4 * np.cos(2 * lo)
            f[f"V{lev}"] = 6 * np.sin(3 * lo + la) * cl
            f[f"W{lev}"] = 0.4 * np.sin(4 * la) * np.cos(3 * lo)
        out = {}
        for k, a in f.items():
            if keys is not None and k not in keys:
                continue
            a = np.array(a, dtype="float32")
            lv = int(k[1:]) if k[0] in "TQUVWZ" and k[1:].isdigit() else 0
            if lv:
                a[mountain & (lv > 600)] = np.nan            # abaixo do solo → NaN (testa o preenchimento vertical)
            out[k] = a
        return out


# ─────────── helpers numéricos ───────────
def clean2d(a, key, tol=0.001):
    bad = int(np.isnan(a).sum())
    if not bad:
        return a
    if bad > a.size * tol:
        raise RuntimeError(f"{key}: {bad} valores em falta")
    m = np.nanmean(a, axis=1, keepdims=True)
    return np.where(np.isnan(a), m, a)


def vfill(S):
    """Abaixo do solo os níveis vêm em falta: copia o valor do nível válido imediatamente acima (o cliente mascara com PS)."""
    for code, _ in LVAR:
        for i in range(len(LEVELS) - 2, -1, -1):
            a, b = S[f"{code}{LEVELS[i]}"], S[f"{code}{LEVELS[i + 1]}"]
            S[f"{code}{LEVELS[i]}"] = np.where(np.isnan(a), b, a)
        for lev in LEVELS:
            a = S[f"{code}{lev}"]
            if np.isnan(a).any():
                raise RuntimeError(f"{code}{lev}: ainda há NaN depois do preenchimento vertical")


def quantp(a, p):
    if np.isnan(a).any():
        raise RuntimeError(f"{p.key}: NaN antes de quantizar")
    q = np.rint((a.astype("float64") + p.off) * p.sc)
    bad = int(((q < 0) | (q > 65535)).sum())
    if bad:
        if bad > max(2, int(a.size * 0.0005)):
            raise RuntimeError(f"{p.key}: {bad} valores fora da gama ({a.min():.3f}…{a.max():.3f})")
        log(f"aviso: {p.key}: {bad} valores cortados ({a.min():.3f}…{a.max():.3f})")
        q = np.clip(q, 0, 65535)
    return q.astype(np.uint16)


def atmos_sanity(S, fh):
    chk = [
        (-90 < S["T2"].min() and S["T2"].max() < 65, f"T2 {S['T2'].min():.1f}…{S['T2'].max():.1f} °C"),
        (300 < S["PS"].min() and S["PS"].max() < 1100, f"PS {S['PS'].min():.0f}…{S['PS'].max():.0f} hPa"),
        (0 <= S["PWAT"].min() and S["PWAT"].max() < 130, f"PWAT {S['PWAT'].min():.1f}…{S['PWAT'].max():.1f} mm"),
        (S["CAPE"].min() >= 0, f"CAPE mín {S['CAPE'].min():.0f}"),
        (-85 < S["T850"].min() and S["T850"].max() < 50, f"T850 {S['T850'].min():.1f}…{S['T850'].max():.1f} °C"),
        (5300 < S["Z500"].mean() < 5800, f"Z500 médio {S['Z500'].mean():.0f} gpm"),
        (S["Q850"].min() > -0.5, f"Q850 mín {S['Q850'].min():.3f} g/kg"),
        (np.abs(S["W500"]).max() < 30, f"|ω500| máx {np.abs(S['W500']).max():.2f} Pa/s"),
        (S["Z925"].mean() < S["Z850"].mean() < S["Z700"].mean() < S["Z500"].mean() < S["Z300"].mean(), "Z cresce com a altitude"),
    ]
    bad = [t for ok, t in chk if not ok]
    if bad:
        raise RuntimeError(f"sanidade f{fh:03d} falhou: {bad}")


# ─────────── SLA2: empacotar / desempacotar ───────────
HDR0 = 36


def pack(kind, cycle, lat0, lon0, step, times, planes, ints):
    nt, npl, ny, nx = ints.shape
    d = ints.copy()
    d[..., 1:] = ((ints[..., 1:].astype(np.int32) - ints[..., :-1].astype(np.int32)) & 0xFFFF).astype(np.uint16)
    payload = d.astype("<u2").tobytes()
    hdr = struct.pack("<4sBBHIIfffHHHH", b"SLA2", 2, kind, 0, len(payload), int(cycle), lat0, lon0, step, nx, ny, nt, npl)
    hdr += struct.pack(f"<{nt}h", *times)
    for p in planes:
        hdr += struct.pack("<BBHff", VARID[p.code], 0, p.level, float(p.sc), float(p.off))
    return gzip.compress(hdr + payload, compresslevel=9, mtime=0)


def unpack(gz):
    b = gzip.decompress(gz)
    if len(b) < HDR0 or b[:4] != b"SLA2":
        raise RuntimeError("SLA2: magic inválido")
    _, ver, kind, _, pay, cyc, lat0, lon0, step, nx, ny, nt, npl = struct.unpack_from("<4sBBHIIfffHHHH", b, 0)
    if ver != 2:
        raise RuntimeError(f"SLA2: versão {ver}")
    hl = HDR0 + 2 * nt + 12 * npl
    if nx * ny * nt * npl * 2 != pay or len(b) != hl + pay:
        raise RuntimeError(f"SLA2: tamanho (nx·ny·nt·np·2={nx * ny * nt * npl * 2}, payload={pay}, total={len(b)}, cab={hl})")
    times = list(struct.unpack_from(f"<{nt}h", b, HDR0))
    pls = [struct.unpack_from("<BBHff", b, HDR0 + 2 * nt + 12 * i) for i in range(npl)]
    d = np.frombuffer(b, dtype="<u2", offset=hl).reshape(nt, npl, ny, nx)
    q = (np.cumsum(d.astype(np.uint32), axis=-1) & 0xFFFF).astype(np.uint16)
    return dict(kind=kind, cycle=cyc, lat0=lat0, lon0=lon0, step=step, nx=nx, ny=ny, nt=nt, npl=npl, times=times,
                planes=[(i, lv, sc, off) for i, _, lv, sc, off in pls]), q


def plane_sig(planes):
    return [(VARID[p.code], p.level, float(p.sc), float(p.off)) for p in planes]


def tile_geom(r, c):
    st = TILE // RES
    ra, rb = max(0, r * st - HALO), min(NLAT - 1, r * st + st + HALO)
    rows = np.arange(ra, rb + 1)
    cols = np.arange(c * st - HALO, c * st + st + HALO + 1) % NLON
    return rows, cols, float(-90 + ra * RES), float(c * st - HALO)


def tiles_of(kind, cycle, times, planes, G, prefix):
    """G (nt,np,181,360) uint16 → {nome: gz} e verificação de ida-e-volta de cada tile."""
    out = {}
    for r in range(NTR):
        for c in range(NTC):
            rows, cols, lat0, lon0 = tile_geom(r, c)
            ints = np.ascontiguousarray(G[:, :, rows[:, None], cols[None, :]])
            gz = pack(kind, cycle, lat0, lon0, float(RES), times, planes, ints)
            hd, back = unpack(gz)
            sig = [(a, b) for a, b, _, _ in hd["planes"]]
            if not np.array_equal(back, ints) or sig != [(VARID[p.code], p.level) for p in planes]:
                raise RuntimeError(f"{prefix}r{r}c{c}: a verificação ida-e-volta falhou")
            out[f"{prefix}r{r}c{c}"] = gz
    return out


# ─────────── armazém: Supabase ou pasta local (OUT_DIR) ───────────
class Supa:
    def __init__(self):
        self.url = os.environ["SUPABASE_URL"].rstrip("/")
        self.key = os.environ["SUPABASE_SERVICE_KEY"]
        self.bucket = os.environ.get("SUPABASE_BUCKET", "gfs")

    def req(self, method, path, body=None, ctype=None, extra=None):
        h = {"Authorization": "Bearer " + self.key, "apikey": self.key, "User-Agent": UA}
        if ctype:
            h["Content-Type"] = ctype
        h.update(extra or {})
        last = None
        for n in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(self.url + path, data=body, headers=h, method=method), timeout=120) as r:
                    return r.read()
            except urllib.error.HTTPError as e:
                if e.code < 500 and e.code != 429:
                    raise RuntimeError(f"Supabase {method} {path}: HTTP {e.code} {e.read()[:200]!r}")
                last = e
            except Exception as e:                       # noqa: BLE001
                last = e
            time.sleep(2 * (n + 1))
        raise RuntimeError(f"Supabase {method} {path}: {last}")

    def put(self, key, data, ctype, cache="31536000"):
        self.req("POST", f"/storage/v1/object/{self.bucket}/{key}", data, ctype, {"x-upsert": "true", "cache-control": f"max-age={cache}"})

    def public(self, key):
        try:
            return http(f"{self.url}/storage/v1/object/public/{self.bucket}/{key}?t={int(time.time())}")
        except Exception:                                # noqa: BLE001
            return None

    def ls(self, prefix=""):
        body = json.dumps({"prefix": prefix, "limit": 1000, "offset": 0}).encode()
        return json.loads(self.req("POST", f"/storage/v1/object/list/{self.bucket}", body, "application/json") or b"[]")

    def rm(self, keys):
        for i in range(0, len(keys), 100):
            self.req("DELETE", f"/storage/v1/object/{self.bucket}", json.dumps({"prefixes": keys[i:i + 100]}).encode(), "application/json")


class Local:
    """Imita o bucket numa pasta (OUT_DIR): permite testar o ciclo completo sem credenciais."""

    def __init__(self, root):
        self.root = root
        os.makedirs(root, exist_ok=True)

    def put(self, key, data, ctype, cache="0"):
        p = os.path.join(self.root, key)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(data)

    def public(self, key):
        try:
            with open(os.path.join(self.root, key), "rb") as f:
                return f.read()
        except OSError:
            return None

    def ls(self, prefix=""):
        d = os.path.join(self.root, prefix)
        if not os.path.isdir(d):
            return []
        return [{"name": n, "id": None if os.path.isdir(os.path.join(d, n)) else n} for n in sorted(os.listdir(d))]

    def rm(self, keys):
        for k in keys:
            try:
                os.unlink(os.path.join(self.root, k))
            except OSError:
                pass


def put_many(sb, items, ctype="application/octet-stream"):
    def one(kv):
        sb.put(kv[0], kv[1], ctype)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(one, items))


def current_manifest(sb):
    raw = sb.public("manifest.json")
    try:
        return json.loads(raw) if raw else None
    except Exception:                                    # noqa: BLE001
        return None


# ─────────── construção da parte atmos ───────────
def fetch_hist_prev(sb, prev_atm):
    """Reconstrói a grelha global do histórico anterior (inteiros quantizados, sem perdas) a partir dos tiles publicados."""
    h = (prev_atm or {}).get("history")
    if not h or h.get("nplanes") != len(HIST_PLANES) or (h.get("res"), h.get("tile"), h.get("halo")) != (RES, TILE, HALO):
        return None
    pc, sig = prev_atm["cycle"], plane_sig(HIST_PLANES)
    G = np.zeros((len(h["cycles"]), len(HIST_PLANES), NLAT, NLON), np.uint16)
    names = [(r, c) for r in range(NTR) for c in range(NTC)]
    with ThreadPoolExecutor(8) as ex:
        blobs = list(ex.map(lambda rc: sb.public(f"{pc}/a/h_r{rc[0]}c{rc[1]}.bin.gz"), names))
    for (r, c), gz in zip(names, blobs):
        if not gz:
            log("histórico anterior incompleto (falta", f"r{r}c{c})")
            return None
        hd, q = unpack(gz)
        if hd["nt"] != len(h["cycles"]) or [(a, b, round(s, 3), round(o, 3)) for a, b, s, o in hd["planes"]] != \
                [(a, b, round(s, 3), round(o, 3)) for a, b, s, o in sig]:
            log("histórico anterior com outra tabela de planos")
            return None
        r0 = int(round((hd["lat0"] + 90) / RES))
        c0 = int(round(hd["lon0"])) % NLON
        rows = r0 + np.arange(hd["ny"])
        cols = (c0 + np.arange(hd["nx"])) % NLON
        G[:, :, rows[:, None], cols[None, :]] = q
    return list(h["cycles"]), G


def build_atmos(src, sb, cyc_dt, prev_atm):
    t0 = time.time()
    run = cyc_dt.strftime("%Y%m%d%H")
    cyc_int = int(run)
    log("atmos: ciclo", run)
    prof = np.zeros((len(HOURS), len(PROFILE_PLANES), NLAT, NLON), np.uint16)
    mapf = {}                                                     # nome do ficheiro → gz
    mapman = {}
    for ti, fh in enumerate(HOURS):
        f = src.hour(cyc_dt, fh)
        S = {}
        for p in PROFILE_PLANES:
            a = f[p.key][::RES * 4, ::RES * 4]
            S[p.key] = convert(p.code, a.astype("float32"))
        for k in ("T2", "TD2", "PS", "U10", "V10", "CAPE", "PWAT"):
            S[k] = clean2d(S[k], k)
        vfill(S)
        atmos_sanity(S, fh)
        for pi, p in enumerate(PROFILE_PLANES):
            prof[ti, pi] = quantp(S[p.key], p)
        if fh > 0:
            m = {"wind": [f["U10"], f["V10"]], "temp": [convert("T2", f["T2"])], "pmsl": [convert("PMSL", f["PMSL"])]}
            mapman[str(fh)] = {}
            for name, arrs in m.items():
                st = MAP_STRIDE[name]
                ints = np.stack([quantp(clean2d(a[::st, ::st].astype("float32"), name), pl) for a, pl in zip(arrs, MAP_PLANES[name])])[None]
                ny, nx = ints.shape[2], ints.shape[3]
                gz = pack(1, cyc_int, -90.0, 0.0, ST * st, [fh], MAP_PLANES[name], ints)
                hd, back = unpack(gz)
                if not np.array_equal(back, ints):
                    raise RuntimeError(f"mapa {name} f{fh:03d}: ida-e-volta falhou")
                nm = f"m{fh:03d}_{name}"
                mapf[nm] = gz
                mapman[str(fh)][name] = {"f": nm, "w": nx, "h": ny, "st": ST * st, "lat0": -90, "lon0": 0,
                                         "planes": len(arrs), "bytes": len(gz)}
        del f, S
        log(f"  f{fh:03d} ok ({time.time() - t0:.0f} s)")

    # histórico: 16 análises, as já publicadas são reaproveitadas sem perdas; as que faltam vêm do NOAA (f000)
    need = [(cyc_dt - dt.timedelta(hours=6 * k)) for k in range(HIST_N - 1, -1, -1)]
    needs = [d.strftime("%Y%m%d%H") for d in need]
    have = {}
    pv = fetch_hist_prev(sb, prev_atm) if prev_atm else None
    if pv:
        for i, cy in enumerate(pv[0]):
            have[cy] = pv[1][i]
    HG = np.zeros((HIST_N, len(HIST_PLANES), NLAT, NLON), np.uint16)
    miss = []
    for i, cy in enumerate(needs):
        if cy == run:
            HG[i] = prof[0][HIST_IDX]
        elif cy in have:
            HG[i] = have[cy]
        else:
            miss.append(i)
    log(f"histórico: {HIST_N - len(miss)} reaproveitadas, {len(miss)} a obter do NOAA")
    hk = {p.key for p in HIST_PLANES}
    for i in miss:
        f = src.hour(need[i], 0, hk)
        S = {p.key: convert(p.code, f[p.key][::RES * 4, ::RES * 4].astype("float32")) for p in HIST_PLANES}
        for code in "TQUVW":
            for j in range(len(LEVELS) - 2, -1, -1):
                a, b = S[f"{code}{LEVELS[j]}"], S[f"{code}{LEVELS[j + 1]}"]
                S[f"{code}{LEVELS[j]}"] = np.where(np.isnan(a), b, a)
        for pi, p in enumerate(HIST_PLANES):
            HG[i, pi] = quantp(S[p.key], p)
        del f, S
        log(f"  análise {needs[i]} ok")

    files = dict(mapf)
    files.update(tiles_of(2, cyc_int, HOURS, PROFILE_PLANES, prof, "p_"))
    hist_times = [-6 * (HIST_N - 1 - i) for i in range(HIST_N)]
    files.update(tiles_of(3, cyc_int, hist_times, HIST_PLANES, HG, "h_"))
    ptiles = {k[2:]: len(v) for k, v in files.items() if k.startswith("p_")}
    htiles = {k[2:]: len(v) for k, v in files.items() if k.startswith("h_")}
    man = {
        "av": 2, "cycle": run, "ts": int(cyc_dt.replace(tzinfo=dt.timezone.utc).timestamp() * 1000),
        "issued": int(time.time() * 1000), "src": "NOAA/NCEP GFS 0.25°",
        "levels": LEVELS, "hours": HOURS, "vars": VARID,
        "maps": mapman,
        "profile": {"res": RES, "tile": TILE, "halo": HALO, "nt": len(HOURS), "nplanes": len(PROFILE_PLANES),
                    "prefix": "p_", "files": ptiles},
        "history": {"res": RES, "tile": TILE, "halo": HALO, "nt": HIST_N, "nplanes": len(HIST_PLANES),
                    "prefix": "h_", "cycles": needs, "files": htiles},
    }
    tot = sum(len(v) for v in files.values())
    log(f"atmos: {len(files)} ficheiros, {tot / 1e6:.1f} MB gzip, {time.time() - t0:.0f} s")
    return files, man


# ─────────── publicação ───────────
def referenced(man):
    s = set()
    if man:
        if man.get("run"):
            s.add(str(man["run"]))
        if man.get("atmos") and man["atmos"].get("cycle"):
            s.add(str(man["atmos"]["cycle"]))
    return s


def prune(sb, man):
    runs = sorted(i["name"] for i in sb.ls("") if str(i.get("name", "")).isdigit())
    keep = set(runs[-KEEP_RUNS:]) | referenced(man)
    for old in runs:
        if old in keep:
            continue
        keys = []
        for i in sb.ls(old):
            if i.get("id") is None:                      # "pasta" virtual (ex.: a/)
                keys += [f"{old}/{i['name']}/{j['name']}" for j in sb.ls(f"{old}/{i['name']}") if j.get("id") is not None]
            else:
                keys.append(f"{old}/{i['name']}")
        sb.rm(keys)
        log("apagado ciclo antigo", old, f"({len(keys)} ficheiros)")


def main():
    t0 = time.time()
    out_dir = os.environ.get("OUT_DIR")
    synth = os.environ.get("SYNTHETIC") == "1"
    force = os.environ.get("FORCE") == "1"
    want_atmos = os.environ.get("ATMOS", "1") != "0"
    sb = Local(out_dir) if out_dir else Supa()
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    if os.environ.get("GFS_NOW"):
        now = dt.datetime.fromisoformat(os.environ["GFS_NOW"])
    src = SynthSrc() if synth else NoaaSrc()
    prev = current_manifest(sb)

    # ── v1: ciclo mais recente com f000 ──
    if synth:
        v1_dt = src.find(now, 0)
        v1_grib = v1_ranges = None
    else:
        v1_dt, v1_grib, v1_ranges = find_cycle(now)
    v1_run = v1_dt.strftime("%Y%m%d%H")
    # ── atmos: ciclo mais recente COMPLETO (f072 publicado) ──
    atm_dt = None
    if want_atmos:
        try:
            atm_dt = src.find(now, FH_LAST)
        except Exception as e:                           # noqa: BLE001
            log("atmos: sem ciclo completo —", e)
    atm_run = atm_dt.strftime("%Y%m%d%H") if atm_dt else None
    prev_atm = (prev or {}).get("atmos")
    need_v1 = force or not prev or str(prev.get("run")) != v1_run
    need_atm = bool(atm_run) and (force or not prev_atm or str(prev_atm.get("cycle")) != atm_run)
    log(f"v1 {v1_run} ({'a fazer' if need_v1 else 'já está'}) · atmos {atm_run} ({'a fazer' if need_atm else 'já está' if atm_run else 'indisponível'})")
    if not need_v1 and not need_atm:
        log("nada a fazer")
        return 0

    # v1 primeiro: nunca fica refém da parte nova
    if need_v1:
        if synth:
            f0 = src.hour(v1_dt, 0)
            fields = {"u": f0["U10"].astype("float64"), "v": f0["V10"].astype("float64"),
                      "t": f0["T2"].astype("float64"), "p": f0["PMSL"].astype("float64")}
        else:
            fields = read_fields(v1_grib, v1_ranges)
        run, files, man = build(fields, v1_dt)
        put_many(sb, [(f"{run}/{FIELDS[n]['file']}.gz", gz) for n, gz in files.items()])
    else:
        man = {k: v for k, v in prev.items() if k != "atmos"}
    if prev_atm and not need_atm:
        man["atmos"] = prev_atm

    atm_failed = False
    if need_atm:
        try:
            afiles, aman = build_atmos(src, sb, atm_dt, prev_atm)
            put_many(sb, [(f"{atm_run}/a/{n}.bin.gz", gz) for n, gz in afiles.items()])
            man["atmos"] = aman
        except Exception as e:                           # noqa: BLE001
            atm_failed = True
            print(f"::error::parte atmos falhou: {e}", file=sys.stderr, flush=True)
            if prev_atm:
                man["atmos"] = prev_atm                  # continua a servir o ciclo anterior

    sb.put("manifest.json", json.dumps(man, separators=(",", ":")).encode(), "application/json", cache="60")   # por último
    prune(sb, man)
    log(f"concluído em {time.time() - t0:.0f} s")
    return 2 if atm_failed else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:                               # noqa: BLE001
        print("[gfs] FALHOU:", e, file=sys.stderr)
        sys.exit(1)
