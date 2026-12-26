package com.czr.replay.render

import android.content.Context
import org.json.JSONObject

/** anim_index.json 里的一个动作片段 */
data class ClipInfo(
    val name: String,
    val dur: Float,
    val frames: Int,
    val loop: Boolean,
    val group: String,
)

/**
 * 渲染层描述：当前要渲染的 (clip, timeSec, weight)。
 * 交叉淡化期间 [AnimController.layers] 返回两层，weight 之和恒为 1。
 */
data class AnimLayer(val clip: String, val timeSec: Float, val weight: Float)

/** 自动状态机的三档移动状态 */
enum class Gait { IDLE, WALK, RUN }

/**
 * 动作状态机（纯逻辑，不碰 GL / Android UI）。
 *
 * 数据源：assets/3d/data/native/anim_index.json（227 clip 的 dur/frames/loop/group），
 * 阈值 / 淡化时长来自 [CameraCfg]（camera.json 的 move_thresholds 与 anim_fade_ms）。
 *
 * 行为（对齐 web/src/scene3d/animation.ts 的 CZR_ANIM 语义）：
 *  - 自动档：按 [setupSpeed] 给的速度在 idle / walk / run 间切换
 *    （speed < walkThreshold → idle；< runThreshold → walk；否则 run）；
 *  - 强制档：[play] 覆盖自动档并循环播放；[oneshot]（= play(loop=false)）播完自动回落到当前速度对应的自动档
 *    并触发 [onClipEnd]；[stop]（或 play("auto")）立刻回到自动档；
 *  - 任意切换都做交叉淡化：淡出层是上一个 clip（时间冻结在切换瞬间），淡入层是新 clip（从 0 开始）；
 *    fadeMs = 0 时立即切换、只返回单层；
 *  - [update] 每帧推进（毫秒），[layers] 给渲染器当前层（1~2 层），[current] 返回主 clip 名。
 *
 * 时间推进规则：循环 clip 取模；非循环 clip 停在 dur。
 */
class AnimController(
    rawClips: Map<String, ClipInfo> = emptyMap(),
    fadeMs: Float = CameraCfg.DEFAULT_ANIM_FADE_MS,
    walkThreshold: Float = CameraCfg.DEFAULT_WALK_THRESHOLD,
    runThreshold: Float = CameraCfg.DEFAULT_RUN_THRESHOLD,
    idleClip: String? = null,
    walkClip: String? = null,
    runClip: String? = null,
) {

    /** 全部 clip（表读不到时为内置 3 条兜底） */
    val clips: Map<String, ClipInfo> = rawClips.toMap()

    /** 交叉淡化时长（毫秒）；非法值收成 0 */
    val fadeMs: Float = if (fadeMs.isNaN() || fadeMs < 0f) 0f else fadeMs

    val walkThreshold: Float = if (walkThreshold.isNaN() || walkThreshold < 0f) 0f else walkThreshold
    val runThreshold: Float = if (runThreshold.isNaN() || runThreshold < 0f) 0f else runThreshold

    /** 自动档用的 idle / walk / run clip 名（未显式指定时从表里按 group 挑） */
    val idleClip: String = idleClip ?: pickClip("idle", PREFERRED_IDLE)
    val walkClip: String = walkClip ?: pickClip("walk", PREFERRED_WALK)
    val runClip: String = runClip ?: pickClip("run", PREFERRED_RUN)

    // ---- 内部状态（单线程使用：调用方保证 setupSpeed/play/stop/update 在同一线程） ----
    private var speed = 0f
    private var autoGait = Gait.IDLE
    private var forcedClip: String? = null
    private var forcedLoop = true

    private var curClip: String = this.idleClip
    private var curTime = 0f

    // 交叉淡化：prev 层时间冻结，fadeT 从 0 走到 fadeMs
    private var prevClip: String? = null
    private var prevTime = 0f
    private var fadeT = 0f
    private var fadeOn = false

    private var endCb: ((String) -> Unit)? = null

    // ------------------------------------------------------------------ 查询

    /** 主 clip 名：强制播放中返回强制 clip，否则返回自动档当前 clip（对应 web CZR_ANIM.current()） */
    fun current(): String = forcedClip ?: curClip

    /** 全部可用 clip 名（对应 web CZR_ANIM.list()） */
    fun list(): List<String> = clips.keys.toList()

    /** 自动状态机当前档位（强制播放期间也随速度更新） */
    fun gait(): Gait = autoGait

    /** 是否正在交叉淡化（双 clip 混合） */
    fun isFading(): Boolean = fadeOn && prevClip != null

    /** 某 clip 的时长（秒）；表里没有时返回兜底时长 */
    fun durationOf(clip: String): Float = durOf(clip)

    /**
     * 当前要渲染的层。正常 1 层；交叉淡化期间 2 层（旧 clip weight=1-k，新 clip weight=k）。
     * 每层 timeSec 用于采样该 clip 的关键帧（秒）。
     */
    fun layers(): List<AnimLayer> {
        val p = prevClip
        if (fadeOn && p != null && fadeMs > 0f) {
            val k = (fadeT / fadeMs).coerceIn(0f, 1f)
            val out = ArrayList<AnimLayer>(2)
            if (k < 1f) out.add(AnimLayer(p, prevTime, 1f - k))
            if (k > 0f) out.add(AnimLayer(curClip, curTime, k))
            if (out.isNotEmpty()) return out
        }
        return listOf(AnimLayer(curClip, curTime, 1f))
    }

    /** 播完回调（仅 oneshot / play(loop=false) 触发）：参数是播完的 clip 名。传 null 清空 */
    fun onClipEnd(cb: ((String) -> Unit)?) {
        endCb = cb
    }

    // ------------------------------------------------------------------ 控制

    /** 设置移动速度（m/s），自动档按 walkThreshold / runThreshold 切 idle / walk / run */
    fun setupSpeed(speed: Float) {
        this.speed = if (speed.isNaN() || speed < 0f) 0f else speed
        autoGait = gaitFor(this.speed)
        if (forcedClip == null) applyAuto()
    }

    /**
     * 强制播放指定 clip（循环），直到 [stop] 或再次 [play]。
     *  - name 为 "" / "auto" / "off"（忽略大小写）等价于 [stop]，返回 true；
     *  - name 不在 clip 表里返回 false，状态不变；
     *  - 同名 clip 再次 play 会从头重播（时间归零）。
     */
    fun play(name: String, loop: Boolean = true): Boolean {
        val key = name.trim()
        if (key.isEmpty() || key.equals("auto", true) || key.equals("off", true)) {
            stop()
            return true
        }
        if (!clips.containsKey(key)) return false
        forcedClip = key
        forcedLoop = loop
        switchTo(key, forceRestart = true)
        return true
    }

    /** 播一遍指定 clip，播完自动回落到当前速度对应的自动档并触发 onClipEnd */
    fun oneshot(clip: String): Boolean = play(clip, loop = false)

    /** 清除强制播放，回到速度驱动的自动档（带交叉淡化；已在自动档时无动作） */
    fun stop() {
        if (forcedClip == null) return
        forcedClip = null
        forcedLoop = true
        autoGait = gaitFor(speed)
        val target = autoClip()
        switchTo(target, forceRestart = target == curClip)
    }

    /**
     * 每帧推进 dtMs 毫秒：
     *  1) 推进交叉淡化计时；2) 推进当前 clip 时间（循环取模 / 非循环停在 dur）；
     *  3) 非循环强制 clip 播完 → 回落到自动档并回调 onClipEnd；
     *  4) 自动档兜底检查速度状态（setupSpeed 已即时切换，这里防漏）。
     */
    fun update(dtMs: Float) {
        val dt = if (dtMs.isNaN() || dtMs < 0f) 0f else dtMs

        if (fadeOn) {
            fadeT += dt
            if (fadeT >= fadeMs) {
                fadeT = fadeMs
                fadeOn = false
                prevClip = null
            }
        }
        if (dt <= 0f) return

        val dur = durOf(curClip)
        curTime += dt / 1000f
        val looping = if (forcedClip != null) forcedLoop else true
        if (looping) {
            if (curTime >= dur) curTime %= dur
        } else if (curTime >= dur) {
            curTime = dur
            val ended = forcedClip ?: curClip
            forcedClip = null
            forcedLoop = true
            autoGait = gaitFor(speed)
            val target = autoClip()
            switchTo(target, forceRestart = target == curClip)
            endCb?.invoke(ended)
            return
        }

        if (forcedClip == null) {
            autoGait = gaitFor(speed)
            applyAuto()
        }
    }

    // ------------------------------------------------------------------ 内部

    private fun gaitFor(v: Float): Gait {
        val walk = walkThreshold
        val run = maxOf(runThreshold, walk)
        return when {
            v < walk -> Gait.IDLE
            v < run -> Gait.WALK
            else -> Gait.RUN
        }
    }

    private fun autoClip(): String = when (autoGait) {
        Gait.IDLE -> idleClip
        Gait.WALK -> walkClip
        Gait.RUN -> runClip
    }

    private fun applyAuto() {
        val target = autoClip()
        if (target != curClip) switchTo(target)
    }

    private fun durOf(clip: String): Float {
        val d = clips[clip]?.dur ?: FALLBACK_DUR
        return if (d.isNaN() || d <= 0f) FALLBACK_DUR else d
    }

    /**
     * 切到 next：
     *  - next == curClip 且非强制重播 → 不动；
     *  - 强制重播同名 → 时间归零、清掉淡化；
     *  - 不同名 → 旧 clip（时间冻结）成为淡出层，新 clip 从 0 开始，fadeOn = fadeMs > 0。
     */
    private fun switchTo(next: String, forceRestart: Boolean = false) {
        if (next == curClip) {
            if (forceRestart) {
                curTime = 0f
                prevClip = null
                fadeOn = false
                fadeT = 0f
            }
            return
        }
        prevClip = curClip
        prevTime = curTime
        curClip = next
        curTime = 0f
        fadeT = 0f
        fadeOn = fadeMs > 0f
        if (!fadeOn) prevClip = null
    }

    private fun pickClip(group: String, preferred: String): String {
        if (clips.containsKey(preferred)) return preferred
        val candidates = clips.values
            .filter { it.group == group }
            .map { it.name }
            .sortedWith(
                compareBy<String>(
                    { !it.startsWith("St_") },
                    { !it.contains("Forward") },
                    { it },
                )
            )
        return candidates.firstOrNull() ?: preferred
    }

    companion object {
        const val ASSET = "3d/data/native/anim_index.json"

        const val PREFERRED_IDLE = "St_Idle_1"
        const val PREFERRED_WALK = "St_Walk_Forward_1"
        const val PREFERRED_RUN = "St_Run_Forward_1"

        /** 表里没有该 clip 时的兜底时长（秒），与 St_* 实际时长 4s 一致 */
        const val FALLBACK_DUR = 4f

        /** anim_index.json 读不到时的 3 条兜底 clip（与真实表数值一致） */
        private val FALLBACK_CLIPS: Map<String, ClipInfo> = mapOf(
            PREFERRED_IDLE to ClipInfo(PREFERRED_IDLE, 4f, 121, true, "idle"),
            PREFERRED_WALK to ClipInfo(PREFERRED_WALK, 4f, 121, true, "walk"),
            PREFERRED_RUN to ClipInfo(PREFERRED_RUN, 4f, 121, true, "run"),
        )

        /** 从 app assets 读 anim_index.json 构造（阈値/淡化时长取 cfg） */
        fun load(context: Context, cfg: CameraCfg = CameraCfg.load(context)): AnimController {
            val app = context.applicationContext ?: context
            return fromJson(RenderAssets.read(app, ASSET), cfg)
        }

        /** 解析 anim_index.json 文本；null/空/坏 JSON 回退到内置 3 条兜底 clip */
        fun fromJson(animJson: String?, cfg: CameraCfg = CameraCfg.DEFAULT): AnimController {
            val parsed = parseClips(animJson)
            val table = if (parsed.isNotEmpty()) parsed else FALLBACK_CLIPS
            return AnimController(
                rawClips = table,
                fadeMs = cfg.animFadeMs,
                walkThreshold = cfg.walkThreshold,
                runThreshold = cfg.runThreshold,
            )
        }

        private fun parseClips(animJson: String?): Map<String, ClipInfo> {
            if (animJson.isNullOrBlank()) return emptyMap()
            val out = LinkedHashMap<String, ClipInfo>()
            try {
                val root = JSONObject(animJson)
                val clipsObj = root.optJSONObject("clips") ?: return emptyMap()
                val keys = clipsObj.keys()
                while (keys.hasNext()) {
                    val name = keys.next()
                    val o = clipsObj.optJSONObject(name) ?: continue
                    val dur = o.optDouble("dur", 0.0).toFloat()
                    val frames = o.optInt("frames", 0)
                    val loop = o.optBoolean("loop", false)
                    val group = o.optString("group", "other")
                    out[name] = ClipInfo(
                        name = name,
                        dur = if (dur.isNaN() || dur <= 0f) 1f else dur,
                        frames = if (frames < 0) 0 else frames,
                        loop = loop,
                        group = group,
                    )
                }
            } catch (t: Throwable) {
                return emptyMap()
            }
            return out
        }
    }
}
