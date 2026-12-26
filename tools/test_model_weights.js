#!/usr/bin/env node
/* model-weights.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-model-weights.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/model-weights.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const W = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
function makeGrid(x0, y0, z0, bones) {
  const a = new Float32Array(13 * 8);
  for (let i = 0; i < 8; i++) {
    a[i * 13] = x0 + (i % 2) * 0.08;
    a[i * 13 + 1] = y0 + ((i >> 1) % 2) * 0.1;
    a[i * 13 + 2] = z0 + (i % 3) * 0.02;
    for (let j = 0; j < 4; j++) { a[i * 13 + 5 + j] = j === 0 ? bones[0] : (bones[1] !== undefined && j === 1 ? bones[1] : 0); a[i * 13 + 9 + j] = j === 0 ? 0.8 : (j === 1 && bones[1] !== undefined ? 0.2 : 0); }
  }
  return a;
}
// 右手腕附近、绑在躯干骨 3 → 改绑 19
let a = makeGrid(0.6, 1.3, 0.0, [3]);
W.fixWristAccessoryWeights(a);
ok("右手腕饰品 → 骨 19", Math.round(a[5]) === 19 && Math.abs(a[9] - 1) < 1e-6 && a[10] === 0);
// 左手腕附近
let b = makeGrid(-0.6, 1.3, 0.0, [3]);
W.fixWristAccessoryWeights(b);
ok("左手腕饰品 → 骨 12", Math.round(b[5]) === 12);
// 位置不像手腕（x=0，躯干）→ 不动
let c = makeGrid(0.0, 1.3, 0.0, [3]);
W.fixWristAccessoryWeights(c);
ok("躯干不改绑", Math.round(c[5]) === 3);
// 已绑定手臂骨（权重 1）→ 不动
let d = makeGrid(0.6, 1.3, 0.0, [19]);
W.fixWristAccessoryWeights(d);
ok("已绑手臂骨保持", Math.round(d[5]) === 19 && Math.abs(d[9] - 0.8) < 1e-6);
ok("空/太短安全", (() => { W.fixWristAccessoryWeights(null); W.fixWristAccessoryWeights(new Float32Array(10)); return true; })());
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
