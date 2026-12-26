# perm
原生权限/环境检查页：展示并跳转系统设置，不自己申请运行时权限。

## 对外接口（类/函数签名）
- `PermActivity : Activity`：`onCreate()` 构建卡片；`onResume()` → `refreshStatus()` 刷新状态
- 内部：`isNotifyEnabled(): Boolean` / `isIgnoringBattery(): Boolean` / `openNotificationSettings()` / `openAllFilesSettings()` / `requestIgnoreBattery()` / `fallbackAppDetails(msg)`
- 依赖 `core.AppInfo.version(ctx)` 与 `core.GlassUi`

## 输入数据
- 通知：`NotificationManager.areNotificationsEnabled()`（API 24+）
- 所有文件访问：`Environment.isExternalStorageManager()`（Android 11+）
- 电池优化：`PowerManager.isIgnoringBatteryOptimizations(packageName)`（API 23+）
- 应用信息：版本（AppInfo）、包名、SDK 版本（PackageInfo / Build）

## 输出 / 副作用
- 无本地持久化；跳转系统页：
  - 通知 → `ACTION_APP_NOTIFICATION_SETTINGS`（<O 退回应用详情）
  - 所有文件 → `ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION`（失败退回 `ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION`）
  - 电池优化 → `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`（ROM 不支持退回应用详情）
- 仅 Toast 提示与 `onBackPressed` → `finish()`

## 不做什么（边界）
- 不主动 `requestPermissions`、不改系统设置（由用户在设置页自行开启）
- 不读写业务数据、不联网、不使用 SharedPreferences

## 怎么改
- 加一项检查 → 在 `PermActivity.kt` 加 `buildRow(...)` + `isXxx()` + 设置 Intent，并在 `refreshStatus()` 绑定
- 改版本显示 → `core/AppInfo.version`；改文案/布局 → `buildRow` 与标题栏
- 权限清单声明 → 根 `AndroidManifest.xml`（本页只负责展示与跳转）

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（Kotlin 编译检查）
