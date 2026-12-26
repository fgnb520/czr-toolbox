#!/usr/bin/env node
/* record-state.ts 单测：回放设置规范化 / 路径与进度文案 / 横竖屏 / Worker 回包归一化 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-record-state.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/record-state.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const S = require(out);
let fail = 0, count = 0;
const ok = (n, c) => { count++; if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1) 默认值与 normalizeStyle 基本形态
ok("STYLE_DEFAULTS 默认值完整", S.STYLE_DEFAULTS.trailLife === 900 && S.STYLE_DEFAULTS.bulletColor === "#ffd65a" &&
  S.STYLE_DEFAULTS.teamColors.length === 4 && S.STYLE_DEFAULTS.glass === "off");
const dflt = S.normalizeStyle({});
ok("normalizeStyle 空对象 → 默认值", dflt.bullet === true && dflt.hit === true && dflt.aimBeam === true &&
  dflt.bulletLine === false && dflt.trailLife === 900 && eq(dflt.teamColors, S.STYLE_DEFAULTS.teamColors));
ok("normalizeStyle 接受 null/undefined", S.normalizeStyle(null).trailLife === 900 && S.normalizeStyle(undefined).glass === "off");

// 2) 旧字段兼容：bulletColor 为空(null) 且 bullet 为字符串颜色时搬到 bulletColor，布尔恢复 true；trailColor 为空时跟随
const legacy = S.normalizeStyle({ bullet: "#123456", bulletColor: null, trailColor: "" });
ok("旧字段 bullet 颜色 → bulletColor", legacy.bullet === true && legacy.bulletColor === "#123456" && legacy.trailColor === "#123456");
const legacy2 = S.normalizeStyle({ bullet: "#123456", bulletColor: "#abcdef", trailColor: "#111111" });
ok("新字段优先于旧字段", legacy2.bulletColor === "#abcdef" && legacy2.trailColor === "#111111");
ok("未给旧字段条件时 bulletColor 保持默认", S.normalizeStyle({ bullet: "#123456" }).bulletColor === "#ffd65a");

// 3) 布尔开关：只有 false 算关，bulletLine 只有 true 算开；其它原样透传
const bools = S.normalizeStyle({ bullet: false, hit: 0, bars: null, dist: "", aimBeam: false, aimGuide: 0, bulletLine: 1, namePitch: "yes" });
ok("布尔开关严格判定", bools.bullet === false && bools.hit === true && bools.bars === true && bools.dist === true &&
  bools.aimBeam === false && bools.aimGuide === true && bools.bulletLine === false && bools.namePitch === "yes");

// 4) 颜色兜底
const cols = S.normalizeStyle({ aimBeamColor: "", aimGuideColor: undefined, trailColor: "" });
ok("空颜色回退默认", cols.aimBeamColor === "#ffe08a" && cols.aimGuideColor === "#ffe08a" && cols.trailColor === "#ffd65a");
const cols2 = S.normalizeStyle({ aimBeamColor: "#101010", aimGuideColor: "#202020" });
ok("自定义颜色保留", cols2.aimBeamColor === "#101010" && cols2.aimGuideColor === "#202020");

// 5) 枚举兜底：dock*/glass
const enums = S.normalizeStyle({ dockHeader: "dock", dockBottom: "oops", dockReset: "hide", glass: "liq3" });
ok("dock 合法值保留、非法回退 orig", enums.dockHeader === "dock" && enums.dockBottom === "orig" && enums.dockReset === "hide");
ok("glass 合法值保留", enums.glass === "liq3");
ok("glass 非法值回退 off", S.normalizeStyle({ glass: "liq9" }).glass === "off");

// 6) trailLife 夹取 [200, 8000]，非法回退 900
ok("trailLife 下限夹取", S.clampTrailLife(50) === 200 && S.clampTrailLife(-5) === 200);
ok("trailLife 上限夹取", S.clampTrailLife(99999) === 8000);
ok("trailLife 字符串数字可解析", S.clampTrailLife("1200") === 1200);
ok("trailLife 非法回退 900", S.clampTrailLife("abc") === 900 && S.clampTrailLife(0) === 900 && S.clampTrailLife(undefined) === 900);

// 7) teamColors 补齐
const shortRaw = { teamColors: ["#000"] };
const shortTeam = S.normalizeStyle(shortRaw);
ok("teamColors 不足 4 个 → 默认颜色副本", eq(shortTeam.teamColors, S.STYLE_DEFAULTS.teamColors) && shortTeam.teamColors !== shortRaw.teamColors);
const five = ["#1", "#2", "#3", "#4", "#5"];
ok("teamColors ≥4 个原样保留", eq(S.normalizeStyle({ teamColors: five }).teamColors, five));

// 8) 不修改传入对象
const raw = { bullet: false, dockHeader: "bad", trailLife: 10 };
const norm = S.normalizeStyle(raw);
ok("normalizeStyle 不修改入参", raw.bullet === false && raw.dockHeader === "bad" && raw.trailLife === 10 && norm.dockHeader === "orig" && norm.trailLife === 200);

// 9) 文案/路径/查询串
ok("trailLifeText 毫秒 → 秒", S.trailLifeText(900) === "0.9s" && S.trailLifeText(1200) === "1.2s" && S.trailLifeText(200) === "0.2s");
ok("recordIdFromPath 去目录与 .rcd（大小写不敏感）", S.recordIdFromPath("a/b/123.rcd") === "123" && S.recordIdFromPath("/x/y/ABC.RCD") === "ABC" &&
  S.recordIdFromPath("dir/foo.bar.rcd") === "foo.bar" && S.recordIdFromPath("plain") === "plain" && S.recordIdFromPath("/") === "");
ok("wantsAnalysis 解析 analysis=1", S.wantsAnalysis("?analysis=1") === true && S.wantsAnalysis("analysis=1") === true &&
  S.wantsAnalysis("?analysis=0") === false && S.wantsAnalysis("") === false && S.wantsAnalysis("?x=1&analysis=1") === true);
ok("readProgressText 百分比 + MB", S.readProgressText(524288, 1048576) === "读取录像 50%（1.0 MB）" &&
  S.readProgressText(1, 3) === "读取录像 33%（0.0 MB）");
const fh = S.failNoticeHtml("boom");
ok("failNoticeHtml 前缀与返回按钮", fh.indexOf("读取失败：boom") === 0 && fh.indexOf('id="backToList"') > 0 && fh.indexOf("返回列表") > 0);

// 10) 横竖屏
ok("nextOrientation 横屏→竖屏 / 竖屏→横屏", S.nextOrientation(800, 600) === "portrait" && S.nextOrientation(600, 800) === "landscape" && S.nextOrientation(600, 600) === "landscape");
ok("orientationLabel 与目标方向对应", S.orientationLabel(800, 600) === "竖屏" && S.orientationLabel(600, 800) === "横屏" && S.orientationLabel(600, 600) === "横屏");

// 11) 错误归一化 + Worker 回包
ok("errorText 优先 message", S.errorText(new Error("bad")) === "bad" && S.errorText({ message: "m" }) === "m");
ok("errorText 回退 String", S.errorText("x") === "x" && S.errorText(null) === "null" && S.errorText({ message: "" }) === "[object Object]");
ok("workerOk 封装", eq(S.workerOk({ a: 1 }), { ok: true, obj: { a: 1 } }));
ok("workerFail 封装并归一化错误", eq(S.workerFail(new Error("boom")), { ok: false, error: "boom" }));
ok("workerOutcome 成功", eq(S.workerOutcome({ ok: true, obj: { x: 1 } }), { kind: "ok", obj: { x: 1 } }));
ok("workerOutcome 失败", eq(S.workerOutcome({ ok: false, error: "e" }), { kind: "error", message: "e" }));
ok("workerOutcome 无 error 但有 error 文案时判 error（保持原判定顺序）", eq(S.workerOutcome({ ok: true, obj: 0, error: "e" }), { kind: "error", message: "e" }));
ok("workerOutcome 空包/无 ok 无 error → fallback", S.workerOutcome({}).kind === "fallback" && S.workerOutcome(null).kind === "fallback" &&
  S.workerOutcome(undefined).kind === "fallback" && S.workerOutcome({ ok: true, obj: 0 }).kind === "fallback" &&
  S.workerOutcome({ ok: false }).kind === "fallback");

console.log(fail ? "FAILED " + fail + "/" + count : "全部通过（" + count + " 条断言）");
process.exit(fail ? 1 : 0);
