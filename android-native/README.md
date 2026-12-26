# 原生模块（Kotlin）

> 规则：**新功能一律原生 Kotlin**；老 WebView 功能逐步替换。

当前文件：
- `tavern/TavernStore.kt` —— 酒馆原生存储层（注意：`czr_tv_native` SharedPreferences 与 WebView 的 localStorage 不是同一个存储；正式迁移时要么做一次导入导出，要么让 WebView 读写同一份 JSON 文件桥接）

接入构建（下一步）：在 `build_apk.sh` 里加 kotlinc 编译 `.kt`（参考 `admin-android/build_admin_apk.sh` 的 KCP 配置），把编译出的 class 一并交给 d8。
