/* ============================================================================
 * 资料库 · 动作择片（纯函数，从 codex.ts 拆出）
 * 技能施放动作优先级：皮肤专属(Role:Suit) → 角色专属(Role) → 通用兜底 Suit25_Scan_1
 * 套装号从模型名里解析：g_character_xxx_suit_14 / _suit_14_low → 14（找不到 0）
 * ========================================================================== */

/** 角色专属施法动作 */
export const ROLE_CAST_ANIM: Record<string, string> = {
  "2": "Alice_Skill_Healing_1",
  "3": "Scott_Skill_1",
  "5": "Xiaoyao_PerfectDodge_1",
  "10": "Scott_Skill_1",
  "11": "Lea_Skill_Smelting_1c",
  "12": "Cutie_Skill_Backtracking_1",
  "14": "Actor_Clone_end_1",
  "15": "MiYa_Invincible_1",
};
/** 皮肤专属施法动作（key = 角色id:套装号） */
export const SUIT_CAST_ANIM: Record<string, string> = {
  "11:14": "Lea_Suit14_Smelting_1c",
  "10:17": "Scott_Skill_1",
  "10:20": "Scott_Suit20_Skill_1",
  "10:21": "Scott_Suit21_Skill_1",
  "3:17": "Scott_Skill_1",
  "3:20": "Scott_Suit20_Skill_1",
  "3:21": "Scott_Suit21_Skill_1",
  "6:21": "Augur_Suit21_Attack_01",
  "5:12": "Xiaoyao_PerfectDodge_1",
};
/** 通用兜底施法动作 */
export const FALLBACK_CAST_ANIM = "Suit25_Scan_1";

/** 从皮肤模型名列表取套装号（找不到 0） */
export function suitNoFromModels(models: string[]): number {
  for (const m of models || []) {
    const mm = /_suit_(\d+)/.exec(m);
    if (mm) return +mm[1];
  }
  return 0;
}

/** 按优先级挑一个可用动作片段名（可能返回兜底名，即使片段不存在） */
export function pickCastClipName(roleId: string, suit: number, has: (key: string) => boolean): string {
  const suitKey = SUIT_CAST_ANIM[roleId + ":" + suit];
  const roleKey = ROLE_CAST_ANIM[roleId];
  return (suitKey && has(suitKey) ? suitKey : "") || (roleKey && has(roleKey) ? roleKey : "") || FALLBACK_CAST_ANIM;
}

/** 取片段数据（clips 里没有则 null） */
export function pickCastClip(clips: Record<string, number[][]>, roleId: string, suit: number): number[][] | null {
  const key = pickCastClipName(roleId, suit, (k) => !!clips[k]);
  return clips[key] || null;
}
