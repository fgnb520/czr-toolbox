/* ============================================================================
 * 原生壳（大框架）：只做「容器 + 页面切换动画 + 底部导航 + BackNav」
 * 页面全部来自 PageRegistry（首页 home / 我的 me 是 CzrPage 插件）→ 可开关、可替换、可被插件/AI 接管
 * 视觉：液态玻璃 v3（底部导航玻璃化 + 矢量图标 + 液体启动页）
 * ========================================================================== */
package com.czr.replay.home

import android.app.Activity
import android.content.Intent
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.czr.replay.core.*
import com.czr.replay.codex.CodexActivity
import com.czr.replay.tavern.TavernActivity

class HomeActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var pageHost: FrameLayout
    private lateinit var tabHome: LinearLayout
    private lateinit var tabMe: LinearLayout
    private lateinit var iconHome: ImageView
    private lateinit var iconMe: ImageView
    private lateinit var lblHome: TextView
    private lateinit var lblMe: TextView
    private lateinit var navBar: FrameLayout
    private lateinit var navPill: View
    private var currentRoute = "home"
    private lateinit var backNav: BackNav

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CrashLog.install(this)
        backNav = BackNav(this)
        registerModules()
        registerPages()

        root = FrameLayout(this)
        root.setBackground(GlassUi.liquidPageBg(this))
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        pageHost = FrameLayout(this)
        col.addView(pageHost, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        // ===== 底部导航（液态玻璃底 + 高亮药丸滑动 + 图标弹跳 + 颜色过渡）=====
        navBar = FrameLayout(this).apply {
            background = navBarBg()
            elevation = GlassUi.dp(this@HomeActivity, 8).toFloat()
        }
        // 顶部细分隔亮线
        navBar.addView(View(this).apply { setBackgroundColor(0x33FFFFFF) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, GlassUi.dp(this@HomeActivity, 1)))
        navPill = View(this).apply { background = navPillBg() }
        navBar.addView(navPill, FrameLayout.LayoutParams(0, GlassUi.dp(this@HomeActivity, 42)).apply {
            topMargin = GlassUi.dp(this@HomeActivity, 8)
        })
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, GlassUi.dp(this@HomeActivity, 6), 0, GlassUi.dp(this@HomeActivity, 4))
        }
        tabHome = buildTab("首页", "ic_home") { showPage("home") }
        tabMe = buildTab("我的", "ic_me") { showPage("me") }
        iconHome = tabHome.getChildAt(0) as ImageView; lblHome = tabHome.getChildAt(1) as TextView
        iconMe = tabMe.getChildAt(0) as ImageView; lblMe = tabMe.getChildAt(1) as TextView
        row.addView(tabHome, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(tabMe, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        navBar.addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        navBar.post {
            val w = navBar.width / 2
            navPill.layoutParams = FrameLayout.LayoutParams(w - GlassUi.dp(this, 20), GlassUi.dp(this, 42)).apply {
                topMargin = GlassUi.dp(this@HomeActivity, 8); leftMargin = GlassUi.dp(this@HomeActivity, 10)
            }
            navPill.requestLayout()
        }
        col.addView(navBar)
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        backNav.attachEdgeSwipe(root)
        backNav.onBack = { if (currentRoute == "me") { showPage("home"); true } else false }
        // AI 能切页面
        AiController.navigate = { r -> if (PageRegistry.get(r) != null) { showPage(r); true } else false }

        // 首次使用：资料未填 → 先走引导（填完游戏ID+工号才能用）
        if (ProfileStore.needOnboarding(this)) {
            pageHost.addView(OnboardingView.build(this) { showPage("home", animate = false) },
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        } else showPage("home", animate = false)
        playSplash()
    }

    /** 首页功能模块（可拆卸：删一行少一个功能） */
    private fun registerModules() {
        ModuleRegistry.register(Module("codex", "资料库", "角色 3D 建模 · 技能 · 皮肤", "◈", order = 10, openIntent = { Intent(this, CodexActivity::class.java) }))
        ModuleRegistry.register(Module("tavern", "酒馆", "AI 聊天 · 朋友圈 · 红包", "◉", order = 20, openIntent = { Intent(this, TavernActivity::class.java) }))
        ModuleRegistry.register(Module("notice", "公告", "云公告 · 更新公告", "✦", order = 30, openIntent = { Intent(this, com.czr.replay.notice.NoticeActivity::class.java) }))
        ModuleRegistry.register(Module("replay", "录像回放", "扫 .rcd 录像 · 打开回放", "▶", order = 40, openIntent = { Intent(this, com.czr.replay.replay.ReplayListActivity::class.java) }))
        ModuleRegistry.register(Module("perm", "权限与环境", "通知 / 文件 / 电池优化 / 版本", "⚙", order = 50, openIntent = { Intent(this, com.czr.replay.perm.PermActivity::class.java) }))
        ModuleRegistry.register(Module("update", "检查更新", "拉 update.json 比对版本", "⬆", order = 60, openIntent = { Intent(this, com.czr.replay.update.UpdateActivity::class.java) }))
        ModuleRegistry.register(Module("legacy", "工具箱 · 旧版", "回放 / 设置 / 资料（WebView 过渡）", "▣", order = 90, openIntent = { Intent(this, Class.forName("com.czr.replay.MainActivity")) }))
    }

    /** 页面注册（插件可替换） */
    private fun registerPages() {
        if (PageRegistry.get("home") == null) PageRegistry.register(PageMeta("home", "首页", PageImpl.NATIVE, factory = { HomePage() }))
        if (PageRegistry.get("me") == null) PageRegistry.register(PageMeta("me", "我的", PageImpl.NATIVE, factory = { MePage() }))
        if (PageRegistry.get("demo") == null) PageRegistry.register(PageMeta("demo", "插件页", PageImpl.NATIVE, factory = { com.czr.replay.plugin.DemoPage() }))
        PageRegistry.load(this)
        PluginHost.ensureDemo(this)
        PluginHost.apply(this)
    }

    /** 底部导航玻璃底：半透明渐变 + 顶部圆角 + 亮边 */
    private fun navBarBg(): Drawable {
        val r = GlassUi.dp(this, 22).toFloat()
        val g = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xE61C2C42.toInt(), 0xF2091424.toInt()))
        g.cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
        g.setStroke(GlassUi.dp(this, 1), 0x33FFFFFF)
        return g
    }

    /** 高亮药丸：青绿金渐变 + 玻璃亮边 */
    private fun navPillBg(): Drawable {
        val g = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(0x553BE08F, 0x3322D3EE, 0x33F0CF94))
        g.cornerRadius = GlassUi.dp(this, 21).toFloat()
        g.setStroke(GlassUi.dp(this, 1), 0x66FFFFFF)
        return g
    }

    /** 径向光斑 */
    private fun glow(color: Int, radiusDp: Int): View {
        val g = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(color, color and 0x00FFFFFF))
        g.gradientType = GradientDrawable.RADIAL_GRADIENT
        g.gradientRadius = GlassUi.dp(this, radiusDp).toFloat()
        return View(this).apply { background = g }
    }

    /** 启动动画：液体玻璃背景 + 金/绿光斑 + 标题淡入 + 0.92→1 缩放 420ms，停留 260ms 后淡出 */
    private fun playSplash() {
        val sp = FrameLayout(this).apply { setBackground(GlassUi.liquidPageBg(this@HomeActivity)); isClickable = true }
        // 金 / 绿光斑
        sp.addView(glow(0x66F0CF94, 150), FrameLayout.LayoutParams(GlassUi.dp(this, 280), GlassUi.dp(this, 280), Gravity.TOP or Gravity.END).apply {
            topMargin = -GlassUi.dp(this@HomeActivity, 50)
            rightMargin = -GlassUi.dp(this@HomeActivity, 50)
        })
        sp.addView(glow(0x5507C160, 150), FrameLayout.LayoutParams(GlassUi.dp(this, 280), GlassUi.dp(this, 280), Gravity.BOTTOM or Gravity.START).apply {
            bottomMargin = -GlassUi.dp(this@HomeActivity, 50)
            leftMargin = -GlassUi.dp(this@HomeActivity, 50)
        })
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER }
        val badge = GlassUi.iconBadge(this, GlassUi.drawableId(this, "ic_home"), 0, 62)
        (badge.layoutParams as LinearLayout.LayoutParams).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            bottomMargin = GlassUi.dp(this@HomeActivity, 14)
        }
        box.addView(badge)
        val name = GlassUi.text(this, "浮光超自然工具箱", 20f, GlassUi.TEXT, true).apply { gravity = Gravity.CENTER }
        val sub = GlassUi.text(this, "超自然行动组 · 助手", 12f, GlassUi.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, GlassUi.dp(this@HomeActivity, 6), 0, 0) }
        box.addView(name); box.addView(sub)
        sp.addView(box, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        sp.alpha = 0f; sp.scaleX = 0.92f; sp.scaleY = 0.92f
        root.addView(sp, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        sp.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(420).withEndAction {
            root.postDelayed({
                sp.animate().alpha(0f).setDuration(220).withEndAction { runCatching { root.removeView(sp) } }.start()
            }, 260)
        }.start()
    }

    /** 单个底部 tab：矢量图标在上、文字在下，整行可点 */
    private fun buildTab(label: String, iconRes: String, onClick: () -> Unit): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; isClickable = true }
        val ic = ImageView(this).apply {
            setImageResource(GlassUi.drawableId(this@HomeActivity, iconRes))
            setColorFilter(GlassUi.MUTED)
            layoutParams = LinearLayout.LayoutParams(GlassUi.dp(this@HomeActivity, 23), GlassUi.dp(this@HomeActivity, 23))
        }
        val tx = TextView(this).apply { text = label; textSize = 10f; gravity = Gravity.CENTER; setTextColor(GlassUi.MUTED); setPadding(0, GlassUi.dp(this@HomeActivity, 3), 0, 0) }
        box.addView(ic); box.addView(tx)
        box.setOnClickListener { onClick() }
        return box
    }

    /** 底部导航状态同步（颜色渐变 + 药丸滑动 + 图标弹跳） */
    private fun syncNav(route: String, animate: Boolean = true) {
        val isMe = route == "me"
        val a = if (animate) 160L else 0L
        runCatching {
            lblHome.animate().setDuration(a).start()
            iconHome.animate().setDuration(a).start()
            if (animate) {
                iconHome.animate().scaleX(if (isMe) 0.92f else 1f).scaleY(if (isMe) 0.92f else 1f).setDuration(120).start()
                iconMe.animate().scaleX(if (isMe) 1.18f else 0.92f).scaleY(if (isMe) 1.18f else 0.92f).setDuration(120).withEndAction {
                    iconMe.animate().scaleX(1f).scaleY(1f).setDuration(140).start()
                }.start()
                iconHome.animate().scaleX(1f).scaleY(1f).setDuration(140).start()
            }
            lblHome.setTextColor(if (isMe) GlassUi.MUTED else GlassUi.PRIMARY)
            lblMe.setTextColor(if (isMe) GlassUi.PRIMARY else GlassUi.MUTED)
            iconHome.setColorFilter(if (isMe) GlassUi.MUTED else GlassUi.PRIMARY)
            iconMe.setColorFilter(if (isMe) GlassUi.PRIMARY else GlassUi.MUTED)
            val w = navBar.width / 2
            if (w > 0) {
                val target = (if (isMe) w else 0).toFloat()
                if (animate) navPill.animate().translationX(target).setDuration(180).start() else navPill.translationX = target
            }
        }
    }

    /** 切页（PageRegistry 驱动 + 160ms 原生过渡，不 reload） */
    private fun showPage(route: String, animate: Boolean = true) {
        if (currentRoute == route && pageHost.childCount > 0) return
        val meta = PageRegistry.get(route) ?: return
        val page: CzrPage? = meta.factory?.invoke(this)
        if (page == null) return
        AiController.current?.onExit()
        currentRoute = route
        val next: View = page.createView(this)
        val old = if (pageHost.childCount > 0) pageHost.getChildAt(0) else null
        pageHost.addView(next, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (animate && old != null) {
            next.alpha = 0f; next.translationY = GlassUi.dp(this, 6).toFloat()
            next.animate().alpha(1f).translationY(0f).setDuration(160).start()
            old.animate().alpha(0f).translationY(-GlassUi.dp(this, 4).toFloat()).setDuration(120).withEndAction { pageHost.removeView(old) }.start()
        } else if (old != null) pageHost.removeView(old)
        AiController.current = page
        page.onEnter()
        syncNav(route, animate)
    }

    override fun onBackPressed() { backNav.handleBack() }
}
