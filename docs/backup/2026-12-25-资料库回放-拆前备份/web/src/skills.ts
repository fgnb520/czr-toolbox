/* 经典脚本（非模块）：顶层 let/const/function 与其它 assets/3d/*.js 共享全局词法作用域，构建时用 esbuild 非 bundle 转译，勿加 import/export。 */
"use strict";
/* 技能栏：按录像里的技能实体（rcd.js 解析 84/150/151）+ 游戏 UGC2SkillConfig（data/skills.js）
   还原当前玩家的技能图标、冷却进度/剩余秒、充能次数与技能发动提示。 */
(function () {
  const $ = (id: string): any => document.getElementById(id);
  const TAGS: [RegExp, string, string][] = [
    [/治疗|恢复|回复|回血|生命/, "治疗", "#7fe6a1"],
    [/隐身|匿影|隐蔽|藏身/, "隐匿", "#b58cff"],
    [/附身|出窍|戏中人|召唤|幻化|分身|结契|契约/, "召唤", "#ffb35a"],
    [/加速|冲刺|闪避|位移|移速|神行/, "位移", "#5fd3ff"],
    [/伤害|攻击|暴击|增幅|强化/, "增伤", "#ff6b6b"],
    [/探测|扫描|标记|感应|侦测|洞察/, "探测", "#ffe17f"],
    [/护盾|抵挡|免疫|减伤|防御/, "防御", "#8fb7ff"],
  ];
  function tagOf(def: any): { name: string; color: string } {
    const s = (def.n || "") + " " + (def.d || "");
    for (const [re, name, color] of TAGS) if (re.test(s)) return { name, color };
    return { name: "技能", color: "#8bc8ff" };
  }
  function rowAt(arr: any, t: any): any {
    if (!arr || !arr.length) return null;
    let lo = 0, hi = arr.length - 1;
    if (t < arr[0][0]) return null;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    return arr[lo];
  }

  // 冷却插值：150 只在事件时给值，中间按 181 冷却速率（100/150）线性递减
  function rateAt(sk: any, t: any): number {
    const r = rowAt(sk.rate, t);
    return r ? (r[1] || 100) / 100 : 1;
  }
  function cdAt(sk: any, t: any, st: any): { cur: number; max: number } {
    const rows = sk.cd || [];
    // 二分找最后一条 t0 <= t 的记录（原为线性倒扫，每帧每个技能都会跑）
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid][0] <= t) lo = mid + 1;
      else hi = mid;
    }
    const i = lo - 1;
    if (i < 0) {
      if (st) return { cur: st[2] || 0, max: st[3] || 0 };
      return { cur: 0, max: 0 };
    }
    const row = rows[i];
    let cur = row[1] || 0, max = row[2] || 0;
    if (!cur && st && st[2]) { cur = st[2] || 0; max = max || st[3] || 0; }
    if (cur > 0 && max > 0) {
      const next = rows[i + 1];
      const v = cur - (t - row[0]) * rateAt(sk, t);
      cur = Math.max(0, next && (next[1] || 0) <= cur ? Math.max(v, next[1] || 0) : v);
    }
    return { cur, max };
  }

  let builtFor: any = null, items: any[] = [], lastToast = "";

  function defOf(sk: any): any {
    const S = window.CZR_SKILLS || {};
    return (S.skills || {})[sk.skillId] || {};
  }
  function build(list: any[]): void {
    const box = $("skillbar");
    if (!box) return;
    box.innerHTML = "";
    items = list.map((sk: any) => {
      const def = defOf(sk);
      const tag = tagOf(def);
      const el = document.createElement("div");
      el.className = "sk";
      el.style.setProperty("--tc", tag.color);
      const nm = def.n || "技能" + sk.skillId;
      el.title = nm + (def.cd ? " · 冷却 " + def.cd / 1000 + "s" : "") + (def.d ? "\n" + def.d : "");
      let html = "";
      if (def.i) html += '<img src="' + def.i + '" alt="">';
      else html += '<b class="nm">' + nm.slice(0, 2) + "</b>";
      html += '<i class="mask"></i><em class="sec"></em><b class="cnt"></b>';
      el.innerHTML = html;
      box.appendChild(el);
      const casts = ((active.extra && active.extra[149]) || []).filter((r: any) => r[1] === sk.e);
      return {
        el, sk, def, tag, name: nm,
        mask: el.querySelector(".mask"),
        sec: el.querySelector(".sec"),
        cnt: el.querySelector(".cnt"),
        casts,
      };
    });
  }

  function refreshSkills(): void {
    const box = $("skillbar");
    if (!box || !active || typeof game === "undefined" || !game) return;
    // 技能列表只随录像 / 当前玩家变化，不必每帧 filter + sort
    const key = game.id + "/" + active.e;
    if (builtFor !== key) {
      const seen = new Set();
      const list = (active.skills || [])
        .filter((sk: any) => {
          const d = defOf(sk);
          if (!d.n || !skillActive(active, sk) || seen.has(d.n)) return false;
          seen.add(d.n);
          return true;
        })
        .sort((a: any, b: any) => a.skillId - b.skillId);
      builtFor = key;
      lastToast = "";
      build(list);
    }
    let toast = "";
    for (const it of items) {
      const st = rowAt(it.sk.st, time);
      const cdi = cdAt(it.sk, time, st);
      let cur = cdi.cur, max = cdi.max;
      if (!max && it.def.cd) max = it.def.cd;
      // 充能（151）：[t, 当前次数, cur, max, 最多次数, …]
      const ch = st ? st[1] : null;
      const maxCh = st ? st[4] || 1 : 1;
      const available = ch == null ? !(cur > 0 && max > 0) : ch > 0;
      const cooling = !available;
      it.el.classList.toggle("cooling", cooling);
      it.el.classList.toggle("ready", available);
      it.el.classList.toggle("recharging", available && cur > 0 && max > 0);
      // 指针贴膜：顺时针扇形冷却（--cd 为剩余冷却角度）
      const deg = cur > 0 && max > 0 ? Math.max(0, Math.min(360, (cur / max) * 360)) : 0;
      const degTxt = deg.toFixed(1) + "deg";
      if (it._cd !== degTxt) {
        it._cd = degTxt;
        it.el.style.setProperty("--cd", degTxt);
      }
      // 正在冷却就显示读秒（有充能的技能在还有剩余次数时也会显示当前层冷却，确保实时刷新可见）
      const secTxt = cur > 0 && max > 0 ? (cur / 1000).toFixed(1) : "";
      if (it.sec.textContent !== secTxt) it.sec.textContent = secTxt;
      const cntTxt = ch != null ? String(ch) : "";
      if (it.cnt.textContent !== cntTxt) it.cnt.textContent = cntTxt;
      // 冷却返还（闪避成功 -50% 等）：cur 在极短时间内大幅下降
      const rows = it.sk.cd || [];
      let refundNow = false;
      for (let ri = rows.length - 1; ri > 0; ri--) {
        const a = rows[ri - 1], b = rows[ri];
        if (b[0] > time) continue;
        if (time - b[0] > 700) break;
        const dt = b[0] - a[0];
        if (dt > 0 && dt < 500 && a[1] > b[1] && a[1] - b[1] > b[2] * 0.3 && b[1] > 0) { refundNow = true; break; }
      }
      it.el.classList.toggle("refund", refundNow);
      const titleTxt = (it.def.n || "") + (it.def.cd ? " · 冷却 " + it.def.cd / 1000 + "s" : "") +
        (maxCh > 1 ? " · 充能 " + (ch != null ? ch : 0) + "/" + maxCh : "") + (it.def.d ? "\n" + it.def.d : "");
      if (it._title !== titleTxt) {
        it._title = titleTxt;
        it.el.title = titleTxt;
      }
      // 刚发动：149 事件 1.6 秒内
      let castT = -1;
      for (const r of it.casts) if (time >= r[0] && time - r[0] <= 1600) castT = r[0];
      it.el.classList.toggle("cast", castT >= 0);
      if (castT >= 0 && !toast) toast = castT + "|" + it.name + "|" + it.tag.name + "|" + it.tag.color + "|" + (it.def.d || "") + "|" + (it.def.cd || 0) + "|" + (maxCh > 1 ? maxCh : 0);
    }
    const el = $("skillToast");
    if (el) {
      if (toast) {
        if (toast !== lastToast) {
          lastToast = toast;
          const [, nm, tag, color, desc, cds, chs] = toast.split("|");
          const dtxt = (/持续[^，。；\s]{1,8}秒/.exec(desc || "") || [""])[0];
          const meta = [];
          if (+cds) meta.push("冷却 " + (+cds) / 1000 + "s");
          if (+chs) meta.push("充能 " + chs);
          if (dtxt) meta.push(dtxt);
          el.innerHTML =
            '<b style="color:' + color + '">' + nm + " · " + tag + "</b>" +
            (meta.length ? "<i>" + meta.join(" · ") + "</i>" : "") +
            (desc ? "<small>" + esc(desc.slice(0, 64)) + (desc.length > 64 ? "…" : "") + "</small>" : "");
          el.style.borderColor = color;
          el.hidden = false;
        }
      } else if (!el.hidden) {
        el.hidden = true;
        lastToast = "";
      }
    }
  }

  window.refreshSkills = refreshSkills;

  // ---- 供 3D 名牌 / 动画 / 特效调用 ----
  const _imgs = new Map<any, any>();
  function skillIcon(def: any): any {
    if (!def.i) return null;
    let im = _imgs.get(def.i);
    if (!im) { im = new Image(); im.src = def.i; _imgs.set(def.i, im); }
    return im.complete && im.naturalWidth ? im : null;
  }
  // 主动/被动：有冷却上限（150 max>0）或出现过 149 施放事件的算主动，其余被动
  function skillActive(p: any, sk: any): any {
    if (sk._active != null) return sk._active;
    let a = false;
    for (const r of sk.cd || []) if ((r[2] || 0) > 0) { a = true; break; }
    if (!a) {
      const ev = (p.extra && p.extra[149]) || [];
      for (const r of ev) if (r[1] === sk.e) { a = true; break; }
    }
    return (sk._active = a);
  }
  function skillStates(p: any, t: any): any[] {
    const out = [], seen = new Set();
    for (const sk of p.skills || []) {
      const def = defOf(sk);
      if (!def.n || seen.has(def.n) || !skillActive(p, sk)) continue;
      seen.add(def.n);
      const st = rowAt(sk.st, t);
      const cdi = cdAt(sk, t, st);
      let cur = cdi.cur, max = cdi.max;
      if (!max && def.cd) max = def.cd;
      const frac = max ? Math.max(0, Math.min(1, cur / max)) : 0;
      if (!sk._casts) sk._casts = ((p.extra && p.extra[149]) || []).filter((r: any) => r[1] === sk.e);
      let cast = false;
      for (const r of sk._casts) if (t >= r[0] && t - r[0] <= 1500) { cast = true; break; }
      const ch = st ? st[1] : null;
      const maxCh = st ? st[4] || 1 : 1;
      out.push({
        id: sk.skillId, name: def.n, tag: tagOf(def), img: skillIcon(def),
        frac, sec: cur > 0 ? cur / 1000 : 0, cur, max,
        charges: ch, maxCharges: maxCh, available: ch == null ? frac <= 0 : ch > 0, cast,
      });
    }
    return out;
  }
  // 技能施放动作：按角色挑技能动作片段（MOTION 里的键），没有专属的用通用施放
  const ROLE_CAST_ANIM: Record<string, string> = {
    "2": "Alice_Skill_Healing_1",
    "3": "Scott_Skill_1",
    "5": "Xiaoyao_PerfectDodge_1",
    "10": "Scott_Skill_1",
    "11": "Lea_Skill_Smelting_1c",
    "12": "Cutie_Skill_Backtracking_1",
    "14": "Actor_Clone_end_1",
    "15": "MiYa_Invincible_1",
  };
  // 皮肤（suit）专属技能动作覆盖：role:suit → MOTION 键
  const SUIT_CAST_ANIM: Record<string, string> = {
    "11:14": "Lea_Suit14_Smelting_1c",
    "10:17": "Scott_Skill_1",
    "10:20": "Scott_Suit20_Skill_1",
    "10:21": "Scott_Suit21_Skill_1",
    "3:17": "Scott_Skill_1",
    "3:20": "Scott_Suit20_Skill_1",
    "3:21": "Scott_Suit21_Skill_1",
    "6:21": "Augur_Suit21_Attack_01",
    "5:12": "Xiaoyao_PerfectDodge_1",
  };
  const FALLBACK_CAST_ANIM = "Suit25_Scan_1";
  function suitNo(p: any): number {
    const W = window.WARDROBE;
    if (!W || !p || !p.clothes) return 0;
    for (const id of p.clothes) {
      const c = W.clothes[id];
      if (!c || c[0] !== 7 || !c[2]) continue;
      const m = /_suit_(\d+)/.exec(c[2]);
      if (m) return +m[1];
    }
    return 0;
  }
  function castState(p: any, t: any): any {
    const ev = p && p.extra && p.extra[149];
    if (!ev || !ev.length) return null;
    let r = null;
    for (let i = ev.length - 1; i >= 0; i--) if (ev[i][0] <= t) { r = ev[i]; break; }
    if (!r) return null;
    const age = t - r[0];
    const sk = (p.skills || []).find((o: any) => o.e === r[1]);
    if (sk && !skillActive(p, sk)) return null; // 被动技能不放施放动作/特效
    const def = sk ? defOf(sk) : {};
    const suitKey = SUIT_CAST_ANIM[String(p.role) + ":" + suitNo(p)];
    const key = (suitKey && window.MOTION && window.MOTION[suitKey] ? suitKey : "") || ROLE_CAST_ANIM[String(p.role)] || FALLBACK_CAST_ANIM;
    const frames = window.MOTION && window.MOTION[key];
    if (!frames) return null;
    const dur = ((frames.length - 1) / 0.03);
    if (age > dur + 260) return null;
    // 切道具（手持物品变化）会打断技能动作：施放之后发生过切换就结束，不恢复
    const inv = p.inventory;
    if (inv && inv.length) {
      // 只检查施放之后到当前时间之间的相邻行（原为从头线性扫到 r[0]，长录像每帧白扫几百行）
      let lo = 0, hi = inv.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (inv[mid][0] <= r[0]) lo = mid + 1;
        else hi = mid;
      }
      for (let i = Math.max(1, lo); i < inv.length; i++) {
        const a = inv[i - 1], b = inv[i];
        if (b[0] > t) break;
        if ((a[2 + a[1]] || 0) !== (b[2 + b[1]] || 0)) return null;
      }
    }
    const tag = def && def.n ? tagOf(def) : { name: "技能", color: "#8bc8ff" };
    return { age, key, dur, skillId: sk ? sk.skillId : 0, name: (def && def.n) || "技能", tag };
  }
  window.CZR_SKILL_STATES = skillStates;
  window.CZR_SKILL_CAST = castState;
  window.CZR_SKILL_TAG = tagOf;
})();
