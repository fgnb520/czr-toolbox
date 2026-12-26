#!/usr/bin/env python3
"""全量音频解码（分类精选 OGG 包 + 全量事件表）  tools/build_sound_full.py

用法：
  python3 tools/build_sound_full.py                # 正常构建（精选 6 类）
  python3 tools/build_sound_full.py --reencode     # 忽略已有 ogg 重新编码
  python3 tools/build_sound_full.py --only bgm,ui  # 只跑指定类别（调试）

输入：
  tools/sound_map.json          { <event>: [sourceID, ...] }
  tools/wem_media/<sid>.wem     优先 s_<sid>.wem，其次 <sid>.wem
  docs/全量音频解码方案.md

输出：
  assets/3d/data/native/sounds_full/<wem>.ogg   每段音频一个 OGG Vorbis（≤3MB）
  assets/3d/data/native/sounds_full_index.json  { version, count, bytes, events, keys }
  assets/3d/data/native/sound_map_full.json     1541 个事件全量（未解码的 file=null）

规则：
  - key = event.replace(/^Play_/, '').toLowerCase()（1541 个事件零冲突）
  - 分类（按优先级）：bgm → amb → step → monster → item → ui → combat → voice → story → other
  - 只解码精选类别：bgm / monster / amb / step / ui / item；其余事件 file=null（不转码）
  - 同名 sourceID 只解一次；wem 内容 md5 相同的复用同一份 ogg
  - 单文件 ≤ 3MB（超过则提高压缩档重编，极端情况截到 150s）
  - 总大小 ≤ 60MB（超过则从大文件开始提高压缩档重编）
  - soundfile 分块写入（48000 帧/块），避免 proot 下整段写 OGG 段错误
"""
import hashlib
import json
import os
import re
import shutil
import sys
import time
import wave
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import soundfile as sf
import pyvgmstream

ROOT = Path(__file__).resolve().parent.parent
WEM_DIR = ROOT / "tools" / "wem_media"
SOUND_MAP = ROOT / "tools" / "sound_map.json"
NATIVE = ROOT / "assets" / "3d" / "data" / "native"
OUT_DIR = NATIVE / "sounds_full"
OUT_INDEX = NATIVE / "sounds_full_index.json"
OUT_MAP = NATIVE / "sound_map_full.json"
TMP_WAV_DIR = Path("/tmp/sound_full_wav")

SELECTED = ["bgm", "monster", "amb", "step", "ui", "item"]
BASE_LEVEL = 0.5          # libsndfile Vorbis compression_level（越大越小/越省）
LEVEL_STEPS = [0.5, 0.6, 0.72]
MAX_FILE = 3_000_000      # 单文件 3MB（十进制，保守）
MAX_TOTAL = 60_000_000    # 总大小 60MB
CHUNK = 48000             # 分块帧数

# 分类默认播放参数
PARAMS = {
    "bgm":     {"volume": 0.80, "loop": True,  "spatial": False},
    "amb":     {"volume": 0.60, "loop": True,  "spatial": True},
    "monster": {"volume": 0.80, "loop": False, "spatial": True},
    "ui":      {"volume": 0.70, "loop": False, "spatial": False},
    "step":    {"volume": 0.40, "loop": False, "spatial": True},
    "item":    {"volume": 0.70, "loop": False, "spatial": True},
    "combat":  {"volume": 0.80, "loop": False, "spatial": True},
    "voice":   {"volume": 0.80, "loop": False, "spatial": True},
    "story":   {"volume": 0.70, "loop": False, "spatial": False},
    "other":   {"volume": 0.70, "loop": False, "spatial": True},
}

TOKEN_RE = re.compile(r"[A-Z]+(?=[A-Z][a-z]|$)|[A-Z]?[a-z]+|\d+")


def event_key(event):
    return re.sub(r"^Play_", "", event).lower()


def event_tokens(event):
    s = re.sub(r"^Play_", "", event)
    return set(t.lower() for t in TOKEN_RE.findall(s))


def classify(event):
    low = event.lower()
    ts = event_tokens(event)
    if "bgm" in low:
        return "bgm"
    if re.search(r"amb|wind|radio", low):
        return "amb"
    if re.search(r"foot|step|foley|jump", low):
        return "step"
    if ts & {"mon", "monster", "marmot", "puppet", "niuma"}:
        return "monster"
    if re.search(r"item|prop|box|door", low):
        return "item"
    if re.search(r"ui|button", low):
        return "ui"
    if re.search(r"weapon|skill|shot|reload|hit", low):
        return "combat"
    if re.search(r"vo|gvoice|voice", low):
        return "voice"
    if re.search(r"timeline|skin|cg|scene", low):
        return "story"
    return "other"


def find_wem(source_ids, wem_names):
    """返回该事件能命中的 wem 文件名列表（优先 s_<id>，其次 <id>；按 sourceID 顺序）。"""
    out = []
    for sid in source_ids:
        for name in (f"s_{sid}", str(sid)):
            if name in wem_names:
                out.append(name)
                break
    return out


def encode_ogg(wav_path, ogg_path, level, max_frames=None):
    """PCM16 WAV → OGG Vorbis，分块写。返回 (bytes, ms, rate, channels)。"""
    with wave.open(str(wav_path), "rb") as w:
        sr, ch, nf = w.getframerate(), w.getnchannels(), w.getnframes()
        if max_frames is not None:
            nf = min(nf, max_frames)
        tmp = str(ogg_path) + ".part"
        with sf.SoundFile(
            tmp, "w", samplerate=sr, channels=ch, format="OGG", subtype="VORBIS",
            compression_level=level,
        ) as fo:
            done = 0
            while done < nf:
                n = min(CHUNK, nf - done)
                raw = w.readframes(n)
                if not raw:
                    break
                data = np.frombuffer(raw, dtype="<i2").reshape(-1, ch)
                fo.write(data)
                done += n
        os.replace(tmp, ogg_path)
    size = os.path.getsize(ogg_path)
    dur_frames = nf
    return size, int(round(dur_frames * 1000 / sr)), sr, ch


def decode_wem(wem_path, wav_path):
    cfg = pyvgmstream.DecodeConfig(sample_format=pyvgmstream.SampleFormat.PCM16)
    pyvgmstream.decode_to_wav_file(str(wem_path), str(wav_path), config=cfg)


def main():
    argv = sys.argv[1:]
    reencode = "--reencode" in argv
    only = None
    if "--only" in argv:
        only = set(argv[argv.index("--only") + 1].split(","))
    selected = [c for c in SELECTED if (only is None or c in only)]

    if not WEM_DIR.is_dir():
        sys.exit(f"missing {WEM_DIR}")
    sound_map = json.loads(SOUND_MAP.read_text("utf-8"))
    wem_names = {p.stem for p in WEM_DIR.glob("*.wem")}
    wem_names.discard("index")
    print(f"sound_map: {len(sound_map)} events | wem: {len(wem_names)}")

    # 1) 事件分类 + 映射
    events_meta = {}
    cat_events = defaultdict(list)
    for ev, sids in sound_map.items():
        key = event_key(ev)
        cat = classify(ev)
        wems = find_wem(sids, wem_names)
        events_meta[ev] = {
            "key": key, "category": cat, "sourceIds": list(sids), "wems": wems,
        }
        cat_events[cat].append(ev)

    # 2) 精选类别的 wem 集合（按内容 md5 去重）
    selected_events = [ev for ev in sound_map if events_meta[ev]["category"] in selected]
    use_wems = sorted({w for ev in selected_events for w in events_meta[ev]["wems"]})
    print(f"selected: {selected} → {len(selected_events)} events / {len(use_wems)} wem")

    md5_to_canon = {}
    canon_to_wems = defaultdict(list)
    wem_md5 = {}
    for w in use_wems:
        h = hashlib.md5((WEM_DIR / f"{w}.wem").read_bytes()).hexdigest()
        wem_md5[w] = h
        if h not in md5_to_canon:
            md5_to_canon[h] = w
        canon_to_wems[md5_to_canon[h]].append(w)
    canonicals = sorted(canon_to_wems)
    print(f"unique content: {len(canonicals)} (dedup {len(use_wems) - len(canonicals)})")

    # 输出名：<canonical>.ogg
    ogg_name = {c: f"{c}.ogg" for c in canonicals}
    kept_files = set(ogg_name.values())

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TMP_WAV_DIR.mkdir(parents=True, exist_ok=True)
    # 清掉不属于本次的旧 ogg（--only 调试时不动其它类别）
    if only is None:
        for old in OUT_DIR.glob("*.ogg"):
            if old.name not in kept_files:
                old.unlink()

    # 3) 解码 + 编码
    keys = {}
    t_all = time.time()
    reused = 0
    for i, c in enumerate(canonicals, 1):
        wem_path = WEM_DIR / f"{c}.wem"
        out_path = OUT_DIR / ogg_name[c]
        meta_path = OUT_DIR / (ogg_name[c] + ".meta")
        cached = None
        if not reencode and out_path.exists() and meta_path.exists():
            try:
                m = json.loads(meta_path.read_text("utf-8"))
                if m.get("md5") == wem_md5[c] and out_path.stat().st_size == m.get("len"):
                    cached = m
            except Exception:
                cached = None
        if cached:
            keys[ogg_name[c]] = {k: cached[k] for k in ("len", "ms", "rate", "channels", "source")}
            reused += 1
            continue

        wav_path = TMP_WAV_DIR / f"{c}.wav"
        decode_wem(wem_path, wav_path)
        size = ms = rate = channels = None
        for lvl in LEVEL_STEPS:
            size, ms, rate, channels = encode_ogg(wav_path, out_path, lvl)
            if size <= MAX_FILE:
                break
        if size > MAX_FILE:
            # 极端长音频：截到 150s 再编
            size, ms, rate, channels = encode_ogg(wav_path, out_path, LEVEL_STEPS[-1], max_frames=150 * 48000)
        wav_path.unlink(missing_ok=True)
        keys[ogg_name[c]] = {
            "len": size, "ms": ms, "rate": rate, "channels": channels, "source": f"{c}.wem",
        }
        meta_path.write_text(json.dumps({"md5": wem_md5[c], **keys[ogg_name[c]]}), "utf-8")
        if i % 100 == 0 or i == len(canonicals):
            tot = sum(v["len"] for v in keys.values())
            print(f"  [{i}/{len(canonicals)}] {ogg_name[c]} {size/1024:.0f}KB total {tot/1e6:.2f}MB "
                  f"({time.time()-t_all:.0f}s)")
    print(f"encoded: {len(canonicals)} files (reused {reused}), total {sum(v['len'] for v in keys.values())/1e6:.2f} MB")

    # 4) 总大小兜底：> 60MB 时从大文件开始提高压缩档重编
    total = sum(v["len"] for v in keys.values())
    if total > MAX_TOTAL:
        print(f"total {total} > {MAX_TOTAL}, re-encoding largest files at higher compression")
        canon_by_ogg = {ogg_name[c]: c for c in canonicals}
        for name, v in sorted(keys.items(), key=lambda kv: -kv[1]["len"]):
            if total <= MAX_TOTAL * 0.97:
                break
            c = canon_by_ogg[name]
            wav_path = TMP_WAV_DIR / f"{c}.wav"
            decode_wem(WEM_DIR / f"{c}.wem", wav_path)
            old = keys[name]["len"]
            size, ms, rate, channels = encode_ogg(wav_path, OUT_DIR / name, 0.72)
            wav_path.unlink(missing_ok=True)
            keys[name].update({"len": size, "ms": ms, "rate": rate, "channels": channels})
            meta_path = OUT_DIR / (name + ".meta")
            meta_path.write_text(json.dumps({"md5": wem_md5[c], **keys[name]}), "utf-8")
            total -= old - size
            print(f"  re-encoded {name}: {old/1024:.0f}KB → {size/1024:.0f}KB, total {total/1e6:.2f}MB")
        if total > MAX_TOTAL:
            sys.exit(f"ERROR: total {total} still > {MAX_TOTAL}")

    # .meta 只是增量缓存，不留在产物目录
    for mp in OUT_DIR.glob("*.ogg.meta"):
        mp.unlink()
    shutil.rmtree(TMP_WAV_DIR, ignore_errors=True)

    # 5) 事件表 + index
    def event_files(ev):
        meta = events_meta[ev]
        seen, files = set(), []
        for w in meta["wems"]:
            c = md5_to_canon[wem_md5[w]]
            fn = ogg_name[c]
            if fn not in seen:
                seen.add(fn)
                files.append(fn)
        return files

    warnings = []
    seen_keys = {}
    full_events = {}
    idx_events = {}
    decoded_events = 0
    for ev in sound_map:
        meta = events_meta[ev]
        key, cat = meta["key"], meta["category"]
        if key in seen_keys:
            sys.exit(f"ERROR: key 冲突 {key}: {seen_keys[key]} vs {ev}")
        seen_keys[key] = ev
        params = PARAMS[cat]
        files = event_files(ev) if cat in selected else []
        decoded = bool(files)
        if decoded:
            decoded_events += 1
        elif cat in selected:
            warnings.append(ev)
        full_events[ev] = {
            "key": key,
            "category": cat,
            "sourceIds": meta["sourceIds"],
            "decoded": decoded,
            "file": files[0] if files else None,
            "files": files,
            "volume": params["volume"],
            "loop": params["loop"],
            "spatial": params["spatial"],
        }
        if files:
            idx_events[ev] = {
                "key": key,
                "category": cat,
                "file": files[0],
                "files": files,
                "volume": params["volume"],
                "loop": params["loop"],
                "spatial": params["spatial"],
            }

    cat_stats = {}
    for cat in sorted(cat_events):
        evs = cat_events[cat]
        files = set()
        for ev in evs:
            files.update(full_events[ev]["files"])
        cat_stats[cat] = {
            "events": len(evs),
            "decodedEvents": sum(1 for e in evs if full_events[e]["decoded"]),
            "files": len(files),
            "bytes": sum(keys[f]["len"] for f in files),
            "selected": cat in selected,
        }

    total_bytes = sum(v["len"] for v in keys.values())
    index = {
        "version": 1,
        "root": "sounds_full",
        "count": len(keys),
        "bytes": total_bytes,
        "events": idx_events,
        "keys": keys,
    }
    OUT_INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")), "utf-8")

    no_wem = sum(1 for ev in sound_map if not events_meta[ev]["wems"])
    full_map = {
        "version": 1,
        "generated": time.strftime("%Y-%m-%d %H:%M:%S"),
        "source": "tools/sound_map.json",
        "selectedCategories": selected,
        "totalEvents": len(sound_map),
        "eventsWithWem": len(sound_map) - no_wem,
        "missingWem": no_wem,
        "decodedEvents": decoded_events,
        "count": len(keys),
        "bytes": total_bytes,
        "categories": cat_stats,
        "events": full_events,
    }
    OUT_MAP.write_text(json.dumps(full_map, ensure_ascii=False, separators=(",", ":")), "utf-8")

    print("\n== summary ==")
    for cat in sorted(cat_stats, key=lambda c: -cat_stats[c]["events"]):
        st = cat_stats[cat]
        print(f"  {cat:8s} events={st['events']:4d} decodedEvents={st['decodedEvents']:4d} "
              f"files={st['files']:4d} bytes={st['bytes']/1e6:6.2f}MB selected={st['selected']}")
    print(f"  events total={len(sound_map)} decoded={decoded_events} no_wem={no_wem}")
    print(f"  ogg files={len(keys)} total={total_bytes} bytes ({total_bytes/1e6:.2f} MB)")
    print(f"  index: {OUT_INDEX.relative_to(ROOT)} ({OUT_INDEX.stat().st_size/1024:.0f} KB)")
    print(f"  map:   {OUT_MAP.relative_to(ROOT)} ({OUT_MAP.stat().st_size/1024:.0f} KB)")
    if warnings:
        print(f"  selected-but-no-wem events: {len(warnings)} → {warnings[:5]}")
    print(f"  elapsed: {time.time()-t_all:.0f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
