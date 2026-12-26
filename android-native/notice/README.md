# notice
原生云公告页：从 GitHub 拉 `notice.json` 并展示。

## 对外接口（类/函数签名）
- `NoticeActivity : Activity`：`onCreate` 建 UI 并 `loadNotice()`；`parseNotice(body: String): Notice?`
- 内部数据类 `Notice(show, badge, title, text, link, linkText, action, popup, home)`
- 网络经 `core.Net.get(url, timeoutMs)`（跟随 3xx、仅 200 返回文本、异常返回 null）

## 输入数据
- 远端 `notice.json`，三源顺序降级：gh-proxy → raw.githubusercontent → fastly.jsdelivr（仓库 `fgnb520/czr-toolbox` main 分支）
- 字段：`show`（bool，默认 true）/ `badge` / `title` / `text`（保留换行）/ `link` / `linkText` / `action` / `popup`（bool，默认 true）/ `home`（bool，默认 true）
- 超时：`TIMEOUT_MS = 8000`

## 输出 / 副作用
- 无本地持久化（不写 SharedPreferences / czr_*，不缓存公告）
- 网络 GET `notice.json`；点击链接用 `Intent.ACTION_VIEW` 调外部浏览器（失败 Toast）
- UI 三态：加载中 / 公告卡片 / 拉取失败；`show` 等字段仅解析保存，当前页面未按 `show` 隐藏

## 不做什么（边界）
- 不处理版本更新/下载（在 update 模块）；不改配置、不申请权限
- 样式只用 `core.GlassUi`，不依赖 AndroidX

## 怎么改
- 改公告内容 → 改仓库 `fgnb520/czr-toolbox` 的 `notice.json`（上传需用户明确同意）
- 加/换镜像源 → `NoticeActivity.NOTICE_URLS`
- 改字段/展示 → `Notice` 数据类 + `parseNotice` + `showNotice`
- 改超时 → `NoticeActivity.TIMEOUT_MS`

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（Kotlin 编译检查）
