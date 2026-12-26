/* ============================================================================
 * 原生「录像列表」页：扫描本机 .rcd 录像，按修改时间倒序展示，点击进旧版回放页
 * 纯 android.* 实现（不依赖 AndroidX），不申请任何权限（读不到就当空列表）
 * ========================================================================== */
package com.czr.replay.replay

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.czr.replay.core.GlassUi
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ReplayListActivity : Activity() {

    companion object {
        private const val MAX_ITEMS = 200
        private const val MAIN_ACTIVITY = "com.czr.replay.MainActivity"

        /** 候选目录：按顺序找第一个真有 .rcd 的目录 */
        private val CANDIDATE_DIRS = listOf(
            "/sdcard/Download/DSH-Go/录像",
            "/sdcard/Download/超自然回放",
            "/sdcard/Download/DSH-Go",
            "/sdcard/Download"
        )
    }

    private data class RcdFile(val path: String, val name: String, val size: Long, val mtime: Long)

    private val main = Handler(Looper.getMainLooper())
    private val timeFmt = SimpleDateFormat("MM-dd HH:mm", Locale.getDefault())
    private var listHost: LinearLayout? = null
    private var dirText: TextView? = null
    private var countText: TextView? = null
    private var scanSeq = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            window.statusBarColor = GlassUi.BG
            window.navigationBarColor = GlassUi.BG
        } catch (_: Throwable) {}
        buildUi()
    }

    override fun onResume() {
        super.onResume()
        scan()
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

    // ---------------- UI ----------------

    private fun buildUi() {
        val ctx = this
        val pad = GlassUi.dp(ctx, 16)
        val root = LinearLayout(ctx)
        root.orientation = LinearLayout.VERTICAL
        root.background = GlassUi.liquidPageBg(ctx)
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars())
                v.setPadding(0, bars.top, 0, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(0, insets.systemWindowInsetTop, 0, insets.systemWindowInsetBottom)
            }
            insets
        }

        // 标题栏：返回 + 「录像回放」+ 刷新
        val bar = LinearLayout(ctx)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.setPadding(pad, GlassUi.dp(ctx, 10), pad, GlassUi.dp(ctx, 6))

        bar.addView(backBox(ctx), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        val title = GlassUi.text(ctx, "录像回放", 20f, GlassUi.TEXT, bold = true)
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
            leftMargin = GlassUi.dp(ctx, 4)
        })

        val refresh = GlassUi.glassButton(ctx, "刷新") { scan() }
        refresh.textSize = 13f
        refresh.minHeight = GlassUi.dp(ctx, 40)
        bar.addView(refresh, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // 顶部信息卡：实际使用的目录 + 数量
        val infoCard = GlassUi.liquidCard(ctx)
        dirText = GlassUi.text(ctx, "目录：扫描中…", 12f, GlassUi.MUTED)
        countText = GlassUi.text(ctx, "", 12f, GlassUi.MUTED)
        infoCard.addView(dirText, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        infoCard.addView(countText, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = GlassUi.dp(ctx, 4)
        })
        root.addView(infoCard, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            leftMargin = pad
            rightMargin = pad
            topMargin = GlassUi.dp(ctx, 4)
            bottomMargin = GlassUi.dp(ctx, 6)
        })

        // 列表
        val scroll = ScrollView(ctx)
        scroll.isFillViewport = true
        scroll.overScrollMode = View.OVER_SCROLL_NEVER
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val list = LinearLayout(ctx)
        list.orientation = LinearLayout.VERTICAL
        list.setPadding(pad, GlassUi.dp(ctx, 6), pad, GlassUi.dp(ctx, 28))
        scroll.addView(list, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        listHost = list

        setContentView(root)
    }

    // ---------------- 扫描 ----------------

    private fun scan() {
        val seq = ++scanSeq
        dirText?.text = "目录：扫描中…"
        countText?.text = ""
        Thread {
            val attempted = ArrayList<Pair<String, String>>()
            var usedDir: String? = null
            var files: List<RcdFile> = emptyList()

            for (raw in CANDIDATE_DIRS) {
                val dir = File(raw)
                if (!dir.isDirectory) {
                    attempted.add(raw to "目录不存在")
                    continue
                }
                val children: Array<File>? = try {
                    dir.listFiles()
                } catch (_: Throwable) {
                    null
                }
                if (children == null) {
                    attempted.add(raw to "读不到")
                    continue
                }
                val rcds = children.filter { f ->
                    try {
                        f.isFile && f.name.endsWith(".rcd", ignoreCase = true)
                    } catch (_: Throwable) {
                        false
                    }
                }
                if (rcds.isEmpty()) {
                    attempted.add(raw to "没有 .rcd")
                    continue
                }
                val mapped = ArrayList<RcdFile>()
                for (f in rcds) {
                    try {
                        mapped.add(RcdFile(f.absolutePath, f.name, f.length(), f.lastModified()))
                    } catch (_: Throwable) {
                        // 单个文件元数据读不到就跳过
                    }
                }
                if (mapped.isEmpty()) {
                    attempted.add(raw to "读不到")
                    continue
                }
                mapped.sortWith(compareByDescending<RcdFile> { it.mtime }.thenBy { it.name })
                usedDir = raw
                files = mapped.take(MAX_ITEMS)
                break
            }

            main.post {
                if (seq != scanSeq || isFinishing || isDestroyed) return@post
                render(usedDir, files, attempted)
            }
        }.start()
    }

    private fun render(usedDir: String?, files: List<RcdFile>, attempted: List<Pair<String, String>>) {
        val ctx = this
        val host = listHost ?: return
        dirText?.text = if (usedDir != null) "目录：$usedDir" else "目录：未找到含 .rcd 的目录"
        countText?.text = when {
            usedDir == null -> "依次尝试了 ${attempted.size} 个目录"
            files.size >= MAX_ITEMS -> "共 ${files.size} 个录像（只显示最近 $MAX_ITEMS 个）"
            else -> "共 ${files.size} 个录像"
        }
        host.removeAllViews()
        if (files.isEmpty()) {
            renderEmpty(host, attempted)
            return
        }
        for (f in files) {
            host.addView(buildRow(f), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = GlassUi.dp(ctx, 10)
            })
        }
    }

    private fun renderEmpty(host: LinearLayout, attempted: List<Pair<String, String>>) {
        val ctx = this
        val box = LinearLayout(ctx)
        box.orientation = LinearLayout.VERTICAL
        box.gravity = Gravity.CENTER_HORIZONTAL
        box.setPadding(GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 44), GlassUi.dp(ctx, 16), GlassUi.dp(ctx, 24))

        val replayRes = iconRes("ic_replay")
        if (replayRes != 0) {
            val badge = GlassUi.iconBadge(ctx, replayRes, 2, 64)
            box.addView(badge, LinearLayout.LayoutParams(GlassUi.dp(ctx, 64), GlassUi.dp(ctx, 64)).apply {
                bottomMargin = GlassUi.dp(ctx, 16)
            })
        }
        val title = GlassUi.text(ctx, "没找到录像（.rcd）", 17f, GlassUi.TEXT, bold = true)
        title.gravity = Gravity.CENTER
        box.addView(title, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        val hint = GlassUi.text(ctx, "依次尝试了这些目录：", 12f, GlassUi.MUTED)
        hint.gravity = Gravity.CENTER
        box.addView(hint, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = GlassUi.dp(ctx, 12)
        })
        for ((dir, why) in attempted) {
            val line = GlassUi.text(ctx, "$dir（$why）", 12f, GlassUi.MUTED)
            line.gravity = Gravity.CENTER
            line.setLineSpacing(0f, 1.25f)
            box.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = GlassUi.dp(ctx, 4)
            })
        }
        host.addView(box, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    private fun buildRow(f: RcdFile): View {
        val ctx = this
        val card = GlassUi.liquidCard(ctx, LinearLayout.HORIZONTAL)
        card.gravity = Gravity.CENTER_VERTICAL
        card.isClickable = true
        card.contentDescription = "回放 ${stripExt(f.name)}"

        val replayRes = iconRes("ic_replay")
        if (replayRes != 0) {
            card.addView(GlassUi.iconBadge(ctx, replayRes, 0, 40), LinearLayout.LayoutParams(GlassUi.dp(ctx, 40), GlassUi.dp(ctx, 40)).apply {
                rightMargin = GlassUi.dp(ctx, 12)
            })
        }

        val col = LinearLayout(ctx)
        col.orientation = LinearLayout.VERTICAL

        val nameTv = GlassUi.text(ctx, stripExt(f.name), 15f, GlassUi.TEXT, bold = true)
        nameTv.maxLines = 2
        nameTv.ellipsize = TextUtils.TruncateAt.MIDDLE
        col.addView(nameTv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        val metaTv = GlassUi.text(ctx, "${fmtSize(f.size)} · ${timeFmt.format(Date(f.mtime))}", 12f, GlassUi.MUTED)
        col.addView(metaTv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = GlassUi.dp(ctx, 4)
        })

        card.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
            rightMargin = GlassUi.dp(ctx, 8)
        })
        card.addView(GlassUi.text(ctx, "›", 22f, GlassUi.MUTED), LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { gravity = Gravity.CENTER_VERTICAL })

        card.setOnClickListener { openReplay(f.path) }
        return card
    }

    // ---------------- 动作 ----------------

    private fun openReplay(path: String) {
        val intent = Intent().apply {
            setClassName("com.czr.replay", MAIN_ACTIVITY)
            putExtra("path", path)
            putExtra("page", "replay")
        }
        try {
            startActivity(intent)
        } catch (t: Throwable) {
            Toast.makeText(this, "启动回放失败：" + (t.message ?: t.javaClass.simpleName), Toast.LENGTH_SHORT).show()
        }
    }

    private fun stripExt(name: String): String {
        return if (name.length > 4 && name.endsWith(".rcd", ignoreCase = true)) {
            name.substring(0, name.length - 4)
        } else name
    }

    private fun fmtSize(bytes: Long): String {
        val kb = bytes / 1024.0
        return if (kb >= 1024.0) String.format(Locale.US, "%.1f MB", kb / 1024.0)
        else String.format(Locale.US, "%.1f KB", kb)
    }
}
