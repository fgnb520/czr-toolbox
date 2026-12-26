/* ============================================================================
 * 模块注册表（可拆卸大框架）—— 每个功能 = 一个可独立开关/替换的模块
 *   · 首页、我的 是两个"页面"；页面内的功能（资料库/酒馆/回放/设置…）都是模块
 *   · 模块可禁用（enabled=false → 首页不显示/不可点），可替换 factory（插件）
 *   · 新增功能只需 register 一个 Module，不用改首页代码
 * 存储：SharedPreferences "czr_modules"：module_<id> = false 时禁用
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context
import android.content.Intent

data class Module(
    val id: String,
    val title: String,
    val subtitle: String = "",
    val icon: String = "",           // 文案图标（线框字符/简单符号；不堆 emoji）
    val group: String = "core",
    val order: Int = 100,
    var enabled: Boolean = true,
    /** 点击行为：优先用 open；没有则用 factory 返回自定义 View */
    val open: ((Context) -> Unit)? = null,
    val openIntent: ((Context) -> Intent)? = null
)

object ModuleRegistry {
    private const val SP = "czr_modules"
    private val list = ArrayList<Module>()

    fun register(m: Module) { list.removeAll { it.id == m.id }; list.add(m) }

    fun all(ctx: Context? = null): List<Module> {
        val sp = ctx?.getSharedPreferences(SP, Context.MODE_PRIVATE)
        return list.filter { it.enabled && (sp == null || sp.getBoolean("module_${it.id}", true)) }
            .sortedBy { it.order }
    }

    /** 全部模块（含被禁用，供「我的」开关列表用）；enabled 反映持久化状态 */
    fun allRaw(ctx: Context? = null): List<Module> {
        val sp = ctx?.getSharedPreferences(SP, Context.MODE_PRIVATE)
        return list.sortedBy { it.order }.map { it.copy(enabled = it.enabled && (sp == null || sp.getBoolean("module_${it.id}", true))) }
    }

    fun setEnabled(ctx: Context, id: String, on: Boolean) {
        list.find { it.id == id }?.enabled = on
        ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).edit().putBoolean("module_$id", on).apply()
    }

    /** 替换/注入模块（插件、AI 都走这里） */
    fun replace(m: Module) { register(m) }
    fun remove(id: String) { list.removeAll { it.id == id } }
}
