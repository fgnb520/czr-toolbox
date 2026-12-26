#!/usr/bin/env node
/* tavern-loot.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-loot.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-loot.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const L = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const R = {
  a: { price: 300, maps: ["遗迹"] },
  b: { price: 100, maps: ["遗迹", "雪山"] },
  c: { price: 200, maps: ["雪山"] },
  d: { price: 50, maps: ["遗迹"] },
};
ok("lootPool 按价格升序", L.lootPool("遗迹", R).join(",") === "d,b,a");
ok("lootPool 其他地图", L.lootPool("雪山", R).join(",") === "b,c");
ok("lootPool 无掉落 → []", L.lootPool("空", R).length === 0);
ok("pickLoot rng=0 → 最低价", L.pickLoot("遗迹", 1, R, () => 0).join(",") === "d");
ok("pickLoot rng≈1 → 最高价", L.pickLoot("遗迹", 1, R, () => 0.999999).join(",") === "a");
ok("pickLoot count=3 长度", L.pickLoot("遗迹", 3, R, () => 0.5).length === 3);
ok("pickLoot 空池 → []", L.pickLoot("空", 3, R).length === 0);
ok("pickLoot count=0 → []", L.pickLoot("遗迹", 0, R).length === 0);
ok("pickLoot 脏数据安全", L.pickLoot("遗迹", 2, null).length === 0 && L.lootPool("遗迹", null).length === 0);
// 幂次偏向低价：r=0.5 → floor(0.5^2.4*3)=floor(0.567)=0 → 'd'
ok("pickLoot 幂次偏向低价 (0.5→第1个)", L.pickLoot("遗迹", 1, R, () => 0.5)[0] === "d");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
