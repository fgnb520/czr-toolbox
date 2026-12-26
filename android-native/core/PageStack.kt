/* 页面栈（纯数据结构，可单测）：支持 push/pop/replace/重置，记录 route → args */
package com.czr.replay.core

class PageStack(private val maxDepth: Int = 24) {
    private val stack = ArrayList<String>()
    private val args = HashMap<String, String>()

    val size: Int get() = stack.size
    val current: String? get() = stack.lastOrNull()

    fun push(route: String, arg: String = ""): Boolean {
        if (route.isEmpty()) return false
        stack.add(route)
        if (arg.isNotEmpty()) args[route] = arg
        while (stack.size > maxDepth) stack.removeAt(0)
        return true
    }

    fun pop(): String? { if (stack.isEmpty()) return null; val r = stack.removeAt(stack.size - 1); args.remove(r); return r }
    fun replace(route: String, arg: String = ""): Boolean { if (stack.isNotEmpty()) { args.remove(stack.last()); stack.removeAt(stack.size - 1) }; return push(route, arg) }
    fun clearTo(route: String) { stack.clear(); stack.add(route) }
    fun reset(let_route: String = "") { stack.clear(); if (let_route.isNotEmpty()) stack.add(let_route) }
    fun arg(route: String? = current): String = args[route] ?: ""
    fun has(route: String): Boolean = stack.contains(route)
}
