# 资料库 / 录像回放 · 拆前备份（2026-12-25，v1.1308 工作树）
恢复方法：把本目录里的 web/src/*.ts、assets/3d/*.html、assets/3d/js/*.js 等拷回项目对应路径，
再 `cd web && ./node_modules/.bin/tsc --noEmit && node build.mjs` 重新生成。
本备份只含代码与页面（不含 data/ 模型等大文件）。
