# render
渲染层纯逻辑：动作状态机（AnimController）与相机参数表（CameraCfg），不碰 GL。

## 对外接口（类/函数签名）
- `CameraCfg(fovTp, fovFp, dist, pivotH, shoulderR, transitionMs, headBone, animFadeMs, walkThreshold, runThreshold)`：
  - `fovFor(mode: CameraMode | String): Float` / `poseFor(mode): CameraPose` / `lerpMode(from, to, t): Float` / `lerpPose(from, to, t): CameraPose`
  - `CameraCfg.load(context): CameraCfg` / `fromJson(text: String?): CameraCfg`；常量 `ASSET`、`DEFAULT`、`DEFAULT_*`
- `enum class CameraMode { TP, FP }`（`parse(mode: String?)`）；`data class CameraPose(fov, dist, pivotH, shoulderR, headBone)`
- `AnimController(rawClips, fadeMs, walkThreshold, runThreshold, idleClip, walkClip, runClip)`：
  - 查询：`current()` / `list()` / `gait(): Gait` / `isFading()` / `durationOf(clip): Float` / `layers(): List<AnimLayer>`
  - 控制：`setupSpeed(speed)` / `play(name, loop = true): Boolean` / `oneshot(clip): Boolean` / `stop()` / `update(dtMs: Float)` / `onClipEnd(cb)`
  - 常量：`ASSET` / `PREFERRED_IDLE = "St_Idle_1"` / `PREFERRED_WALK` / `PREFERRED_RUN` / `FALLBACK_DUR = 4f`
- `AnimController.load(context, cfg = CameraCfg.load(context))` / `fromJson(animJson, cfg)`；`ClipInfo(name, dur, frames, loop, group)` / `AnimLayer(clip, timeSec, weight)` / `enum Gait { IDLE, WALK, RUN }`

## 输入数据
- assets：`3d/data/native/camera.json`（fov_tp / fov_fp / dist / pivot_h / shoulder_r / transition_ms / head_bone / anim_fade_ms / move_thresholds.walk|run；缺失或非法逐项回退默认）
- assets：`3d/data/native/anim_index.json`（`clips[name]` 的 dur / frames / loop / group；读不到用 3 条兜底 clip）

## 输出 / 副作用
- 无文件 / 存储 / 网络写入；纯内存状态机
- `update(dtMs)` 推进；`layers()` 返回 1~2 层（交叉淡化期间 weight 和为 1）；oneshot 播完触发 `onClipEnd`
- 自动档：speed < walkThreshold → IDLE，< runThreshold → WALK，否则 RUN

## 不做什么（边界）
- 不碰 GL / Android View，不加载模型与贴图，不播放音频
- 不做交叉淡化以外的混合（无 IK / 物理 / 根位移）
- 坏 JSON / 空数据回退默认，不抛异常

## 怎么改
- 改相机数值/移动阈值/淡化时长 → `assets/3d/data/native/camera.json`（同值默认在 `CameraCfg.DEFAULT_*`，需与 `web/src/scene3d/render.ts` 一致）
- 改动作首选 clip → `AnimController.PREFERRED_*` 与 `pickClip`
- 改状态机规则 → `AnimController.setupSpeed` / `play` / `update` / `switchTo`
- 接入 GL → 由 `CodexModelView` 等渲染器消费 `layers()`

## 测试
`node tools/test_camera_cfg.js`；`node tools/test_codex_anim.js`；`node tools/test_anim_index.js`；`bash tools/run_tests.sh`；`bash tools/ci.sh`
