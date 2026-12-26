# 浮光超自然工具箱 · 当前状态（2026-12-25 12:22）
- ⚠️ 规则（2026-12-25 用户）：**没让打包就先别打包**（不跑 build_apk.sh、不 version.py next/release、不做 hot zip）；只改代码/文档，等用户明确说「打包/上传」才做。
⚠️ 铁律（2026-12-25 用户再次强调）：**任何上传 GitHub 的动作（Release / asset / update.json / hot.json / notice.json / 文件推送）都必须等用户主动说「上传」才做，不许自行上传、不许超时重试上传**；不要 git commit。

- 项目 `/root/workspace/czr-replay`，包名 `com.czr.replay`，**当前 v1.1304（versionCode 11304）**，APK `/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.13.apk`（sha d42461d0…）
- ⚠️ 铁律：上传 Release / 改 update.json 前必须用户确认；不要 git commit；用户已批准 v1.13 发版但**上传卡住**（168MB asset 到 GitHub 反复 connection abort；release v1.13 id 496886379 已建但 asset 坏在 starter 状态 → 下次先删 assets 再重传；update.json 还没改）
- 版本：`python3 tools/version.py show|next|release|set`；构建 `./build_apk.sh`；测试 `node tools/test_skills.js && node tools/test_origin_detect.js && node tools/test_anim_v113.js && node tools/test_web.js`；`cd web && ./node_modules/.bin/tsc --noEmit`
- 最近完成（v1.1225–v1.13）：
  - AI 接口 window.CZR_AI（list/index/codex）+ 鉴挂 cheatReport + 设置→「AI 接口·科普」弹窗 + docs/AI接口.md
  - 鉴挂规则：bag_swap（腰包换装·绝对）、pitch_limit（视角解限，持续≥80° certain）、aim（静默自瞄：±50ms 窗口瞄准射线 vs 子弹射线，≥20°，甩枪豁免）、interval、melee_range；flags certain_cheat
  - 瞄准射线：全体玩家、屏幕方向无限长、颜色可调（设置→瞄准射线颜色）、看门狗等
  - 权限检查/启动 Shizuku 页：「⬇ 没有 Shizuku？点此直接下载」（GitHub API latest release → downloadUpdate）+ 仓库页备用链接
  - 游戏时钟：准备阶段停 08:00，开局后 1s=1 游戏分钟，24:00 封顶（gameStartOffset 按在跑人数≥60% 判定）
  - tools/game/：参考实现工具链（audit/build/motion/...）已适配（data→assets/3d/data symlink）
- 12-25 三路子代理审查后修的主要瑕疵：bag_swap 时序、flick 豁免条件、aimBeam 近端点、lookLE null、pitch 持续判定、goalStart 缩放、cheatReport 字段/certain、aim 去重、CZR_AI 健壮性、URL 双重解码、inventory key、pumpMeta 视图覆盖、筛选 chip active/全部角色、下载互斥、czrBack 弹层、stats 轮询/看门狗/加载态、copyText、hashchange/init、Shizuku 按钮 id；Java：REQUEST_INSTALL_PACKAGES + 未知来源检查、part tag/416、backBusy；codex：czrBack 弹窗、空模型保护、rAF 停、下载快照；record：aimBeamColor oninput、退出回放 replace。
- 未修/遗留（低）：list 滑杆逐帧落盘性能、Java MediaStore IS_PENDING、minSdk26 vs API29 限制、codex geoBank 内存、loadPick 中文 id（已放开 cache id）、analysis origin 明细显示。

## 2026-12-25 下午 · 资料库/世界观/酒馆联动（未打包、未上传）
- `assets/3d/data/czr_world.json` v4（约 450KB）：
  - 回收物 283（价格以游戏配置表为准，17 个按游戏校正；专属：梨园 31、博物馆 9、峨眉山 6、黄山 6、长白山 4；四队三珠 龙珠/随侯珠/百草珠 80000）；琵琶已移到「道具」
  - 回收物图标 203 张（`assets/3d/data/icons_items/`，BWiki 原图压 64px）；世界页回收物行显示图标
  - 怪物 81（含变种/梦境）；死因→怪物 50 条；地图 14 张（摸金/四队/梦境/爬山）；玩法 8；角色 19（人设+技能）；道具 14
  - 世界观：角色档案/故事/语录（零、阿念、逍遥、巫铃儿、莉莉、艾伦、兰、临云）+ 设定集 82 篇
  - 世界页分类：全部/角色/怪物/地图/回收物/道具/玩法·死亡文案/世界观；地图显示专属回收物
- 酒馆（tavern.js + 新增 tavern_lines.js）：
  - 快捷条：夸夸/摸头/抱抱/投喂/聊游戏/考考我（随机文案池，好感+币）
  - 考考我：资料库随机出题（回收物价 / 死因→怪物 / 专属地图），答对 +50 币 +2 好感
  - 约 16~20 秒空闲主动搭话（结合资料库）；聊天关键词联动怪物/回收物/地图
  - 修复 tavern.html 脚本路径 `js/tavern.js` → `tavern.js`（原来指向不存在文件）
- 热更 zip 需新增：`tavern_lines.js`、`data/icons_items`（交接指令 SOP 已补）

## 2026-12-25 傍晚 · 酒馆玩法深化 + 衣柜 + OC + 免费API预设（未打包、未上传）
- 玩法面板（商城弹窗里）：摸金撤离/四队对抗/无限梦境/爬山模拟器 四组，地图/难度/怪物/专属回收物全部读 czr_world.json；失败显示资料库真实死因（「被鬼新娘选中为幸运儿」等）；成功掉落进仓库
- 仓库：新按钮 + 弹窗；回收物图标/品质/回收价/数量；可卖/赠/全部出售（按游戏回收价）
- 商城道具加成：腰包 +1 战利品、音响 +5% 成功率、长柄伞 爬山+12%/摸金+4%、应急针 失败保命
- 衣柜：头套/头/衣服/背包/挂饰/手持（真实 wardrobe.js 数据，铲铲币购买/穿脱/恢复原皮）；3D 试穿 codex 新增 wear=/item= hash 参数
- OC 自创角色：角色选择加「✨ OC · 自创角色」；可填名字/素体/人设/打招呼/专属台词，12 条通用对话参考可一键填入；衣柜混搭（素体取 base 角色）；本地小脑聊天会用它的人设和台词
- 酒馆设置里加「免费 API 预设」6 个：智谱 GLM-4-Flash、硅基流动、Google Gemini、讯飞星火 Lite、OpenRouter :free、DeepSeek 官方（自动填 URL+模型 + 领 Key 链接）
- 赞赏榜（首页）：每日首次打开强制 3s 才能关；设置里「赞赏榜」入口；点「作者编辑名单」改名单（本地保存）+「复制发布 JSON」；cloud 读取 sponsors.json（czr-toolbox main，等用户上传）；默认 怨策 5.2r / 矜宋 1.52r
- 之前已做：世界资料库 v4（回收物 283/纯游戏价、图标 203、怪物 81、地图 14、世界观 8 角色+设定集 82）、酒馆快捷互动条/考考我/主动搭话

## 2026-12-25 16:06 · v1.1308 已打包（未上传）
- 版本 1.1308 / 11308；APK `/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.1308.apk`（sha256 `e379a3f74736b269c74eca6d632b4eeb666532176b6c67850d0d396c64ab2e2d`，size 169303144）
- 管理员工具：`/sdcard/Download/DSH-Go/浮光-赞赏榜兑换码修改器.html`（源码 `admin/浮光-赞赏榜兑换码修改器.html`）：改赞赏榜 + 兑换码 + 汇率，复制/下载 sponsors.json，或填 Token 直接上传 GitHub main sponsors.json
- 更新弹窗 3.0（dsh-go 风）：图标+版本+当前版本+分组要点（# 分组头 / - 要点 / ! 高亮），`updater.ts notesHTML`；更新说明草稿 `docs/更新说明-v1.1308.md`
- 兑换码/虚拟充值：赞赏榜弹窗里「💎 兑换码 / 虚拟充值」；1r = 10,000 铲铲币（coinPerYuan 可改）；codes 随 sponsors.json（type: coin/item/pack），localStorage 记录已用 `czr_sponsor_used`；兑换动画 #redeemFx
- 待上传：APK Release + update.json（notes 用 docs/更新说明-v1.1308.md）+ sponsors.json（czr-toolbox main）；等用户说上传

## 2026-12-25 16:13 · 管理员应用 Kotlin 原生 APK
- `admin-android/`：Kotlin 写的 Android 原生管理员应用（包名 com.czr.sponsoradmin，versionName 1.0，versionCode 1，minSdk 26 / target 35，仅 INTERNET 权限）
  - 赞赏榜名单编辑、兑换码编辑（coin/item/pack）、标题/说明/澄清/汇率、生成/复制/保存 sponsors.json、读取线上 sponsors.json、填 Token 上传 GitHub main
  - 构建：`admin-android/build_admin_apk.sh`（aapt2 + kotlinc 2.0.21 + d8 + apksigner，用同一个 czr.ks 签名）
  - Kotlin 工具链在 `/tmp/kotlin/`（kotlin-compiler.jar + stdlib + annotations 等，从 maven.aliyun 下载；丢了可从 `https://maven.aliyun.com/repository/public/org/jetbrains/kotlin/...` 重新下）
  - 产物：`/sdcard/Download/DSH-Go/浮光-赞赏榜管理-v1.0.apk`（sha256 7e021c7be378fdd918cf506589e7a947215b96edb5862ecfbb219c587ff281c6，782824B）
- 主应用 v1.1308 APK 已完成（见上）。

## 2026-12-25 16:20 · 管理员⇄主应用联动
- 管理员 APK 内置 GitHub Token（DEFAULT_TOKEN，打开即可直接上传，无需手填；勿外传 APK）；启动管理码 `czr520`（每次打开都要输，可在 MainActivity.kt 的 ADMIN_CODE 改）
- 主应用赞赏榜实时：fetchSponsor 带 `?_=时间戳` 破缓存；打开赞赏榜 / 切回前台（visibilitychange）自动重新拉 sponsors.json；管理员上传后重开赞赏榜即生效
- 主应用 v1.1308 APK 已重打：`/sdcard/Download/DSH-Go/浮光超自然工具箱-v1.1308.apk`（sha256 `e379a3f74736b269c74eca6d632b4eeb666532176b6c67850d0d396c64ab2e2d`）
- 管理员 APK：`/sdcard/Download/DSH-Go/浮光-赞赏榜管理-v1.0.apk`（sha256 `7e021c7be378fdd918cf506589e7a947215b96edb5862ecfbb219c587ff281c6`）
- 管理员应用不上传公开（仅本机）

## 2026-12-25 16:36 · 商城对标游戏 + 兑换码升级
- 酒馆「小商城」换成游戏 54 件道具（BWiki 道具分类：购买价/回收价/类型/说明；44 张图标 → data/icons_items/s*.png；分类 tabs：全部/探索/进攻/支援/其他）；卖=游戏回收价；czr_world.json v5 加 `shop`
- 兑换码新模型：`{code, amount?(元), item?, items?, type:"pack"?, coins?, label?}`；可同时给铲铲币+道具；type=pack 从 items 里选一样（可加 amount 送币）；主应用 list.ts redeemCode 已支持
- 默认汇率 coinPerYuan 改 1,000,000（主应用 SPONSOR_DEFAULT / admin 默认 / sponsors.json 模板 / 网页版 admin）
- 管理员 Kotlin APK 重写兑换码编辑：铲铲币(元)输入 + 「选择道具 ▾」多选弹窗(54 道具英文名→中文名) + 「自选礼包：开/关」按钮 + 文字备注；JSON 出 amount/item/items/type
- 主应用 v1.1308 APK 重打：sha256 `8c3883c7d2488109b379ee1522ce55634acf808bdf61a3986f55efcce497223a`（169512828B）；管理员 APK：sha256 `d76f5c49fbf320c55c504ff7b53b91d3e4348b83e2b9514cd015ea5da69832d0`（786920B）

## 2026-12-25 17:06 · 圣诞树抽奖 + 管理员同步
- 平安果抽奖（酒馆 🎄 按钮）：Canvas 2D 3D投影粒子圣诞树（N=720 螺旋粒子 + 彩球 + 星星+飘雪+底光，lighter 叠加，无 WebGL 依赖）、抽奖动画（名字滚动 + 树加速旋转 + 闪光 1.6s 后开奖）；概率 普通 白60/紫30/金9.5/红0.5，银 25/45/26/4，金 5/25/50/20；3 普通→银、3 银→金；平安果只从地图掉落（摸金成功 ~28%+难度加成，四队 +6%）；商城已过滤平安果；结果进仓库
- 管理员 APK：启动/回前台自动拉 GitHub sponsors.json（带 ?_=ts 破缓存，gh-proxy→raw→jsdelivr→gcore），顶部显示「已同步 HH:mm:ss」；正在编辑时不覆盖（dirty 标记）
- 主应用 APK 重打 sha `5899344105e8d7a0a0d1a93e3fe8522a46064928ef4eef7389fe9270a17bef44`（169521020B）；管理员 `841c1ce0af25e658ed08bf834e9c2754f62548ef29408a9f155e5eda266b77ff`（786920B）

## 2026-12-25 17:2x · 赞赏码 / 审核流程 / 酒馆 GitHub 化
- 赞赏码：原图裁剪出赞赏码 → 生成美化海报 assets/3d/img/sponsor_qr.png + data/sponsor_qr.js（base64）；客户端「💝 赞赏码 · 一键保存」（Android.saveImage → 相册）+「打开微信」
- 客户端不再能编辑名单：改成「📝 我要上榜」填 ID/金额 + 选付款截图 → Android.saveSponsorApply → Download/DSH-Go/赞赏申请/apply_*.json
- 管理员：① 待审核申请（读申请文件夹，显示截图+ID+金额，通过→加入名单+自动上传/拒绝→删），需所有文件访问权限；改名「浮光管理台」
- 酒馆：GitHub 风（顶栏 + 导航条 3D/衣柜/许愿/OC/商城/仓库/世界 + 角色栏 + 气泡 + 快捷条 + 输入栏）；3D 小人嵌入（codex.html#role&wear&embed=1）作为背景层 + 背景地图 surface.jpg；输入法弹出自动上移（visualViewport + adjustResize）；插件 API（设置里贴 JS，API.addButton/say/interact/storage/state）
- 去机制备注：气泡不再显示「好感 +N」「+50 铲铲币」；互动冷却（聊天 8s、夸夸/投喂 60s、摸头/抱抱 45s、聊游戏 45s、猜题 45s）
- 主应用 sha `3af358b7c53d249121c7ee892ae849f8dd3aabf6a6234abae38cd73a190ff9d4`；管理员 sha `64e494728164657cfacab9235c0e9ce93235b6c757e878d600cb7302b14947db`

## 2026-12-25 17:2x+ · 梦居小房间 + 骨骼待机
- codex embed 模式（酒馆背景层）：buildRoom() 用 three 基础几何搭「梦居」小房间（木地板/地毯/床/窗/台灯/书桌/盆栽/挂画/灯串/圆凳/暖光 PointLight）；floorY 取模型脚底自动对齐
- 骨骼灵动：加载 avatarPose.js 的 St_Idle_1 待机动画循环播放（applyClip）；embed 时镜头自动环绕（yaw += dt*0.12），手指拖动可旋转（全屏 3D 弹窗里可拖/缩放）
- 主应用 APK 重打 sha `f8af00266605e6cdf07ded8aa7af1577cb23c7197498283f5667e29dd391fe5c`（未上传）

## 2026-12-25 17:28 · TypeScript 化 + 注释/架构文档
- 酒馆迁移 TS：`web/src/tavern.ts`、`web/src/tavern-lines.ts`（@ts-nocheck 渐进补类型），build.mjs 新增 tavern / tavern-lines 目标 → 自动生成 assets/3d/tavern.js、tavern_lines.js（勿直改）
- 各核心源文件顶部加「模块地图/数据键/关键函数」注释：tavern.ts、list.ts、codex.ts、codex-data.ts、updater.ts、notice.ts、MainActivity.java、管理台 MainActivity.kt
- 新增 `docs/代码架构说明.md`（目录、构建、数据流、改东西去哪、代码规范）
- 主应用 sha f835d0ce… / 管理台 sha c5b6c9aa…（已重打，未上传）

## 2026-12-25 17:35 · 架构优化第一批（子代理并行）
- 酒馆文案池扩充：`web/src/tavern-lines.ts` 123→213 条（每池 10~12；无机制数字备注）
- `web/src/codex-data.ts` 补 JSDoc；新增 `tools/test_codex_data.js`（parseRoleHash / roleSkins 单测）
- 新增 `docs/持久化数据.md`（40 个 localStorage 键 + SharedPreferences + 文件缓存 + 健壮化建议）
- 3D 模型格式升级：新增 `web/src/model-format.ts`（模型 schema、20 根骨骼表 BONE_NAMES/IDS/REST/PARENT、vertexFloats、modelStats）；codex.ts 改为 import 这份骨骼定义（单一来源）
- 新增 `tools/models_tool.mjs`（scan/one）：扫描 665 个模型 → `assets/3d/data/models/manifest.json`（顶点/三角/kind/贴图统计）+ `assets/3d/data/skeleton.json`（20 骨骼层级）；全部 665 个校验通过（2,345,867 顶点 / 2,924,356 三角 / 239.9MB）
- 未打包 APK（等指令）；tsc/build/单测通过

## 2026-12-25 17:40 · 架构优化第二批（goal round 1）
- 新增 `web/src/storage.ts`：localStorage 安全封装（readStr/writeStr/readJSON(带校验)/readNum/addNum/removeKey/backupPrefix/restoreBackup）+ 键名常量 TV / APP
- `web/src/tavern.ts` 的 ls 封装改为走 storage.ts（import readStr/writeStr），esbuild 自动打包
- 新增 `tools/test_storage.js`（11 项断言全过：默认值/读写/JSON 校验/坏 JSON/addNum/备份恢复/存储异常不抛错）
- 验证：tsc、build、test_storage、酒馆冒烟测试全过；未打包未上传

## 2026-12-25 17:45 · 架构优化第二批（goal round 2）
- 酒馆设置新增「📤 导出备份 / 📥 恢复备份」（走 storage.ts backupPrefix("czr_") / restoreBackup），备份 JSON 放文本框 + 复制
- 冒烟验证：导出 58 字符备份 → 改金币为 0 → 恢复 → 金币回到 12345，无报错

## 2026-12-25 17:50 · 架构优化第二批（goal round 3）
- 新增 `tools/test_model_format.js`（骨骼表/父子合法/左右手索引/顶点布局/modelStats 共 10 项全过）；顺带修了 modelStats 静态模型顶点数用 8 的旧 bug（应为 5，改用 vertexFloats()）
- 新增 `tools/run_tests.sh` 一键自检：tsc + build + 7 个单测（skills/origin_detect/anim_v113/test_web/codex_data/storage/model_format）→ ✅ 全部通过

## 2026-12-25 18:00 · 资料库/回放优化（goal round 4 + 拆前备份）
- 拆前备份：`backup/2026-12-25-资料库回放-拆前备份/`（1.2MB：codex/record/rcd/audio/scene3d 源 + 页面 + 构建产物 + ui 样式，含 README 恢复方法）
- 新增 `docs/资料库与回放-架构与拆分.md`（分层、文件/产物对照表、原生化皮肤层、下一步拆分清单）
- 原生化皮肤层 `assets/3d/ui/native.css`（Material 3 风：毛玻璃 AppBar、胶囊按钮、卡片圆角、按下缩放、reduced-motion）已接入 codex.html 与 index.html
- 资料库/回放源码已全部在 web/src/*.ts（构建管线统一 esbuild）；本轮冒烟 codex.html 正常、无报错
- 自检 tools/run_tests.sh 全过

## 2026-12-25 18:10 · codex 模块拆分（goal round 5）
- 新 `web/src/codex-room.ts`：梦居 buildRoom(T, scene, floorY) 独立成模块（纯 three、无 DOM/全局），codex.ts 改为 import 调用
- codex.ts 行数 1189→1060 左右；构建 + tools/run_tests.sh 全过；codex 冒烟无报错

## 2026-12-25 18:20 · record 模块拆分（goal round 6）
- 新增 `web/src/record-voice.ts`：回放语音调度纯函数（sortedVoices 带缓存 / voicesInWindow 二分窗口 / prunePlayed）；record.ts 改为引用它
- 新增 `tools/test_record_voice.js`（8 项断言），已加入 tools/run_tests.sh
- tsc/build/run_tests 全过

## 2026-12-25 18:30 · tavern 模块拆分（goal round 7）
- 新增 `web/src/tavern-gacha.ts`：平安果概率纯逻辑（APPLE_RATES / QUALITY_NAMES / QUALITY_COLORS / rollQuality / rateSummary），tavern.ts 改为 import 它
- 新增 `tools/test_tavern_gacha.js`（17 项断言：概率合计 / 品质边界 / 分布粗检 / 文案），已加入 run_tests.sh
- tsc / build / run_tests 全过

## 2026-12-25 18:40 · tavern 商城/平安果拆分（goal round 8）
- 新增 `web/src/tavern-shop.ts`：`mapShop(world.shop)`（过滤平安果 + 字段映射 + 回收价兜底）、`mergeApples(3→1)`、`normalizeApples`
- tavern.ts 的 syncShop / getApples / mergeApple 改用该模块
- 新增 `tools/test_tavern_shop.js`（13 项断言，已加入 run_tests.sh）；冒烟 tv_v4 + tree_test2 全过无报错

- ⚠️ 修复：round 7/8 的 import 插入因字符串不匹配没生效（tavern.ts 里只写进注释），导致运行时 APPLE_RATES/mapShop/normalizeApples undefined —— 本轮补齐 3 条 import（gacha + shop），重建后冒烟 tv_v4 / tree_test2 / backup_test 均无报错（tree_test2 里的 WebGL 报错是无头环境没 GPU，正常）

## 2026-12-25 18:50 · tavern 互动冷却拆分（goal round 9）
- 新增 `web/src/tavern-cooldown.ts`：COOLDOWN_MS 表（chat 8s / game·quiz·act_pat·act_hug 45s / act_praise·act_feed 60s）+ cooldownFor / isReady / cooldownLeft
- tavern.ts canReward(key) 改用 cooldownFor(key) + isReady()，调用处去掉重复写死的毫秒数
- 新增 `tools/test_tavern_cooldown.js`（12 项断言，已入 run_tests.sh）；自检 + 酒馆冒烟通过

## 2026-12-25 19:00 · tavern 好感度拆分（goal round 10）
- 新增 `web/src/tavern-affinity.ts`：normAff / affLevel（Lv = floor(sqrt(a/10))+1）/ affToNext / affInfo
- tavern.ts 的 affLv 改为 import affLevel（公式单一来源）
- 新增 `tools/test_tavern_affinity.js`（11 项断言，已入 run_tests.sh）；自检 + 酒馆冒烟全过

## 2026-12-25 19:10 · tavern 衣柜试穿拆分（goal round 11）
- 新增 `web/src/tavern-dress.ts`：buildDressUrl（codex.html#role&wear&item[&embed=1] URL 组装）、collectWearIds（原皮三件→s7→h3→h4→b5→p12 合并去重）
- tavern.ts 的 wearIds / codexWearUrl / codexEmbedUrl 改用该模块
- 新增 `tools/test_tavern_dress.js`（8 项断言，已入 run_tests.sh）；自检 + 酒馆冒烟全过

## 2026-12-25 19:20 · 复用共享 util（goal round 12）
- tavern.ts 删除自带的 HTML 转义实现，改为 `import { escHtml } from "./util"`（全项目统一一份 esc）
- tsc/build/run_tests 全过；酒馆冒烟 tv_v4 / tree_test2 无报错

## 2026-12-25 19:30 · list.ts 共享 escHtml（goal round 13）
- list.ts 删除自带 esc 实现，改用 window.CZR_UTIL.escHtml（util.js 在 list.html 先加载；不能用 import 因为文件内已有同名局部 const）
- tsc/build/run_tests 全过；list.html 冒烟 h1 正常、无报错

## 2026-12-25 19:40 · tavern 聊天记录拆分（goal round 14）
- 新增 `web/src/tavern-chat.ts`：CHAT_KEEP=60 / trimChat / parseChat（容错：坏 JSON、非数组、脏元素过滤）/ serializeChat（自动裁剪）
- tavern.ts 的 loadChat 与 6 处 `msgs.slice(-60)` 写入改用该模块（统一裁剪/容错）
- 新增 `tools/test_tavern_chat.js`（10 项断言，已入 run_tests.sh）；自检 + 冒烟全过

## 2026-12-25 19:50 · tavern 摸金掉落拆分（goal round 15）
- 新增 `web/src/tavern-loot.ts`：lootPool（按地图筛 + 价格升序）/ pickLoot（幂次 2.4 加权、rng 可注入）
- tavern.ts 的 pickLoot 改为调用纯函数
- 新增 `tools/test_tavern_loot.js`（10 项断言，已入 run_tests.sh）；自检 + 冒烟全过
- 另：评估过 tavrern.ts 去 @ts-nocheck 会有 488 个隐式 any 错误 → 暂缓，继续按纯函数拆分

## 2026-12-25 20:00 · tavern 选怪拆分（goal round 16）
- 新增 `web/src/tavern-monster.ts`：pickMonsterFor(mapName, world, rng)（优先 mapsDetail.monsters → 回退 monstersDetail 忽略 "(多队)" → null）
- tavern.ts 的 pickMonsterFor 改为调用纯函数
- 新增 `tools/test_tavern_monster.js`（7 项断言，已入 run_tests.sh）；自检 + 冒烟全过

## 2026-12-25 20:10 · codex 动画择片拆分（goal round 17）
- 新增 `web/src/codex-anim.ts`：ROLE_CAST_ANIM / SUIT_CAST_ANIM / FALLBACK_CAST_ANIM、suitNoFromModels（套号解析）、pickCastClipName、pickCastClip
- codex.ts 删除内联同名表与函数，改为 import；renderDetail 里内联择片逻辑改用 pickCastClipName
- 新增 `tools/test_codex_anim.js`（9 项断言，已入 run_tests.sh）；自检 + codex 冒烟全过

## 2026-12-25 20:20 · codex 蒙皮权重修正拆分（goal round 18）
- 新增 `web/src/model-weights.ts`：fixWristAccessoryWeights（手腕饰品错绑躯干骨 3 → 改绑左手 12 / 右手 19）+ ARM_BONES
- codex.ts 删除内联实现，改为 import
- 新增 `tools/test_model_weights.js`（5 项断言；Float32 精度断言用容差），已入 run_tests.sh；自检 + codex 冒烟全过

## 2026-12-25 20:40 · 酒馆 → 微信风外壳（用户新需求）
- 页面：聊天列表 / 聊天页 / 朋友圈 / 我（底部 tabbar 微信·朋友圈·我）；聊天 header = ‹ + 角色头像(data/icons.js) + 角色名 + ⚙
- 功能按钮收进输入栏右侧「＋」面板（3D/衣柜/许愿/OC/商城/仓库/世界/设置，原 id 保留）
- 聊天列表：角色 + OC 共 23 个会话行（头像/名字/最后一条消息/未读点），点开切换角色进入聊天
- 朋友圈：角色动态（TV_LINES.topic 自动生成）+ 自己发动态（czr_tv_moments ≤30）
- 我：改头像（8 emoji / 图片裁 128px）、改名字、改我的人设（czr_tv_me；人设同步 czr_tv_persona_me）
- storage.ts TV 常量与 docs/持久化数据.md 已登记 3 个新键；tsc/build/run_tests 全过

## 2026-12-25 20:50 · 微信外壳纯函数拆分（goal round 20）
- 新增 `web/src/tavern-wx.ts`：mergeMeCfg / wxAgo / chatPreview / wxMomentFeed / addMoment
- tavern.ts 的 wxMeCfg / wxAgo / 聊天列表预览 / wxMomentFeed / wxPostMoment 改用该模块
- 新增 `tools/test_tavern_wx.js`（15 项断言，已入 run_tests.sh）；自检 + 微信外壳冒烟全过

## 2026-12-25 21:00 · tavern API 预设拆分（goal round 21）
- 新增 `web/src/tavern-api.ts`：API_PRESETS（6 家免费 OpenAI 兼容接口）/ normApiCfg / apiReady / applyPresetCfg
- tavern.ts 的 apiCfg 与预设表改为 import 该模块
- 新增 `tools/test_tavern_api.js`（7 项断言，已入 run_tests.sh）；自检 + 微信外壳冒烟全过

## 2026-12-25 21:10 · 文档同步守卫（goal round 22）
- docs/代码架构说明.md 补全 13 个模块条目（audio/notice/rcd/rcd_worker/record/theme/updater/util/tavern-wx/tavern-api/tavern-lines/scene3d/storage）
- 新增 `tools/test_docs_modules.js`：web/src/*.ts 每个源文件必须已登记在架构文档，已入 run_tests.sh（防文档过期）
- run_tests 全过

## 2026-12-25 21:20 · 页面冒烟脚本（goal round 23）
- 新增 `tools/smoke_pages.js`：内置静态服务器 + playwright 无头，检查 list / codex / tavern（微信外壳：列表 23 行 → 进聊天 → ＋ 面板）标题与 pageerror
- 运行结果：9 项全 PASS；未安装 playwright 时自动 SKIP
- 已记入 docs/代码架构说明.md 第 9 节

## 2026-12-25 21:30 · 架构优化阶段总结（goal round 24）
- TS 源文件 29 个（全部在构建管线内），单测脚本 22 个 + 一键自检 tools/run_tests.sh + 页面冒烟 tools/smoke_pages.js
- 纯逻辑模块：storage / model-format / model-weights / codex-anim / codex-room / codex-data / record-voice / tavern-{gacha,shop,cooldown,affinity,dress,chat,loot,monster,wx,api}
- 文档：代码架构说明.md（含 9 节 + 模块表）、持久化数据.md（40+ 键）、资料库与回放-架构与拆分.md、拆前备份 backup/2026-12-25-资料库回放-拆前备份
- 全量验证：run_tests.sh ✅ 全部自检通过；smoke_pages.js ✅ 9 项 PASS；未打包、未上传、未 git commit

## 2026-12-25 18:05 · 强化 + 打包（用户指令）
- docs/更新说明-v1.1308.md 补「2026-12-25 追加更新」全部要点（商城/兑换码/平安果圣诞树/赞赏码审核/微信外壳/梦居/冷却/插件）
- 自检：run_tests.sh ✅ + smoke_pages.js ✅
- 打包（仍 v1.1308 / 11308，未升版本）：主应用 build/app.apk 170271080B sha c3dd2c4e…；管理员 APK 已同步重打
- 已复制到 /sdcard/Download/DSH-Go/；未上传 GitHub、未 git commit

## 2026-12-25 18:40 · 酒馆问题修复（用户反馈，未打包）
- 切角色/点进聊天不再自动发新消息（去掉 addAff+sayLine）；无历史时只显示内存欢迎语不入存档
- 聊天背景：默认液态玻璃渐变；🖼 面板可切换预设 / 上传图片，「仅当前聊天」或「设为默认」（czr_tv_chatbg / czr_tv_chatbg_<role>）
- 3D 小人改独立开关（＋ 面板「🧍3D小人」，默认关，czr_tv_3d）：开启后右下角小窗 + 头顶气泡（figureSay）；不再做聊天背景
- 朋友圈：最多 8 条；新增点赞/评论（czr_tv_moment_meta，key 角色=id、我=me:时间戳）
- 排版：tv-bar/tv-quick 移到聊天框下方（chat→bar→quick→input）；顶部加安全区留白 max(env(safe-area-inset-top),22px) + viewport-fit=cover（防挖孔挡字）
- 键盘：vvFix 改用 min(window.innerHeight, vv.height)，聚焦时延时再算 + scrollIntoView；kb 状态隐藏 bar/quick 腾空间
- 3D 场景懒加载（只在开启 3D 小人时加载）

## 2026-12-25 18:55 · 用户定调：全部走原生
- 规则：面板壳整体替换为原生（Kotlin）；新功能一律原生；老功能先解析再逐步替换（写进 docs/原生迁移计划.md）
- 游戏查人接口调研结论：无公开「按工号查他人」HTTP 接口；官方仅本人资料（sphinx.preternatural.cn，短信登录）；机器人字段来自游戏私有 cmdmsg 协议（ReqGetUserPage / RetGetIpLocation / RetWeekStatistics / MsgCZRTotalGameDetail 等，需登录+AceSDK，无开源实现）
- 酒馆液态玻璃已精修（噪点/高光边/毛玻璃）；上一轮红包/头像/时间等新需求记入原生迁移待办（后续按原生做）

## 2026-12-25 19:15 · 确定酒馆全部原生化（对标微信/抖音）
- 用户定调：酒馆整体 Kotlin 原生重写；设计稿见 docs/原生酒馆-对标微信抖音-设计稿.md（页面结构/数据模型/模块划分/AI 接口/实施顺序）
- 已完成的 web 端聊天头像+名字+时间/红包/换头像/API v2 作为参考实现保留（不再新增 web 功能）
- 下一步：建 TavernStore + TavernActivity 原生骨架

## 2026-12-25 19:20 · 气泡液态玻璃+颜色可调 + 原生起步
- 气泡液态玻璃：CSS 变量 --bub-me-bg / --bub-her-bg（blur+saturate+高光+双层投影）
- 颜色可调：背景面板加「我的气泡 / 对方气泡」各 5 色（存 czr_tv_bubble {me,her}），API setBubbleColors(me,her)
- 原生第一步：新建 android-native/tavern/TavernStore.kt（聊天/我的资料/头像/背景/气泡配置/3D开关 数据层，沿用 czr_tv_* 键）+ android-native/README.md（接入 build_apk.sh 的 kotlinc 步骤下一步做）
- 自检 run_tests 全过

## 2026-12-25 19:35 · AI 操控 + 插件化页面骨架
- 新增 android-native/core：CzrPage（页面接口 uiTree/click/setText）、PageRegistry（可切 native/webview/plugin、可开关/替换）、AiController（pages/uiTree/click/open/setImpl）、PluginHost（类型 webpage/native/css/js/theme，可开关）
- 文档 docs/AI操控与插件接口.md：原生化页面切换（容器+动画、不 reload WebView）、原有页面当插件、AI 语义一致
- 三个子代理（build-integration / tavern-ui / codex）并行中

- 用户澄清：不是把 WebView 页当插件长期保留；而是「先把页面原生化 → 原生化的页面再做成可插拔的原生页面插件（可开关/替换）」。已更新 docs/AI操控与插件接口.md 与 CzrPage/PluginHost 注释（PluginRec.type 主推 page/theme，css/js/webpage 仅过渡兜底）

## 2026-12-25 19:50 · 原生骨架与交互规范
- 新增 android-native/core：ProfileStore（游戏ID+工号 必填门禁）、BackNav（返回键 + 左边缘右滑 + 2 秒双击退出）、GlassUi（玻璃按钮/卡片/文字 设计令牌）
- 新增 docs/原生框架-骨架与交互规范.md：骨架图/启动动画/页面切换/按钮玻璃规范/首次使用教程/我的页
- 待办：OnboardingActivity、MainActivity 页面壳改造、SplashView 动画实现

## 2026-12-25 19:55 · 原生化第一批完成（3 子代理）+ 总编译通过
- 构建：build_apk.sh 已接 kotlinc（android-native/**/*.kt → build/classes，d8 带 kotlin-stdlib）；Manifest 已注册 4 个原生 Activity
- 原生酒馆：tavern/TavernActivity.kt（聊天/朋友圈/我 底部 tab）+ ChatActivity.kt（头像/名字/时间气泡、红包、换头像、清空、czr_tv_read_<role>）
- 原生资料库：tools/export_native_data.mjs → assets/3d/data/native/roles.json(405KB)+skills.json(443KB)；codex/CodexData.kt、CodexActivity、CodexDetailActivity、CodexModelView（GLES20：13/5 float 顶点、贴图、法线光照、自动旋转+拖动、St_Idle_1 20 骨蒙皮 shader）
- 原生核心：CzrPage/PageRegistry/AiController/PluginHost/ProfileStore/BackNav/GlassUi
- 修复：PageRegistry PageMeta.factory val→var（编译错误）
- ./build_apk.sh exit 0，APK 171,692,597 B（未拷 Download / 未上传）

## 2026-12-25 20:00 · 原生大框架（首页 + 我的，模块可拆卸）
- 新增 core/ModuleRegistry.kt：功能=模块（id/title/subtitle/icon/order/enabled/openIntent），可 setEnabled/replace/remove（存 czr_modules）
- 新增 home/HomeActivity.kt：单 Activity 双页（首页 / 我的），View 交换 + 160ms 动画；首页=玻璃卡片模块列表（资料库→CodexActivity、酒馆→TavernActivity）；我的=账号（游戏ID+工号必填）/设置/关于
- 返回：我的→回首页；首页→连续两次返回信号退出（BackNav + 原生 Toast「再滑一次退出应用」）；左边缘右滑=返回
- Manifest 注册 .home.HomeActivity；build_apk.sh exit 0（171,696,693 B，未拷 Download/未上传）
- 尚未把启动入口从 WebView MainActivity 切到 HomeActivity（等用户确认再切，避免丢现有功能）

## 2026-12-25 20:10 · 启动入口切到原生 HomeActivity
- AndroidManifest：LAUNCHER/MAIN 从 MainActivity 移到 .home.HomeActivity（MainActivity 改为 exported=false 旧版 WebView 入口）
- 首页新增模块「▣ 工具箱 · 旧版」（反射启动 MainActivity）
- 我的页：清缓存走 AppInfo.clearCache（真实清 cacheDir 并提示 KB）、关于显示 AppInfo.version（PackageManager）
- 新增 core/AppInfo.kt（version / clearCache / openUrl）
- 修：MainActivity 残留 LAUNCHER intent-filter 导致的重复入口
- build_apk exit 0（171,696,693 B sha 019068f4…），已拷 /sdcard/Download/DSH-Go/浮光超自然工具箱-v1.1308.apk

## 2026-12-25 20:20 · 全面模块化方案 + 回放拆分启动
- 新增 docs/全面模块化与回放优化.md（L1 外壳 / L2 页面 / L3 模块 / L4 能力 四层可拆约定 + 回放 5 步拆分计划 + GameData 中间格式）
- 子代理 replay-modularize：拆 rcd.ts 纯函数 → web/src/rcd-util.ts + tools/test_rcd_util.js（进行中）

## 2026-12-25 20:35 · 回放模块化 第1-3步完成
- 1) rcd-util.ts（27 断言） 2) record-state.ts（34 断言） 3) audio-util.ts（11 个纯函数、21 断言）
- run_tests.sh 全过；docs 模块表已登记；未打包未上传

## 2026-12-25 20:50 · 第一/第三人称 + 准心自命中修复 + 资源审计
- camera-fpv：render.ts 越肩相机(2.6/1.55/右肩0.35)；第一人称用头骨 index4 + 呼吸；F 键/按钮 #camToggle 切换 0.25s 过渡；CZR_CAMERA / CZR_ANIM API；character.ts 第一人称视图门控
- 修 bug：aimGuide 目标筛选排除自己/同e/own/同队/附身者 → 第三人称准心不再勾自己、不弹自己装备栏
- assets-audit：tools/audit_assets.mjs + native/skin_assets.json + docs/资源清单-皮肤与音效.md（皮肤107 模型缺0 音效缺0 动作227 clip）

## 2026-12-25 23:45 · 用户确认方向：A+D 先行 → B → C → E；路线图定稿
- docs/路线图-2026-12-25.md：A 原生统一内核(A1-A5) / D 工程化(D1-D4) / B 渲染保真(B1-B4) / C AI+插件(C1-C3) / E 外部数据(E1-E3)，每项带 DoD
- 下一步行动：A1（HomeActivity 接 PageRegistry，两页成插件）+ D1（tools/ci.sh 一键 CI）

## 2026-12-25 23:50 · A1 / D1 / D2 完成
- A1：HomeActivity 改 PageRegistry 驱动（home/me 成 CzrPage 插件：home/HomePage.kt、MePage.kt）；AiController.navigate 接壳；build_apk exit 0（171,704,993 B）
- D1：tools/ci.sh（tsc→build→run_tests→smoke→kotlinc 编译 android-native，--smoke / --apk 可选）→ 全绿
- D2：storage.ts schema v2（SCHEMA_VERSION=2 / migrateValue 幂等迁移 / schemaInfo）+ tools/test_storage_v2.js 35 断言
- 修 bug：tavern.ts WX_ME_KEY TDZ（pushBubble→wxMeCfg 在初始化期访问后置 const）→ 提前声明，smoke 恢复通过

## 2026-12-26 00:05 · 低成本高价值一批（原生体验闭环）
- CrashLog.kt（未捕获异常写 files/crash.log，我的页可查看/清空）
- OnboardingView.kt：首次使用必须填 游戏ID+工号 才能进首页（ProfileStore 门禁）
- HomeActivity：启动动画（标题淡入+0.92→1 缩放 420ms + 停留 260ms 淡出）
- MePage：功能模块开关（ModuleRegistry.allRaw + setEnabled）、插件开关（PluginHost.list/setEnabled）、崩溃日志查看/清空
- ModuleRegistry.allRaw 新增；build_apk exit 0（171,709,089 B）

## 2026-12-26 00:20 · A3 数据桥 + A4 插件生效
- CzrData.kt（files/czr_data.json 键值仓库：get/set/all/importJson）+ Java 桥 dataGet/dataSet/dataAll/dataImport
- build_apk.sh 编译顺序改为 kotlinc 先 → javac（javac cp 加 build/classes，Java 可引用 Kotlin 类）
- PluginHost.apply：page 插件反射实例化 CzrPage 替换路由；theme 插件改 GlassUi.PRIMARY（新 ThemeTokens.kt）
- 新增 plugin/DemoPage.kt + ensureDemo（演示 page/theme 插件，我的页可开关，切换即 apply）
- build_apk exit 0（171,713,185 B）

## 2026-12-26 00:30 · 底层框架强化第 1 批（体验优先）
- 新增 core/CzrApp.kt(Application, Manifest .core.CzrApp)、Tasks.kt、Perf.kt、PageStack.kt、Ui.kt
- 文档 docs/底层框架强化.md（层次图 + 已完成 + 体验优先清单）
- 4 个新原生页（公告/权限/更新/录像列表）已挂首页模块；build_apk exit 0（171,741,857 B）
- 待办：CzrActivity 基类、HomeActivity 接 PageStack、全页面 insets、ChatActivity IME

## 2026-12-26 00:45 · 用户定调：全原生 + 旧版冻结进插件库 + 一次性完整方案
- docs/最终架构方案-全原生.md：工程结构/建模(二进制包+SkinnedRenderer)/动作(AnimController 状态机 0.12s 过渡)/声音(SoundMap 事件驱动 AudioEngine)/全原生回放(RcdParser.kt+GL 场景+原生面板)/legacy 插件化/单一数据源 CzrData/M1-M5 里程碑/风险
- 里程碑顺序：M1 体验闭环 → M2 原生回放 → M3 建模动作声音 → M4 legacy 插件+SDK+AI → M5 外部数据

## 2026-12-26 01:10 · M3 四张数据表落地（4 子代理）
- anim_index.json 18.9KB（227 clip；idle35/walk11/run35/jump4/skill10/attack106/use11/other15；loop 83）
- sound_map.json（22 keys / 30 events；9 武器+近战5+格挡2+命中+脚步+道具；bgm:null 因 sounds.js 无 BGM）
- camera.json（fov_tp 62 / fov_fp 70【文档原来写反，已修】、dist2.6 pivot1.55 shoulder0.35 blend250ms head_bone4 fade120ms）
- model_pack.bin 174.6MB + model_index.json 68.9KB（665 模型偏移索引，抽样一致；pack 入 gitignore）
- run_tests 30 个测试全过

## 2026-12-26 14:10 · UI 液态玻璃 v3 全面重绘 + GitHub 借鉴
- GlassUi v3（liquidPageBg/liquidCard/iconBadge/icon/glassButton/drawableId）+ res/drawable 15 个矢量图标（ic_home/ic_me/ic_codex/ic_chat/ic_notice/ic_replay/ic_perm/ic_update/ic_legacy/ic_send/ic_back/ic_heart/ic_redpacket/ic_more/ic_refresh）
- 3 个 UI 子代理重绘：home-me（首页/我的/引导/启动页/底部导航矢量+药丸滑动+弹跳）、tavern-v3（聊天列表/聊天页玻璃气泡/红包/快捷胶囊/朋友圈/我）、codex-misc（资料库列表详情 3D 玻璃框/技能卡 + 公告/权限/更新/录像列表）
- 游戏原生图（头像/技能图标/回收物/怪物/地图缩略图）原样位图+圆角裁剪，矢量仅做 UI 符号
- 文档：docs/UI设计规范-液态玻璃-v3.md（Tokens/18 组件/模板/对比度修正建议）、docs/借鉴清单-GitHub架构参考.md（20 仓库+Top8）
- 打包 APK 227,173,600 B sha 已拷 Download，未上传
