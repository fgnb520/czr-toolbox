/* ============================================================================
 * 酒馆 · 副本怪物选择（纯函数，从 tavern.ts 的 pickMonsterFor 拆出）
 * 规则：优先用 mapsDetail[地图].monsters 里、且 monstersDetail 有 death（死因文案）的怪物；
 *       没有则退回 monstersDetail 里 death 非空、maps 含该地图（忽略 "(多队)" 后缀）的怪物；
 *       都没有 → null（ui 用通用死因）
 * rng 可注入，方便单测。
 * ========================================================================== */

export interface MonsterPick { n: string; death: string; intro: string; type: string }

const stripMulti = (s: any): string => String(s == null ? "" : s).replace("(多队)", "");

/** 选本局怪物（world 为 czr_world.json 对象） */
export function pickMonsterFor(mapName: string, w: any, rng: () => number = Math.random): MonsterPick | null {
  if (!w) return null;
  const md = (w.mapsDetail || {})[mapName] || {};
  const MD = w.monstersDetail || {};
  const cand = ((md.monsters || []) as string[])
    .map((n) => ({ n, d: MD[n] || {} }))
    .filter((x) => x.d && x.d.death);
  if (cand.length) {
    const c = cand[Math.min(cand.length - 1, Math.floor(rng() * cand.length))];
    return { n: c.n, death: c.d.death, intro: c.d.intro || "", type: c.d.type || "" };
  }
  const all = Object.keys(MD).filter(
    (k) => (MD[k].death || "").length > 1 &&
      (MD[k].maps || []).some((m: string) => m === mapName || stripMulti(m) === stripMulti(mapName))
  );
  if (all.length) {
    const k = all[Math.min(all.length - 1, Math.floor(rng() * all.length))];
    const d = MD[k];
    return { n: k, death: d.death, intro: d.intro || "", type: d.type || "" };
  }
  return null;
}
