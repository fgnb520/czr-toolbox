package com.czr.replay.codex

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.AbsListView
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import com.czr.replay.core.GlassUi

/**
 * 资料库原生首页（com.czr.replay.codex）：
 * 读取 assets/3d/data/native/roles.json，列出角色头像 + 名字 + 皮肤/技能数量；
 * 点击进入 CodexDetailActivity。只依赖 android.*，不使用 AndroidX。
 */
class CodexActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private var roles: List<CodexRole> = emptyList()
    private var loading = true
    private lateinit var listView: ListView
    private lateinit var emptyView: TextView
    private lateinit var adapter: RoleAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        loadData()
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

    private fun buildUi() {
        val ctx = this
        val pad = CodexUi.dp(ctx, 16f)

        val root = LinearLayout(ctx)
        root.orientation = LinearLayout.VERTICAL
        root.background = GlassUi.liquidPageBg(ctx)
        root.setPadding(pad, CodexUi.dp(ctx, 18f), pad, 0)

        // 顶栏：返回 + 标题
        val header = LinearLayout(ctx)
        header.orientation = LinearLayout.HORIZONTAL
        header.gravity = Gravity.CENTER_VERTICAL

        header.addView(backBox(ctx))

        val titleCol = LinearLayout(ctx)
        titleCol.orientation = LinearLayout.VERTICAL
        header.addView(
            titleCol,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        titleCol.addView(GlassUi.h1(ctx, "资料库"))
        val sub = GlassUi.text(ctx, "角色 · 皮肤 · 技能 · 原生 3D 预览", 12f, GlassUi.MUTED)
        val subLp = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
        subLp.topMargin = CodexUi.dp(ctx, 4f)
        titleCol.addView(sub, subLp)
        root.addView(header)

        val spacer = View(ctx)
        root.addView(spacer, LinearLayout.LayoutParams(1, CodexUi.dp(ctx, 14f)))

        emptyView = GlassUi.text(ctx, "加载中…", 14f, GlassUi.MUTED)
        emptyView.gravity = Gravity.CENTER
        emptyView.setPadding(0, CodexUi.dp(ctx, 48f), 0, CodexUi.dp(ctx, 48f))
        root.addView(emptyView)

        listView = ListView(ctx)
        listView.divider = ColorDrawable(0x18FFFFFF)
        listView.dividerHeight = CodexUi.dp(ctx, 10f)
        listView.setClipToPadding(false)
        listView.setPadding(0, 0, 0, CodexUi.dp(ctx, 28f))
        listView.setSelector(ColorDrawable(Color.TRANSPARENT))
        listView.overScrollMode = View.OVER_SCROLL_NEVER
        adapter = RoleAdapter()
        listView.adapter = adapter
        listView.visibility = View.GONE
        listView.setOnItemClickListener { _, _, position, _ ->
            val role = roles.getOrNull(position) ?: return@setOnItemClickListener
            val intent = Intent(this, CodexDetailActivity::class.java)
            intent.putExtra(CodexDetailActivity.EXTRA_ROLE_ID, role.id)
            intent.putExtra(CodexDetailActivity.EXTRA_ROLE_NAME, role.name)
            startActivity(intent)
        }
        root.addView(
            listView,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        )
        setContentView(root)
    }

    private fun loadData() {
        Thread {
            val loaded = try {
                CodexStore.loadRoles(applicationContext)
            } catch (t: Throwable) {
                emptyList()
            }
            main.post {
                if (isFinishing || isDestroyed) return@post
                loading = false
                roles = loaded
                adapter.notifyDataSetChanged()
                if (roles.isEmpty()) {
                    emptyView.text = "没有读到角色数据（3d/data/native/roles.json）"
                    emptyView.visibility = View.VISIBLE
                    listView.visibility = View.GONE
                } else {
                    emptyView.visibility = View.GONE
                    listView.visibility = View.VISIBLE
                }
            }
        }.start()
    }

    /** 一行 = 液态玻璃卡片：头像徽章 + 名字 + 统计 + 箭头；视图复用 */
    private inner class RoleAdapter : BaseAdapter() {
        private val iconCache = HashMap<Int, Bitmap?>()
        private val codexIconRes = iconRes("ic_codex")

        override fun getCount(): Int = roles.size
        override fun getItem(position: Int): Any? = roles.getOrNull(position)
        override fun getItemId(position: Int): Long = roles.getOrNull(position)?.id?.toLong() ?: -1L

        override fun getView(position: Int, convertView: View?, parent: ViewGroup?): View {
            val ctx = this@CodexActivity
            val reused = convertView as? LinearLayout
            val row = reused ?: LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                val p = CodexUi.dp(ctx, 12f)
                setPadding(p, p, p, p)
                layoutParams = AbsListView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            }
            row.background = GlassUi.liquidCardBg(ctx, 18)
            if (reused != null) row.removeAllViews()
            val role = roles[position]

            // 图标区（固定 52dp：有图显示圆角头像，没图显示矢量图标徽章）
            val boxSize = CodexUi.dp(ctx, 52f)
            val bmp = if (iconCache.containsKey(role.id)) {
                iconCache[role.id]
            } else {
                val b = CodexUi.decodeDataUrl(role.icon)
                iconCache[role.id] = b
                b
            }
            if (bmp != null) {
                val iconBox = FrameLayout(ctx)
                iconBox.layoutParams = LinearLayout.LayoutParams(boxSize, boxSize)
                iconBox.background = GlassUi.glassBg(14)
                iconBox.clipToOutline = true
                val iv = ImageView(ctx)
                iv.layoutParams = FrameLayout.LayoutParams(boxSize, boxSize)
                iv.scaleType = ImageView.ScaleType.FIT_CENTER
                iv.setImageBitmap(bmp)
                iconBox.addView(iv)
                row.addView(iconBox)
            } else {
                val badge = if (codexIconRes != 0) {
                    GlassUi.iconBadge(ctx, codexIconRes, position, 52)
                } else {
                    GlassUi.iconBadge(ctx, android.R.drawable.ic_menu_gallery, position, 52)
                }
                row.addView(badge)
            }

            // 文本区
            val textCol = LinearLayout(ctx)
            textCol.orientation = LinearLayout.VERTICAL
            val textLp = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            textLp.leftMargin = CodexUi.dp(ctx, 12f)
            row.addView(textCol, textLp)

            textCol.addView(GlassUi.text(ctx, role.name, 17f, GlassUi.TEXT, bold = true))
            val stat = "皮肤 ${role.skins.size} 套 · 技能 ${role.skills.size} 个"
            val statTv = GlassUi.text(ctx, stat, 12f, GlassUi.MUTED)
            val statLp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            statLp.topMargin = CodexUi.dp(ctx, 6f)
            textCol.addView(statTv, statLp)

            val arrow = GlassUi.text(ctx, "›", 24f, GlassUi.DIM)
            row.addView(arrow)

            return row
        }
    }
}
