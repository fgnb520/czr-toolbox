"""Approximate local poses from the installed Avatar limits when no Unity bake is available."""

from pathlib import Path
import json
import numpy as np
from assets import local, base_avatar, write_js
from wardrobe import bones

_, pack, av = base_avatar()


def val(x):
    return getattr(x, "data", x)


a = av.m_Avatar
h = val(a.m_Human)
sk = val(h.m_Skeleton)


def arr(v):
    return np.array([getattr(v, k) for k in "xyzw" if hasattr(v, k)])


def rot(q):
    x, y, z, w = np.moveaxis(q, -1, 0)
    return np.stack(
        [
            1 - 2 * y * y - 2 * z * z,
            2 * (x * y - w * z),
            2 * (x * z + w * y),
            2 * (x * y + w * z),
            1 - 2 * x * x - 2 * z * z,
            2 * (y * z - w * x),
            2 * (x * z - w * y),
            2 * (y * z + w * x),
            1 - 2 * x * x - 2 * y * y,
        ],
        axis=-1,
    ).reshape((*q.shape[:-1], 3, 3))


def compose(x, y, z):
    cs = np.cos(np.array([x, y, z]) / 2)
    ss = np.sin(np.array([x, y, z]) / 2)
    I = np.eye(3)
    v = np.eye(3)
    for j in (2, 1, 0):
        v = v @ rot(
            np.concatenate([ss[j, ..., None] * I[j], cs[j, ..., None]], axis=-1)
        )
    return v


P = [-1, 0, 1, 2, 3, 4, 0, 6, 7, 3, 9, 10, 11, 0, 13, 14, 3, 16, 17, 18]
# XYZ channels per joint, where absent channels are not animated.
C = [(None,) * 3, (2, 1, 0), (5, 4, 3), (8, 7, 6), (11, 10, 9), (14, 13, 12)]
for i, j in [(21, 37), (29, 46)]:
    C += [
        (i + 2, i + 1, i),
        (i + 4, None, i + 3),
        (None, i + 6, i + 5),
        (None, j + 1, j),
        (j + 4, j + 3, j + 2),
        (j + 6, None, j + 5),
        (None, j + 8, j + 7),
    ]
ids = [
    next(
        i
        for i, k in enumerate(sk.m_ID)
        if dict(av.m_TOS)[k].split("/")[-1] == "Bip001 " + b
    )
    for b in bones
]
rests = {}
for o in pack.objects:
    if o.type.name != "Transform":
        continue
    tr = o.read()
    n = tr.m_GameObject.read().m_Name.removeprefix("Bip001 ")
    if n not in bones:
        continue
    mat = local(tr)
    while tr.m_Father.m_PathID:
        tr = tr.m_Father.read()
        mat = local(tr) @ mat
    rests[n] = mat
R = [rests[k][:3, :3] for k in bones]
t = [rests[k][:3, 3] for k in bones]


def calc(v):
    pos = []
    rotations = []
    deltas = []
    for i, n in enumerate(ids):
        ax = sk.m_AxesArray[sk.m_Node[n].m_AxesId]
        z = np.stack(
            [v[:, k] if k is not None else np.zeros(len(v)) for k in C[i]], axis=-1
        )
        angles = (
            z
            * np.where(z >= 0, arr(ax.m_Limit.m_Max), -arr(ax.m_Limit.m_Min))
            * arr(ax.m_Sgn)
        )
        localQ = rot(arr(ax.m_PreQ)) @ compose(*angles.T) @ rot(arr(ax.m_PostQ)).T
        if i == 0:
            rotQ = np.broadcast_to(R[0], (len(v), 3, 3))
            loc = np.broadcast_to(t[0], (len(v), 3))
        else:
            rotQ = rotations[P[i]] @ localQ
            loc = pos[P[i]] + deltas[P[i]] @ (t[i] - t[P[i]])
        pos.append(loc)
        rotations.append(rotQ)
        deltas.append(rotQ @ R[i].T)
    return np.stack(pos, axis=1), np.stack(deltas, axis=1)


curves = json.loads(Path("data/motions.js").read_text().split("=", 1)[1].strip()[:-1])


def quaternion(m):
    # Select the best-conditioned component for each rotation, then recover the other three.
    xx, xy, xz, yx, yy, yz, zx, zy, zz = np.moveaxis(m.reshape((-1, 9)), -1, 0)
    terms = np.array(
        [
            [1 + xx - yy - zz, xy + yx, xz + zx, zy - yz],
            [xy + yx, 1 - xx + yy - zz, yz + zy, xz - zx],
            [xz + zx, yz + zy, 1 - xx - yy + zz, yx - xy],
            [zy - yz, xz - zx, yx - xy, 1 + xx + yy + zz],
        ]
    ).transpose(2, 0, 1)
    idx = np.argmax(terms.diagonal(axis1=1, axis2=2), axis=1)
    q = terms[np.arange(len(terms)), idx]
    q = q / np.linalg.norm(q, axis=1, keepdims=True)
    q = q.reshape((*m.shape[:-2], 4))
    if np.max(np.abs(rot(q) - m)) > 0.001:
        raise ValueError("Invalid rotation")
    return q * np.array([-1, -1, 1, 1])


def bake(key, frames):
    pos, world = calc(np.array(frames))
    parent = world[:, P].copy()
    parent[:, 0] = np.eye(3)
    delta = parent.transpose(0, 1, 3, 2) @ world
    q = quaternion(delta)
    hip = np.zeros((len(frames), 3))
    if key.startswith("St_") and not key.startswith("St_Jump"):
        hip[:, 1] = np.clip(0.151 - pos[:, [8, 15], 1].min(axis=1), -0.14, 0.055)
    if key == "St_Jump_Land2Walk":
        hip[:, 1] = -0.08 * np.sin(np.linspace(0, np.pi, len(frames)))
    return np.column_stack([hip, q.reshape(len(frames), 80)]).round(6).tolist()


if __name__ == "__main__":
    tracks = {key: bake(key, v) for key, v in curves.items()}
    write_js("avatarPose", "AVATAR_POSES", {"clips": tracks})
    print(
        "Avatar curve approximation", len(tracks), sum(len(f) for f in tracks.values())
    )
