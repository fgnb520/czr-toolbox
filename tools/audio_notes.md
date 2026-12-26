# 游戏音频源（超自然行动组）

- 游戏 APK（817MB）：`/data/app/.../com.pi.czrxdfirst-.../base.apk`，用 Shizuku 复制到 `/sdcard/x.apk`（已保留）。
- APK 内音频：`assets/android/bank/*.bnk` + `assets/android/bank/Media/*.wem`（600 个，Wwise Vorbis 48kHz 立体声）
  - 已解压到：`tools/wem_media/`（原始 `.wem`，含 index.json）
  - 事件表：`AkBanksConfig.bts`（7122 个 Play_* 事件名）
  - 事件名→事件ID（Wwise FNV-1 小写哈希）→所在 bank：`tools/sound_event_ids.txt`（1576 条对上）
- 解码：`pip install pyvgmstream` → `pyvgmstream.decode_to_wav_file(wem, wav)`（实测 ok，48k 立体声）
- 待办：事件 → Action → Sound 容器 → wem 的引用链（Wwise HIRC 解析）尚未完成，所以还没法把具体事件对到 wem 文件。
- 复现/续做：直接读 `tools/wem_media/` 与 `tools/sound_event_ids.txt`，不用重新解 APK。

## 追加（第二次解析）
- `Weapon.pck`（7.4MB）里内嵌 270 个 wem（扫描 `RIFF` 抽出），已存入 `tools/wem_media/wp_000..269.wem`
- 解码特征：31 个"枪声类"候选（时长 0.15–1.2s 且峰值>0.6），例如 wp_010/023/044/045/048/074/103/105/106/108/112/119/123/125/131...
- `Player.pck`(216) / `Props.pck`(279) 也有内嵌 wem，可按同法（找 RIFF）抽出
- 事件名→wem 的精确映射（HIRC）仍未打通

## 打通事件 → wem（第三次，2026-12-24）
- 解析器：wwiser（github bnnm/wwiser，codeload 下载 zip 到 /tmp/wwiser-master）
  - 对所有 bank：`python wwiser.py "/tmp/banks/*.bnk"` → banks.xml（46MB，1742 CAkEvent）
  - 事件哈希（FNV-1 小写）在 sound_event_ids.txt；用 XML 的 CAkEvent → ulActionID → CAkActionPlay.idExt → 容器 ulChildID → CAkSound.sourceID
  - 结果：`tools/sound_map.json`（1541 事件 → sourceID 列表）
- sourceID → wem：
  - pck 索引（AKPK）：offset 48 起 count，每项 5×u32 [id,?,size,offset,?]，offset 相对 DATA 段起点
  - bank 内嵌（有 DIDX+DATA 的 bank）：DIDX 每项 (id,offset,size)，offset 相对 DATA 段起点
  - 已全部提成 `tools/wem_media/s_<sourceID>.wem`（共 3537 个）
- 已选定并解码进 App：`assets/3d/data/sounds.js`（base64 WAV，11 类：shot_shotgun/shot_nagan/reload_*/step_run/step_walk/impact/spear/umbrella/pipa/whip）
  - 来源事件：Play_ShotGun_Fire / Play_Nagan_Fire / Play_ShotGun_Reload / Play_Nagan_Reload / Play_FootSteps_FastRun / Play_FootSteps_Walk_Slow / Play_ShotGun_Bullet_Impact / Play_Weapon_Spear_Attack_1_a / Play_Umbrella_Attack_1_a / Play_Weapon_PiPa_Attack / Play_Weapon_Whip_Whoosh_attack
- 播放：`assets/3d/audio.js` 的 CZR_AUDIO_TICK(s)，在 loadout.js refreshLoadout 每帧调用（开枪/换弹/近战/脚步）
