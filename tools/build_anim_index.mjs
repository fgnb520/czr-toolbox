#!/usr/bin/env node
// 生成动作索引表 assets/3d/data/native/anim_index.json（docs/M3-数据表落地.md 表 1）
// 无依赖：读取 assets/3d/data/avatarPose.js，用 new Function 注入 window 求值。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets/3d/data/avatarPose.js');
const OUT = path.join(ROOT, 'assets/3d/data/native/anim_index.json');
const FPS = 30;

// 按文档顺序匹配（大小写不敏感）：idle → walk → run → jump → skill → attack → use → other
const RULES = [
  ['idle', /idle/i],
  ['walk', /walk/i],
  ['run', /run|sprint/i],
  ['jump', /jump/i],
  ['skill', /skill/i],
  ['attack', /attack|fire|shoot|hit|aim|reload|charge|takeout|throw/i],
  ['use', /can_|item_|bag_|jetpack/i],
];
const GROUP_ORDER = ['idle', 'walk', 'run', 'jump', 'skill', 'attack', 'use', 'other'];

function classify(name) {
  for (const [group, re] of RULES) {
    if (re.test(name)) return group;
  }
  return 'other';
}

function isLoop(name, group) {
  if (group === 'idle' || group === 'walk' || group === 'run') return true;
  return /loop/i.test(name);
}

function loadClips() {
  const src = fs.readFileSync(SRC, 'utf8');
  const sandbox = { window: {} };
  new Function('window', src)(sandbox.window);
  const poses = sandbox.window.AVATAR_POSES;
  if (!poses || typeof poses.clips !== 'object' || !poses.clips) {
    throw new Error('avatarPose.js 未定义 window.AVATAR_POSES.clips');
  }
  return poses.clips;
}

function main() {
  const raw = loadClips();
  const names = Object.keys(raw).sort();
  const groups = Object.fromEntries(GROUP_ORDER.map((g) => [g, 0]));
  const clips = {};

  for (const name of names) {
    const frames = raw[name]?.length ?? 0;
    if (!Number.isInteger(frames) || frames < 2) {
      throw new Error(`clip ${name} 帧数异常: ${frames}`);
    }
    const group = classify(name);
    const dur = Math.round(((frames - 1) / FPS) * 100) / 100;
    if (!(dur > 0)) throw new Error(`clip ${name} dur<=0: ${dur}`);
    const loop = isLoop(name, group);
    groups[group] += 1;
    clips[name] = { dur, frames, loop, group };
  }

  const out = { fps: FPS, count: names.length, groups, clips };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  // 每个 clip 一行，体积可控又方便 diff
  const lines = names.map((n) => `    ${JSON.stringify(n)}: ${JSON.stringify(clips[n])}`);
  const text = `{\n  "fps": ${FPS},\n  "count": ${out.count},\n  "groups": ${JSON.stringify(groups)},\n  "clips": {\n${lines.join(',\n')}\n  }\n}\n`;
  fs.writeFileSync(OUT, text);
  JSON.parse(text); // 自检可解析

  const bytes = Buffer.byteLength(text);
  console.log('anim_index.json:', OUT);
  console.log('count:', out.count, 'groups:', JSON.stringify(groups), 'bytes:', bytes);
  if (bytes >= 60 * 1024) throw new Error(`输出过大: ${bytes} bytes (>= 60KB)`);
}

main();
