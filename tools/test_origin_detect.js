// 弹道起点异常（头顶/脚底/背后/头顶上方）检测测试
// 用法: node tools/test_origin_detect.js
const fs = require("fs"), vm = require("vm");
const root = __dirname.replace(/\/tools$/, "");

function makeSandbox() {
  const ctxWindow = {};
  const sandbox = {
    console, window: ctxWindow, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem: () => {} },
    URL: { createObjectURL: () => "blob:x" }, Blob: global.Blob,
    document: {
      readyState: "complete", getElementById: () => null, querySelector: () => null,
      querySelectorAll: () => [], addEventListener() {},
      createElement: () => ({ tag: "", style: {}, getContext() { throw new Error("x"); }, click() {}, set href(v) { this._h = v; }, get href() { return this._h; } }),
    },
    THREE: { Vector3: function () { this.set = () => this; this.project = () => this; } },
    requestAnimationFrame: () => {}, performance: { now: () => 0 }, Image: function () {},
    Audio: function () {}, navigator: {}, innerWidth: 800, innerHeight: 600,
  };
  sandbox.globalThis = sandbox;
  ctxWindow.window = ctxWindow;
  vm.createContext(sandbox);
  for (const f of ["assets/3d/data/wardrobe.js", "assets/3d/data/icons.js"])
    vm.runInContext(fs.readFileSync(root + "/" + f, "utf8"), sandbox);
  sandbox.T = { Vector3: function () { this.set = () => this; this.project = () => this; } };
  sandbox.colors = ["#ddd", "#59cedf", "#ffbd69", "#c999ff", "#75dea0"];
  sandbox.w = 900; sandbox.h = 520; sandbox.time = 100000;
  sandbox.dirty = false; sandbox.tab = "people"; sandbox.mode = "third"; sandbox.layer = -1;
  sandbox.currentPoint = (arr, t) => {
    if (!arr || !arr.length) return -1;
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m][0] <= t) lo = m; else hi = m - 1; }
    return lo;
  };
  sandbox.atTime = (ar, t = 0) => (ar && ar.length ? ar[sandbox.currentPoint(ar, t)] : null);
  sandbox.fmt = (t) => [Math.floor(t / 60000), Math.floor(t / 1000) % 60].map((x) => String(x).padStart(2, "0")).join(":");
  sandbox.esc = (t) => String(t);
  sandbox.clamp = (x, l, h) => Math.max(l, Math.min(h, x));
  sandbox.getGear = (e, t = 0) => {
    const eq = sandbox.game.equipment && sandbox.game.equipment[e];
    if (!eq) return null;
    const it = ctxWindow.WARDROBE.items[eq[0]] || ["物品 " + eq[0], ""];
    return { id: eq[0], e, name: it[0], model: it[1], uses: sandbox.atTime(eq[2], t), ammo: sandbox.atTime(eq[3], t), reserve: sandbox.atTime(eq[4], t) };
  };
  vm.runInContext(fs.readFileSync(root + "/assets/3d/analysis.js", "utf8"), sandbox);
  return sandbox;
}

let fails = 0;
function ok(cond, msg) { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) fails++; }

// 1) 真实样例：应报 1 条 origin/head（t=405379），原有 melee_range 仍在
{
  const sandbox = makeSandbox();
  const s = fs.readFileSync(root + "/assets/3d/data/5524527323743.js", "utf8");
  sandbox.game = JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf(";")).trim().replace(/;$/, ""));
  const api = sandbox.window.CZR_ANALYSIS;
  api.prepare();
  // v10.4 起：瞄准方向与出枪/弹道起点不判定为异常（人物俯仰有限制，瞄准/出枪位置本身没问题）
  const origin = api.data.alerts.filter((a) => a.kind === "origin");
  const aimAlerts = api.data.alerts.filter((a) => a.kind === "aim");
  ok(origin.length === 0, "origin 告警已停用（不再报头顶/脚底/背后/头顶上方）");
  ok(aimAlerts.length === 0, "真实样例无静默自瞄误报（aim）");
}

console.log(fails ? "\n" + fails + " 项失败" : "\n全部通过");
process.exit(fails ? 1 : 0);
