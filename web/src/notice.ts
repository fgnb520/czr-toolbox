/* 云公告纯逻辑（notice）：merge/homeHTML/todayStr/shouldPopup */
/* 浮光超自然工具箱 · 云公告纯逻辑（list.html 用） */
import { escHtml } from "./util";

export interface NoticeCfg {
  show?: boolean;
  id?: string;
  badge?: string;
  title?: string;
  text?: string;
  link?: string;
  linkText?: string;
  popup?: boolean;
  home?: boolean;
}

/** 默认 → 本地缓存 → 远端，依次覆盖 */
export function merge(
  defaults: NoticeCfg,
  cached?: NoticeCfg | null,
  remote?: NoticeCfg | null
): NoticeCfg {
  const c: NoticeCfg = Object.assign({}, defaults);
  if (cached && typeof cached === "object") Object.assign(c, cached);
  if (remote && typeof remote === "object") Object.assign(c, remote);
  return c;
}

export function homeHTML(c: NoticeCfg, esc: (v: unknown) => string = escHtml): string {
  if (c.show === false || c.home === false) return "";
  return (
    '<div class="home-notice" id="homeNotice"><span class="nh-badge">' +
    esc(c.badge || "公告") +
    '</span><div class="nh-text">' +
    esc(c.text || "") +
    '</div><button id="hnFollow" type="button">' +
    esc(c.linkText || "去抖音关注") +
    "</button></div>"
  );
}

export function todayStr(d: Date = new Date()): string {
  const p2 = (n: number) => (n < 10 ? "0" + n : "" + n);
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
}

/** 同一个 id 每天只弹一次 */
export function shouldPopup(c: NoticeCfg, today: string, seenDay: string, seenId: string): boolean {
  if (!today) return false;
  if (c.show === false || c.popup === false) return false;
  return !(seenDay === today && seenId === (c.id || ""));
}

(window as any).CZR_NOTICE = { merge, homeHTML, todayStr, shouldPopup };
