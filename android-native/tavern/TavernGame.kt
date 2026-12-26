/* ============================================================================
 * 酒馆 · 游戏数值逻辑（纯逻辑，不依赖 Android View / Context / TavernStore）
 * - 铲铲币：czr_tv_coins，默认 8000（与 web 版同键同名）
 * - 好感：czr_tv_aff_<roleId>，Lv = floor(sqrt(aff / 10)) + 1
 *   升级门槛：好感 >= 10 * Lv^2（Lv1: 0~9，Lv2: 10~39，Lv3: 40~89 …）
 * - 奖励冷却：czr_tv_rw_<key> 存上次发奖励的时间戳（毫秒）
 *   chat 8s / act_praise·act_feed 60s / act_pat·act_hug·game 45s / quiz 45s
 *   数值表对齐 web/src/tavern-cooldown.ts 与 tavern-affinity.ts
 * - 读写全部走构造时传入的 get/set lambda：
 *     生产：TavernGame({ store.getStr(it, "") }, { k, v -> store.setStr(k, v) }, ...)
 *     单测：传 Map 桩即可，不碰 SharedPreferences
 * - 只使用既有键 czr_tv_coins / czr_tv_aff_ / czr_tv_rw_，不新增存储键
 * ========================================================================== */
package com.czr.replay.tavern

import kotlin.math.floor
import kotlin.math.sqrt

/** 一次互动对应的奖励：冷却键 + 金币 + 好感 */
data class Reward(val key: String, val coins: Int, val aff: Int)

/** 聊一句的结果：回复文本 + 本次奖励增量 + 当前值 */
data class ChatResult(
    val reply: String,
    val coinDelta: Int,
    val affDelta: Int,
    val affinity: Int = 0,
    val coins: Int = 0,
    val rewarded: Boolean = false
)

/** 一次快捷互动/小游戏的结果 */
data class ActResult(
    val reply: String,
    val coinDelta: Int,
    val affDelta: Int,
    val affinity: Int = 0,
    val coins: Int = 0,
    val rewarded: Boolean = false,
    val cooldownLeftMs: Long = 0L
)

/**
 * 酒馆数值逻辑
 * @param get 读存储（返回 null 或空串视为未设置）
 * @param set 写存储
 * @param nameOf roleId → 角色名（给本地小脑生成台词用）
 * @param personaOf roleId → 角色人设文本（本地小脑关键词感知用，可空）
 */
class TavernGame(
    private val get: (String) -> String?,
    private val set: (String, String) -> Unit,
    private val nameOf: (String) -> String = { it },
    private val personaOf: (String) -> String = { "" }
) {
    // ---------------- 读值 ----------------

    /** 当前铲铲币（未设置 → 默认 8000；非法/负数 → 0） */
    fun coins(): Int = parseNonNeg(get(KEY_COINS), DEFAULT_COINS)

    /** 当前角色好感（未设置 → 0） */
    fun affinity(roleId: String): Int = parseNonNeg(get(KEY_AFF_PREFIX + roleId), 0)

    /** 当前角色好感等级 */
    fun level(roleId: String): Int = affLevel(affinity(roleId))

    /** 该奖励键的冷却时长（毫秒；未登记 → 默认 45s） */
    fun cooldownFor(key: String): Long = COOLDOWN_MS[key] ?: COOLDOWN_DEFAULT

    /** 距离下次可奖励还剩多少毫秒（0 = 现在就能拿） */
    fun cooldownLeftMs(key: String, now: Long): Long {
        val prev = lastRewardAt(key)
        return maxOf(0L, cooldownFor(key) - (now - prev))
    }

    /**
     * 尝试领取奖励：过了冷却就记下 now 并返回 true；冷却中返回 false 且不改时间戳。
     * 与 web tavern.ts 的 canReward 语义一致（注意 now 用毫秒时间戳，且首次 prev=0）。
     */
    fun canReward(key: String, now: Long): Boolean {
        val ms = cooldownFor(key)
        val prev = lastRewardAt(key)
        if (now - prev < ms) return false
        set(KEY_RW_PREFIX + key, now.toString())
        return true
    }

    // ---------------- 发消息 ----------------

    /**
     * 发一句聊天：8s 冷却内首次给 铲铲币 +20 / 好感 +1，然后由本地小脑生成回复。
     * 先结算奖励再生成回复，所以回复里的好感等级/金币数是最新的（对齐 web send）。
     */
    fun sendChat(roleId: String, text: String, now: Long = System.currentTimeMillis()): ChatResult {
        var coins = coins()
        var aff = affinity(roleId)
        var coinDelta = 0
        var affDelta = 0
        val rewarded = canReward(RW_CHAT, now)
        if (rewarded) {
            coinDelta = CHAT_COINS
            affDelta = CHAT_AFF
            coins = (coins + coinDelta).coerceAtLeast(0)
            aff = aff + affDelta
            writeCoins(coins)
            writeAff(roleId, aff)
        }
        val reply = TavernBrain.reply(nameOf(roleId), text, personaOf(roleId), aff, coins)
        return ChatResult(reply, coinDelta, affDelta, aff, coins, rewarded)
    }

    // ---------------- 快捷互动 ----------------

    /**
     * 快捷互动：praise/pat/hug/feed/game 按冷却发奖励并返回台词；
     * quiz 未接题库（quizStart/quizCheck 暂跳过），只返回热身题台词、不发奖励；
     * 未登记的 kind 返回兜底台词、不发奖励。
     * 奖励表：praise/feed 好感+2 金币+5；pat/hug 好感+1 金币+3；game 好感+1 金币+6。
     */
    fun act(roleId: String, kind: String, now: Long = System.currentTimeMillis()): ActResult {
        val k = kind.trim().lowercase()
        var coins = coins()
        var aff = affinity(roleId)
        var coinDelta = 0
        var affDelta = 0
        var rewarded = false
        var left = 0L

        val rw = REWARDS[k]
        if (rw != null) {
            if (canReward(rw.key, now)) {
                rewarded = true
                coinDelta = rw.coins
                affDelta = rw.aff
                coins = (coins + coinDelta).coerceAtLeast(0)
                aff = aff + affDelta
                writeCoins(coins)
                writeAff(roleId, aff)
            } else {
                left = cooldownLeftMs(rw.key, now)
            }
        }
        // quiz 走 cooldownLeftMs("quiz") 展示用；其余未登记 kind 无冷却信息
        if (!rewarded && rw == null && k == KIND_QUIZ) left = cooldownLeftMs(RW_QUIZ, now)

        val reply = TavernBrain.quickAct(k)
        return ActResult(reply, coinDelta, affDelta, aff, coins, rewarded, left)
    }

    /** 答题答对时的奖励入口（题库 quizStart/quizCheck 后续接入时调用；45s 冷却，+50 币 +2 好感） */
    fun rewardQuiz(roleId: String, now: Long = System.currentTimeMillis()): ChatResult {
        var coins = coins()
        var aff = affinity(roleId)
        var coinDelta = 0
        var affDelta = 0
        val rewarded = canReward(RW_QUIZ, now)
        if (rewarded) {
            coinDelta = QUIZ_COINS
            affDelta = QUIZ_AFF
            coins = (coins + coinDelta).coerceAtLeast(0)
            aff = aff + affDelta
            writeCoins(coins)
            writeAff(roleId, aff)
        }
        return ChatResult("", coinDelta, affDelta, aff, coins, rewarded)
    }

    // ---------------- 内部 ----------------

    private fun lastRewardAt(key: String): Long =
        get(KEY_RW_PREFIX + key)?.trim()?.toLongOrNull()?.coerceAtLeast(0L) ?: 0L

    private fun writeCoins(v: Int) = set(KEY_COINS, v.coerceAtLeast(0).toString())

    private fun writeAff(roleId: String, v: Int) =
        set(KEY_AFF_PREFIX + roleId, v.coerceAtLeast(0).toString())

    companion object {
        // --- 存储键（沿用 web 版既有键，不新增） ---
        const val KEY_COINS = "czr_tv_coins"
        const val KEY_AFF_PREFIX = "czr_tv_aff_"
        const val KEY_RW_PREFIX = "czr_tv_rw_"

        // --- 默认值 / 常数 ---
        const val DEFAULT_COINS = 8000
        const val CHAT_COINS = 20
        const val CHAT_AFF = 1
        const val QUIZ_COINS = 50
        const val QUIZ_AFF = 2
        const val PRAISE_COINS = 5
        const val PRAISE_AFF = 2
        const val PAT_COINS = 3
        const val PAT_AFF = 1
        const val GAME_COINS = 6
        const val GAME_AFF = 1
        const val COOLDOWN_DEFAULT = 45000L

        // --- 冷却键 ---
        const val RW_CHAT = "chat"
        const val RW_GAME = "game"
        const val RW_QUIZ = "quiz"
        const val KIND_QUIZ = "quiz"

        /** 各动作奖励冷却（毫秒）—— 对齐 web/src/tavern-cooldown.ts */
        val COOLDOWN_MS: Map<String, Long> = mapOf(
            RW_CHAT to 8000L,
            RW_GAME to 45000L,
            RW_QUIZ to 45000L,
            "act_praise" to 60000L,
            "act_feed" to 60000L,
            "act_pat" to 45000L,
            "act_hug" to 45000L
        )

        /** 快捷互动 kind → 奖励（quiz 单独走 rewardQuiz，不在此表） */
        val REWARDS: Map<String, Reward> = mapOf(
            "praise" to Reward("act_praise", PRAISE_COINS, PRAISE_AFF),
            "feed" to Reward("act_feed", PRAISE_COINS, PRAISE_AFF),
            "pat" to Reward("act_pat", PAT_COINS, PAT_AFF),
            "hug" to Reward("act_hug", PAT_COINS, PAT_AFF),
            "game" to Reward(RW_GAME, GAME_COINS, GAME_AFF)
        )

        /** 好感规范化：负数/非法 → 0 */
        fun normAff(a: Int): Int = if (a > 0) a else 0

        /** 好感 → 等级：Lv = floor(sqrt(a / 10)) + 1（Lv1: 0~9, Lv2: 10~39, Lv3: 40~89） */
        fun affLevel(a: Int): Int = floor(sqrt(normAff(a) / 10.0)).toInt() + 1

        /** 升到下一级还差多少好感（10 * Lv^2 - 当前） */
        fun affToNext(a: Int): Int {
            val v = normAff(a)
            val lv = affLevel(v)
            return maxOf(0, 10 * lv * lv - v)
        }

        /** 解析非负整数：null/空 → 默认值；非法/负数 → 0 */
        private fun parseNonNeg(raw: String?, def: Int): Int {
            if (raw == null || raw.isBlank()) return def
            val v = raw.trim().toIntOrNull() ?: return 0
            return if (v > 0) v else 0
        }
    }
}
