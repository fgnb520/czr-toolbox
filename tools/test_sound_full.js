#!/usr/bin/env node
/* 全量音频精选 OGG 包校验：sounds_full_index.json + sound_map_full.json + sounds_full/*.ogg
   用法：node tools/test_sound_full.js
   检查：
     1) index / sound_map_full 结构、版本、事件与 key 规则一致
     2) sound_map_full 覆盖 tools/sound_map.json 全部事件（1541），sourceIds 不丢
     3) index.events 与 sound_map_full 中 decoded=true 的事件一一对应，file/files 全在 keys 里
     4) 文件存在、len == 磁盘大小、count/bytes 汇总一致；总大小 ≤ 60MB、单文件 ≤ 3MB
     5) 抽样 2 个 ogg 头为 OggS；未解码事件 file=null
*/
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const NATIVE = path.join(ROOT, "assets/3d/data/native");
const PACK_DIR = path.join(NATIVE, "sounds_full");
const INDEX = path.join(NATIVE, "sounds_full_index.json");
const FULL_MAP = path.join(NATIVE, "sound_map_full.json");
const SOUND_MAP = path.join(ROOT, "tools/sound_map.json");
const WEM_DIR = path.join(ROOT, "tools/wem_media");

const MAX_FILE = 3_000_000;
const MAX_TOTAL = 60_000_000;
const SELECTED = ["bgm", "monster", "amb", "step", "ui", "item"];

let fail = 0, total = 0;
const ok = (name, cond, extra) => {
  total++;
  if (!cond) fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? " :: " + extra : ""));
};
const fmt = (n) => (n / 1e6).toFixed(2) + "MB";

for (const [p, label] of [[INDEX, "sounds_full_index.json"], [FULL_MAP, "sound_map_full.json"], [SOUND_MAP, "tools/sound_map.json"]]) {
  if (!fs.existsSync(p)) { console.log(`FAIL 缺少 ${label}，请先 python3 tools/build_sound_full.py`); process.exit(1); }
}
if (!fs.existsSync(PACK_DIR)) { console.log("FAIL 缺少 sounds_full/ 目录，请先 python3 tools/build_sound_full.py"); process.exit(1); }

const index = JSON.parse(fs.readFileSync(INDEX, "utf8"));
const full = JSON.parse(fs.readFileSync(FULL_MAP, "utf8"));
const srcMap = JSON.parse(fs.readFileSync(SOUND_MAP, "utf8"));
const idxEvents = index.events || {};
const idxKeys = index.keys || {};
const fullEvents = full.events || {};
const idxEventNames = Object.keys(idxEvents);
const fullEventNames = Object.keys(fullEvents);
const keyFiles = Object.keys(idxKeys);
const diskFiles = fs.readdirSync(PACK_DIR).filter((f) => f.endsWith(".ogg")).sort();

// ---- 1) 结构 ----
ok("index.version = 1", index.version === 1);
ok("sound_map_full.version = 1", full.version === 1);
ok("index.root = sounds_full", index.root === "sounds_full", String(index.root));
ok("精选类别 = bgm/monster/amb/step/ui/item",
  Array.isArray(full.selectedCategories) && full.selectedCategories.length === SELECTED.length && SELECTED.every((c) => full.selectedCategories.includes(c)),
  JSON.stringify(full.selectedCategories));

// ---- 2) 全量事件表覆盖 tools/sound_map.json ----
const srcNames = Object.keys(srcMap);
ok("sound_map_full.totalEvents = 源事件数", full.totalEvents === srcNames.length && fullEventNames.length === srcNames.length,
  `full=${fullEventNames.length} src=${srcNames.length}`);
ok("sound_map_full 事件集合与源完全一致",
  srcNames.length === fullEventNames.length && srcNames.every((e) => Object.prototype.hasOwnProperty.call(fullEvents, e)),
  srcNames.filter((e) => !(e in fullEvents)).slice(0, 5).join(","));
let keyRuleBad = [], srcIdsBad = [], keyDup = [];
const seenKey = new Map();
for (const e of srcNames) {
  const fe = fullEvents[e];
  if (!fe) continue;
  const expectKey = e.replace(/^Play_/, "").toLowerCase();
  if (fe.key !== expectKey) keyRuleBad.push(e);
  if (seenKey.has(fe.key)) keyDup.push(fe.key); else seenKey.set(fe.key, e);
  if (JSON.stringify(fe.sourceIds) !== JSON.stringify(srcMap[e])) srcIdsBad.push(e);
}
ok("事件 key 规则 = replace(/^Play_/,'').toLowerCase()", keyRuleBad.length === 0, keyRuleBad.slice(0, 5).join(","));
ok("事件 key 零冲突", keyDup.length === 0, keyDup.slice(0, 5).join(","));
ok("events[].sourceIds 与源 sound_map.json 一致", srcIdsBad.length === 0, srcIdsBad.slice(0, 5).join(","));

// ---- 3) 事件 ↔ index 一致 ----
const decodedInFull = fullEventNames.filter((e) => fullEvents[e].file !== null);
ok("index.events 与 sound_map_full 已解码事件一一对应",
  decodedInFull.length === idxEventNames.length && idxEventNames.every((e) => e in fullEvents && fullEvents[e].file !== null),
  `full=${decodedInFull.length} index=${idxEventNames.length}`);
ok("sound_map_full.decodedEvents = index.events 数", full.decodedEvents === idxEventNames.length, `full=${full.decodedEvents} index=${idxEventNames.length}`);
ok("index.events 只包含精选类别",
  idxEventNames.every((e) => SELECTED.includes(idxEvents[e].category)), idxEventNames.filter((e) => !SELECTED.includes(idxEvents[e].category)).slice(0, 3).join(","));

let evMismatch = [], badFiles = [], nullBad = [];
for (const e of fullEventNames) {
  const fe = fullEvents[e];
  if (!fe.decoded || fe.file === null) {
    if (fe.file !== null || (fe.files && fe.files.length)) nullBad.push(e);
    if (fe.decoded) nullBad.push(e + ":decoded");
    continue;
  }
  const ie = idxEvents[e];
  if (!ie) { evMismatch.push(e); continue; }
  for (const f of ["key", "category", "file", "volume", "loop", "spatial"]) {
    if (JSON.stringify(ie[f]) !== JSON.stringify(fe[f])) evMismatch.push(`${e}:${f}`);
  }
  if (JSON.stringify(ie.files) !== JSON.stringify(fe.files)) evMismatch.push(`${e}:files`);
  if (!Array.isArray(fe.files) || !fe.files.length || fe.files[0] !== fe.file) badFiles.push(e);
  for (const f of fe.files || []) if (!(f in idxKeys)) badFiles.push(`${e}->${f}`);
}
ok("index.events 字段与 sound_map_full 一致", evMismatch.length === 0, evMismatch.slice(0, 5).join(","));
ok("已解码事件的 file/files 全部在 index.keys 中且 file=files[0]", badFiles.length === 0, badFiles.slice(0, 5).join(","));
ok("未解码事件 file=null 且无 files", nullBad.length === 0, nullBad.slice(0, 5).join(","));
ok("非精选类别事件全部未解码",
  fullEventNames.every((e) => SELECTED.includes(fullEvents[e].category) || fullEvents[e].file === null),
  fullEventNames.filter((e) => !SELECTED.includes(fullEvents[e].category) && fullEvents[e].file !== null).slice(0, 3).join(","));

// ---- 4) 文件、大小、上限 ----
ok("index.count = keys 数 = 磁盘 ogg 数", index.count === keyFiles.length && keyFiles.length === diskFiles.length,
  `count=${index.count} keys=${keyFiles.length} disk=${diskFiles.length}`);
ok("磁盘 ogg 与 index.keys 集合一致",
  diskFiles.length === keyFiles.length && diskFiles.every((f) => f in idxKeys),
  diskFiles.filter((f) => !(f in idxKeys)).slice(0, 5).join(","));

let sumLen = 0, missing = [], sizeBad = [], overFile = [], metaBad = [];
for (const f of keyFiles) {
  const k = idxKeys[f];
  const p = path.join(PACK_DIR, f);
  if (!Number.isInteger(k.len) || k.len <= 0 || !f.endsWith(".ogg")) { metaBad.push(f); continue; }
  if (!Number.isInteger(k.ms) || k.ms <= 0 || !Number.isInteger(k.rate) || !Number.isInteger(k.channels)) metaBad.push(f);
  if (!fs.existsSync(p)) { missing.push(f); continue; }
  const st = fs.statSync(p);
  if (st.size !== k.len) sizeBad.push(f);
  if (st.size > MAX_FILE) overFile.push(`${f}(${st.size})`);
  sumLen += st.size;
}
ok("keys 元数据合法（len/ms/rate/channels）", metaBad.length === 0, metaBad.slice(0, 5).join(","));
ok("全部 ogg 文件存在", missing.length === 0, missing.slice(0, 5).join(","));
ok("keys[file].len = 磁盘大小", sizeBad.length === 0, sizeBad.slice(0, 5).join(","));
ok("index.bytes = 磁盘总大小 = full.bytes = sum(len)",
  sumLen === index.bytes && index.bytes === full.bytes && sumLen > 0,
  `sum=${sumLen} index=${index.bytes} full=${full.bytes}`);
ok("单文件 ≤ 3MB", overFile.length === 0, overFile.slice(0, 5).join(","));
ok("总大小 ≤ 60MB", sumLen <= MAX_TOTAL, fmt(sumLen));
ok("full.count = index.count", full.count === index.count, `full=${full.count} index=${index.count}`);

// ---- 5) 分类统计与 events 实际一致 ----
let statBad = [];
for (const [cat, st] of Object.entries(full.categories || {})) {
  const evs = fullEventNames.filter((e) => fullEvents[e].category === cat);
  const dec = evs.filter((e) => fullEvents[e].file !== null);
  const files = new Set(evs.flatMap((e) => fullEvents[e].files || []));
  const bytes = [...files].reduce((s, f) => s + (idxKeys[f] ? idxKeys[f].len : 0), 0);
  if (st.events !== evs.length || st.decodedEvents !== dec.length || st.files !== files.size || st.bytes !== bytes) statBad.push(cat);
  if (st.selected !== SELECTED.includes(cat)) statBad.push(cat + ":selected");
}
ok("categories 统计与实际一致", statBad.length === 0 && Object.keys(full.categories || {}).length > 0, statBad.join(","));
ok("精选 6 类均有解码结果", SELECTED.every((c) => (full.categories || {})[c] && (full.categories[c].decodedEvents > 0)));

// ---- 6) 抽样 2 个 ogg 头 OggS ----
const sample = [diskFiles[0], diskFiles[Math.floor(diskFiles.length / 2)]].filter(Boolean);
ok("抽样 2 个 ogg 文件", sample.length === 2, String(diskFiles.length));
for (const f of sample) {
  const fd = fs.openSync(path.join(PACK_DIR, f), "r");
  const head = Buffer.alloc(4);
  fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  ok(`ogg 头 OggS: ${f}`, head.toString("latin1") === "OggS", head.toString("hex"));
}

// ---- 7) 可选：有 wem 时核对解码覆盖 ----
if (fs.existsSync(WEM_DIR)) {
  const wem = new Set(fs.readdirSync(WEM_DIR).filter((f) => f.endsWith(".wem")).map((f) => f.slice(0, -4)));
  const shouldDecode = [], falselyDecoded = [];
  for (const e of srcNames) {
    const hasWem = srcMap[e].some((sid) => wem.has(`s_${sid}`) || wem.has(String(sid)));
    if (fullEvents[e] && SELECTED.includes(fullEvents[e].category)) {
      if (hasWem && fullEvents[e].file === null) shouldDecode.push(e);
      if (!hasWem && fullEvents[e].file !== null) falselyDecoded.push(e);
    }
  }
  ok("精选类别中有 wem 的事件全部解码", shouldDecode.length === 0, shouldDecode.slice(0, 5).join(","));
  ok("无 wem 的精选事件未标已解码", falselyDecoded.length === 0, falselyDecoded.slice(0, 5).join(","));
}

console.log(`\n${fail ? "FAIL" : "PASS"} ${total - fail}/${total} checks | files=${keyFiles.length} bytes=${fmt(sumLen)} events=${idxEventNames.length}/${fullEventNames.length}`);
process.exit(fail ? 1 : 0);
