#!/usr/bin/env node
/* ============================================================================
 * 页面冒烟测试（可选，需 playwright-core + 本机 chromium headless）
 * 用法：node tools/smoke_pages.js
 * 起一个本地静态服务器（assets/3d）→ 依次打开 list.html / codex.html / tavern.html，
 * 检查关键元素出现且没有 pageerror。失败 exit 1。
 * ========================================================================== */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const BASE = path.join(ROOT, "assets/3d");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = decodeURIComponent((req.url || "/").split("?")[0]);
        const f = path.join(BASE, u === "/" ? "list.html" : u);
        if (!f.startsWith(BASE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end("404"); return; }
        res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" });
        fs.createReadStream(f).pipe(res);
      } catch (e) { res.writeHead(500); res.end("500"); }
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}
function findChrome() {
  const fixed = "/root/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell";
  if (fs.existsSync(fixed)) return fixed;
  try {
    const dir = "/root/.cache/ms-playwright";
    for (const d of fs.readdirSync(dir)) {
      const p = path.join(dir, d, "chrome-headless-shell-linux-arm64", "chrome-headless-shell");
      if (fs.existsSync(p)) return p;
    }
  } catch (e) {}
  return "";
}
(async () => {
  let chromium;
  for (const m of [path.join(ROOT, "web/node_modules/playwright-core"), "/tmp/pw/node_modules/playwright-core", "playwright-core"]) {
    try { chromium = require(m).chromium; break; } catch (e) {}
  }
  if (!chromium) { console.log("SKIP 未安装 playwright-core"); process.exit(0); }
  const bin = findChrome();
  if (!bin) { console.log("SKIP 未找到 chromium headless（仅在有 playwright 浏览器的机器跑）"); process.exit(0); }
  const srv = await serve();
  const base = "http://127.0.0.1:" + srv.address().port;
  const b = await chromium.launch({ headless: true, executablePath: bin, args: ["--no-sandbox"] });
  let fail = 0;
  const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? " — " + extra : "")); };
  const open = async (file, waitMs) => {
    const p = await b.newPage({ viewport: { width: 412, height: 900 } });
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(base + "/" + file, { waitUntil: "domcontentloaded" });
    await p.waitForTimeout(waitMs || 1200);
    return { p, errs };
  };
  try {
    { // list.html
      const { p, errs } = await open("list.html", 2000);
      const h1 = await p.locator("h1").innerText().catch(() => "");
      check("list.html 标题", h1.indexOf("超自然") >= 0, h1);
      check("list.html 无 pageerror", errs.length === 0, errs.slice(0, 2).join("; "));
      await p.close();
    }
    { // codex.html
      const { p, errs } = await open("codex.html", 1200);
      const h1 = await p.locator("h1").innerText().catch(() => "");
      check("codex.html 标题", h1.indexOf("资料库") >= 0, h1);
      check("codex.html 无 pageerror", errs.length === 0, errs.slice(0, 2).join("; "));
      await p.close();
    }
    { // tavern.html 微信外壳
      const { p, errs } = await open("tavern.html", 1200);
      check("tavern 微信聊天列表", await p.locator("#wxPageChats").isVisible(), "");
      const rows = await p.locator(".wx-chat-row").count();
      check("tavern 会话列表行数 > 0", rows > 0, String(rows));
      await p.locator(".wx-chat-row").first().click();
      await p.waitForTimeout(300);
      check("tavern 进入聊天（header 名字）", (await p.locator("#wxChatName").innerText()).length > 0, await p.locator("#wxChatName").innerText());
      await p.locator("#wxPlus").click();
      await p.waitForTimeout(150);
      check("tavern ＋ 面板打开", await p.locator("#wxPlusPanel").isVisible(), "");
      check("tavern 无 pageerror", errs.length === 0, errs.slice(0, 2).join("; "));
      await p.close();
    }
  } catch (e) { fail++; console.log("FAIL 冒烟异常:", e && e.message ? e.message : e); }
  await b.close();
  srv.close();
  console.log(fail ? "FAILED " + fail : "全部通过");
  process.exit(fail ? 1 : 0);
})();
