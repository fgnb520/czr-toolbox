/* 主题令牌（插件 theme 用）：主色可被插件覆盖，reset 回默认 #07C160 */
package com.czr.replay.core

object ThemeTokens {
    const val DEFAULT_PRIMARY = 0xFF07C160.toInt()
    var primary: Int = DEFAULT_PRIMARY
        private set

    fun applyPrimary(hex: String) {
        val s = hex.trim().removePrefix("#")
        if (s.length == 6) runCatching { primary = (0xFF000000.toInt() or s.toLong(16).toInt()) }
        GlassUi.PRIMARY = primary
    }

    fun reset() { primary = DEFAULT_PRIMARY; GlassUi.PRIMARY = primary }
}
