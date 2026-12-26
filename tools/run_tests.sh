#!/usr/bin/env bash
# 一键自检（前端 TS + 打包 + 全部单测）。用法：bash tools/run_tests.sh
set -e
cd "$(dirname "$0")/.."
echo "== tsc =="
( cd web && ./node_modules/.bin/tsc --noEmit )
echo "== build =="
( cd web && node build.mjs > /tmp/czr_build.log && tail -1 /tmp/czr_build.log )
for t in test_skills test_origin_detect test_anim_v113 test_web test_codex_data test_storage test_storage_v2 test_model_format test_docs_keys test_docs_modules test_record_voice test_record_state test_rcd_util test_audio_util test_camera_cfg test_sound_map test_sound_pack test_tavern_gacha test_tavern_shop test_tavern_cooldown test_tavern_affinity test_tavern_dress test_tavern_chat test_tavern_loot test_tavern_monster test_codex_anim test_model_weights test_model_pack test_tavern_wx test_tavern_api test_anim_index test_item_actions test_validate_native_tables test_sound_full; do
  if [ -f "tools/$t.js" ]; then echo "== $t =="; node "tools/$t.js" > /tmp/czr_$t.log 2>&1 && tail -1 /tmp/czr_$t.log || { tail -20 /tmp/czr_$t.log; exit 1; }; fi
done
echo "✅ 全部自检通过"
