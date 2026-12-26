# 道具/皮肤/攻击动作还原（进行中）

## 已摸清的游戏数据结构
- 游戏资源：`/sdcard/Download/DSH-Go/czr-game/persistentDataPath/bundles/data/animations/`
  - `item/<道具>/...`：每个道具自己的动画（例：`shotgun/`, `gun_nagan/`, `spear/`, `umbrella/`, `pipa/`, `whip/`, `bag/`, `can/`, `radio/`, `jetpack/`, `flashlight/`, `handset/`, `fan/`, `calabash/`）
    - `ani_fpp_*` = 第一人称；`ani_item_*_ctl_cfg` = 该道具的 AnimatorController（状态机→clip）
  - `heros/<角色>/suit<N>/...`：皮肤/套装动作（不同 suit 有各自持枪/攻击片段）
  - `gameplay/`, `actor/`, `avatar/` 等
- 本地 clip 索引：`work_all_clips.json`（1491 条：name → {bundle, path_id, bindings, duration}），采样脚本可复用
  `tools/extract_skill_anims.py`（UnityPy → muscle 55 通道 → 写 `assets/3d/data/motions.js`），随后
  `reference/.../avatar_pose.py` 重生成 `assets/3d/data/avatarPose.js`（必须同步，否则 validTracks 失效）

## 目标脚本 tools/extract_item_anims.py（TODO）
1. 枚举 `animations/item/*` 与 `animations/heros/*/suit*/*` 里的 clip
2. 读 `ani_item_<name>_ctl_cfg.ab` 的 AnimatorController → 状态名/clip 名 → 与 item id/皮肤 对应
3. 选需要的 clip（IdleHold / RunHold / WalkHold / Attack / TakeOut / Reload / AimFire…）
   通过 UnityPy 采样 muscle 曲线写入 motions.js（命名：`I_<item>_<state>`）
4. 重跑 avatar_pose.py → avatarPose.js
5. `animation.js`：
   - `holdClip(id, gun, moving, pace)` 改为按 item id 查表（idle/walk/run/sprint + skin 覆盖）
   - `poseInfo` 的 shot/reload/strike/draw 分支改为查表取对应 item 的片段
6. 校验：`node -e` 检查 MOTION 与 AVATAR_POSES 键数/帧数一致；浏览器冒烟

## 已知映射（当前近似，需要替换成游戏原版）
- 10205 转轮手枪 → Gun_Nagan_*（对）
- 400005 短管猎枪 → ShotGun_*（对）
- 10214 桃木剑 → WoodSword_*（对）
- 10215 长鞭 → Whip_*（对）
- 10217 长枪 / 10248 伞 / 10281 琵琶 / 10269 应急针 → 现在都用 Dagger_* 占位（要换）
- 10164 音响 → Female_Radio_*（对）；10208 腰包 → Bag_3_*（对）；10095 饮料 → Can_*（对）

## 第二轮调查（2026-12-24）
- 参考项目 `work/clips.json`（1095 条）里有第三人称武器动作：
  - ShotGun: AimHold/Reloading/IdleHold/AimFire/Fire/ReloadOpen/ReloadClose/RunHold/SprintHold (9)
  - Gun_Nagan: Hammer/AimShotNon/TakeOut/AimShot/ReloadA/C/…/WalkHold/AimHold/PutAway/Fire/IdleHold (18)
  - Whip: 15 (Attack1-3/Charge/ChargeAttack/AttackReturn*/Run/Idle/Walk/PutOut…)
  - WoodSword: 8 (Idle/Attack_1b/ChargedAttack*/RunHold/TakeOut)
  - Dagger: 8 (AttackA/B/PutAway/Return*/RunHold/IdleHold/TakeOut)
  - Bag: 6 / Can: 6 / Jetpack: 6
- 但 **Spear / Umbrella / PiPa 在现有索引里只有 FPP 第一人称片段**
  （`animations/item/spear|umbrella|pipa` 里只有 ani_fpp_view_*），第三人称片段缺失
- 游戏 APK 里还有一棵 `assets/android/data/animations/...` 的动画资源树（persistentDataPath 那棵是其中一部分），
  下一步可从这里按名字/哈希找 spear/umbrella/pipa 的第三人称 clip
- 皮肤：`animations/heros/<hero>/suit<N>/...`，需要按 suit 再覆盖持枪/攻击片段

## 第三轮（2026-12-24）：脚本已写并跑通
- `tools/extract_item_anims.py`：复用 `reference/.../motion.py` 的 muscle() 采样 33 个第三人称武器片段
  （Whip 蓄力/回收/return、Dagger AttackB/Return/PutAway、WoodSword ChargedAttack a/b/c、Gun_Nagan Aim/Hammer/ReloadB-F/PutAway/FireNon、Bag_1、Can_DrinkShake、Jetpack 6 段）
  → 追加进 `assets/3d/data/motions.js`（85 → 118 组），再跑 avatar_pose.py 重生成 avatarPose.js（118 组，校验通过）
- `animation.js`：匕首近战改按 `bag.seq % 2` 交替 Dagger_AttackA_1 / Dagger_AttackB_1
- 待接：Whip 蓄力/回收、Gun_Nagan AimShot / Hammer、ShotGun ReloadOpen/Close 序列、Jetpack 飞行
- 仍缺：Spear / Umbrella / PiPa 第三人称（数据里只有 FPP）；皮肤 suit 覆盖

## 第四轮（v10.9）
- 霰弹枪换弹接成 Open→Reloading(循环)→Close 三段
- 仍未做：Whip 蓄力、Gun_Nagan AimShot/Hammer、Jetpack 飞行、Spear/Umbrella/PiPa 第三人称（数据里只有 FPP）、皮肤 suit 覆盖

## 第五轮（调查 APK 动画树 + 皮肤 suit）
- APK `assets/android/data/animations/` 只有 94 个包（杂物/表情/部分道具），**没有** spear/umbrella/pipa 的第三人称片段 → 这几个暂时只能用占位
- `animations/heros/<角色>/suit<N>/` 内容统计：大多是登录场景/牵手（handoff），技能类有：
  - alice suit10 revival 2a/2b、f_alice_skill_healing_1
  - scott suit17/20/21 skill_1、augur suit21 attack_01、miya invincible_1/2、spy suit4 invincible_2
  - lea suit5/suit14 smelting_1c、cutie backtracking/give、doll suit11/12 handoff（牵手）
  - xiaoyao suit12 perfectdodge（已在用）、actor clone_end（已在用）、suit25 scan（通用兜底，已在用）
- 皮肤覆盖可按 suit 目录里的同名技能片段替换（如 lea 皮肤 → lea_suit14_skill_smelting_1c）

## 待办：3D 开枪 / 检查角度
- 思路：开枪瞬间用抽到的射击片段（Fire / AimShot / AimHold）驱动角色手臂姿态 → 取右手骨(19)上武器组的朝向 → 与录像里弹道方向算夹角
- 在「开枪视野」的 3D 视角里显示：枪口实际朝向 vs 弹道角 vs 瞄准角（预瞄方向）
- 数据来源：motions.js 里的 ShotGun_Fire_1 / Gun_Nagan_Fire_1 / AimShot 等 + avatarPose 骨架

## 第六轮（v11.3）：动作接入 + 皮肤覆盖 + RETRACE 调查
- 已接入：长鞭蓄力/回收（Charge→ChargeAttack→ChargeRecycle→RecycleIdle，连段后 AttackReturn）、转轮 AimShot/FireNon/Hammer/ReloadA-F、喷气背包 6 段、Bag_1（10209 额外的背包）、Can_DrinkShake。
- 皮肤覆盖：`skills.js SUIT_CAST_ANIM`；新增皮肤动作 5 段（Lea_Suit14 / Scott_Suit20/21 / Augur_Suit21 / MiYa_Invincible_2）→ motions 123 组。
- RETRACE 调查（https://xn--xnxn8c.xyz:8443/，包 f6e446…js 1.78MB + 198580…js 244KB）：
  - 主包内嵌武器动作映射（动作名为 RETRACE 资源内 key）：
    - 10217 长枪：`spear_attack`(Ani_F_Item_Spear_Attack_1a)、`spear_attack2`、`spear_return`、`spear_return2`、`spear_dash`、`spear_dash_back`；`SpearDash(232)` 通道驱动冲刺。
    - 10248 伞：`umbrella_float_idle` + 8 方向 `umbrella_float_{ff,fr,rr,br,bb,bl,ll,fl}`；`Floating(284)=1 + Use=82`，carry=umbrella。
    - 10281 琵琶：`pipa_charge`、`pipa_charge_loop`；`PipaCharge(382)` 通道。
    - 另有弓 bow_charge/bow_draw/bow_charge_loop、whip/woodsword 连段编号表。
  - 帧数据不在 JS 包内，在 `/static/packs/957cc6c18eab9d8b8671352b9e74c261af7252dbd9191e2e1420435e2e5a643d.bin`（970494B gzip，`animations` 资源）；直接 GET 404/需授权：页面先 POST `/resource-key/v2`（SPKI 加密请求体）换 AES-GCM key，`/static/` 下下载 `packs/<sha256>.bin` 后解密 gunzip 得 `dual-animation-assets.json`（bones + clips frames/fps/duration/label）。
  - 结论：RETRACE 可作为长枪/伞/琵琶第三人称动作的目标片段名与采样来源；要取帧需复现它的资源授权接口（本次未继续）。
