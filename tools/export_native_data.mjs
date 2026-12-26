#!/usr/bin/env node
/* ============================================================================
 * 资料库（codex）原生化数据导出
 * 用法：node tools/export_native_data.mjs
 * 读取 assets/3d/data/{wardrobe,skills,icons}.js（new Function 注入 window 求值），
 * 输出到 assets/3d/data/native/：
 *   roles.json  { roles: [{ id, name, icon?, skins: [{ name, models, base? }], skills: [skillId] }] }
 *   skills.json { skills: { id: { id, n, d, cd, hint, cls, hc, i } } }
 * 角色范围与 web/src/codex-data.ts 的 roleIds() 一致：id < 100 才是角色（≥100 是怪物）。
 * 皮肤枚举逻辑与 roleSkins() 一致：原皮在前，同前缀 g_character_xxx_ 的套装/发型/头饰组合。
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "assets/3d/data");
const OUT_DIR = path.join(DATA_DIR, "native");

function loadWindowVar(file, varName) {
  const full = path.join(DATA_DIR, file);
  if (!fs.existsSync(full)) throw new Error("找不到数据文件: " + full);
  const sandbox = {};
  const windowObj = sandbox;
  sandbox.window = windowObj;
  new Function("window", fs.readFileSync(full, "utf8"))(windowObj);
  const value = windowObj[varName];
  if (!value) throw new Error("window." + varName + " 未定义（" + file + "）");
  return value;
}

/** 与 web/src/codex-data.ts 的 roleSkins() 保持同一套枚举规则 */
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
  const skins = [{ name: "原皮", models: baseModels, base: true }];
  const seen = new Set();
  if (prefix) {
    const byName = {};
    for (const id in clothes) {
      const c = clothes[id];
      if (!c || !c[2] || !c[2].startsWith(prefix + "_")) continue;
      const t = c[0];
      const name = c[1];
      if (!name || /^@/.test(name)) continue;
      const g = (byName[name] = byName[name] || {});
      if (t === 7) g.suit = c[2];
      else if (t === 2) g.hair = c[2];
      else if (t === 3) g.head = c[2];
      else if (t === 4) g.headgear = c[2];
    }
    for (const nm in byName) {
      const g = byName[nm];
      if (!g.suit) continue;
      if (baseModels.includes(g.suit)) continue;
      // 缺头发/缺脸模的用原皮补上；头饰(4)单独作为附加件
      const models = [g.suit, g.hair || baseHair, g.head || baseHead, g.headgear].filter(Boolean);
      const k = models.join(",");
      if (seen.has(k)) continue;
      seen.add(k);
      skins.push({ name: nm, models });
    }
  }
  return skins;
}

function main() {
  const wardrobe = loadWindowVar("wardrobe.js", "WARDROBE");
  const skillsData = loadWindowVar("skills.js", "CZR_SKILLS");
  let icons = {};
  try {
    icons = loadWindowVar("icons.js", "ICONS");
  } catch (e) {
    console.warn("[warn] icons.js 读取失败，角色头像留空：" + e.message);
  }
  const rolesMap = wardrobe.roles || {};
  const clothes = wardrobe.clothes || {};
  const skillRoles = (skillsData && skillsData.roles) || {};
  const skillTable = (skillsData && skillsData.skills) || {};

  const roleIds = Object.keys(rolesMap).filter((id) => Number(id) < 100);
  const roles = [];
  const usedSkills = new Set();
  for (const rid of roleIds) {
    const [name, ids] = rolesMap[rid] || [];
    const role = { id: Number(rid), name: String(name || "") };
    if (icons[rid]) role.icon = String(icons[rid]);
    role.skins = roleSkins(rid, rolesMap, clothes);
    const skillIds = (skillRoles[rid] || []).filter((sid) => !!skillTable[String(sid)]);
    role.skills = skillIds.map((sid) => Number(sid));
    for (const sid of role.skills) usedSkills.add(String(sid));
    roles.push(role);
  }

  const skills = {};
  for (const [sid, sk] of Object.entries(skillTable)) {
    const out = { id: Number(sid) };
    for (const k of ["n", "d", "cd", "hint", "cls", "hc", "i"]) {
      if (sk && sk[k] !== undefined) out[k] = sk[k];
    }
    skills[sid] = out;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rolesJson = JSON.stringify({ roles });
  const skillsJson = JSON.stringify({ skills });
  fs.writeFileSync(path.join(OUT_DIR, "roles.json"), rolesJson, "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "skills.json"), skillsJson, "utf8");

  const skinCount = roles.reduce((a, r) => a + r.skins.length, 0);
  const kb = (n) => (n / 1024).toFixed(1) + "KB";
  console.log("角色数:", roles.length, "| 皮肤条目:", skinCount, "| 技能:", Object.keys(skills).length, "（被角色引用", usedSkills.size, "）");
  console.log("→ assets/3d/data/native/roles.json ", kb(Buffer.byteLength(rolesJson)), "| 有头像:", roles.filter((r) => r.icon).length);
  console.log("→ assets/3d/data/native/skills.json", kb(Buffer.byteLength(skillsJson)));
}

main();
