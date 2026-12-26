> 总览版（先看这个）：[docs/AI理解文档.md](AI理解文档.md)

# 浮光超自然工具箱 · AI 接口说明（科普）

每个页面都把接口挂在 `window.CZR_AI`，AI/自动化脚本可直接调用；另有一键导出 JSON 给 AI 分析。

## ① AI 操控接口

### 工具箱（list.html）
| 方法 | 说明 |
| --- | --- |
| `CZR_AI.state()` | `{page, view, ready, records[], statsCached}` |
| `CZR_AI.setView(v)` | `v = home / replay / stats / init` |
| `CZR_AI.openReplay(path, {analysis:true})` | 打开 3D 回放页（可自动开分析面板） |
| `CZR_AI.stats()` | 本地缓存的战绩统计对象 |
| `CZR_AI.toast(text)` | 页面提示 |

### 3D 回放页（index.html）
| 方法 | 说明 |
| --- | --- |
| `CZR_AI.state()` | `{ready, id, duration, time, playing, speed, mode, immersive, active, roster[], fights, analysisReady}` |
| `CZR_AI.seek(ms)` / `play()` / `pause()` | 时间轴控制 |
| `CZR_AI.setSpeed(x)` | 倍速（0.25/0.5/1/... ） |
| `CZR_AI.setMode("third"\|"first"\|"map"\|"free")` | 视角 |
| `CZR_AI.select(e或名字)` | 切换当前玩家（roster 里的 e / name） |
| `CZR_AI.nextFight()` / `prevFight()` / `gotoFight(i)` | 交手片段跳转 |
| `CZR_AI.openAnalysis()` | 打开分析面板 |
| `CZR_AI.analysis()` | `{ready, report[], alerts[], shots}` |
| `CZR_AI.cheatReport()` | 见下（AI 鉴挂 JSON） |
| URL：`index.html?path=<录像路径>`，加 `&analysis=1` 自动打开分析面板 |

### 资料库（codex.html）
`CZR_AI.state()` / `CZR_AI.openRole(id)` / `CZR_AI.toList()` / `CZR_AI.exitFull()`

## ② AI 鉴挂接口 `CZR_AI.cheatReport()`

返回 JSON（`format: "czr-ai-cheat-v1"`）：

- `players[]`：`name / team / shots / hits / hitRate(%) / dmg / kills / deaths / dist / alerts`
- `alerts[]`：规则告警（时间 `t` / 玩家 / 数值）
  - `bag_swap`：**腰包异常换装（绝对是挂）**——没打开腰包（没手持过腰包 10208）的情况下，手持物和腰包里的东西对调了（例：腰包切枪）；带 `prevItem/item/was/now/bag`
- `aim`：**静默自瞄**——弹道方向与开火瞬间视角夹角 ≥20°（视角瞄准与枪口瞄准解偶）；带 `angle/weapon`
- `pitch_limit`：**视角解限**——视角俯仰超过正常 ±56°（≥65° 提示、≥80° 标 certain）；带 `pitch`
- `interval`：射速异常（两枪间隔小于该武器最小间隔 `dt < minMs`）
  - `melee_range`：近战命中距离超过上限（`dist > limit`）
- `flags[]`：规则提示（命中率 ≥75% 且开火 ≥30 次；有规则告警）
- 另含 `id / duration / generatedAt / about`

### 怎么导出
回放页 → 分析 → 底部「AI 鉴挂」→ 看摘要 → 「保存 JSON 到 Download/浮光AI」
文件：`Download/浮光AI/AI鉴挂-<对局id>.json`

### 给 AI 的提示词（应用内可一键复制）
> 这是《超自然行动组》的回放分析数据（format=czr-ai-cheat-v1）…请综合判断哪些玩家行为可疑（命中率、射速、近战距离、击杀效率、告警），输出可疑玩家排名、依据数值、可信度、需人工复核点；不要只凭命中率下结论，注意样本量小。

## ③ 注意（科普）
- 这些数据只是「录像采样统计 + 规则告警」，**不是封号依据**，只帮 AI/人工更快定位可疑点
- 命中率 = 命中次数 / 开枪次数（`A.shots` 里 hit 的占比），样本小会失真
- 判定口径写在 `web/src/scene3d/analysis.ts`（可改）

## 插件 & 热更新（v1.1302+）
- `CZR_AI.buttons()` / `CZR_AI.click(id)`：列出/点击页面上的所有按钮（AI 联动）
- `CZR_AI.checkHot()` / `CZR_AI.openPlugins()`：热更新检查、打开插件市场
- 插件开发与投稿：见 docs/插件开发.md、plugins/README.md

## 后台语义 API（v1.1303+，AI 直接调用，不需要点按钮）
### 工具箱页 window.CZR_AI（list）
- `data()` → `{view, ready, prefs, records[], statsCount, stats, plugins[], theme, hotId}`（全量数据快照）
- `setView(v)` / `openReplay(path,{analysis})` / `checkHot(manual)` / `openPlugins()`
- `plugins()` → 已装插件列表
- `testPlugin(code)` → 沙箱试跑插件代码，返回 `{ok,error}`
- `installPlugin({id, code})` / `removePlugin(id)` / `setPluginEnabled(id,on)` / `runPlugin(id)` → AI 可现场造插件并装上
- `buttons()` / `click(id)` 仍保留（真实点击），但优先用上面的语义接口

### 3D 回放页 window.CZR_AI（index）
- `data()` → `{ready, state, duration, players[], alerts, shots, damages, events, report}`
- `players()` / `alerts()` / `damages(n)` / `shots(n)` / `events(n)` / `cheatReport()`
- `seek(ms)` / `play()` / `pause()` / `setSpeed(x)` / `setMode(m)` / `select(e)` / `nextFight()` / `prevFight()` / `gotoFight(i)` / `openAnalysis()`
- `set(key, value)` → 直接改显示设置（CZR_STYLE，如 aimBeam/namePitch/nameInv/aimGuide...）

### AI 造插件示例
```js
const code = `
API.addButton("一键鉴挂", () => {
  const r = API.AI.cheatReport ? API.AI.cheatReport() : null;
  API.toast(r ? ("可疑 " + (r.flags||[]).length + " 条") : "请先在回放页");
});`;
const t = CZR_AI.testPlugin(code);       // 先试跑
if (t.ok) CZR_AI.installPlugin({ id: "my-aim-check", code });  // 装上即启用
```
