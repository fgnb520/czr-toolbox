# update
原生检查更新页：拉 `update.json` 比对 versionCode，打开下载链接。

## 对外接口（类/函数签名）
- `UpdateActivity : Activity`：`onCreate` 建 UI；`startCheck()` 后台线程拉源比对；`showNewVersion(info)`；`openDownload()`
- `internal data class UpdateInfo(versionCode, versionName, url, urls, size, sha256, notes, force)`：`pickUrl(): String`（优先 https 的 url，其次 urls 中首个 https）
- 内部：`parse(body: String): UpdateInfo?` / `currentVersionCode(): Long` / `httpGet(urlStr): String?`

## 输入数据
- 远端 `update.json`，三源顺序降级：gh-proxy → raw.githubusercontent → fastly.jsdelivr（仓库 `fgnb520/czr-toolbox` main）
- 字段：`versionCode`（必填 >0）/ `versionName` / `url` / `urls`（数组）/ `size`（字节）/ `sha256` / `notes` / `force`（bool）
- 本机版本：`PackageInfo.versionCode`（API 28+ 用 `longVersionCode`）
- 请求超时 8s，只接受 2xx

## 输出 / 副作用
- 无本地持久化（不写 SharedPreferences / czr_*，不落盘 APK）
- 网络 GET `update.json`；「下载」用 `Intent.ACTION_VIEW` 打开 `pickUrl()` 链接，由浏览器/系统处理
- `force`、`sha256` 仅解析保存，当前页面未做强制更新或校验

## 不做什么（边界）
- 不自动下载、不安装 APK、不校验 sha256、不做强更拦截
- 不依赖 AndroidX；云公告在 notice 模块
- 不改版本号（发版用 `python3 tools/version.py`）

## 怎么改
- 改版本/链接/说明 → 仓库 `update.json`（发版时由 `tools/make_update_json.sh` 等生成；上传需用户明确同意）
- 改比较/解析逻辑 → `UpdateActivity.parse` / `currentVersionCode`
- 换镜像源 → `UpdateActivity.sourceUrls`；改超时/UA → `httpGet`

## 测试
`bash tools/run_tests.sh`；`bash tools/ci.sh`（Kotlin 编译检查）
