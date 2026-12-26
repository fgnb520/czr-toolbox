/* 浮光超自然工具箱 · 共享工具函数 */

export function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escHtml(v: unknown): string {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ESC[c] || c);
}

/** "1.1202｜抖音浮光制作" → "1.1202" */
export function shortVersion(name?: unknown): string {
  return String(name == null ? "" : name).split("｜")[0];
}

(window as any).CZR_UTIL = { clamp, escHtml, shortVersion };
