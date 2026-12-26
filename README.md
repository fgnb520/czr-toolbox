# 浮光超自然工具箱 · czr-replay

Android WebView 工具箱（包名 `com.czr.replay`）＋ Kotlin 原生管理台（`com.czr.sponsoradmin`）。
包含：录像 3D 回放、资料库（角色 3D 模型 / 技能 / 衣柜试穿 / 梦居）、酒馆（微信风、AI 聊天、商城、平安果抽奖）、赞赏榜 & 审核流程、云公告 / 云更新 / 热更新、插件与主题。

> 设计文档见 [`docs/`](docs/README.md)，开发记录见根目录 `CONTINUE.md` / `HANDOFF.md`。

## 📁 目录树

```
czr-replay/
├─ README.md                  本文件（总览 / 构建 / 目录）
├─ docs/                      设计与使用文档（见 docs/README.md）
│   ├─ 代码架构说明.md         目录 / 构建 / 数据流 / 改东西去哪 / 模块拆分总表
│   ├─ 持久化数据.md           localStorage + SharedPreferences + 文件缓存全表
│   ├─ 资料库与回放-架构与拆分.md
│   ├─ AI接口.md               window.CZR_AI / CZR_TAVERN 等接口
│   ├─ 插件开发.md             插件 / 主题投稿规范
│   ├─ 更新说明-v1.1308.md
│   └─ backup/                资料库&回放 拆前备份
├─ web/                       前端 TypeScript 源码 + esbuild 构建
│   ├─ src/*.ts               list / codex / record / tavern / storage / model-format …
│   ├─ src/scene3d/*.ts       3D 回放场景
│   ├─ build.mjs              打包脚本 → ../assets/3d/js 等
│   └─ tsconfig.json
├─ assets/3d/                 页面与前端资源（构建产物 + 数据）
│   ├─ *.html                 list / index / codex / tavern
│   ├─ js/*.js                TS 构建产物（勿直改）
│   ├─ ui/*.css               list.css / github-glass.css / native.css
│   ├─ data/                  czr_world.json / wardrobe.js / icons.js / sponsor_qr.js …
│   └─ data/icons_items/      回收物 + 商城图标
├─ src/ res/ AndroidManifest.xml libs/   主应用 Android 壳（Java + WebView Bridge）
├─ build_apk.sh               主应用构建（aapt2/javac/d8/apksigner）
├─ version.json               版本号（tools/version.py 管理）
├─ admin-android/             Kotlin 管理台（浮光管理台）
│   └─ build_admin_apk.sh     构建脚本（token 从 token.local 注入，不入库）
├─ admin/                     网页版备用工具
├─ tools/                     测试 / 数据工具 / 版本工具
│   ├─ run_tests.sh           一键自检（tsc + build + 全部单测）
│   ├─ smoke_pages.js         页面冒烟（playwright）
│   ├─ models_tool.mjs        3D 模型体检 + manifest/skeleton 生成
│   └─ test_*.js              单测脚本
├─ plugins/ themes/           插件与主题投稿
├─ backup/                    历史备份
├─ CONTINUE.md / HANDOFF.md / 交接指令.md   开发记录与交接
└─ 更新说明-v1.1308.md (docs/)
```

## 🔨 构建

```bash
# 前端（TypeScript → assets/3d/js 等）
cd web && ./node_modules/.bin/tsc --noEmit && node build.mjs && cd ..

# 一键自检（tsc + build + 单测 + 文档校验）
bash tools/run_tests.sh
node tools/smoke_pages.js          # 可选：页面冒烟（需 playwright + chromium）

# 主应用 APK → build/app.apk（签名用本地 czr.ks）
./build_apk.sh

# 管理台 APK → admin-android/build/app.apk（token 放 admin-android/token.local）
admin-android/build_admin_apk.sh
```

## ☁️ 云端配置（GitHub `fgnb520/czr-toolbox` main）
| 文件 | 作用 |
|---|---|
| `update.json` | 云更新（versionCode / sha256 / size / urls / notes） |
| `hot.json` | 热更新包（zip，覆盖 assets/3d 文本资源） |
| `notice.json` | 云公告（show / badge / title / text / link / action=update） |
| `sponsors.json` | 赞赏榜名单 + 兑换码 + 汇率 |
| `plugins/index.json` | 插件市场索引 |

## ⚠️ 安全
- `czr.ks` 签名密钥与 `admin-android/token.local`、GitHub Token **不入库**（见 `.gitignore`）
- 管理员构建脚本会自动从 `admin-android/token.local`（或 `/tmp/gh_token.txt`）注入 Token 到编译副本，源码里是空字符串
