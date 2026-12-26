#!/usr/bin/env node
/* ============================================================================
 * 模型二进制包构建（Node，无依赖）
 * 用法：node tools/build_model_pack.mjs
 *
 * 输入：
 *   assets/3d/data/models/*.js          REPLAY_MODELS["name"] = { kind, parts: [[vB64,iB64,groups],...], images }
 *   assets/3d/data/models/manifest.json 665 个模型的元数据
 * 输出：
 *   assets/3d/data/native/model_pack.bin    逐模型一条紧凑 JSON 行（UTF-8，\n 结尾），覆盖写
 *   assets/3d/data/native/model_index.json  { version:1, count, offsetUnit:"byte", models:{name:{off,len,kind,parts,verts,tris,tex}} }
 *
 * pack 记录（base64 原样透传，不重编码）：
 *   单 part：{ name, kind, vertsB64, idxB64, groups, texKeys }
 *   多 part：{ name, kind, vertsB64:[...], idxB64:[...], groups:[[...],...], texKeys }
 *   groups 为原 [[起始索引, 数量, 材质ID], ...]；texKeys = Object.keys(images)
 * index 的 off/len 为 pack 中的字节偏移与字节长度（len 含行尾 \n）。
 *
 * 流式：逐文件读取、求值、写 pack、释放，不把一个模型以上的数据留在内存。
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS_DIR = path.join(ROOT, "assets/3d/data/models");
const OUT_DIR = path.join(ROOT, "assets/3d/data/native");
const PACK_PATH = path.join(OUT_DIR, "model_pack.bin");
const INDEX_PATH = path.join(OUT_DIR, "model_index.json");
const MANIFEST_PATH = path.join(MODELS_DIR, "manifest.json");

const b64bytes = (s) => {
  const n = String(s || "").length;
  if (!n) return 0;
  const pad = String(s).endsWith("==") ? 2 : String(s).endsWith("=") ? 1 : 0;
  return Math.floor(n * 3 / 4) - pad;
};

function loadModelFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const sandbox = { REPLAY_MODELS: Object.create(null) };
  new Function("REPLAY_MODELS", src)(sandbox.REPLAY_MODELS);
  return sandbox.REPLAY_MODELS;
}

function statsOf(m) {
  const kind = Number(m.kind) || 0;
  const vl = kind ? 13 : 5;
  const parts = Array.isArray(m.parts) ? m.parts : [];
  let verts = 0, tris = 0;
  for (const p of parts) {
    verts += Math.floor(b64bytes(p && p[0]) / 4 / vl);
    tris += Math.floor(b64bytes(p && p[1]) / 4 / 3);
  }
  return { kind, parts: parts.length, verts, tris, tex: Object.keys(m.images || {}).length };
}

function recordOf(name, m) {
  const parts = Array.isArray(m.parts) ? m.parts : [];
  const texKeys = Object.keys(m.images || {});
  const kind = Number(m.kind) || 0;
  if (parts.length === 1) {
    const p = parts[0];
    return { name, kind, vertsB64: p[0], idxB64: p[1], groups: p[2], texKeys };
  }
  return {
    name, kind,
    vertsB64: parts.map((p) => p[0]),
    idxB64: parts.map((p) => p[1]),
    groups: parts.map((p) => p[2]),
    texKeys,
  };
}

function main() {
  if (!fs.existsSync(MANIFEST_PATH)) throw new Error("找不到 manifest: " + MANIFEST_PATH);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const manifestNames = Object.keys(manifest.models || {});
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 覆盖写：先清空 pack，避免重复构建追加
  const fd = fs.openSync(PACK_PATH, "w");
  let offset = 0;
  let written = 0;
  const models = {};
  const missing = [];
  const mismatched = [];

  try {
    for (const name of manifestNames) {
      const meta = manifest.models[name];
      const file = path.join(MODELS_DIR, meta.file || name + ".js");
      if (!fs.existsSync(file)) { missing.push(name); continue; }
      const loaded = loadModelFile(file);
      const m = loaded[name];
      if (!m) { missing.push(name); continue; }

      const rec = recordOf(name, m);
      const line = JSON.stringify(rec) + "\n";
      const buf = Buffer.from(line, "utf8");
      fs.writeSync(fd, buf, 0, buf.length, offset);
      models[name] = {
        off: offset,
        len: buf.length,
        ...statsOf(m),
      };
      offset += buf.length;
      written++;

      // 与 manifest 元数据核对（不一致只告警，不中断）
      const st = models[name];
      if (st.kind !== meta.kind || st.parts !== meta.parts || st.verts !== meta.verts || st.tris !== meta.tris || st.tex !== meta.images) {
        mismatched.push(`${name}: pack(${st.kind}/${st.parts}/${st.verts}/${st.tris}/${st.tex}) manifest(${meta.kind}/${meta.parts}/${meta.verts}/${meta.tris}/${meta.images})`);
      }
      // 释放本模型引用
      delete loaded[name];
    }
  } finally {
    fs.closeSync(fd);
  }

  const index = { version: 1, count: written, offsetUnit: "byte", models };
  fs.writeFileSync(INDEX_PATH, JSON.stringify(index), "utf8");

  console.log(`pack:  ${PACK_PATH}  ${(offset / 1048576).toFixed(1)} MB (${offset} bytes)`);
  console.log(`index: ${INDEX_PATH}  ${(fs.statSync(INDEX_PATH).size / 1024).toFixed(1)} KB`);
  console.log(`count: ${written} / manifest ${manifest.count ?? manifestNames.length}`);
  if (missing.length) { console.error("缺少模型:", missing.join(", ")); process.exitCode = 1; }
  if (mismatched.length) { console.error("与 manifest 不一致:\n  " + mismatched.join("\n  ")); process.exitCode = 1; }
  if (written !== manifestNames.length) process.exitCode = 1;
}

main();
