"use strict";
(() => {
  // web/src/util.ts
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function escHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ESC[c] || c);
  }
  function shortVersion(name) {
    return String(name == null ? "" : name).split("｜")[0];
  }
  window.CZR_UTIL = { clamp, escHtml, shortVersion };

  // web/src/updater.ts
  function parse(text) {
    try {
      const d = JSON.parse(text);
      return d && typeof d === "object" ? d : null;
    } catch (e) {
      return null;
    }
  }
  function isNewer(info, curCode) {
    return !!info && (Number(info.versionCode) || 0) > (Number(curCode) || 0);
  }
  function isForce(info, curCode) {
    if (!info) return false;
    return info.force === true || Number(info.minVersionCode) > 0 && (Number(curCode) || 0) < Number(info.minVersionCode);
  }
  function urlList(info) {
    const arr = [];
    if (info && Array.isArray(info.urls)) {
      for (const u of info.urls) if (u && arr.indexOf(u) < 0) arr.push(u);
    }
    if (info && info.url && arr.indexOf(info.url) < 0) arr.push(info.url);
    return arr;
  }
  function notesHTML(notes) {
    const lines = String(notes || "更新内容：修复问题、优化体验").replace(/\r/g, "").split("\n");
    const out = [];
    let open = false;
    const inline = (s) => escHtml(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    for (const raw of lines) {
      const l = raw.trim();
      if (!l) continue;
      const h = /^#{1,3}\s*(.+)$/.exec(l) || /^【(.+)】$/.exec(l);
      if (h) {
        if (open) out.push("</div>");
        out.push('<div class="upd-grp"><div class="upd-grp-t">' + inline(h[1]) + "</div>");
        open = true;
        continue;
      }
      if (!open) {
        out.push('<div class="upd-grp">');
        open = true;
      }
      const hi = /^[!※]/.test(l);
      const item = l.replace(/^\s*[-·•*]\s*/, "").replace(/^[!※]\s*/, "");
      out.push('<div class="upd-li' + (hi ? " upd-hi" : "") + '">' + inline(item) + "</div>");
    }
    if (open) out.push("</div>");
    return out.join("");
  }
  window.CZR_UPDATER = { parse, isNewer, isForce, urlList, notesHTML };
})();
