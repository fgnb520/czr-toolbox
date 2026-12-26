/* 性能打点（廉价可观测）：mark(name) 记时间戳，since(name) 返回毫秒差，log 保存最近 30 条 */
package com.czr.replay.core

object Perf {
    private val marks = LinkedHashMap<String, Long>()
    private val logs = ArrayDeque<String>()

    fun mark(name: String) {
        val t = System.currentTimeMillis()
        marks[name] = t
        logs.addLast((logs.size + 1).toString() + ". " + name + " @" + t)
        while (logs.size > 30) logs.removeFirst()
    }

    /** 从 name 到现在过了多少毫秒（没打过点返回 -1） */
    fun since(name: String): Long {
        val t = marks[name] ?: return -1
        return System.currentTimeMillis() - t
    }

    fun dump(): String = logs.joinToString("\n")
}
