# 当前开发状态（唯一短摘要）

更新2026-12-17；源码版本v2026.12.22（发布候选准备，`package.json`/`plugin.json`/`src/constants.ts` `PLUGIN_VERSION` 一致）；本版承接 2026.12.21，包含 CM-O6 CSS 死规则/重复回收、A-CM-01 移动发现页/采集 44px 与 12px 字号、A-CM-02 一步收藏命名与 8 秒查看/撤销回执、A-CM-04 Markdown 包 code 转义与超限显式 issue；不改用户 Markdown，不改 bundle-budget.json。LP5（罗盘）按 ruling 记为 blocked，不在本版。发布/集市状态以 GitHub Release 为准，本分支尚未 tag/Release。

- 当前入口：快编草稿与回执保护、个人词库大库投影与分页、库与词库资产工作台、灾备导出/恢复、3.8/3.9 加密本准入提示；完整变更见 `CHANGELOG.md` 顶部 `[2026.12.22]`。
- 本地验证口径：`pnpm check`、`pnpm build`（末尾 `scripts/repack-package.cjs` 对 package.zip 无损重压，preview/icon 逐像素无损优化）、`check:budget`（本轮本地构建：`dist/index.js` 670025 B gzip 205749 B ≤ 棘轮 680,178 B；`dist/index.css` 528092 B ≤ 棘轮 535,265 B；`package.zip` 1557284 B ≤ 棘轮 1,557,468 B / hard 1,560,000 B，SHA-256 `edcaa501c7bd04b1deece2c27a997b9cc1b9628d15dca1c9366f03882e60fb3b`（v2026.12.22 Release 实际资产；本地 Windows 构建 SHA 不同））、`check:package`、`check:changelog`、`check:errors`、`check:ui`、`check:viewport`、`scan` 与受影响测试结果以发版 PR/CI 记录为准；本地单测不等同于真实宿主/真机完整验收。
- 待验边界：真实 AI、Android 软键盘/返回/位图剪贴板、宿主全局快捷键、双设备同步仍按既有清单验证；B-005 隔离事故边界仍有效，不能从浏览器 fixture 解除。
- 历史：旧版 0.10.89 / R438–R440 状态与本轮无关；ROADMAP 旧状态/功能池与 BLOCKERS 历史记录保留，不当作当前实现状态。

## 开放待办与历史归档（G0-3，2026-12-17）

- 当前开放待办只在本文件维护；历史 TODO/ROADMAP/backlog 池已移至 [docs/archive/README.md](archive/README.md)，原路径（除特殊说明外）保留短指针。
- 归档注记：已落地旧项「脱敏即复制」等已完成，不再重复排期；旧 ROADMAP 的 57 未勾项与 docs/todo-pool.md 历史报告仅作追溯；开放待办只在 docs/CURRENT-STATUS.md 维护。
