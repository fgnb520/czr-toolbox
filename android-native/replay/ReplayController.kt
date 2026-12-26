/* ============================================================================
 * 回放控制层（纯逻辑，可从 WebView/原生/其它语言复用）
 * 职责：时间轴（时间/时长/播放/倍速/循环）、选中玩家、对局片段（上一场/下一场）、
 *       视图模式（第一/第三人称）、速度范围；**不碰 UI 与 WebView**。
 * 与渲染层约定：Controller → 指令字符串（cmd()）→ 渲染桥；渲染桥回传事件 → onEvent()
 * 换语言时：读 docs/回放-原生面板与逻辑分割.md 的「协议表」，照表实现即可。
 * ========================================================================== */
package com.czr.replay.replay

class ReplayController(
    durationMs: Long = 0L
) {
    var duration: Long = maxOf(0L, durationMs)
        private set
    var time: Long = 0L
        private set
    var playing: Boolean = false
        private set
    var speed: Float = 1f
        private set
    var loop: Boolean = false
        private set
    var selectedPlayer: Int = -1
        private set
    var cameraMode: String = "tp"        // "tp" 第三人称 | "fp" 第一人称
        private set
    private val fightStarts = ArrayList<Long>()   // 每场战斗起点（毫秒）

    companion object {
        val SPEEDS = floatArrayOf(0.25f, 0.5f, 1f, 1.5f, 2f, 4f)
        const val FRAME_STEP = 1000L / 30       // 30fps 单帧步进
    }

    fun setDuration(ms: Long) { duration = maxOf(0L, ms); if (time > duration) time = duration }
    fun setFights(starts: List<Long>) { fightStarts.clear(); fightStarts.addAll(starts.sorted()) }
    fun fights(): List<Long> = fightStarts

    fun seek(ms: Long) { time = ms.coerceIn(0L, duration) }
    fun play() { playing = true }
    fun pause() { playing = false }
    fun toggle() { playing = !playing }
    fun setSpeed(s: Float) { speed = s.coerceIn(0.25f, 4f) }
    fun nextSpeed(): Float { val i = SPEEDS.indexOfFirst { it >= speed - 1e-3f }; speed = SPEEDS[if (i < 0 || i == SPEEDS.size - 1) 0 else i + 1]; return speed }
    fun setLoop(on: Boolean) { loop = on }
    fun select(e: Int) { selectedPlayer = e }
    fun setCamera(mode: String) { cameraMode = if (mode == "fp") "fp" else "tp" }
    fun step(forward: Boolean = true) { seek(time + if (forward) FRAME_STEP else -FRAME_STEP) }

    /** 按 dt 推进时间；到末尾时：loop → 回到 0，否则暂停 */
    fun advance(dtMs: Long) {
        if (!playing) return
        var t = time + (dtMs * speed).toLong()
        if (t >= duration) { if (loop) t %= maxOf(1L, duration) else { t = duration; playing = false } }
        time = t.coerceIn(0L, duration)
    }

    fun currentFightIndex(): Int = fightStarts.indexOfLast { it <= time }
    fun nextFight() { val i = currentFightIndex(); val j = fightStarts.indexOfFirst { it > time }; if (j >= 0) seek(fightStarts[j]) }
    fun prevFight() { val i = currentFightIndex(); if (i > 0) seek(fightStarts[i - 1]) else seek(0L) }
    fun gotoFight(i: Int) { if (i in fightStarts.indices) seek(fightStarts[i]) }

    /** 生成渲染层指令（JSON 字符串），渲染桥可直接 eval */
    fun cmd(): String = "{\"t\":$time,\"playing\":$playing,\"speed\":$speed,\"loop\":$loop,\"sel\":$selectedPlayer,\"cam\":\"$cameraMode\"}"
}
