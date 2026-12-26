/* ============================================================================
 * AI 操控层（原生侧）—— 给 AI / 插件最大自由度：
 *   · 列出页面/当前页面、读 UI 语义树、按 id 点击/输入/返回
 *   · 切换页面实现（原生 ↔ WebView ↔ 插件）
 *   · 注入 CSS/JS（WebView 页）/ 主题令牌（原生页）
 * 与 JS 侧 window.CZR_AI 同名语义，方便 AI 在 WebView 与原生之间同一套指令。
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context
import android.view.View

object AiController {
    /** 当前挂载的页面（由 MainActivity / 页面宿主设置） */
    @Volatile var current: CzrPage? = null
    /** 页面切换回调（由宿主注入：setPage(route) → 切页面并返回是否成功） */
    var navigate: ((String) -> Boolean)? = null

    /** 所有页面：route / title / impl / enabled */
    fun pages(): String {
        val arr = org.json.JSONArray()
        for (p in PageRegistry.all()) {
            arr.put(org.json.JSONObject().put("route", p.route).put("title", p.title)
                .put("impl", p.impl.name.lowercase()).put("enabled", p.enabled))
        }
        return arr.toString()
    }

    fun currentRoute(): String = current?.route ?: ""

    /** UI 语义树（AI 用来「看」当前页面） */
    fun uiTree(): String = current?.uiTree() ?: "[]"

    /** 按 id 点击 */
    fun click(id: String): Boolean = current?.click(id) ?: false

    /** 按 id 输入文本 */
    fun setText(id: String, text: String): Boolean = current?.setText(id, text) ?: false

    /** 打开页面（原生路由 / 也可以是 WebView 路由） */
    fun open(route: String): Boolean = navigate?.invoke(route) ?: false

    /** 切换页面实现：native / webview / plugin */
    fun setImpl(ctx: Context, route: String, impl: String): Boolean {
        val v = runCatching { PageImpl.valueOf(impl.uppercase()) }.getOrNull() ?: return false
        PageRegistry.setImpl(ctx, route, v)
        return true
    }

    /** 开关某页面 */
    fun setEnabled(ctx: Context, route: String, on: Boolean): Boolean {
        PageRegistry.setEnabled(ctx, route, on); return true
    }
}
