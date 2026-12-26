/* 演示用「原生页面插件」：实现 CzrPage，可被 PluginHost 的 page 插件替换某路由 */
package com.czr.replay.plugin

import android.content.Context
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import com.czr.replay.core.CzrPage
import com.czr.replay.core.GlassUi
import com.czr.replay.core.ProfileStore

class DemoPage : CzrPage {
    override val route = "demo"
    override fun createView(ctx: Context): View {
        val col = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(GlassUi.dp(ctx, 20), GlassUi.dp(ctx, 40), GlassUi.dp(ctx, 20), 0) }
        col.addView(GlassUi.text(ctx, "🧩 插件页面示例", 18f, GlassUi.TEXT, true))
        val p = ProfileStore.get(ctx)
        col.addView(GlassUi.text(ctx, "这是由 PluginHost 反射加载的 CzrPage 插件。", 13f, GlassUi.MUTED).apply { setPadding(0, GlassUi.dp(ctx, 8), 0, 0) })
        col.addView(GlassUi.text(ctx, "当前账号：${p.gameId} · ${p.workId}", 13f, GlassUi.MUTED).apply { setPadding(0, GlassUi.dp(ctx, 6), 0, 0) })
        return col
    }
}
