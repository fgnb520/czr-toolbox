"""追加格挡 / 音波专属音效到 assets/3d/data/sounds.js
来源（tools/sound_map.json 事件 → tools/wem_media/s_<id>.wem）：
  Play_Umbrella_Defense       → umbrella_defense
  Play_Weapon_Spear_Defense   → spear_defense
  Play_Weapon_PiPa_Attack_Hit → pipa_wave（音波命中）
  Play_Weapon_PiPa_Attack_Charge → pipa_charge（蓄力起手）
用法: python3 tools/add_defense_sounds.py
"""
import base64, json, os, tempfile
from pathlib import Path

import wave
import pyvgmstream

ROOT = Path(__file__).resolve().parent.parent
WEM = ROOT / "tools/wem_media"
SRC = {
    "umbrella_defense": [187369131, 663626364],
    "spear_defense": [956291488, 278941406],
    "pipa_wave": [867038097, 96942737],
    "pipa_charge": [66285857],
}


def decode(i):
    wem = WEM / f"s_{i}.wem"
    tmp = Path(tempfile.gettempdir()) / f"czr_snd_{i}.wav"
    pyvgmstream.decode_to_wav_file(
        str(wem), str(tmp), config=pyvgmstream.DecodeConfig(sample_format=pyvgmstream.SampleFormat.PCM16)
    )
    with wave.open(str(tmp), "rb") as w:
        dur = w.getnframes() / w.getframerate()
    b = tmp.read_bytes()
    tmp.unlink(missing_ok=True)
    return b, dur


def main():
    p = ROOT / "assets/3d/data/sounds.js"
    s = p.read_text(encoding="utf8")
    prefix = "window.CZR_SOUNDS="
    data = json.loads(s[len(prefix):].rstrip().rstrip(";"))
    for k, ids in SRC.items():
        arr = []
        for i in ids:
            b, dur = decode(i)
            arr.append("data:audio/wav;base64," + base64.b64encode(b).decode())
            print(k, i, f"{dur:.2f}s", len(b) // 1024, "KB")
        data[k] = arr
    p.write_text(prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf8")
    print("keys", list(data.keys()), "size", p.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
