/* ============================================================================
 * 酒馆 · 平安果许愿（抽奖）概率纯逻辑 —— 从 tavern.ts 拆出，方便单测/调概率
 * 档位：n=普通平安果 / s=银色平安果 / g=金色平安果
 * APPLE_RATES[kind][i] = 抽到「品质 i+1」的概率（1 白 / 2 紫 / 3 金 / 4 红），每档合计 1
 * ========================================================================== */

export type AppleKind = "n" | "s" | "g";

/** 概率表（每档 4 个值，对应 白/紫/金/红） */
export const APPLE_RATES: Record<AppleKind, number[]> = {
  n: [0.60, 0.30, 0.095, 0.005],
  s: [0.25, 0.45, 0.26, 0.04],
  g: [0.05, 0.25, 0.50, 0.20],
};

/** 品质中文名（下标 0..3 → 白/紫/金/红） */
export const QUALITY_NAMES: string[] = ["白", "紫", "金", "红"];
/** 品质配色（下标 0..3） */
export const QUALITY_COLORS: string[] = ["#8b949e", "#bc8cff", "#e3b341", "#f85149"];

/**
 * 掷一次品质：r ∈ [0,1) → 返回 1..4
 * 与旧实现完全一致：从第 1 档开始累加概率，r < 累计值 即命中；全不中则兜底 4
 */
export function rollQuality(kind: AppleKind, r: number): number {
  const rates = APPLE_RATES[kind] || APPLE_RATES.n;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc += rates[i];
    if (r < acc) return i + 1;
  }
  return 4;
}

/** 概率表文字（如「白60% · 紫30% · 金9.5% · 红0.5%」），给圣诞树面板用 */
export function rateSummary(kind: AppleKind): string {
  const rates = APPLE_RATES[kind] || APPLE_RATES.n;
  return QUALITY_NAMES.map((q, i) => q + Math.round(rates[i] * 1000) / 10 + "%").join(" · ");
}
