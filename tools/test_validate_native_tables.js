#!/usr/bin/env node
/* 校验脚本自测：运行 tools/validate_native_tables.mjs，要求 exit 0、无失败项、报告落盘。
   用法：node tools/test_validate_native_tables.js */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(ROOT, "tools/validate_native_tables.mjs");
const REPORT = path.join(ROOT, "docs/校验报告-模型动作音效.md");

let fail = 0;
let count = 0;
const ok = (name, cond, extra) => {
  count++;
  if (!cond) fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && extra ? "  " + extra : ""));
};

const run = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
ok("validate_native_tables.mjs 可运行", !run.error, run.error ? String(run.error.message) : "");
ok("校验脚本 exit 0", run.status === 0, `exit=${run.status}\n${(run.stderr || "").slice(0, 500)}`);

let res = null;
try {
  res = JSON.parse(run.stdout);
  ok("stdout 是可解析的 JSON 结果", !!res && typeof res === "object");
} catch (e) {
  ok("stdout 是可解析的 JSON 结果", false, e.message);
}

if (res) {
  const s = res.summary || {};
  ok("summary 结构完整（total/passed/failed/skipped/ok）",
    typeof s.total === "number" && typeof s.passed === "number" && typeof s.failed === "number" &&
    typeof s.skipped === "number" && typeof s.ok === "boolean");
  ok("校验项数 ≥ 25", s.total >= 25, `total=${s.total}`);
  ok("通过项数 > 0", s.passed > 0, `passed=${s.passed}`);
  ok("失败项为 0", s.failed === 0 && s.ok === true, `failed=${s.failed}`);
  ok("passed + failed + skipped === total", s.passed + s.failed + s.skipped === s.total,
    `${s.passed}+${s.failed}+${s.skipped} vs ${s.total}`);
  ok("checks 数组长度与 total 一致", Array.isArray(res.checks) && res.checks.length === s.total);
  ok("issues 为空", Array.isArray(res.issues) && res.issues.length === 0, `issues=${JSON.stringify(res.issues || []).slice(0, 200)}`);
  ok("结论是一句话", typeof res.conclusion === "string" && res.conclusion.length > 0 && !/[\r\n]/.test(res.conclusion));
  ok("模型 665 条对应", res.metrics && res.metrics.manifest_model_keys === 665 && res.metrics.index_model_keys === 665,
    `manifest=${res.metrics && res.metrics.manifest_model_keys}, index=${res.metrics && res.metrics.index_model_keys}`);
  ok("offset 连续无断点", res.metrics && res.metrics.model_pack && res.metrics.model_pack.gaps_or_overlaps === 0);
  ok("皮肤缺失模型 0", res.metrics && res.metrics.skin_assets && res.metrics.skin_assets.missing_models === 0);
  ok("骨骼 20 根且树深已统计", res.metrics && res.metrics.skeleton && res.metrics.skeleton.bones === 20 && res.metrics.skeleton.max_depth > 0,
    JSON.stringify(res.metrics && res.metrics.skeleton));
  ok("动画 227 clip", res.metrics && res.metrics.anim && res.metrics.anim.clips === 227);
  ok("抽查 10/10 命中 avatarPose", res.metrics && res.metrics.anim && res.metrics.anim.sampled &&
    res.metrics.anim.sampled.length === 10 && res.metrics.anim.sampled.every((x) => x.exists));
  ok("音效 9 武器全覆盖", res.metrics && res.metrics.sound && res.metrics.sound.weapons_covered === 9);
  ok("相机 head_bone=4", res.metrics && res.metrics.camera && res.metrics.camera.head_bone === 4);
}

if (fs.existsSync(REPORT)) {
  const md = fs.readFileSync(REPORT, "utf8");
  ok("报告文件存在", true);
  ok("报告含通过/失败项列表", md.includes("通过 / 失败项列表") && md.includes("PASS") &&
    (!res || res.summary.failed === 0 || md.includes("FAIL")));
  ok("报告含关键数字与结论", md.includes("关键数字") && md.includes("## 结论") && md.includes("## 发现的问题"));
  if (res) ok("报告结论与 JSON 一致", md.includes(res.conclusion));
} else {
  ok("报告文件存在", false, REPORT);
}

console.log(fail ? `FAILED ${fail}/${count}` : `✅ test_validate_native_tables 全部通过（${count} 项）`);
process.exit(fail ? 1 : 0);
