/* ============================================================================
 * 酒馆 · 好感度纯逻辑（从 tavern.ts 拆出）
 * 等级公式：Lv = floor(sqrt(好感 / 10)) + 1   即 Lv1:0~9, Lv2:10~39, Lv3:40~89 …
 * 升级所需好感：Lv L → L+1 需要 好感 >= 10 * L^2
 * ========================================================================== */

/** 好感值规范化（非法/负数 → 0，取整） */
export function normAff(a: any): number {
  const n = Math.floor(Number(a));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 好感值 → 等级（Lv1 起） */
export function affLevel(a: any): number {
  return Math.floor(Math.sqrt(normAff(a) / 10)) + 1;
}

/** 从当前等级升到下一级还差多少好感（已满级概念不存在，越大越难） */
export function affToNext(a: any): number {
  const v = normAff(a);
  const lv = affLevel(v);
  return Math.max(0, 10 * lv * lv - v);
}

/** 好感进度信息（给 UI 展示/单测用） */
export function affInfo(a: any): { value: number; level: number; toNext: number } {
  const value = normAff(a);
  const level = affLevel(value);
  return { value, level, toNext: Math.max(0, 10 * level * level - value) };
}
