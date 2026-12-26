/* ============================================================================
 * 酒馆 · 聊天页（液态玻璃 Liquid Glass）：顶栏（返回 / 头像 / 居中名字+金币好感 / ⋯）
 *   + 消息列表（玻璃深色对方气泡 / 微信绿渐变自己气泡 / 红色红包卡片）+ 快捷互动条 + 输入行
 * - 消息读写走 TavernStore.loadChat/saveChat（键 czr_tv_chat_<roleId>）
 * - 红包：kind=redpacket，红色卡片，点击弹 Toast 并标记已领
 * - ⋯ 菜单：发红包 / 换头像 / 清空聊天 / 权限说明
 * 只用 android.* 原生控件（不依赖 AndroidX）
 * ========================================================================== */
package com.czr.replay.tavern

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.czr.replay.core.GlassUi

class ChatActivity : Activity() {
    private lateinit var store: TavernStore
    private lateinit var roleId: String
    private lateinit var roleName: String
    private var role: TvRole? = null
    private val msgs = ArrayList<ChatMsg>()

    private lateinit var listBox: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var input: EditText
    private lateinit var topAvatarBox: FrameLayout
    private lateinit var stateTv: TextView
    private lateinit var game: TavernGame
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        window.statusBarColor = 0xFF0B1726.toInt()
        window.navigationBarColor = 0xFF050B13.toInt()
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

        store = TavernStore(this)
        roleId = intent?.getStringExtra("roleId")?.takeIf { it.isNotEmpty() } ?: "1"
        role = TvRoles.find(this, roleId)
        roleName = intent?.getStringExtra("roleName")?.takeIf { it.isNotEmpty() }
            ?: role?.name ?: TvRoles.nameOf(this, roleId)
        msgs.addAll(store.loadChat(roleId))
        game = TavernGame(
            get = { k -> store.getStr(k, "") },
            set = { k, v -> store.setStr(k, v) },
            nameOf = { id -> if (id == roleId) roleName else TvRoles.nameOf(this, id) },
            personaOf = { "" }
        )

        buildUi()
        renderMessages()
    }

    override fun onResume() {
        super.onResume()
        markRead()
    }

    override fun onPause() {
        super.onPause()
        markRead() // 离开聊天页时记下已读时间，聊天列表的未读红点才会消掉
    }

    override fun onDestroy() {
        super.onDestroy()
        mainHandler.removeCallbacksAndMessages(null)
    }

    // ---------------- 界面骨架 ----------------

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackground(GlassUi.liquidPageBg(this@ChatActivity))
        }
        root.addView(buildTopBar(), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 58)))

        scroll = ScrollView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isFillViewport = true
            clipToPadding = false
        }
        listBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(
                TvUi.dp(this@ChatActivity, 12), TvUi.dp(this@ChatActivity, 8),
                TvUi.dp(this@ChatActivity, 12), TvUi.dp(this@ChatActivity, 12)
            )
        }
        scroll.addView(listBox, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        root.addView(scroll, LinearLayout.LayoutParams(TvUi.MATCH, 0, 1f))

        root.addView(buildQuickBar(), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        root.addView(buildInputBar(), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        refreshState()
        TvUi.applyInsets(root)
        setContentView(root)
    }

    /** 快捷互动条：夸夸 / 摸头 / 抱抱 / 投喂（圆角胶囊玻璃按钮，横向可滚） */
    private fun buildQuickBar(): HorizontalScrollView {
        val hsv = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(Color.TRANSPARENT)
            clipToPadding = false
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(
                TvUi.dp(this@ChatActivity, 12), TvUi.dp(this@ChatActivity, 6),
                TvUi.dp(this@ChatActivity, 12), TvUi.dp(this@ChatActivity, 4)
            )
        }
        val acts = arrayOf("praise" to "夸夸", "pat" to "摸头", "hug" to "抱抱", "feed" to "投喂")
        for ((kind, label) in acts) {
            val chip = TvUi.glassPill(this, label) { quickAct(kind) }
            val lp = LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP)
            lp.rightMargin = TvUi.dp(this, 8)
            bar.addView(chip, lp)
        }
        hsv.addView(bar, FrameLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP))
        return hsv
    }

    /** 顶栏：‹ 返回（ic_back） + 头像（点击换头像） + 居中名字/金币好感 + ⋯（ic_more） */
    private fun buildTopBar(): FrameLayout {
        val bar = FrameLayout(this).apply {
            background = TvUi.topBarBg(this@ChatActivity)
            elevation = TvUi.dp(this@ChatActivity, 2).toFloat()
        }

        // 左侧：返回 + 头像
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(TvUi.dp(this@ChatActivity, 4), 0, 0, 0)
        }
        val back = FrameLayout(this).apply {
            background = TvUi.ripple(null, 0x33FFFFFF)
            isClickable = true
            isFocusable = true
            contentDescription = "返回"
            setOnClickListener { finish() }
        }
        val backIc = TvUi.vectorIcon(this, "ic_back", 22, TvUi.TEXT)
        back.addView(backIc, FrameLayout.LayoutParams(TvUi.dp(this, 22), TvUi.dp(this, 22), Gravity.CENTER))
        TvUi.pressFx(back)
        left.addView(back, LinearLayout.LayoutParams(TvUi.dp(this, 40), TvUi.dp(this, 40)))

        topAvatarBox = FrameLayout(this).apply {
            background = TvUi.ripple(null, 0x33FFFFFF)
            isClickable = true
            isFocusable = true
            contentDescription = "换头像"
            setOnClickListener { showAvatarDialog() }
        }
        refreshTopAvatar()
        left.addView(topAvatarBox, LinearLayout.LayoutParams(TvUi.dp(this, 40), TvUi.dp(this, 40)).apply {
            leftMargin = TvUi.dp(this@ChatActivity, 2)
        })
        bar.addView(left, FrameLayout.LayoutParams(TvUi.WRAP, TvUi.MATCH, Gravity.START or Gravity.CENTER_VERTICAL))

        // 居中：名字 + 金币/好感小字
        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(
                TvUi.dp(this@ChatActivity, 96), 0,
                TvUi.dp(this@ChatActivity, 96), 0
            )
        }
        val title = TvUi.tv(this, roleName, 17f, TvUi.TEXT, true).apply {
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        stateTv = TvUi.tv(this, "", 10.5f, TvUi.MUTED).apply {
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, TvUi.dp(this@ChatActivity, 2), 0, 0)
        }
        titleCol.addView(title, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        titleCol.addView(stateTv, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        bar.addView(titleCol, FrameLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP, Gravity.CENTER))

        // 右侧：⋯ 菜单（和 ＋ 同一套菜单）
        val more = FrameLayout(this).apply {
            background = TvUi.ripple(null, 0x33FFFFFF)
            isClickable = true
            isFocusable = true
            contentDescription = "更多"
            setOnClickListener { showPlusMenu() }
        }
        val moreIc = TvUi.vectorIcon(this, "ic_more", 22, TvUi.TEXT)
        more.addView(moreIc, FrameLayout.LayoutParams(TvUi.dp(this, 22), TvUi.dp(this, 22), Gravity.CENTER))
        TvUi.pressFx(more)
        bar.addView(more, FrameLayout.LayoutParams(TvUi.dp(this, 40), TvUi.dp(this, 40), Gravity.END or Gravity.CENTER_VERTICAL).apply {
            rightMargin = TvUi.dp(this@ChatActivity, 6)
        })
        return bar
    }

    private fun refreshTopAvatar() {
        if (!::topAvatarBox.isInitialized) return
        topAvatarBox.removeAllViews()
        val av = store.avatar(roleId).ifEmpty { role?.emoji?.ifEmpty { null } ?: TvRoles.defaultEmoji(roleId) }
        topAvatarBox.addView(
            TvUi.avatar(this, av, role?.icon ?: "", 34, 11, roleId.hashCode()),
            FrameLayout.LayoutParams(TvUi.dp(this, 34), TvUi.dp(this, 34), Gravity.CENTER)
        )
    }

    private fun buildInputBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = TvUi.inputBarBg(this@ChatActivity)
            setPadding(
                TvUi.dp(this@ChatActivity, 10), TvUi.dp(this@ChatActivity, 8),
                TvUi.dp(this@ChatActivity, 10), TvUi.dp(this@ChatActivity, 10)
            )
        }

        input = GlassUi.input(this, "发消息…", "").apply {
            textSize = 15f
            setHintTextColor(GlassUi.DIM)
            setTextColor(GlassUi.TEXT)
            setSingleLine(false)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            gravity = Gravity.TOP or Gravity.START
            maxLines = 4
            minHeight = TvUi.dp(this@ChatActivity, 44)
            setPadding(
                TvUi.dp(this@ChatActivity, 14), TvUi.dp(this@ChatActivity, 11),
                TvUi.dp(this@ChatActivity, 14), TvUi.dp(this@ChatActivity, 11)
            )
            background = TvUi.inputPillBg(this@ChatActivity)
            includeFontPadding = false
        }
        bar.addView(input, LinearLayout.LayoutParams(0, TvUi.WRAP, 1f))

        // 发送：圆形绿渐变图标按钮（ic_send）
        val send = FrameLayout(this).apply {
            background = TvUi.sendCircleBg(this@ChatActivity)
            elevation = TvUi.dp(this@ChatActivity, 3).toFloat()
            isClickable = true
            isFocusable = true
            contentDescription = "发送"
            setOnClickListener { sendMessage() }
        }
        TvUi.pressFx(send)
        val sendId = TvUi.iconRes(this, "ic_send")
        if (sendId != 0) {
            val iv = GlassUi.icon(this, sendId, 20, Color.WHITE)
            send.addView(iv, FrameLayout.LayoutParams(TvUi.dp(this, 20), TvUi.dp(this, 20), Gravity.CENTER))
        } else {
            send.addView(
                TvUi.tv(this, "发", 14f, Color.WHITE, true).apply { gravity = Gravity.CENTER },
                FrameLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP, Gravity.CENTER)
            )
        }
        val sendLp = LinearLayout.LayoutParams(TvUi.dp(this, 44), TvUi.dp(this, 44))
        sendLp.leftMargin = TvUi.dp(this, 8)
        bar.addView(send, sendLp)
        return bar
    }

    // ---------------- 消息列表 ----------------

    private fun renderMessages() {
        listBox.removeAllViews()
        if (msgs.isEmpty()) {
            val hint = TvUi.tv(this, "还没有消息，发一句打个招呼吧～", 13f, TvUi.MUTED).apply {
                gravity = Gravity.CENTER
                setPadding(0, TvUi.dp(this@ChatActivity, 48), 0, TvUi.dp(this@ChatActivity, 48))
            }
            listBox.addView(hint, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
        } else {
            var lastT = 0L
            for (m in msgs) {
                // 超过 5 分钟加一条居中时间分隔（仿微信）
                if (m.t > 0L && lastT > 0L && m.t - lastT > 5 * 60 * 1000L) {
                    listBox.addView(timeSeparator(m.t), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
                }
                listBox.addView(buildBubble(m), LinearLayout.LayoutParams(TvUi.MATCH, TvUi.WRAP))
                if (m.t > 0L) lastT = m.t
            }
        }
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun timeSeparator(t: Long): View {
        val wrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(0, TvUi.dp(this@ChatActivity, 10), 0, TvUi.dp(this@ChatActivity, 4))
        }
        val chip = TvUi.tv(this, TvUi.fmtClock(t), 10.5f, TvUi.MUTED).apply {
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                setColor(0x1AFFFFFF)
                cornerRadius = TvUi.dp(this@ChatActivity, 10).toFloat()
            }
            setPadding(
                TvUi.dp(this@ChatActivity, 10), TvUi.dp(this@ChatActivity, 3),
                TvUi.dp(this@ChatActivity, 10), TvUi.dp(this@ChatActivity, 3)
            )
        }
        wrap.addView(chip)
        return wrap
    }

    /** 一条消息：对方左玻璃气泡 / 自己右绿渐变气泡 / 红包红卡片；名字+时间在气泡下方 */
    private fun buildBubble(m: ChatMsg): View {
        val isMe = m.who == "me"
        val me = store.me()

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = if (isMe) Gravity.END or Gravity.TOP else Gravity.START or Gravity.TOP
            setPadding(0, TvUi.dp(this@ChatActivity, 7), 0, TvUi.dp(this@ChatActivity, 7))
        }

        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val body: View = if (m.kind == "redpacket") buildRedPacket(m) else buildTextBubble(m.text, isMe)
        col.addView(body, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP).apply {
            gravity = if (isMe) Gravity.END else Gravity.START
        })
        val nm = if (isMe) me.name.ifEmpty { "我" } else roleName
        val meta = TvUi.tv(this, "$nm  ${TvUi.fmtClock(m.t)}", 10.5f, GlassUi.MUTED)
        col.addView(meta, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP).apply {
            gravity = if (isMe) Gravity.END else Gravity.START
            topMargin = TvUi.dp(this@ChatActivity, 4)
        })

        val avatarText = if (isMe) me.avatar.ifEmpty { "🐟" }
        else store.avatar(roleId).ifEmpty { role?.emoji?.ifEmpty { null } ?: TvRoles.defaultEmoji(roleId) }
        val icon = if (isMe) "" else (role?.icon ?: "")
        val avatarView = TvUi.avatar(
            this, avatarText, icon, 36, 12,
            if (isMe) me.name.hashCode() else roleId.hashCode()
        )

        if (isMe) {
            row.addView(col, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP))
            val avLp = LinearLayout.LayoutParams(TvUi.dp(this, 36), TvUi.dp(this, 36))
            avLp.leftMargin = TvUi.dp(this, 8)
            row.addView(avatarView, avLp)
        } else {
            val avLp = LinearLayout.LayoutParams(TvUi.dp(this, 36), TvUi.dp(this, 36))
            avLp.rightMargin = TvUi.dp(this, 8)
            row.addView(avatarView, avLp)
            row.addView(col, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP))
        }
        return row
    }

    private fun buildTextBubble(text: String, isMe: Boolean): TextView =
        TextView(this).apply {
            this.text = text
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTextColor(Color.WHITE)
            setBackground(TvUi.bubbleBg(this@ChatActivity, isMe))
            setPadding(
                TvUi.dp(this@ChatActivity, 13), TvUi.dp(this@ChatActivity, 9),
                TvUi.dp(this@ChatActivity, 13), TvUi.dp(this@ChatActivity, 9)
            )
            setLineSpacing(0f, 1.18f)
            maxWidth = TvUi.dp(this@ChatActivity, 250)
            elevation = TvUi.dp(this@ChatActivity, 2).toFloat()
        }

    /** 红包卡片：红渐变 + 白边 + 高光 + ic_redpacket；祝福语 + 金额；点击弹 Toast 并标记已领 */
    private fun buildRedPacket(m: ChatMsg): LinearLayout {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(
                TvUi.dp(this@ChatActivity, 14), TvUi.dp(this@ChatActivity, 12),
                TvUi.dp(this@ChatActivity, 16), TvUi.dp(this@ChatActivity, 12)
            )
            background = TvUi.redPacketBg(this@ChatActivity, m.opened)
            minimumWidth = TvUi.dp(this@ChatActivity, 216)
            elevation = TvUi.dp(this@ChatActivity, 3).toFloat()
            isClickable = true
            isFocusable = true
            setOnClickListener { openRedPacket(m) }
        }
        TvUi.pressFx(card)

        // 红包图标沿用原生 🧧（游戏素材里没有红包位图，不拿矢量 UI 图标顶替）；已领则降透明度灰化
        card.addView(TvUi.tv(this, "🧧", 28f, Color.WHITE).apply {
            gravity = Gravity.CENTER
            alpha = if (m.opened) 0.45f else 1f
            setPadding(TvUi.dp(this@ChatActivity, 2), 0, TvUi.dp(this@ChatActivity, 2), 0)
        })

        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val noteTv = TvUi.tv(
            this,
            m.note.ifEmpty { "恭喜发财，大吉大利" },
            15f,
            if (m.opened) 0xFFB9C4D2.toInt() else Color.WHITE,
            true
        ).apply {
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        col.addView(noteTv)
        val subText = if (m.opened) "已领取 · ${m.amount} 铲铲币" else "点击领取 · ${m.amount} 铲铲币"
        val sub = TvUi.tv(this, subText, 12f, if (m.opened) GlassUi.MUTED else 0xFFFFE0D6.toInt())
        col.addView(sub, LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP).apply {
            topMargin = TvUi.dp(this@ChatActivity, 4)
        })
        val lp = LinearLayout.LayoutParams(TvUi.WRAP, TvUi.WRAP)
        lp.leftMargin = TvUi.dp(this@ChatActivity, 10)
        card.addView(col, lp)
        return card
    }

    private fun openRedPacket(m: ChatMsg) {
        if (m.opened) {
            Toast.makeText(this, "这个红包已经领过啦～", Toast.LENGTH_SHORT).show()
            return
        }
        val idx = msgs.indexOfFirst { it === m || it == m || (m.id.isNotEmpty() && it.id == m.id) }
        if (idx >= 0) {
            val old = msgs[idx]
            msgs[idx] = old.copy(opened = true, text = old.text.ifEmpty { "[红包] " + old.note })
            store.saveChat(roleId, msgs)
            renderMessages()
        }
        Toast.makeText(this, "🧧 已领取 ${m.amount} 铲铲币", Toast.LENGTH_SHORT).show()
    }

    // ---------------- 发送 / 本地回复 ----------------

    private fun sendMessage() {
        val txt = input.text.toString().trim()
        if (txt.isEmpty()) return
        val now = System.currentTimeMillis()
        msgs.add(ChatMsg(who = "me", text = txt, t = now, id = "m$now"))
        store.saveChat(roleId, msgs)
        input.setText("")
        renderMessages()
        markRead()

        // 本地小脑回复 + 聊天奖励（8s 冷却），延迟 450ms 像在打字
        val res = game.sendChat(roleId, txt, now)
        refreshState()
        mainHandler.postDelayed({
            if (isFinishing || isDestroyed) return@postDelayed
            appendHer(res.reply)
        }, 450L)
    }

    /** 快捷互动：夸夸/摸头/抱抱/投喂 → 本地台词 + 冷却奖励，立即回一条 */
    private fun quickAct(kind: String) {
        val res = game.act(roleId, kind, System.currentTimeMillis())
        refreshState()
        if (res.rewarded && (res.affDelta > 0 || res.coinDelta > 0)) {
            Toast.makeText(this, "♥ +${res.affDelta} · 铲铲币 +${res.coinDelta}", Toast.LENGTH_SHORT).show()
        } else if (!res.rewarded && res.cooldownLeftMs > 0) {
            val sec = (res.cooldownLeftMs + 999) / 1000
            Toast.makeText(this, "还在冷却中，${sec} 秒后再来～", Toast.LENGTH_SHORT).show()
        }
        if (res.reply.isNotEmpty()) appendHer(res.reply)
    }

    /** 追加一条对方消息并落盘 */
    private fun appendHer(text: String) {
        val t = System.currentTimeMillis()
        msgs.add(ChatMsg(who = "her", text = text, t = t, id = "r$t"))
        store.saveChat(roleId, msgs)
        markRead()
        renderMessages()
    }

    /** 顶栏小字：铲铲币 / 好感等级 */
    private fun refreshState() {
        if (!::stateTv.isInitialized || !::game.isInitialized) return
        val coins = String.format(java.util.Locale.US, "%,d", game.coins())
        val aff = game.affinity(roleId)
        stateTv.text = "铲铲币 $coins · ♥ Lv${TavernGame.affLevel(aff)}"
    }

    private fun markRead() {
        if (::store.isInitialized) {
            store.setStr(TvUi.readKey(roleId), System.currentTimeMillis().toString())
        }
    }

    // ---------------- 菜单 / 弹窗 ----------------

    private fun showPlusMenu() {
        val items = arrayOf("🧧 发红包", "🖼 换头像", "🗑 清空聊天", "ℹ 权限说明")
        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("更多")
            .setItems(items) { _, which ->
                when (which) {
                    0 -> showRedPacketDialog()
                    1 -> showAvatarDialog()
                    2 -> showClearDialog()
                    3 -> showPermDialog()
                }
            }
            .setNegativeButton("取消", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(TvUi.SUB)
        }
        dlg.show()
    }

    /** 发红包：金额 + 祝福语 → 追加 kind=redpacket 消息 */
    private fun showRedPacketDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val p = TvUi.dp(this@ChatActivity, 20)
            setPadding(p, TvUi.dp(this@ChatActivity, 10), p, 0)
        }
        box.addView(TvUi.tv(this, "金额（铲铲币）", 12f, TvUi.MUTED))
        val amountEdit = GlassUi.input(this, "例如 66", "", numeric = true)
        box.addView(amountEdit, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 46)).apply {
            topMargin = TvUi.dp(this@ChatActivity, 6)
        })
        box.addView(TvUi.tv(this, "祝福语", 12f, TvUi.MUTED).apply {
            setPadding(0, TvUi.dp(this@ChatActivity, 14), 0, 0)
        })
        val noteEdit = GlassUi.input(this, "恭喜发财，大吉大利", "")
        box.addView(noteEdit, LinearLayout.LayoutParams(TvUi.MATCH, TvUi.dp(this, 46)).apply {
            topMargin = TvUi.dp(this@ChatActivity, 6)
        })

        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("发红包")
            .setView(box)
            .setPositiveButton("塞进红包", null)
            .setNegativeButton("取消", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(TvUi.GREEN)
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(TvUi.SUB)
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val amount = amountEdit.text.toString().trim().toIntOrNull() ?: 0
                if (amount <= 0) {
                    Toast.makeText(this, "金额要大于 0 哦～", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val note = noteEdit.text.toString().trim().ifEmpty { "恭喜发财，大吉大利" }
                sendRedPacket(amount, note)
                dlg.dismiss()
            }
        }
        dlg.show()
        dlg.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        amountEdit.requestFocus()
    }

    private fun sendRedPacket(amount: Int, note: String) {
        val now = System.currentTimeMillis()
        msgs.add(
            ChatMsg(
                who = "me", text = "[红包] $note", t = now, kind = "redpacket",
                amount = amount, note = note, opened = false, id = "rp$now"
            )
        )
        store.saveChat(roleId, msgs)
        renderMessages()
    }

    /** 换对方头像：6 个 emoji 按钮 → TavernStore.setAvatar */
    private fun showAvatarDialog() {
        val emojis = arrayOf("🦊", "🐰", "🐼", "🐸", "🦉", "🐱")
        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("换头像")
            .setItems(emojis) { _, which ->
                val e = emojis[which]
                store.setAvatar(roleId, e)
                refreshTopAvatar()
                renderMessages()
                Toast.makeText(this, "已换成 $e", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("取消", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(TvUi.SUB)
        }
        dlg.show()
    }

    private fun showClearDialog() {
        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("清空聊天")
            .setMessage("要清空和「$roleName」的聊天记录吗？")
            .setPositiveButton("清空", null)
            .setNegativeButton("取消", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(TvUi.RED)
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(TvUi.SUB)
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                msgs.clear()
                store.saveChat(roleId, msgs)
                renderMessages()
                dlg.dismiss()
                Toast.makeText(this, "聊天记录已清空", Toast.LENGTH_SHORT).show()
            }
        }
        dlg.show()
    }

    /** 顶栏「权限」说明：当前为本地离线模式 */
    private fun showPermDialog() {
        val dlg = AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("权限")
            .setMessage("当前是本地离线模式：\n• 读写本机酒馆数据（聊天 / 红包 / 朋友圈 / 我的资料）\n• 不联网、不调用外部接口\n• 联网 AI 与 3D 小人权限后续版本开放")
            .setPositiveButton("知道了", null)
            .create()
        dlg.setOnShowListener {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(TvUi.GREEN)
        }
        dlg.show()
    }
}
