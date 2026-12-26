/* ============================================================================
 * 酒馆 · 原生主界面（液态玻璃 Liquid Glass）—— 底部 Tab：聊天 / 朋友圈 / 我
 * 只用 android.* 原生控件（不依赖 AndroidX）；数据读写走 TavernStore
 * 视觉：GlassUi.liquidPageBg 深蓝渐变 + 液态玻璃卡片 / 亮边 / 高光圆角
 * ========================================================================== */
package com.czr.replay.tavern

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.text.TextUtils
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.czr.replay.core.GlassUi
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/** 一个角色（来自 assets/3d/data/native/roles.json，缺失时用 1..19 占位） */
data class TvRole(val id: String, val name: String, val emoji: String = "", val icon: String = "")

/** 一条朋友圈动态 */
internal data class MomentItem(val who: String, val text: String, val t: Long)

/**
 * 角色表读取：兼容多种 roles.json 结构
 *  - 数组：[{id,name,emoji,icon}, ...] 或 [["名字", ...], ...]
 *  - 对象：{"1": {name,...}, ...} 或 {"roles": {...}}
 * 读不到（文件还没生成/格式不对）就退回占位角色 1..19
 */
internal object TvRoles {
    private var cache: List<TvRole>? = null

    fun load(ctx: Context): List<TvRole> {
        cache?.let { return it }
        val fromFile = tryLoad(ctx)
        val list = if (fromFile.isNotEmpty()) fromFile else fallback()
        cache = list
        return list
    }

    fun find(ctx: Context, id: String): TvRole? = load(ctx).firstOrNull { it.id == id }

    fun nameOf(ctx: Context, id: String): String = find(ctx, id)?.name ?: "角色$id"

    fun emojiOf(ctx: Context, id: String): String {
        val e = find(ctx, id)?.emoji.orEmpty()
        return e.ifEmpty { defaultEmoji(id) }
    }

    /** 用 id 的哈希稳定挑一个 emoji，保证每次打开一样 */
    fun defaultEmoji(id: String): String {
        val arr = arrayOf("🦊", "🐰", "🐼", "🐸", "🦉", "🐱", "🐶", "🐹", "🐨", "🐯", "🐮", "🐷", "🐵", "🐧", "🦄", "🐙", "🦋", "🐢", "🐳")
        val idx = (id.hashCode() and 0x7fffffff) % arr.size
        return arr[idx]
    }

    private fun fallback(): List<TvRole> = (1..19).map { i ->
        val id = i.toString()
        TvRole(id, "角色$id", defaultEmoji(id))
    }

    private fun tryLoad(ctx: Context): List<TvRole> {
        return try {
            val text = ctx.assets.open("3d/data/native/roles.json")
                .bufferedReader(Charsets.UTF_8).use { it.readText() }
            parse(text)
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun firstNonEmpty(o: JSONObject, vararg keys: String): String {
        for (k in keys) {
            val v = o.optString(k, "")
            if (v.isNotEmpty()) return v
        }
        return ""
    }

    private fun pickObj(o: JSONObject, fallbackId: String): TvRole? {
        val id = firstNonEmpty(o, "id", "roleId", "key", "rid").ifEmpty { fallbackId }
        if (id.isEmpty()) return null
        val name = firstNonEmpty(o, "name", "title", "nick", "nickName", "label", "displayName")
            .ifEmpty { "角色$id" }
        var emoji = firstNonEmpty(o, "emoji", "face", "avatarText")
        var icon = firstNonEmpty(o, "icon", "avatar", "img", "image", "pic", "iconUrl", "src")
        when {
            icon.startsWith("data:") -> { emoji = icon; icon = "" }
            icon.startsWith("http://") || icon.startsWith("https://") -> { icon = "" }
            icon.isNotEmpty() && (icon.contains("/") || icon.contains(".")) -> {
                // 当作 assets 内图片路径
                icon = icon.removePrefix("assets/").removePrefix("./").removePrefix("/")
            }
            icon.isNotEmpty() -> { if (emoji.isEmpty()) emoji = icon; icon = "" }
        }
        if (emoji.isEmpty()) emoji = defaultEmoji(id)
        return TvRole(id, name, emoji, icon)
    }

    private fun parse(text: String): List<TvRole> {
        val out = ArrayList<TvRole>()
        val root = try { JSONTokener(text).nextValue() } catch (_: Exception) { return out }
        when (root) {
            is JSONArray -> parseArray(root, out)
            is JSONObject -> {
                // 结构兼容：{"roles":[...]}、{"roles":{...}}、直接 {"1":{...}}
                val arrRoles = root.optJSONArray("roles")
                if (arrRoles != null) {
                    parseArray(arrRoles, out)
                    return out
                }
                val box = root.optJSONObject("roles") ?: root
                val keys = box.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    when (val v = box.opt(k)) {
                        is JSONObject -> pickObj(v, k)?.let { out.add(it) }
                        is JSONArray -> {
                            val nm = v.optString(0, "").ifEmpty { "角色$k" }
                            out.add(TvRole(k, nm, defaultEmoji(k)))
                        }
                        is String -> out.add(TvRole(k, v.ifEmpty { "角色$k" }, defaultEmoji(k)))
                    }
                }
            }
        }
        return out
    }

    /** 解析数组形态的角色表（每个元素可能是对象 / [名字, ...] / 字符串） */
    private fun parseArray(arr: JSONArray, out: MutableList<TvRole>) {
        for (i in 0 until arr.length()) {
            val id = (i + 1).toString()
            when (val v = arr.opt(i)) {
                is JSONObject -> pickObj(v, id)?.let { out.add(it) }
                is JSONArray -> {
                    val nm = v.optString(0, "").ifEmpty { "角色$id" }
                    out.add(TvRole(id, nm, defaultEmoji(id)))
                }
                is String -> out.add(TvRole(id, v.ifEmpty { "角色$id" }, defaultEmoji(id)))
            }
        }
    }
}

/** 原生 UI 小工具：颜色 / 圆角 / 头像 / 通用控件（全部代码里写死，不依赖 XML） */
internal object TvUi {
    // ---- 液态玻璃配色（与 GlassUi 保持一致） ----
    const val BG = 0xFF0B1726.toInt()
    const val CARD = 0xFF1E2B3C.toInt()        // 玻璃卡片 / 对方气泡
    const val CARD2 = 0xFF2A3A50.toInt()       // 次级玻璃
    const val GREEN = 0xFF07C160.toInt()       // 微信绿
    const val TEXT = 0xFFEAF0F7.toInt()        // 主文字
    const val SUB = 0xFF8B95A5.toInt()         // 次要文字
    const val MUTED = 0xFF8B95A5.toInt()       // 次要文字（别名）
    const val LINE = 0x14FFFFFF                // 更淡的分隔线
    const val RED = 0xFFFF5A5F.toInt()         // 未读红点
    const val RED1 = 0xFFFF6B5A.toInt()        // 红包渐变 1
    const val RED2 = 0xFFE03A2C.toInt()        // 红包渐变 2
    const val LINK = 0xFF9CC9FF.toInt()        // 朋友圈昵称蓝
    const val BAR = 0xCC122033.toInt()         // 顶栏 / 底栏（半透明）
    const val PRESS = 0x1FFFFFFF               // 按压态
    const val DARK_TEXT = 0xFF0F1A12.toInt()   // 绿色气泡上的字（保留）
    const val GOLD = 0xFFF0CF94.toInt()        // 金

    const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
    const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

    /** 头像位图缓存：roles.json 里的图标是 base64 大图，切页时不用反复解码 */
    private val bmpCache = android.util.LruCache<String, Bitmap>(64)

    private fun cachedBitmap(key: String, loader: () -> Bitmap?): Bitmap? {
        bmpCache.get(key)?.let { return it }
        val bmp = try { loader() } catch (_: Exception) { null } ?: return null
        bmpCache.put(key, bmp)
        return bmp
    }

    fun dp(ctx: Context, v: Int): Int = (v * ctx.resources.displayMetrics.density + 0.5f).toInt()

    /** 纯色圆角背景 */
    fun round(ctx: Context, color: Int, radiusDp: Int): GradientDrawable =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(ctx, radiusDp).toFloat()
        }

    /** 带描边的圆角背景 */
    fun roundStroke(ctx: Context, fill: Int, stroke: Int, radiusDp: Int, strokeDp: Int = 1): GradientDrawable =
        GradientDrawable().apply {
            setColor(fill)
            cornerRadius = dp(ctx, radiusDp).toFloat()
            setStroke(dp(ctx, strokeDp), stroke)
        }

    /** 横向渐变圆角背景（保留给旧逻辑用） */
    fun gradient(ctx: Context, colors: IntArray, radiusDp: Int): GradientDrawable =
        GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, colors).apply {
            cornerRadius = dp(ctx, radiusDp).toFloat()
        }

    /** 圆形（未读红点） */
    fun oval(ctx: Context, color: Int): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(color)
        }

    /** 按压态背景 */
    fun pressBg(ctx: Context, normal: Int, pressed: Int = PRESS): StateListDrawable =
        StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_pressed), ColorDrawable(pressed))
            addState(intArrayOf(), ColorDrawable(normal))
        }

    fun tv(ctx: Context, text: String, sizeSp: Float, color: Int, bold: Boolean = false): TextView =
        TextView(ctx).apply {
            this.text = text
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            setTextColor(color)
            if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            includeFontPadding = false
        }

    /** 绿色圆角按钮（用 TextView 画，保留给旧逻辑用） */
    fun button(ctx: Context, label: String, bg: Int, fg: Int, radiusDp: Int = 6, sizeSp: Float = 15f): TextView =
        tv(ctx, label, sizeSp, fg, true).apply {
            gravity = Gravity.CENTER
            setBackground(round(ctx, bg, radiusDp))
            setPadding(dp(ctx, 16), dp(ctx, 9), dp(ctx, 16), dp(ctx, 9))
            isClickable = true
            isFocusable = true
        }

    /** 1px 分割线，可带左侧缩进（液态玻璃下更淡） */
    fun divider(ctx: Context, leftMarginDp: Int = 0): View =
        View(ctx).apply {
            setBackgroundColor(LINE)
            layoutParams = LinearLayout.LayoutParams(MATCH, dp(ctx, 1)).apply {
                leftMargin = dp(ctx, leftMarginDp)
            }
        }

    /** data:image/...;base64,xxx → Bitmap */
    fun decodeDataUrl(s: String): Bitmap? {
        return try {
            val idx = s.indexOf(',')
            if (idx < 0) return null
            val bytes = Base64.decode(s.substring(idx + 1), Base64.DEFAULT)
            if (bytes.isEmpty()) null else BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (_: Exception) {
            null
        }
    }

    // ---------------- 液态玻璃辅助 ----------------

    /** 资源里找矢量图标（R 类编译时不可用，走 getIdentifier） */
    fun iconRes(ctx: Context, name: String): Int =
        ctx.resources.getIdentifier(name, "drawable", ctx.packageName)

    /** 矢量图标（带缺失兜底：找不到资源时给空 ImageView） */
    fun vectorIcon(ctx: Context, name: String, sizeDp: Int = 22, tint: Int = TEXT): ImageView {
        val iv = ImageView(ctx)
        val id = iconRes(ctx, name)
        if (id != 0) iv.setImageResource(id)
        iv.setColorFilter(tint)
        iv.layoutParams = LinearLayout.LayoutParams(dp(ctx, sizeDp), dp(ctx, sizeDp))
        return iv
    }

    fun ripple(content: Drawable?, color: Int = 0x40FFFFFF): RippleDrawable =
        RippleDrawable(ColorStateList.valueOf(color), content, null)

    /** 按压时轻微缩一下（0.98），松开/取消回弹 */
    fun pressFx(v: View) {
        v.setOnTouchListener { view, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN ->
                    view.animate().scaleX(0.98f).scaleY(0.98f).setDuration(90).start()
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                    view.animate().scaleX(1f).scaleY(1f).setDuration(120).start()
            }
            false
        }
    }

    private val badgePairs = arrayOf(
        intArrayOf(0xFFF7DB9A.toInt(), 0xFFC99A52.toInt()),   // 金
        intArrayOf(0xFF4AE08F.toInt(), 0xFF07A653.toInt()),   // 绿
        intArrayOf(0xFF6FB8FF.toInt(), 0xFF2A72D6.toInt()),   // 蓝
        intArrayOf(0xFFC0A4FF.toInt(), 0xFF7A55D8.toInt()),   // 紫
        intArrayOf(0xFFFFB27A.toInt(), 0xFFE0703A.toInt())    // 橙
    )

    /** 头像徽章渐变底（与 GlassUi.iconBadge 同一套配色） */
    fun badgeBg(ctx: Context, radiusDp: Int, seed: Int): GradientDrawable {
        val p = badgePairs[((seed % badgePairs.size) + badgePairs.size) % badgePairs.size]
        return GradientDrawable(GradientDrawable.Orientation.TL_BR, p).apply {
            cornerRadius = dp(ctx, radiusDp).toFloat()
            setStroke(dp(ctx, 1), 0x50FFFFFF)
        }
    }

    /** 未读红点：红色圆点 + 白亮边 */
    fun unreadDot(ctx: Context): Drawable =
        GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(RED)
            setStroke(dp(ctx, 1), 0x80FFFFFF.toInt())
        }

    /**
     * 头像：dataURL → ImageView；assets 图片路径 → ImageView；其余当 emoji/文字画在圆角渐变徽章上
     */
    fun avatar(ctx: Context, text: String, icon: String, sizeDp: Int, radiusDp: Int, idx: Int = 0): View {
        val size = dp(ctx, sizeDp)
        val raw = text.trim()

        if (raw.startsWith("data:image")) {
            cachedBitmap("d:${raw.length}:${raw.hashCode()}") { decodeDataUrl(raw) }?.let { bmp ->
                return ImageView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(size, size)
                    scaleType = ImageView.ScaleType.CENTER_CROP
                    setImageBitmap(bmp)
                    background = roundStroke(ctx, CARD2, 0x40FFFFFF, radiusDp)
                    clipToOutline = true
                    setPadding(1, 1, 1, 1)
                }
            }
        }
        if (icon.isNotEmpty() && !icon.startsWith("http")) {
            cachedBitmap("a:$icon") {
                ctx.assets.open(icon).use { ins -> BitmapFactory.decodeStream(ins) }
            }?.let { bmp ->
                return ImageView(ctx).apply {
                    layoutParams = LinearLayout.LayoutParams(size, size)
                    scaleType = ImageView.ScaleType.CENTER_CROP
                    setImageBitmap(bmp)
                    background = roundStroke(ctx, CARD2, 0x40FFFFFF, radiusDp)
                    clipToOutline = true
                    setPadding(1, 1, 1, 1)
                }
            }
        }

        val ch = raw.ifEmpty { "？" }
        val seed = if (idx != 0) idx else ch.hashCode()
        return TextView(ctx).apply {
            layoutParams = LinearLayout.LayoutParams(size, size)
            this.text = ch
            gravity = Gravity.CENTER
            val sp = if (ch.length <= 3) sizeDp * 0.46f else sizeDp * 0.30f
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp.coerceAtLeast(11f))
            setTextColor(0xFF11161E.toInt())
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            setBackground(badgeBg(ctx, radiusDp, seed))
            includeFontPadding = false
            maxLines = 1
        }
    }

    /** 统一输入框样式（保留给旧逻辑用；液态玻璃页面优先 GlassUi.input） */
    fun editBox(ctx: Context, hint: String, value: String, multiline: Boolean, numeric: Boolean = false): EditText =
        EditText(ctx).apply {
            this.hint = hint
            setHintTextColor(SUB)
            setTextColor(TEXT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setBackground(round(ctx, CARD, 10))
            setPadding(dp(ctx, 12), dp(ctx, 10), dp(ctx, 12), dp(ctx, 10))
            includeFontPadding = false
            if (value.isNotEmpty()) setText(value)
            when {
                multiline -> {
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
                    gravity = Gravity.TOP or Gravity.START
                    minHeight = dp(ctx, 84)
                }
                numeric -> {
                    inputType = InputType.TYPE_CLASS_NUMBER
                    setSingleLine(true)
                }
                else -> {
                    inputType = InputType.TYPE_CLASS_TEXT
                    setSingleLine(true)
                }
            }
        }

    /** 液态玻璃多行/单行输入框（样式与 GlassUi.input 一致） */
    fun glassEdit(ctx: Context, hint: String, value: String = "", multiline: Boolean = false): EditText {
        val e = EditText(ctx)
        e.hint = hint
        if (value.isNotEmpty()) e.setText(value)
        e.textSize = 14f
        e.setTextColor(GlassUi.TEXT)
        e.setHintTextColor(GlassUi.DIM)
        e.includeFontPadding = false
        if (multiline) {
            e.setSingleLine(false)
            e.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            e.gravity = Gravity.TOP or Gravity.START
            e.minLines = 3
            e.maxLines = 8
            e.setLineSpacing(0f, 1.2f)
        } else {
            e.setSingleLine(true)
            e.inputType = InputType.TYPE_CLASS_TEXT
        }
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFF1C2839.toInt(), 0xFF141E2C.toInt()))
        g.cornerRadius = dp(ctx, 12).toFloat()
        g.setStroke(dp(ctx, 1), 0x30FFFFFF)
        e.background = g
        e.setPadding(dp(ctx, 12), dp(ctx, 10), dp(ctx, 12), dp(ctx, 10))
        return e
    }

    /** 头部右侧小药丸（角色数等） */
    fun countPill(ctx: Context, text: String): TextView =
        tv(ctx, text, 11f, SUB).apply {
            gravity = Gravity.CENTER
            val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0x33FFFFFF, 0x14FFFFFF))
            g.cornerRadius = dp(ctx, 12).toFloat()
            g.setStroke(dp(ctx, 1), 0x30FFFFFF)
            setBackground(g)
            setPadding(dp(ctx, 10), dp(ctx, 4), dp(ctx, 10), dp(ctx, 4))
        }

    /** 底部 Tab 选中态：绿色半透明药丸 + 亮边；未选中为水波按压态 */
    fun tabPillBg(ctx: Context, selected: Boolean): Drawable {
        val r = dp(ctx, 20).toFloat()
        if (!selected) {
            val mask = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = r
            }
            return RippleDrawable(ColorStateList.valueOf(0x26FFFFFF), ColorDrawable(Color.TRANSPARENT), mask)
        }
        val outer = GradientDrawable().apply {
            cornerRadius = dp(ctx, 21).toFloat()
            setColor(Color.TRANSPARENT)
            setStroke(dp(ctx, 1), 0x9935DA86.toInt())
        }
        val inner = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0x4D35DA86.toInt(), 0x2607B25A.toInt())
        ).apply {
            cornerRadius = r
            setStroke(dp(ctx, 1), 0x33FFFFFF)
        }
        return RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), LayerDrawable(arrayOf(outer, inner)), null)
    }

    /** emoji 头像候选：圆角方块玻璃（选中 = 绿渐变 + 亮边） */
    fun emojiChipBg(ctx: Context, selected: Boolean): Drawable {
        val r = dp(ctx, 14).toFloat()
        val inner = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            if (selected) intArrayOf(0x5535DA86.toInt(), 0x3307B25A.toInt())
            else intArrayOf(0x38FFFFFF, 0x14FFFFFF)
        ).apply {
            cornerRadius = r
        }
        if (selected) {
            val outer = GradientDrawable().apply {
                cornerRadius = dp(ctx, 15).toFloat()
                setColor(Color.TRANSPARENT)
                setStroke(dp(ctx, 2), 0xCC7CFFB2.toInt())
            }
            return LayerDrawable(arrayOf(outer, inner))
        }
        inner.setStroke(dp(ctx, 1), 0x40FFFFFF)
        return inner
    }

    /** 圆角胶囊玻璃按钮（快捷互动条用） */
    fun glassPill(ctx: Context, label: String, sizeSp: Float = 13f, onClick: () -> Unit): TextView {
        val r = dp(ctx, 20).toFloat()
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0x40FFFFFF, 0x1AFFFFFF))
        g.cornerRadius = r
        g.setStroke(dp(ctx, 1), 0x40FFFFFF)
        val mask = GradientDrawable().apply {
            setColor(Color.WHITE)
            cornerRadius = r
        }
        val pill = tv(ctx, label, sizeSp, TEXT, true).apply {
            gravity = Gravity.CENTER
            background = RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), g, mask)
            setPadding(dp(ctx, 16), dp(ctx, 8), dp(ctx, 16), dp(ctx, 8))
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
        }
        pressFx(pill)
        return pill
    }

    // ---------------- 聊天页液态玻璃专用底 ----------------

    /** 聊天气泡底：对方 = 玻璃深色 #1E2B3C~ + 亮边 + 上左小圆角；自己 = 微信绿渐变 + 白高光边 */
    fun bubbleBg(ctx: Context, isMe: Boolean): Drawable {
        val r = dp(ctx, 18).toFloat()
        val rs = dp(ctx, 6).toFloat()
        val g = if (isMe) GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xFF35DA86.toInt(), 0xFF07B25A.toInt())
        ) else GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xFF2B3D54.toInt(), 0xFF1B2839.toInt())
        )
        g.cornerRadii = if (isMe) floatArrayOf(r, r, rs, rs, r, r, r, r)
        else floatArrayOf(rs, rs, r, r, r, r, r, r)
        g.setStroke(dp(ctx, 1), if (isMe) 0xA6FFFFFF.toInt() else 0x3DFFFFFF)
        return g
    }

    /** 红包卡片底：红渐变 #FF6B5A→#E03A2C + 白边 + 高光；已领灰化 */
    fun redPacketBg(ctx: Context, opened: Boolean): Drawable {
        val r = dp(ctx, 14).toFloat()
        val inner = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            if (opened) intArrayOf(0xFF3C4858.toInt(), 0xFF293444.toInt())
            else intArrayOf(0xFFFF6B5A.toInt(), 0xFFE03A2C.toInt())
        ).apply {
            cornerRadius = r
            setStroke(dp(ctx, 1), if (opened) 0x33FFFFFF else 0xD9FFFFFF.toInt())
        }
        if (opened) return inner
        val gloss = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0x40FFFFFF, 0x00FFFFFF)
        ).apply { cornerRadius = r }
        return LayerDrawable(arrayOf(inner, gloss))
    }

    /** 聊天页顶栏底：半透明玻璃渐变 + 1dp 亮边 */
    fun topBarBg(ctx: Context): Drawable =
        GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xCC14283F.toInt(), 0x99101F33.toInt())
        ).apply {
            setStroke(dp(ctx, 1), 0x1FFFFFFF)
        }

    /** 聊天页输入行底：上圆角玻璃面板 + 亮边 */
    fun inputBarBg(ctx: Context): Drawable {
        val g = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xE01B2C44.toInt(), 0xE60B1524.toInt())
        )
        val r = dp(ctx, 22).toFloat()
        g.cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
        g.setStroke(dp(ctx, 1), 0x33FFFFFF)
        return g
    }

    /** 聊天输入框底：胶囊玻璃（与 GlassUi.input 同色系，圆角更大） */
    fun inputPillBg(ctx: Context): Drawable {
        val g = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xFF1C2839.toInt(), 0xFF141E2C.toInt())
        )
        g.cornerRadius = dp(ctx, 22).toFloat()
        g.setStroke(dp(ctx, 1), 0x30FFFFFF)
        return g
    }

    /** 发送按钮底：圆形绿渐变 + 白高光边 + 水波 */
    fun sendCircleBg(ctx: Context): Drawable {
        val g = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            intArrayOf(0xFF35DA86.toInt(), 0xFF07B25A.toInt())
        ).apply {
            shape = GradientDrawable.OVAL
            setStroke(dp(ctx, 1), 0x99FFFFFF.toInt())
        }
        val mask = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.WHITE)
        }
        return RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), g, mask)
    }

    /** 让根布局避开状态栏 / 导航栏 / 输入法（target 35 强制 edge-to-edge 也适用） */
    fun applyInsets(root: View) {
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars())
                val ime = insets.getInsets(WindowInsets.Type.ime())
                v.setPadding(0, bars.top, 0, maxOf(bars.bottom, ime.bottom))
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(0, insets.systemWindowInsetTop, 0, insets.systemWindowInsetBottom)
            }
            insets
        }
        root.requestApplyInsets()
    }

    /** 已读时间戳键（用于聊天列表未读红点） */
    fun readKey(roleId: String): String = "czr_tv_read_$roleId"

    /** 时间 HH:mm */
    fun fmtClock(t: Long): String {
        if (t <= 0L) return ""
        return try {
            java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(t))
        } catch (_: Exception) {
            ""
        }
    }
}

class TavernActivity : Activity() {
    private lateinit var store: TavernStore
    private var tab = 0 // 0 聊天 / 1 朋友圈 / 2 我
    private lateinit var content: FrameLayout
    private val tabIcons = arrayOfNulls<ImageView>(3)
    private val tabLabels = arrayOfNulls<TextView>(3)
    private val tabPills = arrayOfNulls<LinearLayout>(3)
    private var firstResume = true

    // 「我」页的临时状态（未保存前只存在内存里）
    private var draftAvatar = "🐟"
    private var draftAvatarBox: FrameLayout? = null
    private val draftChips = ArrayList<Pair<TextView, String>>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 把全屏主题的状态栏/导航栏收回来，改深色
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        window.statusBarColor = 0xFF0B1726.toInt()
        window.navigationBarColor = 0xFF050B13.toInt()

        store = TavernStore(this)
        val savedTab = savedInstanceState?.getInt("tab", 0)
        val intentTab = intent?.getIntExtra("tab", 0) ?: 0
        tab = (savedTab ?: intentTab).coerceIn(0, 2)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackground(GlassUi.liquidPageBg(this@TavernActivity))
        }
        content = FrameLayout(this).apply { setBackgroundColor(Color.TRANSPARENT) }
        root.addView(content, LinearLayout.LayoutParams(TvUi.MATCH, 0, 1f))
        val tabLp = LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP).apply {
            setMargins(TvUi.dp(this@TavernActivity, 12), 0, TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 10))
        }
        root.addView(buildTabBar(), tabLp)
        TvUi.applyInsets(root)
        setContentView(root)
        showTab(tab)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt("tab", tab)
    }

    override fun onResume() {
        super.onResume()
        // 首次 onResume 紧跟 onCreate，跳过；从聊天页回来时刷新列表（未读点 / 最后一条预览）
        if (firstResume) {
            firstResume = false
            return
        }
        if (::content.isInitialized) showTab(tab)
    }

    // ---------------- 底部 Tab（液态玻璃浮动条） ----------------

    private fun buildTabBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GlassUi.liquidCardBg(this@TavernActivity, 24)
            setPadding(
                TvUi.dp(this@TavernActivity, 8), TvUi.dp(this@TavernActivity, 6),
                TvUi.dp(this@TavernActivity, 8), TvUi.dp(this@TavernActivity, 6)
            )
            elevation = TvUi.dp(this@TavernActivity, 6).toFloat()
        }
        val iconNames = arrayOf("ic_chat", "ic_heart", "ic_me")
        val labels = arrayOf("聊天", "朋友圈", "我")
        for (i in 0 until 3) {
            val slot = FrameLayout(this)
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setPadding(
                    TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 5),
                    TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 5)
                )
                minimumWidth = TvUi.dp(this@TavernActivity, 84)
                isClickable = true
                isFocusable = true
                setOnClickListener { showTab(i) }
                background = TvUi.tabPillBg(this@TavernActivity, false)
            }
            val ic = GlassUi.icon(this, TvUi.iconRes(this, iconNames[i]), 22, GlassUi.MUTED)
            val lb = TvUi.tv(this, labels[i], 10.5f, GlassUi.MUTED, true).apply {
                setPadding(0, TvUi.dp(this@TavernActivity, 3), 0, 0)
            }
            col.addView(ic)
            col.addView(lb)
            slot.addView(col, FrameLayout.LayoutParams(TvUi.WRAP, TvUi.dp(this@TavernActivity, 46), Gravity.CENTER))
            tabIcons[i] = ic
            tabLabels[i] = lb
            tabPills[i] = col
            bar.addView(slot, LinearLayout.LayoutParams(0, TvUi.dp(this@TavernActivity, 48), 1f))
        }
        return bar
    }

    private fun showTab(t: Int) {
        tab = t.coerceIn(0, 2)
        // 重置「我」页的临时引用
        draftAvatarBox = null
        draftChips.clear()
        content.removeAllViews()
        val page: View = when (tab) {
            0 -> buildChatsPage()
            1 -> buildMomentsPage()
            else -> buildMePage()
        }
        content.addView(page, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.MATCH))
        for (i in 0 until 3) {
            val on = i == tab
            tabIcons[i]?.setColorFilter(if (on) 0xFF8CFFB8.toInt() else GlassUi.MUTED)
            tabLabels[i]?.setTextColor(if (on) Color.WHITE else GlassUi.MUTED)
            tabPills[i]?.background = TvUi.tabPillBg(this, on)
            tabPills[i]?.elevation = if (on) TvUi.dp(this, 3).toFloat() else 0f
        }
    }

    private fun pageHeader(title: String, pill: String? = null): LinearLayout {
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(
                TvUi.dp(this@TavernActivity, 20), 0,
                TvUi.dp(this@TavernActivity, 20), 0
            )
        }
        header.addView(GlassUi.h1(this, title), LinearLayout.LayoutParams(0, TvUi.WRAP, 1f))
        if (pill != null) header.addView(TvUi.countPill(this, pill))
        return header
    }

    private fun emptyHint(text: String): TextView =
        TvUi.tv(this, text, 14f, TvUi.SUB).apply {
            gravity = Gravity.CENTER
            setPadding(0, TvUi.dp(this@TavernActivity, 60), 0, TvUi.dp(this@TavernActivity, 60))
        }

    // ---------------- 聊天 Tab（角色列表） ----------------

    private fun buildChatsPage(): View {
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val roles = TvRoles.load(this)
        page.addView(
            pageHeader("微信", if (roles.isEmpty()) null else "${roles.size} 位角色"),
            LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 56))
        )

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isFillViewport = true
            clipToPadding = false
            setPadding(
                TvUi.dp(this@TavernActivity, 12), 0,
                TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 16)
            )
        }
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        scroll.addView(list, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        page.addView(scroll, LinearLayout.LayoutParams(TvUi.MATCH, 0, 1f))

        if (roles.isEmpty()) {
            val emptyCard = GlassUi.liquidCard(this)
            emptyCard.addView(emptyHint("还没有角色数据～"), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
            list.addView(emptyCard, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
            return page
        }
        val card = GlassUi.liquidCard(this).apply {
            setPadding(0, TvUi.dp(this@TavernActivity, 6), 0, TvUi.dp(this@TavernActivity, 6))
        }
        roles.forEachIndexed { idx, role ->
            card.addView(buildChatRow(role, idx), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
            if (idx < roles.size - 1) card.addView(TvUi.divider(this, 78))
        }
        list.addView(card, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        return page
    }

    private fun buildChatRow(role: TvRole, idx: Int): View {
        val msgs = store.loadChat(role.id)
        val last = msgs.lastOrNull()
        val custom = store.avatar(role.id)

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 11),
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 11)
            )
            background = TvUi.ripple(null, 0x26FFFFFF)
            isClickable = true
        }
        TvUi.pressFx(row)
        val avText = custom.ifEmpty { role.emoji.ifEmpty { TvRoles.defaultEmoji(role.id) } }
        row.addView(TvUi.avatar(this, avText, role.icon, 48, 14, idx))

        val readAt = store.getStr(TvUi.readKey(role.id), "0").toLongOrNull() ?: 0L
        val unread = last != null && last.who != "me" && (last.t == 0L || last.t > readAt)

        val mid = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val nameTv = TvUi.tv(this, role.name, 16f, TvUi.TEXT, true).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        val previewText = when {
            last == null -> "点击开始聊天～"
            last.kind == "redpacket" -> "[红包] " + last.note.ifEmpty { "恭喜发财，大吉大利" }
            last.who == "me" -> "我：" + last.text
            else -> last.text.ifEmpty { "[消息]" }
        }
        val previewTv = TvUi.tv(this, previewText, 13f, if (unread) 0xFFC3CEDC.toInt() else TvUi.SUB).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, TvUi.dp(this@TavernActivity, 4), 0, 0)
        }
        mid.addView(nameTv)
        mid.addView(previewTv)
        val midLp = LinearLayout.LayoutParams(0, TvUi.WRAP, 1f)
        midLp.setMargins(TvUi.dp(this, 12), 0, TvUi.dp(this, 8), 0)
        row.addView(mid, midLp)

        val right = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
        }
        right.addView(TvUi.tv(this, TvUi.fmtClock(last?.t ?: 0L), 11f, TvUi.MUTED))
        val dot = View(this).apply {
            background = TvUi.unreadDot(this@TavernActivity)
            visibility = if (unread) View.VISIBLE else View.GONE
            elevation = TvUi.dp(this@TavernActivity, 2).toFloat()
        }
        val dotLp = LinearLayout.LayoutParams(TvUi.dp(this, 10), TvUi.dp(this, 10))
        dotLp.topMargin = TvUi.dp(this, 6)
        dotLp.gravity = Gravity.END
        right.addView(dot, dotLp)
        row.addView(right, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP))

        row.setOnClickListener {
            val it2 = Intent(this, ChatActivity::class.java)
                .putExtra("roleId", role.id)
                .putExtra("roleName", role.name)
            startActivity(it2)
        }
        return row
    }

    // ---------------- 朋友圈 Tab ----------------

    private fun buildMomentsPage(): View {
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        page.addView(pageHeader("朋友圈"), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 56)))

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isFillViewport = true
            clipToPadding = false
            setPadding(
                TvUi.dp(this@TavernActivity, 12), 0,
                TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 20)
            )
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, TvUi.dp(this@TavernActivity, 6))
        }
        scroll.addView(box, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        page.addView(scroll, LinearLayout.LayoutParams(TvUi.MATCH, 0, 1f))

        // 顶部发表框：液态玻璃卡片 + 多行输入 + 玻璃主按钮
        val compose = GlassUi.liquidCard(this)
        val input = TvUi.glassEdit(this, "这一刻的想法…", "", multiline = true)
        compose.addView(input, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 84)))
        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        val postBtn = GlassUi.glassButton(this, "发表", primary = true) { publishMoment(input) }.apply {
            minHeight = TvUi.dp(this@TavernActivity, 38)
            minimumWidth = TvUi.dp(this@TavernActivity, 88)
            setPadding(TvUi.dp(this@TavernActivity, 22), 0, TvUi.dp(this@TavernActivity, 22), 0)
        }
        btnRow.addView(postBtn, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.dp(this, 40)).apply {
            topMargin = TvUi.dp(this@TavernActivity, 10)
        })
        compose.addView(btnRow, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        box.addView(compose, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))

        // 动态列表 = 我的 czr_tv_moments + 3 条演示动态（按时间倒序）
        val me = store.me()
        val now = System.currentTimeMillis()
        val roles = TvRoles.load(this)
        val demo = listOf(
            MomentItem(roles.getOrNull(0)?.id ?: "1", "今天摸金又出红了，运气不错～", now - 35 * 60 * 1000L),
            MomentItem(roles.getOrNull(1)?.id ?: "2", "新换的衣服好看吗？反正我很喜欢。", now - 3 * 60 * 60 * 1000L),
            MomentItem(roles.getOrNull(2)?.id ?: "3", "夜深了，记得早点睡。", now - 8 * 60 * 60 * 1000L)
        )
        val feed = (loadMyMoments() + demo).sortedByDescending { it.t }
        for (item in feed) {
            val lp = LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP)
            lp.topMargin = TvUi.dp(this, 12)
            box.addView(buildMomentRow(item, me, roles), lp)
        }
        return page
    }

    private fun loadMyMoments(): List<MomentItem> {
        val out = ArrayList<MomentItem>()
        try {
            val arr = JSONArray(store.getStr("czr_tv_moments", "[]"))
            for (i in 0 until arr.length()) {
                when (val v = arr.opt(i)) {
                    is JSONObject -> {
                        val text = v.optString("text", "").ifEmpty { v.optString("content", "") }
                        if (text.isNotEmpty()) {
                            out.add(MomentItem(v.optString("who", "me").ifEmpty { "me" }, text, v.optLong("t", 0L)))
                        }
                    }
                    is String -> if (v.isNotEmpty()) out.add(MomentItem("me", v, 0L))
                }
            }
        } catch (_: Exception) {
        }
        return out
    }

    private fun publishMoment(input: EditText) {
        val txt = input.text.toString().trim()
        if (txt.isEmpty()) {
            Toast.makeText(this, "写点什么再发表吧～", Toast.LENGTH_SHORT).show()
            return
        }
        val arr = try { JSONArray(store.getStr("czr_tv_moments", "[]")) } catch (_: Exception) { JSONArray() }
        arr.put(JSONObject().put("who", "me").put("text", txt).put("t", System.currentTimeMillis()))
        while (arr.length() > 30) arr.remove(0) // 最多保留 30 条，和 web 版一致
        store.setStr("czr_tv_moments", arr.toString())
        Toast.makeText(this, "已发表", Toast.LENGTH_SHORT).show()
        showTab(1)
    }

    private fun buildMomentRow(item: MomentItem, me: MeProfile, roles: List<TvRole>): View {
        val isMe = item.who == "me"
        val role = roles.firstOrNull { it.id == item.who }
        val name = if (isMe) me.name.ifEmpty { "我" } else (role?.name ?: TvRoles.nameOf(this, item.who))
        val avatarText = if (isMe) me.avatar.ifEmpty { "🐟" }
        else store.avatar(item.who).ifEmpty { role?.emoji?.ifEmpty { null } ?: TvRoles.emojiOf(this, item.who) }
        val icon = if (isMe) "" else (role?.icon ?: "")

        val card = GlassUi.liquidCard(this)
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.TOP
        }
        head.addView(TvUi.avatar(this, avatarText, icon, 42, 12, item.who.hashCode()))
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(TvUi.tv(this, name, 15f, TvUi.LINK, true))
        val body = TvUi.tv(this, item.text, 15f, TvUi.TEXT).apply {
            setPadding(0, TvUi.dp(this@TavernActivity, 5), 0, TvUi.dp(this@TavernActivity, 3))
            setLineSpacing(0f, 1.28f)
        }
        col.addView(body)
        col.addView(TvUi.tv(this, momentAgo(item.t), 11.5f, TvUi.MUTED).apply {
            setPadding(0, TvUi.dp(this@TavernActivity, 4), 0, 0)
        })
        val lp = LinearLayout.LayoutParams(0, TvUi.WRAP, 1f)
        lp.leftMargin = TvUi.dp(this, 10)
        head.addView(col, lp)
        card.addView(head, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))

        // 点赞 / 评论区域：半透明圆角玻璃条
        val actBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            val g = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(0x26FFFFFF, 0x10FFFFFF)
            )
            g.cornerRadius = TvUi.dp(this@TavernActivity, 12).toFloat()
            g.setStroke(TvUi.dp(this@TavernActivity, 1), 0x26FFFFFF)
            background = g
            setPadding(
                TvUi.dp(this@TavernActivity, 4), TvUi.dp(this@TavernActivity, 2),
                TvUi.dp(this@TavernActivity, 4), TvUi.dp(this@TavernActivity, 2)
            )
        }
        var liked = false
        val like = TvUi.tv(this, "♡ 赞", 12.5f, TvUi.TEXT, true).apply {
            gravity = Gravity.CENTER
            setPadding(TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 6),
                TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 6))
            background = TvUi.ripple(null, 0x33FFFFFF)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                liked = !liked
                text = if (liked) "♥ 已赞" else "♡ 赞"
                setTextColor(if (liked) 0xFFFF7A8A.toInt() else TvUi.TEXT)
                animate().scaleX(1.12f).scaleY(1.12f).setDuration(90).withEndAction {
                    animate().scaleX(1f).scaleY(1f).setDuration(120).start()
                }.start()
            }
        }
        val comment = TvUi.tv(this, "💬 评论", 12.5f, TvUi.TEXT, true).apply {
            gravity = Gravity.CENTER
            setPadding(TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 6),
                TvUi.dp(this@TavernActivity, 12), TvUi.dp(this@TavernActivity, 6))
            background = TvUi.ripple(null, 0x33FFFFFF)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                Toast.makeText(this@TavernActivity, "评论还在路上，先去聊天里说吧～", Toast.LENGTH_SHORT).show()
            }
        }
        actBar.addView(like)
        actBar.addView(comment)
        card.addView(actBar, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP).apply {
            topMargin = TvUi.dp(this@TavernActivity, 10)
            leftMargin = TvUi.dp(this@TavernActivity, 52)
        })
        return card
    }

    private fun momentAgo(t: Long): String {
        if (t <= 0L) return "刚刚"
        val d = System.currentTimeMillis() - t
        return when {
            d < 60_000L -> "刚刚"
            d < 3_600_000L -> "${d / 60_000L} 分钟前"
            d < 86_400_000L -> "${d / 3_600_000L} 小时前"
            else -> "${d / 86_400_000L} 天前"
        }
    }

    // ---------------- 我 Tab ----------------

    private fun buildMePage(): View {
        val me = store.me()
        draftAvatar = me.avatar.ifEmpty { "🐟" }

        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        page.addView(pageHeader("我"), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 56)))

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isFillViewport = true
            clipToPadding = false
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 2),
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 24)
            )
        }
        scroll.addView(box, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        page.addView(scroll, LinearLayout.LayoutParams(TvUi.MATCH, 0, 1f))

        // 资料卡：头像徽章 + emoji 候选（圆角方块玻璃）
        val profile = GlassUi.liquidCard(this).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 18),
                TvUi.dp(this@TavernActivity, 14), TvUi.dp(this@TavernActivity, 16)
            )
        }
        val avatarBox = FrameLayout(this).apply {
            background = GlassUi.liquidCardBg(this@TavernActivity, 26)
            setPadding(TvUi.dp(this@TavernActivity, 6), TvUi.dp(this@TavernActivity, 6),
                TvUi.dp(this@TavernActivity, 6), TvUi.dp(this@TavernActivity, 6))
            elevation = TvUi.dp(this@TavernActivity, 3).toFloat()
        }
        draftAvatarBox = avatarBox
        profile.addView(avatarBox, LinearLayout.LayoutParams(TvUi.dp(this, 84), TvUi.dp(this, 84)))
        refreshDraftAvatar()

        profile.addView(GlassUi.label(this, "选一个头像").apply {
            gravity = Gravity.CENTER
            setPadding(0, TvUi.dp(this@TavernActivity, 12), 0, TvUi.dp(this@TavernActivity, 8))
        }, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))

        // 6 个 emoji 头像候选
        val emojiList = arrayOf("🐟", "🦊", "🐱", "🐼", "🐰", "🐸").toMutableList()
        if (draftAvatar.length <= 4 && !emojiList.contains(draftAvatar)) emojiList[emojiList.size - 1] = draftAvatar
        val chipRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        for (e in emojiList) {
            val chip = TextView(this).apply {
                text = e
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f)
                gravity = Gravity.CENTER
                includeFontPadding = false
                background = TvUi.emojiChipBg(this@TavernActivity, e == draftAvatar)
                isClickable = true
                isFocusable = true
            }
            val lp = LinearLayout.LayoutParams(0, TvUi.dp(this, 44), 1f)
            lp.setMargins(TvUi.dp(this, 2), 0, TvUi.dp(this, 2), 0)
            chipRow.addView(chip, lp)
            draftChips.add(chip to e)
            TvUi.pressFx(chip)
            chip.setOnClickListener {
                draftAvatar = e
                refreshDraftAvatar()
                refreshChipHighlight()
            }
        }
        profile.addView(chipRow, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        box.addView(profile, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))

        // 表单卡：名字 / 人设 / 保存
        val form = GlassUi.liquidCard(this)
        form.addView(meLabel("名字"), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        val nameEdit = GlassUi.input(this, "给自己起个名字", me.name)
        form.addView(nameEdit, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP).apply {
            topMargin = TvUi.dp(this@TavernActivity, 8)
        })

        form.addView(meLabel("人设"), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP).apply {
            topMargin = TvUi.dp(this@TavernActivity, 16)
        })
        val personaEdit = GlassUi.input(this, "写点人设，角色会按这个跟你聊天…", me.persona).apply {
            setSingleLine(false)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            gravity = Gravity.TOP or Gravity.START
            minLines = 3
            maxLines = 8
            setLineSpacing(0f, 1.2f)
            includeFontPadding = false
        }
        form.addView(personaEdit, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 120)).apply {
            topMargin = TvUi.dp(this@TavernActivity, 8)
        })

        // 保存（写 czr_tv_me）
        val save = GlassUi.glassButton(this, "保存", primary = true) {
            val nm = nameEdit.text.toString().trim().ifEmpty { "我" }
            val per = personaEdit.text.toString().trim()
            store.saveMe(MeProfile(nm, draftAvatar.ifEmpty { "🐟" }, per))
            hideKeyboard(nameEdit)
            Toast.makeText(this, "已保存", Toast.LENGTH_SHORT).show()
        }
        form.addView(save, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 50)).apply {
            topMargin = TvUi.dp(this@TavernActivity, 18)
        })
        box.addView(form, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP).apply {
            topMargin = TvUi.dp(this@TavernActivity, 12)
        })
        return page
    }

    private fun meLabel(text: String): TextView =
        TvUi.tv(this, text, 12f, GlassUi.MUTED, true).apply {
            setPadding(TvUi.dp(this@TavernActivity, 2), 0, 0, 0)
        }

    private fun refreshDraftAvatar() {
        val box = draftAvatarBox ?: return
        box.removeAllViews()
        box.addView(
            TvUi.avatar(this, draftAvatar, "", 72, 22),
            FrameLayout.LayoutParams(TvUi.dp(this, 72), TvUi.dp(this, 72), Gravity.CENTER)
        )
    }

    private fun refreshChipHighlight() {
        for ((chip, e) in draftChips) {
            chip.background = TvUi.emojiChipBg(this, e == draftAvatar)
        }
    }

    private fun hideKeyboard(v: View) {
        try {
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
            imm.hideSoftInputFromWindow(v.windowToken, 0)
        } catch (_: Exception) {
        }
    }
}
