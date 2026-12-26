
// ---- 游戏时钟开局偏移（录像时间轴 ms）：准备阶段结束、正式开局的那一刻 ----
let _gsGame: any = null;
let _gsVal = 0;
function gameStartOffset(g: any): number {
  if (!g) return 0;
  if (_gsGame === g) return _gsVal;
  _gsGame = g;
  let start = 0;
  let found = false;
  try {
    // 每秒统计「在跑的玩家数」（每人只记一次；速度>12m/s 的跳变当作瞬移/坏采样忽略）
    const runners: Record<number, Record<any, number>> = {};
    const players = g.players || [];
    for (const p of players) {
      const pos = p.pos || [];
      for (let i = 1; i < pos.length; i++) {
        const a = pos[i - 1], b = pos[i];
        const dt = b[0] - a[0];
        if (dt <= 0 || dt > 1000) continue;
        const v = Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]) / 1000 / (dt / 1000);
        if (v > 12) continue;
        if (v < 3.5) continue;
        const k = Math.floor(b[0] / 1000);
        (runners[k] = runners[k] || {})[p.e] = 1;
      }
    }
    const need = Math.max(3, Math.ceil(players.length * 0.6));
    const ks = Object.keys(runners).map(Number).sort((a, b) => a - b);
    for (const k of ks) {
      const n0 = Object.keys(runners[k] || {}).length;
      const n1 = Object.keys(runners[k + 1] || {}).length;
      if (n0 >= need && n1 >= need) { start = k * 1000; found = true; break; }
    }
  } catch (e) {}
  if (!found) {
    let t = Infinity;
    try {
      for (const p of g.players || []) {
        const ex = p.extra || {};
        for (const k of [149]) if (ex[k] && ex[k].length) t = Math.min(t, ex[k][0][0]);
        if (ex[78]) for (const r of ex[78]) if (r[1] === 0) { t = Math.min(t, r[0]); break; }
      }
    } catch (e) {}
    start = isFinite(t) ? t : 0;
  }
  _gsVal = Math.max(0, start);
  return _gsVal;
}
/* 经典脚本（非模块）：顶层 let/const/function 与其它 assets/3d/*.js 共享全局词法作用域，构建时用 esbuild 非 bundle 转译，勿加 import/export。 */
"use strict";
function setupPlayer(btn: any, p: any): void {
  const pf = profile(p);
  btn.title += " · " + pf.role + " · " + pf.name + " · " + pf.label;
  const img = document.createElement("img");
  img.className = "portrait";
  img.alt = pf.role;
  if (ICONS[p.role]) img.src = ICONS[p.role];
  btn.prepend(img);
  const meter = document.createElement("span");
  meter.className = "meters";
  meter.innerHTML =
    '<span><small></small><i class="bar"></i></span><span><small></small><i class="stamina"></i></span>';
  btn.querySelector(".bar").remove();
  btn.querySelector("em").textContent = pf.role;
  btn.append(meter);
  btn._smalls = meter.querySelectorAll("small");
  btn._staBar = meter.querySelector(".stamina");
  btn._hpBar = meter.querySelector(".bar");
  btn._stateEl = btn.querySelector(".state");
}
function refreshPlayer(row: any, q: any): void {
  const counters = row._smalls || (row._smalls = row.querySelectorAll("small"));
  setText(counters[0], "生命 " + (q?.h ?? "—") + " / " + (q?.max || "—"));
  setText(counters[1], "体力 " + (q?.energy?.[1] ?? "—") + " / " + (q?.energy?.[2] || "—"));
  bar(row._staBar || (row._staBar = row.querySelector(".stamina")), q?.energy?.[1] || 0, q?.energy?.[2] || 100, "#e5b674");
}
function itemView(it: any, i: number, selected: any): string {
  const slot = '<span class="key">' + (i + 1) + "</span>";
  if (!it) return '<div class="slot ' + (selected ? "selected" : "") + '" title="空槽">' + slot + "</div>";
  const title = it.name + (it.model ? " · 初始外观" : "（无独立模型）");
  const icon = ICONS[it.id];
  const content = icon
    ? '<img src="' + icon + '" alt="' + esc(it.name) + '">'
    : "<b>" + esc(it.name.slice(0, 5)) + "</b>";
  // 枪械：弹药容量 > 1（转轮手枪 7、短管猎枪 2…；琵琶 1/1 不算）
  const isGun = !!(it.ammo && it.ammo[2] > 1);
  const count = isGun
    ? '<span class="bullet">' + it.ammo[1] + (it.reserve ? " / " + it.reserve[1] : "") + "</span>"
    : "";
  // 进度条优先级：枪械「总子弹」（弹匣 + 备弹 / 弹匣容量 + 备弹上限）> 喷包燃料（fuel[1]=已消耗 / fuel[2]=满值）> 其它耐久（uses 0-100）
  // 琵琶 10281 没有耐久，不画条
  let percent = null;
  if (isGun) {
    const loaded = it.ammo[1] || 0, cap = it.ammo[2] || 0;
    const res = it.reserve ? it.reserve[1] || 0 : 0, resMax = it.reserve ? it.reserve[2] || 0 : 0;
    const total = loaded + res, max = cap + resMax;
    percent = max > 0 ? (total / max) * 100 : null;
  } else if (it.fuel && it.fuel[2] > 0) {
    percent = (1 - it.fuel[1] / it.fuel[2]) * 100;
  } else if (it.uses && it.id !== 10281) {
    percent = it.uses[2] > 100 ? (it.uses[1] / it.uses[2]) * 100 : it.uses[1];
  }
  const pct = percent != null ? clamp(percent, 0, 100) : null;
  const line = pct != null
    ? '<span class="slotbar"><i class="' + (pct <= 25 ? "low" : pct <= 50 ? "mid" : "") + '" style="width:' + pct + '%"></i></span>'
    : "";
  return (
    '<div class="slot ' +
    (selected ? "selected" : "") +
    '" title="' +
    esc(title) +
    '" data-object="' +
    it.e +
    '">' +
    slot +
    content +
    count +
    line +
    "</div>"
  );
}
function slotOrder(n: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  // 7 格背包：7 号格显示在 1 号格左边（7,1,2,3,4,5,6）
  if (n === 7) return [6, 0, 1, 2, 3, 4, 5];
  return idx;
}
function refreshLoadout(s: any): void {
  const bag = bagNow(active),
    it = bag.held,
    pf = profile(active);
  const inventory = $("inventory") as any;
  // 选中腰包（10208）时，读取 kind 152 解析出的包内 6 格（game.bags[腰包实体] 时间序列）
  const bagRow = it && it.id === 10208 && game.bags && game.bags[it.e] ? atTime(game.bags[it.e]) : null;
  const bagItems = bagRow
    ? Array.from({ length: 6 }, (_, i) => {
        const e = bagRow[1 + i];
        return e ? getGear(e, time, active) : null;
      })
    : null;
  const code = [
    game.id,
    active.e,
    bag.slot,
    ...bag.items.map((o: any) => (o ? [o.e, o.skin, o.uses?.[1], o.ammo?.[1], o.reserve?.[1]].join("-") : "")),
    bagItems ? "B" + bagItems.map((o: any) => (o ? [o.e, o.skin, o.uses?.[1], o.ammo?.[1]].join("-") : "")).join(",") : "",
  ].join("/");
  if (inventory.dataset.code !== code) {
    inventory.dataset.code = code;
    const txt = it ? it.name + (it.model ? "" : " · 无模型") : "空手";
    const bagHtml = bagItems
      ? '<div id="bagwrap"><div id="baglabel">腰包 · 6 格</div><div id="bagslots">' +
        bagItems.map((o, i) => itemView(o, i, false)).join("") +
        "</div></div>"
      : "";
    inventory.innerHTML =
      '<div id="caption">' +
      esc(txt) +
      "</div>" +
      bagHtml +
      '<div id="slots">' +
      slotOrder(bag.items.length)
        .map((i) => itemView(bag.items[i], i, i === bag.slot))
        .join("") +
      "</div>";
    ($("costume") as any).title = pf.missing.length ? "缺少部件 " + pf.missing.join("、") : "本机服装资源";
    ($("costume") as any).title += useBaked
      ? " · Unity 骨骼采样"
      : bakedClips
        ? " · 依据 Avatar 关节参数估算"
        : " · 曲线估算";
  }
  const action = s ? poseInfo(motionDrive(active, s), bag).label : "等待入场";
  const caption = pf.role + " · " + pf.name + " · " + action + (useBaked ? " · Unity 采样" : "");
  if (($("costume") as any).textContent !== caption) ($("costume") as any).textContent = caption;
  // events 已按时间升序：从 time 处往回取最近 4 条（原为每帧 filter 全部 events）
  const chunks: any[] = [];
  for (let i = currentPoint(events, time); i >= 0 && chunks.length < 4; i--) {
    const e = events[i];
    if (time - e.t > 22000) break;
    if (e.p === active || e.source === active) chunks.push(e);
  }
  chunks.reverse();
  if (bag.gun && it.ammo) {
    const rounds = game.equipment[it.e][3];
    const latest = currentPoint(rounds, time);
    for (let j = latest; j > 0 && j > latest - 3; j--) {
      const [t, n, capacity] = rounds[j],
        previous = rounds[j - 1];
      if (time - t > 8000 || time - t > bag.since) break;
      if (n === previous[1] || capacity !== previous[2]) continue;
      chunks.push({ t, desc: "弹匣 " + previous[1] + " → " + n, color: n < previous[1] ? "#f1cf93" : green });
    }
  }
  const latestHP = atTime(active.hp);
  if (latestHP && latestHP[2] > 0 && latestHP[0] > 2500 && time - latestHP[0] < 8000)
    chunks.push({ t: latestHP[0], desc: "生命恢复 +" + latestHP[2], color: green });
  const idx = currentPoint(active.inventory || [], time);
  for (let j = idx; j >= 0 && j > idx - 12; j--) {
    const a = active.inventory[j];
    if (time - a[0] > 13000) break;
    const e = a[2 + a[1]];
    if (e && j > 0 && a[1] !== active.inventory[j - 1][1]) {
      const obj = getGear(e, a[0]);
      if (obj) chunks.push({ t: a[0], desc: "切换 · " + obj.name, color: "#f1cf93" });
      break;
    }
  }
  const list = chunks.sort((a: any, b: any) => b.t - a.t).slice(0, 3);
  const feedEl = $("feed") as any;
  const feedHTML = list.length
    ? "<strong>事件日志</strong>" +
      list
        .map(
          (e) =>
            "<div><time>" +
            fmt(e.t) +
            '</time> <span style="color:' +
            e.color +
            '">' +
            esc(e.desc) +
            "</span></div>",
        )
        .join("")
    : "";
  if (feedEl.dataset.html !== feedHTML) {
    feedEl.dataset.html = feedHTML;
    feedEl.innerHTML = feedHTML;
  }
  const fraction = playing ? "" : "." + String(Math.floor(time) % 1000).padStart(3, "0");
  if (window.CZR_VOICE) window.CZR_VOICE.tick(game, time);
  if (window.CZR_ANALYSIS && window.CZR_ANALYSIS.tick) window.CZR_ANALYSIS.tick(time);
  if (window.refreshSkills) window.refreshSkills(s);
  if (window.CZR_AUDIO_TICK) window.CZR_AUDIO_TICK(s);
  // 游戏内时钟：8:00 → 24:00（现实 1 分钟 = 游戏 1 小时）。
  // 开局有准备时间：录像总长里扣掉正式 16 分钟(960s)，前面那段时钟停在 8:00；
  // 之后 1 秒 = 1 游戏分钟，录像结束正好 24:00。
  // 游戏内时钟（还原游戏 BaseInGameUI 逻辑）：
  //   startTime = 08:00；开局后每秒 +1 游戏分钟；24:00 封顶；准备阶段停在 08:00。
  //   开局时刻按录像数据估：整体移动量突然变大（等人+购物结束）那一刻；估不出就取首个技能/开枪。
  const gameMin = Math.max(8 * 60, Math.min(24 * 60, 8 * 60 + Math.floor((time - gameStartOffset(game)) / 1000)));
  const gclock =
    String(Math.floor(gameMin / 60)).padStart(2, "0") + ":" + String(Math.floor(gameMin % 60)).padStart(2, "0");
  const rtEl = $("replaytime") as any;
  if (rtEl && !rtEl.dataset.ready) {
    rtEl.dataset.ready = "1";
    rtEl.innerHTML = '<span class="rt-l"><b>对局</b><i id="rtGame"></i></span>';
  }
  const rtGame = document.getElementById("rtGame");
  if (rtGame) rtGame.textContent = gclock;
  ($("view") as any).classList.toggle("tactical", mode === "map");
}
