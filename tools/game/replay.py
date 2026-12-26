"""Read local .rcd files into a static offline replay library. Python 3.12."""

import argparse
import datetime
import json
import math
import sys
import traceback
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from paths import ROOT as BASE, record_directory, recordings

DATA = BASE / "data"


def read(a):
    i = 0

    def v():
        nonlocal i
        x = s = 0
        while True:
            if s > 63:
                raise ValueError("varint")
            c = a[i]
            i += 1
            x |= (c & 127) << s
            s += 7
            if c < 128:
                return x

    while i < len(a):
        t = v()
        w = t & 7
        if t <= 7:
            raise ValueError("tag")
        if w == 0:
            x = v()
        else:
            n = v() if w == 2 else {1: 8, 5: 4}[w]
            x = a[i : i + n]
            i += n
            if i > len(a):
                raise ValueError("size")
        yield t >> 3, x


def fields(b):
    return {k: v for k, v in read(b)}


def vals(a, key):
    return [v for k, v in read(a) if k == key]


def packed(x):
    v = s = 0
    out = []
    for c in x:
        v |= (c & 127) << s
        s += 7
        if c < 128:
            out.append(v - (1 << 64 if v >= 1 << 63 else 0))
            v = s = 0
    return out


def write_js(name, var, data):
    DATA.mkdir(exist_ok=True)
    tmp = DATA / (name + ".tmp")
    tmp.write_text(
        "window."
        + var
        + "="
        + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf8",
    )
    tmp.replace(DATA / (name + ".js"))


def signed(n):
    return n if n < (1 << 63) else n - (1 << 64)


def vector(a):
    # The three axes use zigzag varints after Unity's 0D/15/1D tags.
    out = [0.0, 0.0, 0.0]
    i = 0
    while i < len(a):
        tag = a[i] >> 3
        i += 1
        v = s = 0
        while True:
            c = a[i]
            i += 1
            v |= (c & 127) << s
            s += 7
            if c < 128:
                break
        if 1 <= tag <= 3:
            out[tag - 1] = ((v >> 1) ^ -(v & 1)) / 100
    return out


def layout(m):
    items = []
    for v in vals(m, 15):
        z = fields(v)
        if 21 not in z or z[1] < 100000:
            continue
        pos = fields(z[21])
        xyz = [signed(pos.get(k, 0)) / 10000 for k in (1, 2, 3)]
        if xyz == [0, 0, 0]:
            continue
        items.append([z[2], *xyz, *vector(z.get(7, b"")), *vector(z.get(8, b""))])
    return items


def append(arr, t, p):
    if arr and arr[-1][0] == t:
        arr[-1] = [t, *p]
    elif not arr or arr[-1][1:] != p:
        arr.append([t, *p])


def convert(f):
    b = f.read_bytes()
    players = {}
    objects = {}
    finishes = {}
    levels = {}
    rounds = {}
    reserve = {}
    chat = []
    duration = 0
    mode = 0
    own = 0
    start = ""
    scene = None
    for key, raw in read(b):
        if key == 2:
            scene = raw
            continue
        if key != 1:
            continue
        w = fields(raw)
        t = w.get(1, 0)
        typ = w.get(2)
        a = w.get(3, b"")
        duration = max(t, duration)
        if typ == 196609:
            main = fields(a)
            own = main[2]
            mode = main[6]
            start = datetime.datetime.fromtimestamp(main[4]).strftime(
                "%Y-%m-%d %H:%M:%S"
            )
            a = main[5]
        if typ in (196609, 196614):
            for data in vals(a, 1):
                z = fields(data)
                p = players.setdefault(
                    z[1], dict(e=z[1], pos=[], look=[], hp=[], energy=[], last=t)
                )
                p.update(
                    uid=z[2],
                    name=z.get(3, b"").decode("utf8", "replace"),
                    team=z.get(44, 0),
                    role=fields(z.get(38, b"")).get(1, 1),
                    clothes=packed(z.get(16, b"")),
                )
                for key in (
                    "inventory",
                    "actions",
                    "movement",
                    "velocity",
                    "jump",
                    "ground",
                ):
                    p.setdefault(key, [])
                p.update(
                    outfit={
                        fields(v).get(1): fields(v).get(2)
                        for v in vals(z.get(38, b""), 2)
                        if 1 in fields(v)
                    },
                )
        elif typ == 196668:
            z = fields(a)
            chat.append([t, z.get(1, 0), z.get(2, b"").decode("utf8", "replace")])
        elif typ == 197460:
            for k, ent in read(a):
                if k != 6:
                    continue
                it = read(ent)
                tag, e = next(it, (0, 0))
                if tag != 1:
                    continue
                if e not in players:
                    # Inventory IDs reference world entities, whose type comes from the scene table.
                    if b"\x18\x02\x22" in ent[:22]:
                        z = fields(ent)
                        if z.get(3) == 2:
                            if z.get(2):
                                objects[e] = z[2]
                            for block in vals(ent, 4):
                                if block.startswith(
                                    (b"\x08\x34", b"\x08\x50", b"\x08\x87\x01")
                                ):
                                    attr = fields(block)
                                    values = packed(attr.get(3, b""))
                                    if (
                                        attr[1] == 52
                                        and len(values) >= 3
                                        and values[2] > 0
                                    ):
                                        append(
                                            levels.setdefault(e, []),
                                            t,
                                            [
                                                round(100 * values[1] / values[2]),
                                                values[0],
                                            ],
                                        )
                                    if attr[1] == 80 and values:
                                        append(
                                            rounds.setdefault(e, []),
                                            t,
                                            [sum(1 for x in values if x), len(values)],
                                        )
                                    if attr[1] == 135 and values:
                                        append(reserve.setdefault(e, []), t, values[:2])
                                if block.startswith(b"\x08\xa2\x01"):
                                    values = packed(fields(block).get(3, b""))
                                    if values:
                                        append(
                                            finishes.setdefault(e, []), t, values[:2]
                                        )
                    continue
                p = players[e]
                p["last"] = t
                for attr, val in it:
                    if attr != 4:
                        continue
                    prop = fields(val)
                    kind = prop.get(1)
                    if kind == 164 and 4 in prop:
                        slots = []
                        bag = prop[4]
                        for entry in vals(bag, 2):
                            slot = fields(entry)
                            index = slot.get(1, 0)
                            if 0 <= index < 64:
                                if index >= len(slots):
                                    slots.extend([0] * (index + 1 - len(slots)))
                                slots[index] = slot.get(2, 0)
                        if slots:
                            append(p["inventory"], t, [fields(bag).get(1, 0), *slots])
                    if kind not in (1, 2, 16, 29, 31, 38, 202, 8, 7, 9, 61):
                        continue
                    v = packed(prop.get(3, b""))
                    if kind == 7 and len(v) == 3:
                        append(p["velocity"], t, v)
                    elif kind == 9 and v:
                        append(p["jump"], t, [v[0]])
                    elif kind == 61 and v:
                        append(p["ground"], t, [v[0]])
                    elif kind == 8 and v:
                        append(p["movement"], t, [v[-1]])
                    elif (
                        kind in (38, 202)
                        and v
                        and v[0]
                        and (kind == 202 or len(v) > 1 and v[1] != 1)
                    ):
                        p["actions"].append(
                            [
                                t,
                                v[0],
                                kind,
                                v[1] if len(v) > 1 else 0,
                                v[2] if len(v) > 2 else 0,
                            ]
                        )
                    elif kind == 1 and len(v) == 3:
                        append(p["pos"], t, v)
                    elif kind == 2 and len(v) == 4 and not p["look"]:
                        x, y, z, q = v
                        append(
                            p["look"],
                            t,
                            [
                                round((x * z + y * q) / 5000),
                                round((y * z - x * q) / 5000),
                                round(10000 - (x * x + y * y) / 5000),
                            ],
                        )
                    elif kind == 16 and len(v) >= 6 and any(v[3:6]):
                        append(p["look"], t, v[3:6])
                    elif kind == 31 and len(v) >= 5:
                        p["hp"].append([t, *v[:5]])
                    elif kind == 29 and len(v) >= 3:
                        append(p["energy"], t, [v[0], v[2]])
    if mode != 10006 or not scene or fields(scene).get(1) not in (80006, 80007, 80008):
        raise ValueError("这版只支持古蜀遗迹四队对抗的 80006、80007、80008 地图")
    if not players or not scene:
        raise ValueError("没有玩家或地图数据")
    mid = fields(scene)[1]
    roster = list(players.values())
    for p in roster:
        for key in (
            "pos",
            "look",
            "energy",
            "hp",
            "velocity",
            "jump",
            "ground",
            "actions",
            "inventory",
        ):
            p[key].sort(key=lambda a: a[0])
        dist = 0
        trans = []
        for a, c in zip(p["pos"], p["pos"][1:]):
            dt = c[0] - a[0]
            ds = math.dist(a[1:], c[1:]) / 1000
            if (a[2] < -150000) != (c[2] < -150000):
                trans.append([c[0], int(c[2] < -150000)])
            if dt <= 1500 and ds < max(3, dt * 0.035):
                dist += ds
        p.update(dist=round(dist), trans=trans)
    template = {z.get(1): z.get(2) for z in map(fields, vals(scene, 15))}
    used = {e for p in roster for v in p["inventory"] for e in v[2:] if e}
    used.update(a[1] for p in roster for a in p["actions"])
    equipment = {
        e: [
            template.get(objects.get(e), 0),
            finishes.get(e, []),
            levels.get(e, []),
            rounds.get(e, []),
            reserve.get(e, []),
        ]
        for e in used
    }
    summary = dict(
        id=f.stem,
        mode=mode,
        own=own,
        start=start,
        map=mid,
        duration=duration,
        count=len(roster),
        samples=sum(len(p["pos"]) for p in roster),
    )
    if not any(p["pos"] for p in roster):
        raise ValueError("没有玩家位置")
    write_js(
        f.stem,
        "REPLAY",
        dict(
            **summary,
            players=roster,
            chat=chat,
            layout=layout(scene),
            equipment=equipment,
        ),
    )
    return summary


def safe(f):
    try:
        info = convert(f)
        print(info, flush=True)
        return info
    except Exception:
        print(f, flush=True)
        traceback.print_exc()
        return None


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("directory", type=Path, nargs="?")
    args = cli.parse_args()
    try:
        files = recordings(record_directory(args.directory))
    except ValueError as exc:
        cli.error(str(exc))
    with ProcessPoolExecutor(max_workers=min(4, len(files))) as pool:
        results = list(pool.map(safe, files))
    rows = [r for r in results if r]
    if rows:
        # Keep previous recordings when the game's rolling cache has removed them.
        old = DATA / "index.js"
        if old.exists():
            previous = json.loads(
                old.read_text(encoding="utf8").split("=", 1)[1].strip().rstrip(";")
            )
            rows.extend(
                x
                for x in previous
                if x["id"] not in {r["id"] for r in rows}
                and (DATA / (x["id"] + ".js")).is_file()
            )
        write_js(
            "index", "LIBRARY", sorted(rows, key=lambda r: r["start"], reverse=True)
        )
    if len(files) != len([r for r in results if r]):
        sys.exit(1)
