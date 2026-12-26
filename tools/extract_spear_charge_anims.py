"""长枪蓄力「舞花枪」5/6 系列采样 → 追加 assets/3d/data/motions.js
用法: PRETERNATURAL_GAME_DIR=/sdcard/Download/DSH-Go/czr-game python3 tools/extract_spear_charge_anims.py
（依赖 reference/Preternatural-Match-Replay-System 的 motion.py / assets.py 与 work/clips.json）
"""
import json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "reference/Preternatural-Match-Replay-System"

TARGETS = [
    "Item_Spear_Attack_5a", "Item_Spear_Attack_5b", "Item_Spear_Attack_5c", "Item_Spear_Attack_5d",
    "Item_Spear_Attack_6a", "Item_Spear_Attack_6b", "Item_Spear_Attack_6c", "Item_Spear_Attack_6d",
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
    print("added", len(added), added, "total", len(mot))


if __name__ == "__main__":
    main()
