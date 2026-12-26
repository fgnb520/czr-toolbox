# 借鉴清单 · GitHub 架构参考（2026-12-26）

> 目标：调研移动端架构可借鉴点（插件化 / 页面路由 / 主题令牌 / AI 操控 / 模块可拆），落到 `android-native/core`。
> 方法：GitHub API 只读仓库元数据 + README/少量清单文件（未 clone 大仓库）；★ 为 2026-12-26 查询值。只写文档，不改代码、不打包、不上传、不 commit。

## 0. 已做好、不重造

| 已有 | 位置 | 现状 / 只补什么 |
|---|---|---|
| 页面注册 + 可切实现 | `PageRegistry` / `CzrPage` / `PageImpl` | `register/load/setImpl/setEnabled/replace` 已有；补参数 Schema、路由守卫 |
| 模块注册表 | `ModuleRegistry` | `Module(id,title,subtitle,icon,group,order,enabled,open,openIntent)`、`setEnabled/all/allRaw/replace/remove` 已有；补 `requires` 依赖 |
| 页面栈 | `PageStack` | `push/pop/replace/clearTo/arg/has` 已写但**未接入壳**（全仓无调用）；补接 `HomeActivity`/`AiController` |
| 插件宿主 | `PluginHost` / `PluginRec` | `list/save/upsert/setEnabled/apply`、type=page/theme(+css/js/webpage)、反射加载 `DemoPage` 已有；补 manifest 校验/槽位 |
| AI 操控 | `AiController` + `CzrPage.uiTree/click/setText` | `pages/currentRoute/uiTree/click/setText/open/setImpl/setEnabled` 已有；`HomePage.uiTree` 只返回 `[{id,text}]`；补 UiNode v2 + 动作/观测协议 |
| 主题 | `ThemeTokens` + `GlassUi` | `applyPrimary/reset` + theme 插件覆盖主色已有；补完整令牌集 |
| 数据层 | `CzrData` + `web/src/storage.ts` | CzrData 的 `get/set/all/importJson` 已有；Web 侧 `SCHEMA_VERSION=2`、幂等 `migrateValue`、`tools/test_storage_v2.js` 已有；**原生 CzrData 无 schema 头**，补迁移 |
| 壳/导航 | `HomeActivity` + `BackNav` | 双页 View 交换 160ms + 左边缘滑返 + 双击退出；补 PageStack 与转场策略 |
| 工程化 | `tools/ci.sh` / `tools/run_tests.sh` | tsc+build+25 单测+冒烟+kotlinc；补 schema/manifest 契约校验 |
| 个人门禁 | `ProfileStore` | 游戏 ID+工号必填；可直接当路由守卫 |

## 1. 参考仓库总表

| 仓库 / 项目 | ★ | 借鉴点 | 我们对应 | 我们怎么改 |
|---|---|---|---|---|
| alibaba/ARouter | 14.4k | 路径+分组路由表、编译期生成、拦截器、参数注入 | PageRegistry / PageStack | `PageMeta` 加 `group/params/guards`；navigate 前跑守卫 |
| HuolalaTech/hll-wp-therouter-android | 1.3k | `@Route(path, params)` + `build().withXxx().navigation()`；ServiceProvider 跨模块；FlowTaskExecutor 自动初始化；ActionManager | PageStack / ModuleRegistry | 参数用 JSON 走 PageStack；模块自注册 boot 列表（不靠反射扫描） |
| Qihoo360/RePlugin | 7.3k | 宿主/插件双端、占位坑位、插件安装升级卸载 | PluginHost | 只借插件生命周期（安装/启停/卸载/版本）；不做 DexClassLoader |
| Tencent/Shadow | 7.8k | 零反射零 Hack；插件自带框架、分段加载 | PluginHost / CzrPage | manifest 带 `sdkVersion`；插件页只依赖 core 接口；按需懒加载 |
| android/codelab-android-dynamic-features | 129 | Dynamic Feature 拆 base/feature，feature 自带入口声明 | ModuleRegistry | 一个功能 = 一个 Module + 可选 Page，默认禁用/懒加载，删注册即摘除 |
| androidx/androidx · navigation-compose | 6.2k（整仓） | `NavHost`+`composable` 路由表；类型安全路由；`popUpTo/launchSingleTop/saveState/restoreState`；`enter/exitTransition`；SavedStateHandle | PageStack / HomeActivity / BackNav | 类型化参数；tab 切 `clearTo`（=popUpTo+saveState）；push/pop 区分转场；按路由存状态 |
| design-tokens/community-group（DTCG） | 2.2k | token = `$value`+`$type`+`$description`+`$extensions`；组嵌套；别名 `{color.primary}` | ThemeTokens | TokenSet 数据类 + JSON 导入导出（DTCG 兼容） |
| material-components/material-web + Compose MaterialTheme | 11.6k | 语义色 `colorScheme`(primary/onPrimary/surface/onSurface/outline)、typography、shapes | ThemeTokens / GlassUi | 令牌分 colors/shapes/typography/spacing；组件不写死色值 |
| material-foundation/material-color-utilities | 2.3k | HCT 色调板 + 动态取色（SchemeTonalSpot） | ThemeTokens | 可选：由主色生成暗色全套令牌（低优先） |
| obsidianmd/obsidian-sample-plugin | 4.9k | `manifest.json`：id/name/version/minAppVersion/description/author/isDesktopOnly | PluginHost | `PluginRec` 加 `minAppVersion/sdkVersion`，低版本拒载 |
| microsoft/vscode | 194.7k | `package.json`：`engines.vscode`、`activationEvents`、`contributes`(commands/menus/views/configuration)、`extensionDependencies` | PluginRec / PluginHost | 声明式 contributes（pages/modules/actions/theme）+ 懒激活 + 依赖 |
| excalidraw/excalidraw | 138k | 嵌入式组件 API：props(`initialData/onChange/UIOptions`) + imperative API，非全局注入 | PluginHost / AiController | 插件只拿受控 `PluginContext` 句柄，不暴露全局 |
| dsh-go 本机插件（package.json `dshGo` 段） | — | `dshGo:{v,title{zh,en},icon,contributes:{composer.actions[{id,label,icon,effect}],panels[{id,title,icon,placement}]}}`；placement=座位；effect 声明式 | PluginHost | `PluginRec` 加 `contributes` + `placement` 槽位；effect 如 `{type:"open",page:"panel:x"}` |
| appium/appium + appium-uiautomator2-driver | 22.4k / 904 | 页面源 XML：resource-id/text/content-desc/class/bounds/clickable/enabled；W3C 动作 | `CzrPage.uiTree` | UiNode v2 对齐这些字段 |
| TencentQQGYLab/AppAgent | 6.9k | 元素打数字标号 + 网格兜底；探索/演示生成元素文档 knowledge base | AiController | 节点稳定 id + uiTree 编号；可选元素说明缓存 |
| X-PLUG/MobileAgent | 9.5k | 统一动作空间 click/long_press/swipe/type/open/back/home/wait；截图+文本 | AiController | `AiAction` 统一 JSON；`observe` 返回树（+可选截图） |
| MobileLLM/AutoDroid | 510 | 无障碍/View hierarchy JSON + 截图；状态用树做匹配；执行 UIAutomator 代码 | CzrPage / AiController | 树含 role/parent；动作回传 changed/rev，执行前校验 |
| droidrun/mobilerun | 10.5k | `tap_text/type/scroll/key/start_app/screenshot/observe`；录制 macro 回放；observe 带遮罩 | AiController | 按文本/ID 双定位；可选动作宏；敏感字段遮罩 |
| Tencent/MMKV | 18.8k | mmap + protobuf 同步写、零拷贝 | CzrData | 只借「同步写+内存缓存」（已具备）；不引入 so |
| androidx Room / DataStore | 6.2k（整仓） | Room：`Migration(1,2)`+`addMigrations`+`exportSchema`；DataStore：异步、事务、CorruptionHandler、Flow | CzrData / storage.ts | 迁移表 + 原子写(tmp→rename) + 损坏备份 + `onChanged` |

## 2. 每组可落地做法

### 2.1 模块化 / 插件化
- 路由注册（ARouter/TheRouter）：`data class PageMeta(..., val group: String = "core", val params: List<ParamSpec> = emptyList(), val guards: List<String> = emptyList())`；`data class ParamSpec(val name: String, val type: ParamType, val required: Boolean = false, val default: String = "")`
- 路由守卫（ProfileStore 门禁）：`fun interface RouteGuard { fun allow(ctx: Context, req: RouteRequest): Boolean }`；`PageRegistry.addGuard(route, guard)`；壳与 `AiController.open` 统一走 `PageRouter.navigate(ctx, RouteRequest(route, argsJson, flags))`
- 模块可拆：`Module(..., val requires: List<String> = emptyList(), val boot: (() -> Unit)? = null)`；`ModuleRegistry.setEnabled` 禁用被依赖项时级联禁用；插件不改 core 文件
- 版本兼容（Obsidian/Shadow）：`PluginHost.apply` 先校验 `manifest.sdkVersion <= SDK_VERSION`，不通过拒载并留日志

### 2.2 页面路由 / 导航
- 接壳：`HomeActivity` 持 `PageStack`；`showPage(route, arg)` = `PageStack.push` → 渲染；返回 = `pop()` 成功消费，栈空交 `BackNav` 双击退出；tab 切换 `clearTo(route)`
- 参数：`PageStack.push(route, argsJson)`；`CzrPage` 增 `fun onEnter(arg: String = "")`（默认空实现，兼容现有页面）；`ParamType { STRING, INT, LONG, BOOL, JSON }` 校验失败返回 false+原因
- 转场：`enum class NavAnim { PUSH, POP, TAB, NONE }`；PUSH 160ms 淡入上移 / POP 140ms 淡出 / TAB 无位移；连续快切取消上一动画（沿用现有 160ms）
- 状态：`PageStateStore` 按 route 存滚动位置/输入框（借 SavedStateHandle），`onExit` 存、`onEnter` 恢复

### 2.3 主题 / 设计令牌
- 令牌集：`data class TokenSet(val color: Map<String,Int>, val shape: Map<String,Int>, val type: Map<String,Float>, val space: Map<String,Int>)`；`ThemeTokens.current/apply(overrides: JSONObject)/reset()`（保留 `applyPrimary/primary` 兼容）
- 语义色名：primary/onPrimary/bg/surface/surfaceAlt/outline/text/muted/dim（映射 `GlassUi` 现有常量）；组件只读令牌，不写字面量颜色
- DTCG 导出：`exportTokens(): JSONObject` → `{"color":{"primary":{"$value":"#07C160","$type":"color"}}}`，支持别名 `"{color.primary}"` 解析；theme 插件仅能改令牌白名单键，不能注代码

### 2.4 插件 SDK / Manifest
- 清单（dsh-go + VS Code + Obsidian 合并）：
```json
{ "id": "demo", "name": "示例", "version": "1.0.0", "sdkVersion": 2, "minAppVersion": "1.1308",
  "type": "page", "entry": "com.czr.replay.plugin.DemoPage",
  "contributes": {
    "pages": [{"route":"demo","title":"插件页","icon":"puzzle","placement":["home.module","page"]}],
    "modules": [{"id":"demo","title":"示例","group":"plugin","order":300}],
    "actions": [{"id":"open-demo","label":"打开示例","effect":{"type":"open","page":"demo"}}],
    "theme": {"color.primary":{"$value":"#07C160","$type":"color"}}
  },
  "permissions": ["page.register","theme.write","data.read"] }
```
- `PluginRec` 加 `manifest: JSONObject`（旧记录无 manifest 时用 id/name/type/target/payload 合成）；`PluginHost.apply` 校验后注册；`placement` 决定槽位（首页卡片 / 我的入口 / 页面）
- 受控上下文：`interface PluginContext { val pages: PageRegistry; val modules: ModuleRegistry; val theme: ThemeTokens; val data: PluginData; val ai: AiController }`；`PluginData.get/set` 自动加前缀 `plugin.<id>.` 隔离
- 规则：id `^[a-z0-9][a-z0-9._-]{1,40}$`；不得覆盖 core 路由（home/me）除非声明 permissions；未知字段忽略；插件异常只影响自身（`runCatching` 已有）

### 2.5 AI 操控 UI
- UiNode v2（Appium/UIAutomator2 + AutoDroid）：
```kotlin
data class UiNode(val id: String, val role: String, val text: String = "", val desc: String = "",
  val bounds: List<Int> = listOf(0,0,0,0), val enabled: Boolean = true, val clickable: Boolean = false,
  val editable: Boolean = false, val sensitive: Boolean = false, val value: String? = null, val parent: String? = null)
// uiTree(): {"rev":12,"page":"home","nodes":[UiNode...]}
```
- 动作（MobileAgent/mobilerun）：`sealed interface AiAction { Tap(id); TapXY(x,y); LongPress(id); SetText(id,text); Scroll(dir,id?); Key(back|home); Wait(ms?/until); Open(route,arg); Done(result) }`；`data class AiResult(val ok: Boolean, val changed: Boolean, val rev: Int, val error: String? = null)`
- 观测：`AiController.observe(screenshot: Boolean = false): String` → `{page, rev, stack, nodes, screenshot?}`；动作后 rev+1 供模型判断是否生效；`wait(until)` 轮询条件超时返回 error
- 稳定性：id 用语义前缀（`module:<id>`/`btn:<id>`/`input:<id>`），不用数组下标；重名加 `#2`；敏感节点（密码/支付）只给 role，value 打码；旧 `uiTree()/click/setText` 签名保留，默认把 `[{id,text}]` 包装成 UiNode

### 2.6 数据层
- 原生 CzrData 对齐 v2：`filesDir/czr_data.json` 改为 `{"schema":2,"updatedAt":0,"data":{...}}`；读到旧纯键值文件自动迁移（幂等）；`SCHEMA_VERSION = 2` 与 `web/src/storage.ts` 一致
- 迁移表（Room）：`interface DataMigration { val from: Int; val to: Int; fun migrate(o: JSONObject) }`；`CzrData.register(m)`；启动按 from→to 顺序跑；失败保留 `czr_data.bak.<ts>` 后回落
- 原子写+通知（DataStore）：写 `.tmp` → rename；损坏 JSON 先备份再重建空表；`CzrData.onChanged(key) {}` 供页面刷新；`importJson` 合并前做 schema 校验
- 选型：继续 JSON 文件（量小、与 Web 桥接简单）；MMKV 的 mmap 收益在中大键值才有意义，暂不引 so；未来结构化数据（回放库/索引）再上 Room，配 `Migration` + `exportSchema`；高频小键值走内存缓存不每次落盘

## 3. 优先级 Top 8 架构改进清单（都可落 `android-native/core`）

| # | 改进 | 落点 | 量 | 验收 |
|---|---|---|---|---|
| 1 | PageStack 接壳 + 参数校验 | HomeActivity / PageStack / AiController | S | 首页↔插件页 push/pop 正常；返回键走 pop；`open("demo","{...}")` 带参进入 |
| 2 | 路由守卫 + 参数 Schema | PageRegistry / PageRouter | S | 未填工号 `open("tavern")` 被拒并给原因；缺必填参数返回 false |
| 3 | UiNode v2 + `AiController.observe/act` | CzrPage / AiController / HomePage | M | uiTree 返回 rev+nodes(bounds/role/clickable)；act 返回 ok/changed/rev；旧接口仍可用 |
| 4 | PluginManifest v2 校验 | PluginHost / PluginRec | M | 非法 manifest 拒载；DemoPage 用 manifest 装载；可开关/卸载 |
| 5 | PluginHost contributes + placement 槽位 | PluginHost / HomePage / MePage | M | 插件声明 pages/modules/actions 自动出现在对应槽位；禁用即消失 |
| 6 | TokenSet 令牌集 + DTCG 导出 | ThemeTokens / GlassUi | M | 改令牌刷新全站颜色；导出 JSON 带 `$value/$type`；theme 插件只改令牌 |
| 7 | CzrData 原生 schema + 原子写 + 迁移表 + onChanged | CzrData / web storage.ts | M | 旧 czr_data.json 无损升级；坏文件备份恢复；单测覆盖 v1→v2 |
| 8 | 契约校验并入 CI | tools/test_*.js / tools/ci.sh | S | manifest schema、uiTree JSON、CzrData 迁移 3 项校验进 ci.sh |

## 4. 暂不借鉴
- RePlugin/Shadow 的 DexClassLoader 热加载、占位 Activity 坑位：APK 无 Gradle 动态模块链路，收益低风险高；保持「编译进包的 plugin/*.kt + 反射实例化」。
- Excalidraw 的 React 嵌入方式：原生 View 体系不引入 RN/Web 组件。
- Appium/UiAutomator2 作为运行时依赖：只借语义树字段和动作模型，不引入 server/驱动。
- material-color-utilities 动态取色：先固定双强调色，等令牌集稳定后再评估。
