/* 游戏音效：data/sounds.js（超自然行动组 APK 的 Wwise wem 解码而来）
   迁自 assets/3d/audio.js；依赖页面/其它脚本注入的全局：game、active、time、speed、
   atTime、currentPoint、bagNow。运行时行为与原 IIFE 完全一致。 */
declare const game: any;
declare const active: any;
declare let time: number;
declare const speed: number;
declare const atTime: any;
declare const currentPoint: any;
declare const bagNow: any;

(function () {
  "use strict";
  const W: any = window;
  const S: Record<string, string[]> = W.CZR_SOUNDS || {};
  const last: Record<string, number> = {};
  let lastStep = -1e9;
  let prevTick = -1e9;
  // 默认跟随 #sound 按钮状态（默认关闭：语音与音效一起静音）
  let muted = W.CZR_SOUND_ON !== true;
  W.CZR_AUDIO_SET_MUTED = function (v: any): void {
    muted = !!v;
    if (muted) stopAllJets();
  };
  // 喷气背包飞行音：start 一次 + loop 循环（每个玩家独立 Audio）
  const jet: Record<string, { fly: boolean; audio: any }> = {};
  function stopJet(key: string): void {
    const st = jet[key];
    if (!st) return;
    st.fly = false;
    if (st.audio) {
      try { st.audio.pause(); st.audio.currentTime = 0; } catch (e) {}
      st.audio = null;
    }
  }
  function stopAllJets(): void { for (const k in jet) stopJet(k); }
  function jetSet(p: any, flying: boolean): void {
    const key = "j" + p.e;
    const st = jet[key] || (jet[key] = { fly: false, audio: null });
    const isAct = p === active;
    if (flying && !st.fly) {
      st.fly = true;
      play("jetpack_start", isAct ? 0.75 : 0.45);
      const arr = S["jetpack_loop"];
      if (arr && arr.length) {
        try {
          const a = new Audio(arr[Math.floor(Math.random() * arr.length)]);
          a.loop = true;
          a.volume = isAct ? 0.55 : 0.32;
          if (typeof speed === "number") a.playbackRate = Math.max(0.3, Math.min(2, speed));
          const pr = a.play();
          if (pr && pr.catch) pr.catch(function () {});
          st.audio = a;
        } catch (e) {}
      }
    } else if (flying && st.fly) {
      if (st.audio && typeof speed === "number") {
        try { st.audio.playbackRate = Math.max(0.3, Math.min(2, speed)); } catch (e) {}
      }
    } else if (!flying && st.fly) stopJet(key);
  }
  W.CZR_AUDIO_MUTED = function (): boolean {
    return muted;
  };
  function play(key: string, vol?: number): void {
    if (muted) return;
    const arr = S[key];
    if (!arr || !arr.length) return;
    try {
      const a = new Audio(arr[Math.floor(Math.random() * arr.length)]);
      a.volume = vol == null ? 0.8 : vol;
      if (typeof speed === "number") a.playbackRate = Math.max(0.3, Math.min(2, speed));
      const p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function once(key: string, tag: number): boolean {
    if (last[key] === tag) return false;
    last[key] = tag;
    return true;
  }
  // 最近 600ms 内该武器所有开火事件（弹药减少的行），按事件时间戳升序返回；
  // 连续开枪/低帧率漏帧时也能逐发补播，不会因为同一个 150ms 窗口被吞
  function recentShots(e: number, t: number): number[] {
    const rounds = (game.equipment && game.equipment[e] && game.equipment[e][3]) || [];
    const out: number[] = [];
    let i = currentPoint(rounds, t);
    for (let k = i; k > 0; k--) {
      if (rounds[k][0] < t - 600) break;
      if (rounds[k][1] < rounds[k - 1][1]) out.push(rounds[k][0]);
    }
    return out.reverse();
  }
  W.CZR_AUDIO_TICK = function (s: any): void {
    if (muted) { stopAllJets(); return; }
    if (typeof game === "undefined" || !game || typeof bagNow !== "function") return;
    // 大幅跳转（拖时间轴/后退 5 秒等）：清空去重记录，保证 seek 后重新播放
    if (Math.abs(time - prevTick) > 800) {
      for (const k in last) delete last[k];
      stopAllJets();
    }
    prevTick = time;
    for (const p of game.players) {
      let bag: any;
      try { bag = bagNow(p); } catch (e) { continue; }
      const held = bag.held;
      const gun = bag.gun ? (held && held.id === 400005 ? "shotgun" : "nagan") : null;
      // 喷气背包飞行音（airborne 判定同 animation.js 的 motionDrive）
      let jetFly = false;
      if (bag.jetpack) {
        const jump = atTime(p.jump);
        const gi = currentPoint(p.ground || [], time);
        const gr = p.ground ? p.ground[gi] : null;
        const launch = jump && jump[1] === 1 && time - jump[0] < 1300 && !(gr && gr[1] === 1 && gr[0] > jump[0]);
        jetFly = !!(launch || (gr && gr[1] === 0 && time - gr[0] < 8000));
      }
      jetSet(p, jetFly);
      const key = "p" + p.e;
      // 扫描物品栏里所有枪械（含刚切走的那把）：连续开枪 / 切枪 / 倍速跳帧都能逐发补播
      for (const it of bag.items || []) {
        if (!it || (it.id !== 10205 && it.id !== 10282 && it.id !== 400005)) continue;
        const g = it.id === 400005 ? "shotgun" : "nagan";
        for (const ts of recentShots(it.e, time)) {
          if (once("shot" + key + ":" + it.e, ts)) play("shot_" + g, p === active ? 0.85 : 0.55);
        }
      }
      if (bag.reload && gun && bag.reloadAge < 220 && once("reload" + key, Math.round(time - bag.reloadAge))) play("reload_" + gun, 0.6);
      if (bag.strike) {
        const id = held ? held.id : 0;
        const mk = id === 10217 ? "spear" : id === 10248 ? "umbrella" : id === 10281 ? "pipa" : id === 10215 ? "whip" : id === 10214 ? "woodsword" : null;
        if (mk && bag.dt < 320 && once("melee" + key, Math.round(time - bag.dt))) play(mk, 0.7);
      }
      // 伞展开 / 收拢音（Floating 284 变化后 300ms 内）
      if (held && held.id === 10248 && bag.floatAge < 300 && once("ub" + key, Math.round(time - bag.floatAge)))
        play(bag.floating ? "umbrella_open" : "umbrella_close", 0.55);
      // 长枪 / 桃木剑 蓄力音（攻击事件 v1==2 重击）
      if (held && (held.id === 10217 || held.id === 10214) && bag.lastStrikeV === 2 && bag.lastStrikeDt < 220 &&
          once("chg" + key, Math.round(time - bag.lastStrikeDt)))
        play(held.id === 10217 ? "spear_charge" : "woodsword_charge", 0.55);
      // 琵琶蓄力起手（PipaCharge 382 on 段起点 180ms 内）→ 蓄力专属音
      if (held && held.id === 10281 && bag.pipaChargeOn && bag.chargeAge < 180 && once("pipacharge" + key, Math.round(time - bag.chargeAge))) play("pipa_charge", 0.55);
    }
    // 命中音效（impact）：按命中记录时间去重，命中时响一次
    const A = W.CZR_ANALYSIS && W.CZR_ANALYSIS.data;
    if (A && A.shots && A.shots.length) {
      let lo = 0, hi = A.shots.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (A.shots[m].t < time - 260) lo = m + 1; else hi = m; }
      for (let i = lo; i < A.shots.length && A.shots[i].t <= time; i++) {
        const sh = A.shots[i];
        if (!sh.hit) continue;
        const isAct = active && sh.shooter === active.e;
        if (sh.hpLoss === 0 && sh.victim) {
          const vp2 = game.players.find((p: any) => p.e === sh.victim);
          const vb2 = vp2 ? bagNow(vp2) : null;
          const vid2 = vb2 && vb2.held ? vb2.held.id : 0;
          if (vid2 === 10248 || vid2 === 10217) {
            // 格挡成功专属音（Play_Umbrella_Defense / Play_Weapon_Spear_Defense）
            if (once("block" + sh.victim, Math.round(sh.t))) play(vid2 === 10248 ? "umbrella_defense" : "spear_defense", 0.6);
            continue;
          }
        }
        const wid = sh.weaponId | 0;
        if (once("impact" + sh.shooter, Math.round(sh.t))) {
          // 琵琶音波（10281/10283）命中 → 音波专属音（Play_Weapon_PiPa_Attack_Hit）
          if (wid === 10281 || wid === 10283) play("pipa_wave", isAct ? 0.65 : 0.4);
          else play("impact", isAct ? 0.6 : 0.4);
        }
      }
    }
    const spd = s && typeof s.vel === "number" ? s.vel : 0;
    if (spd > 0.8) {
      const key = spd > 6 ? "step_run" : "step_walk";
      const gap = spd > 6 ? 280 : 460;
      if (time - lastStep >= gap) { lastStep = time; play(key, spd > 6 ? 0.35 : 0.28); }
    }
  };
})();

export {}; // 变成模块：顶层 declare 只在模块作用域，避免与经典脚本的全局声明撞名
