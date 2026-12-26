# AI 操控 & 插件接口（原生侧设计，2026-12-25）

> 目标：给 AI 最大自由度 —— 能「看」页面（语义树）、能「点」任意按钮、能切页面/切实现、能注入/替换页面。
> **顺序（用户澄清）**：先把原有 WebView 页面**逐个原生化**；**原生化之后的原生页面再做成可插拔的「原生页面插件」**（可开关 / 可替换 / 可热插），这样后期调整方便。
> 不是把 WebView 页面当插件长期保留。

## 1. 原生类（android-native/core/）
| 类 | 作用 |
|---|---|
| `CzrPage` | 页面接口：`createView / onEnter / onExit / uiTree() / click(id) / setText(id,text)` |
| `PageRegistry` | 页面注册表：`register / load / setImpl(route, NATIVE|WEBVIEW|PLUGIN) / setEnabled / replace(route, factory)` |
| `AiController` | AI 操控：`pages() / currentRoute() / uiTree() / click(id) / setText(id,t) / open(route) / setImpl / setEnabled` |
| `PluginHost` | 插件宿主：`PluginRec{id,name,type,target,payload,enabled}`，类型 = webpage / native / css / js / theme；`upsert / setEnabled / apply / webCss(route) / webJs(route)` |

## 2. 页面切换（原生化 + 流畅）
- `MainActivity` 改为「壳」：`FrameLayout` 容器 + `PageRegistry` 取当前页面 `CzrPage.createView()`；
- 切换：`onExit()` → 视图做 150-220ms 淡入/位移动画（`ViewPropertyAnimator`）→ `onEnter()`；不再 reload 整个 WebView
- 页面实现可逐页切换：`impl_<route>` = `native` / `webview` / `plugin:<id>`（SharedPreferences `czr_pages`）
- 原有 WebView 页（list / tavern / codex / index）先注册成 `WEBVIEW` 实现（assets 路径），之后陆续换成 `NATIVE`，随时可切回

## 3. 插件（AI 可生成）
```json
{ "id": "my-btn", "name": "可疑玩家", "type": "js", "target": "replay", "payload": "...", "enabled": true }
{ "id": "my-page", "name": "我的面板", "type": "webpage", "target": "codex", "payload": "assets/3d/my.html" }
{ "id": "glass-red", "name": "红色玻璃主题", "type": "css", "target": "*", "payload": "..." }
```
- `webpage`：替换某路由页面（payload = 本地 html 路径 / 内联 HTML）
- `native`：原生页插件（反射 `com.czr.replay.plugin.<payload>` 实现 `CzrPage`）
- `css` / `js`：只影响 WebView 页的注入
- `theme`：原生主题令牌（主色/气泡色/圆角/背景）

## 4. JS 侧语义（保持 CZR_AI 一致）
WebView 页面里通过 `Android.aiCall("pages")` / `"uiTree"` / `"click:<id>"` / `"open:<route>"` 调用原生 `AiController`，
原生页面通过 `CzrPage.uiTree()` 返回 `[{id,text,bounds}]` —— AI 用同一套语义操控两端。

## 5. 原生页面插件（最终形态）
- 每个页面 = 一个原生 `CzrPage` 实现（Kotlin），按插件方式管理：
  `NativePagePlugin { id, name, route, version, factory: (Context) -> CzrPage, enabled }`
- 可做的事：开关某页插件 / 用插件页替换默认原生页 / 注册新页面（如 AI 生成的「查人面板」）/ 注入主题令牌（颜色、圆角、背景）
- 插件来源：内置注册表（编译进 APK）+ 外置（filesDir/plugins/<id>/，后续接 DexClassLoader 热加载）
- WebView 页仅作为**过渡兜底**，不进入插件体系

## 6. 状态
- ✅ 骨架代码：`CzrPage.kt / PageRegistry / AiController.kt / PluginHost.kt`
- ⬜ 待接：原生化各页面（壳/首页/酒馆/资料库/回放）→ 原生化完成后把每页注册成原生页面插件（可开关/替换）
