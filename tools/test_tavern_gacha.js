#!/usr/bin/env node
/* tavern-gacha.ts 单测：概率表总和 / 品质边界 / 分布 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-gacha.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-gacha.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const G = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
for (const k of ["n", "s", "g"]) {
  const sum = G.APPLE_RATES[k].reduce((a, b) => a + b, 0);
  ok(k + " 档概率合计≈1 (" + sum.toFixed(4) + ")", Math.abs(sum - 1) < 1e-9);
}
ok("n: r=0 → 1", G.rollQuality("n", 0) === 1);
ok("n: r=0.599 → 1", G.rollQuality("n", 0.599) === 1);
ok("n: r=0.60 → 2", G.rollQuality("n", 0.60) === 2);
ok("n: r=0.899 → 2", G.rollQuality("n", 0.899) === 2);
ok("n: r=0.90 → 3", G.rollQuality("n", 0.90) === 3);
ok("n: r=0.995 → 4", G.rollQuality("n", 0.995) === 4);
ok("g: r=0 → 1", G.rollQuality("g", 0) === 1);
ok("g: r=0.05 → 2", G.rollQuality("g", 0.05) === 2);
ok("g: r=0.30 → 3", G.rollQuality("g", 0.30) === 3);
ok("g: r=0.80 → 4", G.rollQuality("g", 0.80) === 4);
ok("g: r=0.999 → 4", G.rollQuality("g", 0.999) === 4);
// 分布粗检：金苹果 20000 次，红品质应落在 15%~25%
let red = 0; for (let i = 0; i < 20000; i++) if (G.rollQuality("g", Math.random()) === 4) red++;
ok("g 红品质分布合理 (" + (red / 200).toFixed(1) + "%)", red / 200 > 15 && red / 200 < 25);
ok("rateSummary 文案", G.rateSummary("n").indexOf("白60%") === 0 && G.rateSummary("n").indexOf("红0.5%") > 0);
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
