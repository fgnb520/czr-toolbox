#!/usr/bin/env node
/* ============================================================================
 * 表 2 · 音效事件表  tools/build_sound_map.mjs
 * 用法：node tools/build_sound_map.mjs
 * 输入（只读，不重新拆包）：
 *   assets/3d/data/sounds.js      window.CZR_SOUNDS（key -> base64 wav 数组）
 *   web/src/audio-util.ts         isGunId / gunKind / meleeSoundKey / blockSoundKey / impactSound / stepCue
 *   web/src/audio.ts              各音效音量与触发说明（注释）
 *   assets/3d/data/weapon_cd.js   window.WEAPON_FIRE（武器 cd，辅助核对武器 id）
 * 输出：assets/3d/data/native/sound_map.json
 *   { keys: string[], events: { [event]: { key, volume?, loop?, spatial?, note? } | null }, generated, note }
 * 规则：
 *   - keys = sounds.js 的全部 key
 *   - 9 个武器 id：枪 → gun.fire.<id> / gun.reload.<id>；近战 → melee.swing.<w> / melee.hit.<w>
 *   - 格挡 umbrella_defense / spear_defense → block.<w>
 *   - 命中 impact / pipa_wave → hit.impact / hit.pipa_wave（10283 另给 hit.10283）
 *   - 脚步 → footstep.walk / footstep.run（stepCue）
 *   - 道具 → item.use.<name>（jetpack / umbrella_open / *_charge 等 sounds.js 能对上的）
 *   - BGM → sounds.js 无 BGM key，events.bgm = null，说明写在顶层 note
 * audio-util.ts 的规则优先用 web/node_modules/.bin/esbuild 编译后直接调用；
 * 没有 esbuild 时退回下方逐行镜像的同样实现。
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "assets/3d/data");
const OUT_DIR = path.join(DATA_DIR, "native");
const OUT_FILE = path.join(OUT_DIR, "sound_map.json");

function loadWindowVar(file, varName) {
  const full = path.join(DATA_DIR, file);
  if (!fs.existsSync(full)) throw new Error("找不到数据文件: " + full);
  const windowObj = {};
  new Function("window", fs.readFileSync(full, "utf8"))(windowObj);
  const value = windowObj[varName];
  if (!value) throw new Error("window." + varName + " 未定义（" + file + "）");
  return value;
}

/* audio-util.ts 的镜像（esbuild 不可用时兜底；逻辑逐行一致） */
const FALLBACK = {
  isGunId: (id) => id === 10205 || id === 10282 || id === 400005,
  gunKind: (id) => (id === 400005 ? "shotgun" : "nagan"),
  meleeSoundKey: (id) => {
    if (id === 10217) return "spear";
    if (id === 10248) return "umbrella";
    if (id === 10281) return "pipa";
    if (id === 10215) return "whip";
    if (id === 10214) return "woodsword";
    return null;
  },
  blockSoundKey: (heldId) => {
    if (heldId === 10248) return "umbrella_defense";
    if (heldId === 10217) return "spear_defense";
    return null;
  },
  impactSound: (weaponId, isAct) => {
    const wid = weaponId | 0;
    if (wid === 10281 || wid === 10283) return { key: "pipa_wave", volume: isAct ? 0.65 : 0.4 };
    return { key: "impact", volume: isAct ? 0.6 : 0.4 };
  },
  stepCue: (spd) => {
    const v = typeof spd === "number" ? spd : 0;
    if (v <= 0.8) return null;
    if (v > 6) return { key: "step_run", gap: 280, volume: 0.35 };
    return { key: "step_walk", gap: 460, volume: 0.28 };
  },
};

function loadAudioUtil() {
  const src = path.join(ROOT, "web/src/audio-util.ts");
  const bin = path.join(ROOT, "web/node_modules/.bin/esbuild");
  if (!fs.existsSync(src) || !fs.existsSync(bin)) return FALLBACK;
  try {
    const out = "/tmp/czr-build-sound-map-audio-util.cjs";
    execFileSync(bin, [src, "--format=cjs", "--outfile=" + out], { stdio: "pipe" });
    return createRequire(import.meta.url)(out);
  } catch (e) {
    return FALLBACK;
  }
}

const U = loadAudioUtil();
const SOUNDS = loadWindowVar("sounds.js", "CZR_SOUNDS");
const WEAPON_FIRE = loadWindowVar("weapon_cd.js", "WEAPON_FIRE");
const keys = Object.keys(SOUNDS);

/* 必须覆盖的 9 个武器 id（来自 docs/M3-数据表落地.md 表 2） */
const WEAPONS = [
  { id: 10205, name: "转轮手枪" },
  { id: 10214, name: "桃木剑" },
  { id: 10215, name: "长鞭" },
  { id: 10217, name: "长枪" },
  { id: 10248, name: "伞" },
  { id: 10281, name: "琵琶" },
  { id: 10282, name: "手枪(10282)" },
  { id: 10283, name: "琵琶音波" },
  { id: 400005, name: "短管猎枪" },
];

const events = {};

function add(name, ev) {
  if (!(ev.key in SOUNDS)) throw new Error(`事件 ${name} 引用了不存在的 key: ${ev.key}`);
  events[name] = ev;
}

/* 1) 武器：枪 → gun.fire / gun.reload；近战 → melee.swing / melee.hit；格挡 → block */
for (const w of WEAPONS) {
  const { id, name } = w;
  if (U.isGunId(id)) {
    const kind = U.gunKind(id);
    add(`gun.fire.${id}`, {
      key: `shot_${kind}`,
      volume: 0.85,
      spatial: true,
      note: `${name}（${id}）开火；主角 0.85 / 其他玩家 0.55（audio.ts）`,
    });
    add(`gun.reload.${id}`, {
      key: `reload_${kind}`,
      volume: 0.6,
      spatial: true,
      note: `${name}（${id}）换弹（audio.ts：reload + gunKind）`,
    });
    continue;
  }
  const mk = U.meleeSoundKey(id);
  if (mk) {
    add(`melee.swing.${mk}`, {
      key: mk,
      volume: 0.7,
      spatial: true,
      note: `${name}（${id}）近战挥击（audio-util.meleeSoundKey）`,
    });
    const hit = U.impactSound(id, true);
    add(`melee.hit.${mk}`, {
      key: hit.key,
      volume: hit.volume,
      spatial: true,
      note: `${name}（${id}）近战命中；主角 ${hit.volume} / 其他玩家 0.4（audio-util.impactSound）`,
    });
  }
  const bk = U.blockSoundKey(id);
  if (bk) {
    add(`block.${bk}`, {
      key: bk,
      volume: 0.6,
      spatial: true,
      note: `${name}（${id}）格挡成功（hpLoss===0，audio-util.blockSoundKey）`,
    });
  }
  if (!mk && !bk) {
    // 10283 琵琶音波弹体：只在命中时走 impactSound → pipa_wave
    const hit = U.impactSound(id, true);
    add(`hit.${id}`, {
      key: hit.key,
      volume: hit.volume,
      spatial: true,
      note: `${name}（${id}）命中音波；主角 ${hit.volume} / 其他玩家 0.4（audio-util.impactSound）`,
    });
  }
}

/* 2) 命中：impact / pipa_wave（impactSound） */
{
  const hitNormal = U.impactSound(10205, true);
  const hitPipa = U.impactSound(10281, true);
  add("hit.impact", {
    key: hitNormal.key,
    volume: hitNormal.volume,
    spatial: true,
    note: `普通命中；主角 ${hitNormal.volume} / 其他玩家 0.4（audio-util.impactSound）`,
  });
  add("hit.pipa_wave", {
    key: hitPipa.key,
    volume: hitPipa.volume,
    spatial: true,
    note: `琵琶 10281 / 音波 10283 命中；主角 ${hitPipa.volume} / 其他玩家 0.4（audio-util.impactSound）`,
  });
}

/* 3) 脚步（stepCue：>6 跑步，>0.8 走路） */
{
  const walk = U.stepCue(2);
  const run = U.stepCue(7);
  add("footstep.walk", {
    key: walk.key,
    volume: walk.volume,
    note: `走路脚步：速度 0.8 < v ≤ 6，间隔 ${walk.gap}ms（audio-util.stepCue）`,
  });
  add("footstep.run", {
    key: run.key,
    volume: run.volume,
    note: `跑步脚步：速度 > 6，间隔 ${run.gap}ms（audio-util.stepCue）`,
  });
}

/* 4) 道具：audio.ts 里与道具 / 技能件能对上的 key */
add("item.use.jetpack", {
  key: "jetpack_start",
  volume: 0.75,
  spatial: true,
  note: "喷气背包 10188 启动；主角 0.75 / 其他 0.45（audio.ts jetSet）",
});
add("item.use.jetpack_loop", {
  key: "jetpack_loop",
  volume: 0.55,
  loop: true,
  spatial: true,
  note: "喷气背包 10188 飞行循环；主角 0.55 / 其他 0.32，倍速跟随回放速度（audio.ts jetSet）",
});
add("item.use.umbrella_open", {
  key: "umbrella_open",
  volume: 0.55,
  spatial: true,
  note: "伞 10248 展开（Floating 284 on，300ms 内，audio.ts）",
});
add("item.use.umbrella_close", {
  key: "umbrella_close",
  volume: 0.55,
  spatial: true,
  note: "伞 10248 收拢（Floating 284 off，300ms 内，audio.ts）",
});
add("item.use.pipa_charge", {
  key: "pipa_charge",
  volume: 0.55,
  spatial: true,
  note: "琵琶 10281 蓄力起手（PipaCharge 382 on，180ms 内，audio.ts）",
});
add("item.use.spear_charge", {
  key: "spear_charge",
  volume: 0.55,
  spatial: true,
  note: "长枪 10217 重击蓄力（attack v1==2，220ms 内，audio.ts）",
});
add("item.use.woodsword_charge", {
  key: "woodsword_charge",
  volume: 0.55,
  spatial: true,
  note: "桃木剑 10214 重击蓄力（attack v1==2，220ms 内，audio.ts）",
});

/* 5) BGM：sounds.js 没有 BGM key → events.bgm = null，说明写 note */
const bgmKeys = keys.filter((k) => /bgm|music|amb/i.test(k));
if (bgmKeys.length) {
  add("bgm.default", { key: bgmKeys[0], loop: true, note: "BGM 循环" });
} else {
  events.bgm = null;
}
const topNote = bgmKeys.length
  ? "sounds.js 含 BGM key：" + bgmKeys.join(", ")
  : `sounds.js（window.CZR_SOUNDS）共 ${keys.length} 个 key，都是武器 / 技能 / 脚步 / 喷气背包音效，没有 BGM / 环境音 key，所以 events.bgm 为 null（回放暂无 BGM）。规则来自 web/src/audio-util.ts、web/src/audio.ts；weapon_cd.js 核对武器 cd：${Object.keys(WEAPON_FIRE).join(",")}`;

const out = {
  keys,
  events,
  generated: new Date().toISOString().slice(0, 10),
  note: topNote,
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2) + "\n");
const evCount = Object.values(events).filter(Boolean).length;
console.log(`PASS sound_map.json: keys=${keys.length} events=${evCount}${events.bgm === null ? " (bgm=null)" : ""}`);
