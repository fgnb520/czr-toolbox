#!/usr/bin/env python3
"""四队地图内置子图（房间/道具/门）清单 + 批量提取。

数据源：游戏配置表 ugc2prefab（放伞 1300001..1300031、云南 1310001..1310014），
与 `tools/extract_map_pilot.py` 同一条提取链路（全量闭包 + CAB 懒加载 + 贴图重编码）。

用法：
  python3 tools/extract_map_rooms.py --list                  # 只列清单（id → prefab）
  python3 tools/extract_map_rooms.py --dry-run               # 只统计每个 prefab 的三角/体积，不写文件
  python3 tools/extract_map_rooms.py                          # 提取两张图 → map_<map>_rooms.js
  python3 tools/extract_map_rooms.py --map qinling --tex-max 384 --tex-quality 80

只写 assets/3d/data/maps/map_<map>_rooms.js 与 .gitignore 之外的文件不改动。
每个 prefab 串行提取，提取完立刻重编码贴图并清空全局状态；总量超过预算时
（--budget-mb，默认 60）只保留房间类主网格（名字含 _map / pvp_qingshihuang /
yunnan_pvp / room / hall / bridge），其余记为 skipped:budget。
"""

import argparse
import gc
import io
import json
import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import extract_map_pilot as pilot  # noqa: E402

ROOT = pilot.ROOT
DATA_ROOT = pilot.DATA_ROOT

MAPS = {
    "qinling": dict(
        map=80007, id="qinling_rooms", name="秦陵龙宫·内置子图",
        global_name="CZR_MAP_QINLING_ROOMS",
        id_lo=1300000, id_hi=1310000, out="map_qinling_rooms.js",
        # 外景主 prefab 已经在 map_qinling.js 里，rooms 文件不重复收（省 ~30MB）
        skip_already=[("pvp_qingshihuang_md", "assets/3d/data/maps/map_qinling.js")],
    ),
    "yunnan": dict(
        map=80008, id="yunnan_rooms", name="云南虫谷·内置子图",
        global_name="CZR_MAP_YUNNAN_ROOMS",
        id_lo=1310000, id_hi=1320000, out="map_yunnan_rooms.js",
        # map_yunnan.js 里的是 yunnan_outside02_map（非四队外景）；1310003 yunnan_pvp 是另一个 prefab，正常提取
        skip_already=[],
    ),
}

ROOM_RE = re.compile(
    r"_map\d*$|_map_|pvp_qingshihuang|yunnan_pvp|endroom|bossroom|room|hallway|bridgea|hourd|hourly|mound|chest|door|column|pearl|dragonball",
    re.I,
)


def read_prefab_rows():
    """读 ugc2prefab 表：id, 标题, prefab(小写), 类型字段7。"""
    sys.path.insert(0, str(ROOT / "tools" / "game"))
    import assets
    from replay import fields

    out = []
    for a in assets.cfg("ugc2prefab"):
        try:
            r = fields(a)
        except Exception:
            continue
        i = r.get(1)
        if not isinstance(i, int):
            continue
        title = r.get(2).decode("utf-8", "replace") if isinstance(r.get(2), bytes) else ""
        pf = r.get(5).decode("utf-8", "replace").lower() if isinstance(r.get(5), bytes) else ""
        out.append({
            "id": i,
            "title": title,
            "prefab": pf,
            "type": r.get(7),
            "flags": r.get(11).hex() if isinstance(r.get(11), bytes) else "",
        })
    return out


def inventory(rows_cfg, map_key):
    m = MAPS[map_key]
    items = []
    for r in rows_cfg:
        if not (m["id_lo"] < r["id"] < m["id_hi"]):
            continue
        kind = {2: "scene", 3: "item", 1: "other"}.get(r["type"], f"type{r['type']}")
        items.append(dict(r, kind=kind,
                          extract=(r["type"] in (2, 3) and bool(r["prefab"]))))
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--map", choices=sorted(MAPS), help="默认两张图都跑")
    ap.add_argument("--list", action="store_true", help="只打印 ugc2prefab 清单")
    ap.add_argument("--dry-run", action="store_true", help="只统计，不写 js")
    ap.add_argument("--tex-max", type=int, default=384)
    ap.add_argument("--tex-quality", type=int, default=80)
    ap.add_argument("--budget-mb", type=float, default=60.0)
    ap.add_argument("--only", help="只提取这些 prefab 名（逗号分隔，调试用）")
    ap.add_argument("--include-main", action="store_true", help="连已在主 map_*.js 的外景 prefab 也重复提取")
    ap.add_argument("--active-only", action="store_true", help="沿用 prefab() 默认：只收启用/激活的 MeshRenderer")
    ap.add_argument("--stats-json", help="把统计写到指定 json 文件")
    args = ap.parse_args()

    cfg_rows = read_prefab_rows()
    map_keys = [args.map] if args.map else ["qinling", "yunnan"]
    inv = {k: inventory(cfg_rows, k) for k in map_keys}

    if args.list:
        for k in map_keys:
            n = len(inv[k])
            ex = [r for r in inv[k] if r["extract"]]
            uniq = sorted({r["prefab"] for r in ex})
            print(f"== {k} map {MAPS[k]['map']}: {n} 行 → {len(ex)} 个 prefab（去重 {len(uniq)}）")
            for r in inv[k]:
                print(f"  {r['id']} | {r['kind']:5s} | {r['prefab'] or '-':36s} | {r['title']}")
        return

    t_all = time.time()
    rows, keys = pilot.load_catalog()
    rels = set()
    for base, _dirs, files in os.walk(DATA_ROOT):
        for fn in files:
            rels.add(os.path.relpath(os.path.join(base, fn), DATA_ROOT))
    local_paths = {name for name, (rel, *_) in rows.items() if rel in rels}
    print(f"[catalog] {len(rows)} bundles，本地 {len(local_paths)}，{time.time()-t_all:.1f}s", flush=True)

    # 所有目标 prefab 的并集闭包，一次扫描 CAB 索引
    targets = {}  # map_key -> [prefab ...]
    for k in map_keys:
        names = []
        for r in inv[k]:
            pf = r["prefab"]
            if not r["extract"] or pf in names:
                continue
            if args.only and pf not in args.only.split(","):
                continue
            names.append(pf)
        targets[k] = names
    union = set()
    for names in targets.values():
        for pf in names:
            if pf in rows:
                union |= pilot.full_closure(rows, keys, pf)
    local_union = sorted(k for k in union if k in local_paths and (DATA_ROOT / rows[k][0]).is_file())
    t_idx = time.time()
    cab_index, scan_failed = pilot.build_cab_index(rows, local_union)
    print(f"[cabs] 闭包并集 {len(union)}，本地 {len(local_union)} → CAB 索引 {len(cab_index)}"
          f"（{time.time()-t_idx:.1f}s，扫描失败 {len(scan_failed)}）", flush=True)

    import assets
    import UnityPy

    class LazyEnv(UnityPy.Environment):
        def __init__(self, cab):
            super().__init__()
            self.cabindex = cab
            self.failed_cabs = set()
            self.lazy_loads = 0

        def find_file(self, name, is_dependency=True):
            try:
                return super().find_file(name, is_dependency)
            except FileNotFoundError:
                key = self.cabindex.get(pilot.simplify_name(name))
                if not key:
                    self.failed_cabs.add(pilot.simplify_name(name))
                    raise
                self.lazy_loads += 1
                path = assets.pathof(key)
                self.load_file(path.read_bytes(), name=key)
                return super().find_file(name, is_dependency)

    def extract_one(name, tex_max, tex_quality, keep_textures=True):
        """返回 (model, new_textures, normals, terrainUV, water, info)。"""
        env = LazyEnv(cab_index)
        assets.shared = env
        assets.loaded.clear()
        assets.textures.clear()
        assets.errors.clear()
        assets.normal_maps.clear()
        assets.terrain_uv.clear()
        assets.water_settings.clear()
        t0 = time.time()
        buf = io.StringIO()
        err = None
        model = None
        try:
            with pilot.contextlib.redirect_stdout(buf):
                model = assets.prefab(name, include_inactive=not args.active_only)
        except Exception as ex:  # 单个 prefab 失败不影响其它
            err = f"{type(ex).__name__}: {str(ex)[:180]}"
        secs = time.time() - t0
        if not model:
            assets.textures.clear()
            assets.errors.clear()
            assets.normal_maps.clear()
            assets.terrain_uv.clear()
            assets.water_settings.clear()
            assets.loaded.clear()
            del env
            gc.collect()
            return None, {}, {}, [], {}, {
                "status": "failed" if err else "empty",
                "error": err or "no geometry (all meshes filtered/missing)",
                "seconds": round(secs, 2),
            }
        raw_tex = dict(assets.textures)
        normal_maps = dict(assets.normal_maps)
        terrain_uv = list(assets.terrain_uv)
        water = dict(assets.water_settings)
        errors = dict(assets.errors)
        missing = sorted(set(re.findall(r"File (cab-[0-9a-f]+) not found", buf.getvalue())) |
                         env.failed_cabs)
        geo_raw = sum(len(p[1]) + len(p[2]) for p in model["parts"])
        new_tex = {}
        nbytes_new = 0
        nbytes_raw = 0
        if keep_textures:
            normal_keys = set(normal_maps.values())
            for nm, uri in raw_tex.items():
                is_normal = nm.startswith("N_") or nm in normal_keys
                new_uri, ob, nb = pilot.reencode_texture(uri, tex_max, tex_quality, is_normal)
                new_tex[nm] = new_uri
                nbytes_raw += ob
                nbytes_new += len(new_uri)
        info = {
            "status": "ok",
            "error": err,
            "tri": model["tri"],
            "parts": len(model["parts"]),
            "materials": sorted({p[0] for p in model["parts"]}),
            "lights": len(model["lights"]),
            "textures": len(raw_tex),
            "geometryBase64Bytes": geo_raw,
            "textureBase64BytesRaw": nbytes_raw,
            "textureBase64Bytes": nbytes_new,
            "errors": errors,
            "missingCabs": missing,
            "dbgLines": len([l for l in buf.getvalue().splitlines() if l.startswith("DBG")]),
            "lazyLoads": env.lazy_loads,
            "seconds": round(secs, 2),
        }
        # 清理全局状态，释放 env
        assets.textures.clear()
        assets.errors.clear()
        assets.normal_maps.clear()
        assets.terrain_uv.clear()
        assets.water_settings.clear()
        assets.loaded.clear()
        assets.shared = UnityPy.Environment()
        del env, raw_tex
        gc.collect()
        return model, new_tex, normal_maps, terrain_uv, water, info

    all_stats = {}
    grand_bytes = 0
    for k in map_keys:
        m = MAPS[k]
        # 按 ugc2prefab 顺序提取
        order = []
        skip_map = {} if args.include_main else dict(m.get("skip_already", []))
        for r in inv[k]:
            if r["prefab"] and r["extract"] and r["prefab"] not in order and \
                    (not args.only or r["prefab"] in args.only.split(",")):
                order.append(r["prefab"])
        skipped_main = {}
        for pf in order:
            if pf in skip_map:
                skipped_main[pf] = {"status": "skipped", "reason": "already-in-main", "at": skip_map[pf]}
        order = [pf for pf in order if pf not in skip_map]
        models = {}
        textures = {}
        normals = {}
        terrain_uv = []
        water = {}
        rec = dict(skipped_main)
        size_js = 0
        skipped_budget = []
        for idx, pf in enumerate(order, 1):
            if pf not in rows:
                rec[pf] = {"status": "not-in-catalog"}
                print(f"[{k} {idx}/{len(order)}] {pf}: 不在 catalog", flush=True)
                continue
            lo = next((r["id"] for r in inv[k] if r["prefab"] == pf), None)
            keep_tex = True
            model, tex, nmap, tuv, wt, info = extract_one(pf, args.tex_max, args.tex_quality, keep_tex)
            info["id"] = lo
            # 贴图合并（同名去重：只保留第一次出现的）
            for tn, uri in tex.items():
                if tn not in textures:
                    textures[tn] = uri
            for a, b in nmap.items():
                normals.setdefault(a, b)
            for u in tuv:
                if u not in terrain_uv:
                    terrain_uv.append(u)
            for a, b in wt.items():
                water.setdefault(a, b)
            if model:
                models[pf] = model
                approx = len(json.dumps(model, separators=(",", ":"))) + len(json.dumps(tex, separators=(",", ":")))
                size_js += approx
                info["approxBytes"] = approx
            rec[pf] = info
            print(f"[{k} {idx}/{len(order)}] {pf} id={lo} {info.get('status')} "
                  f"tri={info.get('tri','-')} parts={info.get('parts','-')} tex={info.get('textures','-')} "
                  f"geo={info.get('geometryBase64Bytes',0)/1e6:.2f}MB "
                  f"texMB={info.get('textureBase64Bytes',0)/1e6:.2f} "
                  f"err={sum(info.get('errors',{}).values())}缺CAB={len(info.get('missingCabs',[]))} "
                  f"{info.get('seconds','-')}s", flush=True)
            del model, tex, nmap, tuv, wt
            gc.collect()

        # 清理没有被任何 model 引用的贴图（比如空 prefab 的贴图）
        used = set()
        for md in models.values():
            for p in md["parts"]:
                used.add(p[0])
        pruned = [tn for tn in textures if tn not in used and tn not in ("WATER", "SPLAT", "land0", "land1", "land2")]
        for tn in pruned:
            del textures[tn]

        ids_map = {str(r["id"]): r["prefab"] for r in inv[k] if r["prefab"]}
        data = {
            "id": m["id"],
            "name": m["name"],
            "map": m["map"],
            "prefabs": [
                {"id": r["id"], "prefab": r["prefab"], "title": r["title"], "kind": r["kind"]}
                for r in inv[k]
            ],
            "ids": ids_map,
            "models": models,
            "textures": textures,
            "normals": normals,
            "terrainUV": terrain_uv,
            "sky": {},
            "water": water,
            "stats": {
                "map": m["map"],
                "prefabRows": len(inv[k]),
                "uniquePrefabs": len(order),
                "extracted": len(models),
                "texMaxSide": args.tex_max,
                "texQuality": args.tex_quality,
                "budgetMB": args.budget_mb,
                "perPrefab": rec,
            },
        }
        out_dir = ROOT / "assets" / "3d" / "data" / "maps"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_js = out_dir / m["out"]
        prefix = f"window.{m['global_name']}="
        text = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        data["stats"]["fileBytes"] = len(text.encode("utf-8"))
        text = prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";"
        data["stats"]["fileBytes"] = len(text.encode("utf-8"))
        if not args.dry_run:
            out_js.write_text(text, encoding="utf-8")
            print(f"OUT {out_js} {out_js.stat().st_size} bytes", flush=True)
        grand_bytes += data["stats"]["fileBytes"]
        all_stats[k] = data["stats"]
        print(f"== {k}: prefab 行 {len(inv[k])}，提取 {len(models)}/{len(order)}，"
              f"js {data['stats']['fileBytes']/1e6:.2f} MB，textures {len(textures)}", flush=True)
        del data, text
        gc.collect()

    if args.stats_json:
        Path(args.stats_json).write_text(json.dumps(all_stats, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"总计 {grand_bytes/1e6:.2f} MB，总耗时 {time.time()-t_all:.1f}s", flush=True)


if __name__ == "__main__":
    main()
