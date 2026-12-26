# plugin
原生页面插件示例：`DemoPage` 实现 `CzrPage`，由 PluginHost 反射加载。

## 对外接口（类/函数签名）
- `class DemoPage : CzrPage`：`override val route = "demo"`；`override fun createView(ctx: Context): View`（说明文字 + 当前 ProfileStore 账号）
- 插件记录（`core.PluginRec`）：`PluginRec(id, name, type, target, payload, enabled)`；`type="page"` 时 payload = 实现类全名 `com.czr.replay.plugin.DemoPage`

## 输入数据
- `ProfileStore.get(ctx)`（SharedPreferences `czr_profile`：game_id / work_id / done）
- `PluginHost.list(ctx)`（SharedPreferences `czr_plugins` 的键 `czr_plugin_list`，JSON 数组）
- 无 assets 读取

## 输出 / 副作用
- 本类只读数据，不写存储、不联网
- 生效路径：`PluginHost.apply(ctx)` 反射实例化并 `PageRegistry.replace(target, { page })`；`HomeActivity` 默认注册路由 `demo`（factory = DemoPage）
- `PluginHost.ensureDemo(ctx)` 首次运行写入 `demo-page`（target=`demo`）与 `demo-theme`（`#3B82F6`），默认均 `enabled=false`，可在「我的 → 插件」开关

## 不做什么（边界）
- 不修改任何业务数据；不申请权限
- 不是独立 Activity，必须通过 PageRegistry 路由 `demo` 或 page 插件替换接入
- 不实现 `uiTree / click / setText`（沿用 CzrPage 默认空实现）

## 怎么改
- 新插件 → 新建类实现 `CzrPage`（`route` + `createView`），用 `PluginHost.upsert(ctx, PluginRec(..., type="page", target="<route>", payload="全限定类名"))` 注册
- 改演示内容 → `DemoPage.createView`；改默认演示插件 → `PluginHost.ensureDemo`
- theme 插件 payload 写 `#RRGGBB`、target=`*`；过渡期 CSS/JS 走 `PluginHost.webCss / webJs`

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（Kotlin 编译检查覆盖 `android-native/plugin`）
