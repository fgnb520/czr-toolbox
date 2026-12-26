/* ============================================================================
 * 酒馆 · 互动奖励冷却（纯逻辑，从 tavern.ts 拆出）
 * 目的：防止狂点按钮刷好感/铲铲币；数据表集中在这里，调数值只改这一处。
 * 冷却时间（毫秒）：chat 聊天 8s，game 聊游戏 45s，quiz 猜题 45s，
 *   act_praise 夸夸 60s，act_feed 投喂 60s，act_pat 摸头 45s，act_hug 抱抱 45s
 * ========================================================================== */

/** 各动作奖励冷却（毫秒） */
export const COOLDOWN_MS: Record<string, number> = {
  chat: 8000,
  game: 45000,
  quiz: 45000,
  act_praise: 60000,
  act_feed: 60000,
  act_pat: 45000,
  act_hug: 45000,
};
/** 默认冷却（没有登记的 key） */
export const COOLDOWN_DEFAULT = 45000;

/** 该动作的冷却时长（未登记 → 默认 45s） */
export function cooldownFor(key: string): number {
  return COOLDOWN_MS[key] || COOLDOWN_DEFAULT;
}

/** 是否已过冷却（now/prev 为毫秒时间戳；prev=0 视为从未触发） */
export function isReady(now: number, prev: number, ms: number): boolean {
  return !(now - prev < ms);
}

/** 距离下次可奖励还剩多少毫秒（0 = 现在就可以） */
export function cooldownLeft(now: number, prev: number, ms: number): number {
  return Math.max(0, ms - (now - prev));
}
