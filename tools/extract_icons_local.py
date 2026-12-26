#!/usr/bin/env python3
"""从本机 icon bundle 提取怪物图标 + 回收物图标（只读 bundle，写 data/icons_items）。

用法：
  python3 tools/extract_icons_local.py            # 提取 + 回填 czr_world.json + 写 monster_icons.json
  python3 tools/extract_icons_local.py --dry-run  # 只统计，不写任何文件

数据源：
  /sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data/icon/*.ab_*
  游戏配置表 ugc2prefab（字段 2=怪物名，字段 37=官方图标名）
  游戏配置表 ugc2item（字段 2=名称，字段 49=图标名）

产出（均在仓库内）：
  assets/3d/data/icons_items/mon_<英文>.png          256×256 怪物图标（葫芦/风筝角标）
  assets/3d/data/icons_items/<配置图标名>.png        64×64 回收物图标（与现有 icons_items 一致）
  assets/3d/data/native/monster_icons.json           {怪物名: {icon, source}}
  assets/3d/data/czr_world.json                      仅给缺 i 的 recyclables 补 i 字段（保持紧凑 JSON）

说明：
  - 怪物图标优先用 ugc2prefab 字段 37 的官方图标名；NM 变种若本地没有 Calabash_*_NM，
    退到 Kite_*_NM（同款暗色立绘，风筝角标），再退到基础 Calabash 图。
  - 只给原本没有 i 字段的回收物补 i，已有字段一律不动。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "assets/3d/data"
ICON_DIR = DATA / "icons_items"
NATIVE_DIR = DATA / "native"
GAME_DIR = Path(os.getenv("PRETERNATURAL_GAME_DIR", "/sdcard/Download/DSH-Go/czr-game"))
BUNDLE_ICON_DIR = GAME_DIR / "persistentDataPath/bundles/data/icon"

# 怪物名（czr_world.json monstersDetail）与 ugc2prefab 名称不一致的别名
MONSTER_ALIASES = {
    "大鸭子": "鸭子",
    "精绝王后": "精绝女皇",
    "AI假人": "假人",      # 事件变种，同假人模型
    "远古巨鲶": "巨鲶",    # 无独立图标，沿用基础怪
}

# 配置表里查不到、按贴图画面人工核对的无限梦境变种（ugc2prefab 无 37 字段）
MANUAL_MONSTER_ICONS = {
    "木乃伊兵俑": "ItemIcon_Calabash_TerraCotta_3",       # 绷带兵俑
    "木乃伊二熊": "ItemIcon_Calabash_Bear_4",             # 绷带熊
    "骑士大熊": "ItemIcon_Calabash_Bear_3",               # 骑士盔甲熊
    "骑士胖兵俑": "ItemIcon_Calabash_TerraCotta_Fat_3",   # 骑士盔甲兵俑
    "陶偶": "ItemIcon_Calabash_Marionette_3",             # 陶土人头
    "洋娃娃": "ItemIcon_Calabash_PaperDoll_3_1",          # 洋娃娃（3 色变体取 _1 蓝）
}


def load_unitypy():
    try:
        import UnityPy
    except ImportError:
        raise SystemExit("缺少 UnityPy：pip install UnityPy")
    return UnityPy


def load_game_tables():
    """读取 ugc2prefab / ugc2item / climbingitem。返回 (prefab_icon, item_icons, climb_icons)。"""
    game_tools = ROOT / "tools/game"
    if str(game_tools) not in sys.path:
        sys.path.insert(0, str(game_tools))
    try:
        import assets  # type: ignore
        from replay import fields  # type: ignore
    except Exception as e:  # pragma: no cover
        print(f"[warn] 配置表不可用（{e}），跳过官方映射")
        return {}, {}, {}

    def rows(name):
        out = []
        try:
            it = assets.cfg(name)
        except Exception:
            return out
        for raw in it:
            try:
                z = fields(raw)
            except Exception:
                continue
            out.append({
                k: (v.decode("utf-8", "replace") if isinstance(v, bytes) else v)
                for k, v in z.items()
            })
        return out

    prefab_icon = {}
    for r in rows("ugc2prefab"):
        nm, ic = r.get(2), r.get(37)
        if isinstance(nm, str) and isinstance(ic, str) and ic.strip():
            prefab_icon.setdefault(nm, ic.strip())

    item_icons = {}
    for r in rows("ugc2item"):
        nm, ic = r.get(2), r.get(49)
        if not isinstance(nm, str) or not (isinstance(ic, str) and ic.strip()):
            continue
        lst = item_icons.setdefault(nm, [])
        ic = ic.strip()
        if ic not in lst:
            lst.append(ic)

    climb_icons = {}
    for r in rows("climbingitem"):
        nm, ic = r.get(2), r.get(24)
        if isinstance(nm, str) and isinstance(ic, str) and ic.strip():
            climb_icons.setdefault(nm, ic.strip())
    return prefab_icon, item_icons, climb_icons


def index_textures(UnityPy):
    """贴图名 -> (bundle_path, width, height, bundle_name)。"""
    idx = {}
    if not BUNDLE_ICON_DIR.is_dir():
        raise SystemExit(f"找不到 icon bundle 目录：{BUNDLE_ICON_DIR}")
    for f in sorted(BUNDLE_ICON_DIR.iterdir()):
        if not f.is_file():
            continue
        try:
            env = UnityPy.load(str(f))
        except Exception as e:
            print(f"[warn] 读取失败 {f.name}: {e}")
            continue
        bname = f.name.split(".")[0]
        for obj in env.objects:
            if obj.type.name != "Texture2D":
                continue
            try:
                tex = obj.read()
                name = tex.m_Name
            except Exception:
                continue
            if name not in idx:
                idx[name] = (f, int(getattr(tex, "m_Width", 0)), int(getattr(tex, "m_Height", 0)), bname)
    return idx


def extract_textures(UnityPy, textures, wanted, namer, out_size=None, dry_run=False):
    """从 bundle 提取 wanted 名称集合的贴图 → {source_name: out_filename}。"""
    need = {n for n in wanted if n in textures}
    by_bundle = {}
    for name in need:
        by_bundle.setdefault(textures[name][0], set()).add(name)

    saved = {}
    for f, names in sorted(by_bundle.items(), key=lambda kv: str(kv[0])):
        env = UnityPy.load(str(f))
        for obj in env.objects:
            if obj.type.name != "Texture2D":
                continue
            try:
                tex = obj.read()
            except Exception:
                continue
            if tex.m_Name not in names:
                continue
            out = namer(tex.m_Name)
            if dry_run:
                saved[tex.m_Name] = out
                continue
            try:
                im = tex.image
            except Exception as e:
                print(f"[warn] 解码失败 {tex.m_Name}: {e}")
                continue
            if out_size:
                from PIL import Image
                im = im.resize(out_size, Image.Resampling.LANCZOS)
            im.save(ICON_DIR / out, "PNG")
            saved[tex.m_Name] = out
        del env
    return saved


def norm_icon_filename(icon_name: str) -> str:
    s = icon_name.strip().replace("/", "_").replace("\\", "_")
    s = re.sub(r"[^A-Za-z0-9_.-]+", "_", s)
    if not s.lower().endswith(".png"):
        s += ".png"
    return s


def monster_slug(source_name: str) -> str:
    s = source_name
    for prefix in ("ItemIcon_Calabash_", "ltemlcon_Calabash_", "Kite_"):
        if s.startswith(prefix):
            s = s[len(prefix):]
            break
    s = re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_").lower()
    return s or "unknown"


def resolve_monster_icon(monster, prefab_icon, tex_names):
    """返回 (实际贴图名, 是否 fallback) 或 (None, False)。"""
    official = prefab_icon.get(monster)
    if not official and monster in MONSTER_ALIASES:
        official = prefab_icon.get(MONSTER_ALIASES[monster])
    if not official and monster in MANUAL_MONSTER_ICONS:
        official = MANUAL_MONSTER_ICONS[monster]
    if not official:
        return None, False

    candidates = [official]
    if official.startswith("ltemlcon_"):
        candidates.append("ItemIcon_" + official[len("ltemlcon_"):])
    if official.startswith("ItemIcon_Calabash_"):
        stem = official[len("ItemIcon_Calabash_"):]
        if stem.endswith("_NM"):
            candidates.append("Kite_" + stem)                 # 暗色变种 Kite_<X>_NM
            candidates.append("ItemIcon_Calabash_" + stem[:-3])  # 回退基础立绘
    for cand in candidates:
        if cand in tex_names:
            return cand, cand != official
    return None, False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    UnityPy = load_unitypy()
    world_path = DATA / "czr_world.json"
    world = json.loads(world_path.read_text(encoding="utf8"))
    monsters = list(world.get("monstersDetail", {}).keys())
    recyclables = world.get("recyclables", {})

    textures = index_textures(UnityPy)
    tex_names = set(textures)
    print(f"icon bundle 贴图：{len(textures)} 个唯一名字（{BUNDLE_ICON_DIR}）")

    prefab_icon, item_icons, climb_icons = load_game_tables()

    # ---------- 1. 怪物 ----------
    monster_map = {}   # monster -> (source_tex, fallback)
    unmatched = []
    for m in monsters:
        src, fb = resolve_monster_icon(m, prefab_icon, tex_names)
        if src:
            monster_map[m] = (src, fb)
        else:
            unmatched.append(m)

    # 贴图 → mon_<英文>.png（同一张贴图只存一份；slug 冲突时加源名前缀）
    src_to_file = {}
    used = set()
    for src, _fb in monster_map.values():
        if src in src_to_file:
            continue
        base = "mon_" + monster_slug(src) + ".png"
        if base in used:
            base = "mon_" + monster_slug(src) + "_" + re.sub(r"[^a-z0-9]+", "", src.lower())[:6] + ".png"
        src_to_file[src] = base
        used.add(base)

    monster_out = extract_textures(
        UnityPy, textures, set(src_to_file),
        lambda n: src_to_file[n], None, args.dry_run,
    )

    monster_icons = {}
    if not args.dry_run:
        for m in monsters:
            if m not in monster_map:
                continue
            src, _fb = monster_map[m]
            fn = monster_out.get(src)
            if not fn:
                continue
            monster_icons[m] = {
                "icon": f"assets/3d/data/icons_items/{fn}",
                "source": src,
            }
        NATIVE_DIR.mkdir(parents=True, exist_ok=True)
        (NATIVE_DIR / "monster_icons.json").write_text(
            json.dumps(monster_icons, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
        )

    # ---------- 2. 回收物 ----------
    no_i = [k for k, v in recyclables.items() if not (isinstance(v, dict) and v.get("i"))]
    rec_plan = {}     # item -> (texture_name, filename)
    rec_no_cfg = []
    rec_no_tex = []
    for name in no_i:
        icons = item_icons.get(name) or []
        if not icons and climb_icons.get(name):
            icons = [climb_icons[name]]
        if not icons:
            rec_no_cfg.append(name)
            continue
        local = next((ic for ic in icons if ic in tex_names), None)
        if local:
            rec_plan[name] = (local, norm_icon_filename(local))
        else:
            rec_no_tex.append((name, icons[0]))

    # 回收物图标统一用 64×64（与现有 icons_items 247 张一致）
    rec_textures = {tex for tex, _fn in rec_plan.values()}
    rec_out = extract_textures(
        UnityPy, textures, rec_textures,
        norm_icon_filename, (64, 64), args.dry_run,
    )

    filled = 0
    if not args.dry_run:
        for name, (tex, fn) in rec_plan.items():
            if rec_out.get(tex):
                recyclables[name]["i"] = fn
                filled += 1
        world_path.write_text(
            json.dumps(world, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
        )
    else:
        filled = len(rec_plan)

    # ---------- 输出报告 ----------
    fb_list = [(m, s) for m, (s, fb) in monster_map.items() if fb]
    print(f"怪物：{len(monster_map)}/{len(monsters)} 有图标（其中 fallback {len(fb_list)}）")
    if unmatched:
        print("怪物未匹配（%d）：%s" % (len(unmatched), "、".join(unmatched)))
    if fb_list:
        print("怪物 fallback：")
        for m, s in fb_list:
            print(f"  {m} -> {s}")
    print(f"怪物图标文件：{len(monster_out)} 张")
    print(
        f"回收物：缺 i 共 {len(no_i)} 项，回填 {filled} 项，"
        f"ugc2item 无条目 {len(rec_no_cfg)} 项，有配置但本地无图 {len(rec_no_tex)} 项"
    )
    for n, (tex, fn) in rec_plan.items():
        print(f"  {n} -> {fn}  (源 {tex})")


if __name__ == "__main__":
    main()
