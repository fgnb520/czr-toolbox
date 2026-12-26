"use strict";
importScripts("rcd.js");
self.onmessage = function(e) {
  try {
    const d = e.data || {};
    const buf = new Uint8Array(d.buf);
    const obj = d.stats && self.rcdParse.stats ? self.rcdParse.stats(buf) : self.rcdParse.convert(buf, d.id || "");
    self.postMessage({ ok: true, obj });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err) });
  }
};
