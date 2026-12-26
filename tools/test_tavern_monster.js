#!/usr/bin/env node
/* tavern-monster.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-monster.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-monster.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const M = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const w = {
  mapsDetail: { "遗迹": { monsters: ["石像鬼", "无死因怪"] }, "空图": {} },
  monstersDetail: {
    "石像鬼": { death: "被石像鬼砸扁", intro: "会飞", type: "精英" },
    "无死因怪": { intro: "没有 death 字段" },
    "雪山怪": { death: "雪崩埋了", maps: ["雪山(多队)"] },
    "废怪": { death: "x", maps: ["别的图"] },
  },
};
ok("优先 mapsDetail.monsters", M.pickMonsterFor("遗迹", w, () => 0).n === "石像鬼");
ok("返回结构完整", JSON.stringify(M.pickMonsterFor("遗迹", w, () => 0)) === JSON.stringify({ n: "石像鬼", death: "被石像鬼砸扁", intro: "会飞", type: "精英" }));
ok("无 mapsDetail 怪物 → 回退 monstersDetail（忽略 (多队)）", M.pickMonsterFor("雪山", w, () => 0).n === "雪山怪");
ok("无候选 → null", M.pickMonsterFor("空图", w, () => 0) === null);
ok("world 为空 → null", M.pickMonsterFor("遗迹", null) === null);
ok("rng 取边界不越界", M.pickMonsterFor("遗迹", w, () => 0.9999).n === "石像鬼");
const w2 = { mapsDetail: { X: { monsters: ["A", "B", "C"] } }, monstersDetail: { A: { death: "1" }, B: { death: "2" }, C: { death: "3" } } };
ok("rng=0.5 选中位", M.pickMonsterFor("X", w2, () => 0.5).n === "B");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
