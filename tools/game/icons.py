from collections import defaultdict

from wardrobe import (
    DATA,
    UnityPy,
    encode,
    gc,
    io,
    json,
    obj,
    pathof,
    pf,
    rows,
    rs,
    skins,
    write_js,
)

data = json.loads(
    (DATA / "wardrobe.js")
    .read_text(encoding="utf8")
    .split("=", 1)[1]
    .strip()
    .rstrip(";")
)
wanted = defaultdict(list)
for key, table, k in [
    ("roles", rs, 4),
    ("items", pf, 4),
    ("skins", skins, 4),
    ("clothes", obj, 5),
]:
    for i in data[key]:
        n = table.get(int(i), {}).get(k, b"")
        if type(n) == bytes and n:
            wanted[n.decode("utf8", "replace").lower()].append(i)
bundles = defaultdict(set)
for n, v in rows.items():
    for s in v[2]:
        if s.lower() in wanted and pathof(n):
            bundles[n].add(s.lower())
out = {}
for n, icons in bundles.items():
    e = UnityPy.load(pathof(n).read_bytes())
    for o in e.objects:
        if o.type.name != "Texture2D":
            continue
        tex = o.read()
        id = tex.m_Name.lower()
        if id not in icons:
            continue
        try:
            im = tex.image
        except Exception:
            continue
        im.thumbnail((110, 110))
        buf = io.BytesIO()
        im.save(buf, "PNG")
        for k in wanted[id]:
            out[k] = "data:image/png;base64," + encode(buf.getvalue())
    del e
    gc.collect()
write_js("icons", "ICONS", out)
for key in data:
    print(key, len(data[key]), len(out.keys() & data[key].keys()))
