#!/usr/bin/env node
/* storage.ts 单元测试：用 esbuild 现场编译 web/src/storage.ts → /tmp/storage.cjs 再 require */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-storage.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/storage.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
// 假 localStorage
const mem = new Map();
globalThis.localStorage = { get length() { return mem.size; }, key: (i) => [...mem.keys()][i] || null, getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
const S = require(out);
let fail = 0;
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " 得到 " + JSON.stringify(a) + " 期望 " + JSON.stringify(b))); };
eq("readStr 默认", S.readStr("nope", "d"), "d");
S.writeStr("k1", 42); eq("writeStr/readStr", S.readStr("k1"), "42");
S.writeJSON("j1", { a: 1 }); eq("writeJSON/readJSON", S.readJSON("j1", null), { a: 1 });
eq("readJSON 校验失败回退", S.readJSON("j1", { def: true }, (v) => v && v.a === 2), { def: true });
S.writeStr("bad", "{oops"); eq("readJSON 坏 JSON 回退", S.readJSON("bad", { ok: 1 }), { ok: 1 });
eq("addNum 累加", S.addNum("n1", 5), 5); eq("addNum 夹 min", S.addNum("n1", -100), 0);
S.writeStr("czr_a", "1"); S.writeStr("czr_b", "2"); S.writeStr("other", "3");
const bk = S.backupPrefix("czr_"); const obj = JSON.parse(bk);
eq("backupPrefix 只导前缀", Object.keys(obj.data).sort(), ["czr_a", "czr_b"]);
mem.clear(); eq("restoreBackup", S.restoreBackup(bk), 2); eq("恢复后可读", S.readStr("czr_b"), "2");
eq("存储异常不抛错", (() => { globalThis.localStorage = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } }; return S.readStr("a", "fb"); })(), "fb");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
