#!/usr/bin/env node
/* 自动派生「道具 → 动作 clip / 音效」表（docs/道具与动作系统-方案与判断.md 第 2 节）
   用法：node tools/build_item_actions.mjs
   输入：assets/3d/data/native/anim_index.json、assets/3d/data/native/sound_map.json、
         web/src/audio-util.ts（isGunId/gunKind/meleeSoundKey/blockSoundKey）、
         assets/3d/data/weapon_cd.js（武器 id 列表）
   输出：assets/3d/data/native/item_actions.json（不手写 54 件，全靠 clip 名派生）

   派生规则：
   1) 按 clip 名前缀分组：
      - Gun_<X>_*            → gun:<x>（X=Nagan/ShotGun…）
      - Item_<Tok>[_<N>]_*   → <tok>（Umbrella / Umbrellaclose 合并为 umbrella；Spear / Needle）
      - pipa_*               → pipa
      - Female_Radio_*       → radio
      - Bag_<N>_*            → bag:<N>（1=10209 额外背包 / 3=10208 腰包）
      - WoodSword_ / Whip_ / Sword_ / Dagger_ / ShotGun_ / Can_ / Jetpack_ / Shovel_ → 小写前缀
   2) 按后缀归类：TakeOut|PutOut→takeout；Idletoopen|Idletoclose→use；
      Reload→reload；Charge*→charge[]；Fire|Attack|AimFire|AimShot→attack[]；
      Drink|Use|Open|Close→use[]；IdleHold|Idle|Idle1|ldle(名字笔误)|Play→idle；
      Jetpack 飞行段（TakeOff/Forward/Backward/Down/IdleToUp/LandToUp）→use[]。
   3) 组 → 道具 id：audio-util.ts 的 isGunId+gunKind 定枪，meleeSoundKey 定五个近战
      （woodsword/whip/spear/umbrella/pipa）；其余道具 id 见 KNOWN_IDS（来源：
      assets/3d/item_names.js 与 assets/3d/data/wardrobe.js 的 items/skins）。
      对不上 class 的一律 class=other；连 id 都对不上的组用组名当 key、class=other。
   4) sound：按事件名查 sound_map.events 取 key，没有就空串。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ANIM_FILE = path.join(ROOT, "assets/3d/data/native/anim_index.json");
const SOUND_FILE = path.join(ROOT, "assets/3d/data/native/sound_map.json");
const UTIL_FILE = path.join(ROOT, "web/src/audio-util.ts");
const WEAPON_CD_FILE = path.join(ROOT, "assets/3d/data/weapon_cd.js");
const OUT_FILE = path.join(ROOT, "assets/3d/data/native/item_actions.json");

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const anim = readJson(ANIM_FILE);
const sound = readJson(SOUND_FILE);
const clipNames = Object.keys(anim.clips || {}).sort();

// ── 1) 解析 audio-util.ts（纯函数规则来源） ────────────────────────────────
const utilSrc = fs.readFileSync(UTIL_FILE, "utf8");
function fnBody(name) {
  const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`);
  const m = utilSrc.match(re);
  return m ? m[1] : "";
}
function eqReturns(body) {
  // 支持 if (id === 10205) return "x" 与 return id === 400005 ? "shotgun" : "nagan"
  const map = new Map();
  for (const m of body.matchAll(/id\s*===\s*(\d+)\s*\?\s*["'](\w+)["']\s*:\s*["'](\w+)["']/g)) {
    map.set(m[1], m[2]);
  }
  for (const m of body.matchAll(/id\s*===\s*(\d+)(?:\s*\)\s*return\s*["'](\w+)["'])?/g)) {
    if (m[2]) map.set(m[1], m[2]);
  }
  return map;
}
const isGunBody = fnBody("isGunId");
const gunIdSet = new Set([...isGunBody.matchAll(/id\s*===\s*(\d+)/g)].map((m) => m[1]));

const gunKindBody = fnBody("gunKind");
const gunKindMap = eqReturns(gunKindBody);
const gunKindReturns = [...gunKindBody.matchAll(/return\s*["'](\w+)["']/g)].map((m) => m[1]);
const ternaryDefault = gunKindBody.match(/id\s*===\s*\d+\s*\?\s*["'](\w+)["']\s*:\s*["'](\w+)["']/);
const gunKindDefault = ternaryDefault ? ternaryDefault[2] : gunKindReturns.length ? gunKindReturns[gunKindReturns.length - 1] : "nagan";
const gunKindOf = (id) => gunKindMap.get(String(id)) || gunKindDefault;

const meleeBody = fnBody("meleeSoundKey");
const meleeByKey = eqReturns(meleeBody); // id -> soundKey（spear/umbrella/pipa/whip/woodsword）
const meleeSoundOf = new Map([...meleeByKey].map(([id, key]) => [id, key]));
const meleeIdBySound = new Map([...meleeByKey].map(([id, key]) => [key, id]));

// weapon_cd.js：window.WEAPON_FIRE={...}，用来核对/补全武器 id 列表
const cdSrc = fs.readFileSync(WEAPON_CD_FILE, "utf8");
const cdMatch = cdSrc.match(/window\.WEAPON_FIRE\s*=\s*(\{[\s\S]*?\})/);
const weaponCdIds = cdMatch ? Object.keys(JSON.parse(cdMatch[1])) : [];
for (const id of weaponCdIds) if (gunIdSet.has(id)) gunKindOf(id); // 确认是枪的 id 都拿得到 kind

// ── 2) 非武器道具 id 表（来自 item_names.js / wardrobe.js，未列入的组走组名兜底） ──
const KNOWN_IDS = {
  can: { id: "10095", class: "consumable" }, // 黄牛功能饮料
  needle: { id: "10269", class: "consumable" }, // 应急针
  radio: { id: "10164", class: "tool" }, // 音响
  jetpack: { id: "10188", class: "tool" }, // 喷气背包
  "bag:3": { id: "10208", class: "tool" }, // 腰包
  "bag:1": { id: "10209", class: "tool" }, // 额外的背包
  dagger: { id: "10201", class: "other" }, // 刺刀（不在 meleeSoundKey 里 → other）
  shovel: { id: "10003", class: "other" }, // 铲子（不在 meleeSoundKey 里 → other）
};

// ── 3) clip 名 → { family, rest } ─────────────────────────────────────────
function parseClip(name) {
  let s = name.replace(/^Ani_/, "");
  let m;
  if (/^St_/.test(s)) return null; // 通用角色动作（St_Idle_1 等）不是道具
  if ((m = s.match(/^Gun_([A-Za-z0-9]+)_(.+)$/))) return { family: `gun:${m[1].toLowerCase()}`, rest: m[2] };
  if ((m = s.match(/^Item_([A-Za-z]+?)(?:_(\d+))?_(.+)$/))) {
    let tok = m[1].toLowerCase();
    if (tok === "umbrellaclose" || tok === "umbrella") tok = "umbrella"; // 开/收伞同一道具
    return { family: tok, rest: m[3] };
  }
  if ((m = s.match(/^Female_Radio_(.+)$/))) return { family: "radio", rest: m[1] };
  if ((m = s.match(/^Bag_(\d+)_(.+)$/))) return { family: `bag:${m[1]}`, rest: m[2] };
  if ((m = s.match(/^([A-Za-z]+)_(.+)$/))) return { family: m[1].toLowerCase(), rest: m[2] };
  return null; // St_* / 角色技能等不属于道具
}

const families = new Map(); // family -> [{name, rest}]
for (const name of clipNames) {
  const p = parseClip(name);
  if (!p) continue;
  if (!families.has(p.family)) families.set(p.family, []);
  families.get(p.family).push({ name, rest: p.rest });
}

// ── 4) 后缀归类 ───────────────────────────────────────────────────────────
function classify(family, rest) {
  const r = rest.replace(/\s+/g, "").replace(/^ldle/, "Idle"); // pipa_ldleHold 是源 clip 名笔误
  if (/^(TakeOut|PutOut)/i.test(r)) return { slot: "takeout", mode: "one" };
  if (/^Idleto(close|open)/i.test(r)) return { slot: "use", mode: "many" };
  if (/^Reload/i.test(r)) return { slot: "reload", mode: "one", prefer: !/Open|Close/i.test(r) };
  if (/^Charge/i.test(r)) return { slot: "charge", mode: "many" };
  if (/^(Fire|Attack|AimFire|AimShot)/i.test(r)) return { slot: "attack", mode: "many" };
  if (/^(Drink|Use|Open|Close)/i.test(r)) return { slot: "use", mode: "many" };
  if (family === "jetpack" && /^(TakeOff|IdleToUp|LandToUp|Forward|Backward|Down)/i.test(r)) return { slot: "use", mode: "many" };
  if (/^(IdleHold|Idle1|Idle|Play)/i.test(r)) return { slot: "idle", mode: "one" };
  return null;
}

const idleExact = (name) => /(?:^|_)(?:IdleHold|Idle|Idle1|ldleHold|ldle|Play)(?:_\d+[a-z]?)?$/.test(name.replace(/^Ani_/, ""));
const idleRank = (c) => (idleExact(c.name) ? 0 : 1);

const SLOT_ORDER = ["takeout", "idle", "attack", "charge", "reload", "use"];

function buildClips(list) {
  const buckets = new Map();
  for (const c of list) {
    const k = classify(c.family, c.rest);
    if (!k) continue;
    if (!buckets.has(k.slot)) buckets.set(k.slot, { mode: k.mode, prefer: k.prefer, items: [] });
    buckets.get(k.slot).items.push(c);
  }
  const clips = {};
  for (const slot of SLOT_ORDER) {
    const b = buckets.get(slot);
    if (!b || !b.items.length) continue;
    if (b.mode === "many") {
      clips[slot] = [...new Set(b.items.map((c) => c.name))].sort();
    } else {
      const cands = [...new Set(b.items.map((c) => c.name))];
      cands.sort((a, b2) => {
        if (slot === "idle") {
          const ra = idleRank({ name: a }), rb = idleRank({ name: b2 });
          if (ra !== rb) return ra - rb;
        }
        if (slot === "reload" && b.prefer) {
          const pa = /Open|Close/i.test(a) ? 1 : 0, pb = /Open|Close/i.test(b2) ? 1 : 0;
          if (pa !== pb) return pa - pb;
        }
        return a.length - b2.length || a.localeCompare(b2);
      });
      clips[slot] = cands[0];
    }
  }
  return clips;
}

// ── 5) 组 → 道具（id / class / 音效 key） ─────────────────────────────────
function resolveFamily(family) {
  // 枪：gunKind(id) 与 gun:<kind> 或裸 kind 前缀（ShotGun_*）对齐
  const gm = family.match(/^gun:(\w+)$/);
  const kind = gm ? gm[1] : family;
  const gunIds = [...gunIdSet].filter((id) => gunKindOf(id).toLowerCase() === kind).sort();
  if (gunIds.length) return gunIds.map((id) => ({ id, class: "gun", soundKey: null }));
  // 近战：meleeSoundKey 的 key 就是组名（woodsword/whip/spear/umbrella/pipa）
  if (meleeIdBySound.has(family)) {
    return [{ id: meleeIdBySound.get(family), class: "melee", soundKey: family }];
  }
  // 其余已知道具
  const known = KNOWN_IDS[family];
  if (known) return [{ id: known.id, class: known.class, soundKey: known.class === "tool" ? family : null }];
  // 对不上 → 用组名当 key，class=other
  return [{ id: family, class: "other", soundKey: null }];
}

// ── 6) 音效查找 ───────────────────────────────────────────────────────────
const events = sound.events || {};
const evKey = (ev) => {
  const e = events[ev];
  return e && typeof e === "object" && typeof e.key === "string" ? e.key : "";
};

function buildSound(id, cls, soundKey, clips) {
  const out = {};
  for (const slot of Object.keys(clips)) {
    let k = "";
    if (slot === "attack") {
      if (cls === "gun") k = evKey(`gun.fire.${id}`);
      else if (soundKey) k = evKey(`melee.swing.${soundKey}`);
    } else if (slot === "charge") {
      if (soundKey) k = evKey(`item.use.${soundKey}_charge`);
    } else if (slot === "reload") {
      k = evKey(`gun.reload.${id}`);
    } else if (slot === "use") {
      if (soundKey === "umbrella") k = evKey("item.use.umbrella_open");
      else if (soundKey === "jetpack") k = evKey("item.use.jetpack");
      else if (soundKey) k = evKey(`item.use.${soundKey}`);
    }
    out[slot] = k; // 没有就空串
  }
  // 追加事件里确有的附属音
  const extras = {
    hit: soundKey ? evKey(`melee.hit.${soundKey}`) : "",
    block: soundKey ? evKey(`block.${soundKey}_defense`) : "",
    close: soundKey === "umbrella" ? evKey("item.use.umbrella_close") : "",
    useLoop: soundKey === "jetpack" ? evKey("item.use.jetpack_loop") : "",
  };
  for (const [k, v] of Object.entries(extras)) if (v) out[k] = v;
  return out;
}

// ── 7) 汇总 ───────────────────────────────────────────────────────────────
const items = {};
const famList = [...families.keys()].sort();
for (const family of famList) {
  const list = families.get(family);
  for (const c of list) c.family = family;
  const clips = buildClips(list);
  if (!Object.keys(clips).length) continue; // 整组都没命中动作字段（如纯移动/特效组）
  for (const target of resolveFamily(family)) {
    const snd = buildSound(target.id, target.class, target.soundKey, clips);
    if (items[target.id]) {
      // 同一 id 被多个组命中：合并（clip 去重追加）
      const prev = items[target.id];
      for (const [slot, v] of Object.entries(clips)) {
        if (Array.isArray(v)) prev.clips[slot] = [...new Set([...(prev.clips[slot] || []), ...v])].sort();
        else if (!prev.clips[slot]) prev.clips[slot] = v;
      }
      for (const [k, v] of Object.entries(snd)) if (!prev.sound[k]) prev.sound[k] = v;
      continue;
    }
    items[target.id] = { class: target.class, clips, sound: snd };
  }
}

const sortedItems = Object.fromEntries(Object.entries(items).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })));
const out = {
  generated: new Date().toISOString().slice(0, 10),
  count: Object.keys(sortedItems).length,
  items: sortedItems,
};
fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + "\n");

// 统计打印
let clipHit = 0;
for (const it of Object.values(sortedItems)) {
  for (const v of Object.values(it.clips)) clipHit += Array.isArray(v) ? v.length : 1;
}
console.log(`item_actions.json：${out.count} 个道具，命中 ${clipHit} 条 clip，${Object.keys(events).length} 个音效事件`);
for (const [id, it] of Object.entries(sortedItems)) {
  console.log(`  ${id.padEnd(8)} ${it.class.padEnd(10)} ${Object.entries(it.clips).map(([k, v]) => `${k}:${Array.isArray(v) ? v.length : 1}`).join(" ")}`);
}
