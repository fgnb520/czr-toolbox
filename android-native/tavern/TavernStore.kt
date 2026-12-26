/* ============================================================================
 * 酒馆 · 原生存储层（Kotlin）—— 原生迁移第一步
 * 目标：与 WebView 版 tavern 共用同一套 localStorage 键（SharedPreferences 兼容），
 *       迁移/导入导出零改动；模型见 docs/原生酒馆-对标微信抖音-设计稿.md
 *
 * 说明：本文件尚未接入 build_apk.sh（下轮加 kotlinc 编译步骤）；先随源码入库。
 * ========================================================================== */
package com.czr.replay.tavern

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** 一条聊天消息 */
data class ChatMsg(
    val who: String,          // "me" | "her"
    val text: String,
    val t: Long = 0L,         // 时间戳（毫秒）
    val kind: String = "",    // "" | "redpacket"
    val amount: Int = 0,      // 红包金额（铲铲币）
    val note: String = "",    // 红包祝福语
    val opened: Boolean = false,
    val id: String = ""
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("who", who); put("text", text); put("t", t)
        if (kind.isNotEmpty()) put("kind", kind)
        if (amount > 0) put("amount", amount)
        if (note.isNotEmpty()) put("note", note)
        if (opened) put("opened", true)
        if (id.isNotEmpty()) put("id", id)
    }

    companion object {
        fun fromJson(o: JSONObject) = ChatMsg(
            who = o.optString("who", "her"),
            text = o.optString("text", ""),
            t = o.optLong("t", 0L),
            kind = o.optString("kind", ""),
            amount = o.optInt("amount", 0),
            note = o.optString("note", ""),
            opened = o.optBoolean("opened", false),
            id = o.optString("id", "")
        )
    }
}

/** 我的资料（对应 czr_tv_me） */
data class MeProfile(val name: String = "我", val avatar: String = "🐟", val persona: String = "")

/** 原生侧统一读写：所有键沿用 WebView 版的 czr_tv_* */
class TavernStore(context: Context) {
    private val sp: SharedPreferences =
        context.getSharedPreferences("czr_tv_native", Context.MODE_PRIVATE)

    // --- 通用 ---
    fun getStr(key: String, def: String = ""): String = sp.getString(key, def) ?: def
    fun setStr(key: String, v: String?) { sp.edit().putString(key, v ?: "").apply() }
    fun getJson(key: String): JSONObject? = try { JSONObject(getStr(key, "{}").ifEmpty { "{}" }) } catch (e: Exception) { null }

    // --- 我的资料 ---
    fun me(): MeProfile {
        val o = getJson("czr_tv_me") ?: JSONObject()
        return MeProfile(o.optString("name", "我").ifEmpty { "我" }, o.optString("avatar", "🐟").ifEmpty { "🐟" }, o.optString("persona", ""))
    }
    fun saveMe(p: MeProfile) { setStr("czr_tv_me", JSONObject().put("name", p.name).put("avatar", p.avatar).put("persona", p.persona).toString()) }

    // --- 聊天记录（最多 60 条，与 web 版一致） ---
    fun chatKey(roleId: String) = "czr_tv_chat_$roleId"
    fun loadChat(roleId: String): MutableList<ChatMsg> {
        val out = mutableListOf<ChatMsg>()
        try {
            val arr = JSONArray(getStr(chatKey(roleId), "[]"))
            for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(ChatMsg.fromJson(it)) }
        } catch (_: Exception) {}
        return out.takeLast(CHAT_KEEP).toMutableList()
    }
    fun saveChat(roleId: String, msgs: List<ChatMsg>) {
        val arr = JSONArray()
        msgs.takeLast(CHAT_KEEP).forEach { arr.put(it.toJson()) }
        setStr(chatKey(roleId), arr.toString())
    }

    // --- 自定义头像（czr_tv_avatar_<id>） ---
    fun avatar(roleId: String): String = getStr("czr_tv_avatar_$roleId", "")
    fun setAvatar(roleId: String, v: String?) { setStr("czr_tv_avatar_$roleId", v ?: "") }

    // --- 聊天背景 / 气泡颜色 / 3D 开关 ---
    fun chatBg(roleId: String): String = getStr("czr_tv_chatbg_$roleId", getStr("czr_tv_chatbg", ""))
    fun bubbleCfg(): JSONObject = getJson("czr_tv_bubble") ?: JSONObject()
    fun use3d(): Boolean = getStr("czr_tv_3d", "0") == "1"

    // --- 好友/角色列表（数据来自 assets 的 wardrobe.js，原生侧后续用 JSON 化数据） ---
    companion object { const val CHAT_KEEP = 60 }
}
