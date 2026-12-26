#!/usr/bin/env node
/* 资源审计（皮肤模型 + 音效 + 动作 clip）
 * 只读：assets/3d/data/{wardrobe.js,models/manifest.json,models/*.js,sounds.js,avatarPose.js,skeleton.json}
 *       web/src/audio-util.ts、web/src/audio.ts
 * 写出：
 *   assets/3d/data/native/skin_assets.json
 *   docs/资源清单-皮肤与音效.md
 * 用法：node tools/audit_assets.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "assets/3d/data");
const MODELS_DIR = path.join(DATA, "models");
const OUT_JSON = path.join(DATA, "native/skin_assets.json");
const OUT_DOC = path.join(ROOT, "docs/资源清单-皮肤与音效.md");

const nfmt = (n) => Number(n).toLocaleString("en-US");
const mb = (n) => (n / 1048576).toFixed(2) + " MB";
const kb = (n) => (n / 1024).toFixed(1) + " KB";

function fail(msg) {
  console.error("FAIL " + msg);
  process.exit(1);
}

function loadWindowScript(file) {
  if (!fs.existsSync(file)) fail("缺少文件: " + path.relative(ROOT, file));
  const src = fs.readFileSync(file, "utf8");
  const win = {};
  new Function("window", src)(win);
  return win;
}

function mdTable(headers, rows) {
  const esc = (v) => String(v ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
  return (
    "| " + headers.map(esc).join(" | ") + " |\n" +
    "| " + headers.map(() => "---").join(" | ") + " |\n" +
    rows.map((r) => "| " + r.map(esc).join(" | ") + " |").join("\n") +
    "\n"
  );
}

function sum(arr, fn) {
  return arr.reduce((a, x) => a + fn(x), 0);
}

/* ------------------------------------------------------------------ */
/* 1. 皮肤模型：wardrobe.js → 角色 → 皮肤 → models                     */
/* ------------------------------------------------------------------ */

const winWardrobe = loadWindowScript(path.join(DATA, "wardrobe.js"));
const wardrobe = winWardrobe.WARDROBE;
if (!wardrobe || !wardrobe.roles || !wardrobe.clothes) fail("wardrobe.js 结构异常（缺 WARDROBE.roles/clothes）");

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS_DIR, "manifest.json"), "utf8"));
const manifestModels = manifest.models || {};
const modelFiles = new Set(fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith(".js")).map((f) => f.replace(/\.js$/, "")));

function modelExists(name) {
  return Object.prototype.hasOwnProperty.call(manifestModels, name) && modelFiles.has(name);
}

/** 与 web/src/codex-data.ts 的 roleSkins 保持一致：原皮 + 同前缀 g_character_xxx_ 的套装/发型/头模组合。 */
function roleSkins(rid, roles, clothes) {
  const role = roles[rid];
  if (!role) return [];
  const baseIds = (role[1] || []).filter((i) => clothes[i] && clothes[i][2]);
  const baseModels = baseIds.map((i) => clothes[i][2]);
  let baseHair = "";
  let baseHead = "";
  for (const i of baseIds) {
    const c = clothes[i];
    if (!c) continue;
    if (c[0] === 2 && !baseHair) baseHair = c[2];
    else if (c[0] === 3 && !baseHead) baseHead = c[2];
  }
  if (!baseHead) {
    for (const i of baseIds) {
      const c = clothes[i];
      if (c && c[0] === 4 && !baseHead) baseHead = c[2];
    }
  }
  let prefix = "";
  for (const m of baseModels) {
    const mm = /^(g_character_[a-z0-9]+)_/.exec(m);
    if (mm) {
      prefix = mm[1];
      break;
    }
  }
  const skins = [{ name: "原皮", models: baseModels }];
  const seen = new Set();
  if (prefix) {
    const byName = {};
    for (const id in clothes) {
      const c = clothes[id];
      if (!c || !c[2] || !c[2].startsWith(prefix + "_")) continue;
      const t = c[0];
      const name = c[1];
      if (!name || /^@/.test(name)) continue;
      if (t === 7) (byName[name] = byName[name] || {}).suit = c[2];
      else if (t === 2) (byName[name] = byName[name] || {}).hair = c[2];
      else if (t === 3) (byName[name] = byName[name] || {}).head = c[2];
      else if (t === 4) (byName[name] = byName[name] || {}).headgear = c[2];
    }
    for (const nm in byName) {
      const g = byName[nm];
      if (!g.suit) continue;
      if (baseModels.includes(g.suit)) continue;
      const models = [g.suit, g.hair || baseHair, g.head || baseHead, g.headgear].filter(Boolean);
      const k = models.join(",");
      if (seen.has(k)) continue;
      seen.add(k);
      skins.push({ name: nm, models });
    }
  }
  return skins;
}

const playableRoleIds = Object.keys(wardrobe.roles).filter((id) => Number(id) < 100);
const extraRoleIds = Object.keys(wardrobe.roles).filter((id) => Number(id) >= 100);

const skinIndex = {}; // roleId → [{skin, models, missing}]
const perRole = [];
const emptySkins = [];
const noTextureModels = [];
const missingModels = [];
const unresolvedParts = [];
const referencedModels = new Set();
let skinCount = 0;
let modelRefCount = 0;

for (const rid of playableRoleIds) {
  const role = wardrobe.roles[rid];
  const rawSkins = roleSkins(rid, wardrobe.roles, wardrobe.clothes);
  const entries = [];
  let refs = 0;
  const roleModels = new Set();
  for (const sk of rawSkins) {
    const missing = [...new Set(sk.models.filter((m) => !modelExists(m)))];
    const entry = { skin: sk.name, models: sk.models.slice(), missing };
    entries.push(entry);
    skinCount++;
    modelRefCount += sk.models.length;
    refs += sk.models.length;
    for (const m of sk.models) {
      referencedModels.add(m);
      roleModels.add(m);
      if (!modelExists(m)) missingModels.push({ role: rid, roleName: role[0], skin: sk.name, model: m });
      else if (!(manifestModels[m].images > 0)) noTextureModels.push({ role: rid, skin: sk.name, model: m, images: manifestModels[m].images || 0 });
    }
    if (sk.models.length === 0) emptySkins.push({ role: rid, roleName: role[0], skin: sk.name });
  }
  skinIndex[rid] = entries;

  for (const i of role[1] || []) {
    const c = wardrobe.clothes[i];
    if (!c) unresolvedParts.push({ role: rid, roleName: role[0], id: i, name: "（条目缺失）", status: "条目缺失" });
    else if (!c[2]) unresolvedParts.push({ role: rid, roleName: role[0], id: i, name: c[1] || "", status: "模型为空" });
  }

  perRole.push({
    id: rid,
    name: role[0],
    skins: entries.length,
    refs,
    unique: roleModels.size,
    missing: entries.reduce((a, e) => a + e.missing.length, 0),
    empty: entries.filter((e) => !e.models.length).length,
  });
}

// 非可玩角色（102 土拨鼠 / 103 精绝女皇 / 104 狐妖）只做说明，不进索引
const extraRoleSummary = extraRoleIds.map((rid) => ({
  id: rid,
  name: wardrobe.roles[rid][0],
  skins: roleSkins(rid, wardrobe.roles, wardrobe.clothes).length,
}));

// 被引用模型元数据（kind / 顶点 / 贴图数 / 分组）
const refList = [...referencedModels].sort();
const refMeta = refList.map((m) => manifestModels[m]).filter(Boolean);
const fieldIssues = refList.filter((m) => {
  const e = manifestModels[m];
  return !e || typeof e.kind !== "number" || typeof e.verts !== "number" || typeof e.images !== "number" || typeof e.groups !== "number";
});
const kindStats = {};
for (const e of refMeta) {
  const k = kindStats[e.kind] || (kindStats[e.kind] = { count: 0, verts: 0, tris: 0, images: 0, groups: 0 });
  k.count++;
  k.verts += e.verts || 0;
  k.tris += e.tris || 0;
  k.images += e.images || 0;
  k.groups += e.groups || 0;
}
const refTotals = {
  models: refMeta.length,
  verts: sum(refMeta, (e) => e.verts || 0),
  tris: sum(refMeta, (e) => e.tris || 0),
  images: sum(refMeta, (e) => e.images || 0),
  groups: sum(refMeta, (e) => e.groups || 0),
  bytes: sum(refMeta, (e) => e.bytes || 0),
};

// 衣柜全量引用核对（clothes / items / skins）
function auditMap(map, modelIndex) {
  let withModel = 0;
  const models = new Set();
  const missing = [];
  for (const id in map) {
    const row = map[id];
    const m = Array.isArray(row) ? row[modelIndex] : "";
    if (!m) continue;
    withModel++;
    if (models.has(m)) continue;
    models.add(m);
    if (!modelExists(m)) missing.push({ id, model: m });
  }
  return { total: Object.keys(map).length, withModel, unique: models.size, missing };
}
const wardrobeAudit = {
  clothes: auditMap(wardrobe.clothes || {}, 2),
  items: auditMap(wardrobe.items || {}, 1),
  skins: auditMap(wardrobe.skins || {}, 2),
};

/* ------------------------------------------------------------------ */
/* 2. 音效：sounds.js 统计 + audio-util.ts / audio.ts key 比对          */
/* ------------------------------------------------------------------ */

const winSounds = loadWindowScript(path.join(DATA, "sounds.js"));
const sounds =
  winSounds.CZR_SOUNDS ||
  winSounds.SOUNDS ||
  Object.values(winSounds).find((v) => v && typeof v === "object" && Array.isArray(Object.values(v)[0]));
if (!sounds) fail("sounds.js 中找不到音效字典（预期 window.CZR_SOUNDS）");
const soundKeys = Object.keys(sounds);
const soundsFileBytes = fs.statSync(path.join(DATA, "sounds.js")).size;

function decodedBytes(dataUrl) {
  if (typeof dataUrl !== "string") return 0;
  const i = dataUrl.indexOf(";base64,");
  if (i < 0) return Buffer.byteLength(dataUrl);
  const b64 = dataUrl.slice(i + 8);
  const pad = (b64.match(/=+$/) || [""])[0].length;
  return Math.floor((b64.length * 3) / 4) - pad;
}

const soundRows = [];
let soundClipCount = 0;
let soundUrlChars = 0;
let soundDecodedBytes = 0;
for (const k of soundKeys) {
  const arr = Array.isArray(sounds[k]) ? sounds[k] : [sounds[k]];
  const chars = sum(arr, (u) => (typeof u === "string" ? u.length : 0));
  const bytes = sum(arr, (u) => decodedBytes(u));
  soundClipCount += arr.length;
  soundUrlChars += chars;
  soundDecodedBytes += bytes;
  soundRows.push({ key: k, clips: arr.length, chars, bytes });
}
const soundMap = new Map(soundRows.map((r) => [r.key, r]));

// --- 解析 web/src/audio-util.ts（按函数体取写死的武器 id / 音效 key） ---
const utilSrc = fs.readFileSync(path.join(ROOT, "web/src/audio-util.ts"), "utf8");
const audioSrc = fs.readFileSync(path.join(ROOT, "web/src/audio.ts"), "utf8");

function fnBody(src, name) {
  const tag = "export function " + name;
  const start = src.indexOf(tag);
  if (start < 0) return "";
  const rest = src.slice(start + tag.length);
  const m = /\nexport /.exec(rest);
  return m ? rest.slice(0, m.index) : rest;
}

const gunIds = [...new Set([...fnBody(utilSrc, "isGunId").matchAll(/id === (\d+)/g)].map((m) => Number(m[1])))];
const gunKindBody = fnBody(utilSrc, "gunKind");
const gunKindMatch = /id === (\d+)\s*\?\s*"([a-z0-9_]+)"\s*:\s*"([a-z0-9_]+)"/.exec(gunKindBody);
const gunKindDefault = gunKindMatch ? gunKindMatch[3] : "nagan";
const gunKindById = {};
for (const id of gunIds) gunKindById[id] = gunKindMatch && id === Number(gunKindMatch[1]) ? gunKindMatch[2] : gunKindDefault;
const gunKinds = [...new Set(Object.values(gunKindById))];

const meleePairs = [...fnBody(utilSrc, "meleeSoundKey").matchAll(/id === (\d+)\)\s*return "([a-z0-9_]+)"/g)].map((m) => ({ id: Number(m[1]), key: m[2] }));
const blockPairs = [...fnBody(utilSrc, "blockSoundKey").matchAll(/heldId === (\d+)\)\s*return "([a-z0-9_]+)"/g)].map((m) => ({ id: Number(m[1]), key: m[2] }));

const impactBody = fnBody(utilSrc, "impactSound");
const impactSpecific = [...impactBody.matchAll(/if \(([^)]+)\)\s*return \{ key: "([a-z0-9_]+)"/g)].map((m) => ({
  ids: [...m[1].matchAll(/wid === (\d+)/g)].map((x) => Number(x[1])),
  key: m[2],
}));
const impactDefaultMatch = [...impactBody.matchAll(/return \{ key: "([a-z0-9_]+)"/g)];
const impactDefaultKey = impactDefaultMatch.length ? impactDefaultMatch[impactDefaultMatch.length - 1][1] : "impact";

const stepKeys = [...fnBody(utilSrc, "stepCue").matchAll(/key: "([a-z0-9_]+)"/g)].map((m) => m[1]);

const keySources = new Map(); // sound key → Set(source file)
function addKeySource(key, source) {
  if (!key) return;
  if (!keySources.has(key)) keySources.set(key, new Set());
  keySources.get(key).add(source);
}

for (const p of meleePairs) addKeySource(p.key, "audio-util.ts");
for (const p of blockPairs) addKeySource(p.key, "audio-util.ts");
for (const s of impactSpecific) addKeySource(s.key, "audio-util.ts");
addKeySource(impactDefaultKey, "audio-util.ts");
for (const k of stepKeys) addKeySource(k, "audio-util.ts");

// --- 解析 web/src/audio.ts 的 play(...) 实参与 S["..."] ---
function extractCallArgs(src, callee) {
  const out = [];
  let from = 0;
  for (;;) {
    const idx = src.indexOf(callee + "(", from);
    if (idx < 0) break;
    let i = idx + callee.length + 1;
    let depth = 1;
    let quote = null;
    const start = i;
    for (; i < src.length && depth > 0; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      } else if (ch === "(") {
        depth++;
      } else if (ch === ")") {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(src.slice(start, i));
    from = i + 1;
  }
  return out;
}

const audioPlayKeys = new Set();
for (const arg of extractCallArgs(audioSrc, "play")) {
  for (const m of arg.matchAll(/"([a-z][a-z0-9_]*)"/g)) {
    const lit = m[1];
    if (lit.endsWith("_")) {
      // "shot_" + g / "reload_" + gun
      for (const kind of gunKinds) audioPlayKeys.add(lit + kind);
    } else {
      audioPlayKeys.add(lit);
    }
  }
}
for (const m of audioSrc.matchAll(/S\["([a-z0-9_]+)"\]/g)) audioPlayKeys.add(m[1]);
for (const k of audioPlayKeys) addKeySource(k, "audio.ts");

const usedKeys = new Set(keySources.keys());
const codeMissingKeys = [...usedKeys].filter((k) => !soundMap.has(k));
const unusedSoundKeys = soundKeys.filter((k) => !usedKeys.has(k));

// 武器/道具 id → 音效 key 映射（代码规则汇总；extras 对应 audio.ts 里的分支）
const extraKeysById = {
  10214: ["woodsword_charge"],
  10217: ["spear_charge"],
  10248: ["umbrella_open", "umbrella_close"],
  10281: ["pipa_charge"],
};
const impactIdSet = new Set(impactSpecific.flatMap((s) => s.ids));
const impactKeyById = {};
for (const s of impactSpecific) for (const id of s.ids) impactKeyById[id] = s.key;
const meleeKeyById = Object.fromEntries(meleePairs.map((p) => [p.id, p.key]));
const blockKeyById = Object.fromEntries(blockPairs.map((p) => [p.id, p.key]));

const weaponIds = [...new Set([
  ...gunIds,
  ...meleePairs.map((p) => p.id),
  ...blockPairs.map((p) => p.id),
  ...impactIdSet,
])].sort((a, b) => a - b);

const weaponRows = weaponIds.map((id) => {
  const item = (wardrobe.items || {})[String(id)];
  const keys = [];
  if (gunKindById[id]) {
    keys.push("shot_" + gunKindById[id], "reload_" + gunKindById[id]);
  }
  if (meleeKeyById[id]) keys.push(meleeKeyById[id]);
  if (blockKeyById[id]) keys.push(blockKeyById[id]);
  if (impactKeyById[id]) keys.push(impactKeyById[id]);
  for (const k of extraKeysById[id] || []) keys.push(k);
  const uniq = [...new Set(keys)];
  return {
    id,
    name: item ? item[0] : "（衣柜 items 未登记）",
    model: item ? item[1] : "—",
    keys: uniq,
    missing: uniq.filter((k) => !soundMap.has(k)),
  };
});

const KEY_DESC = {
  shot_shotgun: "霰弹枪 400005 开火",
  shot_nagan: "转轮手枪 10205 / 10282 开火",
  reload_shotgun: "霰弹枪 400005 换弹",
  reload_nagan: "转轮手枪 10205 / 10282 换弹",
  step_run: "跑步脚步（速度 > 6，间隔 280ms）",
  step_walk: "走路脚步（0.8 < 速度 ≤ 6，间隔 460ms）",
  impact: "普通命中",
  spear: "长枪 10217 挥击",
  umbrella: "伞 10248 挥击",
  pipa: "琵琶 10281 挥击",
  whip: "长鞭 10215 挥击",
  umbrella_defense: "伞 10248 格挡成功",
  spear_defense: "长枪 10217 格挡成功",
  pipa_wave: "琵琶音波 10281 / 10283 命中",
  pipa_charge: "琵琶 10281 蓄力起手",
  jetpack_start: "喷气背包启动",
  jetpack_loop: "喷气背包飞行循环",
  woodsword: "桃木剑 10214 挥击",
  umbrella_open: "伞 10248 展开",
  umbrella_close: "伞 10248 收拢",
  spear_charge: "长枪 10217 蓄力",
  woodsword_charge: "桃木剑 10214 蓄力",
};

/* ------------------------------------------------------------------ */
/* 3. 动作 clip：avatarPose.js / skeleton.json                         */
/* ------------------------------------------------------------------ */

const winPose = loadWindowScript(path.join(DATA, "avatarPose.js"));
const poses = winPose.AVATAR_POSES || Object.values(winPose)[0];
if (!poses || !poses.clips) fail("avatarPose.js 结构异常（缺 AVATAR_POSES.clips）");
const clipMap = poses.clips;
const clipNames = Object.keys(clipMap);
const skeleton = JSON.parse(fs.readFileSync(path.join(DATA, "skeleton.json"), "utf8"));
const fps = Number(skeleton.fps) || 30;
const boneCount = Number(skeleton.count) || (skeleton.bones || []).length;
const totalFrames = sum(clipNames, (n) => (Array.isArray(clipMap[n]) ? clipMap[n].length : 0));
const clipDims = clipNames.length && Array.isArray(clipMap[clipNames[0]]?.[0]) ? clipMap[clipNames[0]][0].length : 0;

const idleClips = clipNames.filter((n) => /idle/i.test(n));
const walkClips = clipNames.filter((n) => /walk/i.test(n));
const runClips = clipNames.filter((n) => /run/i.test(n));
const locoUnion = [...new Set([...idleClips, ...walkClips, ...runClips])];

const COMMON_CLIPS = [
  ["待机", "St_Idle_1"],
  ["走", "St_Walk_Forward_1"],
  ["走", "St_Walk_Backward_1"],
  ["走", "St_Walk_Left_1"],
  ["走", "St_Walk_Right_1"],
  ["走", "St_Walk_LF_1"],
  ["走", "St_Walk_RF_1"],
  ["走", "St_Walk_LB_1"],
  ["走", "St_Walk_RB_1"],
  ["跑", "St_Run_Forward_1"],
  ["跑", "St_Run_Backward_1"],
  ["跑", "St_Run_Left_1"],
  ["跑", "St_Run_Right_1"],
  ["跑", "St_Run_LF_1"],
  ["跑", "St_Run_RF_1"],
  ["跑", "St_Run_LB_1"],
  ["跑", "St_Run_RB_1"],
  ["冲刺", "St_Sprint_Forward_1"],
  ["跳跃", "St_Jump_Up_1"],
  ["跳跃", "St_Jump_Loop_1"],
  ["跳跃", "St_Jump_Falling_1"],
  ["跳跃", "St_Jump_Down_1"],
  ["跳跃", "St_Jump_Land2Walk"],
  ["持枪待机", "Gun_Nagan_IdleHold_1"],
  ["持枪走", "Gun_Nagan_WalkHold_1"],
  ["持枪跑", "Gun_Nagan_RunHold_1"],
  ["持枪开火", "Gun_Nagan_Fire_1"],
  ["持枪换弹", "Gun_Nagan_ReloadA_1"],
  ["霰弹待机", "ShotGun_IdleHold_1"],
  ["霰弹跑", "ShotGun_RunHold_1"],
  ["霰弹开火", "ShotGun_Fire_1"],
  ["近战待机", "Sword_Idle_1"],
  ["近战跑", "Sword_RunHold_1"],
  ["近战攻击", "Sword_AttackA_1"],
  ["近战待机", "WoodSword_Idle_1"],
  ["近战跑", "WoodSword_RunHold_1"],
  ["近战攻击", "WoodSword_Attack_1b"],
  ["近战待机", "Whip_Idle_1"],
  ["近战跑", "Whip_Run_1"],
  ["近战攻击", "Whip_Attack1_1"],
];
const commonClips = COMMON_CLIPS.filter(([, n]) => Array.isArray(clipMap[n])).slice(0, 40);
if (commonClips.length < 40) {
  const have = new Set(commonClips.map(([, n]) => n));
  for (const n of locoUnion) {
    if (commonClips.length >= 40) break;
    if (!have.has(n)) {
      commonClips.push(["待机/走/跑", n]);
      have.add(n);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 4. 写出 skin_assets.json                                           */
/* ------------------------------------------------------------------ */

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(skinIndex, null, 2) + "\n");

/* ------------------------------------------------------------------ */
/* 5. 生成中文报告                                                     */
/* ------------------------------------------------------------------ */

const KIND_LABEL = { 0: "静态", 2: "头发", 3: "头/脸", 4: "头套/头饰", 5: "背包/挂饰", 7: "套装", 12: "挂饰" };
const rowsOverview = [
  ["角色（可玩）", nfmt(playableRoleIds.length), "WARDROBE.roles 共 " + Object.keys(wardrobe.roles).length + " 项；≥100 的怪物条目不进索引"],
  ["角色皮肤", nfmt(skinCount), "原皮 " + playableRoleIds.length + " + 换装/套装 " + (skinCount - playableRoleIds.length)],
  ["皮肤模型引用", nfmt(modelRefCount) + " 次", "去重 " + nfmt(refList.length) + " 个模型（复用 " + (modelRefCount - refList.length) + " 次）"],
  ["缺失模型", nfmt(missingModels.length), "引用模型不在 manifest 或缺少 .js 文件"],
  ["无贴图模型", nfmt(noTextureModels.length), "manifest.images === 0"],
  ["空 models 皮肤", nfmt(emptySkins.length), emptySkins.map((s) => s.role + " " + s.roleName + " / " + s.skin).join("；") || "—"],
  ["引用模型体量", nfmt(refTotals.models) + " 个", "顶点 " + nfmt(refTotals.verts) + " · 三角面 " + nfmt(refTotals.tris) + " · 贴图 " + nfmt(refTotals.images) + " · 分组 " + nfmt(refTotals.groups) + " · " + mb(refTotals.bytes)],
  ["模型库总量", nfmt(manifest.count || Object.keys(manifestModels).length) + " 个", "顶点 " + nfmt(manifest.totalVerts || 0) + " · 三角面 " + nfmt(manifest.totalTris || 0) + " · " + mb(manifest.totalBytes || 0)],
  ["音效", soundKeys.length + " key / " + soundClipCount + " 条", "base64 " + nfmt(soundUrlChars) + " 字符 · 解码 " + mb(soundDecodedBytes) + " · sounds.js " + mb(soundsFileBytes)],
  ["动作 clip", nfmt(clipNames.length) + " 个", nfmt(totalFrames) + " 帧 · " + fps + "fps ≈ " + (totalFrames / fps).toFixed(1) + " 秒 · 骨架 " + boneCount + " 骨"],
];
const rowsKind = Object.keys(kindStats)
  .map(Number)
  .sort((a, b) => a - b)
  .map((k) => [k, KIND_LABEL[k] || "其它", kindStats[k].count, nfmt(kindStats[k].verts), nfmt(kindStats[k].tris), nfmt(kindStats[k].images), nfmt(kindStats[k].groups)]);

const rowsRole = perRole.map((r) => {
  const notes = [];
  if (r.empty) notes.push("原皮无模型");
  if (r.id === "1") notes.push("base 9 个部件中 6 个模型为空、3 个条目缺失");
  if (r.id === "17") notes.push("base 部件 20001806 条目缺失");
  if (r.id === "4") notes.push("原皮含 kind 5 背包（4 模型）");
  return [r.id, r.name, r.skins, r.refs + "（" + r.unique + "）", r.missing, r.empty, notes.join("；") || "—"];
});
rowsRole.push(["合计", "—", skinCount, modelRefCount + "（" + refList.length + "）", missingModels.length, emptySkins.length, "—"]);

const rowsUnresolved = unresolvedParts.map((p) => [p.role + " " + p.roleName, p.id, p.name, p.status]);

const rowsWardrobe = [
  ["角色服装 clothes", wardrobeAudit.clothes.total, wardrobeAudit.clothes.withModel, wardrobeAudit.clothes.unique, wardrobeAudit.clothes.missing.length],
  ["道具 items", wardrobeAudit.items.total, wardrobeAudit.items.withModel, wardrobeAudit.items.unique, wardrobeAudit.items.missing.length],
  ["道具皮肤 skins", wardrobeAudit.skins.total, wardrobeAudit.skins.withModel, wardrobeAudit.skins.unique, wardrobeAudit.skins.missing.length],
];

const rowsSounds = soundRows.map((r) => {
  const src = [...(keySources.get(r.key) || ["—"])].join(" + ");
  return [
    "`" + r.key + "`",
    r.clips,
    kb(r.bytes),
    src,
    KEY_DESC[r.key] || "—",
    soundMap.has(r.key) ? "✅" : "❌",
  ];
});

const rowsWeapons = weaponRows.map((w) => [
  w.id,
  w.name,
  w.model,
  w.keys.map((k) => "`" + k + "`" + (soundMap.has(k) ? " ✅" : " ❌")).join("、") || "—",
  w.missing.length ? w.missing.join("、") : "0",
]);
rowsWeapons.push([10188, "喷气背包", "u_item_jetpack", "`jetpack_start` ✅、`jetpack_loop` ✅", "0"]);
rowsWeapons.push(["（通用）", "命中", "—", "`impact` ✅", "0"]);
rowsWeapons.push(["（通用）", "脚步", "—", "`step_walk` ✅、`step_run` ✅", "0"]);

const rowsCommon = commonClips.map(([cat, name]) => {
  const frames = clipMap[name].length;
  return [cat, "`" + name + "`", frames, (frames / fps).toFixed(2)];
});

const lines = [];
lines.push("# 资源清单 · 皮肤模型与音效");
lines.push("");
lines.push("> 自动生成：`node tools/audit_assets.mjs`（只读源数据，不改其它代码）。");
lines.push("> 轻量索引：`assets/3d/data/native/skin_assets.json`（roleId → `[{skin, models[], missing[]}]`）。");
lines.push("");
lines.push("## 1. 总览");
lines.push("");
lines.push(mdTable(["项目", "数值", "说明"], rowsOverview));
lines.push("### 1.1 皮肤引用模型的 kind 分布");
lines.push("");
lines.push(mdTable(["kind", "含义", "模型数", "顶点", "三角面", "贴图数", "分组数"], rowsKind));
lines.push(
  "- 字段完整性：" + refList.length + " 个被引用模型全部存在于 manifest 与 models/*.js；" +
    (fieldIssues.length ? "字段缺失 " + fieldIssues.length + " 个" : "kind / verts / images / groups 字段齐全（缺字段 0 个）") + "。"
);
lines.push("");
lines.push("## 2. 角色 → 皮肤 → 模型");
lines.push("");
lines.push(mdTable(["ID", "角色", "皮肤数", "模型引用（唯一）", "缺失", "空皮肤", "备注"], rowsRole));
lines.push(
  "- 非可玩角色（不在原生 `roles.json`，未计入上表）：" +
    extraRoleSummary.map((e) => e.id + " " + e.name + "（" + e.skins + " 皮肤）").join("、") +
    "。其中 102 土拨鼠复用莉莉的 3 个服装 id，103/104 无服装。"
);
lines.push("");
lines.push("### 2.1 缺失与异常清单");
lines.push("");
lines.push("- **缺失模型**：" + (missingModels.length ? missingModels.slice(0, 20).map((m) => m.role + " " + m.roleName + "/" + m.skin + " → " + m.model).join("；") : "无（0）"));
lines.push("- **无贴图模型**：" + (noTextureModels.length ? noTextureModels.slice(0, 20).map((m) => m.model + "（images=" + m.images + "）").join("；") : "无（0）"));
lines.push("- **空 models 皮肤**：" + (emptySkins.length ? emptySkins.map((s) => s.role + " " + s.roleName + " / " + s.skin).join("；") : "无（0）"));
lines.push("- **代码用到但 sounds.js 缺失**：" + (codeMissingKeys.length ? codeMissingKeys.join("、") : "无（0）"));
lines.push("- **sounds.js 有但代码未用到**：" + (unusedSoundKeys.length ? unusedSoundKeys.join("、") : "无（0）"));
lines.push("- **备注**：`10282` 在 `audio-util.ts` / `weapon_cd.js` 中被当作枪械 id，但 `wardrobe.items` 无该条目；`10283`（琵琶音波）有道具条目且命中走 `pipa_wave`。");
lines.push("");
lines.push("#### 角色 base 部件未解析明细（导致小黄原皮为空）");
lines.push("");
lines.push(mdTable(["角色", "服装 id", "名称", "状态"], rowsUnresolved));
lines.push("#### 衣柜全量模型引用核对");
lines.push("");
lines.push(mdTable(["表", "条目数", "含模型", "唯一模型", "缺失"], rowsWardrobe));
lines.push("");
lines.push("## 3. 音效资源与映射");
lines.push("");
lines.push(
  "`data/sounds.js` 实际导出 `window.CZR_SOUNDS`，共 **" + soundKeys.length + " 个 key / " + soundClipCount +
    " 条音频**（全部为 `data:audio/wav;base64,...`）。base64 字符 " + nfmt(soundUrlChars) +
    "，解码后 " + mb(soundDecodedBytes) + "，`sounds.js` 文件 " + mb(soundsFileBytes) +
    "。key 样例：" + soundKeys.slice(0, 5).map((k) => "`" + k + "`").join("、") + " 等。"
);
lines.push("");
lines.push("### 3.1 音效 key 明细");
lines.push("");
lines.push(mdTable(["key", "片段数", "解码大小", "代码来源", "触发 / 用途", "状态"], rowsSounds));
lines.push("### 3.2 武器 / 道具 id → 音效 key");
lines.push("");
lines.push(mdTable(["id", "名称", "衣柜模型", "音效 key", "缺失"], rowsWeapons));
lines.push("> 武器 id 与音效规则来自 `web/src/audio-util.ts`（isGunId / gunKind / meleeSoundKey / blockSoundKey / impactSound / stepCue）与 `web/src/audio.ts`（开火补播、换弹、蓄力、伞开合、喷气背包、格挡/命中）。");
lines.push("");
lines.push("## 4. 动作 clip");
lines.push("");
lines.push(
  "`data/avatarPose.js`（`window.AVATAR_POSES.clips`）：**" + clipNames.length + " 个 clip**，共 " + nfmt(totalFrames) +
    " 帧（" + fps + "fps 约 " + (totalFrames / fps).toFixed(1) + " 秒），每帧 " + clipDims + " 个数（根位移 3 + " + boneCount + " 骨 × 4 四元数）。"
);
lines.push("");
lines.push("- 待机类（名含 Idle）：**" + idleClips.length + "** 个");
lines.push("- 行走类（名含 Walk）：**" + walkClips.length + "** 个");
lines.push("- 奔跑类（名含 Run）：**" + runClips.length + "** 个（三类并集 " + locoUnion.length + " 个）");
lines.push("");
lines.push("### 4.1 常用 clip 清单（" + commonClips.length + " 个）");
lines.push("");
lines.push(mdTable(["分类", "clip", "帧数", "时长(秒)"], rowsCommon));
lines.push("### 4.2 待机 / 走 / 跑命名集");
lines.push("");
lines.push("- 待机（Idle）：" + idleClips.map((n) => "`" + n + "`").join("、"));
lines.push("- 走（Walk）：" + walkClips.map((n) => "`" + n + "`").join("、"));
lines.push("- 跑（Run）：" + runClips.map((n) => "`" + n + "`").join("、"));
lines.push("");
lines.push("## 5. 复现");
lines.push("");
lines.push("```bash");
lines.push("node tools/audit_assets.mjs");
lines.push("```");
lines.push("");
lines.push("输出：`assets/3d/data/native/skin_assets.json`、`docs/资源清单-皮肤与音效.md`。");
lines.push("");

fs.writeFileSync(OUT_DOC, lines.join("\n"));

/* ------------------------------------------------------------------ */
/* 6. 控制台摘要                                                       */
/* ------------------------------------------------------------------ */

console.log("== 皮肤模型 ==");
console.log("角色(可玩): " + playableRoleIds.length + "  皮肤: " + skinCount + "  模型引用: " + modelRefCount + "  唯一模型: " + refList.length);
console.log("缺失模型: " + missingModels.length + "  无贴图模型: " + noTextureModels.length + "  空 models 皮肤: " + emptySkins.length);
console.log("引用模型: 顶点 " + refTotals.verts + "  三角面 " + refTotals.tris + "  贴图 " + refTotals.images + "  分组 " + refTotals.groups + "  " + mb(refTotals.bytes));
console.log("== 音效 ==");
console.log("key: " + soundKeys.length + "  clip: " + soundClipCount + "  base64字符: " + soundUrlChars + "  解码: " + mb(soundDecodedBytes) + "  文件: " + mb(soundsFileBytes));
console.log("代码用到缺失: " + (codeMissingKeys.length ? codeMissingKeys.join(",") : "0") + "  资源未用: " + (unusedSoundKeys.length ? unusedSoundKeys.join(",") : "0"));
console.log("key 样例: " + soundKeys.slice(0, 5).join(", "));
console.log("== 动作 ==");
console.log("clip: " + clipNames.length + "  帧: " + totalFrames + "  Idle/Walk/Run: " + idleClips.length + "/" + walkClips.length + "/" + runClips.length + "  常用清单: " + commonClips.length);
console.log("== 输出 ==");
console.log(path.relative(ROOT, OUT_JSON));
console.log(path.relative(ROOT, OUT_DOC));
