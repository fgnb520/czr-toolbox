/* 在 Worker 线程解析 .rcd，避免主线程卡顿（record.ts 里 new Worker("rcd_worker.js") 加载） */
declare function importScripts(...urls: string[]): void;
importScripts("rcd.js");
(self as any).onmessage = function (e: MessageEvent): void {
  try {
    const d: any = e.data || {};
    const buf = new Uint8Array(d.buf);
    // stats:true → 走轻量统计（击杀/死亡/时长），不解析位置弹药
    const obj = d.stats && (self as any).rcdParse.stats ? (self as any).rcdParse.stats(buf) : (self as any).rcdParse.convert(buf, d.id || "");
    (self as any).postMessage({ ok: true, obj });
  } catch (err: any) {
    (self as any).postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};
