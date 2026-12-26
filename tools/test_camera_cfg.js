#!/usr/bin/env node
/* camera.json 校验：字段齐全、数值范围、head_bone=4、0<fov<120、dist>0 */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const FILE = path.join(ROOT, "assets/3d/data/native/camera.json");

let fail = 0;
const ok = (n, c) => {
  if (!c) fail++;
  console.log((c ? "PASS " : "FAIL ") + n);
};
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

let cfg;
try {
  cfg = JSON.parse(fs.readFileSync(FILE, "utf8"));
  ok("camera.json 可解析", true);
} catch (e) {
  ok("camera.json 可解析: " + e.message, false);
  console.log("FAILED 1");
  process.exit(1);
}

const required = [
  "fov_tp",
  "fov_fp",
  "dist",
  "pivot_h",
  "shoulder_r",
  "transition_ms",
  "head_bone",
  "move_thresholds",
  "anim_fade_ms",
  "source",
];
for (const k of required) ok("字段存在: " + k, Object.prototype.hasOwnProperty.call(cfg, k));

ok("fov_tp 是数字且 0<fov<120", isNum(cfg.fov_tp) && cfg.fov_tp > 0 && cfg.fov_tp < 120);
ok("fov_fp 是数字且 0<fov<120", isNum(cfg.fov_fp) && cfg.fov_fp > 0 && cfg.fov_fp < 120);
ok("dist > 0", isNum(cfg.dist) && cfg.dist > 0);
ok("pivot_h > 0", isNum(cfg.pivot_h) && cfg.pivot_h > 0);
ok("shoulder_r 是数字", isNum(cfg.shoulder_r));
ok("transition_ms > 0", isNum(cfg.transition_ms) && cfg.transition_ms > 0);
ok("head_bone === 4", cfg.head_bone === 4);
ok(
  "move_thresholds 含 walk/run 且为数字",
  !!cfg.move_thresholds &&
    isNum(cfg.move_thresholds.walk) &&
    isNum(cfg.move_thresholds.run) &&
    cfg.move_thresholds.walk >= 0 &&
    cfg.move_thresholds.run >= 0 &&
    cfg.move_thresholds.run >= cfg.move_thresholds.walk,
);
ok("anim_fade_ms >= 0", isNum(cfg.anim_fade_ms) && cfg.anim_fade_ms >= 0);
ok("source 非空字符串", typeof cfg.source === "string" && cfg.source.trim().length > 0);

console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
