#!/usr/bin/env node
/* tavern-api.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-api.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-api.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const A = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("预设 6 家", A.API_PRESETS.length === 6);
ok("每家预设字段齐全", A.API_PRESETS.every((p) => p.n && /^https:\/\//.test(p.url) && p.model && p.key && p.tip));
ok("normApiCfg 去空格", JSON.stringify(A.normApiCfg({ url: " u ", key: " k ", model: " m " })) === JSON.stringify({ url: "u", key: "k", model: "m" }));
ok("normApiCfg 非对象 → 空", JSON.stringify(A.normApiCfg(null)) === JSON.stringify({ url: "", key: "", model: "" }));
ok("apiReady 需要 3 项齐全", A.apiReady({ url: "u", key: "k", model: "m" }) === true && A.apiReady({ url: "u", key: "k", model: "" }) === false);
ok("applyPresetCfg 套用并保留 key", (() => { const c = A.applyPresetCfg({ url: "", key: "mykey", model: "" }, 0); return c.url === A.API_PRESETS[0].url && c.model === A.API_PRESETS[0].model && c.key === "mykey"; })());
ok("applyPresetCfg 越界安全", A.applyPresetCfg({ url: "u", key: "k", model: "m" }, 99).url === "u");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
