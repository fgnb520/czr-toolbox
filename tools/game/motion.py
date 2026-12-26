"""Decode humanoid animation curves at their original sample times."""

import json
import math
import struct
from pathlib import Path

import numpy as np

from assets import get, write_js

clips = json.loads(Path("work/clips.json").read_text())


def clip_name(key):
    return "Ani_" + key if key.startswith("Female_Radio_") else "Ani_F_" + key


def muscle(key):
    name = clip_name(key)
    n, path, count, duration = clips[name]
    a = next(o.read() for o in get(n).objects if o.path_id == path)
    clip = a.m_MuscleClip.m_Clip.data
    stream, dense, constants = (
        clip.m_StreamedClip,
        clip.m_DenseClip,
        clip.m_ConstantClip,
    )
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
            arrays.append(
                np.interp(
                    ts, np.arange(len(ar)) / dense.m_SampleRate + dense.m_BeginTime, ar
                )
            )
    for v in constants.data:
        arrays.append([v] * len(ts))
    index = 0
    out = np.zeros((len(ts), 55))
    for binding in a.m_ClipBindingConstant.genericBindings:
        k = binding.attribute
        if binding.typeID == 95 and 42 <= k < 97:
            out[:, k - 42] = arrays[index]
        index += {1: 3, 2: 4, 3: 3, 4: 3}.get(k, 1) if binding.typeID == 4 else 1
    assert index == len(arrays), (key, index, len(arrays))
    return np.nan_to_num(out).clip(-2, 2).round(4).tolist()


if __name__ == "__main__":
    result = {}
    for k in (
        *(
            f"St_{pace}_{direction}_1"
            for pace in ("Run", "Walk")
            for direction in ("RF", "Right", "RB", "Backward", "LB", "Left", "LF")
        ),
        "St_Jump_Up_1",
        "St_Jump_Down_1",
        "St_Jump_Falling_1",
        "St_Jump_Loop_1",
        "St_Jump_Land2Walk",
        "Gun_Nagan_Fire_1",
        "Gun_Nagan_TakeOut_1",
        "Sword_TakeOut_1",
        "Gun_Nagan_WalkHold_1",
        "Sword_SprintHold_1",
        "Can_DrinkIdle_1",
        "St_Run_Forward_1",
        "St_Sprint_Forward_1",
        "St_Walk_Forward_1",
        "St_Idle_1",
        "Whip_Idle_1",
        "Whip_Run_1",
        "Whip_Walk_1",
        "Whip_Attack1_1",
        "Whip_Attack2_1",
        "Whip_Attack3_1",
        "Whip_ChargeAttack_1",
        "Gun_Nagan_IdleHold_1",
        "Gun_Nagan_RunHold_1",
        "Gun_Nagan_AimShot_1",
        "Gun_Nagan_ReloadA_1",
        "Sword_AttackA_1",
        "Sword_Idle_1",
        "Sword_RunHold_1",
        "Shovel_AttackA_2",
        "Can_Drink_1",
        "Can_RunHold_1",
        "Dagger_AttackA_1",
        "WoodSword_Idle_1",
        "WoodSword_RunHold_1",
        "WoodSword_TakeOut_1",
        "WoodSword_Attack_1b",
        "WoodSword_ChargedAttack_1a",
        "WoodSword_ChargedAttack_1b",
        "WoodSword_ChargedAttack_1c",
        "WoodSword_ChargedAttackLoop_1",
        "ShotGun_IdleHold_1",
        "ShotGun_RunHold_1",
        "ShotGun_SprintHold_1",
        "ShotGun_Fire_1",
        "ShotGun_AimHold_1",
        "ShotGun_AimFire_1",
        "ShotGun_ReloadOpen_1",
        "ShotGun_Reloading_1",
        "ShotGun_ReloadClose_1",
        "Bag_3_IdleHold_1",
        "Bag_3_TakeOut_1",
        "Bag_3_SprintIdle_1",
        "Dagger_IdleHold_1",
        "Dagger_RunHold_1",
        "Dagger_TakeOut_1",
        "Can_Open_1",
        "Can_Down_1",
        "Female_Radio_Idle_1",
        "Female_Radio_Run_1",
        "Female_Radio_TakeOut_1",
        "Female_Radio_PutAway_1",
    ):
        try:
            result[k] = muscle(k)
        except Exception as ex:
            print(k, repr(ex))
    write_js("motions", "MOTION", result)
    print(len(result))
