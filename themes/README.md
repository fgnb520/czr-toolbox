# 主题投稿（UI 美化插件）
1. 在 `themes/<id>.css` 放一份 CSS（只用覆盖式样式，别写脚本）。
2. 在 `plugins/<id>/plugin.js` 里调用 `API.setTheme(...)` 引用/内联这份 CSS；按 `plugins/README.md` 提 PR。
3. 审核要求：说明用途/作者/截图；不得隐藏弹窗、不得遮挡关键按钮、不得引入外部网络资源。
