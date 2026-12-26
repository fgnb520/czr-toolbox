#!/usr/bin/env node
/* 文档同步校验：web/src/*.ts 里出现的 czr_* 键必须都登记在 docs/持久化数据.md */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const srcDir = path.join(ROOT, "web/src");
const doc = fs.readFileSync(path.join(ROOT, "docs/持久化数据.md"), "utf8");
const keys = new Set();
for (const f of fs.readdirSync(srcDir).filter((x) => x.endsWith(".ts"))) {
  const s = fs.readFileSync(path.join(srcDir, f), "utf8");
  const re = /"(czr_[a-zA-Z0-9_]+)"/g;
  let m;
  while ((m = re.exec(s))) keys.add(m[1]);
}
const missing = [...keys].filter((k) => doc.indexOf(k) < 0).sort();
if (missing.length) {
  console.log("FAIL 未登记的持久化键:", missing.join(", "));
  console.log("→ 请补到 docs/持久化数据.md（并在 web/src/storage.ts 加常量）");
  process.exit(1);
}
console.log("PASS " + keys.size + " 个 czr_* 键都已登记在 docs/持久化数据.md");
