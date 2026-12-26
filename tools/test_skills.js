// 技能冷却/效果数据测试：rcd 84/150/151 解析 + data/skills.js 映射
// 用法: node tools/test_skills.js
const fs = require("fs"), vm = require("vm");
const path = require("path");
const root = path.dirname(__dirname);
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// 1) 技能配置数据
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(root + "/assets/3d/data/skills.js", "utf8"), ctx);
const SK = ctx.window.CZR_SKILLS;
ok(SK && Object.keys(SK.skills).length > 50, "skills.js 技能定义数量 " + (SK ? Object.keys(SK.skills).length : 0));
ok(SK.skills["13"] && SK.skills["13"].n === "遁影藏踪" && SK.skills["13"].cd === 30000, "逍遥技能 13=遁影藏踪 cd30000");
ok(SK.skills["44"] && SK.skills["44"].n === "游园惊梦" && SK.skills["44"].cd === 80000, "月技能 44=游园惊梦 cd80000");
ok(SK.skills["55"] && SK.skills["55"].n === "匿影潜行", "无心技能 55=匿影潜行");
ok(SK.roles["5"].join(",") === "13,14,15", "role 5 技能列表 13,14,15");
ok(!!SK.skills["44"].i && SK.skills["44"].i.startsWith("data:image/png"), "技能 44 带图标");

// 2) rcd 解析技能实体
const P = require(root + "/assets/3d/rcd.js");
const buf = fs.readFileSync("/sdcard/Download/DSH-Go/Record-export/5524527323743.rcd");
const game = P.convert(buf, "test");
ok(game.skills && game.skills.length === 58, "rcd 技能实体 58 个 (实际 " + (game.skills ? game.skills.length : 0) + ")");
const withSkills = game.players.filter((p) => p.skills && p.skills.length);
ok(withSkills.length === 10, "10 名玩家都挂到技能实体");
const xiaoyao = game.players.find((p) => p.name === "抖音浮光打凉席");
const s13 = xiaoyao.skills.find((s) => s.skillId === 13);
ok(!!s13 && s13.cd.length > 50 && s13.cd[0][2] === 30000, "逍遥 13 冷却序列存在且 max=30000");
ok(s13.st.some((r) => r[1] === 2 && r[2] === 0), "逍遥 13 有 2 层充能状态");
const yue = game.players.find((p) => p.name === "夜花晓晓");
const s44 = yue.skills.find((s) => s.skillId === 44);
ok(!!s44 && s44.cd.some((r) => r[1] === 80000 && r[2] === 80000), "月 44 释放时冷却 80000/80000");
ok(yue.extra["149"].some((r) => r[1] === s44.e), "月 149 事件引用了技能实体");

// 3) 冷却随时间下降（分段以录像为准）
const row = s44.cd.find((r) => r[1] === 39425);
ok(!!row, "月 44 冷却中间值 39425 存在");

console.log(fails ? "\n" + fails + " 项失败" : "\n全部通过");
process.exit(fails ? 1 : 0);
