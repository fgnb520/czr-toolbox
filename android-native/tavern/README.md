# tavern
原生酒馆：微信风主界面（聊天/朋友圈/我）、聊天页与 SharedPreferences 存储层，外加本地小脑（回复文案）与游戏数值（金币/好感/冷却）纯逻辑。

## 对外接口（类/函数签名）
- `TavernActivity : Activity`：底部 Tab 聊天/朋友圈/我；点角色进 `ChatActivity`（extra `roleId` / `roleName`）；「我」页编辑 `MeProfile`
- `ChatActivity : Activity`：消息列表 + 快捷互动条（夸夸/摸头/抱抱/投喂）+ 输入行 + ＋菜单（发红包/换头像/清空聊天）；顶栏小字显示铲铲币/好感等级；发消息走 `TavernGame.sendChat`（450ms 延迟），快捷互动走 `TavernGame.act`
- `TavernStore(context: Context)`：
  - `getStr(key, def = "")` / `setStr(key, v: String?)` / `getJson(key): JSONObject?`
  - `me(): MeProfile` / `saveMe(p: MeProfile)` / `chatKey(roleId)` / `loadChat(roleId): MutableList<ChatMsg>` / `saveChat(roleId, msgs)`
  - `avatar(roleId)` / `setAvatar(roleId, v)` / `chatBg(roleId)` / `bubbleCfg(): JSONObject` / `use3d(): Boolean`
- `object TavernBrain`（纯逻辑，无 Android 依赖；文案转自 `web/src/tavern-lines.ts`，规则转自 `cannedReply`）：
  - `reply(roleName, userText, persona = "")` / `reply(roleName, userText, persona, aff, coins)`：关键词规则（你好/名字/喜欢/技能/生气/吃/谢谢/晚安/3D/好感/铲铲币/怪物 → 人设 → 兜底），`aff`/`coins` < 0 表示未知
  - `quickAct(kind)`：`praise` / `pat` / `hug` / `feed` / `game` / `quiz` → 对应文案池随机一句，未登记 kind 回兜底
  - `greet(roleName)` / `idle(roleName)` / `roleLine(roleName)`
  - 文案池公开常量：`GREET` / `IDLE` / `ACT_LINES` / `ROLE_LINES` / `REPLY_*`；`{n}` 会替换成角色名
  - 测试钩子：`TavernBrain.rng: () -> Double`（默认 `Math.random()`）
- `class TavernGame(get: (String) -> String?, set: (String, String) -> Unit, nameOf = { it }, personaOf = { "" })`（纯逻辑，无 Android 依赖）：
  - `coins(): Int`（`czr_tv_coins`，默认 8000）/ `affinity(roleId)`（`czr_tv_aff_<roleId>`）/ `level(roleId)`
  - `sendChat(roleId, text, now = 当前毫秒): ChatResult`：聊天奖励 8s 冷却，首次 +20 币 / +1 好感，返回 `reply/coinDelta/affDelta/affinity/coins/rewarded`
  - `act(roleId, kind, now = 当前毫秒): ActResult`：praise/feed 冷却 60s（+2 好感 +5 币）；pat/hug/game 冷却 45s（pat/hug +1 好感 +3 币，game +1 好感 +6 币）；quiz 未接题库、只回热身题台词不发奖励；返回 `cooldownLeftMs`
  - `rewardQuiz(roleId, now)`：答题答对奖励入口（45s 冷却，+2 好感 +50 币；quizStart/quizCheck 暂未做）
  - `canReward(key, now)` / `cooldownFor(key)` / `cooldownLeftMs(key, now)`
  - 常量：`KEY_COINS` / `KEY_AFF_PREFIX` / `KEY_RW_PREFIX` / `DEFAULT_COINS` / `COOLDOWN_MS` / `REWARDS`；`affLevel(a)`（`floor(sqrt(a/10))+1`）/ `affToNext(a)`
- `data class ChatMsg(who, text, t, kind, amount, note, opened, id)`；`data class MeProfile(name, avatar, persona)`；`data class ChatResult` / `ActResult` / `Reward`
- `internal object TvRoles`（在 TavernActivity.kt）：`load(ctx)` / `find(ctx, id)` / `nameOf(ctx, id)` / `emojiOf(ctx, id)` / `defaultEmoji(id)`
- `internal object TvUi`：`readKey(roleId): String` → `czr_tv_read_<roleId>`；`dp/tv/editBox/button/divider/applyInsets/fmtClock`
- 常量：`TavernStore.CHAT_KEEP = 60`

## 输入数据
- assets：`3d/data/native/roles.json`（兼容数组 / `{"roles":[...]}` / `{"roles":{...}}` / `{"1":{...}}`；读不到退回占位角色 1..19）
- SharedPreferences `czr_tv_native`：`czr_tv_me`、`czr_tv_chat_<roleId>`、`czr_tv_avatar_<id>`、`czr_tv_chatbg_<id>` / `czr_tv_chatbg`、`czr_tv_bubble`、`czr_tv_3d`、`czr_tv_moments`、`czr_tv_read_<id>`
- 游戏数值（沿用 web 版既有键，无新增）：`czr_tv_coins`（默认 8000）、`czr_tv_aff_<roleId>`（默认 0）、`czr_tv_rw_<key>`（上次发奖励的毫秒时间戳，key = `chat` / `game` / `quiz` / `act_praise` / `act_feed` / `act_pat` / `act_hug`）

## 输出 / 副作用
- 聊天：发送/收消息写 `czr_tv_chat_<roleId>`（最多 60 条）；红包写 `kind="redpacket"` 消息（金额/祝福语/opened）
- 朋友圈：发表写 `czr_tv_moments`（JSON 数组，最多 30 条；展示时拼 3 条演示动态）
- 头像：`czr_tv_avatar_<roleId>`；进入/离开聊天页写 `czr_tv_read_<roleId>` = 当前毫秒时间戳（消未读红点）
- 「我」页保存写 `czr_tv_me`（name / avatar / persona）
- 发消息：奖励冷却可用时写 `czr_tv_coins`（+20）、`czr_tv_aff_<roleId>`（+1）、`czr_tv_rw_chat`，并在 450ms 后追加一条本地小脑回复
- 快捷互动：按冷却写 `czr_tv_coins` / `czr_tv_aff_<roleId>` / `czr_tv_rw_act_<kind>`（game 写 `czr_tv_rw_game`，quiz 不发奖励、不写时间戳），立即追加一条对方消息

## 不做什么（边界）
- 不接真实 AI / 联网 / 微信接口；回复是本地随机话术
- 答题（quizStart/quizCheck）未接题库：`act("quiz")` 只回热身题台词，`rewardQuiz` 仅预留奖励入口
- 快捷互动条只放了夸夸/摸头/抱抱/投喂 4 个；聊游戏/考考我 已备好 `TavernGame.act("game"|"quiz")` 但暂未上按钮
- 不与 WebView localStorage 共用存储（`czr_tv_native` 为独立 SP，迁移需导入导出）
- 未接入 `CzrData` 统一层（`filesDir/czr_data.json`）

## 怎么改
- 改聊天保留条数 → `TavernStore.CHAT_KEEP`；改朋友圈上限 → `TavernActivity.publishMoment` 的 30
- 改角色/头像来源 → `TvRoles` 解析与 `3d/data/native/roles.json`（由 `tools/export_native_data.mjs` 生成）
- 改背景/气泡/3D → `TavernStore` 对应键；改 UI 配色 → `TvUi` 常量
- 改本地回复/文案 → `TavernBrain`（关键词规则在 `reply`，台词池是公开常量 `GREET` / `IDLE` / `ACT_*` / `TOPIC` / `QUIZ` / `ROLE_LINES` / `REPLY_*`，`{n}` 替换成角色名）
- 改金币/好感/冷却数值 → `TavernGame` 的常量与 `COOLDOWN_MS` / `REWARDS` 表；等级公式在 companion 的 `affLevel` / `affToNext`
- 快捷互动按钮增删 → `ChatActivity.buildQuickBar` 的 `acts` 数组（kind 对应 `TavernGame.REWARDS` 的键）
- 接 AI 回复 → 替换 `ChatActivity.sendMessage` 里的 `game.sendChat(roleId, txt, now)`；改资料/人设 → `MeProfile` / `saveMe`

## 测试
`bash tools/run_tests.sh`（含 `node tools/test_tavern_*.js`）；`bash tools/ci.sh`（Kotlin 编译检查）
`TavernBrain` / `TavernGame` 不依赖 Android：可直接用 `Map` 做 get/set 桩在 JVM 上单测，随机数用 `TavernBrain.rng = { 0.0 }` 固定
