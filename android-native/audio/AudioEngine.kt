/* ============================================================================
 * 原生音频层 · 播放引擎（纯 android.*：SoundPool 短音 + MediaPlayer BGM）
 *
 * 数据源：assets/3d/data/native/sounds_pack_index.json + sounds_pack.bin
 *   index.keys[key] = [{off,len}, ...]（每 key 1~2 段随机变体，WAV 原始字节）
 *   bin 会被复制到 cacheDir（SoundPool.load / MediaPlayer.setDataSource 需要一个可 seek 的 fd），
 *   asset 在 APK 里可能是压缩的，所以不直接依赖 AssetManager.openFd。
 *
 * 对外 API（全部线程安全，缺资源/缺 key 一律静默返回 false，不抛异常）：
 *   init(ctx): Boolean                 加载 index + 预载全部 clip（幂等）
 *   play(ctx, event, volumeScale=1f)   按事件名播（sound_map 的 key/volume/loop；支持前缀回退）
 *   playKey(ctx, key, volume=1f)       按 pack key 播（随机选一个变体）
 *   playBgm(ctx, key): Boolean         用 MediaPlayer 循环播 BGM（pack 或 sound_map 里有才播，没有返回 false）
 *   stopBgm()
 *   stopLoop(key)                      停某个循环事件（如 item.use.jetpack_loop）
 *   setMuted(b)                        静音（同时停掉循环音与 BGM，SoundPool 保留已加载的采样）
 *   release()                          释放 SoundPool / MediaPlayer / 临时文件
 * ========================================================================== */
package com.czr.replay.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.SoundPool
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.Random
import java.util.concurrent.ConcurrentHashMap

object AudioEngine {
    private const val INDEX_ASSET = "3d/data/native/sounds_pack_index.json"
    private const val BIN_ASSET = "3d/data/native/sounds_pack.bin"
    private const val TMP_NAME = "czr_sounds_pack.bin"
    private const val MAX_STREAMS = 16
    private const val PRIORITY = 1

    private val lock = Any()
    private val rand = Random()

    @Volatile
    private var initialized = false

    @Volatile
    private var muted = false

    private var pool: SoundPool? = null
    private var binFile: File? = null
    private var binStream: FileInputStream? = null

    /** key → SoundPool sampleId 列表（与 index 里的 clip 一一对应） */
    private val samples = HashMap<String, IntArray>()

    /** key → [[off, len], ...]（BGM 选段用） */
    private val spans = HashMap<String, List<LongArray>>()

    /** 已加载完成的 sampleId（SoundPool 异步加载回调写入，无锁集合避免锁顺序问题） */
    private val loadedIds: MutableSet<Int> = ConcurrentHashMap.newKeySet()

    /** 正在循环的 SoundPool streamId：key → streamId */
    private val loopStreams = HashMap<String, Int>()

    private var bgmPlayer: MediaPlayer? = null
    private var bgmStream: FileInputStream? = null
    private var bgmKey: String? = null

    val isReady: Boolean
        get() = initialized

    val isMuted: Boolean
        get() = muted

    val bgmPlayingKey: String?
        get() = synchronized(lock) { bgmKey }

    // ------------------------------------------------------------------ init

    /** 加载 index、复制 bin 到 cacheDir、创建 SoundPool 并预载全部 clip；重复调用直接返回 true */
    fun init(ctx: Context): Boolean = synchronized(lock) {
        if (initialized) return true
        try {
            doInit(ctx.applicationContext)
            true
        } catch (e: Exception) {
            cleanupLocked()
            false
        }
    }

    private fun doInit(app: Context) {
        SoundMap.load(app)

        val indexText = app.assets.open(INDEX_ASSET)
            .bufferedReader(Charsets.UTF_8).use { it.readText() }
        val root = JSONObject(indexText)
        val binAsset = "3d/data/native/" + root.optString("bin", "sounds_pack.bin")
        val expectedBytes = root.optLong("bytes", -1L)

        // 1) asset → cacheDir/czr_sounds_pack.bin（长度一致则复用，不重复写）
        val dst = File(app.cacheDir, TMP_NAME)
        if (!dst.exists() || (expectedBytes > 0 && dst.length() != expectedBytes)) {
            val tmp = File(app.cacheDir, TMP_NAME + ".tmp")
            app.assets.open(binAsset).use { input ->
                FileOutputStream(tmp).use { out -> input.copyTo(out, 64 * 1024) }
            }
            if (dst.exists()) dst.delete()
            if (!tmp.renameTo(dst)) {
                tmp.copyTo(dst, overwrite = true)
                tmp.delete()
            }
        }

        // 2) 解析 index → spans
        val newSpans = HashMap<String, List<LongArray>>()
        val keysObj = root.optJSONObject("keys")
        if (keysObj != null) {
            val kit = keysObj.keys()
            while (kit.hasNext()) {
                val key = kit.next()
                val arr = keysObj.optJSONArray(key) ?: continue
                val list = ArrayList<LongArray>(arr.length())
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val off = o.optLong("off", -1L)
                    val len = o.optLong("len", 0L)
                    if (off >= 0 && len > 0 && (expectedBytes <= 0 || off + len <= expectedBytes)) {
                        list.add(longArrayOf(off, len))
                    }
                }
                if (list.isNotEmpty()) newSpans[key] = list
            }
        }
        if (newSpans.isEmpty()) throw IllegalStateException("sounds_pack_index.json 没有可用 clip")

        // 3) SoundPool（API 26+）预载全部 clip：load(fd, off, len, priority)
        val sp = SoundPool.Builder()
            .setMaxStreams(MAX_STREAMS)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            .build()
        pool = sp
        loadedIds.clear()
        sp.setOnLoadCompleteListener { _, sampleId, status ->
            if (status == 0) loadedIds.add(sampleId) else loadedIds.remove(sampleId)
        }

        val stream = FileInputStream(dst)
        binStream = stream
        binFile = dst
        val newSamples = HashMap<String, IntArray>(newSpans.size)
        for ((key, list) in newSpans) {
            val ids = ArrayList<Int>(list.size)
            for (s in list) {
                val id = try {
                    sp.load(stream.fd, s[0], s[1], PRIORITY)
                } catch (e: Exception) {
                    0
                }
                if (id > 0) ids.add(id)
            }
            if (ids.isNotEmpty()) newSamples[key] = ids.toIntArray()
        }
        if (newSamples.isEmpty()) throw IllegalStateException("SoundPool 没有加载到任何 clip")

        spans.clear()
        spans.putAll(newSpans)
        samples.clear()
        samples.putAll(newSamples)
        initialized = true
    }

    private fun ensure(ctx: Context?): Boolean {
        if (initialized) return true
        if (ctx == null) return false
        return init(ctx)
    }

    // ------------------------------------------------------------------ play

    /** 按 sound_map 事件名播放；返回是否成功提交给 SoundPool（未知事件/静音/未初始化返回 false） */
    fun play(ctx: Context, event: String, volumeScale: Float = 1f): Boolean {
        synchronized(lock) {
            if (muted) return false
            if (!ensure(ctx)) return false
            val ev = SoundMap.get(ctx.applicationContext, event) ?: return false
            return playKeyLocked(ev.key, ev.volume * safeScale(volumeScale), ev.loop)
        }
    }

    /** 按 pack key 播放（随机选一个变体）；未知 key 静默返回 false */
    fun playKey(ctx: Context, key: String, volume: Float = 1f): Boolean {
        synchronized(lock) {
            if (muted) return false
            if (!ensure(ctx)) return false
            return playKeyLocked(key, safeScale(volume), loop = false)
        }
    }

    private fun playKeyLocked(key: String, volume: Float, loop: Boolean): Boolean {
        val ids = samples[key] ?: return false
        if (ids.isEmpty()) return false
        val sp = pool ?: return false
        // 优先从加载完成的采样里随机；一个都没完成时仍用任意 id 试一次（SoundPool 对未就绪采样静默忽略）
        val ready = ids.filter { loadedIds.contains(it) }
        val pick = if (ready.isNotEmpty()) ready[rand.nextInt(ready.size)] else ids[rand.nextInt(ids.size)]
        return try {
            if (loop) {
                // 同一 key 的循环音只保留一路，避免事件重入叠音
                loopStreams.remove(key)?.let { old ->
                    try { sp.stop(old) } catch (_: Exception) {}
                }
                val sid = sp.play(pick, volume, volume, PRIORITY, -1, 1f)
                if (sid > 0) {
                    loopStreams[key] = sid
                    true
                } else false
            } else {
                sp.play(pick, volume, volume, PRIORITY, 0, 1f) > 0
            }
        } catch (e: Exception) {
            false
        }
    }

    /** 停掉某个 key 的循环音（play 的 loop 事件）；没有在循环返回 false */
    fun stopLoop(key: String): Boolean {
        synchronized(lock) {
            val sp = pool ?: return false
            val sid = loopStreams.remove(key) ?: return false
            return try {
                sp.stop(sid)
                true
            } catch (e: Exception) {
                false
            }
        }
    }

    // ------------------------------------------------------------------- bgm

    /**
     * 用 MediaPlayer 循环播放 BGM。key 先按 pack key 找；找不到再按 sound_map 事件名解析（如 "bgm.default"）。
     * 当前 sounds.js 没有 BGM key，所以现状下无匹配时静默返回 false。
     */
    fun playBgm(ctx: Context, key: String): Boolean {
        synchronized(lock) {
            if (muted) return false
            if (!ensure(ctx)) return false
            val realKey = resolveBgmKey(ctx.applicationContext, key) ?: return false
            val list = spans[realKey] ?: return false
            val file = binFile ?: return false

            stopBgmLocked()

            val span = list[if (list.size == 1) 0 else rand.nextInt(list.size)]
            val stream = try {
                FileInputStream(file)
            } catch (e: Exception) {
                return false
            }
            val player = MediaPlayer()
            return try {
                player.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                player.setDataSource(stream.fd, span[0], span[1])
                player.isLooping = true
                player.setVolume(1f, 1f)
                player.prepare()
                player.start()
                bgmPlayer = player
                bgmStream = stream
                bgmKey = realKey
                true
            } catch (e: Exception) {
                try { player.release() } catch (_: Exception) {}
                try { stream.close() } catch (_: Exception) {}
                false
            }
        }
    }

    private fun resolveBgmKey(ctx: Context, key: String): String? {
        if (spans.containsKey(key)) return key
        val ev = SoundMap.get(ctx, key) ?: return null
        return if (spans.containsKey(ev.key)) ev.key else null
    }

    fun stopBgm() {
        synchronized(lock) { stopBgmLocked() }
    }

    private fun stopBgmLocked() {
        bgmPlayer?.let { p ->
            try { p.stop() } catch (_: Exception) {}
            try { p.release() } catch (_: Exception) {}
        }
        bgmPlayer = null
        try { bgmStream?.close() } catch (_: Exception) {}
        bgmStream = null
        bgmKey = null
    }

    // ---------------------------------------------------------------- mute/rel

    /** 静音开关：静音时停掉循环音与 BGM；已加载的采样保留，取消静音后可直接再播 */
    fun setMuted(b: Boolean) {
        synchronized(lock) {
            muted = b
            if (b) {
                stopBgmLocked()
                stopLoopsLocked()
            }
        }
    }

    /** 停掉全部循环音（不释放 SoundPool） */
    fun stopLoops() {
        synchronized(lock) { stopLoopsLocked() }
    }

    private fun stopLoopsLocked() {
        val sp = pool
        if (sp != null) {
            for (sid in loopStreams.values) {
                try { sp.stop(sid) } catch (_: Exception) {}
            }
        }
        loopStreams.clear()
    }

    /** 释放全部原生资源，可再次 init */
    fun release() {
        synchronized(lock) { cleanupLocked() }
    }

    private fun cleanupLocked() {
        stopBgmLocked()
        stopLoopsLocked()
        try { pool?.release() } catch (_: Exception) {}
        pool = null
        try { binStream?.close() } catch (_: Exception) {}
        binStream = null
        try { binFile?.delete() } catch (_: Exception) {}
        binFile = null
        loadedIds.clear()
        samples.clear()
        spans.clear()
        initialized = false
    }

    private fun safeScale(v: Float): Float = if (v.isFinite()) v.coerceIn(0f, 1f) else 0f
}
