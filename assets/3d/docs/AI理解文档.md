# 浮光超自然工具箱 · AI 理解文档（给 AI 看的总说明书）

> 目的：让任何 AI 读完这一篇就能 **调用接口 / 读全部数据 / 写插件 / 写主题**。
> 相关：`docs/AI接口.md`（接口细表）、`docs/插件开发.md`（插件开发）、`plugins/README.md`（投稿审核）、`themes/README.md`（主题投稿）。

---

## 1. 应用是什么（30 秒版）
Android WebView 工具箱（包名 `com.czr.replay`），页面与脚本都在 APK 的 `assets/3d/` 里：
| 页面 | 文件 | 脚本入口 | 作用 |
|---|---|---|---|
| 工具箱 | `list.html` | `js/list.js` | 首页 / 回放列表 / 数据统计 / 权限检查 / 设置 / 公告 / 插件市场 / 热更新 |
| 3D 回放 | `index.html` | `player.js` + `analysis.js` + … | 录像 3D 还原、瞄准射线、准星牵引、鉴挂分析 |
| 资料库 | `codex.html` | `js/codex.js` | 角色皮肤 3D 模型 / 动作 |
UI 样式全部独立文件：`ui/list.css`（工具箱基础）、`ui/github-glass.css`（默认 GitHub Glass 主题）、`ui.css`（3D 页）、`loadout.css`。**换肤 = 覆盖这些 CSS**。
两端桥梁：Java `Android` 对象（fetchText / appVersion / hotId / applyHot / downloadUpdate / installUpdate / …）。

## 2. AI 接口（window.CZR_AI，直接语义调用，不是模拟点击）

### 工具箱页（list）
```js
CZR_AI.state()                 // {page, view, ready, records, statsCached}
CZR_AI.data()                  // 全量快照：view/ready/prefs/records[]/stats/statsCount/plugins[]/theme/hotId
CZR_AI.setView(v)              // "home" | "replay" | "stats" | "init"
CZR_AI.openReplay(path,{analysis:true})
CZR_AI.stats()                 // 统计缓存
CZR_AI.buttons()               // 所有按钮：[{id,text,hidden}]
CZR_AI.click(id)               // 真实点击某个按钮（辅助）
CZR_AI.toast(msg)
CZR_AI.openDocs() / openPlugins() / checkHot(manual)
CZR_AI.plugins()               // 已装插件 [{id,enabled,installed}]
CZR_AI.testPlugin(code)        // 沙箱试跑插件 → {ok,error}
CZR_AI.installPlugin({id,code})/removePlugin(id)/setPluginEnabled(id,on)/runPlugin(id)
CZR_AI.setTheme(css)/clearTheme()/themes()   // UI 美化
```

### 3D 回放页（index）
```js
CZR_AI.data()      // {ready,duration,players[],alerts,shots,damages,events,report, ...state}
CZR_AI.state()     // 当前时间/速度/模式/选中玩家
CZR_AI.players()   // [{e,uid,name,role,team}]
CZR_AI.alerts()    // 告警：aim/pitch_limit/bag_swap/interval/melee_range
CZR_AI.damages(n) / shots(n) / events(n)   // 明细（n=最近n条）
CZR_AI.cheatReport()   // 鉴挂 JSON：czr-ai-cheat-v1 {players[],alerts[{certain,...}],flags[{type,e,name,detail}]}
CZR_AI.seek(ms)/play()/pause()/setSpeed(x)/setMode(mode)/select(e)
CZR_AI.nextFight()/prevFight()/gotoFight(i)/openAnalysis()/analysis()
CZR_AI.set(key,val)   // 直接改显示设置（aimBeam/namePitch/nameHeld/nameInv/aimGuide/aimGuideColor/...）
```

### 资料库（codex）
```js
CZR_AI.state() / openRole(id) / toList() / exitFull()
```

## 3. 插件怎么写（AI 造插件流程）
插件 = 一段 JS，运行在工具箱页，注入 `API`：
| API | 说明 |
|---|---|
| `API.AI` | 即 `window.CZR_AI`（上面全部接口） |
| `API.toast(text)` | 提示 |
| `API.addButton(label, onClick)` | 左下角插件栏加按钮 |
| `API.setTheme(css)` / `API.clearTheme()` | 换肤（CSS 注入 `<style id="czrUiThemeCss">`，存 localStorage `czr_ui_theme`） |
| `API.storage.get(k)` / `set(k,v)` | 插件私有存储（带 id 隔离） |
| `API.version` | 1 |

最小示例：
```js
API.addButton("可疑玩家", () => {
  const r = API.AI.data && API.AI.data();
  API.toast("录像 " + (r.records || []).length + " 条");
});
```
AI 现场生成 → 验证 → 安装：
```js
const code = `API.addButton("我的按钮", () => API.toast("hi"));`;
CZR_AI.testPlugin(code);                       // {ok:true}
CZR_AI.installPlugin({ id: "my-btn", code });  // 存 localStorage + 启用（刷新后出现在左下角插件栏）
```
存储键：`czr_plugin_code_<id>`（源码）、`czr_plugin_on`（{id:true}）。

## 4. 主题怎么改（UI 美化插件）
- 基础：`ui/list.css`（工具箱）/ `ui.css`（3D 页）；默认主题 `ui/github-glass.css` 后加载。
- 换肤只需 `API.setTheme("...css...")`（或 `CZR_AI.setTheme`），覆盖变量与类即可：
  - 颜色变量：`--gold`, `--gold-rgb`, `--gold-soft`, `--gold-text` 等
  - 主要类：`.h3-top/.h3-logo/.h3-tt/.h3-ver`（首页头部）、`.home-notice`（公告条）、`.h3-feature/.h3-cell`（功能卡）、`.settings-panel/.set-row/.set-sec`（设置抽屉）、`.st-modal/.st-card`（弹窗）、`.toast`
- 一键 GitHub Glass 默认主题即 `ui/github-glass.css`（可整份覆盖）。
- 投稿：`themes/<id>.css` + `plugins/<id>/plugin.js` 里 `API.setTheme(...)`，按 `themes/README.md` 提 PR。

## 5. 热更新 / 版本 / 安装接口（JS 可调）
- `Android.appVersion()` → `{code,name}`；`Android.hotId()` → 热更 id 字符串
- `Android.applyHot(url, sha256, id, name)`：下载 zip → 校验 → 解压 `files/hot/` → 覆盖 `/android_asset/3d/*` → reload
- `Android.clearHot()`：还原内置
- `Android.downloadUpdate(url, name, sha256)`：前台服务 6 线程分片下载 + 通知栏进度
- `Android.installUpdate(sha256)`：用 `ApkProvider(content://com.czr.replay.apkprovider)` 拉起系统安装器
- `CZR_AI.checkHot(manual)`、`CZR_AI.openPlugins()`

## 6. 页面按钮 id 速查（给 AI 联动用）
- 工具箱通用：`homeBack` `refresh` `settingsBtn` `fnReplay` `fnStats` `fnCodex` `hnFollow` `homeStar`
- 设置：`settingsClose` `setNotice` `setPerm` `setAi` `setUpdate` `setHot` `setHotClear` `setPlugins` `setDouyin` `setSwatches` `setBg` `setLogo` `setBgClear` `setLogoClear` `setReset` `stGlass` `stDockHeader` `stDockBottom` `stDockReset`
- 更新弹窗：`updGo` `updLater` `updSkip`
- 3D 回放：`immersive` `analysis` `styleBtn` `stats` `help` `game` `play` `back` `forward` `stepBack` `stepFwd` `speed` `speedBtn` `prev` `next` `displayBtn` `loop` `names` `sound` `shot` `wide` `full` `reset` `labelBtn` `exitImmersive` `events` `sideDockToggle`

## 7. 写插件/主题的红线（审核会看）
- 必须写清 **用途 desc**；代码可读、不混淆；≤ 200KB；不引外部网络资源
- 不读取与用途无关的数据、不上传用户数据、不改系统设置、不破坏按钮/弹窗
- 主题 CSS 不得隐藏弹窗、不得遮挡关键按钮
- 提交路径：`plugins/<id>/plugin.js` + `meta.json` + 在 `plugins/index.json` 追加条目（`verified:false`），提 PR；审核通过才会标 ✔已审核

## 8. 对话💬 · 独家酒馆（tavern.html / js/tavern.js）
- 首页「小工具」区的 **对话💬** 进入；选角色（WARDROBE.roles）、皮肤、人设、可选 OpenAI 兼容 API（base/key/model 存 localStorage `czr_tv_api`）
- 无 API 时用预设对话（角色懂关键词 + 人设）；聊天记录存 `czr_tv_chat_<roleId>`
- 「3D」按钮 iframe 打开 codex.html#role=<id> 看模型
- AI 接口：`window.CZR_TAVERN.state()/setRole(id)/send(text)/setPersona(text)/setApi(url,key,model)`
- 小商城（右上「商城」）：酒馆币 🪙（初始 300，聊天每条 +2；存 `czr_tv_coins`）买道具（玫瑰/奶茶/蛋糕/猫耳发箍/雨伞/吉他/灯笼），买完角色会在气泡里回应；道具栏存 `czr_tv_inv`
- AI 接口补充：`CZR_TAVERN.coins()` / `shop()` / `buy(id)`
- 存储：`czr_tv_role`、`czr_tv_skin_<id>`、`czr_tv_persona_<id>`、`czr_tv_api`、`czr_tv_chat_<id>`
