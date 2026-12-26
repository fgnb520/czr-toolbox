/* ============================================================================
 * 网络小工具：HttpURLConnection GET（纯 Android SDK）
 * - 跟随 HTTP 3xx 跳转（含跨协议，最多 5 次）
 * - 仅 HTTP 200 返回 UTF-8 文本；任何异常返回 null，不向上抛
 * ========================================================================== */
package com.czr.replay.core

import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

object Net {
    private const val MAX_REDIRECTS = 5

    fun get(url: String, timeoutMs: Int = 8000): String? {
        var current = url
        try {
            var jumps = 0
            while (jumps <= MAX_REDIRECTS) {
                val target = URL(current)
                if (target.protocol != "http" && target.protocol != "https") return null
                val conn = (target.openConnection() as? HttpURLConnection) ?: return null
                try {
                    conn.requestMethod = "GET"
                    conn.connectTimeout = timeoutMs
                    conn.readTimeout = timeoutMs
                    conn.instanceFollowRedirects = false
                    conn.setRequestProperty("Accept", "application/json, text/plain, */*")
                    conn.setRequestProperty("User-Agent", "czr-replay-net")
                    conn.connect()
                    val code = conn.responseCode
                    if (code == HttpURLConnection.HTTP_OK) {
                        return InputStreamReader(conn.inputStream, Charsets.UTF_8).use { it.readText() }
                    }
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        val location = conn.getHeaderField("Location") ?: return null
                        current = URL(target, location).toString()
                        jumps++
                        continue
                    }
                    return null
                } finally {
                    conn.disconnect()
                }
            }
            return null
        } catch (_: Throwable) {
            return null
        }
    }
}
