"""Build cartographic overlays from extracted game meshes and the recorded layout."""

import base64
import json

import numpy as np

from PIL import Image, ImageDraw, ImageFilter

from replay import DATA


def load(f):
    return json.loads(f.read_text(encoding="utf8").split("=", 1)[1].strip().rstrip(";"))


def triangles(part):
    _, v, t = part
    return (
        np.frombuffer(base64.b64decode(v), "<f4")
        .reshape(-1, 5)[np.frombuffer(base64.b64decode(t), "<u4")]
        .reshape(-1, 3, 5)[:, :, :3]
    )


models = load(DATA / "world.js")["models"]
terrain = next(triangles(p) for p in models["0"]["parts"] if p[0] == "SPLAT")
im = Image.new("L", (2048, 2048))
d = ImageDraw.Draw(im)
for tri in terrain:
    d.polygon(
        [(round(x * 2), round(2048 - z * 2)) for x, y, z in tri],
        fill=int(tri[:, 1].mean() * 1.65),
    )
h = np.asarray(im.filter(ImageFilter.GaussianBlur(7))).astype(float)
gy, gx = np.gradient(h)
light = np.clip(1 + (gy + gx) * 0.85, 0.35, 1.55)
color = np.array([21, 34, 43]) + np.clip((h - 20) / 125, 0, 1)[:, :, None] * [
    47,
    64,
    63,
]
color *= light[:, :, None]
color[(h % 14 == 0) & (h > 0)] *= 1.24
Image.fromarray(np.uint8(np.minimum(color, 255))).save(DATA / "surface.jpg", quality=91)
rooms = {}
for k, m in models.items():
    if 800001 <= int(k) <= 800017 or int(k) == 800036:
        tris = np.vstack([triangles(p) for p in m["parts"]])
        normal = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
        area = np.abs(normal[:, 1])
        mask = (
            (area > 0.035)
            & (tris[:, :, 1].mean(axis=1) < 2.2)
            & (tris[:, :, 1].mean(axis=1) > -12)
        )
        rooms[int(k)] = tris[mask][:, :, [0, 2]]
done = set()
for row in load(DATA / "index.js"):
    mid = row["map"]
    if mid in done:
        continue
    done.add(mid)
    layout = load(DATA / (row["id"] + ".js"))["layout"]
    im = Image.new("RGB", (2400, 2400), (14, 24, 34))
    d = ImageDraw.Draw(im)
    for k, x, y, z, rx, ry, rz, sx, sy, sz in layout:
        if k not in rooms:
            continue
        a = np.radians(ry)
        c, s = np.cos(a), np.sin(a)
        tris = (rooms[k] * [sx, sz]) @ np.array([[c, -s], [s, c]]) + [x, z]
        pts = (tris * [4, -4] + 1200).round().astype(int)
        for tri in pts.tolist():
            d.polygon(
                [tuple(t) for t in tri],
                fill=(49, 78, 91) if k < 800015 else (82, 83, 77),
            )
    for k, x, y, z, *_ in layout:
        if k == 10091:
            d.ellipse(
                (x * 4 + 1196, -z * 4 + 1196, x * 4 + 1204, -z * 4 + 1204),
                fill=(132, 150, 152),
            )
    im.save(DATA / ("floor" + str(mid) + ".png"))
    print(mid)
