/* ============================================================================
 * 酒馆 · 摸金掉落（纯函数，从 tavern.ts 的 pickLoot 拆出）
 * 规则：某地图的可掉回收物池 = recyclables[k].maps 含该地图名，按价格升序；
 *   每次抽取 idx = floor(rng()^2.4 * pool.length) —— 幂次让低价物更容易出（保底不满级）
 * rng 可注入（默认 Math.random），方便单测。
 * ========================================================================== */

export interface RecyclableLike {
  price?: number;
  q?: number;
  maps?: string[];
  [k: string]: any;
}

/** 某地图可掉落池（名字数组，按价格升序） */
export function lootPool(mapName: string, recyclables: Record<string, RecyclableLike> | null | undefined): string[] {
  const R = recyclables || {};
  const all: string[] = [];
  for (const k in R) {
    const m = R[k] && R[k].maps ? R[k].maps! : [];
    if (m.indexOf(mapName) >= 0) all.push(k);
  }
  all.sort((a, b) => (R[a].price || 0) - (R[b].price || 0));
  return all;
}

/** 抽 count 个掉落（可重复） */
export function pickLoot(
  mapName: string,
  count: number,
  recyclables: Record<string, RecyclableLike> | null | undefined,
  rng: () => number = Math.random
): string[] {
  const all = lootPool(mapName, recyclables);
  if (!all.length || !(count > 0)) return [];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.min(all.length - 1, Math.floor(Math.pow(rng(), 2.4) * all.length));
    out.push(all[idx]);
  }
  return out;
}
