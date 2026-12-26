/* ============================================================================
 * 插件宿主（原生侧）—— 「原有页面即插件」：
 *   每条插件记录 {id, name, type, target, payload, enabled}
 *     type = "page"   : 原生页面插件（替换/新增某路由的 CzrPage，payload = 类名/插件内实现 id）
 *            "theme"  : 原生主题令牌（主色/气泡色/圆角/背景）
 *            （css/js/webpage 仅作过渡期兜底，原生页完成后逐步弃用）
 *   存储：SharedPreferences "czr_plugins"（JSON 数组，键 czr_plugin_list）
 *   规则：插件可以开关；被禁用的插件不生效；插件可替换任意页面（PageRegistry.replace）
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context

data class PluginRec(
    val id: String,
    val name: String,
    val type: String,      // webpage | native | css | js | theme
    val target: String,    // 路由 id（或 * 全局）
    val payload: String = "",
    var enabled: Boolean = true
) {
    fun toJson(): org.json.JSONObject = org.json.JSONObject()
        .put("id", id).put("name", name).put("type", type).put("target", target)
        .put("payload", payload).put("enabled", enabled)

    companion object {
        fun fromJson(o: org.json.JSONObject) = PluginRec(
            o.optString("id"), o.optString("name"), o.optString("type"),
            o.optString("target", "*"), o.optString("payload", ""), o.optBoolean("enabled", true)
        )
    }
}

object PluginHost {
    private const val SP = "czr_plugins"
    private const val KEY = "czr_plugin_list"

    fun list(ctx: Context): MutableList<PluginRec> {
        val out = mutableListOf<PluginRec>()
        val raw = ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).getString(KEY, "[]") ?: "[]"
        runCatching {
            val arr = org.json.JSONArray(raw)
            for (i in 0 until arr.length()) out.add(PluginRec.fromJson(arr.getJSONObject(i)))
        }
        return out
    }

    fun save(ctx: Context, list: List<PluginRec>) {
        val arr = org.json.JSONArray(); list.forEach { arr.put(it.toJson()) }
        ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).edit().putString(KEY, arr.toString()).apply()
    }

    fun upsert(ctx: Context, p: PluginRec) {
        val l = list(ctx); l.removeAll { it.id == p.id }; l.add(p); save(ctx, l); apply(ctx)
    }

    fun setEnabled(ctx: Context, id: String, on: Boolean) {
        val l = list(ctx); l.find { it.id == id }?.enabled = on; save(ctx, l); apply(ctx)
    }

    /** 应用所有启用插件：
     *   type=page  → payload 为 CzrPage 实现类全名，反射实例化并替换目标路由（PageRegistry.replace）
     *   type=theme → payload 形如 "#RRGGBB"（主色），写到 GlassUi.PRIMARY
     */
    fun apply(ctx: Context) {
        ThemeTokens.reset()
        for (p in list(ctx)) {
            if (!p.enabled) continue
            when (p.type) {
                "page" -> runCatching {
                    val cls = Class.forName(p.payload)
                    val page = cls.getDeclaredConstructor().newInstance() as CzrPage
                    PageRegistry.replace(p.target) { page }
                }
                "theme" -> runCatching { ThemeTokens.applyPrimary(p.payload) }
            }
        }
    }

    /** 首次运行装一个演示插件（可在我页开关） */
    fun ensureDemo(ctx: Context) {
        if (list(ctx).isNotEmpty()) return
        upsert(ctx, PluginRec("demo-page", "演示页面插件", "page", "demo", "com.czr.replay.plugin.DemoPage", false))
        upsert(ctx, PluginRec("demo-theme", "蓝色玻璃主题", "theme", "*", "#3B82F6", false))
    }

    /** 某路由要注入的 CSS（启用的 css 插件 payload 拼接） */
    fun webCss(ctx: Context, route: String): String =
        list(ctx).filter { it.enabled && it.type == "css" && (it.target == "*" || it.target == route) }.joinToString("\n") { it.payload }

    /** 某路由要注入的 JS（启用的 js 插件 payload 拼接） */
    fun webJs(ctx: Context, route: String): String =
        list(ctx).filter { it.enabled && it.type == "js" && (it.target == "*" || it.target == route) }.joinToString("\n") { it.payload }
}
