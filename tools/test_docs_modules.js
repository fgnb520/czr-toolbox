#!/usr/bin/env node
/* 文档同步校验：web/src/*.ts 每个源文件都必须在 docs/代码架构说明.md 里出现（保持文档不过期） */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const doc = fs.readFileSync(path.join(ROOT, "docs/代码架构说明.md"), "utf8");
const files = fs.readdirSync(path.join(ROOT, "web/src")).filter((f) => f.endsWith(".ts") && f !== "globals.d.ts");
const missing = files.filter((f) => doc.indexOf(f) < 0).sort();
if (missing.length) {
  console.log("FAIL 架构文档未登记:", missing.join(", "));
  console.log("→ 请补到 docs/代码架构说明.md 模块表");
  process.exit(1);
}
console.log("PASS " + files.length + " 个 TS 源文件都已在 docs/代码架构说明.md 登记");
