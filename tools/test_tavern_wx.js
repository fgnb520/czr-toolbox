#!/usr/bin/env node
/* tavern-wx.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-tavern-wx.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/tavern-wx.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const W = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("mergeMeCfg 默认", JSON.stringify(W.mergeMeCfg(null)) === JSON.stringify({ name: "我", avatar: "🐟", persona: "" }));
ok("mergeMeCfg 合并", JSON.stringify(W.mergeMeCfg({ name: "浮光", avatar: "🌙", persona: "p" })) === JSON.stringify({ name: "浮光", avatar: "🌙", persona: "p" }));
ok("mergeMeCfg 空 name 回退我", W.mergeMeCfg({ name: "  " }).name === "我");
const NOW = 1700000000000;
ok("wxAgo 刚刚", W.wxAgo(NOW - 1000, NOW) === "刚刚");
ok("wxAgo 分钟", W.wxAgo(NOW - 5 * 60000, NOW) === "5 分钟前");
ok("wxAgo 小时", W.wxAgo(NOW - 2 * 3600000, NOW) === "2 小时前");
ok("wxAgo 天", W.wxAgo(NOW - 3 * 86400000, NOW) === "3 天前");
ok("chatPreview 空", W.chatPreview([]) === "还没有聊天，点这里开聊～");
ok("chatPreview 对方", W.chatPreview([{ who: "her", text: "你好" }]) === "你好");
ok("chatPreview 自己", W.chatPreview([{ who: "her", text: "a" }, { who: "me", text: "b" }]) === "我: b");
const feed = W.wxMomentFeed([{ who: "me", text: "hi", t: NOW }], ["1", "2"], ["A", "B"], NOW);
ok("wxMomentFeed 条数", feed.length === 3);
ok("wxMomentFeed 倒序", feed[0].who === "me" && feed[0].text === "hi");
ok("wxMomentFeed 角色取 topic", feed[1].text === "B" || feed[1].text === "A");
ok("wxMomentFeed 空 topic 兜底", W.wxMomentFeed([], ["1"], [], NOW)[0].text.indexOf("酒馆") >= 0);
ok("addMoment 追加+裁剪", (() => { let l = []; for (let i = 0; i < 35; i++) l = W.addMoment(l, "t" + i, NOW + i); return l.length === 30 && l[0].text === "t5" && l[29].text === "t34"; })());
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
