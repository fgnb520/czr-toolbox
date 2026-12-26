#!/usr/bin/env node
/* tavern-dress.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-dress.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-dress.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const D = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("基础 URL", D.buildDressUrl({ modelRole: "3", wear: [] }) === "codex.html#role=3");
ok("带 wear", D.buildDressUrl({ modelRole: "3", wear: ["c1", "c2"] }) === "codex.html#role=3&wear=c1,c2");
ok("带 item（编码）", D.buildDressUrl({ modelRole: "oc", wear: ["c1"], item: "应 急针" }).indexOf("&item=%E5%BA%94%20%E6%80%A5%E9%92%88") > 0);
ok("embed 末尾加 &embed=1", D.buildDressUrl({ modelRole: "1", wear: ["a"], embed: true }) === "codex.html#role=1&wear=a&embed=1");
ok("空角色安全", D.buildDressUrl({ modelRole: "" }).indexOf("codex.html#role=") === 0);
ok("collectWearIds 顺序：原皮h2 → s7 → h3 → h4 → b5 → p12", D.collectWearIds({ s7: "S", h3: "H3", h4: "H4", b5: "B5", p12: "P12" }, { h2: "H2", h3: "H3b", s7: "S0" }, () => true).join(",") === "H2,S,H3,H4,B5,P12");
ok("collectWearIds 回退原皮", D.collectWearIds({}, { h2: "H2", h3: "H3b", s7: "S0" }, () => true).join(",") === "H2,S0,H3b");
ok("collectWearIds 过滤不存在/去重", D.collectWearIds({ h4: "X", b5: "B5" }, { h2: "H2", s7: "S0" }, (id) => id !== "X").join(",") === "H2,S0,B5");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
