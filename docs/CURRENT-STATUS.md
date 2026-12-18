# 当前开发状态（唯一短摘要）

更新2026-12-18；源码版本v2026.12.28（已发布 GitHub Release，`package.json`/`plugin.json`/`src/constants.ts` `PLUGIN_VERSION` 一致）；本版承接 2026.12.22，不新增功能：同步共享 lv-kit K-01（通知套件零行为瘦身）与 K-02（罗盘拆出 `lv-kit-capture.js` 懒分包、备份/恢复归 `lv-kit-vault.js`），并移除打包时重复的 i18n 下划线别名副本（`zh_CN.json`/`en_US.json`，约 -41.6 KB），`check:package` 收紧为仅允许 `i18n/zh-CN.json` 与 `i18n/en.json`；不改用户 Markdown，不改 bundle-budget.json。阶段 1 项按 cut line 顺延。发布/集市状态以 GitHub Release 为准，本分支已完成 tag/Release v2026.12.28（`package.zip` 1520363 B / SHA-256 `cd82427a299cf086761232d671a943f0d648ac501f5f452ebffed45eee514ba5`）。

- 当前入口：快编草稿与回执保护、个人词库大库投影与分页、库与词库资产工作台、灾备导出/恢复、3.8/3.9 加密本准入提示；完整变更见 `CHANGELOG.md` 顶部 `[2026.12.28]`。
- 本地验证口径：`pnpm check`、`pnpm test`、`pnpm build`（末尾 `scripts/repack-package.cjs` 对 package.zip 无损重压，preview/icon 逐像素无损优化）、`check:budget`、`check:package`、`check:changelog`、`check:errors`、`check:ui`、`check:viewport`、`scan` 以发版 PR/CI 记录为准；Release 实际资产 `package.zip` 1520363 B / SHA-256 `cd82427a299cf086761232d671a943f0d648ac501f5f452ebffed45eee514ba5`（`v2026.12.28` tag CI Release 实算，已按 Release 回填 `package.zip.sha256`；本地 Windows 构建 SHA 不同）；本地单测不等同于真实宿主/真机完整验收。
- 待验边界：真实 AI、Android 软键盘/返回/位图剪贴板、宿主全局快捷键、双设备同步仍按既有清单验证；B-005 隔离事故边界仍有效，不能从浏览器 fixture 解除。
- 历史：旧版 0.10.89 / R438–R440 状态与本轮无关；ROADMAP 旧状态/功能池与 BLOCKERS 历史记录保留，不当作当前实现状态。

## 开放待办与历史归档（G0-3，2026-12-17）

- 当前开放待办只在本文件维护；历史 TODO/ROADMAP/backlog 池已移至 [docs/archive/README.md](archive/README.md)，原路径（除特殊说明外）保留短指针。
- 归档注记：已落地旧项「脱敏即复制」等已完成，不再重复排期；旧 ROADMAP 的 57 未勾项与 docs/todo-pool.md 历史报告仅作追溯；开放待办只在 docs/CURRENT-STATUS.md 维护。
