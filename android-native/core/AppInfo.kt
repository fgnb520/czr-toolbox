/* 原生 App 信息与轻量系统接口（版本号 / 清缓存 / 打开旧版 WebView 页 / 外链） */
package com.czr.replay.core

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import java.io.File

object AppInfo {
    /** 当前版本号：versionName + versionCode（原生读 PackageManager） */
    fun version(ctx: Context): String {
        return try {
            val p = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            val code = if (android.os.Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
            "${p.versionName}（$code）"
        } catch (e: Exception) { "未知" }
    }

    /** 清缓存（cacheDir 下文件；不删用户数据） */
    fun clearCache(ctx: Context): Long {
        var n = 0L
        try { ctx.cacheDir?.walkBottomUp()?.forEach { if (it.isFile) { n += it.length(); it.delete() } } } catch (_: Exception) {}
        return n
    }

    /** 打开外链 */
    fun openUrl(ctx: Context, url: String) {
        try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
    }
}
