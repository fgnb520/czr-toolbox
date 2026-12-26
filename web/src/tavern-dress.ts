/* ============================================================================
 * 酒馆 · 试穿 URL 构建（纯函数，从 tavern.ts 的 codexWearUrl/codexEmbedUrl 拆出）
 * 目标页：codex.html#role=<角色>&wear=<衣服id,发,头,...>&item=<道具id>[&embed=1]
 *   · wear 里只放合法（有模型）的衣服 id，顺序：原皮套装 → 上衣 s7 → 头 h3 → 头套 h4 → 背包 b5 → 挂饰 p12
 *   · item 为手持物 id（可省略）
 *   · embed=1 时为酒馆背景层模式（隐藏 UI，只显示 3D 小人 + 梦居）
 * ========================================================================== */

export interface DressUrlOpts {
  modelRole: string;      // 实际模型角色 id（OC 时用 base 角色）
  wear: string[];         // 已筛选好的衣服 id 列表
  item?: string;          // 手持物 id（可选）
  embed?: boolean;        // 是否背景层模式
}

/** 组装 codex 试穿地址（hash 参数顺序固定，方便快照测试） */
export function buildDressUrl(o: DressUrlOpts): string {
  let u = "codex.html#role=" + encodeURIComponent(String(o.modelRole || ""));
  const ids = (o.wear || []).filter((x) => !!x);
  if (ids.length) u += "&wear=" + ids.join(",");
  if (o.item) u += "&item=" + encodeURIComponent(String(o.item));
  if (o.embed) u += "&embed=1";
  return u;
}

/** 合并衣柜搭配到 wear 列表（去重、只保留存在的衣服；顺序与旧实现一致） */
export function collectWearIds(
  pick: { s7?: string; h3?: string; h4?: string; b5?: string; p12?: string } | undefined,
  base: { h2?: string; h3?: string; s7?: string } | undefined,
  hasCloth: (id: string) => boolean
): string[] {
  const o = pick || {}, b = base || {};
  const out: string[] = [];
  const add = (i?: string) => { if (i && hasCloth(i) && out.indexOf(i) < 0) out.push(i); };
  add(b.h2);
  add(o.s7 || b.s7);
  add(o.h3 || b.h3);
  add(o.h4); add(o.b5); add(o.p12);
  return out;
}
