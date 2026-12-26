# audio
原生音频层：事件表映射（SoundMap）+ SoundPool / MediaPlayer 播放引擎（AudioEngine）。

## 对外接口（类/函数签名）
- `data class Event(key: String, volume: Float = 1f, loop: Boolean = false, spatial: Boolean = false)`
- `SoundMap`：`load(ctx): Boolean` / `get(event: String): Event?` / `get(ctx, event): Event?` / `all(): Map<String, Event>` / `clear()`；`isLoaded`
  - 匹配：先精确，再按 `.` 逐级去尾（`gun.fire.10205 → gun.fire → gun`），未知返回 null
- `AudioEngine`：`init(ctx): Boolean`（幂等） / `play(ctx, event, volumeScale = 1f): Boolean` / `playKey(ctx, key, volume = 1f): Boolean` / `playBgm(ctx, key): Boolean` / `stopBgm()` / `stopLoop(key): Boolean` / `stopLoops()` / `setMuted(b)` / `release()`
- 只读状态：`isReady` / `isMuted` / `bgmPlayingKey`

## 输入数据
- assets：`3d/data/native/sound_map.json`（`events`：`{key, volume?, loop?, spatial?}`；`null` 项跳过，如 `bgm:null`）
- assets：`3d/data/native/sounds_pack_index.json`（`keys[key] = [{off,len}, ...]`，每 key 1~2 段 WAV 原始字节变体）
- assets：`3d/data/native/sounds_pack.bin`（或 index 里 `bin` 指向的文件）
- 运行时复制到 `cacheDir/czr_sounds_pack.bin`（长度一致则复用）

## 输出 / 副作用
- 写文件：`cacheDir/czr_sounds_pack.bin`（临时音频包，`release()` 清理）
- 音频输出：SoundPool（短音/循环，最多 16 路 `MAX_STREAMS`）+ MediaPlayer（BGM 循环）
- `setMuted(true)` 停掉循环音与 BGM（保留已加载采样）；`stopLoops()` 停所有循环事件

## 不做什么（边界）
- 无 SharedPreferences / czr_* 键写入；不联网、不读外部存储
- 缺资源 / 缺 key / 未 init 一律静默返回 false，不抛异常
- `spatial` 仅解析不实现 3D 定位；不做录音/麦克风

## 怎么改
- 改事件映射/音量/循环 → `assets/3d/data/native/sound_map.json`（生成脚本 `tools/build_sound_map.mjs`）
- 改音频包 → `tools/build_sound_pack.mjs` 产出 index + bin
- 改事件回退规则 → `SoundMap.get`；改并发上限 → `AudioEngine.MAX_STREAMS`
- 业务侧播放：`AudioEngine.play(ctx, "<event>")`

## 测试
`node tools/test_sound_map.js`；`node tools/test_sound_pack.js`；`node tools/test_audio_util.js`；`bash tools/run_tests.sh`；`bash tools/ci.sh`
