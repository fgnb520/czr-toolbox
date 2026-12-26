/* ============================================================================
 * 原生「公告」页（com.czr.replay.notice.NoticeActivity）
 * - 液态玻璃风，样式走 core.GlassUi；不依赖 AndroidX
 * - 依次尝试 gh-proxy → raw → jsdelivr 三个源读取 notice.json
 * ========================================================================== */
package com.czr.replay.notice

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Toast
import com.czr.replay.core.GlassUi
import com.czr.replay.core.Net
import org.json.JSONObject

class NoticeActivity : Activity() {

    private lateinit var content: FrameLayout
    private var loading = false

    private data class Notice(
        val show: Boolean,
        val badge: String,
        val title: String,
        val text: String,
        val link: String,
        val linkText: String,
        val action: String,
        val popup: Boolean,
        val home: Boolean
    )

    companion object {
        private const val TIMEOUT_MS = 8000
        private val NOTICE_URLS = arrayOf(
            "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/notice.json",
            "https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/notice.json",
            "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/notice.json"
        )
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = GlassUi.BG
        window.navigationBarColor = GlassUi.BG

        val ctx = this
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            background = GlassUi.liquidPageBg(ctx)
            fitsSystemWindows = true
        }

        // 标题栏：返回图标 + 「公告」
        val bar = FrameLayout(ctx).apply {
            setPadding(GlassUi.dp(ctx, 12), GlassUi.dp(ctx, 8), GlassUi.dp(ctx, 12), GlassUi.dp(ctx, 8))
        }
        bar.addView(
            backBox(ctx),
            FrameLayout.LayoutParams(
                GlassUi.dp(ctx, 40),
                GlassUi.dp(ctx, 40),
                Gravity.START or Gravity.CENTER_VERTICAL
            )
        )
        val title = GlassUi.text(ctx, "公告", 20f, GlassUi.TEXT, bold = true).apply {
            gravity = Gravity.CENTER
        }
        bar.addView(
            title,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        )
        root.addView(
            bar,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        )

        content = FrameLayout(ctx)
        root.addView(
            content,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        )
        setContentView(root)

        loadNotice()
    }

    private fun loadNotice() {
        if (loading) return
        loading = true
        showLoading()
        Thread {
            var found: Notice? = null
            for (u in NOTICE_URLS) {
                val body = Net.get(u, TIMEOUT_MS) ?: continue
                val parsed = parseNotice(body)
                if (parsed != null) {
                    found = parsed
                    break
                }
            }
            runOnUiThread {
                loading = false
                if (isFinishing || isDestroyed) return@runOnUiThread
                val n = found
                if (n != null) showNotice(n) else showError()
            }
        }.start()
    }

    private fun parseNotice(body: String): Notice? {
        return try {
            val o = JSONObject(body)
            Notice(
                show = o.optBoolean("show", true),
                badge = str(o, "badge"),
                title = str(o, "title"),
                text = rawStr(o, "text"),
                link = str(o, "link"),
                linkText = str(o, "linkText"),
                action = str(o, "action"),
                popup = o.optBoolean("popup", true),
                home = o.optBoolean("home", true)
            )
        } catch (_: Throwable) {
            null
        }
    }

    private fun str(o: JSONObject, key: String): String {
        if (!o.has(key) || o.isNull(key)) return ""
        return o.optString(key, "").trim()
    }

    private fun rawStr(o: JSONObject, key: String): String {
        if (!o.has(key) || o.isNull(key)) return ""
        return o.optString(key, "")
    }

    private fun showLoading() {
        content.removeAllViews()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(GlassUi.dp(this@NoticeActivity, 24), GlassUi.dp(this@NoticeActivity, 24), GlassUi.dp(this@NoticeActivity, 24), GlassUi.dp(this@NoticeActivity, 24))
        }
        box.addView(
            GlassUi.text(this, "加载中…", 15f, GlassUi.MUTED).apply { gravity = Gravity.CENTER }
        )
        content.addView(
            box,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
    }

    private fun showNotice(n: Notice) {
        content.removeAllViews()
        val sv = ScrollView(this).apply {
            isFillViewport = true
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(
                GlassUi.dp(this@NoticeActivity, 16),
                GlassUi.dp(this@NoticeActivity, 16),
                GlassUi.dp(this@NoticeActivity, 16),
                GlassUi.dp(this@NoticeActivity, 32)
            )
        }
        val card = GlassUi.liquidCard(this)

        // badge 小标签
        val badge = GlassUi.text(this, n.badge.ifBlank { "公告" }, 12f, GlassUi.TEXT, bold = true).apply {
            background = GlassUi.glassBg(8, primary = true)
            setPadding(
                GlassUi.dp(this@NoticeActivity, 10),
                GlassUi.dp(this@NoticeActivity, 4),
                GlassUi.dp(this@NoticeActivity, 10),
                GlassUi.dp(this@NoticeActivity, 4)
            )
        }
        card.addView(
            badge,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )

        // title 大字
        val title = GlassUi.text(this, n.title.ifBlank { "公告" }, 22f, GlassUi.TEXT, bold = true)
        title.setPadding(0, GlassUi.dp(this, 12), 0, 0)
        title.setLineSpacing(0f, 1.25f)
        card.addView(
            title,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )

        // text 正文（整页可滚动）
        val body = GlassUi.text(this, n.text, 15f, GlassUi.TEXT).apply {
            setLineSpacing(0f, 1.45f)
            setTextIsSelectable(true)
            setPadding(0, GlassUi.dp(this@NoticeActivity, 12), 0, 0)
        }
        card.addView(
            body,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )

        // link 按钮：为空时隐藏
        val link = n.link.trim()
        if (link.isNotEmpty()) {
            val label = n.linkText.trim().ifBlank { "查看" }
            val btn = GlassUi.glassButton(this, label, primary = true) { openLink(link) }
            card.addView(
                btn,
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = GlassUi.dp(this@NoticeActivity, 16)
                }
            )
        }

        col.addView(
            card,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        sv.addView(
            col,
            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        content.addView(
            sv,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
    }

    private fun showError() {
        content.removeAllViews()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(
                GlassUi.dp(this@NoticeActivity, 24),
                GlassUi.dp(this@NoticeActivity, 24),
                GlassUi.dp(this@NoticeActivity, 24),
                GlassUi.dp(this@NoticeActivity, 24)
            )
        }
        val noticeRes = iconRes("ic_notice")
        if (noticeRes != 0) {
            val badge = GlassUi.iconBadge(this, noticeRes, 0, 56)
            box.addView(
                badge,
                LinearLayout.LayoutParams(GlassUi.dp(this, 56), GlassUi.dp(this, 56)).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    bottomMargin = GlassUi.dp(this@NoticeActivity, 14)
                }
            )
        }
        box.addView(
            GlassUi.text(this, "公告加载失败（网络不可用）", 15f, GlassUi.TEXT).apply {
                gravity = Gravity.CENTER
            },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        val retry = GlassUi.glassButton(this, "重试") { loadNotice() }
        box.addView(
            retry,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = GlassUi.dp(this@NoticeActivity, 14)
                gravity = Gravity.CENTER_HORIZONTAL
            }
        )
        content.addView(
            box,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
    }

    private fun openLink(link: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)))
        } catch (_: Exception) {
            Toast.makeText(this, "链接打开失败", Toast.LENGTH_SHORT).show()
        }
    }
}
