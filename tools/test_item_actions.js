#!/usr/bin/env node
/* 校验 assets/3d/data/native/item_actions.json（自动派生的道具→clip/音效表）
   用法：node tools/test_item_actions.js
   断言：文件存在可解析；items ≥ 6；每个 item 至少 1 个 clip；
         每个被引用的 clip 名都存在于 anim_index.json；
         至少 2 个 gun + 2 个 melee；sound 值都是字符串且命中 sound_map 的 key。 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const FILE = path.join(ROOT, "assets/3d/data/native/item_actions.json");
const ANIM = path.join(ROOT, "assets/3d/data/native/anim_index.json");
const SOUND = path.join(ROOT, "assets/3d/data/native/sound_map.json");

let fail = 0, count = 0;
const ok = (name, cond, extra) => {
  count++;
  if (!cond) fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? "  " + extra : ""));
};

// 1) 文件存在且可解析
ok("item_actions.json 存在", fs.existsSync(FILE), FILE);
if (!fs.existsSync(FILE)) process.exit(1);
let data;
try {
  data = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (e) {
  ok("item_actions.json 是合法 JSON", false, e.message);
  process.exit(1);
}
const anim = JSON.parse(fs.readFileSync(ANIM, "utf8"));
const sound = JSON.parse(fs.readFileSync(SOUND, "utf8"));
const clipSet = new Set(Object.keys(anim.clips || {}));
const soundKeys = new Set(sound.keys || []);
const items = data.items && typeof data.items === "object" ? data.items : {};
const ids = Object.keys(items);

ok("generated 是 YYYY-MM-DD", typeof data.generated === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.generated), String(data.generated));
ok("count 与 items 数量一致", data.count === ids.length, `count=${data.count} items=${ids.length}`);
ok("items ≥ 6", ids.length >= 6, `items=${ids.length}`);

const VALID_SLOTS = new Set(["takeout", "idle", "attack", "charge", "reload", "use"]);
let referenced = 0;
let missingClips = [];
let badSound = [];
let emptyClipItems = [];
let gunCount = 0, meleeCount = 0;

for (const id of ids) {
  const it = items[id];
  const clips = it && it.clips && typeof it.clips === "object" ? it.clips : {};
  const slots = Object.keys(clips).filter((k) => VALID_SLOTS.has(k));
  const clipCount = slots.reduce((n, k) => n + (Array.isArray(clips[k]) ? clips[k].length : 1), 0);
  if (clipCount < 1) emptyClipItems.push(id);
  for (const slot of slots) {
    const v = clips[slot];
    const list = Array.isArray(v) ? v : [v];
    if (Array.isArray(v)) {
      if (!v.length || v.some((x) => typeof x !== "string" || !x)) missingClips.push(`${id}.${slot} 空数组/非法项`);
    } else if (typeof v !== "string" || !v) {
      missingClips.push(`${id}.${slot} 非字符串`);
    }
    for (const name of list) {
      referenced++;
      if (!clipSet.has(name)) missingClips.push(`${id}.${slot}=${name}`);
    }
  }
  // sound：全部是字符串；非空值必须是 sound_map.keys 里的 key
  const snd = it && it.sound && typeof it.sound === "object" ? it.sound : null;
  if (!snd) badSound.push(`${id} 缺 sound 对象`);
  else {
    for (const [k, v] of Object.entries(snd)) {
      if (typeof v !== "string") badSound.push(`${id}.sound.${k} 非字符串`);
      else if (v && !soundKeys.has(v)) badSound.push(`${id}.sound.${k}=${v} 不在 sound_map.keys`);
    }
  }
  const cls = it && it.class;
  if (cls === "gun") {
    gunCount++;
    if (snd && !snd.attack) badSound.push(`${id} gun 缺 attack 音效`);
  }
  if (cls === "melee") {
    meleeCount++;
    if (snd && !snd.attack) badSound.push(`${id} melee 缺 attack 音效`);
  }
}

ok("每个 item 至少 1 个 clip", emptyClipItems.length === 0, emptyClipItems.join(","));
ok("每个 item 的 clip 非空字符串 / 非空数组", missingClips.filter((m) => !m.includes("=")).length === 0, missingClips.join("; "));
ok(`被引用的 ${referenced} 条 clip 都在 anim_index.json 里`, referenced > 0 && !missingClips.some((m) => m.includes("=")),
  missingClips.filter((m) => m.includes("=")).slice(0, 5).join("; "));
ok("每个 item 都有 class", ids.every((id) => typeof items[id].class === "string" && items[id].class.length > 0));
ok("每个 item 都有 sound 对象且值为字符串 / 合法 key", badSound.length === 0, badSound.join("; "));
ok("至少 2 个 gun", gunCount >= 2, `gun=${gunCount}`);
ok("至少 2 个 melee", meleeCount >= 2, `melee=${meleeCount}`);

// 3) 锚点抽查（与 audio-util / sound_map 对齐）
const g = items["10205"], sg = items["400005"], ws = items["10214"], wh = items["10215"];
ok("10205 转轮手枪 = gun，含 Gun_Nagan_Fire_1 / shot_nagan",
  g && g.class === "gun" && Array.isArray(g.clips.attack) && g.clips.attack.includes("Gun_Nagan_Fire_1") &&
  g.sound.attack === "shot_nagan" && g.sound.reload === "reload_nagan");
ok("400005 短管猎枪 = gun，音效 shot_shotgun / reload_shotgun",
  sg && sg.class === "gun" && sg.sound.attack === "shot_shotgun" && sg.sound.reload === "reload_shotgun" &&
  (Array.isArray(sg.clips.attack) ? sg.clips.attack.includes("ShotGun_Fire_1") : sg.clips.attack === "ShotGun_Fire_1"));
ok("10214 桃木剑 = melee，WoodSword_* + woodsword/woodsword_charge",
  ws && ws.class === "melee" && ws.clips.idle === "WoodSword_Idle_1" &&
  ws.sound.attack === "woodsword" && ws.sound.charge === "woodsword_charge");
ok("10215 长鞭 = melee，Whip_* + whip",
  wh && wh.class === "melee" && wh.clips.idle === "Whip_Idle_1" && wh.sound.attack === "whip");

console.log(fail ? `FAILED ${fail}/${count}` : `✅ test_item_actions 全部通过（${count} 项，${ids.length} 个道具，${referenced} 条 clip）`);
process.exit(fail ? 1 : 0);
