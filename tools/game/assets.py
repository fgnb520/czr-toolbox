"""Extract only display geometry and low-resolution base maps, entirely offline."""

import base64
import io
import json
import re
import struct

from paths import game_directory
from replay import fields, write_js

g = game_directory()
roots = [
    g / "persistentDataPath/bundles/data",
    g / "preternatural_Data/StreamingAssets/win/data",
]


def catalog():
    active = json.loads(
        (roots[0].parent / "assetsversion.json").read_text(encoding="utf-8-sig")
    )
    index = roots[0] / ("meta_assets_v2.bytes_u_" + active["datametamd5_v2"])
    m = index.read_bytes()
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
        v = m[i : i + n]
        i += n
        return v.decode()

    keys = [st() for _ in range(num())]
    rows = {}
    for j in range(num()):
        _flags = num()
        _size = num()
        path = st()
        name = st()
        md5 = st()
        idx = num()
        names = [st() for _ in range(num())]
        deps = [num() for _ in range(num())]
        rows[name] = (path[5:] + "_u_" + md5, idx, names, deps)
    return rows, keys


import UnityPy

rows, keys = catalog()


def pathof(name):
    p = rows[name][0]
    for root in roots:
        candidate = (root / p).resolve()
        if candidate.is_relative_to(g) and candidate.is_file():
            return candidate
    return None


def base_avatar():
    """Resolve the rig through the installed base player's dependencies."""
    source = get("baseplayer")
    skeleton = source.container[
        "assets/art/bundle/baseplayer/clothbasebone3_notcontrol.prefab"
    ].read()
    animator = next(
        c.component.read()
        for c in skeleton.m_Component
        if c.component.type.name == "Animator"
    )
    reference = animator.m_Avatar.m_PathID
    for index in rows["baseplayer"][3]:
        name = keys[index]
        pack = get(name)
        if not pack:
            continue
        for obj in pack.objects:
            if obj.type.name == "Avatar" and obj.path_id == reference:
                return name, pack, obj.read()
    raise RuntimeError("Base avatar missing")


def get(name):
    p = pathof(name)
    if p:
        return UnityPy.load(p.read_bytes())


env = UnityPy.load(pathof("config").read_bytes())


def cfg(name):
    a = (
        env.container["assets/art/bundle/config/" + name + "config.bytes"]
        .deref()
        .get_raw_data()
    )
    i = (int.from_bytes(a[:4], "little") + 7) // 4 * 4 + 4
    a = a[: i + int.from_bytes(a[i - 4 : i], "little")]
    while i < len(a) - 3:
        n = int.from_bytes(a[i : i + 3], "big")
        i += 3
        if n:
            yield a[i : i + n]
        i += n


def names():
    result = {}
    for a in cfg("ugc2prefab"):
        try:
            z = fields(a)
            result[z[1]] = z.get(5, b"").decode().lower()
        except (KeyError, ValueError, IndexError):
            pass
    return result


import gc
from collections import Counter, defaultdict
from functools import lru_cache

import numpy as np
from PIL import Image
from UnityPy.helpers.MeshHelper import MeshHandler

from replay import DATA

textures = {}
shared = UnityPy.Environment()
loaded = set()
errors = Counter()


def b64(a):
    return base64.b64encode(a).decode("ascii")


def xyz(v):
    return [v.x, v.y, v.z]


def local(tr):
    q = tr.m_LocalRotation
    x, y, z, w = q.x, q.y, q.z, q.w
    mat = np.eye(4)
    mat[:3, :3] = np.array(
        [
            [1 - 2 * y * y - 2 * z * z, 2 * x * y - 2 * w * z, 2 * x * z + 2 * w * y],
            [2 * x * y + 2 * w * z, 1 - 2 * x * x - 2 * z * z, 2 * y * z - 2 * w * x],
            [2 * x * z - 2 * w * y, 2 * y * z + 2 * w * x, 1 - 2 * x * x - 2 * y * y],
        ]
    ) * np.array(xyz(tr.m_LocalScale))
    mat[:3, 3] = xyz(tr.m_LocalPosition)
    return mat


# Keys and transforms are taken from the scene materials, not from the recording UI.
normal_maps = {}
terrain_uv = []
water_settings = {}


def store_map(name, img, size=512, quality=88):
    img.thumbnail((size, size), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    img.convert("RGB").save(out, "JPEG", quality=quality)
    textures[name] = "data:image/jpeg;base64," + b64(out.getvalue())


def store_normal(id, ref, size=512):
    if id in normal_maps or not ref or not ref.m_Texture.m_PathID:
        return
    try:
        t = ref.m_Texture.read()
        image = t.image.convert("RGBA")
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        raw = np.asarray(image, dtype=np.float32)
        # Unity stores the tangent X component in alpha on BC3 normal maps.
        xx = (
            raw[:, :, 3]
            if raw[:, :, 0].mean() > 247 and raw[:, :, 3].std() > 1
            else raw[:, :, 0]
        ) / 127.5 - 1.0
        yy = raw[:, :, 1] / 127.5 - 1.0
        zz = np.sqrt(np.clip(1 - xx * xx - yy * yy, 0, 1))
        packed = np.clip((np.stack((xx, yy, zz), axis=-1) + 1) * 127.5, 0, 255)
        key = "N_" + id
        store_map(key, Image.fromarray(packed.astype(np.uint8)), size, 92)
        normal_maps[id] = key
    except (FileNotFoundError, ValueError, KeyError, AttributeError):
        errors["normal unavailable"] += 1


def base_texture(ptr):
    try:
        mat = ptr.read()
        tx = dict(mat.m_SavedProperties.m_TexEnvs)
        if "Water" in mat.m_Name and "_NormalMask" in tx:
            store_normal("Water", tx["_NormalMask"])
            for key, prop in mat.m_SavedProperties.m_Colors:
                if key in ("_DepthColor", "_ShallowColor"):
                    water_settings[key] = [
                        round(v, 5) for v in [prop.r, prop.g, prop.b, prop.a]
                    ]
            return "WATER", [1, 1], [0, 0]
        if "_T2M_SplatMap_0" in tx and "terrain" in mat.m_Name.lower():
            if "SPLAT" not in textures:
                props = dict(mat.m_SavedProperties.m_Colors)
                for j in range(3):
                    v = props.get(f"_T2M_Layer_{j}_uvScaleOffset")
                    terrain_uv.append([v.r, v.g, v.b, v.a] if v else [120, 120, 0, 0])
                    store_normal(
                        "land" + str(j), tx.get(f"_T2M_Layer_{j}_NormalMap"), 768
                    )
                for i, key in enumerate(
                    [
                        "_T2M_Layer_0_Diffuse",
                        "_T2M_Layer_1_Diffuse",
                        "_T2M_Layer_2_Diffuse",
                        "_T2M_SplatMap_0",
                    ]
                ):
                    img = tx[key].m_Texture.read().image.convert("RGB")
                    img.thumbnail((1024, 1024))
                    out = io.BytesIO()
                    img.save(out, "JPEG", quality=91)
                    textures[["land0", "land1", "land2", "SPLAT"][i]] = (
                        "data:image/jpeg;base64," + b64(out.getvalue())
                    )
            return "SPLAT", [1, 1], [0, 0]
        for key in ("_BaseMap", "_MainTex", "_BaseColorMap", "_T2M_Layer_0_Diffuse"):
            if key in tx and tx[key].m_Texture.m_PathID:
                prop = tx[key]
                t = prop.m_Texture.read()
                name = t.m_Name
                if name not in textures:
                    alpha = "leaf" in name.lower()
                    img = t.image.convert("RGBA" if alpha else "RGB")
                    size = (
                        1024
                        if re.search(
                            "stone|rock|ground|wall|floor|tree|car0|road|pine|tile|door|lamp",
                            name,
                            re.I,
                        )
                        else 640
                    )
                    img.thumbnail((size, size), Image.Resampling.LANCZOS)
                    if size == 1024 and "leaf" not in name.lower():
                        store_normal(name, tx.get("_BumpMap"))
                    jpg = io.BytesIO()
                    img.save(jpg, "PNG" if alpha else "JPEG", quality=92)
                    textures[name] = (
                        "data:image/png;base64," if alpha else "data:image/jpeg;base64,"
                    ) + b64(jpg.getvalue())
                return (
                    name,
                    [prop.m_Scale.x, prop.m_Scale.y],
                    [prop.m_Offset.x, prop.m_Offset.y],
                )
    except Exception as ex:
        errors["tex:" + type(ex).__name__] += 1
    return "", [1.0, 1.0], [0.0, 0.0]


def prefab(name, include_inactive=False):
    """Extract one prefab. include_inactive=True also reads disabled MeshRenderers /
    inactive GameObjects (room prefabs often toggle them at runtime)."""
    e = shared
    # Only read known bundles into memory, never execute game code.
    src = pathof(name)
    if not src:
        return None
    bundle = e.load_file(src.read_bytes(), name=name)
    ids = set(rows[name][3])
    ids.update({j for i in ids for j in rows[keys[i]][3]})
    for idx in ids:
        key = keys[idx]
        if key not in rows or key in loaded:
            continue
        loaded.add(key)
        f = pathof(key)
        if f:
            e.load_file(f.read_bytes(), name=key)

    @lru_cache(None)
    def matrix(tr_id):
        tr = transforms[tr_id]
        m = local(tr)
        if tr.m_Father.m_PathID:
            return matrix(tr.m_Father.m_PathID) @ m
        return m

    objs = [
        o
        for asset in bundle.files.values()
        if hasattr(asset, "objects")
        for o in asset.objects.values()
    ]
    transforms = {o.path_id: o.read() for o in objs if o.type.name == "Transform"}
    bygo = {tr.m_GameObject.m_PathID: k for k, tr in transforms.items()}
    renders = {}
    for o in objs:
        if o.type.name == "MeshRenderer":
            mr = o.read()
            if mr.m_Enabled or include_inactive:
                renders[mr.m_GameObject.m_PathID] = mr
    lights = []
    for o in objs:
        if o.type.name != "Light":
            continue
        light = o.read()
        if (
            not light.m_Enabled
            or not light.m_GameObject.read().m_IsActive
            or light.m_Type == 1
            or light.m_Intensity < 0.08
        ):
            continue
        tr = bygo.get(light.m_GameObject.m_PathID)
        if not tr:
            continue
        parent = tr
        while parent and transforms[parent].m_GameObject.read().m_IsActive:
            parent = transforms[parent].m_Father.m_PathID
        # Baked light groups are disabled in the player. Retain their placement for the viewer's lighting estimate.
        if parent and transforms[parent].m_GameObject.read().m_Name.lower() not in (
            "light",
            "backlight",
        ):
            continue
        mat = matrix(tr)
        col = light.m_Color
        lights.append(
            [
                round(float(x), 4)
                for x in [
                    *mat[:3, 3],
                    light.m_Type,
                    light.m_Intensity,
                    light.m_Range,
                    col.r,
                    col.g,
                    col.b,
                    *mat[:3, 2],
                ]
            ]
        )
    batches = defaultdict(list)
    out = []
    cache = {}
    mats = {}
    outdoor = name.startswith("pvp_fieldterrain")
    for o in objs:
        skinned = o.type.name == "SkinnedMeshRenderer" and name in (
            "dg_treasurechests01_md",
            "dg_floorthorns01_md",
        )
        if o.type.name != "MeshFilter" and not skinned:
            continue
        f = o.read()
        if skinned and f.m_Enabled:
            renders[f.m_GameObject.m_PathID] = f
        gid = f.m_GameObject.m_PathID
        if gid not in renders or not f.m_Mesh.m_PathID:
            continue
        go = f.m_GameObject.read()
        nm = go.m_Name.lower()
        if re.search(
            "collider|colider|lightshaft|_lod[12]|_low_lod|lightsphere|light_0|decal|fx_|_shadow|fog|trigger|grass|_vfx|airwall|skybox|invisible",
            nm,
        ):
            continue
        if not go.m_IsActive and not outdoor and not include_inactive:
            continue
        mr = renders[gid]
        try:
            mid = f.m_Mesh.m_PathID
            if mid not in cache:
                mesh = f.m_Mesh.read()
                h = MeshHandler(mesh)
                h.process()
                cache[mid] = (
                    np.asarray(h.m_Vertices),
                    h.get_triangles(),
                    np.asarray(
                        h.m_UV0 if h.m_UV0 else np.zeros((len(h.m_Vertices), 2))
                    ),
                )
            v, groups, uv = cache[mid]
            mat = matrix(bygo[gid])
            world = v @ mat[:3, :3].T + mat[:3, 3]
            if skinned and f.m_Bones:
                # Sample the default pose without starting a controller or inferring trap state.
                mesh = f.m_Mesh.read()
                handler = MeshHandler(mesh)
                handler.process()
                if handler.m_BoneIndices and handler.m_BoneWeights and mesh.m_BindPose:
                    ix = np.array(handler.m_BoneIndices, dtype=int)
                    weights = np.array(handler.m_BoneWeights)
                    result = np.zeros_like(world)
                    for bone, (bone_ref, bind) in enumerate(
                        zip(f.m_Bones, mesh.m_BindPose)
                    ):
                        if bone_ref.m_PathID not in transforms:
                            continue
                        bind_mat = np.array(
                            [
                                [getattr(bind, "e" + str(i) + str(j)) for j in range(4)]
                                for i in range(4)
                            ]
                        )
                        m = matrix(bone_ref.m_PathID) @ bind_mat
                        weight = np.where(ix == bone, weights, 0).sum(axis=1)
                        result += (v @ m[:3, :3].T + m[:3, 3]) * weight[:, None]
                    if np.isfinite(result).all() and np.max(np.abs(result)) > 0.001:
                        world = result
            for idx, tris in enumerate(groups):
                if not tris:
                    continue
                tx = ""
                sc = [1, 1]
                off = [0, 0]
                if idx < len(mr.m_Materials):
                    ptr = mr.m_Materials[idx]
                    if ptr.m_PathID not in mats:
                        mats[ptr.m_PathID] = base_texture(ptr)
                    tx, sc, off = mats[ptr.m_PathID]
                if not tx and ("door" in name or "wall" in name) and not include_inactive:
                    continue
                texuv = uv[:, :2] * sc + off
                if outdoor and "terrain" in nm and tx != "SPLAT":
                    texuv = world[:, [0, 2]] * 0.16
                batches[tx].append((np.column_stack([world, texuv]), np.array(tris)))
        except Exception as ex:
            errors["mesh:" + type(ex).__name__] += 1
            print("DBG", name, repr(ex), flush=True)
    if not batches:
        return None
    allpos = []
    for tx, parts in batches.items():
        vv = []
        ii = []
        n = 0
        for v, tri in parts:
            vv.append(v)
            ii.append(tri + n)
            n += len(v)
        v = np.vstack(vv)
        ix = np.vstack(ii)
        allpos.append(v[ix.flatten(), :3])
        out.append(
            [tx, b64(v.astype("<f4").tobytes()), b64(ix.astype("<u4").tobytes())]
        )
    pos = np.vstack(allpos)
    bounds = np.round([pos.min(0), pos.max(0)], 3).tolist()
    matrix.cache_clear()
    return dict(name=name, parts=out, box=bounds, tri=len(pos) // 3, lights=lights)


if __name__ == "__main__":
    table = names()
    for a in cfg("map_czr"):
        try:
            z = fields(a)
            if z.get(1) == 10006:
                mode = z[2].decode()
        except Exception:
            pass
    ids = {
        0,
        10023,
        10018,
        10100,
        10091,
        10121,
        10144,
        10145,
        10170,
        10166,
        10092,
        10101,
        800036,
        800019,
        800127,
    }
    for f in DATA.glob("[0-9]*.js"):
        a = json.loads(
            f.read_text(encoding="utf8").split("=", 1)[1].strip().rstrip(";")
        )
        ids.update(
            q[0]
            for q in a["layout"]
            if 800001 <= q[0] <= 800017 or 810000 <= q[0] < 811000
        )
    table[0] = "pvp_fieldterrain_map03"
    models = {}
    for i in sorted(ids):
        name = table.get(i)
        if name not in rows:
            continue
        data = prefab(name)
        if data:
            models[i] = data
            print(i, name, data["tri"], data["box"], flush=True)
        else:
            print("missing", i, name, flush=True)
        gc.collect()
    print("textures", len(textures), errors)
    # The night sky uses the local PvP sky material. Never fetch a missing bundle.
    sky = {}
    skyname = "lv_pvpfieldnight_sky02"
    if skyname in rows and pathof(skyname):
        for ix in rows[skyname][3]:
            name = keys[ix]
            if name == "allresref" or not pathof(name):
                continue
            for o in get(name).objects:
                if o.type.name == "Texture2D":
                    t = o.read()
                    if t.m_Name.startswith("PVP_SkyStar"):
                        store_map(t.m_Name, t.image)
                if o.type.name == "Material" and "PVPFieldNight" in o.read().m_Name:
                    for k, c in o.read().m_SavedProperties.m_Colors:
                        if k in ("_SkyNoiseColor", "_GlowColor", "_GroundColor"):
                            sky[k] = [c.r, c.g, c.b]
    print(
        "normal maps",
        len(normal_maps),
        "local lights",
        sum(len(m["lights"]) for m in models.values()),
    )
    write_js(
        "world",
        "WORLD",
        dict(
            models=models,
            textures=textures,
            mode=mode,
            normals=normal_maps,
            terrainUV=terrain_uv,
            sky=sky,
            water=water_settings,
        ),
    )
