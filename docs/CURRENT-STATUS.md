# 当前开发状态（唯一短摘要）

> **发布状态口径（2026-12-27）**：最新已发布的是 `v2026.12.43`（GitHub Release；本机 live 同步状态以实际为准）。当前本地 HEAD 为 `v2026.12.48` 发版准备分支：UI 现代化试点与 T0 实拍小修、共享 lv-kit T0 同步；`package.json` / `plugin.json` / `PLUGIN_VERSION` 与 README/CHANGELOG 均为 `2026.12.48`。下面 12-18 段落描述的是已发布 `v2026.12.28`；本地候选增量单列见文末。
- v2026.12.48 本地 Windows 构建回填（2026-12-27，候选）：`dist/index.js` 698683 B（gzip 216193 B）、`dist/index.css` 534229 B；`package.zip` 1508659 B / SHA-256 `4b3197698a6dde51ec1fa458310531a57cb3bb83dbd52b08a61f6cd2921d6e67`（本地 Windows 构建快照，非 CI Release 最终资产；`package.zip.sha256` 已按本机实测回填，CI 后按 GitHub Release 实际回写）；`check:budget` PASS（CSS 534229 ≤ 535265 B，dist/index.js 698683 ≤ 棘轮上限）。
- Release 实际构建（2026-12-25，v2026.12.43 tag CI Linux，release id 496884697，published 2026-12-25T03:24:09Z）：`package.zip` 1508465 B / SHA-256 `792bef3eab33a61a1c676bd7218c6b27b5b47ba7506c6f73878f9d7fd4c20438`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（Release 另含 `package.zip.sha256` 78 B / asset digest `fb942066993b806486056b95a355342bb4285d33fa2b78001694d65047fae268`、`release-provenance.json` 10850 B / asset digest `0f819e175f6e26234dd74a81d5988bfedc4509ccb6ed4ed75153f2d5baee1c06`；本地 Windows 快照 1508465 B / SHA-256 `c1bf53d7b3a513cd2f6f251506fac923e4ead964629d5d39d624da5e00f2640c` 字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-25，v2026.12.42 tag CI Linux，release id 496753456，published 2026-12-25T00:18:35Z）：`package.zip` 1500904 B / SHA-256 `c9844638e109b4cb6eb3a2066e7c8c4afd192b1688f49bb3dc52538773a92671`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（Release 另含 `package.zip.sha256` 78 B / asset digest `a66c8f2f3b1b3c1c4c7e0b1e810ab622ac29960afbdbcc31ab01bd146163e3a8`、`release-provenance.json` 10577 B / asset digest `7c4e5275d30695c9f539bb83e670c496b9c7b6384e8fc64807f1ab701cfbe962`；本地 Windows 快照 1500904 B / SHA-256 `44798788011ba6a58d75912d7be9f98c4ce96a42d25f1cde976cd126a0999145` 字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-24，v2026.12.41 tag CI Linux，release id 496457503，published 2026-12-24T18:10:18Z）：`package.zip` 1501273 B / SHA-256 `d594fe0cb31f55317669f57a43474e611060554c959c861c5cd713a7606b5073`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（Release 另含 `package.zip.sha256` 78 B / asset digest `0aef50f45830a622e232968edc0de20354dd095309d6cdbda5db58c14c16bda9`、`release-provenance.json` asset digest `f6244ecae7cd515580dfa819f0a5777de06858e401fac27ab93f52af20ae6c57`；本地 Windows 快照 1501273 B / SHA-256 `06ebba5a860e85cfdc6ad1bc8f2f0cf8ba0ad17f9aa8aa08cbe1bf64a8155e2a` 字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-24，v2026.12.40 tag CI Linux，release id 496083759，published 2026-12-24T12:26:32Z）：`package.zip` 1501509 B / SHA-256 `1570d68c7cf374dd2adf67f334585265516456c07613aa0a51ba1f51c562ecc0`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（Release 另含 `package.zip.sha256` 78 B / asset digest `fa046cd783d699262a9a4548700cc28808c04a5d5b032d0416573eb7dbe8f3cf`、`release-provenance.json` 10326 B / asset digest `a73af81ad7ff5920a5de36a2a7b968addea1d44105637f3593a16164a1e9b9bf`；本地 Windows 快照 1501509 B / SHA-256 `f2b8cc619aed4f299450aaeb34f74aab5e30424a83f56551a53aa8584ca18388` 字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-24，v2026.12.39 tag CI Linux，release id 495802170）：`package.zip` 1500146 B / SHA-256 `e2f9f4139de8b1fc34e47ec54ad8906c3f7d9d61029adb1a133c8b594219dbfd`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-24，v2026.12.38 tag CI Linux，release id 495465270）：`package.zip` 1498534 B / SHA-256 `3a5406e7dd2a27119b930eaa10d872489b7ab29f57cc328b9366d36314db90fb`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-23，v2026.12.37 tag CI Linux，release id 494512500）：`package.zip` 1498067 B / SHA-256 `1724d4e92edd80288124057367127d00ac6f31d8ebe8c88ba200c58eaabbbe09`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-22，v2026.12.36 tag CI Linux，release id 493086063）：`package.zip` 1498434 B / SHA-256 `3d937c5a83aa79bb6f47b05cdf7663ad27fb41f9be4effb4220e01327699e3ed`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-21，v2026.12.34 tag CI Linux，release id 491274862）：`package.zip` 1507753 B / SHA-256 `b01bf0cdbd344884ffa73d27be23003e028d0ec06237236885b25ab64f84e466`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节一致、散列不同，内容等价）。
- Release 实际构建（2026-12-21，v2026.12.33 tag CI Linux，release id 490176932）：`package.zip` 1506045 B / SHA-256 `593d5d13dceffffaae9f8975e1f56bd1211fae870e5496f82e1038189e53e06f`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节不同，内容等价）。
- Release 实际构建（2026-12-20，v2026.12.32 tag CI Linux，release id 490010554）：`package.zip` 1504367 B / SHA-256 `74198985d2b1dd1ca4b6f0d4dd031082de6a6409d1b31cdb1dfd072e858be55e`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节不同，内容等价）。
- Release 实际构建（2026-12-20，v2026.12.31 tag CI Linux）：`package.zip` 1492027 B / SHA-256 `427249e3a969818e10c089c2d326edd2459109d66871cec69ba656ffd564e6aa`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节不同，内容等价）。
- Release 实际构建（2026-12-20，v2026.12.30 tag CI Linux，run 50562799862）：`package.zip` 1491240 B / SHA-256 `c7032c2b02de5f95513dcdd57e33b66f67e78e60f34feb80bd5a3e146adf43b8`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节不同，内容等价）。
- 上一版 Release 实际构建（2026-12-19，v2026.12.29 tag CI Linux）：`package.zip` 1474435 B / SHA-256 `52dfb548709bed5635990e96efff480710ca73c1f680537d09a8259c5abfad34`；`package.zip.sha256` 已按 Release 实际资产回写，发行校验以 GitHub Release 实际资产为准（本地 Windows 快照字节不同，内容等价）。
- 本版本地 Windows 构建回填（2026-12-20，v2026.12.30 候选）：`dist/index.js` 667539 B、`dist/index.css` 531727 B；`package.zip` 1491240 B / SHA-256 `dfe45ba7ddab65114c3600a8eabe7601bf608743202be5818f0aebab9185561d`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.31 本地 Windows 构建回填（2026-12-20，候选）：`dist/index.js` 666494 B、`dist/index.css` 531727 B；`package.zip` 1492027 B / SHA-256 `fb5ba58bb584e6520410a1b95e54edbaefe35ccc35ea12ef3581d7cc2ac5bffb`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.32 本地 Windows 构建回填（2026-12-20，候选）：`dist/index.js` 708579 B、`dist/index.css` 531727 B；`package.zip` 1504367 B / SHA-256 `3c338f901837ad12239432798528f9c23be0fa9ecdaa4416a4ba8c5830a886ca`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.33 本地 Windows 构建回填（2026-12-20，候选）：`dist/index.js` 708579 B、`dist/index.css` 534993 B；`package.zip` 1506045 B / SHA-256 `09fd9952cd29ce7523945ec5020aa2fd0ec7c2b5d1871f36d9112052c7ab8636`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.34 本地 Windows 构建回填（2026-12-21，候选）：`dist/index.js` 708579 B、`dist/index.css` 535061 B；`package.zip` 1507753 B / SHA-256 `d851097db3ee1b9dbf3813f726120efe662a5f00094a63a9d7300c49b40f6024`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.36 本地 Windows 构建回填（2026-12-22，候选）：`dist/index.js` 707827 B、`dist/index.css` 535061 B；`package.zip` 1498434 B / SHA-256 `1e2cbdab66eb2d901a22fde0a1c7ba2ad4c86452400501cc8eb792262348fa92`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.37 本地 Windows 构建回填（2026-12-23，候选）：`dist/index.js` 707317 B、`dist/index.css` 535061 B；`package.zip` 1498067 B / SHA-256 `6e6af6b8f3bd74d0628606221a1a4389f68e2c5301c640c367d3f1ca1ad15870`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.38 本地 Windows 构建回填（2026-12-24，候选）：`dist/index.js` 707317 B、`dist/index.css` 535161 B；`package.zip` 1498534 B / SHA-256 `212d99c8f0f87937fe1a425cc7c30c881ab2d76177a5ae0f95da564744259469`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.39 本地 Windows 构建回填（2026-12-24，候选）：`dist/index.js` 708021 B、`dist/index.css` 535161 B；`package.zip` 1500146 B / SHA-256 `bf98e4a779e0ad23ffc347fb0975fffc7b06c890806e0a597c03bc9616738504`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.40 本地 Windows 构建回填（2026-12-24，候选）：`dist/index.js` 708021 B、`dist/index.css` 534257 B；`package.zip` 1501509 B / SHA-256 `f2b8cc619aed4f299450aaeb34f74aab5e30424a83f56551a53aa8584ca18388`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.41 本地 Windows 构建回填（2026-12-25，候选）：`dist/index.js` 700728 B（gzip 215961 B）、`dist/index.css` 534257 B；`package.zip` 1501273 B / SHA-256 `06ebba5a860e85cfdc6ad1bc8f2f0cf8ba0ad17f9aa8aa08cbe1bf64a8155e2a`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.42 本地 Windows 构建回填（2026-12-25，候选）：`dist/index.js` 700728 B（gzip 215961 B）、`dist/index.css` 534257 B；`package.zip` 1500904 B / SHA-256 `44798788011ba6a58d75912d7be9f98c4ce96a42d25f1cde976cd126a0999145`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）。
- v2026.12.43 本地 Windows 构建回填（2026-12-25，候选）：`dist/index.js` 701733 B（gzip 216255 B）、`dist/index.css` 534257 B；`package.zip` 1508465 B / SHA-256 `c1bf53d7b3a513cd2f6f251506fac923e4ead964629d5d39d624da5e00f2640c`（本地 Windows 构建快照，非 CI Release 最终资产；Release 实际资产见上行，字节数一致、散列不同）；`check:budget` PASS（raw 701733 ≤ 708611，棘轮余 6878 B；CSS 534257 ≤ 535265）。
- **v2026.12.33 内容摘要（移动端空间与密度规范 v1 第二批·常用）**：仅 ≤640px 手机分支生效——顶栏 57→48px（主按钮视觉 34/热区 44）、搜索与历史条 46→44px 单行横滚、剪贴板列表头 44→32px、行高 59→48px、操作按钮视觉 32 + 真实 44px 伪元素热区、首条清单 y551→497px；深色/320×568/130% 字号回归通过，1440×900 桌面浅/深像素一致；不改用户 Markdown、共享 kit 与预算基线（详见 `CHANGELOG.md` 顶部 `[2026.12.33]`）。

更新2026-12-18；源码版本v2026.12.28（已发布 GitHub Release，`package.json`/`plugin.json`/`src/constants.ts` `PLUGIN_VERSION` 一致）；本版承接 2026.12.22，不新增功能：同步共享 lv-kit K-01（通知套件零行为瘦身）与 K-02（罗盘拆出 `lv-kit-capture.js` 懒分包、备份/恢复归 `lv-kit-vault.js`），并移除打包时重复的 i18n 下划线别名副本（`zh_CN.json`/`en_US.json`，约 -41.6 KB），`check:package` 收紧为仅允许 `i18n/zh-CN.json` 与 `i18n/en.json`；不改用户 Markdown，不改 bundle-budget.json。阶段 1 项按 cut line 顺延。发布/集市状态以 GitHub Release 为准，本分支已完成 tag/Release v2026.12.28（`package.zip` 1520363 B / SHA-256 `cd82427a299cf086761232d671a943f0d648ac501f5f452ebffed45eee514ba5`）。

- 当前入口：快编草稿与回执保护、个人词库大库投影与分页、库与词库资产工作台、灾备导出/恢复、3.8/3.9 加密本准入提示；完整变更见 `CHANGELOG.md` 顶部 `[2026.12.28]`。
- 本地验证口径：`pnpm check`、`pnpm test`、`pnpm build`（末尾 `scripts/repack-package.cjs` 对 package.zip 无损重压，preview/icon 逐像素无损优化）、`check:budget`、`check:package`、`check:changelog`、`check:errors`、`check:ui`、`check:viewport`、`scan` 以发版 PR/CI 记录为准；Release 实际资产 `package.zip` 1520363 B / SHA-256 `cd82427a299cf086761232d671a943f0d648ac501f5f452ebffed45eee514ba5`（`v2026.12.28` tag CI Release 实算，已按 Release 回填 `package.zip.sha256`；本地 Windows 构建 SHA 不同）；本地单测不等同于真实宿主/真机完整验收。
- 待验边界：真实 AI、Android 软键盘/返回/位图剪贴板、宿主全局快捷键、双设备同步仍按既有清单验证；B-005 隔离事故边界仍有效，不能从浏览器 fixture 解除。
- 历史：旧版 0.10.89 / R438–R440 状态与本轮无关；ROADMAP 旧状态/功能池与 BLOCKERS 历史记录保留，不当作当前实现状态。

## 开放待办与历史归档（G0-3，2026-12-17）

- 当前开放待办只在本文件维护；历史 TODO/ROADMAP/backlog 池已移至 [docs/archive/README.md](archive/README.md)，原路径（除特殊说明外）保留短指针。
- 归档注记：已落地旧项「脱敏即复制」等已完成，不再重复排期；旧 ROADMAP 的 57 未勾项与 docs/todo-pool.md 历史报告仅作追溯；开放待办只在 docs/CURRENT-STATUS.md 维护。

## 下一版本本地候选（未发布，版本号仍 2026.12.28）

- tag `v2026.12.28` 之后的本地提交：Release sidecar 回写；预览/图标/赞助卡 PNG 无损重压与 Linux zip preflight CI；Wave1 kit 同步（共享 K-03~K-06 与 sponsor-card 无损重压）；阶段 1 X-01/X-02/X-06（全域搜索范围语法闭环、词库模态动态层级、一步收藏回执「编辑」动作）；Q-01 预览/传送门/搜索动态层级收敛（上限 1349 并改用 helpers）；复测数据更新（详见 `docs/dev-plan-2026-12-19-phase1-x01-x02-x06.md`）。
- 以上仅为本地提交与本地验证记录，不代表已发布或已同步 live；发版仍需门禁、构建与验收复核，根仓 artifact-baseline 未由本仓改动。

## 遗留编号速查（本仓相关）

- 已发布 `v2026.12.28`：`X-09a`（含于 0.1）常用包体无损去重——移除打包时重复的 i18n 下划线别名副本（`zh_CN.json`/`en_US.json`），保留 `i18n/zh-CN.json`/`en.json` 为权威；`K-01` 通知套件零行为瘦身、`K-02` 罗盘拆 `lv-kit-capture.js` 懒分包（备份/恢复归 `lv-kit-vault.js`）。
- 本地候选（未发布）：`X-01` 全域搜索范围语法闭环（`in:/book:/type:` 对文档结果生效、未支持 token 提示或剔除）；`X-02` 词库模态 4000 接动态层级；`X-06` 一步收藏回执加「编辑」动作（可选 if budget，本地已实现）；`Q-01` 层级令牌统一。
- 后移/属其他仓：`X-04` 常用行内简码×变量表单本仓后移项（`X-09` preview 量化若 X-09a 无损去重足够则后移）；`P-08`（人脉）、`F-07`（闪卡）、`E-06`（考试）为其他仓后移项；完整清单见根仓方案 §六《12.22 遗留与验证债（逐项验收清单）》。

## 12.22 NOT_TESTED 与已知验证边界

以下均为验证债，**不得写成 PASS**：
- 12.22 走查 NOT_TESTED 清单（闪卡移动复习空态、管家引导横滑、桌面 3 子项）无常用专属夹具项；`X-01`/`X-02`/`X-06` 本地单测与浏览器行为验证不等同真实思源宿主走查（桌面 1440、移动 390、浅/深、系统确认框叠层尚未现场验证）。
- 真机/Android 模拟器：软键盘、返回键、旋转/安全区、位图剪贴板、`(hover:none)`、真实触摸惯性未验收（AVD `coolapk` 可用，Chrome 访问评审内核待试）。
- 真实服务与多端：真实 AI provider/额度、真实高德 Key（按既有裁定暂缓）、跨设备同步冲突、双物理设备同步、宿主全局快捷键未验收；B-005 隔离事故边界仍有效，不能从浏览器 fixture 解除。
- `X-01` 的 `tag:/cat:` 在全库检索仍为明确提示后忽略（未实现标签后过滤），不得记为已支持。
