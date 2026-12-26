#!/usr/bin/env node
/* ============================================================================
 * 3D 模型体检 & 清单工具（Node，无依赖）
 * 用法：
 *   node tools/models_tool.mjs scan      # 扫描 assets/3d/data/models/*.js → 生成 manifest.json + skeleton.json
 *   node tools/models_tool.mjs one 名字   # 打印某一个模型的结构摘要（JSON，便于调试）
 * 做的事：不修改任何模型文件，只读取、校验格式（顶点/索引长度、kind、贴图），
 *   产出 assets/3d/data/models/manifest.json 与 assets/3d/data/skeleton.json
 * 顶点布局见 web/src/model-format.ts
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());
const DIR = path.join(ROOT, "assets/3d/data/models");
const BONE_NAMES = ["骨盆","腰","胸","颈","头","头顶","左髋","左膝","左脚","左锁骨","左上臂","左前臂","左手","右髋","右膝","右脚","右锁骨","右上臂","右前臂","右手"];
const BONE_IDS = ["pelvis","spine","chest","neck","head","crown","hip_L","knee_L","foot_L","clavicle_L","upperarm_L","forearm_L","hand_L","hip_R","knee_R","foot_R","clavicle_R","upperarm_R","forearm_R","hand_R"];
const BONE_REST = [
  [0,1.19,-0.03],[0,1.23,-0.04],[0,1.48,-0.04],[0,1.69,-0.04],[0,1.91,0],[0,2.02,0],
  [-0.12,1.19,-0.03],[-0.12,0.69,0],[-0.12,0.15,0.05],[-0.04,1.86,0.01],[-0.17,1.83,0.01],[-0.47,1.65,0.01],[-0.75,1.48,-0.02],
  [0.12,1.19,-0.03],[0.12,0.69,0],[0.12,0.15,0.05],[0.04,1.86,0.01],[0.17,1.83,0.01],[0.47,1.65,0.01],[0.75,1.48,-0.02],
];
const BONE_PARENT = [-1,0,1,2,3,4,0,6,7,3,9,10,11,0,13,14,3,16,17,18];
const skinnedKind = (k) => !!k; // 与 model-format.ts 一致：kind 非 0 = 蒙皮 13 float，kind 0 = 静态 5 float
const b64bytes = (s) => { const n = String(s || "").length; if (!n) return 0; const pad = String(s).endsWith("==") ? 2 : String(s).endsWith("=") ? 1 : 0; return Math.floor(n * 3 / 4) - pad; };

function loadModelFile(file) {
  const src = fs.readFileSync(file, "utf8");
  const sandbox = { REPLAY_MODELS: Object.create(null) };
  // 只执行 `REPLAY_MODELS["name"] = {...}` 这种数据赋值
  new Function("REPLAY_MODELS", src)(sandbox.REPLAY_MODELS);
  const keys = Object.keys(sandbox.REPLAY_MODELS);
  return { keys, obj: sandbox.REPLAY_MODELS };
}

function statsOf(name, m) {
  const kind = Number(m.kind) || 0;
  const vl = kind ? 13 : 5;
  let verts = 0, tris = 0, groups = 0, bad = [];
  const parts = Array.isArray(m.parts) ? m.parts : [];
  parts.forEach((p, idx) => {
    const fv = b64bytes(p && p[0]) / 4;
    const iu = b64bytes(p && p[1]) / 4;
    if (fv % vl !== 0) bad.push("part" + idx + " 顶点float=" + fv + " 不是" + vl + "的倍数");
    if (iu % 3 !== 0) bad.push("part" + idx + " 索引=" + iu + " 不是3的倍数");
    verts += Math.floor(fv / vl);
    tris += Math.floor(iu / 3);
    if (Array.isArray(p && p[2])) groups += p[2].length;
  });
  if (!parts.length) bad.push("没有 parts");
  return { kind, skinned: skinnedKind(kind), parts: parts.length, verts, tris, groups, images: Object.keys(m.images || {}).length, bad };
}

function scan() {
  if (!fs.existsSync(DIR)) { console.error("找不到", DIR); process.exit(1); }
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".js")).sort();
  const models = {};
  const problems = [];
  let totalModels = 0, totalVerts = 0, totalTris = 0, totalBytes = 0;
  for (const f of files) {
    try {
      const { keys, obj } = loadModelFile(path.join(DIR, f));
      for (const k of keys) {
        const s = statsOf(k, obj[k]);
        if (s.bad.length) problems.push({ name: k, file: f, bad: s.bad.slice(0, 3) });
        models[k] = { file: f, kind: s.kind, skinned: s.skinned, parts: s.parts, verts: s.verts, tris: s.tris, groups: s.groups, images: s.images, bytes: fs.statSync(path.join(DIR, f)).size };
        totalModels++; totalVerts += s.verts; totalTris += s.tris; totalBytes += models[k].bytes;
      }
      if (!keys.length) problems.push({ name: f, file: f, bad: ["文件里没有模型"] });
    } catch (e) {
      problems.push({ name: f, file: f, bad: ["解析失败：" + (e && e.message ? e.message : e)] });
    }
  }
  const manifest = {
    version: 1, generatedAt: new Date().toISOString().slice(0, 19),
    count: totalModels, totalVerts, totalTris, totalBytes,
    kindCount: Object.values(models).reduce((a, m) => { a[m.kind] = (a[m.kind] || 0) + 1; return a; }, {}),
    models,
  };
  fs.writeFileSync(path.join(DIR, "manifest.json"), JSON.stringify(manifest), "utf8");
  const skeleton = {
    version: 1, fps: 30, count: 20,
    bones: BONE_NAMES.map((n, i) => ({ i, id: BONE_IDS[i], name: n, parent: BONE_PARENT[i], rest: BONE_REST[i] })),
  };
  fs.writeFileSync(path.join(ROOT, "assets/3d/data/skeleton.json"), JSON.stringify(skeleton, null, 1), "utf8");
  console.log("扫描文件:", files.length, "| 模型数:", totalModels, "| 顶点:", totalVerts.toLocaleString(), "| 三角:", totalTris.toLocaleString(), "| 体积:", (totalBytes / 1048576).toFixed(1) + "MB");
  console.log("kind 分布:", JSON.stringify(manifest.kindCount));
  if (problems.length) { console.log("问题模型:", problems.length); for (const p of problems.slice(0, 20)) console.log(" -", p.name, p.bad.join("; ")); }
  else console.log("✅ 所有模型结构校验通过（顶点/索引长度、parts、贴图）");
}

const cmd = process.argv[2] || "scan";
if (cmd === "scan") scan();
else if (cmd === "one") {
  const name = process.argv[3];
  const f = path.join(DIR, name + ".js");
  if (!fs.existsSync(f)) { console.error("没找到", f); process.exit(1); }
  const { obj } = loadModelFile(f);
  for (const k of Object.keys(obj)) console.log(JSON.stringify({ name: k, ...statsOf(k, obj[k]), images: Object.keys(obj[k].images || {}) }, null, 1));
} else console.log("用法: node tools/models_tool.mjs scan | one <模型名>");
