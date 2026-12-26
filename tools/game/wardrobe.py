"""Prepare a local-only render cache using the installed game's display assets."""

import base64
import gc
import io
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from assets import (
    DATA,
    MeshHandler,
    UnityPy,
    cfg,
    env,
    keys,
    local,
    pathof,
    rows,
    write_js,
)
from replay import fields, packed


def configs(name):
    for a in cfg(name):
        try:
            yield fields(a)
        except (KeyError, IndexError, ValueError):
            pass


def table(n):
    return {v[1]: v for v in configs(n) if 1 in v}


cl = table("clothes")
rs = table("role")
obj = table("object")
pf = table("ugc2prefab")
skins = table("itemskin")


def options(z):
    for k in [7, 8, 5, 6]:
        name = z.get(k, b"")
        if type(name) != bytes:
            continue
        name = name.decode("utf8", "ignore").lower()
        for n in [name, name + "_low"]:
            if n in rows and pathof(n):
                yield n


def games():
    for f in Path("data").glob("[0-9]*.js"):
        yield json.loads(f.read_text(encoding="utf8").split("=", 1)[1][:-2])


def translations():
    a = next(
        o.deref().get_raw_data()
        for p, o in env.container.items()
        if "translateconfig-chinese" in p
    )
    i = 44
    tr = {}
    while i < len(a) - 3:
        n = int.from_bytes(a[i : i + 3], "big")
        i += 3
        try:
            z = fields(a[i : i + n])
            if 20005000 <= z[1] < 20005100:
                tr[z[1]] = z[2].decode()
        except (KeyError, ValueError, IndexError):
            pass
        i += n
    return tr


def getName(k):
    return obj.get(k, {}).get(3, b"").decode("utf8", "replace")


bones = ["Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head"]
for side in ["L ", "R "]:
    bones.extend(
        side + x
        for x in ["Thigh", "Calf", "Foot", "Clavicle", "UpperArm", "Forearm", "Hand"]
    )


def bone_index(ref, default):
    while ref.m_PathID:
        tr = ref.read()
        name = tr.m_GameObject.read().m_Name
        k = re.sub("^Bip0*1 ", "", name)
        k = re.sub("ForeTwist[0-9]*", "Forearm", k, flags=re.I)
        if k in bones:
            return bones.index(k)
        ref = tr.m_Father
    return default


def encode(a):
    return base64.b64encode(a).decode("ascii")


def material(ptr, images):
    try:
        mat = ptr.read()
        for key in ["_BaseMap", "_MainTex", "_BaseColorMap", "_Albedo"]:
            val = dict(mat.m_SavedProperties.m_TexEnvs).get(key)
            if not val or not val.m_Texture.m_PathID:
                continue
            ref = val.m_Texture
            name = str(ref.m_PathID)
            if name not in images:
                img = ref.read().image.convert("RGB")
                img.thumbnail((512, 512), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=91)
                images[name] = "data:image/jpeg;base64," + encode(buf.getvalue())
            return name
    except (ValueError, KeyError, FileNotFoundError, IndexError):
        pass
    return ""


def extract(n, kind):
    e = UnityPy.Environment()
    group = e.load_file(pathof(n).read_bytes(), name=n)
    level = set(rows[n][3])
    deps = set(level)
    for _ in range(2):
        level = {j for i in level for j in rows[keys[i]][3]} - deps
        deps.update(level)
    for i in deps:
        k = keys[i]
        p = pathof(k)
        if p and "shader" not in k:
            e.load_file(p.read_bytes(), name=k)
    objs = [
        o
        for a in group.files.values()
        if hasattr(a, "objects")
        for o in a.objects.values()
    ]
    meshes = {}
    images = {}
    parts = []
    for o in objs:
        if o.type.name not in ("SkinnedMeshRenderer", "MeshFilter"):
            continue
        r = o.read()
        if not r.m_Mesh.m_PathID:
            continue
        go = r.m_GameObject.read()
        label = go.m_Name.lower()
        if n == "baseplayer_program" and (
            not label.startswith("mod_f_")
            or "basehair_1_base" in label
            or "pendant" in label
        ):
            continue
        if re.search(
            "(?:_arm|_outline|_shadow|_lod3|_col[l]?ider|_hide|_fx|fx_|head_1_k|_lowshadow|_trail|_mask$|_effect|_weapontrail|_hit)",
            label,
        ):
            continue
        if o.type.name == "MeshFilter":
            mr = next(
                (
                    cc.component.read()
                    for cc in go.m_Component
                    if cc.component.type.name == "MeshRenderer"
                ),
                None,
            )
            if not mr:
                continue
        else:
            mr = r
        lod = re.search("_lod([0-9])", label)
        priority = {1: 0, 0: 1, 2: 2, 3: 3}.get(int(lod[1]), 4) if lod else 1
        tag = re.sub("_lod[0-9]", "", label)
        # Display and outline renderers may share a mesh name and LOD.
        if tag in meshes and priority == meshes[tag][0]:
            if any(material(ref, {}) for ref in meshes[tag][2].m_Materials):
                continue
            if not any(material(ref, {}) for ref in mr.m_Materials):
                continue
        if tag not in meshes or priority <= meshes[tag][0]:
            meshes[tag] = (priority, r, mr, go)
    for tag, (_, r, mr, go) in meshes.items():
        try:
            m = r.m_Mesh.read()
            h = MeshHandler(m)
            h.process()
            if not h.m_Vertices or len(h.m_Vertices) < 3:
                continue
            v = np.array(h.m_Vertices)
            uv = np.array(h.m_UV0)[:, :2] if h.m_UV0 else np.zeros((len(v), 2))
            tr = go.m_Component[0].component.read()
            mat = local(tr)
            while tr.m_Father.m_PathID:
                tr = tr.m_Father.read()
                mat = local(tr) @ mat
            v = v @ mat[:3, :3].T + mat[:3, 3]
            v[:, 2] *= -1
            if not np.isfinite(v).all():
                continue
            packedV = np.column_stack((v, uv))
            default = 5 if kind in (2, 3, 4) else 3
            if kind:
                ids = np.zeros((len(v), 4), dtype=np.uint8)
                wt = np.zeros((len(v), 4))
                if getattr(r, "m_Bones", None) and h.m_BoneIndices and h.m_BoneWeights:
                    remap = np.array([bone_index(b, default) for b in r.m_Bones])
                    ix = np.array(h.m_BoneIndices).astype(int)
                    ids = remap[np.clip(ix, 0, len(remap) - 1)]
                    wt = np.array(h.m_BoneWeights)
                else:
                    ids[:, 0] = default
                    wt[:, 0] = 1
                if ids.shape[1] != 4:
                    ids = np.pad(ids[:, :4], ((0, 0), (0, max(0, 4 - ids.shape[1]))))
                    wt = np.pad(wt[:, :4], ((0, 0), (0, max(0, 4 - wt.shape[1]))))
                if kind in (2, 3, 4):
                    ids[:] = 5
                wt = wt.clip(0, 1)
                wt[wt.sum(1) < 0.01, 0] = 1
                wt = wt / wt.sum(axis=1, keepdims=True)
                packedV = np.column_stack((packedV, ids, wt))
            indexes = []
            groups = []
            for index, tris in enumerate(h.get_triangles()):
                if not tris:
                    continue
                texture = (
                    material(mr.m_Materials[index], images)
                    if index < len(mr.m_Materials)
                    else ""
                )
                groups.append([len(indexes) * 3, len(tris) * 3, texture])
                indexes.extend(tris)
            if not indexes:
                continue
            parts.append(
                [
                    encode(packedV.astype("<f4").tobytes()),
                    encode(np.array(indexes, dtype="<u4").tobytes()),
                    groups,
                ]
            )
        except (
            FileNotFoundError,
            KeyError,
            ValueError,
            IndexError,
            AttributeError,
        ) as err:
            print("skip", n, tag, str(err)[:60])
    if not parts or not images:
        return None
    return dict(parts=parts, images=images, kind=kind)


def cache(n, kind, refresh=False):
    dest = DATA / "models" / (n + ".js")
    if dest.exists() and not refresh:
        return True
    try:
        data = extract(n, kind)
    except Exception as ex:
        print(n, "unavailable", repr(ex)[:100])
        return False
    if not data:
        return False
    dest.write_text(
        "REPLAY_MODELS["
        + json.dumps(n)
        + "]="
        + json.dumps(data, separators=(",", ":"))
        + ";",
        encoding="utf8",
    )
    return True


def prepare():
    (DATA / "models").mkdir(exist_ok=True)
    tr = translations()
    cache("baseplayer_program", 7, "--refresh" in sys.argv)
    roster = []
    used = set()
    for match in games():
        roster.extend(match["players"])
        for num, *_ in match.get("equipment", {}).values():
            used.add(num)
    roles = {}
    clothes = {}
    items = {}
    choice = {}

    def resolve(z, t):
        for n in options(z):
            if n not in choice:
                choice[n] = cache(n, t, "--refresh" in sys.argv)
                print(n, choice[n], flush=True)
                if len(choice) % 6 == 0:
                    gc.collect()
            if choice[n]:
                return n
        return ""

    ids = set()
    for p in roster:
        k = p.get("role", 1)
        if k not in rs:
            continue
        base = packed(rs[k].get(11, b""))
        roles[k] = [tr.get(rs[k].get(3)) or rs[k].get(41, b"").decode(), base]
        ids.update(base)
        ids.update(c for c in (p.get("clothes") or []) if isinstance(c, int))
    # 全量收录所有可穿戴部件，供任意对局按需解析
    ids.update(i for i, z in cl.items() if z.get(2) in (2, 3, 4, 5, 7, 8, 12))
    for i in sorted(ids):
        z = cl.get(i, {})
        if z.get(2) not in (2, 3, 4, 5, 7, 8, 12):
            continue
        clothes[i] = [z[2], getName(i), resolve(z, z[2])]
    for i in sorted(used):
        if i not in pf:
            continue
        z = pf[i]
        title = z[2].decode("utf8", "replace")
        model = (
            resolve({7: z.get(5), 5: z.get(39)}, 0)
            if z.get(5, b"").lower().startswith((b"g_item", b"u_item", b"dg_"))
            and i < 450000
            else ""
        )
        items[i] = [title, model]
    skin_map = {}
    for i, z in sorted(skins.items()):
        model = ""
        for n in options(z):
            if n not in choice:
                choice[n] = cache(n, 0, "--refresh" in sys.argv)
                if len(choice) % 6 == 0:
                    gc.collect()
            if choice[n]:
                model = n
                break
        if model:
            skin_map[i] = [z.get(3, 0), z.get(7, 0), model]
    write_js(
        "wardrobe",
        "WARDROBE",
        dict(roles=roles, clothes=clothes, items=items, skins=skin_map),
    )
    print(len(roles), "roles", len(items), "items", len(skin_map), "skins", sum(choice.values()), "models")


if __name__ == "__main__":
    prepare()
