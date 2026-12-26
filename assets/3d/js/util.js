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
})();
