import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const root = path.dirname(fileURLToPath(import.meta.url));
const a3d = path.resolve(root, "../assets/3d");
const jsdir = path.join(a3d, "js");
fs.mkdirSync(jsdir, { recursive: true });

// [入口名, 输出文件] — js/ 下的共享模块 + 覆盖 3D 页原有三个自包含脚本（rcd / record / audio）
const targets = [
  ["theme", path.join(jsdir, "theme.js")],
  ["util", path.join(jsdir, "util.js")],
  ["updater", path.join(jsdir, "updater.js")],
  ["notice", path.join(jsdir, "notice.js")],
  ["codex", path.join(jsdir, "codex.js")],
  ["list", path.join(jsdir, "list.js")],
  ["rcd", path.join(a3d, "rcd.js")],
  ["record", path.join(a3d, "record.js")],
  ["audio", path.join(a3d, "audio.js")],
  // 酒馆：TS 源 → assets/3d/tavern.js / tavern_lines.js（bundle 后统一 IIFE）
  ["tavern", path.join(a3d, "tavern.js")],
  ["tavern-lines", path.join(a3d, "tavern_lines.js")],
];

for (const [name, outfile] of targets) {
  await build({
    entryPoints: [path.join(root, "src", name + ".ts")],
    bundle: true,
    format: "iife",
    target: ["es2019"],
    charset: "utf8",
    outfile,
    legalComments: "none",
    logLevel: "warning",
    logOverride: { "commonjs-variable-in-esm": "silent" },
  });
  console.log("built", path.relative(path.resolve(root, ".."), outfile));
}

// 3D 页「经典脚本」（顶层声明共享全局词法作用域）：不能 bundle，逐文件 TS→JS 转译，保留原路径
const classic = ["render", "environment", "animation", "character", "player", "hand", "loadout", "skills", "analysis"];
for (const name of classic) {
  await build({
    entryPoints: [path.join(root, "src/scene3d", name + ".ts")],
    bundle: false,
    target: ["es2020"],
    charset: "utf8",
    outfile: path.join(a3d, name + ".js"),
    legalComments: "none",
    logLevel: "warning",
  });
  console.log("transpiled assets/3d/" + name + ".js");
}

// 3D 页 Worker 脚本（独立作用域，经典脚本，非 bundle）
await build({
  entryPoints: [path.join(root, "src/rcd_worker.ts")],
  bundle: false,
  target: ["es2020"],
  charset: "utf8",
  outfile: path.join(a3d, "rcd_worker.js"),
  legalComments: "none",
  logLevel: "warning",
});
console.log("transpiled assets/3d/rcd_worker.js");
