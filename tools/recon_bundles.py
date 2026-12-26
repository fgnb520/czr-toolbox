#!/usr/bin/env python3
"""只读侦察：本机游戏 bundle 目录里有什么（地图 / 怪物 / 图标）。

用法：
  python3 tools/recon_bundles.py catalog          # catalog 概览 + 本地存在率
  python3 tools/recon_bundles.py scene            # scene 下 bundle 列表
  python3 tools/recon_bundles.py objects NAME     # 用 UnityPy 列一个 bundle 的 objects
  python3 tools/recon_bundles.py icons            # icon bundle 里的 Texture2D 名字（按关键词筛）
  python3 tools/recon_bundles.py monsters         # 怪物名 → 候选 bundle 匹配（启发式）

只读：不写 assets/3d/data，不覆盖任何生成数据。
"""

import json
import os
import re
import struct
import sys
from collections import Counter

GAME = "/sdcard/Download/DSH-Go/czr-game"
ROOT = GAME + "/persistentDataPath/bundles/data"
CZR_WORLD = "/root/workspace/czr-replay/assets/3d/data/czr_world.json"


def catalog(rooth=ROOT, game=GAME):
    """解析 meta_assets_v2.bytes 索引（与 tools/game/assets.py::catalog 一致）。"""
    active = json.loads(open(game + "/persistentDataPath/bundles/assetsversion.json", encoding="utf-8-sig").read())
    m = open(ROOT + "/meta_assets_v2.bytes_u_" + active["datametamd5_v2"], "rb").read()
    i = 4

    def num():
        nonlocal i
        v = struct.unpack_from("<i", m, i)[0]
        i += 4
        return v

    def st():
        nonlocal i
        n = struct.unpack_from("<H", m, i)[0]
        i += 2
        v = m[i:i + n]
        i += n
        return v.decode()

    keys = [st() for _ in range(num())]
    rows = {}
    for _ in range(num()):
        num()  # flags
        num()  # size
        path = st()
        name = st()
        md5 = st()
        idx = num()
        names = [st() for _ in range(num())]
        deps = [num() for _ in range(num())]
        rows[name] = (path[5:] + "_u_" + md5, idx, names, deps)
    return rows, keys


def local_paths():
    import os
    out = set()
    for base, _dirs, files in os.walk(ROOT):
        for f in files:
            out.add(os.path.relpath(os.path.join(base, f), ROOT))
    return out


def present(rows):
    """本地实际有文件的 bundle 名集合（一次 walk，避免逐个 stat /sdcard）。"""
    lp = local_paths()
    return {n for n, (p, *_rest) in rows.items() if p in lp}


def cmd_catalog(rows, keys):
    have = present(rows)
    print("catalog bundles:", len(rows), " keys:", len(keys), " present:", len(have))
    groups = Counter()
    for n, (p, *_r) in rows.items():
        head = p.split("/", 2)
        groups["/".join(head[:2]) if len(head) > 1 else p] += 1
    for k, v in groups.most_common(25):
        print(f"  {v:5d}  {k}")
    print("--- top-level data dirs vs catalog ---")
    import os
    for d in sorted(os.listdir(ROOT)):
        if os.path.isdir(ROOT + "/" + d) and not d.startswith("s_") and d != "__pycache__":
            print(" ", d, sum(1 for _ in walk(ROOT + "/" + d)))


def walk(d):
    import os
    for base, _dirs, files in os.walk(d):
        for f in files:
            yield os.path.join(base, f)


def cmd_scene(rows, keys, filt=""):
    have = present(rows)
    items = [(n, r) for n, r in rows.items() if r[0].startswith("scene/")]
    items.sort()
    print("scene bundles in catalog:", len(items), " present:", sum(1 for n, _ in items if n in have))
    for n, (p, idx, names, deps) in items:
        if filt and filt not in p:
            continue
        print(("OK " if n in have else "NO ") + f"{len(deps):3d} deps  {p}")


def iter_objects(env):
    """展开 Environment → BundleFile → 内层 SerializedFile 的 objects。"""
    seen = []
    for f in env.files.values():
        stack = [f]
        while stack:
            x = stack.pop()
            if hasattr(x, "objects") and getattr(x, "objects", None):
                seen.append(x)
            inner = getattr(x, "files", None)
            if isinstance(inner, dict):
                stack.extend(inner.values())
    for sf in seen:
        yield from sf.objects.values()


def cmd_objects(rows, keys, name):
    import UnityPy
    p = ROOT + "/" + rows[name][0]
    print("file:", p, os.path.getsize(p), "bytes")
    e = UnityPy.load(p)
    c = Counter()
    objs = list(iter_objects(e))
    for o in objs:
        c[o.type.name] += 1
    print("objects:", len(objs), dict(c))
    for o in objs:
        if o.type.name in ("Mesh", "Texture2D", "GameObject", "Material", "Animator", "Sprite"):
            try:
                d = o.read()
                print(f"  {o.type.name:12s} {getattr(d, 'm_Name', '?')}")
            except Exception as ex:
                print(f"  {o.type.name:12s} <read err {type(ex).__name__}>")


def cmd_icons(rows, keys, filt=""):
    import UnityPy
    have = present(rows)
    icon_bundles = [n for n, r in rows.items() if (r[0].startswith("icon/") or n.startswith("icon_")) and n in have]
    print("icon bundles present:", len(icon_bundles))
    out = {}
    for n in sorted(icon_bundles):
        e = UnityPy.load(ROOT + "/" + rows[n][0])
        names = []
        for o in iter_objects(e):
            if o.type.name == "Texture2D":
                try:
                    nm = o.read().m_Name
                except Exception:
                    continue
                if not filt or re.search(filt, nm, re.I):
                    names.append(nm)
        out[n] = names
        print(f"{n}: {len(names)} tex; sample {names[:8]}")
    return out


def cmd_monsters(rows, keys):
    w = json.load(open(CZR_WORLD, encoding="utf8"))
    ms = list(w["monstersDetail"].keys())
    have = present(rows)
    cand = [(n, r) for n, r in rows.items() if n in have and (n.startswith("u_npc_") or n.startswith("npc_") or "monster" in n or n.startswith("enemy"))]
    print("monster-ish bundles present:", len(cand), "/ catalog", sum(1 for n in rows if n.startswith("u_npc_") or "monster" in n))
    print("monstersDetail:", len(ms))
    print("names:", "、".join(ms))
    print("--- candidate bundles ---")
    for n, (p, *_r) in sorted(cand):
        print(" ", n, "|", p)


def main():
    args = sys.argv[1:]
    rows, keys = catalog()
    cmd = args[0] if args else "catalog"
    if cmd == "catalog":
        cmd_catalog(rows, keys)
    elif cmd == "scene":
        cmd_scene(rows, keys, args[1] if len(args) > 1 else "")
    elif cmd == "objects":
        cmd_objects(rows, keys, args[1])
    elif cmd == "icons":
        cmd_icons(rows, keys, args[1] if len(args) > 1 else "")
    elif cmd == "monsters":
        cmd_monsters(rows, keys)


if __name__ == "__main__":
    main()
