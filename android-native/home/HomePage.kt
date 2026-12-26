/* 首页 · 原生页面插件（CzrPage, route="home"）：液态玻璃卡片模块列表（视觉 v3） */
package com.czr.replay.home

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import com.czr.replay.core.*

class HomePage : CzrPage {
    override val route = "home"
    private var ctx: Context? = null

    override fun createView(ctx: Context): View {
        this.ctx = ctx
        val sv = ScrollView(ctx)
        sv.setBackground(GlassUi.liquidPageBg(ctx))
        sv.isVerticalScrollBarEnabled = false
        val col = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 26), GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 24))
        }
        // 顶部品牌行
        val head = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(GlassUi.iconBadge(ctx, GlassUi.drawableId(ctx, "ic_home"), 0, 46))
        val hcol = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        hcol.addView(GlassUi.h1(ctx, "浮光超自然工具箱"))
        hcol.addView(GlassUi.label(ctx, "超自然行动组 · 助手"))
        head.addView(hcol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = GlassUi.dp(ctx, 12) })
        col.addView(head)
        col.addView(View(ctx), LinearLayout.LayoutParams(1, GlassUi.dp(ctx, 14)))

        // 资料卡
        val p = ProfileStore.get(ctx)
        val chip = GlassUi.liquidCard(ctx, LinearLayout.HORIZONTAL)
        chip.gravity = Gravity.CENTER_VERTICAL
        chip.addView(GlassUi.iconBadge(ctx, GlassUi.drawableId(ctx, "ic_me"), 2, 40))
        val ccol = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        ccol.addView(GlassUi.text(ctx, if (p.valid) p.gameId else "未完善资料", 15f, GlassUi.TEXT, true))
        ccol.addView(GlassUi.label(ctx, if (p.valid) "工号 ${p.workId}" else "去「我的」填写游戏ID + 工号"))
        chip.addView(ccol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = GlassUi.dp(ctx, 12) })
        chip.addView(trailingArrow(ctx))
        col.addView(chip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 16) })

        // 功能标签
        col.addView(GlassUi.label(ctx, "功  能").apply {
            setPadding(GlassUi.dp(ctx, 4), 0, 0, GlassUi.dp(ctx, 8))
            setTextColor(GlassUi.GOLD)
        })

        var i = 0
        for (m in ModuleRegistry.all(ctx)) {
            val card = clickableLiquidCard(ctx)
            card.gravity = Gravity.CENTER_VERTICAL
            card.addView(GlassUi.iconBadge(ctx, GlassUi.drawableId(ctx, iconName(m.id)), i + 1, 42))
            val col2 = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
            col2.addView(GlassUi.text(ctx, m.title, 15.5f, GlassUi.TEXT, true))
            if (m.subtitle.isNotEmpty()) col2.addView(GlassUi.label(ctx, m.subtitle))
            card.addView(col2, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = GlassUi.dp(ctx, 12) })
            card.addView(trailingArrow(ctx))
            card.setOnClickListener { m.open?.invoke(ctx) ?: m.openIntent?.let { ctx.startActivity(it(ctx)) } }
            col.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 10) })
            i++
        }
        sv.addView(col)
        return sv
    }

    /** 模块 id → 矢量图标资源名 */
    private fun iconName(id: String): String = when (id) {
        "codex" -> "ic_codex"
        "tavern" -> "ic_chat"
        "notice" -> "ic_notice"
        "replay" -> "ic_replay"
        "perm" -> "ic_perm"
        "update" -> "ic_update"
        "legacy" -> "ic_legacy"
        else -> "ic_more"
    }

    /** 右侧箭头（ic_back 旋转 180°） */
    private fun trailingArrow(ctx: Context): View =
        GlassUi.icon(ctx, GlassUi.drawableId(ctx, "ic_back"), 18, GlassUi.MUTED).apply { rotation = 180f }

    /** 可点击液态玻璃卡片：保留玻璃底 + 圆角水波纹 */
    private fun clickableLiquidCard(ctx: Context): LinearLayout {
        val card = GlassUi.liquidCard(ctx, LinearLayout.HORIZONTAL)
        val mask = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = GlassUi.dp(ctx, 22).toFloat()
            setColor(Color.WHITE)
        }
        card.background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), GlassUi.liquidCardBg(ctx, 20), mask)
        card.isClickable = true
        return card
    }

    override fun uiTree(): String {
        val c = ctx ?: return "[]"
        val arr = org.json.JSONArray()
        for (m in ModuleRegistry.all(c)) arr.put(org.json.JSONObject().put("id", "module:" + m.id).put("text", m.title))
        return arr.toString()
    }

    override fun click(id: String): Boolean {
        val c = ctx ?: return false
        val mid = id.removePrefix("module:")
        val m = ModuleRegistry.all(c).find { it.id == mid } ?: return false
        if (m.open != null) m.open.invoke(c) else m.openIntent?.let { c.startActivity(it(c)) }
        return true
    }
}
