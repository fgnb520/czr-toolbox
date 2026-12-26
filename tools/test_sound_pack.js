#!/usr/bin/env node
/* 音效包校验（M3 原生音频层）：sounds_pack.bin + sounds_pack_index.json
   用法：node tools/test_sound_pack.js
   检查：
     1) index 结构 / key 数与 sound_map.keys 完全匹配 / clip 数与 sounds.js 一致
     2) bytes == bin 文件大小 == 各 clip len 之和；偏移从 0 连续、无重叠、不越界
     3) 每段 clip 是 WAV（RIFF/WAVE 头、data chunk 合法、单段 ≤ 1MB）
     4) 随机抽 1 条：从原始 sounds.js 取 base64 解码，与 bin 切片逐字节比对（证明原样透传）
   注意：sounds.js 属于本地大素材（.gitignore），缺失时先提示。 */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "assets/3d/data");
const NATIVE = path.join(DATA_DIR, "native");
const PACK = path.join(NATIVE, "sounds_pack.bin");
const INDEX = path.join(NATIVE, "sounds_pack_index.json");
const SOUND_MAP = path.join(NATIVE, "sound_map.json");
const SOUNDS_JS = path.join(DATA_DIR, "sounds.js");

let fail = 0, total = 0;
const ok = (name, cond, extra) => {
  total++;
  if (!cond) fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? " :: " + extra : ""));
};

if (!fs.existsSync(PACK) || !fs.existsSync(INDEX)) {
  console.log("FAIL pack/index 不存在，请先 node tools/build_sound_pack.mjs");
  process.exit(1);
}
if (!fs.existsSync(SOUNDS_JS) || !fs.existsSync(SOUND_MAP)) {
  console.log("FAIL 缺少 sounds.js 或 sound_map.json（本地素材不完整）");
  process.exit(1);
}

const index = JSON.parse(fs.readFileSync(INDEX, "utf8"));
const soundMap = JSON.parse(fs.readFileSync(SOUND_MAP, "utf8"));
const box = { CZR_SOUNDS: null };
{ const w = {}; new Function("window", fs.readFileSync(SOUNDS_JS, "utf8"))(w); box.CZR_SOUNDS = w.CZR_SOUNDS || {}; }
const sounds = box.CZR_SOUNDS;
const binSize = fs.statSync(PACK).size;
const idxKeys = Object.keys(index.keys || {});
const mapKeys = Array.isArray(soundMap.keys) ? soundMap.keys : [];
const soundKeys = Object.keys(sounds);

// ---- 1) 结构 + key 数匹配 ----
ok("index version=1, offsetUnit=byte", index.version === 1 && index.offsetUnit === "byte");
ok("index.bin 指向 sounds_pack.bin", index.bin === "sounds_pack.bin", String(index.bin));
ok("keys 数 = sound_map.keys 数（22）", idxKeys.length === mapKeys.length && idxKeys.length === 22, `index=${idxKeys.length} map=${mapKeys.length}`);
ok("key 集合与 sound_map.keys 完全一致",
  idxKeys.length === mapKeys.length && mapKeys.every((k) => Object.prototype.hasOwnProperty.call(index.keys, k)),
  mapKeys.filter((k) => !(k in (index.keys || {}))).join(","));
ok("key 集合与 sounds.js 完全一致", idxKeys.length === soundKeys.length && soundKeys.every((k) => k in index.keys));
const mapUsed = new Set(Object.values(soundMap.events || {}).filter(Boolean).map((e) => e.key));
ok("sound_map.events 引用的 key 全在 pack 里", [...mapUsed].every((k) => k in index.keys),
  [...mapUsed].filter((k) => !(k in index.keys)).join(","));

// ---- 2) 大小 / 偏移 ----
let sumLen = 0, clipCount = 0, cursor = 0, contiguous = true, oob = [], badLen = [];
const allSpans = [];
for (const k of idxKeys) {
  const spans = index.keys[k];
  if (!Array.isArray(spans) || !spans.length) { badLen.push(k); continue; }
  if (spans.length !== (Array.isArray(sounds[k]) ? sounds[k].length : 1)) badLen.push(k + ":clipCount");
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    if (!s || !Number.isInteger(s.off) || !Number.isInteger(s.len) || s.len <= 0) { badLen.push(`${k}[${i}]`); continue; }
    if (s.off !== cursor) contiguous = false;
    if (s.off < 0 || s.off + s.len > binSize) oob.push(`${k}[${i}]`);
    cursor = s.off + s.len;
    sumLen += s.len;
    clipCount++;
    allSpans.push([k, i, s.off, s.len]);
  }
}
ok("clip 元数据合法", badLen.length === 0, badLen.slice(0, 5).join(","));
ok("count = 30（22 key / 30 clip）", index.count === 30 && index.keysCount === 22 && clipCount === 30 && clipCount === index.count,
  `count=${index.count} clipCount=${clipCount} keysCount=${index.keysCount}`);
ok("bytes == bin 文件大小 == sum(len)", index.bytes === binSize && sumLen === binSize, `bytes=${index.bytes} bin=${binSize} sum=${sumLen}`);
ok("偏移从 0 开始、连续无重叠、不越界", contiguous && allSpans.length > 0 && allSpans[0][2] === 0 && oob.length === 0,
  `first=${allSpans[0] && allSpans[0][2]} oob=${oob.join(",")}`);

// ---- 3) WAV 头 + 单段大小 ----
const bin = fs.readFileSync(PACK);
const wavBad = [];
let maxLen = 0;
for (const [k, i, off, len] of allSpans) {
  if (len > maxLen) maxLen = len;
  if (len > 1024 * 1024) wavBad.push(`${k}[${i}]:len>1MB`);
  if (bin.toString("latin1", off, off + 4) !== "RIFF" || bin.toString("latin1", off + 8, off + 12) !== "WAVE") {
    wavBad.push(`${k}[${i}]:noRIFF`); continue;
  }
  // 找 data chunk（跳过 fmt / LIST 等），确认 PCM 数据长度不超 clip 范围
  let p = off + 12, dataLen = -1;
  while (p + 8 <= off + len) {
    const id = bin.toString("latin1", p, p + 4);
    const sz = bin.readUInt32LE(p + 4);
    if (id === "data") { dataLen = sz; break; }
    p += 8 + sz + (sz & 1);
  }
  if (dataLen < 0 || p + 8 + dataLen > off + len) wavBad.push(`${k}[${i}]:badData`);
}
ok("30 段全部是合法 WAV（RIFF/WAVE + data chunk 在范围内）", wavBad.length === 0, wavBad.slice(0, 5).join(","));
ok("单段 ≤ 1MB（SoundPool 安全线）", maxLen <= 1024 * 1024, `maxLen=${maxLen}`);

// ---- 4) 随机抽 1 条：原始 base64 → 解码 → 与 bin 切片逐字节比对 ----
const pick = allSpans[Math.floor(Math.random() * allSpans.length)];
const [pk, pi, poff, plen] = pick;
const rawClip = (Array.isArray(sounds[pk]) ? sounds[pk] : [sounds[pk]])[pi];
const b64 = String(rawClip).slice(String(rawClip).indexOf(",") + 1);
const decoded = Buffer.from(b64, "base64");
ok(`随机抽样 [${pk}#${pi}] base64 可解码且非空`, decoded.length > 0 && decoded.length % 2 === 0, `${decoded.length} bytes`);
ok(`随机抽样 [${pk}#${pi}] 换回 WAV 头正确`, decoded.toString("latin1", 0, 4) === "RIFF" && decoded.toString("latin1", 8, 12) === "WAVE");
ok(`随机抽样 [${pk}#${pi}] 长度与 index 一致`, decoded.length === plen, `${decoded.length} vs ${plen}`);
ok(`随机抽样 [${pk}#${pi}] 与 pack 切片逐字节一致（原样透传）`,
  decoded.length === plen && decoded.equals(bin.subarray(poff, poff + plen)));
ok(`随机抽样 [${pk}#${pi}] off/len 在 bin 范围内`, poff >= 0 && poff + plen <= binSize);

console.log(`抽样: ${pk}#${pi} off=${poff} len=${plen}`);
console.log(`汇总：keys=${idxKeys.length} clips=${clipCount} bytes=${binSize} (${(binSize / 1048576).toFixed(2)} MB)`);
console.log(fail ? `FAILED ${fail}/${total}` : `全部通过（${total} 项）`);
process.exit(fail ? 1 : 0);
