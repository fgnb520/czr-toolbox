#!/usr/bin/env node
/* tavern-cooldown.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-cooldown.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-cooldown.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const C = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("chat 8s", C.cooldownFor("chat") === 8000);
ok("act_praise 60s", C.cooldownFor("act_praise") === 60000);
ok("act_feed 60s", C.cooldownFor("act_feed") === 60000);
ok("act_pat 45s", C.cooldownFor("act_pat") === 45000);
ok("game 45s", C.cooldownFor("game") === 45000);
ok("未登记 → 默认 45s", C.cooldownFor("whatever") === 45000 && C.COOLDOWN_DEFAULT === 45000);
ok("isReady：从未触发(prev=0) 立即就绪", C.isReady(1700000000000, 0, 60000) === true);
ok("isReady：early now 未到点", C.isReady(1000, 0, 60000) === false);
ok("isReady：冷却中", C.isReady(10000, 5000, 60000) === false);
ok("isReady：刚好到点", C.isReady(65000, 5000, 60000) === true);
ok("cooldownLeft：冷却中剩余", C.cooldownLeft(10000, 5000, 60000) === 55000);
ok("cooldownLeft：到点后为 0", C.cooldownLeft(70000, 5000, 60000) === 0);
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
