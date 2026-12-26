#!/usr/bin/env node
/* ============================================================================
 * 原生数据表交叉校验：模型 / 骨骼 / 动作 / 音效 / 相机
 * 用法：node tools/validate_native_tables.mjs
 *
 * 只读以下已生成数据与源数据（不重新拆包、不改任何数据）：
 *   assets/3d/data/models/manifest.json
 *   assets/3d/data/native/model_index.json + model_pack.bin
 *   assets/3d/data/native/skin_assets.json
 *   assets/3d/data/skeleton.json
 *   assets/3d/data/native/anim_index.json
 *   assets/3d/data/avatarPose.js（new Function 求值，只取 clips 的 keys）
 *   assets/3d/data/native/sound_map.json + assets/3d/data/sounds.js
 *   assets/3d/data/native/sounds_pack.json（可选，若存在）
 *   assets/3d/data/native/camera.json
 *
 * 输出：
 *   - stdout：JSON 结果（summary / checks / metrics / issues / conclusion）
 *   - docs/校验报告-模型动作音效.md
 * 退出码：全部通过 0；有失败项 1。
 * ========================================================================== */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "assets/3d/data");
const NATIVE = path.join(DATA, "native");
const PACK = path.join(NATIVE, "model_pack.bin");
const REPORT = path.join(ROOT, "docs/校验报告-模型动作音效.md");

const checks = [];
const metrics = {};

function addCheck(cat, name, pass, detail = "") {
  checks.push({ cat, name, status: pass ? "pass" : "fail", detail: String(detail) });
  return !!pass;
}
function skipCheck(cat, name, detail = "") {
  checks.push({ cat, name, status: "skip", detail: String(detail) });
}
function tryJson(abs) {
  if (!fs.existsSync(abs)) return { ok: false, error: "找不到文件: " + path.relative(ROOT, abs) };
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(abs, "utf8")) };
  } catch (e) {
    return { ok: false, error: "JSON 解析失败: " + e.message };
  }
}
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/* ----------------------------------------------------------------------------
 * 1) 模型
 * -------------------------------------------------------------------------- */
const CAT_MODEL = "模型";
{
  const mf = tryJson(path.join(DATA, "models/manifest.json"));
  const mi = tryJson(path.join(NATIVE, "model_index.json"));
  const sk = tryJson(path.join(NATIVE, "skin_assets.json"));
  const packSize = fs.existsSync(PACK) ? fs.statSync(PACK).size : -1;
  metrics.model_pack_bytes = packSize;

  let mfModels = {};
  let miModels = {};
  if (!mf.ok) addCheck(CAT_MODEL, "models/manifest.json 可解析", false, mf.error);
  else {
    mfModels = mf.data && typeof mf.data.models === "object" && mf.data.models ? mf.data.models : {};
    const mfKeys = Object.keys(mfModels);
    metrics.manifest_count_field = mf.data.count;
    metrics.manifest_model_keys = mfKeys.length;
    addCheck(
      CAT_MODEL,
      "manifest.json 可解析且 count=665 与 models 条目数一致",
      mf.data.count === 665 && mfKeys.length === mf.data.count,
      `count=${mf.data.count}, models=${mfKeys.length}`,
    );
  }

  if (!mi.ok) addCheck(CAT_MODEL, "native/model_index.json 可解析", false, mi.error);
  else {
    miModels = mi.data && typeof mi.data.models === "object" && mi.data.models ? mi.data.models : {};
    const miKeys = Object.keys(miModels);
    metrics.index_count_field = mi.data.count;
    metrics.index_model_keys = miKeys.length;
    addCheck(
      CAT_MODEL,
      "model_index.json 可解析且 count=665 与 models 条目数一致",
      mi.data.count === 665 && miKeys.length === mi.data.count,
      `count=${mi.data.count}, models=${miKeys.length}`,
    );
  }

  if (mf.ok && mi.ok) {
    const mfKeys = Object.keys(mfModels);
    const miKeys = Object.keys(miModels);
    const mfSet = new Set(mfKeys);
    const miSet = new Set(miKeys);
    const missingInIndex = mfKeys.filter((k) => !miSet.has(k));
    const extraInIndex = miKeys.filter((k) => !mfSet.has(k));
    // 用 models 对象计数（manifest 校验失败时 mfModels 为空也能跑出数字）
    metrics.model_manifest_vs_index = {
      manifest: mfKeys.length,
      index: miKeys.length,
      missing_in_index: missingInIndex.length,
      extra_in_index: extraInIndex.length,
    };
    addCheck(
      CAT_MODEL,
      "manifest 665 条模型与 model_index 键集合一一对应（缺失 0 / 多余 0）",
      mfKeys.length === 665 && miKeys.length === 665 && missingInIndex.length === 0 && extraInIndex.length === 0,
      `manifest=${mfKeys.length}, index=${miKeys.length}, 缺失=${missingInIndex.length}` +
        (missingInIndex.length ? ` (${missingInIndex.slice(0, 5).join(",")})` : "") +
        `, 多余=${extraInIndex.length}`,
    );

    // 元数据交叉：kind/parts/verts/tris
    let mismatch = 0;
    const sample = [];
    for (const k of mfKeys) {
      const a = mfModels[k];
      const b = miModels[k];
      if (!b) continue;
      for (const f of ["kind", "parts", "verts", "tris"]) {
        if (a[f] !== b[f]) {
          mismatch++;
          if (sample.length < 5) sample.push(`${k}.${f}:${a[f]}≠${b[f]}`);
        }
      }
    }
    addCheck(
      CAT_MODEL,
      "manifest 与 model_index 的 kind/parts/verts/tris 一致",
      mismatch === 0,
      mismatch ? `不一致 ${mismatch} 项: ${sample.join("; ")}` : "0 项不一致",
    );
  } else {
    addCheck(CAT_MODEL, "manifest 与 model_index 键集合一一对应", false, "前置文件不可用");
    addCheck(CAT_MODEL, "manifest 与 model_index 的 kind/parts/verts/tris 一致", false, "前置文件不可用");
  }

  if (mi.ok) {
    const entries = Object.entries(miModels);
    const outOfRange = [];
    const badShape = [];
    for (const [k, v] of entries) {
      if (!v || typeof v !== "object" || !Number.isInteger(v.off) || !Number.isInteger(v.len) || v.off < 0 || v.len <= 0) {
        badShape.push(k);
        continue;
      }
      if (packSize < 0 || v.off + v.len > packSize) outOfRange.push(`${k}(${v.off}+${v.len})`);
    }
    metrics.model_pack = {
      offsetUnit: mi.data.offsetUnit,
      entries: entries.length,
      pack_bytes: packSize,
      bad_shape: badShape.length,
      out_of_range: outOfRange.length,
    };
    addCheck(
      CAT_MODEL,
      "model_pack.bin 存在且所有模型 off/len 合法、off+len ≤ pack 大小（越界 0）",
      packSize > 0 && badShape.length === 0 && outOfRange.length === 0,
      `pack=${packSize}B, 条目=${entries.length}, 形状非法=${badShape.length}, 越界=${outOfRange.length}` +
        (outOfRange.length ? ` (${outOfRange.slice(0, 3).join(",")})` : ""),
    );

    const sorted = entries
      .filter(([, v]) => v && Number.isInteger(v.off) && Number.isInteger(v.len))
      .map(([k, v]) => ({ k, off: v.off, len: v.len }))
      .sort((a, b) => a.off - b.off);
    let breaks = 0;
    let maxEnd = 0;
    const breakSamples = [];
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      maxEnd = Math.max(maxEnd, cur.off + cur.len);
      if (i > 0) {
        const prev = sorted[i - 1];
        if (prev.off + prev.len !== cur.off) {
          breaks++;
          if (breakSamples.length < 5) breakSamples.push(`${prev.k}+${prev.len}→${cur.k}@${cur.off}`);
        }
      }
    }
    metrics.model_pack.contiguous_links = sorted.length - 1 - breaks;
    metrics.model_pack.gaps_or_overlaps = breaks;
    metrics.model_pack.max_end = maxEnd;
    addCheck(
      CAT_MODEL,
      "model_index 的 off/len 按偏移排序后首尾相接（off[i]+len[i]==off[i+1]，无缝无重叠）",
      breaks === 0 && sorted.length > 0 && sorted[0].off === 0 && maxEnd === packSize,
      `相接=${sorted.length - 1 - breaks}/${Math.max(0, sorted.length - 1)}, 断点=${breaks}, 起点=${sorted[0] ? sorted[0].off : "-"}, maxEnd=${maxEnd}/${packSize}` +
        (breakSamples.length ? ` (${breakSamples.join("; ")})` : ""),
    );
  } else {
    addCheck(CAT_MODEL, "model_pack.bin 存在且所有模型 off/len 合法、off+len ≤ pack 大小（越界 0）", false, "model_index 不可用");
    addCheck(CAT_MODEL, "model_index 的 off/len 首尾相接（无缝无重叠）", false, "model_index 不可用");
  }

  if (!sk.ok) addCheck(CAT_MODEL, "native/skin_assets.json 可解析", false, sk.error);
  else if (!mi.ok) addCheck(CAT_MODEL, "skin_assets 每个皮肤 models 都在 model_index 中（缺失 0）", false, "model_index 不可用");
  else {
    const miSet = new Set(Object.keys(miModels));
    const missing = [];
    const declaredMissing = [];
    let skinCount = 0;
    let modelRefs = 0;
    let emptySkins = 0;
    for (const [charId, list] of Object.entries(sk.data || {})) {
      if (!Array.isArray(list)) continue;
      for (const s of list) {
        if (!s || typeof s !== "object") continue;
        skinCount++;
        const models = Array.isArray(s.models) ? s.models : [];
        if (models.length === 0) emptySkins++;
        for (const m of models) {
          modelRefs++;
          if (!miSet.has(m)) missing.push(`${charId}/${s.skin}/${m}`);
        }
        if (Array.isArray(s.missing)) {
          for (const m of s.missing) declaredMissing.push(`${charId}/${s.skin}/${m}`);
        }
      }
    }
    metrics.skin_assets = {
      characters: Object.keys(sk.data || {}).length,
      skins: skinCount,
      model_refs: modelRefs,
      missing_models: missing.length,
      declared_missing: declaredMissing.length,
      empty_skins: emptySkins,
    };
    addCheck(
      CAT_MODEL,
      "skin_assets 每个皮肤 models 都能在 model_index 找到（缺失数 0）",
      missing.length === 0,
      `角色=${metrics.skin_assets.characters}, 皮肤=${skinCount}, 引用模型=${modelRefs}, 缺失=${missing.length}` +
        (missing.length ? ` (${missing.slice(0, 5).join(",")})` : ""),
    );
    addCheck(
      CAT_MODEL,
      "skin_assets 自带 missing 字段合计为 0",
      declaredMissing.length === 0,
      `missing=${declaredMissing.length}` + (declaredMissing.length ? ` (${declaredMissing.slice(0, 5).join(",")})` : ""),
    );
  }
}

/* ----------------------------------------------------------------------------
 * 2) 骨骼
 * -------------------------------------------------------------------------- */
const CAT_SKEL = "骨骼";
let skeletonBones = null;
{
  const sk = tryJson(path.join(DATA, "skeleton.json"));
  if (!sk.ok) {
    addCheck(CAT_SKEL, "skeleton.json 可解析", false, sk.error);
  } else {
    const bones = Array.isArray(sk.data.bones) ? sk.data.bones : [];
    skeletonBones = bones;
    metrics.skeleton = { count_field: sk.data.count, bones: bones.length };

    addCheck(
      CAT_SKEL,
      "skeleton.json 20 根骨骼（count 与 bones 长度一致）",
      sk.data.count === 20 && bones.length === 20 && bones.length === sk.data.count,
      `count=${sk.data.count}, bones=${bones.length}`,
    );

    const ids = bones.map((b) => b && b.id);
    const idSet = new Set(ids);
    const seqOk = bones.every((b, idx) => b && b.i === idx && typeof b.id === "string" && b.id.length > 0);
    addCheck(
      CAT_SKEL,
      "骨骼索引 i 连续 0..N-1 且 id 非空唯一",
      seqOk && idSet.size === bones.length,
      `i 连续=${seqOk}, 唯一 id=${idSet.size}/${bones.length}`,
    );

    let badParent = [];
    const parentOk = bones.every((b, idx) => {
      const p = b && b.parent;
      const ok = p === -1 || (Number.isInteger(p) && p >= 0 && p < idx);
      if (!ok) badParent.push(`${idx}:${p}`);
      return ok;
    });
    const roots = bones.filter((b) => b && b.parent === -1).length;
    addCheck(
      CAT_SKEL,
      "parent 合法（< i 或 -1）且根骨骼唯一",
      parentOk && roots === 1,
      `非法 parent=${badParent.length}${badParent.length ? ` (${badParent.join(",")})` : ""}, 根=${roots}`,
    );

    const badRest = bones.filter((b) => !b || !Array.isArray(b.rest) || b.rest.length !== 3 || !b.rest.every(isNum));
    addCheck(
      CAT_SKEL,
      "每根骨骼 rest 为 3 个有限数字",
      bones.length > 0 && badRest.length === 0,
      `非法=${badRest.length}${badRest.length ? ` (${badRest.slice(0, 3).map((b) => b && b.id).join(",")})` : ""}`,
    );

    const byI = (i) => bones[i] || {};
    const armOk =
      byI(11).id === "forearm_L" &&
      byI(12).id === "hand_L" &&
      byI(18).id === "forearm_R" &&
      byI(19).id === "hand_R" &&
      byI(12).parent === 11 &&
      byI(19).parent === 18;
    if (Array.isArray(ids)) {
      metrics.skeleton.hand_L = ids.indexOf("hand_L");
      metrics.skeleton.hand_R = ids.indexOf("hand_R");
    }
    addCheck(
      CAT_SKEL,
      "手臂骨 11/12/18/19 = forearm_L/hand_L/forearm_R/hand_R 且 hand_L=12、hand_R=19",
      armOk,
      `11=${byI(11).id}, 12=${byI(12).id}, 18=${byI(18).id}, 19=${byI(19).id}, ` +
        `hand_L=${metrics.skeleton.hand_L}, hand_R=${metrics.skeleton.hand_R}, parent(12)=${byI(12).parent}, parent(19)=${byI(19).parent}`,
    );

    // 深度：parent < i，可直接升序递推；仍加保护
    const depth = new Array(bones.length).fill(-1);
    let depthOk = true;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      if (!b) { depthOk = false; break; }
      if (b.parent === -1) depth[i] = 0;
      else if (Number.isInteger(b.parent) && b.parent >= 0 && b.parent < i && depth[b.parent] >= 0) depth[i] = depth[b.parent] + 1;
      else { depthOk = false; break; }
    }
    const maxDepth = depthOk ? Math.max(0, ...depth) : -1;
    const deepest = depthOk ? bones.filter((_, i) => depth[i] === maxDepth).map((b) => b.id) : [];
    metrics.skeleton.max_depth = maxDepth;
    metrics.skeleton.deepest_bones = deepest;
    addCheck(
      CAT_SKEL,
      "骨骼树可完整遍历（无环、所有骨骼可达根）并统计深度",
      depthOk && bones.length > 0,
      `最大深度=${maxDepth}（${deepest.join("/")}）`,
    );
  }
}

/* ----------------------------------------------------------------------------
 * 3) 动作
 * -------------------------------------------------------------------------- */
const CAT_ANIM = "动作";
let animData = null;
{
  const an = tryJson(path.join(NATIVE, "anim_index.json"));
  if (!an.ok) {
    addCheck(CAT_ANIM, "native/anim_index.json 可解析", false, an.error);
  } else {
    animData = an.data;
    const clips = an.data && typeof an.data.clips === "object" && an.data.clips ? an.data.clips : {};
    const clipNames = Object.keys(clips);
    metrics.anim = { fps: an.data.fps, count_field: an.data.count, clips: clipNames.length };

    addCheck(
      CAT_ANIM,
      "anim_index 共 227 clip（count 与 clips 条目数一致）",
      an.data.count === 227 && clipNames.length === 227 && an.data.count === clipNames.length,
      `count=${an.data.count}, clips=${clipNames.length}, fps=${an.data.fps}`,
    );

    // 实际分组统计
    const actualGroups = {};
    const badClipShape = [];
    for (const [name, c] of Object.entries(clips)) {
      if (!c || typeof c !== "object" || typeof c.group !== "string" || !c.group || typeof c.loop !== "boolean" || !(c.frames > 0) || !(c.dur > 0)) {
        badClipShape.push(name);
      }
      const g = c && typeof c.group === "string" ? c.group : "?";
      actualGroups[g] = (actualGroups[g] || 0) + 1;
    }
    metrics.anim.groups = actualGroups;
    metrics.anim.groups_declared = an.data.groups;
    const declared = an.data.groups && typeof an.data.groups === "object" ? an.data.groups : {};
    const groupNames = new Set([...Object.keys(declared), ...Object.keys(actualGroups)]);
    const zeroGroups = [...groupNames].filter((g) => !(actualGroups[g] > 0) || !(declared[g] > 0));
    const groupMismatch = [...groupNames].filter((g) => (actualGroups[g] || 0) !== (declared[g] || 0));
    addCheck(
      CAT_ANIM,
      "每个 group 数量非零，且 groups 声明与实际 clip 统计一致",
      groupNames.size > 0 && zeroGroups.length === 0 && groupMismatch.length === 0,
      `分组=${groupNames.size}, 零分组=${zeroGroups.length}${zeroGroups.length ? ` (${zeroGroups.join(",")})` : ""}, ` +
        `不一致=${groupMismatch.length}${groupMismatch.length ? ` (${groupMismatch.map((g) => `${g}:${declared[g]}/${actualGroups[g]}`).join(",")})` : ""}`,
    );

    const loopReports = [];
    let loopOk = true;
    for (const g of ["idle", "walk", "run"]) {
      const arr = Object.entries(clips).filter(([, c]) => c && c.group === g);
      const loopTrue = arr.filter(([, c]) => c.loop === true).length;
      const good = arr.length >= 1 && loopTrue === arr.length;
      if (!good) loopOk = false;
      loopReports.push(`${g}: ${arr.length} clip, loop=true ${loopTrue}`);
    }
    addCheck(
      CAT_ANIM,
      "idle/walk/run 各 ≥1 个 clip 且全部 loop=true",
      loopOk,
      loopReports.join("; "),
    );

    addCheck(
      CAT_ANIM,
      "clip 结构合法（frames>0、dur>0、loop 为布尔、group 非空）",
      clipNames.length > 0 && badClipShape.length === 0,
      `非法=${badClipShape.length}${badClipShape.length ? ` (${badClipShape.slice(0, 5).join(",")})` : ""}`,
    );

    // avatarPose.js：new Function 求值，只取 keys，不拷贝姿势数组
    let poseKeys = null;
    let poseErr = "";
    try {
      const poseFile = path.join(DATA, "avatarPose.js");
      if (!fs.existsSync(poseFile)) throw new Error("找不到 avatarPose.js");
      const sandbox = {};
      new Function("window", fs.readFileSync(poseFile, "utf8"))(sandbox);
      const poses = sandbox.AVATAR_POSES;
      if (!poses || typeof poses !== "object" || !poses.clips || typeof poses.clips !== "object") {
        throw new Error("window.AVATAR_POSES.clips 未定义");
      }
      poseKeys = new Set(Object.keys(poses.clips));
      metrics.anim.pose_clips = poseKeys.size;
    } catch (e) {
      poseErr = e.message;
    }

    // 抽查：idle/walk/run/attack/skill 各挑 2 个 clip（按名称排序取前 2，确定性）
    const sampleGroups = ["idle", "walk", "run", "attack", "skill"];
    const sampled = [];
    const sampledMissing = [];
    for (const g of sampleGroups) {
      const picked = clipNames
        .filter((n) => clips[n] && clips[n].group === g)
        .sort()
        .slice(0, 2);
      if (picked.length < 2) sampledMissing.push(`${g}:仅${picked.length}个可选`);
      for (const n of picked) {
        const exists = !!poseKeys && poseKeys.has(n);
        sampled.push({ group: g, clip: n, exists });
        if (!exists) sampledMissing.push(`${g}/${n}`);
      }
    }
    metrics.anim.sampled = sampled;
    const sampleTotal = sampled.length;
    const sampleHit = sampled.filter((s) => s.exists).length;
    addCheck(
      CAT_ANIM,
      "抽查 idle/walk/run/attack/skill 各 2 个 clip 在 avatarPose.js 中存在（10/10）",
      poseErr === "" && sampleTotal === 10 && sampleHit === 10 && sampledMissing.length === 0,
      poseErr
        ? `avatarPose.js 求值失败: ${poseErr}`
        : `命中 ${sampleHit}/${sampleTotal}: ${sampled.map((s) => `${s.group}:${s.clip}${s.exists ? "" : "(缺)"}`).join(", ")}`,
    );

    if (poseKeys) {
      const missingAll = clipNames.filter((n) => !poseKeys.has(n));
      const extraAll = [...poseKeys].filter((n) => !(n in clips));
      metrics.anim.pose_missing = missingAll.length;
      metrics.anim.pose_extra = extraAll.length;
      addCheck(
        CAT_ANIM,
        "anim_index 全部 clip 与 avatarPose.js 键集合一致（缺失 0 / 多余 0）",
        missingAll.length === 0 && extraAll.length === 0,
        `缺失=${missingAll.length}${missingAll.length ? ` (${missingAll.slice(0, 5).join(",")})` : ""}, 多余=${extraAll.length}` +
          (extraAll.length ? ` (${extraAll.slice(0, 5).join(",")})` : ""),
      );
    } else {
      addCheck(CAT_ANIM, "anim_index 全部 clip 与 avatarPose.js 键集合一致（缺失 0 / 多余 0）", false, `avatarPose.js 求值失败: ${poseErr}`);
    }
  }
}

/* ----------------------------------------------------------------------------
 * 4) 音效
 * -------------------------------------------------------------------------- */
const CAT_SOUND = "音效";
{
  const sm = tryJson(path.join(NATIVE, "sound_map.json"));
  if (!sm.ok) {
    addCheck(CAT_SOUND, "native/sound_map.json 可解析", false, sm.error);
  } else {
    const keys = Array.isArray(sm.data.keys) ? sm.data.keys : [];
    const keySet = new Set(keys);
    const events = sm.data.events && typeof sm.data.events === "object" ? sm.data.events : {};
    const evEntries = Object.entries(events).filter(([, v]) => v !== null && v !== undefined);
    metrics.sound = {
      keys: keys.length,
      unique_keys: keySet.size,
      events_total: Object.keys(events).length,
      events_non_null: evEntries.length,
    };

    addCheck(
      CAT_SOUND,
      "sound_map.keys 非空且无重复",
      keys.length > 0 && keySet.size === keys.length,
      `keys=${keys.length}, 去重=${keySet.size}`,
    );

    const missingKeys = [];
    const badShape = [];
    for (const [name, ev] of evEntries) {
      if (!ev || typeof ev !== "object" || typeof ev.key !== "string") {
        badShape.push(name);
        continue;
      }
      if (!keySet.has(ev.key)) missingKeys.push(`${name}→${ev.key}`);
    }
    addCheck(
      CAT_SOUND,
      "所有 event.key 都在 keys 中（缺失 0）",
      evEntries.length > 0 && badShape.length === 0 && missingKeys.length === 0,
      `event=${evEntries.length}, 形状非法=${badShape.length}, 缺失 key=${missingKeys.length}` +
        (missingKeys.length ? ` (${missingKeys.slice(0, 5).join(",")})` : ""),
    );

    // 9 武器 id 覆盖：枪 → gun.fire/gun.reload.<id>；近战 → melee.swing/hit.<name>；10283 → hit.10283
    const WEAPONS = [
      { id: 10205, name: "转轮手枪", events: ["gun.fire.10205", "gun.reload.10205"] },
      { id: 10214, name: "桃木剑", events: ["melee.swing.woodsword", "melee.hit.woodsword"] },
      { id: 10215, name: "长鞭", events: ["melee.swing.whip", "melee.hit.whip"] },
      { id: 10217, name: "长枪", events: ["melee.swing.spear", "melee.hit.spear"] },
      { id: 10248, name: "伞", events: ["melee.swing.umbrella", "melee.hit.umbrella"] },
      { id: 10281, name: "琵琶", events: ["melee.swing.pipa", "melee.hit.pipa"] },
      { id: 10282, name: "手枪(10282)", events: ["gun.fire.10282", "gun.reload.10282"] },
      { id: 10283, name: "琵琶音波", events: ["hit.10283"] },
      { id: 400005, name: "短管猎枪", events: ["gun.fire.400005", "gun.reload.400005"] },
    ];
    const missingWeapons = [];
    for (const w of WEAPONS) {
      for (const evName of w.events) {
        const ev = events[evName];
        if (!ev || typeof ev !== "object" || typeof ev.key !== "string" || !keySet.has(ev.key)) {
          missingWeapons.push(`${w.id}:${evName}`);
        }
      }
    }
    metrics.sound.weapons_total = WEAPONS.length;
    metrics.sound.weapons_covered = WEAPONS.length - new Set(missingWeapons.map((s) => s.split(":")[0])).size;
    addCheck(
      CAT_SOUND,
      "9 个武器 id 全覆盖（10205/10214/10215/10217/10248/10281/10282/10283/400005）",
      missingWeapons.length === 0,
      `覆盖 ${metrics.sound.weapons_covered}/${WEAPONS.length}` +
        (missingWeapons.length ? ` 缺失事件: ${missingWeapons.join(",")}` : ""),
    );

    // 源数据交叉：sounds.js 的 CZR_SOUNDS keys
    let srcKeys = null;
    let srcErr = "";
    try {
      const soundsFile = path.join(DATA, "sounds.js");
      if (!fs.existsSync(soundsFile)) throw new Error("找不到 sounds.js");
      const sandbox = {};
      new Function("window", fs.readFileSync(soundsFile, "utf8"))(sandbox);
      if (!sandbox.CZR_SOUNDS || typeof sandbox.CZR_SOUNDS !== "object") throw new Error("window.CZR_SOUNDS 未定义");
      srcKeys = Object.keys(sandbox.CZR_SOUNDS);
    } catch (e) {
      srcErr = e.message;
    }
    if (srcKeys) {
      metrics.sound.source_keys = srcKeys.length;
      const srcSet = new Set(srcKeys);
      const notInMap = srcKeys.filter((k) => !keySet.has(k));
      const notInSrc = keys.filter((k) => !srcSet.has(k));
      addCheck(
        CAT_SOUND,
        "sound_map.keys 与源 sounds.js（CZR_SOUNDS）keys 完全一致",
        notInMap.length === 0 && notInSrc.length === 0 && srcKeys.length > 0,
        `源=${srcKeys.length}, map=${keys.length}, 漏=${notInMap.length}${notInMap.length ? ` (${notInMap.join(",")})` : ""}, 多=${notInSrc.length}${notInSrc.length ? ` (${notInSrc.join(",")})` : ""}`,
      );
    } else {
      addCheck(CAT_SOUND, "sound_map.keys 与源 sounds.js（CZR_SOUNDS）keys 完全一致", false, `sounds.js 求值失败: ${srcErr}`);
    }

    // 可选：native/sounds_pack.json
    const packFile = path.join(NATIVE, "sounds_pack.json");
    if (!fs.existsSync(packFile)) {
      metrics.sound.sounds_pack = "absent";
      skipCheck(CAT_SOUND, "sounds_pack.json key 集合 ⊇ sound_map keys", "native/sounds_pack.json 不存在，跳过（可选文件）");
    } else {
      const sp = tryJson(packFile);
      if (!sp.ok) {
        addCheck(CAT_SOUND, "sounds_pack.json key 集合 ⊇ sound_map keys", false, sp.error);
      } else {
        const d = sp.data;
        let packKeys;
        if (Array.isArray(d)) {
          packKeys = new Set(d.map((x) => (typeof x === "string" ? x : x && (x.key || x.id || x.name))).filter(Boolean));
        } else if (d && Array.isArray(d.keys)) {
          packKeys = new Set(d.keys);
        } else if (d && d.sounds && typeof d.sounds === "object") {
          packKeys = new Set(Object.keys(d.sounds));
        } else if (d && typeof d === "object") {
          packKeys = new Set(Object.keys(d));
        } else {
          packKeys = new Set();
        }
        const missingPack = keys.filter((k) => !packKeys.has(k));
        metrics.sound.sounds_pack = { keys: packKeys.size, missing_from_pack: missingPack.length };
        addCheck(
          CAT_SOUND,
          "sounds_pack.json key 集合 ⊇ sound_map keys",
          missingPack.length === 0,
          `pack keys=${packKeys.size}, sound_map keys=${keys.length}, 缺失=${missingPack.length}` +
            (missingPack.length ? ` (${missingPack.slice(0, 5).join(",")})` : ""),
        );
      }
    }
  }
}

/* ----------------------------------------------------------------------------
 * 5) 相机
 * -------------------------------------------------------------------------- */
const CAT_CAM = "相机";
{
  const cam = tryJson(path.join(NATIVE, "camera.json"));
  if (!cam.ok) {
    addCheck(CAT_CAM, "native/camera.json 可解析", false, cam.error);
  } else {
    const c = cam.data || {};
    const required = [
      "fov_tp",
      "fov_fp",
      "dist",
      "pivot_h",
      "shoulder_r",
      "transition_ms",
      "head_bone",
      "move_thresholds",
      "anim_fade_ms",
      "source",
    ];
    const missingFields = required.filter((k) => !Object.prototype.hasOwnProperty.call(c, k));
    metrics.camera = {
      missing_fields: missingFields,
      fov_tp: c.fov_tp,
      fov_fp: c.fov_fp,
      dist: c.dist,
      head_bone: c.head_bone,
    };
    addCheck(
      CAT_CAM,
      "camera.json 字段齐全（fov_tp/fov_fp/dist/pivot_h/shoulder_r/transition_ms/head_bone/move_thresholds/anim_fade_ms/source）",
      missingFields.length === 0,
      missingFields.length ? `缺少: ${missingFields.join(",")}` : "10/10 字段存在",
    );

    const headOk = c.head_bone === 4 && Array.isArray(skeletonBones) && skeletonBones[4] && skeletonBones[4].id === "head";
    addCheck(
      CAT_CAM,
      "head_bone === 4 且指向 skeleton[4]=head",
      headOk,
      `head_bone=${c.head_bone}, skeleton[4]=${Array.isArray(skeletonBones) && skeletonBones[4] ? skeletonBones[4].id : "不可用"}`,
    );

    const fovOk = isNum(c.fov_tp) && isNum(c.fov_fp) && c.fov_tp > 0 && c.fov_tp <= 120 && c.fov_fp > 0 && c.fov_fp <= 120;
    addCheck(CAT_CAM, "fov_tp / fov_fp 在 0~120 范围", fovOk, `fov_tp=${c.fov_tp}, fov_fp=${c.fov_fp}`);

    addCheck(CAT_CAM, "dist > 0", isNum(c.dist) && c.dist > 0, `dist=${c.dist}`);

    const mt = c.move_thresholds || {};
    const restOk =
      isNum(c.pivot_h) && c.pivot_h > 0 &&
      isNum(c.shoulder_r) && c.shoulder_r >= 0 &&
      isNum(c.transition_ms) && c.transition_ms > 0 &&
      isNum(c.anim_fade_ms) && c.anim_fade_ms >= 0 &&
      isNum(mt.walk) && mt.walk >= 0 &&
      isNum(mt.run) && mt.run >= mt.walk &&
      typeof c.source === "string" && c.source.trim().length > 0;
    addCheck(
      CAT_CAM,
      "其余相机参数数值有效（pivot_h>0、shoulder_r≥0、transition_ms>0、anim_fade_ms≥0、move_thresholds.walk≤run、source 非空）",
      restOk,
      `pivot_h=${c.pivot_h}, shoulder_r=${c.shoulder_r}, transition_ms=${c.transition_ms}, anim_fade_ms=${c.anim_fade_ms}, walk=${mt.walk}, run=${mt.run}`,
    );
  }
}

/* ----------------------------------------------------------------------------
 * 汇总 + 报告
 * -------------------------------------------------------------------------- */
const passed = checks.filter((c) => c.status === "pass").length;
const failed = checks.filter((c) => c.status === "fail").length;
const skipped = checks.filter((c) => c.status === "skip").length;
const fatalChecks = checks.filter((c) => c.status === "fail");
const ok = failed === 0;

let conclusion;
if (ok) {
  conclusion =
    `全部 ${passed} 项校验通过（可选跳过 ${skipped} 项）：模型 ${metrics.index_model_keys ?? "?"} 条与清单/皮肤一致且 offset 连续无越界，` +
    `骨骼 ${metrics.skeleton?.bones ?? "?"} 根树深 ${metrics.skeleton?.max_depth ?? "?"}，` +
    `动作 ${metrics.anim?.clips ?? "?"} clip 与 avatarPose 完全对应，音效 ${metrics.sound?.keys ?? "?"} key 覆盖 9 武器，相机字段与取值正常；未发现新老问题。`;
} else {
  conclusion =
    `校验发现 ${failed} 项失败（共 ${checks.length} 项，通过 ${passed}，跳过 ${skipped}）：` +
    fatalChecks.map((c) => `[${c.cat}] ${c.name}`).join("；") + "。";
}

const result = {
  title: "native 数据交叉校验（模型/骨骼/动作/音效/相机）",
  generatedAt: new Date().toISOString(),
  summary: { total: checks.length, passed, failed, skipped, ok },
  checks,
  metrics,
  issues: fatalChecks.map((c) => ({ category: c.cat, item: c.name, detail: c.detail })),
  conclusion,
};

/* 写 Markdown 报告 */
const CATS = ["模型", "骨骼", "动作", "音效", "相机"];
const md = [];
md.push("# 校验报告 · 模型 / 动作 / 音效 / 骨骼 / 相机");
md.push("");
md.push(`- 生成时间：${result.generatedAt}`);
md.push(`- 校验脚本：\`tools/validate_native_tables.mjs\`（Node 无依赖，只读数据）`);
md.push(`- 校验项：**${checks.length}** ｜ 通过：**${passed}** ｜ 失败：**${failed}** ｜ 跳过：**${skipped}**`);
md.push("");
md.push("## 结论");
md.push("");
md.push(conclusion);
md.push("");
md.push("## 通过 / 失败项列表");
md.push("");
for (const cat of CATS) {
  const list = checks.filter((c) => c.cat === cat);
  if (!list.length) continue;
  md.push(`### ${cat}（${list.filter((c) => c.status === "pass").length} 通过 / ${list.filter((c) => c.status === "fail").length} 失败${list.some((c) => c.status === "skip") ? ` / ${list.filter((c) => c.status === "skip").length} 跳过` : ""}）`);
  md.push("");
  for (const c of list) {
    const tag = c.status === "pass" ? "✅ PASS" : c.status === "fail" ? "❌ FAIL" : "⏭️ SKIP";
    md.push(`- ${tag} ${c.name}${c.detail ? ` — ${c.detail}` : ""}`);
  }
  md.push("");
}
md.push("## 关键数字");
md.push("");
md.push("| 项目 | 数值 |");
md.push("| --- | --- |");
const num = (label, v) => md.push(`| ${label} | ${v === undefined ? "-" : typeof v === "string" ? v : JSON.stringify(v)} |`);
num("manifest 模型数 / model_index 模型数", `${metrics.manifest_model_keys ?? "-"} / ${metrics.index_model_keys ?? "-"}`);
num("model_pack.bin 大小（字节）", metrics.model_pack_bytes);
num("offset 相接条数 / 断点", `${metrics.model_pack?.contiguous_links ?? "-"} / ${metrics.model_pack?.gaps_or_overlaps ?? "-"}`);
num("皮肤数 / 引用模型数 / 缺失模型", `${metrics.skin_assets?.skins ?? "-"} / ${metrics.skin_assets?.model_refs ?? "-"} / ${metrics.skin_assets?.missing_models ?? "-"}`);
num("骨骼数 / 最大树深", `${metrics.skeleton?.bones ?? "-"} / ${metrics.skeleton?.max_depth ?? "-"}（${(metrics.skeleton?.deepest_bones || []).join("、") || "-"}）`);
num("hand_L / hand_R 索引", `${metrics.skeleton?.hand_L ?? "-"} / ${metrics.skeleton?.hand_R ?? "-"}`);
num("动画 clips / avatarPose clips", `${metrics.anim?.clips ?? "-"} / ${metrics.anim?.pose_clips ?? "-"}`);
num("动画分组数量", Object.entries(metrics.anim?.groups || {}).map(([g, n]) => `${g}:${n}`).join(" "));
num("抽查命中", `${(metrics.anim?.sampled || []).filter((s) => s.exists).length}/${(metrics.anim?.sampled || []).length}`);
num("音效 keys / 事件数 / 覆盖武器", `${metrics.sound?.keys ?? "-"} / ${metrics.sound?.events_non_null ?? "-"} / ${metrics.sound?.weapons_covered ?? "-"}/9`);
num("sounds_pack.json", typeof metrics.sound?.sounds_pack === "string" ? "不存在（跳过）" : JSON.stringify(metrics.sound?.sounds_pack));
num("相机 fov_tp / fov_fp / dist / head_bone", `${metrics.camera?.fov_tp ?? "-"} / ${metrics.camera?.fov_fp ?? "-"} / ${metrics.camera?.dist ?? "-"} / ${metrics.camera?.head_bone ?? "-"}`);
md.push("");
md.push("## 发现的问题");
md.push("");
if (result.issues.length === 0) md.push("无。未发现新老问题。");
else for (const it of result.issues) md.push(`- [${it.category}] ${it.item}：${it.detail}`);
md.push("");
md.push("> 说明：本脚本只读数据，仅写入本报告；数据文件未做任何修改。");
md.push("");

fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, md.join("\n"), "utf8");

console.log(JSON.stringify(result, null, 2));
process.exit(ok ? 0 : 1);
