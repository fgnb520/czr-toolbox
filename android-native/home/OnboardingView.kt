/* 首次使用引导（低价高值）：必须填 游戏ID（昵称）+ 工号 才能进入应用（液态玻璃 v3） */
package com.czr.replay.home

import android.content.Context
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import com.czr.replay.core.GlassUi
import com.czr.replay.core.ProfileStore

object OnboardingView {
    /** 构建引导页；onDone 在资料合法保存后回调 */
    fun build(ctx: Context, onDone: () -> Unit): View {
        val sv = ScrollView(ctx)
        sv.setBackground(GlassUi.liquidPageBg(ctx))
        sv.isVerticalScrollBarEnabled = false
        val col = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(GlassUi.dp(ctx, 22), GlassUi.dp(ctx, 48), GlassUi.dp(ctx, 22), GlassUi.dp(ctx, 22))
        }
        // 顶部图标徽章
        val badge = GlassUi.iconBadge(ctx, GlassUi.drawableId(ctx, "ic_home"), 0, 58)
        (badge.layoutParams as LinearLayout.LayoutParams).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            bottomMargin = GlassUi.dp(ctx, 14)
        }
        col.addView(badge)
        col.addView(GlassUi.h1(ctx, "欢迎来到浮光超自然工具箱").apply { gravity = Gravity.CENTER_HORIZONTAL })
        col.addView(GlassUi.text(ctx, "第一次使用先完善资料：游戏 ID 和工号都必填，之后可在「我的」修改。", 13f, GlassUi.MUTED).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(0, GlassUi.dp(ctx, 8), 0, GlassUi.dp(ctx, 16))
        })
        // 液态玻璃资料卡
        val card = GlassUi.liquidCard(ctx)
        val edId = GlassUi.input(ctx, "游戏 ID（昵称）")
        val edWork = GlassUi.input(ctx, "工号")
        card.addView(edId, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        card.addView(edWork, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        val tip = GlassUi.text(ctx, "", 12f, 0xFFFF6B6B.toInt()).apply { setPadding(0, GlassUi.dp(ctx, 6), 0, 0) }
        card.addView(tip)
        card.addView(GlassUi.glassButton(ctx, "开始使用", primary = true) {
            if (ProfileStore.save(ctx, edId.text.toString(), edWork.text.toString())) onDone()
            else { tip.text = "游戏 ID 和工号都必须填写" }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 10) })
        col.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        sv.addView(col)
        return sv
    }
}
