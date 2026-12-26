/* ============================================================================
 * 动作选择（道具 id → clip 名）：读 assets/3d/data/native/item_actions.json
 *   · fromJson(text) / fromJson(text, animIndexText) / load(ctx)（读 assets）
 *   · actionsFor(id): Actions? —— 该道具自己的 takeout/idle/attack[]/charge[]/reload/use
 *   · fallbackFor(cls): Actions —— 按类别通用兜底（只用 anim_index 里真实存在的 clip，
 *     找不到一律回落 St_Idle_1）
 *   · takeoutClip(id) / idleClip(id) / attackClip(id, seq)（数组循环取）/
 *     chargeClip(id, seq) / useClip(id) / reloadClip(id) —— 永不返回 null/空串
 *   · 道具自带某槽为空时，先用同类别 fallbackFor 补，再不行 St_Idle_1
 *   · 可选字段：item 上的 cooldown/cooldownMs/cd、useMs/useDurationMs（毫秒，给 UseRouter 用）
 * ========================================================================== */
package com.czr.replay.equipment

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** item_actions.json 里一个道具的动作表（字段缺失 = null / 空表） */
data class Actions(
    val id: String = "",
    val cls: String = "other",
    val takeout: String? = null,
    val idle: String? = null,
    val attack: List<String> = emptyList(),
    val charge: List<String> = emptyList(),
    val reload: String? = null,
    val use: List<String> = emptyList(),
    val sound: Map<String, String> = emptyMap(),
    /** 可选：该道具使用冷却（毫秒）；null = 用 UseRouter 默认 800 */
    val cooldownMs: Long? = null,
    /** 可选：该道具使用动画时长（毫秒）；null = 用 UseRouter 默认 900 */
    val useMs: Long? = null,
)

object ActionRouter {
    const val ASSET = "3d/data/native/item_actions.json"
    const val ANIM_INDEX_ASSET = "3d/data/native/anim_index.json"
    const val DEFAULT_CLIP = "St_Idle_1"

    @Volatile
    private var items: Map<String, Actions> = emptyMap()

    @Volatile
    private var clipNames: Set<String> = emptySet()

    @Volatile
    private var loaded = false

    val isLoaded: Boolean
        get() = loaded

    /** 只解析 item_actions JSON（覆盖内存表）；失败返回 false 且保留旧表 */
    fun fromJson(text: String): Boolean {
        val fresh = parseItems(text) ?: return false
        items = fresh
        loaded = true
        return true
    }

    /** 同时解析 item_actions 与 anim_index（兜底 clip 会按 anim_index 校验存在性） */
    fun fromJson(text: String, animIndexText: String): Boolean {
        val fresh = parseItems(text) ?: return false
        items = fresh
        parseClips(animIndexText)?.let { clipNames = it }
        loaded = true
        return true
    }

    /** 从 assets 读 item_actions.json + anim_index.json（幂等；失败返回 false，不覆盖已有表） */
    @Synchronized
    fun load(ctx: Context): Boolean {
        if (loaded) return true
        return try {
            val assets = ctx.assets
            val itemText = assets.open(ASSET).bufferedReader(Charsets.UTF_8).use { it.readText() }
            val fresh = parseItems(itemText) ?: return false
            items = fresh
            val animText = runCatching {
                assets.open(ANIM_INDEX_ASSET).bufferedReader(Charsets.UTF_8).use { it.readText() }
            }.getOrNull()
            if (animText != null) parseClips(animText)?.let { clipNames = it }
            loaded = true
            true
        } catch (e: Exception) {
            false
        }
    }

    /** 已加载的 anim_index clip 名（只读） */
    fun clipNames(): Set<String> = clipNames

    /** 已加载的道具 id 集合（给 EquipmentState 的 knownIds） */
    fun ids(): Set<String> = items.keys.toSet()

    fun actionsFor(id: String): Actions? = items[id]

    fun classOf(id: String): String = items[id]?.cls ?: "other"

    /** 道具自带冷却（毫秒）；JSON 没写返回 null */
    fun cooldownMs(id: String): Long? = items[id]?.cooldownMs

    /** 道具自带使用动画时长（毫秒）；JSON 没写返回 null */
    fun useMs(id: String): Long? = items[id]?.useMs

    /** 音效事件 key（sound 段）；没有返回空串 */
    fun soundFor(id: String, event: String): String = items[id]?.sound?.get(event) ?: ""

    fun clear() {
        items = emptyMap()
        clipNames = emptySet()
        loaded = false
    }

    /**
     * 按类别给通用兜底动作。候选 clip 都在 anim_index 里真实存在才选用；
     * 当前 anim_index 找不到候选（或还没加载 anim_index）时一律回落 [DEFAULT_CLIP]。
     *   gun        → idle/takeout St_Idle_1；attack Gun_Nagan_Fire_1；reload Gun_Nagan_ReloadA_1
     *   melee      → idle/takeout St_Idle_1；attack WoodSword_Attack_1b；
     *                charge WoodSword_ChargedAttack_1a；reload/use St_Idle_1
     *   consumable → use Can_Drink_1；attack Shovel_AttackA_2
     *   tool/other → use Can_Drink_1；attack Shovel_AttackA_2
     */
    fun fallbackFor(cls: String): Actions {
        val c = cls.trim().lowercase().ifEmpty { "other" }
        val idle = pick(DEFAULT_CLIP)
        val takeout = pick(DEFAULT_CLIP)
        val attack: List<String>
        val charge: List<String>
        val reload: String
        val use: String
        when (c) {
            "gun" -> {
                attack = listOf(pick("Gun_Nagan_Fire_1", "Shovel_AttackA_2", DEFAULT_CLIP))
                charge = emptyList()
                reload = pick("Gun_Nagan_ReloadA_1", DEFAULT_CLIP)
                use = pick(DEFAULT_CLIP)
            }
            "melee" -> {
                attack = listOf(pick("WoodSword_Attack_1b", "Shovel_AttackA_2", DEFAULT_CLIP))
                charge = listOf(pick("WoodSword_ChargedAttack_1a", "WoodSword_ChargedAttackLoop_1", DEFAULT_CLIP))
                reload = pick(DEFAULT_CLIP)
                use = pick(DEFAULT_CLIP)
            }
            else -> { // consumable / tool / other / 未知
                attack = listOf(pick("Shovel_AttackA_2", DEFAULT_CLIP))
                charge = emptyList()
                reload = pick(DEFAULT_CLIP)
                use = pick("Can_Drink_1", DEFAULT_CLIP)
            }
        }
        return Actions(
            id = "fallback:$c",
            cls = c,
            takeout = takeout,
            idle = idle,
            attack = attack,
            charge = charge,
            reload = reload,
            use = listOf(use),
        )
    }

    // ---------------------------------------------------------------- clip 选择

    /** 取出动画 clip（自带 → 类别兜底 → St_Idle_1） */
    fun takeoutClip(id: String): String =
        clean(items[id]?.takeout) ?: fallbackFor(classOf(id)).takeout ?: DEFAULT_CLIP

    /** 持握待机循环 clip */
    fun idleClip(id: String): String =
        clean(items[id]?.idle) ?: fallbackFor(classOf(id)).idle ?: DEFAULT_CLIP

    /** 第 seq 次攻击 clip：attack[] 循环取（seq 可为负/任意大） */
    fun attackClip(id: String, seq: Int): String {
        val own = items[id]?.attack ?: emptyList()
        if (own.isNotEmpty()) return cycle(own, seq)
        val fb = fallbackFor(classOf(id)).attack
        return if (fb.isNotEmpty()) cycle(fb, seq) else DEFAULT_CLIP
    }

    /** 第 seq 段蓄力 clip：charge[] 循环取；没有就退到 attackClip */
    fun chargeClip(id: String, seq: Int): String {
        val own = items[id]?.charge ?: emptyList()
        if (own.isNotEmpty()) return cycle(own, seq)
        val fb = fallbackFor(classOf(id)).charge
        if (fb.isNotEmpty()) return cycle(fb, seq)
        return attackClip(id, seq)
    }

    /** 使用动画 clip：use[] 循环取（默认第 0 段） */
    fun useClip(id: String, seq: Int = 0): String {
        val own = items[id]?.use ?: emptyList()
        if (own.isNotEmpty()) return cycle(own, seq)
        return cycle(fallbackFor(classOf(id)).use, seq)
    }

    /** 换弹动画 clip（自带 → 类别兜底 → St_Idle_1） */
    fun reloadClip(id: String): String =
        clean(items[id]?.reload) ?: fallbackFor(classOf(id)).reload ?: DEFAULT_CLIP

    // ---------------------------------------------------------------- 内部

    private fun clean(s: String?): String? = if (s.isNullOrBlank()) null else s.trim()

    private fun pick(vararg names: String): String {
        val clips = clipNames
        if (clips.isNotEmpty()) for (n in names) if (clips.contains(n)) return n
        return DEFAULT_CLIP
    }

    private fun cycle(list: List<String>, seq: Int): String {
        if (list.isEmpty()) return DEFAULT_CLIP
        val n = list.size
        return list[(((seq.toLong() % n) + n) % n).toInt()]
    }

    private fun parseItems(text: String): Map<String, Actions>? = try {
        val root = JSONObject(text)
        val obj = root.optJSONObject("items") ?: root
        val out = HashMap<String, Actions>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val id = keys.next()
            val o = obj.optJSONObject(id) ?: continue
            val clips = o.optJSONObject("clips") ?: JSONObject()
            val soundObj = o.optJSONObject("sound") ?: JSONObject()
            val sound = HashMap<String, String>()
            val sk = soundObj.keys()
            while (sk.hasNext()) {
                val k = sk.next()
                val v = soundObj.optString(k, "")
                if (v.isNotBlank()) sound[k] = v
            }
            out[id] = Actions(
                id = id,
                cls = o.optString("class", "other").trim().ifEmpty { "other" },
                takeout = clipOne(clips, "takeout"),
                idle = clipOne(clips, "idle"),
                attack = clipMany(clips, "attack"),
                charge = clipMany(clips, "charge"),
                reload = clipOne(clips, "reload"),
                use = clipMany(clips, "use"),
                sound = sound,
                cooldownMs = longOrNull(o, "cooldownMs", "cooldown", "cd"),
                useMs = longOrNull(o, "useMs", "useDurationMs"),
            )
        }
        out
    } catch (e: Exception) {
        null
    }

    private fun parseClips(text: String): Set<String>? = try {
        val root = JSONObject(text)
        val obj = root.optJSONObject("clips") ?: root
        val out = HashSet<String>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (obj.opt(k) is JSONObject) out.add(k)
        }
        out
    } catch (e: Exception) {
        null
    }

    private fun clipOne(clips: JSONObject, key: String): String? {
        if (!clips.has(key) || clips.isNull(key)) return null
        return when (val v = clips.opt(key)) {
            is String -> v.trim().ifEmpty { null }
            is JSONArray -> (0 until v.length())
                .mapNotNull { v.optString(it, "").trim().ifEmpty { null } }
                .firstOrNull()
            else -> null
        }
    }

    private fun clipMany(clips: JSONObject, key: String): List<String> {
        if (!clips.has(key) || clips.isNull(key)) return emptyList()
        return when (val v = clips.opt(key)) {
            is JSONArray -> (0 until v.length()).mapNotNull { v.optString(it, "").trim().ifEmpty { null } }
            is String -> if (v.isBlank()) emptyList() else listOf(v.trim())
            else -> emptyList()
        }
    }

    private fun longOrNull(o: JSONObject, vararg keys: String): Long? {
        for (k in keys) {
            if (!o.has(k) || o.isNull(k)) continue
            val n: Long? = when (val v = o.opt(k)) {
                is Number -> v.toLong()
                is String -> v.trim().toLongOrNull()
                else -> null
            }
            if (n != null && n >= 0L) return n
        }
        return null
    }
}
