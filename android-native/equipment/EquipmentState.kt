/* ============================================================================
 * 道具持有 / 槽位 / 切换状态机（纯逻辑，不碰 GL / Android，可 JVM 单测）
 *   · equip(id, slot = "hand"): Boolean —— 已知 id 才接受；装备后成为当前道具并进入切换动画
 *   · unequip(slot = null): Boolean —— 收起当前道具（同样进入切换动画）
 *   · current(): String? / isSwitching(): Boolean / update(dtMs) / history(): List<String>
 *   · 切换动画 200ms（DEFAULT_SWITCHING_MS）：equip/unequip 后 isSwitching()=true，
 *     累计 update(dtMs) 满 200ms 后变 false；中途再切会重新计时
 *   · history()：最近装备过的 id，最新在前，去重，最多 3 个
 *   · 本类不读 JSON：knownIds 由调用方给（常传 ActionRouter.ids()）；传 null 时只拒空串
 * ========================================================================== */
package com.czr.replay.equipment

class EquipmentState(
    /** 允许装备的 id 集合；null = 不校验（只拒空白串）。传 ActionRouter.ids() 即校验真实性 */
    private val knownIds: Set<String>? = null,
    switchingMs: Long = DEFAULT_SWITCHING_MS,
) {
    companion object {
        const val DEFAULT_SWITCHING_MS = 200L
        const val SLOT_HAND = "hand"
        const val HISTORY_MAX = 3
    }

    /** 切换动画时长（毫秒）；负数收成 0 */
    val switchingMs: Long = if (switchingMs < 0L) 0L else switchingMs

    // 单线程使用：调用方保证 equip/unequip/update 在同一线程
    private val slots = LinkedHashMap<String, String>()   // 槽位名 → 道具 id
    private val recent = ArrayList<String>(HISTORY_MAX)   // 最近装备过的 id，最新在前
    private var activeSlot: String = SLOT_HAND
    private var currentId: String? = null
    private var switchRemainMs: Long = 0L

    /** id 是否合法（knownIds 为 null 时只判非空白） */
    fun isKnown(id: String): Boolean =
        id.isNotBlank() && (knownIds == null || knownIds.contains(id))

    /**
     * 把 id 放进 slot（默认 "hand"）并设为当前道具。
     * @return false = id 空白或不在 knownIds 里（状态保持不变）；true = 已装备
     * 已经是当前道具时只刷新槽位，不重新计时、不重复进 history。
     */
    fun equip(id: String, slot: String = SLOT_HAND): Boolean {
        if (!isKnown(id)) return false
        val s = slot.trim().ifEmpty { SLOT_HAND }
        slots[s] = id
        activeSlot = s
        if (currentId == id) return true
        currentId = id
        startSwitch()
        pushHistory(id)
        return true
    }

    /**
     * 收起道具：slot 为 null 时收当前槽位。
     * @return false = 该槽位本来就空；true = 已收起并开始收起动画
     */
    fun unequip(slot: String? = null): Boolean {
        val s = (slot ?: activeSlot).trim().ifEmpty { SLOT_HAND }
        val removed = slots.remove(s) ?: return false
        if (s == activeSlot || removed == currentId) {
            currentId = null
            startSwitch()
        }
        return true
    }

    /** 当前手持/激活的道具 id；空手为 null */
    fun current(): String? = currentId

    /** 是否正在播切换（取出/收起）动画 */
    fun isSwitching(): Boolean = switchRemainMs > 0L

    /** 切换动画进度 0..1（非切换状态为 1） */
    fun switchProgress(): Float = when {
        switchRemainMs <= 0L || switchingMs <= 0L -> 1f
        else -> 1f - switchRemainMs.toFloat() / switchingMs.toFloat()
    }

    /** 推进切换计时（毫秒）；<=0 忽略，减到 0 时切换结束 */
    fun update(dtMs: Long) {
        if (dtMs <= 0L) return
        if (switchRemainMs > 0L) switchRemainMs = maxOf(0L, switchRemainMs - dtMs)
    }

    /** 最近装备过的 id（最新在前，去重，最多 3 个）；不含收起动作 */
    fun history(): List<String> = recent.toList()

    /** 某槽位当前放的道具（默认当前槽位） */
    fun slot(name: String? = null): String? =
        slots[(name ?: activeSlot).trim().ifEmpty { SLOT_HAND }]

    /** 全部槽位快照（槽位名 → id） */
    fun slots(): Map<String, String> = slots.toMap()

    /** 清空全部状态（含 history 与冷却外的切换计时） */
    fun clear() {
        slots.clear()
        recent.clear()
        activeSlot = SLOT_HAND
        currentId = null
        switchRemainMs = 0L
    }

    private fun startSwitch() {
        switchRemainMs = switchingMs
    }

    private fun pushHistory(id: String) {
        recent.remove(id)
        recent.add(0, id)
        while (recent.size > HISTORY_MAX) recent.removeAt(recent.size - 1)
    }
}
