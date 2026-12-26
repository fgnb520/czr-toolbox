/* ============================================================================
 * 酒馆 · 聊天记录存取（纯函数，从 tavern.ts 的 loadChat + 各处 slice(-60) 拆出）
 * 结构：ChatMsg = { who: "me" | "her", text: string, ...任意附加字段 }
 * 规则：每个角色单独存 czr_tv_chat_<roleId>，最多保留最近 CHAT_KEEP=60 条
 * ========================================================================== */

export interface ChatMsg { who: "me" | "her" | string; text: string; [k: string]: any }

/** 最多保留的聊天条数 */
export const CHAT_KEEP = 60;

/** 只保留最近 keep 条（不修改原数组） */
export function trimChat(msgs: ChatMsg[], keep = CHAT_KEEP): ChatMsg[] {
  if (!Array.isArray(msgs)) return [];
  return keep > 0 ? msgs.slice(-keep) : msgs.slice();
}

/** 解析存档字符串 → 消息数组（坏 JSON / 非数组 / 脏元素 → 过滤或 []） */
export function parseChat(raw: any): ChatMsg[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return [];
    return v.filter((m) => m && typeof m === "object" && typeof m.text === "string") as ChatMsg[];
  } catch (e) { return []; }
}

/** 序列化为可存字符串（自动裁剪到最近 keep 条） */
export function serializeChat(msgs: ChatMsg[], keep = CHAT_KEEP): string {
  return JSON.stringify(trimChat(Array.isArray(msgs) ? msgs : [], keep));
}
