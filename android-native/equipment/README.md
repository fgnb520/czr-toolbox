# equipment
道具持有 / 使用 / 动作选择纯逻辑（Kotlin，不碰 GL/View，可 JVM 单测）。

## 对外接口（类/函数签名）
- `EquipmentState(knownIds: Set<String>? = null, switchingMs: Long = 200)`
  - `equip(id, slot = "hand"): Boolean`（id 空白/不在 knownIds → false）、`unequip(slot: String? = null): Boolean`、`current(): String?`、`isSwitching(): Boolean`、`update(dtMs)`、`history(): List<String>`（最新在前，最多 3 个）
  - `switchProgress(): Float`（0..1）、`isKnown(id)`、`slot(name?)`、`slots(): Map`、`clear()`；常量 `DEFAULT_SWITCHING_MS=200`、`SLOT_HAND="hand"`
- `Actions(id, cls, takeout, idle, attack[], charge[], reload, use[], sound, cooldownMs?, useMs?)`
- `ActionRouter`（object）：`fromJson(text): Boolean` / `fromJson(text, animIndexText)` / `load(ctx): Boolean` / `clear()` / `isLoaded`
  - `actionsFor(id): Actions?`、`classOf(id)`、`ids(): Set<String>`、`soundFor(id, event)`、`cooldownMs(id): Long?`、`useMs(id): Long?`
  - `fallbackFor(cls): Actions`（gun/melee/consumable/tool/other 通用兜底，候选须在 anim_index 存在，否则 `St_Idle_1`）
  - `takeoutClip(id)` / `idleClip(id)` / `attackClip(id, seq)`（attack[] 循环取）/ `chargeClip(id, seq)` / `useClip(id, seq = 0)` / `reloadClip(id)`（永不返回空；自带为空 → 类别兜底 → `St_Idle_1`）
- `UseRouter(defaultCooldownMs = 800, defaultUseMs = 900, cooldownOverride = {}, cooldownLookup, durationLookup)`
  - `canUse(id, nowMs): Boolean` / `beginUse(id, nowMs): Boolean` / `cancel()` / `isUsing()` / `usingItem()` / `update(dtMs)` / `useProgress(): Float` / `cooldownMs(id)` / `useMs(id)` / `cooldownRemainMs(id, nowMs)` / `reset()`

## 输入数据
- assets：`3d/data/native/item_actions.json`（`items: { id: { class, clips: { takeout, idle, attack[], charge[], reload, use[] }, sound: {…}, cooldown?/useMs? } }`，由 `tools/build_item_actions.mjs` 生成）
- assets：`3d/data/native/anim_index.json`（只读 `clips` 的键名，用于校验兜底 clip 是否真实存在）
- 无 SharedPreferences / 无外部存储

## 输出 / 副作用
- 只输出决定：当前道具 id、是否切换/切换进度、要播的 clip 名、是否在使用/使用进度
- `ActionRouter.load` / `fromJson` 改内存表；`EquipmentState`、`UseRouter` 纯状态，不写文件、不播音频
- 接 GL/音频由调用方：`ActionRouter.takeoutClip/idleClip/attackClip…` → `AnimController.play/oneshot`，`ActionRouter.soundFor` → `AudioEngine.play`

## 不做什么（边界）
- 不碰 GL / View / 音频输出；不解析 motions.js，不判断物品是否"拥有"（来自回放/背包的由调用方决定）
- `EquipmentState` 不读 JSON：id 合法性由 `knownIds` 决定（传 `ActionRouter.ids()`；null = 只拒空串）
- `UseRouter` 不做次数/弹药扣减；`cancel()` 不回退冷却；冷却只按 id，互不影响
- `ActionRouter.fromJson` 失败保留旧表；`load(ctx)` 只成功加载一次（要重载先 `clear()`）

## 怎么改
- 改某道具动作/冷却 → 改 `tools/build_item_actions.mjs` 重生成 `item_actions.json`，或手写 `cooldown`/`useMs`
- 改切换动画时长 → 构造 `EquipmentState(switchingMs = 新值)`；默认常量 `EquipmentState.DEFAULT_SWITCHING_MS`
- 改默认冷却/使用时长 → `UseRouter.DEFAULT_COOLDOWN_MS` / `DEFAULT_USE_MS`，或构造参数 / `cooldownOverride`
- 改兜底 clip → `ActionRouter.fallbackFor` 里的候选名（必须先在 anim_index 里存在）
- 加新动作槽（如 putaway）→ `Actions` 加字段 + `parseItems` 读取 + 新 getter

## 测试
JVM 编译：`java -cp "$KCP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler android-native/core/*.kt android-native/equipment/*.kt -no-stdlib -no-reflect -jvm-target 1.8 -cp "/tmp/sdk/android-35/android.jar:/tmp/kotlin/kotlin-stdlib.jar" -d /tmp/equip_build`
全量编译：`bash tools/ci.sh`（e 步）；数据校验：`node tools/test_item_actions.js`、`node tools/test_anim_index.js`
