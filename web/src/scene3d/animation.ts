// 经典脚本（非模块）：由 index.html 直接加载，顶层 let/const/function 与其它 3D 脚本共享全局词法作用域；不要改成模块、IIFE 或 bundle。
"use strict";
// All channels are sampled at the requested replay time. No accumulated frame deltas.
const directions = ["Forward", "RF", "Right", "RB", "Backward", "LB", "Left", "LF"];
const gaitLabels = ["前进", "右前", "右移", "右后", "后退", "左后", "左移", "左前"];
// Quaternion tracks can be baked in the separate Unity project. A partial cache is never used.
function validTracks(clips: any): boolean {
  return (
    !!clips &&
    Object.keys(MOTION).every(
      (k: string) =>
        clips[k]?.length === MOTION[k].length &&
        clips[k].every((f: any) => f.length === 83 && f.every(Number.isFinite)),
    )
  );
}
const useBaked = validTracks(window.UNITY_POSES?.clips);
const bakedClips = useBaked
  ? window.UNITY_POSES.clips
  : validTracks(window.AVATAR_POSES?.clips)
    ? window.AVATAR_POSES.clips
    : null;
function mixRig(a: any, b: any, t: number): Float32Array {
  const result = new Float32Array(83);
  for (let j = 0; j < 3; j++) result[j] = a[j] + (b[j] - a[j]) * t;
  for (let j = 3; j < 83; j += 4) T.Quaternion.slerpFlat(result, j, a, j, b, j, t);
  return result;
}
function applyBaked(b: any, lower: any, upper: any, tilt: number): void {
  b[0].position.set(rigRest[0][0] + lower[0], rigRest[0][1] + lower[1], rigRest[0][2] + lower[2]);
  for (let j = 0; j < b.length; j++) {
    const legs = j === 0 || (j >= 6 && j <= 8) || (j >= 13 && j <= 15);
    b[j].quaternion.fromArray(legs ? lower : upper, 3 + 4 * j).normalize();
  }
  b[3].rotateX(clamp(tilt * 0.36, -0.38, 0.38));
  b[5].rotateX(clamp(tilt * 0.48, -0.52, 0.52));
}
// 同帧缓存：同一 time 下同一个片段只采样/混合一次（多个玩家、多个调用点共享）
let _clipCache: Map<string, any> = new Map(),
  _clipCacheT = -1;
function sampleClip(name: string, ms: number, loop: boolean = true): any {
  if (_clipCacheT !== time) {
    _clipCache.clear();
    _clipCacheT = time;
  }
  const ck = name + "|" + (loop ? 1 : 0) + "|" + ms;
  const cached = _clipCache.get(ck);
  if (cached) return cached;
  const frames = MOTION[name] || MOTION.St_Idle_1;
  const n = frames.length - 1;
  const t = loop ? (ms * 0.03) % n : clamp(ms * 0.03, 0, n);
  const j = Math.floor(t),
    a = frames[j],
    b = frames[Math.min(j + 1, n)];
  const result = a.map((v: number, i: number) => v + (b[i] - v) * (t - j));
  if (bakedClips) {
    const rig = bakedClips[name] || bakedClips.St_Idle_1;
    result.rig = mixRig(rig[j], rig[Math.min(j + 1, n)], t - j);
  }
  _clipCache.set(ck, result);
  return result;
}
function blend(a: any, b: any, t: number): any {
  const result = a.map((v: number, i: number) => v + (b[i] - v) * t);
  if (a.rig && b.rig) result.rig = mixRig(a.rig, b.rig, t);
  return result;
}
function smoothRange(n: number, min: number, max: number): number {
  const t = clamp((n - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
}
function motionDrive(p: any, q: any): any {
  // 手动动作覆盖（window.CZR_ANIM.play）：当前选中角色强制播放指定片段，其它玩家照常
  if (animOverride && animOverride.p === p) {
    const ms = performance.now() - animOverride.start;
    if (_clipCacheT === time && _clipCache.size > 64) _clipCache.clear(); // 暂停预览时片段在跑、time 不变，防缓存膨胀
    const values = sampleClip(animOverride.name, ms, animOverride.loop);
    return (q.motion = {
      values,
      name: animOverride.name,
      label: "动作 · " + animOverride.name,
      moving: false,
      sprint: false,
      speed: 0,
      pace: "Walk",
      walk: 0,
      lift: 0,
      land: 0,
      airborne: false,
      cast: null,
      vy: 0,
      sector: 0,
      elapsed: 0,
      launch: false,
      landMs: -1,
      override: true,
    });
  }
  if (q.motion) return q.motion;
  const cast = window.CZR_SKILL_CAST ? window.CZR_SKILL_CAST(p, time) : null;
  const vel = atTime(p.velocity);
  const fresh = vel && time - vel[0] <= 240 && q.age < 350;
  const vx = fresh ? vel[1] * 0.01 : q.vx,
    vy = fresh ? vel[2] * 0.01 : q.vy,
    vz = fresh ? vel[3] * 0.01 : q.vz;
  const speed = Math.hypot(vx, vz);
  const direction = ((Math.atan2(vx, vz) - q.angle) * 4) / Math.PI;
  const sector = (direction + 16) % 8,
    nearest = Math.round(sector) % 8;
  const moving = speed > 0.35 && !q.ended,
    sprint = moving && speed > 8.5 && nearest === 0;
  const pace = speed > 4.6 ? "Run" : "Walk";
  const runWeight = smoothRange(speed, 3.9, 5.3);
  const sprintWeight = smoothRange(speed, 7.8, 9.2) * clamp(1 - Math.min(sector, 8 - sector), 0, 1);
  const walk = smoothRange(speed, 0.2, 2.8);
  const l = Math.floor(sector),
    r = (l + 1) % 8;
  const gait = (kind: string) => {
    const a = sampleClip("St_" + kind + "_" + directions[l] + "_1", time);
    if (sector - l < 0.001) return a;
    return blend(a, sampleClip("St_" + kind + "_" + directions[r] + "_1", time), sector - l);
  };
  let values, label, name;
  if (!moving) {
    name = "St_Idle_1";
    label = "待机";
    values = sampleClip(name, time);
  } else {
    name = sprint ? "St_Sprint_Forward_1" : "St_" + pace + "_" + directions[nearest] + "_1";
    label = sprint ? "冲刺" : nearest === 0 ? (pace === "Run" ? "跑动" : "步行") : gaitLabels[nearest];
    values =
      runWeight === 1
        ? gait("Run")
        : runWeight === 0
          ? gait("Walk")
          : blend(gait("Walk"), gait("Run"), runWeight);
    if (sprintWeight > 0) values = blend(values, sampleClip("St_Sprint_Forward_1", time), sprintWeight);
    if (walk < 1) values = blend(sampleClip("St_Idle_1", time), values, walk);
  }
  const jump = atTime(p.jump),
    groundIndex = currentPoint(p.ground || [], time);
  const ground = p.ground?.[groundIndex],
    prev = p.ground?.[groundIndex - 1];
  const launch = jump?.[1] === 1 && time - jump[0] < 1300 && !(ground?.[1] === 1 && ground[0] > jump[0]);
  const airborne = launch || (ground?.[1] === 0 && q.age < 350 && time - ground[0] < 8000);
  const since = ground ? time - ground[0] : Infinity;
  let lift = 0,
    land = 0,
    airElapsed = 0,
    airLaunch = false,
    landMs = -1;
  if (airborne) {
    const elapsed = launch ? time - jump[0] : since;
    airElapsed = elapsed;
    airLaunch = launch;
    const takeoff = launch && elapsed < 360 && vy >= -1;
    const descend = vy < -1.5;
    name = takeoff
      ? "St_Jump_Up_1"
      : descend
        ? elapsed < 580
          ? "St_Jump_Down_1"
          : "St_Jump_Falling_1"
        : "St_Jump_Loop_1";
    label = takeoff ? "起跳" : descend ? "下落" : "腾空";
    const tick = takeoff ? elapsed * 1.85 : descend && elapsed < 580 ? Math.max(0, elapsed - 260) : elapsed;
    lift = smoothRange(elapsed, 0, 100);
    values = blend(values, sampleClip(name, tick, !takeoff && name !== "St_Jump_Down_1"), lift);
  } else if (ground?.[1] === 1 && prev?.[1] === 0 && since < 300 && ground[0] - prev[0] >= 125) {
    name = "St_Jump_Land2Walk";
    label = "落地";
    land = 1 - smoothRange(since, 60, 300);
    landMs = since;
    values = blend(values, sampleClip(name, since, false), land);
  }
  return (q.motion = { values, name, label, moving, sprint, speed, pace, walk, lift, land, airborne, cast, vy, sector, elapsed: airElapsed, launch: airLaunch, landMs });
}
function gearItemId(e: any): number {
  // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
  return e && game.equipment && game.equipment[e] ? game.equipment[e][0] | 0 : 0;
}
function isAttackEvent(a: any, held: any, gun: any): boolean {
  if (!a || !held || gun || a[2] !== 38) return false;
  if (a[1] === held.e) return true;
  // 琵琶的攻击事件挂在音波弹体（10283）上，不属于手持物件本身
  return held.id === 10281 && gearItemId(a[1]) === 10283;
}
// 从玩家当前穿着的套装模型名解析皮肤编号（g_character_lea_suit_14 → 14）
function playerSuitNo(p: any): number {
  const W = typeof WARDROBE !== "undefined" ? WARDROBE : window.WARDROBE;
  if (!W || !p || !p.clothes) return 0;
  for (const id of p.clothes) {
    const c = W.clothes[id];
    if (!c || c[0] !== 7 || !c[2]) continue;
    const m = /_suit_(\d+)/.exec(c[2]);
    if (m) return +m[1];
  }
  return 0;
}
function bagNow(p: any): any {
  if (p._bag && p._bagT === time) return p._bag;
  const inv = p.inventory || [],
    j = currentPoint(inv, time);
  const current = inv[j] || [0, -1, ...(inv[0]?.slice(2) || []).map(() => 0)];
  const items = current.slice(2).map((e: any) => getGear(e, time, p));
  const slot = current[1],
    held = items[slot],
    id = held?.id;
  const gun = [10205, 10282, 400005].includes(id);
  let equipped = j;
  while (
    equipped > 0 &&
    inv[equipped][0] > time - 1300 &&
    inv[equipped - 1][2 + inv[equipped - 1][1]] === held?.e
  )
    equipped--;
  const since = held ? time - inv[equipped][0] : Infinity;
  const draw = since < 650 && equipped > 1;
  let shotAge = Infinity,
    reloadAge = Infinity;
  if (gun && held.ammo) {
    // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
    const rounds = game.equipment[held.e][3];
    const index = currentPoint(rounds, time);
    const age = time - held.ammo[0];
    if (index > 0 && age <= since && age < 1100 && held.ammo[2] === rounds[index - 1][2]) {
      const delta = held.ammo[1] - rounds[index - 1][1];
      if (delta < 0) shotAge = age;
      if (delta > 0) reloadAge = age;
    }
  }
  const shot = shotAge < 600,
    reload = reloadAge < 860 && reloadAge < shotAge;
  const recoil = shot ? Math.exp(-shotAge / 125) * (1 - Math.exp(-shotAge / 13)) : 0;
  const dip = reload ? Math.sin((Math.PI * reloadAge) / 860) : draw ? 1 - smoothRange(since, 0, 510) : 0;
  // 上一次开火距现在的间隔（判断转轮手枪快速连射）
  let prevShotDt = Infinity;
  if (gun) {
    // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
    const rounds = game.equipment[held.e]?.[3] || [];
    const ri = currentPoint(rounds, time);
    for (let k = ri - 1; k > 0; k--) {
      if (rounds[k][1] < rounds[k - 1][1]) { prevShotDt = time - rounds[k][0]; break; }
    }
  }
  const actions = p.actions || [];
  let i = currentPoint(actions, time + 280);
  // 在 650ms 窗口内向前找匹配的近战攻击动作，避免被同时间段的枪械/道具动作挡住
  while (i >= 0 && actions[i][0] > time - 650 && !isAttackEvent(actions[i], held, gun)) i--;
  const event = i >= 0 ? actions[i] : null,
    dt = event ? time - event[0] : Infinity;
  const strike = !!(held && !gun && event && isAttackEvent(event, held, gun) && dt < 600 && dt <= since);
  const strikeV = strike ? event[3] | 0 : 0;
  // 最近一次近战攻击（长窗口，用于长鞭蓄力/收招、长枪舞花枪 5/6 系列），以及它与上一次攻击的间隔
  let lastStrikeDt = Infinity,
    prevStrikeDt = Infinity,
    lastStrikeSeq = -1,
    lastStrikeV = 0;
  if (held && !gun) {
    let k = currentPoint(actions, time + 280);
    while (k >= 0 && actions[k][0] > time - 5200 && !isAttackEvent(actions[k], held, gun)) k--;
    if (k >= 0 && isAttackEvent(actions[k], held, gun)) {
      lastStrikeDt = time - actions[k][0];
      lastStrikeSeq = k;
      lastStrikeV = actions[k][3] | 0;
      for (let m = k - 1; m >= 0 && actions[k][0] - actions[m][0] < 6000; m--) {
        if (isAttackEvent(actions[m], held, gun)) { prevStrikeDt = actions[k][0] - actions[m][0]; break; }
      }
    }
  }
  // 黄牛能量饮料的“摇一摇”状态（uses 第 3 字段为 3）
  let shake = false,
    shakeAge = 0;
  if (id === 10095) {
    // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
    const uses = game.equipment[held.e]?.[2];
    if (uses && uses.length) {
      const ui = currentPoint(uses, time);
      if (ui >= 0 && uses[ui][2] === 3) { shake = true; shakeAge = time - uses[ui][0]; }
    }
  }
  const jetpack = items.some((it: any) => it && it.id === 10188);
  // 长枪冲刺（SpearDash 232=1）/ 琵琶蓄力（PipaCharge 382=[当前, 满值]）
  let spearDash = false,
    dashAge = Infinity,
    dashSeq = 0;
  const sd232 = p.extra && p.extra[232];
  if (sd232 && sd232.length) {
    const si = currentPoint(sd232, time);
    if (si >= 0 && +sd232[si][1] === 1) {
      spearDash = true;
      dashAge = time - sd232[si][0];
      // 第几段冲刺（数 0→1 的次数，用于奇偶交替 Attack_3 / Attack_4）
      for (let k = 0; k <= si; k++) if (+sd232[k][1] === 1 && (k === 0 || +sd232[k - 1][1] !== 1)) dashSeq++;
    }
  }
  let pipaChargeOn = false,
    chargeAge = Infinity,
    pipaReleaseAge = Infinity;
  const pc382 = p.extra && p.extra[382];
  if (pc382 && pc382.length) {
    const pi = currentPoint(pc382, time);
    if (pi >= 0) {
      const on382 = (k: number) => +pc382[k][1] < +pc382[k][2];
      if (on382(pi)) {
        pipaChargeOn = true;
        // 382 会周期性重发相同的值，向前找到本段 on 的起点，避免 chargeAge 被重复行重置
        let ck = pi;
        while (ck > 0 && on382(ck - 1)) ck--;
        chargeAge = time - pc382[ck][0];
      } else {
        // extra[382] 从 on(当前<满值) → off(当前>=满值)：记录释放后的年龄，供 Skill_1c 400ms 窗口使用
        let ck = pi;
        while (ck > 0 && !on382(ck - 1)) ck--;
        if (ck > 0 && on382(ck - 1)) pipaReleaseAge = time - pc382[ck][0];
      }
    }
  }
  // 伞展开（防御/浮空）状态：extra[284]（Floating）= [t, 1=展开/0=收拢, …]
  let floating = false,
    floatAge = Infinity;
  const fl284 = p.extra && p.extra[284];
  if (fl284 && fl284.length) {
    const fi = currentPoint(fl284, time);
    if (fi >= 0) {
      floating = +fl284[fi][1] === 1;
      floatAge = time - fl284[fi][0];
    }
  }
  const drink = id === 10095 && held.uses?.[2] === 1;
  let drinkAge = 0;
  if (drink) {
    // @ts-ignore game 声明在 render.ts，未标注前按 any 使用
    const uses = game.equipment[held.e][2];
    let n = currentPoint(uses, time);
    while (n > 0 && uses[n - 1][2] === 1) n--;
    drinkAge = time - uses[n][0];
  }
  const swing = strike ? Math.sin(clamp((dt + 280) / 880, 0, 1) * Math.PI) : 0;
  const out = {
    slot,
    items,
    held,
    gun,
    dt,
    strike,
    strikeV,
    swing,
    seq: i,
    lastStrikeSeq,
    lastStrikeV,
    dashSeq,
    drink,
    drinkAge,
    draw,
    since,
    shot,
    shotAge,
    reload,
    reloadAge,
    reloadLong: reloadAge < 7100 && reloadAge < shotAge,
    prevShotDt,
    lastStrikeDt,
    prevStrikeDt,
    shake,
    shakeAge,
    jetpack,
    role: p.role,
    suit: playerSuitNo(p),
    recoil,
    dip,
    floating,
    floatAge,
    spearDash,
    dashAge,
    pipaChargeOn,
    chargeAge,
    pipaReleaseAge,
  };
  p._bag = out;
  p._bagT = time;
  return out;
}
// 伞模型一个文件里同时含「展开 / 收拢」两套网格（各皮肤模型皆如此）。
// open/close 是 part 索引（对应 shapeParts 顺序）；未列出的 part（onground 地面版 / 展示台）保持隐藏。
// 来自游戏原始网格名：Mod_Item_Umbrella_1（展开）/ Mod_Item_Umbrella_1_1（收拢）等。
const UMBRELLA_PARTS: Record<string, any> = {
  g_item_umbrella_1: { n: 2, open: [1], close: [0] },
  // 1=_1_skill(重复) 3=_1_onground 都不显示
  g_item_umbrella_2_low: { n: 4, open: [2], close: [0] },
  g_item_umbrella_3_low: { n: 2, open: [0], close: [1] },
  // body/eyes/mouth 是伞柄常显件；0=展开主件 7=展开装饰 8=收拢主件；2/11/12/15 是 onground 变体
  g_item_umbrella_4_low: {
    n: 24,
    open: [0, 7],
    close: [8],
    common: [1, 3, 4, 5, 6, 9, 10, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23],
  },
  // 0/1/2/5 是 onground / 远处展示台；4+7=展开，6+3=收拢
  g_item_umbrella_5_low: { n: 8, open: [4, 7], close: [6, 3] },
  // 2 是 onground；展开=0,4,5,7,8；收拢=*_skill 1,3,6,9,10
  g_item_umbrella_7_low: { n: 11, open: [0, 4, 5, 7, 8], close: [1, 3, 6, 9, 10] },
};
// 伞皮肤专属动作：物品皮肤 id → Ani_Item_Umbrella_<n>_* / Ani_Item_Umbrellaclose_<n>_* 的数字
// 5406001=伞2（展开+收拢全套） 5406003=伞4（仅收拢 1a/2a/3 长动作） 5406004=伞5（展开+收拢全套）；3/7 无专属动作
const UMBRELLA_SKIN: Record<string, string> = { 5406001: "2", 5406003: "4", 5406004: "5" };
function umbrellaSkinName(held: any, name: string): string {
  if (!name || !held || held.id !== 10248) return name;
  const k = UMBRELLA_SKIN[held.skin];
  if (!k) return name;
  let repl = "";
  if (name.startsWith("Ani_Item_Umbrella_1_")) repl = "Ani_Item_Umbrella_" + k + "_" + name.slice("Ani_Item_Umbrella_1_".length);
  else if (name.startsWith("Ani_Item_Umbrellaclose_1_")) repl = "Ani_Item_Umbrellaclose_" + k + "_" + name.slice("Ani_Item_Umbrellaclose_1_".length);
  else return name;
  return repl && MOTION[repl] ? repl : name;
}
function applyUmbrellaMeshState(group: any, model: string, floating: boolean): void {
  const spec = UMBRELLA_PARTS[model];
  if (!spec || !group || !group.children) return;
  const holder = group.children[0];
  if (!holder || !holder.children || holder.children.length !== spec.n) return;
  const keep = floating ? spec.open : spec.close;
  const common = spec.common || [];
  for (let i = 0; i < spec.n; i++) holder.children[i].visible = common.includes(i) || keep.includes(i);
}
// 道具对应的第三人称持握/移动动作片段（来自游戏 Ani_F_* 动画节点）
const SPEAR_RUN_DIR = ["FF", "FR", "RR", "BR", "BB", "BL", "LL", "FL"];
function holdClip(id: any, gun: any, moving: boolean, pace: any, m: any): string {
  if (gun) {
    if (id === 400005) return moving ? "ShotGun_RunHold_1" : "ShotGun_IdleHold_1";
    return moving ? (pace === "Run" ? "Gun_Nagan_RunHold_1" : "Gun_Nagan_WalkHold_1") : "Gun_Nagan_IdleHold_1";
  }
  switch (id) {
    case 10215:
      return moving ? (pace === "Run" ? "Whip_Run_1" : "Whip_Walk_1") : "Whip_Idle_1";
    case 10214:
      return moving ? "WoodSword_RunHold_1" : "WoodSword_Idle_1";
    case 10095:
      return "Can_RunHold_1";
    case 10164:
      return moving ? "Female_Radio_Run_1" : "Female_Radio_Idle_1";
    case 10208:
      return moving ? "Bag_3_SprintIdle_1" : "Bag_3_IdleHold_1";
    case 10209:
      return moving ? "Bag_1_SprintIdle_1" : "Bag_1_IdleHold_1";
    case 10188:
      // 喷气背包拿在手上（选中时）：用空手动作（Bag_1_* 是额外背包 10209 的动作，别混用）
      return "";
    case 10217: {
      // 长枪：游戏原版 Ani_F_Item_Spear_*（待机 / 8 向跑动 / 冲刺）
      if (!moving) return "Item_Spear_Idle_1";
      if (m && m.sprint) return "Item_Spear_Sprint_FF_1";
      const d = m ? ((Math.round(m.sector || 0) % 8) + 8) % 8 : 0;
      return "Item_Spear_Run_" + SPEAR_RUN_DIR[d] + "_1";
    }
    case 10248:
      // 伞（收起）：游戏原版 Ani_Item_Umbrellaclose_1_*（待机 / 跑动）
      return moving ? "Ani_Item_Umbrellaclose_1_Run_1" : "Ani_Item_Umbrellaclose_1_Idle_1";
    case 10281:
      // 琵琶：游戏原版 Ani_F_pipa_*（静止 = 弹奏 Play_1 / 跑动 RunHold / 蓄力 Skill_1a/1b / 释放 1c）
      return moving ? "pipa_RunHold" : "pipa_Play_1";
    case 10269:
      // 应急针：游戏原版 Ani_Item_Needle_Idle_1
      return "Ani_Item_Needle_Idle_1";
    default:
      return "";
  }
}
function poseInfo(m: any, bag: any): any {
  // 手动覆盖的动作整段生效，不再叠加持握/开火等派生片段
  if (m.override) return { values: m.values, gun: bag.gun, label: m.label, name: m.name, castW: 0 };
  if (m._pose && m._poseBag === bag) return m._pose;
  const id = bag.held?.id,
    gun = bag.gun,
    moving = m.moving;
  const ubSkin = id === 10248 && bag.held ? UMBRELLA_SKIN[bag.held.skin] || "" : "";
  let name = "",
    label = m.label,
    ms = time,
    loop = true;
  name = holdClip(id, gun, moving, m.pace, m);
  if (id === 10248) {
    // 伞：展开（防御/浮空，Floating 284=1）与收拢两套原版动作 + 开合过渡
    if (bag.floatAge >= 0 && bag.floatAge < 320) {
      name = bag.floating ? "Ani_Item_Umbrella_1_Idletoopen_1" : "Ani_Item_Umbrella_1_Idletoclose_1";
    } else if (bag.floating) {
      name = moving ? "Ani_Item_Umbrella_1_Run_1" : m.airborne ? "Ani_Item_Umbrella_1_Float_Idle_1" : "Ani_Item_Umbrella_1_Idle_1";
    }
  }
  if (id === 10248) name = umbrellaSkinName(bag.held, name);
  const base = name ? sampleClip(name, time) : m.values;
  let weight = 0;
  // 切道具（拔出）动作优先于技能动作：切道具会打断正在进行的技能施放动作
  const drawing = bag.draw && (gun || id === 10214 || id === 10215 || id === 10164 || id === 10208 || id === 10209 || id === 10217 || id === 10248 || id === 10281 || id === 10269 || id === 10095);
  let casting = false;
  if (drawing) {
    name = gun
      ? "Gun_Nagan_TakeOut_1"
      : id === 10214
        ? "WoodSword_TakeOut_1"
        : id === 10164
          ? "Female_Radio_TakeOut_1"
          : id === 10208
            ? "Bag_3_TakeOut_1"
            : id === 10209
              ? "Bag_1_TakeOut_1"
              : id === 10215
                ? "Whip_PutOut_1"
                : id === 10217
                  ? "Item_Spear_TakeOut_1"
                  : id === 10248
                    ? "Ani_Item_Umbrellaclose_1_TakeOut_1a"
                    : id === 10281
                      ? "pipa_TakeOut"
                      : id === 10269
                        ? "Ani_Item_Needle_Idle_1"
                : "Dagger_TakeOut_1";
    label = "拔出";
    ms = bag.since;
    loop = false;
    weight = 1 - smoothRange(ms, 420, 650);
  } else if (m.cast) {
    const ca = m.cast;
    casting = true;
    name = ca.key;
    label = ca.name + (ca.tag ? " · " + ca.tag.name : "");
    ms = ca.age;
    loop = false;
    weight = smoothRange(ca.age, 0, 90) * (1 - smoothRange(ca.age, ca.dur - 260, ca.dur));
  } else if (id === 10217 && bag.spearDash) {
    // 长枪冲刺（SpearDash 232=1）：按冲刺段序号（dashSeq）奇偶交替 Attack_3（突刺）/ Attack_4（冲刺后撤），无 dashSeq 时退回 seq
    const odd = ((((bag.dashSeq || bag.seq) % 2) + 2) % 2) === 1;
    name = odd ? "Item_Spear_Attack_4" : "Item_Spear_Attack_3";
    ms = Math.min(bag.dashAge, 2333);
    loop = false;
    label = odd ? "冲刺后撤" : "突刺冲刺";
    weight = smoothRange(ms, 0, 90) * (1 - smoothRange(ms, 2100, 2333));
  } else if (id === 10217 && bag.lastStrikeSeq >= 0 && bag.lastStrikeV === 2 && bag.lastStrikeDt < 5000) {
    // 长枪蓄力舞花枪（攻击事件 v1=2 的重击/蓄力释放）：5/6 两套按攻击事件序号奇偶交替，a→b→c→d 按时间推进
    const S = ((bag.lastStrikeSeq % 2) + 2) % 2 === 0 ? "5" : "6";
    const b = S === "6" ? [833, 1866, 4166, 4966] : [833, 1833, 4133, 4933];
    const t = Math.max(0, bag.lastStrikeDt + 280);
    if (t < b[0]) { name = "Item_Spear_Attack_" + S + "a"; ms = t; }
    else if (t < b[1]) { name = "Item_Spear_Attack_" + S + "b"; ms = t - b[0]; }
    else if (t < b[2]) { name = "Item_Spear_Attack_" + S + "c"; ms = t - b[1]; }
    else { name = "Item_Spear_Attack_" + S + "d"; ms = t - b[2]; }
    loop = false;
    label = "舞花枪";
    weight = smoothRange(t, 0, 90) * (1 - smoothRange(t, b[3], b[3] + 200));
  } else if (id === 10281 && bag.pipaReleaseAge < 400) {
    // 琵琶蓄力释放（extra[382] 从 on→off 后 400ms 内）：pipa_Skill_1c
    name = "pipa_Skill_1c";
    ms = bag.pipaReleaseAge;
    loop = false;
    label = "释放";
    weight = 1 - smoothRange(ms, 260, 400);
  } else if (id === 10248 && ubSkin === "4" && !bag.floating && bag.lastStrikeSeq >= 0 && bag.lastStrikeDt < 2067) {
    // 伞4 皮肤收拢攻击：1a/2a 本身是完整长动作（2.033s / 2.067s，没有 b 段），按 lastStrikeSeq 奇偶选 1a/2a
    const first = ((bag.lastStrikeSeq % 2) + 2) % 2 === 0;
    name = "Ani_Item_Umbrellaclose_4_Attack_" + (first ? "1a" : "2a");
    const t = Math.max(0, bag.lastStrikeDt + 280);
    ms = t;
    loop = false;
    label = "挥击";
    weight = smoothRange(t, 0, 85) * (1 - smoothRange(t, (first ? 2033 : 2067) - 140, (first ? 2033 : 2067) - 10));
  } else if (id === 10214 && bag.lastStrikeV === 2 && bag.lastStrikeDt < 1600) {
    // 桃木剑蓄力攻击（攻击事件 v1=2 重击）：ChargedAttack_1a → 1b → 1c（0.3s / 0.733s / 0.567s）
    const t = Math.max(0, bag.lastStrikeDt + 280);
    if (t < 300) { name = "WoodSword_ChargedAttack_1a"; ms = t; }
    else if (t < 1033) { name = "WoodSword_ChargedAttack_1b"; ms = t - 300; }
    else { name = "WoodSword_ChargedAttack_1c"; ms = t - 1033; }
    loop = false;
    label = "蓄力斩";
    weight = smoothRange(t, 0, 80) * (1 - smoothRange(t, 1450, 1600));
  } else if (id === 10281 && bag.pipaChargeOn) {
    // 琵琶蓄力（PipaCharge 382）：pipa_Skill_1a 起手 → pipa_Skill_1b 循环
    if (bag.chargeAge < 633) { name = "pipa_Skill_1a"; ms = bag.chargeAge; loop = false; }
    else { name = "pipa_Skill_1b"; ms = bag.chargeAge - 633; loop = true; }
    label = "蓄力";
    weight = 1;
  } else if (bag.shot) {
    if (id === 10205 && bag.prevShotDt < 450) {
      // 转轮手枪快速连射：用更短的 Non 片段
      name = "Gun_Nagan_FireNon_1";
      ms = bag.shotAge;
      loop = false;
      weight = 1 - smoothRange(ms, 110, 200);
    } else {
      name = id === 400005 ? "ShotGun_Fire_1" : id === 10205 ? "Gun_Nagan_AimShot_1" : "Gun_Nagan_Fire_1";
      ms = bag.shotAge;
      loop = false;
      weight = 1 - smoothRange(ms, 390, 600);
    }
    label = "开火";
  } else if (bag.reload || (id === 10205 && bag.reloadLong)) {
    // 换弹序列：转轮手枪 A→F 六段；霰弹枪 Open→Reloading→Close 三段
    if (id === 400005) {
      const ra = bag.reloadAge;
      if (ra < 260) { name = "ShotGun_ReloadOpen_1"; ms = ra; loop = false; }
      else if (ra < 620) { name = "ShotGun_Reloading_1"; ms = ra - 260; loop = true; }
      else { name = "ShotGun_ReloadClose_1"; ms = ra - 620; loop = false; }
      weight = 1 - smoothRange(ra, 620, 860);
    } else if (id === 10205) {
      const ra = bag.reloadAge;
      if (ra < 867) { name = "Gun_Nagan_ReloadA_1"; ms = ra; loop = false; }
      else if (ra < 1634) { name = "Gun_Nagan_ReloadB_1"; ms = ra - 867; loop = false; }
      else if (ra < 2567) { name = "Gun_Nagan_ReloadC_1"; ms = ra - 1634; loop = false; }
      else if (ra < 4000) { name = "Gun_Nagan_ReloadD_1"; ms = ra - 2567; loop = false; }
      else if (ra < 5200) { name = "Gun_Nagan_ReloadE_1"; ms = ra - 4000; loop = false; }
      else { name = "Gun_Nagan_ReloadF_1"; ms = ra - 5200; loop = false; }
      weight = smoothRange(ra, 0, 70) * (1 - smoothRange(ra, 6900, 7100));
    } else {
      name = "Gun_Nagan_ReloadA_1";
      ms = bag.reloadAge;
      loop = false;
      weight = 1 - smoothRange(bag.reloadAge, 620, 860);
    }
    label = "装弹";
  } else if (id === 10205 && bag.shotAge >= 600 && bag.shotAge < 1400) {
    // 开火后的扳击锤（为下一发准备）
    name = "Gun_Nagan_Hammer_1";
    label = "击锤";
    ms = bag.shotAge - 600;
    loop = false;
    weight = smoothRange(bag.shotAge, 600, 700) * (1 - smoothRange(bag.shotAge, 1260, 1400));
  } else if (bag.strike || (id === 10215 && bag.lastStrikeDt < (bag.prevStrikeDt > 1100 ? 2600 : 1400))) {
    const whipMs = bag.lastStrikeDt + 280;
    if (id === 10215) {
      if (bag.prevStrikeDt > 1100) {
        // 长鞭蓄力：Charge → ChargeAttack → ChargeRecycle → RecycleIdle
        if (whipMs < 280) { name = "Whip_Charge_1"; ms = whipMs; loop = false; label = "蓄力"; }
        else if (whipMs < 947) { name = "Whip_ChargeAttack_1"; ms = whipMs - 280; loop = false; label = "蓄力挥击"; }
        else if (whipMs < 1780) { name = "Whip_ChargeRecycle_1"; ms = whipMs - 947; loop = false; label = "收鞭"; }
        else { name = "Whip_ChargeRecycleIdle_1"; ms = whipMs - 1780; loop = true; label = "收鞭"; }
        weight = smoothRange(whipMs, 0, 60) * (1 - smoothRange(whipMs, 2450, 2600));
      } else if (whipMs >= 880) {
        // 三连段后的回收动作
        name = "Whip_AttackReturn" + ((bag.seq % 3) + 1) + "_1";
        ms = whipMs - 880;
        loop = false;
        label = "收鞭";
        weight = smoothRange(whipMs, 880, 940) * (1 - smoothRange(whipMs, 1280, 1400));
      } else {
        name = "Whip_Attack" + ((bag.seq % 3) + 1) + "_1";
        ms = whipMs;
        loop = false;
        label = "挥击";
        weight = smoothRange(whipMs, 0, 85) * (1 - smoothRange(whipMs, 695, 880));
      }
    } else {
      const seq = bag.seq;
      const atkMs = bag.dt + 280;
      let atkLocal = null;
      if (id === 10217) {
        // 长枪：两段普攻，每段 = a 起手 → b 续段（Ani_F_Item_Spear_Attack_1a/1b、2a/2b）
        const first = seq % 2 === 0;
        if (atkMs < 567) name = first ? "Item_Spear_Attack_1a" : "Item_Spear_Attack_2a";
        else { name = first ? "Item_Spear_Attack_1b" : "Item_Spear_Attack_2b"; atkLocal = atkMs - 567; }
      } else if (id === 10248) {
        // 伞：两段普攻，每段 = a 起手 → b 续段（1a/1b、2a/2b）；伞4 收拢长动作走上面的独立分支
        const base2 = bag.floating ? "Ani_Item_Umbrella_1" : "Ani_Item_Umbrellaclose_1";
        const first = seq % 2 === 0;
        if (atkMs < 867) name = base2 + "_Attack_" + (first ? "1a" : "2a");
        else { name = base2 + "_Attack_" + (first ? "1b" : "2b"); atkLocal = atkMs - 867; }
      } else if (id === 10281) {
        name = seq % 2 === 0 ? "pipa_Attack_1" : "pipa_Attack_2";
      } else if (id === 10214) {
        // 桃木剑普通攻击：Attack_1b / ChargedAttack_1a 按 seq 奇偶交替（蓄力重击走上面的 ChargedAttack 序列）
        name = seq % 2 === 0 ? "WoodSword_Attack_1b" : "WoodSword_ChargedAttack_1a";
      } else {
        name = seq % 2 === 0 ? "Dagger_AttackA_1" : "Dagger_AttackB_1";
      }
      label = id === 10217 ? "突刺" : "挥击";
      ms = atkLocal != null ? atkLocal : atkMs;
      loop = false;
      const clipEnd =
        id === 10217 ? (atkMs < 567 ? 567 : 1567)
          : id === 10248 ? (atkMs < 867 ? 867 : 1167)
            : id === 10214 ? (seq % 2 === 0 ? 500 : 300)
              : 880;
      weight = smoothRange(ms, 0, 85) * (1 - smoothRange(ms, clipEnd - 140, clipEnd - 10));
    }
  } else if (bag.shake) {
    name = "Can_DrinkShake_1";
    label = "摇晃";
    ms = bag.shakeAge;
    loop = false;
    weight = smoothRange(ms, 0, 90) * (1 - smoothRange(ms, 1680, 1833));
  } else if (bag.drink) {
    loop = bag.drinkAge >= 630;
    name = loop ? "Can_DrinkIdle_1" : "Can_Drink_1";
    label = "饮用";
    ms = bag.drinkAge - (loop ? 630 : 0);
    weight = smoothRange(bag.drinkAge, 0, 140);
  } else if (bag.jetpack && (m.airborne || m.landMs >= 0)) {
    // 喷气背包飞行：起跳→起飞→前进/后退/下降→落地起身
    if (m.airborne) {
      const ae = m.elapsed;
      if (m.launch && ae < 330) { name = "Jetpack_IdleToUp_1"; ms = ae; loop = false; }
      else if (ae < 1100) { name = "Jetpack_TakeOff _1"; ms = Math.max(0, ae - 330); loop = false; }
      else if (m.vy < -1.5) { name = "Jetpack_Down_1"; ms = ae; loop = true; }
      else if (m.sector > 2.5 && m.sector < 5.5 && m.moving) { name = "Jetpack_Backward_1"; ms = ae; loop = true; }
      else { name = "Jetpack_Forward_1"; ms = ae; loop = true; }
      label = "喷气飞行";
      weight = 1;
    } else {
      name = "Jetpack_LandToUp_1";
      ms = m.landMs;
      loop = false;
      label = "落地起身";
      weight = 1 - smoothRange(m.landMs, 620, 767);
    }
  }
  if (id === 10248) name = umbrellaSkinName(bag.held, name);
  const values = weight ? blend(base, sampleClip(name, ms, loop), weight) : base;
  if (label !== m.label && m.label !== "待机" && !casting) label = m.label + " · " + label;
  const out = { values, gun, label, name: name || m.name, castW: casting ? weight : 0 };
  m._pose = out;
  m._poseBag = bag;
  return out;
}

// ---------- 动作切换 API（AI / 插件调用）：window.CZR_ANIM ----------
// play(clipName, {loop}) 让当前选中角色强制播放 AVATAR_POSES/MOTION 里的任意片段；stop()/play("auto") 恢复自动推断动作
let animOverride: any = null;
function animOverrideActive(): boolean {
  return !!(animOverride && animOverride.p && animOverride.p === active);
}
function animSetOverride(name: any, opts?: any): boolean {
  if (!active) return false;
  if (name == null || name === "auto" || name === "off" || name === "") return animClearOverride();
  if (!MOTION[name]) return false;
  animOverride = { p: active, name: String(name), start: performance.now(), loop: !(opts && opts.loop === false) };
  if (active.state) active.state.motion = null; // 清掉本帧动作缓存，下一帧立即生效
  dirty = true;
  return true;
}
function animClearOverride(): boolean {
  animOverride = null;
  if (active && active.state) active.state.motion = null;
  dirty = true;
  return true;
}
window.CZR_ANIM = {
  play: (name: any, opts?: any): boolean => animSetOverride(name, opts),
  stop: (): boolean => animClearOverride(),
  list: (): string[] => Object.keys((window.AVATAR_POSES && window.AVATAR_POSES.clips) || window.MOTION || {}),
  current: (): string | null => {
    if (animOverrideActive()) return animOverride.name;
    const m = active && active.state && active.state.motion;
    return m && m.name ? m.name : null;
  },
  loop: (on: any): void => {
    if (animOverride) animOverride.loop = on !== false;
    dirty = true;
  },
};
