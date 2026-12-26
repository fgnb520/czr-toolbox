# core
原生框架底座：全局初始化、页面/模块/插件注册、数据与 UI 公共工具。

## 对外接口（类/函数签名）
- `CzrApp.onCreate()`：`Perf.mark("app.start")` → `CrashLog.install` → `ThemeTokens.reset` → `PluginHost.apply` → `Perf.mark("app.ready")`
- `Tasks.run(owner: Activity?, bg: () -> T, ui: (T) -> Unit)` / `Tasks.ui(delayMs: Long = 0, block: () -> Unit)`
- `Perf.mark(name: String)` / `since(name: String): Long`（无打点 -1） / `dump(): String`（最近 30 条）
- `PageStack(maxDepth: Int = 24)`：`push(route, arg = ""): Boolean` / `pop(): String?` / `replace(route, arg)` / `clearTo(route)` / `reset(let_route = "")` / `arg(route)` / `has(route)`
- `Ui.edgeToEdge(act, root): Int` / `marginBottom(v, px): View` / `toast(act, msg)` / `dp(act, v): Int`
- `GlassUi`：`dp(ctx, v)` / `glassBg(radiusDp, fill, stroke, primary)` / `button(ctx, text, primary, onClick): Button` / `card(ctx, orientation): LinearLayout` / `text(ctx, s, sizeSp, color, bold): TextView`；令牌 `BG/GLASS/PRIMARY/TEXT/MUTED`
- `ThemeTokens.applyPrimary(hex: String)` / `reset()`
- `BackNav(act)`：`handleBack(): Boolean` / `attachEdgeSwipe(root: View)`；`onBack: (() -> Boolean)?`（2 秒内两次返回退出）
- `CzrData.get(ctx, key, def): String` / `set(ctx, key, value: String?)` / `all(ctx): String` / `importJson(ctx, json): Int`
- `ProfileStore.get(ctx): UserProfile` / `save(ctx, gameId, workId): Boolean` / `needOnboarding(ctx): Boolean`
- `AppInfo.version(ctx): String` / `clearCache(ctx): Long` / `openUrl(ctx, url)`
- `CrashLog.install(ctx)` / `file(ctx): File` / `read(ctx): String`（取最后 8000 字符） / `clear(ctx)`
- `Net.get(url: String, timeoutMs: Int = 8000): String?`
- `CzrPage` 接口：`route` / `createView(ctx): View` / `onEnter()` / `onExit()` / `uiTree(): String` / `click(id): Boolean` / `setText(id, text): Boolean`
- `PageRegistry`（定义在 `CzrPage.kt`）：`register(PageMeta)` / `all()` / `get(route)` / `load(ctx)` / `setImpl(ctx, route, PageImpl)` / `setEnabled(ctx, route, on)` / `replace(route, factory)`；`enum PageImpl { NATIVE, WEBVIEW, PLUGIN }`
- `ModuleRegistry`：`register(Module)` / `all(ctx)` / `allRaw(ctx)` / `setEnabled(ctx, id, on)` / `replace(m)` / `remove(id)`；`Module(id, title, subtitle, icon, group, order, enabled, open, openIntent)`
- `PluginHost`：`list/save/upsert/setEnabled/apply/ensureDemo(ctx)`、`webCss(ctx, route)` / `webJs(ctx, route)`；`PluginRec(id, name, type, target, payload, enabled)`
- `AiController`：`current` / `navigate` / `pages()` / `currentRoute()` / `uiTree()` / `click(id)` / `setText(id, text)` / `open(route)` / `setImpl(ctx, route, impl)` / `setEnabled(ctx, route, on)`

## 输入数据
- 无 assets 读取；入口由根 `AndroidManifest.xml` 的 `android:name=".core.CzrApp"` 触发
- 读 SharedPreferences：`czr_profile`、`czr_pages`、`czr_modules`、`czr_plugins`

## 输出 / 副作用
- SharedPreferences：`czr_profile`（game_id / work_id / done）、`czr_pages`（impl_<route> / enabled_<route>）、`czr_modules`（module_<id>）、`czr_plugins`（键 `czr_plugin_list`，JSON 数组）
- 文件：`filesDir/czr_data.json`（CzrData 键值仓库）、`filesDir/crash.log`（未捕获异常）；`AppInfo.clearCache` 只清 cacheDir
- `PluginHost.apply`：`type=page` 反射实例化 `CzrPage` 并 `PageRegistry.replace`，`type=theme` 调 `ThemeTokens.applyPrimary`
- `BackNav`：左边缘 24dp 内右滑 >120dp 触发返回
- 全局副作用仅来自调用方；本包不主动弹窗/联网（除 Net 被调用）

## 不做什么（边界）
- 不含业务页面；不申请权限；`Net` 仅 HTTP(S) GET、只认 200、任何异常返回 null
- `PageRegistry` 只改内存与 SP，插件反射失败静默忽略（`runCatching`）
- `GlassUi` 不读偏好；主题色只由 `ThemeTokens` / theme 插件覆盖

## 怎么改
- 改配色/圆角/按钮高度 → `GlassUi.kt` 常量与 `glassBg` / `button` / `card`
- 加页面 → 构造 `PageMeta` 调 `PageRegistry.register`（参考 `HomeActivity.registerPages()`）；插件替换走 `PageRegistry.replace`
- 加功能模块 → `ModuleRegistry.register(Module(...))`（在 `HomeActivity.registerModules()`）；开关持久化到 `czr_modules`
- 加全局初始化 → `CzrApp.onCreate()`；加公共工具 → 对应 `object` 里加函数

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（第 e 步用 kotlinc 编译全部 `android-native/**/*.kt`）
