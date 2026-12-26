/* ============================================================================
 * 浮光管理台（Kotlin 原生管理员 App）—— 包名 com.czr.sponsoradmin
 * 功能：
 *   ① 待审核申请：读 /sdcard/Download/DSH-Go/赞赏申请/apply_*.json（客户端来的 ID+金额+付款截图），通过→加入名单并上传 / 拒绝→删除
 *   ② 赞赏榜名单编辑
 *   ③ 兑换码编辑：铲铲币(元) + 道具多选 + 自选礼包开关 + 备注
 *   ④ 生成/复制/保存 sponsors.json
 *   ⑤ 上传 GitHub main（内置 Token；启动管理码 czr520）
 * 启动/回前台自动从 GitHub 拉最新 sponsors.json（带 ?_=时间戳 防缓存）；编辑中不被覆盖（dirty 标记）
 * 构建：admin-android/build_admin_apk.sh（aapt2 + kotlinc + d8 + apksigner，同一个 czr.ks 签名）
 * ========================================================================== */
package com.czr.sponsoradmin

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 浮光超自然工具箱 · 赞赏榜 / 兑换码修改器（管理员）
 * 用法：改名单 / 兑换码 → 生成 JSON → 复制或上传到 GitHub（fgnb520/czr-toolbox main sponsors.json）
 */
class MainActivity : Activity() {

    companion object {
        /** 管理员验证码（首次进入要输） */
        const val ADMIN_CODE = "czr520"
        /** 内置 GitHub Token（管理员专用，勿外传 APK） */
        const val DEFAULT_TOKEN = "" // 本地构建时由 build_admin_apk.sh 从 admin-android/token.local 注入（不入库）
    }

    private val cBg = 0xFF0B121B.toInt()
    private val cCard = 0x0CFFFFFF
    private val cLine = 0x26FFFFFF
    private val cGold = 0xFFE0B46C.toInt()
    private val cGoldSoft = 0xFFF7D9A2.toInt()
    private val cTxt = 0xFFE6EDF3.toInt()
    private val cDim = 0xFF8EA1B6.toInt()

    /** 游戏商城道具（兑换码里直接选，不用手打 id） */
    private val ITEM_NAMES = listOf("手电", "专业手电", "铲子", "刺刀", "桃木剑", "折扇", "长枪", "长鞭", "伞", "爆炸弓", "琵琶", "糯米炮", "电击枪", "黄牛能量饮料", "摸金符", "罗盘", "音响", "传送按钮", "短管猎枪", "猎枪子弹", "闪光弹", "转轮手枪", "夜视仪", "喷气背包", "荧光棒-红色", "荧光棒-绿色", "荧光棒-蓝色", "除颤仪", "急救包", "粘液球", "葫芦", "腰包", "额外的背包", "荧光棒-桃心", "荧光棒-花火", "诱饵弹", "应急针", "栓动狙击枪", "平安果", "金色平安果", "银色平安果", "护宝莲盏", "牛印·蛮力", "兔印·疾行", "马印·复元", "猴印·灵跃", "鸡印·念力", "犬印·守命", "绣球", "如意", "车载大炮", "纸锤", "符咒", "对讲机")

    private lateinit var sBox: LinearLayout
    private lateinit var cBox: LinearLayout
    private lateinit var etTitle: EditText
    private lateinit var etBadge: EditText
    private lateinit var etNote: EditText
    private lateinit var etDisc: EditText
    private lateinit var etRate: EditText
    private lateinit var etOut: EditText
    private lateinit var etToken: EditText
    private lateinit var etPath: EditText
    private lateinit var tvTip: TextView
    private lateinit var tvGhTip: TextView
    private lateinit var applyBox: LinearLayout
    private lateinit var tvApplyTip: TextView
    private var built = false
    private var dirty = false
    private var filling = false
    private var lastSyncAt = 0L
    private var tvSync: TextView? = null

    private data class SRow(val root: View, val name: EditText, val amt: EditText)
    private data class CRow(
        val root: View, val code: EditText, val yuan: EditText,
        val pickBtn: Button, val packBtn: Button, val label: EditText,
        var items: MutableList<String>, var pack: Boolean
    )

    private val sRows = ArrayList<SRow>()
    private val cRows = ArrayList<CRow>()
    private val CODE_TYPES = arrayOf("coin", "item", "pack")
    private val CODE_LABELS = arrayOf("💰 铲铲币", "🎁 道具", "📦 自选礼包")

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun round(color: Int, radius: Int = 12, strokeColor: Int = 0): GradientDrawable =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
            if (strokeColor != 0) setStroke(dp(1), strokeColor)
        }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(12), dp(12), dp(12), dp(12))
        background = round(cCard, 16, cLine)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(10)
        }
    }

    private fun secTitle(text: String): TextView = TextView(this).apply {
        this.text = text
        setTextColor(cGoldSoft)
        textSize = 14f
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, 0, 0, dp(6))
    }

    private fun label(text: String): TextView = TextView(this).apply {
        this.text = text
        setTextColor(cDim)
        textSize = 11f
        setPadding(0, dp(6), 0, dp(3))
    }

    private fun et(hint: String, text: String = "", numeric: Boolean = false): EditText = EditText(this).apply {
        this.hint = hint
        setText(text)
        setTextColor(cTxt)
        setHintTextColor(0xFF6E7C8C.toInt())
        textSize = 13f
        setSingleLine(true)
        background = round(0x33000000, 10, 0x33FFFFFF)
        setPadding(dp(9), dp(7), dp(9), dp(7))
        if (numeric) inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) { if (!filling) dirty = true }
            override fun afterTextChanged(s: android.text.Editable?) {}
        })
    }

    private fun btn(text: String, gold: Boolean = false): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 12.5f
        setTextColor(if (gold) 0xFF1A140A.toInt() else cTxt)
        background = round(if (gold) cGold else 0x1AFFFFFF, 10, cLine)
        setPadding(dp(10), dp(6), dp(10), dp(6))
        minHeight = 0
        minimumHeight = 0
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            marginEnd = dp(6)
            topMargin = dp(6)
        }
    }

    private fun rowLp(weight: Float): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight).apply { marginEnd = dp(6) }

    private fun hRow(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    // ---------------- 赞赏榜 / 兑换码 行 ----------------
    private fun addSponsorRow(name: String = "", amount: String = "") {
        val row = hRow()
        val nm = et("🆔 昵称")
        nm.setText(name)
        val am = et("金额r", amount, numeric = true)
        val del = btn("删")
        row.addView(nm, rowLp(1.5f))
        row.addView(am, rowLp(0.9f))
        row.addView(del)
        del.setOnClickListener { sBox.removeView(row); sRows.removeAt(sRows.indexOfFirst { it.root === row }) }
        sBox.addView(row)
        sRows.add(SRow(row, nm, am))
    }

    private fun itemText(r: CRow) {
        r.pickBtn.text = if (r.items.isEmpty()) "选择道具 ▾" else "道具(" + r.items.size + ") ▾ " + r.items.joinToString("、").take(12)
        r.packBtn.text = if (r.pack) "自选礼包：开" else "自选礼包：关"
        r.packBtn.background = round(if (r.pack) cGold else 0x1AFFFFFF, 10, cLine)
        r.packBtn.setTextColor(if (r.pack) 0xFF1A140A.toInt() else cTxt)
    }

    private fun pickItems(r: CRow) {
        val checked = BooleanArray(ITEM_NAMES.size) { r.items.contains(ITEM_NAMES[it]) }
        android.app.AlertDialog.Builder(this)
            .setTitle("选择道具（可多选；空了就是只给铲铲币）")
            .setMultiChoiceItems(ITEM_NAMES.toTypedArray(), checked) { _, which, isChecked ->
                val nm = ITEM_NAMES[which]
                if (isChecked) { if (!r.items.contains(nm)) r.items.add(nm) } else r.items.remove(nm)
            }
            .setPositiveButton("确定") { _, _ -> itemText(r) }
            .setNegativeButton("清空") { _, _ -> r.items.clear(); itemText(r) }
            .show()
    }

    private fun addCodeRow(code: String = "", yuan: String = "", items: List<String> = emptyList(), pack: Boolean = false, labelText: String = "") {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(6), 0, dp(6)); background = round(0x14000000, 12, cLine) }
        val r1 = hRow()
        val c = et("兑换码 / 密码")
        c.setText(code)
        val del = btn("删")
        r1.addView(c, rowLp(1.3f))
        r1.addView(del)
        val r2 = hRow()
        val yuanEt = et("铲铲币(元)，可留空", yuan, numeric = true)
        val pickBtn = btn("选择道具 ▾")
        val packBtn = btn("自选礼包：关")
        r2.addView(yuanEt, rowLp(1f))
        r2.addView(pickBtn)
        r2.addView(packBtn)
        val r3 = hRow()
        val lb = et("文字备注（如 5r 赞赏回礼 / 群友福利）", labelText)
        r3.addView(lb, rowLp(1f))
        box.addView(r1); box.addView(r2); box.addView(r3)
        val row = CRow(box, c, yuanEt, pickBtn, packBtn, lb, items.toMutableList(), pack)
        pickBtn.setOnClickListener { pickItems(row) }
        packBtn.setOnClickListener { row.pack = !row.pack; itemText(row) }
        del.setOnClickListener { cBox.removeView(box); cRows.removeAt(cRows.indexOfFirst { it.root === box }) }
        cBox.addView(box)
        cRows.add(row)
        itemText(row)
    }

    private fun numStr(d: Double): String = if (d == Math.floor(d)) d.toLong().toString() else d.toString()

    // ---------------- JSON ----------------
    private fun buildJson(): JSONObject {
        val j = JSONObject()
        j.put("id", SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()))
        j.put("badge", etBadge.text.toString().trim().ifEmpty { "赞赏榜" })
        j.put("title", etTitle.text.toString().trim().ifEmpty { "感谢每一份支持" })
        j.put("note", etNote.text.toString().trim())
        j.put("disclaimer", etDisc.text.toString().trim())
        j.put("coinPerYuan", etRate.text.toString().trim().toLongOrNull() ?: 1000000L)
        val la = JSONArray()
        for (r in sRows) {
            val nm = r.name.text.toString().trim()
            if (nm.isEmpty()) continue
            val o = JSONObject()
            o.put("id", nm)
            o.put("amount", r.amt.text.toString().trim().toDoubleOrNull() ?: 0.0)
            la.put(o)
        }
        j.put("list", la)
        val ca = JSONArray()
        for (r in cRows) {
            val code = r.code.text.toString().trim()
            if (code.isEmpty()) continue
            val o = JSONObject()
            o.put("code", code)
            val yuan = r.yuan.text.toString().trim().toDoubleOrNull() ?: 0.0
            if (yuan > 0) o.put("amount", yuan)
            if (r.items.isNotEmpty()) {
                if (r.pack) {
                    o.put("type", "pack")
                    val arr = JSONArray(); r.items.forEach { arr.put(it) }; o.put("items", arr)
                } else if (r.items.size == 1) {
                    o.put("item", r.items[0])
                } else {
                    o.put("type", "item")
                    val arr = JSONArray(); r.items.forEach { arr.put(it) }; o.put("items", arr)
                }
            }
            val lb = r.label.text.toString().trim()
            if (lb.isNotEmpty()) o.put("label", lb)
            ca.put(o)
        }
        j.put("codes", ca)
        return j
    }

    private fun updateOut() {
        val o = buildJson()
        etOut.setText(o.toString(2))
        tvTip.text = "赞赏人 " + o.optJSONArray("list")?.length() + " 位 · 兑换码 " + o.optJSONArray("codes")?.length() + " 个 · 汇率 1r=" + o.optLong("coinPerYuan") + " 铲铲币"
    }

    private fun applyJson(j: JSONObject) {
        filling = true
        etTitle.setText(j.optString("title", "感谢每一份支持"))
        etBadge.setText(j.optString("badge", "赞赏榜"))
        etNote.setText(j.optString("note", ""))
        etDisc.setText(j.optString("disclaimer", ""))
        etRate.setText(j.optLong("coinPerYuan", 1000000L).toString())
        for (r in ArrayList(sRows)) sBox.removeView(r.root)
        sRows.clear()
        for (r in ArrayList(cRows)) cBox.removeView(r.root)
        cRows.clear()
        val la = j.optJSONArray("list") ?: JSONArray()
        for (i in 0 until la.length()) {
            val o = la.optJSONObject(i) ?: continue
            addSponsorRow(o.optString("id", ""), numStr(o.optDouble("amount", 0.0)))
        }
        val ca = j.optJSONArray("codes") ?: JSONArray()
        for (i in 0 until ca.length()) {
            val o = ca.optJSONObject(i) ?: continue
            val items = ArrayList<String>()
            val it1 = o.optString("item", "")
            if (it1.isNotEmpty()) items.add(it1)
            val arr = o.optJSONArray("items")
            if (arr != null) for (k in 0 until arr.length()) { val s = arr.optString(k, ""); if (s.isNotEmpty()) items.add(s) }
            val type = o.optString("type", "")
            val yuan = if (o.has("amount")) numStr(o.optDouble("amount", 0.0)) else ""
            addCodeRow(o.optString("code", ""), yuan, items, type == "pack" || o.optBoolean("pack", false), o.optString("label", ""))
        }
        updateOut()
        filling = false
        dirty = false
    }

    private fun defaultJson(): JSONObject = JSONObject(
        """{"id":"","badge":"赞赏榜","title":"感谢每一份支持","note":"感谢各位赞助人的支持与鼓励！","disclaimer":"本榜为「浮光超自然工具箱」的赞赏名单：所有赞助均为自愿、无偿的鼓励与支持，非购买、非付费服务，不提供任何游戏内特权或作弊功能；未成年人请在监护人同意后再支持。感谢每一份心意 💛","coinPerYuan":1000000,"list":[{"id":"怨策","amount":5.2},{"id":"矜宋","amount":1.52}],"codes":[]}"""
    )

    // ---------------- 网络 ----------------
    private fun http(url: String, method: String = "GET", body: String? = null, token: String? = null): Pair<Int, String> {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 15000
        conn.readTimeout = 25000
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        if (!token.isNullOrEmpty()) conn.setRequestProperty("Authorization", "Bearer $token")
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toByteArray(StandardCharsets.UTF_8)) }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() } ?: ""
        return code to text
    }

    private fun bg(work: () -> Unit) { Thread(work).start() }
    private fun ui(block: () -> Unit) { runOnUiThread(block) }
    private fun toast(msg: String) { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }

    // ---------------- 审核申请（客户端 → Download/DSH-Go/赞赏申请/*.json） ----------------
    private fun decodeDataUrl(u: String): android.graphics.Bitmap? {
        try {
            val i = u.indexOf(',')
            if (i < 0) return null
            val b = android.util.Base64.decode(u.substring(i + 1), android.util.Base64.DEFAULT)
            return android.graphics.BitmapFactory.decodeByteArray(b, 0, b.size)
        } catch (e: Exception) { return null }
    }

    private fun loadApplies() {
        if (android.os.Build.VERSION.SDK_INT >= 30 && !android.os.Environment.isExternalStorageManager()) {
            tvApplyTip.text = "需要「所有文件访问权限」才能读取申请，正在打开设置…"
            try { startActivity(android.content.Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, android.net.Uri.parse("package:$packageName"))) }
            catch (e: Exception) { try { startActivity(android.content.Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) } catch (e2: Exception) {} }
            return
        }
        val dir = File("/sdcard/Download/DSH-Go/赞赏申请")
        val fs = dir.listFiles { f -> f.isFile && f.name.endsWith(".json") } ?: emptyArray()
        applyBox.removeAllViews()
        tvApplyTip.text = if (fs.isEmpty()) "暂无待审核申请（客户端提交后会出现在这里）" else "待审核 " + fs.size + " 条"
        for (f in fs.sortedByDescending { it.lastModified() }) {
            try { addApplyCard(f, JSONObject(f.readText(StandardCharsets.UTF_8))) } catch (_: Exception) {}
        }
    }

    private fun addApplyCard(f: File, j: JSONObject) {
        val card = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), dp(8), dp(10), dp(8)); background = round(0x14000000, 12, cLine) }
        val id = j.optString("id", "")
        val amt = j.optDouble("amount", 0.0)
        card.addView(TextView(this).apply { text = "🆔 " + id + (if (amt > 0) "   ¥" + numStr(amt) + "r" else ""); setTextColor(cTxt); textSize = 14f; setTypeface(typeface, Typeface.BOLD) })
        val bmp = decodeDataUrl(j.optString("shot", ""))
        if (bmp != null) {
            val iv = android.widget.ImageView(this).apply { setImageBitmap(bmp); adjustViewBounds = true; scaleType = android.widget.ImageView.ScaleType.FIT_CENTER }
            card.addView(iv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(190)).apply { topMargin = dp(4) })
        } else card.addView(TextView(this).apply { text = "（没有截图）"; setTextColor(cDim); textSize = 12f })
        val ts = j.optLong("time", f.lastModified())
        card.addView(TextView(this).apply { text = "提交时间 " + SimpleDateFormat("MM-dd HH:mm", Locale.US).format(Date(ts)); setTextColor(cDim); textSize = 11f })
        val btns = hRow()
        val pass = btn("✅ 通过并上榜", gold = true)
        val rej = btn("❌ 不通过")
        pass.setOnClickListener { passApply(f, id, amt) }
        rej.setOnClickListener { f.delete(); loadApplies(); toast("已拒绝并删除申请") }
        btns.addView(pass); btns.addView(rej)
        card.addView(btns)
        applyBox.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(6) })
    }

    private fun passApply(f: File, id: String, amt: Double) {
        if (id.isEmpty()) { toast("申请里没有 ID"); return }
        addSponsorRow(id, numStr(amt))
        dirty = true
        f.delete()
        loadApplies()
        toast("已通过：" + id + "，正在上传…")
        uploadGithub()
    }

    private fun loadFromGithub(auto: Boolean = false) {
        if (!auto) toast("正在读取线上 sponsors.json…")
        bg {
            val ts = System.currentTimeMillis()
            val base = listOf(
                "https://gh-proxy.com/https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/sponsors.json",
                "https://raw.githubusercontent.com/fgnb520/czr-toolbox/main/sponsors.json",
                "https://fastly.jsdelivr.net/gh/fgnb520/czr-toolbox@main/sponsors.json",
                "https://gcore.jsdelivr.net/gh/fgnb520/czr-toolbox@main/sponsors.json"
            )
            val urls = base.map { it + (if (it.contains("?")) "&" else "?") + "_=" + ts }
            var text: String? = null
            for (u in urls) {
                try {
                    val (c, s) = http(u)
                    if (c == 200 && s.trim().startsWith("{")) { text = s; break }
                } catch (_: Exception) {}
            }
            if (text == null) {
                ui { tvSync?.text = "⚠ 线上读取失败，显示的是本地内容"; if (!auto) toast("读取失败：网络不可用或线上没有 sponsors.json") }
                return@bg
            }
            try {
                val j = JSONObject(text)
                val hh = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
                ui {
                    applyJson(j)
                    lastSyncAt = System.currentTimeMillis()
                    tvSync?.text = "✅ 已同步线上 sponsors.json · " + hh
                    if (!auto) toast("已载入线上 sponsors.json")
                }
            } catch (e: Exception) {
                ui { tvSync?.text = "⚠ 解析失败：" + e.message; if (!auto) toast("解析失败：" + e.message) }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // 每次回到前台（没在编辑时）自动拉最新 sponsors.json
        if (built && !dirty && System.currentTimeMillis() - lastSyncAt > 1500) loadFromGithub(true)
    }

    private fun uploadGithub() {
        val token = etToken.text.toString().trim()
        if (token.isEmpty()) { tvGhTip.text = "先填 GitHub Token"; return }
        val path = etPath.text.toString().trim().ifEmpty { "sponsors.json" }
        val json = buildJson().toString(2)
        tvGhTip.text = "上传中…"
        bg {
            try {
                val api = "https://api.github.com/repos/fgnb520/czr-toolbox/contents/$path"
                var sha = ""
                try {
                    val (c0, s0) = http(api + "?ref=main", token = token)
                    if (c0 == 200) sha = JSONObject(s0).optString("sha", "")
                } catch (_: Exception) {}
                val payload = JSONObject()
                payload.put("message", "admin: update $path (赞赏榜/兑换码)")
                payload.put("content", Base64.encodeToString(json.toByteArray(StandardCharsets.UTF_8), Base64.NO_WRAP))
                payload.put("branch", "main")
                if (sha.isNotEmpty()) payload.put("sha", sha)
                val (c, s) = http(api, "PUT", payload.toString(), token)
                ui { tvGhTip.text = if (c in 200..299) "✅ 已上传到 GitHub main" else "❌ 上传失败 HTTP $c " + s.take(120) }
            } catch (e: Exception) { ui { tvGhTip.text = "❌ 上传失败：" + e.message } }
        }
    }

    private fun saveFile() {
        val json = buildJson().toString(2)
        try {
            val dir = File("/sdcard/Download/DSH-Go")
            if (!dir.exists()) dir.mkdirs()
            val f = File(dir, "sponsors.json")
            f.writeText(json, StandardCharsets.UTF_8)
            toast("已保存：" + f.absolutePath)
            return
        } catch (_: Exception) {}
        try {
            val f = File(getExternalFilesDir(null), "sponsors.json")
            f.writeText(json, StandardCharsets.UTF_8)
            toast("已保存（应用目录）：" + f.absolutePath)
        } catch (e: Exception) { toast("保存失败：" + e.message) }
    }

    private fun copyOut() {
        updateOut()
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("sponsors.json", etOut.text.toString()))
        toast("已复制 sponsors.json")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = cBg
        askAdminCode { buildUi() }
    }

    private fun askAdminCode(ok: () -> Unit) {
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            hint = "管理码"
            setSingleLine(true)
        }
        val dlg = android.app.AlertDialog.Builder(this)
            .setTitle("管理员验证")
            .setMessage("管理员专用修改器，请输入管理码（勿外传本应用）")
            .setView(input)
            .setCancelable(false)
            .setNegativeButton("退出") { _, _ -> finish() }
            .setPositiveButton("进入", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                if (input.text.toString().trim() == ADMIN_CODE) { dlg.dismiss(); ok() }
                else input.setError("管理码不对")
            }
        }
        dlg.show()
    }

    private fun buildUi() {
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(14), dp(14), dp(40))
            setBackgroundColor(cBg)
        }
        val scroll = ScrollView(this).apply { setBackgroundColor(cBg); isFillViewport = true }
        scroll.addView(page)
        setContentView(scroll)

        // ---- 头部 ----
        val head = TextView(this).apply {
            text = "浮光管理台"
            setTextColor(cGoldSoft)
            textSize = 20f
            setTypeface(typeface, Typeface.BOLD)
        }
        page.addView(head)
        tvSync = TextView(this).apply { text = "正在同步线上 sponsors.json…"; setTextColor(cDim); textSize = 11f; setPadding(0, dp(2), 0, dp(2)) }
        page.addView(tvSync)
        page.addView(TextView(this).apply {
            text = "赞赏榜审核 · 兑换码 · 改完上传 GitHub main"
            setTextColor(cDim); textSize = 11.5f; setPadding(0, dp(2), 0, dp(2))
        })

        // ---- 待审核申请 ----
        val c0 = card()
        c0.addView(secTitle("① 待审核申请（客户端提交的付款截图 + ID）"))
        tvApplyTip = TextView(this).apply { text = "点下面按钮读取客户端提交的申请"; setTextColor(cDim); textSize = 11f; setPadding(0, 0, 0, dp(4)) }
        c0.addView(tvApplyTip)
        applyBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        c0.addView(applyBox)
        val bLoadApply = btn("读取申请（Download/DSH-Go/赞赏申请）", gold = true)
        bLoadApply.setOnClickListener { loadApplies() }
        c0.addView(bLoadApply)
        page.addView(c0)

        // ---- ② 赞赏榜 ----
        val c1 = card()
        c1.addView(secTitle("② 赞赏榜名单"))
        sBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        c1.addView(sBox)
        val addS = btn("＋ 添加赞助人"); addS.setOnClickListener { addSponsorRow() }
        c1.addView(addS)
        c1.addView(label("标题 / 徽章"))
        val r1 = hRow(); etTitle = et("感谢每一份支持"); etBadge = et("赞赏榜")
        r1.addView(etTitle, rowLp(1.6f)); r1.addView(etBadge, rowLp(1f)); c1.addView(r1)
        c1.addView(label("一句感谢"))
        etNote = et("感谢各位赞助人的支持与鼓励！"); c1.addView(etNote)
        c1.addView(label("澄清 / 自愿声明（显示在榜单下方）"))
        etDisc = et("自愿赞助声明…"); etDisc.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        etDisc.isSingleLine = false; etDisc.minLines = 3
        c1.addView(etDisc, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c1.addView(label("铲铲币汇率（1r = 多少铲铲币，默认 1,000,000）"))
        etRate = et("1000000", numeric = true); c1.addView(etRate)
        page.addView(c1)

        // ---- ② 兑换码 ----
        val c2 = card()
        c2.addView(secTitle("③ 兑换码（密码，可随时改）"))
        c2.addView(TextView(this).apply {
            text = "每条兑换码：铲铲币(元，按汇率换算) + 道具（按钮选，可多选）+ 自选礼包（让玩家从道具里选一样）+ 文字备注。铲铲币和道具可以一起给。"
            setTextColor(cDim); textSize = 11f; setLineSpacing(0f, 1.3f)
        })
        cBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        c2.addView(cBox)
        val addC = btn("＋ 添加兑换码")
        addC.setOnClickListener { addCodeRow("FG-" + uid(), "5", emptyList(), false, "5r 赞赏回礼") }
        c2.addView(addC)
        page.addView(c2)

        // ---- ③ 导出 / 导入 ----
        val c3 = card()
        c3.addView(secTitle("④ 生成 / 导出"))
        tvTip = TextView(this).apply { setTextColor(cDim); textSize = 11f; setPadding(0, 0, 0, dp(4)) }
        c3.addView(tvTip)
        etOut = EditText(this).apply {
            setTextColor(cTxt); textSize = 11.5f; background = round(0x33000000, 10, 0x33FFFFFF)
            setPadding(dp(9), dp(8), dp(9), dp(8)); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            isSingleLine = false; minLines = 6; setTextIsSelectable(true)
        }
        c3.addView(etOut, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(150)))
        val br = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val bGen = btn("生成 JSON", gold = true); bGen.setOnClickListener { updateOut(); toast("已生成") }
        val bCopy = btn("复制 JSON"); bCopy.setOnClickListener { copyOut() }
        val bSave = btn("保存文件"); bSave.setOnClickListener { saveFile() }
        val bLoad = btn("读取线上"); bLoad.setOnClickListener { dirty = false; loadFromGithub(false) }
        br.addView(bGen); br.addView(bCopy); br.addView(bSave); br.addView(bLoad)
        c3.addView(br)
        val br2 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val bImport = btn("把上面文本框导入编辑"); bImport.setOnClickListener {
            try { applyJson(JSONObject(etOut.text.toString())); toast("已导入") } catch (e: Exception) { toast("不是合法 JSON：" + e.message) }
        }
        val bDef = btn("恢复默认"); bDef.setOnClickListener { applyJson(defaultJson()); toast("已恢复默认") }
        br2.addView(bImport); br2.addView(bDef)
        c3.addView(br2)
        page.addView(c3)

        // ---- ④ GitHub 上传 ----
        val c4 = card()
        c4.addView(secTitle("⑤ 上传到 GitHub（可选）"))
        c4.addView(TextView(this).apply {
            text = "填有权限改 fgnb520/czr-toolbox 的 GitHub Token（只保存在本机），点上传会覆盖仓库 main 的 sponsors.json。"
            setTextColor(cDim); textSize = 11f; setLineSpacing(0f, 1.3f)
        })
        c4.addView(label("GitHub Token"))
        val prefs = getSharedPreferences("admin", Context.MODE_PRIVATE)
        etToken = et("github_pat_…").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setText(prefs.getString("token", DEFAULT_TOKEN))
        }
        c4.addView(etToken)
        c4.addView(label("文件路径"))
        etPath = et("sponsors.json").apply { setText(prefs.getString("path", "sponsors.json")) }
        c4.addView(etPath)
        val bUp = btn("上传到 GitHub main", gold = true); bUp.setOnClickListener {
            prefs.edit().putString("token", etToken.text.toString().trim()).putString("path", etPath.text.toString().trim()).apply()
            uploadGithub()
        }
        c4.addView(bUp)
        tvGhTip = TextView(this).apply { setTextColor(cDim); textSize = 12f; setPadding(0, dp(4), 0, 0) }
        c4.addView(tvGhTip)
        page.addView(c4)

        applyJson(defaultJson())
        built = true
        lastSyncAt = 0L
        loadFromGithub(true)
    }

    private fun uid(): String {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        return (1..4).map { chars[(Math.random() * chars.length).toInt()] }.joinToString("") + "-" + (1..4).map { chars[(Math.random() * chars.length).toInt()] }.joinToString("")
    }
}
