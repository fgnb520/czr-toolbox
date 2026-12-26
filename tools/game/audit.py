"""Report display-mesh resolution per match. Never writes to the source directories."""

import csv
from collections import Counter

from assets import pathof, rows
from wardrobe import DATA, cl, games, json, pf


def load(name):
    return json.loads(
        (DATA / (name + ".js")).read_text(encoding="utf8").split("=", 1)[1].strip()[:-1]
    )


wd = load("wardrobe")


def safe(s):
    if isinstance(s, str) and s.startswith(("=", "+", "-", "@", "\t", "\r", "\n")):
        return "'" + s
    return s


def export(name, header, items):
    with (DATA / name).open("w", encoding="utf-8-sig", newline="") as fp:
        wr = csv.writer(fp)
        wr.writerow(header.split())
        for row in items:
            wr.writerow([safe(x) for x in row])


def group(keys):
    return {wd["clothes"][str(k)][0]: k for k in keys if str(k) in wd["clothes"]}


def model(k):
    return wd["clothes"].get(str(k), [0, "", ""])[2]


def source(name):
    return str(pathof(name) or "") if name and name in rows else ""


records = []
unavailable = set()
freq = Counter()
weapon = []
for match in sorted(games(), key=lambda m: m["start"], reverse=True):
    for p in match["players"]:
        role, base = wd["roles"].get(str(p["role"]), ["未识别", []])
        base = group(base)
        actual = {}
        missing = []
        for kind in (2, 3, 7, 4, 5):
            i = base.get(kind)
            if i is None:
                continue
            if not model(i):
                missing.append(i)
                unavailable.add(i)
            actual[kind] = model(i)
        if not all(actual.get(i) for i in [2, 3, 7]):
            status = "通用替代"
            names = ["baseplayer_program"]
        else:
            status = "初始装"
            names = [v for v in actual.values() if v]
        freq[status] += 1
        records.append(
            [
                match["start"],
                match["id"],
                p["team"],
                p["name"],
                role,
                "初始装" if status == "初始装" else "通用角色",
                max((len(v) - 2 for v in p["inventory"]), default=0),
                status,
                "、".join(map(str, missing)),
                " | ".join(names),
                " | ".join(source(n) for n in names),
            ]
        )
for ident, (title, mesh) in wd["items"].items():
    i = int(ident)
    weapon.append(
        [i, title, "初始外观", "已加载" if mesh else "无独立模型", mesh, source(mesh)]
    )
    if not mesh:
        unavailable.add(i)
missingRows = []
for i in sorted(unavailable):
    item = i in pf
    z = pf[i] if item else cl[i]
    targets = []
    for k in [5, 39, 45] if item else [7, 8, 5, 6]:
        if type(z.get(k)) != bytes:
            continue
        v = z[k].decode().lower()
        for x in [v, v + "_low"]:
            if x in rows and rows[x][0] not in targets:
                targets.append(rows[x][0])
    if item:
        label = wd["items"][str(i)][0]
    else:
        role = next(name for name, ids in wd["roles"].values() if i in ids)
        label = role + {2: "头发", 3: "头部", 7: "套装", 5: "背饰"}.get(z[2], "部件")
    missingRows.append([i, "物品" if item else "初始装", label, " | ".join(targets)])
export(
    "角色资源核对.csv",
    "开局时间 对局编号 队伍 玩家 角色 显示外观 最多格数 模型情况 缺少部件编号 渲染资源名 游戏目录来源",
    records,
)
export(
    "道具皮肤核对.csv",
    "物品编号 名称 使用外观 模型情况 本机资源名 游戏目录来源",
    weapon,
)
export("缺件清单.csv", "部件编号 类别 名称 索引中对应文件（相对data目录）", missingRows)
print(freq, Counter(r[3] for r in weapon))
