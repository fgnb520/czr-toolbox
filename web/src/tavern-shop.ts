/* ============================================================================
 * 酒馆 · 商城数据映射 & 平安果合成（纯函数，从 tavern.ts 拆出）
 * 世界资料库 WORLD.shop（游戏 54 件道具，字段 n/no/q/type/buy/sell/use/desc/i）
 *   → 酒馆商城条目 TavernShopItem（id=中文名），并过滤掉只能在副本掉落的平安果
 * ========================================================================== */

export interface TavernShopItem {
  id: string;      // 商品 id（= 游戏道具中文名）
  name: string;    // 显示名
  no: string;      // 游戏编号（如 "05"）
  price: number;   // 购买价（铲铲币，= 游戏购买价）
  sell: number;    // 回收价（游戏回收价，缺省按买价一半）
  q: number;       // 品质 1..4
  type: string;    // 类型：探索 / 进攻 / 支援 / 其他
  icon: string;    // 图标文件名（data/icons_items/*.png）
  desc: string;    // 使用说明
  react: string;   // 送给角色时的台词
}

/** 世界商店数据 → 酒馆商城列表（过滤「平安果」：只能地图掉落） */
export function mapShop(worldShop: any[]): TavernShopItem[] {
  if (!Array.isArray(worldShop)) return [];
  return worldShop
    .filter((s) => String((s && s.n) || "").indexOf("平安果") < 0)
    .map((s) => {
      const price = Number(s.buy) || 0;
      return {
        id: String(s.n), name: String(s.n), no: s.no || "",
        price,
        sell: s.sell != null ? Number(s.sell) : Math.round(price / 2),
        q: Number(s.q) || 1, type: s.type || "", icon: s.i || "",
        desc: s.use || s.desc || "",
        react: "「" + s.n + "」……" + (s.desc || s.use || "我会好好收着的！"),
      };
    });
}

export type AppleKind = "n" | "s" | "g";
export interface AppleBag { n: number; s: number; g: number; [k: string]: number }

/** 3 个低级平安果 → 1 个高级（n→s，s→g）。成功返回 true（原地修改 a） */
export function mergeApples(a: AppleBag, from: AppleKind, to: AppleKind): boolean {
  if (!a || !(Number(a[from] || 0) >= 3)) return false;
  a[from] = Number(a[from] || 0) - 3;
  a[to] = Number(a[to] || 0) + 1;
  return true;
}

/** 规范化平安果存档 {n,s,g}（非数字/缺失 → 0） */
export function normalizeApples(v: any): AppleBag {
  const src = v && typeof v === "object" ? v : {};
  return { n: Number(src.n) || 0, s: Number(src.s) || 0, g: Number(src.g) || 0 };
}
