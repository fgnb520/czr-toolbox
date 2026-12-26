#!/usr/bin/env python3
"""小样验证：用 pyvgmstream 把 3 个 .wem 解码成 PCM16 WAV 到 /tmp/wem_out。

用法：python3 tools/decode_wem_sample.py
输入：tools/wem_media/*.wem
输出：/tmp/wem_out/<sourceID>.wav（48k/44.1k 原采样率，单/双声道原样，PCM16）
不写项目内其它文件。全量解码方案见 docs/全量音频解码方案.md。
"""
import os
import struct
import sys
import time
import wave
from pathlib import Path

import pyvgmstream

ROOT = Path(__file__).resolve().parent.parent
WEM_DIR = ROOT / "tools" / "wem_media"
OUT_DIR = Path("/tmp/wem_out")
SAMPLE_IDS = ["298642646", "811183981", "s_902449457"]  # 最大两个 + 0.96s 小样本


def main():
    if not WEM_DIR.is_dir():
        sys.exit(f"missing {WEM_DIR}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cfg = pyvgmstream.DecodeConfig(sample_format=pyvgmstream.SampleFormat.PCM16)
    ok = 0
    for sid in SAMPLE_IDS:
        src = WEM_DIR / f"{sid}.wem"
        if not src.exists():
            print(f"[skip] {src} not found")
            continue
        info = pyvgmstream.probe(str(src))
        dst = OUT_DIR / f"{sid}.wav"
        t0 = time.time()
        res = pyvgmstream.decode_to_wav_file(str(src), str(dst), config=cfg)
        dt = time.time() - t0
        # 校验 WAV 头：RIFF/WAVE + fmt tag=1(PCM) + 16bit
        with open(dst, "rb") as fh:
            hdr = fh.read(44)
        riff, wave_id, fmt_tag, ch, sr, _, _, bits = (
            hdr[:4], hdr[8:12], *struct.unpack("<HHIIHH", hdr[20:36])
        )
        with wave.open(str(dst), "rb") as w:
            frames, fr = w.getnframes(), w.getframerate()
        pcm = riff == b"RIFF" and wave_id == b"WAVE" and fmt_tag == 1 and bits == 16
        print(
            f"{sid}.wem {src.stat().st_size/1048576:.2f}MB -> {dst.name} "
            f"{dst.stat().st_size/1048576:.2f}MB | {info.duration_seconds:.2f}s "
            f"{res.sample_rate}Hz {res.channels}ch {bits}bit | PCM={pcm} | {dt:.2f}s"
        )
        ok += bool(pcm)
    print(f"verified {ok}/{len(SAMPLE_IDS)} PCM16 WAV in {OUT_DIR}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
