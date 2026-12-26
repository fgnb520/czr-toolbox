#!/usr/bin/env node
/* tavern-affinity.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-affinity.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-affinity.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const A = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("normAff 负数/NaN/字符串", A.normAff(-5) === 0 && A.normAff("abc") === 0 && A.normAff("12") === 12 && A.normAff(3.9) === 3);
ok("Lv1: 0 → 1", A.affLevel(0) === 1);
ok("Lv1: 9 → 1", A.affLevel(9) === 1);
ok("Lv2: 10 → 2", A.affLevel(10) === 2);
ok("Lv2: 39 → 2", A.affLevel(39) === 2);
ok("Lv3: 40 → 3", A.affLevel(40) === 3);
ok("Lv5: 160 → 5", A.affLevel(160) === 5);
ok("affToNext: 0 → 10", A.affToNext(0) === 10);
ok("affToNext: 10 (Lv2) → 30", A.affToNext(10) === 30);
ok("affToNext: 45 (Lv3) → 45", A.affToNext(45) === 45);
ok("affInfo 返回结构", JSON.stringify(A.affInfo(42)) === JSON.stringify({ value: 42, level: 3, toNext: 48 }));
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
