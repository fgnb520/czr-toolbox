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

  // web/src/notice.ts
  function merge(defaults, cached, remote) {
    const c = Object.assign({}, defaults);
    if (cached && typeof cached === "object") Object.assign(c, cached);
    if (remote && typeof remote === "object") Object.assign(c, remote);
    return c;
  }
  function homeHTML(c, esc = escHtml) {
    if (c.show === false || c.home === false) return "";
    return '<div class="home-notice" id="homeNotice"><span class="nh-badge">' + esc(c.badge || "公告") + '</span><div class="nh-text">' + esc(c.text || "") + '</div><button id="hnFollow" type="button">' + esc(c.linkText || "去抖音关注") + "</button></div>";
  }
  function todayStr(d = /* @__PURE__ */ new Date()) {
    const p2 = (n) => n < 10 ? "0" + n : "" + n;
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  }
  function shouldPopup(c, today, seenDay, seenId) {
    if (!today) return false;
    if (c.show === false || c.popup === false) return false;
    return !(seenDay === today && seenId === (c.id || ""));
  }
  window.CZR_NOTICE = { merge, homeHTML, todayStr, shouldPopup };
})();
