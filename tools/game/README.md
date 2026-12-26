# tools/game —— 参考实现工具链（已适配 czr-replay）

从 `reference/Preternatural-Match-Replay-System` 吸收的数据/资源工具，目录改成我们的结构：

- `data` → `../../assets/3d/data`（符号链接，产出直接进 App 数据目录）
- `work/` 中间文件（已含 clips.json）
- `node_modules/three/build/three.min.js` → `assets/3d/three.min.js`
- `paths.py` 默认目录：`/sdcard/Download/DSH-Go/czr-game`（游戏资源）、`/sdcard/Download/DSH-Go/Record-export`（录像）；可用环境变量 `PRETERNATURAL_GAME_DIR` / `PRETERNATURAL_RECORD_DIR` 或参数覆盖

## 用法（都在本目录下执行）

| 脚本 | 作用 | 备注 |
| --- | --- | --- |
| `python3 audit.py` | 生成资源核对表 CSV → `data/角色资源核对.csv`、`道具皮肤核对.csv`、`缺件清单.csv` | 只读，已跑通 |
| `python3 build.py` | 全量导入录像+重建缓存（`--refresh` 重刷模型、`--unity` 采样） | 会重写 data/ 下多个文件，慎跑 |
| `python3 clip_index.py` | 扫游戏 bundle 生成 `work/clips.json`（动画片段索引） | 中间文件 |
| `python3 motion.py` | 由 clips.json 解码动作曲线 → motions.js | 会覆盖 data/motions.js |
| `python3 avatar_pose.py` | 生成 avatarPose.js | 会覆盖 |
| `python3 icons.py` / `maps.py` | 重生成技能图标 / 地图底图 | 会覆盖 data/icons.js、floor*.png |
| `python3 wardrobe.py` | 生成 wardrobe.js | 会覆盖 |
| `python3 unity_sampler.py` | Unity 编辑器采样骨骼动画 → unityPose.js | 需要 PC 上的 Unity 2022.3.62f3，本机手机跑不了 |

> 除了 audit.py，其余都会覆盖我们已有的生成数据；重跑前先备份 `assets/3d/data`。
