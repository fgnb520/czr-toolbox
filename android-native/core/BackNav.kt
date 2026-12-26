/* ============================================================================
 * 返回键 / 左滑返回 / 双击退出
 * 规则（用户）：
 *   · 任何二级页面：返回键 或 从屏幕左边缘右滑 → 返回上一页
 *   · 主页面（首页）：连续两次「返回」或两次「左滑」才退出应用（2 秒内），第一次提示「再滑一次退出」
 * 用法：
 *   BackNav.attach(activity, { 是否已处理返回 true }, { 第二次返回，true=退出 })
 * ========================================================================== */
package com.czr.replay.core

import android.app.Activity
import android.view.MotionEvent
import android.view.View
import android.widget.Toast

class BackNav(private val act: Activity) {
    private var lastBack = 0L
    /** 页面自己处理返回（返回 true 表示已消费；false 表示交给双击退出逻辑） */
    var onBack: (() -> Boolean)? = null

    fun handleBack(): Boolean {
        val consumed = onBack?.invoke() ?: false
        if (consumed) { lastBack = 0L; return true }
        // 主页面：两次返回退出
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) { act.finish(); return true }
        lastBack = now
        Toast.makeText(act, "再滑一次退出应用", Toast.LENGTH_SHORT).show()
        return true
    }

    /** 绑定当前页面的根 View：监听左边缘 24dp 内向右滑 → 视为返回 */
    fun attachEdgeSwipe(root: View) {
        var startX = 0f; var startY = 0f; var tracking = false
        val edge = 24 * act.resources.displayMetrics.density
        root.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { startX = e.x; startY = e.y; tracking = startX <= edge }
                MotionEvent.ACTION_UP -> {
                    if (tracking && e.x - startX > 120 * act.resources.displayMetrics.density && Math.abs(e.y - startY) < 200) handleBack()
                    tracking = false
                }
            }
            false
        }
    }
}
