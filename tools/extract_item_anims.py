"""道具/武器第三人称动作采样 → 追加 assets/3d/data/motions.js
用法: PRETERNATURAL_GAME_DIR=/sdcard/Download/DSH-Go/czr-game python3 tools/extract_item_anims.py
（依赖 reference/Preternatural-Match-Replay-System 的 motion.py / assets.py 与 work/clips.json）
"""
import json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "reference/Preternatural-Match-Replay-System"

TARGETS = [
    "Whip_Charge_1", "Whip_ChargeIdle_1", "Whip_ChargeRecycle_1", "Whip_ChargeRecycleIdle_1",
    "Whip_AttackReturn1_1", "Whip_AttackReturn2_1", "Whip_AttackReturn3_1", "Whip_PutOut_1",
    "Dagger_AttackB_1", "Dagger_ReturnA_1", "Dagger_ReturnB_1", "Dagger_PutAway_1",
    "WoodSword_ChargedAttack_1a", "WoodSword_ChargedAttack_1b", "WoodSword_ChargedAttack_1c",
    "Gun_Nagan_AimShotNon_1", "Gun_Nagan_FireNon_1", "Gun_Nagan_Hammer_1", "Gun_Nagan_AimHammer_1",
    "Gun_Nagan_AimHold_1", "Gun_Nagan_PutAway_1",
    "Gun_Nagan_ReloadB_1", "Gun_Nagan_ReloadC_1", "Gun_Nagan_ReloadD_1", "Gun_Nagan_ReloadE_1", "Gun_Nagan_ReloadF_1",
    "Bag_1_IdleHold_1", "Bag_1_SprintIdle_1", "Bag_1_TakeOut_1",
    "Can_DrinkShake_1",
    "Jetpack_IdleToUp_1", "Jetpack_TakeOff _1", "Jetpack_Forward_1", "Jetpack_Backward_1", "Jetpack_LandToUp_1", "Jetpack_Down_1",
]

def main():
    os.chdir(REF)
    sys.path.insert(0, str(REF))
    import motion  # noqa: E402

    p = ROOT / "assets/3d/data/motions.js"
    s = p.read_text(encoding="utf8")
    mot = json.loads(s[s.index("=") + 1 :].rstrip().rstrip(";"))
    added = []
    for key in TARGETS:
        if key in mot:
            continue
        try:
            frames = motion.muscle(key)
        except Exception as e:  # noqa: BLE001
            print("skip", key, e)
            continue
        mot[key] = frames
        added.append((key, len(frames)))
    p.write_text("window.MOTION=" + json.dumps(mot, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf8")
    print("added", len(added), added[:8], "total", len(mot))

if __name__ == "__main__":
    main()
