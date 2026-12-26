package com.czr.replay.codex

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/** 资料库原生层：数据模型 + 资源读取 + 小 UI 工具（只用 android.* / org.json，不依赖 AndroidX） */

data class CodexSkin(val name: String, val models: List<String>, val base: Boolean)

data class CodexSkill(
    val id: Int,
    val name: String,
    val desc: String,
    val cd: Int,
    val hint: String,
    val cls: Int,
    val color: String,
    val icon: String,
)

data class CodexRole(
    val id: Int,
    val name: String,
    val icon: String,
    val skins: List<CodexSkin>,
    val skills: List<Int>,
)

data class CodexDataBundle(val roles: List<CodexRole>, val skills: Map<Int, CodexSkill>)

object CodexStore {
    private const val ROLES_ASSET = "3d/data/native/roles.json"
    private const val SKILLS_ASSET = "3d/data/native/skills.json"

    /** 读资产文本（UTF-8）；assets 根对应工程根目录，所以路径为 3d/data/... */
    fun readAsset(context: Context, path: String): String? = try {
        context.assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }
    } catch (t: Throwable) {
        null
    }

    /** 读取 roles.json（图标为可选的 dataURL；皮肤/技能缺失时给空列表） */
    fun loadRoles(context: Context): List<CodexRole> {
        val text = readAsset(context, ROLES_ASSET) ?: return emptyList()
        val root = JSONObject(text)
        val arr = root.optJSONArray("roles") ?: return emptyList()
        val out = ArrayList<CodexRole>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val skins = ArrayList<CodexSkin>()
            val skinsArr = o.optJSONArray("skins")
            if (skinsArr != null) {
                for (j in 0 until skinsArr.length()) {
                    val so = skinsArr.optJSONObject(j) ?: continue
                    val models = ArrayList<String>()
                    val mArr = so.optJSONArray("models")
                    if (mArr != null) {
                        for (k in 0 until mArr.length()) {
                            val m = mArr.optString(k, "")
                            if (m.isNotEmpty()) models.add(m)
                        }
                    }
                    skins.add(CodexSkin(so.optString("name", "皮肤"), models, so.optBoolean("base", false)))
                }
            }
            val skills = ArrayList<Int>()
            val skArr = o.optJSONArray("skills")
            if (skArr != null) {
                for (j in 0 until skArr.length()) skills.add(skArr.optInt(j, 0))
            }
            out.add(
                CodexRole(
                    id = o.optInt("id", 0),
                    name = o.optString("name", ""),
                    icon = o.optString("icon", ""),
                    skins = skins,
                    skills = skills,
                )
            )
        }
        return out
    }

    /** 读取 skills.json：id → 技能详情（n/d/cd/hint/hc/i 等） */
    fun loadSkills(context: Context): Map<Int, CodexSkill> {
        val text = readAsset(context, SKILLS_ASSET) ?: return emptyMap()
        val root = JSONObject(text)
        val skillsObj = root.optJSONObject("skills") ?: return emptyMap()
        val out = HashMap<Int, CodexSkill>()
        val keys = skillsObj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val o = skillsObj.optJSONObject(key) ?: continue
            val id = o.optInt("id", key.toIntOrNull() ?: 0)
            out[id] = CodexSkill(
                id = id,
                name = o.optString("n", ""),
                desc = o.optString("d", ""),
                cd = o.optInt("cd", 0),
                hint = o.optString("hint", ""),
                cls = o.optInt("cls", 0),
                color = o.optString("hc", ""),
                icon = o.optString("i", ""),
            )
        }
        return out
    }
}

object CodexUi {
    const val BG = 0xFF0E1220.toInt()
    const val CARD = 0xFF1A2033.toInt()
    const val CARD_SELECTED = 0xFF25365A.toInt()
    const val ACCENT = 0xFF6FB7FF.toInt()
    const val TEXT = 0xFFEAF0FF.toInt()
    const val DIM = 0xFF8E9AB8.toInt()
    const val DIVIDER = 0xFF2A3450.toInt()

    fun dp(context: Context, v: Float): Int =
        (v * context.resources.displayMetrics.density + 0.5f).toInt()

    fun roundBg(color: Int, radiusPx: Float, strokeColor: Int = 0, strokePx: Int = 0): GradientDrawable {
        val d = GradientDrawable()
        d.shape = GradientDrawable.RECTANGLE
        d.cornerRadius = radiusPx
        d.setColor(color)
        if (strokePx > 0 && strokeColor != 0) d.setStroke(strokePx, strokeColor)
        return d
    }

    fun text(context: Context, s: CharSequence, sizeSp: Float, color: Int, bold: Boolean = false): TextView {
        val tv = TextView(context)
        tv.text = s
        tv.textSize = sizeSp
        tv.setTextColor(color)
        if (bold) tv.typeface = android.graphics.Typeface.DEFAULT_BOLD
        tv.includeFontPadding = false
        return tv
    }

    /** dataURL（data:image/png;base64,...）→ Bitmap；失败返回 null */
    fun decodeDataUrl(dataUrl: String?): Bitmap? {
        if (dataUrl.isNullOrEmpty()) return null
        return try {
            val comma = dataUrl.indexOf(',')
            val b64 = if (comma >= 0) dataUrl.substring(comma + 1) else dataUrl
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (t: Throwable) {
            null
        }
    }

    /** 空头像占位：圆角底 + 名字首字 */
    fun placeholder(context: Context, name: String, sizePx: Int): TextView {
        val tv = TextView(context)
        tv.text = if (name.isEmpty()) "?" else name.substring(0, 1)
        tv.textSize = sizePx * 0.42f / context.resources.displayMetrics.density
        tv.setTextColor(ACCENT)
        tv.gravity = Gravity.CENTER
        tv.layoutParams = LinearLayout.LayoutParams(sizePx, sizePx)
        tv.background = roundBg(0xFF222C46.toInt(), sizePx * 0.28f)
        return tv
    }

    fun divider(context: Context): View {
        val v = View(context)
        v.setBackgroundColor(DIVIDER)
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(context, 1f))
        lp.topMargin = dp(context, 10f)
        lp.bottomMargin = dp(context, 10f)
        v.layoutParams = lp
        return v
    }

    /** 颜色字符串（"67A7E7"）→ Color；失败回退 accent */
    fun parseHex(hex: String, fallback: Int = ACCENT): Int {
        if (hex.isEmpty()) return fallback
        return try {
            val h = if (hex.startsWith("#")) hex.substring(1) else hex
            val rgb = h.toLong(16).toInt()
            Color.rgb((rgb shr 16) and 0xFF, (rgb shr 8) and 0xFF, rgb and 0xFF)
        } catch (t: Throwable) {
            fallback
        }
    }
}
