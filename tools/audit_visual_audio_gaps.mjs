#!/usr/bin/env node
/* 视觉 / 音频资源缺口审计（只读，无第三方依赖）
 *
 * 读取：
 *   assets/3d/data/models/manifest.json + models/*.js
 *   assets/3d/data/czr_world.json / icons.js / icons_items/*.png
 *   assets/3d/data/wardrobe.js / sounds.js / world.js
 *   assets/3d/data/native/sound_map.json / sounds_pack*
 *   web/src/scene3d/environment.ts / render.ts / rcd.ts
 *   tools/sound_map.json + tools/wem_media（若存在）
 *   /tmp/gamex（若存在，只列文件名与大小，不解析大文件）
 *   /sdcard/Download/DSH-Go/czr-game/.../bundles/data（若存在，只做浅层统计）
 *
 * 只打印审计结果，不写任何文件。用法：
 *   node tools/audit_visual_audio_gaps.mjs [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const D = (...p) => path.join(ROOT, ...p);
const DATA = D("assets/3d/data");
const AS_JSON = process.argv.includes("--json");

const exists = (p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};
const readText = (p) => fs.readFileSync(p, "utf8");
const readJson = (p) => JSON.parse(readText(p));
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const mb = (n) => (Number(n || 0) / 1048576).toFixed(2) + " MB";
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + "%" : "0%");
const uniq = (a) => [...new Set(a)];
const fail = (msg) => {
  console.error("FAIL " + msg);
  process.exit(1);
};

/** 加载仓库里 window.XXX = ... 形式的经典脚本（与 tools/audit_assets.mjs 同法） */
function loadWindowScript(p) {
  if (!exists(p)) fail("缺少文件: " + path.relative(ROOT, p));
  const src = readText(p);
  const win = {};
  new Function("window", src)(win);
  return win;
}

function readHead(p, bytes = 512) {
  if (!exists(p)) return "";
  const fd = fs.openSync(p, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/* ------------------------------------------------------------------ */
/* 0. 清单与基础数据                                                    */
/* ------------------------------------------------------------------ */

const manifestPath = path.join(DATA, "models/manifest.json");
if (!exists(manifestPath)) fail("缺少 models/manifest.json");
const manifest = readJson(manifestPath);
const M = manifest.models || {};
const modelNames = Object.keys(M).sort();
const modelJsFiles = new Set(
  fs
    .readdirSync(path.join(DATA, "models"))
    .filter((f) => f.endsWith(".js"))
    .map((f) => f.replace(/\.js$/, "")),
);
const strayModelFiles = [...modelJsFiles].filter((n) => !M[n]);
const missingModelJs = modelNames.filter((n) => !modelJsFiles.has(n));

const czr = readJson(path.join(DATA, "czr_world.json"));
const recyclables = czr.recyclables || {};
const monstersDetail = czr.monstersDetail || {};
const mapsDetail = czr.mapsDetail || {};
const monsterNames = Object.keys(monstersDetail).sort();

/* ------------------------------------------------------------------ */
/* 1. 模型分类                                                         */
/* ------------------------------------------------------------------ */

const ROLE_CODE_RE =
  /^g_(alice|actor|alpha|assassin|augur|cutie|daoshi|doll|eagle|frost|immortal|lea|long|phantom|scott|souichi|spy|tomie|wunv|xiaoyao)_/;
const isCharacterModel = (n) =>
  n === "baseplayer_program" ||
  n.startsWith("g_character_") ||
  ROLE_CODE_RE.test(n) ||
  /_emoji(_|$)/.test(n) ||
  n.startsWith("g_f_") ||
  n.startsWith("u_character_") ||
  n.startsWith("g_male_");
const isItemModel = (n) => /^(g_item_|u_item_|g_o_|u_o_|dg_)/.test(n);
const isSceneModel = (n) =>
  /(^|_)(map|terrain|floor|scene|room|door|building|env|sky|water|tree|rock)(_|$)/i.test(n) ||
  /map\d|terrain/i.test(n);
const isMonsterModel = (n) =>
  /(^|_)(monster|boss|enemy|mob|npc|guai)(_|$)|monster|marmot|zombie|puppet|spider|slime/i.test(n) &&
  !ROLE_CODE_RE.test(n);

function classifyModel(n) {
  if (isMonsterModel(n)) return "monster";
  if (isCharacterModel(n)) return "character";
  if (isItemModel(n)) return "item";
  if (isSceneModel(n)) return "scene";
  return "other";
}

const CAT_LABEL = {
  character: "角色/皮肤",
  monster: "怪物",
  item: "道具/回收物/摆件",
  scene: "场景/地图",
  other: "其它",
};
const CAT_ORDER = ["character", "monster", "item", "scene", "other"];
const modelCats = Object.fromEntries(
  CAT_ORDER.map((k) => [k, { count: 0, verts: 0, tris: 0, bytes: 0, names: [] }]),
);
for (const n of modelNames) {
  const cat = classifyModel(n);
  const m = M[n] || {};
  const c = modelCats[cat];
  c.count++;
  c.verts += m.verts || 0;
  c.tris += m.tris || 0;
  c.bytes += m.bytes || 0;
  c.names.push(n);
}

/* ------------------------------------------------------------------ */
/* 2. 回收物图标                                                       */
/* ------------------------------------------------------------------ */

const iconDir = path.join(DATA, "icons_items");
const iconFiles = new Set(
  exists(iconDir) ? fs.readdirSync(iconDir).filter((f) => f.endsWith(".png")) : [],
);

const recHave = [];
const recNoField = [];
const recMissingFile = [];
for (const [name, v] of Object.entries(recyclables)) {
  const icon = v && typeof v.i === "string" ? v.i : "";
  if (icon && iconFiles.has(icon)) recHave.push({ name, icon });
  else if (!icon) recNoField.push(name);
  else recMissingFile.push({ name, icon });
}

function collectPngRefs(o, set = new Set()) {
  if (typeof o === "string") {
    if (/\.png$/i.test(o)) set.add(o);
  } else if (o && typeof o === "object") {
    for (const v of Object.values(o)) collectPngRefs(v, set);
  }
  return set;
}
const worldPngRefs = collectPngRefs(czr);
const shopIcons = uniq((czr.shop || []).map((x) => x && x.i).filter(Boolean));
const shopIconsExisting = shopIcons.filter((i) => iconFiles.has(i));
const unusedIcons = [...iconFiles].filter((f) => !worldPngRefs.has(f)).sort();
const unusedSPrefix = unusedIcons.filter((f) => /^s/.test(f));

/* ------------------------------------------------------------------ */
/* 3. 怪物：3D 模型 / 立绘 / 图标                                       */
/* ------------------------------------------------------------------ */

/* 怪物名 → 拼音/英文别名（人物/物品模型里若出现这些整词才认为命中）。
 * 说明：czr_world.json 的 monstersDetail 只有中文名，没有英文/拼音/资源字段，
 * 所以这里用人工整理的别名做对照；模型名匹配按整词边界，避免 doll/cat 之类误报。 */
const MONSTER_ALIASES = {
  丑丑蛋: ["chouchoudan", "uglyegg"],
  二熊: ["erxiong", "bear"],
  假人: ["dummy", "jiaren"],
  僵尸: ["zombie", "jiangshi"],
  兵俑: ["bingyong", "terracotta", "warrior"],
  凶蛋仔: ["egg"],
  刺刺蛋: ["egg"],
  厄狼: ["wolf", "elang"],
  史莱姆: ["slime", "shilaimu"],
  咚咚怪: ["dongdong"],
  土拨鼠: ["marmot", "tubaoshu", "mole", "groundhog"],
  地龙: ["dilong", "earthdragon"],
  外星猫: ["aliencat", "cat"],
  大熊: ["bear", "daxiong"],
  大鸭子: ["duck", "dayazi"],
  大鼬: ["weasel", "dayou"],
  天王: ["tianwang", "king"],
  嫦娥: ["change"],
  宝箱怪: ["mimic", "treasurechest"],
  小熊猫: ["panda", "redpanda"],
  小狐狸: ["fox", "xiaohuli"],
  小鸭子: ["duck"],
  少帝: ["shaodi", "emperor"],
  巨鲶: ["catfish", "jvnian"],
  影怪: ["shadow"],
  戏偶: ["puppet", "opera"],
  木偶: ["puppet", "woodenpuppet"],
  海兔: ["seahare", "haitou"],
  狐妖: ["fox", "huyao"],
  猫头鹰: ["owl", "maotouying"],
  猴子: ["monkey", "houzi"],
  玉兔: ["rabbit", "yutu"],
  瓦瓦猫: ["wawa", "cat"],
  疯狂的鸽子: ["pigeon", "dove", "gezi"],
  白鼬: ["weasel", "baiyou"],
  皮鼓: ["drum", "pigu"],
  "真·天王": ["tianwang"],
  秦帝: ["qindi", "emperor"],
  精绝王后: ["queen", "jingjue"],
  纸娃娃: ["paperdoll", "zhiwawa"],
  胖兵俑: ["bingyong", "terracotta", "soldier"],
  萨卡班甲鱼: ["sakaban", "fish"],
  蛇妖: ["snake", "sheyao"],
  蛤蟆: ["toad", "frog", "hama"],
  蜘蛛: ["spider", "zhizhu"],
  蝎灵儿: ["scorpion", "xieling"],
  蝙蝠: ["bat", "bianfu"],
  豹弹仔: ["leopard", "cheetah", "baodan"],
  转盘仙: ["wheel", "zhuanpan"],
  雪山木偶: ["puppet", "snow"],
  鬼新娘: ["ghostbride", "bride"],
  鸡蛋仔: ["egg"],
  AI假人: ["dummy", "ai"],
  黄皮子: ["weasel", "huangpizi"],
  万圣节假人: ["dummy"],
  万岁: ["wansui", "emperor"],
  南瓜大盗: ["pumpkin", "thief"],
  人偶: ["puppet"],
  洋娃娃: ["puppet", "plasticdoll"],
  陶偶: ["pottery", "terracotta", "figurine"],
};
const stripMonsterPrefix = (n) => n.replace(/^(真·|梦魇|梨园|现代|古代|万圣节|木乃伊|骑士|财神)/, "");
const tokenRe = (t) => new RegExp("(^|[^a-z0-9])" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9]|$)", "i");

const genericMonsterModels = modelNames.filter((n) =>
  /(^|_)(monster|boss|enemy|mob|npc|guai)(_|$)/i.test(n),
);
const monsterModelMatches = [];
for (const name of monsterNames) {
  const base = stripMonsterPrefix(name);
  const tokens = uniq([...(MONSTER_ALIASES[base] || []), ...(MONSTER_ALIASES[name] || [])]);
  const hit = tokens.length ? modelNames.filter((m) => tokens.some((t) => tokenRe(t).test(m))) : [];
  const all = uniq([...hit, ...genericMonsterModels]);
  if (all.length) monsterModelMatches.push({ name, tokens, models: all });
}

/* wardrobe.js 里 100+ 的非可玩角色条目（102 土拨鼠 / 103 精绝女皇 / 104 狐妖） */
const wardrobeWin = loadWindowScript(path.join(DATA, "wardrobe.js"));
const WARDROBE = wardrobeWin.WARDROBE || {};
const monsterSet = new Set(monsterNames);
const wardrobeMonsterRoles = [];
for (const [rid, role] of Object.entries(WARDROBE.roles || {})) {
  if (Number(rid) < 100) continue;
  const rname = String((role && role[0]) || "");
  const clothIds = Array.isArray(role && role[1]) ? role[1] : [];
  const models = [];
  const kinds = [];
  for (const cid of clothIds) {
    const c = (WARDROBE.clothes || {})[cid];
    if (Array.isArray(c) && c[2]) {
      models.push(c[2]);
      kinds.push(c[0]);
    }
  }
  wardrobeMonsterRoles.push({
    rid,
    name: rname,
    exactMonster: monsterSet.has(rname),
    nearMonster: !monsterSet.has(rname) && rname === "精绝女皇" && monsterSet.has("精绝王后"),
    clothes: clothIds.length,
    kinds,
    models,
    presentInManifest: models.filter((m) => M[m]),
  });
}
const wardrobeMonsterWithModels = wardrobeMonsterRoles.filter((r) => r.exactMonster && r.models.length > 0);

/* 图标 / 立绘 */
const iconsWin = loadWindowScript(path.join(DATA, "icons.js"));
const ICONS = iconsWin.ICONS || {};
const iconJsKeys = Object.keys(ICONS);
const rolePortraitKeys = new Set(
  Object.values(czr.rolesDetail || {}).map((r) => String(Number(r && r.no))),
);
const iconJsRoleKeys = iconJsKeys.filter((k) => rolePortraitKeys.has(String(Number(k))));
const iconJsItemKeys = iconJsKeys.filter((k) => !rolePortraitKeys.has(String(Number(k))));
const monsterNos = new Set(
  Object.values(monstersDetail).map((m) => String(Number(m && m.no))).filter((x) => x !== "NaN"),
);
const monsterIconJsHits = iconJsKeys.filter((k) => monsterNos.has(String(Number(k))) && !rolePortraitKeys.has(String(Number(k))));

const ART_FIELD_RE = /(icon|img|image|avatar|portrait|art|model|audio|voice|sound|bgm|sfx|music|pic)/i;
function fieldHits(obj) {
  const hits = {};
  for (const [name, v] of Object.entries(obj || {})) {
    if (!v || typeof v !== "object") continue;
    for (const k of Object.keys(v)) {
      if (ART_FIELD_RE.test(k)) (hits[k] ||= []).push(name);
    }
  }
  return hits;
}
const monsterFieldHits = fieldHits(monstersDetail);
const mapFieldHits = fieldHits(mapsDetail);

/* ------------------------------------------------------------------ */
/* 4. 回收物/商店道具 → 现有模型关键词对照（示例用）                     */
/* ------------------------------------------------------------------ */

const ITEM_MODEL_RULES = [
  { label: "玉佩→玉佩/挂件", re: /玉佩/, token: /jade|pendant/i },
  { label: "金樽→杯", re: /金樽/, token: /(^|_)cup(_|$)|cup_md/i },
  { label: "玩偶可妮兔→可妮兔摆件", re: /玩偶可妮兔/, token: /linefriends|cony/i },
  { label: "收音机→收音机", re: /收音机/, token: /radio/i },
  { label: "扇→扇子", re: /扇/, token: /fan/i },
  { label: "剑→剑类", re: /剑(?!谱)/, token: /sword/i },
  { label: "葫芦→葫芦", re: /葫芦/, token: /calabash/i },
  { label: "琵琶→琵琶", re: /琵琶/, token: /pipa/i },
  { label: "伞→伞", re: /伞/, token: /umbrella/i },
  { label: "手电→手电", re: /手电/, token: /flashlight/i },
  { label: "铲→铲子", re: /铲/, token: /shovel/i },
  { label: "枪→枪械", re: /枪/, token: /gun|shotgun|nagan|sniper/i },
  { label: "长鞭→长鞭", re: /长鞭|鞭/, token: /whip/i },
  { label: "弓→弓", re: /弓/, token: /bow/i },
  { label: "对讲机/传送按钮→手持设备", re: /对讲机|传送按钮/, token: /handset/i },
  { label: "夜视仪→夜视仪", re: /夜视仪/, token: /nvd/i },
  { label: "喷气背包→喷气背包", re: /喷气背包/, token: /jetpack/i },
  { label: "荧光棒→荧光棒", re: /荧光棒/, token: /lightstick/i },
  { label: "除颤仪→除颤仪", re: /除颤/, token: /defibrillator/i },
  { label: "急救包→急救包", re: /急救包|医疗包/, token: /medkit/i },
  { label: "针→针剂", re: /应急针|针剂|银针|金针|针(?!对)/, token: /needle/i },
  { label: "饮料→饮料罐", re: /饮料/, token: /can/i },
  { label: "背包/腰包→包", re: /背包|腰包/, token: /bag/i },
];
const itemModelNames = modelCats.item.names;

function matchItemModels(label) {
  const out = [];
  for (const r of ITEM_MODEL_RULES) {
    if (!r.re.test(label)) continue;
    for (const m of itemModelNames) {
      if (r.token.test(m)) out.push({ model: m, why: r.label });
    }
  }
  const seen = new Set();
  return out.filter((x) => {
    const k = x.model + "|" + x.why;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
const recyclableModelMatches = Object.keys(recyclables)
  .map((name) => ({ name, matches: matchItemModels(name) }))
  .filter((x) => x.matches.length);
const shopModelMatches = (czr.shop || [])
  .map((it) => ({ name: it.n, matches: matchItemModels(it.n) }))
  .filter((x) => x.matches.length);

/* ------------------------------------------------------------------ */
/* 5. 地图：czr_world / world.js / 回放数据                             */
/* ------------------------------------------------------------------ */

const mapRows = Object.entries(mapsDetail).map(([name, v]) => ({
  name,
  group: v.group || "",
  subs: Array.isArray(v.subs) ? v.subs.length : 0,
  monsters: Array.isArray(v.monsters) ? v.monsters.length : 0,
}));
const mapMonsterRefs = mapRows.reduce((a, r) => a + r.monsters, 0);

const worldJs = path.join(DATA, "world.js");
let worldStats = null;
if (exists(worldJs)) {
  const size = fs.statSync(worldJs).size;
  try {
    const raw = readText(worldJs);
    const body = raw.slice("window.WORLD=".length).trim().replace(/;\s*$/, "");
    const w = JSON.parse(body);
    const wModelEntries = Object.entries(w.models || {});
    const wModelNames = wModelEntries.map(([, m]) => (m && m.name) || "");
    worldStats = {
      bytes: size,
      mode: w.mode || "",
      modelCount: wModelEntries.length,
      terrainModels: wModelNames.filter((n) => /terrain|map|bossroom/i.test(n)),
      roomModelCount: wModelNames.filter((n) => /^dg_/i.test(n)).length,
      textureCount: Object.keys(w.textures || {}).length,
      normalCount: Object.keys(w.normals || {}).length,
      skyKeys: Object.keys(w.sky || {}).length,
      waterKeys: Object.keys(w.water || {}).length,
      terrainUV: Array.isArray(w.terrainUV) ? w.terrainUV.length : 0,
    };
  } catch (e) {
    worldStats = { bytes: size, error: String(e && e.message).slice(0, 120) };
  }
}

const dataTopPngs = fs.readdirSync(DATA).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
const floorFiles = dataTopPngs.filter((f) => /^floor\d+\.png$/i.test(f));
const floorIds = floorFiles.map((f) => Number(f.replace(/^floor(\d+)\..*$/, "$1")));
const replayFile = path.join(DATA, "5524527323743.js");
const replayHead = readHead(replayFile, 400);
const replayMapMatch = replayHead.match(/"map":(\d+)/);
const replayModeMatch = replayHead.match(/"mode":(\d+)/);

const rcdFile = path.join(ROOT, "web/src/rcd.ts");
const renderFile = path.join(ROOT, "web/src/scene3d/render.ts");
const rcdText = exists(rcdFile) ? readText(rcdFile) : "";
const supportedIdsMatch = rcdText.match(/\[(\d{5})(?:,\s*(\d{5}))(?:,\s*(\d{5}))?\]/);
const supportedMapIds = supportedIdsMatch ? supportedIdsMatch.slice(1).filter(Boolean).map(Number) : [];

/* ------------------------------------------------------------------ */
/* 6. 雾气 / 天空 / 环境光 实现扫描                                     */
/* ------------------------------------------------------------------ */

function scanLines(rel, checks) {
  const p = D(rel);
  if (!exists(p)) return { file: rel, exists: false, hits: [] };
  const lines = readText(p).split(/\r?\n/);
  const hits = [];
  for (const c of checks) {
    lines.forEach((text, i) => {
      if (c.re.test(text) && hits.filter((h) => h.label === c.label && h.line === i + 1).length === 0) {
        hits.push({ label: c.label, line: i + 1, text: text.trim().slice(0, 150) });
      }
    });
  }
  return { file: rel, exists: true, lineCount: lines.length, hits };
}
const envScan = scanLines("web/src/scene3d/environment.ts", [
  { label: "sky-dome-shader", re: /function makeSky|BackSide|dome\.visible/ },
  { label: "sky-fog-off", re: /fog:\s*false/ },
  { label: "fog-color-density", re: /scene\.fog\.(color|density)/ },
  { label: "scene-background", re: /scene\.background\.setHex/ },
  { label: "sky-gradient-uniforms", re: /horizon.*zenith|zenith\.value\.(fromArray|setHex)/ },
  { label: "hemisphere-light-values", re: /sky\.(color|groundColor|intensity)\.?/ },
  { label: "terrain-splat-material", re: /terrainUV|WORLD\.normals|SPLAT/ },
  { label: "water-shader", re: /function waterMaterial|waterMaterial\(/ },
  { label: "point-lights", re: /WORLD\.models\[tr\.id\]\.lights|a\.nodes/ },
  { label: "ambient-keyword", re: /\bambient\b/i },
]);
const renderScan = scanLines("web/src/scene3d/render.ts", [
  { label: "fog-init", re: /new T\.FogExp2/ },
  { label: "directional-light", re: /new T\.DirectionalLight/ },
  { label: "hemisphere-light", re: /new T\.HemisphereLight/ },
  { label: "surface-jpg", re: /surface\.src\s*=/ },
  { label: "floorMap", re: /floorMap|floor.*\.png|game\.map/ },
]);
const fogHits = [...envScan.hits, ...renderScan.hits];
const fogImplemented = fogHits.some(
  (h) => h.label === "fog-color-density" || h.label === "fog-init" || h.label === "sky-dome-shader",
);
const ambientKeyword = envScan.hits.some((h) => h.label === "ambient-keyword");

/* ------------------------------------------------------------------ */
/* 7. 音频                                                             */
/* ------------------------------------------------------------------ */

const SOUND_CATS = {
  枪械: ["shot_shotgun", "shot_nagan", "reload_shotgun", "reload_nagan"],
  近战武器: [
    "spear",
    "umbrella",
    "pipa",
    "whip",
    "woodsword",
    "umbrella_defense",
    "spear_defense",
    "pipa_wave",
    "pipa_charge",
    "umbrella_open",
    "umbrella_close",
    "spear_charge",
    "woodsword_charge",
  ],
  脚步: ["step_run", "step_walk"],
  命中: ["impact"],
  道具装备: ["jetpack_start", "jetpack_loop"],
};

let SOUNDS = {};
let soundsBytes = 0;
if (exists(path.join(DATA, "sounds.js"))) {
  soundsBytes = fs.statSync(path.join(DATA, "sounds.js")).size;
  SOUNDS = loadWindowScript(path.join(DATA, "sounds.js")).CZR_SOUNDS || {};
}
const soundKeys = Object.keys(SOUNDS);
const clipsOf = (k) => (Array.isArray(SOUNDS[k]) ? SOUNDS[k].length : SOUNDS[k] ? 1 : 0);
const soundsDecodedBytes = Object.values(SOUNDS).reduce((acc, v) => {
  const arr = Array.isArray(v) ? v : [v];
  for (const s of arr) {
    if (typeof s !== "string") continue;
    const i = s.indexOf(",");
    if (i >= 0) acc += Math.floor(((s.length - i - 1) * 3) / 4);
  }
  return acc;
}, 0);

const audioCatStats = Object.entries(SOUND_CATS).map(([cat, keys]) => {
  const present = keys.filter((k) => soundKeys.includes(k));
  return {
    cat,
    keys: keys.length,
    present: present.length,
    clips: present.reduce((a, k) => a + clipsOf(k), 0),
    missingKeys: keys.filter((k) => !soundKeys.includes(k)),
  };
});
const uncategorizedSoundKeys = soundKeys.filter(
  (k) => !Object.values(SOUND_CATS).flat().includes(k),
);

const nativeSoundMap = exists(path.join(DATA, "native/sound_map.json"))
  ? readJson(path.join(DATA, "native/sound_map.json"))
  : { keys: [], events: {} };
const soundsPackIndex = exists(path.join(DATA, "native/sounds_pack_index.json"))
  ? readJson(path.join(DATA, "native/sounds_pack_index.json"))
  : null;

/* 事件库（tools/sound_map.json 1541 事件；wem_media 3537 个 wem） */
const toolsSoundMapPath = D("tools/sound_map.json");
const toolsSoundMap = exists(toolsSoundMapPath) ? readJson(toolsSoundMapPath) : {};
const wemDir = D("tools/wem_media");
const wemFiles = exists(wemDir)
  ? new Set(fs.readdirSync(wemDir).filter((f) => f.endsWith(".wem")))
  : new Set();
const wemAll = wemFiles.size;
const wemNumeric = [...wemFiles].filter((f) => /^\d+\.wem$/.test(f)).length;
const wemSPrefix = [...wemFiles].filter((f) => /^s_\d+\.wem$/.test(f)).length;
const wemWpPrefix = [...wemFiles].filter((f) => /^wp_\d+\.wem$/.test(f)).length;
const eventIds = Object.values(toolsSoundMap).flat().map(String);
const uniqueSourceIds = uniq(eventIds);
const hasWem = (id) => wemFiles.has(id + ".wem") || wemFiles.has("s_" + id + ".wem");
const sourceIdsWithWem = uniqueSourceIds.filter(hasWem);
const eventsResolved = Object.values(toolsSoundMap).filter((v) =>
  (Array.isArray(v) ? v : [v]).some((id) => hasWem(String(id))),
).length;

const EVENT_CATS = [
  { cat: "怪物（Mon / Marmot / Cucurbits）", re: /^Play_(Mon|Marmot|Cucurbits)/ },
  { cat: "BGM（Bgm / BGM）", re: /^Play_(Bgm|BGM)/ },
  { cat: "环境音（Amb）", re: /^Play_Amb/ },
  { cat: "UI（UI / Ui / Button）", re: /^Play_(UI|Ui|Button)/ },
  { cat: "脚步/拟音（FootSteps / Foley）", re: /^Play_(Foot|Foley)/ },
  { cat: "武器（Weapon / ShotGun / Nagan / Umbrella / Spear / Whip / WoodSword）", re: /^Play_(Weapon|ShotGun|Nagan|Umbrella|Spear|Whip|WoodSword)/ },
];
const eventCats = EVENT_CATS.map(({ cat, re }) => {
  const keys = Object.keys(toolsSoundMap).filter((k) => re.test(k));
  const resolved = keys.filter((k) =>
    (Array.isArray(toolsSoundMap[k]) ? toolsSoundMap[k] : [toolsSoundMap[k]]).some((id) => hasWem(String(id))),
  ).length;
  return { cat, events: keys.length, resolved, examples: keys.slice(0, 3) };
});

const worldAudioFieldHits = {
  monstersDetail: Object.keys(fieldHits(monstersDetail)).filter((k) => /audio|voice|sound|bgm|sfx|music/i.test(k)),
  mapsDetail: Object.keys(fieldHits(mapsDetail)).filter((k) => /audio|voice|sound|bgm|sfx|music/i.test(k)),
};
const missingAudioCats = [
  { cat: "BGM（地图/酒馆/结算）", inSoundsJs: 0, sourceEvents: eventCats.find((e) => e.cat.startsWith("BGM")) },
  { cat: "怪物叫声/攻击/受击/死亡", inSoundsJs: 0, sourceEvents: eventCats.find((e) => e.cat.startsWith("怪物")) },
  { cat: "地图环境音（风/水/室内/雪地）", inSoundsJs: 0, sourceEvents: eventCats.find((e) => e.cat.startsWith("环境音")) },
  { cat: "UI 音（按钮/弹窗/提示/结算）", inSoundsJs: 0, sourceEvents: eventCats.find((e) => e.cat.startsWith("UI")) },
  { cat: "道具/交互（拾取、开门、开箱、治疗、除颤等）", inSoundsJs: 0, sourceEvents: null },
  { cat: "玩家受击/死亡/语音", inSoundsJs: 0, sourceEvents: null },
];

/* ------------------------------------------------------------------ */
/* 8. /tmp/gamex 新拆包目录 + 设备 bundle（只做浅层统计）                */
/* ------------------------------------------------------------------ */

function scanDirTree(root, maxDepth = 4, maxFiles = 200) {
  if (!exists(root)) return null;
  const files = [];
  let bytes = 0;
  let truncated = false;
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        continue;
      }
      if (e.isDirectory()) walk(p, depth + 1);
      else {
        bytes += st.size;
        if (files.length < maxFiles) files.push({ rel: path.relative(root, p), size: st.size });
        else truncated = true;
      }
    }
  };
  walk(root, 0);
  return {
    root,
    files: files.sort((a, b) => b.size - a.size),
    count: files.length,
    bytes,
    truncated,
  };
}
const gamex = scanDirTree("/tmp/gamex", 8, 50);

const deviceBundlesPath =
  "/sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data";
let deviceBundles = null;
if (exists(deviceBundlesPath)) {
  try {
    const top = fs.readdirSync(deviceBundlesPath, { withFileTypes: true });
    const sceneRoot = path.join(deviceBundlesPath, "scene");
    const sceneSubDirs = exists(sceneRoot)
      ? fs.readdirSync(sceneRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
      : [];
    const scanScene = scanDirTree(sceneRoot, 3, 200);
    const npcRoot = path.join(deviceBundlesPath, "npc");
    const npcItems = exists(npcRoot) ? fs.readdirSync(npcRoot) : [];
    const iconRoot = path.join(deviceBundlesPath, "icon");
    const iconBundles = exists(iconRoot) ? fs.readdirSync(iconRoot) : [];
    const sDirs = top.filter((e) => e.isDirectory() && /^s_[0-9a-f]{2}$/.test(e.name)).map((e) => e.name);
    deviceBundles = {
      topEntries: top.length,
      topDirs: top.filter((e) => e.isDirectory()).length,
      sceneSubDirs,
      sceneFiles: scanScene ? scanScene.count : 0,
      sceneScanTruncated: scanScene ? scanScene.truncated : false,
      npcEntries: npcItems,
      iconBundles: iconBundles.length,
      hashDirs: sDirs.length,
    };
  } catch (e) {
    deviceBundles = { error: String(e && e.message).slice(0, 120) };
  }
}

/* ------------------------------------------------------------------ */
/* 9. 输出                                                             */
/* ------------------------------------------------------------------ */

const report = {
  manifest: {
    path: "assets/3d/data/models/manifest.json",
    count: manifest.count ?? modelNames.length,
    indexed: modelNames.length,
    totalVerts: manifest.totalVerts,
    totalTris: manifest.totalTris,
    totalBytes: manifest.totalBytes,
    missingModelJs,
    strayModelFiles,
  },
  modelCategories: CAT_ORDER.map((k) => ({
    key: k,
    label: CAT_LABEL[k],
    count: modelCats[k].count,
    verts: modelCats[k].verts,
    tris: modelCats[k].tris,
    bytes: modelCats[k].bytes,
    sample: modelCats[k].names.slice(0, 10),
  })),
  recyclables: {
    total: Object.keys(recyclables).length,
    iconFiles: iconFiles.size,
    withIcon: recHave.length,
    withoutIconField: recNoField.length,
    iconFieldFileMissing: recMissingFile.length,
    withoutIconNames: recNoField,
    iconFieldFileMissingNames: recMissingFile,
    unreferencedIcons: unusedIcons.length,
    unreferencedSPrefixIcons: unusedSPrefix.length,
    unreferencedOtherIcons: unusedIcons.filter((f) => !/^s/.test(f)),
    shopIcons: shopIconsExisting.length,
    matchedRecyclableModels: recyclableModelMatches.length,
    matchedRecyclableNames: recyclableModelMatches.map((x) => x.name),
    examples: recyclableModelMatches.slice(0, 10),
    shopMatchedModels: shopModelMatches.length,
    shopMatchedNames: shopModelMatches.map((x) => x.name),
    shopExamples: shopModelMatches.slice(0, 10),
  },
  monsters: {
    total: monsterNames.length,
    manifestModelMatches: monsterModelMatches.length,
    manifestMatchExamples: monsterModelMatches.slice(0, 10),
    genericMonsterModels,
    wardrobeMonsterRoles,
    wardrobeMonsterWithModels: wardrobeMonsterWithModels.length,
    detailFieldHits: monsterFieldHits,
    iconJsKeys: iconJsKeys.length,
    iconJsRolePortraits: iconJsRoleKeys.length,
    iconJsItemIcons: iconJsItemKeys.length,
    iconJsMonsterIcons: monsterIconJsHits.length,
    iconJsMonsterHits: monsterIconJsHits,
    mapMonsterRefs,
  },
  maps: {
    detailCount: mapRows.length,
    rows: mapRows,
    totalSubs: mapRows.reduce((a, r) => a + r.subs, 0),
    totalMonsterRefs: mapMonsterRefs,
    manifestSceneModels: modelCats.scene.count,
    worldJs: worldStats,
    dataTopImages: dataTopPngs,
    floorFiles,
    floorIds,
    replayMapId: replayMapMatch ? Number(replayMapMatch[1]) : null,
    replayMode: replayModeMatch ? Number(replayModeMatch[1]) : null,
    supportedMapIds,
    mapDetailFieldHits: mapFieldHits,
    coverage: {
      mapsWithScene: worldStats && !worldStats.error ? 1 : 0,
      floorIdsExisting: floorIds.length,
      supportedIds: supportedMapIds.length,
    },
  },
  fog: {
    implemented: fogImplemented,
    ambientKeyword,
    envScan,
    renderScan,
    hits: fogHits,
  },
  audio: {
    soundsJsBytes: soundsBytes,
    keys: soundKeys.length,
    clips: soundKeys.reduce((a, k) => a + clipsOf(k), 0),
    decodedBytes: soundsDecodedBytes,
    keyList: soundKeys,
    categories: audioCatStats,
    uncategorizedKeys: uncategorizedSoundKeys,
    nativeSoundMap: {
      keys: (nativeSoundMap.keys || []).length,
      events: Object.keys(nativeSoundMap.events || {}).length,
    },
    soundsPack: soundsPackIndex
      ? {
          count: soundsPackIndex.count,
          keysCount: soundsPackIndex.keysCount,
          bytes: soundsPackIndex.bytes,
        }
      : null,
    worldAudioFields: worldAudioFieldHits,
    missingCategories: missingAudioCats,
    eventLiberary: {
      soundMapEvents: Object.keys(toolsSoundMap).length,
      uniqueSourceIds: uniqueSourceIds.length,
      wemFiles: wemAll,
      wemNumeric,
      wemSPrefix,
      wemWpPrefix,
      sourceIdsWithWem: sourceIdsWithWem.length,
      sourceIdsWithoutWem: uniqueSourceIds.length - sourceIdsWithWem.length,
      eventsResolved,
      eventsUnresolved: Object.keys(toolsSoundMap).length - eventsResolved,
      categories: eventCats,
    },
  },
  gamex: gamex ? { count: gamex.count, bytes: gamex.bytes, truncated: gamex.truncated, files: gamex.files } : null,
  deviceBundles,
};

if (AS_JSON) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const line = (s = "") => console.log(s);
line("== 视觉/音频资源缺口审计（只读） ==");
line("");
line("【1. 模型库】");
line(`manifest ${fmt(report.manifest.count)} 个 / 目录内模型 js ${fmt(report.manifest.indexed)} 个；缺 js ${missingModelJs.length}，多余 js ${strayModelFiles.length}`);
line(`总体：顶点 ${fmt(report.manifest.totalVerts)} · 三角面 ${fmt(report.manifest.totalTris)} · ${mb(report.manifest.totalBytes)}`);
for (const c of report.modelCategories) {
  line(`- ${c.label}: ${fmt(c.count)} 个 · ${fmt(c.verts)} 顶点 · ${fmt(c.tris)} 三角面 · ${mb(c.bytes)}`);
}
line("");
line("【2. 回收物图标】");
const rr = report.recyclables;
line(`回收物 ${rr.total} 个：有图标且文件存在 ${rr.withIcon}（${pct(rr.withIcon, rr.total)}）· 无 i 字段 ${rr.withoutIconField} · i 指向文件缺失 ${rr.iconFieldFileMissing}`);
line(`icons_items 共 ${rr.iconFiles} 张：回收物引用 ${rr.withIcon} · 商店图标 ${rr.shopIcons} · 其它未引用 ${rr.unreferencedIcons}（s 前缀 ${rr.unreferencedSPrefixIcons}，其余 ${rr.unreferencedOtherIcons.length}）`);
line(`无 i 字段的回收物（${rr.withoutIconNames.length}）：${rr.withoutIconNames.join("、")}`);
line(`关键词可对上现有模型的回收物 ${rr.matchedRecyclableModels} 个，示例：`);
for (const ex of rr.examples) {
  const ms = uniq(ex.matches.map((m) => m.model));
  line(`  ${ex.name} → ${ms.slice(0, 3).join(", ")}${ms.length > 3 ? ` …(+${ms.length - 3})` : ""}`);
}
if (rr.examples.length < 10) line(`  （不足 10 条；商店道具另有 ${rr.shopMatchedModels} 条命中）`);
line(`商店道具关键词命中 ${rr.shopMatchedModels} 个，示例：${rr.shopExamples.map((x) => x.name).slice(0, 10).join("、")}`);
line("");
line("【3. 怪物】");
const mons = report.monsters;
line(`monstersDetail ${mons.total} 只：manifest 直接匹配 3D 模型 ${mons.manifestModelMatches} 只；通用怪物模型名 ${mons.genericMonsterModels.length} 个`);
line(`monstersDetail 里的 icon/model/audio 等字段命中：${Object.keys(mons.detailFieldHits).length ? JSON.stringify(mons.detailFieldHits) : "无"}`);
line(`icons.js 共 ${mons.iconJsKeys} key：角色头像 ${mons.iconJsRolePortraits} · 道具图标 ${mons.iconJsItemIcons} · 怪物图标 ${mons.iconJsMonsterIcons}`);
for (const r of mons.wardrobeMonsterRoles) {
  line(`- wardrobe 非可玩角色 ${r.rid} ${r.name}：clothes ${r.clothes} · 模型 ${r.models.length ? r.models.join(",") : "无"}${r.exactMonster ? "" : r.nearMonster ? "（疑似对应怪物 精绝王后）" : "（不在 monstersDetail）"}`);
}
line(`怪物 3D 模型合计（manifest + wardrobe 复用）：${mons.manifestModelMatches + mons.wardrobeMonsterWithModels} 只；有立绘/图标 0 只`);
line("");
line("【4. 地图】");
const mp = report.maps;
line(`mapsDetail ${mp.detailCount} 张 · 子难度 ${mp.totalSubs} 个 · 怪物引用 ${mp.totalMonsterRefs} 次；manifest 场景/地图模型 ${mp.manifestSceneModels} 个`);
for (const r of mp.rows) line(`- ${r.name} [${r.group}] subs=${r.subs} monsters=${r.monsters}`);
if (mp.worldJs && !mp.worldJs.error) {
  line(`world.js：mode="${mp.worldJs.mode}" · 场景模型 ${mp.worldJs.modelCount}（room ${mp.worldJs.roomModelCount}）· 地形/房间 ${mp.worldJs.terrainModels.join(", ")}`);
  line(`           贴图 ${mp.worldJs.textureCount} · 法线 ${mp.worldJs.normalCount} · terrainUV ${mp.worldJs.terrainUV} · water ${mp.worldJs.waterKeys} · sky ${mp.worldJs.skyKeys} · ${mb(mp.worldJs.bytes)}`);
} else {
  line(`world.js：${mp.worldJs ? mp.worldJs.error || "无" : "不存在"}`);
}
line(`DATA 顶层图片：${mp.dataTopImages.join(", ") || "无"}；floor 图：${mp.floorFiles.join(", ") || "无"}（地图 ${mp.floorIds.join(",") || "-"}）`);
line(`回放样本 map=${mp.replayMapId} mode=${mp.replayMode}；代码支持地图 id：[${mp.supportedMapIds.join(", ")}]`);
line(`覆盖：mapsDetail ${mp.detailCount} 张中，有场景资源 ${mp.coverage.mapsWithScene} 张；floor 图 ${mp.coverage.floorIdsExisting}/${mp.coverage.supportedIds}`);
line(`mapsDetail 的 icon/audio 等字段命中：${Object.keys(mp.mapDetailFieldHits).length ? JSON.stringify(mp.mapDetailFieldHits) : "无"}`);
line("");
line("【5. 雾气/天空/环境光】");
line(`environment.ts 行数 ${envScan.lineCount ?? "-"}；fog/sky 实现：${fogImplemented ? "有" : "无"}；显式 ambient 关键字：${ambientKeyword ? "有" : "无"}`);
for (const f of fogHits) line(`  ${f.label} @ ${f.label.startsWith("fog-init") || f.label === "hemisphere-light" || f.label === "directional-light" || f.label === "surface-jpg" || f.label === "floorMap" ? "render.ts" : "environment.ts"}:${f.line}  ${f.text}`);
line("");
line("【6. 音频】");
const au = report.audio;
line(`sounds.js ${mb(au.soundsJsBytes)}：${au.keys} key / ${au.clips} clip（解码约 ${mb(au.decodedBytes)}）· native/sound_map.json ${au.nativeSoundMap.keys} key / ${au.nativeSoundMap.events} 事件`);
for (const c of au.categories) line(`- ${c.cat}: ${c.present}/${c.keys} key · ${c.clips} clip${c.missingKeys.length ? " · 缺 " + c.missingKeys.join(",") : ""}`);
line(`未归类 key：${au.uncategorizedKeys.length ? au.uncategorizedKeys.join(",") : "无"}`);
if (au.soundsPack) line(`native/sounds_pack.*：${au.soundsPack.count} clip / ${au.soundsPack.keysCount} key / ${au.soundsPack.bytes} 字节（现有 22 key 的打包）`);
line(`czr_world 音频字段：monstersDetail=${au.worldAudioFields.monstersDetail.length} · mapsDetail=${au.worldAudioFields.mapsDetail.length}`);
const ev = au.eventLiberary;
line(`事件库：tools/sound_map.json ${ev.soundMapEvents} 事件 / ${ev.uniqueSourceIds} sourceID；wem_media ${ev.wemFiles} 个（数字 ${ev.wemNumeric} + s_ ${ev.wemSPrefix} + wp_ ${ev.wemWpPrefix}）`);
line(`          事件已对上 wem：${ev.eventsResolved}/${ev.soundMapEvents}（${pct(ev.eventsResolved, ev.soundMapEvents)}）；sourceID 有 wem：${ev.sourceIdsWithWem}/${ev.uniqueSourceIds}（${pct(ev.sourceIdsWithWem, ev.uniqueSourceIds)}）`);
for (const c of ev.categories) line(`  ${c.cat}: 事件 ${c.events} · 有 wem ${c.resolved} · 例 ${c.examples.join(" / ")}`);
line("明显缺的类别：");
for (const c of au.missingCategories) {
  line(`- ${c.cat}：sounds.js 0 key${c.sourceEvents ? `；可用事件源 ${c.sourceEvents.resolved}/${c.sourceEvents.events}` : ""}`);
}
line("");
line("【7. /tmp/gamex 新拆包目录】");
if (!report.gamex) line("不存在");
else {
  line(`${report.gamex.count} 个文件 · ${mb(report.gamex.bytes)}${report.gamex.truncated ? "（列表已截断）" : ""}`);
  for (const f of report.gamex.files) line(`  ${f.rel}  ${fmt(f.size)}`);
}
line("");
line("【8. 设备 bundle（只读浅层统计）】");
if (!report.deviceBundles) line("路径不存在");
else if (report.deviceBundles.error) line("扫描失败：" + report.deviceBundles.error);
else {
  const b = report.deviceBundles;
  line(`顶层 ${b.topEntries} 项（目录 ${b.topDirs}）· 哈希分包 s_* ${b.hashDirs} 个 · icon bundle ${b.iconBundles} 个 · npc ${b.npcEntries.length} 项`);
  line(`scene 子目录：${b.sceneSubDirs.join(", ")}；文件 ${b.sceneFiles} 个${b.sceneScanTruncated ? "（截断）" : ""}`);
}
line("");
line("== 审计完成（未写入任何文件） ==");
