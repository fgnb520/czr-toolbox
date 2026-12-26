#!/usr/bin/env node
/* 表 2 · 音效事件表校验：读 assets/3d/data/native/sound_map.json
   1) 每个 event.key 都在 keys 里（0 缺失）
   2) 9 个武器 id 都有事件（10205/10214/10215/10217/10248/10281/10282/10283/400005）
   3) 至少含 footstep / melee / block / hit / gun / item.use 组
   4) 结构检查：keys 去重、volume ∈ [0,1]、loop/spatial 为布尔、generated 日期
   5) BGM：sounds.js 无 BGM key 时 events.bgm 必须为 null 且顶层 note 有说明 */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const FILE = path.join(ROOT, "assets/3d/data/native/sound_map.json");

let fail = 0, count = 0;
const ok = (n, c, extra) => {
  count++;
  if (!c) fail++;
  console.log((c ? "PASS " : "FAIL ") + n + (!c && extra ? "  " + extra : ""));
};

if (!fs.existsSync(FILE)) {
  console.log("FAIL 找不到 " + FILE + "（先跑 node tools/build_sound_map.mjs）");
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
const keys = Array.isArray(data.keys) ? data.keys : [];
const events = data.events && typeof data.events === "object" ? data.events : {};
const keySet = new Set(keys);
const evEntries = Object.entries(events).filter(([, v]) => v !== null);
const evNames = evEntries.map(([k]) => k);

// 1) keys
ok("keys 是非空数组", keys.length > 0);
ok("keys 无重复", keySet.size === keys.length, `${keySet.size}/${keys.length}`);
ok("generated 是 YYYY-MM-DD", /^\d{4}-\d{2}-\d{2}$/.test(String(data.generated || "")));

// 2) event.key 都在 keys 中；结构合法
const missing = [];
const badShape = [];
const badPrefix = [];
for (const [name, ev] of evEntries) {
  if (!ev || typeof ev !== "object" || typeof ev.key !== "string") { badShape.push(name); continue; }
  if (!keySet.has(ev.key)) missing.push(`${name}→${ev.key}`);
  if (ev.volume !== undefined && (typeof ev.volume !== "number" || !(ev.volume >= 0 && ev.volume <= 1))) badShape.push(`${name}.volume`);
  if (ev.loop !== undefined && typeof ev.loop !== "boolean") badShape.push(`${name}.loop`);
  if (ev.spatial !== undefined && typeof ev.spatial !== "boolean") badShape.push(`${name}.spatial`);
  if (ev.note !== undefined && typeof ev.note !== "string") badShape.push(`${name}.note`);
  if (!/^(gun|melee|block|hit|footstep|item|bgm)\./.test(name)) badPrefix.push(name);
}
ok("每个 event.key 都在 keys 中（0 缺失）", missing.length === 0, missing.join(", "));
ok("event 结构与字段类型合法", badShape.length === 0, badShape.join(", "));
ok("event 名都在已知类别前缀下", badPrefix.length === 0, badPrefix.join(", "));

// 3) 9 个武器 id 都有事件
const has = (n) => evNames.includes(n);
const evOk = (n, expectKey) => has(n) && (!expectKey || events[n].key === expectKey);
const guns = [
  [10205, "nagan"],
  [10282, "nagan"],
  [400005, "shotgun"],
];
const gunOk = guns.every(([id, kind]) =>
  evOk(`gun.fire.${id}`, `shot_${kind}`) && evOk(`gun.reload.${id}`, `reload_${kind}`));
ok("枪械 10205 / 10282 / 400005 都有 gun.fire + gun.reload", gunOk, guns.map(([id]) => id).join("/"));

const melee = [
  [10214, "woodsword"],
  [10215, "whip"],
  [10217, "spear"],
  [10248, "umbrella"],
  [10281, "pipa"],
];
const meleeMiss = melee.filter(([, w]) => !evOk(`melee.swing.${w}`, w) || !has(`melee.hit.${w}`));
ok("近战 5 件（spear/umbrella/pipa/whip/woodsword）都有 melee.swing + melee.hit", meleeMiss.length === 0,
  meleeMiss.map(([id, w]) => `${id}:${w}`).join(", "));
ok("格挡 block.umbrella_defense / block.spear_defense 都在",
  evOk("block.umbrella_defense", "umbrella_defense") && evOk("block.spear_defense", "spear_defense"));
ok("10283 琵琶音波有命中事件（hit.10283 → pipa_wave）", evOk("hit.10283", "pipa_wave"));
ok("9 个武器 id 全覆盖（含 10283）",
  gunOk && meleeMiss.length === 0 && has("hit.10283"),
  [10205, 10214, 10215, 10217, 10248, 10281, 10282, 10283, 400005].join("/"));

// 4) 类别分组
for (const [label, prefix] of [
  ["footstep", "footstep."],
  ["melee", "melee."],
  ["block", "block."],
  ["hit", "hit."],
  ["gun", "gun."],
  ["item.use", "item.use."],
]) {
  ok(`含 ${label} 组`, evNames.some((n) => n.startsWith(prefix)));
}
ok("footstep.walk / footstep.run 都在",
  evOk("footstep.walk", "step_walk") && evOk("footstep.run", "step_run"));

// 5) key 覆盖率 + BGM
const used = new Set(evEntries.map(([, ev]) => ev.key));
const unused = keys.filter((k) => !used.has(k));
ok("sounds.js 全部 key 都被事件引用", unused.length === 0, unused.join(", "));

const bgmKeys = keys.filter((k) => /bgm|music|amb/i.test(k));
if (bgmKeys.length) {
  ok("有 BGM key → events.bgm.default 存在", !!(events["bgm.default"] && events["bgm.default"].loop));
} else {
  ok("无 BGM key → events.bgm 为 null", data.events && data.events.bgm === null);
  ok("无 BGM 时顶层 note 有说明", typeof data.note === "string" && /bgm/i.test(data.note) && data.note.length > 10);
}

console.log(`汇总：keys=${keys.length} events=${evEntries.length}${data.events && data.events.bgm === null ? " bgm=null" : ""}`);
console.log(fail ? `FAIL ${fail}/${count}` : `全部通过（${count} 项）`);
if (fail) process.exit(1);
