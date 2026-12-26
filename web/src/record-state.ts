/* record-state.ts — 回放页（record.ts）的纯状态/纯函数（从 record.ts 拆出，行为保持不变）
 *
 * 模块地图：
 *   - 设置项：STYLE_DEFAULTS（czr_style 默认值）、DOCK_MODES / GLASS_MODES（枚举兜底）、
 *             normalizeStyle（兼容旧 bullet 颜色字段、布尔开关、枚举校验、trailLife 夹取、队伍颜色补齐）
 *   - 文案/路径：trailLifeText（毫秒→"0.9s"）、readProgressText（读取进度提示）、
 *               failNoticeHtml（读取失败提示 + 返回列表按钮）、recordIdFromPath（路径→录像 id）、
 *               wantsAnalysis（location.search 是否带 analysis=1）
 *   - 横竖屏：nextOrientation（点击后切换目标）、orientationLabel（按钮当前文案）
 *   - Worker 协议：errorText（错误归一化）、workerOk / workerFail（rcd_worker.js 回包封装）、
 *                  workerOutcome（主线程解析回包 → ok / error / fallback）
 * 全部函数不依赖 DOM / localStorage / Worker，可直接在 Node 中单测（tools/test_record_state.js）。
 */

export const DOCK_MODES: string[] = ["orig", "dock", "hide"];
export const GLASS_MODES: string[] = ["off", "liq1", "liq2", "liq3", "liq4"];

/** 回放页设置默认值（localStorage 键 czr_style） */
export const STYLE_DEFAULTS = {
  bullet: true,
  hit: true,
  bars: true,
  dist: true,
  aimBeam: true,
  aimBeamColor: "#ffe08a",
  namePitch: false,
  nameHeld: false,
  nameInv: false,
  aimGuide: true,
  aimGuideColor: "#ffe08a",
  aimGuideName: true,
  aimGuideHp: true,
  aimGuideHeld: true,
  aimGuideInv: true,
  dockHeader: "orig",
  dockBottom: "orig",
  dockReset: "orig",
  glass: "off",
  bulletLine: false,
  bulletColor: "#ffd65a",
  trailColor: "#ffd65a",
  trailLife: 900,
  hp: "#63ddbe",
  hpAlert: true,
  stamina: "#f4c478",
  teamColors: ["#59cedf", "#ffbd69", "#c999ff", "#75dea0"],
};

/** 拖尾存在时间夹取到 [200, 8000]ms；0/非法值回退默认 900 */
export function clampTrailLife(v: any, fallback: number = STYLE_DEFAULTS.trailLife): number {
  return Math.max(200, Math.min(8000, +v || fallback));
}

/** 规范化 czr_style（解析后的对象 → 完整设置）；不修改传入对象 */
export function normalizeStyle(raw: any): any {
  const s: any = Object.assign({}, STYLE_DEFAULTS, raw || {});
  // 兼容旧字段名：早年把弹道颜色直接存在 bullet 上
  if (s.bulletColor == null && typeof s.bullet === "string") s.bulletColor = s.bullet;
  s.bullet = s.bullet !== false;
  s.hit = s.hit !== false;
  s.bars = s.bars !== false;
  s.dist = s.dist !== false;
  s.aimBeam = s.aimBeam !== false;
  if (!s.aimBeamColor) s.aimBeamColor = STYLE_DEFAULTS.aimBeamColor;
  s.bulletLine = s.bulletLine === true;
  s.aimGuide = s.aimGuide !== false;
  if (!s.aimGuideColor) s.aimGuideColor = STYLE_DEFAULTS.aimGuideColor;
  for (const k of ["dockHeader", "dockBottom", "dockReset"]) {
    if (DOCK_MODES.indexOf(s[k]) < 0) s[k] = "orig";
  }
  if (GLASS_MODES.indexOf(s.glass) < 0) s.glass = "off";
  if (!s.trailColor) s.trailColor = s.bulletColor || STYLE_DEFAULTS.trailColor;
  s.trailLife = clampTrailLife(s.trailLife);
  if (!Array.isArray(s.teamColors) || s.teamColors.length < 4) s.teamColors = STYLE_DEFAULTS.teamColors.slice();
  return s;
}

/** 拖尾存在时间文案：900 → "0.9s" */
export function trailLifeText(ms: number): string {
  return (ms / 1000).toFixed(1) + "s";
}

/** 录像文件路径 → 录像 id（去目录、去 .rcd 扩展名，大小写不敏感） */
export function recordIdFromPath(path: string): string {
  return (path || "").split("/").pop()!.replace(/\.rcd$/i, "");
}

/** 从数据统计「更多分析」进来了？location.search 形如 "?analysis=1" */
export function wantsAnalysis(search: string): boolean {
  return new URLSearchParams(search || "").get("analysis") === "1";
}

/** 读取进度提示文案：读取录像 50%（1.0 MB） */
export function readProgressText(loaded: number, total: number): string {
  return "读取录像 " + Math.round((loaded / total) * 100) + "%（" + (total / 1048576).toFixed(1) + " MB）";
}

/** 读取失败提示 HTML（含「返回列表」按钮） */
export function failNoticeHtml(msg: string): string {
  return (
    "读取失败：" +
    msg +
    '　<button id="backToList" style="margin-left:6px;padding:3px 9px;border-radius:6px;border:1px solid #3a5566;background:#1f6f5c;color:#fff;font-size:12px">返回列表</button>'
  );
}

/** 点击横竖屏按钮后要切换到的方向（当前宽>高=横屏 → 切竖屏） */
export function nextOrientation(width: number, height: number): "portrait" | "landscape" {
  return width > height ? "portrait" : "landscape";
}

/** 横竖屏按钮当前文案（显示的是点击后会切到的方向） */
export function orientationLabel(width: number, height: number): string {
  return width > height ? "竖屏" : "横屏";
}

/** 错误归一化：优先 err.message，否则 String(err) */
export function errorText(err: any): string {
  return String((err && err.message) || err);
}

/** Worker 成功回包：{ ok: true, obj } */
export function workerOk(obj: any): { ok: true; obj: any } {
  return { ok: true, obj };
}

/** Worker 失败回包：{ ok: false, error: 错误文案 } */
export function workerFail(err: any): { ok: false; error: string } {
  return { ok: false, error: errorText(err) };
}

export type WorkerOutcome =
  | { kind: "ok"; obj: any }
  | { kind: "error"; message: string }
  | { kind: "fallback" };

/** 主线程解析 rcd_worker.js 回包；空包/无 ok 无 error 时回退同步解析 */
export function workerOutcome(data: any): WorkerOutcome {
  const d = data || {};
  if (d.ok && d.obj) return { kind: "ok", obj: d.obj };
  if (d.error) return { kind: "error", message: String(d.error) };
  return { kind: "fallback" };
}
