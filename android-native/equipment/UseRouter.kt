/* ============================================================================
 * 道具使用逻辑（纯逻辑，不碰 GL / Android，可 JVM 单测）
 *   · canUse(id, nowMs): Boolean —— 该 id 冷却是否已好（同一 id 共用一份冷却）
 *   · beginUse(id, nowMs): Boolean —— 冷却好了就启动冷却 + 使用动画，返回 true；冷却中返回 false
 *   · cancel() / isUsing() / usingItem() / useProgress() / update(dtMs)
 *   · 冷却：item_actions.json 里道具的可选 cooldown/cooldownMs/cd（毫秒），没有用默认 800ms
 *   · 使用动画：可选 useMs/useDurationMs（毫秒），没有用默认 900ms，update 满时长后 isUsing()=false
 *   · cancel() 只中止动画，不回退已开始的冷却
 * ========================================================================== */
package com.czr.replay.equipment

class UseRouter(
    private val defaultCooldownMs: Long = DEFAULT_COOLDOWN_MS,
    private val defaultUseMs: Long = DEFAULT_USE_MS,
    /** 可选的按 id 冷却覆盖（如 weapon_cd.js 的射速表）；优先于 item_actions 与默认值 */
    private val cooldownOverride: Map<String, Long> = emptyMap(),
    private val cooldownLookup: (String) -> Long? = { ActionRouter.cooldownMs(it) },
    private val durationLookup: (String) -> Long? = { ActionRouter.useMs(it) },
) {
    companion object {
        const val DEFAULT_COOLDOWN_MS = 800L
        const val DEFAULT_USE_MS = 900L
    }

    // 单线程使用：调用方保证 canUse/beginUse/update 在同一线程
    private val readyAt = HashMap<String, Long>()   // id → 冷却结束时刻（nowMs 时间轴）
    private var usingId: String? = null
    private var useRemainMs: Long = 0L
    private var useTotalMs: Long = 0L

    /** 该道具一次使用的冷却（毫秒）：overrides → item_actions → 默认 800，负数收成 0 */
    fun cooldownMs(id: String): Long =
        (cooldownOverride[id] ?: cooldownLookup(id) ?: defaultCooldownMs).coerceAtLeast(0L)

    /** 该道具使用动画时长（毫秒）：item_actions → 默认 900，负数收成 0 */
    fun useMs(id: String): Long =
        (durationLookup(id) ?: defaultUseMs).coerceAtLeast(0L)

    /** 该 id 冷却还剩多少毫秒（0 = 可用） */
    fun cooldownRemainMs(id: String, nowMs: Long): Long {
        val ready = readyAt[id] ?: return 0L
        return if (nowMs >= ready) 0L else ready - nowMs
    }

    /** 现在（nowMs）能不能用这个 id：id 非空且该 id 冷却已结束 */
    fun canUse(id: String, nowMs: Long): Boolean =
        id.isNotBlank() && cooldownRemainMs(id, nowMs) <= 0L

    /**
     * 开始使用：冷却好了才成功；成功后写入 readyAt = nowMs + 冷却，并启动使用动画计时。
     * @return false = id 空白或冷却中（状态不变）
     */
    fun beginUse(id: String, nowMs: Long): Boolean {
        if (!canUse(id, nowMs)) return false
        readyAt[id] = nowMs + cooldownMs(id)
        val dur = useMs(id)
        useTotalMs = dur
        useRemainMs = dur
        usingId = if (dur > 0L) id else null
        return true
    }

    /** 中止当前使用动画（冷却保留，不回退） */
    fun cancel() {
        usingId = null
        useRemainMs = 0L
        useTotalMs = 0L
    }

    /** 是否正在播使用动画 */
    fun isUsing(): Boolean = useRemainMs > 0L

    /** 正在使用的道具 id（未在使用为 null） */
    fun usingItem(): String? = if (isUsing()) usingId else null

    /** 使用动画进度 0..1（未在使用为 1） */
    fun useProgress(): Float = when {
        useRemainMs <= 0L || useTotalMs <= 0L -> 1f
        else -> 1f - useRemainMs.toFloat() / useTotalMs.toFloat()
    }

    /** 推进使用动画计时（毫秒）；<=0 忽略，减到 0 时使用结束 */
    fun update(dtMs: Long) {
        if (dtMs <= 0L) return
        if (useRemainMs > 0L) {
            useRemainMs -= dtMs
            if (useRemainMs <= 0L) {
                useRemainMs = 0L
                usingId = null
            }
        }
    }

    /** 清空全部冷却与使用状态 */
    fun reset() {
        readyAt.clear()
        cancel()
    }
}
