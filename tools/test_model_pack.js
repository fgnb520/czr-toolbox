#!/usr/bin/env node
/* 模型二进制包校验：index 与 manifest 一致性 + 抽样 3 条从 pack 读回比对原始模型
 * 用法：node tools/test_model_pack.js
 * 注意：只按 offset/len 读抽样记录，不整包读入内存。 */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const MODELS_DIR = path.join(ROOT, "assets/3d/data/models");
const PACK = path.join(ROOT, "assets/3d/data/native/model_pack.bin");
const INDEX = path.join(ROOT, "assets/3d/data/native/model_index.json");
const MANIFEST = path.join(MODELS_DIR, "manifest.json");

let fail = 0;
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? " :: " + extra : "")); };

const b64bytes = (s) => { const n = String(s || "").length; if (!n) return 0; const pad = String(s).endsWith("==") ? 2 : String(s).endsWith("=") ? 1 : 0; return Math.floor(n * 3 / 4) - pad; };
const loadModel = (file) => {
  const src = fs.readFileSync(file, "utf8");
  const box = { REPLAY_MODELS: Object.create(null) };
  new Function("REPLAY_MODELS", src)(box.REPLAY_MODELS);
  return box.REPLAY_MODELS;
};
// 把 pack 记录还原成原始 parts 形态 [[vB64,iB64,groups],...]
const recParts = (rec) => Array.isArray(rec.idxB64)
  ? rec.idxB64.map((idx, i) => [rec.vertsB64[i], idx, rec.groups[i]])
  : [[rec.vertsB64, rec.idxB64, rec.groups]];

if (!fs.existsSync(PACK) || !fs.existsSync(INDEX)) {
  console.log("FAIL pack/index 不存在，请先 node tools/build_model_pack.mjs");
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
const index = JSON.parse(fs.readFileSync(INDEX, "utf8"));
const names = Object.keys(index.models || {});

ok("index version=1, offsetUnit=byte", index.version === 1 && index.offsetUnit === "byte");
ok("index count = manifest count = 665", index.count === 665 && manifest.count === 665 && names.length === 665, `index=${index.count} manifest=${manifest.count} names=${names.length}`);
ok("index 模型名集合与 manifest 一致", names.length === Object.keys(manifest.models).length && names.every((n) => !!manifest.models[n]));

// 元数据逐个核对 + 偏移连续无重叠（覆盖写，不重复追加）
let sumLen = 0, cursor = 0, contiguous = true, metaBad = [];
const byOff = names.map((n) => [index.models[n].off, n]).sort((a, b) => a[0] - b[0]);
for (const [off, n] of byOff) {
  const e = index.models[n], meta = manifest.models[n];
  if (off !== cursor) contiguous = false;
  cursor = off + e.len;
  sumLen += e.len;
  if (e.kind !== meta.kind || e.parts !== meta.parts || e.verts !== meta.verts || e.tris !== meta.tris || e.tex !== meta.images) {
    metaBad.push(n);
  }
}
const packSize = fs.statSync(PACK).size;
ok("index 元数据与 manifest 一致", metaBad.length === 0, metaBad.slice(0, 5).join(","));
ok("pack 偏移连续、覆盖写无追加", contiguous && sumLen === packSize && byOff[0][0] === 0, `sumLen=${sumLen} packSize=${packSize} firstOff=${byOff[0] && byOff[0][0]}`);

// 随机抽 3 个
const pick = [];
while (pick.length < 3) {
  const n = names[Math.floor(Math.random() * names.length)];
  if (!pick.includes(n)) pick.push(n);
}
const fd = fs.openSync(PACK, "r");
const buf = Buffer.alloc(64 * 1024 * 1024);
for (const n of pick) {
  const e = index.models[n], meta = manifest.models[n];
  ok(`[${n}] 偏移/长度在 pack 范围内`, e.off >= 0 && e.len > 0 && e.off + e.len <= packSize);
  if (e.len > buf.length) { ok(`[${n}] len 超出抽样缓冲`, false, String(e.len)); continue; }
  const read = fs.readSync(fd, buf, 0, e.len, e.off);
  ok(`[${n}] 读满 len 字节`, read === e.len, `${read}/${e.len}`);
  let rec = null, parseOk = false;
  try { rec = JSON.parse(buf.toString("utf8", 0, read)); parseOk = true; } catch (err) { parseOk = false; }
  ok(`[${n}] pack 记录可解析为 JSON`, parseOk && rec && typeof rec === "object");
  if (!rec) continue;
  ok(`[${n}] name 一致`, rec.name === n, String(rec.name));
  ok(`[${n}] kind 一致`, (Number(rec.kind) || 0) === meta.kind);
  const orig = loadModel(path.join(MODELS_DIR, meta.file))[n];
  ok(`[${n}] 原始模型存在`, !!orig);
  if (!orig) continue;
  const p1 = recParts(rec), p2 = orig.parts;
  ok(`[${n}] parts 数与原始文件一致`, p1.length === p2.length && p1.length === meta.parts, `${p1.length} vs ${p2.length}`);
  const same = p1.length === p2.length && p1.every((p, i) => p[0] === p2[i][0] && p[1] === p2[i][1] && JSON.stringify(p[2]) === JSON.stringify(p2[i][2]));
  ok(`[${n}] parts（顶点/索引 base64 原样、groups）与原始文件一致`, same);
  ok(`[${n}] texKeys 与原始 images 键一致`, JSON.stringify(rec.texKeys) === JSON.stringify(Object.keys(orig.images || {})));
}
fs.closeSync(fd);
console.log(`抽样模型: ${pick.join(", ")}`);
console.log(fail ? `FAILED ${fail}` : "全部通过");
process.exit(fail ? 1 : 0);
