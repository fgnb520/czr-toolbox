/* ============================================================================
 * 对话💬 · 独家酒馆（tavern.html 主逻辑）  ——  TypeScript 源文件
 * 由 web/build.mjs 打包成 assets/3d/tavern.js（不要直接改生成的 js）
 * ----------------------------------------------------------------------------
 * 模块地图（从上到下）：
 *   ① 基础工具：$ / esc / ls(localStorage 封装) / 角色列表与当前角色
 *   ② 小商城 SHOP（游戏 54 件道具：shop 数据同步 + 买/卖/赠送）
 *   ③ 好感：getAff / affLv / addAff
 *   ④ 玩法（摸金/四队/梦境/爬山）：dig / pickLoot / pickMonsterFor / 仓库(bag) 卖/送
 *   ⑤ 平安果抽奖：getApples / pullApple / mergeApple + Canvas 粒子圣诞树 initTreeScene
 *   ⑥ 衣柜：WARD_CATS / renderWard / wardBuy / wardEquip / wearIds / codexWearUrl
 *   ⑦ 人设与聊天：defaultPersona / personaOf / cannedReply / send / apiReply
 *   ⑧ 互动：interact（夸夸/摸头/抱抱/投喂/聊游戏/考考我）+ 冷却 canReward + 主动搭话 idleTick
 *   ⑨ 世界资料库：loadWorld / worldRows / renderWorld
 *   ⑩ OC 自创角色：openOc / saveOc
 *   ⑪ 免费 API 预设：API_PRESETS / applyPreset
 *   ⑫ 事件绑定 + 初始化 + window.CZR_TAVERN 接口
 * localStorage 键（czr_tv_* 命名空间）：
 *   czr_tv_coins 铲铲币 | czr_tv_inv 道具背包 | czr_tv_bag 回收物仓库 | czr_tv_apples 平安果{n,s,g}
 *   czr_tv_aff_<role> 好感 | czr_tv_chat_<role> 聊天记录 | czr_tv_outfit 衣柜搭配 | czr_tv_wowned 已购衣服
 *   czr_tv_api API 配置 | czr_tv_persona_<role> 人设 | czr_tv_oc OC 设定 | czr_tv_plugin 酒馆插件
 *   czr_tv_rw_<key> 互动奖励冷却时间戳 | czr_tv_role / czr_tv_skin_<role> 当前角色/皮肤
 * 说明：本文件用 `// @ts-nocheck` 先纳入 TypeScript 构建管线（统一由 TS 编译、统一注释），
 *       后续可以按模块逐步补类型（先补核心数据接口：角色 / 商城 / 回收物 / 搭配）。
 * ========================================================================== */
// @ts-nocheck
import { readStr, writeStr, readJSON, writeJSON, backupPrefix, restoreBackup } from "./storage";
import { APPLE_RATES, QUALITY_NAMES as Q_NAME, QUALITY_COLORS as Q_COL, rollQuality } from "./tavern-gacha";
import { mapShop, mergeApples, normalizeApples } from "./tavern-shop";
import { cooldownFor, isReady } from "./tavern-cooldown";
import { affLevel } from "./tavern-affinity";
import { buildDressUrl, collectWearIds } from "./tavern-dress";
import { escHtml } from "./util";
import { mergeMeCfg, wxAgo as wxAgoPure, chatPreview, wxMomentFeed as wxMomentFeedPure, addMoment } from "./tavern-wx";
import { API_PRESETS, normApiCfg, apiReady, applyPresetCfg } from "./tavern-api";
import { parseChat, serializeChat, trimChat } from "./tavern-chat";
import { pickLoot as pickLootPure } from "./tavern-loot";
import { pickMonsterFor as pickMonsterPure } from "./tavern-monster";
/* 对话💬 · 独家酒馆（独立页，无构建依赖） */
(function () {
  const $ = (id) => document.getElementById(id);
  const W = window.WARDROBE || { roles: {} };
  const roles = W.roles || {};
  // HTML 转义复用共享 util.ts（单一实现）
  const esc = escHtml;
  // localStorage 读写统一走 web/src/storage.ts（安全封装 + 键名常量，见该文件注释）
  const ls = {
    get: (k, d) => readStr(k, d),
    set: (k, v) => { writeStr(k, v); },
  };
  const WX_ME_KEY = "czr_tv_me"; // 提前声明（pushBubble 在初始化阶段就会用到，避免 TDZ）
  const roleIds = Object.keys(roles);
  const isObj = (v) => !!v && typeof v === "object";
  function ocCfg() { return readJSON("czr_tv_oc", {}) || {}; }
  const setOcCfg = (o) => { writeJSON("czr_tv_oc", o || {}); };
  let roleId = ls.get("czr_tv_role", roleIds[0] || "1");
  if (roleId !== "oc" && !roles[roleId]) roleId = roleIds[0] || "1";
  let msgs = [];
  let busy = false;
  let quiz = null;
  let lastAct = Date.now();

  // ---- 小商城：酒馆币 + 道具（对标游戏：世界资料库 shop 54 件，价格=游戏购买价 / 回收价）----
  let SHOP = [];
  let shopTab = "全部";
  function syncShop() {
    const w = (typeof WORLD !== "undefined" && WORLD && Array.isArray(WORLD.shop)) ? WORLD.shop : null;
    if (!w) return;
    SHOP = mapShop(w); // 映射/过滤平安果 见 tavern-shop.ts
  }
  const getCoins = () => Math.max(0, parseInt(readStr("czr_tv_coins", "8000"), 10) || 0);
  const setCoins = (v) => { ls.set("czr_tv_coins", Math.max(0, v)); $("tvCoins").textContent = getCoins(); $("tvCoinsBar").textContent = "铲铲币 " + getCoins().toLocaleString(); };
  const getInv = () => readJSON("czr_tv_inv", {}, isObj);
  const setInv = (o) => { writeJSON("czr_tv_inv", o); };
  function sellItem(id) {
    const it = SHOP.find((x) => x.id === id);
    const inv = getInv();
    if (!it || !(inv[id] > 0)) return false;
    inv[id]--; setInv(inv);
    setCoins(getCoins() + (it.sell != null ? it.sell : Math.round(it.price * 0.5))); // 游戏回收价
    renderShop();
    return true;
  }
  function giftItem(id) {
    const it = SHOP.find((x) => x.id === id);
    const inv = getInv();
    if (!it || !(inv[id] > 0)) return false;
    inv[id]--; setInv(inv);
    addAff(Math.max(2, Math.round(it.price / 200)));
    const react = "（收下「" + it.name + "」）" + (it.react || "谢谢你！");
    msgs.push({ who: "her", text: react });
    ls.set(chatKey(roleId), serializeChat(msgs));
    pushBubble("her", react);
    renderShop();
    return true;
  }
  const getAff = (id) => { try { return Math.max(0, parseInt(ls.get("czr_tv_aff_" + id, "0"), 10) || 0); } catch (e) { return 0; } };
  const affLv = (a) => affLevel(a); // 公式见 tavern-affinity.ts
  const addAff = (n) => { const a = getAff(roleId) + n; ls.set("czr_tv_aff_" + roleId, a); $("tvAffBar").textContent = "♥ Lv" + affLv(a) + " · " + a; };
  // ---- 玩法联动资料库：地图 / 难度 / 战利品 / 真实死因 ----
  let playGroup = "摸金";
  let digging = false;
  const getBag = () => readJSON("czr_tv_bag", {}, isObj);
  const setBag = (o) => { writeJSON("czr_tv_bag", o); };
  const wdata = () => (WORLD && WORLD.recyclables ? WORLD : null);
  function mapsOfGroup(g) {
    const w = wdata(); if (!w) return [];
    return ((w.maps || {})[g] || []).filter((n) => (w.mapsDetail || {})[n]);
  }
  function markTabs() {
    document.querySelectorAll("#tvPlayTabs button").forEach((b) => { b.classList.toggle("on", b.getAttribute("data-g") === playGroup); });
  }
  function fillMaps() {
    const sel = $("tvMap"); if (!sel) return;
    const list = mapsOfGroup(playGroup);
    if (!list.length) { sel.innerHTML = '<option value="">资料库加载中…</option>'; return; }
    const keep = sel.value;
    sel.innerHTML = list.map((n) => '<option value="' + esc(n) + '">' + esc(n) + '</option>').join("");
    if (list.indexOf(keep) >= 0) sel.value = keep;
    fillDiff();
  }
  function fillDiff() {
    const w = wdata(); if (!w) return;
    const nm = $("tvMap").value;
    const d = (w.mapsDetail || {})[nm] || {};
    const subs = d.subs || [];
    $("tvDiff").innerHTML = subs.length
      ? subs.map((s, i) => '<option value="' + i + '">' + esc(String(s.n || "").split("-").pop() || s.n) + ' · ' + esc(s.grade || "?") + ' · 预估 ' + esc(s.reward || "?") + '</option>').join("")
      : '<option value="0">默认</option>';
    const info = $("tvMapInfo");
    if (info) info.textContent = [d.desc || "", (d.exclusive || []).length ? "专属：" + d.exclusive.slice(0, 4).join("、") : "", (d.monsters || []).length ? "怪物：" + d.monsters.slice(0, 4).join("、") : ""].filter(Boolean).join(" ｜ ");
  }
  function ownedInv(id) { const inv = getInv(); return (inv[id] || 0) > 0; }
  function pickMonsterFor(nm, w) {
    // 选怪规则见 tavern-monster.ts（纯函数）
    return pickMonsterPure(nm, w, Math.random);
  }
  function pickLoot(nm, count, w) {
    // 掉落池 + 幂次加权抽取见 tavern-loot.ts（纯函数，rng 可注入）
    return pickLootPure(nm, count, w && w.recyclables, Math.random);
  }
  // ---- 平安果（抽奖券）：只能地图掉落 · 3 普通→银 · 3 银→金 · 圣诞树许愿抽回收物 ----
  function getApples() { return normalizeApples(readJSON("czr_tv_apples", {}, (v) => !!v && typeof v === "object")); }
  function setApples(o) { writeJSON("czr_tv_apples", o); }
  function addApple(k, n) { const a = getApples(); a[k] = Math.max(0, (a[k] || 0) + (n || 0)); setApples(a); return a[k]; }
  const APPLE_NAME = { n: "普通平安果", s: "银色平安果", g: "金色平安果" };
  const APPLE_ICON = { n: "🍎", s: "🥈", g: "🥇" };
  // 概率表 / 品质名 / 配色 / rollQuality 见 tavern-gacha.ts（纯函数模块）
  function treeMsg(t) { const el = $("treeMsg"); if (el) el.textContent = t || ""; }
  function snowInit() {
    const el = $("treeSnow"); if (!el || el.childNodes.length) return;
    let h = "";
    for (let i = 0; i < 26; i++) h += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;animation-duration:' + (4 + Math.random() * 4).toFixed(1) + 's;animation-delay:-' + (Math.random() * 6).toFixed(1) + 's;opacity:' + (0.35 + Math.random() * 0.55).toFixed(2) + ';width:' + (2 + Math.random() * 3).toFixed(1) + 'px;height:' + (2 + Math.random() * 3).toFixed(1) + 'px"></i>';
    el.innerHTML = h;
  }
  function renderTree() {
    const a = getApples();
    $("treeCounts").innerHTML = ["n", "s", "g"].map((k) => '<span>' + APPLE_ICON[k] + " " + APPLE_NAME[k] + " × " + (a[k] || 0) + "</span>").join("");
    document.querySelectorAll("#treePullBtns button").forEach((b) => { const k = b.getAttribute("data-pull"); b.disabled = !(a[k] > 0); });
    $("treeMergeN").disabled = !(a.n >= 3);
    $("treeMergeS").disabled = !(a.s >= 3);
    $("treeRates").innerHTML = ["n", "s", "g"].map((k) => APPLE_ICON[k] + " " + Q_NAME.map((q, i) => q + Math.round(APPLE_RATES[k][i] * 1000) / 10 + "%").join(" · ")).join("<br>");
  }
  // ---- 圣诞树（Canvas 2D 粒子树：3D 投影 + 发光叠加，任何 WebView 都能跑）----
  let treeCtx = null, treeSpinUntil = 0, treeRollTimer = null;
  function initTreeScene() {
    if (treeCtx) return true;
    const cv = $("treeCanvas"); if (!cv) return false;
    const ctx = cv.getContext("2d"); if (!ctx) return false;
    const COLORS = ["#27f08a", "#12b463", "#0a7a45", "#7dffb0", "#ffd257", "#ffe9a8", "#ff4d5a", "#4aa8ff", "#bc8cff", "#fff6d6", "#3dd6d0", "#ff8ad0"];
    const SPR = COLORS.map((c) => {
      const s = document.createElement("canvas"); s.width = s.height = 32; const g = s.getContext("2d");
      const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      rg.addColorStop(0, "rgba(255,255,255,.88)"); rg.addColorStop(0.28, c); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, 32, 32); return s;
    });
    // 树身：螺旋星系粒子
    const N = 720, TURNS = 13, pts = [];
    for (let i = 0; i < N; i++) {
      const tt = Math.pow(i / N, 0.82);
      const r = (1 - tt) * 1.55 + 0.04;
      const ang = tt * Math.PI * 2 * TURNS + (i % 3) * (Math.PI * 2 / 3);
      const rr = r * (0.86 + Math.random() * 0.2);
      const k = Math.random();
      const ci = k < 0.3 ? (Math.random() < 0.5 ? 0 : 1) : k < 0.5 ? 2 : k < 0.6 ? 3 : k < 0.82 ? 4 : k < 0.88 ? 5 : k < 0.94 ? 6 : k < 0.97 ? 7 : k < 0.985 ? 8 : 9;
      pts.push({ x: Math.cos(ang) * rr, y: -1.35 + tt * 3.2 + (Math.random() - 0.5) * 0.06, z: Math.sin(ang) * rr, c: ci, s: 0.65 + Math.random() * 0.7 });
    }
    // 彩球（大颗装饰）
    const pal = [6, 4, 7, 8, 0, 11, 10];
    const orn = [];
    for (let i = 0; i < 64; i++) {
      const tt = Math.pow((i + 0.5) / 64, 0.85);
      const r = (1 - tt) * 1.55 + 0.08;
      const ang = tt * Math.PI * 2 * TURNS + (i % 3) * (Math.PI * 2 / 3) + 0.55;
      orn.push({ x: Math.cos(ang) * r, y: -1.35 + tt * 3.2, z: Math.sin(ang) * r, c: pal[i % pal.length], s: 2.2 + Math.random() * 0.8 });
    }
    // 飘雪
    const snow = [];
    for (let i = 0; i < 170; i++) snow.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.1, sp: 0.05 + Math.random() * 0.13, ph: Math.random() * 6.28 });
    treeCtx = true;
    let treeRot = 0, last = performance.now(), W = 0, H = 0, dpr = 1;
    function starPath(c, r) {
      c.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 === 0 ? r : r * 0.42; const px = Math.cos(a) * rad, py = Math.sin(a) * rad; if (i === 0) c.moveTo(px, py); else c.lineTo(px, py); }
      c.closePath();
    }
    function loop(now) {
      requestAnimationFrame(loop);
      if ($("tvTreeModal").hidden) { last = now; return; }
      const w = cv.clientWidth || 320, h = cv.clientHeight || 300;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      if (Math.abs(W - w) > 0.5 || Math.abs(H - h) > 0.5) { W = w; H = h; cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const spinning = Date.now() < treeSpinUntil;
      treeRot += dt * (spinning ? 8 : 0.16);
      const cos = Math.cos(treeRot), sin = Math.sin(treeRot);
      const cx = W / 2, cy = H * 0.60, S = Math.min(W * 0.34, H * 0.235);
      ctx.clearRect(0, 0, W, H);
      // 底部光晕
      const gg = ctx.createRadialGradient(cx, cy + 1.45 * S, 0, cx, cy + 1.45 * S, S * 1.9);
      gg.addColorStop(0, "rgba(255,208,90," + (spinning ? 0.42 : 0.24) + ")"); gg.addColorStop(1, "rgba(255,208,90,0)");
      ctx.fillStyle = gg; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      const base = S * 0.042 * (spinning ? 1.45 : 1);
      ctx.globalAlpha = 0.62;
      // 树身
      for (let i = 0; i < N; i++) {
        const p = pts[i];
        const X = p.x * cos - p.z * sin, Z = p.x * sin + p.z * cos;
        const k = 4.6 / (4.6 + Z);
        if (k <= 0) continue;
        const sz = base * p.s * k * 1.8;
        ctx.drawImage(SPR[p.c], cx + X * k * S - sz / 2, cy - (p.y - 0.42) * k * S - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 0.8;
      // 彩球
      for (let i = 0; i < orn.length; i++) {
        const p = orn[i];
        const X = p.x * cos - p.z * sin, Z = p.x * sin + p.z * cos;
        const k = 4.6 / (4.6 + Z);
        const sz = base * p.s * k * 2.0;
        ctx.drawImage(SPR[p.c], cx + X * k * S - sz / 2, cy - (p.y - 0.42) * k * S - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
      // 顶端星星
      const puls = spinning ? (1.55 + Math.sin(now * 0.02) * 0.35) : (1 + Math.sin(now * 0.0025) * 0.1);
      const stx = cx, sty = cy - (2.08 - 0.42) * S * (4.6 / 4.6);
      const ss = S * 0.30 * puls;
      ctx.drawImage(SPR[4], stx - ss, sty - ss, ss * 2, ss * 2);
      ctx.save(); ctx.translate(stx, sty); ctx.rotate(now * 0.0006);
      ctx.fillStyle = "#fff7cc"; ctx.shadowColor = "#ffd257"; ctx.shadowBlur = 10 * puls;
      starPath(ctx, S * 0.085 * puls); ctx.fill(); ctx.restore();
      // 雪
      for (let i = 0; i < snow.length; i++) {
        const s = snow[i];
        s.y += dt * s.sp; s.x += Math.sin(now * 0.001 + s.ph) * dt * 0.01;
        if (s.y > 1.02) { s.y = -0.02; s.x = Math.random(); }
        const sz = s.s * 2.6;
        ctx.globalAlpha = 0.55 + 0.35 * Math.sin(now * 0.003 + s.ph);
        ctx.drawImage(SPR[9], s.x * W - sz / 2, s.y * H - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    requestAnimationFrame(loop);
    return true;
  }
  function pullApple(k) {
    const a = getApples();
    if (!(a[k] > 0)) { treeMsg("没有" + APPLE_NAME[k] + "～去地图摸金碰碰运气吧"); return; }
    const w = wdata();
    if (!w) { treeMsg("资料库加载中…"); return; }
    a[k]--; setApples(a);
    renderTree();
    const q = rollQuality(k, Math.random());
    let pool = Object.keys(w.recyclables).filter((n) => (w.recyclables[n].q || 1) === q);
    if (!pool.length) pool = Object.keys(w.recyclables);
    const nm = pool[Math.floor(Math.random() * pool.length)];
    const d = w.recyclables[nm];
    const all = Object.keys(w.recyclables);
    // —— 抽奖动画：名字滚动 + 树加速旋转 + 闪光，1.6 秒后开奖 ——
    $("treeResult").innerHTML = "";
    treeMsg("✨ " + APPLE_ICON[k] + " " + APPLE_NAME[k] + " 正在许愿…");
    const stage = $("treeStage");
    if (stage) stage.classList.add("spinning");
    treeSpinUntil = Date.now() + 1500;
    const fl = $("treeFlash"); if (fl) { fl.classList.remove("on"); void fl.offsetWidth; fl.classList.add("on"); }
    const roll = $("treeRoll");
    clearInterval(treeRollTimer);
    treeRollTimer = setInterval(() => { if (roll) roll.textContent = "「" + all[Math.floor(Math.random() * all.length)] + "」"; }, 55);
    setTimeout(() => {
      clearInterval(treeRollTimer);
      if (stage) stage.classList.remove("spinning");
      const bag = getBag(); bag[nm] = (bag[nm] || 0) + 1; setBag(bag);
      if (roll) { roll.textContent = "🎉 「" + nm + "」"; setTimeout(() => { if (roll) roll.textContent = ""; }, 2400); }
      $("treeResult").innerHTML = '<div class="tr-card">' + (d.i ? '<img src="data/icons_items/' + encodeURIComponent(d.i) + '" alt="">' : '<span class="tr-ice">🎁</span>') +
        '<div><div class="tr-name" style="color:' + (Q_COL[q - 1] || "#e3b341") + '">' + esc(nm) + '</div><div class="tr-sub">' + Q_NAME[q - 1] + '品质 · ' + Number(d.price || 0).toLocaleString() + ' 铲铲币 → 已放进仓库</div></div></div>';
      treeMsg(APPLE_ICON[k] + " 消耗 1 个" + APPLE_NAME[k] + "，许愿成功！");
      renderTree();
      sayLine("🎄 许愿成功！平安果里蹦出了「" + nm + "」！");
    }, 1600);
  }
  function mergeApple(from, to) {
    const a = getApples();
    if (!mergeApples(a, from, to)) { treeMsg("需要 3 个" + APPLE_NAME[from] + " 才能合成"); return; }
    setApples(a);
    treeMsg("合成成功：" + APPLE_ICON[to] + " " + APPLE_NAME[to] + " +1");
    renderTree();
  }
  function dig(kind) {
    if (digging) return;
    const w = wdata();
    if (!w) { $("tvDigMsg").textContent = "资料库加载中，稍等一秒…"; loadWorld(() => { fillMaps(); }); return; }
    if (kind === "gang") { playGroup = "四队"; markTabs(); fillMaps(); }
    const nm = $("tvMap").value || (mapsOfGroup(playGroup)[0] || "");
    const md = (w.mapsDetail || {})[nm];
    if (!md) { $("tvDigMsg").textContent = "先选一张地图～"; return; }
    const subs = md.subs || [];
    const sub = subs[Math.max(0, Math.min(subs.length - 1, +($("tvDiff").value || 0)))] || {};
    const lvl = Math.max(1, parseInt(sub.lvl || "1", 10) || 1);
    const group = md.group || playGroup;
    const pvp = group === "四队", climb = group === "爬山";
    digging = true;
    const msg = $("tvDigMsg");
    msg.textContent = (climb ? "🧗 攀登 " : pvp ? "⚔ 进入 " : "⛏ 进入 ") + nm + (sub.grade ? "（难度 " + sub.grade + "）" : "") + "…";
    setTimeout(() => {
      let okRate = 0.86 - (lvl - 1) * 0.09;
      if (pvp) okRate = 0.55 - (lvl - 1) * 0.05;
      if (climb) okRate += 0.06;
      if (ownedInv("radio")) okRate += 0.05;
      if (ownedInv("umbrella2")) okRate += climb ? 0.12 : 0.04;
      okRate = Math.max(0.12, Math.min(0.95, okRate));
      const ok = Math.random() < okRate;
      digging = false;
      if (!ok) {
        if (ownedInv("needle")) {
          msg.innerHTML = "🩹 " + esc(nm) + " · 行动失败，但 <b>应急针</b> 救了你一命！（空手撤离）";
          sayLine("好险……还好带了应急针。下次小心点。");
          return;
        }
        const mon = pickMonsterFor(nm, w);
        const death = mon ? mon.death : "被怪物袭击";
        msg.innerHTML = "💀 " + esc(nm) + " · 行动失败 —— 「" + esc(death) + "」";
        if (mon) sayLine((mon.n ? "是「" + mon.n + "」……" : "") + (mon.intro || "") + " 下次我们绕开它。");
        else sayLine("（" + roleName(roleId) + "叹了口气）这次没能撤出来……下次小心点。");
        return;
      }
      let cnt = 1 + (lvl >= 3 ? 1 : 0) + (pvp ? 1 : 0) + (ownedInv("bag") ? 1 : 0);
      const loot = pickLoot(nm, Math.min(4, cnt), w);
      const bag = getBag();
      let total = 0;
      loot.forEach((n) => { bag[n] = (bag[n] || 0) + 1; total += w.recyclables[n].price || 0; });
      setBag(bag);
      const names = loot.map((n) => "「" + n + "」").join("");
      let appleNote = "";
      const appleChance = 0.28 + Math.min(0.25, lvl * 0.03) + (pvp ? 0.06 : 0);
      if (Math.random() < appleChance) { addApple("n", 1); appleNote = " 🍎 还捡到一个普通平安果（去 🎄 许愿）！"; }
      msg.innerHTML = "✅ " + esc(nm) + " 撤离成功！带回 " + names + "（约 " + total.toLocaleString() + " 铲铲币）→ 已放进仓库" + appleNote;
      if (loot.length) {
        const d = w.recyclables[loot[0]];
        const ex = (d.maps || []).length === 1 ? "，还是「" + d.maps[0] + "」专属的" : "";
        sayLine(pickOne([
          "这次的战利品有「" + loot[0] + "」，值 " + Number(d.price || 0).toLocaleString() + " 铲铲币" + ex + "！",
          d.intro ? ("「" + loot[0] + "」——" + d.intro) : "",
          "顺利撤回！仓库里又多了 " + loot.length + " 件宝贝～",
        ].filter(Boolean)));
      }
    }, 500 + Math.random() * 400);
  }
  function sellBag(nm, cnt) {
    const w = wdata(), bag = getBag();
    if (!bag[nm] || bag[nm] <= 0) return false;
    const d = (w && w.recyclables[nm]) || {};
    const p = (d.price || 0) * (cnt || 1);
    bag[nm] = Math.max(0, bag[nm] - (cnt || 1));
    if (!bag[nm]) delete bag[nm];
    setBag(bag); setCoins(getCoins() + p);
    renderBag();
    return true;
  }
  function sellBagAll() {
    const w = wdata(), bag = getBag();
    let total = 0, n = 0;
    for (const k in bag) { const d = (w && w.recyclables[k]) || {}; total += (d.price || 0) * bag[k]; n += bag[k]; }
    if (!n) return;
    setBag({}); setCoins(getCoins() + total);
    renderBag();
    sayLine("都处理掉啦～钱已经到你账上了。");
  }
  function giftBag(nm) {
    const w = wdata(), bag = getBag();
    if (!bag[nm] || bag[nm] <= 0) return;
    const d = (w && w.recyclables[nm]) || {};
    const add = Math.max(2, Math.round((d.price || 0) / 200));
    bag[nm]--; if (!bag[nm]) delete bag[nm];
    setBag(bag); addAff(add);
    sayLine("哇……「" + nm + "」！真的送给我吗？我会好好收着的～");
    renderBag();
  }
  function renderBag() {
    const w = wdata(), bag = getBag();
    const names = Object.keys(bag).filter((k) => bag[k] > 0);
    let total = 0;
    names.forEach((n) => { const d = (w && w.recyclables[n]) || {}; total += (d.price || 0) * bag[n]; });
    const sum = $("tvBagSum");
    if (sum) sum.textContent = names.length ? ("共 " + names.reduce((a, n) => a + bag[n], 0) + " 件 · 估值 " + total.toLocaleString() + " 铲铲币") : "仓库空空的，去摸摸金吧～";
    const el = $("tvBagList"); if (!el) return;
    el.innerHTML = names.length ? names.map((n) => {
      const d = (w && w.recyclables[n]) || {};
      const q = d.q || 1;
      const col = q >= 4 ? "#f85149" : q === 3 ? "#e3b341" : q === 2 ? "#bc8cff" : "#8b949e";
      const qn = q >= 4 ? "红" : q === 3 ? "金" : q === 2 ? "紫" : "白";
      return '<div class="bag-row">' + (d.i ? '<img class="bag-ico" loading="lazy" src="data/icons_items/' + encodeURIComponent(d.i) + '" alt="">' : '<span class="bag-ico">🎁</span>') +
        '<div class="bag-mid"><b style="color:' + col + '">' + esc(n) + '</b><small>' + qn + '品质 · ' + Number(d.price || 0).toLocaleString() + ' 铲铲币 × ' + bag[n] + '</small></div>' +
        '<div class="bag-btns"><button type="button" data-bsell="' + esc(n) + '" style="background:#238636">卖</button><button type="button" data-bgift="' + esc(n) + '" style="background:#9e6a03">送</button></div></div>';
    }).join("") : '<div style="color:#8b949e;padding:8px">仓库空空的，去摸摸金吧～</div>';
    el.querySelectorAll("button[data-bsell]").forEach((b) => { b.onclick = () => sellBag(b.getAttribute("data-bsell"), 1); });
    el.querySelectorAll("button[data-bgift]").forEach((b) => { b.onclick = () => giftBag(b.getAttribute("data-bgift")); });
  }
  // ---- 衣柜：头套 / 头 / 衣服 / 背包 / 挂饰 / 手持道具（真实衣柜数据 + 铲铲币购买） ----
  const WARD_CATS = [
    { k: "h4", t: 4, n: "头套", p: 800 },
    { k: "h3", t: 3, n: "头", p: 600 },
    { k: "s7", t: 7, n: "衣服", p: 1200 },
    { k: "b5", t: 5, n: "背包", p: 1000 },
    { k: "p12", t: 12, n: "挂饰", p: 600 },
    { k: "item", t: -1, n: "手持", p: 1500 },
  ];
  let wardCat = "h4";
  const getOwned = () => { try { return JSON.parse(ls.get("czr_tv_wowned", "{}")) || {}; } catch (e) { return {}; } };
  const setOwned = (o) => ls.set("czr_tv_wowned", JSON.stringify(o));
  const getOutfits = () => { try { return JSON.parse(ls.get("czr_tv_outfit", "{}")) || {}; } catch (e) { return {}; } };
  const setOutfits = (o) => ls.set("czr_tv_outfit", JSON.stringify(o));
  function baseIdsOf(rid) { const R = (window.WARDROBE || {}).roles || {}; if (rid === "oc") { const b = String(ocCfg().base || "1"); return (R[b] && R[b][1]) || []; } return (R[rid] && R[rid][1]) || []; }
  function baseCloth(rid, t) { const C = (window.WARDROBE || {}).clothes || {}; const ids = baseIdsOf(rid); for (let i = 0; i < ids.length; i++) { const c = C[ids[i]]; if (c && c[0] === t && c[2]) return ids[i]; } return 0; }
  function wardClothes(t) {
    const C = (window.WARDROBE || {}).clothes || {}; const out = [];
    for (const id in C) { const c = C[id]; if (c && c[0] === t && c[2] && c[1]) out.push({ id: id, name: c[1] }); }
    return out;
  }
  function wardProps() {
    const I = (window.WARDROBE || {}).items || {}; const out = [];
    for (const id in I) { const it = I[id]; if (it && it[1]) out.push({ id: id, name: it[0] }); }
    return out;
  }
  function wearIds(rid) {
    const C = (window.WARDROBE || {}).clothes || {};
    const o = getOutfits()[rid] || {};
    // 合并规则见 tavern-dress.ts：collectWearIds(搭配, 原皮三件套, 是否存在校验)
    return collectWearIds(o, { h2: baseCloth(rid, 2), h3: baseCloth(rid, 3), s7: baseCloth(rid, 7) }, (id) => !!(C[id] && C[id][2]));
  }
  function codexWearUrl() {
    const rid = roleId; const o = getOutfits()[rid] || {};
    const modelRid = rid === "oc" ? String(ocCfg().base || "1") : rid;
    return buildDressUrl({ modelRole: modelRid, wear: wearIds(rid), item: o.item }); // URL 组装见 tavern-dress.ts
  }
  function codexEmbedUrl() {
    const rid = roleId; const o = getOutfits()[rid] || {};
    const modelRid = rid === "oc" ? String(ocCfg().base || "1") : rid;
    return buildDressUrl({ modelRole: modelRid, wear: wearIds(rid), item: o.item, embed: true });
  }
  function refreshScene() {
    const f = $("tvScene"); if (!f) return;
    const u = codexEmbedUrl();
    if (f.getAttribute("src") !== u) { f.classList.remove("ready"); f.setAttribute("src", u); }
  }
  try { $("tvScene").addEventListener("load", () => $("tvScene").classList.add("ready")); } catch (e) {}
  setTimeout(() => { try { $("tvScene").classList.add("ready"); } catch (e) {} }, 2500);
  function renderWardTabs() {
    const el = $("tvWardTabs"); if (!el) return;
    el.innerHTML = WARD_CATS.map((c) => '<button type="button" data-wc="' + c.k + '"' + (c.k === wardCat ? ' class="on"' : '') + '>' + c.n + '</button>').join("");
    el.querySelectorAll("button").forEach((b) => { b.onclick = () => { wardCat = b.getAttribute("data-wc"); renderWard(); }; });
  }
  function renderWard() {
    const R = (window.WARDROBE || {}).roles || {};
    $("tvWardRole").textContent = roleId === "oc" ? ((ocCfg().name || "OC") + " · 素体 " + (((R[String(ocCfg().base || "1")] || ["?"])[0]))) : ((R[roleId] && R[roleId][0]) || ("角色" + roleId));
    renderWardTabs();
    const cat = WARD_CATS.filter((c) => c.k === wardCat)[0] || WARD_CATS[0];
    const outfits = getOutfits(); const o = outfits[roleId] || {};
    const owned = getOwned();
    const baseSet = {};
    baseIdsOf(roleId).forEach((i) => { baseSet[String(i)] = 1; });
    const eq = o[cat.k] != null ? String(o[cat.k]) : "";
    const list = cat.k === "item" ? wardProps() : wardClothes(cat.t);
    const rank = (x) => (eq === String(x.id) ? 0 : (owned[x.id] || baseSet[String(x.id)]) ? 1 : 2);
    list.sort((a, b) => rank(a) - rank(b));
    const eqHit = eq ? list.filter((x) => String(x.id) === eq)[0] : null;
    const cur = eq ? ((eqHit && eqHit.name) || "已穿戴") : "原皮/默认";
    const tip = $("tvWardTip");
    if (tip) tip.textContent = cat.n + "：" + cur + " · 每项 " + cat.p + " 铲铲币";
    const el = $("tvWardList");
    el.innerHTML = list.length ? list.map((x) => {
      const isOwned = !!owned[x.id] || !!baseSet[String(x.id)];
      const isEq = eq === String(x.id);
      const btn = isEq
        ? '<button type="button" data-wuneq="1" style="background:#30363d">脱下</button>'
        : isOwned
          ? '<button type="button" data-weq="' + esc(x.id) + '" style="background:#238636">穿上</button>'
          : '<button type="button" data-wbuy="' + esc(x.id) + '" style="background:#9e6a03">买 ' + cat.p + '</button>';
      const tag = isEq ? "已穿" : isOwned ? (baseSet[String(x.id)] ? "原皮" : "已拥有") : "";
      return '<div class="bag-row"><div class="bag-mid"><b>' + esc(x.name) + '</b><small>' + (tag ? tag + " · " : "") + cat.n + ' · ' + cat.p + ' 铲铲币</small></div><div class="bag-btns">' + btn + '</div></div>';
    }).join("") : '<div style="color:#8b949e;padding:8px">这一栏暂时没有可配置的部件</div>';
    el.querySelectorAll("button[data-weq]").forEach((b) => { b.onclick = () => wardEquip(cat.k, b.getAttribute("data-weq")); });
    el.querySelectorAll("button[data-wbuy]").forEach((b) => { b.onclick = () => wardBuy(cat, b.getAttribute("data-wbuy")); });
    el.querySelectorAll("button[data-wuneq]").forEach((b) => { b.onclick = () => wardUnequip(cat.k); });
  }
  function wardEquip(catk, id) {
    const o = getOutfits(); const cur = o[roleId] || {};
    cur[catk] = String(id);
    o[roleId] = cur; setOutfits(o);
    renderWard(); previewRefresh();
  }
  function wardUnequip(catk) {
    const o = getOutfits(); const cur = o[roleId] || {};
    delete cur[catk];
    o[roleId] = cur; setOutfits(o);
    renderWard(); previewRefresh();
  }
  function wardBuy(cat, id) {
    if (getCoins() < cat.p) { setState("🪙 不够啦，去摸金赚铲铲币～"); return; }
    setCoins(getCoins() - cat.p);
    const ow = getOwned(); ow[id] = 1; setOwned(ow);
    setState("已购买并穿上 ✓");
    wardEquip(cat.k, id);
  }
  function previewRefresh() {
    const m = $("tvModal");
    if (m && !m.hidden) $("tvFrame").src = codexWearUrl();
    refreshScene();
  }
  function openWard() { renderWard(); $("tvWardrobeModal").hidden = false; }
  function renderShop() {
    const inv = getInv(), coins = getCoins();
    const types = ["全部"];
    SHOP.forEach((it) => { if (it.type && types.indexOf(it.type) < 0) types.push(it.type); });
    if (types.indexOf(shopTab) < 0) shopTab = "全部";
    const tabs = '<div class="tv-tabs" style="padding:2px 0 6px">' + types.map((ty) => '<button type="button" data-stab="' + esc(ty) + '"' + (ty === shopTab ? ' class="on"' : '') + '>' + esc(ty) + '</button>').join("") + '</div>';
    const list = SHOP.filter((it) => shopTab === "全部" || it.type === shopTab);
    $("tvShopList").innerHTML = tabs + (list.length ? list.map((it) => {
      const own = inv[it.id] || 0;
      const ic = it.icon
        ? '<img src="data/icons_items/' + encodeURIComponent(it.icon) + '" alt="" style="width:36px;height:36px;object-fit:contain;flex:none;border-radius:8px;background:rgba(240,246,252,.05)">'
        : '<span style="font-size:24px;flex:none">🎁</span>';
      return '<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid rgba(240,246,252,.1);border-radius:10px;background:rgba(22,27,34,.6)">' + ic +
        '<div style="flex:1;min-width:0"><b style="font-size:13px">' + esc(it.name) + '</b>' +
        (it.type ? ' <span style="font-size:10px;color:#8b949e;border:1px solid rgba(240,246,252,.16);border-radius:6px;padding:0 4px">' + esc(it.type) + '</span>' : '') +
        '<div style="font-size:11px;color:#8b949e">🪙 ' + it.price.toLocaleString() + ' · 回收 ' + it.sell.toLocaleString() + ' · 已拥有 ' + own + '</div>' +
        (it.desc ? '<div style="font-size:10.5px;color:#6e7681;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(it.desc) + '</div>' : '') + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:4px">' +
        '<button type="button" data-buy="' + esc(it.id) + '" style="background:#238636;border:1px solid rgba(240,246,252,.14);color:#fff;border-radius:8px;padding:5px 10px;font:inherit;font-size:12px"' + (coins < it.price ? " disabled" : "") + '>买</button>' +
        (own > 0 ? '<button type="button" data-sell="' + esc(it.id) + '" style="background:#30363d;border:1px solid rgba(240,246,252,.14);color:#c9d1d9;border-radius:8px;padding:4px 10px;font:inherit;font-size:11px">卖 ' + it.sell.toLocaleString() + '</button>' +
        '<button type="button" data-gift="' + esc(it.id) + '" style="background:#9e6a03;border:1px solid rgba(240,246,252,.14);color:#fff;border-radius:8px;padding:4px 10px;font:inherit;font-size:11px">赠送</button>' : '') +
        '</div></div>';
    }).join("") : '<div style="color:#8b949e;padding:8px">商城加载中…</div>');
    $("tvShopList").querySelectorAll("button[data-stab]").forEach((b) => { b.onclick = () => { shopTab = b.getAttribute("data-stab"); renderShop(); }; });
    $("tvShopList").querySelectorAll("button[data-buy]").forEach((b) => { b.onclick = () => buyItem(b.getAttribute("data-buy")); });
    $("tvShopList").querySelectorAll("button[data-sell]").forEach((b) => { b.onclick = () => sellItem(b.getAttribute("data-sell")); });
    $("tvShopList").querySelectorAll("button[data-gift]").forEach((b) => { b.onclick = () => giftItem(b.getAttribute("data-gift")); });
  }
  function buyItem(id) {
    const it = SHOP.find((x) => x.id === id);
    if (!it) return false;
    const coins = getCoins();
    if (coins < it.price) { setState("🪙 不够啦，多聊几句赚酒馆币"); return false; }
    setCoins(coins - it.price);
    const inv = getInv(); inv[id] = (inv[id] || 0) + 1; setInv(inv);
    // 角色收到道具 → 说一句话（气泡）
    const react = it.react;
    msgs.push({ who: "her", text: react });
    ls.set(chatKey(roleId), serializeChat(msgs));
    pushBubble("her", react);
    renderShop();
    return true;
  }

  const roleName = (id) => id === "oc" ? (ocCfg().name || "OC") : ((roles[id] && roles[id][0]) || ("角色" + id));
  const skinsOf = (id) => (roles[id] && roles[id][1]) || [];

  // 默认人设
  function defaultPersona(id) {
    if (id === "oc") {
      const c = ocCfg();
      if (c.persona) return c.persona;
      return "你是" + (c.name || "OC") + "（用户自创角色）。说话自然、有性格、简短（1~2 句），会关心对话者。";
    }
    const n = roleName(id);
    return "你是" + n + "，来自《超自然行动组》的角色。说话自然、有性格、简短（1~2 句），会关心对话者，知道自己的角色设定。";
  }
  const personaOf = (id) => id === "oc" ? defaultPersona("oc") : ls.get("czr_tv_persona_" + id, defaultPersona(id));
  const apiCfg = () => normApiCfg(readJSON("czr_tv_api", {})); // 规范化见 tavern-api.ts
  const chatKey = (id) => "czr_tv_chat_" + id;
  // 存取/裁剪规则见 tavern-chat.ts
  const loadChat = (id) => parseChat(ls.get(chatKey(id), "[]"));

  function renderRoles() {
    $("tvRole").innerHTML = roleIds.map((id) => '<option value="' + esc(id) + '"' + (id === roleId ? " selected" : "") + ">" + esc(roleName(id)) + "</option>").join("") + '<option value="oc"' + (roleId === "oc" ? " selected" : "") + '>✨ OC · 自创角色</option>';
    renderSkins();
  }
  function renderSkins() {
    if (roleId === "oc") { $("tvSkin").innerHTML = '<option value="0">OC · 衣柜换装</option>'; return; }
    const ids = skinsOf(roleId);
    const cur = ls.get("czr_tv_skin_" + roleId, "0");
    $("tvSkin").innerHTML = '<option value="0">默认皮肤</option>' + ids.map((sid, i) => '<option value="' + (i + 1) + '"' + (String(i + 1) === String(cur) ? " selected" : "") + ">皮肤 " + (i + 1) + "（" + esc(sid) + "）</option>").join("");
  }
  function fmtClock(t) { const d = new Date(Number(t) || Date.now()); const p = (n) => (n < 10 ? "0" : "") + n; return p(d.getHours()) + ":" + p(d.getMinutes()); }
  function pushBubble(who, text, m) {
    const isMe = who === "me";
    const me = wxMeCfg();
    const av = isMe ? wxMeAvatarHtml(me) : avatarOf(roleId);
    const nm = isMe ? (me.name || "我") : roleName(roleId);
    const tm = m && m.t ? fmtClock(m.t) : "";
    const d = document.createElement("div");
    d.className = "tv-msg has-av " + (isMe ? "me" : "her");
    let body;
    if (m && m.kind === "redpacket") {
      body = '<div class="rp' + (m.opened ? " opened" : "") + '"><div class="rp-ico">🧧</div><div class="rp-tx"><b>' + esc(m.note || "恭喜发财，大吉大利") + '</b><span>' + (m.opened ? "已领取" : "点击领取 · " + Number(m.amount || 0).toLocaleString() + " 铲铲币") + "</span></div></div>";
    } else {
      body = '<div class="tv-tx">' + esc(text) + "</div>";
    }
    d.innerHTML = '<div class="tv-av">' + av + '</div><div class="tv-col"><div class="tv-meta"><span class="tv-nm">' + esc(nm) + '</span><span class="tv-tm">' + esc(tm) + '</span></div>' + body + "</div>";
    if (m && m.kind === "redpacket") {
      const el = d.querySelector(".rp");
      if (el) el.onclick = () => openRedPacket(m);
    }
    $("tvChat").appendChild(d);
    $("tvChat").scrollTop = $("tvChat").scrollHeight;
  }
  // ---- 红包 ----
  function openRedPacket(m) {
    if (!m || m.opened) return;
    m.opened = true;
    m.text = m.text || "[红包] " + (m.note || "");
    try { addAff(1); } catch (e) {}
    try { setCoins(getCoins() + Math.max(0, Math.round(Number(m.amount || 0) / 10))); } catch (e) {}
    msgs = msgs.map((x) => (x === m || (x && x.id && x.id === m.id) ? m : x));
    ls.set(chatKey(roleId), serializeChat(msgs));
    renderChat();
    sayLine(pickOne(["哇！老板大气！🧧 红包我收下啦～", "谢谢你的红包！祝你摸金把把出红！", "红包收到～今天也有被宠到～"]) || "谢谢红包！");
  }
  function sendRedPacket(amt, note) {
    const amount = Math.max(1, Math.round(Number(amt) || 0));
    if (!amount) return false;
    const n = String(note || "").trim() || "恭喜发财，大吉大利";
    const m = { who: "me", kind: "redpacket", amount: amount, note: n, text: "[红包] " + n, t: Date.now(), id: "rp" + Date.now(), opened: false };
    msgs.push(m);
    ls.set(chatKey(roleId), serializeChat(msgs));
    renderChat();
    lastAct = Date.now();
    return true;
  }
  function renderChat() {
    $("tvChat").innerHTML = "";
    msgs.forEach((m) => pushBubble(m.who, m.text, m));
  }

  // ---- 无 API 的预设对话（角色会“懂”关键词 + 人设） ----
  function cannedReply(text) {
    const n = roleName(roleId);
    const per = personaOf(roleId);
    const t = String(text || "").trim();
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
    // ---- 资料库联动：角色真正「懂」怪物 / 回收物 / 地图 ----
    if (WORLD) {
      const W2 = WORLD;
      for (const k in (W2.monstersDetail || {})) { if (t.indexOf(k) >= 0) { const d = W2.monstersDetail[k]; return k + "呀……" + (d.intro || "") + (d.death ? " 遇上它可就「" + d.death + "」了。" : ""); } }
      for (const k in (W2.recyclables || {})) { if (t.indexOf(k) >= 0) { const d = W2.recyclables[k]; return "「" + k + "」：" + (d.q >= 4 ? "红色" : d.q === 3 ? "金色" : d.q === 2 ? "紫色" : "白色") + "品质，值 " + Number(d.price || 0).toLocaleString() + " 铲铲币" + (d.maps && d.maps.length ? "，出自 " + d.maps.slice(0, 3).join("、") : "") + "。" + (d.intro || ""); } }
      for (const k in (W2.mapsDetail || {})) { const kk = String(k).replace("(多队)", ""); if (kk.length >= 2 && t.indexOf(kk) >= 0) { const d = W2.mapsDetail[k]; return k + "：" + (d.desc || "") + ((d.exclusive || []).length ? " 专属回收物有「" + d.exclusive.slice(0, 4).join("」「") + "」等。" : ""); } }
    }
    if (/你好|嗨|hi|hello|在吗|在么/i.test(t)) return pick(["你好呀，我是" + n + "，今天想聊点什么？", "嗨～" + n + "在这儿呢，怎么啦？", "在的在的，找" + n + "有事吗？"]);
    if (/名字|你是谁|叫什么/.test(t)) return "我是" + n + "呀，来自《超自然行动组》～";
    if (/喜欢|爱|想我/.test(t)) return pick(["唔…被你这么说，脸上有点热呢。", "喜欢呀，不过要看你表现咯～", "你猜？"]);
    if (/技能|厉害|能力/.test(t)) return n + "当然有拿手本事啦，要不要去「资料库」看看我的 3D 模型和技能？";
    if (/生气|讨厌|滚/.test(t)) return "…哼，不理你了三秒钟。";
    if (/吃|饭|饿/.test(t)) return pick(["要一起吃点东西吗？", "我请你吃好吃的！"]);
    if (/谢谢|感谢/.test(t)) return "不客气～随时来找我聊天。";
    if (/晚安|睡/.test(t)) return "晚安，做个好梦。";
    if (/3d|模型|看看你/.test(t)) return "点右上角「3D」就能看到我的模型啦！";
    if (/好感|亲密度|关系/.test(t)) return "唔…现在是 Lv" + affLv(getAff(roleId)) + " 哦（♥ " + getAff(roleId) + "），多陪我聊聊会涨的～";
    if (/铲铲币|多少钱|钱/.test(t)) return "你现在有 " + getCoins().toLocaleString() + " 铲铲币呀，去摸金或者四队赚一点嘛。";
    if (/怪物|鬼新娘|大熊|兵俑/.test(t)) return pick(["鬼新娘会锁定落单的人…千万别一个人走。", "兵俑在噩梦难度特别凶，听到脚步就要跑！", "土拨鼠其实挺可爱的，只要它不咬人。"]);
    // 人设关键词感知
    if (/护士|医生|医院/.test(per)) return pick(["身体不舒服的话要记得休息哦。", "让我看看你的状态…还好吗？"]);
    if (/剑|武侠|江湖/.test(per)) return pick(["江湖路远，有事尽管说。", "喝杯茶再走？"]);
    if (/猫|狐|妖/.test(per)) return pick(["嘻，被你看穿啦？", "本小姐可不是普通人哦～"]);
    return pick(["嗯嗯，我在听，然后呢？", "听起来挺有意思的，说下去嘛。", "唔…让我想想。（歪头）", "哈哈，你真会说话。"]);
  }

  // ---- 互动系统（快捷动作 / 考考我 / 主动搭话，联动世界资料库） ----
  const TVL = window.TV_LINES || {};
  const pickOne = (a) => (a && a.length ? a[Math.floor(Math.random() * a.length)] : "");
  const fmtPrice = (p) => Number(p || 0).toLocaleString();
  function roleLine() {
    if (roleId === "oc") {
      const c = ocCfg();
      const arr = String(c.lines || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
      if (arr.length) return pickOne(arr);
      if (c.greet) return c.greet;
      return "";
    }
    return pickOne((TVL.role || {})[roleName(roleId)] || []);
  }
  let bubbleTimer = 0;
  function figureSay(text) {
    const b = $("tvBubble"); if (!b || !tv3dOn()) return;
    b.textContent = String(text || "").slice(0, 60);
    b.classList.add("on");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => { try { b.classList.remove("on"); } catch (e) {} }, 6000);
  }
  function sayLine(text) {
    if (!text) return;
    msgs.push({ who: "her", text: text, t: Date.now() });
    ls.set(chatKey(roleId), serializeChat(msgs));
    pushBubble("her", text);
    figureSay(text);
  }
  function gameTopic() {
    const w = WORLD;
    const gen = pickOne(TVL.topic || []) || "今天想去哪张图摸金？";
    if (!w || !w.recyclables) return gen;
    const kinds = [];
    if (Object.keys(w.recyclables).length) kinds.push("rec");
    if (Object.keys(w.monstersDetail || {}).length) kinds.push("mon");
    if (Object.keys(w.mapsDetail || {}).length) kinds.push("map");
    if ((w.plays || []).length) kinds.push("play");
    const t = pickOne(kinds);
    if (t === "rec") {
      const rn = pickOne(Object.keys(w.recyclables)); const d = w.recyclables[rn];
      const ex = (d.maps || []).length === 1 ? "，还是「" + d.maps[0] + "」专属的" : "";
      return "听说「" + rn + "」值 " + fmtPrice(d.price) + " 铲铲币" + ex + "！你摸到过吗？";
    }
    if (t === "mon") {
      const mn = pickOne(Object.keys(w.monstersDetail)); const d = w.monstersDetail[mn];
      return d.death ? ("「" + d.death + "」——这是「" + mn + "」干的好事，遇上它可得小心。") : (mn + "：" + (d.intro || "图鉴里有它。"));
    }
    if (t === "map") {
      const mp = pickOne(Object.keys(w.mapsDetail)); const d = w.mapsDetail[mp] || {};
      const ex = d.exclusive || [];
      return "「" + mp + "」" + (ex.length ? "的专属回收物有 " + ex.length + " 件，最贵的是「" + ex[0] + "」" : "有 " + ((d.subs || []).length) + " 个难度") + "，今天去那儿摸金吗？";
    }
    const p = pickOne(w.plays || []);
    const pn = typeof p === "string" ? p : p.n, pd = typeof p === "string" ? "" : (p.d || "");
    return "「" + pn + "」玩过没？" + pd;
  }
  function makeQuiz() {
    const w = WORLD;
    if (!w || !w.recyclables) return null;
    const R = w.recyclables, M = w.monstersDetail || {};
    const cands = [];
    if (Object.keys(R).length) cands.push("price");
    const dMon = Object.keys(M).filter((k) => (M[k].death || "").length > 1);
    if (dMon.length) cands.push("death");
    const exc = Object.keys(R).filter((k) => (R[k].maps || []).length === 1);
    if (exc.length) cands.push("excl");
    if (!cands.length) return null;
    const kind = pickOne(cands);
    if (kind === "price") {
      const names = Object.keys(R).filter((n) => (R[n].price || 0) >= 3000);
      const nm = pickOne(names.length ? names : Object.keys(R));
      const d = R[nm];
      return { q: "考考你～「" + nm + "」能卖多少铲铲币？回个数字就行。", ans: [String(d.price)], hint: "提示：是 " + fmtPrice(d.price) + " 哦～" };
    }
    if (kind === "death") {
      const mn = pickOne(dMon), m = M[mn];
      return { q: "「" + m.death + "」——这是被哪只怪物干的？", ans: [mn], hint: "提示：它是" + (m.type || "怪物") + "。" };
    }
    const nm = pickOne(exc), mp = R[nm].maps[0];
    return { q: "「" + nm + "」是哪张地图的专属回收物？", ans: [mp, mp.replace("(多队)", ""), mp.replace("(多队)", "多队")], hint: "提示：" + (mp.indexOf("多队") >= 0 ? "是多队对抗地图" : "是张地图") + "哦。" };
  }
  function checkQuiz(text) {
    if (!quiz) return null;
    const t = String(text || "").trim(), tl = t.replace(/[,，\s]/g, "").toLowerCase();
    if (/不知道|跳过|不猜|不会|算了|换一题/.test(t)) { quiz = null; return (pickOne((TVL.quiz || {}).skip) || "没关系，下一题一定行！"); }
    if (quiz.ans.some((a) => a && tl.indexOf(String(a).replace(/[,，\s]/g, "").toLowerCase()) >= 0)) {
      const ans = quiz.ans[0]; quiz = null;
      if (canReward("quiz")) { addAff(2); setCoins(getCoins() + 50); }
      return (pickOne((TVL.quiz || {}).right) || "答对啦！") + "（答案：" + ans + "）";
    }
    quiz.tries = (quiz.tries || 0) + 1;
    if (quiz.tries >= 2) { const ans = quiz.ans[0]; quiz = null; return (pickOne((TVL.quiz || {}).wrong) || "不对哦～") + "（答案是：" + ans + "）"; }
    return (pickOne((TVL.quiz || {}).wrong) || "不对哦～") + " " + (quiz.hint || "");
  }
  // ---- 互动冷却：狂点不再库库升级（聊天/互动/猜题各自的奖励冷却） ----
  function canReward(key) {
    const ms = cooldownFor(key); // 冷却表见 tavern-cooldown.ts
    const now = Date.now();
    let prev = 0;
    try { prev = Number(ls.get("czr_tv_rw_" + key, "0")) || 0; } catch (e) { prev = 0; }
    if (!isReady(now, prev, ms)) return false;
    ls.set("czr_tv_rw_" + key, now);
    return true;
  }
  function interact(kind) {
    lastAct = Date.now();
    if (kind === "quiz") {
      if (!WORLD || !WORLD.recyclables) { loadWorld(() => {}); sayLine(roleLine() || "等我一下，资料库还在加载～"); return; }
      quiz = makeQuiz();
      sayLine(quiz ? quiz.q : "题库还没准备好，先去世界资料库逛逛吧～");
      return;
    }
    if (kind === "game") { if (canReward("game")) { addAff(1); setCoins(getCoins() + 6); } sayLine(gameTopic()); return; }
    const line = pickOne((TVL.act || {})[kind] || []);
    if (!line) return;
    if (canReward("act_" + kind)) {
      if (kind === "praise" || kind === "feed") { addAff(2); setCoins(getCoins() + 5); }
      else { addAff(1); setCoins(getCoins() + 3); }
    }
    sayLine(line);
  }
  // 高活跃度：一段时间没互动，角色会主动搭话（内容会结合资料库）
  function idleTick() {
    try {
      if (document.hidden || busy || quiz) return;
      for (const id of ["tvWorldModal", "tvShopModal"]) { const m = $(id); if (m && !m.hidden) return; }
      if (Date.now() - lastAct < 16000) return;
      const inp = $("tvText"); if (document.activeElement === inp && inp.value.trim()) return;
      lastAct = Date.now();
      const r = Math.random();
      let text;
      if (r < 0.30) text = gameTopic();
      else if (r < 0.55) text = roleLine() || pickOne(TVL.idle);
      else text = pickOne(TVL.idle) || gameTopic();
      if (text) { addAff(1); sayLine(text); }
    } catch (e) {}
  }
  setInterval(idleTick, 5000);

  // ---- OC 自创角色 ----
  const OC_REFS = [
    "你好呀，我是{n}，以后请多关照～",
    "来啦～今天想聊什么？",
    "嘿嘿，被你夸得都不好意思了～",
    "你今天看起来有点累，要不要休息一下？",
    "听说「鬼新娘」会锁定落单的人，我们一起走别分开。",
    "要不要一起去摸金？我罩你！",
    "唔…又失败了，下次一定行！",
    "别、别突然这样说啦…",
    "和你聊天真开心，下次还来找我哦。",
    "晚安，做个好梦～",
    "（歪头）我有点没听懂，你再说一遍嘛。",
    "不管去哪，带上我就对了！"
  ];
  function openOc() {
    const c = ocCfg();
    $("tvOcName").value = c.name || "";
    $("tvOcGreet").value = c.greet || "";
    $("tvOcPersona").value = c.persona || "";
    $("tvOcLines").value = c.lines || "";
    const R = (window.WARDROBE || {}).roles || {};
    $("tvOcBase").innerHTML = roleIds.map((id) => '<option value="' + esc(id) + '"' + (String(c.base || "1") === String(id) ? " selected" : "") + '>' + esc((R[id] && R[id][0]) || ("角色" + id)) + '</option>').join("");
    $("tvOcRef").innerHTML = OC_REFS.map((s, i) => '<button type="button" data-ref="' + i + '">＋ ' + esc(s.replace("{n}", $("tvOcName").value.trim() || "我")) + '</button>').join("");
    $("tvOcRef").querySelectorAll("button").forEach((b) => { b.onclick = () => {
      const s = OC_REFS[+b.getAttribute("data-ref")].replace(/\{n\}/g, $("tvOcName").value.trim() || "我");
      const ta = $("tvOcLines");
      ta.value = (ta.value ? ta.value.replace(/\n+$/, "") + "\n" : "") + s;
    }; });
    $("tvOcModal").hidden = false;
  }
  function saveOc() {
    const name = $("tvOcName").value.trim() || "OC";
    const c = { name: name, base: $("tvOcBase").value || "1", persona: $("tvOcPersona").value.trim(), greet: $("tvOcGreet").value.trim(), lines: $("tvOcLines").value };
    setOcCfg(c);
    $("tvOcModal").hidden = true;
    if (roleId === "oc") { renderRoles(); $("tvPersona").value = personaOf("oc"); }
    setState("OC 已保存：" + name);
    return c;
  }
  // ---- 免费 API 预设（OpenAI 兼容）----
  // 免费 API 预设表见 tavern-api.ts（API_PRESETS）
  function applyPreset(i) {
    const p = API_PRESETS[i]; if (!p) return;
    $("tvApiUrl").value = p.url; $("tvApiModel").value = p.model;
    $("tvPresetTip").innerHTML = esc(p.tip) + ' · <a href="' + esc(p.key) + '" target="_blank" style="color:#58a6ff">去领 Key ↗</a>（粘到上面的 API Key 框，点保存）';
    const a = $("tvPresetTip").querySelector("a");
    if (a) a.onclick = (e) => { e.preventDefault(); try { if (window.Android && Android.openExternal) Android.openExternal(p.key); else window.open(p.key, "_blank"); } catch (err) {} };
    setState("已填「" + p.n + "」，粘上 Key 点保存即可");
  }
  function renderPresets() {
    const el = $("tvPresets"); if (!el) return;
    el.innerHTML = API_PRESETS.map((p, i) => '<button type="button" data-ps="' + i + '" style="background:#161b22;border:1px solid rgba(240,246,252,.16);color:#c9d1d9;border-radius:999px;padding:4px 9px;font:inherit;font-size:11px">' + esc(p.n) + '</button>').join("");
    el.querySelectorAll("button").forEach((b) => { b.onclick = () => applyPreset(+b.getAttribute("data-ps")); });
  }
  // ---- API（OpenAI 兼容） ----
  async function apiReply(text) {
    const cfg = apiCfg();
    if (!cfg.key) return null;
    const base = String(cfg.url || "https://api.deepseek.com/v1").replace(/\/+$/, "");
    const sys = personaOf(roleId) + "（你正在和用户聊天，用中文短句回复。）";
    const history = msgs.slice(-16).map((m) => ({ role: m.who === "me" ? "user" : "assistant", content: m.text }));
    const res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
      body: JSON.stringify({ model: cfg.model || "deepseek-chat", messages: [{ role: "system", content: sys }].concat(history, [{ role: "user", content: text }]), temperature: 0.9 }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const j = await res.json();
    const c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!c) throw new Error("空回复");
    return String(c).trim();
  }

  function setState(t) { $("tvState").textContent = t || ""; }
  async function send() {
    if (busy) return;
    const inp = $("tvText");
    const text = inp.value.trim();
    if (!text) return;
    inp.value = "";
    busy = true;
    lastAct = Date.now();
    msgs.push({ who: "me", text: text, t: Date.now() });
    pushBubble("me", text, msgs[msgs.length - 1]);
    if (canReward("chat")) { setCoins(getCoins() + 20); addAff(1); } // 聊天奖励冷却 8s
    ls.set(chatKey(roleId), serializeChat(msgs));
    const qa = checkQuiz(text);
    if (qa) {
      msgs.push({ who: "her", text: qa, t: Date.now() });
      ls.set(chatKey(roleId), serializeChat(msgs));
      pushBubble("her", qa, msgs[msgs.length - 1]);
      busy = false;
      return;
    }
    const cfg = apiCfg();
    const n = roleName(roleId);
    const d = document.createElement("div");
    d.className = "tv-msg has-av her"; d.id = "tvTyping"; d.innerHTML = '<div class="tv-av">' + avatarOf(roleId) + '</div><div class="tv-col"><div class="tv-meta"><span class="tv-nm">' + esc(n) + '</span></div><div class="tv-tx">…</div></div>';
    $("tvChat").appendChild(d);
    $("tvChat").scrollTop = $("tvChat").scrollHeight;
    let reply = "";
    try {
      if (cfg.key) {
        setState("API 思考中…");
        reply = await apiReply(text);
      }
    } catch (e) {
      reply = "（API 请求失败：" + (e && e.message ? e.message : e) + "）先陪你聊聊：" + cannedReply(text);
    }
    if (!reply) reply = cannedReply(text);
    const ty = document.getElementById("tvTyping");
    if (ty) ty.remove();
    setState(cfg.key ? "API 已连接" : "本地小脑 AI");
    msgs.push({ who: "her", text: reply });
    ls.set(chatKey(roleId), serializeChat(msgs));
    pushBubble("her", reply);
    busy = false;
  }

  // ---- 事件 ----
  $("tvBack").onclick = () => { location.href = "list.html#home"; };
  // ---- 世界资料库 v2（读 czr_world.json；角色/怪物/地图/回收物/玩法/死亡文案 全可搜索） ----
  let WORLD = null;
  const QCOL = { "红": "#f85149", "金": "#e3b341", "紫": "#bc8cff", "白": "#8b949e" };
  const MTAG = { "怪物": "#58a6ff", "变种": "#d29922", "梦境": "#bc8cff" };
  function loadWorld(cb) {
    if (WORLD) return cb(WORLD);
    fetch("data/czr_world.json").then((r) => r.json()).then((j) => { WORLD = j; cb(j); }).catch(() => { WORLD = { monsters: [], roles: [], maps: {}, plays: [], deathTexts: [], recycle_tiers: {} }; cb(WORLD); });
  }
  function worldRows(w, q, cat) {
    const out = [];
    const lq = String(q || "").toLowerCase();
    const hit = (...ts) => !lq || ts.some((t) => String(t == null ? "" : t).toLowerCase().indexOf(lq) >= 0);
    const D = w.monstersDetail || {}, R = w.rolesDetail || {}, M = w.mapsDetail || {}, C = w.recyclables || {}, K = w.kills || {};
    if (cat === "all" || cat === "role") (w.roles || []).forEach((n) => {
      const d = R[n] || {};
      const sk = (d.skills || []).map((s) => "· " + s[0] + (s[1] ? "（" + s[1] + "）" : "") + (s[2] ? "：" + s[2] : "")).join("\n");
      if (!hit(n, d.pos, d.intro, sk)) return;
      out.push({ tag: "角色", color: "#3fb950", title: n, sub: [d.pos, d.sex, d.no ? "编号 " + d.no : ""].filter(Boolean).join(" · "), body: [d.intro, sk ? "【技能】\n" + sk : ""].filter(Boolean).join("\n") });
    });
    if (cat === "all" || cat === "monster") (w.monsters || []).forEach((n) => {
      const d = D[n] || {};
      if (!hit(n, d.type, d.intro, (d.maps || []).join(" "), d.death)) return;
      const sub = [d.type, d.death ? "死因：" + d.death : ""].filter(Boolean).join(" · ");
      const body = [
        d.intro,
        [d.hp ? "生命 " + d.hp : "", d.spd ? "速度 " + d.spd : "", d.atk ? "攻击 " + d.atk : "", d.blood ? "血量 " + d.blood : ""].filter(Boolean).join(" · "),
        d.dmg ? "伤害：" + d.dmg : "",
        d.gourd ? "葫芦价值：" + d.gourd : "",
        (d.maps || []).length ? "刷新地图：" + d.maps.join("、") : "",
        d.death ? "淘汰记录：" + d.death : "",
        d.since ? "上线：" + d.since : "",
      ].filter(Boolean).join("\n");
      out.push({ tag: d.cat === "变种" ? "变种怪" : d.cat === "梦境" ? "梦境怪" : "怪物", color: MTAG[d.cat] || "#58a6ff", title: n, sub: sub, body: body });
    });
    if (cat === "all" || cat === "map") { for (const g in w.maps || {}) (w.maps[g] || []).forEach((n) => {
      const d = M[n] || {};
      const subs = (d.subs || []).map((s) => "· " + s.n + "（" + (s.lvl || "?") + " 级" + (s.grade ? " · 难度 " + s.grade : "") + (s.reward ? " · 预估收益 " + s.reward : "") + (s.unlock ? " · " + s.unlock : "") + "）").join("\n");
      if (!hit(n, g, d.desc, subs, (d.monsters || []).join(" "), (d.loot || []).join(" "))) return;
      const body = [d.desc, subs ? "【难度】\n" + subs : "", (d.monsters || []).length ? "专属怪物：" + d.monsters.join("、") : "", (d.loot || []).length ? "高价值回收物：" + d.loot.join("、") : "", (d.exclusive || []).length ? "专属回收物：" + d.exclusive.join("、") : ""].filter(Boolean).join("\n");
      out.push({ tag: "地图·" + g, color: "#2ea043", title: n, sub: (d.subs || []).length + " 个难度", body: body });
    }); }
    if (cat === "all" || cat === "recycle") { for (const k in w.recycle_tiers || {}) (w.recycle_tiers[k] || []).forEach((n) => {
      const d = C[n] || {};
      if (!hit(n, d.intro, d.use, d.note, (d.maps || []).join(" "), k)) return;
      const mps = d.maps || [];
      const sub = [k + "品质", d.price ? "价值 " + d.price : "", d.w ? d.w + "kg" : "", mps.length === 1 ? "专属：" + mps[0] : mps.join("/"), d.note && String(d.note).indexOf("专属") >= 0 && mps.length === 1 ? "" : ""].filter(Boolean).join(" · ");
      const body = [d.intro, d.use ? "效果：" + d.use : "", d.note ? "说明：" + d.note : "", d.since ? "上线：" + d.since : ""].filter(Boolean).join("\n");
      out.push({ tag: "回收物·" + k, color: QCOL[k] || "#e3b341", title: n, sub: sub, body: body, img: d.i || "" });
    }); }
    if (cat === "all" || cat === "prop") (w.props || []).forEach((p) => {
      if (!hit(p.n, p.t, p.d)) return;
      out.push({ tag: "道具", color: "#f0883e", title: p.n, sub: p.t || "", body: p.d || "" });
    });
    if (cat === "all" || cat === "lore") {
      const L = w.lore || {};
      for (const n in (L.roles || {})) {
        const d = L.roles[n] || {}, prof = d.profile || {};
        const parts = [prof.birth ? "生日：" + prof.birth : "", prof.identity ? "身份：" + prof.identity : "", prof.org ? "所属：" + prof.org : "", prof.like ? "喜欢：" + prof.like : "", prof.fear ? "害怕：" + prof.fear : ""].filter(Boolean);
        if (!hit(n, prof.identity, prof.org, (d.stories || []).join(" "), (d.quotes || []).join(" "))) continue;
        const body = [parts.join("\n"), (d.stories || []).length ? "【故事】\n" + d.stories.join("\n\n") : "", (d.quotes || []).length ? "【语录】\n" + d.quotes.slice(0, 20).join("\n") : ""].filter(Boolean).join("\n");
        out.push({ tag: "世界观·角色", color: "#a371f7", title: n, sub: [prof.identity, prof.birth].filter(Boolean).join(" · "), body: body });
      }
      (L.book || []).forEach((b) => {
        if (!hit(b.t, b.d)) return;
        out.push({ tag: "设定集", color: "#db61a2", title: b.t, sub: String(b.d || "").slice(0, 26), body: b.d });
      });
    }
    if (cat === "all" || cat === "play") {
      (w.plays || []).forEach((p) => {
        const n = typeof p === "string" ? p : p.n, d = typeof p === "string" ? "" : (p.d || "");
        const ms = (p && p.maps || []).join("、");
        if (!hit(n, d, ms)) return;
        out.push({ tag: "玩法", color: "#39c5cf", title: n, sub: ms, body: [d, ms ? "地图：" + ms : ""].filter(Boolean).join("\n") });
      });
      (w.deathTexts || []).forEach((t) => {
        const who = (K[t] || []).join("、");
        if (!hit(t, who)) return;
        out.push({ tag: "死亡文案", color: "#f85149", title: t, sub: who ? "凶手：" + who : "", body: "" });
      });
    }
    return out;
  }
  function renderWorld() {
    loadWorld((w) => {
      const q = String($("tvWorldQ").value || "").trim();
      const cat = $("tvWorldCat").value;
      const rows = worldRows(w, q, cat);
      const el = $("tvWorldList");
      el.innerHTML = rows.length
        ? '<div class="wcnt">共 ' + rows.length + ' 条 · 点条目展开详情</div>' + rows.map((r, i) => '<div class="wrow" data-i="' + i + '"><div class="wt">' + (r.img ? '<img class="wi" loading="lazy" src="data/icons_items/' + encodeURIComponent(r.img) + '" alt="">' : '') + '<span class="wtag" style="color:' + (r.color || "#58a6ff") + '">' + esc(r.tag) + '</span><span class="wn">' + esc(r.title) + '</span>' + (r.sub ? '<span class="ws">' + esc(r.sub) + '</span>' : '') + '</div>' + (r.body ? '<div class="wd">' + esc(r.body).replace(/\n/g, "<br>") + '</div>' : '') + '</div>').join("")
        : '<div style="color:#8b949e;padding:8px">没有找到，换个词试试</div>';
      el.onclick = (e) => { const r = e.target && e.target.closest && e.target.closest(".wrow"); if (r && r.querySelector(".wd")) r.classList.toggle("open"); };
    });
  }
  $("tvWorld").onclick = () => { $("tvWorldModal").hidden = false; renderWorld(); };
  $("tvWorldClose").onclick = () => { $("tvWorldModal").hidden = true; };
  $("tvWorldModal").onclick = (e) => { if (e.target === $("tvWorldModal")) $("tvWorldModal").hidden = true; };
  $("tvWorldQ").addEventListener("input", renderWorld);
  $("tvWorldCat").addEventListener("change", renderWorld);
  $("tvRole").onchange = (e) => { roleId = e.target.value; ls.set("czr_tv_role", roleId); renderSkins(); $("tvPersona").value = personaOf(roleId); msgs = loadChat(roleId); quiz = null; lastAct = Date.now(); if (!msgs.length) msgs = [{ who: "her", text: defaultGreet(roleId), t: Date.now() }]; renderChat(); if (!$("tvWardrobeModal").hidden) renderWard(); if (roleId === "oc") openOc(); applyChatBg(); scheduleScene(); };
  $("tvSkin").onchange = (e) => { ls.set("czr_tv_skin_" + roleId, e.target.value); };
  $("tvCfg").onclick = () => { $("tvSet").classList.toggle("on"); };
  renderPresets();
  $("tvPersona").value = personaOf(roleId);
  (function () { const c = apiCfg(); $("tvApiUrl").value = c.url || ""; $("tvApiKey").value = c.key || ""; $("tvApiModel").value = c.model || ""; })();
  $("tvSave").onclick = () => {
    ls.set("czr_tv_persona_" + roleId, $("tvPersona").value || defaultPersona(roleId));
    ls.set("czr_tv_api", JSON.stringify({ url: $("tvApiUrl").value.trim(), key: $("tvApiKey").value.trim(), model: $("tvApiModel").value.trim() }));
    $("tvSet").classList.remove("on");
    setState(apiCfg().key ? "API 已连接" : "本地小脑 AI");
  };
  $("tvClear").onclick = () => { msgs = []; ls.set(chatKey(roleId), "[]"); renderChat(); };
  $("tvSend").onclick = () => { send(); };
  $("tvText").addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
  document.querySelectorAll("#tvQuick button").forEach((b) => { b.onclick = () => interact(b.getAttribute("data-act")); });
  $("tvShop").onclick = () => { fillMaps(); syncShop(); renderShop(); $("tvShopModal").hidden = false; };
  document.querySelectorAll("#tvPlayTabs button").forEach((b) => { b.onclick = () => { playGroup = b.getAttribute("data-g"); markTabs(); fillMaps(); }; });
  $("tvMap").onchange = fillDiff;
  $("tvBag").onclick = () => { renderBag(); $("tvBagModal").hidden = false; };
  $("tvWard").onclick = () => openWard();
  $("tvTree").onclick = () => { $("tvTreeModal").hidden = false; initTreeScene(); renderTree(); $("treeResult").innerHTML = ""; treeMsg(""); };
  $("tvTreeClose").onclick = () => { $("tvTreeModal").hidden = true; };
  $("tvTreeModal").onclick = (e) => { if (e.target === $("tvTreeModal")) $("tvTreeModal").hidden = true; };
  document.querySelectorAll("#treePullBtns button").forEach((b) => { b.onclick = () => pullApple(b.getAttribute("data-pull")); });
  $("treeMergeN").onclick = () => mergeApple("n", "s");
  $("treeMergeS").onclick = () => mergeApple("s", "g");
  $("tvOc").onclick = () => openOc();
  $("tvOcClose").onclick = () => { $("tvOcModal").hidden = true; };
  $("tvOcModal").onclick = (e) => { if (e.target === $("tvOcModal")) $("tvOcModal").hidden = true; };
  $("tvOcSave").onclick = () => { saveOc(); };
  $("tvOcWard").onclick = () => { saveOc(); roleId = "oc"; ls.set("czr_tv_role", "oc"); renderRoles(); $("tvPersona").value = personaOf("oc"); sayLine(roleLine() || "（OC）换装时间到～"); openWard(); };
  $("tvWardClose").onclick = () => { $("tvWardrobeModal").hidden = true; };
  $("tvWardrobeModal").onclick = (e) => { if (e.target === $("tvWardrobeModal")) $("tvWardrobeModal").hidden = true; };
  $("tvWardReset").onclick = () => { const o = getOutfits(); delete o[roleId]; setOutfits(o); renderWard(); previewRefresh(); };
  $("tvWardPreview").onclick = () => { $("tvFrame").src = codexWearUrl(); $("tvModal").hidden = false; };
  $("tvBagClose").onclick = () => { $("tvBagModal").hidden = true; };
  $("tvBagModal").onclick = (e) => { if (e.target === $("tvBagModal")) $("tvBagModal").hidden = true; };
  $("tvBagSellAll").onclick = () => sellBagAll();
  $("tvDig").onclick = () => dig("dig");
  $("tvGang").onclick = () => dig("gang");
$("tvShopClose").onclick = () => { $("tvShopModal").hidden = true; };
  $("tvShopModal").onclick = (e) => { if (e.target === $("tvShopModal")) $("tvShopModal").hidden = true; };
  $("tv3d").onclick = () => { $("tvFrame").src = codexWearUrl(); $("tvModal").hidden = false; };
  $("tvModalClose").onclick = () => { $("tvModal").hidden = true; $("tvFrame").src = "about:blank"; };
  $("tvModal").onclick = (e) => { if (e.target === $("tvModal")) { $("tvModal").hidden = true; $("tvFrame").src = "about:blank"; } };

  // 沿用工具箱「设置→背景图」的自定义背景
  try {
    const th = JSON.parse(localStorage.getItem("czr_theme") || "null");
    if (th && th.bg) {
      document.body.style.backgroundImage = 'url("' + th.bg + '")';
      document.body.style.backgroundSize = "cover";
      document.body.style.backgroundPosition = "center";
      document.body.style.backgroundAttachment = "fixed";
    }
  } catch (e) {}
  loadWorld(function () { fillMaps(); syncShop(); if (!$("tvShopModal").hidden) renderShop(); });
  // 3D 场景改为进入聊天页时再加载（scheduleScene），列表页不卡
  // 输入法弹出时把输入栏顶上来（visualViewport 适配）
  function vvFix() {
    try {
      const vv = window.visualViewport;
      // adjustResize 时 window.innerHeight 先变小；visualViewport.height 可能滞后 → 取两者较小值
      const h = Math.min(window.innerHeight || 9999, vv ? vv.height : 9999);
      document.documentElement.style.setProperty("--vvh", Math.round(h) + "px");
      const kb = h < 560 || (vv ? window.innerHeight - vv.height > 120 : false);
      document.body.classList.toggle("kb", kb);
      if (kb) {
        const c = $("tvChat"); if (c) c.scrollTop = c.scrollHeight;
        setTimeout(() => { try { $("tvText").scrollIntoView({ block: "nearest" }); } catch (e) {} }, 60);
      }
      if (sceneLoaded) scheduleScene();
    } catch (e) {}
  }
  try {
    const ti = $("tvText");
    if (ti) {
      ti.addEventListener("focus", () => { setTimeout(vvFix, 120); setTimeout(vvFix, 420); });
      ti.addEventListener("blur", () => { setTimeout(vvFix, 150); });
    }
  } catch (e) {}
  if (window.visualViewport) window.visualViewport.addEventListener("resize", vvFix);
  window.addEventListener("resize", vvFix);
  vvFix();
  // 酒馆插件：localStorage czr_tv_plugin 一段 JS，注入 API 后执行
  function runPlugins() {
    const code = ls.get("czr_tv_plugin", "");
    if (!code || !String(code).trim()) return;
    try {
      const API = {
        say: (t) => sayLine(String(t || "")),
        interact: (k) => interact(k),
        addButton: (label, fn) => {
          const b = document.createElement("button");
          b.type = "button"; b.textContent = String(label || "插件");
          b.onclick = () => { try { fn(); } catch (e) { setState("插件出错：" + (e && e.message ? e.message : e)); } };
          const q = $("tvQuick"); if (q) q.appendChild(b);
        },
        storage: { get: (k) => ls.get("czr_tv_plug_" + k, ""), set: (k, v) => ls.set("czr_tv_plug_" + k, String(v)) },
        state: () => ({ role: roleName(roleId), coins: getCoins(), aff: getAff(roleId) }),
      };
      new Function("API", code)(API);
    } catch (e) { setState("插件出错：" + (e && e.message ? e.message : e)); }
  }
  try { $("tvPlugCode").value = ls.get("czr_tv_plugin", ""); } catch (e) {}
  try { $("tvPlugSave").onclick = () => { ls.set("czr_tv_plugin", $("tvPlugCode").value || ""); setState("插件已保存 ✨"); runPlugins(); }; } catch (e) {}
  runPlugins();
  // 备份 / 恢复（storage.ts：backupPrefix("czr_") / restoreBackup）
  function tvCopy(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { const pr = navigator.clipboard.writeText(t); if (pr && pr.catch) pr.catch(() => {}); return true; } } catch (e) {}
    try { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); return true; } catch (e) {}
    return false;
  }
  try {
    $("tvBackupOut").onclick = () => {
      const j = backupPrefix("czr_");
      if ($("tvBackupCode")) $("tvBackupCode").value = j;
      setState(tvCopy(j) ? "备用备份已复制（" + j.length + " 字符）" : "备份已生成在文本框里");
    };
    $("tvBackupIn").onclick = () => {
      const n = restoreBackup(String(($("tvBackupCode") && $("tvBackupCode").value) || ""));
      setState(n ? "已恢复 " + n + " 项存档，刷新后生效" : "恢复失败：备份 JSON 格式不对");
    };
  } catch (e) {}
  markTabs();
  fillMaps();
  renderRoles();
  setCoins(getCoins());
  $("tvAffBar").textContent = "♥ Lv" + affLv(getAff(roleId)) + " · " + getAff(roleId);
  msgs = loadChat(roleId);
  if (!msgs.length) {
    const hi = "你好，我是" + roleName(roleId) + "～有什么想聊的都可以跟我说。";
    msgs = [{ who: "her", text: hi, t: Date.now() }];
  }
  renderChat();
  setState(apiCfg().key ? "API 已连接" : "本地小脑 AI");

  // ===== 聊天背景：默认液态玻璃；支持全局 / 单个聊天单独背景 =====
  const CHATBG_DEFAULT = "radial-gradient(900px 600px at 80% -10%, rgba(99,221,190,.14), transparent 60%), radial-gradient(700px 480px at -50% 10%, rgba(240,207,148,.12), transparent 55%), linear-gradient(180deg, #0d1722, #070f18 65%, #04090f)";
  const CHATBG_PRESETS = [
    { n: "默认", v: "" },
    { n: "夜蓝", v: "linear-gradient(180deg, #0b1b2e, #04090f)" },
    { n: "暖金", v: "linear-gradient(180deg, #2a1f1a, #0b0805)" },
    { n: "森林", v: "linear-gradient(180deg, #10241c, #040b08)" },
    { n: "星河", v: "radial-gradient(600px 400px at 70% 10%, rgba(120,100,255,.35), transparent 60%), linear-gradient(180deg, #141326, #05060a)" },
  ];
  function chatBgVal(v) {
    const s = String(v || "");
    if (!s) return CHATBG_DEFAULT;
    if (s.indexOf("data:") === 0 || s.indexOf("http") === 0) return 'url("' + s + '") center / cover no-repeat';
    return s;
  }
  function chatBgCfg(role) {
    // 单个聊天优先，其次全局，最后默认
    const per = readJSON("czr_tv_chatbg_" + role, null);
    if (per && typeof per.v === "string") return per.v;
    const g = readJSON("czr_tv_chatbg", null);
    if (g && typeof g.v === "string") return g.v;
    return "";
  }
  function applyChatBg() {
    const el = $("tvChatBg"); if (!el) return;
    el.style.background = chatBgVal(chatBgCfg(roleId));
    el.style.backgroundSize = "cover";
    el.style.backgroundPosition = "center";
  }
  // ===== 气泡液态玻璃颜色（可调，存 czr_tv_bubble = {me, her} 索引） =====
  const BUB_ME = [
    { n: "微信绿", bg: "linear-gradient(160deg, rgba(57,207,120,.88), rgba(7,193,96,.80))", bd: "rgba(255,255,255,.30)" },
    { n: "冰川蓝", bg: "linear-gradient(160deg, rgba(74,168,255,.86), rgba(30,120,230,.78))", bd: "rgba(255,255,255,.32)" },
    { n: "葡萄紫", bg: "linear-gradient(160deg, rgba(160,120,255,.86), rgba(110,80,220,.78))", bd: "rgba(255,255,255,.30)" },
    { n: "蜜桃橙", bg: "linear-gradient(160deg, rgba(255,160,90,.88), rgba(230,110,40,.80))", bd: "rgba(255,255,255,.32)" },
    { n: "樱花粉", bg: "linear-gradient(160deg, rgba(255,130,170,.88), rgba(220,80,130,.80))", bd: "rgba(255,255,255,.32)" },
  ];
  const BUB_HER = [
    { n: "墨灰玻璃", bg: "linear-gradient(180deg, rgba(255,255,255,.14), rgba(255,255,255,.05)), rgba(20,26,34,.72)", bd: "rgba(255,255,255,.22)" },
    { n: "夜蓝玻璃", bg: "linear-gradient(180deg, rgba(140,190,255,.16), rgba(40,80,140,.30)), rgba(12,22,36,.72)", bd: "rgba(140,190,255,.30)" },
    { n: "暖金玻璃", bg: "linear-gradient(180deg, rgba(255,220,150,.16), rgba(120,80,30,.28)), rgba(24,18,12,.72)", bd: "rgba(255,220,150,.30)" },
    { n: "霜白玻璃", bg: "linear-gradient(180deg, rgba(255,255,255,.42), rgba(255,255,255,.18)), rgba(120,130,150,.35)", bd: "rgba(255,255,255,.5)" },
    { n: "薄荷玻璃", bg: "linear-gradient(180deg, rgba(120,240,200,.16), rgba(20,90,70,.30)), rgba(10,24,20,.72)", bd: "rgba(120,240,200,.30)" },
  ];
  function bubbleCfg() {
    const v = readJSON("czr_tv_bubble", null);
    return { me: v && v.me >= 0 && v.me < BUB_ME.length ? v.me : 0, her: v && v.her >= 0 && v.her < BUB_HER.length ? v.her : 0 };
  }
  function applyBubbleCfg() {
    const c = bubbleCfg(), m = BUB_ME[c.me], h = BUB_HER[c.her];
    const st = document.documentElement.style;
    st.setProperty("--bub-me-bg", m.bg); st.setProperty("--bub-me-bd", m.bd);
    st.setProperty("--bub-her-bg", h.bg); st.setProperty("--bub-her-bd", h.bd);
  }
  function renderBubSwatches() {
    const c = bubbleCfg();
    const mk = (el, arr, cur, key) => {
      if (!el) return;
      el.innerHTML = arr.map((p, i) => '<button type="button" data-i="' + i + '" title="' + esc(p.n) + '" style="background:' + p.bg + '"' + (i === cur ? ' class="on"' : "") + "></button>").join("");
      el.querySelectorAll("button").forEach((b) => { b.onclick = () => { const idx = +b.getAttribute("data-i"); const cfg = bubbleCfg(); cfg[key] = idx; writeJSON("czr_tv_bubble", cfg); applyBubbleCfg(); renderBubSwatches(); }; });
    };
    mk($("wxBubMeSwatches"), BUB_ME, c.me, "me");
    mk($("wxBubHerSwatches"), BUB_HER, c.her, "her");
  }
  let bgDraft = "";
  function wxRenderBgPanel() {
    const cur = chatBgCfg(roleId);
    bgDraft = cur;
    const pv = $("wxBgPreview"); if (pv) pv.style.background = chatBgVal(cur);
    const sw = $("wxBgSwatches");
    if (sw) {
      sw.innerHTML = CHATBG_PRESETS.map((p, i) => '<button type="button" data-i="' + i + '" style="background:' + (p.v || CHATBG_DEFAULT) + '"' + ((p.v === cur) ? ' class="on"' : '') + ' title="' + esc(p.n) + '"></button>').join("");
      sw.querySelectorAll("button").forEach((b) => { b.onclick = () => { bgDraft = CHATBG_PRESETS[+b.getAttribute("data-i")].v; wxRenderBgPanel(); }; });
    }
    try { renderBubSwatches(); } catch (e) {}
    const tip = $("wxBgTip"); if (tip) tip.textContent = "当前：" + (cur ? (cur.indexOf("data:") === 0 ? "自定义图片" : "预设背景") : "默认液态玻璃") + " · 可只给这个聊天单独设置";
  }
  function wxSaveBg(scope) {
    if (scope === "role") writeJSON("czr_tv_chatbg_" + roleId, { v: bgDraft });
    else writeJSON("czr_tv_chatbg", { v: bgDraft });
    applyChatBg();
    const tip = $("wxBgTip"); if (tip) tip.textContent = scope === "role" ? "已应用到当前聊天 ✨" : "已设为全局默认 ✨";
  }
  function wxCompressImg(file, cb) {
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const img = new Image();
        img.onload = () => {
          const maxW = 1080; const sc = Math.min(1, maxW / img.width);
          const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          cb(c.toDataURL("image/jpeg", 0.72));
        };
        img.onerror = () => cb(String(fr.result || ""));
        img.src = String(fr.result || "");
      } catch (e) { cb(String(fr.result || "")); }
    };
    fr.readAsDataURL(file);
  }
  // ===== 微信风外壳：聊天列表 / 朋友圈 / 我（右下角 ➕ 面板） =====
  function wxMeCfg() { return mergeMeCfg(readJSON(WX_ME_KEY, {})); }
  function wxSaveMeCfg(o) { writeJSON(WX_ME_KEY, o || {}); }
  function avatarOf(id) {
    // 自定义头像优先（czr_tv_avatar_<id>：emoji 或 dataURL），默认用游戏角色图标
    const custom = ls.get("czr_tv_avatar_" + id, "");
    if (custom) return custom.indexOf("data:") === 0 ? '<img class="av" src="' + custom + '" alt="">' : '<span class="av">' + esc(custom) + "</span>";
    try { const ic = (window.ICONS || {})[id]; if (ic) return '<img class="av" src="' + ic + '" alt="">'; } catch (e) {}
    return '<span class="av">' + esc(String(roleName(id) || "？").slice(0, 1)) + "</span>";
  }
  // 首次打开某个角色且没有历史时展示的一句欢迎（不进存档，避免“点一下多一条”）
  function defaultGreet(id) { return "你好，我是" + roleName(id) + "～有什么想聊的都可以跟我说。"; }
  // 3D 场景懒加载 + 节流：只在聊天页显示时刷新，切角色时延迟合并一次
  let sceneTimer = 0, sceneLoaded = false;
  function tv3dOn() { return ls.get("czr_tv_3d", "0") === "1"; }
  function applyFigure() {
    const f = $("tvFigure"); if (!f) return;
    if (tv3dOn()) { f.hidden = false; refreshScene(); sceneLoaded = true; } else { f.hidden = true; }
  }
  function scheduleScene() {
    if (!tv3dOn()) return;
    try { if ($("wxPageChats") && !$("wxPageChats").hidden) return; } catch (e) {}
    clearTimeout(sceneTimer);
    sceneTimer = setTimeout(() => { refreshScene(); sceneLoaded = true; }, 200);
  }
  function wxSyncHeader() {
    const n = $("wxChatName"); if (n) n.textContent = roleName(roleId) || "聊天";
    const a = $("wxChatAvatar");
    if (a) a.innerHTML = avatarOf(roleId);
  }
  function wxPage(name) {
    ["wxPageChats", "wxPageMoments", "wxPageMe"].forEach((id) => { const el = $(id); if (el) el.hidden = id !== name; });
    const tb = $("wxTabbar"); if (tb) tb.hidden = !name;
    document.body.classList.toggle("wx-home", !!name);
    const map = { wxPageChats: "chats", wxPageMoments: "moments", wxPageMe: "me" };
    const btns = document.querySelectorAll("#wxTabbar button");
    btns.forEach((b) => { b.classList.toggle("on", !!name && map[name] === b.getAttribute("data-wx")); });
    if (name === "wxPageChats") renderWxChats();
    if (name === "wxPageMoments") renderWxMoments();
    if (name === "wxPageMe") renderWxMe();
  }
  function renderWxChats() {
    const box = $("wxChatList"); if (!box) return;
    const ids = roleIds.slice();
    if (ids.indexOf("oc") < 0) ids.push("oc");
    box.innerHTML = ids.map((id) => {
      const list = parseChat(ls.get("czr_tv_chat_" + id, "[]"));
      const last = list.length ? list[list.length - 1] : null;
      const prev = chatPreview(list);
      const name = id === "oc" ? "OC · " + ((ocCfg().name) || "我的角色") : roleName(id);
      const unread = last && last.who === "her" && id !== roleId ? '<span class="bd">1</span>' : "";
      return '<div class="wx-chat-row" data-role="' + esc(id) + '">' + avatarOf(id) +
        '<div class="mid"><div class="nm">' + esc(name) + '</div><div class="ms">' + esc(prev.slice(0, 40)) + '</div></div>' + unread + '</div>';
    }).join("");
    box.querySelectorAll(".wx-chat-row").forEach((row) => { row.onclick = () => wxOpenChat(row.getAttribute("data-role")); });
  }
  function wxOpenChat(id) {
    const sel = $("tvRole");
    if (sel && sel.value !== id) { try { sel.value = id; sel.dispatchEvent(new Event("change")); } catch (e) {} }
    try { $("wxPlusPanel").hidden = true; } catch (e) {}
    wxPage("");
    wxSyncHeader();
    applyChatBg();
    scheduleScene();
  }
  function wxMeAvatarHtml(me) {
    return me.avatar && String(me.avatar).indexOf("data:") === 0
      ? '<img class="av" src="' + me.avatar + '" alt="">'
      : '<span class="av">' + esc(String(me.avatar || "🐟")) + "</span>";
  }
  const wxAgo = (t) => wxAgoPure(t);
  function wxMomentFeed() {
    const mineRaw = readJSON("czr_tv_moments", []);
    const pool = (window.TV_LINES && (window.TV_LINES.topic || [])) || [];
    return wxMomentFeedPure(mineRaw, roleIds, pool).slice(0, 8); // 合成规则见 tavern-wx.ts；只展示最近 8 条
  }
  function wxMomentMeta() { return readJSON("czr_tv_moment_meta", {}); }
  function wxMomentSaveMeta(o) { writeJSON("czr_tv_moment_meta", o || {}); }
  function wxMomentKey(m) { return m.who === "me" ? "me:" + String(Math.floor(Number(m.t || 0) / 1000)) : String(m.who); } // 角色动态用角色 id 做稳定 key
  function renderWxMoments() {
    const box = $("wxMoments"); if (!box) return;
    const me = wxMeCfg();
    const meta = wxMomentMeta() || {};
    const items = wxMomentFeed();
    box.innerHTML = items.map((m) => {
      const isMe = m.who === "me";
      const nm = isMe ? me.name || "我" : m.who === "oc" ? (ocCfg().name || "OC") : roleName(m.who);
      const av = isMe ? wxMeAvatarHtml(me) : avatarOf(m.who);
      const key = wxMomentKey(m);
      const mt = meta[key] || {};
      const liked = !!mt.liked;
      const likes = Number(mt.likes || 0);
      const cmts = Array.isArray(mt.comments) ? mt.comments : [];
      const cmtHtml = cmts.length ? '<div class="cmts">' + cmts.map((c) => '<div><b>' + esc(c.who || "我") + '</b>：' + esc(c.text || "") + '</div>').join("") + '</div>' : "";
      return '<div class="wx-moment" data-key="' + esc(key) + '">' + av +
        '<div class="body"><div class="nm">' + esc(nm) + '</div><div class="tx">' + esc(m.text || "") + '</div>' +
        cmtHtml +
        '<div class="ft"><span>' + wxAgo(m.t) + '</span><span class="acts">' +
        '<button type="button" class="lk' + (liked ? " liked" : "") + '" data-k="' + esc(key) + '">' + (liked ? "❤" : "♡") + ' 赞' + (likes ? " " + likes : "") + '</button>' +
        '<button type="button" class="cm" data-k="' + esc(key) + '">💬 评论</button>' +
        '</span></div></div></div>';
    }).join("");
    box.querySelectorAll("button.lk").forEach((b) => {
      b.onclick = () => {
        const k = b.getAttribute("data-k");
        const mt = meta[k] || { likes: 0 };
        mt.liked = !mt.liked;
        mt.likes = Math.max(0, (Number(mt.likes) || 0) + (mt.liked ? 1 : -1));
        meta[k] = mt; wxMomentSaveMeta(meta); renderWxMoments();
      };
    });
    box.querySelectorAll("button.cm").forEach((b) => {
      b.onclick = () => {
        const k = b.getAttribute("data-k");
        const card = b.closest ? b.closest(".wx-moment") : null;
        if (!card) return;
        if (card.querySelector(".cmt-box")) return;
        const wrap = document.createElement("div");
        wrap.className = "cmt-box";
        wrap.innerHTML = '<input placeholder="说点什么…" /><button type="button">发送</button>';
        const inp = wrap.querySelector("input"), sb = wrap.querySelector("button");
        sb.onclick = () => {
          const txt = String(inp.value || "").trim(); if (!txt) return;
          const mt = meta[k] || {};
          const list = Array.isArray(mt.comments) ? mt.comments.slice() : [];
          list.push({ who: me.name || "我", text: txt, t: Date.now() });
          mt.comments = list.slice(-20); meta[k] = mt; wxMomentSaveMeta(meta); renderWxMoments();
        };
        const f = card.querySelector(".ft"); if (f && f.parentNode) f.parentNode.insertBefore(wrap, f); else card.appendChild(wrap);
        try { inp.focus(); } catch (e) {}
      };
    });
  }
  function wxPostMoment() {
    const ta = $("wxMomentText"); if (!ta) return;
    const txt = String(ta.value || "").trim();
    if (!txt) return;
    writeJSON("czr_tv_moments", addMoment(readJSON("czr_tv_moments", []), txt));
    ta.value = "";
    renderWxMoments();
  }
  let wxMeDraftAvatar = "";
  function wxShowMePreview(v) {
    const p = $("wxMePreview"); if (!p) return;
    p.innerHTML = v && String(v).indexOf("data:") === 0 ? '<img src="' + v + '" alt="">' : esc(String(v || "🐟"));
  }
  function renderWxMe() {
    const me = wxMeCfg();
    wxMeDraftAvatar = me.avatar || "🐟";
    wxShowMePreview(wxMeDraftAvatar);
    try { $("wxMeName").value = me.name || ""; $("wxMePersona").value = me.persona || ""; } catch (e) {}
    document.querySelectorAll("#wxMeEmojis button").forEach((b) => { b.classList.toggle("on", b.getAttribute("data-em") === wxMeDraftAvatar); });
    try { $("wxMeTip").textContent = ""; } catch (e) {}
  }
  function wxSaveMe() {
    const me = { name: String(($("wxMeName") && $("wxMeName").value) || "").trim() || "我", avatar: wxMeDraftAvatar || "🐟", persona: String(($("wxMePersona") && $("wxMePersona").value) || "").trim() };
    wxSaveMeCfg(me);
    try { $("wxMeTip").textContent = "已保存 ✨"; $("wxMeMini").textContent = me.name; $("wxMomentMe").textContent = me.name; } catch (e) {}
    // 自己的人也设会作为提示词喂给本地小脑 / API
    try { ls.set("czr_tv_persona_me", me.persona); } catch (e) {}
  }
  try {
    $("wxChatBack").onclick = () => { $("wxPlusPanel").hidden = true; wxPage("wxPageChats"); };
    $("wxPlus").onclick = () => { const p = $("wxPlusPanel"); p.hidden = !p.hidden; };
    $("wxPlusPanel").addEventListener("click", (e) => { const b = e.target && e.target.closest ? e.target.closest("button") : null; if (b) setTimeout(() => { $("wxPlusPanel").hidden = true; }, 0); });
    $("tvCfg2").onclick = () => { $("wxPlusPanel").hidden = true; $("tvCfg").click(); };
    document.querySelectorAll("#wxTabbar button").forEach((b) => {
      b.onclick = () => wxPage({ chats: "wxPageChats", moments: "wxPageMoments", me: "wxPageMe" }[b.getAttribute("data-wx")]);
    });
    $("wxMomentSend").onclick = wxPostMoment;
    $("wxMomentRefresh").onclick = renderWxMoments;
    document.querySelectorAll("#wxMeEmojis button").forEach((b) => {
      b.onclick = () => { wxMeDraftAvatar = b.getAttribute("data-em"); wxShowMePreview(wxMeDraftAvatar); document.querySelectorAll("#wxMeEmojis button").forEach((x) => x.classList.toggle("on", x === b)); };
    });
    $("wxMeFile").onchange = (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement("canvas"); c.width = 128; c.height = 128;
            const g = c.getContext("2d"); const s = Math.min(img.width, img.height);
            g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
            wxMeDraftAvatar = c.toDataURL("image/jpeg", 0.8); wxShowMePreview(wxMeDraftAvatar);
          };
          img.src = String(fr.result || "");
        } catch (err) { wxMeDraftAvatar = String(fr.result || ""); wxShowMePreview(wxMeDraftAvatar); }
      };
      fr.readAsDataURL(f);
    };
    $("wxMeSave").onclick = wxSaveMe;
    $("wxBgBtn").onclick = () => { const w = $("wxBgPanel"); if (w.hidden) { wxRenderBgPanel(); w.hidden = false; } else w.hidden = true; };
    $("wxBgClose").onclick = () => { $("wxBgPanel").hidden = true; };
    $("wxBgApplyRole").onclick = () => wxSaveBg("role");
    $("wxBgApplyAll").onclick = () => wxSaveBg("all");
    $("wxBgReset").onclick = () => { try { localStorage.removeItem("czr_tv_chatbg_" + roleId); localStorage.removeItem("czr_tv_chatbg"); } catch (e) {} bgDraft = ""; applyChatBg(); wxRenderBgPanel(); };
    $("wxBgFile").onchange = (e) => { const f = e.target.files && e.target.files[0]; if (!f) return; wxCompressImg(f, (d) => { bgDraft = d; wxRenderBgPanel(); }); };
    $("wx3dToggle").onclick = () => { ls.set("czr_tv_3d", tv3dOn() ? "0" : "1"); applyFigure(); setState(tv3dOn() ? "3D 小人已开启（聊天时头顶气泡）" : "3D 小人已关闭"); };
    $("wxRpBtn").onclick = () => { $("wxRoleAvPanel").hidden = true; $("wxRpPanel").hidden = false; try { $("wxRpAmt").focus(); } catch (e) {} };
    $("wxRpClose").onclick = () => { $("wxRpPanel").hidden = true; };
    $("wxRpSend").onclick = () => {
      const ok = sendRedPacket($("wxRpAmt").value, $("wxRpNote").value);
      if (!ok) { $("wxRpTip").textContent = "先填金额（铲铲币）"; return; }
      $("wxRpPanel").hidden = true; $("wxRpAmt").value = ""; $("wxRpNote").value = "";
    };
    $("wxChatAvatar").onclick = () => { $("wxRpPanel").hidden = true; $("wxRoleAvPanel").hidden = false; };
    $("wxRoleAvClose").onclick = () => { $("wxRoleAvPanel").hidden = true; };
    $("wxRoleAvReset").onclick = () => { try { localStorage.removeItem("czr_tv_avatar_" + roleId); } catch (e) {} wxSyncHeader(); renderWxChats(); $("wxRoleAvTip").textContent = "已恢复角色图标"; };
    document.querySelectorAll("#wxRoleAvEmojis button").forEach((b) => { b.onclick = () => { ls.set("czr_tv_avatar_" + roleId, b.getAttribute("data-em") || "😺"); wxSyncHeader(); renderChat(); renderWxChats(); $("wxRoleAvTip").textContent = "已换头像 ✨"; }; });
    $("wxRoleAvFile").onchange = (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => {
        try {
          const img = new Image();
          img.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); const s = Math.min(img.width, img.height); g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128); ls.set("czr_tv_avatar_" + roleId, c.toDataURL("image/jpeg", 0.8)); wxSyncHeader(); renderChat(); renderWxChats(); $("wxRoleAvTip").textContent = "已换头像 ✨"; };
          img.src = String(fr.result || "");
        } catch (err) {}
      };
      fr.readAsDataURL(f);
    };
    $("tvRole").addEventListener("change", wxSyncHeader);
    // 左上角 / 我 页小头像
    const me = wxMeCfg(); try { $("wxMeMini").textContent = me.name || "我"; $("wxMomentMe").textContent = me.name || "我"; } catch (e) {}
  } catch (e) {}
  wxSyncHeader();
  applyChatBg();
  applyBubbleCfg();
  applyFigure();
  wxPage("wxPageChats"); // 进来先像微信一样看聊天列表

  // 给 AI / 插件留接口
  window.CZR_TAVERN = {
    state: () => ({ roleId, role: roleName(roleId), skin: ls.get("czr_tv_skin_" + roleId, "0"), persona: personaOf(roleId), api: !!apiCfg().key, msgs: msgs.length }),
    setRole: (id) => { if (roles[id]) { roleId = String(id); $("tvRole").value = roleId; renderSkins(); $("tvPersona").value = personaOf(roleId); msgs = loadChat(roleId); renderChat(); return true; } return false; },
    send: (t) => { $("tvText").value = String(t || ""); send(); return true; },
    setPersona: (t) => { ls.set("czr_tv_persona_" + roleId, String(t || "")); $("tvPersona").value = String(t || ""); return true; },
    setApi: (url, key, model) => { ls.set("czr_tv_api", JSON.stringify({ url: url || "", key: key || "", model: model || "" })); return true; },
    coins: () => getCoins(),
    bag: () => getBag(),
    digMap: (g) => { if (g) { playGroup = g; markTabs(); fillMaps(); } return true; },
    interact: (k) => { interact(k); return true; },
    dig: (kind) => { dig(kind === "gang" ? "gang" : "dig"); return true; },
    shop: () => SHOP.map((it) => ({ id: it.id, name: it.name, price: it.price, owned: getInv()[it.id] || 0 })),
    buy: (id) => buyItem(id),
    sell: (id) => sellItem(id),
    gift: (id) => giftItem(id),
    affinity: () => ({ role: roleName(roleId), value: getAff(roleId), level: affLv(getAff(roleId)) }),
    monsters: () => (WORLD && WORLD.monsters ? WORLD.monsters.slice() : []),
    // ---- v2：AI / 插件可用的 UI 与聊天接口 ----
    version: 2,
    page: (name) => { wxPage(name === "chats" ? "wxPageChats" : name === "moments" ? "wxPageMoments" : name === "me" ? "wxPageMe" : ""); return true; },
    openChat: (id) => { if (roles[id] || id === "oc") { wxOpenChat(String(id)); return true; } return false; },
    msgs: () => msgs.map((m) => Object.assign({}, m)),
    pushMsg: (who, text) => { const w = who === "me" ? "me" : "her"; const m = { who: w, text: String(text || ""), t: Date.now() }; msgs.push(m); ls.set(chatKey(roleId), serializeChat(msgs)); pushBubble(w, m.text, m); return true; },
    redpacket: (amount, note) => sendRedPacket(amount, note),
    setChatBg: (val, scope) => { if (scope === "role") writeJSON("czr_tv_chatbg_" + roleId, { v: String(val || "") }); else writeJSON("czr_tv_chatbg", { v: String(val || "") }); applyChatBg(); return true; },
    setRoleAvatar: (id, val) => { if (val) ls.set("czr_tv_avatar_" + id, String(val)); else try { localStorage.removeItem("czr_tv_avatar_" + id); } catch (e) {} if (id === roleId) { wxSyncHeader(); renderChat(); } renderWxChats(); return true; },
    setMyAvatar: (val) => { const me = wxMeCfg(); me.avatar = String(val || "🐟"); wxSaveMeCfg(me); return true; },
    setMyName: (v) => { const me = wxMeCfg(); me.name = String(v || "我"); wxSaveMeCfg(me); return true; },
    setMyPersona: (v) => { const me = wxMeCfg(); me.persona = String(v || ""); wxSaveMeCfg(me); ls.set("czr_tv_persona_me", me.persona); return true; },
    addPlusButton: (label, icon, fn) => { try { const g = document.querySelector(".wx-plus-grid"); if (!g) return false; const b = document.createElement("button"); b.type = "button"; b.innerHTML = "<span>" + esc(icon || "🧩") + "</span>" + esc(label || "插件"); b.onclick = () => { try { fn && fn(); } catch (e) {} }; g.appendChild(b); return true; } catch (e) { return false; } },
    setBubbleColors: (me, her) => { const c = bubbleCfg(); if (typeof me === "number") c.me = me; if (typeof her === "number") c.her = her; writeJSON("czr_tv_bubble", c); applyBubbleCfg(); return true; },
    uiCss: (css) => { try { let s = document.getElementById("czrTavUiCss"); if (!s) { s = document.createElement("style"); s.id = "czrTavUiCss"; document.head.appendChild(s); } s.textContent = String(css || ""); return true; } catch (e) { return false; } },
  };
})();
