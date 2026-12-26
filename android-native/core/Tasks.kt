/* 异步任务小工具：后台线程 + 主线程回调 + 页面销毁自动丢弃（防泄漏） */
package com.czr.replay.core

import android.app.Activity
import android.os.Handler
import android.os.Looper

object Tasks {
    private val main = Handler(Looper.getMainLooper())

    /** 后台执行 bg，结果回主线程 ui（页面已销毁则不回调） */
    fun <T> run(owner: Activity?, bg: () -> T, ui: (T) -> Unit) {
        Thread {
            val r = runCatching(bg).getOrNull()
            main.post {
                if (owner == null || (!owner.isFinishing && !owner.isDestroyed)) {
                    runCatching { if (r != null) ui(r) }
                }
            }
        }.apply { isDaemon = true }.start()
    }

    /** 延迟到主线程 */
    fun ui(delayMs: Long = 0, block: () -> Unit) {
        if (delayMs <= 0) main.post { runCatching { block() } }
        else main.postDelayed({ runCatching { block() } }, delayMs)
    }
}
