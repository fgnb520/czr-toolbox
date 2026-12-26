#!/usr/bin/env node
/* tavern-shop.ts 单测：商城映射 / 平安果过滤 / 合成 / 规范化 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-shop.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-shop.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const S = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const worldShop = [
  { n: "手电", no: "01", q: 1, type: "探索", buy: 2000, sell: 1000, use: "用于照明", i: "s1.png" },
  { n: "桃木剑", no: "05", q: 1, type: "进攻", buy: 15000, sell: 7500, desc: "对鬼怪伤害高", i: "s2.png" },
  { n: "平安果", no: "50", q: 3, type: "其他", buy: 0, sell: 0 },
  { n: "金色平安果", no: "52", q: 4, type: "其他", buy: 0, sell: 0 },
  { n: "无回收价", buy: 8000 },
];
const list = S.mapShop(worldShop);
ok("映射条数（过滤平安果）", list.length === 3);
ok("字段价格/图标/说明", list[0].id === "手电" && list[0].price === 2000 && list[0].sell === 1000 && list[0].icon === "s1.png" && list[0].desc === "用于照明");
ok("desc 回退 desc 字段", list[1].desc === "对鬼怪伤害高");
ok("缺省回收价 = 半价", list[2].sell === 4000 && list[2].type === "" && list[2].q === 1);
ok("非数组安全", S.mapShop(null).length === 0 && S.mapShop(undefined).length === 0);
const a = { n: 7, s: 2, g: 0 };
ok("合成 n→s 成功", S.mergeApples(a, "n", "s") === true && a.n === 4 && a.s === 3);
ok("合成 n→s 成功2 (凑够3)", S.mergeApples(a, "n", "s") === true && a.n === 1 && a.s === 4);
ok("不够 3 个失败", S.mergeApples(a, "n", "s") === false && a.n === 1);
ok("合成 s→g 成功", S.mergeApples(a, "s", "g") === true && a.s === 1 && a.g === 1);
ok("normalizeApples 缺省 0", JSON.stringify(S.normalizeApples({ n: "5", x: 9 })) === JSON.stringify({ n: 5, s: 0, g: 0 }));
ok("normalizeApples 非对象", JSON.stringify(S.normalizeApples(null)) === JSON.stringify({ n: 0, s: 0, g: 0 }));
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
