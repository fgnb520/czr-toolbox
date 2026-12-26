/* UI 小工具：安全区/状态栏/键盘 insets、统一 Toast、颜色工具 */
package com.czr.replay.core

import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Toast

object Ui {
    /** 状态栏透明 + 内容顶到状态栏下方（尊重刘海），返回顶部 inset 像素值 */
    fun edgeToEdge(act: Activity, root: View): Int {
        var top = 0
        runCatching {
            act.window.decorView.systemUiVisibility = 0
            if (Build.VERSION.SDK_INT >= 21) {
                act.window.statusBarColor = Color.TRANSPARENT
                act.window.navigationBarColor = GlassUi.BG
                act.window.decorView.setOnApplyWindowInsetsListener { v, insets ->
                    if (Build.VERSION.SDK_INT >= 30) {
                        val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
                        v.setPadding(0, i.top, 0, 0)
                        top = i.top
                    } else {
                        @Suppress("DEPRECATION") top = insets.systemWindowInsetTop
                        v.setPadding(0, top, 0, 0)
                    }
                    insets
                }
            }
        }
        return top
    }

    /** 给一个已创建的卡片/行加底部间距 */
    fun marginBottom(v: View, px: Int): View {
        val lp = v.layoutParams
        if (lp is ViewGroup.MarginLayoutParams) { lp.bottomMargin = px; v.layoutParams = lp }
        return v
    }

    fun toast(act: Activity, msg: String) { try { Toast.makeText(act, msg, Toast.LENGTH_SHORT).show() } catch (_: Throwable) {} }

    fun dp(act: Activity, v: Int): Int = GlassUi.dp(act, v)
}
