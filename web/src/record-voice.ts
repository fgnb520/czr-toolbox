/* ============================================================================
 * 回放语音调度（纯函数，来自 record.ts 的语音开关 IIFE）
 * 供 record.ts 使用，也可被单测直接调用；不碰 DOM / Audio。
 * 数据：game.voices = [{ t: 毫秒时间戳, link: 音频地址 }]
 * ========================================================================== */

export interface VoiceItem { t: number; link?: string; [k: string]: any }

/** 按时间升序排（缓存：同一 game 对象不重复排） */
export function sortedVoices(game: any, cache?: { for: any; list: VoiceItem[] }): VoiceItem[] {
  const src: VoiceItem[] = (game && Array.isArray(game.voices) ? game.voices : []) as VoiceItem[];
  if (cache && cache.for === game && cache.list) return cache.list;
  const list = src.slice().sort((a, b) => a.t - b.t);
  if (cache) { cache.for = game; cache.list = list; }
  return list;
}

/**
 * 取回放窗口内的语音（用于 toast/字幕，不涉及播放状态）。
 * 窗口：[t - 500, t + 120]（毫秒）——避免每帧遍历整局语音
 */
export function voicesInWindow(voices: VoiceItem[], t: number, back = 500, ahead = 120): VoiceItem[] {
  const lowT = t - back;
  let lo = 0, hi = voices.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (voices[mid].t < lowT) lo = mid + 1;
    else hi = mid;
  }
  const out: VoiceItem[] = [];
  for (let i = lo; i < voices.length && voices[i].t <= t + ahead; i++) out.push(voices[i]);
  return out;
}

/** 清理窗口外（t 回退超过 800ms）的已播记录 */
export function prunePlayed(played: Set<VoiceItem>, t: number, keep = 800): void {
  for (const v of played) if (t < v.t - keep) played.delete(v);
}
