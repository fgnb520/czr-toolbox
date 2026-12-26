/* ============================================================================
 * 持久化层（localStorage 安全封装 + 键名常量 + 备份导出）
 * 目标：① 键名集中管理，避免各处手写字符串；② 所有读写 try/catch，隐私模式/配额满不炸；
 *       ③ JSON 带校验器，坏数据自动回退默认值；④ 提供全量备份/恢复基础。
 * 用法：import { readStr, writeStr, readJSON, writeJSON, readNum, addNum, TV } from "./storage";
 * 新键请先加到对应命名空间常量里，并在 docs/持久化数据.md 登记。
 * schema：SCHEMA_VERSION = 2；readStr 读到值后自动 migrateValue（v1→v2，幂等）并在变化时写回。
 * ========================================================================== */

/** 酒馆相关键（czr_tv_*） */
export const TV = {
  coins: "czr_tv_coins", inv: "czr_tv_inv", bag: "czr_tv_bag", apples: "czr_tv_apples",
  outfit: "czr_tv_outfit", wowned: "czr_tv_wowned", api: "czr_tv_api", oc: "czr_tv_oc",
  plugin: "czr_tv_plugin", role: "czr_tv_role",
  me: "czr_tv_me", moments: "czr_tv_moments", personaMe: "czr_tv_persona_me", momentMeta: "czr_tv_moment_meta",
  chatbg: "czr_tv_chatbg", chatbgRole: (r: string) => "czr_tv_chatbg_" + r, use3d: "czr_tv_3d",
  avatar: (id: string) => "czr_tv_avatar_" + id, bubble: "czr_tv_bubble",
  aff: (role: string) => "czr_tv_aff_" + role,
  chat: (role: string) => "czr_tv_chat_" + role,
  persona: (role: string) => "czr_tv_persona_" + role,
  skin: (role: string) => "czr_tv_skin_" + role,
  reward: (key: string) => "czr_tv_rw_" + key,
} as const;

/** 首页/全局键 */
export const APP = {
  sponsorDay: "czr_sponsor_day", sponsorUsed: "czr_sponsor_used", sponsorLocal: "czr_sponsor_local",
  sponsorRemote: "czr_sponsor_remote", noticeDay: "czr_notice_day", noticeId: "czr_notice_id",
  updTs: "czr_upd_ts", skipVersion: "czr_skip_version", favs: "czr_favs", theme: "czr_theme",
} as const;

/** 持久化 schema 版本（v2 起 readStr 自动把旧格式升级并写回，迁移幂等） */
export const SCHEMA_VERSION = 2;

let migratedCount = 0;

function isPlainObj(v: any): v is Record<string, any> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** 字符串数字 → number；其余原样返回 */
function numFromStr(v: any): number | null {
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * v1 → v2 迁移（纯函数、幂等、不抛错）：
 *  - czr_tv_chat_<role>：数组元素补 t=0、kind=""（已有有效值保留；字符串数字 t 转 number）
 *  - czr_tv_inv / czr_tv_bag：条目值为字符串数字的转 number（非数字字符串保留）
 *  - czr_tv_apples：补齐 {n,s,g}（缺失/非数字 → 0，字符串数字 → number）
 *  - 未知键 / 坏 JSON / 结构不符：原样返回
 * 已是最新格式时返回原字符串（不触发写回）。
 */
export function migrateValue(key: string, raw: string): string {
  if (typeof raw !== "string" || !raw) return raw;
  const isChat = key.indexOf(TV.chat("")) === 0;
  if (!isChat && key !== TV.inv && key !== TV.bag && key !== TV.apples) return raw;
  let v: any;
  try { v = JSON.parse(raw); } catch (e) { return raw; }
  let changed = false;
  if (isChat) {
    if (!Array.isArray(v)) return raw;
    for (const m of v) {
      if (!isPlainObj(m)) continue;
      if (typeof m.t !== "number" || !Number.isFinite(m.t)) {
        const t = numFromStr(m.t);
        m.t = t == null ? 0 : t;
        changed = true;
      }
      if (typeof m.kind !== "string") { m.kind = ""; changed = true; }
    }
  } else if (key === TV.inv || key === TV.bag) {
    if (!isPlainObj(v)) return raw;
    for (const k of Object.keys(v)) {
      const n = numFromStr(v[k]);
      if (n != null) { v[k] = n; changed = true; }
    }
  } else if (key === TV.apples) {
    if (!isPlainObj(v)) return raw;
    for (const k of ["n", "s", "g"]) {
      if (typeof v[k] === "number" && Number.isFinite(v[k])) continue;
      const n = numFromStr(v[k]);
      v[k] = n == null ? 0 : n;
      changed = true;
    }
  }
  return changed ? JSON.stringify(v) : raw;
}

function store(): Storage | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; }
}

/** 读字符串（缺失/异常 → fallback；v1 数据自动迁移并写回，幂等） */
export function readStr(key: string, fallback = ""): string {
  try {
    const s = store(); if (!s) return fallback;
    const v = s.getItem(key); if (v == null) return fallback;
    const m = migrateValue(key, v);
    if (m !== v) { try { s.setItem(key, m); migratedCount++; } catch (e) {} }
    return m;
  } catch (e) { return fallback; }
}

/** 当前 schema 版本 + 本次会话 readStr 自动迁移写回的键次数 */
export function schemaInfo(): { version: number; migrated: number } {
  return { version: SCHEMA_VERSION, migrated: migratedCount };
}

/** 写字符串（成功 true；配额满/失败 false，不抛错） */
export function writeStr(key: string, value: unknown): boolean {
  try { const s = store(); if (!s) return false; s.setItem(key, String(value)); return true; } catch (e) { return false; }
}

/** 读 JSON（解析失败 / 校验不通过 → fallback） */
export function readJSON<T>(key: string, fallback: T, validate?: (v: any) => boolean): T {
  try {
    const raw = readStr(key, "");
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    if (validate && !validate(v)) return fallback;
    return v as T;
  } catch (e) { return fallback; }
}

/** 写 JSON（返回是否写入成功） */
export function writeJSON(key: string, value: unknown): boolean { return writeStr(key, JSON.stringify(value)); }

/** 读数字（NaN/缺失 → fallback） */
export function readNum(key: string, fallback = 0): number {
  const n = Number(readStr(key, ""));
  return Number.isFinite(n) ? n : fallback;
}

/** 数字累加并夹到 ≥ min，写回后返回新值 */
export function addNum(key: string, delta: number, min = 0): number {
  const v = Math.max(min, Math.round(readNum(key, 0) + Number(delta || 0)));
  writeStr(key, v);
  return v;
}

/** 删键 */
export function removeKey(key: string): void { try { store()?.removeItem(key); } catch (e) {} }

/** 导出指定前缀的全部键值（备份用，返回 JSON 字符串） */
export function backupPrefix(prefix = "czr_"): string {
  const out: Record<string, string> = {};
  try {
    const s = store(); if (!s) return "{}";
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(prefix) === 0) out[k] = s.getItem(k) || "";
    }
  } catch (e) {}
  return JSON.stringify({ v: 1, at: Date.now(), data: out });
}

/** 恢复 backupPrefix 导出的备份（写回并返回写入条数） */
export function restoreBackup(json: string): number {
  try {
    const b = JSON.parse(json);
    if (!b || typeof b.data !== "object") return 0;
    let n = 0;
    for (const k of Object.keys(b.data)) if (writeStr(k, b.data[k])) n++;
    return n;
  } catch (e) { return 0; }
}
