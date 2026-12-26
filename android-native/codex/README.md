# codex
原生资料库：角色/皮肤/技能浏览与原生 3D 模型预览。

## 对外接口（类/函数签名）
- `CodexActivity : Activity`：后台读 roles.json，ListView 展示角色；点击带 `EXTRA_ROLE_ID` / `EXTRA_ROLE_NAME` 进详情
- `CodexDetailActivity : Activity`：常量 `EXTRA_ROLE_ID` / `EXTRA_ROLE_NAME`；展示头像/皮肤/技能，点皮肤切 3D 预览；`onResume/onPause` 转发给 CodexModelView
- `CodexStore`：`readAsset(context, path): String?` / `loadRoles(context): List<CodexRole>` / `loadSkills(context): Map<Int, CodexSkill>`
- 数据类：`CodexRole(id, name, icon, skins, skills)` / `CodexSkin(name, models, base)` / `CodexSkill(id, name, desc, cd, hint, cls, color, icon)` / `CodexDataBundle`
- `CodexUi`：`dp(ctx, v)` / `roundBg(color, radiusPx, strokeColor, strokePx)` / `text(...)` / `decodeDataUrl(dataUrl): Bitmap?` / `placeholder(...)` / `divider(ctx)` / `parseHex(hex, fallback)`；色板 `BG/CARD/CARD_SELECTED/ACCENT/TEXT/DIM/DIVIDER`
- `CodexModelView(context) : GLSurfaceView`：`onModelsReady: ((Boolean) -> Unit)?` / `setModels(names: List<String>)`；触摸拖动旋转
- `ModelLoader.load(context, names): LoadedModels`；`ModelRenderer : GLSurfaceView.Renderer`

## 输入数据
- assets：`3d/data/native/roles.json`（`roles[].skins[].models` / `skills[]`，`icon` 为 dataURL）
- assets：`3d/data/native/skills.json`（`skills[id]`：n/d/cd/hint/hc/i/cls）
- assets：`3d/data/models/<name>.js`（REPLAY_MODELS：kind≠0 → 13 float 顶点；kind=0 → 5 float；parts = [顶点 b64, 索引 b64, [[start,count,texKey]...]]）
- assets：`3d/data/avatarPose.js`（仅解析 clip `St_Idle_1`）；`3d/data/native/camera.json`（经 `render.CameraCfg`）

## 输出 / 副作用
- 无持久化写入（不使用 SharedPreferences / czr_* 键），不联网
- 启动 `CodexDetailActivity`；OpenGL 渲染（GLES20，4 骨骼蒙皮、20 骨矩阵 uniform、30fps 关键帧循环）
- 模型解析结果有内存 LRU 缓存（`ModelLoader` 最多 12 个）

## 不做什么（边界）
- 不改文件；只用 `android.*` / `org.json` / GLES20，不依赖 AndroidX
- 3D 预览暂只播 `St_Idle_1`，未接 `render.AnimController` / 技能动作 / 移动动作（TODO 见 CodexModelView 文件头）
- 配件不做骨骼 socket 挂载（头发/头/套装同坐标系叠加，与 web 一致）

## 怎么改
- 改配色/圆角 → `CodexUi` 常量；改数据表 → `assets/3d/data/native/roles.json` / `skills.json`
- 改模型/动画解析 → `CodexModelView.kt` 的 `ModelLoader.parseModel` / `parseIdle` / `ModelRenderer.computeBoneMatrices`
- 改相机 → `render/CameraCfg.kt` 与 `assets/3d/data/native/camera.json`（默认值与 web 一致）
- 加字段 → `CodexData.kt` 的数据类与 `loadRoles` / `loadSkills`

## 测试
`node tools/test_codex_data.js`；`node tools/test_codex_anim.js`；`node tools/test_camera_cfg.js`；`bash tools/run_tests.sh`；`bash tools/ci.sh`
