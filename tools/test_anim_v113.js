// v11.3 动作接入测试：长鞭蓄力/回收、转轮换弹/击锤、喷气背包、饮料摇晃、皮肤 suit 覆盖
// 用法: node tools/test_anim_v113.js
const fs = require("fs"), vm = require("vm"), path = require("path");
const root = path.dirname(__dirname);
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const sandbox = { console, Math, JSON, Date, setTimeout, clearTimeout, performance: { now: () => 0 } };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.document = { readyState: "complete", getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, createElement: () => ({ style: {}, append() {}, addEventListener() {}, classList: { toggle() {} } }) };
sandbox.localStorage = { getItem: () => null, setItem() {} };
sandbox.T = { Quaternion: { slerpFlat(out, o, a, ao, b, bo, t) { for (let i = 0; i < 4; i++) out[o + i] = a[ao + i] + (b[bo + i] - a[ao + i]) * t; } } };
vm.createContext(sandbox);
for (const f of ["/assets/3d/data/wardrobe.js", "/assets/3d/data/motions.js", "/assets/3d/data/5524527323743.js"])
  vm.runInContext(fs.readFileSync(root + f, "utf8"), sandbox);
sandbox.game = sandbox.REPLAY;
sandbox.clamp = (x, l, h) => Math.max(l, Math.min(h, x));
sandbox.currentPoint = (arr, t) => {
  if (!arr || !arr.length) return -1;
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m][0] <= t) lo = m; else hi = m - 1; }
  return lo;
};
sandbox.atTime = (ar, t = sandbox.time) => (ar && ar.length ? ar[sandbox.currentPoint(ar, t)] : null);
sandbox.getGear = (e, t = sandbox.time, p = null) => {
  if (!e) return null;
  const eq = sandbox.game.equipment && sandbox.game.equipment[e];
  if (!eq) return null;
  const id = eq[0], it = sandbox.WARDROBE.items[id] || ["物品 " + id, ""];
  let model = it[1], skin = 0;
  if (p && p.outfit && sandbox.WARDROBE.skins) {
    for (const s in sandbox.WARDROBE.skins) {
      const row = sandbox.WARDROBE.skins[s];
      if (row && row[0] === id && p.outfit[row[1]] === +s) { model = row[2]; skin = +s; break; }
    }
  }
  return { e, id, skin, name: it[0], model, uses: sandbox.atTime(eq[2]), ammo: sandbox.atTime(eq[3]), reserve: sandbox.atTime(eq[4]) };
};
sandbox.time = 0;
vm.runInContext(fs.readFileSync(root + "/assets/3d/animation.js", "utf8"), sandbox);
// 伪 motion / bag，直接驱动 poseInfo
const idle = sandbox.MOTION.St_Idle_1[0];
const M = (o = {}) => Object.assign({ values: idle, label: "待机", moving: false, pace: "Walk", name: "St_Idle_1", cast: null, airborne: false, landMs: -1, elapsed: 0, vy: 0, sector: 0, speed: 0 }, o);
const B = (o = {}) => Object.assign({ held: null, gun: false, items: [], draw: false, since: Infinity, shot: false, shotAge: Infinity, reload: false, reloadAge: Infinity, reloadLong: false, strike: false, dt: Infinity, seq: 0, prevShotDt: Infinity, lastStrikeDt: Infinity, prevStrikeDt: Infinity, shake: false, shakeAge: 0, jetpack: false, drink: false, drinkAge: 0, recoil: 0, dip: 0 }, o);
const pose = (m, b) => sandbox.poseInfo(m, b);

// 1) 长鞭蓄力 / 连段回收（真实片段）
let r = pose(M(), B({ held: { id: 10215 }, strike: true, lastStrikeDt: -280, prevStrikeDt: Infinity }));
ok(r.name === "Whip_Charge_1", "长鞭首次攻击 -280ms → Whip_Charge_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, strike: true, lastStrikeDt: 0, prevStrikeDt: Infinity }));
ok(r.name === "Whip_ChargeAttack_1", "长鞭攻击瞬间 → Whip_ChargeAttack_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, lastStrikeDt: 700, prevStrikeDt: Infinity }));
ok(r.name === "Whip_ChargeRecycle_1", "长鞭攻击后 700ms → Whip_ChargeRecycle_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, lastStrikeDt: 1600, prevStrikeDt: Infinity }));
ok(r.name === "Whip_ChargeRecycleIdle_1", "长鞭攻击后 1600ms → Whip_ChargeRecycleIdle_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, strike: true, lastStrikeDt: 0, prevStrikeDt: 300, seq: 1 }));
ok(r.name === "Whip_Attack2_1", "长鞭连段第二次 → Whip_Attack2_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, lastStrikeDt: 700, prevStrikeDt: 300, seq: 1 }));
ok(r.name === "Whip_AttackReturn2_1", "长鞭连段后 700ms → Whip_AttackReturn2_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10215 }, draw: true, since: 100 }));
ok(r.name === "Whip_PutOut_1", "长鞭切出 → Whip_PutOut_1 (实际 " + r.name + ")");

// 2) 转轮手枪 AimShot / 连射 Non / 击锤 / 换弹 A-F
r = pose(M(), B({ held: { id: 10205 }, gun: true, shot: true, shotAge: 50 }));
ok(r.name === "Gun_Nagan_AimShot_1", "转轮手枪普通开火 → Gun_Nagan_AimShot_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10205 }, gun: true, shot: true, shotAge: 50, prevShotDt: 300 }));
ok(r.name === "Gun_Nagan_FireNon_1", "转轮手枪快速连射 → Gun_Nagan_FireNon_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10205 }, gun: true, shotAge: 800, reload: false, reloadLong: false }));
ok(r.name === "Gun_Nagan_Hammer_1", "转轮手枪开火后 800ms → Gun_Nagan_Hammer_1 (实际 " + r.name + ")");
for (const [age, name] of [[100, "Gun_Nagan_ReloadA_1"], [1000, "Gun_Nagan_ReloadB_1"], [1800, "Gun_Nagan_ReloadC_1"], [3000, "Gun_Nagan_ReloadD_1"], [4500, "Gun_Nagan_ReloadE_1"], [5600, "Gun_Nagan_ReloadF_1"]]) {
  r = pose(M(), B({ held: { id: 10205 }, gun: true, reload: age < 860, reloadLong: true, reloadAge: age }));
  ok(r.name === name, "转轮换弹 " + age + "ms → " + name + " (实际 " + r.name + ")");
}

// 3) 喷气背包 6 段
r = pose(M({ airborne: true, launch: true, elapsed: 200, vy: 4, moving: true }), B({ jetpack: true }));
ok(r.name === "Jetpack_IdleToUp_1", "喷气起飞 200ms → Jetpack_IdleToUp_1 (实际 " + r.name + ")");
r = pose(M({ airborne: true, elapsed: 700, vy: 3, moving: true }), B({ jetpack: true }));
ok(r.name === "Jetpack_TakeOff _1", "喷气起飞 700ms → Jetpack_TakeOff _1 (实际 " + r.name + ")");
r = pose(M({ airborne: true, elapsed: 1500, vy: -4, moving: true }), B({ jetpack: true }));
ok(r.name === "Jetpack_Down_1", "喷气下降 → Jetpack_Down_1 (实际 " + r.name + ")");
r = pose(M({ airborne: true, elapsed: 1500, vy: 2, moving: true, sector: 4 }), B({ jetpack: true }));
ok(r.name === "Jetpack_Backward_1", "喷气后退 → Jetpack_Backward_1 (实际 " + r.name + ")");
r = pose(M({ airborne: true, elapsed: 1500, vy: 2, moving: true, sector: 0 }), B({ jetpack: true }));
ok(r.name === "Jetpack_Forward_1", "喷气前进 → Jetpack_Forward_1 (实际 " + r.name + ")");
r = pose(M({ airborne: false, landMs: 100 }), B({ jetpack: true }));
ok(r.name === "Jetpack_LandToUp_1", "喷气落地 → Jetpack_LandToUp_1 (实际 " + r.name + ")");
// 无喷气背包不触发
r = pose(M({ airborne: true, elapsed: 1500, vy: 2, moving: true }), B({ jetpack: false }));
ok(r.name !== "Jetpack_Forward_1", "无喷气背包不播喷气动作 (实际 " + r.name + ")");

// 4) 饮料摇晃 / Bag_1 / 额外背包
r = pose(M(), B({ held: { id: 10095 }, shake: true, shakeAge: 300 }));
ok(r.name === "Can_DrinkShake_1", "饮料状态 3 → Can_DrinkShake_1 (实际 " + r.name + ")");
r = pose(M(), B({ held: { id: 10209 } }));
ok(r.name === "Bag_1_IdleHold_1", "10209 额外的背包持握 → Bag_1_IdleHold_1 (实际 " + r.name + ")");
r = pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10209 } }));
ok(r.name === "Bag_1_SprintIdle_1", "10209 移动 → Bag_1_SprintIdle_1 (实际 " + r.name + ")");

// 5) 真实样片：bagNow 新字段（长鞭事件间隔、饮料 shake）
{
  const p = sandbox.game.players.find((x) => x.e === 104865);
  sandbox.time = 691413; // 104865 第一次长鞭攻击（间隔 Infinity）
  const b = sandbox.bagNow(p);
  ok(b.held && b.held.id === 10215, "样片 691413 持有长鞭");
  ok(b.prevStrikeDt === Infinity || b.prevStrikeDt > 1100, "长鞭首次攻击 prevStrikeDt > 1100 (实际 " + b.prevStrikeDt + ")");
  ok(b.lastStrikeDt <= 300, "长鞭 lastStrikeDt 命中窗口 (实际 " + b.lastStrikeDt + ")");
  const r0 = pose(M({ airborne: false }), b);
  ok(r0.name.startsWith("Whip_"), "样片长鞭攻击时刻进入 Whip 动作 (实际 " + r0.name + ")");
}
{
  sandbox.time = 14400; // 104844 饮料 uses 14371,100,3
  const pl = sandbox.game.players.find((x) => x.e === 104844);
  const b = sandbox.bagNow(pl);
  if (b.held && b.held.id === 10095) {
    ok(b.shake === true && b.shakeAge > 0, "样片饮料 uses=3 段 shake 生效 (age " + b.shakeAge + ")");
    const r1 = pose(M(), b);
    ok(r1.name === "Can_DrinkShake_1", "样片饮料摇晃动作 Can_DrinkShake_1 (实际 " + r1.name + ")");
  } else ok(false, "样片 104844 t=14400 应手持 10095，实际 " + (b.held && b.held.id));
}

// 6) 皮肤 suit 覆盖（skills.js）
vm.runInContext(fs.readFileSync(root + "/assets/3d/skills.js", "utf8"), sandbox);
const cast = (role, clothes, skillId) => sandbox.CZR_SKILL_CAST({ role, clothes, extra: { 149: [[10000, 1, 0]] }, skills: [{ e: 1, skillId, cd: [[10000, 30000, 30000]], st: [], rate: 100 }], inventory: [] }, 10100);
ok((cast(11, [20006113], 34) || {}).key === "Lea_Suit14_Smelting_1c", "兰 suit14 → Lea_Suit14_Smelting_1c (实际 " + ((cast(11, [20006113], 34) || {}).key) + ")");
ok((cast(11, [20000432], 34) || {}).key === "Lea_Skill_Smelting_1c", "兰 suit5 无覆盖 → Lea_Skill_Smelting_1c (实际 " + ((cast(11, [20000432], 34) || {}).key) + ")");
ok((cast(3, [20000411], 7) || {}).key === "Scott_Skill_1", "零 suit17 → Scott_Skill_1 (实际 " + ((cast(3, [20000411], 7) || {}).key) + ")");
ok((cast(3, [20000507], 7) || {}).key === "Scott_Suit20_Skill_1", "零 suit20 → Scott_Suit20_Skill_1 (实际 " + ((cast(3, [20000507], 7) || {}).key) + ")");
ok((cast(3, [20006110], 7) || {}).key === "Scott_Suit21_Skill_1", "零 suit21 → Scott_Suit21_Skill_1 (实际 " + ((cast(3, [20006110], 7) || {}).key) + ")");
ok((cast(6, [20006104], 16) || {}).key === "Augur_Suit21_Attack_01", "薇薇安 suit21 → Augur_Suit21_Attack_01 (实际 " + ((cast(6, [20006104], 16) || {}).key) + ")");
ok((cast(5, [20000564], 13) || {}).key === "Xiaoyao_PerfectDodge_1", "逍遥 suit12 → Xiaoyao_PerfectDodge_1 (实际 " + ((cast(5, [20000564], 13) || {}).key) + ")");
ok((cast(12, [], 37) || {}).key === "Cutie_Skill_Backtracking_1", "小满无皮肤 → Cutie_Skill_Backtracking_1 (实际 " + ((cast(12, [], 37) || {}).key) + ")");

// 7) 伞展开/收拢模型网格切换（UMBRELLA_PARTS + applyUmbrellaMeshState）
{
  const ug = (n) => ({ children: [{ children: Array.from({ length: n }, () => ({ visible: true })) }] });
  let f = ug(2);
  sandbox.applyUmbrellaMeshState(f, "g_item_umbrella_1", false);
  ok(f.children[0].children[0].visible === true && f.children[0].children[1].visible === false, "伞1 收起 → 收拢网格(0)可见 / 展开网格(1)隐藏");
  sandbox.applyUmbrellaMeshState(f, "g_item_umbrella_1", true);
  ok(f.children[0].children[0].visible === false && f.children[0].children[1].visible === true, "伞1 展开 → 展开网格(1)可见 / 收拢网格(0)隐藏");
  f = ug(8);
  sandbox.applyUmbrellaMeshState(f, "g_item_umbrella_5_low", false);
  const vis5c = f.children[0].children.map((c) => c.visible);
  ok(vis5c.join(",") === "false,false,false,true,false,false,true,false", "伞5 收起 → 3,6 可见，展示台/onground 隐藏 (" + vis5c.join(",") + ")");
  sandbox.applyUmbrellaMeshState(f, "g_item_umbrella_5_low", true);
  const vis5o = f.children[0].children.map((c) => c.visible);
  ok(vis5o.join(",") === "false,false,false,false,true,false,false,true", "伞5 展开 → 4,7 可见 (" + vis5o.join(",") + ")");
  // 每个伞模型的分组 part 数必须与该模型文件实际 part 数一致，open/close 都合法
  let allOk = true;
  const UP = vm.runInContext("UMBRELLA_PARTS", sandbox);
  for (const mn of Object.keys(UP)) {
    const mc = { REPLAY_MODELS: {} };
    vm.runInNewContext(fs.readFileSync(root + "/assets/3d/data/models/" + mn + ".js", "utf8"), mc);
    const sp = UP[mn];
    const realN = mc.REPLAY_MODELS[mn].parts.length;
    const all = [...sp.open, ...sp.close, ...(sp.common || [])];
    const inRange = all.every((i) => i >= 0 && i < sp.n);
    const overlap = sp.open.some((i) => sp.close.includes(i)) || all.some((i, k) => all.indexOf(i) !== k);
    if (sp.n !== realN || !inRange || overlap) { allOk = false; console.log("  bad", mn, "spec", sp.n, "real", realN, "inRange", inRange, "overlap", overlap); }
  }
  ok(allOk, "6 个伞模型分组 part 数与模型文件一致，open/close 无重叠越界");
}

// 8) 长枪：冲刺 Attack_3/4 奇偶交替 + 蓄力舞花枪 5/6 系列（时间推进 a→b→c→d）
{
  for (const n of ["Item_Spear_Attack_5a","Item_Spear_Attack_5b","Item_Spear_Attack_5c","Item_Spear_Attack_5d","Item_Spear_Attack_6a","Item_Spear_Attack_6b","Item_Spear_Attack_6c","Item_Spear_Attack_6d"]) {
    ok(!!sandbox.MOTION[n] && sandbox.MOTION[n].length > 10, "MOTION 含 " + n + " (" + (sandbox.MOTION[n] ? sandbox.MOTION[n].length : 0) + " 帧)");
  }
  let r1 = pose(M(), B({ held: { id: 10217 }, spearDash: true, dashAge: 300, dashSeq: 1 }));
  ok(r1.name === "Item_Spear_Attack_4", "长枪冲刺 dashSeq=1(奇) → Attack_4 (实际 " + r1.name + ")");
  r1 = pose(M(), B({ held: { id: 10217 }, spearDash: true, dashAge: 300, dashSeq: 2 }));
  ok(r1.name === "Item_Spear_Attack_3", "长枪冲刺 dashSeq=2(偶) → Attack_3 (实际 " + r1.name + ")");
  r1 = pose(M(), B({ held: { id: 10217 }, spearDash: true, dashAge: 300, seq: 1 }));
  ok(r1.name === "Item_Spear_Attack_4", "长枪冲刺无 dashSeq 退回 seq=1 → Attack_4 (实际 " + r1.name + ")");
  // 舞花枪 5 系列（lastStrikeSeq 偶）
  const W = (dt, seq) => pose(M(), B({ held: { id: 10217 }, lastStrikeSeq: seq, lastStrikeV: 2, lastStrikeDt: dt }));
  ok(W(-180, 0).name === "Item_Spear_Attack_5a", "舞花枪 t=100ms → 5a (实际 " + W(-180, 0).name + ")");
  ok(W(720, 0).name === "Item_Spear_Attack_5b", "舞花枪 t=1000ms → 5b (实际 " + W(720, 0).name + ")");
  ok(W(1720, 0).name === "Item_Spear_Attack_5c", "舞花枪 t=2000ms → 5c (实际 " + W(1720, 0).name + ")");
  ok(W(4220, 0).name === "Item_Spear_Attack_5d", "舞花枪 t=4500ms → 5d (实际 " + W(4220, 0).name + ")");
  // 舞花枪 6 系列（lastStrikeSeq 奇）
  ok(W(-180, 1).name === "Item_Spear_Attack_6a", "舞花枪 lastStrikeSeq=1 → 6a (实际 " + W(-180, 1).name + ")");
  ok(W(1720, 1).name === "Item_Spear_Attack_6c", "舞花枪 t=2000ms → 6c (实际 " + W(1720, 1).name + ")");
  // 普通攻击（v1=0）仍走 1a/1b/2a/2b
  const pn = pose(M(), B({ held: { id: 10217 }, strike: true, dt: 100, seq: 0, lastStrikeSeq: 0, lastStrikeV: 0, lastStrikeDt: 100 }));
  ok(pn.name === "Item_Spear_Attack_1a", "长枪普攻 v1=0 仍走 1a (实际 " + pn.name + ")");
  // 真实样片：104844 持长枪 t=91400 dash 状态与 dashSeq 递增
  const pl = sandbox.game.players.find((x) => x.e === 104844);
  sandbox.time = 91400;
  let b = sandbox.bagNow(pl);
  ok(b.held && b.held.id === 10217 && b.spearDash === true && b.dashAge === 71 && b.dashSeq === 3, "样片 104844 t=91400 长枪 dash (age " + b.dashAge + ", dashSeq " + b.dashSeq + ")");
  const r2 = pose(M(), b);
  ok(r2.name === "Item_Spear_Attack_4", "样片 dashSeq=3(奇) → Attack_4 (实际 " + r2.name + ")");
  sandbox.time = 105300;
  b = sandbox.bagNow(pl);
  ok(b.spearDash === true && b.dashSeq === 4, "样片 104844 t=105300 dashSeq 递增到 4 (实际 " + b.dashSeq + ")");
  ok(pose(M(), b).name === "Item_Spear_Attack_3", "样片 dashSeq=4(偶) → Attack_3 (实际 " + pose(M(), b).name + ")");
  // 真实样片：重击事件（v1=2）触发舞花枪
  sandbox.time = 206100; // 104844 206083 长枪重击 v1=2
  b = sandbox.bagNow(pl);
  ok(b.held && b.held.id === 10217 && b.lastStrikeV === 2 && b.lastStrikeSeq >= 0, "样片 104844 t=206100 重击 v1=2 (lastStrikeSeq " + b.lastStrikeSeq + ")");
  const r3 = pose(M(), b);
  ok(/^Item_Spear_Attack_[56][abcd]$/.test(r3.name), "样片重击 → 舞花枪 5/6 系列 (实际 " + r3.name + ")");
}

// 9) 琵琶：蓄力释放 Skill_1c（extra[382] on→off 后 400ms 内）
{
  sandbox.game.equipment[990001] = [10281];
  delete sandbox.WARDROBE.items[10281] ? null : null;
  const fp = {
    e: 990002, role: 12, clothes: [], inventory: [[0, 0, 990001]],
    extra: { 382: [[0, 50, 100], [500, 50, 100], [1000, 100, 100], [1100, 100, 100]] },
    actions: [], velocity: [], jump: [], ground: [],
  };
  sandbox.time = 600;
  let b = sandbox.bagNow(fp);
  ok(b.pipaChargeOn === true && b.chargeAge === 600, "382 重复 on 行不重置 harness chargeAge (期望 600，实际 " + b.chargeAge + ")");
  ok(pose(M(), b).name === "pipa_Skill_1a", "蓄力 600ms → pipa_Skill_1a (实际 " + pose(M(), b).name + ")");
  sandbox.time = 800;
  b = sandbox.bagNow(fp);
  ok(pose(M(), b).name === "pipa_Skill_1b", "蓄力 800ms → pipa_Skill_1b 循环 (实际 " + pose(M(), b).name + ")");
  sandbox.time = 1200;
  b = sandbox.bagNow(fp);
  ok(b.pipaChargeOn === false && b.pipaReleaseAge === 200, "382 on→off 后 releaseAge=200 (实际 " + b.pipaReleaseAge + ")");
  let r = pose(M(), b);
  ok(r.name === "pipa_Skill_1c", "释放后 200ms → pipa_Skill_1c (实际 " + r.name + ")");
  sandbox.time = 1350;
  b = sandbox.bagNow(fp);
  ok(b.pipaReleaseAge === 350 && pose(M(), b).name === "pipa_Skill_1c", "释放后 350ms 仍在 1c (实际 " + pose(M(), b).name + ")");
  sandbox.time = 1500;
  b = sandbox.bagNow(fp);
  ok(b.pipaReleaseAge === 500 && pose(M(), b).name === "pipa_Play_1", "释放后 500ms 回到弹奏待机 (实际 " + pose(M(), b).name + ")");
  ok(!!sandbox.MOTION.pipa_Play_1 && sandbox.MOTION.pipa_Play_1.length === 61, "MOTION 含 pipa_Play_1 (61 帧)");
  ok(pose(M(), B({ held: { id: 10281 } })).name === "pipa_Play_1", "琵琶静止待机 → pipa_Play_1 (实际 " + pose(M(), B({ held: { id: 10281 } })).name + ")");
  ok(pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10281 } })).name === "pipa_RunHold", "琵琶跑动 → pipa_RunHold (实际 " + pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10281 } })).name + ")");
  // 真实样片 104886 t=350663 起 382 一直 on（50<100）：chargeOn、chargeAge 从 350663 起算
  const pl = sandbox.game.players.find((x) => x.e === 104886);
  sandbox.time = 350763;
  const rb = sandbox.bagNow(pl);
  ok(rb.held && rb.held.id === 10281 && rb.pipaChargeOn === true && rb.chargeAge === 100, "样片 104886 t=350763 琵琶蓄力 chargeAge=100 (实际 " + rb.chargeAge + ")");
  ok(pose(M(), rb).name === "pipa_Skill_1a", "样片蓄力 100ms → pipa_Skill_1a (实际 " + pose(M(), rb).name + ")");
  sandbox.time = 351400;
  const rb2 = sandbox.bagNow(pl);
  ok(rb2.pipaChargeOn === true && rb2.chargeAge === 737, "样片 104886 t=351400 蓄力 age=737 (实际 " + rb2.chargeAge + ")");
  ok(pose(M(), rb2).name === "pipa_Skill_1b", "样片蓄力 737ms → pipa_Skill_1b (实际 " + pose(M(), rb2).name + ")");
}

// 10) 桃木剑蓄力（ChargedAttack 1a→1b→1c）
{
  for (const n of ["WoodSword_Attack_1b","WoodSword_ChargedAttack_1a","WoodSword_ChargedAttack_1b","WoodSword_ChargedAttack_1c"]) {
    ok(!!sandbox.MOTION[n], "MOTION 含 " + n);
  }
  const W = (dt, v = 2, seq = 0) => pose(M(), B({ held: { id: 10214 }, lastStrikeSeq: seq, lastStrikeV: v, lastStrikeDt: dt }));
  ok(W(-280).name === "WoodSword_ChargedAttack_1a", "桃木剑蓄力 t=0ms → 1a (实际 " + W(-280).name + ")");
  ok(W(220).name === "WoodSword_ChargedAttack_1b", "桃木剑蓄力 t=500ms → 1b (实际 " + W(220).name + ")");
  ok(W(920).name === "WoodSword_ChargedAttack_1c", "桃木剑蓄力 t=1200ms → 1c (实际 " + W(920).name + ")");
  ok(W(1600).name === "WoodSword_Idle_1", "桃木剑蓄力结束 → 回到待机 (实际 " + W(1600).name + ")");
  const a0 = pose(M(), B({ held: { id: 10214 }, strike: true, dt: 100, seq: 0, lastStrikeSeq: 0, lastStrikeV: 0, lastStrikeDt: 100 }));
  ok(a0.name === "WoodSword_Attack_1b", "桃木剑普攻 seq=0 → Attack_1b (实际 " + a0.name + ")");
  const a1 = pose(M(), B({ held: { id: 10214 }, strike: true, dt: 100, seq: 1, lastStrikeSeq: 1, lastStrikeV: 0, lastStrikeDt: 100 }));
  ok(a1.name === "WoodSword_ChargedAttack_1a", "桃木剑普攻 seq=1 → ChargedAttack_1a (实际 " + a1.name + ")");
}

// 11) 伞皮肤专属动作（skin 5406001=伞2 / 5406003=伞4 / 5406004=伞5）
{
  for (const n of ["Ani_Item_Umbrella_2_Idle_1","Ani_Item_Umbrella_2_Run_1","Ani_Item_Umbrella_2_Float_Idle_1","Ani_Item_Umbrella_2_Idletoopen_1","Ani_Item_Umbrellaclose_2_Attack_1b","Ani_Item_Umbrellaclose_4_Attack_1a","Ani_Item_Umbrellaclose_4_Attack_2a","Ani_Item_Umbrella_5_Idle_1","Ani_Item_Umbrellaclose_5_Run_1","Ani_Item_Umbrella_5_TakeOut_1a"]) {
    ok(!!sandbox.MOTION[n], "MOTION 含 " + n);
  }
  const U = (skin, o = {}) => pose(M(), B(Object.assign({ held: { id: 10248, skin } }, o)));
  ok(U(5406001).name === "Ani_Item_Umbrellaclose_2_Idle_1", "伞2 收拢待机 → Umbrellaclose_2_Idle_1 (实际 " + U(5406001).name + ")");
  ok(U(5406001, { floating: true }).name === "Ani_Item_Umbrella_2_Idle_1", "伞2 展开待机 → Umbrella_2_Idle_1 (实际 " + U(5406001, { floating: true }).name + ")");
  ok(pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10248, skin: 5406001 }, floating: true })).name === "Ani_Item_Umbrella_2_Run_1", "伞2 展开跑动 → Umbrella_2_Run_1 (实际 " + pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10248, skin: 5406001 }, floating: true })).name + ")");
  ok(U(5406001, { floating: true, floatAge: 100 }).name === "Ani_Item_Umbrella_2_Idletoopen_1", "伞2 展开过渡 → Umbrella_2_Idletoopen_1 (实际 " + U(5406001, { floating: true, floatAge: 100 }).name + ")");
  ok(U(5406001, { strike: true, dt: 100, seq: 0 }).name === "Ani_Item_Umbrellaclose_2_Attack_1a", "伞2 收拢一段 → close_2_Attack_1a (实际 " + U(5406001, { strike: true, dt: 100, seq: 0 }).name + ")");
  ok(U(5406001, { strike: true, dt: 700, seq: 0 }).name === "Ani_Item_Umbrellaclose_2_Attack_1b", "伞2 收拢一段 b → close_2_Attack_1b (实际 " + U(5406001, { strike: true, dt: 700, seq: 0 }).name + ")");
  ok(U(5406001, { draw: true, since: 100 }).name === "Ani_Item_Umbrellaclose_2_TakeOut_1a", "伞2 切出 → close_2_TakeOut_1a (实际 " + U(5406001, { draw: true, since: 100 }).name + ")");
  ok(U(5406004, { floating: true }).name === "Ani_Item_Umbrella_5_Idle_1", "伞5 展开待机 → Umbrella_5_Idle_1 (实际 " + U(5406004, { floating: true }).name + ")");
  ok(pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10248, skin: 5406004 }, floating: true })).name === "Ani_Item_Umbrella_5_Run_1", "伞5 展开跑动 → Umbrella_5_Run_1 (实际 " + pose(M({ moving: true, pace: "Run" }), B({ held: { id: 10248, skin: 5406004 }, floating: true })).name + ")");
  ok(U(5406004).name === "Ani_Item_Umbrellaclose_5_Idle_1", "伞5 收拢待机 → close_5_Idle_1 (实际 " + U(5406004).name + ")");
  ok(U(5406004, { strike: true, dt: 100, seq: 1 }).name === "Ani_Item_Umbrellaclose_5_Attack_2a", "伞5 收拢二段 → close_5_Attack_2a (实际 " + U(5406004, { strike: true, dt: 100, seq: 1 }).name + ")");
  ok(U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 100 }).name === "Ani_Item_Umbrellaclose_4_Attack_1a", "伞4 收拢一段 → close_4_Attack_1a (实际 " + U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 100 }).name + ")");
  ok(U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 1500 }).name === "Ani_Item_Umbrellaclose_4_Attack_1a", "伞4 长动作 1780ms 仍在 1a (实际 " + U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 1500 }).name + ")");
  ok(U(5406003, { lastStrikeSeq: 1, lastStrikeDt: 100 }).name === "Ani_Item_Umbrellaclose_4_Attack_2a", "伞4 收拢二段 → close_4_Attack_2a (实际 " + U(5406003, { lastStrikeSeq: 1, lastStrikeDt: 100 }).name + ")");
  ok(U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 2100 }).name === "Ani_Item_Umbrellaclose_1_Idle_1", "伞4 收拢动作结束 → 默认待机 (实际 " + U(5406003, { lastStrikeSeq: 0, lastStrikeDt: 2100 }).name + ")");
  ok(U(5406002).name === "Ani_Item_Umbrellaclose_1_Idle_1" && U(5406005).name === "Ani_Item_Umbrellaclose_1_Idle_1" && U(0).name === "Ani_Item_Umbrellaclose_1_Idle_1", "伞3/伞7/无皮肤 → 沿用默认伞动作");
  // 真实样片：104936 穿伞5 皮肤（outfit 100060=5406004），t=56000 持伞
  const pl = sandbox.game.players.find((x) => x.e === 104936);
  sandbox.time = 56000;
  const rb = sandbox.bagNow(pl);
  ok(rb.held && rb.held.id === 10248 && rb.held.skin === 5406004, "样片 104936 t=56000 伞皮肤=5406004 (实际 " + (rb.held && rb.held.skin) + ")");
  const rp = pose(M({ moving: true, pace: "Run" }), rb);
  ok(/^Ani_Item_Umbrella(close)?_5_/.test(rp.name), "样片伞5 皮肤动作替换生效 (实际 " + rp.name + ")");
}

// 12) 音效：格挡 / 音波专属音
{
  vm.runInContext(fs.readFileSync(root + "/assets/3d/data/sounds.js", "utf8"), sandbox);
  const S = sandbox.CZR_SOUNDS;
  for (const k of ["umbrella_defense", "spear_defense", "pipa_wave", "pipa_charge"]) {
    ok(S[k] && S[k].length >= 1 && S[k][0].startsWith("data:audio/wav;base64,"), "sounds.js 含专属音 " + k + " (" + (S[k] ? S[k].length : 0) + " 个)");
  }
  const keyBySrc = {};
  for (const k in S) for (const u of S[k]) keyBySrc[u] = k;
  const played = [];
  sandbox.Audio = function (src) { this.src = src; this.volume = 1; this.playbackRate = 1; this.play = () => { played.push(keyBySrc[src] || "?"); return { catch() {} }; }; };
  sandbox.CZR_SOUND_ON = true;
  sandbox.active = { e: 0 };
  vm.runInContext(fs.readFileSync(root + "/assets/3d/audio.js", "utf8"), sandbox);
  const tick = sandbox.CZR_AUDIO_TICK;
  // 格挡（伞）
  sandbox.game.equipment[990003] = [10248];
  sandbox.game.players.push({ e: 222, role: 12, clothes: [], inventory: [[0, 0, 990003]], extra: {}, actions: [], velocity: [], jump: [], ground: [] });
  sandbox.CZR_ANALYSIS = { data: { shots: [{ t: 5000, hit: true, shooter: 111, victim: 222, hpLoss: 0, weaponId: 0 }] } };
  sandbox.time = 5000;
  tick({ vel: 0 });
  ok(played.includes("umbrella_defense"), "格挡（伞）→ umbrella_defense (实际 " + played.join(",") + ")");
  // 格挡（长枪）
  played.length = 0;
  sandbox.game.equipment[990004] = [10217];
  sandbox.game.players.push({ e: 223, role: 12, clothes: [], inventory: [[0, 0, 990004]], extra: {}, actions: [], velocity: [], jump: [], ground: [] });
  sandbox.CZR_ANALYSIS.data.shots = [{ t: 5400, hit: true, shooter: 111, victim: 223, hpLoss: 0, weaponId: 0 }];
  sandbox.time = 5400;
  tick({ vel: 0 });
  ok(played.includes("spear_defense"), "格挡（长枪）→ spear_defense (实际 " + played.join(",") + ")");
  // 音波命中（琵琶 10281）
  played.length = 0;
  sandbox.CZR_ANALYSIS.data.shots = [{ t: 5600, hit: true, shooter: 333, victim: 444, hpLoss: 10, weaponId: 10281 }];
  sandbox.time = 5600;
  tick({ vel: 0 });
  ok(played.includes("pipa_wave"), "音波命中 → pipa_wave (实际 " + played.join(",") + ")");
  ok(!played.includes("impact"), "音波命中不再用 impact");
  // 琵琶蓄力起手（真实样片 104886 t=350663 起 382 on）
  played.length = 0;
  sandbox.CZR_ANALYSIS.data.shots = [];
  sandbox.time = 350700;
  tick({ vel: 0 });
  ok(played.includes("pipa_charge"), "琵琶蓄力起手 → pipa_charge (实际 " + played.join(",") + ")");
}

console.log(fails ? "\n" + fails + " 项失败" : "\n全部通过");
process.exit(fails ? 1 : 0);
