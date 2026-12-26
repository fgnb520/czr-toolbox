/* 经典脚本（非模块）：顶层 let/const/function 与其它 assets/3d/*.js 共享全局词法作用域，构建时用 esbuild 非 bundle 转译，勿加 import/export。 */
"use strict";
let immersive = false;
let launchScene = location.hash === "#immersive";
function toggleImmersive(): void {
  if (mode === "map" && !immersive) setMode("third");
  immersive = !immersive;
  document.body.classList.toggle("immersive", immersive);
  resize();
  dirty = true;
}
const fmt = (t: any): string =>
  [Math.floor(t / 60000), Math.floor(t / 1000) % 60].map((x) => String(x).padStart(2, "0")).join(":");
const esc = (t: any): string =>
  String(t).replace(
    /[&<>"']/g,
    (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c],
  );
const green = "#63ddbe",
  red = "#ff806e",
  blue = "#80baff";
let playing = false,
  speed = 1,
  loopOn = false,
  activeEvents: any[] = [],
  tab = "people",
  events: any[] = [],
  fights: any[] = [],
  roster: any[] = [],
  pending = 0,
  aimTime = -1,
  stats: Record<string, any> = {},
  prevLine = -1,
  sideLines: any[] = [],
  sideLineTimes: number[] = [],
  layerBtns: any[] | null = null;
// 记住上次的人称与循环开关
try {
  const sp = localStorage.getItem("czr_person");
  if (sp === "first" || sp === "third") mode = sp;
  loopOn = localStorage.getItem("czr_loop") === "1";
} catch (e) {}
function setPlaying(on: any): void {
  if (!game) return;
  if (on && time >= game.duration) seek(0);
  playing = on;
  $("play").textContent = playing ? "Ⅱ" : "▶";
  dirty = true;
}
function toggleLoop() {
  loopOn = !loopOn;
  try { localStorage.setItem("czr_loop", loopOn ? "1" : "0"); } catch (e) {}
  const b = $("loop");
  if (b) b.classList.toggle("active", loopOn);
  dirty = true;
}
function shotToast(ok: any, msg: any): void {
  let el = document.getElementById("shotToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "shotToast";
    el.hidden = true;
    document.body.appendChild(el);
  }
  el.textContent = msg || (ok ? "已保存" : "保存失败");
  el.className = ok ? "ok" : "bad";
  el.hidden = false;
  clearTimeout(window._shotTimer);
  window._shotTimer = setTimeout(() => { el.hidden = true; }, 3200);
}
window.onShotSaved = function (ok: any, msg: any): void { shotToast(ok, msg); };
function captureShot(): void {
  if (typeof game === "undefined" || !game) return;
  try {
    dirty = true;
    frame(); // 同一任务内重新渲染，保证 WebGL 缓冲可读
    const ov = $("overlay"), sc = $("scene");
    const c = document.createElement("canvas");
    c.width = ov.width || w;
    c.height = ov.height || h;
    const g = c.getContext("2d") as any;
    g.fillStyle = "#0b1018";
    g.fillRect(0, 0, c.width, c.height);
    if (mode !== "map" && sc && sc.width) {
      try { g.drawImage(sc, 0, 0, c.width, c.height); } catch (e) {}
    }
    g.drawImage(ov, 0, 0);
    const url = c.toDataURL("image/png");
    const d = new Date(), pad = (n: any): string => String(n).padStart(2, "0");
    const name = "浮光回放_" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "_" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + ".png";
    // @ts-ignore WebView 注入的全局 Android 对象
    if (window.Android && typeof Android.saveImage === "function") Android.saveImage(url, name);
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      shotToast(true, "已导出当前画面：" + name);
    }
  } catch (e: any) { shotToast(false, "保存失败：" + (e && e.message)); }
}
window.captureShot = captureShot;

// ---------- 显示快捷面板（标识 / 技能栏 / 道具栏 / 各绘制开关） ----------
const HUD_KEY = "czr_hud";
function hudPrefs(): any {
  try { return Object.assign({ skillbar: true, inventory: true }, JSON.parse(localStorage.getItem(HUD_KEY) || "{}")); }
  catch (e) { return { skillbar: true, inventory: true }; }
}
function applyHudPrefs(): void {
  const h = hudPrefs();
  document.body.classList.toggle("no-skillbar", h.skillbar === false);
  document.body.classList.toggle("no-inventory", h.inventory === false);
}
function buildDisplayPop(): void {
  const pop = $("displayPop");
  if (!pop || pop.dataset.built) return;
  pop.dataset.built = "1";
  const s = window.CZR_STYLE || {}, h = hudPrefs();
  const rows: any[] = [
    ["labels", "标识（名字 / 血条 / 技能）", labels],
    ["skillbar", "技能栏", h.skillbar !== false],
    ["inventory", "道具栏", h.inventory !== false],
    ["aimBeam", "瞄准射线", s.aimBeam !== false],
    ["bullet", "弹道 / 拖尾", s.bullet !== false],
    ["hit", "伤害飘字", s.hit !== false],
    ["bars", "名牌血条 / 体力条", s.bars !== false],
    ["dist", "玩家距离", s.dist !== false],
    ["namePitch", "名字下·俯仰角", s.namePitch === true],
    ["nameHeld", "名字下·手持物品", s.nameHeld === true],
    ["nameInv", "名字下·物品栏", s.nameInv === true],
    ["aimGuide", "准星牵引（最近的人）", s.aimGuide !== false],
  ];
  pop.innerHTML =
    '<div class="dsphead"><h4>显示开关</h4><button type="button" data-dspall="1">全开</button><button type="button" data-dspall="0">全关</button></div>' +
    rows.map(([id, txt, on]: any) =>
      '<label class="dsp-row"><input type="checkbox" data-dsp="' + id + '" ' + (on ? "checked" : "") + "><span>" + txt + "</span></label>").join("");
  const applyDsp = (k: any, v: any): void => {
    if (k === "labels") {
      labels = v;
      if (window.CZR_SYNC_LABELS) window.CZR_SYNC_LABELS();
    } else if (k === "skillbar" || k === "inventory") {
      const hh = hudPrefs();
      hh[k] = v;
      try { localStorage.setItem(HUD_KEY, JSON.stringify(hh)); } catch (e) {}
      applyHudPrefs();
    } else {
      const st = window.CZR_STYLE;
      if (st) {
        st[k] = v;
        try { localStorage.setItem("czr_style", JSON.stringify(st)); } catch (e) {}
      }
      const show = window.CZR_ANALYSIS && window.CZR_ANALYSIS.show;
      if (show) show[k] = v;
    }
  };
  pop.onchange = (e: any) => {
    const inp = e.target && e.target.closest ? e.target.closest("input[data-dsp]") : null;
    if (!inp) return;
    applyDsp(inp.dataset.dsp, inp.checked);
    dirty = true;
  };
  pop.onclick = (e: any) => {
    const b = e.target && e.target.closest ? e.target.closest("button[data-dspall]") : null;
    if (!b) return;
    const on = b.dataset.dspall === "1";
    pop.querySelectorAll("input[data-dsp]").forEach((inp: any) => {
      inp.checked = on;
      applyDsp(inp.dataset.dsp, on);
    });
    dirty = true;
  };
}
function toggleDisplayPop(): void {
  const pop = $("displayPop");
  if (!pop) return;
  buildDisplayPop();
  pop.hidden = !pop.hidden;
  if (!pop.hidden) {
    const s = window.CZR_STYLE || {}, h = hudPrefs();
    const cur: Record<string, any> = { labels, skillbar: h.skillbar !== false, inventory: h.inventory !== false, aimBeam: s.aimBeam !== false, bullet: s.bullet !== false, hit: s.hit !== false, bars: s.bars !== false, dist: s.dist !== false, namePitch: s.namePitch === true, nameHeld: s.nameHeld === true, nameInv: s.nameInv === true, aimGuide: s.aimGuide !== false };
    pop.querySelectorAll("input[data-dsp]").forEach((i: any) => { i.checked = !!cur[i.dataset.dsp]; });
  }
}
window.toggleDisplayPop = toggleDisplayPop;
function seek(t: any): void {
  time = clamp(t, 0, game.duration);
  dirty = true;
}
function select(p: any, jump: any = true): void {
  if (!p || !game) return;
  active = p;
  resetCamera();
  if (jump && p.pos.length && time < p.pos[0][0]) seek(p.pos[0][0]);
  makeEvents();
  renderSide();
  if (window.innerWidth <= 760 || window.innerHeight <= 520) {
    const a = document.querySelector("aside");
    if (a && !a.hidden) {
      a.hidden = true;
      a.style.display = "none";
      if ($("wide")) $("wide").textContent = "列表";
      resize();
    }
  }
  dirty = true;
}
function mapVisible(p: any): boolean {
  const f = window.CZR_MAP_FILTER;
  if (!f) return true;
  const t = p.team | 0;
  if (t >= 1 && f.teams && f.teams[t] === false) return false;
  if (f.player && p.e !== f.player) return false;
  return true;
}
window.mapVisible = mapVisible;
function buildMapFilters(): void {
  const box = $("mapFilters");
  if (!box || !roster.length) return;
  if (!window.CZR_MAP_FILTER) window.CZR_MAP_FILTER = { teams: [true, true, true, true, true], player: 0 };
  const F = window.CZR_MAP_FILTER;
  F.teams = F.teams || [true, true, true, true, true];
  const teams = [...new Set(roster.map((p) => p.team | 0).filter((t) => t >= 1))].sort();
  let html = '<div class="mf-row"><span class="mf-lab">队伍</span>';
  for (const t of teams) {
    html +=
      '<button class="mf-chip mf-team' + (F.teams[t] !== false ? " on" : "") + '" data-team="' + t + '">' +
      '<i style="background:' + teamColor(t) + '"></i>' + teamLabel(t) + "</button>";
  }
  html += '</div><div class="mf-row"><span class="mf-lab">玩家</span><button class="mf-chip mf-pl' + (!F.player ? " on" : "") + '" data-mp="0">全部</button>';
  const mEsc = (v: any): string =>
    String(v == null ? "" : v).replace(/[&<>"']/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
  for (const p of roster) {
    html += '<button class="mf-chip mf-pl' + (F.player === p.e ? " on" : "") + '" data-mp="' + p.e + '">' + mEsc(p.name || "#" + p.e) + "</button>";
  }
  html += "</div>";
  box.innerHTML = html;
  box.querySelectorAll("[data-team]").forEach((b: any) => {
    b.onclick = () => {
      const t = +b.dataset.team;
      F.teams[t] = F.teams[t] === false ? true : false;
      b.classList.toggle("on", F.teams[t] !== false);
      dirty = true;
    };
  });
  box.querySelectorAll("[data-mp]").forEach((b: any) => {
    b.onclick = () => {
      F.player = +b.dataset.mp;
      box.querySelectorAll("[data-mp]").forEach((x: any) => x.classList.toggle("on", x === b));
      dirty = true;
    };
  });
}
window.buildMapFilters = buildMapFilters;
function setMode(m: any): void {
  mode = worldReady ? m : "map";
  if (worldReady && (m === "first" || m === "third")) {
    try { localStorage.setItem("czr_person", m); } catch (e) {}
  }
  resetCamera();
  for (const b of document.querySelectorAll("[data-mode]") as any) {
    b.classList.toggle("active", b.dataset.mode === mode);
    b.disabled = !worldReady && b.dataset.mode !== "map";
  }
  // 人称切换：第三人称 / 第一人称 两个分段按钮，当前人称高亮
  for (const b of document.querySelectorAll("[data-person]") as any) {
    b.classList.toggle("active", b.dataset.person === mode);
    b.disabled = !worldReady;
  }
  const camBtn = $("camToggle");
  if (camBtn) {
    camBtn.textContent = mode === "first" ? "视角：第一人称" : "视角：第三人称";
    camBtn.classList.toggle("active", mode === "first");
    camBtn.disabled = !worldReady;
  }
  // 第一 / 第三人称切换：0.25s 线性过渡（相机在头部骨与越肩轨道之间插值）
  if ((mode === "first" || mode === "third") && typeof cameraModeChanged === "function") cameraModeChanged(mode === "third");
  $("layer").style.display = mode === "map" ? "flex" : "none";
  if ($("freePad")) $("freePad").style.display = mode === "free" ? "flex" : "none";
  if ($("joy")) $("joy").hidden = mode !== "free";
}
// 相机 API（AI / 插件调用）：
//   CZR_CAMERA.mode() -> "fp" | "tp"；set("fp"|"tp")（兼容 "first"|"third"）；toggle()
//   另附 orbit(yawDeg, pitchDeg) / yaw() / pitch() / distance(m) 便于外部调越肩视角
window.CZR_CAMERA = {
  mode: (): string => (mode === "first" ? "fp" : "tp"),
  set: (m: any): boolean => {
    const target = m === "fp" || m === "first" ? "first" : m === "tp" || m === "third" ? "third" : "";
    if (!target || !worldReady) return false;
    if (mode !== target) setMode(target);
    return true;
  },
  toggle: (): string => {
    if (!worldReady) return mode === "first" ? "fp" : "tp";
    setMode(mode === "first" ? "third" : "first");
    return mode === "first" ? "fp" : "tp";
  },
  yaw: (): number => vYaw,
  pitch: (): number => vPitch,
  orbit: (yawDeg: any, pitchDeg: any): boolean => {
    if (!worldReady) return false;
    if (viewLock) {
      viewLock = false;
      if (window.CZR_SYNC_LOCK) window.CZR_SYNC_LOCK();
      try { localStorage.setItem("czr_viewlock", "0"); } catch (e) {}
    }
    if (yawDeg != null) vYaw = (+yawDeg * Math.PI) / 180;
    if (pitchDeg != null) vPitch = clamp((+pitchDeg * Math.PI) / 180, -1.45, 1.45);
    dirty = true;
    return true;
  },
  distance: (d?: any): any => {
    if (d == null) return boom;
    boom = clamp(+d, 1, 11);
    dirty = true;
    return boom;
  },
  reset: (): void => resetCamera(),
};
function makeEvents(): void {
  events = [];
  stats = {};
  for (const p of game.players) {
    stats[p.e] = { given: 0, lost: 0, total: 0, hits: 0 };
    for (const [t, inward] of p.trans)
      events.push({ t, p, kind: "move", desc: inward ? "进入遗迹" : "返回地表", color: blue });
  }
  // 同一时刻同一来源的多次扣血（霰弹多弹丸等）合并成一条事件，避免时间轴和交手回看重复
  const hitGroups = new Map<any, any>();
  for (const p of game.players) {
    for (const [t, h, delta, kind, attacker] of p.hp) {
      if (delta >= 0) continue;
      const source = game.players.find((o: any) => o.e === attacker && o !== p) || null;
      const key = t + "|" + p.e + "|" + attacker;
      const g = hitGroups.get(key);
      if (g) {
        g.amount += -delta;
        g.count++;
        g.unit = -delta;
        g.h = h;
      } else {
        hitGroups.set(key, { t, p, source, amount: -delta, count: 1, unit: -delta, h });
      }
    }
  }
  for (const g of hitGroups.values()) {
    const amount = g.amount;
    stats[g.p.e].total += amount;
    if (g.source) {
      stats[g.source.e].given += amount;
      stats[g.source.e].hits++;
      stats[g.p.e].lost += amount;
    }
    events.push({
      t: g.t,
      p: g.p,
      source: g.source,
      amount,
      count: g.count,
      kind: "hit",
      desc:
        (g.source ? g.source.name + " → " : "") +
        g.p.name +
        "  −" +
        amount +
        (g.count > 1 ? "（" + g.count + "×" + g.unit + "）" : "") +
        (g.h === 0 ? "  ·  归零" : ""),
      color: g.source === active ? green : red,
    });
  }
  // 技能发动（extra[149]，技能实体 id 对应 p.skills；名称/效果来自游戏配置 data/skills.js）
  for (const p of game.players) {
    for (const r of (p.extra && p.extra[149]) || []) {
      const sk = (p.skills || []).find((o: any) => o.e === r[1]);
      const def = sk && window.CZR_SKILLS && window.CZR_SKILLS.skills && window.CZR_SKILLS.skills[sk.skillId];
      const nm = (def && def.n) || "技能";
      const tg = window.CZR_SKILL_TAG ? window.CZR_SKILL_TAG(def || {}) : { name: "技能", color: "#8bc8ff" };
      events.push({ t: r[0], p, kind: "skill", desc: "技能 · " + nm + "【" + tg.name + "】", color: tg.color });
    }
  }
  events.sort((a, b) => a.t - b.t);
  // 当前玩家的时间轴事件（drawTimeline 每帧用，避免每帧遍历全部 events）
  activeEvents = events.filter((e) => e.p === active || e.source === active);
  fights = [];
  for (const e of events) {
    if (!e.source || (e.p !== active && e.source !== active)) continue;
    const last = (fights as any).at(-1);
    if (!last || e.t - last.last > 5500) fights.push({ t: e.t, last: e.t, items: [e] });
    else {
      last.last = e.t;
      last.items.push(e);
    }
  }
  $("next").disabled = $("prev").disabled = !fights.length;
  $("desc").textContent = active.name + "  ·  " + fights.length + " 段交手";
}
function gotoFight(f: any): void {
  if (f) {
    seek(f.t - 3500);
    setPlaying(true);
  }
}
function cycleFight(step: any): void {
  const f =
    step === 1
      ? fights.find((q) => q.t > time + 3700) || fights[0]
      : [...fights].reverse().find((q) => q.t < time + 3200) || (fights as any).at(-1);
  gotoFight(f);
}
function renderSide(): void {
  const el = $("side");
  const scroll = el.scrollTop;
  prevLine = -1;
  sideLines = [];
  sideLineTimes = [];
  for (const b of document.querySelectorAll("[data-tab]") as any)
    b.classList.toggle("active", b.dataset.tab === tab);
  if (tab === "people") {
    let html = "",
      last: any = null;
    for (const [i, p] of roster.entries()) {
      if (last !== p.team) {
        last = p.team;
        html +=
          '<div class="team" style="--c:' +
          teamColor(p.team) +
          '"><b>' +
          teamLabel(p.team) +
          '</b><div class="fill"></div>' +
          roster.filter((o: any) => o.team === last).length +
          " 人</div>";
      }
      html +=
        '<button data-e="' +
        p.e +
        '" title="' +
        esc(p.name) +
        " · UID " +
        p.uid +
        '" class="row ' +
        (p === active ? "chosen" : "") +
        '" style="--c:' +
        teamColor(p.team) +
        '"><span class="num">' +
        (i + 1) +
        '</span><span class="who">' +
        esc(p.name) +
        (p.uid === game.own ? " · 我" : "") +
        '<i class="bar"></i></span><span class="state"></span><em></em></button>';
    }
    el.innerHTML = html;
    el.scrollTop = scroll;
    for (const btn of el.querySelectorAll(".row")) {
      const p = roster.find((q: any) => q.e === +btn.dataset.e);
      btn.onclick = () => select(p);
      p.row = btn;
      setupPlayer(btn, p);
    }
    active.row.scrollIntoView({ block: "nearest" });
  } else if (tab === "analysis" && window.CZR_ANALYSIS) {
    el.innerHTML = window.CZR_ANALYSIS.sideHTML();
    window.CZR_ANALYSIS.bindSide(el);
    el.scrollTop = 0;
    dirty = true;
    return;
  } else {
    const list =
      tab === "log"
        ? events.filter((e) => e.p === active || e.source === active)
        : [
            ...game.chat.map(([t, uid, msg]: any) => {
              const p = game.players.find((o: any) => o.uid === uid);
              return { t, desc: (p?.name || uid) + "　" + msg, color: teamColor(p?.team || 0) };
            }),
            ...(game.voices || []).map((v: any) => {
              const p = game.players.find((o: any) => o.uid === v.uid);
              return {
                t: v.t,
                desc: "🔊 语音" + (p ? " · " + p.name : ""),
                color: teamColor(p?.team || 0),
                voice: v.link,
              };
            }),
          ].sort((a, b) => a.t - b.t);
    el.innerHTML =
      '<div class="unit">' +
      (tab === "log" ? esc(active.name) + " · 选中事件提前 3 秒播放" : "全局聊天 · 含重复消息") +
      "</div>" +
      list
        .map(
          (e, idx) =>
            '<button class="line" data-i="' +
            idx +
            '" data-t="' +
            e.t +
            '"><time>' +
            fmt(e.t) +
            '</time><span style="color:' +
            e.color +
            '">' +
            esc(e.desc) +
            "</span></button>",
        )
        .join("") +
      (list.length ? "" : "<p>暂无记录</p>");
    sideLines = [...el.querySelectorAll(".line")];
    sideLineTimes = list.map((e) => e.t);
    sideLines.forEach(
      (b) =>
        (b.onclick = () => {
          const item = list[+b.dataset.i];
          if (item && item.voice) {
            if (window.playVoice) window.playVoice(item.voice);
            return;
          }
          seek(+b.dataset.t - (tab === "log" ? 3000 : 0));
          setPlaying(true);
        }),
    );
    el.scrollTop = 0;
  }
  dirty = true;
}
function bar(el: any, x: any, max: any, c: any): void {
  const f = clamp((100 * x) / max, 0, 100);
  const v = c + " " + f + "%";
  if (el._barV === v) return;
  el._barV = v;
  el.style.background = "linear-gradient(to right," + c + " " + f + "%,#ffffff20 " + f + "%)";
}
function setText(el: any, v: any): void {
  if (el && el.textContent !== v) el.textContent = v;
}
function drawTimeline(): void {
  const canvas = $("ticks"),
    W = canvas.clientWidth,
    H = canvas.clientHeight;
  if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const X = (t: any): number => 7 + ((W - 14) * t) / game.duration;
  g.fillStyle = "#384451";
  g.fillRect(7, H / 2 - 2, W - 14, 4);
  g.fillStyle = "#ffd18b";
  g.fillRect(7, H / 2 - 2, X(time) - 7, 4);
  for (let t = 0; t <= game.duration; t += 30000) {
    g.fillStyle = "#8493a4";
    g.fillRect(X(t), 23, 1, t % 60000 ? 3 : 6);
  }
  for (const e of activeEvents) {
    const above = e.color !== red;
    g.fillStyle = e.color;
    g.fillRect(X(e.t) - 1, above ? 6 : 24, 2, 8);
  }
  $("seek").value = time;
  $("clock").textContent = fmt(time);
  $("end").textContent = "/ " + fmt(game.duration);
}
function syncHUD(s: any): void {
  const inside = mode === "map" && layer >= 0 ? !!layer : s?.inside;
  const mid = Number(game.map) | 0;
  setText($("place"), (mid === 80006 ? (inside ? "地下遗迹" : "地表") + "　·　" : "") + mapName(game.map));
  setText($("coords"), s
    ? "X " + s.x.toFixed(1) + "  Y " + s.y.toFixed(1) + "  Z " + s.z.toFixed(1)
    : "—");
  setText($("person"), active.name);
  $("person").style.color = teamColor(active.team);
  setText($("vital"), "HP  " + (s?.h ?? "—") + " / " + (s?.max || "—"));
  bar($("bars").children[0], s?.h || 0, s?.max || 100, green);
  bar($("bars").children[1], s?.energy?.[1] || 0, s?.energy?.[2] || 100, "#f4c478");
  let status = warning;
  if (s) {
    if (s.ended) status = "该玩家的同步已结束 · 保留最后位置";
    else if (s.h === 0) status = "生命值归零 · 位置可能停止更新";
    else if (s.age > 3500) status = "位置沿用 " + Math.floor(s.age / 1000) + " 秒前的记录";
    else if (mode !== "map" && s.aimAge > 6000)
      status = "朝向沿用 " + Math.floor(s.aimAge / 1000) + " 秒前的记录";
    if (mode === "map" && s.inside !== inside) status = "当前玩家在另一层";
    if (mode !== "map" && (yaw || pitch)) status = "自由观察 · 双击恢复跟随";
  }
  setText($("status"), status);
  refreshLoadout(s);
  if (!layerBtns || !layerBtns.length) layerBtns = [...(document.querySelectorAll("[data-layer]") as any)];
  for (const b of layerBtns)
    b.classList.toggle("active", Number(b.dataset.layer) === layer);
  if (tab === "people")
    for (const p of roster) {
      const q = p.state,
        row = p.row;
      refreshPlayer(row, q);
      setText(row._stateEl || (row._stateEl = row.querySelector(".state")), !q
        ? "等待"
        : q.ended
          ? "已结束"
          : q.h === 0
            ? "归零"
            : (q.inside ? "遗迹" : "地表") + (q.age > 5000 ? "*" : ""));
      bar(row._hpBar || (row._hpBar = row.querySelector(".bar")), q?.h || 0, q?.max || 100, teamColor(p.team));
    }
  else {
    let lo = 0,
      hi = sideLineTimes.length - 1,
      idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sideLineTimes[mid] <= time) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (prevLine !== idx) {
      sideLines.forEach((b, i) => b.classList.toggle("past", i === idx));
      prevLine = idx;
      if (sideLines[idx]) sideLines[idx].scrollIntoView({ block: "nearest" });
    }
  }
  drawTimeline();
}
function dialog(title: any, html: any): void {
  setPlaying(false);
  $("page").innerHTML =
    "<h2>" + title + "</h2>" + html +
    '<div class="dlgfoot"><button type="button" onclick="this.closest(\'dialog\').close()">关闭</button></div>';
  const pn = $("panel");
  if (!pn.dataset.dlgBound) {
    pn.dataset.dlgBound = "1";
    pn.addEventListener("click", (e: any) => { if (e.target === pn) pn.close(); });
  }
  pn.showModal();
  pn.scrollTop = 0;
}
function statistics(): void {
  if (!game) return;
  // 四队概览：队名 + 颜色 + 每队人数（只读 roster.team，不依赖地图模型）
  const byTeam: Record<number, any[]> = {};
  for (const p of roster) (byTeam[p.team | 0] = byTeam[p.team | 0] || []).push(p);
  const teamLine = Object.keys(byTeam)
    .map(Number)
    .sort((a, b) => a - b)
    .map((t) => '<span style="color:' + teamColor(t) + ';margin-right:10px">' + teamLabel(t) + " · " + byTeam[t].length + " 人</span>")
    .join("");
  dialog(
    "战局统计　" + fmt(game.duration),
    "<p>" +
      esc(game.start) +
      "　·　" +
      game.count +
      " 人　·　" +
      game.samples.toLocaleString() +
      " 个位置采样</p><p>" + teamLine + "</p><table><thead><tr><th>点击切换玩家</th><th>队伍</th><th>估算路程</th><th>造成伤害</th><th>承受伤害</th><th>生命值归零</th></tr></thead><tbody>" +
      roster
        .map((p) => {
          const st = stats[p.e];
          return (
            '<tr data-id="' +
            p.e +
            '"><td style="color:' +
            teamColor(p.team) +
            '">' +
            esc(p.name) +
            "</td><td>" +
            '<span style="color:' + teamColor(p.team) + '">' + teamLabel(p.team) + "</span>" +
            "</td><td>" +
            p.dist +
            " m</td><td>" +
            st.given +
            "</td><td>" +
            st.lost +
            "</td><td>" +
            p.hp.filter((q: any) => q[1] === 0 && q[2] < 0).length +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table><p>伤害只累计生命值下降且来源可对应到另一名玩家的记录。包含可能的队友伤害，未计入无法归属的损失。路程跳过长间隔和大幅位移。以上都是录像推算值。</p>",
  );
  $("page")
    .querySelectorAll("tr[data-id]")
    .forEach(
      (tr: any) =>
        (tr.onclick = () => {
          $("panel").close();
          select(roster.find((p: any) => p.e === +tr.dataset.id));
        }),
    );
}
function highlights(): void {
  dialog(
    esc(active.name) + " · 交手回看",
    fights.length
      ? fights
          .map(
            (f, i) =>
              '<button class="line" data-index="' +
              i +
              '"><time>' +
              fmt(f.t) +
              "</time><span>" +
              esc([...new Set(f.items.map((e: any) => (e.p === active ? e.source : e.p).name))].join("、")) +
              '</span><div class="fill"></div><span style="color:' +
              green +
              '">造成 ' +
              f.items.reduce((n: any, e: any) => n + (e.source === active ? e.amount : 0), 0) +
              '</span><span style="color:' +
              red +
              '">受到 ' +
              f.items.reduce((n: any, e: any) => n + (e.p === active ? e.amount : 0), 0) +
              "</span> ▶</button>",
          )
          .join("")
      : "<p>当前玩家没有能关联到其他玩家的掉血事件。可在事件列表查看其他记录。</p>",
  );
  $("page")
    .querySelectorAll("[data-index]")
    .forEach(
      (b: any) =>
        (b.onclick = () => {
          $("panel").close();
          gotoFight(fights[+b.dataset.index]);
        }),
    );
}
function help(): void {
  dialog(
    "回放操作",
    "<h4>当前动作来源</h4><p><b>" +
      (useBaked ? "Unity Animator 骨骼采样" : bakedClips ? "本机 Avatar 关节参数与动画曲线估算" : "简化动作曲线") +
      "</b>。移动方向、开火和其他切换时机来自录像推断。</p>" +
      "<h4>播放与快捷键</h4><p>空格 播放/暂停；← → 跳 5 秒（按住 Shift 跳 30 秒）；暂停时按逗号或句号（或点 ⏪ / ⏩）步进 0.1 秒；数字 1–9 或点击玩家切换视角，Q / E 上一个 / 下一个；<b>↻ 循环</b>（L 键）播到结尾自动重播；播放速度会记住上次选择。</p>" +
      "<h4>人称 · 视角 · 地图</h4><p>「视角」按钮切换第一 / 第三人称（F 键 / V 键同样可以），切换有 0.25 秒平滑过渡，会记住上次选择；第三人称是越肩视角（距离 2.6、高 1.55、右肩偏移 0.35），第一人称相机在头部骨位置并有呼吸摆动；第一 / 第三人称下都可拖动画面绕角色转视角、滚轮/双指缩放距离；M 进入 / 退出战术地图；自由视角用鼠标或触摸拖动，滚轮调跟随距离或地图缩放，双击重置；点击小地图展开，点击大地图箭头切换玩家；Shift+F 全屏；H 隐藏面板和标识（观察模式下右上角有「标识：开 / 关」）；点屏幕空白处进入观察模式时名字和血条照常显示；技能栏默认在左上角，可按住拖到任意位置；📷（P 键）把当前画面保存到相册 Pictures/浮光回放。</p>" +
      "<h4>显示开关</h4><p>顶部<b>设置</b>：弹道绘制（子弹轨迹与拖尾，可调颜色和存在时间）、伤害绘制（伤害 / 回血数值）、血条绘制（他人血条和体力条）、距离绘制（与当前玩家的距离）、瞄准射线（所有玩家从准星向前的无限长射线，可调颜色，自由视角下可与弹道对比）。底部<b>显示</b>快捷面板：标识、技能栏、道具栏、瞄准射线、弹道、伤害、名牌血条、距离，支持「全开 / 全关」。弹道逐颗还原录像采样点；左轮等只有单点采样的子弹用模型枪口位置 + 枪管方向补一条弹道线，轨迹起点与 3D 模型枪口对齐。</p>" +
      "<h4>技能 · 道具 · 腰包</h4><p>底部技能栏按游戏 UGC2SkillConfig 还原技能图标、冷却倒计时与充能次数（录像 149/150/151 频道），技能发动时显示技能名与效果类型，其他玩家名字左侧显示技能冷却图标；施放时按效果类型播放技能动作与地面特效。物品栏按记录显示实际格数（7 格按 7、1–6 排），悬停可看装备名；选中腰包（10208）时道具栏上方展开「腰包 · 6 格」，显示包里 6 个道具并随录像实时变化。</p>" +
      "<h4>交手回看 · 时间轴 · 地图</h4><p>交手回看从首条关联伤害前 3.5 秒播放；时间轴上方为造成伤害和进出遗迹，下方为受到伤害；地图保留当前玩家近 45 秒、其他人近 10 秒的轨迹；星号代表位置超过 5 秒未更新；重叠角色在近处只显示一个模型。</p>" +
      "<h4>三维重建说明</h4><p>画面由本机静态场景和同步记录重建；对局时钟按游戏规则：准备阶段停在 08:00，开局后现实 1 分钟 = 游戏内 1 小时，24:00 封顶（提前撤离则停在实际时刻）；跟随视角严格按录像中角色的瞄准方向 1:1 还原，需要自由观察请切到「自由」；角色和道具按录像里的时装 / 皮肤显示，缺失部件回退初始装或通用模型；动作按移动、跳跃、弹药和交互记录估算，左下角动作名是推断结果，Unity 采样标识只在成功载入骨骼缓存后显示；光照和握持位置经过简化；动态机关、拾取物和原始音画未还原；标识可穿过遮挡，仅供复盘；没有新位置或方向时保留上次记录。</p>" +
      "<h4>开发者 · 许可</h4><p>开发者　Jiaozi06 · OpenAI Codex（AI 协作开发）<br>源码许可　BY-NC-SA-NCA 1.0 · 非商业使用 · 相同方式共享 · 排除 Claude 和 Anthropic，详见 LICENSE。</p>",
  );
}

let loadOvAt = 0,
  loadOvTimer: any = 0;
function showLoadOverlay(txt?: string): void {
  const ov = document.getElementById("loadOverlay");
  if (!ov) return;
  loadOvAt = Date.now();
  const t = document.getElementById("loadTxt");
  if (t) t.textContent = txt || "加载录像中…";
  ov.hidden = false;
  requestAnimationFrame(() => {
    try { ov.classList.add("show"); } catch (e) {}
  });
}
function hideLoadOverlay(): void {
  const ov = document.getElementById("loadOverlay");
  if (!ov) return;
  // 至少停留 ~260ms，避免一闪而过
  const wait = Math.max(0, 260 - (Date.now() - loadOvAt));
  clearTimeout(loadOvTimer);
  loadOvTimer = setTimeout(() => {
    try {
      ov.classList.remove("show");
      setTimeout(() => { if (ov && !ov.classList.contains("show")) ov.hidden = true; }, 270);
    } catch (e) {}
  }, wait);
}
function openGame(id: any): void {
  const cached = !!(window.REPLAY_CACHE && window.REPLAY_CACHE[id]);
  if (!cached && !/^[A-Za-z0-9_-]+$/.test(id)) return;
  const seq = ++pending;
  $("game").disabled = true;
  $("view").parentElement.inert = true;
  $("buttons").parentElement.inert = true;
  game = null;
  playing = false;
  $("notice").textContent = "读取本地录像…";
  showLoadOverlay("加载录像中…");

  const finish = () => {
    if (seq !== pending) return;
    const lt = document.getElementById("loadTxt");
    if (lt) lt.textContent = "构建三维场景…";
    $("game").disabled = false;
    $("view").parentElement.inert = false;
    $("buttons").parentElement.inert = false;
    game = window.REPLAY;
    $("seek").max = game.duration;
    worldReady = false;
    warning = "";
    setFloorMap(game.map);
    try {
      buildWorld();
    } catch (err: any) {
      console.error(err);
      const msg = String((err && err.message) || "");
      warning = msg.indexOf("暂缺") === 0 ? msg + "（三维场景已切到战术地图）" : "三维场景不可用，已切到战术地图";
      $("notice").textContent = warning;
    }
    const teamRank = (p: any): number => {
      const t = Number(p.team);
      return t >= 1 && t < 99 ? t : 99;
    };
    roster = [...game.players].sort((a, b) => teamRank(a) - teamRank(b));
    const me = game.players.find((p: any) => p.uid === game.own) || roster[0];
    tab = "people";
    seek(me.pos[0]?.[0] || 0);
    select(me);
    buildMapFilters();
    setPlaying(false);
    setMode(mode);
    if (window.CZR_ANALYSIS) window.CZR_ANALYSIS.prepare();
    if (launchScene && worldReady) {
      launchScene = false;
      if (!immersive) toggleImmersive();
      setPlaying(true);
    }
    hideLoadOverlay();
  };

  // 80007/80008 的场景模型在 data/maps/map_*.js 里，打开录像时按需加载；加载失败也走 finish，
  // 由 buildWorld 抛「暂缺…」文案并退回战术地图。
  const start = () => {
    const mid = window.REPLAY ? Number(window.REPLAY.map) | 0 : 0;
    if (!MAP_MODULES[mid]) {
      finish();
      return;
    }
    const lt = document.getElementById("loadTxt");
    if (lt) lt.textContent = "加载地图场景…";
    loadMapWorld(mid).then(
      () => { if (seq === pending) finish(); },
      (err: any) => {
        console.warn(err);
        if (seq === pending) finish();
      },
    );
  };

  if (window.REPLAY_CACHE && window.REPLAY_CACHE[id]) {
    window.REPLAY = window.REPLAY_CACHE[id];
    // 先让加载遮罩画出来，再跑重活（构建场景）—— 避免点下去像卡死
    requestAnimationFrame(() => setTimeout(() => { if (seq === pending) start(); }, 30));
    return;
  }

  const sc = document.createElement("script");
  sc.src = "data/" + id + ".js";
  sc.async = false;
  sc.onerror = () => {
    $("game").disabled = false;
    $("notice").textContent = "无法加载录像数据，请重新导入";
    hideLoadOverlay();
  };
  sc.onload = () => {
    sc.remove();
    requestAnimationFrame(() => setTimeout(() => { if (seq === pending) start(); }, 30));
  };
  document.body.append(sc);
}
function bind(): void {
  $("game").innerHTML = LIBRARY.map(
    (r: any) =>
      '<option value="' +
      r.id +
      '">' +
      r.start.slice(5, 16) +
      "　" +
      (r.mode === 10006 ? (r.map ? mapName(r.map) : "古蜀遗迹") + " · 四队对抗" : "模式 " + r.mode) +
      "　" +
      r.count +
      " 人　" +
      fmt(r.duration) +
      "</option>",
  ).join("");
  $("game").onchange = (e: any) => openGame(e.target.value);
  $("speed").onchange = (e: any) => (speed = parseFloat(e.target.value));
  $("play").onclick = () => setPlaying(!playing);
  $("back").onclick = () => seek(time - 5000);
  $("forward").onclick = () => seek(time + 5000);
  $("prev").onclick = () => cycleFight(-1);
  $("next").onclick = () => cycleFight(1);
  function timelineEventAt(x: any, trackW: any): any {
    let best = null,
      bd = 1e9;
    for (const e of events) {
      if (e.p !== active && e.source !== active) continue;
      const ex = 7 + ((trackW - 14) * e.t) / game.duration;
      const d = Math.abs(ex - x);
      if (d < bd - 0.01 || (Math.abs(d - bd) <= 0.01 && (e.amount || 0) > ((best && best.amount) || 0))) {
        bd = d;
        best = e;
      }
    }
    return bd <= 9 ? best : null;
  }
  function showTimelineTip(clientX: any, force: any): void {
    if (!game) return;
    const rect = $("track").getBoundingClientRect(),
      x = clamp(clientX - rect.left, 0, rect.width);
    const tip = $("tip");
    if (!tip) return;
    const t = clamp((x - 7) / (rect.width - 14), 0, 1) * game.duration;
    const ev = timelineEventAt(x, rect.width);
    tip.style.left = clamp(x, 70, Math.max(70, rect.width - 70)) + "px";
    if (ev) {
      tip.innerHTML =
        '<i style="background:' + ev.color + '"></i>' + fmt(ev.t) + " · " + esc(ev.desc);
      tip.classList.add("on");
    } else {
      tip.textContent = fmt(t);
      if (force) tip.classList.add("on");
      else tip.classList.remove("on");
    }
  }
  $("seek").oninput = (e: any) => {
    seek(+e.target.value);
    const rect = $("track").getBoundingClientRect();
    const x = 7 + ((rect.width - 14) * time) / (game.duration || 1);
    showTimelineTip(rect.left + x, true);
  };
  $("seek").onpointerdown = () => (hold = true);
  window.addEventListener("pointerup", () => {
    hold = false;
    const tip = $("tip");
    if (tip) tip.classList.remove("on");
  });
  $("track").onpointerdown = (e: any) => {
    if (e.target.id === "seek") return;
    showTimelineTip(e.clientX, true);
  };
  $("track").onpointermove = (e: any) => {
    showTimelineTip(e.clientX, hold || e.pointerType === "mouse" || e.pressure > 0);
  };
  $("track").onpointerleave = () => {
    if (!hold) {
      const tip = $("tip");
      if (tip) tip.classList.remove("on");
    }
  };
  $("reset").onclick = resetCamera;
  $("lighting").onchange = () => {
    dirty = true;
  };
  $("immersive").onclick = toggleImmersive;
  $("exitImmersive").onclick = toggleImmersive;
  $("stats").onclick = statistics;
  $("help").onclick = help;
  $("events").onclick = highlights;
  const syncLabelBtn = () => {
    $("names").classList.toggle("active", labels);
    const lb = $("labelBtn");
    if (lb) {
      lb.textContent = labels ? "标识：开" : "标识：关";
      lb.classList.toggle("active", labels);
    }
  };
  const toggleLabels = () => {
    labels = !labels;
    syncLabelBtn();
    dirty = true;
  };
  $("names").onclick = toggleLabels;
  if ($("labelBtn")) $("labelBtn").onclick = toggleLabels;
  syncLabelBtn();
  window.CZR_SYNC_LABELS = syncLabelBtn;
  const bindBtn = (id: any, fn: any): void => { const el = $(id); if (el) el.onclick = fn; };
  bindBtn("stepBack", () => { setPlaying(false); seek(time - 100); });
  bindBtn("stepFwd", () => { setPlaying(false); seek(time + 100); });
  bindBtn("loop", toggleLoop);
  bindBtn("shot", captureShot);
  bindBtn("displayBtn", toggleDisplayPop);
  $("wide").onclick = () => {
    const a = document.querySelector("aside") as any;
    a.hidden = !a.hidden;
    a.style.display = a.hidden ? "none" : "flex";
    $("wide").textContent = a.hidden ? "展开列表" : "收起列表";
    resize();
  };
  $("full").onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  for (const b of document.querySelectorAll("[data-tab]") as any)
    b.onclick = () => {
      tab = b.dataset.tab;
      renderSide();
    };
  for (const b of document.querySelectorAll("[data-mode]") as any) b.onclick = () => setMode(b.dataset.mode);
  // 人称切换：直接点「第三人称 / 第一人称」分段按钮
  for (const b of document.querySelectorAll("[data-person]") as any) b.onclick = () => setMode(b.dataset.person);
  const camToggleBtn = $("camToggle");
  if (camToggleBtn) camToggleBtn.onclick = () => (window.CZR_CAMERA as any).toggle();
  for (const b of document.querySelectorAll("[data-layer]") as any)
    b.onclick = () => {
      resetCamera();
      layer = +b.dataset.layer;
    };
  window.onkeydown = (e: any) => {
    if (
      !game ||
      $("panel").open ||
      ["SELECT", "TEXTAREA"].includes(e.target.tagName) ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey
    )
      return;
    const k = e.key.toLowerCase(),
      i = roster.indexOf(active);
    if (mode === "free") {
      const fm: Record<string, string> = {
        w: "forward",
        arrowup: "forward",
        s: "back",
        arrowdown: "back",
        a: "left",
        arrowleft: "left",
        d: "right",
        arrowright: "right",
        e: "up",
        " ": "up",
        q: "down",
        c: "down",
      };
      if (fm[k]) {
        freeKeys[fm[k]] = true;
        freeKeys.fast = e.shiftKey;
        dirty = true;
        e.preventDefault();
        return;
      }
      if (k === "m" || k === "v") {
        setMode(k === "m" ? "map" : "third");
        e.preventDefault();
        return;
      }
    }
    if (k === " ") setPlaying(!playing);
    else if (k === "arrowleft" || k === "arrowright")
      seek(time + (k === "arrowleft" ? -1 : 1) * (e.shiftKey ? 30000 : 5000));
    else if (k === "," || k === ".") {
      setPlaying(false);
      seek(time + (k === "," ? -100 : 100));
    } else if (k === "m") setMode(mode === "map" ? "third" : "map");
    else if (k === "v") setMode(mode === "first" ? "third" : "first");
    else if (k === "l") toggleLoop();
    else if (k === "p") captureShot();
    else if (k === "h" || (k === "escape" && immersive)) toggleImmersive();
    else if (k === "f") {
      // F 切换第一/第三人称；Shift+F 仍保留全屏
      if (e.shiftKey || !worldReady) $("full").click();
      else (window.CZR_CAMERA as any).toggle();
    }
    else if (k === "q" || k === "e")
      select(roster[(i + (k === "q" ? -1 : 1) + roster.length) % roster.length]);
    else if (/^[1-9]$/.test(k)) select(roster[+k - 1]);
    else return;
    e.preventDefault();
  };
  for (const sel of document.querySelectorAll("select") as any) sel.addEventListener("change", () => sel.blur());
  const canvas = $("overlay");
  let drag: any;
  const touches = new Map<any, any>();
  let pinch: any = null;
  canvas.onpointerdown = (e: any) => {
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, zoom, boom };
      drag = null;
    } else if (touches.size === 1) {
      drag = [
        e.offsetX,
        e.offsetY,
        mode === "free" ? freeYaw : vYaw,
        mode === "free" ? freePitch : vPitch,
        panX,
        panY,
      ];
    }
  };
  canvas.onpointermove = (e: any) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      const f = Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d;
      if (mode === "map") zoom = clamp(pinch.zoom * f, 0.65, 14);
      else if (mode === "third") boom = clamp(pinch.boom / f, 1, 11);
      dirty = true;
      return;
    }
    if (!drag) return;
    const dx = e.offsetX - drag[0],
      dy = e.offsetY - drag[1];
    if (mode === "map") {
      panX = drag[4] + dx;
      panY = drag[5] + dy;
    } else if (mode === "free") {
      freeYaw = drag[2] + dx * 0.006;
      freePitch = clamp(drag[3] - dy * 0.006, -1.45, 1.45);
    } else {
      // 第一/第三人称：拖动绕角色转相机（yaw/pitch）；视角锁定时拖动会自动解锁，基准仍是录像瞄准方向
      if (viewLock) {
        viewLock = false;
        if (window.CZR_SYNC_LOCK) window.CZR_SYNC_LOCK();
        try { localStorage.setItem("czr_viewlock", "0"); } catch (e) {}
      }
      vYaw = drag[2] + dx * 0.006;
      vPitch = clamp(drag[3] - dy * 0.006, -1.45, 1.45);
    }
    dirty = true;
  };
  canvas.onpointerup = (e: any) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (!drag) return;
    const click = Math.hypot(e.offsetX - drag[0], e.offsetY - drag[1]) < 4;
    drag = null;
    if (!click) return;
    if (mode === "map") {
      const hit = mapTargets
        .slice()
        .reverse()
        .find((t) => Math.hypot(t.x - e.offsetX, t.y - e.offsetY) < 17);
      if (hit) {
        const save = [zoom, panX, panY, layer];
        select(hit.p);
        [zoom, panX, panY, layer] = save;
      }
    } else {
      const sz = Math.min(190, w * 0.195, h * 0.34);
      if (e.offsetX > w - sz - 16 && e.offsetY < sz + 16 && !immersive) setMode("map");
      else toggleImmersive();
    }
  };
  canvas.onpointercancel = (e: any) => {
    touches.delete(e.pointerId);
    pinch = null;
    drag = null;
  };
  canvas.ondblclick = resetCamera;
  canvas.onwheel = (e: any) => {
    e.preventDefault();
    if (mode === "map") {
      const old = zoom;
      zoom = clamp(zoom * Math.exp(-e.deltaY * 0.0013), 0.65, 14);
      panX += (e.offsetX - w / 2 - panX) * (1 - zoom / old);
      panY += (e.offsetY - h / 2 - 28 - panY) * (1 - zoom / old);
    } else if (mode === "third") boom = clamp(boom + e.deltaY * 0.005, 1, 11);
    else if (mode === "free") {
      const cp = Math.cos(freePitch);
      freePos.x += Math.sin(freeYaw) * cp * -e.deltaY * 0.02;
      freePos.y += Math.sin(freePitch) * -e.deltaY * 0.02;
      freePos.z += -Math.cos(freeYaw) * cp * -e.deltaY * 0.02;
    }
    dirty = true;
  };
  window.addEventListener("keyup", (e: any) => {
    const k = e.key.toLowerCase();
    const fm: Record<string, string> = {
      w: "forward",
      arrowup: "forward",
      s: "back",
      arrowdown: "back",
      a: "left",
      arrowleft: "left",
      d: "right",
      arrowright: "right",
      e: "up",
      " ": "up",
      q: "down",
      c: "down",
    };
    if (fm[k]) freeKeys[fm[k]] = false;
    freeKeys.fast = false;
  });
  for (const b of document.querySelectorAll("#freePad [data-free]") as any) {
    const key = b.dataset.free;
    const on = (e: any) => {
      e.preventDefault();
      freeKeys[key] = true;
      dirty = true;
    };
    const off = () => {
      freeKeys[key] = false;
    };
    b.addEventListener("pointerdown", on);
    b.addEventListener("pointerup", off);
    b.addEventListener("pointercancel", off);
    b.addEventListener("pointerleave", off);
  }
  // ---- 视角锁定开关（第一/第三人称）：锁死立刻还原；解锁可拖转 / 缩放 ----
  try {
    let savedLock = true;
    try { savedLock = localStorage.getItem("czr_viewlock") !== "0"; } catch (e) {}
    viewLock = savedLock;
    const refreshLockBtn = () => {
      const b = $("lockBtn");
      if (!b) return;
      b.classList.toggle("active", !viewLock);
      b.textContent = viewLock ? "🔒 视角" : "🔓 视角";
      b.title = viewLock ? "视角已锁定：严格跟随录像瞄准方向（拖动画面可临时转动视角，点击解锁；滚轮/双指缩放距离）" : "视角已解锁：拖动画面绕角色转镜头，滚轮/双指缩放距离";
    };
    window.CZR_SYNC_LOCK = refreshLockBtn;
    $("lockBtn").onclick = () => {
      viewLock = !viewLock;
      vYaw = 0; vPitch = 0; vZoom = 1; // 锁死 / 切换都立刻还原
      try { localStorage.setItem("czr_viewlock", viewLock ? "1" : "0"); } catch (e) {}
      refreshLockBtn();
      dirty = true;
    };
    refreshLockBtn();
  } catch (e) {}
  // ---- 自由模式：左下移动轮盘（右半屏拖动转视角由 canvas 拖动负责）----
  try {
    const joy = $("joy"), joyKnob = $("joyKnob");
    if (joy) {
      let joyId: any = null;
      const R = 42;
      const setJoy = (dx: any, dy: any): void => {
        const d = Math.hypot(dx, dy);
        const f = d > R ? R / d : 1;
        const kx = dx * f, ky = dy * f;
        joyKnob.style.transform = "translate(" + kx + "px," + ky + "px)";
        const nx = kx / R, ny = -ky / R;
        freeKeys.forward = ny > 0.3;
        freeKeys.back = ny < -0.3;
        freeKeys.right = nx > 0.3;
        freeKeys.left = nx < -0.3;
        dirty = true;
      };
      const joyEnd = (e: any) => {
        if (e && e.pointerId !== joyId) return;
        joyId = null;
        freeKeys.forward = freeKeys.back = freeKeys.left = freeKeys.right = false;
        joyKnob.style.transform = "translate(0px,0px)";
      };
      joy.addEventListener("pointerdown", (e: any) => {
        e.preventDefault(); e.stopPropagation();
        joyId = e.pointerId;
        try { joy.setPointerCapture(e.pointerId); } catch (err) {}
        const r = joy.getBoundingClientRect();
        setJoy(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      });
      joy.addEventListener("pointermove", (e: any) => {
        if (e.pointerId !== joyId) return;
        e.preventDefault(); e.stopPropagation();
        const r = joy.getBoundingClientRect();
        setJoy(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      });
      joy.addEventListener("pointerup", joyEnd);
      joy.addEventListener("pointercancel", joyEnd);
    }
  } catch (e) {}
  // ---- 视角/地图按钮组位置：默认可拖动，避开屏幕中央 ----
  let modePos: any = null;
  try { modePos = JSON.parse(localStorage.getItem("czr_modes_pos") || "null"); } catch (e) {}
  const defaultModePos = (): any => {
    const compact = window.innerWidth <= 760 || window.innerHeight <= 520;
    return compact ? { left: 6, top: 52 } : { left: 16, top: 88 };
  };
  const placeModes = (pos: any, save: any): void => {
    const el = $("modes");
    if (!el) return;
    const vw = $("view").clientWidth, vh = $("view").clientHeight;
    const wpx = el.offsetWidth, hpx = el.offsetHeight;
    const left = clamp(pos.left, 4, Math.max(4, vw - wpx - 4));
    const top = clamp(pos.top, 4, Math.max(4, vh - hpx - 4));
    el.style.left = left + "px";
    el.style.top = top + "px";
    el.style.transform = "none";
    const ly = $("layer");
    if (ly) {
      ly.style.left = left + "px";
      ly.style.top = top + hpx + 6 + "px";
      ly.style.transform = "none";
    }
    if (save) {
      try { localStorage.setItem("czr_modes_pos", JSON.stringify({ left, top })); } catch (e) {}
    }
  };
  placeModes(modePos || defaultModePos(), false);
  window.addEventListener("resize", () => placeModes(modePos || defaultModePos(), false));
  const handle = $("modeDrag");
  if (handle) {
    let md: any = null;
    handle.addEventListener("pointerdown", (e: any) => {
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const r = $("modes").getBoundingClientRect(), vr = $("view").getBoundingClientRect();
      md = { dx: e.clientX - r.left, dy: e.clientY - r.top, vr };
    });
    handle.addEventListener("pointermove", (e: any) => {
      if (!md) return;
      modePos = { left: e.clientX - md.vr.left - md.dx, top: e.clientY - md.vr.top - md.dy };
      placeModes(modePos, false);
      dirty = true;
    });
    const end = () => {
      if (!md) return;
      md = null;
      placeModes(modePos || defaultModePos(), true);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", () => {
      modePos = defaultModePos();
      placeModes(modePos, true);
    });
  }
  new ResizeObserver(resize).observe($("view"));
  resize();
}
let lastTick = performance.now();
function loop(now: any): void {
  const dt = now - lastTick;
  lastTick = now;
  if (game && mode === "free") updateFreeCamera(Math.min(dt, 100) / 1000);
  if (game && playing && !hold && !document.hidden) {
    seek(time + Math.min(dt, 500) * speed);
    if (time >= game.duration) {
      if (loopOn) seek(0);
      else setPlaying(false);
    }
  }
  // 相机过渡 / 第一人称呼吸 / 手动动作覆盖：暂停时也按需重绘（约 30fps）
  if (game && typeof sceneTick === "function" && sceneTick(now)) dirty = true;
  if (game && dirty) {
    dirty = false;
    try {
      frame();
    } catch (err: any) {
      console.error(err);
      if (mode !== "map") {
        worldReady = false;
        warning = "已切换到战术地图";
        setMode("map");
        $("notice").textContent = "3D错误：" + (err && (err.message || err)) + " | " + (err && err.stack ? err.stack.split("\n")[1] : "");
      } else {
        $("notice").textContent = "渲染出错：" + (err && (err.message || err));
        playing = false;
      }
    }
  }
  requestAnimationFrame(loop);
}
const hasPick = new URLSearchParams(location.search).has("path");
if (window.LIBRARY?.length || hasPick) {
  bind();
  requestAnimationFrame(loop);
  window.addEventListener("load", () => {
    const qp = new URLSearchParams(location.search).get("path");
    if (qp && window.loadPick) window.loadPick(qp);
    else $("notice").textContent = "请从录像列表选择一局";
  });
} else $("notice").textContent = "没有本地数据，请先运行导入录像.cmd";

/* 播放速度面板（自定义胶囊 + 格子浮层） */
(function () {
  const sel = $("speed"), btn = $("speedBtn"), pop = $("speedPop");
  if (!sel || !btn || !pop) return;
  pop.innerHTML = [...sel.options]
    .map((o: any) => '<button type="button" class="spd-chip' + (parseFloat(o.value) <= 0.1 ? " slow" : "") + '" data-v="' + o.value + '">' + o.textContent + "</button>")
    .join("");
  function sync(): void {
    const cur = parseFloat(sel.value);
    btn.innerHTML = "<i>速度</i>" + sel.value;
    pop.querySelectorAll(".spd-chip").forEach((c: any) => c.classList.toggle("on", parseFloat(c.dataset.v) === cur));
  }
  window.syncSpeedUI = sync;
  btn.onclick = (e: any) => { e.stopPropagation(); pop.hidden = !pop.hidden; };
  pop.onclick = (e: any) => {
    const c = e.target.closest(".spd-chip");
    if (!c) return;
    sel.value = c.dataset.v;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    sync();
    pop.hidden = true;
  };
  sel.addEventListener("change", () => {
    sync();
    try { localStorage.setItem("czr_speed", sel.value); } catch (e) {}
  });
  document.addEventListener("click", (e: any) => { if (!e.target.closest("#speedWrap")) pop.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") pop.hidden = true; });
  // 记住上次播放速度
  try {
    const sv = localStorage.getItem("czr_speed");
    if (sv && [...sel.options].some((o) => o.value === sv)) {
      sel.value = sv;
      speed = parseFloat(sv) || 1;
    }
  } catch (e) {}
  sync();
})();

/* 循环按钮初始态 + HUD 偏好（技能栏/道具栏显隐）+ 显示面板点外关闭 */
(function () {
  const lp = document.getElementById("loop");
  if (lp) lp.classList.toggle("active", loopOn);
  applyHudPrefs();
  document.addEventListener("click", (e: any) => {
    const pop = document.getElementById("displayPop");
    if (!pop || pop.hidden) return;
    if (e.target && e.target.closest && (e.target.closest("#displayPop") || e.target.closest("#displayBtn"))) return;
    pop.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const pop = document.getElementById("displayPop");
      if (pop && !pop.hidden) pop.hidden = true;
    }
  });
})();

/* 竖屏：侧栏改为覆盖式抽屉，默认收起以免挤压回放画面；旋转回竖屏时同样收起 */
(function () {
  const a = document.querySelector("aside") as any;
  if (!a) return;
  const wide = document.getElementById("wide");
  function collapse() {
    if (a.hidden && a.style.display === "none") return;
    a.hidden = true;
    a.style.display = "none";
    if (wide) wide.textContent = "展开列表";
    if (typeof resize === "function") resize();
  }
  function isPortraitPhone() {
    return window.innerWidth < window.innerHeight && window.innerWidth <= 760;
  }
  let wasPortrait = isPortraitPhone();
  if (wasPortrait) collapse();
  window.addEventListener("resize", () => {
    const now = isPortraitPhone();
    if (now && !wasPortrait) collapse();
    wasPortrait = now;
  });
})();

/* 技能栏：默认在左上角，可拖动；位置记在 localStorage（czr_skillbar_pos） */
(function () {
  const bar = document.getElementById("skillbar");
  const view = document.getElementById("view");
  if (!bar || !view) return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("czr_skillbar_pos") || "null"); } catch (e) {}
  const apply = (x: any, y: any): void => {
    bar.style.left = Math.round(x) + "px";
    bar.style.top = Math.round(y) + "px";
    bar.style.bottom = "auto";
    bar.style.right = "auto";
    bar.style.transform = "none";
  };
  const clampXY = (x: any, y: any): number[] => {
    const vr = view.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    const maxX = Math.max(4, vr.width - br.width - 4);
    const maxY = Math.max(4, vr.height - br.height - 4);
    return [Math.max(4, Math.min(maxX, x)), Math.max(4, Math.min(maxY, y))];
  };
  if (saved && isFinite(saved.x) && isFinite(saved.y)) {
    const c = clampXY(saved.x, saved.y);
    apply(c[0], c[1]);
  }
  let drag: any = null;
  bar.addEventListener("pointerdown", (e: any) => {
    if (e.button != null && e.button > 0) return;
    const br = bar.getBoundingClientRect();
    drag = { id: e.pointerId, ox: e.clientX - br.left, oy: e.clientY - br.top };
    try { bar.setPointerCapture(e.pointerId); } catch (err) {}
    bar.style.cursor = "grabbing";
    e.preventDefault();
    e.stopPropagation();
  });
  bar.addEventListener("pointermove", (e: any) => {
    if (!drag || e.pointerId !== drag.id) return;
    const vr = view.getBoundingClientRect();
    const c = clampXY(e.clientX - vr.left - drag.ox, e.clientY - vr.top - drag.oy);
    apply(c[0], c[1]);
    e.stopPropagation();
  });
  const end = (e: any) => {
    if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
    drag = null;
    bar.style.cursor = "";
    try {
      localStorage.setItem("czr_skillbar_pos", JSON.stringify({ x: parseFloat(bar.style.left) || 12, y: parseFloat(bar.style.top) || 12 }));
    } catch (err) {}
    e.stopPropagation();
  };
  bar.addEventListener("pointerup", end);
  bar.addEventListener("pointercancel", end);
  window.addEventListener("resize", () => {
    if (bar.style.left) {
      const c = clampXY(parseFloat(bar.style.left) || 0, parseFloat(bar.style.top) || 0);
      apply(c[0], c[1]);
    }
  });
})();

// ================= AI 操控 / 鉴挂接口（window.CZR_AI）=================
(function () {
  function aiState(): any {
    return {
      page: "replay",
      ready: !!game,
      id: game ? game.id : "",
      duration: game ? game.duration : 0,
      time: Math.round(time || 0),
      playing: !!playing,
      speed,
      mode,
      immersive: !!immersive,
      active: active ? active.e : 0,
      map: game ? Number(game.map) | 0 : 0,
      mapName: game ? mapName(game.map) : "",
      roster: (roster || []).map((p: any) => ({ e: p.e, name: p.name, team: p.team, role: p.role })),
      fights: (fights || []).length,
      analysisReady: !!((window as any).CZR_ANALYSIS && (window as any).CZR_ANALYSIS.data && (window as any).CZR_ANALYSIS.data.ready),
    };
  }
  // 四队汇总（只读分析结果）：队名/颜色/人数/伤害/击杀/死亡/开火/命中/告警数。
  // 录像里没有官方「团队得分」字段，这里是按战斗数据与告警归队统计出来的派生值。
  function teamSummary(A: any): any[] {
    if (!A || !A.ready) return [];
    const m: Record<number, any> = {};
    for (const r of A.report || []) {
      const t = r.team | 0;
      const o = m[t] || (m[t] = { team: t, name: teamLabel(t), color: teamColor(t), players: 0, dmg: 0, kills: 0, deaths: 0, shots: 0, hits: 0, alerts: 0 });
      o.players++;
      o.dmg += r.dmg || 0;
      o.kills += r.kills || 0;
      o.deaths += r.deaths || 0;
      o.shots += r.shots || 0;
      o.hits += r.hits || 0;
    }
    for (const a of A.alerts || []) {
      const o = m[Number(a.team) | 0];
      if (o) o.alerts++;
    }
    return Object.keys(m).map((k) => m[+k]).sort((a, b) => a.team - b.team);
  }
  function cheatReport(): any {
    const CA = (window as any).CZR_ANALYSIS;
    const A = CA && CA.data;
    const out: any = {
      format: "czr-ai-cheat-v1",
      generatedAt: new Date().toISOString(),
      ready: false,
      about: "AI 鉴挂输入：逐玩家统计 + 规则告警，供 AI/人工二次判断，不是封号依据。",
      id: game ? game.id : "",
      duration: game ? game.duration : 0,
      map: game ? Number(game.map) | 0 : 0,
      mapName: game ? mapName(game.map) : "",
      players: [],
      alerts: [],
      teams: [],
      flags: [],
    };
    if (!A || !A.ready) return out;
    out.ready = true;
    const alertByE: Record<string, Record<string, number>> = {};
    for (const a of A.alerts || []) {
      const k = String(a.kind || "alert");
      if (a.shooter != null) {
        const m = (alertByE[a.shooter] = alertByE[a.shooter] || {});
        m[k] = (m[k] || 0) + 1;
      }
    }
    out.players = (A.report || []).map((r: any) => ({
      e: r.e,
      name: r.name,
      team: r.team,
      shots: r.shots,
      hits: r.hits,
      hitRate: r.shots ? Math.round((r.hits / r.shots) * 1000) / 10 : null,
      dmg: Math.round(r.dmg),
      kills: r.kills,
      deaths: r.deaths,
      dist: Math.round(r.dist),
      alerts: alertByE[r.e] || {},
    }));
    out.alerts = (A.alerts || []).slice(0, 500).map((a: any) => ({
      t: Math.round(a.t),
      kind: a.kind,
      certain: !!a.certain,
      shooter: a.shooter,
      name: a.sname || "",
      team: a.team != null ? a.team | 0 : 0,
      dt: a.dt,
      minMs: a.minMs,
      dist: a.dist,
      limit: a.limit,
      angle: a.angle,
      pitch: a.pitch,
      item: a.item,
      prevItem: a.prevItem,
      was: a.was,
      now: a.now,
      bag: a.bag,
      prevT: a.prevT != null ? Math.round(a.prevT) : undefined,
      weapon: a.weapon || "",
    }));
    const certainByE: Record<string, Record<string, number>> = {};
    for (const a of A.alerts || []) {
      if (!a.certain || a.shooter == null) continue;
      const m = (certainByE[a.shooter] = certainByE[a.shooter] || {});
      m[a.kind] = (m[a.kind] || 0) + 1;
    }
    const flags: any[] = [];
    for (const p of out.players) {
      if (p.hitRate != null && p.shots >= 30 && p.hitRate >= 75)
        flags.push({ type: "high_hit_rate", e: p.e, name: p.name, detail: "命中率 " + p.hitRate + "%（" + p.hits + "/" + p.shots + "）" });
      for (const k in p.alerts) {
        const isCertain = k === "bag_swap" || !!((certainByE[p.e] || {})[k] > 0);
        flags.push({
          type: isCertain ? "certain_cheat" : "alert_" + k,
          e: p.e,
          name: p.name,
          team: p.team | 0,
          detail:
            k === "bag_swap"
              ? "腰包异常换装（绝对是挂）× " + p.alerts[k]
              : k === "pitch_limit"
                ? (isCertain ? "视角解限（绝对是挂）" : "视角俯仰异常") + " × " + p.alerts[k]
                : k === "aim"
                  ? "静默自瞄（弹道偏离视角）× " + p.alerts[k]
                  : k + " × " + p.alerts[k],
        });
      }
    }
    out.teams = teamSummary(A);
    out.flags = flags;
    return out;
  }
  const api: any = {
    version: 1,
    page: "replay",
    state: aiState,
    open(path: string, opts?: any) {
      location.href = "index.html?path=" + encodeURIComponent(path) + (opts && opts.analysis ? "&analysis=1" : "");
      return true;
    },
    seek(ms: any) { if (!game) return 0; seek(+ms || 0); return Math.round(time); },
    play() { if (!game) return false; setPlaying(true); return true; },
    pause() { if (!game) return false; setPlaying(false); return true; },
    setSpeed(x: any) {
      if (!game) return speed;
      try {
        const sel = $("speed") as any;
        let best: any = null, bd = 1e9;
        if (sel) for (const o of sel.options || []) {
          const v = parseFloat(o.value);
          if (Math.abs(v - (+x || 1)) < bd) { bd = Math.abs(v - (+x || 1)); best = o.value; }
        }
        if (best != null && sel) { sel.value = best; speed = parseFloat(best); }
        else speed = Math.max(0.01, +x || 1);
        if ((window as any).syncSpeedUI) (window as any).syncSpeedUI();
      } catch (e) { speed = Math.max(0.01, +x || 1); }
      return speed;
    },
    setMode(m: any) { if (!game) return mode; setMode(m); return mode; },
    select(e: any) {
      const p = (roster || []).find((x: any) => x.e === +e || x.name === e);
      if (p) { select(p); return true; }
      return false;
    },
    nextFight() { if (!game) return false; cycleFight(1); return true; },
    prevFight() { if (!game) return false; cycleFight(-1); return true; },
    gotoFight(i: any) { const f = (fights || [])[+i || 0]; if (f) { gotoFight(f); return true; } return false; },
    openAnalysis() { const CA = (window as any).CZR_ANALYSIS; if (CA && CA.openPanel) { CA.openPanel(); return true; } return false; },
    analysis() {
      const CA = (window as any).CZR_ANALYSIS;
      const A = CA && CA.data;
      if (!A || !A.ready) return { ready: false };
      return { ready: true, report: A.report || [], alerts: A.alerts || [], shots: (A.shots || []).length };
    },
    cheatReport,
    // ---- 后台语义接口：直接读数据，无需点按钮 ----
    players() {
      return (roster || []).map((p: any) => ({ e: p.e, uid: p.uid, name: p.name, role: p.role, team: p.team }));
    },
    alerts() {
      const CA = (window as any).CZR_ANALYSIS;
      return (CA && CA.data && CA.data.alerts) || [];
    },
    teams() {
      const CA = (window as any).CZR_ANALYSIS;
      return teamSummary(CA && CA.data);
    },
    damages(limit?: any) {
      const CA = (window as any).CZR_ANALYSIS;
      const d = (CA && CA.data && CA.data.damages) || [];
      return limit ? d.slice(-Math.abs(+limit)) : d;
    },
    shots(limit?: any) {
      const CA = (window as any).CZR_ANALYSIS;
      const sc = (CA && CA.data && CA.data.shots) || [];
      return limit ? sc.slice(-Math.abs(+limit)) : sc;
    },
    events(limit?: any) {
      const CA = (window as any).CZR_ANALYSIS;
      const ev = (CA && CA.data && CA.data.events) || [];
      return limit ? ev.slice(-Math.abs(+limit)) : ev;
    },
    data() {
      const CA = (window as any).CZR_ANALYSIS;
      const A = CA && CA.data;
      return Object.assign({}, aiState(), {
        ready: !!(A && A.ready),
        duration: game ? game.duration : 0,
        players: (roster || []).map((p: any) => ({ e: p.e, name: p.name, role: p.role, team: p.team })),
        alerts: A && A.ready ? (A.alerts || []).length : 0,
        shots: A && A.ready ? (A.shots || []).length : 0,
        damages: A && A.ready ? (A.damages || []).length : 0,
        events: A && A.ready ? (A.events || []).length : 0,
        report: A && A.ready ? A.report || [] : [],
        teams: teamSummary(A),
      });
    },
    set(key: any, value: any) {
      const st: any = window.CZR_STYLE;
      if (!st) return false;
      st[String(key)] = value;
      try { localStorage.setItem("czr_style", JSON.stringify(st)); } catch (e) {}
      dirty = true;
      return true;
    },
    help() {
      return "window.CZR_AI：state()/data()/players()/teams()/alerts()/damages(n)/shots(n)/events(n)/seek(ms)/play()/pause()/setSpeed(x)/setMode(mode)/select(e)/nextFight()/prevFight()/gotoFight(i)/openAnalysis()/analysis()/cheatReport()/set(key,value)";
    },
  };
  (window as any).CZR_AI = api;
})();

// 系统返回键：先关分析面板 / 弹层，再交回页面
(window as any).czrBack = function (): boolean {
  try {
    const p = document.getElementById("panel") as any;
    if (p && p.open) { p.close(); return true; }
    for (const id of ["displayPop", "speedPop"]) {
      const d = document.getElementById(id) as any;
      if (d && !d.hidden) { d.hidden = true; return true; }
    }
  } catch (e) {}
  return false;
};
