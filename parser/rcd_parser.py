#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""超自然行动组 .rcd 录像解析器 —— 参考实现（Python）

解析分 8 步，每一步都能单独测：
  Step 0  wire 原语        read_varint / iter_fields
  Step 1  顶层消息         parse_root
  Step 2  记录块           decode_chunk
  Step 3  类型分发         classify
  Step 4  头部             decode_header
  Step 5  比赛信息         decode_match_info
  Step 6  实体快照         decode_snapshot -> Entity
  Step 7  组件解码         decode_component
  Step 8  时间线           build_timeline

实测样本：5524527323743.rcd（42,111,177 B，超自然行动组 1.36.17.1）
"""

import json
import sys
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

# ============================================================
# Step 0   protobuf wire 原语
# ============================================================

def read_varint(buf: bytes, i: int) -> Tuple[int, int]:
    """读一个 LEB128 varint，返回 (值, 新位置)。"""
    shift = 0
    val = 0
    while True:
        b = buf[i]
        i += 1
        val |= (b & 0x7F) << shift
        if b < 0x80:
            break
        shift += 7
    return val, i


def signed64(v: int) -> int:
    """protobuf 里的 int64 用 10 字节补码写负数是常态，转成有符号。"""
    return v - (1 << 64) if v >= (1 << 63) else v


def iter_fields(buf: bytes) -> List[Tuple[int, int, Any]]:
    """把一个 protobuf 消息拆成 [(字段号, wire_type, 值)]。

    wire_type: 0=varint(int) 1=fixed64(bytes) 2=length-delimited(bytes)
               5=fixed32(bytes)
    """
    out = []
    i = 0
    n = len(buf)
    while i < n:
        key, i = read_varint(buf, i)
        fnum, wt = key >> 3, key & 7
        if wt == 0:
            v, i = read_varint(buf, i)
        elif wt == 1:
            v = buf[i:i + 8]; i += 8
        elif wt == 2:
            ln, i = read_varint(buf, i)
            v = buf[i:i + ln]; i += ln
        elif wt == 5:
            v = buf[i:i + 4]; i += 4
        else:
            raise ValueError(f"bad wire_type {wt} at {i}")
        out.append((fnum, wt, v))
    return out


def as_dict(fields: List[Tuple[int, int, Any]]) -> Dict[int, Any]:
    """同字段号取最后一个（单值字段用）。"""
    return {fn: v for fn, _, v in fields}


def varints(data: bytes) -> List[int]:
    """把一段裸字节按连续 varint 读（很多组件 data 就是打包的 int 数组）。"""
    out = []
    i = 0
    while i < len(data):
        v, i = read_varint(data, i)
        out.append(v)
    return out


# ============================================================
# Step 1 / 2   顶层消息 → 记录块
# ============================================================

@dataclass
class Chunk:
    seq: int          # field 1，毫秒时间轴
    ctype: int        # field 2，类型码
    payload: bytes    # field 3，负载
    index: int = 0


@dataclass
class RcdFile:
    chunks: List[Chunk] = field(default_factory=list)
    tail: Dict[int, bytes] = field(default_factory=dict)  # 顶层 field 2/3/4


def decode_chunk(raw: bytes, idx: int = 0) -> Chunk:
    """Step 2：一条记录块 = {1: seq, 2: 类型, 3: payload}。"""
    d = as_dict(iter_fields(raw))
    return Chunk(seq=d.get(1, 0), ctype=d.get(2, 0), payload=d.get(3, b""), index=idx)


def parse_root(data: bytes) -> RcdFile:
    """Step 1：顶层 protobuf。
    field 1 = repeated 记录块；其余 field 2/3/4 = 尾部字段。"""
    rf = RcdFile()
    for fn, wt, v in iter_fields(data):
        if fn == 1:
            rf.chunks.append(decode_chunk(v, len(rf.chunks)))
        else:
            rf.tail[fn] = v
    return rf


# ============================================================
# Step 3   类型分发
# ============================================================

# 已知主流类型（样本中占比在前面的两种占了 99.9%）
CTYPE = {
    0x30360: "header",              # 设备/版本头
    0x30001: "初始资料",             # match_info：账号、录像 id、玩家名单
    0x30354: "场景状态",             # entity_snapshot：实体快照
    0x3035F: "帧耗时(忽略)",         # attr_table
    0x3035A: "语音索引",
    0x30006: "玩家资料",
    0x3000B: "发言通知",
    0x3002F: "语音设置",
    0x30357: "阶段切换",
    0x30041: "房间广播",
    0x30022: "玩家表现",
    0x3003C: "局内聊天",
    0x30101: "宠物表现",
    0x307D2: "昵称核对",
    0x3080D: "装备套组",
    0x30806: "动作位置",
}


# ============================================================
# Step 4   头部 0x30360
# ============================================================

def decode_header(payload: bytes) -> Dict[str, Any]:
    fs = iter_fields(payload)
    d = as_dict(fs)
    def s(v): return v.decode("utf-8", "replace") if isinstance(v, bytes) else v
    return {
        "device": s(d.get(1)),
        "version": s(d.get(2)),
        "channel": s(d.get(3)),
        "field4": d.get(4),
        "field8": d.get(8),
        "field18": d.get(18),
    }


# ============================================================
# Step 5   比赛信息 0x30001
# ============================================================

def _extract_name_player_list(field41: bytes) -> List[Dict[str, Any]]:
    """field 41: repeated {1: 座位, 2: {1: {1: uid, 2: name}}}"""
    out = []
    for fn, wt, v in iter_fields(field41):
        if wt != 2 or fn != 1:
            continue
        seat = None
        blob = None
        for a, b, c in iter_fields(v):
            if a == 1 and b == 0:
                seat = c
            elif a == 2 and b == 2:
                blob = c
        if blob:
            for a, b, c in iter_fields(blob):   # blob: field1 -> {1:uid, 2:name}
                if a == 1 and b == 2:
                    uid = name = None
                    for x, y, z in iter_fields(c):
                        if x == 1:
                            uid = z
                        elif x == 2 and isinstance(z, bytes):
                            name = z.decode("utf-8", "replace")
                    out.append({"seat": seat, "uid": uid, "name": name})
                    break
    return out


def decode_match_info(payload: bytes) -> Dict[str, Any]:
    d = as_dict(iter_fields(payload))
    players = _extract_name_player_list(d.get(41, b"")) if d.get(41) else []
    return {
        "account_uid": d.get(2),           # 账号 uid
        "record_id": d.get(14),            # 录像 id（= 文件名）
        "mode": d.get(3),
        "timestamp": d.get(4),             # 开局 unix 时间
        "match_no": d.get(10),
        "players": players,                # [{'seat','uid','name'}]
        "raw_fields": len(d),
    }


# ============================================================
# Step 6 / 7   实体快照 0x30354 + 组件解码
# ============================================================

@dataclass
class Entity:
    eid: int
    etype: int
    comps: Dict[int, Tuple[Optional[int], bytes]] = field(default_factory=dict)
    # comps[组件号] = (f2 缩放因子, data)


def decode_entity(raw: bytes) -> Entity:
    fs = iter_fields(raw)
    eid = 0
    etype = 0
    comps: Dict[int, Tuple[Optional[int], bytes]] = {}
    for fn, wt, v in fs:
        if fn == 1 and wt == 0:
            eid = v
        elif fn == 3 and wt == 0:
            etype = v
        elif fn == 4 and wt == 2:
            sub = iter_fields(v)
            cid = None
            fac = None
            data = b""
            for a, b, c in sub:
                if a == 1:
                    cid = c
                elif a == 2:
                    fac = c
                elif a == 3:
                    data = c
            if cid is not None:
                comps[cid] = (fac, data)
    return Entity(eid=eid, etype=etype, comps=comps)


def decode_snapshot(payload: bytes) -> List[Entity]:
    """实体快照：payload 里 field 6 是 repeated 实体记录。"""
    out = []
    for fn, wt, v in iter_fields(payload):
        if fn == 6 and wt == 2:
            out.append(decode_entity(v))
    return out


# ---- 组件语义（已确认的） ----
COMP_MEANING = {
    1: "transform.position(float3, 因子 1000 → 米)",
    2: "transform.rotation(四元数 float4, 因子 10000)",
    3: "transform.scale(float3, 因子 100)",
    16: "方向向量 ×2（float3×2, 因子 10000；疑似朝向/移动）",
}


def decode_component(cid: int, fac: Optional[int], data: bytes) -> Optional[Dict[str, Any]]:
    """Step 7：按组件号解码。返回 None 表示还没确认语义。"""
    if cid == 1:
        vs = [signed64(x) for x in varints(data)]
        if len(vs) >= 3:
            s = fac or 1000
            return {"kind": "position", "xyz": [v / s for v in vs[:3]]}
    if cid == 2:
        vs = [signed64(x) for x in varints(data)]
        if len(vs) >= 4:
            s = fac or 10000
            return {"kind": "rotation", "quat": [v / s for v in vs[:4]]}
    if cid == 3:
        vs = [signed64(x) for x in varints(data)]
        if len(vs) >= 3:
            s = fac or 100
            return {"kind": "scale", "xyz": [v / s for v in vs[:3]]}
    if cid == 16:
        vs = [signed64(x) for x in varints(data)]
        if len(vs) >= 6:
            s = 10000
            return {"kind": "direction", "dirs": [
                [vs[0] / s, vs[1] / s, vs[2] / s],
                [vs[3] / s, vs[4] / s, vs[5] / s],
            ]}
    return None


# ============================================================
# Step 8   时间线
# ============================================================

class Timeline:
    """把快照按 seq 排序累积成「任意时刻的实体状态」。"""

    def __init__(self):
        self.state: Dict[int, Entity] = {}
        self.snap_points: List[int] = []   # 所有快照的 seq（毫秒）

    def apply(self, seq: int, entities: List[Entity]):
        self.snap_points.append(seq)
        for e in entities:
            cur = self.state.get(e.eid)
            if cur is None:
                self.state[e.eid] = e
            else:
                cur.etype = e.etype or cur.etype
                cur.comps.update(e.comps)

    def at(self, seq: int) -> Dict[int, Entity]:
        """最近的 <= seq 的快照状态（简化版：状态累积即可）。"""
        # 这里只是参照实现：真实查看器应做「快照二分 + 增量重放」
        return self.state


def build_timeline(rf: RcdFile) -> Tuple[Timeline, List[Tuple[int, List[Entity]]]]:
    snaps = []
    for c in rf.chunks:
        if c.ctype == 0x30354:
            snaps.append((c.seq, decode_snapshot(c.payload)))
    snaps.sort(key=lambda x: x[0])
    tl = Timeline()
    for seq, ents in snaps:
        tl.apply(seq, ents)
    return tl, snaps


# ============================================================
# 命令行：跑一遍，打印每步结果
# ============================================================

def main(path: str):
    data = open(path, "rb").read()
    print(f"[文件] {path}  {len(data)} bytes")

    # Step 1
    rf = parse_root(data)
    print(f"[Step 1] 记录块 {len(rf.chunks)} 个, 尾部字段 {sorted(rf.tail)} "
          f"({ {k: len(v) for k, v in rf.tail.items()} })")

    # Step 3
    from collections import Counter
    hist = Counter(c.ctype for c in rf.chunks)
    print("[Step 3] 类型直方图:")
    for t, n in hist.most_common():
        print(f"   {t:#08x} {CTYPE.get(t, '?'):16s} n={n}")

    # Step 4/5
    for c in rf.chunks:
        if c.ctype == 0x30360:
            print("[Step 4] 头部:", decode_header(c.payload)); break
    for c in rf.chunks:
        if c.ctype == 0x30001:
            mi = decode_match_info(c.payload)
            print("[Step 5] 对局信息:", json.dumps(mi, ensure_ascii=False)[:400]); break

    # Step 6/7
    seqs = [c.seq for c in rf.chunks if c.ctype == 0x30354]
    print(f"[Step 6] 快照 {len(seqs)} 条, seq {min(seqs)}..{max(seqs)} "
          f"→ {min(seqs)/1000:.1f}s..{max(seqs)/1000:.1f}s")

    # Step 8
    tl, snaps = build_timeline(rf)
    print(f"[Step 8] 实体总数 {len(tl.state)}")

    # 一个玩家实体示例
    for eid, e in tl.state.items():
        if e.etype == 4:
            print(f"[示例实体] eid={eid} type={e.etype}")
            for cid, (fac, d) in e.comps.items():
                dec = decode_component(cid, fac, d)
                if dec:
                    print(f"   comp#{cid} {COMP_MEANING.get(cid, '')}: {dec}")
                else:
                    print(f"   comp#{cid} data={d.hex(' ')[:60]}")
            break


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "5524527323743.rcd")
