/* ============================================================================
 * 酒馆 · 本地小脑（纯逻辑，不依赖 Android View / Context）
 * - 台词池转自 web/src/tavern-lines.ts（挑核心 + 适配原生），回复规则转自
 *   web/src/tavern.ts 的 cannedReply（离线预设对话）
 * - 只做文本生成，不读写存储、不改状态；金币/好感/冷却在 TavernGame.kt
 * - 可直接 JVM 单测：TavernBrain.rng 是测试钩子（返回 [0,1) 的随机数）
 * ========================================================================== */
package com.czr.replay.tavern

import java.util.Locale
import kotlin.math.floor

object TavernBrain {
    /** 测试钩子：返回 [0,1) 的随机数；默认 Math.random()，单测可替换成固定值 */
    @Volatile
    var rng: () -> Double = { Math.random() }

    // ---------------- 台词池（{n} 会替换成角色名） ----------------

    /** 打招呼（web TV_LINES.greet） */
    val GREET: List<String> = listOf(
        "来啦～今天想聊什么？",
        "嗨嗨，等你很久了！",
        "（抬头）你来啦，快坐～",
        "欢迎回来～我刚才还在想你。",
        "酒馆的灯还亮着，就等你推门呢～",
        "哟，今天的摸金搭子来了？",
        "快快快，坐我旁边，这位置给你留的。",
        "（探头）脚步声一听就是你～",
        "来啦来啦，我正擦杯子呢。",
        "{n} 在这儿等你呢，今天想聊点什么？"
    )

    /** 冷场主动搭话（web TV_LINES.idle） */
    val IDLE: List<String> = listOf(
        "（凑过来）在忙吗？有点无聊…",
        "突然想问你：你最喜欢哪张地图？",
        "欸，要不要去摸金？{n} 手气超好的。",
        "（哼歌）♪～",
        "猜猜我现在在想什么？",
        "你今天话好少哦，是不是累了？",
        "（戳了戳你）喂～还在吗？",
        "我刚翻了翻资料库，看入迷了。",
        "外面天色怎么样？",
        "想听我说说今天的事吗？",
        "（托腮）你认真起来的样子还挺好看的。",
        "要不要跟我去四队闯一闯？"
    )

    /** 夸夸（web TV_LINES.act.praise） */
    val ACT_PRAISE: List<String> = listOf(
        "嘿嘿，被你夸得都不好意思了～",
        "真的吗？那我再多说两句！",
        "哼，算你有眼光～",
        "（耳朵红了）没、没有啦…",
        "唔…再夸一句好不好？",
        "这还差不多～",
        "（捂脸）讨厌啦，再说一遍。",
        "你这张嘴，比平安果还甜。"
    )

    /** 摸头（web TV_LINES.act.pat） */
    val ACT_PAT: List<String> = listOf(
        "（被摸头）欸——头发都乱了啦～",
        "（蹭了蹭）嘿嘿…",
        "！（脸红）才、才没有很舒服呢。",
        "再摸一下下…就一下。",
        "唔…好舒服。",
        "（眯起眼）像只猫一样被顺毛了。",
        "摸头可以，别摸乱我的发型。",
        "（炸毛）喂！我又不是土拨鼠！"
    )

    /** 抱抱（web TV_LINES.act.hug） */
    val ACT_HUG: List<String> = listOf(
        "（抱了一下）唔…好暖。",
        "那就抱一下，不许松手太久哦。",
        "（张开手）来！",
        "嗯…这样就不怕了。",
        "（把脸埋进肩膀）…谢谢。",
        "抱紧一点也没关系的。",
        "（犹豫了一下，还是抱了上来）就一下下。",
        "（小声）再抱紧点，外面风大。"
    )

    /** 投喂（web TV_LINES.act.feed） */
    val ACT_FEED: List<String> = listOf(
        "啊呜——真好吃！谢谢你～",
        "（嚼嚼）唔，你怎么知道我爱吃这个？",
        "投喂成功！感觉又能再战十局了。",
        "（眼睛一亮）还有吗？",
        "跟你分享一半～啊。",
        "吃了你的东西，就得听你话了吗？哼～",
        "（鼓着腮帮子）别、别盯着我看啦。",
        "（心满意足地叹气）活着真好，有饭吃真好。"
    )

    /** 聊游戏（web TV_LINES.topic） */
    val TOPIC: List<String> = listOf(
        "今天去哪张图摸金？",
        "听说最近好多人都在爬山。",
        "你觉得哪个怪物最可怕？",
        "我超想去看一看梦境梨园。",
        "要不要一起去四队对抗？我罩你！",
        "无限梦境走一趟？听说里面什么都敢长出来。",
        "今天的平安果，你备够了没有？",
        "这瓶酒，是用回收物换的，猜猜值不值？",
        "听说怪物怕光，要不要带盏灯笼？",
        "你上次摸金，带回来的是什么宝贝？"
    )

    /** 考考我（答题玩法后续接入资料库题库，先给热身题） */
    val QUIZ: List<String> = listOf(
        "考考你～平安果分白、紫、金、红几种品质，红色是不是最稀有的？",
        "考考你～遇上鬼新娘，一个人走还是结伴走？",
        "考考你～四队对抗里，你会把队友落在后头吗？",
        "考考你～进无限梦境之前，平安果备够了没有？",
        "考考你～听说怪物怕光，那出门要不要带盏灯笼？",
        "考考你～摸金带回来的回收物，你还记得哪件最值钱吗？"
    )

    /** 没登记的互动类型 → 兜底台词 */
    val ACT_FALLBACK: List<String> = listOf(
        "（歪头）你想让我做什么呀？",
        "嗯？这个互动我还没学会呢～"
    )

    /** 快捷互动 kind → 台词池 */
    val ACT_LINES: Map<String, List<String>> = mapOf(
        "praise" to ACT_PRAISE,
        "pat" to ACT_PAT,
        "hug" to ACT_HUG,
        "feed" to ACT_FEED,
        "game" to TOPIC,
        "quiz" to QUIZ
    )

    /** 角色专属台词（web TV_LINES.role 挑了一部分常用角色） */
    val ROLE_LINES: Map<String, List<String>> = mapOf(
        "小黄" to listOf(
            "今天也要元气满满哦！",
            "我第一次出任务，你可别丢下我～",
            "教练说过，笑一笑运气就会变好！",
            "听说梦里也有回收物，真的假的？"
        ),
        "爱丽丝" to listOf(
            "受伤了要第一时间告诉我。",
            "急救箱我带着呢，放心冲吧。",
            "身体不舒服的话，记得多休息哦。",
            "队友倒下了，我来！谁也别拦我。"
        ),
        "零" to listOf(
            "……跟紧我。",
            "我话少，但眼睛很尖。",
            "别回头，继续走。",
            "我的刀，不砍自己人。"
        ),
        "阿念" to listOf(
            "桃木剑借你握一下？很沉的。",
            "毛球，别乱跑！",
            "太上慈悲……后面是什么来着？",
            "符纸还够用，别慌。"
        ),
        "逍遥" to listOf(
            "古董这东西，得会看。",
            "手稳，心更要稳。",
            "这件物件，有点年头了。",
            "摸金不是贪财，是懂规矩。"
        ),
        "薇薇安" to listOf(
            "我看到的未来里…你会平安回来。",
            "别怕，预兆站在我们这边。",
            "水晶球说，今天运气不错。",
            "星象告诉我，今晚酒馆会来客人。"
        ),
        "莉莉" to listOf(
            "布布说，它喜欢你的味道～",
            "别、别看我…我们是朋友对吧？",
            "布布，别往人家身上蹭！",
            "布布说它今晚想睡你脚边…才不是我说的！"
        ),
        "小满" to listOf(
            "长生…是祝福，也是枷锁。",
            "你猜我今天几岁？",
            "漂泊这么久，倒也不觉得孤单了。",
            "长生的人最懂，平安二字有多重。"
        ),
        "九儿" to listOf(
            "来，抽支签，我看看你今天运势。",
            "算卦不算命，图个安心。",
            "归平胡同的江湖术士，说的就是我。",
            "刚起了一卦，今日宜摸金，忌独行。"
        ),
        "狐妖" to listOf(
            "嘻，被你看穿了？",
            "你的心神…借我看看？",
            "（摇扇）这杯酒，可别喝太快哦。"
        ),
        "土拨鼠" to listOf(
            "吱吱！",
            "（嗅嗅）你身上有宝贝的味道！",
            "吱！（把平安果推到你面前）"
        ),
        "精绝女皇" to listOf(
            "闯入者，你打扰了沉睡的王者。",
            "（抬手）异空间，为你开启。",
            "凡人，你的胆量…倒有几分意思。"
        )
    )

    /** 兜底回复（web cannedReply 默认 4 句） */
    val REPLY_DEFAULT: List<String> = listOf(
        "嗯嗯，我在听，然后呢？",
        "听起来挺有意思的，说下去嘛。",
        "唔…让我想想。（歪头）",
        "哈哈，你真会说话。"
    )

    val REPLY_LIKE: List<String> = listOf(
        "唔…被你这么说，脸上有点热呢。",
        "喜欢呀，不过要看你表现咯～",
        "你猜？"
    )

    val REPLY_EAT: List<String> = listOf(
        "要一起吃点东西吗？",
        "我请你吃好吃的！",
        "饿了就去吃饭，别硬撑哦～"
    )

    val REPLY_THANKS: List<String> = listOf(
        "不客气～随时来找我聊天。",
        "嘿嘿，跟{n} 还客气什么～"
    )

    val REPLY_NIGHT: List<String> = listOf(
        "晚安，做个好梦。",
        "晚安～明天也要来找我哦。"
    )

    val REPLY_MONSTER: List<String> = listOf(
        "鬼新娘会锁定落单的人…千万别一个人走。",
        "兵俑在噩梦难度特别凶，听到脚步就要跑！",
        "土拨鼠其实挺可爱的，只要它不咬人。",
        "怪物再凶，也别丢下队友一个人跑哦。"
    )

    val REPLY_PERSONA_NURSE: List<String> = listOf(
        "身体不舒服的话要记得休息哦。",
        "让我看看你的状态…还好吗？"
    )

    val REPLY_PERSONA_SWORD: List<String> = listOf(
        "江湖路远，有事尽管说。",
        "喝杯茶再走？"
    )

    val REPLY_PERSONA_FOX: List<String> = listOf(
        "嘻，被你看穿啦？",
        "本小姐可不是普通人哦～"
    )

    // ---------------- 预编译关键词（顺序与 web cannedReply 对齐） ----------------

    private val RE_HELLO = Regex("你好|嗨|hi|hello|在吗|在么", RegexOption.IGNORE_CASE)
    private val RE_NAME = Regex("名字|你是谁|叫什么")
    private val RE_LIKE = Regex("喜欢|爱|想我")
    private val RE_SKILL = Regex("技能|厉害|能力")
    private val RE_ANGRY = Regex("生气|讨厌|滚")
    private val RE_EAT = Regex("吃|饭|饿")
    private val RE_THANKS = Regex("谢谢|感谢")
    private val RE_NIGHT = Regex("晚安|睡")
    private val RE_3D = Regex("3d|模型|看看你", RegexOption.IGNORE_CASE)
    private val RE_AFF = Regex("好感|亲密度|关系")
    private val RE_COINS = Regex("铲铲币|多少钱|钱")
    private val RE_MONSTER = Regex("怪物|鬼新娘|大熊|兵俑")
    private val RE_PERSONA_NURSE = Regex("护士|医生|医院")
    private val RE_PERSONA_SWORD = Regex("剑|武侠|江湖")
    private val RE_PERSONA_FOX = Regex("猫|狐|妖")

    // ---------------- 对外 API ----------------

    /** 随机挑一句打招呼台词 */
    fun greet(roleName: String): String = fill(pick(GREET), roleName)

    /** 冷场时挑一句主动搭话（角色有专属台词时约 1/3 概率优先说） */
    fun idle(roleName: String): String {
        val own = ROLE_LINES[roleName]
        if (own != null && rng() < 0.35) return fill(pick(own), roleName)
        return fill(pick(IDLE), roleName)
    }

    /** 角色专属台词；没有登记该角色返回空串 */
    fun roleLine(roleName: String): String {
        val own = ROLE_LINES[roleName] ?: return ""
        return fill(pick(own), roleName)
    }

    /**
     * 快捷互动台词：praise/pat/hug/feed/game/quiz → 对应文案池随机一句；
     * 未登记的 kind 回兜底话术（不会抛异常）
     */
    fun quickAct(kind: String): String {
        val pool = ACT_LINES[kind.trim().lowercase(Locale.ROOT)] ?: ACT_FALLBACK
        return fill(pick(pool), "")
    }

    /** 本地小脑回复（3 参签名，与设计稿一致；不带当前金币/好感数值） */
    fun reply(roleName: String, userText: String, persona: String = ""): String =
        reply(roleName, userText, persona, -1, -1)

    /**
     * 本地小脑回复（带当前状态版本：aff/coins < 0 表示未知，不报具体数值）
     * 关键词规则与 web cannedReply 对齐：你好/名字/喜欢/技能/生气/吃/谢谢/晚安/
     * 3D/好感/铲铲币/怪物 → 人设关键词 → 兜底
     */
    fun reply(roleName: String, userText: String, persona: String, aff: Int, coins: Int): String {
        val n = roleName.ifBlank { "我" }
        val t = userText.trim()
        val per = persona

        if (RE_HELLO.containsMatchIn(t)) return fill(
            pick(
                listOf(
                    "你好呀，我是$n，今天想聊点什么？",
                    "嗨～$n 在这儿呢，怎么啦？",
                    "在的在的，找$n 有事吗？"
                )
            ),
            n
        )
        if (RE_NAME.containsMatchIn(t)) return "我是${n}呀，来自《超自然行动组》～"
        if (RE_LIKE.containsMatchIn(t)) return fill(pick(REPLY_LIKE), n)
        if (RE_SKILL.containsMatchIn(t)) {
            return "$n 当然有拿手本事啦，要不要去「资料库」看看我的 3D 模型和技能？"
        }
        if (RE_ANGRY.containsMatchIn(t)) return "…哼，不理你了三秒钟。"
        if (RE_EAT.containsMatchIn(t)) return fill(pick(REPLY_EAT), n)
        if (RE_THANKS.containsMatchIn(t)) return fill(pick(REPLY_THANKS), n)
        if (RE_NIGHT.containsMatchIn(t)) return fill(pick(REPLY_NIGHT), n)
        if (RE_3D.containsMatchIn(t)) return "点右上角「3D」就能看到我的模型啦！"
        if (RE_AFF.containsMatchIn(t)) {
            if (aff >= 0) {
                return "唔…现在是 Lv${TavernGame.affLevel(aff)} 哦（♥ $aff），多陪我聊聊会涨的～"
            }
            return "唔…多陪我聊聊、夸夸我、摸摸头，好感就会慢慢涨的哦～"
        }
        if (RE_COINS.containsMatchIn(t)) {
            return if (coins >= 0) {
                "你现在有 ${fmtInt(coins)} 铲铲币呀，去摸金或者四队赚一点嘛。"
            } else {
                "铲铲币呀…去摸金或者四队赚一点嘛，现在攒了多少啦？"
            }
        }
        if (RE_MONSTER.containsMatchIn(t)) return fill(pick(REPLY_MONSTER), n)

        // 人设关键词感知
        if (RE_PERSONA_NURSE.containsMatchIn(per)) return fill(pick(REPLY_PERSONA_NURSE), n)
        if (RE_PERSONA_SWORD.containsMatchIn(per)) return fill(pick(REPLY_PERSONA_SWORD), n)
        if (RE_PERSONA_FOX.containsMatchIn(per)) return fill(pick(REPLY_PERSONA_FOX), n)

        return fill(pick(REPLY_DEFAULT), n)
    }

    // ---------------- 内部工具 ----------------

    private fun pick(list: List<String>): String {
        if (list.isEmpty()) return ""
        val r = rng()
        val f = if (r.isNaN()) 0.0 else r.coerceIn(0.0, 0.999999999)
        val i = floor(f * list.size).toInt().coerceIn(0, list.size - 1)
        return list[i]
    }

    private fun fill(line: String, roleName: String): String =
        line.replace("{n}", roleName.ifBlank { "我" })

    private fun fmtInt(v: Int): String = String.format(Locale.US, "%,d", v)
}
