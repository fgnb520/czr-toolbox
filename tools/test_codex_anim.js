#!/usr/bin/env node
/* codex-anim.ts 单测 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const out = "/tmp/czr-codex-anim.cjs";
execFileSync(path.join(ROOT, "web/node_modules/.bin/esbuild"), [path.join(ROOT, "web/src/codex-anim.ts"), "--format=cjs", "--outfile=" + out], { stdio: "inherit" });
const A = require(out);
let fail = 0;
const ok = (n, c) => { if (!c) fail++; console.log((c ? "PASS " : "FAIL ") + n); };
ok("套装号解析 suit_14", A.suitNoFromModels(["g_character_x_suit_14"]) === 14);
ok("套装号解析 _suit_7_low", A.suitNoFromModels(["g_a", "g_character_y_suit_7_low"]) === 7);
ok("套装号缺失 → 0", A.suitNoFromModels(["plain", "other"]) === 0 && A.suitNoFromModels([]) === 0);
const clips = { Scott_Skill_1: [[1]], Scott_Suit20_Skill_1: [[2]], Suit25_Scan_1: [[3]] };
ok("皮肤专属优先", A.pickCastClip(clips, "10", 20)[0][0] === 2);
ok("皮肤无 → 角色专属", A.pickCastClip(clips, "10", 99)[0][0] === 1);
ok("都无 → 兜底", A.pickCastClip(clips, "999", 0)[0][0] === 3);
ok("兜底也没有 → null", A.pickCastClip({}, "999", 0) === null);
ok("pickCastClipName 兜底名", A.pickCastClipName("999", 0, () => false) === A.FALLBACK_CAST_ANIM);
ok("pickCastClipName 皮肤命中", A.pickCastClipName("3", 17, (k) => k === "Scott_Skill_1") === "Scott_Skill_1");
console.log(fail ? "FAILED " + fail : "全部通过");
process.exit(fail ? 1 : 0);
