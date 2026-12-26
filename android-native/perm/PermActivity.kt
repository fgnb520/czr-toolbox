/* ============================================================================
 * 原生「权限 / 环境检查」页
 *   · 通知权限            → NotificationManager.areNotificationsEnabled()（API 24+）
 *   · 所有文件访问权限(11+) → Environment.isExternalStorageManager()
 *   · 忽略电池优化         → PowerManager.isIgnoringBatteryOptimizations()
 *   · 应用信息             → 版本 / 包名 / SDK
 * onResume 自动刷新状态；纯 android.*，无 AndroidX。
 * ========================================================================== */
package com.czr.replay.perm

import android.app.Activity
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.czr.replay.core.AppInfo
import com.czr.replay.core.GlassUi

class PermActivity : Activity() {

    private lateinit var statusNotify: TextView
    private lateinit var btnNotify: TextView
    private lateinit var statusAllFiles: TextView
    private lateinit var btnAllFiles: TextView
    private lateinit var statusBattery: TextView
    private lateinit var btnBattery: TextView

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
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GlassUi.liquidPageBg(this@PermActivity)
            fitsSystemWindows = true
        }

        // ── 标题栏 ──────────────────────────────────────────────
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(GlassUi.dp(this@PermActivity, 12), GlassUi.dp(this@PermActivity, 10),
                GlassUi.dp(this@PermActivity, 16), GlassUi.dp(this@PermActivity, 10))
        }
        bar.addView(backBox(this))
        val title = GlassUi.text(this, "权限与环境", 20f, GlassUi.TEXT, true)
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
            leftMargin = GlassUi.dp(this@PermActivity, 6)
        })
        val permRes = iconRes("ic_perm")
        if (permRes != 0) {
            bar.addView(GlassUi.iconBadge(this, permRes, 1, 36))
        }
        root.addView(bar)

        // ── 可滚动内容 ──────────────────────────────────────────
        val scroll = ScrollView(this)
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(GlassUi.dp(this@PermActivity, 14), GlassUi.dp(this@PermActivity, 4),
                GlassUi.dp(this@PermActivity, 14), GlassUi.dp(this@PermActivity, 20))
        }

        // 1. 通知权限
        val rowNotify = buildRow(
            "通知权限", "接收更新提醒与云公告通知",
            { openNotificationSettings() },
            { statusNotify = it }, { btnNotify = it }
        )
        col.addView(rowNotify, cardLp())

        // 2. 所有文件访问权限（Android 11+）
        val rowAllFiles = buildRow(
            "所有文件访问权限", "Android 11+ 读写公共目录所需",
            { openAllFilesSettings() },
            { statusAllFiles = it }, { btnAllFiles = it }
        )
        col.addView(rowAllFiles, cardLp())

        // 3. 忽略电池优化
        val rowBattery = buildRow(
            "忽略电池优化", "后台保持运行，避免被系统休眠",
            { requestIgnoreBattery() },
            { statusBattery = it }, { btnBattery = it }
        )
        col.addView(rowBattery, cardLp())

        // 4. 应用信息
        col.addView(buildAppInfoCard(), cardLp())

        scroll.addView(col, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        setContentView(root)
        refreshStatus()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    @Deprecated("兼容旧返回键")
    override fun onBackPressed() {
        finish()
    }

    // ── 行布局：名称 + 状态标签 + 按钮 ─────────────────────────────
    private fun buildRow(
        name: String,
        desc: String,
        onAction: () -> Unit,
        bindStatus: (TextView) -> Unit,
        bindBtn: (TextView) -> Unit
    ): LinearLayout {
        val card = GlassUi.liquidCard(this)
        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val left = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        left.addView(GlassUi.text(this, name, 15f, GlassUi.TEXT, true))
        val sub = GlassUi.text(this, desc, 12f, GlassUi.MUTED).apply {
            setPadding(0, GlassUi.dp(this@PermActivity, 3), 0, 0)
        }
        left.addView(sub)
        top.addView(left, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

        val status = GlassUi.text(this, "—", 11f, GlassUi.MUTED, true).apply {
            setPadding(GlassUi.dp(this@PermActivity, 10), GlassUi.dp(this@PermActivity, 3),
                GlassUi.dp(this@PermActivity, 10), GlassUi.dp(this@PermActivity, 3))
            background = statusPill(0)
        }
        top.addView(status)
        card.addView(top)

        val b = GlassUi.glassButton(this, "去开启", primary = false) { onAction() }
        val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = GlassUi.dp(this@PermActivity, 10)
        }
        card.addView(b, lp)

        bindStatus(status)
        bindBtn(b)
        return card
    }

    private fun cardLp() = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
    ).apply { bottomMargin = GlassUi.dp(this@PermActivity, 10) }

    /** 状态小标签底：0=灰 1=绿 2=红 */
    private fun statusPill(kind: Int): GradientDrawable {
        val bg: Int
        val stroke: Int
        when (kind) {
            1 -> { bg = 0x3307C160; stroke = 0x7707C160 }
            2 -> { bg = 0x33FF6B6B; stroke = 0x77FF6B6B }
            else -> { bg = 0x22FFFFFF; stroke = 0x33FFFFFF }
        }
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = GlassUi.dp(this@PermActivity, 10).toFloat()
            setColor(bg)
            setStroke(GlassUi.dp(this@PermActivity, 1), stroke)
        }
    }

    private fun buildAppInfoCard(): LinearLayout {
        val card = GlassUi.liquidCard(this)
        card.addView(GlassUi.text(this, "应用信息", 15f, GlassUi.TEXT, true))
        val lines = listOf(
            "版本" to AppInfo.version(this),
            "包名" to packageName,
            "SDK 版本" to "${Build.VERSION.SDK_INT}（Android ${Build.VERSION.RELEASE}）"
        )
        for ((k, v) in lines) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, GlassUi.dp(this@PermActivity, 8), 0, 0)
            }
            row.addView(GlassUi.text(this, k, 13f, GlassUi.MUTED), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(GlassUi.text(this, v, 13f, GlassUi.TEXT))
            card.addView(row)
        }
        return card
    }

    // ── 状态刷新 ─────────────────────────────────────────────
    private fun refreshStatus() {
        // 通知
        val notifyOn = isNotifyEnabled()
        applyState(statusNotify, btnNotify, notifyOn, "去开启", "去设置")

        // 所有文件访问（Android 11+）
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val allOn = try { Environment.isExternalStorageManager() } catch (_: Throwable) { false }
            applyState(statusAllFiles, btnAllFiles, allOn, "去开启", "去设置")
        } else {
            statusAllFiles.text = "系统无需授权"
            statusAllFiles.setTextColor(GlassUi.MUTED)
            statusAllFiles.background = statusPill(0)
            btnAllFiles.isEnabled = false
            btnAllFiles.alpha = 0.4f
            btnAllFiles.text = "已满足"
        }

        // 电池优化
        val batteryOn = isIgnoringBattery()
        applyState(statusBattery, btnBattery, batteryOn, "去开启", "去设置")
    }

    private fun applyState(status: TextView, btn: TextView, on: Boolean, offLabel: String, onLabel: String) {
        status.text = if (on) "已开启" else "未开启"
        status.setTextColor(if (on) 0xFF4AE08F.toInt() else 0xFFFF8080.toInt())
        status.background = statusPill(if (on) 1 else 2)
        btn.text = if (on) onLabel else offLabel
    }

    private fun isNotifyEnabled(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
                nm.areNotificationsEnabled()
            } else true
        } catch (_: Throwable) { false }
    }

    private fun isIgnoringBattery(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val pm = getSystemService(POWER_SERVICE) as PowerManager
                pm.isIgnoringBatteryOptimizations(packageName)
            } else true
        } catch (_: Throwable) { false }
    }

    // ── 跳转按钮（统一 try/catch 防崩）────────────────────────────
    private fun openNotificationSettings() {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            }
            startActivity(intent)
        } catch (e: Throwable) {
            fallbackAppDetails("无法打开通知设置")
        }
    }

    private fun openAllFilesSettings() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
            } else {
                fallbackAppDetails("当前系统无需该权限")
            }
        } catch (e: Throwable) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                } else fallbackAppDetails("无法打开文件访问设置")
            } catch (_: Throwable) {
                fallbackAppDetails("无法打开文件访问设置")
            }
        }
    }

    private fun requestIgnoreBattery() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
            } else {
                fallbackAppDetails("当前系统无需该设置")
            }
        } catch (e: Throwable) {
            // 部分 ROM 不认直达 Intent → 退回应用详情页
            fallbackAppDetails("无法直达电池优化设置")
        }
    }

    private fun fallbackAppDetails(msg: String) {
        try {
            Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (_: Throwable) {
            // 静默：连详情页都打不开时不影响页面
        }
    }
}
