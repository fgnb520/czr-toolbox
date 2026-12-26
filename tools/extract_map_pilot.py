#!/usr/bin/env python3
"""试点：从本地游戏 bundle 提取一张地图 → assets/3d/data/maps/map_<id>.js

复用 tools/game/assets.py::prefab() 的几何/材质/灯光提取逻辑，并补上两件事：
1. 全量依赖闭包 + UnityFS header 扫描出的 CAB 索引 + 懒加载 Environment，
   解决 assets.prefab() 只加载两层依赖、且依赖聚合包缺失时大量 FileNotFound 的问题；
2. 贴图重编码（默认 512 / JPEG q82）与输出体积统计。

用法：
  python3 tools/extract_map_pilot.py --map museum
  python3 tools/extract_map_pilot.py --prefab yunnan_outside02_map --id yunnan --name 云南虫谷
  python3 tools/extract_map_pilot.py --map qinling --thumb-only   # 复用已有 map_qinling.js 只重画缩略图

只写 assets/3d/data/maps/map_<id>.js 与 map_<id>.png；不改 world.js / czr_world.json。
"""

import argparse
import base64
import contextlib
import gc
import io
import json
import os
import re
import resource
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from UnityPy.environment import simplify_name
from UnityPy.enums import ArchiveFlags, ArchiveFlagsOld, CompressionFlags
from UnityPy.helpers import CompressionHelper
from UnityPy.helpers.UnityVersion import UnityVersion
from UnityPy.streams import EndianBinaryReader
from UnityPy import config as up_config
import UnityPy

ROOT = Path(__file__).resolve().parent.parent
GAME = Path(os.getenv("PRETERNATURAL_GAME_DIR") or "/sdcard/Download/DSH-Go/czr-game")
DATA_ROOT = GAME / "persistentDataPath/bundles/data"
sys.path.insert(0, str(ROOT / "tools" / "game"))
sys.path.insert(0, str(ROOT / "tools"))

PRESETS = {
    "museum": dict(id="museum", name="博物馆", prefab="museum_outside_map"),
    "yunnan": dict(id="yunnan", name="云南虫谷", prefab="yunnan_outside02_map"),
    "emeishan": dict(id="emeishan", name="峨眉山", prefab="es_emeishanstationa03_map"),
    "huangshan": dict(id="huangshan", name="黄山", prefab="pg_climbing02_map"),
    "qinling": dict(id="qinling", name="秦陵龙宫", prefab="pvp_qingshihuang_md"),
    "pvp_bossroom02": dict(id="pvp_bossroom02", name="古蜀遗迹·boss房",
                           prefab="pvp_bossroom02_md"),
}


def scan_bundle_cabs(path):
    """只读 UnityFS header + blocksInfo，取内部 SerializedFile 名称（CAB-xxx）。"""
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        head = f.read(512)
        r = EndianBinaryReader(head)
        sig = r.read_string_to_null()
        ver = r.read_u_int()
        r.read_string_to_null()  # player version
        engine = r.read_string_to_null()
        if sig != "UnityFS":
            raise ValueError(f"not UnityFS: {sig}")
        r.read_long()  # bundle size
        comp = r.read_u_int()
        uncomp = r.read_u_int()
        flags = r.read_u_int()
        uv = UnityVersion.from_str(engine) if engine else None
        if uv is None or uv.major == 0:
            uv = UnityVersion.from_str(up_config.get_fallback_version())
        old = (
            uv < (2020,)
            or (uv[0] == 2020 and uv < (2020, 3, 34))
            or (uv[0] == 2021 and uv < (2021, 3, 2))
            or (uv[0] == 2022 and uv < (2022, 1, 1))
        )
        fl = ArchiveFlagsOld(flags) if old else ArchiveFlags(flags)
        if fl & ArchiveFlags.UsesAssetBundleEncryption:
            raise ValueError("encrypted bundle")
        if ver >= 7 or (uv[0] == 2019 and uv >= (2019, 4, 15)):
            r.align_stream(16)
        start = size - comp if fl & ArchiveFlags.BlocksInfoAtTheEnd else r.Position
        f.seek(start)
        blob = f.read(comp)
    if len(blob) != comp:
        raise ValueError("short read")
    cf = CompressionFlags(int(flags) & int(ArchiveFlags.CompressionTypeMask))
    if cf != CompressionFlags.NONE:
        blob = CompressionHelper.DECOMPRESSION_MAP[cf](blob, uncomp)
    br = EndianBinaryReader(blob)
    br.read_bytes(16)  # data hash
    for _ in range(br.read_int()):  # blocks
        br.read_u_int()
        br.read_u_int()
        br.read_u_short()
    names = []
    for _ in range(br.read_int()):
        br.read_long()
        br.read_long()
        br.read_u_int()
        names.append(br.read_string_to_null())
    return names


def load_catalog():
    import recon_bundles as rb
    rows, keys = rb.catalog(str(DATA_ROOT), str(GAME))
    return rows, keys


def full_closure(rows, keys, name):
    seen = set()
    stack = [name]
    while stack:
        x = stack.pop()
        if x in seen or x not in rows:
            continue
        seen.add(x)
        stack.extend(keys[i] for i in rows[x][3] if keys[i] not in seen)
    return seen


def build_cab_index(rows, local_keys):
    """扫描本地 bundle 的 header，得到 cab 名 → bundle key。"""
    cab = {}
    failed = []
    for k in local_keys:
        try:
            for nm in scan_bundle_cabs(str(DATA_ROOT / rows[k][0])):
                low = nm.lower()
                if not low.endswith(".ress"):
                    cab[simplify_name(nm)] = k
        except Exception as ex:  # 个别加密/异常包跳过
            failed.append([k, type(ex).__name__, str(ex)[:120]])
    return cab, failed


def reencode_texture(uri, max_side, quality, is_normal=False):
    """把 data URI 贴图缩到 max_side 并重编码；返回 (新 uri, 原始字节, 新字节)。"""
    if not isinstance(uri, str) or "," not in uri:
        return uri, 0, 0
    head, b64 = uri.split(",", 1)
    raw = base64.b64decode(b64)
    if not raw:
        return uri, 0, 0
    im = Image.open(io.BytesIO(raw))
    orig = len(raw)
    limit = 384 if is_normal else max_side
    q = 80 if is_normal else quality
    has_alpha = im.mode in ("RGBA", "LA") and im.getextrema()[-1][0] < 250
    im.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    if has_alpha:
        im.save(out, "PNG", optimize=True)
        mime = "data:image/png;base64,"
    else:
        im.convert("RGB").save(out, "JPEG", quality=q, optimize=True)
        mime = "data:image/jpeg;base64,"
    data = out.getvalue()
    if len(data) >= orig and im.size == Image.open(io.BytesIO(raw)).size:
        return uri, orig, orig
    return mime + base64.b64encode(data).decode("ascii"), orig, len(data)


def geometry_triangles(part):
    _, v, t = part
    verts = np.frombuffer(base64.b64decode(v), "<f4").reshape(-1, 5)
    idx = np.frombuffer(base64.b64decode(t), "<u4")
    return verts[idx].reshape(-1, 3, 5)[:, :, :3], idx


def make_thumbnail(model, png_path, size=640):
    """顶视高度/法线着色的地图缩略图（不需要 WebGL）。"""
    import colorsys
    import zlib

    all_tris = []
    for i, part in enumerate(model["parts"]):
        tris, _ = geometry_triangles(part)
        if not len(tris):
            continue
        all_tris.append((part[0], tris))
    if not all_tris:
        return None
    pos = np.vstack([t.reshape(-1, 3) for _, t in all_tris])
    lo, hi = pos.min(0), pos.max(0)
    span = np.maximum(hi - lo, 1e-6)
    # 顶视：x→横向，z→纵向；留 6% 边距
    scale = (size * 0.88) / max(span[0], span[2])
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2

    def proj(t):
        px = (t[:, :, 0] - cx) * scale + size / 2
        pz = -(t[:, :, 2] - cz) * scale + size / 2
        return px, pz

    entries = []
    for j, (tx, tris) in enumerate(all_tris):
        # 材质色：crc32 保证跨进程稳定，色相按材质散开
        hsh = (zlib.crc32((tx or f"part{j}").encode("utf8")) % 360)
        r, g, b = [int(c * 255) for c in colorsys.hsv_to_rgb(hsh / 360, 0.42, 0.80)]
        n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
        ln = np.linalg.norm(n, axis=1) + 1e-9
        up = np.abs(n[:, 1] / ln)  # 朝上程度
        hnorm = (tris[:, :, 1].mean(1) - lo[1]) / span[1]
        light = np.clip(0.45 + 0.35 * up + 0.35 * hnorm, 0.25, 1.25)
        px, pz = proj(tris)
        order = tris[:, :, 1].mean(1)
        for k in range(len(tris)):
            color = (int(min(255, r * light[k])), int(min(255, g * light[k])),
                     int(min(255, b * light[k])))
            entries.append((float(order[k]), [
                (float(px[k, 0]), float(pz[k, 0])),
                (float(px[k, 1]), float(pz[k, 1])),
                (float(px[k, 2]), float(pz[k, 2])),
            ], color))
    entries.sort(key=lambda x: x[0])
    im = Image.new("RGB", (size, size), (16, 24, 34))
    d = ImageDraw.Draw(im)
    for _, pts, color in entries:
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        if max(xs) - min(xs) < 0.4 and max(ys) - min(ys) < 0.4:
            continue
        d.polygon(pts, fill=color)
    png_path.parent.mkdir(parents=True, exist_ok=True)
    im.save(png_path, "PNG", optimize=True)
    return im.size


def load_model_from_js(js_path, prefab=None):
    """从已生成的 map_<id>.js 中取回单个 model（跳过 textures 等大字段）。"""
    text = js_path.read_text(encoding="utf-8")
    start = text.find("{")
    if start < 0:
        raise ValueError(f"不是有效的 map js: {js_path}")
    data = json.loads(text[start:].rstrip().rstrip(";"))
    models = data.get("models") or {}
    if prefab and prefab in models:
        model = models[prefab]
    elif models:
        model = next(iter(models.values()))
    else:
        model = None
    del data
    return model


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--map", choices=sorted(PRESETS), help="预设地图 id")
    ap.add_argument("--prefab", help="覆盖 prefab 名")
    ap.add_argument("--id", help="输出 id（map_<id>.js / CZR_MAP_<ID>）")
    ap.add_argument("--name", help="显示名")
    ap.add_argument("--tex-max", type=int, default=512)
    ap.add_argument("--tex-quality", type=int, default=82)
    ap.add_argument("--no-thumb", action="store_true")
    ap.add_argument("--thumb-only", action="store_true",
                    help="不重跑提取，读已有 map_<id>.js 只生成 map_<id>.png")
    ap.add_argument("--thumb-size", type=int, default=640)
    ap.add_argument("--keep-raw-textures", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="只统计，不写文件")
    args = ap.parse_args()

    preset = PRESETS.get(args.map or "museum", {})
    prefab = args.prefab or preset.get("prefab")
    map_id = args.id or preset.get("id") or "map"
    map_name = args.name or preset.get("name") or map_id
    if not prefab:
        ap.error("需要 --prefab 或已知 --map")

    out_dir = ROOT / "assets" / "3d" / "data" / "maps"
    if args.thumb_only:
        js_path = out_dir / f"map_{map_id}.js"
        if not js_path.is_file():
            raise SystemExit(f"找不到已有产物: {js_path}")
        t0 = time.time()
        model = load_model_from_js(js_path, prefab)
        if not model or not model.get("parts"):
            raise SystemExit(f"map_{map_id}.js 中没有可用几何: {js_path}")
        t_load = time.time() - t0
        t_th = time.time()
        png_path = out_dir / f"map_{map_id}.png"
        thumb = make_thumbnail(model, png_path, size=args.thumb_size)
        th_secs = time.time() - t_th
        size_bytes = png_path.stat().st_size if png_path.is_file() else 0
        rss = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
        print(f"缩略图(仅模式) {map_id}: {thumb} {size_bytes}B "
              f"load={t_load:.2f}s thumb={th_secs:.2f}s total={time.time()-t0:.2f}s "
              f"rssPeak={rss}MB -> {png_path}", flush=True)
        return

    t_all = time.time()
    rows, keys = load_catalog()
    # 一次 walk 本地 data 目录（比 5 万次 /sdcard stat 快得多）
    rels = set()
    for base, _dirs, files in os.walk(DATA_ROOT):
        for fn in files:
            rels.add(os.path.relpath(os.path.join(base, fn), DATA_ROOT))
    local_paths = {name for name, (rel, *_) in rows.items() if rel in rels}
    print(f"[1/5] catalog {len(rows)}，本地 {len(local_paths)}，{time.time()-t_all:.1f}s",
          flush=True)

    if prefab not in rows:
        raise SystemExit(f"catalog 中找不到 prefab: {prefab}")
    closure = full_closure(rows, keys, prefab)
    local_closure = sorted(k for k in closure if k in local_paths and (DATA_ROOT / rows[k][0]).is_file())
    missing_leaf = [
        {"name": k, "path": rows[k][0], "assets": rows[k][2][:4]}
        for k in sorted(closure)
        if k not in local_paths and rows[k][2]
    ]
    print(f"[2/5] 闭包 {len(closure)}，本地 {len(local_closure)}，缺非空叶子包 {len(missing_leaf)}",
          flush=True)

    t_idx = time.time()
    cab_index, scan_failed = build_cab_index(rows, local_closure)
    index_secs = time.time() - t_idx
    print(f"[3/5] CAB 索引 {len(cab_index)} 个（{index_secs:.1f}s，扫描失败 {len(scan_failed)}）",
          flush=True)

    import assets

    class LazyEnv(UnityPy.Environment):
        def __init__(self, cab, failed_cabs):
            super().__init__()
            self.cabindex = cab
            self.failed_cabs = failed_cabs
            self.lazy_loads = 0

        def find_file(self, name, is_dependency=True):
            try:
                return super().find_file(name, is_dependency)
            except FileNotFoundError:
                key = self.cabindex.get(simplify_name(name))
                if not key:
                    self.failed_cabs.add(simplify_name(name))
                    raise
                self.lazy_loads += 1
                path = assets.pathof(key)
                self.load_file(path.read_bytes(), name=key)
                return super().find_file(name, is_dependency)

    failed_cabs = set()
    env = LazyEnv(cab_index, failed_cabs)
    assets.shared = env
    assets.loaded.clear()
    assets.textures.clear()
    assets.errors.clear()
    assets.normal_maps.clear()
    assets.terrain_uv.clear()
    assets.water_settings.clear()

    # 预加载闭包中的本地包太多会爆内存（博物馆 ~900 包/914MB），这里靠 LazyEnv 按引用加载；
    # 但 prefab() 会先加载两层依赖，再按 CAB 懒加载剩余。
    t_ext = time.time()
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        model = assets.prefab(prefab)
    extract_secs = time.time() - t_ext
    if not model:
        raise SystemExit(f"提取失败：{prefab} 无几何输出\n{buf.getvalue()[:2000]}")

    dbg_lines = [l for l in buf.getvalue().splitlines() if l.startswith("DBG")]
    missing_cabs_runtime = sorted(set(re.findall(r"File (cab-[0-9a-f]+) not found", buf.getvalue())) |
                                  failed_cabs)
    geo_raw = sum(len(p[1]) + len(p[2]) for p in model["parts"])
    tex_count = len(assets.textures)
    raw_tex_bytes = sum(len(v) for v in assets.textures.values())
    print(f"[4/5] 提取完成 {extract_secs:.1f}s：tri={model['tri']} parts={len(model['parts'])} "
          f"lights={len(model['lights'])} tex={tex_count} geo_b64={geo_raw/1e6:.2f}MB "
          f"err={sum(assets.errors.values())} 缺CAB={len(missing_cabs_runtime)}", flush=True)

    # 贴图重编码（默认 512 / q82）；normal map 用 384 / q80
    t_tex = time.time()
    old_textures = dict(assets.textures)
    new_textures = {}
    normal_keys = set(assets.normal_maps.values())
    for name, uri in old_textures.items():
        is_normal = name.startswith("N_") or name in normal_keys
        if args.keep_raw_textures:
            new_textures[name] = uri
        else:
            new_textures[name] = reencode_texture(
                uri, args.tex_max, args.tex_quality, is_normal)[0]
    compact_tex_bytes = sum(len(v) for v in new_textures.values())
    tex_secs = time.time() - t_tex

    stats = {
        "id": map_id,
        "name": map_name,
        "prefab": prefab,
        "closureBundles": len(closure),
        "localClosureBundles": len(local_closure),
        "cabIndex": len(cab_index),
        "timings": {
            "index": round(index_secs, 2),
            "extract": round(extract_secs, 2),
            "texture": round(tex_secs, 2),
            "total": round(time.time() - t_all, 2),
        },
        "models": 1,
        "tris": model["tri"],
        "parts": len(model["parts"]),
        "materials": sorted({p[0] for p in model["parts"]}),
        "lights": len(model["lights"]),
        "textures": tex_count,
        "geometryBase64Bytes": geo_raw,
        "textureBase64BytesRaw": raw_tex_bytes,
        "textureBase64Bytes": compact_tex_bytes,
        "texMaxSide": args.tex_max,
        "texQuality": args.tex_quality,
        "errors": dict(assets.errors),
        "missingLeafBundles": missing_leaf,
        "missingCabs": missing_cabs_runtime,
        "dbgLines": len(dbg_lines),
        "lazyLoads": env.lazy_loads,
        "scanFailed": scan_failed,
        "rssPeakMB": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1),
        "fileBytes": 0,
    }

    data = {
        "id": map_id,
        "name": map_name,
        "prefab": prefab,
        "models": {prefab: model},
        "textures": new_textures,
        "normals": dict(assets.normal_maps),
        "terrainUV": list(assets.terrain_uv),
        "sky": {},
        "water": dict(assets.water_settings),
        "stats": stats,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    out_js = out_dir / f"map_{map_id}.js"
    prefix = f"window.CZR_MAP_{re.sub(r'[^A-Za-z0-9_]', '_', map_id).upper()}="
    if not args.dry_run:
        text = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        # 回填最终文件大小（多一两次序列化，微不足道）
        data["stats"]["fileBytes"] = len(text.encode("utf-8"))
        text = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        data["stats"]["fileBytes"] = len(text.encode("utf-8"))
        text = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        out_js.write_text(text, encoding="utf-8")
        stats["fileBytes"] = out_js.stat().st_size

    thumb = None
    if not args.no_thumb and not args.dry_run:
        t_th = time.time()
        png_path = out_dir / f"map_{map_id}.png"
        thumb = make_thumbnail(model, png_path, size=args.thumb_size)
        stats["thumbnailBytes"] = png_path.stat().st_size
        stats["timings"]["thumbnail"] = round(time.time() - t_th, 2)
        print(f"缩略图 {thumb} {stats['thumbnailBytes']}B {stats['timings']['thumbnail']}s",
              flush=True)

    # 若缩略图后 stats 有新增字段，不回写 js，仅命令行/报告使用
    stats["fileMB"] = round(stats["fileBytes"] / 1e6, 2)
    stats["geoMB"] = round(geo_raw / 1e6, 2)
    stats["texRawMB"] = round(raw_tex_bytes / 1e6, 2)
    stats["texMB"] = round(compact_tex_bytes / 1e6, 2)
    print("[5/5] " + json.dumps(stats, ensure_ascii=False, indent=1), flush=True)
    if not args.dry_run:
        print(f"OUT {out_js} ({stats['fileBytes']} bytes)")


if __name__ == "__main__":
    main()
