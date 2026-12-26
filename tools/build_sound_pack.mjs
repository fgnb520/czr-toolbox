#!/usr/bin/env node
/* ============================================================================
 * M3 原生音频层 · 音效包构建  tools/build_sound_pack.mjs（Node，无依赖）
 * 用法：node tools/build_sound_pack.mjs
 *
 * 输入（只读，不重新拆包）：
 *   assets/3d/data/sounds.js                  window.CZR_SOUNDS = { key: ["data:audio/wav;base64,...", ...] }
 *   assets/3d/data/native/sound_map.json      仅用来核对 key 集合（不参与构建）
 * 输出（覆盖写，可重复构建）：
 *   assets/3d/data/native/sounds_pack.bin          30 段 WAV 原始字节按 key 顺序拼接（base64 解码后原样透传，不重编码）
 *   assets/3d/data/native/sounds_pack_index.json   { version, offsetUnit:"byte", bin, count, keysCount, bytes,
 *                                                    keys: { key: [{ off, len }, ...] } }
 *
 * 为什么选 bin + index 而不是单文件 sounds_pack.json：
 *   1) sounds.js 有 6,157,150 字节，base64 负载 6,156,700 字节；若写 JSON，单文件 ≈ 6.16 MB，
 *      已超过 6 MB 线（按 6,000,000 字节算），且紧贴 6 MiB（6,291,456）上限，git/APK 都不划算。
 *   2) 解码后的 WAV 原始字节只有 4,617,006 字节（4.40 MB，省 25%）。
 *   3) 原生端 SoundPool.load(FileDescriptor, off, len, 1) / MediaPlayer.setDataSource(fd, off, len)
 *      直接吃 off/len，不用在 Kotlin 里再做 base64 解码。
 *   bin 是构建产物，已加入 .gitignore（与 model_pack.bin 一致）；index 只有几 KB，入库。
 *
 * index.keys[key] 是 clip 数组（部分 key 有 2 段随机变体，共 30 段 / 22 key），
 * off/len 为 sounds_pack.bin 中的字节偏移与字节长度，按 key 出现顺序连续排列、无空洞。
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "assets/3d/data");
const SOUNDS_JS = path.join(DATA_DIR, "sounds.js");
const OUT_DIR = path.join(DATA_DIR, "native");
const OUT_BIN = path.join(OUT_DIR, "sounds_pack.bin");
const OUT_INDEX = path.join(OUT_DIR, "sounds_pack_index.json");

/** 读取 window.CZR_SOUNDS（与页面里 window 变量求值一致） */
function loadSounds() {
  if (!fs.existsSync(SOUNDS_JS)) throw new Error("找不到 " + SOUNDS_JS);
  const windowObj = {};
  new Function("window", fs.readFileSync(SOUNDS_JS, "utf8"))(windowObj);
  const s = windowObj.CZR_SOUNDS;
  if (!s || typeof s !== "object") throw new Error("sounds.js 中没有 window.CZR_SOUNDS");
  return s;
}

/** data:audio/wav;base64,xxxx 或裸 base64 → 原始字节；非法 base64 抛错 */
function decodeClip(key, i, clip) {
  if (typeof clip !== "string") throw new Error(`${key}[${i}] 不是字符串`);
  let b64 = clip;
  const comma = clip.indexOf(",");
  if (clip.startsWith("data:")) {
    const head = clip.slice(0, comma);
    if (!/;base64$/.test(head) && !/;base64;/.test(head)) throw new Error(`${key}[${i}] data URL 不是 base64: ${head}`);
    b64 = clip.slice(comma + 1);
  }
  if (!b64.length || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error(`${key}[${i}] base64 格式非法`);
  }
  const buf = Buffer.from(b64, "base64");
  if (buf.length <= 44 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE") {
    throw new Error(`${key}[${i}] 解码后不是 WAV（RIFF/WAVE 头缺失）`);
  }
  return buf;
}

function main() {
  const sounds = loadSounds();
  const names = Object.keys(sounds);
  if (!names.length) throw new Error("CZR_SOUNDS 为空");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 覆盖写：先清空，避免重复构建追加
  const fd = fs.openSync(OUT_BIN, "w");
  let offset = 0;
  let count = 0;
  const keys = {};

  try {
    for (const key of names) {
      const v = sounds[key];
      const clips = Array.isArray(v) ? v : [v];
      if (!clips.length) throw new Error(`${key} 没有 clip`);
      const spans = [];
      for (let i = 0; i < clips.length; i++) {
        const buf = decodeClip(key, i, clips[i]);
        fs.writeSync(fd, buf, 0, buf.length, offset);
        spans.push({ off: offset, len: buf.length });
        offset += buf.length;
        count++;
      }
      keys[key] = spans;
    }
  } finally {
    fs.closeSync(fd);
  }

  const index = {
    version: 1,
    offsetUnit: "byte",
    bin: path.basename(OUT_BIN),
    count,
    keysCount: names.length,
    bytes: offset,
    keys,
  };
  fs.writeFileSync(OUT_INDEX, JSON.stringify(index), "utf8");

  console.log(`pack:  ${OUT_BIN}  ${(offset / 1048576).toFixed(2)} MB (${offset} bytes)`);
  console.log(`index: ${OUT_INDEX}  ${(fs.statSync(OUT_INDEX).size / 1024).toFixed(1)} KB`);
  console.log(`keys:  ${names.length}  clips: ${count}`);
}

main();
