# replay
原生录像列表 + 纯逻辑回放控制器（不碰 UI / WebView）。

## 对外接口（类/函数签名）
- `ReplayListActivity : Activity`：`onResume` 后台扫描 `.rcd`（最多 200 条，按修改时间倒序）；点击跳 `com.czr.replay.MainActivity`，extras `path` + `page="replay"`
- `ReplayController(durationMs: Long = 0L)`：
  - 只读属性：`duration` / `time` / `playing` / `speed` / `loop` / `selectedPlayer` / `cameraMode`（"tp" | "fp"）
  - 控制：`setDuration(ms)` / `setFights(starts)` / `fights()` / `seek(ms)` / `play()` / `pause()` / `toggle()` / `setSpeed(s)` / `nextSpeed()` / `setLoop(on)` / `select(e)` / `setCamera(mode)` / `step(forward = true)`
  - 推进/片段：`advance(dtMs)` / `currentFightIndex()` / `nextFight()` / `prevFight()` / `gotoFight(i)`
  - 指令：`cmd(): String` → `{"t":..,"playing":..,"speed":..,"loop":..,"sel":..,"cam":".."}`
  - 常量：`SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4]`；`FRAME_STEP = 1000 / 30` ms

## 输入数据
- 外部存储候选目录（按顺序取第一个含 `.rcd` 的）：`/sdcard/Download/DSH-Go/录像` → `/sdcard/Download/超自然回放` → `/sdcard/Download/DSH-Go` → `/sdcard/Download`
- 文件条目：文件名 / 大小 / mtime；`ReplayController` 不读文件，duration / fights 由调用方注入
- 协议表见 `docs/回放-原生面板与逻辑分割.md`

## 输出 / 副作用
- 无 SharedPreferences / czr_* 写入；不修改或删除录像文件
- 启动 `MainActivity` 并带 `path`、`page="replay"` extra 进入旧版回放页
- 未授权或读不到目录 → 渲染空列表并显示尝试过的目录

## 不做什么（边界）
- 不申请存储权限；不解析 `.rcd` 内容（解析与渲染在旧版 WebView 回放页）
- `ReplayController` 不碰 Android UI / GL / 文件 / 网络（纯状态机，可跨语言移植）
- 不做录像录制（只做列表 + 控制逻辑）

## 怎么改
- 改扫描目录 → `ReplayListActivity.CANDIDATE_DIRS`；改条数上限 → `MAX_ITEMS`
- 改倍速档/帧步进 → `ReplayController.SPEEDS` / `FRAME_STEP`
- 改播放/循环/片段跳转/视角 → `ReplayController`（保持 `cmd()` JSON 字段兼容渲染桥）
- 改回放入口路由 → `openReplay(path)` 的 className / extras

## 测试
`bash tools/run_tests.sh`（含回放相关 `test_record_voice` / `test_record_state`）；`bash tools/ci.sh`（Kotlin 编译检查）
