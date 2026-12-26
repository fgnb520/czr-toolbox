# ⚠️ 铁律（2026-12-25 用户再次强调）：**任何上传 GitHub 的动作（Release / asset / update.json / hot.json / notice.json / 文件推送）都必须等用户主动说「上传」才做，不许自行上传、不许超时重试上传**；不要 git commit。

浮光超自然回放系统 · 交接文档（v11.2）

> 音频源已缓存：`tools/wem_media/`（600 个 wem + index.json）、`tools/sound_event_ids.txt`（事件名→哈希→bank）、`tools/audio_notes.md`；APK 副本 `/sdcard/x.apk`。详见 audio_notes.md。

> 项目路径：`/root/workspace/czr-replay`（proot Ubuntu 24.04，Android 手机内）
> 当前版本：**v1.02**，`versionCode 3`，`versionName "1.02｜抖音浮光制作"`，包名 `com.czr.replay`（应用名：浮光超自然工具箱）
> 最新 APK：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.02.apk`
> 源码归档：`/sdcard/Download/DSH-Go/czr-replay-source-v9.3.tar.gz`（已排除 build/、reference 数据/依赖、assets/3d/data/models 等大缓存）

## 一、构建与发布
```bash
cd /root/workspace/czr-replay
./build_apk.sh                 # 约 30~60s，产出 build/app.apk（aapt2 只打空 assets，zip 追加资源）
cp build/app.apk "/sdcard/Download/DSH-Go/浮光超自然回放系统-vX.Y-3d.apk"
```
- 签名：`czr.ks`（alias `czr` / 密码 `czrpass`），Manifest 在 `AndroidManifest.xml`（versionCode / versionName 这里改）。
- 设置面板底部版本文字在 `assets/3d/record.js` 的 `openStylePanel` 里，与 Manifest 同步改。
- APK 安装到主用户需用户自己点开安装器（proot 无权限直接装主用户）。
- 无头验证：`cd /tmp/pw`，脚本 `test_list7.js` / `test_list_async.js` / `shot_list.js`；静态服务器 `python3 -m http.server 8799 --directory /root/workspace/czr-replay/assets/3d`（测试前起好）；分析构建验证 `/tmp/test_analysis.js`（Node VM 加载样例数据跑 `CZR_ANALYSIS.prepare()`）。
- WebGL 无头不可用（headless shell / full chromium 都无法创建上下文），3D 逻辑靠代码审查 + Node VM + 真机反馈。

## 二、App 架构
### Java（`src/com/czr/replay/MainActivity.java`）
- WebView 入口 `file:///android_asset/3d/list.html`。
- Bridge 方法：`status()`、`request()`（Shizuku 授权）、`openShizuku()`、`requestStorage()`、`scanRecordings()`（同步扫描：Download/DSH-Go、Download/DSH-Go/Record-export、游戏 Record/*/*.rcd 经 Shizuku stat）、`scanRecordingsAsync(reqId)`、`parseMetaBatch(itemsJson)`、`parseMetaBatchAsync(reqId, itemsJson)`、`saveRecording(path, destDir)`、`saveRecordingAsync(reqId, path, destDir)`、`prep(path)`（判能否直读，返回 `https://czr.local/recording.rcd` 由 `shouldInterceptRequest` 流式返回，否则 Shizuku `cat`）、`setOrientation`、`shareHtml`。
- 元数据读取：`readHeadTail`（头部 240KB + 尾部 1KB，尾部解析对局时长 `parseDurationTail`），`parseMetaFromHead` 解析 own UID + 玩家（uid/name/role/team）；缓存 `getFilesDir()/record_meta.json`（key=`path|mtime|size`）。
- `parseMetaBatchAsync`：一次 Shizuku shell 批量读多个文件（`head -c 240000; printf '__CZRS__'; tail -c 1024; printf '__CZRE__'`）按标记解析；失败回退逐个；JS 批大小 16。
- Shizuku 命令执行：`sh(cmd)` / `readProcessWithTimeout(proc, ms)` 采用**看门狗线程**（当前线程读输出，守护线程超时 destroy）。注意：不要改回 `waitFor(timeout)` + 独立读取线程，ShizukuRemoteProcess 上不可靠会导致游戏录像列表为空。
- `scanRecordingsAsync` 只回传**基础信息**（remove players、metaDone=false），避免 400 局玩家 JSON 超过 WebView Binder 限制导致回调丢失；角色/时长由 `parseMetaBatchAsync` 分批补。
- `saveRecording`：仅允许 `/sdcard/Download` 内；直读复制，失败或源在 Android/data 时用 Shizuku `cat >`；同名自动 `-1` 后缀。
- 权限：`INTERNET`、`MANAGE_EXTERNAL_STORAGE`、`READ_EXTERNAL_STORAGE(maxSdk 32)`；保持屏幕常亮。

### 列表页（`assets/3d/list.html`）
- 玻璃拟态 UI；流程：Shizuku 状态检查（未运行→提示打开；运行未授权→自动请求一次）→ `scan()`（异步桥接 + 4s 超时同步回退 + 1.5s 状态轮询兜底 + visibilitychange 复查）→ 卡片列表 → `pumpMeta()` 异步分批读角色/时长原地更新。
- 功能：搜索（录像号/玩家名/角色名<100）、角色筛选（主角玩的/别人玩的、动态 chips）、时间范围、排序（最新/最早/收藏优先/最近打开）、收藏（localStorage `czr_favs`）、偏好 `czr_prefs`、横竖屏记忆 `czr_orient`。
- 点击录像 → 底部液体玻璃动作面板：**打开回放 / 下载录像（选目标目录，支持自定义 Download 下文件夹）/ 收藏 / 取消**；弹层 `openSheet` / `showDownloadSheet` / `startDownload`。
- 注意：`.sheet` 基础样式是 `position:absolute; left:0; right:0; bottom:0`，液体玻璃覆盖样式里**不要**加 `position:relative`（曾导致面板跑到屏幕上方）。

### 3D 回放页（`assets/3d/index.html` + 脚本）
脚本顺序：three.min → data/index → world → render → environment → wardrobe → motions → unityPose → avatarPose → icons → animation → character → hand → loadout → player → rcd → item_names → record → weapon_cd → analysis。
- `record.js`：`loadPick(path)`：`Android.prep` → XHR（带进度）→ **Web Worker `rcd_worker.js` 解析**（`convertRcd`，30s 超时/失败回退同步）→ `REPLAY_CACHE` → `openGame`；顶部按钮注入：退出回放/横屏/分析/设置/使用说明；语音播放（`CZR_VOICE.tick`）；设置面板（`openStylePanel`，液体玻璃）：绘制开关（弹道/伤害/血条/距离）+ 颜色（弹道/血条/体力条）+ 4 队颜色；`CZR_STYLE` 存 localStorage `czr_style`，`syncAnalysis()` 同步 `CZR_ANALYSIS.show`。
- `player.js`：选人 `select(p)`、模式 `setMode`（third/first/free/map）、自由视角移动、**模式按钮组可拖动**（`#modeDrag`，位置存 `czr_modes_pos`，默认左上）、点击画面切换纯观察模式、地图筛选 `#mapFilters`（队伍/玩家多选，`window.mapVisible`）、时间轴事件提示（拖动/悬停靠近标记显示事件）、`help()` 使用说明、主循环错误兜底（3D 异常切战术地图）。
- `render.js`：Three.js 场景/camera/地图；DPR≤1.75；`explorer()` **火柴人兜底模型**；`draw3D` 严格跟随录像 look（第三人称肩部偏移但朝向 1:1，第一人称眼位）；`drawNameplate3D` 画他人卡片（角色头像+名字+角色+距离+HP 数值/体力条，血条/距离受设置开关控制），当前玩家小血条；`drawMap` 战术地图（轨迹/点/标签：名字·角色·HP·距离，受地图筛选/设置控制）；`alignInBody` 骨骼挂点武器朝向。
- `character.js`：`profile(p)` 皮肤解析：只认 `WARDROBE.clothes[id][2]` 有模型件；**任何穿着件缺模型 → 整套回退角色原皮**（原皮含 hair/head/suit + 原皮 extras）；无套装则 `baseplayer_program` + 头套；`buildRigBody` 20 骨骼（0骨盆 1脊椎 2胸 3上胸 4颈 5头 6+四肢），**命名 socket**：`back/backLow/waistR/waistL/hipBackL/chest/headTop/bagPendant`；type5 背包→back，type12 挂饰→有包时 `bagPendant`（背包左下角），无包时 `hipBackL`（左后腰）；武器挂右手 `b[19]`，枪械竖直握持（`gp=1.28+...`）；喷气背包只要在物品栏就画背后且上升/腾空喷火，腰包仅当前选中显示。
- `analysis.js`：`CZR_ANALYSIS`：`build()` 生成 `A.shots`（枪械开火 extra78 + 近战命中由受击行 extra37 聚合）、`A.alerts`（弹道 vs 开火瞬间瞄准方向插值 `lookDirAt`，≥15°；开枪间隔 < `WEAPON_FIRE` 武器最小间隔；子弹归属匹配用时间+几何）、`A.damages`（同刻同源合并，实扣 vs 原始伤害；莉莉附身 30% 免伤：每弹丸 floor(dmg×0.7)，转轮 60、猎枪最多 12×10；`dmgAfter`）、`A.report`。3D 叠加：弹道（完整记录路径淡色 + 亮色拖尾 240ms + 弹头光晕 + 枪口火光；存活 900ms）、瞄准射线（默认关闭）、命中十字/圆环/伤害飘字、回血；`tick()` 弹道异常提示条 `#guardToast`；侧栏「分析」；分析面板 tabs：瞄准分析/战报（按队伍分组卡片+队伍筛选+死亡次数）/伤害事件（点击切到造成伤害者视角）/道具栏（7 格按 7,1..6 排序）/局内记录（聊天+语音）；**导出复盘报告**（含截图/战报/异常/明细/聊天，`Android.shareHtml` 存 `下载/超自然回放/浮光复盘_*.html`）。
- 3D HUD：`#subject` 左下玩家面板；道具栏底中（7 格：slot 7 在 slot 1 左侧）；时间 `对局 HH:MM`（08:00 起，1 现实分钟=1 游戏小时）；底栏时间轴（事件标记红/绿/蓝，拖动提示事件描述）、播放/速度/语音。
- 关键数据：`extra[78]` 开火事件 `[t,0]`；`extra[37]` 受击行 `[t,attacker,victim,count,x,y,z,dmg,...]`（xy z 毫米）；`hp` 行 `[t,hp,delta,kind,attacker,max]`；`look` 行 `[t,dx,dy,dz]`（方向向量，非归一）；`pos` mm；子弹 `pts=[t,x,y,z]` 米；`extra[149]` 技能事件（语义未完全确认）。

### 资源/数据管线（`reference/Preternatural-Match-Replay-System`）
- 参考上游 `Jiaozi06/Preternatural-Match-Replay-System`（已同步最新 main 到 2026-12-21，仅细节差异）。`PRETERNATURAL_GAME_DIR=/sdcard/Download/DSH-Go/czr-game`（游戏 bundle 缓存副本）。
- `wardrobe.js`：roles 全部 22 角色（名字+原皮 ids）+ clothes 670（393 有模型）+ items 20 + skins 152。模型在 `assets/3d/data/models/`（665+ 个，约 242MB）。
- 已补：所有 401 个录像实际穿过的 385 件时装中，仅剩 `20000235` 丹砂（阿念，源 bundle 手机里没有）缺模型 → 回退原皮；18 个 type20 表情特效忽略。小黄默认装 6 件游戏无源 → baseplayer_program。
- 修复过 12 个偏移/悬空模型（daoshi_head_11、augur_head_1_low、augur_hair_20_low、alice_head_9、alpha_head_9、xiaoyao_head_12、glass_5、o_bag_20、lea_suit_14 等），脚本思路见对话；模型原始备份在 `reference/.../data/models`。
- 401 录像扫描头副本（曾放 `Record-export` 上级 `rcdheads` 造成列表 0.2MB 污染，已删除；不要放 .rcd 到 `/sdcard/Download/DSH-Go` 一级/二级目录）。

## 三、最近修复记录（v8.7 → v9.3）
- v8.7：补回 list.html 丢失的 `RANGE_L/SORT_L/getRecent/openSheet/closeSheet`（列表空白根因）；Java `scanRecordingsAsync` 移回 Bridge；Shizuku 超时；异步扫描+轮询。
- v8.9：`rcd_worker.js` Web Worker 解析 42MB 录像（主线程不卡）；动作面板加下载；标题改回浮光超自然回放系统。
- v9.0：列表页/3D UI 玻璃拟态重绘。
- v9.1：面板液体玻璃（动作/下载/设置/分析/血条等）。
- v9.2：`scanRecordingsAsync` 回传瘦身（去 players），避免 WebView 回调超 1MB 失败。
- v9.3：修复 `.sheet` 被液体玻璃样式覆盖 `position` 跑到上方；`sh()`/`readProcessWithTimeout` 改回看门狗读取（修复只显示下载那 1 个录像）。
- v9.3 性能优化（未改版本号/Manifest）：
  - `analysis.js`：玩家/受击/掉血行建索引 + 时间窗口二分；弹道只处理当前时间附近活跃项；渲染命中/回血只遍历时间窗内数据。构建结果与优化前快照逐字段一致，Node 基准 395~626ms → 41~47ms。
  - `rcd.js`：`append` 去掉每次 `slice` 分配；清理冗余 `fields` 调用；42MB 样本解析 8.3s → 4.9s，解析结果 SHA-256 一致。
  - `list.html`：搜索只重绘列表/统计（90ms 防抖 + 中文输入法组合输入保护），输入框不再重建；缓存最近打开记录；`recordMap` 替代重复 `find`；轮询不再整页重绘抢输入焦点。
  - `record.js`：语音播放窗口二分查找，不再每帧遍历整局语音。
  - `player.js` / `loadout.js`：缓存侧栏事件行与 DOM 引用，事件高亮二分，血条样式相同则跳过重写。
  - `index.html`：修复底部按钮区多出的一个 `>` 文本。
  - `list.html` 底部面板：拖柄扩大可抓区域并支持跟手下拉关闭/回弹，面板打开时锁定背景滚动，修复拖动穿透到后面列表的问题。
  - 列表页/回放页：人物列表按队伍 1→4 排序；点空白遮罩先下滑淡出再关闭（不再是瞬间消失）。
  - 3D 页：第一/第三人称按钮合并为 `#personBtn`，点击在第三/第一人称间切换；`V` 快捷键保留。
  - 模型：`shapeParts` 增加手腕饰品权重修正（逍遥 suit_1/6/9 等手环原本误绑躯干 bone 3 → 改绑手骨 19/12）；喷气背包/腰包锚点同时跟随骨骼旋转。
  - 莉莉附身：`render.js isPossessing()` 检测角色 8 与其他玩家距离 <0.25m 视为附身，隐藏莉莉本体模型、名牌与地图标记（分析叠加层同步隐藏）。
  - 弹道：`CZR_STYLE` 新增 `trailColor`、`trailLife`（设置面板可调拖尾颜色与存在时间 0.3~3.0s）；弹道拖尾/光晕按设置渲染并加粗。
  - 近战：修正多段受击行坐标解析（取 count 组有效坐标，缺失回退到受击者位置），`A.shots` 近战记录增加 `attackDist`/`weaponId`；侧栏/分析列表/报告/3D 飘字显示攻击距离；距离超过武器常规值且明显高于同武器多数命中时生成 `melee_range` 异常提醒。道具攻击动作匹配修复（琵琶音波 10283 等，窗口内搜索攻击事件）。
  - 关键修复：`buildRigBody` 挂件循环 `for (const part of modelWeapon(...))` 对 Three.Group 迭代会抛异常，导致所有带挂饰/背包的非原皮模型 `body.userData.bones` 未赋值、动作不生效；改为 `g.add(modelWeapon(...))`。无头 WebGL 改用 `--enable-unsafe-swiftshader` 可跑，并设置 `gl.debug.checkShaderErrors=false` 规避软件 GL 的 null shader log；实测样片 worldReady=true、所有角色 bones=true、手部骨骼随时间转动、非原皮无报错。
  - 动作数据：参考游戏 AnimatorController 状态表 TOS 确认节点映射（桃木剑 Use==46→WoodSword；天下第一剑 Use==7→Sword；霰弹枪 Use==12→ShotGun；音响→Female_Radio；腰包→Bag_3），`motion.py` 扩到 76 个片段并重生成 `motions.js`/`avatarPose.js`（新增 WoodSword/ShotGun/Dagger 持握/Bag_3/Can/Radio 等）；`poseInfo` 按道具选择正确持握/开火/换弹/挥击片段。设备端只有 FPP 视图片段，长枪/伞/琵琶/应急针的专属第三人称片段在源目录缺失，暂用 Dagger 持握占位；`czr-game` 已补齐设备上现存的全部 1013 个 animations 文件 + 460 个 animclip 文件。
- v9.4：**弹道起点异常（头顶/脚底/背后/头顶上方）检测上线**（versionCode 66）
  - `analysis.js` 新增 `fitBulletRay`（前 5 个轨迹点做三维直线最小二乘拟合）、`verticalSpeed`、`medianOf`、`originPartName`/`originAlertDetail`；
  - 在「弹道方向 vs 瞄准方向」匹配循环里采样：`up`（弹道直线在玩家位置处相对眼位的高度，沿视线垂直轴）、`fw`（沿视线方向偏移）、`hres`（水平残差）；
  - 基准取同武器（≥6 条稳定样本）`up` 中位数，不足用全录像中位数（≥12 条），再不足用 0.78m；只统计 `|垂直速度| < 1.5m/s` 且 `hres < 0.85` 的样本（跳跃/下落时 pos 与子弹时间戳不同步，噪声大，跳过；同一次开火有一半以上是空中样本也跳过）；
  - 判定（每个 shot 的弹丸样本取中位）：`hRel = up + 1.62 < 0.6` → 脚底；`du < -0.55` → 头顶；`du > 0.55` → 头顶上方；`fw > 0.35` → 背后；告警 `kind: "origin"`，并写 `shot.bulletOrigin`；
  - 侧栏 / 分析面板 / 导出报告 / guardToast 四处显示「子弹从头顶/脚底/背后/头顶上方射出」，分析面板逐枪明细加 `bulletOrigin` 标记；
  - 样例 `5524527323743`：命中 1 条 — t=405379 夜花晓晓 转轮手枪，仰角约 56° 时弹道直线正好穿过眼位（up≈0，du=-0.75，hres=0.007）→ 判「头顶」；其余 322 条地面样本无新增告警；
  - 测试：`tools/test_origin_detect.js`（真实样例断言 + 合成 head/foot/high/back 四种场景）；
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.4-3d.apk`（SHA-256 `dd409da133bc00938385261767341ab3c6225b350c7786d38feec0c4109fc1ae`）
- v9.5：**角色技能栏 / 技能冷却与效果还原上线**（versionCode 67）
  - 数据来源：`config.ab` 的 `UGC2SkillConfig`（名称/描述/图标/冷却：field11=名称 key、14=描述 key、12=图标名、48=冷却毫秒）、`roleconfig` field6（角色→技能 id 列表）、`TranslateConfig` 文本、图标 bundle `icon_common2/3` 的 Texture2D；导出为 `assets/3d/data/skills.js`（`window.CZR_SKILLS`：73 技能 / 20 角色 / 65 个 64×64 图标 dataURL，453KB），脚本 `tools/extract_skills.py` 可重导。
  - `rcd.js` 新增技能实体解析：频道 **84**（`[owner, skillId, link]` 创建）、**150**（`[cur, max, …]` 冷却序列）、**151**（`[charges, cur, max, maxCharges]` 充能/就绪）、**181**（冷却速率 100/150）；挂到 `player.skills`（`{e, owner, skillId, link, cd, st, rate}`），样片 10 人共 58 个技能实体。
  - `skills.js`（新）：底部技能栏（`#skillbar`）。当前玩家显示技能图标 + 冷却遮罩 + 剩余秒（150 的 cur/1000）+ 充能次数（151 charges），就绪高亮；悬停显示技能名/冷却/游戏内描述。
  - 技能发动（`extra[149]`，技能实体 e 对应 `player.skills`）：技能栏闪框 + `#skillToast` 显示「技能名 · 效果类型」+ 描述；效果类型按描述关键词分类（治疗/隐匿/召唤/位移/增伤/探测/防御，颜色区分）。
  - 事件/时间轴：`player.js makeEvents` 加入「技能 · 游园惊梦【召唤】」样式事件（日志页/时间轴）；`analysis.js` 局内事件技能名改中文。
  - 校验：`tools/test_skills.js` 全过；无头 Chromium（900×520）：技能栏 3 个（月：游园惊梦/圆场步/登台亮相）、t=118800 冷却 100%/80s、t=120000 49.3%/39s、toast 正常、无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.5-3d.apk`（SHA-256 `7175de12d7413650471d9632e1172ae4b22df74a27521a49a19ce8d57a45fbaa`）
- v9.6：**名牌技能冷却 / 技能施放动作 / 技能特效**（versionCode 68）
  - 名字牌：`render.js drawNameplate3D` 在头像与名字之间（名字左侧）画每个技能的 14px 圆形图标：冷却饼图 + 剩余秒 + 就绪/施放边框（`skills.js CZR_SKILL_STATES()` 供数）；手动截图验证 4 个技能图标正常。
  - 技能动作：`tools/extract_skill_anims.py` 从本地动画 bundle 采样 9 个技能动作（`Xiaoyao_PerfectDodge_1` / `Actor_Clone_end_1` / `Suit25_Scan_1` / `Alice_Skill_Healing_1` / `Cutie_Skill_Backtracking_1` / `Cutie_Skill_Give_1` / `Lea_Skill_Smelting_1c` / `Scott_Skill_1` / `MiYa_Invincible_1`）→ `motions.js` 76→85 组；`avatar_pose.py` 重生成 `avatarPose.js`（85 组，`bakedClips` 正常加载）。
  - `animation.js`：`motionDrive` 增加 `cast`（`CZR_SKILL_CAST` 找最近 149 事件）；`poseInfo` 施放期间优先播放角色技能动作（键在 `skills.js ROLE_CAST_ANIM`：2 爱丽丝/5 逍遥/10 爱德华/11 兰/12 小满/14 月/15 米娅，其余用 `Suit25_Scan_1`）。
  - 技能特效：`render.js drawSkillFx`（在 draw3D 名牌之后调用）——施放时按效果类型画地面椭圆光环（隐匿虚线、召唤/探测双环、增伤尖刺、治疗十字、位移竖线、防御护盾）+ 技能名浮字，颜色取效果类型色。
  - 规则对账：`UGC2SkillConfig` field48 冷却与录像 150 的 max 有 10 项一致；`22 与你同行`(配置 0 / 录像 1000)、`45`(30000)、`58 暗流涌动`(0 / 10000) 以录像为准；181 是全局冷却速率（100/150，150% 时 30s 冷却 20s 走完）；151 首字段=充能次数（逍遥 2 层）；149 的 80 条里 71 条 500ms 内 150 归满。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.6-3d.apk`（SHA-256 `5052a2573239f511fcc0053c841a8d76bc51c2c39489dcc9b66a380e8c6275b4`）
- v9.7：**主动/被动技能区分 + 技能动作细化**（versionCode 69）
  - `skills.js` 新增 `skillActive()`：150 冷却 max>0 或存在 149 施放事件的算主动，其余为被动；技能栏与名牌只显示主动技能（被动不再显示冷却图标），`CZR_SKILL_CAST` 对被动返回 null（不放动作/特效）。
  - 样片结果：月=游园惊梦/登台亮相（圆场步等被动隐藏）；逍遥=遁影藏踪；莉莉=与你同行/出窍；无心=匿影潜行/暗流涌动。
  - 动作细化：施放淡入 90ms、淡出 260ms；施放只接管上半身（`applyBaked` 的腿部仍取 `motion.values.rig` 移动动作），跑动中施放不再僵腿；`label` 不再叠「冲刺 ·」前缀。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.7-3d.apk`（SHA-256 `176f9a50579cf40a3be0a11d80a7480c7c9bab09bc5f036c226ba0790b3b8ce4`）
- v9.8：**技能施放动作真正全身接管（含腿部）**（versionCode 70）
  - 根因：`applyBaked(b, lower, upper)` 的腿部用 `lower`；v9.7 传的是 `motion.values.rig`，所以施放时腿仍是移动动作（只接管了上半身）。
  - 修复：`poseInfo` 返回 `castW`；`character.js moveBody` 的 baked 分支改为 `lowerRig = castW ? mixRig(motion.values.rig, v.rig, castW) : motion.values.rig`，castW→1 时全身（含腿）一起过渡到技能动作；删除 v9.7 的“腿覆盖回 base”代码；非 baked 分支 `curve()` 同样按 castW 混合 v 与 motion。
  - 验证（无头 Chromium）：逍遥 t=211600 castW=1 / poseName=Xiaoyao_PerfectDodge_1 / leg6、leg13 四元数与技能动作一致（差 0，此时 speed=25 仍在跑）；无心 t=121800 castW=1 / Suit25_Scan_1 / 腿部同样接管；非施放（castW=0）腿部回到移动动作。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.8-3d.apk`（SHA-256 `e088a7b2c4cf39bd408880541e12940666c5db2366d7664f9c872440ece45b5a`）
- v9.9：**切道具动作打断技能动作**（versionCode 71）
  - `animation.js poseInfo`：切道具（拔出，bag.draw 且为枪/桃木剑/长鞭/音响/腰包）分支提到技能动作之前；拔出时 `casting=false`、`castW=0`，技能动作不再接管。
  - `skills.js castState`：施放之后若 `inventory` 的手持物品发生变化（切道具），直接返回 null，打断后不再恢复播放。
  - 验证（无头 Chromium，逍遥 t=232564 释放后 232776 切枪）：t=232700 仍是 Xiaoyao_PerfectDodge_1 / castW=1；t=232800 draw=true → poseName=Gun_Nagan_TakeOut_1 / castW=0 / cast=null；t=234600 再切腰包 → Bag_3_TakeOut_1；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v9.9-3d.apk`（SHA-256 `4dbe2bbb76f8bcbeb063908bcfb8158492e81cd0b5a0cdf9786d16cb33e63a96`）
- v10.0：**列表页体验：分队伍详情 + 启动动画 + 每日公告**（versionCode 72）
  - 录像详情 `openSheet` 按队伍分组：`.team-row` + `.team-tag`（队伍 1-4 用不同颜色）+ 队伍间虚线分隔；玩家 chip 不再带「· 队N」。
  - 启动动画 `#splash`：旋转双环 + 标题 + 副标题，1.9s 后淡出移除。
  - 每日公告 `#noticeWrap`：localStorage `czr_notice_day` 记 YYYY-MM-DD，当天第一次打开在启动动画后弹一次；文案「本应用由 **抖音超自然浮光** 加工制造」+「去抖音关注」按钮（`Android.openExternal` 打开 `https://www.douyin.com/search/超自然浮光?type=user`，无桥接口时 `window.open`）+「知道了」/点遮罩关闭。
  - Java `Bridge.openExternal(url)`：`ACTION_VIEW` + `FLAG_ACTIVITY_NEW_TASK`（runOnUiThread）。
  - 验证（无头 Chromium 412×900，mock Android）：启动动画出现→out→移除；2.3s 公告出现文字正确；点关注 → openExternal 收到 douyin URL；点知道了关闭；`5524527323743` 详情 3 个 team-row（队伍1/2/3 各 2 人）；刷新后当天不再弹公告；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.0-3d.apk`（SHA-256 `df71b13032710287a5b94e38df65f2b8f03d9a924e5691d073af13ce1acdce2b`）
- v10.1：**公告抖音跳转改用分享短链**（versionCode 73）
  - `list.html` `DOUYIN_URL` = `https://v.douyin.com/gJhQjyCobws/`（替换原搜索页链接）；无头测试确认 `Android.openExternal` 收到该链接。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.1-3d.apk`（SHA-256 `db59f69f4aea199b6e2e59a1cb789c7e8f685537c006f0dce6e68a892c38e5b0`）
- v10.2：**云更新（应用内检查更新 → 下载 → 安装）**（versionCode 74）
  - Java Bridge 新增：`appVersion()`（{code,name}）、`fetchText(reqId,url)`（`window.onFetch(id,ok,text)`）、`downloadUpdate(url,name,sha256)`（MediaStore 存到 下载/DSH-Go → SHA-256 校验 → ACTION_VIEW 拉起系统安装器，回调 `window.onUpdateProgress(pct)` / `onUpdateResult(ok,msg)`）。
  - `list.html`：顶栏「更新」按钮；`UPDATE_URL` 常量（或在 localStorage 写 `czr_update_url`）指向 update.json；启动后每天自动静默检查一次（`czr_upd_date`）；`#updateWrap` 弹窗（版本号/更新说明/立即更新/稍后）。
  - `tools/make_update_json.sh`：生成 `build/update.json`（versionCode / versionName / url / size / sha256 / notes）。
  - 验证（无头 Chromium mock）：启动 3.2s 后自动检查 → 弹 v10.2 弹窗（当前 v10.1｜…）；点立即更新 → `downloadUpdate(url, 浮光超自然回放系统-v10.2-3d.apk, sha)`，进度 42%、结果「下载完成，已打开系统安装器」；点稍后关闭；无报错。
  - 用法：把 APK 和 update.json 传到 GitHub Releases / Gitee / 任意静态托管，改 `UPDATE_URL`（或 localStorage `czr_update_url`）后重新打包即可。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.2-3d.apk`（SHA-256 `83d92b16837c582bd6d6cfe9725eec2e42078526ed0fe2747425985df6893023`）
- v10.3：**脱离 DSH-Go + 文件夹选择器 + 开枪视野图 + 画面细节优化**（versionCode 75）
  - 脱离 DSH-Go：下载面板默认目录改 `/sdcard/Download/超自然回放`，删掉 `下载 / DSH-Go` 选项；更新包 MediaStore 目录改 `Download/超自然回放`（错误文案同步）；scanRecordings 增加 `Download/超自然回放` 扫描（旧 DSH-Go 仅兼容保留）。
  - 文件管理器选文件夹：Java `Bridge.pickFolder()` → `ACTION_OPEN_DOCUMENT_TREE`（`REQ_FOLDER=1002`）→ `treeDocToPath()` → 回调 `window.onPickFolder(ok, path)`；列表下载面板去掉手填输入框，改「选择其他文件夹…」，选中后直接保存到该目录（`czr_dl_dir` 记住）。
  - 分析面板新增 tab「开枪视野」：`bulletsInfo`（每颗子弹方向/偏角/速度 m/秒/是否命中——命中点按射线最近距离贪心配对，阈值 1.2m；单发兜底）；`victimVy`（目标开枪/命中瞬间竖直速度，|vy|>25 丢弃）。2D 俯视画布：视野锥、金色虚线预瞄方向+预瞄点、绿=命中/红=打歪的子弹、命中点、目标、比例尺。信息行：共 N 颗/命中 x 颗/打歪 y 颗、打歪列表（第 n 颗 偏 x°）、预瞄方向（水平/俯仰/与命中点夹角）、目标是否正在下坠（-y m/s → 刚好接到这一枪）、子弹速度（平均/最快/最慢）。按钮：▶ 回看这一枪、⏱ 子弹时间（0.1× 慢放）、🧍 3D 视角（选中开火者→关面板→0.1×→回到开枪前 0.8s 播放，走主 3D 场景人物模型）；速度下拉新增 0.05× / 0.1×。
  - 画面细节统一优化：`ui.css` 追加滚动条、header 品牌渐变、按钮 transition/active、dialog 入场动画、#subject 毛玻璃、侧栏过渡等。
  - 验证（无头 Chromium）：下载面板 2 个预设目录 + 选文件夹保存成功、无 DSH-Go；开枪视野：12 颗短管猎枪 → 命中 8/打歪 4 并列出第 2/4/5/7 颗偏角；目标下坠 -6.7 m/s 提示；子弹速度 85 m/s；3D 视角按钮 → 面板关闭、speed 0.1、0.1× 选中、播放中、active=开火者；无报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.3-3d.apk`（SHA-256 `940cf57fecc9caf49aa02b82570d3864c0612175c3b16ee9eff4963ba30eb9ab`）
- v10.4：**弹窗修复 · 技能充能扇形冷却 · 持枪/切枪 · 竖屏排版 · 误判移除**（versionCode 76）
  - 弹窗：`dialog` 恢复 `overflow-y:auto`（长内容可滚动）；关闭按钮 form 改 sticky + z-index 30 并可点（设置页 ✕ 能关）；点遮罩关闭；`dialog()` 打开时 scrollTop=0。
  - 子弹时间：`#bulletTime` 顶部提示条（0.1× · 谁 · 武器 → 目标 · 命中 x/y）+ 退出按钮；3D 视角/子弹时间按钮统一走 `enterBulletTime()`（选中开火者→关面板→0.1×→回到开枪前 0.8s）。
  - 误判移除：`A.alerts` 过滤掉 `aim`（弹道偏离）与 `origin`（子弹起点/高度），只保留 射速/近战距离；tilt 限制 ±0.98rad（约 ±56°，与录像俯仰上限一致）；`tools/test_origin_detect.js` 改为断言这两类告警已停用。
  - 技能冷却：`#skillbar .sk .mask` 改 conic-gradient 顺时针扇形（`--cd` 角度）；右上角 `.sec` 剩余冷却秒、右下角 `.cnt` 剩余次数（2/1/0）；151 充能（ch/maxCh）+ recharging 半透明进度；`refund` 检测 150 突降（闪避成功 -50%）绿闪；技能 tooltip 含充能；名牌按 `available` 着色。
  - 第三人称持枪：`alignInBody` 枪械基准角 1.28→0.06（枪口朝前，不再竖朝天）；切枪：更多武器（10217/10248/10281/10269/10095/10215）走拔取动作（兜底 `Dagger_TakeOut_1`）。
  - 道具栏：`loadout.css .slot .key` 改半透明黑底白字贴格内（不再纯白底）。
  - 竖屏：`@media (orientation: portrait)` 顶栏换行/缩小、按钮字号、弹幕条位置等。
  - 音频：扫 1600+ 个 `s_*` 资源包无 AudioClip（游戏音频疑在 APK/wwise，不在 persistentDataPath）；`meta_assets_v2` 里能看到 `GunShot_10205` 等音频名。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.4-3d.apk`（SHA-256 `7a1b727ead083578137f47fca8b237d043c4a27d82af747f170ec896f22dd726`）
- v10.5：**游戏音效还原**（versionCode 77）
  - 事件→wem：wwiser 解析全部 bank → `tools/sound_map.json`（1541 事件→sourceID）；pck/DIDX 解析 → `tools/wem_media/s_<id>.wem`（3537 个）
  - `assets/3d/data/sounds.js`：11 类音效 base64 WAV（1.8MB）：shot_shotgun/shot_nagan/reload_*/step_run/step_walk/impact/spear/umbrella/pipa/whip
  - `assets/3d/audio.js`：CZR_AUDIO_TICK(s) 每帧触发（开枪/换弹/近战/脚步，音量与播放速率跟随播放速度）；index.html 引入、loadout.js refreshLoadout 调用
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.5-3d.apk`（SHA-256 `4a83bdd5bf76dfc261b6288079620553a3a308930d58b4ae3f8ed489b9f9c8a4`）
- v10.6：**播放速度面板美化**（versionCode 78）
  - `index.html`：`#speed` 下拉隐藏为数据源，新增 `#speedBtn` 胶囊按钮 + `#speedPop` 浮层（4 列速度格）
  - `player.js` 末尾：生成 `.spd-chip`（0.05×/0.1× 标蓝 slow），同步按钮文字与选中态；点外部/Esc 关闭；`window.syncSpeedUI` 供 `analysis.js setSpeedTo` 调用
  - `ui.css`：速度胶囊（金边玻璃）+ 浮层（毛玻璃，选中金色渐变/慢速蓝色渐变）
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.6-3d.apk`（SHA-256 `abeed86a010e23bd7810a9e1f0512f5467f0680196b4dace14c1233d8c037df0`）
- v10.7：**技能冷却插值 · 提示补冷却/持续时间 · 喷包双喷口火焰**（versionCode 79）
  - `skills.js`：新增 `cdAt(sk,t,st)`——150 只在事件时给值，中间按 181 冷却速率（100/150 → 1× / 1.5×）线性递减（到下一条 150 前钳住）；skillbar 与名牌共用（验证：逍遥 232600→233600→235600：29.9→28.4→25.4 秒）
  - skillToast 补充「冷却 30s · 充能 2 · 持续X秒」（持续时间从描述里正则取 `持续…秒`）
  - `character.js`：喷气背包火焰改左右两个喷口（x ±0.17），不再从中间喷
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.7-3d.apk`（SHA-256 `9fde7a7525170b49eac9052c6dee0303dc0f8bf8ba3848c2eabcc6fd589551da`）
- v10.8：**道具/武器第三人称动作提取脚本**（versionCode 80）
  - 新增 `tools/extract_item_anims.py`：复用 motion.py 采样 33 个第三人称武器片段（Whip 蓄力/回收/Return、Dagger AttackB/Return/PutAway、WoodSword ChargedAttack、Gun_Nagan Aim/Hammer/ReloadB-F/PutAway/FireNon、Bag_1、Can_DrinkShake、Jetpack 6 段）→ motions.js 85→118；avatar_pose.py 重生成 avatarPose.js（118，validTracks 通过）
  - `animation.js`：匕首攻击 `bag.seq % 2` 交替 Dagger_AttackA_1 / Dagger_AttackB_1
  - 详见 `tools/item_anim_plan.md`
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.8-3d.apk`（SHA-256 `3582ec3e53a6801b5f8439718ac2319909bbb85ccf6f606aa4435f29a826a0c3`）
- v10.9：**霰弹枪换弹三连段接入**（versionCode 81）
  - `animation.js` reload 分支：400005 → ShotGun_ReloadOpen_1(0-260ms) → ShotGun_Reloading_1(循环, 260-620ms) → ShotGun_ReloadClose_1(620ms+)，权重 1-smooth(620,860)
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v10.9-3d.apk`（SHA-256 `7048bfa65f380d7eac02bd29942d188cacd17b6e2f4530d160b7b91fe34f427b`）
- v11.0：**3D 开枪角度检查（枪口 ↔ 弹道）**（versionCode 82）
  - `character.js`：枪械每帧记录 `body.userData.gun = {pos, dir}`（武器世界位置 + 枪管轴向 −z 的世界方向）
  - `render.js` draw3D：最近 500ms 内当前玩家的一枪 → 计算 枪口朝向 与 弹道方向（z 取负映射）夹角，屏幕顶部显示「枪口 ↔ 弹道 X°」
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.0-3d.apk`（SHA-256 `1015c5140fe6513dbbb33c15471e6ab61145ab06a9a71713e4ea1b3d8990e6bc`）
- v11.1：**角度检查口径修正**（versionCode 83）
  - 子弹方向按「开枪瞬间的视角中心（准星）」判定：`render.js` 显示改为「弹道 ↔ 视角中心 X°」（bulletsInfo[0].dir vs shot.aimDir）
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.1-3d.apk`（SHA-256 `2eae7631515d68b82a8fecf65961fd15d58529076741e94cef7fd3ec2589aacf`）
- v11.2：**音效覆盖所有玩家**（versionCode 84）
  - `audio.js` CZR_AUDIO_TICK 遍历 game.players（每个玩家独立去重 key），其他角色开枪/换弹/近战也有声（音量 0.55~0.6）
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.2-3d.apk`（SHA-256 `ff15bb9e52ce7500a587e456f010b3bb44db43aec2dd86d2650be92e12c689fa`）
- v11.3：**动作补全 · 皮肤技能覆盖 · 静音联动 · 竖屏/横屏细化 · isSus 复核**（versionCode 85）
  - 皮肤技能动作：新增 5 段（`Lea_Suit14_Smelting_1c` / `Scott_Suit20_Skill_1` / `Scott_Suit21_Skill_1` / `Augur_Suit21_Attack_01` / `MiYa_Invincible_2`），motions.js 118→123，avatarPose.js 同步 123 组 5906 帧；`extract_skill_anims.py` 已加对应条目。
  - 皮肤覆盖：`skills.js` 新增 `SUIT_CAST_ANIM`（role:suit → 动作）+ `suitNo()`（从 WARDROBE.clothes type7 模型名 `_suit_(\d+)` 解析）：兰 14→Lea_Suit14，零 17/20/21→Scott_*，薇薇安 21→Augur_Suit21，逍遥 12→Xiaoyao_PerfectDodge；无匹配回退 `ROLE_CAST_ANIM`（新增 role 3 默认 Scott_Skill_1）。
  - 长鞭（10215）：`bagNow` 新增 `lastStrikeDt`/`prevStrikeDt`；首次或间隔 >1100ms 走蓄力序列 Charge→ChargeAttack→ChargeRecycle→ChargeRecycleIdle（窗口 2600ms），短间隔连段走 Attack1/2/3 + AttackReturn1/2/3（880ms 后收招）；切出动作改 `Whip_PutOut_1`。
  - 转轮手枪（10205）：开火 AimShot_1；`prevShotDt<450` 快速连射 `FireNon_1`；开火后 600~1400ms 播 `Hammer_1`；换弹按 `reloadLong`（7100ms）六段 A→F（867/1634/2567/4000/5200/7033 边界）。
  - 喷气背包（10188）：`bag.items` 含 10188 且空中/落地 → IdleToUp（launch<330ms）→ TakeOff（<1100ms）→ Down（vy<-1.5）/Backward（背向）/Forward；落地 LandToUp（767ms 淡出）。
  - 饮料（10095）：`uses` 状态 3 段 → `Can_DrinkShake_1`（1.833s 淡出）；10209 额外的背包 → Bag_1 Idle/Sprint/TakeOut。
  - `#sound` 静音联动：`audio.js` 增加 `CZR_AUDIO_SET_MUTED/CZR_AUDIO_MUTED`，默认静音跟随 `CZR_SOUND_ON`；`record.js` 点击 #sound 同时切换语音+游戏音效，title 改「语音与游戏音效开关」。
  - 竖屏：`aside` 改为覆盖式抽屉（宽 min(88vw,320px)），`player.js` 竖屏自动收起、横→竖旋转时收起；重排 `#view #subject`（bottom 136）、`#modes` 40、`#layer` 78、`#bulletTime/#guardToast` 84、`#skillbar` 78、`#inventory` 8、`#reset` 104、速度浮层 fixed 居中。
  - 横屏矮屏：补 `#bulletTime/#guardToast` 60、`#skillbar` 76、`#mapFilters` 92、速度浮层紧凑、`#speedPop` 4 列 48px。
  - isSus 口径复核：改为 `hit && !melee && aimAt != null && snap != null && attackDist>=6 && aimAt<=3 && snap>=15`；`aimAt` 由「首个命中点」改为「所有命中点中离准星最近的一个」（修复霰弹枪多弹丸/多段命中偏差）。
  - 测试：新增 `tools/test_anim_v113.js`（37 项断言：长鞭/转轮/喷气/饮料/Bag_1/真实样片/皮肤覆盖）全部通过；`test_skills.js` / `test_origin_detect.js` 仍通过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.3-3d.apk`（SHA-256 `4ad4feaae797eb6ebc7dab7b6302fa9bfbb6d90c0b123ae3f45a05c6da96e083`，versionCode 85）
- v11.4：**枪口方向修正 + 持枪状态复核**（versionCode 86）
  - 枪口方向根因：`character.js` 枪械俯仰 `gp = 0.06 + clamp(q.tilt*0.12, ±0.2)`，只跟 12% 俯仰 → 抬头 56° 时枪口偏离准星 45°。改为 `gp = q.tilt + 0.16*recoil - 0.45*dip`（枪口 = 准星俯仰，后坐微抬/换弹压枪保留）。
  - 复测（无头 + 真实样片）：12 发转轮手枪 **枪口↔视角 0~1°、枪口↔弹道 0~1.1°**（修复前 18~52°），移动持枪 gunOff 39°/29.7° → 0°。
  - 残留修复：`character.js` 武器模型缺失/未加载（`weapon.children.length==0`）提前 return 时清 `body.userData.gun = null`，避免切到长鞭/伞等非枪道具后残留上一把枪的枪口朝向。
  - 开枪方向数据复核：161 条非近战开火记录，弹道↔视角中心夹角 p50 0.35° / p90 3.36° / max 8.74°（137 条 ≤3°，全部 ≤10°），弹道与视角向量坐标系一致。
  - 移动持武器复核：转轮 10205 走/跑 = Gun_Nagan_WalkHold_1 / RunHold_1（静止 IdleHold_1）、长鞭 10215 = Whip_Walk_1 / Whip_Run_1、散弹枪 400005 = RunHold（切枪瞬间 TakeOut 正常）、饮料 10095 = Can_RunHold_1、音响 10164 = Female_Radio_Run_1、腰包 10208 = Bag_3_SprintIdle_1；武器挂右手骨 `b[19]`、visible=true、移动中手臂/腿骨骼在推进（150ms 四元数变化 0.21 / 0.15）。
  - 3D 模型：10 actor 全部真模型（20 骨骼，无 proxy/火柴人），255 网格，资源无 404，无 page error；`tracksVisible=10`、相机距 active 4.22m、位置映射 x/z 一致。
  - 无头 WebGL 说明：swiftshader 可建上下文并跑逻辑/数据，但页面截图与 canvas 导出拿不到三维帧（空白）；3D 视觉观感仍需真机确认。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.4-3d.apk`（SHA-256 `a8082342ff49140bde806cd616529f51469adf5559f696d572d0944ed0a4a728`，versionCode 86）
- v11.5：**观察模式标识 · 瞄准射线 · 技能冷却刷新 · 技能栏左上可拖动**（versionCode 87）
  - 观察模式（点击画面 `toggleImmersive`）：不再隐藏名字/血条，`render.js` 名牌绘制条件改为 `if (labels)`；新增 `#labelBtn`（观察模式右上角「标识：开/关」，与 footer `#names` 联动 `syncLabelBtn`），用户可自行开关。
  - 瞄准射线：`A.show.aimBeam` 默认开；`analysis.js draw3D` 在 active 眼位 `(x, y+1.62, z)` 沿视角中心（look 方向）画 90m 渐变光束（起点光点 `glowDot`）；设置面板新增「瞄准射线」开关（`CZR_STYLE.aimBeam`，`record.js` DEFAULTS/归一化/syncAnalysis/apply）。
  - 技能冷却刷新：有充能的技能在 `ready+recharging`（当前层冷却中）也显示读秒（`skills.js` secTxt 始终 1 位小数，如 28.4→25.4）；CSS `.sk.ready:not(.recharging) .sec {display:none}`；复核 DOM `--cd` 每帧变化（359.4→341.4→305.4deg）、名牌技能圆环 `CZR_SKILL_STATES(p,time)` 每帧重算。
  - 技能栏（#skillbar）：默认移到左上角（left 12 / top 12），支持拖动（pointer events + 限制在 #view 内，位置存 localStorage `czr_skillbar_pos`，resize 重新钳制）；删掉各 media 的 bottom 定位规则。
  - 验证（无头）：immersive 下 labels 保持 true、#labelBtn 显示「标识：开」并点击切换；aimBeam show/style=true、设置面板开关存在；技能读秒 28.4→25.4 实时变化；技能栏默认 (12,12)，模拟拖动到 (132,82) 并写入 localStorage；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.5-3d.apk`（SHA-256 `dd81da814b6d5fac36ced166f63f58e6195f4c9b3e2c9e5815a48f4a1311978a`，versionCode 87）
- v11.6：**人称分段切换 · 步进/循环/速度记忆 · 显示快捷面板 · 截图保存**（versionCode 88）
  - 人称切换：#modes 里改成「第三人称 / 第一人称」两个分段按钮（`[data-person]`），当前人称高亮；`setMode` 保存 `czr_person`，启动读取记住上次选择；V 键仍轮流切换。移除旧的单按钮 `#personBtn` toggle。
  - 逐帧步进：footer 加 ⏪ / ⏩（±100ms），键盘 `,` / `.` 同步 100ms。
  - 循环播放：footer「↻ 循环」按钮（L 键），到结尾 `loopOn` 时 `seek(0)` 继续；状态存 `czr_loop`。验证：关循环→结尾停（time=duration, playing=false）；开循环→time=0, playing=true。
  - 速度记忆：`#speed` change 存 `czr_speed`，加载时恢复并设 `speed`。
  - 显示快捷面板：footer「显示」按钮 → `#displayPop` 8 个开关（标识 / 技能栏 / 道具栏 / 瞄准射线 / 弹道 / 伤害飘字 / 名牌血条 / 距离），同步 CZR_STYLE + CZR_ANALYSIS.show + labels + `body.no-skillbar` / `no-inventory`（`czr_hud`）；点外面/Esc 关闭。
  - 截图保存：footer 📷（P 键）→ `captureShot()` 合成 scene+overlay 为 PNG → Java Bridge `saveImage(dataUrl, name)` 写 MediaStore 相册 `Pictures/浮光回放/浮光回放_yyyyMMdd_HHmmss.png` → `window.onShotSaved` toast；无桥时回退 `<a download>`。
  - `help()` 文档同步更新所有新功能/快捷键。
  - 验证（无头）：人称按钮切换 mode/active/`czr_person`；步进 1000→100100→100000；显示面板 8 行、labels/skillbar/aimBeam 开关联动；截图回调收到 62KB PNG；速度记忆 `2×`；循环逻辑正确；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.6-3d.apk`（SHA-256 `439807184b4f2275b452ddaa9cbddf6b4205ecd150412ef34ac50eb1800dbdb0`，versionCode 88）
- v11.7：**全代码性能优化 + 腰包 6 格展开层**（versionCode 89）
  - 性能优化（每帧热路径，行为不变，Node/无头回归通过）：
    - `animation.js`：`sampleClip` 同帧缓存（按 name/loop/ms，每帧首个调用时清空）；`bagNow(p)` 同帧缓存（`p._bag/_bagT`，每帧从 21 次降到 10 次调用）；`poseInfo(m, bag)` 同帧缓存（`m._pose/_poseBag`，active 每帧去重）。
    - `skills.js`：`cdAt` 线性倒扫改二分；`refreshSkills` 技能列表只随 `game.id/active.e` 重建（不再每帧 filter+sort）；`--cd` / `title` 变化才写 DOM；`castState` 的 inventory 检查改二分起点（不再从 0 扫到施放时刻）。
    - `loadout.js`：道具事件条（events）改 `currentPoint` 二分回溯最近 4 条（原为每帧 filter 全部 events）。
    - `player.js`：`makeEvents` 生成 `activeEvents`，`drawTimeline` 每帧不再遍历全部 events。
    - `render.js`：`draw3D` 的 1500+ 场景物体可见性/近邻判断改平方距离（去 `Math.hypot`，`t.id!==10170` 提到循环外）；`drawMap` 轨迹断线检测改平方距离；`isPossessing` 同帧缓存；玩家可见性判断改平方距离。
    - `character.js`：`anchor()` 同帧只 `updateWorldMatrix(true,true)` 一次（喷包+腰包共用）。
  - 腰包（10208）展开层：
    - `rcd.js`：解析实体 kind 152（容器内容 → 6 格 entity 时间序列 `bagEnts`），腰包内容实体补进 `used` 生成 equipment（物品 id/弹药/数量），返回 `game.bags`（对象：腰包实体 e → `[[t, e0..e5], …]`，已按时间排序；Worker 透传自动带上）。
    - `loadout.js`：`held.id === 10208` 且 `game.bags[held.e]` 有数据时，在道具栏上方渲染 `#bagwrap`（标签「腰包 · 6 格」+ `#bagslots` 6 个 `itemView` 格子）；content code 含包内 6 格（e/skin/uses/ammo）→ 包内物品变化实时重绘。
    - `loadout.css`：`#bagwrap/#baglabel/#bagslots` 样式（虚线分隔、6 格略小）。
    - 验证：样片 `game.bags` 10 个；104833 t=4730 选中腰包 → 展开「音响/长鞭/长枪/喷气背包/转轮手枪/空槽」；t=60932→61956→62840 选中腰包期间包内格子随录像实时变化；t=66326 持转轮手枪时不显示展开层；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.7-3d.apk`（SHA-256 `0613e166853644a7ee262276024e9985fee1aba42ed6c7df632e075f0455e133`，versionCode 89）
- v11.8：**左轮/单点子弹弹道修复（每一枪都画弹道）**（versionCode 90）
  - 根因：`bulletsAt` 过滤 `pts.length < 2`，而左轮（10205）部分开火只有 1 个轨迹采样点（例：t=113219、254058）→ 整颗被丢弃、不绘制。
  - 修复：`bulletsAt` 保留 1 点子弹；`bulletState` 支持单点（停在采样点、按 trailLife 淡出，返回 `single:true`）并把找段索引从线性 while 改为二分（300 点长弹不再每帧从头扫）；单点子弹不再触发 muzzleFlash（不是枪口位置）。
  - 每一枪弹道兜底：3D `draw3D` 与 `drawMap` 的子弹绘制后面新增 shot 循环 —— 对没有「≥2 点轨迹子弹」的非近战开火，用 `shotPos`（+1.55 眼高）→ 命中点 / 单点弹位置 / 瞄准方向 25m 画渐淡弹道线 + 末端光点（按 trailLife 淡出）。多弹丸/长轨迹的枪不受影响（已有轨迹，跳过）。
  - 顺带：`render.js` 玩家循环改 `for i`（去掉 `entries()` 迭代器）、`updateContact` 距离判断改平方。
  - 验证（无头）：10205 的 shot pts 分布 1/2/5/6/14/16/25——单点弹之前被丢弃；t=113219+40ms 开弹道绘制比关闭多 7 次 stroke；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然回放系统-v11.8-3d.apk`（SHA-256 `254233ba6a32fee8f823486e5dfa1439564fc028f7051831d9a3c561871f4d40`，versionCode 90）
- v11.9：**弹道跟模型 · 面板优化 · 改名「浮光超自然工具箱」· 工具箱首页 · 公告回归 · 新图标**（versionCode 91）
  - 弹道跟 3D 模型（完全还原）：`analysis.js` 新增 `actorGun(shooterE)` / `modelGunAtTime(t0)`（读 `actor.userData.gun` 的枪口世界坐标/枪管方向，转回游戏坐标）。多点子弹的完整轨迹起点接到模型枪口、枪口火光画在模型枪口；单点弹兜底线起点/方向优先用模型枪口与枪管方向（模型不可用才回退 shotPos+眼高 / aimDir）。3D 与战术地图两层都改。
  - 面板优化：`dialog()` 底部统一加「关闭」按钮（`.dlgfoot`）；设置面板底部「恢复默认 / 完成」并排（`.stfoot`）；显示快捷面板加「全开 / 全关」按钮（`.dsphead`）；分析面板标签栏改单行横向滚动 + 点击 scrollIntoView；帮助面板重写为 `<h4>` 分节（动作来源/快捷键/视角/显示/技能道具腰包/交手时间轴/三维说明/开发者）。
  - 改名：应用名 `浮光超自然工具箱`（strings.xml / `<title>` / splash / 3D 页 title / 设置底部署名 / 战报 foot 11.9 / 更新默认文件名）；主页 header 标题「超自然工具箱」。
  - 主页改版（list.html）：默认 `view="home"` 工具箱首页 —— 顶部常驻**公告卡片**（「公告 · 本应用由 抖音超自然浮光 加工制造 · 去抖音关注」，修复打开页面看不到公告；原每天首次弹窗保留）、「功能」区第 1 个 **🎬 回放复盘**（进入现有录像列表/3D 回放流程）+「更多功能 敬请期待」占位；进入回放复盘有 `.replay-head` 标题和 header「‹ 工具箱」返回按钮；`render()` 加 home 分支，scan finish/轮询/visibilitychange/刷新 加 `view==="replay"` guard；Shizuku 引导页也有回放复盘标题。
  - 应用图标（用用户提供图 1280×720 裁中心 640×640）：`assets/3d/img/app_logo.png` 512（splash 转圈中间 52px 圆图 + ring 旋转）；`res/mipmap-{mdpi..xxxhdpi}/ic_launcher.png` 48/72/96/144/192；adaptive icon `res/mipmap-anydpi-v26/ic_launcher.xml` + `res/drawable/ic_launcher_foreground.png`（432，288 圆 logo + 金环）+ `res/values/colors.xml`（#0a1424）；Manifest 加 android:icon / roundIcon。
  - 验证：无头 list.html：title=浮光超自然工具箱、h1=超自然工具箱、公告卡、回放复盘入口、更多功能、点击进列表（回放复盘标题 + 返回按钮）再返回首页、splash img 512 加载；aapt badging：application-label='浮光超自然工具箱'、icon 指向 mipmap-anydpi-v26；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v11.9.apk`（SHA-256 `6834f44f9310e2607ad494fd640be2d6cf753aef0c6b49eacf57b3aef2a7f989`，versionCode 91）
- v12.0：**分析面板 2.0（10 页 + 子分层面板）· 长枪/伞原版动作 · 喷包耐久条**（versionCode 92）
  - 分析面板 2.0（analysis.js）：
    - 新增 4 页：**总览**（5 个 KPI 卡 + 队伍汇总表 + 武器排行条 + 16 段对局节奏柱状图，4 个子面板）、**命中统计**（按玩家/按武器/瞄准角分布，3 个子面板）、**技能**（技能统计表 + 施放记录，2 个子面板）、**移动**（路程/速度表 + 进出遗迹，2 个子面板）；默认页改「总览」。
    - 「子分层面板」：`sheetsHTML/bindSheets` 统一组件（`.asub` 胶囊切换 + `.asheet` 卡片）；原有页也拆了：瞄准分析（可疑命中/全部命中/异常提醒）、伤害事件（伤害/回血）、局内记录（聊天/语音/事件）。
    - 面板底部新增「小面板」`#apagebar`（renderPageBar：总览/命中率/伤害/技能/可疑/移动 6 个指标小面板，点击切页）。
    - ui.css 追加 `.asub/.asheet/.kpi-row/.kpi/.barrows/.barrow/.rhythm/.apagebar` 等专业感样式。
  - 长枪 / 伞原版第三人称动作（游戏资源 s_01/s_2a/s_23/s_00/s_3b 的 `Ani_F_Item_Spear_*` / `Ani_F_Item_Umbrellaclose_*`，采样 21 段进 motions.js → 144 组，avatarPose 重新生成 144 组/7353 帧）：
    - 10217 长枪：`Item_Spear_Idle_1` 待机、8 向 `Item_Spear_Run_{FF,FR,RR,BR,BB,BL,LL,FL}_1`、`Item_Spear_Sprint_FF_1`、`Item_Spear_TakeOut_1`、攻击 `Attack_1a/2a` 交替（不再用 Dagger 占位，解决「枪头戳肚子」）。
    - 10248 伞：`Item_Umbrellaclose_1_Idle_1` + `Attack_1b/2b/3` 三段 + `Item_Umbrella_4_Idletoopen_1` 拔出。
    - 10281 琵琶 / 10269 应急针：游戏本机资源只有第一人称（FPP）片段、无第三人称，保留 Dagger 占位（已在回复说明）。
    - `animation.js`：holdClip 加 `SPEAR_RUN_DIR` 方向映射与 `m` 参数（sector/sprint）；drawing/strike 分支接入上述片段。
  - 喷包耐久条（rcd.js kind 107 `[已消耗, 满值=1800]` → `fuels` → equipment 第 6 项 → `getGear().fuel`）：`itemView` 进度条优先级＝子弹数(ammo) > 喷包剩余耐久(1-fuel[1]/fuel[2]) > uses；`.slot i` 改为半透明渐变（去掉纯白刺眼），贴格子底部。
  - 验证（无头）：分析 10 页全部渲染无错（ov 4 sheets/5 KPI、stat 3、skill 2、move 2、ana 3、dmg 2、rec 3）；子面板切换正常；底栏 6 小面板可切页；长枪 t=71415 TakeOut → 72253 Sprint → 72500 Idle；伞 Idletoopen → Umbrellaclose Idle；喷包 10188 t=331529 fuel[432/1800]→bar 76%、t=337000 fuel[400/1800]→bar 77.8%；无页面报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.0.apk`（SHA-256 `5ddf74620653f2ddc6515afd072fd1a10a67d27c2e54c70d740e1366c57a7a68`，versionCode 92）
- v12.1：**补齐所有道具第三人称原版动作（琵琶/应急针/伞全套）**（versionCode 93）
  - 之前「找不到」的原因：琵琶第三人称片段前缀是 `Ani_F_pipa_*`（无 Item_ 段）、应急针是 `Ani_Item_Needle_*`（无 F_ 前缀）、伞的完整套是 `Ani_Item_Umbrella_*` / `Ani_Item_Umbrellaclose_*`（在 s_36 / s_3d / f03604c3 等包里），按 `Ani_F_Item_` 前缀搜所以漏了。
  - 来源定位：读角色 AnimatorController（s_16/…_26）的 state 名 → 找到「弹琵琶 Use==172」用 `Ani_F_pipa_*`；grep 到 s_36 包；s_3d 包 → `Ani_Item_Needle_*`；s_01/s_2a 等 → `Ani_Item_Umbrella_*`。
  - 新采样 25 段（motions 144→169，avatarPose 169 组/8349 帧）：
    - 琵琶 10281：`pipa_ldleHold`、`pipa_RunHold`、`pipa_TakeOut`、`pipa_PutAway`、`pipa_Attack_1/2`、`pipa_Skill_1a/1b/1c`（待机/跑动/拔出/攻击 接上）。
    - 应急针 10269：`Ani_Item_Needle_Idle_1`、`Use_1`（待机接上）。
    - 伞 10248：`Ani_Item_Umbrellaclose_1_*`（Idle/Run/TakeOut/Attack 1a/2a/3）+ `Ani_Item_Umbrella_1_*`（Idle/Run/Float_Idle/TakeOut/Attack/开合）。
  - `animation.js`：holdClip 10248/10281/10269 → 原版 idle/run；drawing 10248 → Umbrellaclose TakeOut、10281 → pipa_TakeOut、10269 → Needle_Idle；strike 10248 → Umbrellaclose Attack 1a/2a/3、10281 → pipa_Attack_1/2。
  - 备注：用户说明金樽/玉佩/玩偶/龙珠等小物件叫「回收物」，暂不需要做。
  - 验证（无头）：琵琶 t=56000/62000/70000 → pipa_ldleHold；伞 t=56000 → Ani_Item_Umbrellaclose_1_Run_1；应急针 t=761500 → Ani_Item_Needle_Idle_1；长枪 → Item_Spear_Idle_1；无报错。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.1.apk`（SHA-256 `dcd419d095460a7159e2c8d3dde538d5a74264352d31b44b0a865d64b3607496`，versionCode 93）
- v12.2：**武器攻击连段补全**（versionCode 94）
  - 伞补采样 `Ani_Item_Umbrellaclose_1_Attack_1b/2b`（motions 171 组 / avatarPose 171 组 8420 帧）。
  - `animation.js` strike：长枪 4 段连招 1a→2a→3→4（3/4 用长 fadeEnd 2400）；伞 5 段连招 1a→1b→2a→2b→3（fadeEnd 1180）；琵琶 pipa_Attack_1/2、木剑、长鞭、匕首、枪械、猎枪原样。
  - 皮肤琵琶说明：皮肤模型 `g_item_pipa_2/3/4_low` 已在模型库，按 outfit 槽 100088 自动换模型；游戏无琵琶皮肤专属第三人称动画（只有第一人称 view 皮肤 Play_PiPa_WeaponView_Skin_*），动作共用默认 pipa 套。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.2.apk`（SHA-256 `ce3c83088cbb093f427eeb1276e35a108d62dba36362a92594a439c923d7d840`，versionCode 94）
- v12.3：**伞改为两段普攻 + 展开伞防御/浮空模式 + 长枪改两段普攻（按资料）**（versionCode 95）
  - 伞：取消 v12.2 错做的 5 段轮流；改为**两段**（seq%2）：一段 `Attack_1a→1b`、二段 `Attack_2a→2b`（按 atkMs 567/867ms 切 a→b 续段）；展开时用 `Ani_Item_Umbrella_1_Attack_*`，收起用 `Ani_Item_Umbrellaclose_1_Attack_*`。
  - 伞「防御模式」= 展开（游戏 Floating=284 通道，值 1）：rcd.js `EXTRA_KINDS` 加 284；bagNow 增加 `floating/floatAge`（extra[284] = [t, 1/0, …]）；poseInfo 对 10248：floating 时 `Ani_Item_Umbrella_1_Idle_1 / Run_1 / Float_Idle_1(空中)`，收拢时 `Ani_Item_Umbrellaclose_1_Idle_1 / Run_1`，状态切换 320ms 内播 `Idletoopen_1 / Idletoclose_1` 过渡。
  - 长枪（按搜索结果：普攻两段 + 突刺/冲刺 + 蓄力舞花枪）：普攻改**两段**（seq%2）：一段 `Item_Spear_Attack_1a→1b`、二段 `Item_Spear_Attack_2a→2b`；`Attack_3/4`（dash 突刺）暂未接状态（录像 extra[232] SpearDash 未解析）。
  - 采样补齐 `Ani_Item_Umbrella_1_Attack_1b/2b`（motions 173 组 / avatarPose 173 组 8491 帧）。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.3.apk`（SHA-256 `a5c3a81392b844b50b34cbd645ebba6c99f938c47e82eb1c72edc1933a5c110e`，versionCode 95）
- v12.4：**长枪冲刺突刺 + 琵琶蓄力状态接入**（versionCode 96）
  - rcd.js `EXTRA_KINDS` 加 232（SpearDash，0/1）与 382（PipaCharge，[当前,满值,…]）。
  - bagNow 增加 `spearDash/dashAge`（extra[232]=1 时读最近变化时间）、`pipaChargeOn/chargeAge`（extra[382] 当前<满值）。
  - poseInfo：长枪 `Ani_F_Item_Spear_Attack_3`（dashAge 驱动，fadeEnd 2333）；琵琶蓄力 `pipa_Skill_1a` → `pipa_Skill_1b` 循环（633ms 切换）。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.4.apk`（SHA-256 `a6ca038f7a55baabc046562e8079dd00cd53fc11c0333ae458e1908ec84dc1e2`，versionCode 96）
- v12.8：**伞展开/收拢模型网格切换**（versionCode 100）
  - 伞的模型文件同时含展开/收拢两套网格（游戏原名 `Mod_Item_Umbrella_1` 展开 / `Mod_Item_Umbrella_1_1` 收拢，皮肤 2/4/5/7 同理）。`animation.js` 新增 `UMBRELLA_PARTS`（按 `shapeParts` 的 part 索引给出各模型的 open/close/common 组）与 `applyUmbrellaMeshState(group, model, floating)`；`character.js` 的 `attachWeapon(group, held, floating)` 每次挂载/切换后按 `bag.floating`（extra[284]）切 part 的 `visible`，`moveBody` 与第一人称 `firstItem` 都传入 `bag.floating`。
  - 各模型分组：伞1 `open[1]/close[0]`；伞2 `open[2]/close[0]`（`_1_skill`、`_1_onground` 隐藏）；伞3 `open[0]/close[1]`；伞4 `open[0,7]/close[8]` + 伞柄 body/eyes/mouth 共显（onground 变体隐藏）；伞5 `open[4,7]/close[6,3]`（0/1/2/5 是 onground/展示台，隐藏）；伞7 `open[0,4,5,7,8]/close[1,3,6,9,10]`（2 是 onground）。
  - `tools/test_anim_v113.js` 新增 5 项断言（伞1 收起/展开 visible、伞5 收起/展开 visible、6 个模型分组 part 数与模型文件一致且不重叠越界）全过；`tools/gen_replay_data.js` 用的旧 `assets/rcd.js` 缺 232/284/382，`assets/3d/data/5524527323743.js` 已用 `assets/3d/rcd.js` 重生成（含 232=507 行/284=79 行/382=56 行）。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.8.apk`（SHA-256 `aebf55457a4909a9e04c9a1a9de2b55a8df20d5e0e8654512b5054aebadbcb71`，versionCode 100）
- v12.9：**长枪 Attack_4 / 蓄力舞花枪 5/6 系列**（versionCode 101）
  - 补采长枪 8 段：`Item_Spear_Attack_5a/5b/5c/5d`、`Item_Spear_Attack_6a/6b/6c/6d`（动画名 `Ani_F_Item_Spear_Attack_5*/6*`，来自 clips.json 里已登记的 01ffb14… / 2a96a58… bundle）；新增 `tools/extract_spear_charge_anims.py`；motions 173→**181** 组，avatarPose 重建 181 组 / 8796 帧。
  - all-extra 排查：录像里出现的 extra 只有 15 种（13,23,32,36,37,44,78,79,136,149,232,284,303,306,382），没有长枪蓄力专用通道 → 「蓄力」按攻击事件判定：`extra[38]` 攻击事件第 4 字段 `v1`（actions[i][3]）=2 即重击/蓄力释放（样片里 104844/104865/104924 各 1~4 次）。
  - `bagNow`：`lastStrike` 查找窗口 2600→5200ms（覆盖舞花枪全程，长鞭仍按 2600/1400 阈值不受影响）；新增 `strikeV`（当前攻击事件 v1）、`lastStrikeSeq`（最近攻击事件在 actions 的索引）、`lastStrikeV`、`dashSeq`（232 从 0→1 的段序号，真实样片 104844 在 t=91400/105300 为 3/4）。
  - `poseInfo`（长枪 10217 两处）：
    - 冲刺 `bag.spearDash`（extra[232]=1）：按 `dashSeq` 奇偶交替 `Item_Spear_Attack_3`（偶，突刺）/`Item_Spear_Attack_4`（奇，冲刺后撤），无 dashSeq 时退回 `seq` 奇偶；时间 2333ms 淡出。
    - 蓄力舞花枪 `lastStrikeV === 2 && lastStrikeDt < 5000`：`5/6` 按 `lastStrikeSeq` 奇偶交替，按时间推进 a→b→c→d（5 系列 833/1833/4133/4933ms；6 系列 833/1866/4166/4966ms），label「舞花枪」。
    - 普攻（v1=0）仍是 1a→1b / 2a→2b 两段。
  - `tools/test_anim_v113.js` 新增 24 项断言（8 段 MOTION 存在、dashSeq 奇偶 3/4、5/6 各段、普攻回归、样片 104844 t=91400/105300 dash、t=206100 重击→舞花枪）全过；test_skills/test_origin_detect 通过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.9.apk`（SHA-256 `b9f9e677fc1f664f0e342d3aeebf9790932032ea5dc460bf2d5c17d5d54a5162`，versionCode 101）
- v12.10：**琵琶 Skill_1c 释放 + pipa_Play_1**（versionCode 102）
  - `bagNow` 新增 `pipaReleaseAge`：extra[382] 当前行 off（cur>=max）且向前能找到 on（cur<max）时，记录第一行 off 的时间到当前的年龄；`pipaChargeOn` 的 `chargeAge` 改为向前找到整段 on 的起点（382 会周期性重发相同的 50/100 行，原先每行都重置 chargeAge）。
  - `poseInfo` 在蓄力分支前加：10281 且 `pipaReleaseAge < 400` → `pipa_Skill_1c`，label「释放」，`weight = 1 - smoothRange(ms,260,400)` 淡出。
  - 补采 `pipa_Play_1`（游戏名 `Ani_F_pipa_Play_1`，2.0s/61 帧；在 s_45 bundle `45f6142bbaf629a52aab2301e39204cb` 里，s_36 只有 1a/1b/1c，没有 `pipa_Skill_1`）→ motions 181→**182** 组，avatarPose 182 组 / 8857 帧。
  - 琵琶静止待机 `pipa_ldleHold` → `pipa_Play_1`（弹奏循环，方向/幅度介于握手待机与技能之间），跑动仍 `pipa_RunHold`。
  - `tools/test_anim_v113.js` 新增 14 项断言（382 重复 on 不重置 chargeAge、1a/1b、on→off releaseAge 200/350/500、1c 400ms 窗口、样片 104886 t=350763/351400、pipa_Play_1 存在与待机/跑动）全过。
  - 清理：磁盘满（100%）时删了 /tmp/dec（2.8G wvav 解码缓存）后构建成功。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.10.apk`（SHA-256 `0bda6747b7dca704b23a1521da5dcbea5a281b6adce8c542a464e4b9ea91c38f`，versionCode 102）
- v12.11：**桃木剑蓄力**（versionCode 103）
  - `poseInfo` 新增分支：10214 且 `lastStrikeV === 2`（重击/蓄力释放）且 `lastStrikeDt < 1600` → `WoodSword_ChargedAttack_1a`（0-300ms）→ `1b`（300-1033ms）→ `1c`（1033-1600ms），label「蓄力斩」，1600ms 淡出。
  - 普通攻击（v1=0）改成按 `seq` 奇偶交替：偶 → `WoodSword_Attack_1b`（500ms），奇 → `WoodSword_ChargedAttack_1a`（300ms）；`clipEnd` 按 500/300 分别核算。
  - 样片 5524527323743 无 10214 装备事件（0 条），只能合成验证；`tools/test_anim_v113.js` 新增 8 项断言（4 段 MOTION + 1a/1b/1c 时间点 + 超时回待机 + 普攻奇偶交替）全过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.11.apk`（SHA-256 `e3155e00af0c30383cd7b766d8352bc81e6877b5f99af5a04328faac65acac44`，versionCode 103）
- v12.12：**伞/武器皮肤动作按 skin 切换**（versionCode 104）
  - 新采样伞皮肤专属第三人称动作 **45 段**（`tools/extract_umbrella_skin_anims.py`，从 s_3b / s_2e / s_04 枚举 `Ani_Item_Umbrella_(2|4|5)_*` / `Ani_Item_Umbrellaclose_(2|4|5)_*`，跳过 `_Lerp` 与 `Cry_*`/`View_Change`）：伞2 21 段、伞4 3 段（`Umbrellaclose_4_Attack_1a/2a/3`，1a/2a 是 2.033s/2.067s 完整长动作）、伞5 21 段；motions 182→**227** 组，avatarPose 227 组 / 11126 帧。
  - `animation.js` 新增 `UMBRELLA_SKIN`（5406001→"2"、5406003→"4"、5406004→"5"）与 `umbrellaSkinName(held, name)`：把 `Ani_Item_Umbrella_1_*` / `Ani_Item_Umbrellaclose_1_*` 替换成对应皮肤的 `<n>` 名，MOTION 中没有的片段回退默认（伞3/伞7 无专属动作，沿用默认）。
  - `poseInfo`：base 前与 values 前各应用一次 `umbrellaSkinName`（覆盖待机/跑动/展开过渡/拔出/攻击全部 name）；伞4 收拢攻击走独立分支（`lastStrikeSeq` 奇偶选 `close_4_Attack_1a/2a`，按 `lastStrikeDt` 播满 2033/2067ms，不依赖 600ms strike 窗口）。
  - 长枪皮肤调查：s_01/s_2a/s_23/s_3d 里 `Ani_F_Item_Spear_*` 只有一套（Idle_1/Idle_2、TakeOut_1/2 等），无皮肤专属动作 → 通用。
  - `tools/test_anim_v113.js`：getGear stub 补上皮肤解析（skin/model）；新增 20 项断言（伞2 待机/展开/跑动/过渡/攻击 a→b/拔出、伞5、伞4 长动作 1780ms 保持 1a、伞3/7/无皮肤回退、样片 104936 t=56000 伞皮肤 5406004 替换生效）全过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.12.apk`（SHA-256 `4a766d1a5702259e1d880a11f14c6b9eaf8fb43476f5fa9a157c5d4806527fa7`，versionCode 104）
- v12.13：**格挡 / 音波专属音效**（versionCode 105）
  - sound_map 搜到专属事件并解码进 `assets/3d/data/sounds.js`（新增 4 键，1.88→3.4MB；`tools/add_defense_sounds.py`）：
    - `umbrella_defense` ← `Play_Umbrella_Defense`（wem 187369131 / 663626364，1.03/1.20s）
    - `spear_defense` ← `Play_Weapon_Spear_Defense`（956291488 / 278941406，0.62/0.70s）
    - `pipa_wave` ← `Play_Weapon_PiPa_Attack_Hit`（867038097 / 96942737，0.74/0.80s）
    - `pipa_charge` ← `Play_Weapon_PiPa_Attack_Charge`（66285857，1.56s）
  - 解码坑：`pyvgmstream.decode_to_wav_file` 默认 FLOAT 对 44100Hz 的 `s_*.wem` 报 `Error('unknown format: 3')`；改用 `DecodeConfig(sample_format=SampleFormat.PCM16)` 正常（probe 可读：Custom Vorbis / Audiokinetic Wwise RIFF）。
  - `audio.js`：格挡成功（hpLoss===0 且对方持伞/长枪）`play("umbrella_defense" / "spear_defense", 0.6)`（不再借 umbrella/spear 攻击声）；命中循环取 `sh.weaponId`，10281/10283 改播 `pipa_wave`（不再 impact）；玩家循环新增琵琶蓄力起手（`pipaChargeOn && chargeAge<180`）播 `pipa_charge` 0.55。
  - `tools/test_anim_v113.js` 新增 8 项断言（4 键存在 + 格挡伞/长枪 + 音波命中不用 impact + 真实样片 104886 t=350700 蓄力起手）全过；test_skills / test_origin_detect 通过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v12.13.apk`（SHA-256 `e22560d7994cf40a9064ceaf4ce60518e4b362af3777e4b38e15a32a566852c6`，versionCode 105）
- v1.00：**首次发布（版本号重定为 1.00 / versionCode 1）· GitHub 云更新 + 云公告 + 强/软更新**（versionCode 1）
  - 版本：`versionName "1.00｜抖音浮光制作"`、`versionCode 1`（12.14→1.00 重编号，以后 1.x 递增）；record.js / analysis.js 页脚同步。
  - GitHub：仓库 **`fgnb520/czr-toolbox`**（public）→ `update.json` / `notice.json` 在 main；Release **`v1.00`** 资产 `czr-toolbox-v1.00.apk`（166268238 B，SHA-256 `e2b1e92a2ae71721fd03c7874c06fff3b7ba432313b235d43daa4d7a65062b0b`）。（旧的 v12.14 Release 已删）
  - 云更新：`UPDATE_URLS` 多源顺序 `gh-proxy.com/https://raw.githubusercontent.com/.../update.json` → `fastly.jsdelivr.net/gh/...@main/update.json` → `gcore.jsdelivr.net/...`（cdn.jsdelivr.net 的 @main 缓存刷新慢，已弃用）；`fetchText` 失败自动换下一个。下载同样多源：`update.json.urls` 第一个失败自动 `onUpdateResult` 换下一个。
  - 强/软更新：`update.json` 新增 `force`（true=强制）与 `minVersionCode`（当前 versionCode 低于它=强制）；强制时标题带「（强制更新）」、隐藏「稍后」按钮、状态提示，并写 `localStorage.czr_force_update` —— 不更新直接杀进程下次启动仍弹（`applyForceUpdate`），装到新版后自动清除。软更新保持「稍后」可关。
  - 云公告 `notice.json`（同仓库，字段 `show/id/badge/title/text/link/linkText/popup/home`）：启动 1.6s 后 fetch（多源同 update），成功后缓存 `localStorage.czr_notice_cfg` 并立即刷新首页公告卡 + 弹窗（`applyNoticeToPopup`）；失败回退缓存→默认文案。首页公告卡 `homeNoticeHTML()`、弹窗 `#noticeWrap` 的 `#ntBadge/#ntTitle/#ntText/#ntFollow` 都改成动态渲染；「去抖音关注」链接改走 `noticeCfg().link`（默认 `https://v.douyin.com/gJhQjyCobws/`）。
  - 验证：`update.json` 经 gh-proxy raw 读到 versionCode 1 / 1.00 / sha 一致；`notice.json` 200；gh-proxy 下载 v1.00 APK 206（166268238 B）；`list.html` 的 script 语法校验通过。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.00.apk`（SHA-256 `e2b1e92a2ae71721fd03c7874c06fff3b7ba432313b235d43daa4d7a65062b0b`，versionCode 1）
- v1.01：**全面优化（对齐 dsh-go 更新流程）**（versionCode 2）
  - 检查时机：启动 3.2s + `visibilitychange`（回前台）自动检查；`czr_upd_ts` 时间戳 24 小时内不重复（同 dsh-go）；手动「更新」按钮随时可查。
  - 弹窗新增「跳过这个版本」`#updSkip`：写 `czr_skip_version=versionCode`，之后再遇该版本不提示（手动点会提示已跳过）；强制更新（force/minVersionCode）时隐藏「跳过」和「稍后」。
  - 断点续传：`MainActivity.downloadUpdate` 改为 `cacheDir/update_<sha 前12位>.part` + HTTP Range（206 续传 / 200 重下）；下完算 SHA-256 校验 → 复制到 MediaStore `下载/超自然回放/` → 拉起安装器；中途失败保留 .part，重试接着下（提示"下载中断，重试可续传"）；校验失败删 part。
  - 抖音：Java Bridge 新增 `hasDouyin()` / `openDouyin(url)`（优先 `setPackage(com.ss.android.ugc.aweme)` 拉起抖音 App，没装/失败退回系统打开）；`list.html openLink` 对 douyin 链接优先走 `Android.openDouyin`。
  - 公告 `.notice-line` 加 `white-space: pre-line`（notice.json 的 text 可带换行）。
  - 发布：Release **v1.01** 资产 `czr-toolbox-v1.01.apk`（166268238 B，SHA-256 `923d0f54fa14a81afb671e00c19a4d196e30626d5fe5ea317e41dad18b6bab0e`）；`update.json` → versionCode 2 / 1.01（v1.00 的机子能看到这次更新）。验证：gh-proxy raw 返回 2/1.01/sha 一致；gh-proxy 拉 v1.01 apk 206。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.01.apk`（SHA-256 `923d0f54fa14a81afb671e00c19a4d196e30626d5fe5ea317e41dad18b6bab0e`，versionCode 2）
- v1.02：**页面流程重排 + 工具箱首页 2.0 排版**（versionCode 3）
  - 流程：`view` 默认 `"init"`（**第 1 页：检查权限 / 初始化**）→ 三项就绪（存储权限 / Shizuku 服务 / Shizuku 授权）650ms 后自动 `setView("home")`，未就绪时每项一个按钮（`requestStorage` / `openShizuku` / `request`）+「先进入工具箱，稍后再授权 →」跳过；轮询 1.5s 刷新 init 状态，`visibilitychange` 回前台也刷新。
  - 工具箱（`renderHome` 2.0）：`home-hero` 横幅（标题 + 副标 + 版本/3D 回放/分析报告 tag）+ 公告卡 + `cat-grid` 2 列分类卡：**回放复盘（可用，点击 setView("replay")）** + 数据统计 / 小工具 / 敬请期待（未开放占位）；页脚署名。回放复盘才是原来那页（带「‹ 工具箱」返回）。
  - init 页隐藏 header 的「更新 / 横屏」按钮（`body[data-view="init"]`）；`setView` 回顶部。
  - 说明：旧版（≤ v12.x）点「更新」才会提示「还没有配置更新地址」；v1.01 起该提示已删，需手动装一次 v1.02（或 v1.01）后云更新才生效。
  - 发布：Release **v1.02** 资产 `czr-toolbox-v1.02.apk`（166272334 B，SHA-256 `e4bdc694d5f8a3f4cedc63685106974c254794553e02db81f64b9b8f80f7577c`）；`update.json` → versionCode 3 / 1.02（gh-proxy raw 已验到 3）。
  - 产物：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.02.apk`（SHA-256 `e4bdc694d5f8a3f4cedc63685106974c254794553e02db81f64b9b8f80f7577c`，versionCode 3）

## 四、已知问题 / 下一步建议
1. ~~子弹异常（从头顶/脚底/背后射出）检测~~ 已上线（v9.4，见第三节）；后续可用 `extra[149]` / 武器枪口位置进一步校准基线，减少不同角色/持枪姿势造成的 0.55m 阈值余量。
2. 角色模型：3 个超大套装（`g_character_wunv_suit_11`、`doll_suit_8/11`）偏大待确认；`20000235` 丹砂缺源。
3. 每 UID 头像：rcd 中只有角色，没有头像 id（f14/15 非 headpic 映射），暂用角色头像。
4. 游戏音效：未实现；GitHub 参考 `Virace/lol-audio-unpack`、`coconutbird/wemkit`（离线转 ogg/wav 再打包可行）。
5. 双人分屏对比未做；技能栏/名牌冷却/施放动作/特效已上线（v9.5–v9.6，见第三节）。莉莉/无心/月等没有专属技能动作片段，暂用 `Actor_Clone_end_1`/`Suit25_Scan_1` 近似；`160`（技能参数）语义待定。
6. 云更新（需 GitHub repo/token）。
7. `list.html` 里残留旧 `#toggles` CSS 无引用；设置页版本号与 Manifest 两处需同步。
8. 无头无法验证 WebGL，真机改 3D 渲染后需用户装包反馈。

## 五、本机技能（`~/.dsh/skills`）
- `yupi-skill`（程序员鱼皮蒸馏，来自 liyupi/yupi-skill）
- `dsh-code-review`、`dsh-refactor-safe`（来自 hackerFish/awesome-dsh-skills）
- 其余原有：dsh-go-*、unrestricted-exec 等。

## 六、常用调试命令
- 手机 Shizuku shell 拷贝 bundle：`sh /sdcard/Download/DSH-Go/czr-game/copy_chunk.sh <清单文件>`（源游戏 bundles/data → czr-game/persistentDataPath/bundles/data，60s 超时可能 exit137 但已拷文件保留）。
- 游戏数据路径：`/sdcard/Android/data/com.pi.czrxdfirst/files/Record/<uid>/*.rcd`（401 个）、bundles `.../files/bundles/data`。
- 示例录像：`/sdcard/Download/DSH-Go/Record-export/5524527323743.rcd`（42MB，模式 10006，地图 80006，时长 1074s）。
