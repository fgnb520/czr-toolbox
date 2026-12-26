/* ============================================================================
 * 原生音频层 · 事件表（读 assets/3d/data/native/sound_map.json）
 *   events: { "<event>": { key, volume?, loop?, spatial?, note? } | null }（bgm:null 会被跳过）
 *   get(event)：先精确匹配；未命中按 "." 逐级去尾回退（gun.fire.10205 → gun.fire → gun）；未知返回 null
 * 线程安全：events 用 ConcurrentHashMap，load 串行；资源缺失时 load 返回 false，不抛异常。
 * ========================================================================== */
package com.czr.replay.audio

import android.content.Context
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/** 一条音效事件：播放用的资源 key、基础音量（0..1）、是否循环、是否空间音 */
data class Event(
    val key: String,
    val volume: Float = 1f,
    val loop: Boolean = false,
    val spatial: Boolean = false,
)

object SoundMap {
    const val ASSET = "3d/data/native/sound_map.json"

    private val events = ConcurrentHashMap<String, Event>()

    @Volatile
    private var loaded = false

    val isLoaded: Boolean
        get() = loaded

    /** 从 assets 读 sound_map.json（只读一次；失败返回 false，不覆盖已有表） */
    @Synchronized
    fun load(ctx: Context): Boolean {
        if (loaded) return true
        return try {
            val text = ctx.applicationContext.assets.open(ASSET)
                .bufferedReader(Charsets.UTF_8).use { it.readText() }
            val root = JSONObject(text)
            val obj = root.optJSONObject("events") ?: JSONObject()
            val fresh = HashMap<String, Event>()
            val names = obj.keys()
            while (names.hasNext()) {
                val name = names.next()
                val o = obj.optJSONObject(name) ?: continue // bgm:null 之类直接跳过
                val key = o.optString("key", "")
                if (key.isEmpty()) continue
                val rawVol = if (o.isNull("volume")) 1f else o.optDouble("volume", 1.0).toFloat()
                val vol = if (rawVol.isFinite()) rawVol.coerceIn(0f, 1f) else 1f
                fresh[name] = Event(
                    key = key,
                    volume = vol,
                    loop = o.optBoolean("loop", false),
                    spatial = o.optBoolean("spatial", false),
                )
            }
            events.clear()
            events.putAll(fresh)
            loaded = true
            true
        } catch (e: Exception) {
            false
        }
    }

    /** 精确匹配 → 按 "." 前缀回退；未知返回 null（依赖已 load 的表） */
    fun get(event: String): Event? {
        var name = event.trim()
        while (name.isNotEmpty()) {
            events[name]?.let { return it }
            val dot = name.lastIndexOf('.')
            if (dot <= 0) break
            name = name.substring(0, dot)
        }
        return null
    }

    /** 同上，未加载时先从 ctx 读表 */
    fun get(ctx: Context, event: String): Event? {
        if (!loaded) load(ctx)
        return get(event)
    }

    /** 当前已加载的事件表快照（调试用） */
    fun all(): Map<String, Event> = HashMap(events)

    @Synchronized
    fun clear() {
        events.clear()
        loaded = false
    }
}
