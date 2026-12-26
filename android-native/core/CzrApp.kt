/* ============================================================================
 * CzrApp · 全局 Application（底层框架入口，Manifest android:name=".core.CzrApp"）
 * 负责：崩溃日志 → 主题令牌 → 页面注册表/插件 → 预加载数据 → 启动耗时打点
 * 以后所有「全局一次性初始化」都放这里，Activity 不背初始化锅。
 * ========================================================================== */
package com.czr.replay.core

import android.app.Application

class CzrApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Perf.mark("app.start")
        CrashLog.install(this)
        ThemeTokens.reset()
        // 页面/插件/数据：延迟到首次 Activity 前加载（轻量、无 IO 阻塞 UI）
        runCatching { PluginHost.apply(this) }
        Perf.mark("app.ready")
    }
}
