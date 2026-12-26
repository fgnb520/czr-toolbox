"""从本地动画 bundle 采样技能动作（muscle 曲线 -> 30fps 55 通道）并追加到 assets/3d/data/motions.js
用法: python3 tools/extract_skill_anims.py
"""
import json, math, struct, os
from pathlib import Path
import numpy as np
import UnityPy

ROOT = Path(__file__).resolve().parent.parent
GAME = Path("/sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data")
CLIPS = json.loads((ROOT / "work_all_clips.json").read_text())

# 输出键名 -> 游戏里的 AnimationClip 名
TARGETS = {
    "Xiaoyao_PerfectDodge_1": "Ani_Xiaoyao_Suit12_PerfectDodge_1",
    "Actor_Clone_end_1": "Ani_Actor_Clone_end_1",
    "Suit25_Scan_1": "Ani_F_Suit25_Scan_1",
    "Alice_Skill_Healing_1": "Ani_F_Alice_Skill_Healing_1",
    "Cutie_Skill_Backtracking_1": "Ani_Cutie_Skill_Backtracking_1",
    "Cutie_Skill_Give_1": "Ani_Cutie_Skill_Give_1",
    "Lea_Skill_Smelting_1c": "Ani_Lea_Skill_Smelting_1c",
    "Scott_Skill_1": "Ani_F_Scott_Suit_17_Skill_1",
    "MiYa_Invincible_1": "Ani_MiYa_Invincible_1",
    "Lea_Suit14_Smelting_1c": "Ani_Lea_Suit_14_Skill_Smelting_1c",
    "Scott_Suit20_Skill_1": "Ani_F_Scott_Suit_20_Skill_1",
    "Scott_Suit21_Skill_1": "Ani_F_Scott_Suit_21_Skill_1",
    "Augur_Suit21_Attack_01": "Ani_F_Augur_Suit21_Attack_01",
    "MiYa_Invincible_2": "Ani_MiYa_Invincible_2",
}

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
    p = ROOT / "assets/3d/data/motions.js"
    s = p.read_text(encoding="utf8")
    mot = json.loads(s[s.index("=") + 1:].rstrip().rstrip(";"))
    added = []
    for key, cname in TARGETS.items():
        info = CLIPS.get(cname)
        if not info:
            print("missing in index:", cname); continue
        bundle = GAME / info["bundle"]
        if not bundle.exists():
            print("bundle missing:", bundle); continue
        env = UnityPy.load(str(bundle))
        frames = sample_clip(env, cname)
        mot[key] = frames
        added.append((key, len(frames)))
    p.write_text("window.MOTION=" + json.dumps(mot, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf8")
    print("added", added, "total", len(mot), "bytes", p.stat().st_size)

if __name__ == "__main__":
    main()
