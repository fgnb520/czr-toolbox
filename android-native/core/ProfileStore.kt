/* ============================================================================
 * 个人资料（游戏 ID + 工号）—— 必填门禁
 * 规则（用户）：必须填「游戏ID」（游戏昵称）和「工号」才能使用 App；
 *   第一次使用 → OnboardingActivity 教程里填；之后可在「我的」里修改。
 * 存储：SharedPreferences "czr_profile"：game_id / work_id / done
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context

data class UserProfile(val gameId: String = "", val workId: String = "", val done: Boolean = false) {
    val valid: Boolean get() = gameId.trim().isNotEmpty() && workId.trim().isNotEmpty()
}

object ProfileStore {
    private const val SP = "czr_profile"

    fun get(ctx: Context): UserProfile {
        val sp = ctx.getSharedPreferences(SP, Context.MODE_PRIVATE)
        return UserProfile(
            sp.getString("game_id", "") ?: "",
            sp.getString("work_id", "") ?: "",
            sp.getBoolean("done", false)
        )
    }

    fun save(ctx: Context, gameId: String, workId: String): Boolean {
        val g = gameId.trim(); val w = workId.trim()
        if (g.isEmpty() || w.isEmpty()) return false
        ctx.getSharedPreferences(SP, Context.MODE_PRIVATE).edit()
            .putString("game_id", g).putString("work_id", w).putBoolean("done", true).apply()
        return true
    }

    /** 是否必须先去初始化教程 */
    fun needOnboarding(ctx: Context): Boolean = !get(ctx).valid
}
