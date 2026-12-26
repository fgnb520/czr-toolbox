#!/usr/bin/env node
/* tavern-chat.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-chat.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-chat.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const C = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("CHAT_KEEP = 60", C.CHAT_KEEP === 60);
const arr = Array.from({ length: 70 }, (_, i) => ({ who: i % 2 ? "her" : "me", text: "t" + i }));
const tr = C.trimChat(arr);
ok("trimChat 保留最近 60 条", tr.length === 60 && tr[0].text === "t10" && tr[59].text === "t69");
ok("trimChat 不改原数组", arr.length === 70);
ok("trimChat 非数组安全", C.trimChat(null).length === 0);
ok("parseChat 正常", C.parseChat(JSON.stringify([{ who: "her", text: "hi" }])).length === 1);
ok("parseChat 坏 JSON → []", C.parseChat("{oops").length === 0);
ok("parseChat 非数组 → []", C.parseChat("{\"a\":1}").length === 0);
ok("parseChat 过滤脏元素", C.parseChat(JSON.stringify([{ who: "her", text: "ok" }, null, { who: "me" }, 5])).length === 1);
ok("serializeChat 自动裁剪", JSON.parse(C.serializeChat(arr)).length === 60);
ok("serializeChat 非数组安全", JSON.parse(C.serializeChat(null)).length === 0);
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
