/* ============================================================================
 * 页面注册中心 + 插件化页面（原生 / WebView 可互切、可替换、可开关）
 * 规则：页面 = 一个原生 CzrPage（Kotlin View）；都登记到 PageRegistry。
 *   顺序：先逐个把 WebView 页原生化 → 原生化后的原生页再做成可插拔「原生页面插件」：
 *     1) 开关某个页面插件（enabled_<route>）
 *     2) 用插件页替换默认原生页（replace(route, factory)）
 *     3) 注册新页面（register(id, title, factory)，如 AI 生成的查人面板）
 *     4) 注入主题令牌（颜色/圆角/背景）
 * 存储：SharedPreferences "czr_pages"：impl_<route> = "native" | "plugin:<id>"；enabled_<route> = true/false
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context
import android.view.View

/** 页面实现类型：原生页 / 原生页面插件；WEBVIEW 仅过渡期兜底 */
enum class PageImpl { NATIVE, WEBVIEW, PLUGIN }

/** 一个可显示的页面 */
interface CzrPage {
    /** 页面路由 id，如 "home" / "tavern" / "codex" / "replay" */
    val route: String
    /** 创建页面视图（已挂载的数据由 ViewModel/Singleton 共享） */
    fun createView(ctx: Context): View
    /** 页面进入（可选：恢复状态/动画开始） */
    fun onEnter() {}
    /** 页面离开（可选：暂停动画/保存状态） */
    fun onExit() {}
    /** 给 AI 的语义节点列表（JSON：[{id,text,bounds}]） */
    fun uiTree(): String = "[]"
    /** AI 点击某节点（返回是否命中） */
    fun click(id: String): Boolean = false
    /** AI 设置输入框内容 */
    fun setText(id: String, text: String): Boolean = false
}

/** 页面描述（注册表条目） */
data class PageMeta(
    val route: String,
    val title: String,
    val defaultImpl: PageImpl,
    var impl: PageImpl = defaultImpl,
    var enabled: Boolean = true,
    var factory: ((Context) -> CzrPage)? = null
)

/** 全局页面注册表（单例） */
object PageRegistry {
    private val pages = LinkedHashMap<String, PageMeta>()
    private const val SP = "czr_pages"

    fun register(meta: PageMeta) { pages[meta.route] = meta }
    fun all(): List<PageMeta> = pages.values.toList()
    fun get(route: String): PageMeta? = pages[route]

    /** 载入用户/插件配置（impl_<route> / enabled_<route>） */
    fun load(ctx: Context) {
        val sp = ctx.getSharedPreferences(SP, Context.MODE_PRIVATE)
        for (p in pages.values) {
            val impl = sp.getString("impl_${p.route}", null)
            if (impl != null) p.impl = runCatching { PageImpl.valueOf(impl.uppercase()) }.getOrDefault(p.impl)
            p.enabled = sp.getBoolean("enabled_${p.route}", p.enabled)
        }
    }

    fun setImpl(ctx: Context, route: String, impl: PageImpl) {
        get(route)?.impl = impl
        ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).edit().putString("impl_$route", impl.name).apply()
    }

    fun setEnabled(ctx: Context, route: String, on: Boolean) {
        get(route)?.enabled = on
        ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).edit().putBoolean("enabled_$route", on).apply()
    }

    /** 插件/AI 替换某个路由的页面实现（内存生效；持久化由 PluginHost 负责） */
    fun replace(route: String, factory: (Context) -> CzrPage) {
        val p = pages[route] ?: return
        p.factory = factory
        p.impl = PageImpl.PLUGIN
    }
}
