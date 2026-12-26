"use strict";
(() => {
  // web/src/theme.ts
  var ACCENTS = {
    gold: { n: "琥珀", c: "#f0cf94", d: "#c99a52", s: "#ffe8bd", t: "#f6e7c8", rgb: "240,207,148" },
    teal: { n: "松石", c: "#63ddbe", d: "#2f9e86", s: "#b7f6e7", t: "#e2fbf5", rgb: "99,221,190" },
    purple: { n: "暮紫", c: "#c99bff", d: "#7e5bc2", s: "#e6d4ff", t: "#f2eaff", rgb: "201,155,255" },
    blue: { n: "雾蓝", c: "#8fc4ff", d: "#4f7fc2", s: "#cfe4ff", t: "#e8f2ff", rgb: "143,196,255" },
    rose: { n: "樱粉", c: "#ffa3c7", d: "#c25488", s: "#ffd3e4", t: "#ffedf4", rgb: "255,163,199" }
  };
  var DEFAULT = { accent: "gold", bg: "", logo: "", bgBlur: 0, bgDim: 55, bgFrost: 0 };
  function read() {
    const t = { ...DEFAULT };
    try {
      const raw = JSON.parse(localStorage.getItem("czr_theme") || "null");
      if (raw && typeof raw === "object") {
        Object.keys(DEFAULT).forEach((k) => {
          if (raw[k] !== void 0) t[k] = raw[k];
        });
      }
    } catch (e) {
    }
    return t;
  }
  function accentOf(t) {
    const key = t && t.accent;
    return key && ACCENTS[key] || ACCENTS.gold;
  }
  function applyAccent(t) {
    const a = accentOf(t);
    try {
      const st = document.documentElement.style;
      st.setProperty("--gold", a.c);
      st.setProperty("--gold-deep", a.d);
      st.setProperty("--gold-soft", a.s);
      st.setProperty("--gold-text", a.t);
      st.setProperty("--gold-rgb", a.rgb);
    } catch (e) {
    }
  }
  function dimOf(t) {
    return Math.max(0, Math.min(0.95, (Number(t && t.bgDim) || 0) / 100));
  }
  function applyBgTo(t, el) {
    if (!el) return;
    try {
      if (t && t.bg) {
        const dim = dimOf(t);
        el.style.backgroundImage = `linear-gradient(rgba(4,8,14,${dim}), rgba(4,8,14,${dim})), url("${t.bg}")`;
        el.style.backgroundSize = "cover";
        el.style.backgroundPosition = "center";
        el.style.backgroundAttachment = "fixed";
      } else {
        el.style.backgroundImage = "";
      }
    } catch (e) {
    }
  }
  window.CZR_THEME = { ACCENTS, DEFAULT, read, accentOf, dimOf, applyAccent, applyBgTo };
})();
