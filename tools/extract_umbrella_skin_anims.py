"""伞皮肤 2/4/5 专属第三人称动作采样 → 追加 assets/3d/data/motions.js
用法: python3 tools/extract_umbrella_skin_anims.py
（在 s_3b / s_2e / s_04 包里按 Ani_Item_Umbrella_(2|4|5)_* / Ani_Item_Umbrellaclose_(2|4|5)_* 采样，跳过 *_Lerp）
"""
import json, math, re, struct
from pathlib import Path

import numpy as np
import UnityPy

ROOT = Path(__file__).resolve().parent.parent
GAME = Path("/sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data")
DIRS = ["s_3b", "s_2e", "s_04"]
PAT = re.compile(r"^Ani_Item_Umbrella_(2|4|5)_|^Ani_Item_Umbrellaclose_(2|4|5)_")


def sample_clip(env, name):
    clip = None
    for o in env.objects:
        if o.type.name != "AnimationClip":
            continue
        a = o.read()
        if a.m_Name == name:
            clip = a
            break
    if clip is None:
        raise RuntimeError("clip not found " + name)
    duration = clip.m_MuscleClip.m_StopTime
    c = clip.m_MuscleClip.m_Clip.data
    stream, dense, constants = c.m_StreamedClip, c.m_DenseClip, c.m_ConstantClip
    rate = 30
    ts = np.arange(0, duration + 0.001, 1 / rate)
    arrays = []
    keys = [[] for _ in range(stream.curveCount)]
    b = np.array(stream.data, dtype="<u4").tobytes()
    offset = 0
    while offset < len(b):
        t, num = struct.unpack_from("<fi", b, offset)
        offset += 8
        for _ in range(num):
            i, *v = struct.unpack_from("<iffff", b, offset)
            offset += 20
            keys[i].append((t, v))
    for line in keys:
        values = []
        j = 0
        for t in ts:
            while j + 1 < len(line) and line[j + 1][0] <= t + 1e-5:
                j += 1
            t0, (p, q, s, r) = line[j]
            dt = t - t0 if t0 > -100 and t >= t0 else 0
            values.append(((p * dt + q) * dt + s) * dt + r if math.isfinite(s) else r)
        arrays.append(values)
    if dense.m_CurveCount:
        vals = np.array(dense.m_SampleArray).reshape(-1, dense.m_CurveCount)
        for ar in vals.T:
            arrays.append(np.interp(ts, np.arange(len(ar)) / dense.m_SampleRate + dense.m_BeginTime, ar))
    for v in constants.data:
        arrays.append([v] * len(ts))
    index = 0
    out = np.zeros((len(ts), 55))
    for binding in clip.m_ClipBindingConstant.genericBindings:
        k = binding.attribute
        if binding.typeID == 95 and 42 <= k < 97:
            out[:, k - 42] = arrays[index]
        index += {1: 3, 2: 4, 3: 3, 4: 3}.get(k, 1) if binding.typeID == 4 else 1
    assert index == len(arrays), (name, index, len(arrays))
    return np.nan_to_num(out).clip(-2, 2).round(4).tolist()


def main():
    got = {}
    for d in DIRS:
        for f in sorted((GAME / d).glob("*")):
            if not f.is_file() or f.stat().st_size > 30_000_000:
                continue
            try:
                env = UnityPy.load(str(f))
            except Exception:
                continue
            names = []
            for o in env.objects:
                if o.type.name != "AnimationClip":
                    continue
                try:
                    n = o.read().m_Name
                except Exception:
                    continue
                if PAT.search(n) and "_Lerp" not in n and n not in got and n not in names:
                    names.append(n)
            for n in names:
                try:
                    got[n] = sample_clip(env, n)
                except Exception as e:  # noqa: BLE001
                    print("skip", n, repr(e)[:80])

    p = ROOT / "assets/3d/data/motions.js"
    s = p.read_text(encoding="utf8")
    mot = json.loads(s[s.index("=") + 1 :].rstrip().rstrip(";"))
    added = []
    for k, frames in got.items():
        if k in mot:
            continue
        mot[k] = frames
        added.append((k, len(frames)))
    p.write_text("window.MOTION=" + json.dumps(mot, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf8")
    print("added", len(added), "total", len(mot))
    for k, n in sorted(added):
        print(" ", k, n)


if __name__ == "__main__":
    main()
