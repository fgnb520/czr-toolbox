/* 崩溃日志（D4 最小实现）：未捕获异常写入 filesDir/crash.log，便于「我的 → 导出日志」 */
package com.czr.replay.core

import android.content.Context
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object CrashLog {
    private const val FILE = "crash.log"

    /** 在 Application/Activity 启动时调用一次 */
    fun install(ctx: Context) {
        val appCtx = ctx.applicationContext
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try {
                val sw = StringWriter()
                e.printStackTrace(PrintWriter(sw))
                val ts = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
                val f = File(appCtx.filesDir, FILE)
                f.appendText("\n===== $ts · ${t.name} =====\n${sw}\n")
            } catch (_: Throwable) {}
            prev?.uncaughtException(t, e)
        }
    }

    fun file(ctx: Context): File = File(ctx.filesDir, FILE)

    fun read(ctx: Context): String = try {
        val f = file(ctx); if (f.exists()) f.readText().takeLast(8000) else ""
    } catch (e: Exception) { "" }

    fun clear(ctx: Context) { try { file(ctx).delete() } catch (_: Exception) {} }
}
