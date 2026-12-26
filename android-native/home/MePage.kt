/* 我的 · 原生页面插件（CzrPage, route="me"）：账号资料（游戏ID+工号必填）/ 模块开关 / 插件 / 诊断（液态玻璃 v3） */
package com.czr.replay.home

import android.content.Context
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.Toast
import com.czr.replay.core.*

class MePage : CzrPage {
    override val route = "me"

    override fun createView(ctx: Context): View {
        val sv = ScrollView(ctx)
        sv.setBackground(GlassUi.liquidPageBg(ctx))
        sv.isVerticalScrollBarEnabled = false
        val col = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 26), GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 24))
        }
        val p = ProfileStore.get(ctx)
        // 头像 + 名字
        val head = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(GlassUi.iconBadge(ctx, GlassUi.drawableId(ctx, "ic_me"), 1, 58))
        val hc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        hc.addView(GlassUi.h1(ctx, if (p.valid) p.gameId else "我的"))
        hc.addView(GlassUi.label(ctx, if (p.valid) "工号 ${p.workId}" else "完善游戏ID 与 工号"))
        head.addView(hc, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { leftMargin = GlassUi.dp(ctx, 14) })
        col.addView(head)
        col.addView(View(ctx), LinearLayout.LayoutParams(1, GlassUi.dp(ctx, 14)))

        // 账号资料
        val card = GlassUi.liquidCard(ctx)
        card.addView(sectionLabel(ctx, "账号资料（必填）"))
        val edId = GlassUi.input(ctx, "游戏 ID（昵称）", p.gameId)
        val edWork = GlassUi.input(ctx, "工号", p.workId)
        card.addView(edId, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        card.addView(edWork, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        val tip = GlassUi.text(ctx, "", 12f, 0xFFFF6B6B.toInt()).apply { setPadding(0, GlassUi.dp(ctx, 6), 0, 0) }
        card.addView(tip)
        card.addView(GlassUi.glassButton(ctx, "保存资料", primary = true) {
            if (ProfileStore.save(ctx, edId.text.toString(), edWork.text.toString())) {
                tip.setTextColor(GlassUi.PRIMARY); tip.text = "已保存 ✨"
            } else tip.text = "游戏 ID 和工号都必须填写"
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 10) })
        col.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 12) })

        // 设置
        val set = GlassUi.liquidCard(ctx)
        set.addView(sectionLabel(ctx, "设置"))
        set.addView(GlassUi.glassButton(ctx, "清除缓存") {
            val n = AppInfo.clearCache(ctx)
            Toast.makeText(ctx, "已清理缓存 " + (n / 1024) + " KB", Toast.LENGTH_SHORT).show()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        set.addView(GlassUi.glassButton(ctx, "关于 · 版本") {
            Toast.makeText(ctx, "浮光超自然工具箱 · " + AppInfo.version(ctx), Toast.LENGTH_SHORT).show()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        col.addView(set, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 12) })

        // 模块开关
        val modCard = GlassUi.liquidCard(ctx)
        modCard.addView(sectionLabel(ctx, "功能模块（可拆装）"))
        for (m in ModuleRegistry.allRaw()) modCard.addView(switchRow(ctx, m.title, m.enabled) { on -> ModuleRegistry.setEnabled(ctx, m.id, on) })
        col.addView(modCard, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 12) })

        // 插件
        val plugCard = GlassUi.liquidCard(ctx)
        plugCard.addView(sectionLabel(ctx, "插件"))
        val plugs = PluginHost.list(ctx)
        if (plugs.isEmpty()) plugCard.addView(GlassUi.text(ctx, "暂无插件", 13f, GlassUi.MUTED))
        for (pl in plugs) plugCard.addView(switchRow(ctx, pl.name + " · " + pl.type + " → " + pl.target, pl.enabled) { on ->
            PluginHost.setEnabled(ctx, pl.id, on); PluginHost.apply(ctx)
        })
        col.addView(plugCard, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = GlassUi.dp(ctx, 12) })

        // 诊断
        val diag = GlassUi.liquidCard(ctx)
        diag.addView(sectionLabel(ctx, "诊断"))
        diag.addView(GlassUi.glassButton(ctx, "查看 / 清空崩溃日志") {
            val s = CrashLog.read(ctx)
            Toast.makeText(ctx, if (s.isEmpty()) "暂无崩溃日志" else "日志 " + s.length + " 字符，已清空", Toast.LENGTH_SHORT).show()
            if (s.isNotEmpty()) CrashLog.clear(ctx)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = GlassUi.dp(ctx, 8) })
        col.addView(diag)

        sv.addView(col)
        return sv
    }

    /** 卡片小标题 */
    private fun sectionLabel(ctx: Context, s: String) =
        GlassUi.label(ctx, s).apply { setTextColor(GlassUi.GOLD) }

    private fun switchRow(ctx: Context, label: String, checked: Boolean, onChange: (Boolean) -> Unit): LinearLayout {
        val row = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, GlassUi.dp(ctx, 6), 0, GlassUi.dp(ctx, 6)) }
        row.addView(GlassUi.text(ctx, label, 13.5f, GlassUi.TEXT), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val sw = Switch(ctx).apply {
            isChecked = checked
            thumbTintList = android.content.res.ColorStateList.valueOf(if (checked) GlassUi.PRIMARY else 0xFF6B7684.toInt())
            trackTintList = android.content.res.ColorStateList.valueOf(if (checked) 0x5507C160 else 0x33FFFFFF)
        }
        sw.setOnCheckedChangeListener { _, on ->
            sw.thumbTintList = android.content.res.ColorStateList.valueOf(if (on) GlassUi.PRIMARY else 0xFF6B7684.toInt())
            sw.trackTintList = android.content.res.ColorStateList.valueOf(if (on) 0x5507C160 else 0x33FFFFFF)
            onChange(on)
        }
        row.addView(sw)
        return row
    }
}
