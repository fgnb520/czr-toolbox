/* ============================================================================
 * 原生「检查更新」页
 * - 纯 android.* 控件（不依赖 AndroidX）；样式走 core.GlassUi
 * - 依次尝试三个 update.json 源；后台 Thread 拉取，主线程刷新 UI
 * - 比较 versionCode（API 28+ 用 longVersionCode）判断是否有新版
 * ========================================================================== */
package com.czr.replay.update

import android.app.Activity
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.czr.replay.core.AppInfo
import com.czr.replay.core.GlassUi
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL

class UpdateActivity : Activity() {

    private val sourceUrls = arrayOf(
        "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/update.json",
        "https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/update.json",
        "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/update.json"
    )

    private lateinit var statusText: TextView
    private lateinit var checkBtn: android.widget.Button
    private lateinit var card: LinearLayout
    private lateinit var verText: TextView
    private lateinit var sizeText: TextView
    private lateinit var notesText: TextView
    private lateinit var downloadBtn: android.widget.Button

    private var downloadUrl: String = ""
    private var checking = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = GlassUi.BG
        window.navigationBarColor = GlassUi.BG
        buildUi()
    }

    private fun iconRes(name: String): Int =
        resources.getIdentifier(name, "drawable", packageName)

    private fun backBox(ctx: Activity): FrameLayout {
        val box = FrameLayout(ctx)
        box.layoutParams = LinearLayout.LayoutParams(GlassUi.dp(ctx, 40), GlassUi.dp(ctx, 40))
        box.isClickable = true
        box.contentDescription = "返回"
        box.setOnClickListener { finish() }
        val res = iconRes("ic_back")
        if (res != 0) {
            val iv = ImageView(ctx)
            iv.setImageResource(res)
            iv.setColorFilter(GlassUi.TEXT)
            box.addView(
                iv,
                FrameLayout.LayoutParams(GlassUi.dp(ctx, 24), GlassUi.dp(ctx, 24), Gravity.CENTER)
            )
        } else {
            val tv = GlassUi.text(ctx, "‹", 28f, GlassUi.TEXT)
            tv.gravity = Gravity.CENTER
            box.addView(tv, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        }
        return box
    }

    // ---- UI ----

    private fun buildUi() {
        val ctx = this
        val root = LinearLayout(ctx)
        root.orientation = LinearLayout.VERTICAL
        root.background = GlassUi.liquidPageBg(ctx)
        root.fitsSystemWindows = true

        // 标题栏
        val bar = LinearLayout(ctx)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        val barPadH = GlassUi.dp(ctx, 16)
        bar.setPadding(barPadH, GlassUi.dp(ctx, 14), barPadH, GlassUi.dp(ctx, 8))

        bar.addView(backBox(ctx))

        bar.addView(
            GlassUi.text(ctx, "检查更新", 20f, GlassUi.TEXT, bold = true),
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        val updateRes = iconRes("ic_update")
        if (updateRes != 0) {
            bar.addView(GlassUi.iconBadge(ctx, updateRes, 2, 36))
        }
        root.addView(bar)

        // 可滚动内容
        val scroll = ScrollView(ctx)
        scroll.isFillViewport = true
        scroll.overScrollMode = View.OVER_SCROLL_NEVER
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val col = LinearLayout(ctx)
        col.orientation = LinearLayout.VERTICAL
        val pad = GlassUi.dp(ctx, 16)
        col.setPadding(pad, GlassUi.dp(ctx, 6), pad, GlassUi.dp(ctx, 36))
        scroll.addView(col, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // 当前版本卡片
        val verCard = GlassUi.liquidCard(ctx)
        val verRow = LinearLayout(ctx)
        verRow.orientation = LinearLayout.HORIZONTAL
        verRow.gravity = Gravity.CENTER_VERTICAL
        verRow.addView(
            GlassUi.text(ctx, "当前版本", 14f, GlassUi.MUTED),
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        verRow.addView(GlassUi.text(ctx, AppInfo.version(ctx), 16f, GlassUi.GOLD, bold = true))
        verCard.addView(verRow)

        // 状态文字
        statusText = GlassUi.text(ctx, "点击下方按钮检查更新", 13f, GlassUi.MUTED)
        statusText.setPadding(0, GlassUi.dp(ctx, 10), 0, 0)
        verCard.addView(statusText)
        col.addView(verCard, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // 检查更新按钮
        checkBtn = GlassUi.glassButton(ctx, "检查更新", primary = true) { startCheck() }
        val checkLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        checkLp.topMargin = GlassUi.dp(ctx, 14)
        col.addView(checkBtn, checkLp)

        // 内容卡片（有新版本时显示）
        card = GlassUi.liquidCard(ctx)
        card.visibility = View.GONE
        val cardLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        cardLp.topMargin = GlassUi.dp(ctx, 16)
        col.addView(card, cardLp)

        verText = GlassUi.text(ctx, "", 18f, GlassUi.TEXT, bold = true)
        card.addView(verText)

        sizeText = GlassUi.text(ctx, "", 13f, GlassUi.MUTED)
        sizeText.setPadding(0, GlassUi.dp(ctx, 4), 0, 0)
        card.addView(sizeText)

        val notesLabel = GlassUi.text(ctx, "更新说明", 13f, GlassUi.MUTED)
        notesLabel.setPadding(0, GlassUi.dp(ctx, 12), 0, GlassUi.dp(ctx, 6))
        card.addView(notesLabel)

        // notes 区域：圆角深底
        val notesScroll = ScrollView(ctx)
        notesScroll.overScrollMode = View.OVER_SCROLL_NEVER
        val notesBg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = GlassUi.dp(ctx, 14).toFloat()
            setColor(0xCC0A141F.toInt())
            setStroke(GlassUi.dp(ctx, 1), 0x22FFFFFF)
        }
        notesScroll.background = notesBg
        notesScroll.setPadding(GlassUi.dp(ctx, 12), GlassUi.dp(ctx, 10), GlassUi.dp(ctx, 12), GlassUi.dp(ctx, 10))
        notesText = GlassUi.text(ctx, "", 14f, GlassUi.TEXT)
        notesText.setLineSpacing(0f, 1.2f)
        notesScroll.addView(notesText, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        card.addView(notesScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, GlassUi.dp(ctx, 200)))

        downloadBtn = GlassUi.glassButton(ctx, "下载更新", primary = true) { openDownload() }
        val dlLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        dlLp.topMargin = GlassUi.dp(ctx, 12)
        card.addView(downloadBtn, dlLp)

        setContentView(root)
    }

    // ---- 检查逻辑 ----

    private fun startCheck() {
        if (checking) return
        checking = true
        checkBtn.isEnabled = false
        card.visibility = View.GONE
        statusText.text = "正在检查更新…"
        statusText.setTextColor(GlassUi.MUTED)

        Thread {
            var latest: UpdateInfo? = null
            for (u in sourceUrls) {
                val body = httpGet(u) ?: continue
                val info = parse(body)
                if (info != null) { latest = info; break }
            }
            val currentCode = currentVersionCode()
            runOnUiThread {
                checking = false
                checkBtn.isEnabled = true
                if (isFinishing || isDestroyed) return@runOnUiThread
                val info = latest
                when {
                    info == null -> {
                        card.visibility = View.GONE
                        statusText.text = "检查失败（网络不可用）"
                        statusText.setTextColor(0xFFFF6B6B.toInt())
                    }
                    info.versionCode > currentCode -> showNewVersion(info)
                    else -> {
                        card.visibility = View.GONE
                        statusText.text = "当前已是最新版本"
                        statusText.setTextColor(GlassUi.MUTED)
                    }
                }
            }
        }.start()
    }

    private fun showNewVersion(info: UpdateInfo) {
        statusText.text = "发现新版本"
        statusText.setTextColor(GlassUi.PRIMARY)
        verText.text = info.versionName.ifEmpty { "新版本（${info.versionCode}）" }
        sizeText.text = if (info.size > 0) String.format("%.1f MB", info.size / 1048576.0) else "大小未知"
        notesText.text = info.notes.ifEmpty { "（无更新说明）" }
        downloadUrl = info.pickUrl()
        downloadBtn.isEnabled = downloadUrl.isNotEmpty()
        card.visibility = View.VISIBLE
    }

    private fun openDownload() {
        val u = downloadUrl
        if (u.isEmpty()) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)))
        } catch (_: Exception) {
            Toast.makeText(this, "无法打开下载链接", Toast.LENGTH_SHORT).show()
        }
    }

    private fun currentVersionCode(): Long {
        return try {
            val p = packageManager.getPackageInfo(packageName, 0)
            if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
        } catch (_: Exception) { 0L }
    }

    // ---- 网络与解析 ----

    private fun httpGet(urlStr: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL(urlStr)
            if (url.protocol != "https" && url.protocol != "http") return null
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                instanceFollowRedirects = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "czr-replay-update")
                setRequestProperty("Cache-Control", "no-cache")
                connect()
            }
            if (conn.responseCode !in 200..299) return null
            conn.inputStream.use { input ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > 262144) return null
                    out.write(buf, 0, n)
                }
                out.toString("UTF-8")
            }
        } catch (_: Exception) {
            null
        } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
        }
    }

    private fun parse(body: String): UpdateInfo? {
        return try {
            val o = JSONObject(body)
            val code = when {
                o.has("versionCode") && !o.isNull("versionCode") -> o.optLong("versionCode", 0L)
                else -> 0L
            }
            if (code <= 0L) return null
            val urls = ArrayList<String>()
            val arr: JSONArray? = o.optJSONArray("urls")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val s = arr.optString(i, "")
                    if (s.isNotBlank()) urls.add(s.trim())
                }
            }
            UpdateInfo(
                versionCode = code,
                versionName = o.optString("versionName", "").trim(),
                url = o.optString("url", "").trim(),
                urls = urls,
                size = o.optLong("size", 0L),
                sha256 = o.optString("sha256", "").trim(),
                notes = o.optString("notes", ""),
                force = o.optBoolean("force", false)
            )
        } catch (_: Exception) {
            null
        }
    }

    internal data class UpdateInfo(
        val versionCode: Long,
        val versionName: String,
        val url: String,
        val urls: List<String>,
        val size: Long,
        val sha256: String,
        val notes: String,
        val force: Boolean
    ) {
        fun pickUrl(): String {
            if (url.startsWith("https://")) return url
            urls.firstOrNull { it.startsWith("https://") }?.let { return it }
            return url.ifEmpty { urls.firstOrNull().orEmpty() }
        }
    }
}
