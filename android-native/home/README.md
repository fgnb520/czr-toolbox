# home
原生壳：HomeActivity 容器 + 首页/我的页面（CzrPage）+ 首次引导。

## 对外接口（类/函数签名）
- `HomeActivity : Activity`：`onCreate()` 注册模块/页面、建底部 Tab（首页/我的）、启动闪屏；`onBackPressed()` 交 `BackNav`
- `HomePage : CzrPage`（route="home"）：`createView(ctx)` 渲染 `ModuleRegistry` 卡片；`uiTree()` / `click(id)`（id 形如 `module:<id>`）
- `MePage : CzrPage`（route="me"）：账号资料编辑、清缓存、版本、模块开关、插件开关、崩溃日志
- `OnboardingView.build(ctx: Context, onDone: () -> Unit): View`：必填游戏 ID + 工号，保存成功才回调 `onDone`
- 私有：`registerModules()` / `registerPages()` / `showPage(route, animate = true)` / `playSplash()`

## 输入数据
- `ModuleRegistry` 注册项（`HomeActivity.registerModules()`：codex/tavern/notice/replay/perm/update/legacy）
- `PageRegistry`（home/me/demo，读取 `czr_pages` 的 impl_*/enabled_*）；`ProfileStore`；`PluginHost.list`；`CrashLog`
- 无 assets 读取

## 输出 / 副作用
- 写 SharedPreferences：`czr_profile`（game_id / work_id / done，经 ProfileStore）、`czr_modules`（module_<id>）、`czr_plugins`（开关后调 `PluginHost.apply`）
- 清 cacheDir（清缓存按钮）、清 `filesDir/crash.log`（诊断按钮）
- 启动 CodexActivity / TavernActivity / NoticeActivity / ReplayListActivity / PermActivity / UpdateActivity，及旧版 `com.czr.replay.MainActivity`
- 资料未填时强制显示 `OnboardingView`，保存后 `showPage("home")`；注入 `AiController.navigate` 供 AI 切页
- 闪屏：淡入 + 0.92→1 缩放 420ms，停留 260ms 后淡出

## 不做什么（边界）
- 不直接读写酒馆/资料库业务数据（各模块自理）；不联网
- 底部 Tab 只有首页/我的，其余功能均为独立 Activity
- 不申请权限（权限页在 perm 模块）

## 怎么改
- 加/删首页功能 → `HomeActivity.registerModules()` 增删一行 `Module(...)`（`order` 控制排序，`openIntent` 指向 Activity）
- 改底部导航/切页动画/闪屏 → `HomeActivity` 的 `navTab` / `showPage` / `playSplash`
- 改个人资料校验/字段 → `core/ProfileStore.kt` 与 `MePage.kt` / `OnboardingView.kt`
- 替换首页/我的页 → `PageRegistry.replace("home"|"me", factory)` 或 page 插件

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（Kotlin 编译检查 + 页面冒烟）
