# 液态玻璃 UI 设计规范 v3

> 适用范围：`android-native/` 原生 Kotlin 页面（`com.czr.replay.*`）与 `res/drawable/` 资源。
> 对齐实现：`android-native/core/GlassUi.kt`（Liquid Glass v3）、`ThemeTokens.kt`、`CzrPage.kt`、`PluginHost.kt`、`ModuleRegistry.kt`、`AiController.kt`、`Ui.kt`、`BackNav.kt`；`res/drawable/ic_*.xml`（15 个矢量）。
> 相关文档：`docs/原生框架-骨架与交互规范.md`、`docs/底层框架强化.md`、`docs/AI操控与插件接口.md`、`docs/模块文档规范.md`。
> 本规范只定义规则与接口契约，不改代码；文档里的「需新增 API」是后续 `GlassUi` 的补齐清单。

## 1. 设计原则（5 条）

1. **层级**（Depth）：页面只有 3 层——背景（渐变 + 两团光斑）→ 玻璃卡/行 → 前景控件。层级用「亮度差 + 描边 + 小阴影」表达，不靠投影堆叠；深色下阴影弱，**有 elevation 必须有 1dp 亮边**。
2. **留白**（Breathing）：页面左右 ≥16dp，卡片内边距 16×14，卡片间距 10–12，分组间距 16；任何文本块不贴边，行高 ≥48dp 才可点。
3. **玻璃只用一层**：一屏只有一张「玻璃卡」叠在背景上；卡片里不再套玻璃卡，子项用分隔线 `0x14FFFFFF` 或纯色底；同屏光斑 ≤2 团。
4. **对比度**：正文 `TEXT #EAF0F7` 对卡底 12.66:1、`MUTED #8B95A5` 4.80:1，均 ≥4.5；`DIM #5A6675` 仅限占位符/装饰（2.48:1），不承载必要信息；绿底上的文字改深色 `#0E1520`（7.68:1）。
5. **动效克制**：只做「位移 / 透明度 / 0.98 按压 / 1.18 弹跳」，单段 ≤250ms；不做循环闪烁、不做背景动效、不做 3D 翻转；系统关闭动画时直接跳终态。

## 2. Design Tokens

> 单一来源：`GlassUi`（颜色/尺寸）+ `ThemeTokens`（可被 `type=theme` 插件覆盖）。页面**禁止写死色值**；现状 `TvUi` 的局部常量须与本节同值，并逐步迁入 `GlassUi`。

### 2.1 颜色

| Token | 值 | 用途 |
|---|---|---|
| `BG_TOP` / `BG_MID` / `BG_DEEP` | `#0B1726` / `#071220` / `#040A12` | 页面竖向渐变（`liquidPageBg`） |
| `GLOW_CYAN` | `0x3322D3EE` | 径向光斑 1（左上，半径 320dp） |
| `GLOW_GOLD` | `0x26F0CF94` | 径向光斑 2（右下，半径 280dp） |
| `GLASS_TOP` / `GLASS_MID` / `GLASS_BOT` | `0xF22A3A50` / `0xE61C2A3C` / `0xF0162232` | 玻璃卡渐变三停（`liquidCardBg`） |
| `GLASS_FLAT` | `0xE01B2534` | 兜底纯玻璃（旧 `glassBg`） |
| `STROKE` / `STROKE_IN` / `HAIRLINE` | `0x40FFFFFF` / `0x22FFFFFF` / `0x14FFFFFF` | 外描边 1dp / 内描边 1dp / 分隔线 1dp |
| `TEXT` | `#EAF0F7` | 主文字（`h1` 可用暖白 `#F5F0E4`） |
| `MUTED` | `#8B95A5` | 次文字 / 未选图标 |
| `DIM` | `#5A6675` | 占位符 / 禁用（仅装饰，2.48:1） |
| `PRIMARY` / `PRIMARY_HI` / `PRIMARY_DEEP` | `#07C160` / `#3BE08F` / `#07B25A` | 微信绿主色 / 按钮渐变顶 / 渐变底 |
| `ON_PRIMARY` | `#0E1520` | 绿底上的文字（替代白字，7.68:1） |
| `GOLD` / `GOLD_DEEP` | `#F0CF94` / `#C99A52` | 金色强调（分组标签/品牌/奖励） |
| `RED` / `DANGER` / `LINK` / `CYAN` | `#FF5A5F` / `#FF6B6B` / `#9CC9FF` / `#22D3EE` | 未读点 / 错误文案 / 链接昵称 / 信息高光 |
| `BADGE_GOLD` | `#F7DB9A → #C99A52` | IconBadge 轮换 0（金） |
| `BADGE_GREEN` | `#4AE08F → #07A653` | IconBadge 轮换 1（绿） |
| `BADGE_BLUE` | `#6FB8FF → #2A72D6` | IconBadge 轮换 2（蓝） |
| `BADGE_PURPLE` | `#C0A4FF → #7A55D8` | IconBadge 轮换 3（紫） |
| `BADGE_ORANGE` | `#FFB27A → #E0703A` | IconBadge 轮换 4（橙） |
| 徽章内前景 | `#0E1520` | 五色徽章上的图标/字符（10.7:1–13.6:1） |
| 红包特例 | `#FF6B5A → #E03A2C` + 白 85% 边 + 顶部白 25% 高光 | 红包卡片；已领取灰化 `#3C4858 → #293444` |
| 遮罩 | `0x99000000` | Dialog / BottomSheet 背景 |
| 按压态 | `0x33FFFFFF`（卡/行）～`0x40FFFFFF`（按钮/药丸） | Ripple 水波 |

对比度速查（WCAG 2.1，已按 sRGB 核算）：TEXT/卡 12.66 · MUTED/卡 4.80 · MUTED/背景 5.96 · GOLD/卡 9.72 · PRIMARY/背景 7.56 · PRIMARY/卡 6.09 · DIM/卡 2.48（仅装饰）· **白/PRIMARY 2.38、白/#3BE08F 1.72（不达标 → 用 ON_PRIMARY）** · 白/#FF5A5F 3.05（小圆点不算文本；数字红点底改 `#D93A3F`，白字 4.54）。

### 2.2 字号层级（sp）

| 档位 | 字号 / 字重 | 用途 |
|---|---|---|
| Title | 21 / 加粗 | 页面大标题（`GlassUi.h1` 21sp） |
| Section | 16 / 中等 | 卡片标题、列表主标题 |
| Body | 14 / 常规–中等 | 正文、按钮、输入框 |
| Sub | 13 / 常规 | 次要正文、长副题 |
| Caption | 12 / 常规 | 辅助说明、卡片副题 |
| Label | 11 / 中等 | 分组标签、Tag、底部导航文字 |

- 字体：正文 `sans-serif`，加粗 `sans-serif-medium`（`GlassUi.text(..., bold = true)`）。
- 行高：正文 1.3 / 标题 1.2；只允许 11/12/13/14/16/21 六档，旧代码的 10.5/13.5/15.5/17 按就近档收口。
- 全局缩放：`ThemeTokens.fontScale`（0.9–1.15）统一乘到 sp 上。

### 2.3 间距（dp）

`4`（图标与文字）/ `8`（输入框之间、Chip 间）/ `12`（卡内元素间、列表行间距、头像–文本）/ `16`（页面左右、卡片内边距、分组间）/ `20`（弹层内边距、页面顶部留白）/ `24`（页面底部、大分组）。
栅格：页面水平 16；卡片内 16×14（现行 `liquidCard`）。

### 2.4 圆角（dp）

`12` 输入框/小控件（`GlassUi.input`）· `16` 按钮（`glassButton`）· `20` 卡片（`liquidCard`）· `999` 胶囊/标签/药丸/红点（实现用 高度/2）；附加：头像/缩略图 14，IconBadge 圆角 = `sizeDp / 3`。

### 2.5 阴影 / 高程

| dp | 用途 |
|---|---|
| 0 | 页内文本、分隔线 |
| 2 | 列表行、聊天气泡、顶栏、卡片内输入 |
| 3 | 玻璃卡（`liquidCard`）、发送按钮、红包卡 |
| 6 | 悬浮底部 Tab 条（酒馆） |
| 8 | 底部导航栏 |

规则：同屏相邻层差 ≤3dp；禁止同一卡片叠两种 elevation；elevation 必须配 1dp 亮边。

### 2.6 动效时长与缓动

| Token | 时长 | 用途 |
|---|---|---|
| Micro | 120ms | 按压缩放 0.98、图标回弹（120→140ms） |
| Fast | 160ms | 切页淡入 + 6dp 上移、导航颜色/文字切换（出场 120–140ms） |
| Nav | 180ms | 底部导航药丸滑动、强调反馈 |
| Slow | 250ms | Dialog / BottomSheet 进出、大块内容切换（出场 180ms） |

- 缓动：标准 `PathInterpolator(0.2f, 0.8f, 0.2f, 1f)`（≈cubic-bezier(0.2,0.8,0.2,1)）；退出 `(0.4, 0, 1, 1)`；弹跳仅导航图标用 `OvershootInterpolator(1.2)`。
- 上限：交互动效一律 ≤250ms；骨架 shimmer 为循环 1200ms（不属交互动效）。
- 统一 `setStateListAnimator(null)`，避免系统默认 elevation 动画叠加。

## 3. 组件库清单

> API 标记：✅ 已有 · 🟡 页面内局部实现（待上收）· ❌ 需新增。路径均相对 `android-native/core/GlassUi.kt`。

| 组件 | 用途 | 尺寸 / 间距 | 状态 | API（现状 → 建议） |
|---|---|---|---|---|
| PageBackground | 全屏液态玻璃底 | match×match；3 段渐变 + 2 光斑（320/280dp） | 静态（不随滚动动） | ✅ `liquidPageBg(ctx)`；旧 `pageBg(ctx)` 新页不再用 |
| GlassCard | 内容容器 | 圆角 20；padding 16×14；elevation 3 | 默认 / 可点（Ripple 0x33FFFFFF + 圆角 mask）/ 按下 0.98 | ✅ `liquidCardBg(ctx, radius)`、`liquidCard(ctx, orientation)`；🟡 `clickableLiquidCard` 在 `HomePage` 就地实现 → ❌ 收进 `GlassUi.clickableLiquidCard(ctx, orientation)` |
| ListRow | 列表项：图标+标题+副题+箭头 | 高 64–76；图标 42–52；文本列左 12；箭头 18；行距 10 | 默认 / 按下 / 禁用 | 组合现有 → ❌ `GlassUi.listRow(ctx, iconRes, title, subtitle, idx, onClick)`（箭头改 `ic_chevron`，替代 `ic_back` 旋转 180） |
| IconBadge | 模块/头像/功能标识 | 40/44/46/52/58/62；圆角 = size/3；内图标 = size×0.5；五色按 idx 轮换 | 静态（idx 固定，不随状态变） | ✅ `iconBadge(ctx, resId, idx, sizeDp)`、`badge(ctx, char, idx, sizeDp)` |
| PrimaryButton | 主操作（保存/发送/确认） | 高 ≥48；圆角 16；padding 18；14sp | 默认 / 按下 Ripple 40% 白 / 禁用 40% 透明 | ✅ `glassButton(ctx, text, primary = true)`；⚠ 文字改 `ON_PRIMARY`（见 2.1） |
| GhostButton | 次要操作 | 同 PrimaryButton；白 25%→10% 底 + 白 23% 边 | 同上 | ✅ `glassButton(ctx, text, primary = false)` |
| Chip | 快捷互动/筛选（可点可选） | 高 32–36；圆角 999；padding 16×8；13sp medium；间距 8 | 默认 / 选中（绿 `0x4D35DA86→0x2607B25A` + 亮边 `0xCC7CFFB2`）/ 按下 / 禁用 | 🟡 `TvUi.glassPill`、`TvUi.emojiChipBg`、`TvUi.tabPillBg` → ❌ `GlassUi.chip(ctx, text, selected, onClick)` |
| Tag | 计数/状态/分类（不可点） | 高 20–24；圆角 999；padding 10×4；11sp | 金 / 绿（`glassBg(primary = true)`）/ 灰 | 🟡 `TvUi.countPill` → ❌ `GlassUi.tag(ctx, text, tone)` |
| Input | 单行/多行输入 | 单行 ≥44，多行 min 84；圆角 12（聊天可 22 胶囊）；padding 12×10（聊天 14×11）；14sp | 默认 / 聚焦（描边 PRIMARY 60%）/ 错误（DANGER）/ 禁用 | ✅ `input(ctx, hint, value, numeric)`；❌ 聚焦描边、多行、错误态（`TvUi.glassEdit` 待上收） |
| Switch | 开关（设置/模块/插件） | 行高 ≥48；行竖 padding 6 | 开（thumb PRIMARY / track `0x5507C160`）/ 关（`#6B7684` / `0x33FFFFFF`）/ 禁用 | 🟡 `MePage.switchRow` → ❌ `GlassUi.switchRow(ctx, title, subtitle, checked, onChange)` |
| BottomNav | 底部主导航（2–4 项） | 高 56 + bottom inset；上圆角 22；药丸 42 高（宽 = tab 宽 −20，left 10）；图标 24；文字 11 | 选中（PRIMARY + 药丸）/ 未选（MUTED）/ 按下 | 🟡 `HomeActivity` 内联 `navBarBg/navPillBg/syncNav` → ❌ `GlassUi.bottomNav(ctx, items, selected, onSelect)`；药丸滑动 180ms + 图标 1.18 弹跳 120→140ms |
| TopBar | 二级页/聊天页顶栏 | 高 52–56（不含状态栏 inset）；水平 padding 16；返回热区 40×40、图标 24；标题 21（聊天 17）；动作 40×40 | 默认 / 滚动后半透明玻璃底（`0xCC14283F→0x99101F33` + 白 12% 边）/ 按下 | 🟡 6 处复制 `backBox`（notice/perm/update/replay/codex/chat）→ ❌ `GlassUi.topBar(ctx, title, subtitle, actions, onBack)` + `GlassUi.backButton(ctx, onBack)` |
| Toast | 轻提示 | 原生 Toast 短时长；13–14sp；距底部导航上 16 | 自动消失 | ✅ `Ui.toast(act, msg)`（带 try-catch）；❌ `GlassUi.toast(ctx, msg)` 供非 Activity 复用 |
| Dialog | 确认/输入弹窗 | 宽 = 屏宽 −48；圆角 20；padding 20；标题 16 / 正文 14；按钮并排间距 12；遮罩 0x99000000 | 默认 / 危险操作（DANGER 按钮）/ 输入 | 🟡 `AlertDialog.Builder(Theme_Material_Dialog_Alert)`（`ChatActivity` 4 处）→ ❌ `GlassUi.dialog(...)`（250ms fade + 0.96→1） |
| BottomSheet | 底部面板（＋面板/菜单/选择器） | 上圆角 22；最大高 80% 屏；拖手 36×4dp `0x66FFFFFF`；padding 20；bottom inset | 展开 / 收起 / 拖拽 | ❌ 无 → `GlassUi.bottomSheet(ctx, title, content, onDismiss)`（250ms translateY + fade；返回键/下滑关闭；替代 `showPlusMenu`） |
| Skeleton | 加载占位 | 条高 12–16；圆角 999；卡内 2–3 条；shimmer 1200ms 往返 | 加载中（>300ms 才出） | ❌ 无（现用「加载中…」文字）→ `GlassUi.skeleton(ctx, w, h)`、`GlassUi.skeletonList(ctx, n)` |
| EmptyState | 空态/错误态 | 上下 padding 60；图标 44 MUTED + 主文案 14 MUTED + 副文案 12 DIM + 可选 GhostButton；间距 12 | 空 / 加载失败 | 🟡 各页 `emptyHint`/TextView 局部 → ❌ `GlassUi.emptyState(ctx, iconRes, title, subtitle, action, onAction)` |
| Badge | 红点/未读计数 | 圆点 8–10；数字高 16、最小宽 16、padding 4、11sp；图标右上偏移 −2,−2；>99 显示 99+ | 显示 / 隐藏（0 = GONE） | 🟡 `TvUi.unreadDot`（仅酒馆）→ ❌ `GlassUi.dot(ctx, count)`；数字底 `#D93A3F`（白字 4.54） |

## 4. 页面模板

### 4.1 首页（`home/HomePage.kt`）

```
[状态栏 inset]
ScrollView(liquidPageBg, 无滚动条) → 纵向 LinearLayout padding(16, 26, 16, 24)
  品牌行: iconBadge 46 + 12dp + (H1 21sp / Label 11sp)                行高 ≥46
  spacer 14
  资料卡: liquidCard(HORIZONTAL) padding 16×14
          iconBadge 40 + 12dp + (16sp / 12sp MUTED) + 箭头 18；bottomMargin 16
  分组标签: 11sp GOLD，左 4，下 8
  模块卡 ×N: iconBadge 42 + 12dp + (16sp 标题 / 12sp MUTED 副题) + 箭头 18
             bottomMargin 10，可点（Ripple + 0.98）
[底部 BottomNav 由 HomeActivity 占位，页面不重复加 bottom inset]
```

规则：模块全部来自 `ModuleRegistry.all(ctx)`，首页不写死；无模块时用 EmptyState。

### 4.2 列表页（`codex/CodexActivity.kt`、`replay/ReplayListActivity.kt`、酒馆聊天 Tab）

```
纵向: TopBar(52–56：返回 40 + 标题 21 + 副题 12 + 计数 Tag)
     → 列表(weight = 1) padding(16, 0, 16, 28)
        行: GlassCard 圆角 18–20，padding 12，行距 10
            iconBadge/头像 52 + 12dp + (16sp / 12sp MUTED + 上 4–6) + 箭头 18
     可选底部 Tab 条: 高 48，margin(12, 0, 12, 10)，圆角 24；项高 46、最小宽 84
空态 → EmptyState；加载 → SkeletonList（>300ms 才出）
```

规则：列表项高 ≥64；整行可点；长按操作走 BottomSheet。

### 4.3 详情页（`codex/CodexDetailActivity.kt`）

```
纵向: TopBar(返回 40 + 标题 21 + 右侧动作 40)
     → ScrollView padding(16, 6, 16, 36)
        首卡: 缩略图/头像 + 名称 16 + Tag 行（间距 8）
        分组标签: 11sp GOLD（上 16 / 下 8）
        内容卡 ×N: padding 16×14，卡间 12
[主操作固定底部: PrimaryButton 48，左右 16 + bottom inset]
```

规则：详情页以只读展示为主；破坏性操作放 Dialog 二次确认。

### 4.4 聊天页（`tavern/ChatActivity.kt`）

```
纵向（insets: top = systemBars，bottom = max(bars, ime)）:
  TopBar: 返回 40 + 头像 34（左 2）| 居中标题 17 + 状态 11 MUTED | ⋯ 40（右 6）
  消息区(weight = 1) padding(12, 8, 12, 12)，每条上下 7
    对方: 头像 36 + 8 + 气泡（#2B3D54→#1B2839，圆角 18，上左 6，1dp 白 24% 边）
    自己: 气泡（#35DA86→#07B25A，上右 6，1dp 白 65% 边）+ 8 + 头像 36
    气泡内: 15sp，padding 13×9，maxWidth 250，行高 1.18；名字/时间 11sp MUTED 在气泡下 4
    时间分隔: 居中胶囊 11sp MUTED，上 10 下 4
  快捷互动条: 横向滚动 Chip ×N，间距 8，padding(12, 6, 12, 4)
  输入行: 玻璃上圆角 22 面板；胶囊输入（圆角 22，高 ≥44，多行 max 4）+ 8 + 发送圆钮 44（ic_send 20）
空消息 → 居中 EmptyState 文案（上下 48）
```

规则：键盘用 ime inset 顶起；发送后滚到底；新消息不改变顶栏高度。

### 4.5 设置页（`home/MePage.kt`）

```
ScrollView(liquidPageBg) → 纵向 padding(16, 26, 16, 24)
  头部: iconBadge 58 + 14 + (H1 21 / Label 11)
  spacer 14
  卡片组 ×N（bottomMargin 12）: liquidCard padding 16×14
    组标签 11sp GOLD
    表单: Input 单行（上 8）+ 主按钮（上 10，通栏 48）
    开关行: 高 48，竖 padding 6，左文案 + 右 Switch；行间分隔线 0x14FFFFFF
```

规则：一张卡只放一类设置；危险操作（清缓存/清日志）用 Dialog 二次确认，确认按钮 DANGER。

## 5. 图片 / 图标规范

- **游戏原生图优先**：角色头像、技能图标、道具/回收物图标、怪物图标、地图缩略图 → **位图原样用**，不做矢量重绘；格式 WebP（透明用 PNG），边长 ≤512px，单张 ≤100KB；`ImageView` `CENTER_CROP` + 圆角裁剪（`clipToOutline = true` + 圆角背景 `roundStroke`，或 `layer-list` + clip），圆角 12/14/20 与所在容器一致；后台线程解码 + `LruCache<String, Bitmap>` 缓存（参考 `TvUi.avatar`）。
- **矢量（`res/drawable/ic_*.xml`）只用于 UI 自身符号**：导航、返回、箭头、发送、心、红包、更多、刷新、设置等，现有 15 个：`ic_home / ic_me / ic_back / ic_more / ic_send / ic_heart / ic_chat / ic_codex / ic_replay / ic_notice / ic_perm / ic_update / ic_legacy / ic_redpacket / ic_refresh`。`24dp` viewport、`fillColor="#FFFFFFFF"`，运行时 `setColorFilter(tint)`。**不要用矢量替代游戏原画/图标**；缺图时用 IconBadge 文字首字兜底，不临时画矢量充数。
- 图标尺寸档：`16`（行内箭头/小标记）· `20`（按钮内/输入尾部）· `24`（顶栏/导航/默认）· `28`（列表强调/红包）· `32`（大号动作）· `44`（空态/大图标）。现行 `GlassUi.icon(..., sizeDp = 22)` 新代码统一改 24。
- 着色（tint）：`TEXT #EAF0F7`（默认/顶栏）、`MUTED #8B95A5`（未选/次要）、`PRIMARY #07C160`（选中/强调）、`GOLD #F0CF94`（品牌/奖励）、`DIM #5A6675`（禁用）；徽章内图标统一 `#0E1520`。
- 资源解析：`GlassUi.drawableId(ctx, "ic_xxx")`（`getIdentifier`，避开编译期 R 依赖）；返回 0 时必须有文字兜底（现行 backBox 的「‹」）。
- 新图标命名 `ic_<语义>.xml`（如 `ic_chevron.xml`、`ic_close.xml`、`ic_check.xml`、`ic_search.xml`），线性 2px 圆头，同屏风格统一。

## 6. 可拆分接口 / 插件化

### 6.1 UI 主题令牌接口 `ThemeTokens`

```kotlin
interface ThemeTokensSpec {
  var primary: Int; var primaryHi: Int; var primaryDeep: Int
  var bgTop: Int; var bgMid: Int; var bgDeep: Int
  var glassTop: Int; var glassMid: Int; var glassBot: Int
  var stroke: Int; var text: Int; var muted: Int; var gold: Int
  var radiusCard: Int; var radiusButton: Int; var radiusInput: Int
  var fontScale: Float            // 0.9–1.15，作用于全部 sp
}
```

- 现状：`ThemeTokens.kt` 只有 `primary`（`applyPrimary(hex)` / `reset()`）；`PluginHost.apply` 把 `type=theme` 的 `payload` 当 `"#RRGGBB"` 写进 `GlassUi.PRIMARY`。
- 目标：`payload` 兼容纯色（`#RRGGBB` → primary）并支持 JSON：`{"primary":"#3B82F6","bgTop":"#0B1726","radiusCard":20,"fontScale":1.0}`；多个启用主题按列表顺序覆盖；`reset()` 从默认值重建。
- 约束：`GlassUi` 的颜色/圆角/字号只从 `ThemeTokens` 读；页面不写色值；`target="*"` 全局，`target=<route>` 只作用单页（新增能力）。

### 6.2 页面插件 `CzrPage` + `PageRegistry`（已有）

- `CzrPage`：`route`、`createView(ctx)`、`onEnter()`、`onExit()`、`uiTree()`、`click(id)`、`setText(id, text)`。
- `PageRegistry`：`register(PageMeta)`、`all()`、`get(route)`、`load(ctx)`、`setImpl(ctx, route, NATIVE|WEBVIEW|PLUGIN)`、`setEnabled(ctx, route, on)`、`replace(route, factory)`；持久化 `SharedPreferences("czr_pages")`（`impl_<route>` / `enabled_<route>`）。
- 新页面 = 一个 `CzrPage` 实现 + `PageRegistry.register(PageMeta(route, title, PageImpl.NATIVE, factory = { XxxPage() }))`。

### 6.3 组件扩展点

- `GlassUi` 只暴露「令牌读取 + 构造函数」，页面级色值一律不写死；组件函数接受可选 token 参数（缺省取 `GlassUi` / `ThemeTokens`），保证 theme 插件整体换肤可用。
- 组件返回 `View`、不绑定 Activity，便于页面插件与 AI 生成页复用。
- 过渡期 `TvUi` 常量（CARD/CARD2/GREEN/RED/BAR/PRESS…）保持与 `GlassUi` 同值；新代码禁引 `TvUi` 颜色，§3 的 🟡 项逐步上收进 `GlassUi`。

### 6.4 模块注册 `ModuleRegistry`

- `Module(id, title, subtitle, icon, group, order, enabled, open, openIntent)`；`register / all(ctx) / allRaw(ctx) / setEnabled(ctx, id, on) / replace / remove`；存储 `czr_modules`（`module_<id>`）。
- 首页模块 = `ModuleRegistry.all(ctx)`；新增功能只 `register`，不改首页；`icon` 现为文案符号（`◈ ◉ ✦ ▶ ⚙ ⬆ ▣`），后续可改为 `ic_*` 名并由 `HomePage.iconName` 映射。

### 6.5 AI 操控 `AiController`

- `pages()` / `currentRoute()` / `uiTree()` / `click(id)` / `setText(id, text)` / `open(route)` / `setImpl(ctx, route, impl)` / `setEnabled(ctx, route, on)`。
- `CzrPage.uiTree()` 返回 JSON 数组 `[{"id","text","bounds"}]`；`id` 约定：`module:<id>`、`row:<key>`、`btn:<name>`、`input:<name>`；新组件必须同步在 `click / setText` 消费同一 id。
- 页面、模块、主题的一切变更走 `PageRegistry / ModuleRegistry / PluginHost`，不直接改视图树。

### 6.6 新增页面 / 组件的文件模板

- **页面**：`android-native/<模块>/<Name>Page.kt`（`class XxxPage : CzrPage`，含 `route / createView / uiTree / click / setText`）+ 同目录 `README.md`；路由在 `HomeActivity.registerPages()` 注册，或由 `PluginRec(type = "page")` 反射替换。
- **组件**：先判断能否组合现有 GlassUi；确需新增则写入 `core/GlassUi.kt`（或独立 `core/GlassComponents.kt`），命名 `GlassUi.xxx(ctx, ...)`，回填本文件 §3 表格，并更新 `core/README.md`。
- **README 必填**（按 `docs/模块文档规范.md`，≤60 行）：一句话职责、对外接口签名、输入数据（读哪些表/文件）、输出/副作用、不做什么、怎么改（数值/注册点）、测试（`bash tools/run_tests.sh` / `bash tools/ci.sh`）。

## 7. 自检清单（改名页 / 加页时逐项核对）

- [ ] **Insets**：根布局处理 systemBars + ime；顶栏不被刘海遮、输入框不被键盘遮；不混用 `fitsSystemWindows` 与手动 inset 监听。
- [ ] **深色对比度 ≥4.5**：正文/按钮文字 ≥4.5:1（绿底用 `ON_PRIMARY`，数字红点底 `#D93A3F`）；DIM 不承载必要信息。
- [ ] **动效 ≤250ms**：按压 0.98、切页 160ms、药丸 180ms、弹层 250ms；无循环动效（骨架 shimmer 除外）；`setStateListAnimator(null)`。
- [ ] **按下态**：可点元素有 Ripple（`0x33–0x40` 白）或 0.98 缩放；禁用态 40% 透明且不可点。
- [ ] **空态**：无数据/加载失败显示 EmptyState 且保留返回路径；加载 >300ms 用 Skeleton。
- [ ] **返回键**：二级页返回上一页；主页面两次返回由 `BackNav` 提示「再滑一次退出应用」；弹层/Dialog 先关弹层。
- [ ] **横竖屏**：`configChanges="orientation|screenSize"` 下不丢状态（`onSaveInstanceState` 存 tab 等）；横屏不裁切、可滚动、BottomNav 不重叠。
- [ ] **图标**：UI 符号用 `ic_*.xml` 24dp + tint；游戏原画走 WebP/PNG ≤512 圆角裁剪；无矢量替代原画。
- [ ] **玻璃一层**：没有卡套卡；一屏光斑 ≤2；elevation 有亮边。
- [ ] **令牌**：无写死色值/圆角；theme 插件可整体覆盖。
- [ ] **AI 可用**：`uiTree / click / setText` 覆盖主要操作，id 稳定。
- [ ] **README**：已按 `docs/模块文档规范.md` 补齐。

## 8. 参考来源

- Apple Human Interface Guidelines — Materials（Liquid Glass）：<https://developer.apple.com/design/human-interface-guidelines/materials>
- Material Design 3 — Motion / Motion physics（M3 Expressive）：<https://m3.material.io/styles/motion/overview/how-it-works>
- Material Design 3 — Typography: Type Scale Tokens：<https://m3.material.io/styles/typography/type-scale-tokens>
- CSS-Tricks — Getting Clarity on Apple's Liquid Glass（三层玻璃结构）：<https://css-tricks.com/getting-clarity-on-apples-liquid-glass/>
- 项目内：`android-native/core/GlassUi.kt`、`docs/原生框架-骨架与交互规范.md`、`docs/AI操控与插件接口.md`、`docs/底层框架强化.md`、`docs/模块文档规范.md`
