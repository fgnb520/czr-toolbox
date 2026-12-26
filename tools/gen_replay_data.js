// 用 assets/rcd.js 解析 .rcd，生成 3D 页 data/<id>.js（含 extra/bullets/entities/voices 分析字段）
// 用法: node tools/gen_replay_data.js <输入.rcd> <输出.js> [id]
const fs = require("fs");
const rcd = require("../assets/rcd.js");
const [, , input, output, idArg] = process.argv;
if (!input || !output) {
  console.error("用法: node tools/gen_replay_data.js <输入.rcd> <输出.js> [id]");
  process.exit(1);
}
const id = idArg || input.split("/").pop().replace(/\.rcd$/i, "");
const obj = rcd.convert(new Uint8Array(fs.readFileSync(input)), id);
fs.writeFileSync(output, "window.REPLAY=" + JSON.stringify(obj) + ";\n");
console.log("wrote", output, (fs.statSync(output).size / 1048576).toFixed(1) + "MB", "bullets", obj.bullets.length, "entities", obj.entities.length, "voices", obj.voices.length);
