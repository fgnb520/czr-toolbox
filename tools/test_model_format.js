#!/usr/bin/env node
/* model-format.ts 单元测试（esbuild 编译 → require） */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-model-format.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/model-format.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const M = require(out);
let fail = 0;
const ok = (name, cond) => { if (!cond) fail++; console.log((cond ? "PASS " : "FAIL ") + name); };
ok("骨骼数 20", M.BONE_COUNT === 20 && M.BONE_REST.length === 20 && M.BONE_PARENT.length === 20);
ok("骨骼名/ID 对齐", M.BONE_NAMES.length === 20 && M.BONE_IDS.length === 20 && M.BONE_NAMES.every((n) => typeof n === "string" && n));
ok("根骨唯一且 parent=-1", M.BONE_PARENT.filter((p) => p === -1).length === 1);
ok("parent 合法（< 自己 且 >= -1）", M.BONE_PARENT.every((p, i) => p < i));
ok("左右手骨索引（左12 右19）", M.BONE_IDS[12] === "hand_L" && M.BONE_IDS[19] === "hand_R");
ok("vertexFloats: 静态 5 / 蒙皮 13", M.vertexFloats(0) === 5 && M.vertexFloats(2) === 13 && M.vertexFloats(12) === 13);
ok("isSkinnedKind: 0 假 其余真", M.isSkinnedKind(0) === false && M.isSkinnedKind(2) === true && M.isSkinnedKind(12) === true);
const b64 = (arr, Ctor) => Buffer.from(new Ctor(arr).buffer).toString("base64");
// 假模型：1 个顶点（13 float），6 个索引（1 个三角）
const fake = { kind: 2, parts: [[b64(new Float32Array(13), Float32Array), b64([0, 0, 0], Uint32Array), [[0, 3, 1]]]], images: { 1: "data:image/png;base64,xx" } };
const st = M.modelStats("fake", fake);
ok("modelStats 蒙皮模型", st.verts === 1 && st.tris === 1 && st.groups === 1 && st.images === 1 && st.skinned === true);
const fake0 = { kind: 0, parts: [[b64(new Float32Array(10), Float32Array), b64([0, 0, 0, 1, 2, 3], Uint32Array), [[0, 3, 0]]]], images: {} };
const st0 = M.modelStats("fake0", fake0);
ok("modelStats 静态模型（5 float/顶点）", st0.verts === 2 && st0.tris === 2 && st0.skinned === false);
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
