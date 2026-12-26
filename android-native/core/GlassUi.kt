/* ============================================================================
 * 原生 UI 设计系统（Glass v2）
 * 主题：深空蓝黑渐变背景 + 金 (#F0CF94) / 微信绿 (#07C160) 双强调色
 *   · 背景：BG 顶 → BG_DEEP 底；卡片：玻璃 #1D2836→#141C28 + 1dp 白 15% 描边 + 18dp 圆角
 *   · 按钮：主按钮 绿渐变 (#2FD67F→#07C160)，次按钮 玻璃灰；统一 Ripple 按压
 *   · 图标徽章：圆角方块渐变底（金/绿/蓝/紫/橙 循环）
 *   · 输入框：圆角 12dp 深底 + 聚焦描边色
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.text.InputType
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

object GlassUi {
    var BG = 0xFF0A1119.toInt()
    var BG_TOP = 0xFF0E1A28.toInt()
    var BG_DEEP = 0xFF04080E.toInt()
    var GLASS = 0xE01B2534.toInt()
    var GLASS_TOP = 0xFF212D3E.toInt()
    var GLASS_BOT = 0xFF141D2A.toInt()
    var STROKE = 0x28FFFFFF
    var PRIMARY = 0xFF07C160.toInt()
    var GOLD = 0xFFF0CF94.toInt()
    var TEXT = 0xFFEAF0F7.toInt()
    var MUTED = 0xFF8B95A5.toInt()
    var DIM = 0xFF5A6675.toInt()

    fun dp(ctx: Context, v: Int): Int = (v * ctx.resources.displayMetrics.density + 0.5f).toInt()

    /** 页面背景（竖向渐变） */
    fun pageBg(ctx: Context): GradientDrawable =
        GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(BG_TOP, BG_DEEP))

    /** 玻璃卡片底（上亮下暗 + 细描边 + 圆角）；primary=true 为绿色胶囊（标签/徽章用） */
    fun glassBg(radiusDp: Int = 18, primary: Boolean = false, top: Int = GLASS_TOP, bot: Int = GLASS_BOT, stroke: Int = STROKE): GradientDrawable {
        val t = if (primary) 0xFF1FBE6E.toInt() else top
        val b = if (primary) 0xFF0E8B4A.toInt() else bot
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(t, b))
        g.cornerRadius = radiusDp * 3f
        g.setStroke(2, if (primary) 0x55FFFFFF else stroke)
        return g
    }

    /** 玻璃感按钮（主按钮=绿渐变；普通=玻璃灰） */
    fun button(ctx: Context, text: String, primary: Boolean = false, onClick: () -> Unit): Button {
        val b = Button(ctx)
        b.text = text
        b.isAllCaps = false
        b.textSize = 14f
        b.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        b.setTextColor(if (primary) Color.WHITE else TEXT)
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            if (primary) intArrayOf(0xFF35DA86.toInt(), PRIMARY) else intArrayOf(0x33FFFFFF, 0x1AFFFFFF))
        g.cornerRadius = dp(ctx, 14).toFloat()
        g.setStroke(dp(ctx, 1), if (primary) 0x55FFFFFF else 0x2FFFFFFF)
        b.background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), g, null)
        b.minHeight = dp(ctx, 46)
        b.setPadding(dp(ctx, 18), 0, dp(ctx, 18), 0)
        b.setStateListAnimator(null)
        b.setOnClickListener { onClick() }
        return b
    }

    /** 玻璃卡片容器 */
    fun card(ctx: Context, orientation: Int = LinearLayout.VERTICAL): LinearLayout {
        val l = LinearLayout(ctx)
        l.orientation = orientation
        l.background = glassBg(18)
        l.setPadding(dp(ctx, 16), dp(ctx, 14), dp(ctx, 16), dp(ctx, 14))
        l.elevation = dp(ctx, 2).toFloat()
        return l
    }

    /** 图标徽章：圆角方块渐变底 + 字符（按序号轮换 金/绿/蓝/紫/橙） */
    fun badge(ctx: Context, icon: String, idx: Int = 0, sizeDp: Int = 44): TextView {
        val pairs = arrayOf(
            intArrayOf(0xFFF7DB9A.toInt(), 0xFFC99A52.toInt()),   // 金
            intArrayOf(0xFF4AE08F.toInt(), 0xFF07A653.toInt()),   // 绿
            intArrayOf(0xFF6FB8FF.toInt(), 0xFF2A72D6.toInt()),   // 蓝
            intArrayOf(0xFFC0A4FF.toInt(), 0xFF7A55D8.toInt()),   // 紫
            intArrayOf(0xFFFFB27A.toInt(), 0xFFE0703A.toInt())    // 橙
        )
        val p = pairs[((idx % pairs.size) + pairs.size) % pairs.size]
        val g = GradientDrawable(GradientDrawable.Orientation.TL_BR, p)
        g.cornerRadius = dp(ctx, sizeDp / 3).toFloat()
        g.setStroke(dp(ctx, 1), 0x40FFFFFF)
        val tv = TextView(ctx)
        tv.text = icon
        tv.gravity = Gravity.CENTER
        tv.textSize = (sizeDp * 0.42f)
        tv.setTextColor(0xFF11161E.toInt())
        tv.typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        tv.background = g
        tv.layoutParams = LinearLayout.LayoutParams(dp(ctx, sizeDp), dp(ctx, sizeDp))
        return tv
    }

    /** 标题文本 */
    fun text(ctx: Context, s: String, sizeSp: Float = 14f, color: Int = TEXT, bold: Boolean = false): TextView {
        val t = TextView(ctx)
        t.text = s; t.textSize = sizeSp; t.setTextColor(color)
        if (bold) t.typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
        return t
    }

    /** 大标题（20sp 加粗 白） */
    fun h1(ctx: Context, s: String): TextView = text(ctx, s, 21f, 0xFFF5F0E4.toInt(), true)

    /** 小标签（11sp 灰，字距感） */
    fun label(ctx: Context, s: String): TextView = text(ctx, s, 11f, MUTED, false)

    /** 圆角输入框 */
    fun input(ctx: Context, hint: String, value: String = "", numeric: Boolean = false): EditText {
        val e = EditText(ctx)
        e.hint = hint
        if (value.isNotEmpty()) e.setText(value)
        e.textSize = 14f
        e.setTextColor(TEXT)
        e.setHintTextColor(DIM)
        e.setSingleLine(true)
        if (numeric) e.inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFF1C2839.toInt(), 0xFF141E2C.toInt()))
        g.cornerRadius = dp(ctx, 12).toFloat()
        g.setStroke(dp(ctx, 1), 0x30FFFFFF)
        e.background = g
        e.setPadding(dp(ctx, 12), dp(ctx, 10), dp(ctx, 12), dp(ctx, 10))
        return e
    }

    // ===================== Liquid Glass v3（液态玻璃） =====================
    /** 液态玻璃页面背景：深蓝渐变 + 两团青/金光斑 */
    fun liquidPageBg(ctx: Context): android.graphics.drawable.LayerDrawable {
        val base = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFF0B1726.toInt(), 0xFF071220.toInt(), 0xFF040A12.toInt()))
        val glow1 = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(0x3322D3EE, 0x00000000)).apply {
            gradientType = GradientDrawable.RADIAL_GRADIENT; gradientRadius = dp(ctx, 320).toFloat()
        }
        val glow2 = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(0x26F0CF94, 0x00000000)).apply {
            gradientType = GradientDrawable.RADIAL_GRADIENT; gradientRadius = dp(ctx, 280).toFloat()
        }
        val ld = LayerDrawable(arrayOf(base, glow1, glow2))
        return ld
    }

    /** 液态玻璃卡片底：上缘高光 + 磨砂渐变 + 1dp 亮边（双层描边） */
    fun liquidCardBg(ctx: Context, radiusDp: Int = 20): android.graphics.drawable.LayerDrawable {
        val outer = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = (radiusDp + 1) * 3f
            setColor(0x00000000)
            setStroke(2, 0x40FFFFFF.toInt())
        }
        val inner = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xF22A3A50.toInt(), 0xE61C2A3C.toInt(), 0xF0162232.toInt())).apply {
            cornerRadius = radiusDp * 3f
            setStroke(2, 0x22FFFFFF.toInt())
        }
        return LayerDrawable(arrayOf(outer, inner))
    }

    /** 液态玻璃卡片容器 */
    fun liquidCard(ctx: Context, orientation: Int = LinearLayout.VERTICAL): LinearLayout {
        val l = LinearLayout(ctx)
        l.orientation = orientation
        l.background = liquidCardBg(ctx, 20)
        l.setPadding(dp(ctx, 16), dp(ctx, 14), dp(ctx, 16), dp(ctx, 14))
        l.elevation = dp(ctx, 3).toFloat()
        return l
    }

    /** 按资源名解析 drawable id（图标用，避免编译期直接依赖 R） */
    fun drawableId(ctx: Context, name: String): Int =
        ctx.resources.getIdentifier(name, "drawable", ctx.packageName)

    /** 矢量图标（res/drawable/ic_*.xml），带颜色与尺寸 */
    fun icon(ctx: Context, resId: Int, sizeDp: Int = 22, tint: Int = TEXT): android.widget.ImageView {
        val iv = android.widget.ImageView(ctx)
        iv.setImageResource(resId)
        iv.setColorFilter(tint)
        iv.layoutParams = LinearLayout.LayoutParams(dp(ctx, sizeDp), dp(ctx, sizeDp))
        return iv
    }

    /** 图标徽章（液态玻璃渐变底 + 矢量图标） */
    fun iconBadge(ctx: Context, resId: Int, idx: Int = 0, sizeDp: Int = 44): android.widget.FrameLayout {
        val pairs = arrayOf(
            intArrayOf(0xFFF7DB9A.toInt(), 0xFFC99A52.toInt()),
            intArrayOf(0xFF4AE08F.toInt(), 0xFF07A653.toInt()),
            intArrayOf(0xFF6FB8FF.toInt(), 0xFF2A72D6.toInt()),
            intArrayOf(0xFFC0A4FF.toInt(), 0xFF7A55D8.toInt()),
            intArrayOf(0xFFFFB27A.toInt(), 0xFFE0703A.toInt())
        )
        val p = pairs[((idx % pairs.size) + pairs.size) % pairs.size]
        val g = GradientDrawable(GradientDrawable.Orientation.TL_BR, p)
        g.cornerRadius = dp(ctx, sizeDp / 3).toFloat()
        g.setStroke(dp(ctx, 1), 0x50FFFFFF)
        val box = android.widget.FrameLayout(ctx)
        box.background = g
        box.layoutParams = LinearLayout.LayoutParams(dp(ctx, sizeDp), dp(ctx, sizeDp))
        val iv = android.widget.ImageView(ctx)
        iv.setImageResource(resId)
        iv.setColorFilter(0xFF0E1520.toInt())
        box.addView(iv, android.widget.FrameLayout.LayoutParams(dp(ctx, (sizeDp * 0.5f).toInt()), dp(ctx, (sizeDp * 0.5f).toInt())).apply { gravity = Gravity.CENTER })
        return box
    }

    /** 玻璃主/次按钮（液态玻璃描边 + 高光渐变） */
    fun glassButton(ctx: Context, text: String, primary: Boolean = false, onClick: () -> Unit): Button {
        val b = Button(ctx)
        b.text = text
        b.isAllCaps = false
        b.textSize = 14f
        b.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        b.setTextColor(if (primary) Color.WHITE else TEXT)
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, if (primary) intArrayOf(0xFF3BE08F.toInt(), 0xFF07B25A.toInt()) else intArrayOf(0x40FFFFFF, 0x1AFFFFFF))
        g.cornerRadius = dp(ctx, 16).toFloat()
        g.setStroke(dp(ctx, 1), if (primary) 0x66FFFFFF else 0x3AFFFFFF)
        b.background = RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), g, null)
        b.minHeight = dp(ctx, 48)
        b.setStateListAnimator(null)
        b.setOnClickListener { onClick() }
        return b
    }

}
