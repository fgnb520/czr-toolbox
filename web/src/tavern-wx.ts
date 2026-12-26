/* ============================================================================
 * 酒馆 · 微信风外壳（纯逻辑，从 tavern.ts 的 wx* 函数拆出）
 * 覆盖：我的资料默认值、时间「刚刚/N分钟前」、聊天列表预览、朋友圈 feed 合成、朋友圈裁剪
 * 不碰 DOM / localStorage（由 tavern.ts 传数据进来），方便单测。
 * ========================================================================== */

export interface WxMe { name: string; avatar: string; persona: string }
export interface WxMoment { who: string; text: string; t: number }

/** 我的资料默认值 + 合并存档（容错：非对象/缺字段 → 默认） */
export function mergeMeCfg(v: any): WxMe {
  const src = v && typeof v === "object" ? v : {};
  return {
    name: String(src.name || "").trim() || "我",
    avatar: String(src.avatar || "") || "🐟",
    persona: String(src.persona || ""),
  };
}

/** 相对时间（刚刚 / N 分钟前 / N 小时前 / N 天前）；now 可注入 */
export function wxAgo(t: any, now: number = Date.now()): string {
  const d = Math.max(0, now - Number(t || 0)) / 1000;
  if (d < 60) return "刚刚";
  if (d < 3600) return Math.floor(d / 60) + " 分钟前";
  if (d < 86400) return Math.floor(d / 3600) + " 小时前";
  return Math.floor(d / 86400) + " 天前";
}

/** 聊天列表里的一条预览（最后一条消息；自己发的加「我: 」前缀） */
export function chatPreview(msgs: any[]): string {
  if (!Array.isArray(msgs) || !msgs.length) return "还没有聊天，点这里开聊～";
  const last = msgs[msgs.length - 1];
  if (!last || typeof last.text !== "string") return "还没有聊天，点这里开聊～";
  return (last.who === "me" ? "我: " : "") + last.text;
}

/** 生成朋友圈 feed：我的动态 + 每个角色一条（取 TV_LINES.topic 轮转），按时间倒序 */
export function wxMomentFeed(mine: any, roleIds: string[], topicLines: string[], now: number = Date.now()): WxMoment[] {
  const list: WxMoment[] = [];
  if (Array.isArray(mine)) for (const m of mine) if (m && typeof m.text === "string") list.push({ who: String(m.who || "me"), text: m.text, t: Number(m.t) || 0 });
  const pool = Array.isArray(topicLines) ? topicLines.filter((x) => typeof x === "string") : [];
  (roleIds || []).forEach((id, idx) => {
    const txt = pool.length ? pool[idx % pool.length] : "今天也在酒馆等你～";
    list.push({ who: String(id), text: txt, t: now - (idx + 1) * 3600000 });
  });
  list.sort((a, b) => b.t - a.t);
  return list;
}

/** 追加一条我的朋友圈，最多保留最近 keep 条 */
export function addMoment(list: any, text: string, now: number = Date.now(), keep = 30): WxMoment[] {
  const arr: WxMoment[] = Array.isArray(list) ? list.filter((m: any) => m && typeof m.text === "string").slice() : [];
  arr.push({ who: "me", text: String(text || ""), t: now });
  return arr.slice(-keep);
}
