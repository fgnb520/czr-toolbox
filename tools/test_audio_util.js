#!/usr/bin/env node
/* audio-util.ts 单测：回放音效纯函数（音量/静音/倍速规范化、枪械与近战键、开火时间窗、脚步声） */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-audio-util.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/audio-util.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const U = require(out);
let fail = 0, count = 0;
const ok = (n, c) => { count++; if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };

// 1) 音量规范化
ok("音量缺省/null → 0.8", U.normalizeVolume() === 0.8 && U.normalizeVolume(null) === 0.8);
ok("音量越界夹到 [0,1]", U.normalizeVolume(3) === 1 && U.normalizeVolume(-1) === 0);
ok("音量合法值原样保留", U.normalizeVolume(0.55) === 0.55 && U.normalizeVolume(0) === 0);
ok("音量非法数字回退 0.8", U.normalizeVolume(NaN) === 0.8 && U.normalizeVolume("x") === 0.8);

// 2) 倍速规范化（0.3 ~ 2）
ok("倍速夹到下限 0.3", U.clampPlaybackRate(0.01) === 0.3);
ok("倍速夹到上限 2", U.clampPlaybackRate(9) === 2);
ok("倍速合法值和非法回退", U.clampPlaybackRate(1.5) === 1.5 && U.clampPlaybackRate(undefined) === 1);

// 3) 静音状态规范化
ok("默认静音：仅 true 出声", U.isSoundMuted(undefined) === true && U.isSoundMuted(false) === true && U.isSoundMuted("true") === true);
ok("soundOn=true 不静音", U.isSoundMuted(true) === false);
ok("setMuted 入参转布尔", U.normalizeMuted(1) === true && U.normalizeMuted(0) === false && U.normalizeMuted(null) === false);

// 4) 枪械键解析
ok("枪械 ID 识别", U.isGunId(10205) && U.isGunId(10282) && U.isGunId(400005) && !U.isGunId(10217));
ok("枪械音效键 shotgun / nagan", U.gunKind(400005) === "shotgun" && U.gunKind(10205) === "nagan" && U.gunKind(10282) === "nagan");

// 5) 近战 / 格挡 / 命中音效键
ok("近战武器映射", U.meleeSoundKey(10217) === "spear" && U.meleeSoundKey(10248) === "umbrella" &&
  U.meleeSoundKey(10281) === "pipa" && U.meleeSoundKey(10215) === "whip" && U.meleeSoundKey(10214) === "woodsword");
ok("未知道具近战返回 null", U.meleeSoundKey(400005) === null && U.meleeSoundKey(null) === null);
ok("格挡音效键", U.blockSoundKey(10248) === "umbrella_defense" && U.blockSoundKey(10217) === "spear_defense" && U.blockSoundKey(1) === null);
const pipe = U.impactSound(10283, true), normal = U.impactSound(10205, false);
ok("命中音：琵琶音波专属、其余 impact 且音量区分", pipe.key === "pipa_wave" && pipe.volume === 0.65 &&
  normal.key === "impact" && normal.volume === 0.4 && U.impactSound(10281, false).volume === 0.4);

// 6) 开火时间窗：只取最近 600ms 内弹药减少的行，按时间升序（用与 currentPoint 相同的「最后一个 <= t」）
const lastLE = (rows, t) => {
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rows[m][0] <= t) lo = m; else hi = m - 1; }
  return rows[lo][0] <= t ? lo : -1;
};
const rounds = [
  [0, 5, 0],     // 起点
  [100, 5, 0],   // 未变化
  [300, 4, 0],   // 开火
  [500, 4, 0],   // 未变化
  [700, 3, 0],   // 开火
  [900, 2, 0],   // 开火（t=1000 时也在 600ms 内）
  [1000, 1, 0],  // 开火
];
const shots = U.recentShotTimes(rounds, 1000, lastLE, 600);
ok("开火时间窗：600ms 内且升序", shots.length === 3 && shots[0] === 700 && shots[1] === 900 && shots[2] === 1000);
ok("开火时间窗：空输入返回空数组", U.recentShotTimes([], 1000, lastLE, 600).length === 0 && U.recentShotTimes(null, 1000, lastLE).length === 0);
const shots900 = U.recentShotTimes(rounds, 900, lastLE, 600);
ok("开火时间窗：边界含 t-600，窗口外不再补播", shots900.length === 3 && shots900[0] === 300 && shots900[2] === 900);

// 7) 脚步声节拍
const walk = U.stepCue(2), run = U.stepCue(7);
ok("低速/非数字不播脚步", U.stepCue(0.8) === null && U.stepCue(0) === null && U.stepCue(undefined) === null);
ok("走路/跑步键与间隔/音量", walk.key === "step_walk" && walk.gap === 460 && walk.volume === 0.28 &&
  run.key === "step_run" && run.gap === 280 && run.volume === 0.35);

console.log(fail ? `FAIL ${fail}/${count}` : "全部通过");
if (fail) process.exit(1);
