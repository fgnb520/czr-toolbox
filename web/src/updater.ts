/* 云更新纯逻辑（updater）：parse/isNewer/isForce/urlList/notesHTML（更新说明分组排版） */
/* 浮光超自然工具箱 · 云更新纯逻辑（列表页 list.html 用） */
import { escHtml } from "./util";

export interface UpdateInfo {
  versionCode?: number;
  versionName?: string;
  notes?: string;
  url?: string;
  urls?: string[];
  force?: boolean;
  minVersionCode?: number;
  skippable?: boolean;
  sha256?: string;
  size?: number;
  fileName?: string;
}

export function parse(text: string): UpdateInfo | null {
  try {
    const d = JSON.parse(text);
    return d && typeof d === "object" ? (d as UpdateInfo) : null;
  } catch (e) {
    return null;
  }
}

export function isNewer(info: UpdateInfo | null, curCode: number): boolean {
  return !!info && (Number(info.versionCode) || 0) > (Number(curCode) || 0);
}

/** force=true 或 minVersionCode > 当前 versionCode 都算强制更新 */
export function isForce(info: UpdateInfo | null, curCode: number): boolean {
  if (!info) return false;
  return (
    info.force === true ||
    (Number(info.minVersionCode) > 0 && (Number(curCode) || 0) < Number(info.minVersionCode))
  );
}

/** urls[] + url 去重后的下载地址列表 */
export function urlList(info: UpdateInfo | null): string[] {
  const arr: string[] = [];
  if (info && Array.isArray(info.urls)) {
    for (const u of info.urls) if (u && arr.indexOf(u) < 0) arr.push(u);
  }
  if (info && info.url && arr.indexOf(info.url) < 0) arr.push(info.url);
  return arr;
}

/** 更新说明 → 分组要点列表 HTML（支持 # 分组头 / - 要点 / ! 高亮） */
export function notesHTML(notes?: string): string {
  const lines = String(notes || "更新内容：修复问题、优化体验").replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let open = false;
  const inline = (s: string) => escHtml(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    const h = /^#{1,3}\s*(.+)$/.exec(l) || /^【(.+)】$/.exec(l);
    if (h) {
      if (open) out.push("</div>");
      out.push('<div class="upd-grp"><div class="upd-grp-t">' + inline(h[1]) + "</div>");
      open = true;
      continue;
    }
    if (!open) { out.push('<div class="upd-grp">'); open = true; }
    const hi = /^[!※]/.test(l);
    const item = l.replace(/^\s*[-·•*]\s*/, "").replace(/^[!※]\s*/, "");
    out.push('<div class="upd-li' + (hi ? " upd-hi" : "") + '">' + inline(item) + "</div>");
  }
  if (open) out.push("</div>");
  return out.join("");
}

(window as any).CZR_UPDATER = { parse, isNewer, isForce, urlList, notesHTML };
