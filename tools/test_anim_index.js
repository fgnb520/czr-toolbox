// 校验 assets/3d/data/native/anim_index.json（docs/M3-数据表落地.md 表 1 验收）
// 直接 require fs 读 JSON，无依赖。
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'assets/3d/data/native/anim_index.json');
const raw = fs.readFileSync(FILE);
const data = JSON.parse(raw.toString('utf8'));
const GROUPS = ['idle', 'walk', 'run', 'jump', 'skill', 'attack', 'use', 'other'];

// 1) 基本计数：fps=30、count=227、clips 数量一致、文件 < 60KB
assert.strictEqual(data.fps, 30, 'fps 应为 30');
assert.strictEqual(data.count, 227, 'count 应为 227');
const names = Object.keys(data.clips || {});
assert.strictEqual(names.length, 227, 'clips 数量应为 227');
assert.ok(raw.length < 60 * 1024, `文件应 < 60KB，实际 ${raw.length} bytes`);

// 2) 每个 clip 都有合法 group / 布尔 loop / 正数 dur，且 dur 与 frames 换算一致
let loopCount = 0;
for (const name of names) {
  const c = data.clips[name];
  assert.ok(GROUPS.includes(c.group), `${name} group 非法: ${c.group}`);
  assert.strictEqual(typeof c.loop, 'boolean', `${name} loop 应为布尔`);
  assert.ok(Number.isInteger(c.frames) && c.frames >= 2, `${name} frames 非法: ${c.frames}`);
  assert.ok(typeof c.dur === 'number' && c.dur > 0, `${name} dur 应 > 0: ${c.dur}`);
  assert.strictEqual(c.dur, Math.round(((c.frames - 1) / 30) * 100) / 100, `${name} dur 与 frames 不一致`);
  if (c.loop) loopCount++;
}

// 3) groups 统计与实际分类一致，且总和 = count
const actual = Object.fromEntries(GROUPS.map((g) => [g, 0]));
for (const name of names) actual[data.clips[name].group]++;
assert.deepStrictEqual(data.groups, actual, 'groups 统计与实际分类不一致');
assert.strictEqual(GROUPS.reduce((s, g) => s + data.groups[g], 0), data.count, 'groups 总和应等于 count');

// 4) 抽样锚点（规则分类/循环标记；帧数以 avatarPose.js 实际数据为准）
assert.strictEqual(data.clips.St_Idle_1.group, 'idle');
assert.strictEqual(data.clips.St_Idle_1.loop, true);
assert.strictEqual(data.clips.St_Walk_Forward_1.group, 'walk');
assert.strictEqual(data.clips.St_Walk_Forward_1.loop, true);
assert.strictEqual(data.clips.St_Run_RF_1.group, 'run');
assert.strictEqual(data.clips.St_Run_RF_1.loop, true);
assert.strictEqual(data.clips.St_Jump_Loop_1.group, 'jump');
assert.strictEqual(data.clips.St_Jump_Loop_1.loop, true);
assert.strictEqual(data.clips.Gun_Nagan_Fire_1.group, 'attack');
assert.strictEqual(data.clips.Gun_Nagan_Fire_1.loop, false);
assert.strictEqual(data.clips.Can_Drink_1.group, 'use');
assert.strictEqual(data.clips.pipa_Play_1.group, 'other');

console.log(`OK anim_index: count=${data.count}, loop=${loopCount}, bytes=${raw.length}, groups=${JSON.stringify(data.groups)}`);
