package com.czr.replay.codex

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.czr.replay.core.GlassUi

/**
 * 资料库原生详情页：角色名 + 头像 + 原始皮肤/技能列表 + 原生 3D 预览（CodexModelView）。
 * 数据来自 3d/data/native/roles.json 与 skills.json；点皮肤可切换 3D 预览模型。
 */
class CodexDetailActivity : Activity() {

    companion object {
        const val EXTRA_ROLE_ID = "roleId"
        const val EXTRA_ROLE_NAME = "roleName"
    }

    private val main = Handler(Looper.getMainLooper())
    private var modelView: CodexModelView? = null
    private var overlay: TextView? = null
    private var previewOverlay: FrameLayout? = null
    private var previewCaption: TextView? = null
    private var content: LinearLayout? = null

    private var role: CodexRole? = null
    private var skills: Map<Int, CodexSkill> = emptyMap()
    private var skinRows: List<LinearLayout> = emptyList()
    private var skinIndicators: List<TextView> = emptyList()
    private var selectedSkin = -1
    private val skillIconCache = HashMap<Int, Bitmap?>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = GlassUi.BG
        window.navigationBarColor = GlassUi.BG
        val roleId = intent.getIntExtra(EXTRA_ROLE_ID, 0)
        val roleName = intent.getStringExtra(EXTRA_ROLE_NAME) ?: ""
        buildScaffold(roleName)
        loadData(roleId)
    }

    override fun onResume() {
        super.onResume()
        modelView?.onResume()
    }

    override fun onPause() {
        modelView?.onPause()
        super.onPause()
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

    // ---- 骨架 ----

    private fun buildScaffold(title: String) {
        val ctx = this
        val root = LinearLayout(ctx)
        root.orientation = LinearLayout.VERTICAL
        root.background = GlassUi.liquidPageBg(ctx)

        // 顶栏
        val bar = LinearLayout(ctx)
        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        val pad = CodexUi.dp(ctx, 16f)
        bar.setPadding(pad, CodexUi.dp(ctx, 14f), pad, CodexUi.dp(ctx, 8f))

        bar.addView(backBox(ctx))

        bar.addView(
            GlassUi.text(ctx, if (title.isEmpty()) "角色详情" else title, 20f, GlassUi.TEXT, bold = true),
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        root.addView(bar)

        val scroll = ScrollView(ctx)
        scroll.isFillViewport = true
        scroll.overScrollMode = View.OVER_SCROLL_NEVER
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val col = LinearLayout(ctx)
        col.orientation = LinearLayout.VERTICAL
        col.setPadding(pad, CodexUi.dp(ctx, 6f), pad, CodexUi.dp(ctx, 36f))
        scroll.addView(col, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        content = col
        col.addView(GlassUi.text(ctx, "加载中…", 14f, GlassUi.MUTED))
        setContentView(root)
    }

    // ---- 数据 ----

    private fun loadData(roleId: Int) {
        Thread {
            val roles = try {
                CodexStore.loadRoles(applicationContext)
            } catch (t: Throwable) {
                emptyList()
            }
            val skillMap = try {
                CodexStore.loadSkills(applicationContext)
            } catch (t: Throwable) {
                emptyMap()
            }
            val found = roles.firstOrNull { it.id == roleId }
            main.post {
                if (isFinishing || isDestroyed) return@post
                skills = skillMap
                role = found
                if (found == null) {
                    content?.removeAllViews()
                    content?.addView(GlassUi.text(this, "没有找到该角色的数据（id=$roleId）", 14f, GlassUi.MUTED))
                } else {
                    buildContent(found)
                }
            }
        }.start()
    }

    // ---- 内容 ----

    private fun buildContent(role: CodexRole) {
        val ctx = this
        val col = content ?: return
        col.removeAllViews()

        // 头像 + 名字
        val head = LinearLayout(ctx)
        head.orientation = LinearLayout.HORIZONTAL
        head.gravity = Gravity.CENTER_VERTICAL
        val boxSize = CodexUi.dp(ctx, 84f)
        val bmp = CodexUi.decodeDataUrl(role.icon)
        if (bmp != null) {
            val iconBox = FrameLayout(ctx)
            iconBox.layoutParams = LinearLayout.LayoutParams(boxSize, boxSize)
            iconBox.background = GlassUi.glassBg(20)
            iconBox.clipToOutline = true
            val iv = ImageView(ctx)
            iv.layoutParams = FrameLayout.LayoutParams(boxSize, boxSize)
            iv.scaleType = ImageView.ScaleType.FIT_CENTER
            iv.setImageBitmap(bmp)
            iconBox.addView(iv)
            head.addView(iconBox)
        } else {
            val badgeRes = iconRes("ic_codex")
            if (badgeRes != 0) {
                head.addView(GlassUi.iconBadge(ctx, badgeRes, role.id, 84))
            } else {
                head.addView(CodexUi.placeholder(ctx, role.name, boxSize))
            }
        }
        val nameCol = LinearLayout(ctx)
        nameCol.orientation = LinearLayout.VERTICAL
        val nameLp = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        nameLp.leftMargin = CodexUi.dp(ctx, 14f)
        head.addView(nameCol, nameLp)
        nameCol.addView(GlassUi.text(ctx, role.name, 24f, GlassUi.TEXT, bold = true))
        val stats = "编号 ${role.id} · ${role.skins.size} 套皮肤 · ${role.skills.size} 个技能"
        val statsTv = GlassUi.text(ctx, stats, 12f, GlassUi.MUTED)
        val statsLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        statsLp.topMargin = CodexUi.dp(ctx, 6f)
        nameCol.addView(statsTv, statsLp)
        col.addView(head)

        // 3D 预览（圆角玻璃边框容器）
        col.addView(sectionTitle("3D 预览", "拖动旋转 · 松手自动转"))
        val frame = FrameLayout(ctx)
        val frameBg = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0xCC223248.toInt(), 0xCC111C2B.toInt())
        )
        frameBg.cornerRadius = CodexUi.dp(ctx, 22f).toFloat()
        frameBg.setStroke(CodexUi.dp(ctx, 1f), 0x48FFFFFF)
        frame.background = frameBg
        frame.clipToOutline = true
        val frameLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, CodexUi.dp(ctx, 320f))
        frameLp.topMargin = CodexUi.dp(ctx, 8f)
        col.addView(frame, frameLp)
        previewOverlay = frame

        val mv = CodexModelView(ctx)
        mv.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        frame.addView(mv)
        modelView = mv
        val ov = GlassUi.text(ctx, "加载 3D 模型…", 13f, GlassUi.MUTED)
        ov.gravity = Gravity.CENTER
        ov.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        frame.addView(ov)
        overlay = ov
        mv.onModelsReady = { ok ->
            if (ok) {
                ov.visibility = View.GONE
            } else {
                ov.text = "暂无可预览的 3D 模型"
                ov.visibility = View.VISIBLE
            }
        }

        val cap = GlassUi.text(ctx, "", 12f, GlassUi.MUTED)
        val capLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        capLp.topMargin = CodexUi.dp(ctx, 8f)
        col.addView(cap, capLp)
        previewCaption = cap

        // 皮肤列表（玻璃胶囊 chips）
        col.addView(sectionTitle("皮肤（${role.skins.size}）", "点一下切换 3D 预览"))
        val skinContainer = LinearLayout(ctx)
        skinContainer.orientation = LinearLayout.VERTICAL
        val skinLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        skinLp.topMargin = CodexUi.dp(ctx, 8f)
        col.addView(skinContainer, skinLp)
        val rows = ArrayList<LinearLayout>()
        val inds = ArrayList<TextView>()
        if (role.skins.isEmpty()) {
            skinContainer.addView(GlassUi.text(ctx, "该角色暂无皮肤数据", 13f, GlassUi.MUTED))
        }
        for ((index, skin) in role.skins.withIndex()) {
            val row = LinearLayout(ctx)
            row.orientation = LinearLayout.HORIZONTAL
            row.gravity = Gravity.CENTER_VERTICAL
            row.setPadding(CodexUi.dp(ctx, 14f), CodexUi.dp(ctx, 10f), CodexUi.dp(ctx, 14f), CodexUi.dp(ctx, 10f))
            row.background = skinChipBg(false)
            val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            if (index > 0) lp.topMargin = CodexUi.dp(ctx, 8f)
            row.layoutParams = lp

            val texts = LinearLayout(ctx)
            texts.orientation = LinearLayout.VERTICAL
            row.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            texts.addView(GlassUi.text(ctx, skin.name, 15f, GlassUi.TEXT, bold = true))
            val modelsText = if (skin.models.isEmpty()) "无模型" else TextUtils.join(" · ", skin.models)
            val mt = GlassUi.text(ctx, modelsText, 11f, GlassUi.MUTED)
            mt.maxLines = 2
            mt.ellipsize = TextUtils.TruncateAt.END
            val mtLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            mtLp.topMargin = CodexUi.dp(ctx, 4f)
            texts.addView(mt, mtLp)

            val ind = GlassUi.text(ctx, "点击预览", 11f, GlassUi.MUTED)
            row.addView(ind)

            row.setOnClickListener { selectSkin(index) }
            skinContainer.addView(row)
            rows.add(row)
            inds.add(ind)
        }
        skinRows = rows
        skinIndicators = inds

        // 技能列表
        col.addView(sectionTitle("技能（${role.skills.size}）", "来自 CZR_SKILLS"))
        val skillContainer = LinearLayout(ctx)
        skillContainer.orientation = LinearLayout.VERTICAL
        val skLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        skLp.topMargin = CodexUi.dp(ctx, 8f)
        col.addView(skillContainer, skLp)

        var shown = 0
        for (sid in role.skills) {
            val sk = skills[sid] ?: continue
            skillContainer.addView(buildSkillRow(sk))
            shown++
        }
        if (shown == 0) {
            skillContainer.addView(GlassUi.text(ctx, "该角色暂无技能数据", 13f, GlassUi.MUTED))
        }

        // 默认选中：原皮（没有模型就找第一个有模型的皮肤）
        var initial = role.skins.indexOfFirst { it.base && it.models.isNotEmpty() }
        if (initial < 0) initial = role.skins.indexOfFirst { it.models.isNotEmpty() }
        if (initial >= 0) {
            selectSkin(initial)
        } else if (role.skins.isNotEmpty()) {
            selectSkin(0)
        } else {
            previewCaption?.text = "该角色暂无 3D 模型"
            overlay?.text = "暂无模型"
        }
    }

    /** 皮肤胶囊底：选中=绿色渐变，未选中=液态玻璃 */
    private fun skinChipBg(selected: Boolean): GradientDrawable {
        return if (selected) {
            GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(0xFF2FD67F.toInt(), 0xFF07A653.toInt())
            ).apply {
                cornerRadius = CodexUi.dp(this@CodexDetailActivity, 20f).toFloat()
                setStroke(CodexUi.dp(this@CodexDetailActivity, 1f), 0x66FFFFFF)
            }
        } else {
            GlassUi.glassBg(20)
        }
    }

    private fun sectionTitle(title: String, hint: String): LinearLayout {
        val ctx = this
        val row = LinearLayout(ctx)
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.topMargin = CodexUi.dp(ctx, 20f)
        row.layoutParams = lp
        row.addView(GlassUi.text(ctx, title, 16f, GlassUi.TEXT, bold = true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(GlassUi.text(ctx, hint, 11f, GlassUi.MUTED))
        return row
    }

    private fun buildSkillRow(sk: CodexSkill): LinearLayout {
        val ctx = this
        val row = GlassUi.liquidCard(ctx, LinearLayout.HORIZONTAL)
        row.gravity = Gravity.TOP
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.topMargin = CodexUi.dp(ctx, 8f)
        row.layoutParams = lp

        val iconSize = CodexUi.dp(ctx, 44f)
        val bmp = if (skillIconCache.containsKey(sk.id)) skillIconCache[sk.id] else {
            val b = CodexUi.decodeDataUrl(sk.icon)
            skillIconCache[sk.id] = b
            b
        }
        if (bmp != null) {
            // 游戏原图技能图标 + 圆角裁剪
            val iconBox = FrameLayout(ctx)
            iconBox.layoutParams = LinearLayout.LayoutParams(iconSize, iconSize)
            iconBox.background = GlassUi.glassBg(12)
            iconBox.clipToOutline = true
            val iv = ImageView(ctx)
            iv.layoutParams = FrameLayout.LayoutParams(iconSize, iconSize)
            iv.scaleType = ImageView.ScaleType.FIT_CENTER
            iv.setImageBitmap(bmp)
            iconBox.addView(iv)
            row.addView(iconBox)
        } else {
            val ph = CodexUi.placeholder(ctx, sk.name, iconSize)
            row.addView(ph)
        }

        val texts = LinearLayout(ctx)
        texts.orientation = LinearLayout.VERTICAL
        val tl = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        tl.leftMargin = CodexUi.dp(ctx, 10f)
        row.addView(texts, tl)

        val nameRow = LinearLayout(ctx)
        nameRow.orientation = LinearLayout.HORIZONTAL
        nameRow.gravity = Gravity.CENTER_VERTICAL
        val nameColor = CodexUi.parseHex(sk.color, GlassUi.TEXT)
        nameRow.addView(GlassUi.text(ctx, sk.name.ifEmpty { "技能 ${sk.id}" }, 15f, nameColor, bold = true))

        // 冷却 / 被动 小标签
        val cdText = if (sk.cd > 0) "冷却 ${sk.cd / 1000}s" else "被动"
        val cdTag = GlassUi.text(ctx, cdText, 10f, GlassUi.GOLD, bold = true).apply {
            background = GlassUi.glassBg(8)
            setPadding(CodexUi.dp(ctx, 8f), CodexUi.dp(ctx, 2f), CodexUi.dp(ctx, 8f), CodexUi.dp(ctx, 2f))
        }
        val cdLp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        cdLp.leftMargin = CodexUi.dp(ctx, 8f)
        nameRow.addView(cdTag, cdLp)
        texts.addView(nameRow)

        if (sk.hint.isNotEmpty()) {
            val hint = GlassUi.text(ctx, sk.hint, 11f, GlassUi.MUTED)
            val hl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            hl.topMargin = CodexUi.dp(ctx, 4f)
            texts.addView(hint, hl)
        }

        if (sk.desc.isNotEmpty()) {
            val d = GlassUi.text(ctx, sk.desc, 12f, GlassUi.MUTED)
            d.setLineSpacing(CodexUi.dp(ctx, 3f).toFloat(), 1f)
            val dl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            dl.topMargin = CodexUi.dp(ctx, 5f)
            texts.addView(d, dl)
        }
        return row
    }

    /** 选中第 index 个皮肤：更新高亮 + 切换 3D 预览模型 */
    private fun selectSkin(index: Int) {
        val role = role ?: return
        val skin = role.skins.getOrNull(index) ?: return
        if (selectedSkin == index) return
        selectedSkin = index
        for (i in skinRows.indices) {
            val row = skinRows[i]
            val ind = skinIndicators.getOrNull(i)
            val sel = i == index
            row.background = skinChipBg(sel)
            ind?.text = if (sel) "预览中" else "点击预览"
            ind?.setTextColor(if (sel) 0xFFFFFFFF.toInt() else GlassUi.MUTED)
        }
        previewCaption?.text = "当前皮肤：${skin.name}"
        if (skin.models.isEmpty()) {
            previewOverlay?.let { ov ->
                overlay?.text = "该皮肤暂无模型"
                overlay?.visibility = View.VISIBLE
            }
            modelView?.setModels(emptyList())
            return
        }
        overlay?.text = "加载 3D 模型…"
        overlay?.visibility = View.VISIBLE
        modelView?.setModels(skin.models)
    }
}
