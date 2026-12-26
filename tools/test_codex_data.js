/* 资料库纯逻辑（web/src/codex-data.ts）单测
 * 用法: node tools/test_codex_data.js
 * 先用 web/node_modules 里的 esbuild 把 TS 编译成 /tmp/codex-data.cjs，再 require 断言。
 */
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.dirname(__dirname);
const src = path.join(root, "web", "src", "codex-data.ts");
const esbuild = path.join(root, "web", "node_modules", ".bin", "esbuild");
const out = "/tmp/codex-data.cjs";

function check(name, cond) {
  console.log((cond ? "PASS " : "FAIL ") + name);
  if (!cond) fails++;
}
let fails = 0;

try {
  execFileSync(esbuild, [src, "--format=cjs", "--outfile=" + out], { stdio: "pipe" });
  const D = require(out);

  // 1) parseRoleHash：只认角色表中 id<100 的角色
  const hashRoles = { 3: ["零", []], 150: ["怪物", []] };
  check("parseRoleHash('#role=3') === '3'", D.parseRoleHash("#role=3", hashRoles) === "3");
  check("parseRoleHash('#role=999') === null", D.parseRoleHash("#role=999", hashRoles) === null);
  check("parseRoleHash('role=abc') === null", D.parseRoleHash("role=abc", hashRoles) === null);
  check("parseRoleHash('#role=150')（怪物 id>=100）=== null", D.parseRoleHash("#role=150", hashRoles) === null);

  // 2) roleSkins：原皮(2 发型 / 3 头 / 7 套装) + 同前缀套装，缺 suit 的忽略
  const roles = {
    1: ["测试角色", [101, 102, 103]],
    2: ["二号角色", []],
    3: ["三号角色", []],
  };
  const clothes = {
    101: [2, "原皮", "g_character_demo_hair"],
    102: [3, "原皮", "g_character_demo_head"],
    103: [7, "原皮", "g_character_demo_body"],
    201: [7, "新套装", "g_character_demo_suit2"],
    202: [2, "缺套装", "g_character_demo_hair2"],
  };
  const res = D.roleSkins("1", roles, clothes);
  const skins = res && res.skins;
  check("roleSkins 返回 skins 数组", Array.isArray(skins));
  check("skins 长度 === 2（原皮 + 新套装，缺 suit 的被忽略）", skins.length === 2);
  check("首个皮肤 name === '原皮'", skins[0].name === "原皮");
  check("原皮 base === true 且含 3 个模型", skins[0].base === true && skins[0].models.length === 3);
  check(
    "新套装回退原皮发型/头模",
    skins[1].name === "新套装" &&
      JSON.stringify(skins[1].models) ===
        JSON.stringify(["g_character_demo_suit2", "g_character_demo_hair", "g_character_demo_head"])
  );
  check("缺 suit 的条目未进入皮肤列表", !skins.some((s) => s.name === "缺套装"));
} catch (err) {
  console.error("测试执行出错：", err && err.stderr ? String(err.stderr) : err);
  fails++;
}

if (fails === 0) {
  console.log("全部通过");
  process.exit(0);
} else {
  console.log(fails + " 项失败");
  process.exit(1);
}
