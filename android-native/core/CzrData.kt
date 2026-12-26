/* ============================================================================
 * 单一数据层（A3）：原生 ⇄ WebView 共用的键值仓库
 *   · 存储：filesDir/czr_data.json（JSON 对象 key→string），键名沿用 czr_* / czr_tv_*
 *   · 原生：CzrData.get/set/all/importJson
 *   · Web：window.Android.dataGet(key) / dataSet(key,val) / dataAll() / dataImport(json)
 *   · 后续：TavernStore / storage.ts 逐步改为优先读写这里（双向桥）
 * ========================================================================== */
package com.czr.replay.core

import android.content.Context
import org.json.JSONObject
import java.io.File

object CzrData {
    private const val FILE = "czr_data.json"
    private val cache = HashMap<String, String>()
    private var loaded = false

    @Synchronized
    private fun load(ctx: Context) {
        if (loaded) return
        runCatching {
            val f = File(ctx.applicationContext.filesDir, FILE)
            if (f.exists()) {
                val o = JSONObject(f.readText())
                for (k in o.keys()) cache[k] = o.optString(k)
            }
        }
        loaded = true
    }

    @Synchronized
    private fun save(ctx: Context) {
        runCatching {
            val o = JSONObject()
            for ((k, v) in cache) o.put(k, v)
            File(ctx.applicationContext.filesDir, FILE).writeText(o.toString())
        }
    }

    @Synchronized
    fun get(ctx: Context, key: String, def: String = ""): String { load(ctx); return cache[key] ?: def }

    @Synchronized
    fun set(ctx: Context, key: String, value: String?) {
        load(ctx)
        if (value == null) cache.remove(key) else cache[key] = value
        save(ctx)
    }

    @Synchronized
    fun all(ctx: Context): String {
        load(ctx)
        val o = JSONObject(); for ((k, v) in cache) o.put(k, v)
        return o.toString()
    }

    /** 导入（合并）一份 JSON 键值；返回导入条数，失败 -1 */
    @Synchronized
    fun importJson(ctx: Context, json: String): Int {
        load(ctx)
        return try {
            val o = JSONObject(json); var n = 0
            for (k in o.keys()) { cache[k] = o.optString(k); n++ }
            save(ctx); n
        } catch (e: Exception) { -1 }
    }
}
