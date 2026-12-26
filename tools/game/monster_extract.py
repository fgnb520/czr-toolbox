"""怪物模型试点提取（只读 bundle，产出 assets/3d/data/models/mon_*.js）。

用法（在 tools/game 下执行）：
  python3 monster_extract.py list
  python3 monster_extract.py inspect u_npc_giant_2_ugc
  python3 monster_extract.py extract u_npc_giant_2_ugc --out mon_giant_2

数据源：本地 scene/snugcprefab/npc/*.ab（prefab 含骨架/蒙皮渲染器/材质引用），
依赖 s_* 共享包提供网格与贴图。缺失依赖只记录，不联网、不写其他文件。
"""

import argparse
import base64
import io
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from UnityPy import Environment
from UnityPy.helpers.MeshHelper import MeshHandler

sys.path.insert(0, str(Path(__file__).resolve().parent))
import assets  # noqa: E402

KS = assets.keys
ROWS = assets.rows
DATA = Path(__file__).resolve().parents[2] / "assets/3d/data"
PREFAB_DIR = "scene/snugcprefab/npc/"
CANON = ["Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head"] + [
    s + x
    for s in ("L ", "R ")
    for x in ["Thigh", "Calf", "Foot", "Clavicle", "UpperArm", "Forearm", "Hand"]
]


def closure(prefab):
    seen = set()
    stack = [prefab]
    while stack:
        n = stack.pop()
        if n in seen or n not in ROWS:
            continue
        seen.add(n)
        for i in ROWS[n][3]:
            stack.append(KS[i])
    return seen


def local_prefabs():
    return sorted(
        k
        for k, r in ROWS.items()
        if r[0].startswith(PREFAB_DIR) and assets.pathof(k) is not None
    )


def load_prefab(prefab):
    """把依赖闭包里本地存在的 bundle 全部装进同一个 Environment。"""
    env = Environment()
    missing = []
    for n in closure(prefab):
        p = assets.pathof(n)
        if not p:
            missing.append(n)
            continue
        try:
            env.load_file(p.read_bytes(), name=n)
        except Exception:
            missing.append(n)
    pf = env.load_file(assets.pathof(prefab).read_bytes(), name=prefab)
    objs = [
        o
        for a in pf.files.values()
        if hasattr(a, "objects")
        for o in a.objects.values()
    ]
    return env, pf, objs, missing


def local_mat(tr):
    q = tr.m_LocalRotation
    x, y, z, w = q.x, q.y, q.z, q.w
    m = np.eye(4)
    m[:3, :3] = (
        np.array(
            [
                [1 - 2 * y * y - 2 * z * z, 2 * x * y - 2 * w * z, 2 * x * z + 2 * w * y],
                [2 * x * y + 2 * w * z, 1 - 2 * x * x - 2 * z * z, 2 * y * z - 2 * w * x],
                [2 * x * z - 2 * w * y, 2 * y * z + 2 * w * x, 1 - 2 * x * x - 2 * y * y],
            ]
        )
        * np.array([tr.m_LocalScale.x, tr.m_LocalScale.y, tr.m_LocalScale.z])
    )
    m[:3, 3] = [tr.m_LocalPosition.x, tr.m_LocalPosition.y, tr.m_LocalPosition.z]
    return m


def quat_from(mat):
    r = mat[:3, :3]
    trace = r[0, 0] + r[1, 1] + r[2, 2]
    if trace > 0:
        s = np.sqrt(trace + 1.0) * 2
        w = 0.25 * s
        x = (r[2, 1] - r[1, 2]) / s
        y = (r[0, 2] - r[2, 0]) / s
        z = (r[1, 0] - r[0, 1]) / s
    elif r[0, 0] > r[1, 1] and r[0, 0] > r[2, 2]:
        s = np.sqrt(1.0 + r[0, 0] - r[1, 1] - r[2, 2]) * 2
        w = (r[2, 1] - r[1, 2]) / s
        x = 0.25 * s
        y = (r[0, 1] + r[1, 0]) / s
        z = (r[0, 2] + r[2, 0]) / s
    elif r[1, 1] > r[2, 2]:
        s = np.sqrt(1.0 + r[1, 1] - r[0, 0] - r[2, 2]) * 2
        w = (r[0, 2] - r[2, 0]) / s
        x = (r[0, 1] + r[1, 0]) / s
        y = 0.25 * s
        z = (r[1, 2] + r[2, 1]) / s
    else:
        s = np.sqrt(1.0 + r[2, 2] - r[0, 0] - r[1, 1]) * 2
        w = (r[1, 0] - r[0, 1]) / s
        x = (r[0, 2] + r[2, 0]) / s
        y = (r[1, 2] + r[2, 1]) / s
        z = 0.25 * s
    q = np.array([x, y, z, w])
    return q / (np.linalg.norm(q) or 1.0)


def canonical_index(trs, go_name, tid):
    t = trs[tid]
    while True:
        name = go_name.get(t.m_GameObject.m_PathID, "")
        k = re.sub("^Bip0*1 ", "", name)
        k = re.sub("ForeTwist[0-9]*", "Forearm", k, flags=re.I)
        if k in CANON:
            return CANON.index(k)
        if not t.m_Father.m_PathID:
            return None
        t = trs[t.m_Father.m_PathID]


def pick_smrs(objs):
    """选 LOD0 的 SkinnedMeshRenderer，返回 (obj, read_obj, go_name)。"""
    out = []
    for o in objs:
        if o.type.name != "SkinnedMeshRenderer":
            continue
        r = o.read()
        go = r.m_GameObject.read().m_Name
        low = go.lower()
        if "lod1" in low or "lod2" in low or "lod3" in low or "_lod_1" in low or "_lod_2" in low:
            continue
        if not ("lod0" in low or "lod_0" in low):
            continue
        if r.m_Enabled is False or not r.m_Mesh.m_PathID:
            continue
        out.append((o, r, go))
    return out


def material_texture(ptr, images):
    try:
        mat = ptr.read()
        tx = dict(mat.m_SavedProperties.m_TexEnvs)
        for key in ("_BaseMap", "_MainTex", "_BaseColorMap", "_Albedo"):
            val = tx.get(key)
            if not val or not val.m_Texture.m_PathID:
                continue
            ref = val.m_Texture
            tex = ref.read()
            name = tex.m_Name or str(ref.m_PathID)
            if name not in images:
                img = tex.image.convert("RGB")
                img.thumbnail((512, 512), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=91)
                images[name] = "data:image/jpeg;base64," + base64.b64encode(
                    buf.getvalue()
                ).decode("ascii")
            return name
    except (ValueError, KeyError, FileNotFoundError, IndexError, AttributeError):
        pass
    return ""


def inspect(prefab, verbose=True):
    env, pf, objs, missing = load_prefab(prefab)
    trs = {o.path_id: o.read() for o in objs if o.type.name == "Transform"}
    go_name = {o.path_id: o.read().m_Name for o in objs if o.type.name == "GameObject"}
    smrs = pick_smrs(objs)
    info = {
        "prefab": prefab,
        "missingDeps": missing,
        "parts": [],
    }
    for o, r, go in smrs:
        item = {"name": go, "bones": len(r.m_Bones), "materials": len(r.m_Materials)}
        try:
            mo = r.m_Mesh.read()
            h = MeshHandler(mo)
            h.process()
            item.update(
                mesh=mo.m_Name,
                verts=len(h.m_Vertices),
                tris=sum(len(t) for t in h.get_triangles()),
                bindpose=len(mo.m_BindPose),
                submeshes=len(h.get_triangles()),
            )
            texs = []
            for i in range(item["submeshes"]):
                if i < len(r.m_Materials):
                    name = material_texture(r.m_Materials[i], {})
                    texs.append(name or "<missing>")
            item["textures"] = texs
        except Exception as ex:
            item["mesh"] = "ERR:" + repr(ex)[:80]
        info["parts"].append(item)
    if verbose:
        print(json.dumps(info, ensure_ascii=False, indent=1))
    return info


def extract(prefab, out_name, verbose=True):
    env, pf, objs, missing = load_prefab(prefab)
    trs = {o.path_id: o.read() for o in objs if o.type.name == "Transform"}
    go_name = {o.path_id: o.read().m_Name for o in objs if o.type.name == "GameObject"}
    smrs = pick_smrs(objs)
    if not smrs:
        raise RuntimeError("no LOD0 SkinnedMeshRenderer in " + prefab)

    # 统一骨架：所有选中 SMR 的 bones 去重
    bone_ids = []
    bone_pos = {}
    for _, r, _ in smrs:
        for b in r.m_Bones:
            if b.m_PathID and b.m_PathID not in bone_pos:
                bone_pos[b.m_PathID] = len(bone_ids)
                bone_ids.append(b.m_PathID)

    # 根变换（prefab 最顶层 Transform）
    roots = [tid for tid, t in trs.items() if not t.m_Father.m_PathID]
    root_world = np.eye(4)
    if roots:
        root_world = local_mat(trs[roots[0]])

    def world(tid):
        chain = []
        t = trs[tid]
        while t is not None:
            chain.append(t)
            if not t.m_Father.m_PathID:
                break
            t = trs.get(t.m_Father.m_PathID)
        m = np.eye(4)
        for x in reversed(chain):
            m = m @ local_mat(x)
        return m

    raw_bones = []
    raw_parent = []
    warnings = []
    for pid in bone_ids:
        tr = trs[pid]
        name = go_name.get(tr.m_GameObject.m_PathID, "?")
        # 最近的在骨架表里的祖先
        p = -1
        cur = tr.m_Father
        while cur.m_PathID:
            if cur.m_PathID in bone_pos:
                p = bone_pos[cur.m_PathID]
                break
            ctr = trs.get(cur.m_PathID)
            if ctr is None:
                break
            cur = ctr.m_Father
        wm = world(pid)
        # 用 bone_ids[p] 对应 transform 的 world；找不到就用根
        if p >= 0:
            parent_world = world(bone_ids[p])
        else:
            parent_world = root_world
        lm = np.linalg.inv(parent_world) @ wm
        pos = lm[:3, 3].copy()
        rot = quat_from(lm)
        scl = np.linalg.norm(lm[:3, :3], axis=0)
        # 与网格保持同一约定：z 轴镜像
        pos[2] *= -1
        rot = np.array([-rot[0], -rot[1], rot[2], rot[3]])
        raw_parent.append(p)
        raw_bones.append(
            {
                "n": name,
                "p": int(p),
                "c": canonical_index(trs, go_name, pid),
                "pos": [round(float(v), 4) for v in pos],
                "rot": [round(float(v), 5) for v in rot],
                "scl": [round(float(v), 4) for v in scl],
            }
        )

    # 按层序重排骨骼，保证父骨骼下标 < 子骨骼下标
    children = [[] for _ in raw_bones]
    bfs_roots = []
    for i, p in enumerate(raw_parent):
        if p < 0:
            bfs_roots.append(i)
        else:
            children[p].append(i)
    order = []
    queue = list(bfs_roots)
    while queue:
        i = queue.pop(0)
        order.append(i)
        queue.extend(children[i])
    for i in range(len(raw_bones)):
        if i not in order:
            order.append(i)
    new_of_old = {old: new for new, old in enumerate(order)}
    bones = []
    for old in order:
        b = dict(raw_bones[old])
        b["p"] = int(new_of_old[raw_parent[old]]) if raw_parent[old] >= 0 else -1
        bones.append(b)

    images = {}
    parts = []
    part_meta = []
    for _, r, go in smrs:
        mo = r.m_Mesh.read()
        h = MeshHandler(mo)
        h.process()
        if not h.m_Vertices or len(h.m_Vertices) < 3:
            warnings.append("empty mesh " + go)
            continue
        v = np.array(h.m_Vertices, dtype=np.float64)
        uv = np.array(h.m_UV0)[:, :2] if h.m_UV0 else np.zeros((len(v), 2))
        # GO 变换叠加到 prefab 根
        gid = r.m_GameObject.m_PathID
        tid = next(t for t, x in trs.items() if x.m_GameObject.m_PathID == gid)
        wm = world(tid)
        v = v @ wm[:3, :3].T + wm[:3, 3]
        v[:, 2] *= -1
        if not np.isfinite(v).all():
            warnings.append("non-finite verts " + go)
            continue

        remap = np.array(
            [new_of_old[bone_pos[b.m_PathID]] for b in r.m_Bones], dtype=np.int64
        )
        n = len(v)
        ids = np.zeros((n, 4), dtype=np.float64)
        wt = np.zeros((n, 4), dtype=np.float64)
        if getattr(h, "m_BoneIndices", None) is not None and getattr(
            h, "m_BoneWeights", None
        ) is not None:
            raw_i = np.array(h.m_BoneIndices)
            raw_w = np.array(h.m_BoneWeights)
            if raw_i.ndim == 1:
                raw_i = raw_i[:, None]
            if raw_w is None or raw_w.shape[0] != n:
                raw_w = np.zeros_like(raw_i, dtype=np.float64)
                raw_w[:, 0] = 1.0
            k = min(4, raw_i.shape[1])
            bad = (raw_i >= len(remap)).any(axis=1)
            if bad.any():
                warnings.append(f"{go}: {int(bad.sum())} verts out-of-range bone index")
            safe = np.clip(raw_i[:, :k], 0, len(remap) - 1)
            ids[:, :k] = remap[safe]
            wt[:, :k] = raw_w[:, :k]
        else:
            warnings.append(f"{go}: no skin weights, rigid to bone 0")
            ids[:, 0] = remap[0] if len(remap) else 0
            wt[:, 0] = 1.0
        wt = np.clip(wt, 0, 1)
        s = wt.sum(axis=1)
        wt[s < 0.01, 0] = 1.0
        wt = wt / wt.sum(axis=1, keepdims=True)
        packed = np.column_stack((v, uv, ids, wt)).astype("<f4")

        indexes = []
        groups = []
        for index, tris in enumerate(h.get_triangles()):
            if not tris:
                continue
            tex = (
                material_texture(r.m_Materials[index], images)
                if index < len(r.m_Materials)
                else ""
            )
            groups.append([len(indexes) * 3, len(tris) * 3, tex])
            indexes.extend(tris)
        if not indexes:
            warnings.append("no triangles " + go)
            continue
        parts.append(
            [
                base64.b64encode(packed.tobytes()).decode("ascii"),
                base64.b64encode(np.array(indexes, dtype="<u4").tobytes()).decode(
                    "ascii"
                ),
                groups,
            ]
        )
        part_meta.append(
            {
                "name": go,
                "mesh": mo.m_Name,
                "verts": int(n),
                "tris": int(len(indexes)),
                "groups": len(groups),
                "textures": [g[2] for g in groups],
                "localBones": int(len(r.m_Bones)),
            }
        )

    if not parts:
        raise RuntimeError("no extractable parts")

    data = {
        "kind": 1,
        "parts": parts,
        "images": images,
        "boneCount": len(bones),
        "bones": bones,
        "canonicalBones": CANON,
        "source": prefab,
        "lod": "LOD0",
        "stats": {
            "parts": part_meta,
            "missingDeps": missing,
            "warnings": warnings,
            "verts": sum(p["verts"] for p in part_meta),
            "tris": sum(p["tris"] for p in part_meta),
            "boneCount": len(bones),
        },
    }
    dest = DATA / "models" / (out_name + ".js")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(
        "REPLAY_MODELS["
        + json.dumps(out_name)
        + "]="
        + json.dumps(data, separators=(",", ":"))
        + ";",
        encoding="utf8",
    )
    if verbose:
        print(
            "wrote",
            dest,
            dest.stat().st_size,
            "bytes",
            json.dumps(data["stats"], ensure_ascii=False),
        )
    return data


def write_index(prefab, out_name, data):
    index_path = DATA / "native" / "monster_models.json"
    index = {}
    if index_path.exists():
        try:
            index = json.loads(index_path.read_text(encoding="utf8"))
        except Exception:
            index = {}
    index.setdefault("prefabs", {})
    index.setdefault("models", {})
    index["prefabs"][prefab] = {
        "closuredeps": len(closure(prefab)),
        "missingDeps": data["stats"]["missingDeps"],
        "extractable": True,
    }
    index["models"][out_name] = {
        "file": "assets/3d/data/models/" + out_name + ".js",
        "prefab": prefab,
        "lod": "LOD0",
        "boneCount": data["boneCount"],
        "parts": data["stats"]["parts"],
        "verts": data["stats"]["verts"],
        "tris": data["stats"]["tris"],
        "images": list(data["images"].keys()),
        "missingDeps": data["stats"]["missingDeps"],
        "warnings": data["stats"]["warnings"],
        "canonicalBones": data["canonicalBones"],
        "compatible20Bone": all(b["c"] is not None for b in data["bones"]),
    }
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(
        json.dumps(index, ensure_ascii=False, indent=1), encoding="utf8"
    )
    return index_path


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    p_ins = sub.add_parser("inspect")
    p_ins.add_argument("prefab")
    p_ext = sub.add_parser("extract")
    p_ext.add_argument("prefab")
    p_ext.add_argument("--out", required=True)
    args = ap.parse_args()
    if args.cmd == "list":
        for name in local_prefabs():
            info = inspect(name, verbose=False)
            ok = all("mesh" in p and not str(p.get("mesh", "")).startswith("ERR") for p in info["parts"])
            texok = all(
                all(t != "<missing>" for t in p.get("textures", ["<missing>"]))
                for p in info["parts"]
            )
            print(
                f"{name:34s} miss={len(info['missingDeps']):3d} parts={len(info['parts'])} "
                f"mesh={'OK' if ok and info['parts'] else 'NO'} tex={'OK' if texok and info['parts'] else 'NO'}"
            )
    elif args.cmd == "inspect":
        inspect(args.prefab)
    elif args.cmd == "extract":
        data = extract(args.prefab, args.out)
        path = write_index(args.prefab, args.out, data)
        print("index", path)


if __name__ == "__main__":
    main()
