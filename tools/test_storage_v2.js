#!/usr/bin/env node
/* storage.ts schema v2 迁移单元测试：esbuild 编译 web/src/storage.ts → /tmp/czr-storage-v2.cjs 再 require */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-storage-v2.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/storage.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });

// 假 localStorage（记录 setItem 次数，用于验证“已是最新不写回”）
const mem = new Map();
let writes = 0;
globalThis.localStorage = {
  get length() { return mem.size; },
  key: (i) => [...mem.keys()][i] || null,
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { writes++; mem.set(k, String(v)); },
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
const S = require(out);
let fail = 0, total = 0;
const eq = (name, a, b) => {
  total++;
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " 得到 " + JSON.stringify(a) + " 期望 " + JSON.stringify(b)));
};
const noThrow = (name, fn) => {
  total++;
  let ok = true, err = "";
  try { fn(); } catch (e) { ok = false; err = e && e.message; }
  if (!ok) fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " 抛出 " + err));
};

// ---- 1. 常量与 schemaInfo ----
eq("SCHEMA_VERSION = 2", S.SCHEMA_VERSION, 2);
eq("schemaInfo 初始", S.schemaInfo(), { version: 2, migrated: 0 });

// ---- 2. 未知键 / 坏数据 ----
const rawPrefs = '{"a": 1}';
eq("未知键原样返回", S.migrateValue("czr_prefs", rawPrefs), rawPrefs);
eq("未知键（带空格）原样返回", S.migrateValue("czr_theme", '{"accent": "gold"}'), '{"accent": "gold"}');
eq("空字符串原样返回", S.migrateValue("czr_tv_chat_1", ""), "");
noThrow("坏 JSON 不抛错", () => S.migrateValue("czr_tv_chat_1", "{oops"));
eq("坏 JSON 原样返回", S.migrateValue("czr_tv_chat_1", "{oops"), "{oops");
eq("chat 结构不符（对象）原样返回", S.migrateValue("czr_tv_chat_1", '{"a":1}'), '{"a":1}');
eq("inv 结构不符（数组）原样返回", S.migrateValue("czr_tv_inv", "[1,2]"), "[1,2]");

// ---- 3. czr_tv_chat_* ----
const chatV1 = JSON.stringify([
  { who: "me", text: "hi" },
  { who: "her", text: "嗯", t: 1700000000000 },
  { who: "me", text: "abc", t: "123", kind: "system" },
]);
const chatV2 = S.migrateValue("czr_tv_chat_1", chatV1);
const chatObj = JSON.parse(chatV2);
eq("chat 补 t=0/kind=''", chatObj, [
  { who: "me", text: "hi", t: 0, kind: "" },
  { who: "her", text: "嗯", t: 1700000000000, kind: "" },
  { who: "me", text: "abc", t: 123, kind: "system" },
]);
eq("chat 已有 t/kind 不覆盖", chatObj[2].kind, "system");
eq("chat 迁移幂等", S.migrateValue("czr_tv_chat_1", chatV2), chatV2);
eq("chat 空数组原样", S.migrateValue("czr_tv_chat_1", "[]"), "[]");
eq("chat 脏元素跳过不丢", JSON.parse(S.migrateValue("czr_tv_chat_1", '[null,{"who":"me","text":"x"}]')).length, 2);

// ---- 4. czr_tv_inv / czr_tv_bag ----
eq("inv 字符串数字转 number", JSON.parse(S.migrateValue("czr_tv_inv", '{"药":"3","符":2}')), { "药": 3, "符": 2 });
eq("inv 非数字字符串保留", JSON.parse(S.migrateValue("czr_tv_inv", '{"怪":"abc","空":""}')), { "怪": "abc", "空": "" });
const invV2 = S.migrateValue("czr_tv_inv", '{"药":"3"}');
eq("inv 迁移幂等", S.migrateValue("czr_tv_inv", invV2), invV2);
eq("bag 字符串数字转 number", JSON.parse(S.migrateValue("czr_tv_bag", '{"瓶":"0","袋":"12"}')), { "瓶": 0, "袋": 12 });

// ---- 5. czr_tv_apples ----
eq("apples 空对象补齐", JSON.parse(S.migrateValue("czr_tv_apples", "{}")), { n: 0, s: 0, g: 0 });
const applesRaw = S.migrateValue("czr_tv_apples", '{"n":"2","g":1}');
const applesV2 = JSON.parse(applesRaw);
eq("apples 字符串数字转 number 并补齐", [applesV2.n, applesV2.s, applesV2.g], [2, 0, 1]);
eq("apples 迁移幂等", S.migrateValue("czr_tv_apples", applesRaw), applesRaw);
const dirtyApples = JSON.parse(S.migrateValue("czr_tv_apples", '{"n":"x","s":null}'));
eq("apples 脏值归零", [dirtyApples.n, dirtyApples.s, dirtyApples.g], [0, 0, 0]);

// ---- 6. readStr 触发迁移并写回 ----
mem.clear(); writes = 0;
mem.set("czr_tv_chat_9", chatV1);
const got = S.readStr("czr_tv_chat_9");
eq("readStr 返回迁移后值", JSON.parse(got), chatObj);
eq("readStr 已写回 localStorage", mem.get("czr_tv_chat_9"), chatV2);
eq("readStr 写回计数 1", writes, 1);

// 已是 v2：再读不写回
const w0 = writes;
eq("v2 数据 readStr 原样返回", S.readStr("czr_tv_chat_9"), chatV2);
eq("v2 数据不重复写回", writes, w0);

// 未知键不写回
mem.set("czr_prefs", rawPrefs);
const w1 = writes;
eq("未知键 readStr 原样", S.readStr("czr_prefs"), rawPrefs);
eq("未知键不写回", writes, w1);

// 坏 JSON：readStr 原样、readJSON 回退、不抛错
mem.set("czr_tv_chat_8", "{oops");
eq("坏 JSON readStr 原样", S.readStr("czr_tv_chat_8"), "{oops");
eq("坏 JSON readJSON 回退", S.readJSON("czr_tv_chat_8", []), []);

// readJSON 走 readStr 自动迁移
mem.set("czr_tv_apples", '{"n":"3"}');
eq("readJSON 触发迁移", S.readJSON("czr_tv_apples", null), { n: 3, s: 0, g: 0 });
eq("readJSON 后已写回", JSON.parse(mem.get("czr_tv_apples")), { n: 3, s: 0, g: 0 });

// ---- 7. schemaInfo 计数 ----
eq("schemaInfo version 2", S.schemaInfo().version, 2);
eq("schemaInfo 累计迁移写回次数", S.schemaInfo().migrated, 2);

console.log("断言 " + total + " 条，" + (fail ? "FAILED " + fail : "全部通过"));
process.exit(fail ? 1 : 0);
