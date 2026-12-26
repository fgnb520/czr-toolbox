/* 前端共享层（assets/3d/js/theme.js / util.js）单测 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const dir = path.join(__dirname, "..", "assets", "3d", "js");
const vars = {};
const store = {};
const ctx = {
  window: {},
  document: { documentElement: { style: { setProperty: (k, v) => { vars[k] = v; } } } },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => (store[k] = String(v)) },
  console,
};
vm.createContext(ctx);
ctx.window = ctx; // 浏览器里 window === globalThis
vm.runInContext(fs.readFileSync(path.join(dir, "theme.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, "util.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, "updater.js"), "utf8"), ctx);
vm.runInContext(fs.readFileSync(path.join(dir, "notice.js"), "utf8"), ctx);

const T = ctx.CZR_THEME;
const U = ctx.CZR_UTIL;
assert(T && U, "CZR_THEME / CZR_UTIL 未挂载");
assert.strictEqual(Object.keys(T.ACCENTS).length, 5, "应有 5 个主题色");
assert.strictEqual(JSON.stringify(T.read()), JSON.stringify(T.DEFAULT), "空存储应返回默认主题");
store.czr_theme = JSON.stringify({ accent: "teal", bgDim: 70 });
assert.strictEqual(T.read().accent, "teal");
T.applyAccent(T.read());
assert.strictEqual(vars["--gold"], "#63ddbe", "松石主色应写入 CSS 变量");
assert.strictEqual(vars["--gold-rgb"], "99,221,190");
// 非法 accent 回退 gold
assert.strictEqual(T.accentOf({ accent: "nope" }).c, "#f0cf94");
// dimOf 边界
assert.strictEqual(T.dimOf({ bgDim: 500 }), 0.95);
assert.strictEqual(T.dimOf({ bgDim: -5 }), 0);
// applyBgTo
const el = { style: {} };
T.applyBgTo({ bg: "data:image/jpeg;base64,xx", bgDim: 50 }, el);
assert(el.style.backgroundImage.includes("rgba(4,8,14,0.5)") && el.style.backgroundImage.includes("data:image"), "背景图+压暗应写入");
T.applyBgTo({ bg: "" }, el);
assert.strictEqual(el.style.backgroundImage, "");
// util
assert.strictEqual(U.clamp(5, 0, 3), 3);
assert.strictEqual(U.clamp(-1, 0, 3), 0);
assert.strictEqual(U.escHtml(`<a href="x">'&</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;");
assert.strictEqual(U.shortVersion("1.1203｜抖音浮光制作"), "1.1203");
console.log("web shared layer tests ok");

// ---- updater ----
const UPD = ctx.CZR_UPDATER;
assert.strictEqual(UPD.parse("not json"), null);
assert.strictEqual(UPD.parse("{\"versionCode\":5}").versionCode, 5);
assert.strictEqual(UPD.isNewer({ versionCode: 5 }, 4), true);
assert.strictEqual(UPD.isNewer({ versionCode: 4 }, 4), false);
assert.strictEqual(UPD.isNewer(null, 0), false);
assert.strictEqual(UPD.isForce({ force: true }, 1), true);
assert.strictEqual(UPD.isForce({ minVersionCode: 5 }, 4), true);
assert.strictEqual(UPD.isForce({ minVersionCode: 5 }, 5), false);
assert.strictEqual(JSON.stringify(UPD.urlList({ urls: ["a", "a", "b"], url: "b" })), JSON.stringify(["a", "b"]));
assert.strictEqual(JSON.stringify(UPD.urlList({ url: "c" })), JSON.stringify(["c"]));
const nh = UPD.notesHTML("- 修复 A\n- 优化 B");
assert(nh.includes('<div class="upd-li">修复 A</div>') && nh.includes("优化 B"));
// ---- notice ----
const NTC = ctx.CZR_NOTICE;
const merged = NTC.merge({ badge: "公告", show: true, id: "d" }, { badge: "缓存" }, { id: "remote" });
assert.strictEqual(merged.badge, "缓存");
assert.strictEqual(merged.id, "remote");
assert.strictEqual(NTC.homeHTML({ show: false }), "");
assert(NTC.homeHTML({ text: "hi", linkText: "go" }).includes('id="homeNotice"'));
assert.strictEqual(NTC.shouldPopup({ id: "a" }, "2026-12-25", "2026-12-25", "a"), false);
assert.strictEqual(NTC.shouldPopup({ id: "a" }, "2026-12-25", "2026-12-24", "a"), true);
assert.strictEqual(NTC.shouldPopup({ popup: false }, "2026-12-25", "", ""), false);
assert.strictEqual(NTC.todayStr(new Date(2026, 11, 25)), "2026-12-25");
console.log("updater/notice tests ok");
