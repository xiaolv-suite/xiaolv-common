# 当前开发状态（唯一短摘要）

更新2026-12-17；源码版本v2026.12.21（准备发版，`package.json`/`plugin.json`/`src/constants.ts` `PLUGIN_VERSION` 一致）；本版承接 2026.12.19，以共享 lv-kit 底座同步为主（P0 确认框键盘安全与「完成全部今日待办」诚实口径/回执；通知/搜索/速记/设置 9 分区/恢复校验与结果面板/AI 诚实文案与清除 Key；块助手多候选与冲突处理/Alt+B 改绑；治理门禁与全产物基线），同时包含常用手机首页 UI 修复（移动顶/底栏与列表间距收紧、底栏 16px 安全区、筛选密度优化）；不改用户 Markdown。LP5（罗盘）按 ruling 记为 blocked，不在本版。发布/集市状态以 GitHub Release 为准，本分支尚未 tag/Release。

- 当前入口：快编草稿与回执保护、个人词库大库投影与分页、库与词库资产工作台、灾备导出/恢复、3.8/3.9 加密本准入提示；完整变更见 `CHANGELOG.md` 顶部 `[2026.12.21]`。
- 本地验证口径：`pnpm check`、`pnpm build`（末尾 `scripts/repack-package.cjs` 对 package.zip 无损重压，preview/icon 逐像素无损优化）、`check:budget`（主包 raw 棘轮 680,178 B；`package.zip` 1,556,623 B ≤ 棘轮 1,557,468 B / hard 1,560,000 B；CSS 534,303 B ≤ 棘轮 535,265 B）、`check:package`、`check:changelog`、`check:errors`、`scan` 与受影响测试结果以发版 PR/CI 记录为准；本地单测不等同于真实宿主/真机完整验收。
- 待验边界：真实 AI、Android 软键盘/返回/位图剪贴板、宿主全局快捷键、双设备同步仍按既有清单验证；B-005 隔离事故边界仍有效，不能从浏览器 fixture 解除。
- 历史：旧版 0.10.89 / R438–R440 状态与本轮无关；ROADMAP 旧状态/功能池与 BLOCKERS 历史记录保留，不当作当前实现状态。
