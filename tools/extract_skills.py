"""从游戏 config.ab / 图标包导出角色技能配置到 assets/3d/data/skills.js
表：UGC2SkillConfig（技能定义：名字/描述/图标/冷却）、roleconfig.field6（角色技能列表）、TranslateConfig（文本）。
运行：python3 tools/extract_skills.py
"""
import base64, io, json, os, sys
import UnityPy
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = "/sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data"
CFG = GAME + "/config.ab_u_e0ad3f74bc358b050badfcf4f8ddd169"
ICON_DIR = GAME + "/icon"

def fields(b):
    out = {}; i = 0; n = len(b)
    def v():
        nonlocal i
        x = s = 0
        while True:
            c = b[i]; i += 1; x |= (c & 127) << s; s += 7
            if c < 128: return x
    while i < n:
        t = v(); w = t & 7
        if w == 0: x = v()
        elif w == 2:
            L = v(); x = b[i:i+L]; i += L
        else: break
        out[t >> 3] = x
    return out

def table_rows(env, name):
    o = env.container["assets/art/bundle/config/" + name + ".bytes"].deref()
    a = o.get_raw_data()
    i = (int.from_bytes(a[:4], "little") + 7) // 4 * 4 + 4
    a = a[: i + int.from_bytes(a[i-4:i], "little")]
    rows = []
    while i < len(a) - 3:
        n = int.from_bytes(a[i:i+3], "big"); i += 3
        if n: rows.append(a[i:i+n])
        i += n
    return rows

def s(v):
    if isinstance(v, bytes):
        try: return v.decode("utf8")
        except Exception: return ""
    return v

env = UnityPy.load(CFG)

# 翻译表
tr = {}
for r in table_rows(env, "translateconfig-chinesesimplified"):
    try:
        z = fields(r); k = z.get(1); v = z.get(2)
        if isinstance(k, int) and isinstance(v, bytes): tr[k] = v.decode("utf8", "replace")
    except Exception: pass

# 技能配置
skills = {}
for r in table_rows(env, "ugc2skillconfig"):
    try:
        z = fields(r); sid = z.get(1)
        if not isinstance(sid, int) or sid >= 100000: continue
        nk = z.get(11); dk = z.get(14)
        if isinstance(nk, bytes):
            try: nk = int(nk.decode())
            except Exception: nk = 0
        if isinstance(dk, bytes):
            try: dk = int(dk.decode())
            except Exception: dk = 0
        sk = {
            "n": tr.get(nk, "") if nk else "",
            "d": tr.get(dk, "") if dk else "",
            "i": s(z.get(12)) or "",
            "cd": z.get(48) or 0,
            "cls": z.get(2) or 0,
            "hint": (s(z.get(17)) + s(z.get(18))) if z.get(17) else "",
            "hc": s(z.get(19)) or "",
        }
        if sid not in skills or (sk["n"] and not skills[sid]["n"]):
            skills[sid] = sk
    except Exception: pass

# 角色 -> 技能编号（roleconfig field6 = 字节数组）
roles = {}
for r in table_rows(env, "roleconfig"):
    try:
        z = fields(r); rid = z.get(1)
        f6 = z.get(6) or b""
        ids = list(f6) if isinstance(f6, bytes) else []
        if isinstance(rid, int) and ids: roles[str(rid)] = ids
    except Exception: pass

# 图标：icon_common2 / icon_common3 等全部 icon bundle 中找同名 Texture2D
want = set(sk["i"] for sk in skills.values() if sk["i"])
icons = {}
for fn in os.listdir(ICON_DIR):
    if not fn.endswith(tuple()) and ".ab" not in fn and "_u_" not in fn: continue
    p = os.path.join(ICON_DIR, fn)
    try: ienv = UnityPy.load(p)
    except Exception: continue
    for o in ienv.objects:
        if o.type.name != "Texture2D": continue
        try:
            d = o.read(); nm = getattr(d, "m_Name", "")
            if nm not in want or nm in icons: continue
            img = d.image
            img = img.convert("RGBA").resize((64, 64), Image.LANCZOS)
            buf = io.BytesIO(); img.save(buf, format="PNG", optimize=True)
            icons[nm] = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        except Exception: pass

miss = [n for n in want if n not in icons]
for sk in skills.values():
    sk["i"] = icons.get(sk["i"], "")

out = {"roles": roles, "skills": {str(k): v for k, v in sorted(skills.items())}}
path = os.path.join(ROOT, "assets/3d/data/skills.js")
open(path, "w", encoding="utf8").write(
    "window.CZR_SKILLS=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
)
print("skills", len(skills), "roles", len(roles), "icons", len(icons), "icon miss", miss[:10],
      "bytes", os.path.getsize(path))
