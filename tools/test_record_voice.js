#!/usr/bin/env node
/* record-voice.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-record-voice.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/record-voice.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const V = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const g = { voices: [{ t: 300, link: "c" }, { t: 100, link: "a" }, { t: 200, link: "b" }] };
const s = V.sortedVoices(g);
ok("sortedVoices 排序", s.map((v) => v.t).join(",") === "100,200,300");
const cache = { for: null, list: null };
const s1 = V.sortedVoices(g, cache); const s2 = V.sortedVoices(g, cache);
ok("sortedVoices 缓存命中（同一数组引用）", s1 === s2);
ok("voicesInWindow [t-500,t+120]", V.voicesInWindow(s, 400).map((v) => v.t).join(",") === "100,200,300");
ok("voicesInWindow 只取窗口", V.voicesInWindow(s, 1000).length === 0);
ok("voicesInWindow 边界 t+120 含", V.voicesInWindow(s, 180).map((v) => v.t).join(",") === "100,200,300");
const p = new Set(s);
V.prunePlayed(p, -600); // -600 < 300-800=-500 → 只清掉 t=300 那条
ok("prunePlayed 清理回退（t 回退超过 800ms 才删）", p.size === 2 && [...p].every((v) => v.t !== 300));
const p2 = new Set(s); V.prunePlayed(p2, 500); ok("prunePlayed 保留窗口内", p2.size === 3);
ok("空 game 不炸", V.sortedVoices({}).length === 0 && V.sortedVoices(null).length === 0);
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
