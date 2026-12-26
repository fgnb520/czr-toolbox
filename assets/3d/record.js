"use strict";
(() => {
  // web/src/record-voice.ts
  function sortedVoices(game2, cache) {
    const src = game2 && Array.isArray(game2.voices) ? game2.voices : [];
    if (cache && cache.for === game2 && cache.list) return cache.list;
    const list = src.slice().sort((a, b) => a.t - b.t);
    if (cache) {
      cache.for = game2;
      cache.list = list;
    }
    return list;
  }
  function voicesInWindow(voices, t, back = 500, ahead = 120) {
    const lowT = t - back;
    let lo = 0, hi = voices.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (voices[mid].t < lowT) lo = mid + 1;
      else hi = mid;
    }
    const out = [];
    for (let i = lo; i < voices.length && voices[i].t <= t + ahead; i++) out.push(voices[i]);
    return out;
  }
  function prunePlayed(played, t, keep = 800) {
    for (const v of played) if (t < v.t - keep) played.delete(v);
  }

  // web/src/record-state.ts
  var DOCK_MODES = ["orig", "dock", "hide"];
  var GLASS_MODES = ["off", "liq1", "liq2", "liq3", "liq4"];
  var STYLE_DEFAULTS = {
    bullet: true,
    hit: true,
    bars: true,
    dist: true,
    aimBeam: true,
    aimBeamColor: "#ffe08a",
    namePitch: false,
    nameHeld: false,
    nameInv: false,
    aimGuide: true,
    aimGuideColor: "#ffe08a",
    aimGuideName: true,
    aimGuideHp: true,
    aimGuideHeld: true,
    aimGuideInv: true,
    dockHeader: "orig",
    dockBottom: "orig",
    dockReset: "orig",
    glass: "off",
    bulletLine: false,
    bulletColor: "#ffd65a",
    trailColor: "#ffd65a",
    trailLife: 900,
    hp: "#63ddbe",
    hpAlert: true,
    stamina: "#f4c478",
    teamColors: ["#59cedf", "#ffbd69", "#c999ff", "#75dea0"]
  };
  function clampTrailLife(v, fallback = STYLE_DEFAULTS.trailLife) {
    return Math.max(200, Math.min(8e3, +v || fallback));
  }
  function normalizeStyle(raw) {
    const s = Object.assign({}, STYLE_DEFAULTS, raw || {});
    if (s.bulletColor == null && typeof s.bullet === "string") s.bulletColor = s.bullet;
    s.bullet = s.bullet !== false;
    s.hit = s.hit !== false;
    s.bars = s.bars !== false;
    s.dist = s.dist !== false;
    s.aimBeam = s.aimBeam !== false;
    if (!s.aimBeamColor) s.aimBeamColor = STYLE_DEFAULTS.aimBeamColor;
    s.bulletLine = s.bulletLine === true;
    s.aimGuide = s.aimGuide !== false;
    if (!s.aimGuideColor) s.aimGuideColor = STYLE_DEFAULTS.aimGuideColor;
    for (const k of ["dockHeader", "dockBottom", "dockReset"]) {
      if (DOCK_MODES.indexOf(s[k]) < 0) s[k] = "orig";
    }
    if (GLASS_MODES.indexOf(s.glass) < 0) s.glass = "off";
    if (!s.trailColor) s.trailColor = s.bulletColor || STYLE_DEFAULTS.trailColor;
    s.trailLife = clampTrailLife(s.trailLife);
    if (!Array.isArray(s.teamColors) || s.teamColors.length < 4) s.teamColors = STYLE_DEFAULTS.teamColors.slice();
    return s;
  }
  function trailLifeText(ms) {
    return (ms / 1e3).toFixed(1) + "s";
  }
  function recordIdFromPath(path) {
    return (path || "").split("/").pop().replace(/\.rcd$/i, "");
  }
  function wantsAnalysis(search) {
    return new URLSearchParams(search || "").get("analysis") === "1";
  }
  function readProgressText(loaded, total) {
    return "读取录像 " + Math.round(loaded / total * 100) + "%（" + (total / 1048576).toFixed(1) + " MB）";
  }
  function failNoticeHtml(msg) {
    return "读取失败：" + msg + '　<button id="backToList" style="margin-left:6px;padding:3px 9px;border-radius:6px;border:1px solid #3a5566;background:#1f6f5c;color:#fff;font-size:12px">返回列表</button>';
  }
  function nextOrientation(width, height) {
    return width > height ? "portrait" : "landscape";
  }
  function orientationLabel(width, height) {
    return width > height ? "竖屏" : "横屏";
  }
  function errorText(err) {
    return String(err && err.message || err);
  }
  function workerOutcome(data) {
    const d = data || {};
    if (d.ok && d.obj) return { kind: "ok", obj: d.obj };
    if (d.error) return { kind: "error", message: String(d.error) };
    return { kind: "fallback" };
  }

  // web/src/record.ts
  (function() {
    "use strict";
    const $2 = (id) => document.getElementById(id);
    function toast(msg) {
      const n = $2("notice");
      if (n) n.textContent = msg;
    }
    function convertRcd(buf, id) {
      return new Promise((resolve, reject) => {
        let w = null;
        let done = false;
        const fallback = () => {
          if (done) return;
          done = true;
          try {
            resolve(rcdParse.convert(buf, id));
          } catch (e) {
            reject(e);
          }
        };
        try {
          w = new Worker("rcd_worker.js");
        } catch (e) {
          fallback();
          return;
        }
        const timer = setTimeout(() => {
          try {
            w.terminate();
          } catch (e) {
          }
          fallback();
        }, 3e4);
        w.onmessage = (ev) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try {
            w.terminate();
          } catch (e) {
          }
          const r = workerOutcome(ev.data);
          if (r.kind === "ok") resolve(r.obj);
          else if (r.kind === "error") reject(new Error(r.message));
          else fallback();
        };
        w.onerror = () => {
          clearTimeout(timer);
          try {
            w.terminate();
          } catch (e) {
          }
          fallback();
        };
        try {
          const copy = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          w.postMessage({ id, buf: copy }, [copy]);
        } catch (e) {
          clearTimeout(timer);
          try {
            w.terminate();
          } catch (e2) {
          }
          fallback();
        }
      });
    }
    function fail(msg) {
      const n = $2("notice");
      if (!n) return;
      n.innerHTML = failNoticeHtml(msg);
      const b = $2("backToList");
      if (b) b.onclick = () => location.replace("list.html#home");
    }
    window.loadPick = async function(path) {
      toast("读取 " + path.split("/").pop() + " …");
      try {
        const id = recordIdFromPath(path);
        const uri = Android.prep(path);
        if (uri.indexOf("ERR") === 0) throw new Error(uri.slice(4));
        const buf = await new Promise((res, rej) => {
          const x = new XMLHttpRequest();
          x.open("GET", uri, true);
          x.responseType = "arraybuffer";
          x.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              toast(readProgressText(ev.loaded, ev.total));
            }
          };
          x.onload = () => {
            if (x.status === 0 || x.status === 200) res(new Uint8Array(x.response));
            else rej(new Error("HTTP " + x.status));
          };
          x.onerror = () => rej(new Error("网络/文件读取失败"));
          x.send();
        });
        toast("解析中…（后台线程）");
        await new Promise((r) => setTimeout(r, 30));
        const obj = await convertRcd(buf, id);
        window.REPLAY_CACHE = window.REPLAY_CACHE || {};
        window.REPLAY_CACHE[id] = obj;
        toast("已解析，加载中…");
        openGame(id);
        if (wantsAnalysis(location.search)) {
          let tries = 0;
          const timer = setInterval(() => {
            tries++;
            const A = window.CZR_ANALYSIS;
            if (A && A.data && A.data.ready) {
              clearInterval(timer);
              try {
                A.openPanel();
              } catch (e) {
              }
            } else if (tries > 80) clearInterval(timer);
          }, 250);
        }
      } catch (e) {
        const err = e;
        console.error(err);
        fail(errorText(err));
      }
    };
    const sel = $2("game");
    if (!sel) return;
    sel.style.display = "none";
    const btn = document.createElement("button");
    btn.id = "pickGame";
    btn.textContent = "← 退出回放";
    btn.style.cssText = "margin-left:6px;padding:4px 10px;border-radius:6px;border:1px solid #3a5566;background:#1f6f5c;color:#fff;font-size:12px";
    sel.parentNode.insertBefore(btn, sel.nextSibling);
    btn.onclick = () => {
      location.replace("list.html#home");
    };
    const ob = document.createElement("button");
    ob.id = "orientBtn";
    ob.textContent = "横屏";
    ob.style.cssText = "margin-left:4px;padding:4px 8px;border-radius:6px;border:1px solid #3a5566;background:#1c2735;color:#e7eef7;font-size:12px";
    btn.parentNode.insertBefore(ob, btn.nextSibling);
    const syncOrient = () => {
      ob.textContent = orientationLabel(window.innerWidth, window.innerHeight);
    };
    ob.onclick = () => {
      const target = nextOrientation(window.innerWidth, window.innerHeight);
      try {
        localStorage.setItem("czr_orient", target);
      } catch (e) {
      }
      if (typeof Android !== "undefined" && Android.setOrientation)
        Android.setOrientation(target);
    };
    try {
      const saved = localStorage.getItem("czr_orient");
      if (saved && typeof Android !== "undefined" && Android.setOrientation)
        Android.setOrientation(saved);
    } catch (e) {
    }
    window.addEventListener("resize", syncOrient);
    syncOrient();
  })();
  (function() {
    "use strict";
    let soundOn = false;
    window.CZR_SOUND_ON = soundOn;
    const played = /* @__PURE__ */ new Set();
    let voiceCache = null, voiceCacheFor = null;
    const voiceCacheRef = { for: voiceCacheFor, list: voiceCache };
    function sorted(game2) {
      const list = sortedVoices(game2, voiceCacheRef);
      voiceCacheFor = voiceCacheRef.for;
      voiceCache = voiceCacheRef.list;
      return list;
    }
    window.playVoice = function(link) {
      if (!link) return;
      try {
        const a = new Audio(link);
        a.play().catch(() => {
        });
      } catch (e) {
      }
    };
    window.CZR_VOICE = {
      enabled: () => soundOn,
      tick(game2, t) {
        if (!soundOn || !game2 || !game2.voices) return;
        const vs = sorted(game2);
        for (const v of voicesInWindow(vs, t)) {
          if (!played.has(v)) {
            played.add(v);
            window.playVoice(v.link || "");
          }
        }
        prunePlayed(played, t);
      }
    };
    const btn = document.getElementById("sound");
    if (btn) {
      btn.onclick = () => {
        soundOn = !soundOn;
        window.CZR_SOUND_ON = soundOn;
        btn.textContent = soundOn ? "🔊 声音" : "🔇 声音";
        btn.classList.toggle("active", soundOn);
        if (window.CZR_AUDIO_SET_MUTED) window.CZR_AUDIO_SET_MUTED(!soundOn);
      };
      btn.title = "语音与游戏音效开关";
    }
  })();
  (function() {
    "use strict";
    const DEFAULTS = STYLE_DEFAULTS;
    let style;
    try {
      style = normalizeStyle(JSON.parse(localStorage.getItem("czr_style") || "{}"));
    } catch (e) {
      style = normalizeStyle({});
    }
    const applyGlass = function() {
      try {
        const st = window.CZR_STYLE || {};
        const cl = document.body.classList;
        cl.remove("liq1", "liq2", "liq3", "liq4");
        if (st.glass && st.glass !== "off") cl.add(st.glass);
      } catch (e) {
      }
    };
    window.applyGlassTheme = applyGlass;
    applyGlass();
    window.CZR_STYLE = style;
    const applyTeamColors = () => {
      try {
        for (let i = 0; i < 4; i++) colors[i + 1] = style.teamColors[i] || DEFAULTS.teamColors[i];
        if (window.buildMapFilters) window.buildMapFilters();
      } catch (e) {
      }
      dirty = true;
    };
    applyTeamColors();
    const syncAnalysis = () => {
      const A = window.CZR_ANALYSIS;
      if (!A || !A.show) return;
      A.show.bullet = style.bullet;
      A.show.hit = style.hit;
      A.show.bars = style.bars;
      A.show.dist = style.dist;
      A.show.aimBeam = style.aimBeam !== false;
      A.show.aimBeamColor = style.aimBeamColor;
      A.show.bulletLine = style.bulletLine === true;
      A.show.aim = false;
      A.show.trailColor = style.trailColor;
      A.show.trailLife = style.trailLife;
    };
    syncAnalysis();
    const dockGroups = {
      dockHeader: ["immersive", "analysis", "styleBtn", "stats", "help"],
      dockBottom: ["displayBtn", "loop", "names", "sound", "shot", "full"],
      dockReset: ["reset", "labelBtn"]
    };
    const dockOrig = /* @__PURE__ */ new Map();
    const applyDockLayout = function() {
      const dock = document.getElementById("sideDock");
      const body = document.getElementById("sideDockBody");
      if (!dock || !body) return;
      const st = window.CZR_STYLE || {};
      let any = false;
      for (const g in dockGroups) {
        const mode = st[g] || "orig";
        if (mode === "dock") any = true;
        for (const id of dockGroups[g]) {
          const el = document.getElementById(id);
          if (!el) continue;
          if (!dockOrig.has(id)) dockOrig.set(id, { parent: el.parentNode, next: el.nextSibling });
          const o = dockOrig.get(id);
          if (mode === "dock") {
            el.style.display = "";
            if (el.parentNode !== body) body.appendChild(el);
          } else if (mode === "hide") {
            el.style.display = "none";
          } else {
            el.style.display = "";
            if (o.parent && el.parentNode !== o.parent) o.parent.insertBefore(el, o.next);
          }
        }
      }
      dock.hidden = !any;
      if (any) {
        try {
          dock.classList.toggle("open", localStorage.getItem("czr_dock_open") !== "0");
        } catch (e) {
        }
      }
    };
    window.applyDockLayout = applyDockLayout;
    try {
      const tg = document.getElementById("sideDockToggle");
      if (tg) tg.onclick = () => {
        const d = document.getElementById("sideDock");
        if (!d) return;
        const o = d.classList.toggle("open");
        try {
          localStorage.setItem("czr_dock_open", o ? "1" : "0");
        } catch (e) {
        }
      };
    } catch (e) {
    }
    applyDockLayout();
    window.openStylePanel = function() {
      if (typeof game === "undefined" || !game) return;
      const s = window.CZR_STYLE;
      const dockSel = (id, v) => '<select id="' + id + '" style="flex:1;min-width:90px;background:#16222f;color:#e8f1fa;border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:4px 6px;font:inherit;font-size:12px">' + [["orig", "原位"], ["dock", "侧边栏"], ["hide", "隐藏"]].map(([k, t]) => '<option value="' + k + '"' + ((v || "orig") === k ? " selected" : "") + ">" + t + "</option>").join("") + "</select>";
      const sw = (id, checked, title, desc) => '<label class="swrow" for="' + id + '"><span class="swtxt"><b>' + title + "</b><em>" + desc + '</em></span><input type="checkbox" id="' + id + '" ' + (checked ? "checked" : "") + '><span class="swbox"></span></label>';
      dialog(
        "设置",
        '<div class="stsec">绘制开关</div>' + sw("stBullet", s.bullet !== false, "弹道绘制", "显示子弹弹道与拖尾（包括所有子弹）") + sw("stBulletLine", s.bulletLine === true, "弹道直线", "直接从出射点画到末射点（不画逐帧拖尾）") + sw("stHit", s.hit !== false, "伤害绘制", "显示伤害/回血数值（+多少 / −多少）") + sw("stBars", s.bars !== false, "血条绘制", "除显示名字外，是否显示血条和体力条") + sw("stDist", s.dist !== false, "距离绘制", "显示其他玩家与当前玩家的距离") + sw("stAimBeam", s.aimBeam !== false, "瞄准射线", "所有玩家从准星向前画一条无限长射线（自由视角下对比弹道/静默自瞄用）") + sw("stNamePitch", s.namePitch === true, "名字下·俯仰角", "名字下方显示该玩家当前视角俯仰角") + sw("stNameHeld", s.nameHeld === true, "名字下·手持物品", "名字下方显示当前手持物品名") + sw("stNameInv", s.nameInv === true, "名字下·物品栏", "名字下方显示该玩家物品栏内容") + sw("stAimGuide", s.aimGuide !== false, "准星牵引", "准星离最近的人画牵引线，左侧显示名字/血量/装备栏/手持") + '<div class="strow"><span>牵引颜色</span><input type="color" id="stAimGuideColor" value="' + (s.aimGuideColor || "#ffe08a") + '"></div>' + sw("stAimGuideName", s.aimGuideName !== false, "牵引·名字", "显示该玩家名字") + sw("stAimGuideHp", s.aimGuideHp !== false, "牵引·血量", "显示 HP") + sw("stAimGuideHeld", s.aimGuideHeld !== false, "牵引·手持物品", "显示当前手持物品") + sw("stAimGuideInv", s.aimGuideInv !== false, "牵引·装备栏", "显示物品栏内容") + '<div class="stsec">颜色</div><div class="strow"><span>弹道颜色</span><input type="color" id="stBulletColor" value="' + (s.bulletColor || "#ffd65a") + '"></div><div class="strow"><span>拖尾颜色</span><input type="color" id="stTrailColor" value="' + (s.trailColor || s.bulletColor || "#ffd65a") + '"></div><div class="strow"><span>瞄准射线颜色</span><input type="color" id="stAimBeamColor" value="' + (s.aimBeamColor || "#ffe08a") + '"></div><div class="strow"><span>存在时间</span><input type="range" id="stTrailLife" min="300" max="3000" step="100" value="' + (s.trailLife || DEFAULTS.trailLife) + '" style="flex:1;min-width:110px;accent-color:#ffd18b"><b id="stTrailLifeVal" style="min-width:46px;text-align:right;color:#ffd18b">' + trailLifeText(s.trailLife || DEFAULTS.trailLife) + '</b></div><div class="strow"><span>血条颜色</span><input type="color" id="stHp" value="' + s.hp + '"><label class="stchk"><input type="checkbox" id="stHpAlert" ' + (s.hpAlert !== false ? "checked" : "") + '> 低血量变色</label></div><div class="strow"><span>体力条颜色</span><input type="color" id="stSta" value="' + s.stamina + '"></div><div class="stsec">队伍颜色</div><div class="strow"><span>1 号队伍</span><input type="color" id="stTeam1" value="' + (s.teamColors[0] || "#59cedf") + '"></div><div class="strow"><span>2 号队伍</span><input type="color" id="stTeam2" value="' + (s.teamColors[1] || "#ffbd69") + '"></div><div class="strow"><span>3 号队伍</span><input type="color" id="stTeam3" value="' + (s.teamColors[2] || "#c999ff") + '"></div><div class="strow"><span>4 号队伍</span><input type="color" id="stTeam4" value="' + (s.teamColors[3] || "#75dea0") + '"></div><div class="stsec">液态玻璃</div><div class="strow"><span>玻璃风格</span><select id="stGlass" style="flex:1;min-width:90px;background:#16222f;color:#e8f1fa;border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:4px 6px;font:inherit;font-size:12px">' + [["off", "关闭（原样式）"], ["liq1", "冰蓝液态玻璃"], ["liq2", "极光紫玻璃"], ["liq3", "琥珀金玻璃"], ["liq4", "墨玉玻璃"]].map(([k, t]) => '<option value="' + k + '"' + ((s.glass || "off") === k ? " selected" : "") + ">" + t + "</option>").join("") + '</select></div><div class="stsec">按键排布 / 侧边栏</div><div class="strow"><span>顶部工具（分析/设置/统计/帮助/沉浸）</span>' + dockSel("stDockHeader", s.dockHeader) + '</div><div class="strow"><span>底部工具（显示/循环/标识/声音/截图/全屏）</span>' + dockSel("stDockBottom", s.dockBottom) + '</div><div class="strow"><span>重置视角 / 标识按钮</span>' + dockSel("stDockReset", s.dockReset) + '</div><p class="sthint">选「侧边栏」的按键会收进屏幕右侧的 ≡ 里，点 ≡ 展开/收起。</p><p class="sthint">开关和颜色保存在本机，修改后立即生效。</p><div class="stfoot"><button class="stbtn" id="stReset">恢复默认</button><button class="stbtn" id="stDone">完成</button></div><p class="sthint" style="text-align:center;margin-top:14px">浮光超自然工具箱 · 1.1308 ｜ 抖音浮光制作</p>'
      );
      const apply = () => {
        s.bullet = $("stBullet").checked;
        s.hit = $("stHit").checked;
        s.bars = $("stBars").checked;
        s.dist = $("stDist").checked;
        s.aimBeam = $("stAimBeam").checked;
        s.aimBeamColor = $("stAimBeamColor").value;
        s.namePitch = $("stNamePitch").checked;
        s.nameHeld = $("stNameHeld").checked;
        s.nameInv = $("stNameInv").checked;
        s.aimGuide = $("stAimGuide").checked;
        s.aimGuideColor = $("stAimGuideColor").value;
        s.aimGuideName = $("stAimGuideName").checked;
        s.aimGuideHp = $("stAimGuideHp").checked;
        s.aimGuideHeld = $("stAimGuideHeld").checked;
        s.aimGuideInv = $("stAimGuideInv").checked;
        s.bulletLine = $("stBulletLine").checked;
        s.bulletColor = $("stBulletColor").value;
        s.trailColor = $("stTrailColor").value;
        s.trailLife = +$("stTrailLife").value || DEFAULTS.trailLife;
        $("stTrailLifeVal").textContent = trailLifeText(s.trailLife);
        s.hp = $("stHp").value;
        s.hpAlert = $("stHpAlert").checked;
        s.stamina = $("stSta").value;
        s.teamColors = [$("stTeam1").value, $("stTeam2").value, $("stTeam3").value, $("stTeam4").value];
        s.dockHeader = $("stDockHeader").value;
        s.dockBottom = $("stDockBottom").value;
        s.dockReset = $("stDockReset").value;
        s.glass = $("stGlass").value;
        try {
          window.applyGlassTheme && window.applyGlassTheme();
        } catch (e) {
        }
        syncAnalysis();
        try {
          window.applyDockLayout && window.applyDockLayout();
        } catch (e) {
        }
        applyTeamColors();
        try {
          localStorage.setItem("czr_style", JSON.stringify(s));
        } catch (e) {
        }
        dirty = true;
      };
      for (const id of ["stBullet", "stBulletLine", "stHit", "stBars", "stDist", "stHpAlert", "stAimBeam", "stNamePitch", "stNameHeld", "stNameInv", "stAimGuide", "stAimGuideName", "stAimGuideHp", "stAimGuideHeld", "stAimGuideInv", "stDockHeader", "stDockBottom", "stDockReset", "stGlass"]) $(id).onchange = apply;
      for (const id of ["stBulletColor", "stTrailColor", "stAimBeamColor", "stAimGuideColor", "stTrailLife", "stHp", "stSta", "stTeam1", "stTeam2", "stTeam3", "stTeam4"]) $(id).oninput = apply;
      $("stReset").onclick = () => {
        Object.assign(s, DEFAULTS);
        s.teamColors = DEFAULTS.teamColors.slice();
        syncAnalysis();
        applyTeamColors();
        try {
          localStorage.setItem("czr_style", JSON.stringify(s));
        } catch (e) {
        }
        dirty = true;
        $("panel").close();
        setTimeout(() => window.openStylePanel(), 60);
      };
      const stDone = $("stDone");
      if (stDone) stDone.onclick = () => $("panel").close();
    };
    const sb = document.getElementById("styleBtn");
    if (sb) sb.onclick = () => window.openStylePanel();
  })();
})();
