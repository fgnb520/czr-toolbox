/* audio-util.ts — 回放音效（audio.ts）的纯函数（从 audio.ts 拆出，行为保持不变）
   模块地图：
   - 音量/静音状态规范化：normalizeVolume / isSoundMuted / normalizeMuted / clampPlaybackRate
   - 武器/道具键解析：isGunId / gunKind / meleeSoundKey / blockSoundKey / impactSound
   - 时间窗与节奏：recentShotTimes（最近 N ms 开火补播）/ stepCue（走/跑脚步声）
   全是无副作用纯函数，不碰 window / Audio / 全局游戏状态，便于 esbuild 单测。 */

// 音量规范化：缺省/非法回退 0.8，并夹到 [0, 1]（与浏览器 Audio.volume 行为一致）
export function normalizeVolume(vol?: number | null): number {
  if (typeof vol !== "number" || !isFinite(vol)) return 0.8;
  return Math.max(0, Math.min(1, vol));
}

// 倍速规范化：与 audio.ts 原逻辑一致，夹到 [0.3, 2]；非数字回退 1
export function clampPlaybackRate(speed: any): number {
  if (typeof speed !== "number" || !isFinite(speed)) return 1;
  return Math.max(0.3, Math.min(2, speed));
}

// 初始静音状态：只有 #sound 按钮明确为 true 才出声（默认静音）
export function isSoundMuted(soundOn: any): boolean {
  return soundOn !== true;
}

// 外部 setMuted 入参规范化：任意值转布尔
export function normalizeMuted(v: any): boolean {
  return !!v;
}

// 物品栏里的枪械 ID（纳甘 10205 / 其它款 10282 / 霰弹枪 400005）
export function isGunId(id: any): boolean {
  return id === 10205 || id === 10282 || id === 400005;
}

// 枪械音效键：霰弹枪用 shotgun，其余枪械用 nagan
export function gunKind(id: any): "shotgun" | "nagan" {
  return id === 400005 ? "shotgun" : "nagan";
}

// 近战武器音效键：未识别的道具返回 null（不播）
export function meleeSoundKey(id: any): string | null {
  if (id === 10217) return "spear";
  if (id === 10248) return "umbrella";
  if (id === 10281) return "pipa";
  if (id === 10215) return "whip";
  if (id === 10214) return "woodsword";
  return null;
}

// 格挡成功音效键：伞 10248 / 长枪 10217，其余不播
export function blockSoundKey(heldId: any): string | null {
  if (heldId === 10248) return "umbrella_defense";
  if (heldId === 10217) return "spear_defense";
  return null;
}

// 命中音效：琵琶音波（10281/10283）专属音，其余 impact；主角音量略高
export function impactSound(weaponId: any, isAct: boolean): { key: string; volume: number } {
  const wid = weaponId | 0;
  if (wid === 10281 || wid === 10283) return { key: "pipa_wave", volume: isAct ? 0.65 : 0.4 };
  return { key: "impact", volume: isAct ? 0.6 : 0.4 };
}

// 最近 windowMs 内该武器所有开火事件（弹药减少的行），按事件时间戳升序返回；
// 连续开枪/低帧率漏帧时也能逐发补播，不会因为同一个 150ms 窗口被吞。
// pointFn 由调用方注入（页面里是 currentPoint(rows, t)），保持与原实现完全一致。
export function recentShotTimes(
  rounds: any[],
  t: number,
  pointFn: (rows: any[], t: number) => number,
  windowMs: number = 600,
): number[] {
  if (!rounds || !rounds.length) return [];
  const out: number[] = [];
  let i = pointFn(rounds, t);
  for (let k = i; k > 0; k--) {
    if (rounds[k][0] < t - windowMs) break;
    if (rounds[k][1] < rounds[k - 1][1]) out.push(rounds[k][0]);
  }
  return out.reverse();
}

// 脚步声节拍：速度 > 0.8 才播；> 6 用跑步声且间隔 280ms，否则走路声间隔 460ms
export function stepCue(spd: any): { key: string; gap: number; volume: number } | null {
  const v = typeof spd === "number" ? spd : 0;
  if (v <= 0.8) return null;
  if (v > 6) return { key: "step_run", gap: 280, volume: 0.35 };
  return { key: "step_walk", gap: 460, volume: 0.28 };
}
