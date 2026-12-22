#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Skylab · gefs_tiles.py
NOAA/NCEP GEFS 0,5° (31 membros: gec00 + gep01…gep30) → tiles SLA2 → Supabase Storage (prefixo gefs/)

Corre no GitHub Actions (.github/workflows/gefs-tiles.yml), só nos ciclos 00Z e 12Z, e é idempotente:
se o ciclo mais recente completo já está no manifesto, sai em segundos.

Fonte: https://noaa-gefs-pds.s3.amazonaws.com/gefs.YYYYMMDD/HH/atmos/pgrb2ap5/<membro>.tHHz.pgrb2a.0p50.fFFF(.idx)
Campos (todos os membros, f006…f192 de 6 em 6 h = 32 passos):
  APCP surface (mm, janela 6 h) · TMAX / TMIN 2 m (°C, janela 6 h) · HGT 500 mb (gpm, instante fFF)
O .idx é validado (cada janela tem de ser exatamente 6 h e acabar em fFF) e cada mensagem GRIB é conferida
(variável, nível, passos, grelha) antes de ser aceite; se algo não bater certo, o ciclo falha e nada é publicado.
Só se publica quando o f192 dos 31 membros existe; nunca uma ensemble parcial. O manifesto é enviado por último.

FORMATO (SLA2, a mesma base do gfs_tiles.py; extensão: o byte reservado de cada plano = membro 0…30)
  Tiles de ponto  p_r<R>c<C>   1° (181×360), tile 10°×10° com halo de 1 célula (mesma geometria tile_geom do GFS)
        kind 4 · nt 32 · 93 planos: APCP×31 membros, TMAX×31, TMIN×31
        ids 20/21/22 · nível 0 (superfície) / 2 (2 m) · APCP off 0 sc 10 (0,1 mm, máx 6553,5 mm/6 h)
        TMAX/TMIN off 100 sc 4 (0,25 °C) — quantização escolhida na medição M0: 0,01 dava 355 MB/ciclo,
        esta dá ~176 MB/ciclo (dois ciclos + GFS cabem com folga no plano do Supabase)
  Spaghetti Z500  z_f<HHH>     2° global (91×180), um ficheiro por hora
        kind 5 · nt 1 · 31 planos (Z=6, nível 500, off 500 sc 1 gpm, membro 0…30)
  Manifesto       gefs/gefs.json  (ciclo, horas, membros, planos, tamanho de cada ficheiro) — enviado por último
Chaves: gefs/gefs.json · gefs/<ciclo>/p_r<R>c<C>.bin.gz · gefs/<ciclo>/z_f<HHH>.bin.gz
O prune() do gfs_tiles.py só apaga pastas numéricas na raiz, por isso ignora gefs/; este script só limpa dentro de gefs/.

Variáveis de ambiente:
  SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_BUCKET (como no gfs_tiles.py)
  OUT_DIR=…       modo local (pasta em vez do Supabase) — é a medição M0; escreve gefs-measure.json
  FORCE=1         reconstrói mesmo que o ciclo já esteja no manifesto
  GEFS_KEEP=2     ciclos a reter dentro de gefs/
  GEFS_THREADS=16 downloads em paralelo
  SYNTHETIC=1     dados inventados (testes, sem rede) · SYNTHETIC_MISSING=5,9 simula membros em falta
  GEFS_NOW=AAAA-MM-DDTHH:MM  fixa a "hora atual" (testes)
  GEFS_SELFTEST=1 corre os testes das janelas do .idx e sai
Código de saída: 0 = tudo bem (inclui "ciclo ainda não completo" e "nada a fazer") · 1 = falhou (nada é publicado)
"""
import datetime as dt
import gzip
import json
import os
import re
import struct
import sys
import threading
import time
import urllib.error
from collections import namedtuple
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, as_completed, wait

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gfs_tiles import HDR0, Local, Supa, http, idx_rows, put_many  # noqa: E402

try:
    import eccodes
    BACKEND = "eccodes"
except ImportError:                                      # pragma: no cover
    eccodes = None
    BACKEND = None

NOAA = "https://noaa-gefs-pds.s3.amazonaws.com"
MEMBERS = ["gec00"] + ["gep%02d" % i for i in range(1, 31)]
NM = len(MEMBERS)                                        # 31
HOURS = list(range(6, 193, 6))                           # f006…f192
STEPS = len(HOURS)                                       # 32
WIN = 6                                                  # horas de cada janela APCP/TMAX/TMIN
GEFS_ST, GEFS_NI, GEFS_NJ = 0.5, 720, 361                # grelha de origem (0,5°)
SCHED_BUFFER = dt.timedelta(hours=5)                     # o f192 de todos os membros fica pronto ~ciclo+5h10
KEEP = int(os.environ.get("GEFS_KEEP", "2"))
THREADS = int(os.environ.get("GEFS_THREADS", "16"))
PREFIX = "gefs"
MAN_KEY = PREFIX + "/gefs.json"

# grelha dos tiles de ponto (1°, tiles de 10° com halo de 1 célula)
RES, TILE, HALO = 1, 10, 1
NLAT, NLON = 181, 360
NTR, NTC = NLAT // TILE, NLON // TILE                    # 18 × 36 = 648 tiles
# grelha do spaghetti Z500 (2° global)
ZRES, ZNY, ZNX, ZLEV = 2, 91, 180, 500
Z_OFF, Z_SC = 500.0, 1.0

# ids das variáveis da ensemble (os do gfs_tiles.py vão até 17; Z=6 já existe, nível 500)
VARID = {"APCP": 20, "TMAX": 21, "TMIN": 22, "Z": 6}
Plane = namedtuple("Plane", "code member level off sc")
# (código, nível, off, sc) — ordem dos planos: campo a campo, dentro de cada campo os 31 membros
# Quantização grosseira q.b. (M0): 0,01 mm/0,01 °C davam 355 MB/ciclo; com 0,1 mm / 0,25 °C / 1 gpm fica em ~176 MB/ciclo.
PT_FIELDS = [("APCP", 0, 0.0, 10.0), ("TMAX", 2, 100.0, 4.0), ("TMIN", 2, 100.0, 4.0)]
PT_Q = {"APCP": (0.0, 10.0), "TMAX": (100.0, 4.0), "TMIN": (100.0, 4.0)}
PT_PLANES = [Plane(code, m, level, off, sc) for code, level, off, sc in PT_FIELDS for m in range(NM)]
Z_PLANES = [Plane("Z", m, ZLEV, Z_OFF, Z_SC) for m in range(NM)]
KIND_POINT, KIND_Z = 4, 5

RE_ACC = re.compile(r"^(\d+)-(\d+) hour acc fcst$")
RE_MAX = re.compile(r"^(\d+)-(\d+) hour max fcst$")
RE_MIN = re.compile(r"^(\d+)-(\d+) hour min fcst$")
# chave, variável no .idx, nível no .idx, regex da janela (None = instante fFF)
FIELDS = [("Z500", "HGT", "500 mb", None),
          ("TMAX", "TMAX", "2 m above ground", RE_MAX),
          ("TMIN", "TMIN", "2 m above ground", RE_MIN),
          ("APCP", "APCP", "surface", RE_ACC)]
# chave: (shortNames aceites, typeOfLevel, nível, "instant" | "window")
EXPECT = {"Z500": (("gh",), "isobaricInhPa", 500, "instant"),
          "TMAX": (("tmax", "mx2t"), "heightAboveGround", 2, "window"),
          "TMIN": (("tmin", "mn2t"), "heightAboveGround", 2, "window"),
          "APCP": (("tp", "apcp"), "surface", 0, "window")}
GRIB_KEYS = ("shortName", "typeOfLevel", "level", "startStep", "endStep", "stepUnits", "Ni", "Nj", "gridType",
             "jScansPositively", "iScansNegatively", "latitudeOfFirstGridPointInDegrees",
             "longitudeOfFirstGridPointInDegrees", "bitmapPresent")


def log(*a):
    print("[gefs]", *a, flush=True)


# O ecCodes não é seguro a partir de várias threads ao mesmo tempo (no Windows aborta): os downloads
# continuam em paralelo, só a descodificação é serializada.
_ECC_LOCK = threading.Lock()


# ───────────────────────── fonte NOAA ─────────────────────────
def gefs_base(c, member, fh):
    ymd, hh = c.strftime("%Y%m%d"), c.strftime("%H")
    return f"{NOAA}/gefs.{ymd}/{hh}/atmos/pgrb2ap5/{member}.t{hh}z.pgrb2a.0p50.f{fh:03d}"


def pick_fields(rows, fh):
    """Escolhe as 4 mensagens de fFF no .idx → {chave: (início, fim)} (fim inclusive; None = até ao fim do ficheiro).
    As janelas (APCP/TMAX/TMIN) têm de ter exatamente 6 h e acabar em fFF; senão levanta RuntimeError."""
    w0 = fh - WIN
    out = {}
    for key, var, lev, rx in FIELDS:
        hits = [(i, off, ft) for i, (off, v, l, ft) in enumerate(rows) if v == var and l == lev]
        if not hits:
            raise RuntimeError(f"f{fh:03d}: {var}:{lev} não aparece no .idx")
        if rx is None:
            want = f"{fh} hour fcst"
            sel = [(i, off) for i, off, ft in hits if ft == want]
            if len(sel) != 1:
                raise RuntimeError(f"f{fh:03d}: {var}:{lev} esperava exatamente 1 entrada «{want}», encontrei {len(sel)}")
            i, off = sel[0]
        else:
            valid, bad = [], []
            for i, off, ft in hits:
                m = rx.match(ft)
                if not m:
                    bad.append(ft)
                    continue
                a, b = int(m.group(1)), int(m.group(2))
                if a == w0 and b == fh and b - a == WIN:
                    valid.append((i, off))
                else:
                    bad.append(ft)
            if len(valid) != 1:
                raise RuntimeError(f"f{fh:03d}: {var}:{lev} precisa de uma janela de {WIN} h ({w0}-{fh}); "
                                   f"válidas={len(valid)}, inválidas={bad or '—'} — não publico")
            i, off = valid[0]
        end = rows[i + 1][0] - 1 if i + 1 < len(rows) else None
        out[key] = (off, end)
    return out


def split_messages(blob):
    """Divide um bloco em mensagens GRIB (edição 1 ou 2), pela ordem do ficheiro."""
    out, p, n = [], 0, len(blob)
    while p + 16 <= n:
        if blob[p:p + 4] != b"GRIB":
            p += 1
            continue
        ed = blob[p + 7]
        if ed == 2:
            tot = struct.unpack_from(">Q", blob, p + 8)[0]
        elif ed == 1:
            tot = struct.unpack_from(">I", blob, p + 4)[0] & 0xFFFFFF
        else:
            raise RuntimeError(f"GRIB edição {ed} inesperada")
        if tot < 16 or p + tot > n:
            break
        out.append(blob[p:p + tot])
        p += tot
    return out


def to_grid(v, k):
    """Valores GRIB (scan order) → array (361,720) float64, linhas sul→norte, coluna 0 = 0°E."""
    a = np.asarray(v, dtype="float64")
    if a.size != GEFS_NI * GEFS_NJ:
        raise RuntimeError(f"grelha com {a.size} pontos, esperava {GEFS_NI * GEFS_NJ}")
    a = a.reshape(GEFS_NJ, GEFS_NI)
    if not int(k["jScansPositively"]):
        a = a[::-1]                                      # GEFS vem norte→sul; queremos sul→norte
    if int(k["iScansNegatively"]):
        a = a[:, ::-1]
    lon1 = float(k["longitudeOfFirstGridPointInDegrees"])
    sh = int(round(((0.0 - lon1) % 360.0) / GEFS_ST)) % GEFS_NI
    if sh:
        a = np.roll(a, -sh, axis=1)
    if not np.isfinite(a).all():
        raise RuntimeError("valores não finitos na mensagem GRIB")
    return a


def decode_chunk(blob, order, fh, member):
    """Bloco com mensagens GRIB concatenadas na ordem de `order` → {chave: float32 (361,720)} em unidades finais."""
    if eccodes is None:
        raise RuntimeError("falta o módulo eccodes (pip install -r PYTHON/requirements-gefs.txt)")
    msgs = split_messages(blob)
    if len(msgs) != len(order):
        raise RuntimeError(f"{member} f{fh:03d}: {len(msgs)} mensagens GRIB no bloco, esperava {len(order)}")
    out = {}
    for key, raw in zip(order, msgs):
        with _ECC_LOCK:
            gid = eccodes.codes_new_from_message(raw)
            try:
                k = {n: eccodes.codes_get(gid, n) for n in GRIB_KEYS}
                v = eccodes.codes_get_values(gid)
            finally:
                eccodes.codes_release(gid)
        names, tlevel, level, kind = EXPECT[key]
        a, b = (fh, fh) if kind == "instant" else (fh - WIN, fh)
        if k["shortName"] not in names or k["typeOfLevel"] != tlevel or int(k["level"]) != level:
            raise RuntimeError(f"{member} f{fh:03d}: mensagem trocada para {key}: "
                               f"{k['shortName']} {k['typeOfLevel']} {k['level']}")
        if int(k["stepUnits"]) != 1 or int(k["startStep"]) != a or int(k["endStep"]) != b:
            raise RuntimeError(f"{member} f{fh:03d}: {key} passos {k['startStep']}–{k['endStep']} "
                               f"(unid. {k['stepUnits']}), esperava {a}–{b}")
        if int(k["Ni"]) != GEFS_NI or int(k["Nj"]) != GEFS_NJ or k["gridType"] != "regular_ll":
            raise RuntimeError(f"{member} f{fh:03d}: {key} grelha inesperada {k['gridType']} {k['Ni']}×{k['Nj']}")
        if int(k["bitmapPresent"]) != 0:
            raise RuntimeError(f"{member} f{fh:03d}: {key} com bitmap — não suportado")
        g = to_grid(v, k)
        if key in ("TMAX", "TMIN"):
            g = g - 273.15
        out[key] = g.astype("float32")
    return out


def real_task(c, mi, fh):
    """Um par membro·hora: .idx → 2–3 pedidos Range → descodificação → quantização."""
    member = MEMBERS[mi]
    base = gefs_base(c, member, fh)
    idx_txt = http(base + ".idx")
    rows = idx_rows(idx_txt.decode("utf-8", "replace"))
    rng = pick_fields(rows, fh)
    items = sorted(((a, b, k) for k, (a, b) in rng.items()), key=lambda x: x[0])
    groups = []                                          # junta mensagens contíguas (TMAX+TMIN) num só pedido
    for a, b, k in items:
        if groups and groups[-1][1] is not None and groups[-1][1] + 1 == a:
            groups[-1][1] = b
            groups[-1][2].append(k)
        else:
            groups.append([a, b, [k]])
    order = [k for g in groups for k in g[2]]
    blob = b"".join(http(base, f"bytes={g[0]}-{g[1]}" if g[1] is not None else f"bytes={g[0]}-") for g in groups)
    pt, z = finish(decode_chunk(blob, order, fh, member), f"{member} f{fh:03d}")
    return pt, z, len(blob), len(idx_txt)


class Synth:
    """SYNTHETIC=1: campos inventados e determinísticos (sem rede) para testar o pipeline inteiro."""

    def __init__(self):
        raw = os.environ.get("SYNTHETIC_MISSING", "")
        self.missing = sorted({int(x) for x in raw.replace(" ", "").split(",") if x != ""})
        lat = np.radians(np.linspace(90.0, -90.0, GEFS_NJ))[:, None]
        lon = np.radians(np.arange(GEFS_NI)[None, :] * GEFS_ST)
        self.lat, self.lon = lat, lon
        self.coslat = np.cos(lat) * np.ones_like(lon)

    def missing_members(self):
        return [MEMBERS[i] for i in self.missing if 0 <= i < NM]

    def task(self, c, mi, fh):
        if mi in self.missing:
            raise RuntimeError(f"membro {MEMBERS[mi]} em falta (sintético)")
        t = (c - dt.datetime(2020, 1, 1)).total_seconds() / 3600.0 + fh
        ph = mi * 0.37
        w = np.sin(2 * self.lon + t * 0.05 + ph) * self.coslat + 0.4 * np.cos(3 * self.lat - t * 0.03 + 2 * ph)
        scale = 0.15 if mi % 3 == 0 else 1.2          # uns membros secos, outros molhados
        apcp = np.clip(5.0 * (w + 0.2) * scale, 0.0, None).astype("float32")
        tmax = (30.0 - 45.0 * np.abs(self.lat) / 90.0 + 8.0 * w + 0.1 * mi).astype("float32")
        tmin = (tmax - (8.0 + 4.0 * self.coslat) - 0.05 * mi).astype("float32")
        z = (5520.0 + 90.0 * np.sin(2 * self.lat + 0.3 * w) + 40.0 * w + 3.0 * (mi - 15)).astype("float32")
        pt, zz = finish({"APCP": apcp, "TMAX": tmax, "TMIN": tmin, "Z500": z}, f"{MEMBERS[mi]} f{fh:03d}")
        return pt, zz, 0, 0


def work_one(c, mi, fh, synth):
    if synth is not None:
        return synth.task(c, mi, fh)
    return real_task(c, mi, fh)


# ───────────────────────── quantização e sanidade ─────────────────────────
def quantize(a, off, sc, tag):
    if not np.isfinite(a).all():
        raise RuntimeError(f"{tag}: NaN/inf antes de quantizar")
    q = np.rint((a.astype("float64") + off) * sc)
    bad = int(((q < 0) | (q > 65535)).sum())
    if bad:
        if bad > max(2, int(a.size * 0.0005)):
            raise RuntimeError(f"{tag}: {bad} valores fora da gama ({a.min():.3f}…{a.max():.3f})")
        log(f"aviso: {tag}: {bad} valores cortados ({a.min():.3f}…{a.max():.3f})")
        q = np.clip(q, 0, 65535)
    return q.astype(np.uint16)


def sanity(a, tx, tn, z, tag):
    d = float((tn - tx).max())
    chk = [
        (float(a.min()) >= -0.01 and float(a.max()) < 700, f"APCP {a.min():.2f}…{a.max():.2f} mm/6h"),
        (-85 < float(tx.min()) and float(tx.max()) < 60, f"TMAX {tx.min():.1f}…{tx.max():.1f} °C"),
        (-85 < float(tn.min()) and float(tn.max()) < 60, f"TMIN {tn.min():.1f}…{tn.max():.1f} °C"),
        (d <= 0.2, f"TMIN−TMAX máx {d:.2f} °C"),       # precisão do empacotamento GRIB: até ~0,1 °C
        (4200 < float(z.min()) and float(z.max()) < 6300, f"Z500 {z.min():.0f}…{z.max():.0f} gpm"),
        (4800 < float(z.mean()) < 5900, f"Z500 médio {z.mean():.0f} gpm"),
    ]
    bad = [t for ok, t in chk if not ok]
    if bad:
        raise RuntimeError(f"{tag}: sanidade falhou: {bad}")


def finish(f, tag):
    """{APCP,TMAX,TMIN,Z500} em grelha 0,5° e unidades finais → (pt uint16 (3,181,360), z uint16 (91,180))."""
    a, tx, tn, z = f["APCP"], f["TMAX"], f["TMIN"], f["Z500"]
    sanity(a, tx, tn, z, tag)
    pt = np.stack([quantize(a[::2, ::2], *PT_Q["APCP"], tag + " APCP"),
                   quantize(tx[::2, ::2], *PT_Q["TMAX"], tag + " TMAX"),
                   quantize(tn[::2, ::2], *PT_Q["TMIN"], tag + " TMIN")])
    zz = quantize(z[::4, ::4], Z_OFF, Z_SC, tag + " Z500")
    return pt, zz


# ───────────────────────── SLA2 com o byte do membro ─────────────────────────
def pack(kind, cycle, lat0, lon0, step, times, planes, ints):
    nt, npl, ny, nx = ints.shape
    d = ints.copy()
    d[..., 1:] = ((ints[..., 1:].astype(np.int32) - ints[..., :-1].astype(np.int32)) & 0xFFFF).astype(np.uint16)
    payload = d.astype("<u2").tobytes()
    hdr = struct.pack("<4sBBHIIfffHHHH", b"SLA2", 2, kind, 0, len(payload), int(cycle), lat0, lon0, step, nx, ny, nt, npl)
    hdr += struct.pack(f"<{nt}h", *times)
    for p in planes:
        hdr += struct.pack("<BBHff", VARID[p.code], p.member, p.level, float(p.sc), float(p.off))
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
        raise RuntimeError(f"SLA2: tamanho inconsistente (payload {pay}, total {len(b)}, cabeçalho {hl})")
    times = list(struct.unpack_from(f"<{nt}h", b, HDR0))
    pls = [struct.unpack_from("<BBHff", b, HDR0 + 2 * nt + 12 * i) for i in range(npl)]
    d = np.frombuffer(b, dtype="<u2", offset=hl).reshape(nt, npl, ny, nx)
    q = (np.cumsum(d.astype(np.uint32), axis=-1) & 0xFFFF).astype(np.uint16)
    return dict(kind=kind, cycle=cyc, lat0=lat0, lon0=lon0, step=step, nx=nx, ny=ny, nt=nt, npl=npl, times=times,
                planes=[(i, mem, lv, sc, off) for i, mem, lv, sc, off in pls]), q


def verify_tile(gz, kind, cycle, lat0, lon0, step, times, planes, ints, name):
    hd, back = unpack(gz)
    got = (hd["kind"], hd["cycle"], hd["lat0"], hd["lon0"], hd["step"], hd["times"])
    if got != (kind, cycle, lat0, lon0, step, list(times)):
        raise RuntimeError(f"{name}: cabeçalho SLA2 não confere: {got}")
    sig = [(VARID[p.code], p.member, p.level, round(float(p.sc), 3), round(float(p.off), 3)) for p in planes]
    gotp = [(a, b, c, round(s, 3), round(o, 3)) for a, b, c, s, o in hd["planes"]]
    if gotp != sig:
        raise RuntimeError(f"{name}: tabela de planos não confere")
    if not np.array_equal(back, ints):
        raise RuntimeError(f"{name}: verificação ida-e-volta falhou")


def tile_geom(r, c):
    """Mesma geometria dos tiles de perfil do gfs_tiles.py (tile_geom com RES=1, TILE=10, HALO=1)."""
    st = TILE // RES
    ra, rb = max(0, r * st - HALO), min(NLAT - 1, r * st + st + HALO)
    rows = np.arange(ra, rb + 1)
    cols = np.arange(c * st - HALO, c * st + st + HALO + 1) % NLON
    return rows, cols, float(-90 + ra * RES), float(c * st - HALO)


# ───────────────────────── construção ─────────────────────────
def build(c, synth):
    t0 = time.time()
    run = c.strftime("%Y%m%d%H")
    G = np.zeros((STEPS, len(PT_PLANES), NLAT, NLON), np.uint16)
    Z = np.zeros((STEPS, NM, ZNY, ZNX), np.uint16)
    tasks = [(ti, mi) for ti in range(STEPS) for mi in range(NM)]
    done = dl = idl = 0
    log(f"a obter {len(tasks)} pares membro·hora ({THREADS} threads, {BACKEND}{', sintético' if synth else ''})")
    with ThreadPoolExecutor(THREADS) as ex:
        futs = {ex.submit(work_one, c, mi, HOURS[ti], synth): (ti, mi) for ti, mi in tasks}
        try:
            for fut in as_completed(futs):
                ti, mi = futs[fut]
                pt, z, b, ib = fut.result()
                G[ti, mi] = pt[0]                        # APCP (planos 0…30)
                G[ti, NM + mi] = pt[1]                   # TMAX (planos 31…61)
                G[ti, 2 * NM + mi] = pt[2]               # TMIN (planos 62…92)
                Z[ti, mi] = z
                dl += b
                idl += ib
                done += 1
                if done % 93 == 0 or done == len(tasks):
                    log(f"  {done}/{len(tasks)} ({time.time() - t0:.0f} s)")
        except Exception:
            for f in futs:
                f.cancel()
            raise
    log(f"dados prontos: {dl / 1e6:.1f} MB descarregados em {time.time() - t0:.0f} s")
    # guarda contra erros de atribuição de membros: os 31 membros nunca podem ser todos iguais
    for nm, sl in (("APCP", slice(0, NM)), ("TMAX", slice(NM, 2 * NM)), ("TMIN", slice(2 * NM, 3 * NM))):
        if np.all(G[0, sl] == G[0, sl.start]):
            raise RuntimeError(f"{nm}: os 31 membros são todos iguais — membro mal atribuído")
    if np.all(Z[0] == Z[0, 0]):
        raise RuntimeError("Z500: os 31 membros são todos iguais — membro mal atribuído")

    def pack_tile(kind, name, lat0, lon0, step, times, planes, ints):
        gz = pack(kind, int(run), lat0, lon0, step, times, planes, ints)
        verify_tile(gz, kind, int(run), lat0, lon0, step, times, planes, ints, name)
        return name, gz

    files = {}
    pending = set()

    def drain(limit):
        while len(pending) > limit:
            done_set, _ = wait(list(pending), return_when=FIRST_COMPLETED)
            for fut in done_set:
                name, gz = fut.result()
                files[name] = gz
                pending.discard(fut)

    with ThreadPoolExecutor(8) as ex:
        for r in range(NTR):
            for cc in range(NTC):
                rows, cols, lat0, lon0 = tile_geom(r, cc)
                ints = np.ascontiguousarray(G[:, :, rows[:, None], cols[None, :]])
                pending.add(ex.submit(pack_tile, KIND_POINT, f"p_r{r}c{cc}", lat0, lon0, float(RES), HOURS,
                                      PT_PLANES, ints))
                drain(12)
        del G
        for ti, fh in enumerate(HOURS):
            ints = np.ascontiguousarray(Z[ti:ti + 1])
            pending.add(ex.submit(pack_tile, KIND_Z, f"z_f{fh:03d}", -90.0, 0.0, float(ZRES), [fh], Z_PLANES, ints))
            drain(12)
        drain(0)
    del Z
    tot = sum(len(v) for v in files.values())
    log(f"empacotados e verificados {len(files)} tiles ({tot / 1e6:.1f} MB gzip) em {time.time() - t0:.0f} s")

    man = {
        "v": 1, "cycle": run, "ts": int(c.replace(tzinfo=dt.timezone.utc).timestamp() * 1000),
        "issued": int(time.time() * 1000),
        "src": "NOAA/NCEP GEFS 0.5° (31 membros)",
        "members": MEMBERS, "hours": HOURS, "vars": VARID,
        "point": {"res": RES, "tile": TILE, "halo": HALO, "nx": NLON, "ny": NLAT, "lat0": -90, "lon0": 0,
                  "nt": STEPS, "nmembers": NM, "nplanes": len(PT_PLANES),
                  "planes": [{"id": VARID[p.code], "member": p.member, "level": p.level, "off": p.off, "sc": p.sc}
                             for p in PT_PLANES],
                  "prefix": "p_", "files": {k[len("p_"):]: len(v) for k, v in files.items() if k.startswith("p_")}},
        "spaghetti": {"res": ZRES, "nx": ZNX, "ny": ZNY, "lat0": -90, "lon0": 0, "nt": 1, "nmembers": NM,
                      "level": ZLEV, "var": VARID["Z"], "off": Z_OFF, "sc": Z_SC, "prefix": "z_f",
                      "files": {k[len("z_f"):]: len(v) for k, v in files.items() if k.startswith("z_f")}},
    }
    return files, man, {"dl": dl, "idx": idl, "seconds": round(time.time() - t0, 1)}


# ───────────────────────── disponibilidade, manifesto e limpeza ─────────────────────────
def _probe(c, member):
    base = gefs_base(c, member, HOURS[-1])
    try:
        http(base + ".idx")
        return http(base, "bytes=0-3")[:4] == b"GRIB"
    except urllib.error.HTTPError:
        return False
    except Exception as e:                               # noqa: BLE001
        log("aviso: sonda", member, e)
        return False


def cycle_ready(c):
    with ThreadPoolExecutor(16) as ex:
        res = list(ex.map(lambda m: _probe(c, m), MEMBERS))
    miss = [m for m, ok in zip(MEMBERS, res) if not ok]
    return not miss, miss


def find_cycle(now, synth):
    """Ciclo 00Z/12Z mais recente que já deve estar completo (f192 dos 31 membros). None se não houver nenhum."""
    base = (now - SCHED_BUFFER).replace(minute=0, second=0, microsecond=0)
    base = base.replace(hour=base.hour - base.hour % 12)
    for n in range(4):
        c = base - dt.timedelta(hours=12 * n)
        if synth is not None:
            miss = synth.missing_members()
            ok = not miss
        else:
            ok, miss = cycle_ready(c)
        if ok:
            return c
        log("ciclo", c.strftime("%Y%m%d %HZ"), f"ainda não está completo ({NM - len(miss)}/{NM} membros com f192; "
                                               f"faltam {', '.join(miss[:6])}{'…' if len(miss) > 6 else ''})")
    return None


def current_manifest(sb):
    raw = sb.public(MAN_KEY)
    try:
        return json.loads(raw) if raw else None
    except Exception:                                    # noqa: BLE001
        return None


def prune(sb, man):
    """Apaga ciclos antigos SÓ dentro de gefs/ (o prune do gfs_tiles.py nunca entra em gefs/)."""
    dirs = sorted(str(i["name"]) for i in sb.ls(PREFIX) if str(i.get("name", "")).isdigit())
    keep = set(dirs[-KEEP:]) | {str(man["cycle"])}
    for old in dirs:
        if old in keep:
            continue
        keys = [f"{PREFIX}/{old}/{j['name']}" for j in sb.ls(f"{PREFIX}/{old}") if j.get("id") is not None]
        sb.rm(keys)
        if isinstance(sb, Local):                        # no bucket não há pastas reais; em OUT_DIR limpa a pasta vazia
            try:
                os.rmdir(os.path.join(sb.root, PREFIX, old))
            except OSError:
                pass
        log("apagado ciclo GEFS antigo", old, f"({len(keys)} ficheiros)")


def peak_rss_mb():
    try:
        import resource
        v = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return v / (1024.0 * 1024.0) if sys.platform == "darwin" else v / 1024.0
    except ImportError:
        pass
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class PMC(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
        try:
            k32 = ctypes.WinDLL("kernel32")
            psapi = ctypes.WinDLL("psapi")
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PMC), wintypes.DWORD]
            psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
            pmc = PMC()
            pmc.cb = ctypes.sizeof(PMC)
            if psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb):
                return pmc.PeakWorkingSetSize / 1048576.0
        except Exception:                                # noqa: BLE001
            pass
    return 0.0


# ───────────────────────── testes ─────────────────────────
def selftest():
    def mk(*lines):
        return idx_rows("\n".join(lines))

    good = mk("1:0:d=2026122200:HGT:500 mb:6 hour fcst:ENS=low-res ctl",
              "2:1000:d=2026122200:TMAX:2 m above ground:0-6 hour max fcst:ENS=low-res ctl",
              "3:2000:d=2026122200:TMIN:2 m above ground:0-6 hour min fcst:ENS=low-res ctl",
              "4:3000:d=2026122200:APCP:surface:0-6 hour acc fcst:ENS=low-res ctl")
    r = pick_fields(good, 6)
    assert r == {"Z500": (0, 999), "TMAX": (1000, 1999), "TMIN": (2000, 2999), "APCP": (3000, None)}, r
    # APCP de 3 h → rejeitado
    bad3 = mk("1:0:d=2026122200:HGT:500 mb:6 hour fcst:x",
              "2:1000:d=2026122200:TMAX:2 m above ground:0-6 hour max fcst:x",
              "3:2000:d=2026122200:TMIN:2 m above ground:0-6 hour min fcst:x",
              "4:3000:d=2026122200:APCP:surface:0-3 hour acc fcst:x")
    try:
        pick_fields(bad3, 6)
        raise AssertionError("janela APCP de 3 h devia ser rejeitada")
    except RuntimeError as e:
        assert "0-3 hour acc fcst" in str(e), str(e)
    # janela de 6 h mas a acabar noutra hora → rejeitada
    badend = mk("1:0:d=2026122200:HGT:500 mb:12 hour fcst:x",
                "2:1000:d=2026122200:TMAX:2 m above ground:6-12 hour max fcst:x",
                "3:2000:d=2026122200:TMIN:2 m above ground:6-12 hour min fcst:x",
                "4:3000:d=2026122200:APCP:surface:6-12 hour acc fcst:x")
    try:
        pick_fields(badend, 12 - 6)
        raise AssertionError("janela 6-12 no f006 devia ser rejeitada")
    except RuntimeError:
        pass
    # mensagem em falta → rejeitada
    miss = mk("1:0:d=2026122200:HGT:500 mb:6 hour fcst:x",
              "2:1000:d=2026122200:TMAX:2 m above ground:0-6 hour max fcst:x",
              "4:3000:d=2026122200:APCP:surface:0-6 hour acc fcst:x")
    try:
        pick_fields(miss, 6)
        raise AssertionError("TMIN em falta devia ser rejeitada")
    except RuntimeError as e:
        assert "TMIN" in str(e), str(e)
    # GRIB: separar duas mensagens concatenadas e conferir o cabeçalho de um tile SLA2
    a = np.arange(3 * 2 * 4 * 5, dtype=np.uint16).reshape(3, 2, 4, 5)
    planes = PT_PLANES[:2]
    gz = pack(KIND_POINT, 2026122200, -90.0, -1.0, 1.0, [6, 12, 18], planes, a)
    verify_tile(gz, KIND_POINT, 2026122200, -90.0, -1.0, 1.0, [6, 12, 18], planes, a, "teste")
    hd, back = unpack(gz)
    assert hd["kind"] == KIND_POINT and hd["npl"] == 2 and hd["nx"] == 5 and hd["ny"] == 4 and hd["nt"] == 3
    assert [p[1] for p in hd["planes"]] == [0, 1], hd["planes"]           # byte reservado = membro
    assert np.array_equal(back, a)
    log("selftest ok")


# ───────────────────────── principal ─────────────────────────
def main():
    if os.environ.get("GEFS_SELFTEST") == "1":
        selftest()
        return 0
    t0 = time.time()
    out_dir = os.environ.get("OUT_DIR")
    synth = Synth() if os.environ.get("SYNTHETIC") == "1" else None
    force = os.environ.get("FORCE") == "1"
    sb = Local(out_dir) if out_dir else Supa()
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    if os.environ.get("GEFS_NOW"):
        now = dt.datetime.fromisoformat(os.environ["GEFS_NOW"])
    prev = current_manifest(sb)
    c = find_cycle(now, synth)
    if c is None:
        log("nenhum ciclo GEFS completo disponível — nada a fazer")
        return 0
    run = c.strftime("%Y%m%d%H")
    if not force and prev and str(prev.get("cycle")) == run:
        log(f"ciclo {run} já está publicado (manifesto) — nada a fazer")
        return 0
    log(f"ciclo {run}: a construir ({'sintético' if synth else 'NOAA GEFS'}; anterior={prev.get('cycle') if prev else '—'})")
    files, man, stats = build(c, synth)
    items = [(f"{PREFIX}/{run}/{name}.bin.gz", gz) for name, gz in files.items()]
    put_many(sb, items)
    sb.put(MAN_KEY, json.dumps(man, separators=(",", ":")).encode(), "application/json", cache="60")   # por último
    prune(sb, man)
    tot = sum(len(v) for v in files.values())
    point = sum(len(v) for k, v in files.items() if k.startswith("p_"))
    zz = tot - point
    peak = peak_rss_mb()
    log(f"medição: ciclo {run} · download {stats['dl'] / 1e6:.1f} MB (idx {stats['idx'] / 1e6:.1f} MB) · "
        f"tiles {tot / 1e6:.1f} MB gzip (pontos {point / 1e6:.1f}, Z500 {zz / 1e6:.1f}) · {len(files)} ficheiros · "
        f"tempo {time.time() - t0:.0f} s · pico de memória {peak:.0f} MB")
    if out_dir:
        m = {"cycle": run, "download_bytes": stats["dl"], "idx_bytes": stats["idx"], "tile_bytes": tot,
             "point_bytes": point, "z500_bytes": zz, "files": len(files), "seconds": round(time.time() - t0, 1),
             "peak_rss_mb": round(peak, 1), "backend": BACKEND, "synthetic": bool(synth)}
        with open(os.path.join(out_dir, "gefs-measure.json"), "w", encoding="utf-8") as f:
            json.dump(m, f, indent=1)
    log(f"concluído em {time.time() - t0:.0f} s")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:                               # noqa: BLE001
        print("[gefs] FALHOU:", e, file=sys.stderr, flush=True)
        sys.exit(1)
