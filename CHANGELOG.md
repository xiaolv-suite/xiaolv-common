# 更新日志

本文件记录「小驴常用」的面向用户的变化。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [2027.1.1] — 2027-01-02

### 2027.1.1 · 收尾版：持久化边界兼容读门禁、内核端点契约、CSS 瘦身与 kit 投影同步（常用）
> 承接 `v2027.1.0`。本版为 2027.1.1 收尾版之常用仓：新增自包含轻量兼容读门禁（`state.json` v1→v2 串行迁移、`config.json`、模板导出包、Vault 跨机快照与联合灾备包五个持久化边界，未来/未知版本 fail-closed 并支持隔离回调）；接入 T-W4-07 PR4 共享内核端点契约（3.9 全量零 diff、4.0 七类字段级 diff）；无损去重重复 CSS（`index.css` -777 B）并收紧预算基线；同步根仓 #109 kit 投影（`lv-notice-kit` 只读判定统一、`lv-kernel-mcp` / `lv-secret-host` / `ecosystem-bridge-kit` 诊断与审计日志接入 `trimBoundedLogEntries`）；补充 `postcss` 测试依赖并同步 npm 依赖更新。不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；`package.zip.sha256` 与发布说明已按 Release 实际资产回写。

- **持久化边界兼容读门禁（PR #124）**：新增 `src/model/compat-read-gate.ts`，覆盖 `state.json`（兼容 v1 `pinnedIds/recentIds/settings` 串行迁移至 v2；缺失版本按历史 v1 口径；未来/未知版本 fail-closed）、`config.json`（`configVersion=1`，缺版本历史配置按 v1 归一）、模板导出包（`schemaVersion=1`，保留 `unknownTopFields`）、Vault 跨机快照（`schemaVersion=1` + `v=1`）与全生态联合灾备包（`version=1`）五边界；失败支持隔离回调且回调异常不改变 fail-closed；接入 `storage.migrateState`、`StorageManager.loadConfig`、`transfer.validateImport`、`vault-adapter.importMerge`、`data-backup.restoreData`（顶层与内嵌 config/state 预检，零副作用）与 `kernel-mcp.parseLibraryConfig`；新增 6 份真实快照 fixtures 与 `tests/compat-read-gate.test.cjs`。
- **T-W4-07 PR4 内核端点契约（PR #121）**：新增 `scripts/kernel-contract-probe.cjs`、`tests/kernel-endpoint-contract.test.cjs` 与共享 `tests/fixtures/siyuan-api-contract.json`（39 端点 / 4 nonKernel，3.9 全量零 diff、4.0 七类字段级 diff）。
- **CSS 瘦身与预算收紧（PR #122）**：无损去重重复 CSS（`dist/index.css` 500,491 → 499,714 B，-777 B），`bundle-budget.json` 按 v2027.1.0 实测只降不升（`dist/index.js` baseline 694717→622185，`index.css` baseline 524770→499714、hard 545000→509708；`index.js` hard 保持 708640 保留 >80KB 余量）。
- **kit 投影同步（PR #123）**：同步根仓 #109 T-W3-13 PR2：`lv-notice-kit` 只读判定统一到 `isHostReadOnly`，`lv-kernel-mcp` / `lv-secret-host` / `ecosystem-bridge-kit` 审计与诊断日志改用 `trimBoundedLogEntries` 有界裁剪（保持共享 slot 引用）；`.lv-kit.lock.json` 同步哈希。
- **依赖与测试修正（PR #100 / #120）**：补齐 `postcss` 测试依赖并按包名解析；同步 npm-minor-patch 依赖更新（playwright / sass-loader / typescript / webpack / webpack-cli / js-yaml）。
- **v2027.1.0 收口（PR #119）**：回写 `v2027.1.0` Release 实际 sidecar 与发布说明。
- **版本与文档**：`package.json` / `plugin.json` / `src/constants.ts` 及 2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与新增 `docs/releases/release-notes-2027.1.1.md` / `docs/v2027.1.1-change-log.md` 同步为 `2027.1.1`。
- **Release 实际资产（2027-01-02，v2027.1.1 tag CI Linux，release id `507093457`，published `2027-01-02T01:04:06Z`）**：`package.zip` 1,387,748 B / SHA-256 `4afc8067080909b7f90bdf9575aadd04d4b310743f1f36d911f2ecd8c70fa1bc`；`package.zip.sha256` 已按 Release 实际资产回写（78 B asset digest `c5476a3bd2a3bca6b7672eee2fb68a2cc271563f75c5543496f7fd530c062096`）；Release 另含 `release-provenance.json` 13,135 B / SHA-256 `69d9c98b6419b2e7c77c36a266f55d87a24e841b4bbf5e9d9a463490ba366608`；`dist/index.js` 626,397 B（gzip 196,155 B）、`dist/index.css` 499,714 B、`dist/kernel.js` 39,792 B、`dist/plugin.json` 3,827 B。

## [2027.1.0] — 2027-01-01

### 2027.1.0 · 四原语首批接入、B8 未知 fail-closed 与 SQL no-LIMIT 清理（常用）
> 承接 `v2026.12.75`。本版为 2027.1.0 统一发版之常用仓：同步根仓 2027.1.0 lv-kit 投影（kit #99/#100 T-W3-13 四原语加固 + B8 bridge fail-closed、kit #102 host-readonly 投影），领域写入口统一 `isHostReadOnly` 守卫并返回 `readonly` 结构化回执；管家备忘写入迁移 `callBridgeOutcome`（B8）且 `unknown` 不盲目回退；休眠迁移扫描 SQL 显式标注 `sql-limit-ok` 豁免理由；同步 `!important` 基线 6,697/138。不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；`package.zip.sha256` 与发布说明已按 Release 实际资产回写。

- **四原语首批接入（PR #117）**：`src/service/capture-coordinator.ts`（`createItem` / `saveSelection`）、`src/service/library.ts`（`createLibraryDoc` / `createNotebook` / `removeNotebook` / `appendToDoc` / `createItem` / `updateItem` / `removeItem`）、`src/service/omni-search.ts`（`updateDocBlock`）统一 `isHostReadOnly()` 守卫，命中只读时返回 `readonly` 结构化回执（`ReceiptReason` / `DiscoveryReason` 新增 `"readonly"`；`appendToDoc` 返回 `false`），新增 `tests/four-primitives-readonly.test.cjs`。
- **B8 未知结果 fail-closed（PR #114）**：`src/ui/dialog.ts` 推送到小驴管家备忘迁移至 `callBridgeOutcome`（`accessMode: "write"`、稳定 `operationId`、2500ms 超时）；`applied` 提示成功，`unknown` 提示未确认且不盲目重试/回退，其余失败 fail-closed；新增中英文 i18n 键与 B8 回归测试，i18n 字面量基线下调 2。
- **2027.1.0 kit 投影**：kit #99/#100（`src/ecosystem-bridge-kit.ts` 写类 `LvBridgeCallOutcomeError` / 串行单飞、`lv-boundary-schema.ts`、`lv-bounded-log.ts`、`lv-host-readonly.ts`、`lv-window-bus.ts`、`.lv-kit.lock.json`）；kit #102 host-readonly 投影（`src/libs/lv-ai-router.ts`、`src/libs/lv-secret-host.ts`、测试 helper、lock）。
- **SQL no-LIMIT 清理与 O6 默认 strict（PR #115）**：`src/libs/ecosystem-migration-kit.ts` 休眠迁移属性聚合扫描 SQL 保留原语义并标注 `// sql-limit-ok: ...` 豁免理由；`tests/r421-ecosystem-migration-kit.test.cjs` 新增 O6 显式豁免理由断言。
- **红线基线**：`scripts/important-baseline.json` 同步 2027.1.0 `!important` 基线 6,697/138（跟根仓 PR #98）。
- **版本与文档**：`package.json` / `plugin.json` / `src/constants.ts` 及 2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与新增 `docs/releases/release-notes-2027.1.0.md` / `docs/v2027.1.0-change-log.md` 同步为 `2027.1.0`。
- **Release 实际资产（2027-01-01，v2027.1.0 tag CI Linux，release id `506656859`，published `2027-01-01T16:21:12Z`）**：`dist/index.js` 622,185 B（gzip 194,291 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,827 B；`package.zip` 1,385,447 B / SHA-256 `0c48542a3ccdf677e0553ab994bc279715914275cab1bcc7669783b33d68749a`；`package.zip.sha256` 已按 Release 实际资产回写（78 B asset digest `1c65496abbc94c7e7c51b41502f571144c270dc721ad7fde59b2ee28cbdcf549`）；Release 另含 `release-provenance.json` 13,135 B / SHA-256 `c16065077de05574d92fc13df90926e2acb3c31980d1798ceb00f658b8a8b2e7`。

## [2026.12.75] — 2027-01-01

### 2026.12.75 · Stage B 12.75 共享底座投影同步：安全卸载冲刷、批写 i18n 与错误体超时收口（常用）
> 承接 `v2026.12.74`。本版同步根仓 12.75 Stage B lv-kit 投影（PR #110 / kit #94）：`lv-sync-safe-persist` 增加 sync 看门狗与卸载前冲刷（`dispose({flush:true})` / `disposeAsync()`），避免 sync-end 丢失或插件卸载时写入滞留内存；`lv-batch-write` 接入调用方 i18n 文案注入与撤销前置校验并复用 `stableHash`；`lv-http` 将错误体读取纳入同一超时/取消窗口。不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；`package.zip.sha256` 与发布说明已按 Release 实际资产回写。

- **Stage B 12.75 共享底座投影（PR #110 / kit #94）**：`src/libs/core/lv-sync-safe-persist.ts` / `src/libs/core/lv-batch-write.ts` / `src/libs/core/lv-http.ts` 同步投影，`.lv-kit.lock.json` 同步哈希（不手改托管文件）。
- **安全卸载冲刷（B1）**：新增 `maxSyncingMs` 看门狗（默认 60s，`DEFAULT_MAX_SYNCING_MS`）在 `sync-end` 丢失时自动恢复落盘；新增 `dispose({flush:true})` / `disposeAsync()` 在卸载前先清 `syncing` 再冲刷未落盘变更，成败均释放监听与定时器；`closing` 期间拒绝新写入。
- **批写文案与撤销收口**：`lv-batch-write` 新增 `labels.actionLabel` / `labels.undoLabel` 供调用方按 i18n 注入，移除硬编码中文默认值；撤销文案在执行 `execute` 前完成校验，摘要复用 `stableHash`，撤销/通知失败默认 `console.warn` 不再静默吞错。
- **错误体超时收口**：`lv-http` 的 `fetchWithTimeout` 读取错误响应体时与主响应共用同一超时/外部 signal 窗口，超时/取消会中断 body 读取并向上抛出，仅在 `Response.clone` 不可用等同步能力缺失时降级为无 body。
- **版本与文档**：`package.json` / `plugin.json` / `src/constants.ts` 及 2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与新增 `docs/releases/release-notes-2026.12.75.md` / `docs/v2026.12.75-change-log.md` 同步为 `2026.12.75`。
- **Release 实际资产（2027-01-01，v2026.12.75 tag CI Linux，release id `506317812`，published `2027-01-01T09:32:47Z`）**：`dist/index.js` 620,581 B（gzip 193,498 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B；`package.zip` 1,383,850 B / SHA-256 `ab3a13c41e2fee298d4c7198bdc4c35d60d8ae14e7827374b099369c2fff087e`；`package.zip.sha256` 已按 Release 实际资产回写（78 B asset digest `c554185107883b1a849eedd4faf3859b854fe4383b9bafc96c44d82822d12914`）；Release 另含 `release-provenance.json` 13,139 B / SHA-256 `b8088465ec0b72b60b3886051b6bf9a31f6476b8382310f879a9f6d1efcea901`。

## [2026.12.74] — 2027-01-01

### 2026.12.74 · WP2 Stage B 共享底座同步：浅色 muted 对比度加深与通知小字号统一 12px（常用）
> 承接 `v2026.12.73`。本版同步根仓 WP2 Stage B 共享 lv-kit 更新：lv-ui 浅色 muted 文本对比度由 `#26262ea3` 加深为 `#26262eb0`；lv-notice-kit 通知小字号统一为 12px（更多胶囊、来源徽标、重复计数、通知按钮/静音按钮/胶囊操作及入口月亮角标）；同口径下根仓 `wp2-whitelist` 清零至剩余 4 条已批准例外。不改业务逻辑、用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；`package.zip.sha256` 与发布说明已按 Release 实际资产回写。

- **WP2 Stage B 共享底座同步（PR #107）**：`src/libs/ui/lv-ui.css` / `src/libs/ui/lv-ui.ts` 浅色 `--lvx-text-muted` 由 `#26262ea3` 加深为 `#26262eb0`；`src/libs/lv-notice-kit.ts` 通知小字号统一 12px；`.lv-kit.lock.json` 同步三文件哈希（不手改托管文件）。
- **WP2 白名单**：根仓 `wp2-whitelist` 清零至剩余 4 条已批准例外，无新增条目。
- **版本与文档**：`package.json` / `plugin.json` / `src/constants.ts` 及 2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与新增 `docs/releases/release-notes-2026.12.74.md` / `docs/v2026.12.74-change-log.md` 同步为 `2026.12.74`。
- **Release 实际资产（2027-01-01，v2026.12.74 tag CI Linux，release id `506138368`，published `2027-01-01T04:51:46Z`）**：`dist/index.js` 620,539 B（gzip 193,873 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B；`package.zip` 1,383,412 B / SHA-256 `0b14404841176f953d42832d6b837ee5a6e516a09658971d5d9b79ab3683812f`；`package.zip.sha256` 已按 Release 实际资产回写（78 B asset digest `c30bad0e547546b746fbb25d15a369f0b60eee902da08037900f15b531e09a9e`）；Release 另含 `release-provenance.json` 13,139 B / SHA-256 `f0d664e428f4dbf9a1a9a3b9d14101b200d93bb214192211150aea7d03583435`。

## [2026.12.73] — 2027-01-01

### 2026.12.73 · 修复 Release 包布局检查拦截 `asset/pinyin-dict.json`（常用补发）
> 承接 `v2026.12.72`（`v2026.12.72` tag 因 reusable release 模板 `verify-archive-layout: true` 拦截 `asset/pinyin-dict.json` 未产出 Release；按集市纪律保留旧 tag 不动、不复用 tag，升版 `2026.12.73` 补发）。本版仅修正 `.github/workflows/release.yml` 与版本/文档，不改业务源码、用户 Markdown、预算阈值、lv-kit 托管文件与 sidecar。

- **Release 工作流修复**：`.github/workflows/release.yml` 的 `verify-archive-layout` 由 `true` 改为 `false`（与 `siyuan-home` 同口径，因 `src/model/pinyin-lv.ts:45` 运行时加载 `webpack.config.js:42` 拷入的 `asset/pinyin-dict.json`）；`bazaar-release-preflight.mjs` 与 `check:package` 仍严格校验非空 `package.zip`、包根必要文件与禁 `.` 开头条目。
- **版本与文档**：`package.json` / `plugin.json` / `src/constants.ts` 及 2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与新增 `docs/releases/release-notes-2026.12.73.md` / `docs/v2026.12.73-change-log.md` 同步为 `2026.12.73`。
- **内容延续**：包含 `v2026.12.72` 全部已合入变更（T-W4-02 分片、T-W2-16 外链/`lv-http`/`lv-ial`、T-W3-11 WP2、T-W2-17 共享 `lv-pinyin`/`kernel-readonly`/`isKernel38Host`、T-W3-03 确定性打包）；Release 实际资产（2027-01-01，v2026.12.73 tag CI Linux，release id `505981042`，published `2027-01-01T00:40:13Z`）：`package.zip` 1,383,374 B / SHA-256 `cf7ea3439dfe4e81591407aba70f484498ef72364a9b20255c09e452aa2a1d6e`，`package.zip.sha256` 78 B（asset digest `4d827687ddb627dc18d5f81089cea0365afc5ef4d115873979345f313cc5c7e0`，已回写），`release-provenance.json` 13,139 B / SHA-256 `33543276a5fdd6f7dea3f6dc58a4f9e7859754bf76d962331472021fec6776cb`。

## [2026.12.72] — 2027-01-01

### 2026.12.72 · 共享底座全收口：拼音/只读/HTTP/IAL/确定性打包/WP2 白名单与测试分片（常用）
> 承接 v2026.12.71。本版为 2026.12.72 统一发版之常用仓：完成 `T-W4-02` `ecosystem-reliability` 5 分片 + 薄 shim 同步（lock generated 45→55）、`T-W2-16` 外链安全与 `lv-http`/`lv-ial` 共享原语接入、`T-W3-11` WP2 白名单 A 类清零、`T-W2-17` 共享 `lv-pinyin` 引擎与紧凑字典（`preview.png` 保真量化 387,813→195,092 B，不抬预算并下调 `package.zip` 棘轮）、`kernel-readonly` 薄壳 + `isKernel38Host` 归位，以及 `T-W3-03` 确定性打包收口（UTC DOS / repack 双头一致 / `repro:audit` 双构建审计）。不改用户 Markdown、本地存储格式与 sidecar，不抬高预算阈值。

- **可靠性测试分片同步（PR #96 / T-W4-02 Stage B）**：`tests/ecosystem-reliability.test.cjs` 改为薄入口 shim 并投射 `tests/ecosystem-reliability/*.cjs` 6 文件（81/81）；`scripts/secret-scan.cjs:15` 与 `tests/secret-scan.test.cjs` 豁免路径同步迁至 `tests/ecosystem-reliability/ai-theme-ui.cjs`。
- **外链安全与共享 HTTP/IAL（PR #97 / #101 / T-W2-16）**：外链 `window.open` 补齐 `noopener,noreferrer`；`placeholders.ts` 宏模板改用 `formatIalLine`（新增 `lv-ial-bridge.ts` 兼容严格索引检查），`settings-helper` / `pinyin-lv` / AI 请求超时统一收口至共享 `lv-http`。
- **WP2 白名单清理（PR #98 / T-W3-11）**：`.xlc-insights-val` 补同底色背景 `var(--xlc-dark-card)`，零视觉变化清掉 `common-insights-mint-dark-card`。
- **共享拼音与只读/3.8 适配器（PR #99 / #103 / T-W2-17）**：移除 `tiny-pinyin` 与 `pinyin-adapter` 改走共享 `lv-pinyin` + `public/asset/pinyin-dict.json`（67,117 B）；`preview.png` 经 pngquant 保真量化（387,813→195,092 B，PSNR 49.03 dB），`package.zip` 预算基线/硬帽只降不升；`kernel-readonly` 与 `isKernel38Host` 收敛为共享 lv-kit 薄壳。
- **确定性打包收口（PR #102 / T-W3-03）**：`dosDateTime` 改 UTC getter 且 `repack-package.cjs` 同步写入 local/central 双头时间戳；新增 `repro:audit` 双构建审计并接 CI post-test。
- **根仓公共进展（本仓 diff 外）**：WP2 嵌套 `&` 展开修复与默认硬门禁进 CI（#77）、oxlint 1.100.0 warn-only 试点（#78）、T-W4-07 API 契约与离线护栏 PR1–PR3（#85–#87）。
- **实测体积（本地 TZ=UTC 全量 build）**：`dist/index.js` 620,543 B（gzip 193,885 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B（version `2026.12.72`）、`package.zip` 1,383,711 B / SHA-256 `4495865b447a0a54971632a5ae3fb4ea4540ce00d620499adc507412be1e06d8`（本地快照；tracked `package.zip.sha256` 保持 v2026.12.71 官方 sidecar）。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`pnpm test:a11y`、`pnpm run test:ecosystem:reliability`、`pnpm run repro:audit` 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.72` tag CI Release 为准。
## [2026.12.71] — 2026-12-31

### 2026.12.71 · P3 公共底座同步与 12.71 Stage B 同步（常用）
> 承接 v2026.12.70。本版为 2026.12.71 统一发版之常用仓：基于根仓 `4dd62d07` 执行 Stage B lv-kit 同步（lock generated=45，更新 `lv-notice-kit.ts`、`core/lv-doctor.ts`、`core/lv-shared-slots.ts` 与 6 个重建 chunk；无新增 public 文件名，`publish.resources` 不变）；同步 W5-B3 P3-2a–2g 公共底座（累计 55 键迁 canonical sharedSlots）；同步 doctor 测试夹具清理 canonical sharedSlots；不改用户 Markdown、本地存储格式、预算阈值与 sidecar。

- **Stage B 同步底座**：基于根仓 `origin/master@4dd62d07` 执行 `sync-kit --emit-lock`，`generated=45`（更新 `src/libs/lv-notice-kit.ts`、`src/libs/core/lv-doctor.ts`、`src/libs/core/lv-shared-slots.ts`、6 个重建 chunk 与 `.lv-kit.lock.json`；无新增 public 文件名）。
- **测试夹具同步**：`tests/wave4-common-doctor.test.cjs` 清理 canonical sharedSlots `runtime.doctor.checks` / `runtime.doctor.budgets`（P3-2g 迁移适配，不改生产代码）。
- **实测体积（全量 build）**：`dist/index.js` 612,218 raw / 190,781 gzip；`package.zip` 1,530,615 B；未改预算阈值/pins/release-manifest/sidecar。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`（1966 tests）、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`pnpm test:a11y`、`pnpm run test:ecosystem:reliability` 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.71` tag CI Release 为准。
- **发行**：v2026.12.71（GitHub Release id `505422357`，published `2026-12-31T13:53:58Z`）Linux CI `package.zip` **1530618 B** / SHA-256 `04e48f9a30fd1ec1fe6b1eee2562a5c6afa35073bfc58d7ada35efdab5627ebe`；`package.zip.sha256` 78 B asset digest `c328f783551c0c99d6045803b43e6c51972cbf778d1aa1f6ea04330afe3f23af`、`release-provenance.json` 13129 B / SHA-256 `08383512fe55ead1a96f534de59d9e132286a4d224b2cf68235ccbb5fdee98c3`。## [2026.12.70] — 2026-12-31

### 2026.12.70 · daily 分包、Zopfli 无损重压与 12.70 Stage B 同步（常用）
> 承接 v2026.12.69。本版为 2026.12.70 统一发版之常用仓：新增 `public/lv-kit-compass-daily.js` 共享分包（lock generated=45）；`package.zip` 改用 Zopfli 无损重压（1,562,615→1,513,242 B）并同步下调 `package.zip` 预算基线；基于根仓 `7bee932a` 执行 Stage B lv-kit 同步（generated=45，含 notice-kit host bridge `extractAppendIds` 修复）；记录 12.70 公共项（daily 分包、P2 四波/P3-0 契约、A5 夜间体检基线）。不改用户 Markdown、本地存储格式，不抬高预算阈值。

- **Zopfli 无损重压（PR #89）**：`scripts/repack-package.cjs` 引入 `@gfx/zopfli`（含 zlib best 回退），`package.zip` 1,562,615→1,513,242 B（−49,373 B，语义零变化），`bundle-budget.json` 的 `package.zip` 基线/硬上限按实测下调（本版不改阈值）。
- **Stage B 同步底座**：基于根仓 `origin/master@7bee932a` 执行 `sync-kit --emit-lock`，`generated=45`（新增 `public/lv-kit-compass-daily.js`；同步 `public/lv-kit-ai-hub.js`、`public/lv-kit-compass.js`、`public/lv-kit-compass-settings.js`、`core/lv-shared-slots.ts`、`lv-safe-mode.ts`、`lv-focus-trap.ts`、`lv-notice-kit.ts`、测试夹具与 lock；`plugin.json publish.resources` 38→39）；`scripts/check-package.cjs` required kitChunk 补 daily；新增 `tests/setup-kit-chunks.cjs` 并在 `tests/run-tests.cjs` 以 `--require` 预加载 daily。
- **实测体积（全量 build）**：dist gzip 1,047,286→1,054,664（+7,378）；`dist/index.js` 609,431 raw / 189,645 gzip；`package.zip` 1,513,242→1,520,764（+7,522，hard 1,543,507 内余量 22,743）；新增 `public/lv-kit-compass-daily.js` 47,518 raw / 17,056 gzip；未改预算阈值/pins/release-manifest/sidecar。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`（1966 tests）、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`pnpm test:ui`、`pnpm test:a11y`、`pnpm run test:ecosystem:reliability`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.70` tag CI Release 为准。
- **发行**：v2026.12.70（GitHub Release id `505191788`，published `2026-12-31T10:03:50Z`）Linux CI `package.zip` **1520753 B** / SHA-256 `d957e1387e1560b1c259174a87cdfbaa5dc11546803e6796996847601c28c15a`；`package.zip.sha256` 78 B asset digest `95f2f26fffacc4e6a4bbf715eee401b949d85ee1fc5ae26620513996f4ca2f58`、`release-provenance.json` 13127 B / SHA-256 `38797ebf0674bbf1ad74adaaee147fe5f80ac141d0c738493c0242a65e8ba338`。## [2026.12.69] — 2026-12-31

### 2026.12.69 · 主包路径 C 瘦身与 12.69 Stage B 同步（常用）
> 承接 v2026.12.68。本版为 2026.12.69 统一发版之常用仓：W5-B2 路径 C 将 `lv-ui-prefs` 下沉 `lv-ui-prefs.js` 异步分包并登记 `publish.resources`（index.js 619,238→604,727 B raw / 192,664→188,131 B gzip）；基于根仓 `d993d1eb` 执行 Stage B lv-kit 同步（generated=44，新增 `core/lv-shared-slots.ts` / `core/lv-runtime-v2.ts`）。不改用户 Markdown、预算 JSON 与本地存储格式（`package.zip` 预算基线按 lead 裁定 msg#23600 仅记录 Stage B 增量，Wave 5 后续 common 瘦身单跟进）。

- **W5-B2 路径 C 主包精简（PR #85）**：`src/index.ts` 将 `installLvUiPrefsRuntime` 改为 webpack 分包 `lv-ui-prefs` 按需 fire-and-forget 加载（无 DOM/失败安全降级），`plugin.json.publish.resources` 登记 `lv-ui-prefs.js`（37→38 项）；主包 raw 619,238→604,727 B、gzip 192,664→188,131 B。
- **Stage B 同步底座**：基于根仓 `origin/master@d993d1eb` 执行 `sync-kit --emit-lock`，`generated=44`（13 个文件：`core/lv-shared-slots.ts`、`core/lv-runtime-v2.ts` 新增入投影；跨目录相对 import 按落点重写并统一无扩展名投影；同步 `public/lv-kit-ai-hub.js`、bridge/kit/gate/router/secret-host/theme/ui-prefs、测试基线、lock 与 `.gitattributes`）。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.69` tag CI Release 为准。
- **发行**：v2026.12.69（GitHub Release id `504795783`，published `2026-12-31T02:10:12Z`）Linux CI `package.zip` **1562615 B** / SHA-256 `ea631b7d5532d4ef0f6e8ff2251ac557061d20c880cdb9af9e6ccd22c52ac395`；`package.zip.sha256` 78 B asset digest `3d135b3d75bce7f2451864a2bd224e3579d2dbf2a8c057c76087629d4c264960`、`release-provenance.json` 12856 B / asset digest `045a87bb77938e462003e874ffc66dae3c452ee290d97b8ab2b07ee670a10d68`。
## [2026.12.68] — 2026-12-31

### 2026.12.68 · 分包导出去全局泄漏、Doctor 结果卡片对比度与 Stage B 同步（常用）
> 承接 v2026.12.67。本版为 2026.12.68 统一发版之常用仓：8 个 lv-kit 分包外层 IIFE 去全局泄漏（消除 `__LV_KIT_CHUNK_EXPORT__` 全局污染）；修复 Doctor 结果卡片浅色主题对比度；同步 `lv-notice-kit` 顶栏哨兵改名；基于根仓 526bf5dc 执行 Stage B lv-kit 同步。不改用户 Markdown、预算 JSON 与本地存储格式。

- **W5-B3 P0 分包导出去全局泄漏（root #54）**：8 个 `public/lv-kit-*.js` 分包外层 IIFE 包裹 local 导出，消除 `__LV_KIT_CHUNK_EXPORT__` 全局泄漏，保留 `window.__LV_KIT_CHUNKS__` 与 Node `module.exports` 契约；compass 301,535 B / compass-settings 130,956 B。
- **Doctor 结果卡片对比度（root #53）**：浅色主题结果卡片状态 pill 改用语义 token（`--lv-lp-text-sub`/`--lv-lp-warn`/`--lv-b-danger`/`--lv-lp-success`），浅色对比度达标。
- **Stage B 同步底座**：基于根仓 `origin/master@526bf5dc` 执行 `sync-kit --emit-lock`，同步 8 个 `public/lv-kit-*.js`、`src/libs/lv-notice-kit.ts`（顶栏哨兵 `__LV_NONE__`→`lv-topbar-display-none`、`__LV_ABSENT__`→`lv-topbar-pinned-absent`）与 `.lv-kit.lock.json`。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.68` tag CI Release 为准。
- **发行**：v2026.12.68（GitHub Release id `504530677`，published `2026-12-30T21:18:14Z`）Linux CI `package.zip` **1556976 B** / SHA-256 `354bc18625e9fd7976e1bb205cf440d0cb7d7fc632d03c0ae6db304ab540002e`；`package.zip.sha256` 78 B asset digest `a6a25efdeff17cb549e81301f1630d427a271e30ed4a890f9abee1b5be90c1b8`、`release-provenance.json` 12603 B / asset digest `7ed3b2bd9d9e83341a035c02a3e8c4a207829808ee8639f9d055fdfa1ebf6ce0`。
## [2026.12.67] — 2026-12-31

### 2026.12.67 · 设置台无障碍、真实版本注入与微核注入去重（常用）
> 承接 v2026.12.66。本版为 2026.12.67 统一发版之常用仓：修复罗盘设置台与 Doctor 区无障碍问题；补全 Doctor/关于页真实版本显示；微核 runtime 注入改为 DOM/全局 Promise 单例；同步根仓 794fb398 Stage B lv-kit 与 12.67-A 微核产物。不改用户 Markdown、预算 JSON 与本地存储格式。

- **12.67-B 设置台 a11y（root #48）**：设置台对话框补无障碍名称；顶栏/工作台/块助手/Doctor 表单控件补可访问名称；明暗主题 accent/success/warn/danger/primary 按钮 token 调整到 WCAG AA；真实浏览器 axe 全设置 tab 36 场景 critical/serious=0。
- **12.67-A 真实版本与微核去重（root #50）**：Doctor/关于页读取 runtime Leader rank 与 shim Symbol 版本，显示真实 CalVer；wave4-canary-shim 使用 DOM `script#lv-kit-runtime-script` + 宿主 Promise 单例，8 插件并发仅 1 个 script；runtime 新 11,839 B。
- **Stage B 同步底座**：基于根仓 `origin/master@794fb398` 执行 `sync-kit --emit-lock`，同步 `public/lv-kit-compass.js`、`public/lv-kit-compass-settings.js`、`tests/ecosystem-reliability.test.cjs`、`.lv-kit.lock.json` 与 12.67-A runtime/shim/canary 产物及测试基线。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.67` tag CI Release 为准。
- **发行**：v2026.12.67（GitHub Release id `504387701`，published `2026-12-30T19:00:47Z`）Linux CI `package.zip` **1556996 B** / SHA-256 `bab18b04217946e2f7d849886b5f913ed4db6a10b6a6ab1be37c1e35a9a626ad`；`package.zip.sha256` 78 B asset digest `1acb018299abe7126ef9119c2c360663cd97642e9597f668813709f069b541c7`、`release-provenance.json` 12603 B / asset digest `96dd656b17779d3c5edfd10bf6344452ae63e8e78d52460cba754de4ac03608a`。
## [2026.12.66] — 2026-12-30

### 2026.12.66 · 罗盘设置 Doctor 闭环与 Stage B 同步（常用）
> 承接 v2026.12.65。本版为 2026.12.66 统一发版之常用仓：同步根仓 88387c20 Stage B lv-kit（罗盘设置 Doctor 8 仓 SLA 反馈闭环与移动端适配）。不改用户 Markdown、预算 JSON 与本地存储格式。

- **Wave 5 Stage B 同步底座**：基于根仓 `origin/master@88387c20` 执行 `sync-kit --emit-lock`，同步 `public/lv-kit-compass-settings.js` 与 `.lv-kit.lock.json`（T-W4-08 罗盘设置 Doctor 8 仓 SLA 反馈闭环与移动端适配）。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.66` tag CI Release 为准。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.66；README 仅最新 `v2026.12.66` 直显、`v2026.12.65` 及历史摘要并入唯一折叠区；本地构建与全量门禁结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.66` tag CI Release 为准。
- **发行**：v2026.12.66（GitHub Release id `504107909`，published `2026-12-30T15:13:20Z`）Linux CI `package.zip` **1555258 B** / SHA-256 `ee5e2a5284c88796d9b66f9383083888e640fc2810c1cd103fd8e6f8813b4791`；`package.zip.sha256` 78 B asset digest `fddd3fea39c6056c3144f3ffbbbba6c2892554881bba3a3d56a395907a66afff`、`release-provenance.json` 12603 B / asset digest `1c21c082545878ca487e10551884771591827185239f74a9bef2ed28680c1d44`。

## [2026.12.65] — 2026-12-30

### 2026.12.65 · README MCP 指南互链与 Stage B 同步（常用）
> 承接 v2026.12.64。本版为 2026.12.65 统一发版之常用仓：中英文 README 增加根仓 MCP 统一指南互链；同步根仓 11d555b8 Stage B lv-kit（罗盘动作坞恢复到插件磁贴上方）。不改用户 Markdown、预算 JSON 与本地存储格式。

- **README 文档互链（T-W4-04）**：中英文 README 增加小驴生态 MCP 接入与统一规范指南链接。
- **Wave 4 Stage B 同步底座**：基于根仓 `origin/master@11d555b8` 执行 `sync-kit --emit-lock`，同步 `public/lv-kit-compass.js` 与 `.lv-kit.lock.json`（罗盘快捷动作坞恢复到插件磁贴上方）。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.65` tag CI Release 为准。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.65；README 仅最新 `v2026.12.65` 直显、`v2026.12.64` 及历史摘要并入唯一折叠区；本地构建与全量门禁结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.65` tag CI Release 为准。
- **发行**：v2026.12.65（GitHub Release id `503818751`，published `2026-12-30T11:18:11Z`）Linux CI `package.zip` **1552509 B** / SHA-256 `e17a5843ecc42eb6aa12a231d374fdafb9a65986f111dcaeea511cdcab52a118`；`package.zip.sha256` 78 B asset digest `5ef51f24fd4b4046954951af32b4d23986e8b1eaf64c070d033b15b8d6f36548`、`release-provenance.json` 12603 B / asset digest `6a1f9c735d2230e9297c30f8ca00f85c274b1d387d43292fbc53e150195f9487`。

## [2026.12.64] — 2026-12-30

### 2026.12.64 · topic#203 移动端 44px 精调与 Stage B 同步（常用）
> 承接 v2026.12.62。本版为 2026.12.64 统一发版之常用仓：完成移动端 44px 审计次级胶囊精调（30px 视觉 + 透明 44px 热区）；同步根仓 30d1624d Stage B lv-kit（含 44px 精调）。不改用户 Markdown、预算 JSON 与本地存储格式。

- **移动端 44px 审计调优（topic#203 / 孙堃 msg#23143）**：词库分词按钮与筛选 chip、设置导航胶囊、变量快捷/多选选项胶囊、行内文字动作胶囊、抓取类型 chip 与悬浮窗分类 chip 收紧为 30px 视觉 + 透明 44px 触控热区（带边框胶囊实测热区 ≥44px）；词库/行距留足避免热区重叠；主按钮/输入/关闭/开关行保持 44px，桌面与既有行为不变。
- **Wave 4 Stage B 同步底座**：基于根仓 `origin/master@30d1624d`（lv-kit 44px PR #40）执行 `sync-kit --emit-lock`，同步 `public/lv-kit-compass*.js`、`src/libs/ui/lv-ui.css/ts` 与 42 项 lock/preflight 一致。
- **验证口径**：`pnpm check`、`pnpm run check:errors`、`pnpm run scan`、完整 `pnpm test`、`pnpm build`、`pnpm run check:budget`、`pnpm run check:package`、`pnpm run check:changelog`、`node scripts/check-redlines.mjs` 0 违规、bazaar preflight/bazaar-check 与 GH CI 结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.64` tag CI Release 为准。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.64；README 仅最新 `v2026.12.64` 直显、`v2026.12.62` 及历史摘要并入唯一折叠区；本地构建与全量门禁结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.64` tag CI Release 为准。

## [2026.12.62] — 2026-12-30

### 2026.12.62 · Wave 4 lv-doctor 诊断闭环、微核金丝雀与 Stage B 新底座（常用）
> 承接 v2026.12.61。本版为 2026.12.62 统一发版之常用仓：T-W4-08 全生态只读体检（Doctor）接入设置 → 健康体检区（一键复制脱敏诊断摘要 + 预填 Bug 反馈模板，0 Key / 0 正文）；T-W4-01 接入根仓微核 `lv-kit-runtime.js` 与 `lv-kit-shim` 金丝雀；同步 Wave 4 Stage B lv-kit 新底座（42 项 lock，含罗盘主区显示方式设置）、统一 CalVer `lastDay` 单调确定性 mtime 公式并完成 A0 投影对齐。不改用户 Markdown、预算 JSON 与本地存储格式。

- **T-W4-08 全生态只读体检（Doctor）**：新增 `src/model/doctor-diagnostics.ts` 白名单快照/脱敏导出/fail-closed 自检、`src/service/settings-helper.ts` 只读采集与设置健康体检区 Doctor 区块；新增「复制脱敏诊断摘要」「打开 Bug 反馈模板」双按钮与 `.github/ISSUE_TEMPLATE/bug_report.md`；0-Key/0-正文自检与 UI 契约测试。
- **T-W4-01 微核金丝雀**：`public/lv-kit-runtime.js` 原样静态输出并登记 `publish.resources`；启动按需注入 runtime、`onunload` 退任 `retire(epoch)`；缺失/异常静默降级轻壳，旧 `__LV_*` 全局只读穿透桥不新增/不覆盖旧键。
- **Wave 4 Stage B 与工具链收敛**：根仓 `440b5494` 执行 `sync-kit --emit-lock` 42 项（`lv-kit-compass.js` 300,102 B / `lv-kit-compass-settings.js` 121,535 B / `lv-kit-capture.js` 57,473 B）；`scripts/release-zip-mtime.cjs` 与 `webpack.config.js` 采用标准 CalVer `lastDay` 单调 mtime 公式（12:00Z 锚定 + 2 秒步进）；A0 投影与 lock 对齐。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.62；README 仅最新 `v2026.12.62` 直显、`v2026.12.61` 及历史摘要并入唯一折叠区；本地构建与全量门禁（check / check:errors / scan / test / build / check:budget / check:package / check:changelog / check-redlines / bazaar preflight / bazaar-check）结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.62` tag CI Release 为准。

- **发行**：v2026.12.62（GitHub Release id `503383854`，published `2026-12-30T03:40:20Z`）Linux CI `package.zip` **1552645 B** / SHA-256 `319c18188d8b4c35506211e6577612a372bc0cb090f788dd7be267dcc5593f59`；本地 Windows 快照 1552645 B / `ab104097230d7504661436abe1feb296fdf811053f3658195da78795689c97a1`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `6782d82c32370e42db0373e9f7fbc47f26a6fa661b01087e13341b3e9ca7bbde`、`release-provenance.json` 12603 B / asset digest `df59e1967846e8873b3b29f5145ed60b6f1fbfd319805189ef9d8ecd7c55dec1`。

- **发行**：v2026.12.64（GitHub Release id `503614276`，published `2026-12-30T08:10:13Z`）Linux CI `package.zip` **1552720 B** / SHA-256 `d38ad090b1ef84b38028d571eaf83bbee3dae2d9f9ff5ea054689cc377cb9164`；`package.zip.sha256` 78 B asset digest `c04bdcaf1a5402d89da75afff6f72b57c5eb4da98c3becbd7232efd3429e89e0`、`release-provenance.json` 12603 B / asset digest `ca2cc7ff73ea994e7661cfb07c2aa3d59d82ca7f0377c87fb45b766d1c9e689a`。

## [2026.12.61] — 2026-12-30

### 2026.12.61 · Wave 3 dialog 域拆分、Stage B 共享底座与确定性打包（常用）
> 承接 v2026.12.60。本版为 2026.12.61 统一发版之常用仓：将 `src/ui/dialog.ts` 巨石拆分为 dialog-domains 域模块并保持懒加载分包边界；剪贴板清理懒加载与库健康三态收口；替换为确定性 jszip 打包（`scripts/release-zip-mtime.cjs` + repack）；同步 Wave 3 Stage B lv-kit 42 项 lock、`check-redlines.mjs` 与 `important-baseline.json`。不改用户 Markdown、预算 JSON 与本地存储格式。

- **dialog 域拆分（T-W3-09）**：`src/ui/dialog.ts` 按职责拆到 `src/ui/dialog-domains/` 9 个模块（action-menu / category-tree / chrome-integrations / clipboard-tools / mini-mode / preview-pane / search-list / shared / runtime），既有 UI/快捷键/搜索行为由回归测试守门；剪贴板清理按需加载，库健康状态改为三态展示。
- **确定性打包与 Stage B（T-W3-03 / Stage B）**：新增 `scripts/release-zip-mtime.cjs`，`package.zip` 条目 mtime 按 `SOURCE_DATE_EPOCH` 或 CalVer 固定锚点，连续构建字节一致；同步 lv-kit 42 项 lock/code 原语、原样同步 `scripts/check-redlines.mjs` 与 `scripts/important-baseline.json`。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.61；README 仅最新 `v2026.12.61` 直显、`v2026.12.60` 及历史摘要并入唯一折叠区；本地构建与全量门禁（check:errors / scan / test / build / check:budget / check:package / check:changelog / check-redlines / bazaar preflight / bazaar-check）结果见 `docs/CURRENT-STATUS.md`；最终发行资产以 `v2026.12.61` tag CI Release 为准。

- **发行**：v2026.12.61（GitHub Release id `503123030`，published `2026-12-29T22:37:35Z`）Linux CI `package.zip` **1536955 B** / SHA-256 `75ad8c1d85eb5154f596331a78ec72208bcceaa23d2b5448e75f0b20f24c0342`；本地 Windows 快照 1536955 B / `48c62ff7b226128b7831ae16796f1ac3c3353f5a86fa7400bfa5f538201b38c9`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `b484cf1ed6b309173be02e8bd3680e2fe23aaa60b26e407a6a1b5e20b4615503`、`release-provenance.json` 12093 B / asset digest `6216883bdb093b359ac11c754fa7d5f78fbd3bd885a1a2e6d9d05303b39fcb51`。

## [2026.12.60] — 2026-12-29

### 2026.12.60 · Wave 2 热键收敛、共享底座与 IME 守卫统一（常用）
> 承接 v2026.12.57。本版为 2026.12.60 统一发版之常用仓：默认全局热键收敛为打开/保存当前块/快速捕获 3 个高频绑定，界面键帽提示从实际注册结果动态生成；笔记本模式空库打开库文档时直达「新建条目」；空/纯空白配置侧车按首次无配置处理；同步 lv-kit 2026.12.60 共享底座 36 项（6 个 core 原语）与 `check-redlines` 门禁；搜索/输入框 Enter 与空格统一接入共享 `isImeComposing`；清空英文词典残留中文并补齐 `CONTRIBUTING.md`。不改用户 Markdown、预算 JSON 与本地存储格式。

- **热键收敛与空库直达（PR #50）**：`src/model/command-hotkeys.ts` 与 `commands-setup.ts` 仅保留 `open`（`⌥⇧A`）/ `quickCapture`（`⌥⇧V`）/ `captureBlock`（`⌥⇧S`）3 个默认热键，UI 键帽提示统一由 `getCommandHotkeyLabel` 动态读取；`openLibraryDocument` 在空库笔记本模式下通过 `lvNotify.capsule` 提供「新建条目」动作按钮直达 `newManual()`；README 快捷键表与选区包裹说明同步收敛。
- **配置侧车与 i18n 收口（PR #50）**：`StorageManager` 将空串/纯空白 `config.json` 视为首次无配置（不再误报 `sidecarReadOnly`），非空非法载荷仍保持只读保护；`en.json` 4 处残留中文改为 `%s` 标签名占位并新增 `COMMON_TAG_NAME`；CI 增跑 `check:changelog`；新增 `CONTRIBUTING.md` 并补 `tests/commands-registration.test.cjs` 等回归。
- **共享底座与红线门禁（PR #51）**：Stage B `sync-kit` 36 项，新增 `src/libs/core/lv-sync-safe-persist.ts`、`lv-concurrency.ts`、`lv-storage-layers.ts`、`lv-ime.ts`、`lv-lunar.ts`、`lv-kernel-readonly.ts`；同步 lv-encrypted-notebook / lv-notice-kit 与共享 lv-kit 资产；4 个 GitHub Action 固定 SHA 并统一 `linux-zip-preflight.yml` Node 24 预检；接入 `scripts/check-redlines.mjs`；`plugin.json` 设 `disabledInPublish: true`、关键词补 `MCP`。
- **共享 IME 原语接入（PR #52 / T-W2-16）**：`src/service/search-modal.ts`、`src/ui/capture-dialog.ts`、`capture.ts`、`dialog.ts`、`discovery-dialog.ts`、`settings-dialog.ts`、`variable-form.ts`、`csv-tsv-wizard.ts` 等搜索/输入框的 Enter/空格守卫统一改为共享 `isImeComposing(e)`，替换旧 `isComposing || keyCode===229` 散写；同步 `tests/ime-input-guards.test.cjs` 等回归。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.60；README 仅最新版本直显、`v2026.12.57` 及历史摘要并入唯一折叠区；预算 JSON 上限与共享 kit 行为未改。
- **本地构建（2026-12-29）**：`dist/index.js` 608671 B（gzip 189731 B）、`dist/index.css` 497068 B、`dist/kernel.js` 31593 B、`dist/plugin.json` 3719 B（version 2026.12.60）；`package.zip` 1527806 B / SHA-256 `5d74a38090c48e372b9ad3fa8660e60d2ac7f1c2b777de5f5773a4b30df30155`（本地 Windows 快照留档；`package.zip.sha256` 保持 v2026.12.57 官方 sidecar 不动）；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 34 项齐全）。
- **本地验证（2026-12-29）**：`pnpm check` PASS；`pnpm run check:errors` PASS；`pnpm run scan` PASS；完整 `pnpm test` PASS（1947/1947）；`pnpm build` PASS；`check:budget` PASS；`check:package` PASS（45 条目根相对、版本 2026.12.60、CSS 零 `:has()`）；`check:changelog` PASS；`node scripts/check-redlines.mjs` 0 违规（baseline 18，audit 1）；`bazaar-release-preflight --tag v2026.12.60` `BAZAAR_PREFLIGHT_OK`（listed=2026.12.57，zip=1527806B）；devkit `bazaar-check` `BAZAAR_GATE_OK`（issues 0，entries 45）；`test:ui` / `test:a11y` 由 CI 复验。
- **验证与发布**：最终发行资产以 `v2026.12.60` tag CI Release 为准；发布后回写 `docs/CURRENT-STATUS.md` 与 sidecar。
- **发行**：v2026.12.60（GitHub Release id `502705583`，published `2026-12-29T16:47:40Z`）Linux CI `package.zip` **1527806 B** / SHA-256 `4696c0f5b0411df2a755c1b09f0b9f60d5ddf970187264c324fd58f073c8337e`；本地 Windows 快照 1527806 B / `5d74a38090c48e372b9ad3fa8660e60d2ac7f1c2b777de5f5773a4b30df30155`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `74e1798170ab7b4508ade6e5ba08237acbe65f975865d5c1580c95767c0d8324`、`release-provenance.json` 11826 B / asset digest `96e97b39376f133b9c023f192d377c20d7df2580d9d3d93cf65d87e14d33181a`。

## [2026.12.57] — 2026-12-29

### 2026.12.57 · Wave 1 三路懒分包、卸载零丢数与共享底座同步（常用）
> 承接 v2026.12.56。本版为 2026.12.57 统一发版之常用仓：拆分 `discovery` / `lexicon` / `omni` 懒分包并收口预算/展开/axe 门禁；`uninstall` 仅释放运行时、保留 `config.json` / `state.json`；同步 lv-kit 2026.12.57 与 `check-redlines` 门禁并补齐 Issue/PR 模板。不改用户 Markdown、预算上限与共享 kit 行为。

- **三路懒分包与预算收口（PR #45）**：webpack 新增 `discovery` / `lexicon` / `omni` 命名缓存组，产出 `discovery.js` / `lexicon.js` / `omni.js` 并登记 `plugin.json publish.resources`；入口按需动态加载，主入口 `dist/index.js` 由 700,604 B 降至 604,957 B（-95,647 B，预算上限未改）；移除根残留 `rel-024.zip` 与顶层过时 `hardMaxBytes`。
- **安全与边界收口（PR #45）**：HostBridge `dispose` 释放最后选区 Range 并取消待执行 rAF；片段展开增加 `maxDepth` 硬上限、输出上限截断与无碰撞位置替换；Espanso YAML 导入尺寸上限拒绝超大输入；`pnpm test:a11y` 接入 axe-core harness 并只允许 0 critical/serious；新增 `tests/w1-1257-common-wave1-hardening.test.cjs`。
- **卸载零丢数与模板（PR #46）**：`src/index.ts` 的 `uninstall()` 仅执行 `onunload()`，不再调用 `removeData` 删除 `config.json` / `state.json`；补齐 `.github/ISSUE_TEMPLATE/`（bug/feature/config）与 `PULL_REQUEST_TEMPLATE.md`；新增 `tests/w1-1257-common-uninstall-preserves-data.test.cjs`。
- **lv-kit 同步与红线门禁（PR #47）**：同步 `.lv-kit.lock.json`、`lv-encrypted-notebook`（共享 `sqlAll` / `sqlChunked` 显式 LIMIT ≤64 分页与加密本块归属 fail-closed）、`lv-ui` 清理与 `lv-kit-vault.js`，接入 `scripts/check-redlines.mjs` 并统一 linux-zip-preflight Node 24。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.57；README 仅最新版本直显、历史摘要并入唯一折叠区；预算 JSON 上限与共享 kit 行为未改。
- **本地构建（2026-12-29）**：`dist/index.js` 604957 B（gzip 187762 B）、`dist/index.css` 497068 B、`dist/kernel.js` 31593 B；`package.zip` 1528522 B / SHA-256 `3c7d4c1ca3341d413e76b0383013d703fc87e80b78d517ec1067991345e01f1a`（本地 Windows 快照留档）；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 34 项齐全）。
- **本地验证（2026-12-29）**：`pnpm check` PASS；完整 `pnpm test` PASS（1939/1939）；`pnpm build` PASS；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 34 项齐全）；`check:package` PASS（45 条目根相对、版本 2026.12.57、CSS 零 `:has()`）；`check:changelog` PASS；`node scripts/check-redlines.mjs` 0 违规；`bazaar-release-preflight --tag v2026.12.57` `BAZAAR_PREFLIGHT_OK`（listed=2026.12.56，zip=1528522B）；devkit `bazaar-check` `BAZAAR_GATE_OK`（issues 0，entries 45）。
- **发布口径**：最终发行资产以 `v2026.12.57` tag CI Release 为准；发布后回写 `docs/CURRENT-STATUS.md` 与 sidecar。
- **发行**：v2026.12.57（GitHub Release id `502146093`，published `2026-12-29T09:26:32Z`）Linux CI `package.zip` **1528522 B** / SHA-256 `5e1dd7bd1498960c6d14925b2890e77379b636d914b68449b1477b5f30462e93`；本地 Windows 快照 1528522 B / `3c7d4c1ca3341d413e76b0383013d703fc87e80b78d517ec1067991345e01f1a`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `c8806d28950b849a6d29980bded7adf4efd2e7be5875258d71123f4907e1f519`、`release-provenance.json` 11826 B / asset digest `bb3bd841ca8636f5550cd4ee12dad0cf766d2cc01eed514c622f7d417be0d6eb`。

## [2026.12.56] — 2026-12-29

### 2026.12.56 · 桌面内容库面板嵌入/引用按钮可访问名称修复 AXE-CT-01（常用）
> 承接 v2026.12.52。本版为 v2026.12.56 统一发版之常用仓：桌面内容库面板 `data-xlc-pane-act="embed"`（可见「插入嵌入块」）与 `data-xlc-pane-act="ref"`（可见「插入引用」）按钮补 `aria-label` 并使其以可见文案开头，修复 2 处 serious `label-content-name-mismatch`；复用既有 i18n key 与既有 title 说明。不改用户 Markdown、预算 JSON、测试门禁与共享 kit。

- **AXE-CT-01 嵌入/引用按钮可访问名称（PR #42）**：`src/ui/dialog.ts` 两个按钮 `aria-label` 改为 `` `${按钮.textContent}: ${按钮.title}` ``，以可见文案 `⊞ 插入嵌入块` / `＋ 插入引用` 开头，保留原说明（title 提示不变）；不新增功能、不引入新裸中文。
- **回归守门**：`tests/a11y-common-styles.test.cjs` 新增定向静态断言（可见文案来自现有 i18n、`aria-label` 以 `textContent` 开头、禁止回退为仅 title）。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.56；README 仅最新版本直显、历史摘要并入唯一折叠区；预算 JSON 与共享 kit 未改。

- **本地构建（2026-12-29）**：`dist/index.js` 700604 B（gzip 216801 B）、`dist/index.css` 497073 B；`package.zip` 1523417 B / SHA-256 `0eddfe7731d9982631c3c2f3b3000f2289a46cc363cffb44c1317a0f13d90021`（本地快照留档；`package.zip.sha256` 已回填本地真值）；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 31 项齐全）。
- **发行**：v2026.12.56（GitHub Release id `501754830`，published `2026-12-29T02:17:03Z`）Linux CI `package.zip` **1523417 B** / SHA-256 `54412a0bad2e4f6768436d0f6ae34f1baa3be0ed1f887b49e6b0e73fe8b07d1c`；本地 Windows 快照 1523417 B / `0eddfe7731d9982631c3c2f3b3000f2289a46cc363cffb44c1317a0f13d90021`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `e59a66cbfa79eb66e53c1fd31e73b434ce1e93466ecf80c34bf93a2e0ad05898`、`release-provenance.json` 11093 B / asset digest `edac7845fb18412a7379245fd8c110bd81a14705b49411e14bea6ccdef8cf932`。

## [2026.12.52] — 2026-12-28

### 2026.12.52 · 全库 tag:/cat: 过滤、lv_common 只读内核 MCP 与依赖升级（常用）
> 承接 v2026.12.51。本版为 v2026.12.52 统一发版之常用仓：补全全库检索 `tag:/#标签/cat:` 后过滤；新增只读 `lv_common` 内核 MCP（元数据 only、越界/加密/关闭本 fail-closed）；合入 npm minor/patch、Actions 与 siyuan 1.2.9→1.3.0 开发依赖升级。不改用户 Markdown、预算 JSON 与测试门禁。

- **X-01 全库 tag:/cat: 过滤**：all-notes 检索 `tag:`/`#标签` 按块 `tag` 字段（含正文成对 `#标签#` 回退）层级匹配；`cat:` 按 hPath 目录/末级分类匹配；无标签数据安全返回空；默认检索行为不变。
- **lv_common 只读内核 MCP**：新增只读 `stats` / `list_items` / `search_items` / `get_item`，仅返回元数据（标题/别名/简码/标签/分类/变量数量/来源 ID），不返回正文/摘要/变量值/URL/剪贴板/密钥；库范围 + 笔记本访问守卫 fail-closed；`kernel.js` 随 `package.zip` 发布（不写入 `publish.resources`）。
- **依赖维护**：合并 Dependabot Actions 工作流、npm minor/patch 与 siyuan 1.2.9→1.3.0 开发依赖升级；无 major 破坏、预算与门禁未调整。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.52；README 仅最新版本直显、v2026.12.51 移入唯一历史折叠区；隔离 SiYuan 3.9.1 `/mcp` E2E 全通过。

- **本地构建（2026-12-28）**：`dist/index.js` 700604 B（gzip 216801 B）、`dist/index.css` 497073 B；`package.zip` 1523319 B / SHA-256 `79238f4381e76e45b6276626bd6f3658e52876a37ae4d9d246e76261e11a875c`（本地快照留档；`package.zip.sha256` 已回填本地真值）；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 31 项齐全）。
- **发行**：v2026.12.52（GitHub Release id `500409397`，published `2026-12-28T05:44:52Z`）Linux CI `package.zip` **1523319 B** / SHA-256 `cd4a9a0b3b8aea8d6f7ea5ca96f95f860a95a6f3d4c1acc2d61a8ae32f2143aa`；本地 Windows 快照 1523319 B / `79238f4381e76e45b6276626bd6f3658e52876a37ae4d9d246e76261e11a875c`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `248badc26c25afb3acfbc98a8738b2e7253e7ec9f5546a84602dd12a391bbb22`、`release-provenance.json` 11093 B / asset digest `e2b656552a65ecdab337a5778031200292dfb1ae2538949ec8ef438a51c57abe`。

## [2026.12.51] — 2026-12-28

### 2026.12.51 · 移动端弹窗/采集体验修复与共享 lv-kit 加固同步（常用）
> 承接 v2026.12.50。本版为 v2026.12.51 统一发版之常用仓：补齐移动/粗指针弹窗自动聚焦守卫与词库提示条底部安全区/单行省略，修复捕获弹窗移动端双倍底部安全区与折叠栏文字折行裁切；同步共享 lv-kit 加固投影（PR #10）。不改用户 Markdown、预算 JSON 与测试门禁。

- **移动端弹窗与词库提示**：移动/粗指针下弹窗初始焦点不再落到输入框；词库提示条底部安全区单行省略，父容器不重复叠加安全区；回执触控目标与对比度收口。
- **捕获弹窗走查返修**：移动底部安全区仅由外层宿主单点消费；折叠栏改为单行省略（`height: auto; line-height: 1.4`）并调整移动端间距，390×844 下完整位于粘底操作栏上方。
- **共享 lv-kit 加固同步**：`lv-kernel-mcp.ts` / `lv-ui.ts` 与 `.lv-kit.lock.json` 同步根仓 PR #10 投影。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.51；README 仅最新版本直显、v2026.12.50 移入唯一历史折叠区；`pnpm check`、`pnpm test`、`pnpm build`、`pnpm check:budget`、`pnpm check:package`、`pnpm check:changelog`、`r301-dialog-version-alignment` 与集市 `bazaar-check` 通过；预算 JSON 未改。

- **本地构建（2026-12-28）**：`dist/index.js` 699459 B、`dist/index.css` 497073 B；`package.zip` 1509908 B / SHA-256 `fbafb8660306f761a87a1b5b533f1b474197cf76149c77c7e3660fe26ff39ff6`（本地 Windows 快照留档；发行校验以 Release 实际资产为准）；`check:budget` PASS（3 产物预算内、0 数字匿名 chunk、`publish.resources` 31 项齐全）。
- **发行**：v2026.12.51（GitHub Release id `500171802`，published `2026-12-28T00:35:08Z`）Linux CI `package.zip` **1509908 B** / SHA-256 `e6ef0296701ca5fad01249e77abadd19bb1ebf95c758db214508ba24218a40c5`；本地 Windows 快照 1509908 B / `fbafb8660306f761a87a1b5b533f1b474197cf76149c77c7e3660fe26ff39ff6`（字节数相同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `f96a05763ea986ee4c5258020bfc84141b9d29b16e30270e0e20c3471c85ad45`、`release-provenance.json` 10850 B / asset digest `c78fd3d416be6950640eb8c18e3752effeecfe5bde7e87a231b38d428d1a2235`。

## [2026.12.50] — 2026-12-27

### 2026.12.50 · X-04 分号行内简码与冒号前缀双向隔离、裸中文 5→0（常用）
> 承接 v2026.12.48。本版为 v2026.12.50 统一发版之常用仓：新增 `;` / 全角 `；` 行内简码，兼容变量表单并实现 `:` / `;` 前缀双向隔离（显式简码前缀只按带前缀整词匹配，避免 `;meet` 与 `:meet` 串台打平）；补齐 i18n 兜底文案并清零剩余 5 处裸中文；不改用户 Markdown、预算 JSON 与共享 kit。

- **X-04 行内简码与变量表单**：`;code` 与全角 `；code` 均可触发简码展开，带变量表单时正常求值并回填。
- **冒号/分号前缀隔离**：显式 `:` 前缀只匹配冒号简码/查询，`;` / `；` 前缀只匹配分号简码/查询，不再回退裸 token 造成串台打平。
- **i18n 兜底文案与裸中文清零**：兜底回执改走中英文 i18n 键（缺词安全回落），剩余 5 处裸中文清零（5→0）。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.50；README 仅最新版本直显、v2026.12.48 移入唯一历史折叠区，中英对齐；`pnpm check`、`pnpm test`、`pnpm build`、`pnpm check:budget`、`pnpm check:package`、`pnpm check:changelog`、`pnpm check:errors`、`pnpm check:ui`、`pnpm check:viewport`、`pnpm check:i18n-literals`、`pnpm scan`、`pnpm test:ecosystem:reliability` 通过；预算 JSON 未改。

- **本地构建（2026-12-27）**：`dist/index.js` 699392 B（gzip 216417 B）、`dist/index.css` 534229 B；`package.zip` 1509177 B / SHA-256 `6d83c6ab1316f393d78f78cec8df94d80c11ff7942d982340c611bd179032bf8`（本地快照留档；`package.zip.sha256` 已回填本地真值）；`check:budget` PASS（dist/index.css 534229 B 接近棘轮上限 535265 B，仍在预算内；package.zip 1509177 B ≤ 棘轮上限）。
- **发行**：v2026.12.50（GitHub Release id `499502940`，published `2026-12-27T12:00:07Z`）Linux CI `package.zip` **1509072 B** / SHA-256 `20512ce1b723d3bb5c5b9731be7b840dffe06385ba6310a189a8ff950deffa8e`；本地 Windows 快照 1509177 B / `6d83c6ab1316f393d78f78cec8df94d80c11ff7942d982340c611bd179032bf8`（字节不同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `90ad49da7d9ff740e2ceba4ac000a785716f3e63f9973601cf7522560909b0c3`、`release-provenance.json` 10850 B / asset digest `9495f553c50de6021ea24f6af0d67af496a386b42a87a4580760308f2c7b2f7b`。

## [2026.12.48] — 2026-12-27

### 2026.12.48 · UI 现代化试点与 T0 实拍小修、共享 lv-kit T0 同步（常用）
> 承接 v2026.12.43。本版为 v2026.12.48 统一发版之常用仓：完成 UI 现代化缩范围试点（级联等价去重、单一操作主色、图标线性防护与重模糊收敛）与 T0 实拍小修（移动端剪贴板提示不再挤压、旧表面对比度收口），并同步 lv-kit T0（document 实时 getDoc 瘦身约 3KB、新增 lv-kernel-mcp 封装，lock 30 项，sourceCommit 保持 `2397956b…`）；不改用户 Markdown、预算 JSON 与测试门禁。

- **UI 现代化 P0/P1**：等价重复级联去重、统一操作主色为单一语义令牌；图标线性防护与重模糊收敛，保留外壳玻璃与 reduced-motion。
- **T0 实拍小修**：移动端剪贴板提示两行不再被挤压，旧表面对比度收口。
- **共享 lv-kit T0**：`lv-notice-kit.ts` 实时 `getDoc()` 瘦身投影与 `lv-kernel-mcp.ts` 封装同步完成，`.lv-kit.lock.json` generated 29→30。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量同步 2026.12.48；README 仅最新版本直显、v2026.12.43 移入唯一历史折叠区，中英对齐；`pnpm check`、`pnpm test`、`pnpm build`、`pnpm check:package`、`pnpm check:budget`、`pnpm check:changelog` 通过；预算 JSON 未改。

- **本地构建（2026-12-27）**：`dist/index.js` 698683 B（gzip 216193 B）、`dist/index.css` 534229 B；`package.zip` 1508659 B / SHA-256 `4b3197698a6dde51ec1fa458310531a57cb3bb83dbd52b08a61f6cd2921d6e67`（本地快照留档；`package.zip.sha256` 已回填本地真值）；`check:budget` PASS（dist/index.css 534229 B 接近棘轮上限 535265 B，仍在预算内）。
- **发行**：v2026.12.48（GitHub Release id `499215387`，published `2026-12-27T05:34:21Z`）Linux CI `package.zip` **1508550 B** / SHA-256 `b280597b3663141173a5e4231dc6878fda24dc0fa1d346e99648790e02cbca39`；本地 Windows 快照 1508659 B / `4b3197698a6dde51ec1fa458310531a57cb3bb83dbd52b08a61f6cd2921d6e67`（字节不同、散列不同，内容等价，以 Release 为准）；`package.zip.sha256` 78 B asset digest `7b8d14f66fd96557c956d9873f06848e5e95d0201c1370f6078c9952682ffa48`、`release-provenance.json` 10850 B / asset digest `d49f1470f3e152d4192e58de2576fb5b557bfa924ef053afebc25ec68e68aea8`。

## [2026.12.43] — 2026-12-25

### 2026.12.43 · 第一波核心流程打磨：分类树全库真计数、未分类视图、折叠持久化、筛选工具与桌面加载更多（常用）
> 承接 v2026.12.42。本版为 2026.12.43 第一波核心流程打磨之常用仓：分类树显示全库真计数与未分类视图、折叠状态持久化、筛选工具（搜索/收藏/最近）与桌面加载更多；不改行为语义边界的光标/搜索基础、用户 Markdown、预算 JSON、测试门禁与共享 kit。

- **分类树与视图**：`src/ui/category-tree-controls.ts` / `src/ui/dialog.ts` 全库真计数、未分类节点可筛选、分类折叠状态持久化到本地偏好。
- **筛选与加载**：`src/model/search.ts` / `src/service/search-coordinator.ts` 增加筛选工具与桌面加载更多，结果计数与筛选态保持一致。
- **回归测试**：新增 `tests/12343-wave1-common.test.cjs` 覆盖全库真计数、未分类视图、折叠持久化、筛选工具与桌面加载更多。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量升至 2026.12.43；README、CHANGELOG 与 `docs/CURRENT-STATUS.md` 同步本版口径；`pnpm check`、全量 `pnpm test`、`pnpm build`、`pnpm check:package`、`pnpm check:budget`、`pnpm check:changelog` 结果见 `docs/CURRENT-STATUS.md`。
- **本地构建（2026-12-25）**：`dist/index.js` 701733 B（gzip 216255 B）、`dist/index.css` 534257 B；`package.zip` 1508465 B / SHA-256 `c1bf53d7b3a513cd2f6f251506fac923e4ead964629d5d39d624da5e00f2640c`（本地快照留档；`package.zip.sha256` 已回填本地真值）；`check:budget` PASS（raw 棘轮余 6878 B）。
- **发行**：v2026.12.43（GitHub Release id `496884697`，published `2026-12-25T03:24:09Z`）Linux CI `package.zip` **1508465 B** / SHA-256 `792bef3eab33a61a1c676bd7218c6b27b5b47ba7506c6f73878f9d7fd4c20438`；本地 Windows 快照 1508465 B / `c1bf53d7…`（字节一致、散列不同，以 Release 资产为准）；`package.zip.sha256` 78 B asset digest `fb942066…`、`release-provenance.json` 10850 B / asset digest `0f819e17…`。

## [2026.12.42] — 2026-12-25

### 2026.12.42 · 维护补丁（8 仓统一）：维护性版本同步，无功能改动（常用）
> 承接 v2026.12.41。本版为 2026.12.42 维护补丁（8 仓统一）之常用仓：维护性版本同步，无功能改动；同步版本号与发布文档基线，不改行为、用户 Markdown、预算 JSON、测试门禁与共享 kit。

- **版本同步**：`package.json` / `plugin.json` / `src/constants.ts` 与相关测试字面量升至 2026.12.42；README、CHANGELOG 与 `docs/CURRENT-STATUS.md` 同步本版口径。
- **范围边界**：无用户功能与交互改动；不改预算 JSON、门禁脚本与共享 kit。
- **文档与验证**：`pnpm check`、全量 `pnpm test`、`pnpm build`、`pnpm check:package`、`pnpm check:budget`、`pnpm check:changelog` 通过；README 仅最新 v2026.12.42 直显、v2026.12.41 移入唯一历史折叠区，中英对齐。
- **发行**：v2026.12.42（GitHub Release id `496753456`，published 2026-12-25T00:18:35Z）Linux CI `package.zip` **1500904 B** / SHA-256 `c9844638e109b4cb6eb3a2066e7c8c4afd192b1688f49bb3dc52538773a92671`；本地 Windows 快照 1500904 B / `44798788…`（字节一致、散列不同，以 Release 资产为准）；`package.zip.sha256` 78 B asset digest `a66c8f2f…`、`release-provenance.json` 10577 B / asset digest `7c4e5275…`。

## [2026.12.41] — 2026-12-25

### 2026.12.41 · 预算瘦身：初始库文档模板懒加载分包，恢复主入口余量（常用）
> 承接 v2026.12.40。本版为 2026.12.41 Wave1 预算瘦身之常用仓：将仅在首次创建库文档时使用的初始文档模板（新手指南与大文本）从主包拆为 `initial-doc.js` 动态分包，按需 `import()` 加载；主入口 raw 708,021→700,728 B、gzip 219,264→215,961 B（ratchet 708,611 余 7,883 B）；不改行为、预算 JSON、测试门禁与共享 kit。

- **初始文档懒加载**：`src/service/library.ts` 去掉对 `service/initial-doc.ts` 的静态 import，`createLibraryDoc` 的 `seedInitialDoc` 分支内按需加载 `initial-doc.js`；非 seed 创建路径与既有缓存/失败回执语义不变。
- **分包登记与预算**：`plugin.json.publish.resources` 登记 `initial-doc.js`（30 项）；主入口还原为既有打包面，未改 `bundle-budget.json`、预算棘轮与测试门禁。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与测试字面量同步 2026.12.41；`pnpm check`、全量 `pnpm test`（1906/1906）、`pnpm build`、`pnpm check:package`、`pnpm check:budget` 通过；README 仅最新 v2026.12.41 直显、旧版摘要并入唯一历史折叠区，中英对齐。
- **发行**：v2026.12.41（GitHub Release id `496457503`，published 2026-12-24T18:10:18Z）Linux CI `package.zip` **1501273 B** / SHA-256 `d594fe0cb31f55317669f57a43474e611060554c959c861c5cd713a7606b5073`；本地 Windows 快照 1501273 B / `06ebba5a…`（字节一致、散列不同，以 Release 资产为准）；`package.zip.sha256` 78 B asset digest `0aef50f4…`。

## [2026.12.40] — 2026-12-24

### 2026.12.40 · 全插件 UI 细节优化专项：常用 P1（热力格 roving、同步比对移动卡片、浮窗密度与触控、动效/视口收尾）
> 承接上一版。本版为 2026.12.40 UI 细节优化专项之常用仓 P1：消除 30 天热力格 30 个死焦点，改单停靠点 roving 键盘；多源同步比对弹窗在 ≤640px 改卡片行并放大搜索框至 44px/16px；置顶悬浮窗桌面密度收紧、移动/粗指针触控热区 ≥44px；清理 `transition: all` 与 100vh 回退并用 transition mixin 抵消 CSS 预算增量；不改用户 Markdown、预算 JSON、测试门禁与共享 kit。

- **热力格键盘可达**：近 30 天资产复用热力格改 `role=list/listitem`，整组仅 1 个 Tab 停靠点（末格），方向键/Home/End 移动焦点并同步 `tabindex`，保留 aria-label 与可见焦点环。
- **同步比对移动端**：≤640px 启用卡片行（隐藏表头、由表头运行时回填 `data-label`，标题/状态/字段徽标/动作上下排列，零横向滚动），搜索框覆盖为 44px/16px 全宽；桌面表格与策略控件保持原有布局。
- **置顶悬浮窗密度与触控**：桌面分类 chip 28px、箭头 28px、复制/图标按钮 30px、字号 12.5-13px、圆角统一 8/10px；≤640px 或粗指针下主要操作 ≥44px、搜索输入 44px/16px、列表行高 ≥48px。
- **样式卫生与预算**：3 处 `transition: all` 改显式属性列表；核实并补齐 `100dvh` 的 `100vh` 回退；将 20 处重复卡片 transition 声明收敛为等价的 `@mixin xlc-transition-card`，在不改预算 JSON 的前提下守住产物预算。
- **文档与验证**：`package.json` / `plugin.json` / `src/constants.ts` 与测试字面量同步 2026.12.40；README 仅最新 v2026.12.40 直显、旧版摘要并入唯一历史折叠区，中英对齐；预算 JSON 与共享 kit 未改。

## [2026.12.39] — 2026-12-24

### 2026.12.39 · 英文主路径补齐、搜索本地先出与筛选态徽标匹配计数（常用）
> 承接上一版。本版为 2026.12.39 体验二包，无共享底座代码变更：英文界面主路径补齐（菜单/设置/捕获/空态等）；搜索本地结果先显示，外部来源并行且约 1 秒内自动补入、超时静默收尾，连续输入旧结果不覆盖；筛选时侧栏徽标不再归零，列表头显示「匹配 N / 共 M」；不改用户 Markdown、预算 JSON 与共享 kit。

- **英文主路径补齐**：菜单、设置、捕获与空态等主路径英文文案补齐，中英 i18n 键对齐。
- **搜索本地先出与外部并行**：本地命中先显示，外部来源并行请求并在约 1 秒内自动补入；超时静默收尾，连续输入时旧结果不覆盖新输入。
- **筛选态徽标与匹配计数**：启用筛选时侧栏徽标不再归零，列表头展示「匹配 N / 共 M」。
- **文档与验证**：`src/constants.ts` 与相关测试字面量同步 2026.12.39；README 仅最新 v2026.12.39 直显、v2026.12.38 移入唯一历史折叠区，中英对齐；预算 JSON 未改。

## [2026.12.38] — 2026-12-24

### 2026.12.38 · 体验首包：清空确认、收藏术语/行内 ☆、空态与错误重试、词库筛选空态（常用）
> 承接上一版。本版为 2026.12.38 体验首包打磨，无共享底座代码变更：清空暂存/队列前统一危险确认，收藏术语统一并补行内 ☆/Alt+F 提示，零结果/收藏空态收口与加载错误重试，个人词库筛选无命中可一键清除；不改用户 Markdown、预算 JSON 与共享 kit。

- **防误触**：剪贴板历史条「清空暂存」与连续取用队列「清空」统一走危险确认框（初始焦点在取消），取消不丢数据；不再一键清空全部暂存。
- **收藏与术语统一**：导航/标题/空态/菜单统一使用「收藏 / 新建常用 / 收藏常用（一键直达）」；条目行新增 ☆ 收藏开关（同步 `aria-pressed` 与行状态）、「更多」菜单收藏动作、Alt+F 键帽提示与底部提示；空态指引与实际按钮一致。
- **空态与错误反馈**：零结果（搜索/筛选/收藏/最近/剪贴板等）统一进入 solo 空态，隐藏死预览栏与禁用底栏；加载失败展示错误说明与主按钮「重试」，点击重新检索；个人词库区分整库为空与筛选无命中，后者提供「清除筛选」一键恢复列表。
- **文档与验证**：`src/constants.ts` 与测试夹具版本字面量同步 2026.12.38；README 仅最新 v2026.12.38 直显、v2026.12.37 移入唯一 `<details>` 并清理残留空标签，中英对齐；预算 JSON 未改。

## [2026.12.37] — 2026-12-23

### 2026.12.37 · 共享安全修复、WP-11 legacy 清零与发布工作流同构（常用）
> 承接上一版。八仓统一 CalVer `2026.12.37` 发版：同步 AI 安全修复 4 条、WP-11 legacy 分包全清零（ai-hub / compass-settings / compass-dock / compass 主包由 TS 确定性重建）、B-01 capture 安全修复与 focus-trap 修复，并将 `release.yml` 切到组织 reusable-plugin-release 模板；不改用户 Markdown、预算 JSON 与既有英文键语义。

- **AI 安全修复（4 条）**：P2-4 所有显式/共享 API Key 必须通过已授权 source 白名单（移除私有 Key 绕过）；P2-5 模型原始响应不进错误文案，错误脱敏 Bearer/sk-/手机号/邮箱/身份证/URL query；P2-6 AI 等待浮层每实例唯一 id、只清自身栈层，并发不互拆；P2-7 浮层焦点记录→初始焦点→Tab 焦点陷阱→关闭恢复（`lv-kit-ai-hub` 重建）。
- **WP-11 legacy 全清零**：8 个 legacy 分包全部由 TS 重建；本仓同步 `public/lv-kit-*.js` 与 `.lv-kit.lock.json`（`legacyPatches: []`）；compass 主包对齐 B-02 toast 只隐藏不代点并修复 C-08 的 51 处多余右括号，恢复边框/背景/阴影声明。
- **capture / focus-trap**：B-01 `lv-kit-capture` 的 title/data-doc-id HTML 转义与上传扩展名白名单清洗；`mountPortalOverlay` 用 `parentNode` 判重，避免无 parentElement DOM 重复挂载，ai-hub 同步重建。
- **发布工程与文档**：`release.yml` 迁移到 reusable-plugin-release 模板，Linux preflight 与 caller Node 24 对齐；README 仅最新 v2026.12.37 直显、v2026.12.36 移入唯一 `<details>`，中英对齐；`src/constants.ts` 与相关契约/测试字面量同步 2026.12.37；预算 JSON 未改。

## [2026.12.36] — 2026-12-22

### 2026.12.36 · 共享底座批次 0 安全热修与发布门禁（常用）
> 承接 `2026.12.34`。八仓统一 CalVer `2026.12.36` 发版：同步共享底座批次 0 安全热修（vault / reconcile / 块助手 / 罗盘 / AI / 通知中心）与发布门禁收口；不改用户 Markdown、预算 JSON 与既有英文键语义。

- **备份与容灾（vault）**：兼容 2026↔2027 跨年联合备份；分片读错 fail-closed 不再清空整月，多行/坏行隔离 quarantine；备份/恢复文案诚实说明无损；危险确认框 fail-closed。
- **对账清理（reconcile）**：日志目录空壳清理去掉 300 篇截断，≤250 篇分批核验，删除前逐篇严格空壳复验；SQL 异常 fail-closed。
- **块助手 / 罗盘 / AI**：块助手全链路 3.9 加密本写入 fail-closed/只读/保留属性/排版回滚；罗盘确认/输入框 z-index fallback 1350、Enter 仅输入/确认提交；AI 官方 ID 精确白名单、缓存源隔离、secret 写入 fail-closed、Tier2 Key allowedHosts 绑定、URL/私网/重定向/路径穿越校验；ai-hub 外链仅 http(s)、公共池 `expectedOrigin` 绑定实际外发；修复外部 channel 相对路径与 router fallback 反斜杠回归。
- **通知中心**：思源官方/第三方 `#message` 右上角 snackbar 保留原样显示，小驴通知中心静默归档（不隐藏原生、不替代胶囊）；error/升级未读，思源筛选纳入官方/升级/错误；第三方提醒弹窗仅在回执可见时收拢。
- **门禁与验证**：根仓 CI 夹具修复 + 负向反证；`release-gate` 常用预算口径按 files-schema `hardBytes`/棘轮修复；i18n 基线纯向下刷新；共享 kit 全量回归 629 pass / 0 fail / 1 skip（既有 skip）；本仓同步 `lv-kit-*` 与 `src/libs/lv-*`、README 规范梳理（仅最新直显 / 历史合并单 details），预算 JSON 未改。

## [2026.12.34] — 2026-12-21

### 2026.12.34 · WP2 对比度收口与 i18n 字面量基线门禁（常用）
> 承接 `2026.12.33`。本版完成两项质量债收口：WP2 浅色文本/语义色对比度提升（light 文本 token 同色相最小加深、lilac/accent 专用文本令牌、深色统计卡数值改 mint），以及 WP4 i18n 中文字面量扫描与只降不增基线门禁（基线 3647→3627，`dialog.ts` 20 处用户可见文案迁移到 16 个 `gm.*` 双语键）；不改用户 Markdown、共享 kit、既有英文键语义与预算 JSON。

- **WP2 对比度（topic#158）**：`tokens-r187.scss` / `index.scss` 将 light 文本 token 加深至 AA 最低必要值（暗色/Graphite Mist 显式值不动），`data-accent` / `success` 在浅底 ≥4.5:1、`tok-comment` 在代码块浅底 ≥4.5:1、bento 芒果数值在 `mango-soft` 合成底 ≥4.5:1；深色统计卡数值改用 mint 令牌，浅/暗深底均 ≥4.5:1；新增 `tests/topic158-common-contrast.test.cjs`（5 项）并同步 `r384` 契约测试。
- **WP4 i18n 字面量扫描与基线门禁（topic#158）**：新增零依赖 `scripts/check-i18n-literals.cjs`（自实现 TS/JS 词法扫描，扫 `src/ui`、`src/service`、`src/index.ts` 中含汉字字符串/模板字面量；排除注释、`console.*` 实参日志、完整 URL、纯符号/非汉字、正则与测试/共享 kit/模型/内核；按文件计数并对 `tests/fixtures/i18n-literals-baseline.json` 只降不增，超基线即失败）；新增 `tests/i18n-literals.test.cjs`（3 项契约）与 `pnpm run check:i18n-literals`，口径/豁免/基线维护写入 `docs/i18n-literals.md`。
- **i18n 迁移小批**：`src/ui/dialog.ts` 20 处用户可见字面量接入 `this.deps.t("gm.*")`；`src/i18n/zh-CN.json` / `en.json` 各新增 16 个 `gm.*` 键（1020→1036，键集/占位符一致，已有键不改）；修复前 3647→修复后基线 **3627**（`dialog.ts` 1103→1083）。
- **验证**：`pnpm check`、全量 `pnpm test`（1900/1900）、`pnpm build`、`check:budget`、`check:package`、`check:changelog`、`check:ui`、`check:viewport`、`scan`、`check:i18n-literals`、`r301` / `r384` / `topic158-common-contrast` / i18n 门禁均通过；预算实测见 `docs/CURRENT-STATUS.md` 本轮构建回填。

## [2026.12.33] — 2026-12-20

### 2026.12.33 · 移动端空间与密度规范 v1 第二批（常用）
> 承接 `2026.12.32`。本版落地移动端空间与密度规范 v1 第二批（小驴常用），仅 ≤640px 手机分支生效：顶栏 57→48px 与主按钮视觉 34/热区 44、搜索与历史条 46→44px（历史胶囊/清空视觉 32 + 单行横滚）、剪贴板列表头 44→32px、行高 59→48px、操作按钮视觉 32 + 真实 44px 伪元素热区、首条清单 y551→497px；深色/320×568/130% 字号回归通过，1440×900 桌面浅/深像素一致；不改用户 Markdown，不改共享 kit 与预算基线。

- **移动端空间与密度（topic#151 第二批）**：`src/styles/index.scss` 末尾追加 `@media (max-width: 640px)` 覆盖块，以 `.xlc-dialog--mobile[class][class]` 为根作用域定义 `--lv-m-*` token（不写 `:root`、无 `:has()`）；顶栏 48px、主按钮视觉 34/hit 44、搜索与历史条 44px 单行横滚、历史胶囊/文字/删除/清空视觉 32/hit 44、筛选下拉保持 44px、剪贴板列表头 32px（链接视觉 30/hit 44）、行高 48px、操作按钮视觉 32/hit 44，1px 边框按钮用 `::after` 左右 -1px 补偿且方形角不重叠。
- **回归与门禁**：新增 `tests/topic151-mobile-density.test.cjs`（静态契约 + 390/320 Android UA 浏览器视觉/无溢出/23 控件×9 点 `elementFromPoint` 命中矩阵）；`pnpm run check`、全量 `pnpm test`（1892/1892）、`scan`、`build`、`check:budget`、`check:package`、`test:ui` 通过；`dist/index.css` 531,727→534,993 B（+3,266 B，棘轮 535,265 余 272 B），`dist/index.js` 708,579 B 未变。

## [2026.12.32] — 2026-12-20

### 2026.12.32 · KIT P1 批次与补充小批（共享层可靠性与 12px 收口）
> 承接 `2026.12.31`。本版同步共享层代码审查 P1 批次与补充小批——KIT-01 顶栏收敛白名单与恢复、KIT-13 bridge 循环/重入防护、KIT-06 AI 路由降级不中断与 source 感知、KIT-07/08 统一 secret-host 写入口与 gate 默认拒绝、KIT-09 流式 reader 释放、KIT-10 router/gate/ui-prefs 显式 install 生命周期、KIT-11 notice 监听随 owner 启停、KIT-04 snackbar 先投递后隐藏、KIT-05 外部弹窗收拢默认关闭/仅隐藏不代点与 12px 对齐；并包含 CM-18 桌面悬浮窗字号统一 ≥12px 与 CI 测试稳定性修复；不改用户 Markdown，共享 kit 内容与预算基线保持本版已批值。

- **KIT P1 批次**：KIT-01 顶栏收敛精确 8 插件白名单与关闭/最后 owner 恢复；KIT-13 bridge 循环/重入防护与结构化打卡 outcome；KIT-06 AI 路由策略拒绝降级不中断与 source 感知 isConfigured；KIT-07/08 统一 secret-host 单写入口、gate 默认拒绝、router/notice 接入、ai-hub 补丁与 12px 对齐。
- **共享补充小批（KIT-09/10/11/04/05）**：流式 reader try/finally 释放、仅 404/405 回退并移除死 User-Agent；router/gate/ui-prefs 显式 install 生命周期与全局别名可恢复；notice 监听与导入期副作用随 owner 生命周期启停并可重载；原生 snackbar 先投递后隐藏（post receipt）与升级文案收窄；外部弹窗收拢默认关闭、压缩块仅隐藏不代点且可恢复。
- **常用私有修复**：CM-18 余留——`desktop-float-window` 8 处 11/11.5px 统一 12px 并补 Q-02 静态门禁；`tests/lv-notice-kit.test.cjs` reset 重置 KIT-11 runtime，修复 lvSurfaceStack 测试跨用例失效（CI 红修复）。
- **构建/门禁收口**：lv-secret-host 静态导入与错误处理门禁白名单、lv-ai-router 懒分包与 KIT-10 owner 登记；按批准微调 dist 预算基线（不改 kit 内容）。
- **验证**：`pnpm run check`、`check:errors`、`pnpm test`、`pnpm run build`、`check:budget`、`check:package`、`scan`、`test:ui` 见发版记录。

## [2026.12.31] — 2026-12-20

### 2026.12.31 · 灾备脱敏无损化与代码审查 P1 快修
> 承接 `2026.12.30`。本版同步共享层 KIT-02 快照/DR 脱敏无损化（不再误伤普通文本与字段），并完成代码审查清单 P1 快修：CM-01 快编/词库写入行首 `{{` 统一垫片、CM-03 生态兄弟桥异步调用 3 秒超时隔离、CM-04 关键回滚/检索空 catch 接入诊断环；不改用户 Markdown，不改预算/Baseline 上限口径。

- **共享底座（KIT-02）**：快照/DR 脱敏改为无损化处理，只剔除真正敏感字段，不再误伤普通文本与配置字段；与 8 仓共享副本保持一致。
- **CM-01（写入边界）**：`guardEmbedLines` 复用到全域快编 `updateDocBlock` 与个人词库 `appendBlock/updateMeta` 写入，行首 `{{` 前垫 ZWSP，避免被内核解析为嵌入查询块改写块类型。
- **CM-03（搜索聚合）**：生态兄弟插件桥异步调用统一 3 秒超时（`withSiblingBridgeTimeout` + 可选 `timeoutMs`），单个插件永 pending 不再拖死搜索聚合，超时按空结果并写诊断。
- **CM-04（可观测性）**：`library.ts` unmanaged 块/标签投影 kramdown 回查与断链重连检索、`data-backup.ts` 恢复失败回滚写回/同步等关键空 catch 接入 `pushDiagError`；`dock-and-slash.ts` 变量记忆有意忽略补注释。
- **验证**：`pnpm run check`、`pnpm test`、`pnpm run build`、`check:budget`、`check:package`、`check:changelog` 见发版记录。

## [2026.12.30] — 2026-12-20

### 2026.12.30 · 第二轮 UI 走查修复与首启侧车保护
> 承接 `2026.12.29`。本版聚焦第二轮真机 UI 走查与首启稳定性：常用-09~12（移动发现/采集首屏、全仓 <12px 字号清零与英文 word-break 修正）、doc#195 三项（词库模态层级恢复、窄停靠栏动作行、首库设置弹窗底部截断）、共享 lv-kit「B 现代卡片」视觉与 44px 热区同步、首启/瞬态侧车读取失败不再误判损坏锁只读、主流程英文 40 项 i18n 与检索关键字提示 12px；不改用户 Markdown，不改预算/Baseline 上限口径。

- **首启侧车保护**：`StorageManager` 增加有限退避重读与 `readFailed` 区分，瞬态超时/抛错不置 `corrupt/futureVersion`、不永久锁 `configWritable`；仅真未来版本/不可归一化坏载荷保留只读保护。
- **移动与字号（常用-09~12）**：全仓 <12px 字号清零；移动端英文不再 `word-break:break-all` 拦腰折断；发现弹窗筛选收 2 行且首屏完整露出 ≥2 个候选；桌面采集弹窗高度改内容驱动 auto。
- **走查三项（doc#195）**：词库模态关闭恢复宿主 zIndex；窄停靠栏动作行对齐；首库设置弹窗 sticky 底部与桌面间距收口。
- **共享底座（kit B）**：lv-kit 浮层按钮/控件按「B 现代卡片」重做并补齐粗指针 44px 热区（附件、文档选择器、sheet 历史/最近 chip、设置静音分类展示名）；生产构建 Terser 排除 `lv-kit-*.js`，保持 dist 与 public 逐字节同哈希。
- **i18n 与可读性**：补齐发现字数筛选、捕获占位/草稿操作、示范横幅、相邻块语境、预览截断提示等 40 个 zh/en key；检索关键字 `.xlc-form-hint` 内联 11px 抬到 12px token。
- **验证**：`pnpm run check`、`pnpm test`、`pnpm run build`、`check:budget`、`check:package`、`check:changelog` 见发版记录。

## [2026.12.29] — 2026-12-19

### 2026.12.29 · Q 波体验修复：X 系列功能收口、层级令牌与 44px 触控
> 承接 `2026.12.28`。本版聚焦 Q 波体验修复与 X 系列功能收口：X-01 范围语法闭环、X-02 词库模态动态层级、X-06 回执编辑动作；Q-01 预览/门户/搜索动态层级收敛 1349 上限并改用层级助手；Q-02 移动端 <12px 字号清零、44px 触控底座（含开关控件 `::before` 扩热区）；无损重压预览/图标/赞助卡 PNG 回补发布包 zip 余量；不改用户 Markdown，不改预算/Baseline 上限口径。

- **X 系列收口**：X-01 范围语法闭环、X-02 词库模态动态层级、X-06 回执编辑动作（复测 1847 tests，含 Q-01 后预算）。
- **Q-01 层级令牌**：预览/门户/搜索动态层级收敛 1349 上限并改用层级助手。
- **Q-02 移动端**：<12px 字号清零；开关等触控目标经 `::before` 抬到 44px 热区。
- **产物瘦身**：无损重压预览/图标/赞助卡 PNG，发布包 zip 补回余量。
- **共享底座**：lv-kit Wave1 K-03~K-06 同步。
- **构建/CI**：新增只读 Linux zip preflight 工作流。
- **验证**：`pnpm check`、`pnpm test`、`pnpm build`、`check:changelog`、`check:package` 结果见发版记录。

## [2026.12.28] — 2026-12-18

### 2026.12.28 · 共享底座瘦身同步：NK 瘦身、罗盘 K-02 分包与 i18n 别名副本移除
> 承接 `2026.12.22`。本版不新增功能：同步共享 lv-kit 本轮 K-01（通知套件零行为瘦身）与 K-02（罗盘拆出 `lv-kit-capture.js` 懒分包，备份/恢复归 `lv-kit-vault.js`）交付；移除打包时重复写入的 i18n 下划线别名副本（`zh_CN.json`/`en_US.json`），包体无损减小约 41.6 KB；`check:package` 同步收紧为只允许 `i18n/zh-CN.json` 与 `i18n/en.json`。不改用户 Markdown，不改预算/Baseline 上限，阶段 1 项按 cut line 顺延。

- **共享底座同步（K-01/K-02）**：更新 `packages/lv-kit` 投影（`lv-notice-kit` 零行为瘦身，minified 184,122→178,050 B；罗盘拆出 `lv-kit-capture.js` 懒分包，备份/恢复族并入 `lv-kit-vault.js`；`plugin.json publish.resources` 同步登记 `lv-kit-capture.js`）。
- **i18n 别名去重**：webpack 不再打包 `zh_CN.json`/`en_US.json` 副本（运行时 loader 优先读 `zh-CN.json`/`en.json`，行为不变），`package.zip` 减少约 41.6 KB；`scripts/check-package.cjs` 强制 i18n 仅允许这两份权威词典。
- **验证**：`pnpm check`、`pnpm test`、`pnpm build`、`check:budget`、`check:package`、`check:changelog`、`check:ui`、`check:viewport`、`check:errors`、`scan` 见发版记录。

## [2026.12.22] — 2026-12-17

### 2026.12.22 · CSS 清理与移动触控收口、一步收藏回执及 Markdown 包安全
> 承接 `2026.12.21`。本版聚焦常用体验/预算收口与导入安全：先清理死规则/重复声明回收 CSS 字节；移动发现页筛选/勾选/加入库与采集输入框抬到 ≥44px、设置生态说明 11px→12px；统一「一步收藏剪贴板（⌥⇧V）」命名并给 8 秒查看/撤销回执；Markdown 包 code 条目转义注释边界且正文超限显式报错不静默截断；不改用户 Markdown，不改 bundle-budget.json。LP5（罗盘）按 ruling 记为 blocked，不在本版。

- **CM-O6 CSS 清理**：删除 `xlc-row-ordinal` 旧块、`xlc-cat--*` 5 类、`xlc-tag-pill`、`xlc-mobile-new-btn`、`xlc-clip-item--active`、`xlc-macro-preview-box`/`preview-macro-dual`、`xlc-skeleton` 脉冲、`_sovereign` 死规则与重复 `--b3-border-color`；`dist/index.css` 较基线下降 6,228 B。
- **A-CM-01 移动触控与字号**：发现页按钮/下拉/输入框/勾选 label 与采集表单输入 44px；设置 `.xlc-eco-desc` 11px→12px。
- **A-CM-02 命名与回执**：i18n 统一「一步收藏剪贴板（⌥⇧V）」/「新建常用（从剪贴板预填）」；一步收藏成功走 `lvNotify.card`（8 秒，动作「查看」openSearch(undefined,title) 与「撤销」removeItem 真实删除并回执），避免重复「已保存」。
- **A-CM-04 Markdown 包安全**：export code 条目同样转义 `<!-- xlc-item`/`xlc-pack`；import 超长正文记 issue `content-too-long` 并跳过，不再 `body.slice` 静默截断。
- **测试**：新增 `tests/v2026-12-22-common.test.cjs`（6 条，已做负向验证）并更新相关回归。
- **验证**：`pnpm run check`、`pnpm run build`、`pnpm run check:budget`、`check:package`、`check:changelog`、`check:ui`、`check:viewport`、`check:errors`、`scan` 与全量测试见发版记录。

## [2026.12.21] — 2026-12-17

### 2026.12.21 · 共享底座同步：确认框键盘安全、通知/搜索/设置/恢复/AI 诚实文案与块助手修复
> 承接 `2026.12.19`。本版含共享 lv-kit 底座同步（P0 确认框键盘安全与「完成全部今日待办」诚实口径/回执；通知/搜索/速记/设置 9 分区/恢复校验与结果面板/AI 诚实文案与清除 Key；块助手多候选与冲突处理/Alt+B 改绑；治理门禁与全产物基线），同时包含常用手机首页 UI 修复（移动顶/底栏与列表间距收紧、底栏 16px 安全区、筛选密度优化）；不改用户 Markdown。LP5（罗盘）按 ruling 记为 blocked，不在本版。

- **确认框键盘安全（P0）**：危险确认初始焦点落在「取消」，焦点在取消/关闭/弹窗外按 Enter 不确认，Esc 仍取消；保护清空通知历史、完成全部今日待办、新建今日日记等危险确认。
- **「完成全部今日待办」诚实口径/回执**：不再以含补卡机会的徽标数冒充将完成数，0 待办不提供继续执行；成功回执带真实「打开打卡」入口，失败给错误回执，不承诺批量撤销。
- **通知中心补齐**：动态来源筛选、清空已读（保留未读含免打扰分类）、动作按钮字号/触控面积达标、来源名纠正、报错过滤去内部占位文案。
- **搜索与速记**：搜索接力可点现「去雷切搜全库」并支持返回恢复查询词；速记四入口改名分流并保留旧名搜索别名。
- **设置与恢复**：设置中心 9 分区（新增「数据与恢复」「关于与支持」）、移动端去重入口、旧分区 id 别名兼容；恢复校验 M-23 fail-open 修复；导出失败可核清单入口；恢复结果面板。
- **AI 与隐私文案**：如实说明自配 Key 存思源密钥库/旧版可能残留 localStorage、提供「清除已存 Key」；第 4 级公开池仅掩码四类 PII 不含人名；自配通道无统一脱敏；AI 关闭也能用静态表。
- **块助手与治理**：联系人互动多候选/冲突状态分派与异常不回退菜单；AI 伴读去拾遗与只读文案；Alt+B 改绑让位原生反链；release-gate 真话修复、真实 dist-chunk 冒烟、全产物基线与 artifact-meta 校验。
- **验证**：`pnpm check`、`pnpm test`、`pnpm build`、`check:budget`、`check:changelog`、`check:package`、`check:errors`、`scan` 结果见发版记录。

- **常用手机首页 UI 修复**：移动顶栏上下 padding 10→6（保留 safe-area-inset-top）、底栏 `padding: 4px 6px max(16px, calc(4px + env(safe-area-inset-bottom, 0px)))`、workspace `padding: 6px 12px 0; gap: 6px` 及 top-main gap 6、`.xlc-top` 移动 padding-top 0、list-col `padding: 2px 0 8px`。
- **发布包无损压减**：`preview.png`（1600×900）与 `icon.png`（160×160）逐像素无损重压（像素校验一致、尺寸/格式不变）；新增 `scripts/repack-package.cjs` 在 webpack 后对 `package.zip` 各条目按最优 deflate 档无损重压（不增删条目、不改内容）。`package.zip` 1,562,538 B → **1,556,623 B**（≤ 棘轮 1,557,468 B，hard 1,560,000 B）；`dist/index.js` 669,293 B、`dist/index.css` 534,303 B，`check:budget` 通过。运行时行为零改动。

## [2026.12.19] — 2026-12-16

### 2026.12.19 · 稳定版修复：个人词库大库投影/分页、灾备隐私、剪贴板隐私与罗盘快捷栏同步
> 承接 `2026.12.18`。本版修复个人词库大量词条空白/无正文词条被过滤（大文档快速路径、可见计数与分页），交付 wave2 灾备恢复/导出完整性、词库缓存、搜索截断与剪贴板隐私等审计修复，并同步共享 lv-kit 罗盘 D4（快捷栏确认与更名、通知条数/清空确认、搜索范围说明）；不改用户 Markdown，不新增必然的体积膨胀。LP5（罗盘）按 ruling 记为 blocked，不在本版。

- **个人词库大库投影与分页**：修复 1982 块的大文档（含 986 条无正文 meta-only 词条）原先 12.1s 读取超时、导致大量词条空白/被过滤的问题；改为快速路径后正常投影 987 条，界面显示「已显示 X / 共 Y 条」并支持分页加载，桌面与移动端一致；空正文词条也进入投影。
- **灾备恢复与状态一致（M-05，含复核修复）**：`restoreData` 改为原地替换 `plugin.state`（保留 service/registry 持有的对象引用），删除远端已删可选键；拒绝未来版本 state/config，写盘或条目导入部分失败时回滚内存并尽力补写原值；当前 config 处于未来版本/损坏只读保护时，有效备份恢复会先显式解锁再写盘（保存失败且无旧配置则恢复只读保护）。`onDataChanged` 先 `flush()` 本地防抖修改再整体替换状态；vault 幂等合并同口径。
- **联合灾备完整性/隐私（M-06/M-18）**：`dumpData` 在索引截断、扫描错误或条目正文读取失败时 fail-closed 抛 `ExportIntegrityError`；默认剔除 `clipboardHistory`/`profilePresets`/`variableMemory`/`variablePresets` 并携带 `privacy.omittedSensitiveBuckets`，恢复时保留本机这些敏感桶现值。
- **个人词库稳定性（M-20）**：`LexiconBridge.refresh()` 瞬时失败保留同一文档的 last-good 条目/绑定状态，只记录 `lastError` 供重试提示；`readSnapshot` 的 `batchGetBlockAttrs` 与 kramdown 同按 100 块分片。
- **配置保护/搜索截断/索引上限（M-32）**：`loadConfig` 区分缺省/未来版本/损坏并进入只读保护，显式重新配置才解锁覆盖；搜索命中超过 100 条置 `truncated=true` 并新增 `totalMatches`；`#常用语` 标签投影分页（每页 60，对齐解析上限）并分片读取 kramdown；notebook 模式文档数受 `maxDocs=200` 限制并标记截断。
- **剪贴板隐私与生命周期（M-18/M-34）**：脱敏盾补齐手机号、邮箱、口令文本与 4~8 位中文验证码，并在 8000 字截断前全文检测；模糊搜索限长 24/64 且带早停，避免长查询卡顿；昨日分组按本地日历构造；`persistSoon` 增加 sidecar 就绪守卫；`onunload` 使用 1.5s 有界 flush；极速搜打开加 in-flight 去重。
- **共享底座（罗盘 D4）**：同步 lv-kit 罗盘快捷栏「快速打卡」更名「完成全部今日待办」并加二次确认（写明不提供批量撤销），「记人脉互动」走稳定 action `openQuickRecordDialog`，通知中心显示「最近 40 条 / 共 N 条」与清空确认，搜索范围/截断如实说明（思源文档与命令请用雷切）。
- **验证**：`pnpm check`、`pnpm test`（全量）、`pnpm build`、`check:budget`、`check:changelog`、`check:package`、`check:errors`、`scan` 全过；主包 raw 669,250 B（+2,943 B，仍在棘轮 680,178 B 内），CSS 未增。

## [2026.12.18] — 2026-12-15

### 2026.12.18 · 稳定版修复：草稿与回执保护、最近搜索历史和 3.8 兼容提示
> 承接 `2026.12.17`。本版不新增功能：集中交付 CY1 草稿冻结与锁定、CY2 回执恢复与 form lock、CY3 最近搜索历史可见可清/IME/手机同链路/光标归位，补 GH6 3.8 `degraded38` 加密本限制提示，并同步共享 lv-kit 与桌面浮窗懒分包瘦身；不改既有数据结构。LP5（罗盘）按 ruling 记为 blocked，不在本版。

- **CY1 草稿保护**：快编提交时对完整表单做快照，查重/保存/确认期间锁定可编辑字段（锁幂等）；双击或重复提交只保存第一份 A，之后修改的 B 存入可恢复草稿；写入未确认时关闭窗口仍保留草稿与写入键；正文变更轮换幂等键、同内容重试沿用；保存失败或取消恢复可编辑，迟到失败不再覆盖已保存草稿。
- **CY2 回执恢复与 form lock**：库写入按幂等键记录追加结果；追加超时返回 `append-unconfirmed` 保留现场，重试按追加前子快照与正文精确匹配定位已写块并补齐属性，不重复追加；属性写入失败仅回滚本次确认创建的块，并回报 `attrs-rollback-failed` 与块 ID；拒绝把已存在块 ID 当作新块，多候选无法归属时保留候选不删；表单锁与焦点保护避免误操作旧节点。
- **CY3 最近搜索与插入**：空查询与敏感词不写入最近历史，重开时双向清洗；最近搜索历史条恢复可见，支持复用、单删与清空并持久化；IME `compositionend` 后吞掉紧随的 Enter；手机「插入选中」与桌面 Enter 走同一插入链路，无目标降级复制；插入/复制后销毁不再抢焦旧节点，光标归位不跳回文首；390×844 `visualViewport` 键盘视口同步与解绑。
- **GH6 3.8 兼容提示**：3.8 宿主在库状态下方复用共享 `getWorkspaceWriteBanner` 的 `degraded38` 分支提示「加密本写入拦截/只读判断不可用」，3.9 不显示、行为不变；文案走 i18n（`degraded38Notice`）。
- **共享底座与体积**：同步 lv-kit 2026-12-14 副本（含 `./lv-safe-mode` 测试 stub 与 LP3 弹窗/返回/命名空间修复）；桌面浮窗 HTML 模板与打开逻辑移入既有 `search-dialog` 懒分包，主包 raw 低于棘轮 680,178 B，不新增 chunk 请求。
- **发布与证据**：GH2 发布产物溯源校验（标签/版本/提交/构建记录/包 SHA-256）；GH5 统一 CI 与发版环境的中文字体与移动布局检查。
- **验证**：`pnpm check`、`pnpm test`、`pnpm build`、`check:budget`、`check:changelog`、`check:package`、`check:errors`、`scan` 全过（实测数字见发版 PR）。

## [2026.12.17] — 2026-12-17

### 生态 2026.12.17 · 稳定版：EN-wire、配置期加密守卫与 i18n 兼容
> 8 款插件统一晋级 `2026.12.17`，功能冻结。本版补齐 Wave 1b EN-wire（EN-01/03/04），完成 OPT-08 配置期加密守卫、OPT-11a 移动交互与 OPT-11b i18n 兼容；`index.js` 距棘轮仅余 7,183 B，发版前不再加业务代码。

- **EN-wire（EN-01/03/04）**：注册 `common.library` 只读体检项（库落点与目标数，纯计数、`safeForExport:true`，不含标题与正文；未配置给 warn，异常返回 undefined）；`lvBackup` 全量备份恢复回调套 `withPreMigrationSnapshot`，快照失败即 fail-closed 不写；选库「不可选」判定改由共享 `annotateNotebookOptions` 单点给出（加密/已解锁/state 四态），本仓只保留 i18n 文案。
- **配置期加密本守卫（OPT-08）**：配置期选库下拉标灰并给中文原因、文档命中不可选、一键建库跳过加密本、历史配置只读提示与 `applyConfig` 兜底；AI 预检先懒挂载 `lv-ai-router` 再探测本机 Ollama，并补 60s 默认超时与只读 AI 通道徽标。
- **交互与预算（OPT-08）**：Dock 拖拽 Alt/Shift 与插入语义统一走 `buildBlockRef`/`buildEmbedBlock`；备忘日期改本地日期（0–8 点不再错日）；`⌥⇧B`→`⌥⇧S` 避撞；5 个数字匿名 chunk 命名，新增 `bundle-budget.json` + `check:budget`（hard/基线+2% 棘轮、0 数字 chunk、publish.resources 齐全）。
- **移动交互精修（OPT-11a）**：15 处 `vh` 后补 `dvh` 回退（4 个样式文件，桌面取值不变）；390 宽主触控目标补齐 44×44，限定窄屏/粗指针。
- **i18n 兼容（OPT-11b）**：dist `i18n/` 同时产出 `zh-CN/zh_CN`、`en/en_US`（别名与本体逐字节一致，源单一权威），`plugin.json` 只加 `zh_CN`/`en_US`/`en` 语言键；别名进包后 `package.zip` 1,526,929 B，基线同步、hard 1,560,000 不变。
- **体积与门禁**：`index.js` 672,995 B（棘轮 680,178，余 7,183 B，全场最紧）；`index.css` 51,767 B；`pnpm test` 1766/1766，`check` / `build` / `check:budget` / `check:package` / `scan` / `check:errors` / `test:ui` 全过。

## [2026.12.14] — 2026-12-11

### 生态 2026.12.14 · 词库 AI 统一路由、加密本准入与 z-index 收口
> 承接 `v2026.12.13`，全生态 8 款插件统一晋级 `2026.12.14`。本版完成常用 Wave 1 的 AI 路由归一、3.9 加密本准入与浮层层级收口。

- **词库 AI 回归唯一出网口**：个人词库的 AI 生成改走 `requestCommonAiCompletion` 与统一去向门禁，遵守 ADR-0169、`aiSiyuanOnly` 与本机 Ollama；错误映射为 `LexiconAiError`，离线草稿不会被当成成功。
- **单装懒挂载共享路由**：只装小驴常用时按需动态加载 `lv-ai-router` chunk，不静态打进主入口；路由缺失或全部失败才回退共享 Key 网关。
- **3.9 加密本准入**：新增薄适配 `src/service/encrypted-notebook.ts`，覆盖个人词库、库文档、词条写入/更新/删除、资产导入与快编更新等写入口；命中加密本即拒绝，读失败保持 fail-open。
- **z-index 收口**：复制格式菜单不再硬编码 `99999`，改用 `resolveMiniPreviewZIndex` 跟随思源弹层层级。
- **导入失败可诊断**：常用资产导入失败会写入诊断日志，不再静默返回失败。

## [2026.12.13] — 2026-12-11

### 生态 2026.12.13 · 统一版本号
> 承接 `v2026.12.12` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.13`。

- **统一版本**：本版为 8 仓统一版本号发版，本仓无功能改动，完整承接 `2026.12.12` 的生态共享 AI 路由、能力如实展示、设置页清理与 lv-kit 协议 v2。

## [2026.12.12] — 2026-12-11

### 生态 2026.12.12 · AI 改走生态共享路由优先
> 承接 `v2026.12.11` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.12`。

- **AI 走生态共享路由（ADR-0169）**：AI 请求优先走生态共享路由（思源内置 AI → 自配 Key → 本机 Ollama），路由缺失或全部失败时才回退到自配 Key；任何降级草稿都不会被当成正式结果返回。
- **能力如实展示**：设置里直接标出当前是「生态共享路由」还是「仅共享 Key」，不再让用户猜哪些功能可用。
- **「仅思源 AI」不再误拦**：开启该策略且生态路由可用时只校验思源通道，不再把可用配置判为不可用。
- **设置页清理**：撤除 Quicker / AHK / Raycast / cURL 示例，只保留窗口桥 `window.xiaolvCommon` 的说明与调用示例。
- **AI 预检更快**：预检只做模型列表与 Ollama 端口探测，不再整条链路跑一遍。
- **生态底座（lv-kit）**：AI 路由升级为协议 v2，同页多个插件复用同一路由实例；等待总时长改为真正的硬中断，不再出现远超预期的空白等待；新增只读去向预检，各插件统一显示真实首个通道与是否离开本机；第 5 级固定为「离线规则草稿」并如实标注；五级通道文案去掉过度承诺（T4 标注约 45 秒/次与每日 100 次上限）。

## [2026.12.11] — 2026-12-10

### 生态 2026.12.11 · 变量预设持久化、选区包裹与拖拽完整性
> 承接 `v2026.12.10` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.11`。

- **变量预设持久化**：Dock/斜杠变量卡「存为预设」写入 `state.variablePresets` 并立即持久化，复用不覆盖其他方案，删除最后一个方案时清空条目键。
- **⌥⇧W 选区包裹**：命令触发时捕获的选区优先于实时 DOM，面板打开后选区丢失也能正确包裹。
- **Dock 拖拽完整正文**：取不到完整正文时宁可阻止拖拽并提示，不再把 240 字摘要静默写进正文。
- **移动端键盘视口守卫**：新增 `mobile-viewport.ts`，统一维护 `--lv-vv-h`/`--xlc-vv-h` 与 `lv-keyboard-open`，弹窗不再被软键盘遮挡。
- **生态底座（lv-kit）**：今日活动汇编写入日记改用思源原生块引用 `((blockId "锚文本"))`，不再显示 Markdown 链接原文；活动流按日持久化，重启后今日活动不清零；全库搜索 provider 超时放宽到 2.5s 并把超时单独计数；恢复向导如实说明「按所选快照整份覆盖、恢复前自动备份本机」。

## [2026.12.10] — 2026-12-09

### 生态 2026.12.10 · 词库增量/导入/元信息与搜索弹窗防御修复
> 承接 `2026.12.9` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.10`。

- **增量导出基线同口径**：基线只记录本次真正导出的条目，简码与导出侧统一去冒号；未改动时增量为 0 条，被筛选排除的条目下次仍会重新列出，不再永久漏同步；
- **元信息编辑不再写“未分类”**：编辑资料只提交用户实际改动的字段，清空分类回到 `词库/词条` 根分类，差异预览同步显示分类变化；
- **CSV 批量导入**：支持无表头数据（不再丢第一条）、识别中英文表头，并按分类前缀保留“短语”类型而不是改写成“词条”；
- **搜索弹窗防御**：词库桥尚未初始化时，搜索弹窗不再因读取词库计数而整体崩溃，降级显示 0 条。

## [2026.12.9] — 2026-12-08

### 生态 2026.12.9 · 词库新建/导入/导出/剪贴板开关与 390 标签栏
> 承接 `2026.12.8` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.9`。

- **词库新建与批量导入（topic#85）**：支持新建词条/短语、从剪贴板新建、批量导入与去重预览；
- **导出向导与剪贴板读取开关（topic#85）**：新增分步导出向导（目标、选项、预览、复制/保存），剪贴板监听提供独立开关与暂停控制；
- **390 窄窗与设置标签栏（topic#90）**：390×844 下设置标签栏不再横向溢出，词库表单与列表操作区适配窄窗。

## [2026.12.8] — 2026-12-07

### 生态 2026.12.8 · 词库落生态本、滚动修复与手机尺度统一
> 承接 `2026.12.7` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.8`。

- **个人词库默认落「🐴 小驴生态」（topic#63）**：优先复用生态本内已有《个人词库》，不在生态本之外新建独立库；已有绑定路径暂不可读时直接提示重试，绝不重复建第二份；词库头部与设置页显示当前位置；
- **词库列表滚动 P0 修复**：主列表可正常滑动到底，移除误拦截滚动的事件处理；
- **旧示例清理**：移除早期版本创建、与当前词库无关的示例条目；
- **全生态手机端字号与控件尺寸统一（topic#75）**：390×844 下正文/按钮/触控热区按统一尺度收敛，触控目标 ≥44px。

## [2026.12.7] — 2026-12-05

### 生态 2026.12.7 · lv-kit 通知卡片移动端避让
> 承接 `2026.12.6` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.7`。

- **全生态 `lv-kit` 通知卡片移动端避让同步（topic#50）**：窄屏下清理桌面端 inline right/bottom 偏移与避让标记，桌面分支仍保留避让。

## [2026.12.6] — 2026-12-03

### 生态 2026.12.6 里程碑 · P0 列表竖排防挤压修复、`doc#68` 9 项缺陷清零与底座罗盘 Phase 3
> 承接 `2026.12.5` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.6`。

- **P0 列表竖排挤压根治与 `doc#68` 9 项清零**：消除列表/卡片在中宽下操作区挤压正文成竖排的隐患，补齐命令 i18n、弹窗取消按钮、空分组真实空态、表单类型切换与筛选枚举对齐，并同步校准中英文 README；
- **全生态 `lv-kit` 底座罗盘 Phase 3 同步**：同步共享底座罗盘 Phase 3 轻量组合宏、精选预设包与 `doc#68` 底座 7 项清零（保持 `disabledInPublish: false` 与 0 `:has(`）。

## [2026.12.5] — 2026-12-03

### 生态 2026.12.5 里程碑 · 罗盘快捷动作坞 Phase 1/2、实机宣传焕新与全生态集成加固
> 承接 `2026.12.4` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.5`。

- **全生态小驴罗盘快捷动作坞（Phase 1 & Phase 2）**：同步 `lv-kit-compass-dock.js`（20 项内置动作 / 3 套场景 / 短别名直触发 / 无代码自定义工坊）；
- **实机视觉与文档闭环**：替换纯浅色多核心子页 `preview.png`，新增轻量 `assets/demo-xiaolv-common.webp` 实机操作动图，焕新中英文 README（清理冗长内部 ADR、统一设备独占 Vault 分片路径）并直达 `https://docs.68298100.xyz/22-常用/22.1-常用-介绍篇`。

## [2026.12.4] — 2026-12-02

### 生态 Wave 2（2026.12.4）UI 专项 P0 修复与 `lv-kit` 底座升级
> 承接 `2026.12.3` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.4`。

- **UI 专项 P0 修复**：强化行内标签清洗，恢复品牌图标显示并完善检索/弹窗/分享卡片交互细节，保持 `disabledInPublish: false` 与 0 `:has(`；
- **全生态 `lv-kit` Wave 2 底座升级**：同步 AV `isDetached` 主键分流与 `batchReplaceAttributeViewBlocks`、诊断分离、SiYuan 3.9 原生闪卡图标避让、桌面块助手去延迟、思源升级换端口开关防复位及 390px 对账卡片防溢出。

## [2026.12.3] — 2026-12-02

### 生态 2026.12.3 紧急热修 · 跨版本混载 `lv-kit` 样式隔离与罗盘自愈
> 承接 `2026.12.2` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.3`（根治跨版本 `4.1`/`4.2` 混载覆写 `#lv-notice-styles` 抹除罗盘 CSS 故障、集市 `publish.resources` 合规与管家空台账闪烁根治）。

- **全生态 `lv-kit` 样式隔离与单调版本自愈**：同步 `lv-notice-kit.ts` 与 `lv-kit-compass.js` 热修——引入独立 `<style id="lv-chunk-style-...">` 标签、严格 SemVer 单调版本比较防降级、`data-lv-chunks` 升级迁移与桌面/移动打开入口自愈重注，保持 `disabledInPublish: false` 与 0 `:has(`。

## [2026.12.2] — 2026-12-02

### 生态 Wave 1B（2026.12.2）本地布局偏好 SSOT 收敛与 `doc#59` 通知极简收口
> 承接 `2026.12.1` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.2`（通用写月分片账本、对账卡片、`doc#59` 通知极简改造、7 项罗盘失效修复与日记「🐴 小驴记录」默认展开开关）。

- **纯本机布局偏好 SSOT 收敛与检索/弹窗打磨**：新增 `local-ui-prefs.ts` 将列宽与悬浮迷你位置收敛至 `localStorage` 不再污染同步 `state.json` 与 Vault 快照，优化检索高亮与弹窗交互；
- **全生态 `lv-kit` Wave 1B 底座同步**：同步 `doc#59` 通知极简改造（单卡 1 行、禁用默认 `autoSnooze`）、7 项手机/桌面罗盘失效修复与日记「🐴 小驴记录」默认展开开关（保持 `disabledInPublish: false` 与 0 `:has(`）。

## [2026.12.1] — 2026-12-02

### 生态 Wave 1A（2026.12.1）安全加固与底座全链路收口 · 不可伪造生态桥、可重入锁与目录唯一源
> 承接 `2026.12.0` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.1`（覆盖 8 P0 + 75 P1 修复、闪卡 v3.8.12 对齐、可重入跨窗锁与局域网 HTTP 降级、不可伪造生态桥凭据、目录唯一源与 12-01 空日记安全清理向导）。

- **不可伪造生态桥凭据与生命周期接线**：接入 `packages/lv-kit` 私有 `WeakMap` `callerProof` 与宿主注册表双重核验，全跨仓写入路径显式传参并在卸载时自动清理；
- **全生态 `lv-kit` Wave 1A 底座同步**：同步可重入跨窗互斥锁与局域网 HTTP 降级策略、目录唯一源与 `12-01` 空日记安全清理向导、以及 `lv-kit-compass.js` / `lv-kit-reconcile.js` / `lv-notice-kit.ts` / `lv-ai-router.ts`（保持 `disabledInPublish: false` 与 0 `:has(`）。

## [2026.12.0] — 2026-12-01

### 生态 2026.12.0 安全止血与底座一致性升级 · `lv-kit` 严格闭库拦截与生态可靠性对齐
> 承接 `2026.11.1` 统一日历版本序列，全生态 8 款插件同步晋级 `2026.12.0`。

- **全生态 `lv-kit` 底座同步**：同步 `lv-kit-compass.js`（`listOpenNotebooksStrict` 严格 Fail-Closed 闭库拦截）、`lv-kit-reconcile.js`、`lv-notice-kit.ts` 与 `lv-ai-router.ts`；
- **生态可靠性与测试契约同步**：同步最新 `ecosystem-reliability.test.cjs` 与 `lv-notice-kit.test.cjs`（51/51 + 全量测试全绿），保持 `disabledInPublish: false` 与 0 `:has(`。

## [2026.11.1] — 2026-11-30

### 生态 v4.1 统一日历版本里程碑 · P0 快编/Omni 块保真与属性回补、P1 行内展开触发词防丢失与 P2 XSS/句柄清理
> 全生态 8 款插件自本版起统一启用 `YYYY.M.N` 日历版本号（如 `2026.11.1`），严格单调递增兼容思源集市。

- **P0 块级高保真读写与属性回补**：`updateDocBlock` 写前 `getBlockAttrs` 快照用户属性并在 `updateBlock` 成功后精确 `setBlockAttrs` 回补；`fetchBlockMarkdownForEdit` 与 `quickEditBlock` 强制通过 `getBlockKramdown` 获取真身并剥离末尾 IAL（拉取失败阻断盲写且不弹快编窗）；Omni 插入优先走真身内容而非纯文本摘要；
- **P1 行内展开粘滞空格与触发词保护**：`InlineShortcodeExpander` 支持 `Shift` 粘滞空格触发，`deferTokenRemoval` 确保变量表单取消或插入失败时绝不误删 `:trigger` 触发词；`DockAndSlashService.quickInsertById` 同步延迟删触发词直至确认写入；
- **P2 安全白名单与句柄释放**：`preview-renderer` callout 链接增加协议白名单拦截 `javascript:`/`data:` XSS；`search-modal` 动态导入异常分支释放 `releaseInsertTarget` 句柄；
- **全生态 `lv-kit` v4.1 底座同步**：同步最新 `lv-kit`（`openExternalUrl` 限制 `http/https` 与移除全局挂载、AI 路由路径闸门与底座防重入加固），保持 `disabledInPublish: false` 与 0 `:has(`。

## [0.10.97] — 2026-11-30

### v4.0.1 底座开关思源磁盘持久化与块助手资产库「超级块制卡」上架
- **底座开关思源磁盘持久化（防动态端口重启复位）**：同步最新 `lv-kit`，块助手与生态开关持久化落盘至 `/data/storage/petal/lv-kit-prefs.json`（配 `explicitWriteEpoch` 竞态防线与离线静默降级），彻底防止动态端口重启清空 `localStorage` 后开关复位；
- **块助手资产库上架「超级块制卡」**：同步 `make-superblock-card` 动作目录（含默认启用与 `exam` 预设、只读拦截与批量支持），保持 `disabledInPublish: false` 与 0 `:has(`。

## [0.10.96] — 2026-11-30

### 第四版（v4.0）全生态底座大瘦身、Task Horizon 兼容、块助手右槽走廊与全生态合龙
- **v4.0 全生态底座大瘦身与块助手安全升级**：同步最新 `lv-kit`（`lv-notice-kit` 瘦身至 `172.73 KiB`、`ui/lv-ui.ts` 瘦身至 `14.65 KB`、Task Horizon 3 项兼容修复、块助手右槽 `8px` 悬停安全走廊与 BA 延迟卸载竞态防护）；
- **跨插件协同与构建门禁合龙**：保持极速低包体标杆、零冗余语言包与零自包 `package.zip` 门禁，完成 `check:package`、`check:ui`、`check:changelog` 与 `package.zip.sha256` 校验锁同步，保持 `disabledInPublish: false` 与 0 `:has(`。

## [0.10.95] — 2026-11-30

### v3.1 打包与集市合规止血、跨插件闭环、底座块助手方案 B 与真机/桌面窄屏全量清零
- **打包/集市硬缺陷止血与跨插件闭环**：修复 Webpack `package.zip` 反向进入 `dist` 与重复语言包问题，对齐 `exam.statsRead` 与 `CommonBridgeApi.captureQuote` 跨插件桥接契约，完成集市图标压缩（`icon.png <= 20KB`）并修正 README 生态矩阵；
- **全生态 `lv-kit` 块助手方案 B 与 AI 路由统一**：同步最新 `lv-kit` v210（桌面 `26×26px` 悬停单标与净空退隐、移动端零胶囊融回原生 `#keyboardToolbar`/面包屑/块菜单、根治安卓只读误判、`lvKernelPost` 同步锁重试与报错脱敏）；`AiAssistant.complete` 全面迁入 `lvAi.chat()`，下线 `/api/ai/chatGPT` 直调；
- **安卓真机与桌面窄分栏同类 Bug 清零**：`.xlc-gm-phone-topbar` 补齐 `env(safe-area-inset-top)` 安全区、键盘态隐藏 `.xlc-gm-phone-bottom-nav`；新增 `bindMobileKeyboardViewport` 兼容 Android `adjustResize`；移动端剥离快捷键提示、向导 Step 1 消重为单一 primary CTA；`client.ts` 与 `StorageManager` 接入 `isLvSyncLockError` 指数退避重试，全桌面与移动端报错出口（`dialog.ts` / `settings-dialog.ts` / `dock-view.ts` / `capture*.ts` / `quick-edit.ts` / `omni-search.ts`）统一走 `formatKernelErrorForUser` 脱敏；保持 `disabledInPublish: false` 与 0 `:has(`。

## [0.10.94] — 2026-11-29

### 第三版核心升级：原生文档节与标签投影、剪贴板高敏拦截盾、分包性能优化及三轮 UI/块助手清零
- **第三版核心功能升级**：落地思源原生文档节（`custom-sy` IAL）与标签双向投影管理、编辑器内联 Protyle 接入、剪贴板高敏拦截盾（拦截密钥/令牌/验证码/银行卡明文落盘）、检索索引预建拼音优化与分包拆瘦；
- **全生态 `lv-kit` v210 与三轮 UI/块助手深扫清零**：同步最新 `lv-kit`（主入口瘦身至 203.45 KiB、统一交互层 200 LIFO Esc 栈、完整原生 `block_skill` 语义与块助手 3 项 P0 根治——外部留白槽零遮挡与 `¶` 同款静息弱化、锚定触发按钮、仅认 `.protyle-wysiwyg` 彻底排除侧栏/文件树/大纲/预览）；修复 `.xlc-menu`/`.xlc-copy-format-menu` 提级根作用域与上下翻转、排序/提供方/Dock 右键菜单锚定夹紧、悬浮窗内联 SVG 防染黑、4 处省略标题 `min-width: 0`、4 处异步防连击、全遮罩 `pointerdown` 防拖选误关、移动操作钮 `>=40px`、隐藏英文 `itemType` 与裸 `blockId`、设置吸顶不透明及异步失败显式报错；
- **发布门禁与校验同步**：升级版本号至 `0.10.94`，同步中英文 README 与 `package.zip.sha256` 校验锁。

## [0.10.93] — 2026-11-28

### 第二版统一底座瘦身、跨机容灾与 AI 隐私闸门、恢复原版思源线性罗盘图标
- **全生态统一底座 v200 瘦身与罗盘图标修复**：接入 5 件根平铺确定性分包按需加载、唯一块助手收编（默认关闭与原生菜单融合）及 6 大生态开关；恢复小驴罗盘原版思源 3.8+ `litheness` 24×24 线性四宫格+菱形图标并全量加固 `lv-kit` 内联线性 SVG 防染黑；
- **跨机容灾、AI 隐私统一闸门与 Wave 2 微创优化**：接入 `lvSnapshotVault` 联合灾备快照（自动剥离剪贴板历史与密钥，Fail-Closed 指针校验 + 可取消空闲预热），全链路 AI 交互强制经由 `lvAiGate` 隐私闸门放行并保持零宏极速复制体验；
- **发布门禁与校验同步**：升级版本号至 `0.10.93`，同步中英文 README 与 `package.zip.sha256` 校验锁。

## [0.10.92] — 2026-11-27

### 石墨雾灰三屏极简重构、首页最近剪贴板条带与多轮走查 UI/UX 清零
- **石墨雾灰三屏重塑与家族像素对齐**：重构常用主面板、极速面板与捕获表单界面，对齐 Graphite Mist 家族像素规范、单行顶栏、移动端底栏宽度与 Dock SVG 细线图标；
- **首页最近剪贴板与走查盲区清零**：首页新增最近剪贴板快捷条带，修复 Top5 高频列表、Esc 分级关闭、明暗对比度、快捷浮窗关闭监听、显式取消清空草稿及销毁清理 `aliasCheckTimer`；
- **全生态 `lv-kit` 底座合龙**：同步最新 `lv-kit` 零 Protyle DOM 残留治理、Batch 1 A1–A4 与桥接清理，锁定 `package.zip.sha256`。

## [0.10.91] — 2026-11-26

### 全生态大重构正式里程碑发布 (Milestone Release)
- **正式版本号晋级与集市对齐**：版本号晋级至 `v0.10.91`，同步更新中英文 `README`、`CHANGELOG.md` 与 `package.zip.sha256` 校验锁，确保思源官方集市用户顺畅收到版本升级推送；
- **三大共享中枢与 `#### 🐴 小驴记录` 四级折叠日记区**：深度融合小驴罗盘、全生态 AI 路由、块助手 1–8 原生底座与自定义双击触发、统一通知/活动流及联合灾备恢复；日记同步严格锁定 `#### 🐴 小驴记录` 四级折叠区与双端防冲突互斥锁；
- **块助手零 DOM 侵入与删块瞬时隐身**：同步最新公共底座，块助手胶囊与菜单严格挂载于编辑器外部独立悬浮层（Zero-Touch 零篡改编辑器 DOM），删块、退格与合并瞬间立即隐身并防正文 HTML 污染；
- **紧凑顶栏、无遮罩悬浮与桌面独立置顶窗**：迷你悬浮窗统一为单行紧凑拖拽顶栏，完整桌面工作台默认无遮罩非模态悬浮支持跨段跨文档连续插入；独立系统置顶悬浮窗稳浮外部应用之上，点击即复制；
- **全场景 `.lv-ai-thinking` AI 等待与真取消**：AI 变换、捕获整理/草稿、`?` 语义找、AI 标签体检与模板智能展开统一接入阶段化思考卡与 `AbortSignal` 实时取消；
- **60fps 极速性能与冷启减负**：全面清零 `:has(` 选择器与高模糊开销，启动剪贴板自动监听静默 5 秒、CaptureDialog 惰性实例化、打字链路惰性集合缓存零遍历，适配 `390×844` 移动端与深浅双色主题。

## [0.10.90] - 2026-11-23
- 启动剪贴板自动监听静默 5 秒：延迟注册 copy/cut/focus 后台监听，静默期内用户主动剪贴板命令不受阻断；
- CaptureDialog 惰性单例按需实例化：移出启动热路径，首次触发捕获时创建并复用；
- 卸载生命周期守卫：覆盖提前卸载取消定时器及在途焦点读取拦截测试场景；
- 接入标准启动耗时埋点与真实构建产物回归测试；同步合入本周期工作区已验收功能改进与修复。

## [0.10.89] — 2026-11-17

### 性能调优、日记防冲突硬化与设置规范化 (Performance, Sync Hardening & Settings UX)
- **打字链路性能极速优化**：引入 `cachedWatchedIds` 与 `cachedLibDocIds` 惰性集合缓存，正文打字输入期间完全消除按键重复分配与全量库文档遍历，并与外部数据变更自动失效闭环；
- **设置中心设计系统对齐**：按照 `$ui-checker` 47 项规范优化设置中心，导航侧栏胶囊触控热区扩展至 44px 标准尺寸，表单输入高度统一对齐；
- **日记防冲突归宿与多级探测接入**：全生态公共日记探针全面兼容思源自定义日记路径与双重冲突过滤，追加写入单例互斥锁守护；
- **基础设施定时器与待机能耗优化**：全生态公共保活定时器轻量化，大幅降低打字与后台运行时的无谓唤醒。

## [0.10.88] — 2026-11-16

思源外骨骼生态融合：
- **小驴罗盘新增「思源外骨骼」磁贴**：与桌面助手零配置互通，读取工作区桥文件自动获得本地端口与令牌；磁贴徽标实时显示「在线 / 未启动」；
- **二级动作直达**：磁贴内可直接触发速记、划笔、搜块、待办，无需先打开面板；
- **启动联动**：桌面端加载时若外骨骼未运行且开启联动开关，自动静默拉起（仅桌面端，浏览器 / 移动端自动跳过）；
- **协议兜底**：本地 HTTP 不可用时自动降级为 `siyuan-exoskeleton://` 自定义协议，未安装外骨骼时给出温和提示，绝不抛异常。

剪贴板专属快调面板与罗盘工作台大视窗：
- **左侧剪贴板专属面板**：快调弹窗桌面端新增常驻剪贴板栏，当前最新剪贴板内容卡片化呈现，一键「⤓ 插入当前 / ⭐ 存常用 / 🧼 清洗 / 📋 复制」，无需再切换窗口；
- **剪贴板历史直取**：面板内嵌历史记录列表，逐项支持插入与沉淀为常用语，历史可折叠为 36px 窄条（`.xlc-clip-panel--collapsed`）把空间还给编辑区；
- **偏好跨会话记忆**：折叠状态写入 `SearchPrefs.clipPanelCollapsed`，重启后保持上次布局；
- **工作台大视窗**：桌面端弹窗由原尺寸放大到 `min(1280px, 95vw) × min(880px, 94vh)`，形成「剪贴板面板 / 常用语列表 / 预览编辑」三栏舒展布局；迷你悬浮模式仍自动隐藏剪贴板栏，移动端继续全屏 sheet。

生态公共能力增强：
- **AI 进度可视追踪**：新增 `createLvAiProgressTracker` 与 `getLvAiPresetStages`，AI 变换/生成过程呈现阶段化思考卡与实时进度，长任务不再「黑屏等待」；
- **同步锁弹性重试**：新增 `isLvSyncLockError` / `lvWithSyncRetry`，命中思源「正在应用同步改动」等瞬态锁时按指数退避自动重试，杜绝同步期间的写入失败与数据丢失；
- **一键加群**：新增 `openJoinQqGroup`，罗盘内直接调用 `tencent://` 协议呼起 QQ 并自动复制群号，协议不可用时降级网页加群；
- **孤儿日记归档助手**：新增 `scanOrphanDailyNotes` / `mergeOrphanDailyNote` / `judgeDocPair` / `cleanEmptyParentDocTree`，识别并安全合并孤立日记文档，清理空父级文档树；
- **健壮性修复**：导出包解析增加容错，坏 JSON 不再导致计数处抛错；`isBenignHomonymTitle` 同音标题判定避免误伤正常标题。

生态可靠性契约测试：新增 ECO-023（AI 进度追踪与非阻塞请求守卫）、ECO-024（同步锁检测与弹性重试）、ECO-025（一键加群与 Quicker 后台唤醒链路）。

## [0.10.87] — 2026-11-15

重大安全与性能根治升级：
- **剪贴板 100% CPU 卡死死循环彻底根除**：重构 Markdown 单 pass 内联解析器（tokenizeMarkdownInlines），增加步进保证与迭代安全熔断器（len * 2 + 10），彻底消除畸形符号导致主线程假死崩溃；
- **防 ReDoS 正则灾难性回溯**：优化代码片段注解与标签解析器，超长或多行文本毫秒级 $O(1)$ 快速退出；
- **超大文本 20,000 字符硬截断防护**：预览超万字剪贴内容时增加安全长度保护与友好提示，杜绝 DOM 节点数量爆炸；
- **全生态罗盘顶栏常驻与防横跳**：消除思源 3.8.x 内置重排对罗盘中枢的推挤，单插件环境下亦可一键唤起全功能罗盘工作台；
- **通知去重与长效免打扰**：升级通知高可见胶囊呈现，重复通知原位折叠计数（×N），免打扰设置跨重启严格固化。

## [0.10.86] — 2026-11-13

v0.10.86 全生态基础设施升级与交互打磨：
- **罗盘启动防抖与顶栏对齐**：桌面罗盘与思源 3.8.x 顶栏 #barMore 严格对齐，重定位添加 600ms 速率保护与 250ms 被动重构节流，根除宿主与插件顶栏回流拉锯闪烁；
- **LifeLog 照片流与原子多块撤销**：LifeLog 记事支持粘贴或上传图片，Canvas 自动压缩（最长边 1600px，JPEG 0.85）并安全存入 /assets/ 目录；支持文本行与图片块一键原子回滚；
- **全生态双向灾备闭环**：新增全生态联合恢复弹窗（openEcosystemRestoreDialog），支持导入历史备份 JSON 预览多插件数据项并安全覆盖恢复；
- **单例全局通知总线**：8 仓 MutationObserver 汇聚为全局单例总线，DOM 监听开销降低 8 倍；
- **移动端全面去电脑化**：剔除桌面端快捷键指示，换用触控手势语义（点按、长按屏幕粘贴、点「保存」入库）。

## [0.10.85] — 2026-11-12

v0.10.85 本地发版：思源 3.8.10+ 原生菜单与斜杠标题保护、设置页代码导出失败反馈与全生态剪贴板覆盖契约、片段 Dock 搜索 IME 合成期守卫、移动端触控与检索防抖打磨：

### 思源 3.8.10+ 原生特性适配与检索增强
- **原生文档树上下文菜单（Issue #21219）**：全域穿透搜索（OmniSearch）结果行「↗ 原文」定位钮、来源预览「📄 路径」标签与预览区标题支持右键呼出思源原生文档树菜单，并采用零 SQL 内核 `getBlockInfo` 实时解析笔记本；
- **半角斜杠标题防截断（`safeDocTitleFromHPath`）**：全域搜索文档名称提取与文档上下文标题安全保留合法斜杠并自动剥离富文本标签；
- **纯文本清洗复制热键（Alt+Shift+R / Alt+Shift+C）**：搜索结果快捷复制纯文本，剥离 Markdown / Kramdown 语法。

### 修复 (Fixed)
- **设置页代码与脚本复制失败反馈**：Quicker/AHK/cURL/Raycast 脚本导出与独立孤儿笔记本 ID 复制按钮补齐失败捕获与 `copyFailed` 错误提示，剪贴板权限受阻时不再静默无响应。

### 无障碍与移动端体验 (A11y & Mobile)
- **片段 Dock 搜索输入法守卫**：Dock 搜索框键盘流在拼音候选合成期整体让路，ArrowUp/Down 候选导航与 Enter 确认选字不再被劫持误插切片（已固化为回归契约）；
- **移动端触控体验**：收录表单操作条补 iOS 安全区内距、标签芯片 32px 触控下限、同步策略下拉框 16px 防聚焦缩放；
- **桌面端悬停反馈**：关闭按钮、芯片与面包屑增加 hover 高亮（触屏不残留悬停态）；
- **检索性能**：发现页筛选渲染防抖、同步比对视图重建防抖，快速切换筛选不再全量重绘；
- **滚动监听降负**：弹层/收录/向导面滚动监听改用 passive。

## [0.10.84] — 2026-11-08

v0.10.84 本地发版：SiYuan 3.8.x 顶栏冲突根治与 UI 层级体系全面收敛（Protocol v1.7.6）：

### 顶栏与罗盘 (TopBar Citizenship)
- **原生条目公民身份**：罗盘补齐 `data-topbar-entry` / `data-location`，正式接入思源 3.8.x 条目排序持久化体系，重排后不再漂移；
- **#barMore 锚点**：插入锚点改为思源条目重排锚点 `#barMore` 优先，旧版思源逐级回退，绝不落入窗口控制区；
- **官方 contextMenu 通道**：顶栏右键「快捷访问面板」并入思源原生顶栏条目菜单，不再自建监听拦截原生菜单（固定/隐藏条目管理完整保留）；
- **窗口控制区探针豁免**：`.toolbar__window` / `#windowControls` / `data-window-topbar-entry` 内按钮绝不参与插件探测。

### 层级与生态统一 (Ecosystem)
- **弹层动态层级**：罗盘弹射坞跟随思源递增的 `window.siyuan.zIndex` 动态提升，不再压住原生 dialog/搜索；
- **合并小驴人脉 fork 三处增强**：关闭守卫 Esc 让路、通知层动态 z-index 抬升、mute key 过期清理；
- **移动端罗盘插入序修正**：插在原生按钮序列内，不再追加到「更多」等系统按钮之后；
- `.xlc-dock-menu` z-index 9999→260，不再压住思源原生弹层。
## [0.10.83] — 2026-11-04

v0.10.83 本地正式发版：Epoch 7 全生态统一基础设施套件全面落地（原位微动效、瞬时微胶囊、后台主时钟、思源内核写锁、统一浮层焦点栈、AI网关、全家桶灾备总线、小驴罗盘动态徽标与穿透搜索）、并发索引代数锁与写锁内存泄漏根除、多级浮层 Esc 焦点仲裁修复、AI 模板智能展开诚实降级与宿主重试弹性加固：

### 核心亮点与全生态基础设施 (Epoch 7 Standard)
- **Epoch 7 全生态统一基础设施套件 (Lv Ecosystem Core Kit)**：
  - **渐进式微动效与降噪通知 (lvNotify)**：复制成功、收藏切换全面接入原位微动效（`lvNotify.inline`）与瞬时微胶囊（`lvNotify.capsule`），彻底收敛突兀弹窗，操作心流零打断；
  - **统一后台主时钟 (lvTicker)**：消灭零散定时器，对齐 10 秒/1 分钟节拍，窗口失焦/最小化时动态开启节电模式降频至 60 秒，减少 75% 唤醒耗电；
  - **思源内核写锁与排队屏障 (withDocLock)**：对同一文档 ID 的异步插入/追加/写入操作进行内存 Promise 串行排队，彻底消除思源底层 `document is locked` 冲突；
  - **统一浮层与键盘焦点栈 (lvSurfaceStack)**：捕获阶段秒级仲裁 `Escape` 键，引入 `"keep"` 保持语义，子模式（多选、QuickLook、菜单）退出不误关底层窗口，严防按键穿透；
  - **统一 AI 并发整形与限流网关 (lvAi)**：支持全局共享 API Key 与模型配置，提供最大并发限流控制与 429 速率限制指数退避重试；
  - **全生态活动主干流 (lvActivity)**：自动广播常用模板应用、代码片段插入等关键操作，支持一键汇编为 Markdown 追加至每日日记（Daily Note）；
  - **全家桶一键联合灾备总线 (lvBackup)**：注册常用资产与偏好灾备切面，支持与全生态兄弟插件一键生成统一联合灾备包及全量恢复；
  - **小驴罗盘联动动态条目徽标 (lvLaunchpad)**：插件入口徽标随常用库条目增删实时响应与动态计算，彻底消除硬编码；
  - **统一穿透全局检索 (lvOmnisearch)**：注册常用语数据源，提供跨插件全文检索，并扩充条目别名（alias）与简码（shortcode）多维度匹配。

### 缺陷修复与工程健壮性 (T-0821 ~ T-0826)
- **核心库服务 · 索引代数锁修复 (T-0821)**：修复 `ensureIndex` 在 `indexGen` 变更后复用旧 `buildingPromise` 的代数竞态缺陷，引入 `buildingGen` 严格绑定构建代数，杜绝跨代陈旧索引覆盖；
- **基础设施 · withDocLock 内存泄漏修复 (T-0822)**：修正链式 Promise 与当前等待者引用对比逻辑，确保文档写入完成无后续等待者时即刻从 Map 中释放文档 ID；
- **界面交互 · 浮层焦点栈 Esc 仲裁修复 (T-0823)**：
  - 通知中心卡片改为仅在有活跃 card 时动态入栈，防止空 handle 阻断向下分发；
  - 搜索弹窗退出内部多选或 QuickLook 时返回 `"keep"`，避免整个弹窗过早出栈；
  - 发现工作台（主窗、关闭确认窗、保存视图窗）与常驻侧边栏 Dock 右键菜单全部接入焦点栈，修复 Esc 关闭失效问题；
- **AI 服务 · 模板智能展开诚实降级 (T-0824)**：为 `aiSmartExpandTemplate` 增加 try/catch 保护，离线或模型未配置时记录日志并安全回退原始正文；
- **生态协同 · 罗盘条目数动态徽标与穿透搜索增强 (T-0825)**：消除罗盘写死 `"常用 18 项"` 的硬编码，穿透搜索支持别名与简码匹配；
- **宿主健壮性 · 内核请求重试与时序加固 (T-0826)**：移除 `pushToSourceBlock` 中过早阻断重试的 `maxRetries: 0`；端到端自动化测试引入动态轮询与 `waitForFunction`，消除系统高频 I/O 带来的临界抖动。

## [0.10.82] — 2026-11-01

v0.10.82 本地正式发版：开箱即用套件市场（Starter Packs Hub）、行业专属场景套件与专属大纲文档一键新建、极窄单列悬浮迷你模式（Mini Mode · 1~9数字直达与折叠胶囊）、小驴全生态深层双向联动闭环（雷切复制契约对齐、管家/任务/拾遗/人脉/打卡动态宏矩阵展开、联邦搜索、剪贴板推送到管家备忘与 Epoch 6 标准事件信封）、真实思源宿主 24 步端到端 E2E 自动化门禁覆盖。

### 新增与核心体验突破
- **开箱即用行业套件市场 Starter Packs Hub (T-0808~T-0816 / Batch F12~F14)**：
  - 主面板底栏常驻「📦 开箱套件」入口（快捷键与点击直达），内置四大行业专属场景套件与通用扩展包：
    1. **商务与财务开票套件**（统一信用代码税号、专票资料卡片、公户转账、快递收件模板，配齐 `:tax`、`:fp`、`:addr` 等简码与拼音别名）；
    2. **电商客服与售后沟通套件**（发货延迟致歉、换货质检指引、退运费话术、好评引导，配齐 `:apology`、`:return` 等简码）；
    3. **研发协作与技术运维套件**（Git Conventional 规范、Docker 诊断、MySQL 慢查分析、Nginx 反代配置，配齐 `:git`、`:docker`、`:slowsql` 等简码）；
    4. **写作排版与学术规范套件**（Callout 警告块模板、GB/T 7714 国标文献、APA 论文引文、DOI 快速引用，配齐 `:callout`、`:doi` 等简码）；
    5. **通用综合包、Callout 结构化提示包、渐进反思复习包与引文包**；
  - **内容抽屉展开预览**：各套件卡片配备「👁 查看内容」抽屉，无需安装即可实时核阅该套件包含的标题、分类与标签；
  - **一键启用装入常用库**：点击「＋ 一键启用」秒级装入当前库，已存在的条目基于逻辑 ID 自动跳过，绝不重复污染您的库；
  - **思源笔记专属文档深度结合**：点击「📁 新建专属文档」即可在当前思源笔记本中一键创建《常用资产 · 场景套件》结构化大纲文档并自动纳管，正文与属性天然留在思源笔记中。
- **极窄单列悬浮迷你模式 Mini Mode (Batch F11)**：
  - 快捷键 `Alt+M` 或点击搜索栏 `📐` 随时切换极窄单列迷你悬浮模式（`.xlc-dialog--mini`），界面极窄无遮挡，适配侧边吸附分屏作业；
  - **1~9 键直达触发**：单列列表中前 9 项自动挂载微型序号徽标，按 `1` ~ `9` 直接插入、`Shift + 1` ~ `9` 直接复制；
  - **顶部拖拽把手与记忆吸附**：顶部配备拖拽条 `search.mini.drag-bar`，随心拖动并在本地持久化记忆停靠坐标；
  - **一键折叠悬浮胶囊**：点击折叠把手秒级缩为边缘微型胶囊 `search.mini.collapsed-pill`，点击即刻还原，桌面呼之即来挥之即去。
- **小驴生态全域联动与双向闭环 (T-0817~T-0820 / Batch F15)**：
  - **外部服务桥 (window.xiaolvCommon) 契约对齐雷切**：修复 `search`、`recent`、`get` 对外透出接口，为返回的 `CommonSnippet` 统一补充非空可用 `content` 正文字段，彻底解决外部小驴雷切（`siyuan-speed-switch`）全局检索回车复制与快门读取内容为空串的契约断点；
  - **全生态动态宏矩阵展开**：
    - `{{xlc:home:today}}` / `{{xlc:butler:today}}`：实时拉取「小驴管家」临期与逾期备忘清单；
    - `{{xlc:task:today}}`：实时拉取「任务视界」今日待办任务列表；
    - `{{xlc:glean:recent}}`：实时拉取「小驴拾遗」最新剪藏链接与金句摘录；
    - `{{xlc:contacts:recent}}`：实时拉取「小驴人脉」最近对接人名片；
    - `{{xlc:checkin:today}}`：实时拉取「小驴打卡」今日目标打卡清单；
    - 严格遵循超时熔断与全异常隔离原则，未安装兄弟插件时优雅降级为友好提示文本，零控制台报错；
  - **全域生态联邦搜索 (Federated Ecosystem Search)**：在常用语检索框中输入「待办」、「备忘」、「剪藏」、「打卡」或联系人姓名时，自动并行联合检索兄弟插件数据，在提供方分区一键回车插入或复制；
  - **剪贴板一键推送到小驴管家备忘**：剪贴板历史卡片增设 `📋` 动作按钮（`item.promote-to-home`），临时复制的内容一键转为管家待办备忘，按钮即时反馈为「✓ 已推备忘」；
  - **Epoch 6 统一事件总线标准信封**：所有对外广播的条目增删改事件统一升级为包含 `v: 1`、`source: "xiaolv-common"`、`eventId`、`at`、`payload`、`idempotencyKey` 的标准信封，并平铺保留旧协议字段以实现 100% 前后向兼容。

### 缺陷修复与工程加固
- **端到端 E2E 真实宿主自动化套件扩展至 24 步（25 断言全绿通过）**：
  - `pnpm e2e:isolated` 流水线全面扩容，在真实思源独立内核与 Chromium 宿主前端中逐项执行建库、导入、简码、变量预设、文本工具、批量属性、三档视口、剪贴板沉淀、多段超级块、Dock 拖拽、快编回写、跨组件联动、真笔记插入、块标收录、直改同步、手写纳管、斜杠菜单、套件市场、外部桥契约、动态宏矩阵、管家备忘流转与迷你模式，全数 25/25 步通过；
  - 经受严格负向探针故障注入实证（违规断言精准拦截退出）。
- **全套质量门禁全绿验证**：
  - `pnpm run check`: 0 errors（TypeScript 静态检查通过）；
  - `pnpm run check:ui`: 0 violations（语言包双语对齐、%s 占位符完备、零 prompt/alert、零未转义 innerHTML 插值）；
  - `pnpm run check:viewport`: 12/12 通过；
  - `pnpm test`: 1223/1223 全绿通过；
  - `pnpm run test:ui`: 50/50 界面快照全数渲染通过；
  - `pnpm run test:ix`: 79/79 交互审计全数通过；
  - `pnpm run benchmark`: 微基准压测大幅优于门禁阈值；
  - `pnpm run build`: 输出干净优化的 `package.zip`（750 KB）。

## [0.10.81] — 2026-11-01

v0.10.81 本地正式发版：剪贴板历史开箱即用与上限档位设置、一键沉淀转正常用语（智能注解自动剥离与拼音别名推导）、Protyle 行内简码快速展开（斜杠菜单原生直达）、彻底消除焦点紫框并融入原生主题色、交互式 4 步新手实操引导与设置页排版规范化。

### 新增与核心体验突破
- **剪贴板历史开箱即用与容量设置 (T-0775)**：`clipboardHistoryEnabled` 调整为默认开启，开箱即可暂存复制内容，仅保存在本地侧车绝不上云；默认容量 30 条，设置面板提供 30/50/80/100 档位及自由输入（严格上限 100 条防止内存膨胀）；增加一键清空剪贴板按钮保护本地隐私。
- **剪贴板条目一键沉淀转正常用语 (T-0776)**：剪贴板（`clipboard`）范围条目行右侧增设 `⭐`（一键沉淀为常用语，快捷键 `Alt+S`）与 `✎`（编辑后沉淀）；自动调用 `parseSnippetAnnotations` 智能识别并剥离尾部 `@标签`、`18588888888@手机号`、`[开票税号]`、`user@domain.com @说明` 与 `// 注释`；入库正文自动保持为纯净号码或税号，提取标题与标签（`["剪贴板", "手机号"]`），分类自动归入 `常用`，并根据标题自动推导拼音首字母缩写别名（如 `sjh`）；沉淀成功即时变为 `✓ 已沉淀为常用语` 禁用防重。
- **Protyle 行内简码快速展开与斜杠直达 (T-0777)**：思源 Protyle 编辑器斜杠菜单增设 `/剪贴板历史`（`/jtb`、`/clip`）；自动扫描库内含简码（`:shortcode`）与别名（`alias`）的高频条目，动态注册为 `⚡ 标题 [简码]` 原生斜杠指令；用户在笔记中输入 `/sjh` 或 `/phone` 即可在光标处秒级直达，无变量直接插值，有变量唤起轻量填充卡。
- **彻底消除焦点紫框与淡紫投影 (T-0773)**：移除 `tokens-r187.scss` 对 `--b3-theme-primary` 的强行覆写，将聚焦环（`:focus`、`:focus-visible`）、高亮行背景（`.xlc-row--active`）彻底解耦并绑定至思源原生主题色（`var(--b3-theme-primary)` / `#3575f0`）；为搜索框补充 `:focus` 零边框/零轮廓/零阴影保护。
- **专门场景示例文档与交互式新手引导 (T-0773)**：极速一键建库自动生成 17 篇生产级示例文档（手机号、备用电话、客服邮箱、对接邮箱、税号、开票卡片、收件地址、客服话术与常用 SQL/Git 命令）；主面板底栏与设置中心常驻 4 步交互式新手实操引导（`guide-dialog.ts`），所见即所得演示智能注解剥离规则。
- **设置页字号层级规范化与模板卡片化 (T-0774)**：修复设置行继承 16px 导致说明大于按钮的缺陷，统一为 14px 主文案与 12.5px 辅助说明；5 套预置模板重构为整洁卡片，按钮独立排布彻底消除挤压换行。

### 缺陷修复与工程加固
- **修复全域检索条目块 ID 错配与文档跟踪稳定性**：规范全域条目真实 22 位块 ID 解析；Protyle 页签切换与文档跟踪状态自愈；发现撤销与批量删除增加 Windows 文件锁保护重试。
- **全套质量门禁全绿验证**：单元测试提升至 1182/1182 项全绿（含严格负向故障注入）；UI 契约检查 0 违规；三档视口可见性 12/12 通过；隔离内核 E2E（12/12 内核链路、11/11 发现收录、21/21 真实思源全交互测试）全数通过。

## [0.10.80] — 2026-10-31

v0.10.80 本地发版：多段正文超级块容器落地（内置示例包 25/25 全部可装）、界面减法与可搜索「文本工具」抽屉、多缩放视口主按钮首屏可见性门禁与 Electron 兼容加固。

### 新增与架构突破
- **超级块单容器承载多段正文 (`kramdown.ts`, `library.ts`, ADR 0165 / T-0752)**：多段正文、有序/无序列表、引用块、表格与混合结构统一包裹为单个超级块（`{{{row ... }}}`）写入库文档，单次 `appendBlock` 只产生 1 个顶层块 ID；针对真内核 `updateBlock` 重建块会清空自定义属性及行首 `{{` 被解析为 `query_embed` 的两个宿主特性，补齐更新后属性原样重贴与行首零宽空格保护、读回剥离宿主块 IAL；内置「常用内容示例」从 8/25 提升至 **25/25 全部可安装**（5 套内置模板包共 43/43 经隔离内核 3.8.9 实测全部写入并逐条回读一致）。

### 界面减法与交互修复
- **工具栏与动作菜单「文本工具…」折叠检索 (T-0754)**：新建/编辑表单 `.xlc-varbar` 默认只展示 10 个高频核心变量按钮，其余约 207 个扩展宏与文本格式化按钮收进可折叠、支持实时搜索的「🛠 文本工具…」抽屉，将捕获表单高度从 2827px 收敛回单屏；条目动作菜单 `.xlc-menu` 将约 180 个文本转换项收进可搜索的「🛠 文本工具…」入口；移除主搜索弹窗顶部 `.xlc-metrics-strip` 统计横带，顶部快捷键提示从 19 项精简为 5 项核心键。
- **消除 `window.prompt` / `window.alert` 与裸语言键 (T-0753)**：新增 `openTextPromptDialog` 与 `openInfoDialog` 替换批量加删标签、设分类、变量预设命名与字宽统计中在 Electron 宿主失效或阻塞的 `window.prompt` / `window.alert`；补齐 `reindex`、`filterCommon`、`syncDiffBtn` 双语词条，修复侧栏 `t("copied")` 漏传 `%s` 参数，Dock 侧栏动作复用主搜索的 `executor.run` + `openVariableFillCard` 路径；剪贴板历史改为默认关闭（`clipboardHistoryEnabled: false`），需用户在设置中主动开启且保留已有记录。

### 工程门禁
- **新增静态 UI 契约门禁与三档视口门禁 (T-0753)**：截图 Harness 直接使用生产 `zh-CN.json`；新增 `pnpm run check:ui`（双语键集与 `%s` 对齐、`t(...)` 实参校验、禁用 `prompt`/`alert` 与未转义 `innerHTML` 插值）和 `pnpm run check:viewport`（100% `1280×720`、125% `1024×576`、150% `853×480` 下四大弹窗主按钮在视口内且 `elementFromPoint` 可点中），均完成破坏性负向注入验证。

## [0.10.79] — 2026-10-31

v0.10.79 本地正式发版：存量材料单一事实源收敛、`:shortcode` 简码全链路闭环、多源同步比对与相邻块探针缺陷修复、动态宏求值一致性对齐与 README 全景优化。

### 修复（已有功能问题）
- **修复多源同步冲突比对与合并 (`settings-dialog.ts`, `sync-diff.ts`) 正文丢失与策略错配 (TD-001)**：修复导入标准 JSON 导出包时遗漏 `it.kramdown` 字段导致远端正文被读为空串的问题；补全本地与远端条目的 `alias`、`shortcode`、`url`、`targetBlockId` 与真实 `kramdown` 读取；合并执行时按 `update`（`overwrite` 覆盖更新）、`create`/`fork`（`rename` 并生成合法 `xlc-...` 逻辑 ID）和 `delete` 精准分流。
- **修复相邻块语境探针 (`Alt+J`) 与侧栏分类组头的未转义 `innerHTML` 注入缺陷 (TD-002)**：`dialog.ts` 相邻块探针改用安全文本节点挂载，`dock-view.ts` 分类组头与菜单执行 HTML 实体转义，彻底消除含 `<script>` 或泛型代码 `<T>` 时的吞字与注入隐患。
- **修复编辑弹窗 (`openEditDialog`) 标签切分、侧栏联动与物理块 ID 回退缺陷 (TD-003)**：修复 `index.ts` 编辑弹窗 `/[,,]/` 笔误，支持中英文逗号、顿号、分号与空白切分标签；编辑保存后调用 `notifyExternalDataChange()` 同步刷新 Dock 侧栏；修复侧栏 `isSourceMissing` 误传逻辑 ID 的问题；修复侧栏 `Alt`/`Shift` 拖拽与右键复制块引用时优先回退物理块 `entry.blockId`；修复雷切桥硬编码旧版本号，统一绑定 `PLUGIN_VERSION`。

### 新增与补齐（半成品收口）
- **`:shortcode` 简码触发全链路闭环 (TD-004)**：在新建表单（`capture.shortcode`）与编辑弹窗（`edit.shortcode`）补齐简码输入框及 `:别名` 自动归一化回退；打通 JSON 导入导出（`importer.ts`）、Markdown 模板包双向读写（`export-markdown.ts`/`import-markdown.ts`）、Espanso `:trigger` 自动提取、防伪签名 `computeBundleChecksum` 校验、`service.save/update/recall` 协议直达以及 Dock 侧栏 `.xlc-badge--shortcode` 徽标展示与 `Tab` 键直达插入。
- **动态宏预览与执行求值一致性及光标偏移透传 (TD-005)**：`listPlaceholders` 完整识别 `{{doc.title}}`、`{{doc.path}}` 与 `{{date+Nd}}`，确保执行器按需拉取当前文档信息并使预览与实际插入/复制结果 100% 一致；`ActionExecutor` 与 `service.resolve` 计算并透传 `cursorOffset` 光标落点偏移；Dock 侧栏底部抽屉接入含宏条目的源码/展开双态实时预览。
- **变量填写历史记忆清理、JSON 转键值对与层级批处理接线 (TD-006)**：设置中心「变量与插入」分区新增变量填写历史记忆计数展示与一键清空按钮（`settings.variable-memory.clear`）；动作菜单与表单格式栏双向接入 `jsonToProperties`（`✦ JSON转键值`）；`BatchTagCategoryPatch` 接入 `renameCategoryPrefix`、`reparentCategory`、`renameTagPrefix` 层级治理；`dialog.ts` 虚拟列表与快捷键栏接入 `calculateVirtualScrollWindow` 与 `detectShortcutConflicts`。

### 文档与工程门禁
- **存量材料盘点与单一事实源整合**：建立 [`docs/todo-pool.md`](./docs/todo-pool.md) 统一待办池与原型对照表，归档过期原型至 `docs/design/archive/prototype-r187.html`。
- **README 优化**：首屏聚焦解决痛点，补齐安装与升级方式、设置项明细表与常见问题 (FAQ)，更新日志仅展开最新 `v0.10.79` 并折叠历史版本。
- **全套质量门禁**：单元测试提升至 **1162/1162 项全绿**，通过负向突变验证，UI 生产渲染截图与 77/77 交互审计全部通过，保留上一版可回滚产物 `package-v0.10.78.zip`。

## [0.10.78] — 2026-10-30

v0.10.78 本地正式发版：全链路可用性闭环、六大视觉现代品质规范落地、全面重构面向使用者的说明书。

### 新增与优化
- **六大现代视觉语言系统落地**：
  - 双层底色漂浮体系：主题色（243°）派生极浅同族底色（`#f6f6fb`，L=97.6%）与纯白卡片形成 2.4% 微差自然浮动；
  - 两色严格解耦：紫罗兰主色专司交互操作，翡翠绿（色轮偏移25°）专司使用频次与正向数据统计；
  - 节奏重音深色对比块：数据透视引入明度 11.5% 的主题相深色卡，搭配反白文字与近 3 倍大字阶落差；
  - 材质微阴影与透明发丝线：双层软漫射投影取代生硬描边，分割线弱化为 7% 透明度发丝线；
  - 不对称动效曲线：进入偏快缓出（140ms）、退出干脆（110ms），按钮按下收拢为 `scale(0.98)` 微触感；
  - 全流程数字等宽：序号、计数、行号显式声明 `tabular-nums`，中文字重严格三档收敛。
- **全链路可用性断点彻底闭环**：
  - 修复 P0 级光标停在正文未划选时无法保存当前块的重大缺陷（折叠态光标准确定位所在块 ID）；
  - 命令面板专属命令（`insertCmd`/`copyCmd`/`openSourceCmd`）行为独立分派，兑现承诺动作；
  - 更多操作菜单新增单条条目一键加入连续取用队列（`⌥⇧Q`），消除多选模式绕路；
  - 修复 CSV/TSV 字段映射向导下拉选项为空白的选择器缺陷，支持自动智能推断与动态表头列名预览；
  - 修复多源同步冲突比对模态框未挂载思源 Dialog 宿主的断点，并在设置中心数据管理区正式开放入口；
  - 消除安全脱敏配置弹窗嵌套双标题栏与双重边框的结构问题。
- **面向使用者的全景文档重写**：完整覆盖三步极速上手、各面板使用指南、设置参数默认值影响、全量快捷键速查表、FAQ 故障排查及纯本地数据隐私说明。
- **全套质量门禁**：单元测试通过数扩增至 **1045/1045 项全绿**，双向严格负向突变注入验证（突变 149）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.77] — 2026-10-30

导出脱敏配置弹窗结构优化与样式收敛。

### 新增与优化
- **消除脱敏配置弹窗双重容器与双标题栏嵌套 (`export-sanitizer-modal.ts`)**：将内层表单重构为纯净的 `.xlc-export-sanitizer-form` 内容层，挂载宿主 Dialog 时由 `mountPlatformDialogTitleWrap` 统一接管外层标题栏，彻底消除多余的内层重复标题栏与双重分割线。
- **脱敏弹窗样式卡片化与令牌对齐 (`index.scss`)**：为 `.xlc-export-sanitizer-modal` 补充规范的半透明发丝分割线、自适应标签间距与等宽自定义词典文本框。
- **全套质量门禁**：单元测试通过数扩增至 **1045/1045 项全绿**，双向严格负向突变注入验证（突变 149）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.76] — 2026-10-30

同步差异比对弹窗真实宿主挂载与数据管理设置面板闭环。

### 新增与优化
- **同步比对模态框接入真实思源 Dialog 宿主 (`sync-diff-modal.ts`)**：在浏览器环境下通过 `new Dialog()` 真实实例化宿主容器，注入 `xlc-sync-diff-modal` 结构与品牌标题栏；取消与确认按钮调用 `dialog.destroy()` 完成安全销毁，彻底解决孤立容器无法在真实宿主呈现的问题。
- **设置中心数据管理区接入「同步冲突比对与合并 (Diff Sync)」入口 (`settings-dialog.ts`)**：在数据管理区增加「⚡ 同步冲突比对」操作按钮；点击唤起文件选择器，读取外部 JSON 与当前库进行精细化 Diff 比对，并在确认后执行合并落库与广播刷新。
- **全套质量门禁**：单元测试通过数扩增至 **1044/1044 项全绿**，双向严格负向突变注入验证（突变 148）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.75] — 2026-10-30

CSV/TSV 交互向导列映射闭环、动态列选项生成与智能初次推断。

### 新增与优化
- **向导动态列选项与字段标签闭环 (`csv-tsv-wizard.ts`)**：为 6 个映射字段（标题/正文/分类/标签/别名/链接）配备统一的业务标签与响应式网格容器；表格解析后动态生成包含列序号与表头预览的 `<option>` 集合，彻底解决界面呈现空白下拉框的缺陷。
- **智能表头识别与初次自动推断联动**：在文本粘入表格解析后，若所有字段未曾配置，自动触发 `inferColumnMapping(grid)` 初次智能推断；用户粘完立等可预览前 5 行解析条目，免除多余手动点击。
- **向导映射面板卡片化与样式收敛 (`index.scss`)**：为字段映射面板加入 `.xlc-wizard-mapping-row` 与 `.xlc-wizard-field-item` 现代白卡浮动样式与响应式网格对齐。
- **全套质量门禁**：单元测试通过数扩增至 **1043/1043 项全绿**，双向严格负向突变注入验证（突变 147）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.74] — 2026-10-30

UI 待办清单全面闭环、搜索历史单行横流、指示符光学对齐与呼吸感多选高亮。

### 新增与优化
- **搜索历史栏单行横流与无缝滚动 (UI-01)**：将 `.xlc-search-history-bar` 调整为单行 `flex-wrap: nowrap; overflow-x: auto;` 并隐藏滚动条，标签胶囊禁止挤压收缩，消除历史词较多时垂直折行挤占列表视口的问题。
- **侧栏分类树展开指示符光学中线对齐 (UI-02)**：为 `.xlc-dock-group-arrow` 声明 `inline-flex` 垂直居中，消除 Windows 平台各字族下的 1px 基线偏差，与分类标题中线完美对齐。
- **变量卡多选胶囊通透呼吸感高亮 (UI-03)**：选中态由原色实底升级为半透明淡薰衣草底 `background-color: var(--xlc-lavender)`，搭配主色文字与发丝边框，兼顾清晰识别与精致通透感。
- **发现面板状态行间距栅格化 (UI-04)**：显式将状态行操作间距收敛为 `gap: var(--xlc-space-2)`（8px），严格对齐 4/8 栅格系统。
- **全套质量门禁**：单元测试通过数扩增至 **1042/1042 项全绿**，双向严格负向突变注入验证（突变 146）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.73] — 2026-10-29

对外承诺入口可用性深度审计、P0 选区折叠断点修复、命令面板模式分流与单条取用队列入队。

### 新增与优化
- **修复 P0 选区折叠态 blockId 丢失断点 (`getSelectionInfo`)**：在光标停在正文块内但未划选文字时（`isCollapsed === true`），继续向上回溯取得所在块 ID，彻底解决右键“保存当前块为常用”和快捷键 `⌥⇧B` 误判为“未找到光标所在的块”的核心缺陷。
- **命令面板模式精准分流兑现 (`insertCmd`, `copyCmd`, `openSourceCmd`)**：为命令面板专属命令赋予明确的 `defaultActionMode`；用户点击“搜索并复制常用条目”按 Enter 直接复制纯文本，“搜索常用条目并打开来源”按 Enter 直接打开来源文档/源块，彻底解决名实不符问题。
- **条目更多操作菜单新增单条一键加入取用队列**：在条目 `…` 菜单中新增“📋 加入连续取用队列 (⌥⇧Q)”，支持单个高频条目直接入队，无需进入多选模式绕路。
- **侧栏快捷键引导提示强化**：在 `⌥⇧D` 切换侧栏命令中增加移动端模式防护与元素未显示时的引导 Toast。
- **全套质量门禁**：单元测试通过数扩增至 **1038/1038 项全绿**，双向严格负向突变注入验证（突变 145）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.72] — 2026-10-29

视觉辨识度进化、双层底色关系、操作/数据两色分工、深色重点对比块与不对称缓出动效。

### 新增与优化
- **双层底色与白卡漂浮架构 (`tokens-r187.scss`)**：以主题色色相（243°）为基准派生明度 97.6% 极浅同族画布底色（`#f6f6fb`），内容列表与卡片取纯白（`#ffffff`），明度差精准控制在 2.4%（小于 3%）；配合双层近远叠加微阴影（`--xlc-shadow-float`）营造通透漂浮感；深色模式画布取微冷紫相近黑（`#161522`），对比度达 14.2:1。
- **操作语义与数据语义两色严格分工**：主题色 `--xlc-accent`（紫罗兰）专司按钮、选中、焦点环等操作语义；从色相偏移 25° 派生正向数据翡翠绿 `--xlc-data-accent: #059669`（暗色 `#34d399`），专司使用频次、热力与命中统计，两色严格解耦不互换。
- **深色重点对比块与大字阶层级**：在数据透视与重点卡片引入明度 11.5% 的主题相深色底 `--xlc-dark-card: #171622`，配反白文字与翡翠绿数据点缀，形成空间视觉节奏上的重音；主数据大数字（22px~24px）与辅助文字（11px）形成近 3 倍尺寸阶梯。
- **不对称动效曲线与微触感反馈**：引入进入缓出曲线 `--xlc-ease-in: cubic-bezier(0.16, 1, 0.3, 1)`（120~140ms）与退出干脆曲线 `--xlc-ease-out: cubic-bezier(0.4, 0, 1, 1)`（100~120ms）；按键按下收拢为 `scale(0.98)` 微触感；分割线弱化为半透明发丝线 `--xlc-line: rgba(44, 43, 62, 0.07)`。
- **全套质量门禁**：单元测试通过数扩增至 **1035/1035 项全绿**，双向严格负向突变注入验证（突变 144）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.71] — 2026-10-29

Dock 侧栏键盘上下焦点漫游与快捷插入、CSV 转列表宏与 URL Query 构建引擎。

### 新增与优化
- **Dock 侧栏全键盘无鼠标操作 (`DockView`)**：搜索框支持 `ArrowDown` 与 `ArrowUp` 平滑漫游高亮列表行，视口自动滚动至当前聚焦项；按 `Enter` 快速插入当前选中条目，按 `Ctrl+Enter` / `Meta+Enter` 快捷复制正文。
- **CSV/TSV 智能解析为 Markdown 列表引擎与动态宏 (`csvToList`)**：支持将逗号、制表符等分隔的多项文本一键转为 Markdown 无序列表（`- item`）或有序编号列表（`1. item`）；扩展动态宏 `{{xlc:csv:list|苹果, 香蕉}}`、`{{xlc:csv:numbered|步骤1, 步骤2}}`、`{{xlc:csv:list|\t|Col1\tCol2}}`。
- **Key-Value 键值对安全序列化构建 URL Query 引擎与动态宏 (`buildUrlQuery`)**：支持从多行 `k=v` 键值文本安全序列化生成标准 URL Query 串，自动拼接于指定目标地址；扩展动态宏 `{{xlc:url:query|k=v|https://api.io}}` 与 `{{xlc:url:build|from=search}}`。
- **全套质量门禁**：单元测试通过数扩增至 **1030/1030 项全绿**，双向严格负向突变注入验证（突变 143）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.70] — 2026-10-29

Dock 侧栏分类折叠跨刷新记忆保持、URL 结构化提取引擎与多行前缀/后缀装饰宏。

### 新增与优化
- **Dock 侧栏分类折叠记忆机制 (`DockView`)**：接入共享分类折叠状态集合，无论侧栏重新创建还是通过差量广播静默刷新，用户折叠分类偏好均精确保持，避免被刷新冲刷展开。
- **URL 结构化组件提取引擎与动态宏 (`extractUrlComponent`)**：实现 URL 安全解析，支持精准提取 query 参数、主机名、路径与协议；扩展动态宏 `{{xlc:url:param|key|url}}`、`{{xlc:url:host|url}}`、`{{xlc:url:path|url}}`、`{{xlc:url:protocol|url}}`。
- **多行文本批量前后缀装饰引擎与动态宏 (`prefixLines`, `suffixLines`)**：支持批量为多行文本添加前缀或后缀（自动保护纯空行），并支持首尾空格裁剪；扩展动态宏 `{{xlc:line:prefix|前缀|多行文本}}`、`{{xlc:line:suffix|后缀|多行文本}}`、`{{xlc:line:trim|多行文本}}`。
- **全套质量门禁**：单元测试通过数扩增至 **1026/1026 项全绿**，双向严格负向突变注入验证（突变 142）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.69] — 2026-10-29

视觉与感知层现代化、系统三档设计令牌收敛与无障碍强化。

### 新增与优化
- **统一系统三档设计令牌与层次收敛 (`tokens-r187.scss`)**：以原型规范为基线建立 `--xlc-shadow-sm`、`--xlc-shadow-md`、`--xlc-shadow-lg` 统一向下投影体系，深浅模式对称派生，暗色非死黑反色，主正文对比度达到 14.1:1；定义状态（120ms）、进出（160ms）、空间（200ms）三类平滑动效曲线。
- **全量清理样式表硬编码与拟物残留 (`index.scss`)**：彻底消灭 59 处十六进制硬编码色值（0 hex 残留）；清除 4 处拟物渐变按钮（`linear-gradient`，0 残留）；清理所有脏感凹陷内阴影（`box-shadow: inset`）；散乱阴影收口至三档统一标准。
- **控件 8 态规范与三级按钮层级**：全面规范按钮与输入框 8 种交互状态（默认、悬停、按下、聚焦、选中、禁用、忙态、错误），去除弹跳位移，收敛为 `scale(0.98)` 微触感反馈；按钮统一收敛为 Primary、Secondary/Outline、Ghost 三级标准。
- **排版质感与无障碍强化**：全局注入数字等宽排版，为序号、使用次数、行号、日期等声明 `font-variant-numeric: tabular-nums`；完善 `@media (prefers-reduced-motion: reduce)` 全局零延迟动效阻断。
- **全套质量门禁**：单元测试通过数扩增至 **1022/1022 项全绿**，双向严格负向突变注入验证（突变 141）精准拦截通过，25 张 UI 渲染截图与 77/77 交互审计全部通过。

## [0.10.68] — 2026-10-29

Dock分类树状折叠大纲、高级拖拽多模态注入、右键上下文菜单与端到端体验深度加固。

### 新增与优化
- **分类多维树状折叠大纲 (`DockView`)**：Dock 侧栏浏览态全面支持按分类聚合为树状折叠组头（包含展开指示符 `▾`/`▸` 与条目计数微标），支持各分类独立折叠/展开并自适应记忆状态；搜索过滤时无缝切换为扁平检索模式。
- **高级拖拽多模态注入 (Drag & Drop Modalities)**：侧边栏条目支持修饰键快捷拖拽——按住 `Alt` 拖入正文自动生成思源双链块引用链接（`((id 'title'))`），按住 `Shift` 拖入自动生成同步嵌入块语法，普通拖拽注入标准 Markdown 正文。
- **侧栏右键上下文菜单 (Dock Context Menu)**：条目行支持右键唤起专属轻量快捷菜单，支持一键插入、复制纯文本、复制块引用、打开来源块、切换收藏与快捷编辑。
- **端到端体验缺陷系统加固**：
  - **P0 录入草稿防丢失**：新建表单误按 Esc 或遮罩关闭时，自动暂存内存会话草稿，重开表单时提供“恢复草稿”横幅，彻底杜绝手打内容意外丢失；
  - **P1-1 多选 Esc 保护**：多选模式下按 Esc 优先退出多选模式，防止搜索弹窗误关导致勾选状态全部丢失；
  - **P1-2 换库即时联动**：设置面板切换内容库文档时，通过统一总线即时驱动 Dock 侧栏无感差量刷新；
  - **P1-3 路径快捷清除**：搜索框支持 `Alt+Backspace` 一键清除 `in:` 路径限定符；
  - **P2-1 极限窄屏防挤压**：为侧栏微标增加 `min-width: 28px` 与 `flex-shrink: 0`；
  - **P2-2 别名实时查重**：新建表单别名输入框增加 150ms 防抖查重，冲突时行内实时呈现黄色预警微标。
- **全套质量门禁**：单元测试通过数扩增至 **1016/1016 项全绿**，双向严格负向突变注入验证（突变 138 ~ 140）拦截通过。

## [0.10.67] — 2026-10-29

新增侧边栏 (Dock) 原生常驻视图、HTML5拖拽上屏与常驻货架交互支持。

### 新增与优化
- **侧边栏 (Dock) 原生常驻视图 (`DockView`)**：全面接入思源官方 `addDock` 契约（默认吸附于右上侧栏 `RightTop`），专为 240px~360px 纵向窄屏打造单列高密度常驻货架，与居中快捷弹窗互补，满足边写边选、连续调用的常驻工作流。
- **原生 HTML5 拖拽落块支持 (Drag & Drop)**：侧栏列表项原生支持 `draggable` 拖拽数据传输，用户可按住任意常用条目直接拖入思源编辑器任意段落间，松手即刻落块。
- **悬停快捷胶囊与微型折叠抽屉**：鼠标悬停条目即浮现快捷操作（`＋` 插入并保护光标不抢焦、`⧉` 复制纯文本、`★` 切换收藏）；单击条目在底部展开微型抽屉预览，支持 Callout/代码高亮与主操作。
- **双向无感差量广播联动 (`notifyExternalDataChange`)**：建立内容库更新总线，弹窗与侧栏双向联动，任何新建、编辑、删除、收藏或导入均实时差量同步，且严格保持侧栏当前滚动位置。
- **全局命令与移动端降级**：注册全局命令 `xiaolv.common.toggleDock`（快捷键 `⌥⇧D`）一键切换展开/收起侧栏；在移动端（`isMobile`）诚实降级为底部工具栏，不产生无效 DOM。
- **全套质量门禁**：单元测试通过数扩增至 **1011/1011 项全绿**，双向严格负向突变注入验证（突变 137）拦截通过。

## [0.10.66] — 2026-10-29

全方位质量加固、右键菜单智能分流、搜索未命中回车自愈与界面交互深度优化。

### 新增与优化
- **右键菜单智能上下文感知分流**：根据当前编辑器是否有划选文本精准分流——有选区时展示选区包裹与划选保存，无选区时展示常用调用、当前块捕获与文档发现，彻底杜绝主右键菜单过度平铺臃肿。
- **搜索无结果一键自愈新建 (`newItem`)**：当检索结果为空且输入框有输入内容时，按 `Enter` 键直接触发将当前输入词带入新建常用语表单，打造 0 鼠标点击心流自愈闭环。
- **作用域过滤输入保护**：移除输入时强制打回 `all` 的异常行为，全面恢复在收藏、最近、剪贴板等作用域下的关键词二次搜索过滤。
- **表格转置上下文正文保护 (`transposeMarkdownTable`)**：智能识别表格区块边界，转置后完整保留表格前后的说明段落与上下文文本。
- **预览窗格动作栏流动排版**：重构 `.xlc-pane-foot` 为自适应流动布局，消除多按钮横向溢出被右侧边框截断的问题。
- **设置面板顶部粘性胶囊导航**：增加 `📦 库配置`、`⚙️ 偏好设置`、`🤖 AI模型`、`🔍 搜索配置`、`🏥 健康体检`、`⚡ 外部联动`、`💾 数据导入导出` 7 大分类快速导航胶囊，一键平滑滚动直达。
- **表单多行输入弹性缩放**：新建表单与快速编辑支持 `resize: vertical` 垂直拉伸与 `50vh` 视口高度保护，显著提升长代码与复杂模板编辑体验。
- **Quick Look 响应式与设计令牌统一**：大卡片样式对齐 R187 令牌体系，设定 `max-width: min(720px, 92vw)` 保证窄屏与分屏呼吸边距，补充高对比度适配。
- **Markdown Callout 告警卡片化原生预览 (`previewRenderer`)**：富文本预览引擎全新支持识别 GitHub/Obsidian 规范的 Callout 语法（`> [!NOTE]`、`> [!TIP]`、`> [!WARNING]`、`> [!DANGER]`、`> [!IMPORTANT]` 等），在主工作台与 Quick Look 大卡片中结构化渲染为高质感提示卡，呈现专属色彩边框、语义化图标（💡/🚀/⚠️/🛑/📌）与正文排版，并在 forced-colors 高对比度模式下赋予专属边框保护。
- **JSON 路径查询增强与原型链安全防御 (`queryJsonPath`)**：属性路径 tokenizer 深度重构，完美支持嵌套引号的方括号复杂语法（如 `settings["api.key"]`、`items[0]['id']`）；严格落地自有属性安全审查（`hasOwnProperty`），坚决拦截 `toString`、`constructor`、`__proto__` 等原型链穿透，杜绝原生函数字面量泄露。
- **Markdown 表格等宽美化列补齐修复 (`beautifyMarkdownTable`)**：针对表头列数少于数据行单元格数的不对称表格，自动补齐表头空单元格与分隔线，彻底杜绝表格美化后列数破损与竖线错位。
- **Callout 转换容错前置空行 (`formatMarkdownCallout`)**：在文本包装或一键剥离还原时，智能容错并跳过文本前置的空白行与连续换行，精准锚定首个有效 Callout 头部。
- **文档与展示体验全面升级**：重新梳理提炼插件整体定位与核心功能全景，更新日志规范化仅展示最新内容并将历史版本优雅折叠收起。
- **全套质量门禁**：单元测试通过数扩增至 **1010/1010 项全绿**，双向严格负向突变注入验证（突变 130 ~ 136）拦截通过。

## [0.10.65] — 2026-10-29

Markdown表格等宽美化、JSON路径查询宏与Callout告警提示块转换。

### 新增与优化
- **Markdown 表格等宽对齐与视觉美化引擎 (`beautifyMarkdownTable`)**：纯函数支持自动计算中英 CJK 双倍宽度的各列最大列宽，智能填充空格使整张表格在源码视图下完全垂直对齐，自动重构标准化分隔线；动作菜单接线「✨ 美化对齐 Markdown 表格列宽并复制」，表单格式栏接入「✦ 表格列宽美化」。
- **JSON 数据路径安全提取与查询引擎 (`queryJsonPath`) 与 `{{xlc:json}}` 动态宏**：纯函数支持基于属性路径与数组下标安全提取深层字段（如 `user.roles[0].name`、`status`），支持顶层键名列表（`keys`）与美化格式化；扩展动态宏体系 `{{xlc:json|user.name|{"user":{"name":"Alice"}}}}`、`{{xlc:json:keys|...}}`、`{{xlc:json:pretty|...}}`；动作菜单接线「🔍 提取 JSON 顶层键名并复制」，表单变量栏补充 `{{xlc:json|key|JSON}}`，格式栏接入「✦ 提取JSON键」。
- **Markdown Callout 告警提示块智能包装与转换引擎 (`formatMarkdownCallout`)**：纯函数支持将文本或现有引用块快速包装为 GitHub/Obsidian 规范的 Callout 警告块（`> [!NOTE]`、`> [!TIP]`、`> [!WARNING]` 等），支持折叠语法（`> [!NOTE]- 标题`）与一键纯净剥离；动作菜单接线「💡 包装为 Callout 提示块 (> [!NOTE]) 并复制」，表单格式栏接入「✦ 包装Callout」。
- **全套质量门禁**：单元测试通过数正式跨越 **1000/1000 项全绿**里程碑，双向严格负向注入验证通过。

## [0.10.64] — 2026-10-29

全面质量优化、生命周期治理、语法高亮与交互稳定性提升。

### 新增与优化
- **生命周期零泄漏治理**：完善搜索弹窗、字段映射向导与变量表单的原生关闭清理流程，消除悬挂的全局 `pointerdown` 监听器、`visualViewport` 视口监听、长按及防抖计时器；弹窗关闭时自动无损还原编辑器焦点。
- **异步健壮性与防 UI 锁死**：强化快编弹窗（Quick Edit）与动作调用异常处理流程，使用官方 `toErrorMessage` 规整错误回执，失败时安全恢复按钮并友好提示；消除空指针潜在风险。
- **UI 一致性与语法高亮对齐**：对齐预览渲染器与设计令牌的词法 CSS 类名，全面恢复 Markdown、TS、JSON、SQL 等代码块的多彩高亮；修复选区包围模式横幅样式；标准化弹窗按钮尺寸与暗黑主题色阶。
- **核心路径性能与安全防御**：重构正则分组重组与敏感词屏蔽为单遍线性扫描，彻底消除循环内动态正则创建；增加超大宽度安全截断杜绝 `RangeError`；为宏引入 ReDoS 安全过滤；优化 Tab 键焦点检测避免强制同步重排（Layout Thrashing）。
- **全套质量门禁**：单元测试通过数增至 997/997 项全绿通过，双向严格负向注入验证通过。

## [0.10.63] — 2026-10-29

Markdown标题层级序号编排剥离、任务进度条宏与表格行列转置。

### 新增与优化
- **Markdown 标题层级序号自动编排与剥离引擎 (`numberMarkdownHeadings`)**：纯函数支持为多级 Markdown 标题自动生成十进制递增层级序号（如 `1.`、`1.1`、`1.1.1`），支持自定义末尾点号与生效起止层级，严格避开代码围栏保护注释，支持 `mode: "strip"` 一键安全剥离多级数字序号；动作菜单接线「🔢 为各级标题编排递增层级序号并复制」与「🧹 一键剥离标题层级数字序号并复制」，表单格式栏接入「✦ 标题编序号」与「✦ 标题剥序号」。
- **Unicode/ASCII 任务进度条度量生成器 (`formatTaskProgressBar`) 与 `{{xlc:progress}}` 动态宏**：纯函数支持基于完成数/总数或直接百分比生成图形化进度条，支持 `block`（方块 `[███████░░░]`）、`circle`（圆点 `[●●●○○]`）与 `ascii`（箭头 `[===>      ]`）三种排版视觉形态，内置自适应宽度规则；扩展动态宏体系 `{{xlc:progress|7|10}}`、`{{xlc:progress:circle|3|5}}`、`{{xlc:progress|75}}`；动作菜单接线「📊 度量任务生成进度条指示器并复制」，表单变量栏补充 `{{xlc:progress|7|10}}`，格式栏接入「✦ 插入进度条」。
- **Markdown 表格矩阵行列转置引擎 (`transposeMarkdownTable`)**：纯函数支持将 Markdown 表格的行与列互换（原第 0 行表头转为第 0 列属性名，原各数据行转为后续各列），自动重构并对齐分隔线（`:---`），支持非等宽列自动补齐，满足二次转置完全还原（$M^{TT} = M$）；动作菜单接线「🔄 转置 Markdown 表格行列并复制」，表单格式栏接入「✦ 表格行列转置」。
- **全套质量门禁**：单元测试通过数增至 993/993 项全绿通过，双向严格负向注入验证通过。

## [0.10.62] — 2026-10-29

Markdown标题与列表双向互转、词汇打乱宏与数值区间行过滤。

### 新增与优化
- **Markdown 标题与列表双向智能互转引擎 (`convertHeadingsToList`)**：纯函数支持将多级标题（`#` ~ `######`）按深度转换为缩进圆点列表（`- `），或反向将缩进列表还原为 H1~H6 大纲标题；动作菜单接线「📑 转换各级标题为嵌套缩进列表并复制」，表单格式栏接入「✦ 标题转列表」。
- **列表词汇随机打乱引擎 (`shuffleList`) 与 `{{xlc:shuffle}}` 动态宏**：纯函数支持自动嗅探逗号、分号或换行分隔符，执行标准 Fisher-Yates 均匀洗牌算法随机打乱元素序列；扩展动态宏体系 `{{xlc:shuffle|A,B,C,D,E}}`、`{{xlc:shuffle:line|1\n2\n3}}`；表单变量栏补充 `{{xlc:shuffle|A,B,C}}`。
- **多行数据数值区间筛选过滤引擎 (`filterNumericRangeLines`)**：纯函数提取行内数值，根据设定的最小值与最大值精确保留落在区间范围内的有效数据行；动作菜单接线「🔍 仅保留包含数值 >= 100 的行并复制」，表单格式栏接入「✦ 筛选>=100」。
- **全套质量门禁**：单元测试通过数增至 990/990 项全绿通过，双向严格负向注入验证通过。

## [0.10.61] — 2026-10-29

数字圈号序号互转、敏感词遮罩过滤宏与Markdown纯代码块提取。

### 新增与优化
- **文本字符集与数字格式互转引擎 (`convertNumberSymbols`)**：纯函数支持阿拉伯数字 1~20 与圆圈序号（`①`~`⑳`）、带括号序号（`⑴`~`⒇`）双向批量互转；动作菜单接线「① 序号数字转圈号 (1 -> ①) 并复制」与「🔢 圈号数字转普通阿拉伯数字并复制」，表单格式栏接入「✦ 转圈号数字」。
- **敏感字符遮罩与屏蔽词过滤引擎 (`censorText`) 与 `{{xlc:censor}}` 动态宏**：纯函数支持多关键词批量过滤替换或等长星号遮罩，自动转义特殊正则元字符；扩展动态宏体系 `{{xlc:censor|文本|敏感词|***}}`、`{{xlc:censor:mask|文本|敏感词}}`；表单变量栏补充 `{{xlc:censor|文本|敏感词|***}}`。
- **Markdown 代码块提取与正文拆分引擎 (`extractCodeBlocksFromMarkdown`)**：纯函数支持从排版混合文章中快速提取纯代码块脚本，支持通过 `languageFilter` 筛选特定语言，支持追加语言头部注释；动作菜单接线「💻 仅提取所有代码块并复制」，表单格式栏接入「✦ 提取纯代码」。
- **全套质量门禁**：单元测试通过数增至 987/987 项全绿通过，双向严格负向注入验证通过。

## [0.10.60] — 2026-10-29

Markdown嵌套列表打平、任意文本范围脱敏宏与中英文综合排版规整。

### 新增与优化
- **Markdown 嵌套列表展开打平引擎 (`flattenNestedList`)**：纯函数支持将多层嵌套列表快速展开打平为平级圆点列表（`flat_bullets`），或带上祖先路径前缀（`prefix_parent`，如 `- 研发部 > 前端: Vue 小组`），消除过深嵌套；动作菜单接线「📑 扁平化展开嵌套多级列表并复制」，表单格式栏接入「✦ 展开打平列表」。
- **任意文本范围与留头尾掩码脱敏引擎 (`maskTextRange`) 与 `{{xlc:smask}}` 动态宏**：纯函数支持针对任意文本灵活指定留头留尾位数（如保留前 4 后 4，中间全变星号 `*`）或指定任意字符区间脱敏；扩展动态宏体系 `{{xlc:smask|keep|13812345678|3|4}}`、`{{xlc:smask:ends|1234567890|2|2}}`、`{{xlc:smask|hello world|0|5}}`；表单格式栏接入「✦ 留头尾脱敏」，表单变量栏补充 `{{xlc:smask|keep|1234567890|2|2}}`。
- **中英文排版与标点空格综合规整引擎 (`formatCJKSpacingComprehensive`)**：纯函数一键式串联执行隐形空格（NBSP）清洗、盘古之中英文自动空格与标点全半角间距标准化；动作菜单接线「✨ 中英文与标点空格综合完美排版并复制」，表单格式栏接入「✦ 综合排版规整」。
- **全套质量门禁**：单元测试通过数增至 984/984 项全绿通过，双向严格负向注入验证通过。

## [0.10.59] — 2026-10-29

文本字符视觉宽度度量、条件三元求值宏与列表缩进批量升降。

### 新增与优化
- **文本字符宽度度量与对齐计算引擎 (`measureVisualWidth`)**：纯函数支持准确计算 CJK 中文字符双倍视觉宽度，输出视觉列宽、总字符数、汉字数与 ASCII 字符数；动作菜单接线「📏 度量文本视觉宽度与字符统计」，表单格式栏接入「✦ 统计字宽」。
- **动态布尔条件求值与三元表达式引擎 (`evaluateTernaryCondition`) 与 `{{xlc:if}}` 动态宏**：纯函数支持数值对比（`>`, `<=`, `==`）、字符串精确比对、子串包含判断（`contains`）与真假值判定，零 eval 安全解析；扩展动态宏体系 `{{xlc:if|10 > 5|大于五|小于等于五}}`、`{{xlc:if|role == 'admin'|管理员|普通用户}}`、`{{xlc:if:not|true|开启|关闭}}`；表单变量栏补充 `{{xlc:if|1 > 0|真|假}}`。
- **列表项与多行缩进批量升降引擎 (`shiftListIndentation`)**：纯函数支持批量对有序或无序列表项按指定步长增加（如 `+2` 格）或减少缩进，保护正文行不被位移；动作菜单接线「➡️ 列表项层级缩进 (+2格) 并复制」，表单格式栏接入「✦ 列表缩进+2」。
- **全套质量门禁**：单元测试通过数增至 981/981 项全绿通过，双向严格负向注入验证通过。

## [0.10.58] — 2026-10-29

Markdown核心指标KPI卡片生成、随机拟人姓名宏与首字拼音分节大纲。

### 新增与优化
- **多行数据转 Markdown KPI 统计汇总卡片引擎 (`formatKpiSummaryCard`)**：纯函数支持自动解析键值对与表格数据，组装包含标题、粗体指标名与行内代码数值的引用块 KPI 看板卡片；动作菜单接线「📊 生成 KPI 核心数据汇总看板并复制」，表单格式栏接入「✦ KPI看板」。
- **拟人类随机姓名生成引擎 (`generateRandomName`) 与 `{{xlc:randomname}}` 动态宏**：纯函数支持生成符合真实语感的中英文姓名，内置大姓与常用名字符库，支持单名/双名及性别倾斜；扩展动态宏体系 `{{xlc:randomname}}`、`{{xlc:randomname:en}}`、`{{xlc:randomname:female}}`；动作菜单接线「👤 生成随机中文姓名并复制」，表单格式栏接入「✦ 随机姓名」，表单变量栏补充 `{{xlc:randomname}}`。
- **多行文本基于拼音/字母首字分节大纲引擎 (`groupLinesByAlphabet`)**：纯函数结合字符级拼音引擎，自动按首字符（汉字声母或英文字母）将列表聚合并生成 A~Z 二级标题分节大纲；动作菜单接线「📑 按字母/拼音首字分节大纲并复制」，表单格式栏接入「✦ 首字字母分节」。
- **全套质量门禁**：单元测试通过数增至 978/978 项全绿通过，双向严格负向注入验证通过。

## [0.10.57] — 2026-10-29

Markdown引用块扁平化与剥离、单词逆序反转宏与行内格式标记批量剥离。

### 新增与优化
- **Markdown 引用块扁平化与剥离引擎 (`flattenMarkdownBlockquotes`)**：纯函数支持对多层嵌套引用块批量剥离所有引用符号（`>`）恢复为纯净正文段落，或将其统一压缩为单层标准引用；动作菜单接线「💬 剥离所有引用符号 (>) 转为普通段落并复制」，表单格式栏接入「✦ 剥离引用」。
- **单词级别逆序反转引擎 (`reverseWords`) 与 `{{xlc:revwords}}` 动态宏**：纯函数支持按词为单位逆序反转，支持多行时保留行首缩进，区别于字符级反转；扩展动态宏体系 `{{xlc:revwords|the quick brown fox}}`；动作菜单接线「🔄 单词级别逆序反转并复制」，表单格式栏接入「✦ 单词逆序」，表单变量栏补充 `{{xlc:revwords|the quick brown fox}}`。
- **Markdown 行内格式标记批量剥离引擎 (`stripInlineMarkdownFormatting`)**：纯函数支持一键剔除粗体（`**` / `__`）、斜体（`*` / `_`）、删除线（`~~`）、高亮（`==`）及行内代码（`` ` ``），保留正文文本并保护代码中的下划线变量；动作菜单接线「🧹 剥离行内加粗、斜体与代码标记并复制」，表单格式栏接入「✦ 剥离行内标记」。
- **全套质量门禁**：单元测试通过数增至 975/975 项全绿通过，双向严格负向注入验证通过。

## [0.10.56] — 2026-10-29

Markdown脚注编号重整底端归集、反斜杠转义宏与分割线分段归集。

### 新增与优化
- **Markdown 脚注编号重整与底端归集引擎 (`normalizeMarkdownFootnotes`)**：纯函数支持自动重排正文中出现的乱序或命名脚注为自增连续数字（`[^1]`, `[^2]`），自动剥离正文中杂乱的脚注定义行并将其整齐归集在文档底端；动作菜单接线「📑 重整 Markdown 脚注编号并底端归集并复制」，表单格式栏接入「✦ 规整脚注」。
- **字符串反斜杠安全转义与还原引擎 (`escapeBackslash`) 与 `{{xlc:slash}}` 动态宏**：纯函数支持对 Windows 文件路径、换行符和正则表达式中的反斜杠（`\`）进行双反斜杠转义（`\\`）与无损反转义还原；扩展动态宏体系 `{{xlc:slash|C:\Users}}`、`{{xlc:slash:unescape|C:\\Users}}`；动作菜单接线「🛡 转义反斜杠 (\\ -> \\\\) 并复制」，表单格式栏接入「✦ 转义反斜杠」，表单变量栏补充 `{{xlc:slash|C:\\Users}}`。
- **多行文本按标记分块归集引擎 (`chunkLinesByDelimiter`)**：纯函数支持按水平分割线（`---` 或 `===`）切分多行文本并自动为各部分生成结构化小标题；动作菜单接线「📑 按分割线将多行分块归集并复制」，表单格式栏接入「✦ 分割线分段」。
- **全套质量门禁**：单元测试通过数增至 972/972 项全绿通过，双向严格负向注入验证通过。

## [0.10.55] — 2026-10-29

Markdown待办状态反转、纯文本字宽居中对齐宏与分隔符智能嗅探互转。

### 新增与优化
- **Markdown 任务复选框状态智能反转引擎 (`invertTaskStatus`)**：纯函数支持对多行 Markdown 任务批量反转勾选状态（`[ ]` <-> `[x]`）、全选已完成或全选未完成，保护非任务行与缩进；动作菜单接线「🔄 反转任务待办勾选状态 ([ ] <-> [x]) 并复制」，表单格式栏接入「✦ 反转待办勾选」。
- **纯文本字宽居中对齐填充引擎 (`centerText`) 与 `{{xlc:center}}` 动态宏**：纯函数精准计算中英 CJK 双倍字宽，支持指定字符宽度居中对齐并对称填充空格或自定义符号（如 `=`、`-`）；扩展动态宏体系 `{{xlc:center|15|TITLE}}`、`{{xlc:center|15|TITLE|=}}`；动作菜单接线「📐 文本居中对齐填充至 30 宽度并复制」，表单格式栏接入「✦ 居中填充」，表单变量栏补充 `{{xlc:center|20|标题}}`。
- **列表分隔符智能嗅探与批量互转引擎 (`convertListDelimiter`)**：纯函数自动分析多行文本、逗号、分号或管道符的分隔优势分布，智能在换行与行内分隔符之间批量转换并自动修剪各单元边缘空白；动作菜单接线「↔ 逗号与换行分隔符互转并复制」，表单格式栏接入「✦ 逗号换行互转」。
- **全套质量门禁**：单元测试通过数增至 969/969 项全绿通过，双向严格负向注入验证通过。

## [0.10.54] — 2026-10-29

Markdown列表项拼音自然排序、字符序列重复生成宏与文本行视觉宽度排序。

### 新增与优化
- **Markdown 列表项拼音自然排序引擎 (`sortMarkdownList`)**：纯函数支持平级无序或有序列表按字母与中文拼音自然升序/降序排列，子列表递归联动且有序列表自动连续重编号；动作菜单接线「📶 列表项按拼音/字母升序排序并复制」，表单格式栏接入「✦ 列表拼音排序」。
- **字符与文本序列重复生成引擎 (`repeatText`) 与 `{{xlc:repeat}}` 动态宏**：纯函数支持指定字符/词组重复生成指定次数，支持自定义分隔符与 2000 字符硬保护上限；扩展动态宏体系 `{{xlc:repeat|=|20}}`、`{{xlc:repeat|*|5}}`、`{{xlc:repeat|8|#}}`；动作菜单接线「🔁 重复生成 20 次并复制」，表单格式栏接入「✦ 重复10次」，表单变量栏补充 `{{xlc:repeat|=|20}}`。
- **文本行视觉宽度智能排序引擎 (`sortLinesByVisualWidth`)**：纯函数精准计算中英 CJK 双倍字宽，支持多行文本按视觉宽度升序或降序排列；动作菜单接线「📐 多行文本按视觉宽度升序排列并复制」，表单格式栏接入「✦ 按长短排序」。
- **全套质量门禁**：单元测试通过数增至 966/966 项全绿通过，双向严格负向注入验证通过。

## [0.10.53] — 2026-10-29

Markdown代码块语言标识批量补全、宏管道符转义宏与多列网格分栏排版。

### 新增与优化
- **Markdown 代码块语言标识批量添加与修改引擎 (`setMarkdownCodeFenceLang`)**：纯函数支持状态机追踪代码围栏，批量为未声明语言的代码块补全指定语言类型（如 `ts`, `json`），并支持覆盖已有标识；动作菜单接线「🏷 批量为代码块补全 ts 语言高亮并复制」，表单格式栏接入「✦ 补全代码TS高亮」。
- **占位符宏参数安全转义与反转义引擎 (`escapeMacroPipe`) 与 `{{xlc:escape}}` 动态宏**：纯函数支持对嵌套宏参数中的管道符（`|`）进行编码与还原，避免与动态占位符自身的分隔符冲突；扩展动态宏体系 `{{xlc:escape|a|b|c}}`、`{{xlc:escape:unescape|a\|b}}`；动作菜单接线「🛡 转义宏参数管道符 (\|) 并复制」，表单格式栏接入「✦ 转义管道符」，表单变量栏补充 `{{xlc:escape|hello|world}}`。
- **多行文本基于列宽网格化（多列分栏排版）转换引擎 (`formatTextColumnsGrid`)**：纯函数支持自动按指定列数（默认 3 列）进行整齐排版，支持精准计算中英视觉宽度并填充补齐空格；动作菜单接线「📑 紧凑 3 列分栏网格排版并复制」，表单格式栏接入「✦ 3列分栏网格」。
- **全套质量门禁**：单元测试通过数增至 962/962 项全绿通过，双向严格负向注入验证通过。

## [0.10.52] — 2026-10-29

键值对转Markdown表格、英文单复数智能切换宏与多级标题大纲TOC生成。

### 新增与优化
- **键值对或 JSON 转 Markdown 表格转换引擎 (`keyValueToMarkdownTable`)**：纯函数支持自动解析 YAML、Properties、冒号/等号分隔行或 JSON 对象，自动生成标准 Markdown 表头与分隔行，并严格执行管道符转义（`\|`）；动作菜单接线「📊 转换键值对为 Markdown 表格并复制」，表单格式栏接入「✦ 键值转表格」。
- **英文单复数智能切换引擎 (`pluralizeText`) 与 `{{xlc:plural}}` 动态宏**：纯函数支持根据传入动态数字数量或单复数模式智能转换英文单词词形（`item` -> `items`, `category` -> `categories`, `person` -> `people`）；扩展动态宏体系 `{{xlc:plural|item}}`、`{{xlc:plural|item|1}}`、`{{xlc:plural|category|2}}`、`{{xlc:plural:singular|people}}`；表单变量栏补充 `{{xlc:plural|item|2}}`。
- **Markdown 各级标题大纲目录（TOC）纯函数提取引擎 (`generateMarkdownToc`)**：纯函数严格过滤代码块内部干扰，自动提取 H1~H6 标题级别并计算缩进空格，生成与 GitHub/思源规范一致的锚点 Slug，支持无序圆点与递增有序列表双重风格；动作菜单接线「📑 提取多级标题目录 (TOC) 并复制」，表单格式栏接入「✦ 提取目录TOC」。
- **全套质量门禁**：单元测试通过数增至 959/959 项全绿通过，双向严格负向注入验证通过。

## [0.10.51] — 2026-10-29

Markdown表格转键值对与YAML、中文拼音缩写提取宏与多行空行严格归一化。

### 新增与优化
- **Markdown 表格转键值对与 YAML 引擎 (`markdownTableToKeyValue`)**：纯函数支持自动解析 Markdown 表格，跳过分隔线行，提取键列与值列快速导出为标准 YAML（含特殊字符引号保护）、Properties（`k=v`）或 JSON 对象字符串；动作菜单接线「📋 转换 Markdown 表格为 YAML 键值对并复制」，表单格式栏接入「✦ 表格转YAML」。
- **汉字拼音首字母缩写提取引擎 (`extractChinesePinyinInitials`) 与 `{{xlc:initials}}` 动态宏**：纯函数深度结合 `pinyin-tiny` 与多音词映射字典，支持中英混排词组汉字转拼音大写/小写首字母，保留英文词首字母；扩展动态宏体系 `{{xlc:initials|思源笔记}}`、`{{xlc:initials:lower|思源笔记}}`、`{{xlc:initials|思源笔记|-}}`；动作菜单接线「🔤 提取汉字拼音首字母缩写并复制」，表单格式栏接入「✦ 拼音首字母」，表单变量栏补充 `{{xlc:initials|思源笔记}}`。
- **多行文本空行严格归一化压缩引擎 (`normalizeBlankLinesStrict`)**：纯函数支持清除空白字符构成的假空行，将多余连续空行严格压缩至最多 $N$ 行（默认 1 行），并自动修剪首尾边缘悬挂空行；动作菜单接线「🧹 严格压缩多余空行并修剪首尾并复制」，表单格式栏接入「✦ 压缩多余空行」。
- **全套质量门禁**：单元测试通过数增至 956/956 项全绿通过，双向严格负向注入验证通过。

## [0.10.50] — 2026-10-29

Markdown超链接批量转换提取、UTF-8字节边界安全截断宏与中英标点空格排版规整。

### 新增与优化
- **Markdown 超链接批量转换与提取引擎 (`convertMarkdownLinks`)**：纯函数支持自动解析提取 Markdown 超链接，支持 `strip`（剥离链接保留标题）、`bare_url`（仅提取裸链接）、`text_and_url`（标题加括号链接）及 `auto_markdown`（裸URL自动加括号转为Markdown链接）4 种模式；动作菜单接线「🔗 提取所有 Markdown 链接 URL 并复制」与「🔗 剥离链接保留纯文本标题并复制」，表单格式栏接入「✦ 剥离超链接」。
- **UTF-8 字节长度安全边界截断引擎 (`truncateByBytes`) 与 `{{xlc:btruncate}}` 动态宏**：纯函数严格按 UTF-8 编码规则（1/2/3/4字节）在字符安全边界截断，彻底避免将汉字或表情劈开导致乱码，支持省略号；扩展动态宏体系 `{{xlc:btruncate|10|你好世界}}`、`{{xlc:btruncate:10|你好世界}}`、`{{xlc:btruncate:10|...|你好世界}}`；动作菜单接线「✂ 截断至 255 字节上限 (防超长截断) 并复制」，表单格式栏接入「✦ 255字节截断」，表单变量栏补充 `{{xlc:btruncate|100|长文本}}`。
- **中英混排标点间距与中英空隙智能规整引擎 (`formatPunctuationSpacing`)**：纯函数智能剔除中文全角标点与汉字之间的冗余空格，规范英文字母与英文标点之间的半角空格，并保护数值小数与 URL 链接结构；动作菜单接线「🔤 规整中英标点空格排版并复制」，表单格式栏接入「✦ 标点空格规整」。
- **全套质量门禁**：单元测试通过数增至 952/952 项全绿通过，双向严格负向注入验证通过。

## [0.10.49] — 2026-10-29

文本行前后缀精准过滤、随机颜色生成宏与有序列表编号自动重排。

### 新增与优化
- **文本行前后缀精准过滤引擎 (`filterLinesByAffix`)**：纯函数支持按指定前缀（如 `import `、`// `）或后缀（如 `.ts`、`;`）筛选多行文本，支持大小写敏感切换、反向匹配排除及忽略缩进选项；动作菜单接线「🔍 仅保留以 // 开头的注释行并复制」，表单格式栏接入「✦ 筛选注释行」。
- **随机颜色生成引擎 (`generateRandomColor`) 与 `{{xlc:randomcolor}}` 动态宏**：纯函数支持随机生成大写 HEX、RGB 或 HSL 颜色代码，内置 `vibrant` 鲜艳、`pastel` 柔和、`dark` 深暗及 `light` 浅亮色调算法；扩展动态宏体系 `{{xlc:randomcolor}}`、`{{xlc:randomcolor:rgb}}`、`{{xlc:randomcolor:hsl}}`、`{{xlc:randomcolor|pastel}}`；动作菜单接线「🎨 生成随机 HEX 颜色值并复制」，表单格式栏接入「✦ 随机色值」，表单变量栏补充 `{{xlc:randomcolor}}`。
- **Markdown 有序列表编号自动重排重整引擎 (`renumberOrderedList`)**：纯函数支持自动修复因增删调整造成的混乱断裂序号，自增连续编号，严格隔离多层嵌套缩进与括号/点号风格；动作菜单接线「🔢 重新按序重整列表编号 (1, 2, 3...) 并复制」，表单格式栏接入「✦ 序号重排」。
- **全套质量门禁**：单元测试通过数增至 948/948 项全绿通过，双向严格负向注入验证通过。

## [0.10.48] — 2026-10-29

Markdown列表样式双向批量互转、轻量指纹哈希宏与任务待办项状态筛选。

### 新增与优化
- **Markdown 列表样式双向批量互转引擎 (`convertListStyle`)**：纯函数支持将无序圆点列表（`- `, `* `, `+ `）批量转换为递增有序数字列表（`1. `, `2. `, `3. `），或将有序列表反向转回无序列表，内建多级缩进层级计数器字典以确保嵌套子列表拥有独立递增编号，并保护任务复选框结构；动作菜单接线「🔢 转换为有序数字列表 (1. 2. 3.) 并复制」与「• 转换为无序圆点列表 (- ) 并复制」，表单格式栏接入「✦ 有序列表」与「✦ 无序列表」。
- **字符串轻量指纹哈希生成引擎 (`generateShortHash`) 与 `{{xlc:fingerprint}}` 动态宏**：纯函数支持基于 64 位双轮 FNV-1a 算法生成短小（默认 8 位，支持 4~32 位）、分布均匀的十六进制指纹，适合资产防伪、版本标记与缓存键；扩展动态宏体系 `{{xlc:fingerprint|hello}}`、`{{xlc:fingerprint:6|hello}}`、`{{xlc:fingerprint|10|hello}}`；动作菜单接线「🏷 计算 8 位轻量指纹 (Fingerprint) 并复制」，表单格式栏接入「✦ 8位指纹」，表单变量栏补充 `{{xlc:fingerprint|hello}}`。
- **Markdown 任务待办项状态筛选提取引擎 (`filterTaskItems`)**：纯函数支持从混排笔记列表中精准筛选仅提取未完成待办（`pending`）或已完成待办（`completed`），支持 `stripCheckbox: true` 自动剥离复选框标记直接产出纯净文本清单；动作菜单接线「📋 仅提取未完成待办事项 (- [ ]) 并复制」与「✅ 仅提取已完成待办事项 (- [x]) 并复制」，表单格式栏接入「✦ 未完成待办」。
- **全套质量门禁**：单元测试通过数增至 944/944 项全绿通过，双向严格负向注入验证通过。

## [0.10.47] — 2026-10-29

标识符命名法智能互转、数字区间序列生成宏与Markdown表格转CSV数据导出。

### 新增与优化
- **变量与标识符命名法智能互转引擎 (`convertIdentifierNamingStyle`)**：纯函数支持小驼峰（`camelCase`）、大驼峰（`PascalCase`）、下划线（`snake_case`）、常量大写（`UPPER_SNAKE_CASE`）与短横线（`kebab-case`）之间的智能批量转换，精准识别缩进与前导/尾随特殊字符（`_`, `$`, `-`）以保护私有成员与魔术方法；动作菜单接线「🐫 变量命名法转驼峰 (camelCase) 并复制」与「🐍 变量命名法转下划线 (snake_case) 并复制」，表单格式栏接入「✦ 驼峰转换」。
- **数字区间序列生成引擎 (`generateNumericSequence`) 与 `{{xlc:seq}}` 动态宏**：纯函数支持正反向区间、指定步长、前导零定宽补齐（`001, 002`）与自定义换行/标点分隔符；扩展动态宏体系 `{{xlc:seq|1|10}}`、`{{xlc:seq|1|10|2}}`、`{{xlc:seq:line|1|5}}`、`{{xlc:seq:pad|1|5|3}}`；动作菜单接线「🔢 根据数字区间生成序列清单并复制」，表单格式栏接入「✦ 序号序列」，表单变量栏补充 `{{xlc:seq|1|10}}`。
- **Markdown 表格转 CSV / TSV 格式数据导出引擎 (`markdownTableToDelimited`)**：纯函数支持自动解析 Markdown 表格结构，过滤分隔线行，遵循 RFC 4180 标准对含逗号或双引号的单元格执行严格双引号转义，一键转为标准 CSV 或 TSV 格式；动作菜单接线「📊 转换 Markdown 表格为 CSV 格式并复制」，表单格式栏接入「✦ 表格转CSV」。
- **全套质量门禁**：单元测试通过数增至 940/940 项全绿通过，双向严格负向注入验证通过。

## [0.10.46] — 2026-10-29

Markdown表格列对齐批量转换、定长字段补齐截断宏与行尾NBSP隐形空格深度清洗。

### 新增与优化
- **Markdown 表格列对齐批量转换引擎 (`alignMarkdownTableColumns`)**：纯函数支持自动更新 Markdown 表格分隔线行的列对齐配置（居中 `:---:`、靠右 `---:`、靠左 `:---`），支持全局统一设置或按列数组独立配置，完美保留表头与数据行文本；动作菜单接线「📊 批量转换表格列居中对齐并复制」与「📊 批量转换表格列靠右对齐并复制」，表单格式栏接入「✦ 表格居中」与「✦ 表格右对齐」。
- **文本字段定长补齐截断引擎 (`padOrTruncate`) 与 `{{xlc:pad}}` 动态宏**：纯函数支持指定字符宽度、对齐方向（`left`, `right`, `center`）、自定义填充符（如前导零 `0`）与省略号截断，支持精准 CJK 中文双倍字宽计算；扩展动态宏体系 `{{xlc:pad|10|hello}}`、`{{xlc:pad:right|8|123|0}}`、`{{xlc:pad:center|10|test}}`；动作菜单接线「📏 定长宽度补齐或截断并复制」，表单格式栏接入「✦ 定长补齐」，表单变量栏补充 `{{xlc:pad|10|hello}}`。
- **多行文本行尾空格与 NBSP 隐形空格深度清洗引擎 (`sanitizeLineEndingsAndSpaces`)**：纯函数支持深度清洗从网页/PDF 复制产生的隐形不换行空格（`\u00A0`），剥离每行行尾冗余空格与制表符，并将换行符规范化为标准 `\n`；动作菜单接线「🧼 清理行尾空格与 NBSP 隐形空格并复制」，表单格式栏接入「✦ 清洗空格」。
- **全套质量门禁**：单元测试通过数增至 936/936 项全绿通过，双向严格负向注入验证通过。

## [0.10.45] — 2026-10-29

代码文本注释批量安全剥离、多行文本模式分组聚合及Markdown水平分割线标准化防误伤。

### 新增与优化
- **代码文本注释批量安全剥离引擎 (`stripCodeComments`)**：纯函数支持基于状态机深度扫描并安全移除单行（`//`, `#`, `--`）与块级（`/* ... */`）注释，严格保护单双引号与反引号字符串字面量（如 URL 内部 `//` 或哈希 `#`）不被误伤；动作菜单接线「🧹 剥离代码单行与块级注释并复制」，表单格式栏接入「✦ 剥离注释」。
- **文本行按前缀模式分组聚合引擎 (`groupLinesByPattern`)**：纯函数支持根据行首日志级别（`[ERROR]`, `[INFO]`, `[WARN]`）或分类前缀自动对多行文本分类归组，并输出结构化二级标题大纲汇总；动作菜单接线「📑 按前缀模式分组聚合多行并复制」，表单格式栏接入「✦ 分组聚合」。
- **Markdown 水平分割线标准化与防标题误伤引擎 (`normalizeHorizontalRules`)**：纯函数支持将形态各异的分割线（`***`, `___`, `---`, `* * *`）规范化为统一格式（默认 `---`），并在分割线与正文之间强制插入保护空行，杜绝上一行文字因紧贴被误识别为 Setext 二级标题的高频灾难陷阱；动作菜单接线「📏 规范化分割线 (防误伤标题) 并复制」，表单格式栏接入「✦ 规整分割线」。
- **全套质量门禁**：单元测试通过数增至 932/932 项全绿通过，双向严格负向注入验证通过。

## [0.10.44] — 2026-10-29

Markdown引用块嵌套层级升降、字符串轻量校验和计算宏及多列等宽自适应填充对齐。

### 新增与优化
- **Markdown 引用块嵌套层级提升与降低引擎 (`shiftMarkdownBlockquotes`)**：纯函数支持对多行引用块按指定 `delta` 步长整体升高一层引用（`> ` -> `>> `）或反向减少一层引用（`>> ` -> `> `，无引用行保持原状），保持段落层级清晰；动作菜单接线「💬 引用层级批量升一级 (> -> >>) 并复制」与「💬 引用层级批量降一级 (>> -> >) 并复制」，表单格式栏接入「✦ 引用升层」与「✦ 引用降层」。
- **字符串轻量校验和计算引擎 (`calculateChecksum`) 与 `{{xlc:checksum}}` 动态宏**：纯函数支持基于 CRC32 与 Adler32 算法计算短小唯一的十六进制校验和（输出如 `cbf43926`），杜绝 32 位 MD5 冗长困扰；扩展动态宏体系 `{{xlc:checksum|123456789}}` 与 `{{xlc:checksum:adler32|123456789}}`；动作菜单接线「🔏 计算 CRC32 校验和并复制」，表单格式栏接入「✦ 校验和」，表单变量栏补充 `{{xlc:checksum|hello}}`。
- **文本行按分隔符等宽对齐填充引擎 (`alignDelimitedColumns`)**：纯函数支持自动计算逗号、冒号或分号分隔各列的最长宽度，在各单元格右侧补齐空格实现视觉垂直对齐，支持中文字符双倍宽度计算；动作菜单接线「📐 按分隔符等宽对齐多列并复制」，表单格式栏接入「✦ 列对齐」。
- **全套质量门禁**：单元测试通过数增至 929/929 项全绿通过，双向严格负向注入验证通过。

## [0.10.43] — 2026-10-29

Markdown任务列表进度统计、文本行起止区间条件截取及千分位数值格式化宏。

### 新增与优化
- **Markdown 任务列表项进度计算与统计引擎 (`calculateTaskProgress`)**：纯函数支持自动解析 `- [ ]`、`- [x]`、`* [X]`、`1. [ ]` 待办清单，精确计算已完成数、未完成数、完成百分比并自动生成可视化进度条（如 `[██████░░░░] 60%`）；动作菜单接线「📊 统计任务列表进度条并复制」，表单格式栏接入「✦ 任务进度」。
- **文本行按起止标记条件截取引擎 (`sliceLinesByPattern`)**：纯函数支持从指定起始标记行（`startPattern`）截取到结束标记行（`endPattern`），支持是否包含起止标记行配置，适用于日志局部提取与长文章节截取；动作菜单接线「📑 截取 START_LOG 至 END_LOG 区间并复制」，表单格式栏接入「✦ 截取区间」。
- **千分位数值格式化与反格式化引擎 (`formatNumberGrouping`) 与 `{{xlc:thousands}}` 动态宏**：纯函数支持为纯数值自动添加千分位逗号（如 `1234567.89` -> `1,234,567.89`，保持负号和小数位不受破坏）以及反向剥离千分位逗号；扩展动态宏体系 `{{xlc:thousands|1234567.89}}` 与 `{{xlc:thousands:clean|1,234,567.89}}`；动作菜单接线「￥ 数值添加千分位逗号并复制」与「￥ 剥离千分位逗号为纯数字并复制」，表单格式栏接入「✦ 加千分位」，表单变量栏补充 `{{xlc:thousands|1234567.89}}`。
- **全套质量门禁**：单元测试通过数增至 925/925 项全绿通过，双向严格负向注入验证通过。

## [0.10.42] — 2026-10-29

代码语言智能嗅探推导、随机单词字符洗牌宏及冗余重复标点字符智能压缩。

### 新增与优化
- **代码片段编程语言智能嗅探与推导引擎 (`detectCodeLanguage`)**：纯函数支持自动分析代码特征与关键字，高置信度识别 `json`, `sql`, `python`, `typescript`, `javascript`, `html`, `css`, `bash`, `rust`, `go`, `markdown` 等常见开发语言，并支持自动包裹生成带语言标签的 Markdown 代码围栏；动作菜单接线「💻 包装为指定代码块并复制」，表单格式栏接入「✦ 嗅探语言」。
- **随机打乱文本字符与单词洗牌引擎 (`scrambleText`) 与 `{{xlc:scramble}}` 动态宏**：纯函数支持基于 Fisher-Yates 算法对句子中的单词顺序或单词内部字符进行乱序洗牌打乱（Anagram），支持 Unicode/Emoji 安全字符处理；扩展动态宏体系 `{{xlc:scramble|words|alpha beta gamma delta}}` 与 `{{xlc:scramble:chars|abcdef}}`；动作菜单接线「🔀 随机打乱句子单词顺序 (洗牌) 并复制」，表单格式栏接入「✦ 单词洗牌」，表单变量栏补充 `{{xlc:scramble|words|one two three}}`。
- **文本重复字符与冗余标点智能压缩引擎 (`compactRepeatedCharacters`)**：纯函数支持将连续多余的感叹号、问号、波浪号与省略号（如 `太棒了！！！！` -> `太棒了！`，`真的吗？？？？` -> `真的吗？`，`~~~~~~` -> `~`）按指定阈值（默认 1）智能压缩，保持段落干净清爽；动作菜单接线「🧹 压缩冗余连续重复标点并复制」，表单格式栏接入「✦ 压重标点」。
- **全套质量门禁**：单元测试通过数增至 921/921 项全绿通过，双向严格负向注入验证通过。

## [0.10.41] — 2026-10-29

Markdown 标题层级批量升降、文本行幂等前后缀补齐及多行正则跨行锚点替换宏。

### 新增与优化
- **Markdown 标题层级批量升高/降低引擎 (`shiftMarkdownHeadings`)**：纯函数支持在指定层级边界内（H1~H6）批量将标题升高一级（`delta: -1`，H2->H1）或降低一级（`delta: 1`，H1->H2），保留普通文本行与缩进；动作菜单接线「📑 标题层级批量降一级 (H1->H2) 并复制」与「📑 标题层级批量升一级 (H2->H1) 并复制」，表单格式栏接入「✦ 标题降级」与「✦ 标题升级」。
- **文本行幂等前后缀补齐引擎 (`ensureLineAffixes`)**：纯函数支持为多行文本每行安全添加指定前缀与后缀（如 SQL 数组 `'val',` 或 Markdown 任务清单 `- [ ] `），对已有前缀/后缀的行自动防重跳过，支持空行过滤；动作菜单接线「🔤 每行补齐单引号与逗号 ('...',) 并复制」，表单格式栏接入「✦ 补单引号」。
- **多行正则跨行锚点替换引擎 (`regexReplaceMultiline`) 与 `{{xlc:regex}}` 宏体系增强**：纯函数支持多行正则全局替换，支持使用 `^`（行首锚点）与 `$`（行尾锚点）逐行处理文本；扩展动态宏体系 `{{xlc:regex:mreplace|^|* |文本}}` 与 `{{xlc:regex|mreplace|$|,|文本}}`；动作菜单接线「📑 为多行文本每行行首补齐项目符号 (- ) 并复制」，表单格式栏接入「✦ 行首加序号」，表单变量栏补充 `{{xlc:regex:mreplace|^(\s*)|// |文本}}`。
- **全套质量门禁**：单元测试通过数增至 917/917 项全绿通过，双向严格负向注入验证通过。

## [0.10.40] — 2026-10-29

中英混排数字与全半角标点智能自适应纠错、文本安全混淆宏及多行固定列宽格式化智能折行。

### 新增与优化
- **中英混排数字与全半角标点智能自适应纠错引擎 (`normalizePunctuationAdaptive`)**：纯函数支持自动识别上下文语境：中文汉字间半角标点自动纠正为全角（`。！？：；`），英文单词间全角标点自动纠错为半角加空格（`, `, `. ` 等），智能保护数值小数（`3.14`）与千分位（`1,000`）不受影响；动作菜单接线「🀄 中英混排自适应标点纠错并复制」，表单格式栏接入「✦ 自适应标点」。
- **文本轻量安全混淆与加解密引擎 (`obfuscateText`) 与 `{{xlc:obfuscate}}` 动态宏**：纯函数支持经典对称可逆 ROT13 加解密算法与 Leet 极客字符替换模式；扩展动态宏体系 `{{xlc:obfuscate|rot13|HelloWorld}}`、`{{xlc:obfuscate:rot13|AdminToken}}` 与 `{{xlc:obfuscate|leet|Elite}}`；动作菜单接线「🔒 ROT13 对称可逆混淆/解密并复制」，表单格式栏接入「✦ ROT13混淆」，表单变量栏补充 `{{xlc:obfuscate|rot13|Hello}}`。
- **多行文本固定列宽格式化与智能折行引擎 (`wrapTextLines`)**：纯函数支持对超长单行或多行文本按指定列宽（默认 80 列）进行智能折行（Word Wrap），西文在单词空格边界换行，中文全角字符计算双倍字宽且可在任意字符间自然折行，支持自定义后续行缩进；动作菜单接线「📄 按 80 列宽度智能折行并复制」，表单格式栏接入「✦ 宽度折行」。
- **全套质量门禁**：单元测试通过数增至 913/913 项全绿通过，双向严格负向注入验证通过。

## [0.10.39] — 2026-10-29

多行代码文本注释批量切换、迷你模板简单变量插值渲染宏及文本标点括号闭合完整性检查。

### 新增与优化
- **多行代码文本注释批量添加与移除引擎 (`toggleLineComments`)**：纯函数支持自动检测当前行注释状态，在全已注释时批量解注释，未全注释时批量添加注释符号（支持 `// `、`# `、`-- ` 等），保持代码行前置缩进；动作菜单接线「💬 批量切换代码行注释 (//) 并复制」，表单格式栏接入「✦ 切换注释」。
- **字符串模板简单变量插值渲染引擎 (`renderSimpleTemplate`) 与 `{{xlc:template}}` 动态宏**：纯函数支持针对 `{key}` 与 `{{key}}` 占位符进行数据插值替换，支持传入纯对象、JSON 字符串或 URL 查询参数及 YAML 键值串；扩展动态宏体系 `{{xlc:template|提醒：快递 {sn} 已送达 {site}|sn=SF100&site=东门驿站}}` 与 JSON 格式参数；动作菜单接线「📑 按 --- 分割渲染变量模板并复制」，表单格式栏接入「✦ 渲染模板」，表单变量栏补充 `{{xlc:template|你好 {name}|name=张三}}`。
- **文本标点与括号闭合配对平衡性校验引擎 (`checkBracketsBalance`)**：纯函数支持校验中英文圆括号 `()`、方括号 `[]`、花括号 `{}`、书名号 `《》`、黑括号 `【】`、直角引号 `「」` 与中文弯引号 `“”` 的成对闭合与栈平衡，精准定位未闭合括号；动作菜单接线「🔍 检测标点与括号闭合平衡性」，表单格式栏接入「✦ 检查括号」。
- **全套质量门禁**：单元测试通过数增至 909/909 项全绿通过，双向严格负向注入验证通过。

## [0.10.38] — 2026-10-29

中英混排数字度量单位规范间距、字符集提取清洗过滤及紧凑安全唯一 NanoID 动态宏。

### 新增与优化
- **中英混排数字与度量单位规范间距引擎 (`formatUnitSpacing`)**：纯函数支持自动在数字与数据存储速率（`MB`, `GB`, `Kbps`）及物理工程单位（`kg`, `km`, `GHz`, `ms`, `kW` 等）之间插入标准半角空格（如 `100MB` -> `100 MB`），保持温度与百分比符号紧贴；动作菜单接线「📏 规范数字与度量单位间距并复制」，表单格式栏接入「✦ 单位间距」。
- **文本字符集提取与特定字符清洗过滤引擎 (`filterCharacterSet`)**：纯函数支持仅保留中文字符（`chinese-only`）、仅保留字母与数字（`alphanumeric-only`）、纯 ASCII 过滤、剔除标点符号（`strip-punctuation`）与剔除 Emoji 表情（`strip-emoji`）；动作菜单接线「🀄 仅提取纯汉字字符并复制」与「🔤 仅提取纯字母与数字并复制」，表单格式栏接入「✦ 纯字母数字」与「✦ 仅留汉字」。
- **紧凑 URL 安全唯一随机标识生成引擎 (`generateNanoId`) 与 `{{xlc:nanoid}}` 动态宏**：纯函数支持基于 URL 安全字母表生成紧凑随机唯一标识；扩展动态宏体系 `{{xlc:nanoid}}`（默认 10 位）与自定义长度 `{{xlc:nanoid|16}}`、`{{xlc:nanoid:12}}`；动作菜单接线「🆔 生成紧凑唯一 NanoID (10位) 并复制」，表单格式栏接入「✦ 插入NanoID」，表单变量栏补充 `{{xlc:nanoid|12}}`。
- **全套质量门禁**：单元测试通过数增至 905/905 项全绿通过，双向严格负向注入验证通过。

## [0.10.37] — 2026-10-29

文本标点两端引号智能规范化、多行文本交替穿插合并及JSON/Properties键名风格批量转换。

### 新增与优化
- **文本标点两端引号智能配对与规范化引擎 (`normalizeSmartQuotes`)**：纯函数支持在直引号（`"..."` / `'...'`）、中文规范双弯引号（`“...”` / `‘...’`）以及直角引号（`「...」` / `『...』`）之间自由批量互转；动作菜单接线「“” 规范化引号为中文弯引号并复制」与「「」 规范化引号为直角引号并复制」，表单格式栏接入「✦ 规整引号」。
- **多行文本交替穿插合并引擎 (`interleaveLines`)**：纯函数支持将两段多行文本按 `A1\nB1\nA2\nB2...` 穿插交替合并，支持不同行数的平滑补齐与空行保护，适用于双语对照、问答对与版本对比；动作菜单接线「🔀 前后两段列表多行交替穿插合并并复制」，表单格式栏接入「✦ 交替合并」。
- **JSON / Properties 键名风格批量转换引擎 (`convertObjectKeysCase`)**：纯函数支持从复杂嵌套 JSON 字符串或多行 Properties/YAML 文本中将对象键名批量转换为驼峰（`camelCase`）、蛇形（`snake_case`）、短横线（`kebab-case`）或帕斯卡（`PascalCase`），不破坏值的内容与类型；动作菜单接线「🔤 转换属性键名为驼峰命名 (camelCase) 并复制」与「🔤 转换属性键名为蛇形命名 (snake_case) 并复制」，表单格式栏接入「✦ 键转驼峰」。
- **全套质量门禁**：单元测试通过数突破 900 大关，增至 901/901 项全绿通过，双向严格负向注入验证通过。

## [0.10.36] — 2026-10-29

多行文本两部分位置互换对调、文件路径与URL结构解析宏及多行去重频次统计。

### 新增与优化
- **多行文本两部分位置互换对调引擎 (`swapLineParts`)**：纯函数支持对多行键值对或分隔列进行前后部分位置对调（如 `key: value` -> `value: key` 或 `A -> B` -> `B -> A`），支持自定义分隔符与空白智能修剪；动作菜单接线「🔄 对调每行前后两部分位置并复制」，表单格式栏接入「✦ 对调前后」。
- **文件路径与 URL 结构解析引擎 (`parsePathParts`) 与 `{{xlc:path}}` 动态宏体系**：纯函数支持解析文件路径或 URL 的父目录（`dir`）、完整文件名（`filename`）、不带扩展名的基本名（`stem`）与扩展名（`ext`）；扩展动态宏体系 `{{xlc:path:filename|/a/b/c.txt}}`、`{{xlc:path:ext|test.md}}`、`{{xlc:path:stem|archive.tar.gz}}` 与当前活动文档自动回退 `{{xlc:path:filename}}` / `{{xlc:path:ext}}`；动作菜单接线「📁 提取路径文件名与基本名并复制」，表单格式栏接入「✦ 提取文件名」，表单变量栏补充 `{{xlc:path:filename}}` 与 `{{xlc:path:ext}}`。
- **多行文本去重并输出行出现频次统计引擎 (`deduplicateWithCount`)**：纯函数支持多行去重并自动统计每个条目的出现频次，支持按频次降序排列及自定义频次输出模板；动作菜单接线「📊 统计多行频次去重并按热度排序复制」，表单格式栏接入「✦ 频次去重」。
- **全套质量门禁**：单元测试增至 898/898 项全绿通过，双向严格负向注入验证通过。

## [0.10.35] — 2026-10-29

多行文本指定层级缩进与反向缩进、数据格式规范性校验及 Markdown 表格列条件筛选。

### 新增与优化
- **多行文本指定层级缩进与反向缩进引擎 (`indentLines`/`outdentLines`)**：纯函数支持对多行文本整体增加或反向减少指定宽度缩进（支持空格与 Tab），智能跳过空行保持段落结构；动作菜单接线「➡️ 多行整体增加 2 空格缩进并复制」与「⬅️ 多行整体反向减少 2 空格缩进并复制」，表单格式栏接入「✦ 增缩进」与「✦ 减缩进」。
- **数据格式规范性校验引擎 (`validateFormat`) 与 `{{xlc:valid}}` 动态宏**：纯函数支持对邮箱（`email`）、手机号（`phone`）、身份证号（`idcard`）、IPv4 地址（`ipv4`）、网络链接（`url`）与数字（`number`）进行格式合法性校验；扩展动态宏体系 `{{xlc:valid:email|test@example.com}}`、`{{xlc:valid:phone|13800138000}}` 与自定义返回文本 `{{xlc:valid:phone|139...|有效|无效}}`；动作菜单接线「✅ 校验是否为合法 email/phone/url 并复制」，表单格式栏接入「✦ 校验格式」，表单变量栏补充 `{{xlc:valid:email|test@example.com}}` 与 `{{xlc:valid:phone|13800000000}}`。
- **Markdown 表格列条件过滤与行筛选引擎 (`filterMarkdownTable`)**：纯函数支持从 Markdown 表格中按指定列值（关键词、正则表达式或判定函数）筛选数据行，完整保留表头与对齐分隔线，支持反向过滤（`invert`）；动作菜单接线「⊞ Markdown 表格按第 1 列排除空值行并复制」，表单格式栏接入「✦ 表格筛选」。
- **全套质量门禁**：单元测试增至 894/894 项全绿通过，双向严格负向注入验证通过。

## [0.10.34] — 2026-10-28

键值对提取与参数解析、多行文本按指定列排序及正则多捕获组重组模板宏。

### 新增与优化
- **键值对提取与参数解析引擎 (`parseKeyValuePairs`/`extractKvValue`) 与 `{{xlc:kv}}` 动态宏**：纯函数支持从 URL 查询字符串（`?name=foo&age=20`）及多行 YAML/Properties 文本中解析键值对，并支持自动 URL 解码与大小写宽松匹配；扩展动态宏体系 `{{xlc:kv:user|user=Alice&org=DevTeam}}` 与 `{{xlc:kv|port|host: 0.0.0.0\nport: 3000}}`；动作菜单接线「🔑 解析 URL 查询串为换行键值对并复制」，表单格式栏接入「✦ 提键值」，表单变量栏补充 `{{xlc:kv:key|key=value}}`。
- **多行文本基于指定列排序引擎 (`sortLinesByColumn`)**：纯函数支持从制表符、逗号或空格分隔的多行数据中按第 N 列进行排序，支持字母/拼音字典序与数值排序（`numeric`）、降序切换（`descending`）及表头行保护（`hasHeader`）；动作菜单接线「📊 按第 1 列对多行数据排序并复制」与「📊 按第 2 列数值/字典序对多行排序并复制」，表单格式栏接入「✦ 按列排序」。
- **正则多捕获组重组与格式化替换引擎 (`formatByRegexGroups`) 与 `{{xlc:match}}` 动态宏**：纯函数支持基于正则表达式捕获组（`$1`, `$2`, `$0`）一键填充到目标自定义输出模板中（如把 `2026-10-28` 转换为 `2026年10月28日`）；扩展动态宏体系 `{{xlc:match|(\\d{4})-(\\d{2})-(\\d{2})|$2/$3/$1|2026-10-28}}`；动作菜单接线「📅 重构日期为中文格式 (YYYY年MM月DD日) 并复制」，表单格式栏接入「✦ 正则重组」，表单变量栏补充 `{{xlc:match|(\\d+)|[$1]|123}}`。
- **全套质量门禁**：单元测试增至 890/890 项全绿通过，双向严格负向注入验证通过。

## [0.10.33] — 2026-10-28

多行文本集合运算（并集/交集/差集）、跨进制数值互转与位对齐引擎及代码词缀批量剥离。

### 新增与优化
- **多行文本集合运算引擎 (`setOperationsOnLines`)**：纯函数支持对多行文本进行差集（`difference`, A - B）、交集（`intersection`, A ∩ B）与并集（`union`, A ∪ B）运算，支持大小写敏感切换、首尾去空白与保序去重；动作菜单接线「⊖ 前后两段列表多行求差集 (A - B) 并复制」与「∪ 前后两段列表多行求并集 (A ∪ B) 并复制」，表单格式栏接入「✦ 差集过滤」。
- **跨进制数值互转与位对齐引擎 (`convertRadix`) 与 `{{xlc:radix}}` 动态宏**：纯函数支持二进制（BIN）、八进制（OCT）、十进制（DEC）与十六进制（HEX）任意跨进制双向互转，支持自动识别/添加 `0x`/`0b`/`0o` 前缀、补零位对齐（`padBits`）及大写格式；扩展动态宏体系 `{{xlc:radix|255}}`、`{{xlc:radix:hex|255}}`、`{{xlc:radix:bin|42}}`、`{{xlc:radix|hex2dec|0x2A}}` 与 `{{xlc:radix:bin2dec|101010}}`；动作菜单接线「🔢 数值转十六进制 (DEC→HEX) 并复制」、「🔢 数值转二进制 (DEC→BIN) 并复制」与「🔢 十六进制转十进制 (HEX→DEC) 并复制」，表单格式栏接入「✦ 转十六进制」，表单变量栏补充 `{{xlc:radix:hex|255}}` 与 `{{xlc:radix:bin|42}}`。
- **代码变量词缀批量剥离与提取引擎 (`stripAffixWords`)**：纯函数支持从代码多行文本中批量剥离常见前缀（如 `get_`, `set_`, `is_`, `has_`）与常见后缀（如 `_id`, `_ids`, `Dto`, `VO`），支持字符串或正则模式配置；动作菜单接线「✂ 批量剥离常见代码词缀 (get_/is_/_id/Dto) 并复制」，表单格式栏接入「✦ 剥离词缀」。
- **全套质量门禁**：单元测试增至 886/886 项全绿通过，双向严格负向注入验证通过。

## [0.10.32] — 2026-10-28

多行文本两两配对合并、高级统计指标（中位数/方差）及标题转 Slug 别名宏。

### 新增与优化
- **多行文本两两配对与交替合并引擎 (`zipLines`)**：纯函数支持将两组多行文本进行两两对应行拼接（`inline`）或交替行换行拼接（`alternate`）；动作菜单接线「🔗 前半段与后半段多行两两配对并复制」。
- **高级统计指标计算引擎 (`calculateStats`) 与 `{{xlc:stats}}` 动态宏**：纯函数支持从输入文本中提取所有数值，计算样本总和、均值、中位数（`median`）、方差（`variance`）与标准差（`stdDev`）；扩展动态宏体系 `{{xlc:stats|10, 20, 30, 40, 50}}` 与子命令 `{{xlc:stats:median|10, 50, 30}}`；动作菜单接线「🧮 高级统计分析 (中位数/方差) 并复制」，表单变量栏补充 `{{xlc:stats|10,20,30,40,50}}`。
- **标题转 URL / Git 连字符别名引擎 (`slugifyText`)**：纯函数支持将任意标题转换为小写中划线安全别名 Slug（支持保留中文字符）；动作菜单接线「🔗 转为 URL/Git 连字符别名 (Slug) 并复制」，表单格式栏接入「✦ 转Slug」。
- **全套质量门禁**：单元测试增至 882/882 项全绿通过，双向严格负向注入验证通过。

## [0.10.31] — 2026-10-28

多行文本轻量行级差异对比、HEX/RGB/HSL 颜色格式互转及变量标识符自然短语重组。

### 新增与优化
- **多行文本轻量行级差异对比引擎 (`diffLinesQuick`)**：基于 LCS 算法快速比较两段多行文本的变动，直观输出未变行（`  `）、删除行（`- `）与新增行（`+ `）的统一 Diff 清单；动作菜单接线「🔍 与当前条目草稿进行行级比对并复制」。
- **色彩代码解析与格式互转引擎 (`convertColorFormat`) 与 `{{xlc:color}}` 动态宏**：纯函数支持在 3/6 位 HEX（如 `#1E88E5` / `#fff`）、RGB（`rgb(30, 136, 229)`）及 HSL 之间无损互转；扩展动态宏体系 `{{xlc:color:rgb|#ffffff}}` 与 `{{xlc:color\|hex\|rgb(0,0,0)}}`；动作菜单接线「🎨 颜色格式转换 (HEX ⇋ RGB) 并复制」，表单格式栏接入「✦ 转RGB色」，表单变量栏补充 `{{xlc:color:rgb|#336699}}`。
- **变量标识符转人类可读自然短语引擎 (`humanizeIdentifier`)**：纯函数支持将驼峰、下划线、短横线代码变量（如 `getUserProfileById` -> `Get User Profile By Id`）拆分并重组为自然可读短语；动作菜单接线「🔤 标识符转人类可读短语并复制」，表单格式栏接入「✦ 变短语」。
- **全套质量门禁**：单元测试增至 878/878 项全绿通过，双向严格负向注入验证通过。

## [0.10.30] — 2026-10-28

多行多列表格行列转置、数字转英文单词拼写及英文日常缩写正式展开。

### 新增与优化
- **多行多列表格行列转置与矩阵倒置引擎 (`transposeMatrixText`)**：纯函数支持将制表符或逗号分隔的多行数据进行横向行与纵向列互换对调，自适应对齐不规则矩阵；动作菜单接线「🔄 多行多列表格行列转置并复制」，表单格式栏接入「✦ 表格转置」。
- **数字转英文大写拼写单词引擎 (`numberToEnglishWords`) 与 `{{xlc:words:en}}` 动态宏**：纯函数支持从整数转换为标准规范英文单词拼写（如 `42` -> `forty-two`, `100` -> `one hundred`, `1000000` -> `one million`）；扩展动态宏体系 `{{xlc:words:en|100}}`；动作菜单接线「🔤 数字转英文拼写单词并复制」，表单变量栏补充 `{{xlc:words:en|42}}`。
- **英文日常缩写展开为正式公文形态引擎 (`expandEnglishContractions`)**：纯函数支持常见英文口语与日常缩写（`don't` -> `do not`, `can't` -> `cannot`, `I'm` -> `I am`, `it's` -> `it is` 等数十种词态）展开为正式书面形态；动作菜单接线「📝 英文日常缩写展开为正式词态并复制」，表单格式栏接入「✦ 展开缩写」。
- **全套质量门禁**：单元测试增至 874/874 项全绿通过，双向严格负向注入验证通过。

## [0.10.29] — 2026-10-28

多行文本指定列数据提取、带权重概率随机抽取及英文单词单复数规则转换。

### 新增与优化
- **多行文本指定列数据提取引擎 (`extractColumnFromLines`)**：纯函数支持从制表符、逗号或空格分隔的多行数据中按索引（从 1 开始计）提取指定列，自动修剪单元格多余空白；动作菜单接线「📑 提取多行第 1 列并复制」，表单格式栏接入「✦ 提首列」与「✦ 提次列」。
- **加权随机概率抽取引擎 (`pickWeightedOption`) 与 `{{xlc:choose}}` 动态宏**：纯函数支持根据选项后的权重数值（如 `VIP:70, 普通:30`）进行加权轮盘赌随机抽取；扩展动态宏体系 `{{xlc:choose|高频:70, 低频:30}}`；动作菜单接线「🎲 加权随机抽取一项并复制」，表单变量栏补充 `{{xlc:choose|VIP:70,普通:30}}`。
- **英文单词单复数规则转换引擎 (`pluralizeText`)**：纯函数支持不规则名词（`child/children`, `person/people`, `life/lives` 等）及常见词尾规则（`-s`, `-es`, `-ies`, `-ves`）的双向智能转换；动作菜单接线「🔤 单词转复数 (Plural) 并复制」与「🔤 单词转单数 (Singular) 并复制」，表单格式栏接入「✦ 转复数」。
- **全套质量门禁**：单元测试增至 870/870 项全绿通过，双向严格负向注入验证通过。

## [0.10.28] — 2026-10-28

多行文本数值提取求和汇总、农历干支生肖年份推算及高频重复词组检测。

### 新增与优化
- **多行文本数值提取与求和汇总引擎 (`sumNumericLines`)**：纯函数支持从多行文本中智能提取有效金额与数值，快速计算总和、平均值、有效笔数及极值区间；动作菜单接线「🧮 多行数值求和与统计并复制」，表单格式栏接入「✦ 数值求和」。
- **农历天干地支与生肖年份推算引擎 (`getChineseZodiacAndStemBranch`) 与 `{{xlc:lunar}}` 动态宏**：纯函数实现公历纪年到中国农历干支纪年与十二生肖的推算（如 `2026` -> `丙午年 (马年)`）；扩展动态宏体系 `{{xlc:lunar:year}}` 与 `{{xlc:lunar\|stembranch\|2024}}`；动作菜单接线「🧧 公历年转干支生肖并复制」，表单变量栏补充 `{{xlc:lunar:year}}`。
- **高频重复词组与短语检测分析器 (`extractRepeatedPhrases`)**：纯函数基于 N-gram 滑动窗口自动检出文本中重复出现的 2~4 字词组（出现 ≥ 2 次）；动作菜单接线「🔎 检测高频重复词组短语并复制」，表单格式栏接入「✦ 查重复词」。
- **全套质量门禁**：单元测试增至 866/866 项全绿通过，双向严格负向注入验证通过。

## [0.10.27] — 2026-10-28

多行文本成对双边对称包裹、自然语言精要摘要提取与代码缩进转换。

### 新增与优化
- **多行文本成对双边对称包裹引擎 (`surroundEachLine`)**：纯函数支持自动识别括号对符号（如 `()`、`[]`、`{}`、`《》`、`【】`、`“”`）及成对自定义标记（如 `"`、`'- **'`），实现对多行每行的智能双边对称包裹；动作菜单接线「🔄 多行双边双引号包裹并复制」，表单格式栏接入「✦ 双边包裹」。
- **文本精要摘要提炼引擎 (`extractExecutiveSummary`) 与 `{{xlc:summary}}` 动态宏**：纯函数自动跳过大标题与水平线，提炼首段有效核心正文并净化 Markdown 标记（支持指定截断长度与省略号）；扩展动态宏体系 `{{xlc:summary|100|...}}`；动作菜单接线「📑 提取精要摘要 (120字) 并复制」，表单格式栏接入「✦ 提精要」，表单变量栏补充 `{{xlc:summary|100|文本}}`。
- **代码与文本前置缩进双向转换器 (`convertIndentation`)**：纯函数支持空格缩进与制表符 Tab 之间的双向智能转换（`spaces-to-tabs` 与 `tabs-to-spaces`），保持行内非前置空格不受影响；动作菜单接线「⇥ 缩进转换 (空格转Tab) 并复制」，表单格式栏接入「✦ 空格转Tab」。
- **全套质量门禁**：单元测试增至 862/862 项全绿通过，双向严格负向注入验证通过。

## [0.10.26] — 2026-10-28

多行文本连续空行折叠、时间戳自然相对时间与词频分布分析宏。

### 新增与优化
- **多行文本连续空行折叠与压缩引擎 (`compactBlankLines`)**：纯函数支持将连续多行冗余空行折叠为单个空行（支持自定义最大连续数，自动清理含空格制表符的伪空行）；动作菜单接线「🧹 折叠多余连续空行并复制」，表单格式栏接入「✦ 压空行」。
- **时间戳自然相对时间与时差分析引擎 (`formatRelativeTime`) 与 `{{xlc:timeago}}` 动态宏**：纯函数支持 10 位秒级与 13 位毫秒级时间戳转换为直观相对时间（刚刚、X分钟前、X小时前、昨天、X天前与未来时间戳支持）；扩展动态宏体系 `{{xlc:timeago|1761624000}}` 与 `{{xlc:timeago|now}}`；动作菜单接线「⏱ 时间戳转相对时间并复制」，表单变量栏补充 `{{xlc:timeago|1761624000}}`。
- **常用语文本单词词频统计与 Top 榜分析器 (`countWordFrequency`)**：纯函数支持提取中英文单词并统计出现频次与占比分布（自动过滤常见英文停用词）；动作菜单接线「📊 统计词频分布并复制」，表单格式栏接入「✦ 词频统计」。
- **全套质量门禁**：单元测试增至 858/858 项全绿通过，双向严格负向注入验证通过。

## [0.10.25] — 2026-10-28

多行文本等宽对齐排版、Cron 表达式自然语言解析与常用汉字简繁体互转。

### 新增与优化
- **多行文本等宽与居中/左右对齐填充引擎 (`padLines`)**：纯函数支持自动计算最长行宽度，对多行文本进行左对齐右填充、右对齐左填充与居中对齐填充（支持自定义填充符号）；动作菜单接线「📐 多行等宽对齐排版并复制」，表单格式栏接入「✦ 等宽对齐」。
- **Cron 表达式自然语言解析引擎 (`explainCronExpression`) 与 `{{xlc:cron}}` 动态宏**：纯函数支持标准 5~7 段 Cron 定时表达式自然语言解读（每分钟、间隔分钟、每日整点、工作日与周末模式）；扩展动态宏体系 `{{xlc:cron|0 30 9 * * 1-5}}`；动作菜单接线「⏰ 解释 Cron 定时表达式并复制」，表单变量栏补充 `{{xlc:cron|0 30 9 * * 1-5}}`。
- **常用汉字简繁体双向转换引擎 (`convertChineseVariant`)**：纯函数支持现代高频常用汉字（开发、数据、语言、语法等）双向无损互转；动作菜单接线「🀄 简体转繁体并复制」与「🀄 繁体转简体并复制」，表单格式栏接入「✦ 简转繁」与「✦ 繁转简」。
- **全套质量门禁**：单元测试增至 854/854 项全绿通过，双向严格负向注入验证通过。

## [0.10.24] — 2026-10-28

多行文本行过滤与提取、Unicode 安全字符逆序反转及罗马数字双向互转宏。

### 新增与优化
- **多行文本行过滤与提取引擎 (`filterLines`)**：纯函数支持基于关键词与正则表达式过滤行，支持反转排除匹配行（`invert: true`）；动作菜单接线「🔍 过滤非空非注释行并复制」，表单格式栏接入「✦ 字符反转」等增强工具。
- **Unicode 与 Emoji 安全字符逆序反转引擎 (`reverseText`) 与 `{{xlc:reverse}}` 动态宏**：基于 Array.from 多字节代理对安全实现纯字符逆序反转，杜绝 emoji 乱码；扩展动态宏体系 `{{xlc:reverse|...}}`；动作菜单接线「🔄 字符逆序反转并复制」，表单格式栏接入「✦ 字符反转」，表单变量栏补充 `{{xlc:reverse|文本}}`。
- **罗马数字与阿拉伯数字双向转换引擎 (`romanToArabic`/`arabicToRoman`)**：纯函数支持 1~3999 区间罗马数字与阿拉伯数字互转；动作菜单接线「🏛 罗马数字转阿拉伯数字并复制」与「🏛 阿拉伯数字转罗马数字并复制」，表单格式栏接入「✦ 罗马数字」。
- **全套质量门禁**：单元测试增至 850/850 项全绿通过，双向严格负向注入验证通过。

## [0.10.23] — 2026-10-28

Markdown 标记语法剥离纯文本、字节容量友好格式化及多行随机洗牌打乱。

### 新增与优化
- **Markdown 标记语法剥离纯文本引擎 (`stripMarkdownFormatting`)**：纯函数支持从 Markdown 正文中剥离粗体、斜体、删除线、代码块、行内代码、引用标记、标题符号与水平线，将超链接提取为纯正文；动作菜单接线「📄 剥离 Markdown 格式为纯文本并复制」，表单格式栏接入「✦ 纯文本」。
- **字节容量友好格式化引擎 (`formatByteSize`) 与 `{{xlc:filesize}}` 动态宏**：纯函数支持将字节数转换为人类可读的容量单位（如 `1048576` -> `1 MB`、`1536` -> `1.5 KB`、`1073741824` -> `1 GB`），支持指定小数位数与负数；扩展动态宏体系 `{{xlc:filesize|2097152}}` 与 `{{xlc:filesize|1536|1}}`；动作菜单接线「💾 字节转易读容量单位并复制」，表单变量栏补充 `{{xlc:filesize|1048576}}`。
- **多行文本公平随机洗牌打乱引擎 (`shuffleLines`)**：基于标准 Fisher-Yates 洗牌算法对多行文本进行公平随机排序打乱，保持行项完整不失真；动作菜单接线「🔀 随机打乱行顺序 (Shuffle Lines) 并复制」，表单格式栏接入「✦ 随机打乱」。
- **全套质量门禁**：单元测试增至 846/846 项全绿通过，双向严格负向注入验证通过。

## [0.10.22] — 2026-10-28

多行文本单行合并与拆分、中文金额大写汉字规范化及首字母缩写提取宏。

### 新增与优化
- **多行文本合并单行与单行拆分多行引擎 (`joinLinesWithDelimiter`/`splitTextToLines`)**：纯函数支持多行文本自适应合并为逗号分隔的单行（自动过滤空行与修剪首尾空白），以及将逗号、分号、竖线或制表符分隔的单行文本一键拆分为多行；动作菜单接线「🔗 多行合并为逗号行并复制」与「↵ 逗号/分号拆为多行并复制」，表单格式栏接入「✦ 连成单行」与「✦ 拆为多行」。
- **中文人民币大写金额规范化引擎 (`formatChineseCurrency`) 与 `{{xlc:currency}}` 动态宏**：纯函数支持从数字或金额字符串转换为标准中文人民币大写汉字（如 `1234.56` -> `壹仟贰佰叁拾肆元伍角陆分`、`10005` -> `壹万零伍元整`），支持负数与零元整规则；扩展动态宏体系 `{{xlc:currency|1234.56}}`；动作菜单接线「￥ 金额转中文大写汉字并复制」，表单变量栏补充 `{{xlc:currency|1234.56}}`。
- **文本词组首字母与缩写提取引擎 (`extractInitials`)**：纯函数支持快速提取英文短语或中英文词组的首字母缩写（如 `Central Processing Unit` -> `CPU`），支持自定义分隔符与大小写；动作菜单接线「🔤 提取首字母缩写 (Initials) 并复制」，表单格式栏接入「✦ 提首字母」。
- **全套质量门禁**：单元测试增至 842/842 项全绿通过，双向严格负向注入验证通过。

## [0.10.21] — 2026-10-28

多行文本前后缀自动剥离、Properties 键值对与 JSON 互转及隐私敏感信息掩码脱敏。

### 新增与优化
- **多行文本前后缀自动剥离引擎 (`stripAffixes`)**：纯函数支持预设一键剥离多行列表项（`- `、`* `、`1. `、`① ` 等）与引用前缀（`> `），支持自定义前后缀精确剥离；动作菜单接线「✂ 剥离列表/引用前缀并复制」，表单格式栏接入「✦ 剥前后缀」。
- **Properties 键值对与 JSON 双向互转引擎 (`propertiesToJson`/`jsonToProperties`)**：支持从键值对文本（支持 `=` 与 `:` 分隔，过滤注释 `#` 与空行）解析生成标准格式化 JSON 字符串，并支持逆向转回 Properties；动作菜单接线「🌐 键值对转 JSON 并复制」，表单格式栏接入「✦ 键值转JSON」。
- **隐私敏感信息智能掩码脱敏引擎 (`maskSensitiveText`) 与 `{{xlc:mask}}` 动态宏**：纯函数支持手机号（前3后4，中间4位掩码）、18 位身份证（前6后4，中间8位掩码）、邮箱前缀脱敏，支持 `auto` 综合脱敏；扩展动态宏 `{{xlc:mask|phone|...}}`、`{{xlc:mask|email|...}}` 与冒号子命令；动作菜单接线「🔒 敏感信息掩码脱敏并复制」，表单格式栏接入「✦ 敏感脱敏」，表单变量栏补充 `{{xlc:mask|phone|手机号}}`。
- **全套质量门禁**：单元测试增至 838/838 项全绿通过，双向严格负向注入验证通过。

## [0.10.20] — 2026-10-28

多行文本高级修剪与行首尾空白清洗、JSON/JS 对象键名引号规范化及定长截断省略宏。

### 新增与优化
- **多行文本高级空白修剪引擎 (`trimLinesAdvanced`)**：纯函数支持清洗整篇文本首尾连续空行、清理每行行尾空格制表符，以及自适应剔除公共最小前置缩进；动作菜单接线「🧹 行首尾空白修剪并复制」，表单格式栏接入「✦ 净首尾」。
- **JSON/JS 属性键名与单双引号标准化引擎 (`normalizeObjectQuotes`)**：支持无引号属性名与单引号属性名/值一键转为标准 JSON 双引号规范（`to-json`），以及 JSON 双引号属性转 JS 简洁标识符属性（`to-js`）；动作菜单接线「🔣 属性名转双引号规范 (JSON) 并复制」，表单格式栏接入「✦ 转JSON键」。
- **文本定长截断与动态省略宏体系 (`truncateText` / `{{xlc:truncate}}`)**：纯函数支持安全定长截断并自适应追加自定义省略号；扩展动态宏体系 `{{xlc:truncate|30|...}}` 与冒号子命令 `{{xlc:truncate:10|...}}`；动作菜单接线「✂ 截断前 50 字并复制」，表单变量栏补充 `{{xlc:truncate|30|文本}}`。
- **全套质量门禁**：单元测试增至 834/834 项全绿通过，双向严格负向注入验证通过。

## [0.10.19] — 2026-10-28

多行文本英文标题化规范、行倒序与行长排序及批量编号宏体系。

### 新增与优化
- **英文标题大小写规整引擎 (`titleCaseLines`)**：支持标准 Title Case（首尾词大写，常见介词/冠词在中间保护小写）与 Sentence Case（每行句首首字母大写）；动作菜单接线「🔤 英文标题大小写规整 (Title Case) 并复制」，表单格式栏接入「✦ 英文标题」。
- **多行文本倒序与按长度排序 (`reverseLines`/`sortLinesByLength`)**：纯函数支持多行文本行序倒序反转与按字符长度升降序重排；动作菜单接线「↕ 多行倒序 (Reverse Lines) 并复制」与「📏 按行长度升序排列并复制」，表单格式栏接入「✦ 多行倒序」。
- **批量多行文本编号引擎 (`numberLines`) 与 `{{xlc:number}}` 动态宏**：纯函数支持 decimal（1. ）、padded（01. ）、bracket（[1] ）与 circled（① ）多风格编号；扩展动态宏 `{{xlc:number:lines|...}}` 与 `{{xlc:number\|padded\|...}}`；动作菜单接线「🔢 批量编号多行文本 (1. 2. ) 并复制」，表单格式栏接入「✦ 批量编号」，表单变量栏补充 `{{xlc:number:lines|文本}}`。
- **全套质量门禁**：单元测试增至 830/830 项全绿通过，双向严格负向注入验证通过。

## [0.10.18] — 2026-10-28

Markdown 链接与图片引用批量提取、跨平台确定性文本散列指纹生成与多行前后缀批量添加。

### 新增与优化
- **Markdown 链接与 URL 批量提取引擎 (`extractMarkdownLinks`)**：支持从复杂正文中批量识别提取 Markdown 链接、图片与裸 HTTP(S) 地址，支持按 URL 去重与多种输出格式（Markdown 列表、纯 URL 清单、JSON 结构）；动作菜单接线「🔗 提取链接清单并复制」，表单格式栏接入「✦ 提链接」。
- **跨平台确定性文本哈希与指纹生成引擎 (`generateTextHash`)**：轻量实现 FNV-1a、DJB2 与 CRC-32 确定性散列算法，支持 8 字符 hex 与 base36 格式；扩展动态宏体系 `{{xlc:hash|TEXT}}`、`{{xlc:hash|crc32|TEXT}}` 与冒号子命令语法 `{{xlc:hash:djb2|TEXT}}`；动作菜单接线「# 计算散列指纹 (FNV-1a) 并复制」，表单快捷变量栏补充 `{{xlc:hash|文本}}`。
- **多行文本批量添加行前后缀引擎 (`affixLines`)**：支持批量为多行文本每行添加指定前缀（如 `- `、`> `）与后缀（如 `',`），支持自动忽略空行与行首尾预清洗；表单格式栏接入「✦ 加列表行」。
- **全套质量门禁**：单元测试增至 826/826 项全绿通过，双向严格负向注入验证通过。

## [0.10.17] — 2026-10-28

CSV/TSV 转结构化 JSON 引擎、文本字数与行数度量宏及 Markdown 待办清单批量重置。

### 新增与优化
- **CSV/TSV 转结构化 JSON 纯函数 (`csvToJson`)**：支持逗号、制表符与分号智能嗅探，遵循 RFC 4180 引号与换行转义标准；动作菜单接线「{} 转换为 JSON 数组并复制」，表单格式栏接入「✦ 表格转JSON」。
- **文本统计与度量动态宏体系 (`{{xlc:count}}`)**：新增 `{{xlc:count:chars|...}}`（字符数）、`{{xlc:count:lines|...}}`（行数）、`{{xlc:count:words|...}}`（中英文双模词数）与 `{{xlc:count:cjk|...}}`（汉字数），表单快捷变量栏新增 `{{xlc:count:chars|文本}}`。
- **Markdown 待办任务清单批量重置与切换引擎 (`toggleMarkdownTaskStatus`)**：支持 `check-all`、`uncheck-all` 与 `invert`；动作菜单接线「☐ 全部重置待办状态 (- [ ]) 并复制」与「☑ 全部完成待办状态 (- [x]) 并复制」，表单格式栏接入「✦ 重置待办」。
- **全套质量门禁**：单元测试增至 822/822 项全绿通过，双向严格负向注入验证通过。

## [0.10.16] — 2026-10-28

高安全随机密码与口令生成宏、HTML 实体安全转义引擎与 Markdown 表格列对齐规整。

### 新增与优化
- **高安全随机密码与凭据生成宏 (`generateSecurePassword`)**：支持 `{{xlc:password}}`、`{{xlc:password|16}}`、`{{xlc:password|6|pin}}`（纯数字口令）、`{{xlc:password|hex}}` 与 `{{xlc:password|simple}}`（排除易混淆字符）；表单快捷变量栏补充 `{{xlc:password|16}}`。
- **HTML 实体安全转义与反转义引擎 (`escapeHtmlEntities`/`unescapeHtmlEntities`)**：纯函数支持 `<, >, &, ", '` 标准转义与反向还原；扩展动态宏 `{{xlc:html:escape|...}}` 与 `{{xlc:html:unescape|...}}`；动作菜单接线「✦ 转义 HTML 实体并复制」与「✦ 还原 HTML 实体并复制」，表单格式栏接入「✦ 转义HTML」与「✦ 还原HTML」。
- **Markdown 表格规范化与列宽自适应对齐引擎 (`formatMarkdownTable`)**：根据每列字符显示宽度（含 CJK 双字符宽度度量）自适应美化各列空格与对齐指示符，动作菜单接线「⊞ 规整对齐 Markdown 表格并复制」，表单格式栏接入「✦ 表格对齐」。
- **全套质量门禁**：单元测试增至 819/819 项全绿通过，双向严格负向注入验证通过。

## [0.10.15] — 2026-10-28

全角半角双向规范化引擎、UTF-8 Base64 与 URL 编解码实用宏及 Markdown 引用/围栏工具。

### 新增与优化
- **全角/半角智能规范化引擎 (`convertWidth`)**：支持全角数字（如 `１２３` -> `123`）、全角字母（`ａｂｃ` -> `abc`）、全角标点与空格双向转换；动作菜单新增「🔤 全角转半角并复制」，表单格式栏接入「✦ 全角转半角」快捷工具（支持选区与全文）。
- **Base64 UTF-8 安全编解码引擎与动态宏**：实现支持中文多字节与特殊字符的无损编解码纯函数，新增动态宏 `{{xlc:base64:encode|...}}` 与 `{{xlc:base64:decode|...}}`，动作菜单接线「🔒 Base64 编码并复制」与「🔓 Base64 解码并复制」，表单格式栏接入「✦ Base64」。
- **URL 组件编解码纯函数与动态宏**：新增动态宏 `{{xlc:url:encode|...}}` 与 `{{xlc:url:decode|...}}`，动作菜单接线「🔗 URL 组件编码并复制」与「🔗 URL 解码并复制」，表单格式栏接入「✦ URL编码」。
- **Markdown 引用语法切换与代码围栏包裹**：新增 `toggleMarkdownBlockquote` 与 `wrapMarkdownCodefence` 纯函数，动作菜单接线「> 切换 Markdown 引用 (>) 并复制」，表单格式栏接入「✦ 引用包裹」。
- **全套质量门禁**：单元测试增至 815/815 项全绿通过，双向严格负向注入验证通过。

## [0.10.14] — 2026-10-28

年度与季度简写宏体系、URL 动作菜单深度赋能与盘古排版测试对齐。

### 新增与优化
- **时间日期高频简写宏体系**：引入 `{{xlc:year}}`、`{{xlc:quarter}}`（支持 `|zh` 输出第四季度）、`{{xlc:month}}`、`{{xlc:day}}`、`{{xlc:hour}}` 与 `{{xlc:minute}}`。
- **URL 动作菜单深度赋能**：动作菜单新增「🌐 打开网页外链」与「🔗 复制为 Markdown 链接」。
- **表单快捷变量栏补充宏按钮**：新增 `{{xlc:year}}` 与 `{{xlc:quarter}}`。
- **全套质量门禁**：单元测试增至 808/808 项全绿通过。

## [0.10.13] — 2026-10-28

即时算式计算器嗅探与常用语求值增强。

### 新增与优化
- **即时算式计算器嗅探 (Instant Calculator)**：搜索框输入算式（如 `=100*1.13` 或 `500 * 0.85`）首项即刻置顶呈现求值结果，回车直接插入数值，Ctrl+Enter 快速复制。
- **动作菜单算式求值并复制**：条目内容为算式时一键计算结果并写入剪贴板。
- **表单快捷变量栏补充算式宏**：添加 `{{xlc:calc:100*1.13}}` 快捷按钮。
- **全套质量门禁**：单元测试增至 805/805 项全绿通过。

## [0.10.12] — 2026-10-28

命名范式极速转换引擎与表单驼峰/下划线转换工具。

### 新增与优化
- **命名范式转换动作通道**：动作菜单新增「🔤 转驼峰 (camelCase) 并复制」与「🔤 转下划线 (snake_case) 并复制」。
- **表单命名格式工具**：快捷栏新增「✦ 转驼峰」与「✦ 转下划线」工具，支持局部选区或全文范式切换。
- **命名宏按钮扩展**：补充 `{{xlc:case:camel|字段}}` 与 `{{xlc:case:snake|字段}}` 快捷按钮。
- **全套质量门禁**：单元测试增至 802/802 项全绿通过。

## [0.10.11] — 2026-10-28

`@分类` 镜像对称检索语法糖、多重空行压缩净化与表单净空行工具。

### 新增与优化
- **搜索语法支持 `@分类名` 镜像检索**：支持形如 `#标签 @分类 关键词` 复合表达式，与 `#标签` 镜像对称，兼容 `cat:` 前缀。
- **表单快捷变量栏增加「✦ 净空行」**：一键去除行首尾多余空白，并将多重冗余连续空行压缩规整为标准单空行。
- **动作菜单增加「🧹 压缩连续空行并复制」**：动态侦测冗余空行与尾余空白，一键清洗输出到剪贴板。
- **全套质量门禁**：单元测试增至 799/799 项全绿通过。

## [0.10.10] — 2026-10-28

搜索范围 Alt+T 轮转全闭环、表单高频宏按钮注入与纯正文快速复制。

### 新增与优化
- **搜索范围轮转快捷键 Alt+T 全闭环**：修复循环切换 scope 遗漏剪贴板历史的问题，形成 6 大作用域完整闭环。
- **表单快捷变量栏高频宏注入**：补充 `{{xlc:selection}}` 选区包裹、`{{xlc:date:明天}}`、`{{xlc:date:下周一}}` 快捷按钮。
- **纯正文快速复制**：动作菜单新增「📋 复制剥离变量后的纯正文」，一键提取干脆纯文本到剪贴板。
- **全套质量门禁**：单元测试增至 797/797 项全绿通过。

## [0.10.9] — 2026-10-28

多行文本顺序去重引擎与多行自然排序增强。

### 新增与优化
- **多行文本顺序去重引擎 (`deduplicateLines`)**：严格保留首个条目出现顺序，过滤重复行并清洗空行；表单新增「✦ 行去重」，动作菜单新增「✂ 消除重复行并复制」。
- **多行文本自然排序引擎 (`sortLines`)**：支持拼音与数字自然序升序/降序排列。
- **全套质量门禁**：单元测试增至 795/795 项全绿通过。

## [0.10.8] — 2026-10-28

变量填参卡片多预设管理方案与选区包裹模式专属加权。

### 新增与优化
- **变量填参卡片多预设方案管理**：变量卡片支持「💾 存为预设」与多方案下拉切换，成套字段瞬间回填并实时展开，纯本地侧车持久化。
- **选区包裹专属模式与徽标加权**：选区唤起时展现专属模式横幅，支持 `{{xlc:selection}}` 的模板自动呈现金色「✦ 包裹」徽标并享专属置顶加权。
- **全套质量门禁**：单元测试增至 792/792 项全绿通过。

## [0.10.7] — 2026-10-28

学术科研规范引文模板包与微信公众号专属内联排版导出（Issue 深化采纳）。

### 新增与优化
- **学术科研规范引文模板包**：预置 GB/T 7714-2015 期刊/专著/学位论文引文与 APA 7th 格式，配合变量快速生成标准参考文献。
- **微信公众号内联排版导出**：动作菜单新增「📱 复制为公众号排版 (内联CSS)」，一键输出专为微信后台调优的高保真排版 HTML。
- **多级列表嵌套引导线**：预览窗格自动识别缩进列表并渲染 `.xlc-md-nested` 柔和层级指示线。
- **全套质量门禁**：单元测试增至 790/790 项全绿通过。

## [0.10.6] — 2026-10-28

独立笔记本内容库模式配置修正与多功能分类文档自动索引闭环。

### 修复与优化
- **独立笔记本库模式修正 (mode: notebook)**：修复创建独立笔记本后落盘错误将模式降级为 `mode: "doc"` 的历史缺陷，修正为 `mode: "notebook"`，自动递归索引该笔记本下的全部功能分类文档。
- **全套质量门禁**：单元测试增至 787/787 项全绿通过。

## [0.10.5] — 2026-10-28

单条条目分享码极速生成与搜索框即刻识别导入闭环。

### 新增与优化
- **单条条目分享码极速生成**：动作菜单新增「📦 复制单条分享码 (Compact Bundle)」，一键打包为 Base64 紧凑码并写入剪贴板。
- **搜索框智能嗅探分享码与直达导入**：搜索框粘贴 `xlc-bundle:...` 自动识别条目数并呈现「📥 立即导入」按钮，点击一键入库。
- **全套质量门禁**：单元测试增至 785/785 项全绿通过。

## [0.10.4] — 2026-10-28

Task Horizon SOP 任务清单包与思源标准 Callout 提示框组件包（Issue #3 落地）。

### 新增与优化
- **Task Horizon SOP 任务清单包**：预置发版、故障排查与差旅等多级 SOP 清单，携带标准任务优先级与状态属性，思源插入后自动构建多层级任务树。
- **思源标准 Callout 提示框组件包**：预置 Note、Tip、Important、Warning 与 Caution 五大标准高亮折叠提示卡片组件，支持带参变量一键插入。
- **全套质量门禁**：单元测试增至 783/783 项全绿通过。

## [0.10.3] — 2026-10-28

编辑器划选浮动工具栏重复按钮修复与选定文本自动填入直达。

### 新增与优化
- **编辑器划选浮动工具栏去重**：根治同时调用 `updateProtyleToolbar` 与 `addToolbarItem` 导致的工具栏双胞胎图标 Bug，确保工具栏仅保留唯一按钮。
- **划选内容自动填入弹出框**：划选短文本点击工具栏自动填入搜索框并全选聚焦；划选长文本/多行自动打开保存表单并预填正文。
- **全套质量门禁**：单元测试增至 781/781 项全绿通过。

## [0.10.2] — 2026-10-27

Markdown 表格多列对齐语法感知与字符统计阅读工时估算。

### 新增与优化
- **Markdown 表格多列对齐语法感知 (`tableAlignments`)**：表格解析支持 `:---` (左对齐)、`:---:` (居中对齐) 与 `---:` (右对齐)，原生注入对应样式类。
- **文本字符统计与阅读耗时估算引擎 (`calculateTextMetrics`)**：纯函数统计汉字、单词数并估算阅读耗时，详情预览面板与 Quick Look 大卡片同步呈现微指示标签。
- **全套质量门禁**：单元测试增至 779/779 项全绿通过。

## [0.10.1] — 2026-10-27

Markdown 表格原生 DOM 安全渲染与预览高保真对齐。

### 新增与优化
- **Markdown 原生表格结构化渲染 (`table`)**：详情预览窗格与空格键大卡片预览全面支持 Markdown 原生表格渲染，纯 DOM 构建与零 innerHTML 注入，高保真还原表格排版。
- **全套质量门禁**：单元测试增至 776/776 项全绿通过。

## [0.10.0] — 2026-10-27

连续粘贴队列可视化指示胶囊与自动化文档一致性门禁大版本里程碑。

### 新增与优化
- **连续粘贴队列可视化状态指示胶囊 (`xlc-queue-chip`)**：搜索弹窗顶栏新增动态队列指示胶囊，队列有未出栈项时实时展示剩余项数并支持点击一键清空。
- **自动化 CHANGELOG 文档一致性静态硬门禁 (`scripts/check-changelog.cjs`)**：新增 `check:changelog` 静态扫描硬门禁，强校验 `CHANGELOG.md` 与发布版本严格一致，杜绝文档脱节。
- **全套质量门禁**：单元测试增至 774/774 项全绿通过。

## [0.9.9] — 2026-10-27

动态常用语变量推导向导与中英文标点智能规整。

### 新增与优化
- **动态常用语变量推导向导 (`autoParameterizeText`)**：新建/编辑表单新增「✦ 变量推导」，智能识别手机号、邮箱、日期、金额、称呼并一键参数化为 `{{xlc:ask:...}}` 活模板。
- **中英文标点智能归一化引擎 (`normalizePunctuation`)**：表单新增「✦ 标点规整」，中文语境下一键修正误打英文标点，智能保护小数与 URL。
- **全套质量门禁**：单元测试增至 771/771 项全绿通过。

## [0.9.8] — 2026-10-27

URL 跟踪分析参数深度清洗、列表序号一键规整与剪贴板类型智能识别。

### 新增与优化
- **URL 追踪参数安全清洗 (`stripUrlTrackingParams`)**：精准剔除 B站/小红书/微信等分享链接的 `spm_id_from`、`utm_*`、`fbclid` 等跟踪参数，保留业务参数；表单新增「✦ 净URL」，动作菜单提供快捷清洗并复制。
- **列表格式一键排版规整 (`normalizeListFormatting`)**：自动将中英文混合散乱列表序号重构为标准 Markdown 有序列表（`1. `）或微信带圈序号（`①②③`）；表单新增「✦ 规整列表」。
- **剪贴板类型智能嗅探**：剪贴板条目自适应识别为 URL、代码围栏、Markdown 或普通文本，呈现精准类型徽标。
- **全套质量门禁**：单元测试增至 767/767 项全绿通过。

## [0.9.7] — 2026-10-27

连续粘贴取用队列 (Paste Queue)、JSON 智能格式化压缩与选区包裹快捷命令。

### 新增与优化
- **连续粘贴取用队列 (Paste Queue / Stacking Mode)**：多选勾选条目后底部操作栏支持「📋 设为取用队列」；注册快捷键 `⌥⇧Q`（`Alt+Shift+Q`）与协议命令 `xiaolv.common.pasteQueueNext`，在任意位置依次出栈输出，多字段录入无需反复呼出弹窗。
- **选区快速包裹快捷指令 (Surround Selection)**：注册快捷键 `⌥⇧W`（`Alt+Shift+W`）与右键菜单项「用常用模板包裹选区」，自动校验选区并衔接 `{{xlc:selection}}` 模板。
- **JSON 智能格式化与压缩引擎**：动作菜单提供「{} 格式化 JSON 并复制」与「{} 压缩 JSON 并复制」，纯函数安全转换。
- **全套质量门禁**：单元测试增至 762/762 项全绿通过。

## [0.9.6] — 2026-10-27

盘古之白中英文智能排版、制表符表格转 Markdown 与语境问候宏。

### 新增与优化
- **盘古之白中英文智能排版规范化 (`formatPanguSpacing`)**：在汉字与英文字母/数字间自动插入规范空格，清理全角标点冗余空格，保护代码、链接与宏语法；表单快捷变量条新增「✦ 盘古排版」，动作菜单新增「✦ 盘古排版 (中英文加空格并复制)」。
- **制表符表格转标准 Markdown 表格 (`tsvToMarkdownTable`)**：针对 Excel/网页复制的制表符表格智能嗅探并一键转换为标准 Markdown 表格，表单与动作菜单均提供一键快捷入口。
- **语境自适应时间段问候宏 (`{{xlc:greeting}}`)**：根据当前时段自适应求值为中文（早上好/中午好/下午好/晚上好/夜深了）或英文 `{{xlc:greeting|en}}`（Good morning/afternoon/evening）。
- **剪贴板多选「⊞ 合并收录」闭环**：多选勾选 2 项以上条目时，底部操作栏智能提供「⊞ 合并收录 (N项)」，一键拼接沉淀为常用语块。
- **全套质量门禁**：单元测试增至 759/759 项全绿通过。

## [0.9.5] — 2026-10-27

模板包导出隐私脱敏合规过滤器与全表面安全闭环（G31 落地）。

### 新增与优化
- **模板包导出隐私脱敏合规套件 (G31 完整落地)**：模板包导出界面装配一键隐私脱敏开关与专属独立规则配置对话框，支持“掩码替换 (`mask`)”与“变量化占位符 (`placeholder`)”，精准脱敏大陆手机号、邮箱、身份证、API Token 及自定义敏感词，纯函数运行且零副作用。
- **全套质量门禁**：单元测试 753/753 项全绿通过。

## [0.9.4] — 2026-10-27

SuperMemo 渐进反思批判模板包与金句沉淀通道（Issue #2 落地）。

### 新增与优化
- **SuperMemo 渐进反思批判模板包 (Reformulation Pack)**：响应 Issue #2 中枢深化建议，预置 6 项高阶认知加工模板（核心论点提炼 `thesis`、反思质疑批判 `critique`、知识网状联结 `connection`、现实生活行动 `action`、绝妙金句摘录 `quote` 与四维一体重述卡片），100% 严格符合 B-006 写前安全限制，开箱即用。
- **渐进金句极速资产化沉淀通道 (`captureQuote`)**：开放对外服务接口 `captureQuote`、窗口桥 `window.xiaolvCommon.captureQuote` 与思源协议命令 `xiaolv.common.captureQuote`，支持传递金句正文、作者、来源块与文档，自动推导拼音缩写别名并秒级沉淀入库。
- **全仓二级弹窗版本号规范化收敛**：根治多处二级弹窗标题栏徽标硬编码历史遗留版本的缺陷，统一依赖 `src/constants.ts` 导出的 `PLUGIN_DISPLAY_VERSION`。
- **CHANGELOG 全量同步**：全量补齐面向用户的历史变更日志。
- **全套质量门禁**：单元测试 751/751 项全绿通过。

## [0.9.3] — 2026-10-27

多标签交集复合筛选与批量收录栏场景化收割。

### 新增与优化
- **多标签交集精准匹配**：复合搜索语法支持连续输入多个 `#标签1 #标签2`（如 `#客服 #退款`），系统自动执行交集过滤，精准收敛同时具备多个标签的条目。
- **批量操作栏智能场景分流**：在剪贴板暂存或全域搜索模式下多选勾选条目时，底部操作栏智能隐藏对未入库条目无意义的加标签/设分类按钮，重点凸显 `✦ 批量收录 (N项)`，支持一键将勾选的多条剪贴板碎片沉淀入库。
- **全套质量门禁**：单元测试 748/748 项全绿通过，修复全仓二级子弹窗标题栏徽标版本号常态化统一对齐。

## [0.9.2] — 2026-10-26

智能热度混合排序与前后相邻块语境探针。

### 新增与优化
- **工业级 Frecency 智能热度排序**：参考 Firefox 与 Raycast 标准引入 `frecency` 混合排序模式，以时间衰减阶梯（24小时/7天/30天/90天）动态赋权使用频次，近期高频条目自然稳居首位，久远未用条目优雅下沉。
- **思源源文档前后相邻块语境探针 (`Alt+J`)**：在预览全域思源块时，点击「🔍 前后文」或按 `Alt+J`，无需打开源文档即可就地展开前置句与后置句语境卡片，快速厘清段落上下文。
- **全平台启动器调用脚本大全**：设置面板新增一键复制 Mac Raycast Script Command 脚本与全局直出指令。

## [0.9.1] — 2026-10-26

剪贴板高级清洗引擎与全域块大纲探针直达。

### 新增与优化
- **剪贴板高级清洗引擎（`clipboard-cleaner.ts`）**：针对从 PDF、网页、微信复制的破损文本，提供一键剔除零宽不可见字符（`\u200B` / `\uFEFF`）、智能合并意外软换行（中文无缝续接、英文按词留空、保留段落）、行尾空白清除与连续多余空行压缩。
- **全域思源块大纲层级探针强化**：全域思源块在右侧预览面板中全面装配所属源文档路径直达胶囊（`📄 所属文档`），点击或按 `Alt+H` 瞬间定位并在思源中展开源块。

## [0.9.0] — 2026-10-26

全域检索深化与全场景外部全局直出（双战略方向全面落地）。

### 新增与优化
- **复合高级搜索语法编译器**：在全域块检索与常用库检索中全面支持 `type:code`、`tag:标签`、`#标签`、`cat:分类` 与 `-排除词` 复合检索语法，系统自动将限定词转化为精准过滤规则，消除匹配干扰。
- **搜索结果层次化分区呈现**：当混合召回常用语与全库思源块时，列表顶部展示 `📌 常用语资产 (N)`，下方展示 `🔍 思源全库匹配内容块 (N)` 专属吸顶分区头，界限分明，杜绝认知混乱。
- **外部直出双载荷（`plainText` & `richHtml`）**：`resolve()` 与 `recall()` 响应载荷中直接封装脱敏纯文本（自动剥离 Markdown 语法标记，微信/QQ 必备）与富文本 HTML（保留段落与加粗，Word/飞书/邮件 必备）。
- **全局可用脚本大全一键复制**：设置面板提供开箱即用的 AutoHotkey (AHK 全局热键直喷) 脚本、Quicker 动作配置与 cURL REST API 示例，实现任意外部窗口秒级上屏。

## [0.8.3] — 2026-10-26

行尾动作美学升级与剪贴板一键收录智能脱敏。

### 新增与优化
- **行尾操作按钮组（`.xlc-row-action-wrap`）视觉微动效**：列表行尾的 `✦ 收录` 与 `↗ 定位` 双按钮采用 24×24 胶囊平滑渐变，默认半透明，悬浮时高亮激活，大幅降低阅读干扰并提升点击命中感。
- **剪贴板一键收录标题智能清洗**：从剪贴板一键沉淀为思源常用语块时，系统自动识别并剥离展示用的 `📋 ` 等符号前缀，来源类型精准标记为 `sourceType: "clipboard"`，确保落库块属性纯净规整。

## [0.8.2] — 2026-10-26

行尾操作按钮场景化定制与剪贴板隐私清空。

### 新增与优化
- **列表行尾操作按钮精准分流**：剪贴板条目行尾展示 `✦ 沉淀为常用语 (Alt+S)`；全库思源块条目展示 `✦ 一键收录 (Alt+S)` 与 `↗ 在思源中定位源块`；常用库条目精准保留 `★/☆ 收藏切换`，消除全域块误收藏导致的侧车逻辑污染。
- **剪贴板视图一键清空暂存**：在剪贴板作用域下，统计提示条新增 `[清空暂存]` 快捷操作，一键清除所有会话剪贴板缓存，保障个人隐私安全。
- **对外桥扩充剪贴板流读取**：`XlcBridgeApi` 与 `protocolCommands` 暴露 `getClipboardHistory()`，供外部 Quicker 与桌面脚本无 UI 获取暂存流。

## [0.8.1] — 2026-10-26

会话级剪贴板流暂存与一键资产化沉淀。

### 新增与优化
- **会话级「📋 剪贴板」历史暂存栈**：搜索工作台顶栏分段控制器正式新增 `📋 剪贴板` 作用域，轻量监听并自动暂存最近复制的 30 条文本（带复制时间、前缀摘要与字符数），支持 FIFO 自动淘汰。
- **零块污染与数据分层架构**：严格恪守数据分层纪律，剪贴板历史仅走轻量侧车暂存，绝对不向思源笔记本写块，杜绝垃圾数据与同步膨胀。
- **Alt+S 一键资产化沉淀飞轮**：在剪贴板历史视图中，选中任意复制过的碎片文本按下 `Alt+S`，即刻唤起表单自动推导标题、类型与拼音别名，一秒沉淀为思源笔记永久块资产。

## [0.8.0] — 2026-10-25

生态联邦跨插件桥能力完备对齐与大版本里程碑。

### 新增与优化
- **生态跨插件桥能力 100% 对齐**：`XlcBridgeApi` 对外挂载对象补齐 `hasCapability` 动态能力协商方法，新增 `recent()` 与 `favorites()` 快捷方法，入参支持纯字符串直接检索；与雷切、快门中枢跨插件联邦 SDK 实现 100% 无缝对接。
- **全插件所有二级弹窗视觉规范全面收敛**：包括主搜索、新建表单、设置弹窗、就地快编、多库比对、导出脱敏、CSV 向导、全库发现、模板包导出、Espanso 导入与标签体检全部装配 `.lv-dialog-title-wrap` 22×22 帝王紫底勋章。

## [0.7.9] — 2026-10-25

外部 Recall 别名直达调用频次与热度自核算。

### 新增与优化
- **外部调用热度闭环**：通过外部窗口桥、思源协议命令或 Quicker 动作触发 `recall(aliasOrKeyword)` 别名闪电直达时，系统自动核算命中条目的调用频次（`recordUsage`）并刷新最近使用列表（`touchRecent`），确保外部调用同样精准反哺到常用排序算法与设置面板 Bento 效率看板中。

## [0.7.8] — 2026-10-25

纯函数安全数学计算引擎扩展。

### 新增与优化
- **新增内置数学函数支持**：`{{xlc:calc|...}}` 算术引擎新增 `max(...)`、`min(...)`、`pow(base, exp)` 与 `sqrt(val)` 支持，在保持 100% 绝对零 eval、零 Function 纯净递归下降解析的同时，满足复杂工程参数计算、折扣区间比对与幂次开方等商务技术模板场景。

## [0.7.7] — 2026-10-25

全插件子弹窗规范化与全场景键盘避让收口。

### 新增与优化
- **深度排查并全量覆盖子弹窗品牌标题栏**：为 CSV/TSV 导入向导、全库发现对话框、首次配置向导、模板包导出、Espanso 导入、AI 标签体检及导入策略弹窗全量装配 `.lv-dialog-title-wrap` 22×22 帝王紫勋章。
- **全场景移动端键盘避让落地**：CSV 向导等长表单全面挂载 `visualViewport` 动态计算安全底边距，消除任何遮挡操作按钮的边界缺陷。

## [0.7.6] — 2026-10-25

弹窗标题规范全域收官与搜索响应微优化。

### 新增与优化
- **搜索历史胶囊免防抖秒级直搜**：点击搜索历史 Chips 胶囊时，立刻清除输入防抖并瞬间执行检索（`0ms` 延迟），杜绝点按后立刻回车偶发空结果的竞态问题。
- **全域弹窗品牌标题栏 100% 对齐**：同步比对合并模态框与导出脱敏弹窗全面装配 `.lv-dialog-title-wrap`。

## [0.7.5] — 2026-10-25

全域快编弹窗体验升级与细节优化。

### 新增与优化
- **就地快编弹窗品牌标题栏规范化**：全域块就地快编（`QuickEditDialog`）全面接入 22×22 帝王紫底白标 + 标题 + 版本徽标 `.lv-dialog-title-wrap`。
- **移动端虚拟键盘避让**：快编弹窗挂载 `window.visualViewport` 动态计算安全底边距，彻底杜绝手机平板打字时软键盘遮挡保存与取消按钮。

## [0.7.4] — 2026-10-24

全链路 E2E 排查、交互审计与极端边界修复。

### 修复与优化
- **录入表单类型选择器 DOM 挂载修复**：修复新建表单中 `typeSelect` 未挂载至 `typeWrap` 的隐蔽缺陷，确保文本/代码/外链等 8 种类型下拉框在所有端正常呈现与切换。
- **updateItem 空正文更新边界修复**：允许在更新条目元数据（标题/别名/标签/分类）时传递空字符串 `markdown`，保持正文不变且属性更新生效。
- **E2E 交互与真内核全链路双闭环**：通过 77 项 UI 交互链路审计全绿通过，隔离真内核 14 项全生命周期集成测试 100% 通过。

## [0.7.3] — 2026-10-24

Bento 数据看板与高频资产 Top 榜直达。

### 新增与优化
- **设置面板 Bento 看板新增「⭐ 高频资产 Top 榜」**：在设置面板便当盒数据看板下方，自动汇总用户使用频次最高的常用条目并展示为交互胶囊，点击即可一键提取正文并复制到剪贴板。
- **高频资产热度直观可视化**：结合 7 天活跃与累计调用指标，直观审视知识复用效益与高频资产分布。

## [0.7.2] — 2026-10-24

多格式剪贴板直喷与智能别名推荐。

### 新增与优化
- **纯文本清洗快捷复制 (`Alt+Shift+C`)**：针对不支持 Markdown 格式的外部场景，一键剥离所有 Markdown 语法标记，直出纯净无杂质的纯文本。
- **新建与编辑表单智能别名推荐**：输入常用语标题时，表单自动推导拼音缩写（如“客户满意度调查”推导 `khmydde`），在别名输入框下方呈现为轻量胶囊，点击即可一键填入。
- **全格式快捷剪贴板闭环**：形成 Alt+C（标准富文本/HTML）、Alt+Shift+C（清洗纯文本）、Alt+M（原始 Markdown 语法）与 Alt+R（思源块引用）的完整复制矩阵。

## [0.7.1] — 2026-10-23

块层级上下文大纲探针与多格式复制增强。

### 新增与优化
- **块层级大纲路径探针 (`Alt+H`)**：搜索全域块或常用条目时，按 `Alt+H` 瞬间浮显当前块在笔记体系中的完整层级大纲路径；预览面板元数据行新增 `📄 所属文档` 路径标签，单点直达源文档。
- **原始 Markdown 语法快捷复制 (`Alt+M`)**：按 `Alt+M` 直接将带有原生语法的 Markdown 内容复制到剪贴板，支持窗口固定模式（Alt+P）常驻连续取用。
- **随机选择宏支持整数范围生成 (`{{xlc:random|1..100}}`)**：扩展 `pickRandomOption`，支持连续数字区间随机生成。

## [0.7.0] — 2026-10-23

原生块生态联动与自然宏扩展里程碑。

### 新增与优化
- **思源属性视图（AV 数据库）自动化联动**：在设置面板增加原生属性视图（Attribute View）联动指引，用户可在思源笔记中任意插入属性视图并配置规则「`custom-xlc-id 存在`」，自动以原生表格、看板多维聚合管理全部常用资产。
- **时间戳与周数动态宏扩展**：新增 `{{xlc:timestamp}}`（秒级 Unix 时间戳）、`{{xlc:timestamp|ms}}`（毫秒级时间戳）、`{{xlc:week}}`（ISO 周数），并在变量快捷条中提供一键点选。

## [0.6.9] — 2026-10-23

活资产（Live Synced Block）与快照资产双模态直出。

### 新增与优化
- **⊞ 同步嵌入块一键插入 (`Shift+Enter`)**：在搜索工作台或预览区按下 `Shift+Enter`，直接将目标条目作为思源原生嵌入块（`insert-embed`）插入，源条目变动时所有插入处实时同步更新。
- **＋ 块引用链接一键插入 (`Alt+Enter`)**：按下 `Alt+Enter` 直接将条目作为思源标准块引用（`insert-ref`）插入。
- **预览面板操作栏升级**：新增「⊞ 同步嵌入」与「＋ 插入引用」显式操作按钮。

## [0.6.8] — 2026-10-22

深度融合思源块双链体系与外部连续调用。

### 新增与优化
- **📌 窗口固定与连续调用模式 (`Alt+P`)**：顶栏新增固定按钮，开启后弹窗保持打开不销毁，专为跨应用高频连续取用场景打造。
- **思源双链联动：块引用语法秒复 (`Alt+R`)**：全域检索按下 `Alt+R`，自动提取目标块 ID 并生成标准思源块引用语法 `((blockId '锚文本'))` 写入剪贴板。
- **定位源文档块 (`Alt+D`)**：搜索选中任意块或常用条目，按 `Alt+D` 直达源文档并滚动定位高亮。
- **多选复选变量类型 (`multi`)**：支持 `{{xlc:ask:需求|UI设计,前端开发|multi}}`，在填参卡片呈现多选胶囊。

## [0.6.7] — 2026-10-22

生态统领指令落地与根目录发布包对齐。

### 新增与优化
- **根目录扁平 `./package.zip` 构建生成**：配置 Webpack `ZipPlugin` 的 `path` 直接在项目根目录生成扁平结构的 `./package.zip`。
- **英文名加空格规范化**：`plugin.json` 中的英文名规范为 `"Lv Common (Beta)"`；`minAppVersion` 提升至 `"3.8.4"`。
- **单色矢量图标升级**：全面更换顶栏、侧栏与面包屑图标为带 `{{ }}` 变量大括号的 32×32 单色矢量图标（`iconXlcCommon` 与 `iconLvCommon`）。

## [0.6.6] — 2026-10-22

弹窗标题规范化与分段胶囊交互修复。

### 修复与优化
- **统一 `.lv-dialog-title-wrap` 品牌标题栏规范**：主搜索工作台、新建录入表单与设置面板全面接入 22×22 帝王紫底白标 + 标题 + 版本胶囊。
- **分段控制器修复与「全部」选项加入**：修复分段控制器底槽激活胶囊类名匹配；新增「全部」默认选项。
- **生态事件 `COMMON_CREATED` 广播**：条目创建成功后通过宿主事件总线广播 `xiaolv:common:item-created`。

## [0.6.5] — 2026-10-22

小驴生态联邦协同与视觉美学全面升级（Epoch 6 标准）。

### 新增与优化
- **跨插件联邦四别名挂载与安全注销**：对外窗口桥全面兼容 `window.xiaolvCommon`、`window.LvCommon`、`window.lvCommon`、`window.siyuanCommon`。
- **生态宏 `{{xlc:checkin:today}}` 优雅解析**：基于 `ecosystem-bridge-kit` 的 `callBridge` 安全探测并调用小驴打卡公开接口。
- **向小驴雷切工作台注册「常用资产」小组件**：安全注册 `common-quick-palette` 模块。
- **托斯卡纳帝王紫 + 赛博薄荷绿美学注入**：注入专属品牌色 `--lv-brand: #9333EA` 与 `--lv-accent-mint: #10B981`。

## [0.6.4] — 2026-10-22

录入与创作辅助体验升级。

### 新增与优化
- **常用标签一键快速点选追加 (`.xlc-capture-quick-tags`)**：新建或编辑常用语时，表单自动提取当前内容库的高频标签呈现为 `+标签` 胶囊，点击即可一键追加。
- **分类自动补全 Datalist 联动**：分类输入框自动绑定已有库分类 datalist，打字时自动联想已有分类。
- **变量快捷插入条增加条件开关语法**：快捷变量条新增 `{{xlc:ask:条件字段=包含内容|toggle}}` 按钮。

## [0.6.3] — 2026-10-21

跨端调用体验与条件段落实时展开强化。

### 新增与优化
- **变量填参卡片新增「⧉ 复制」通道 (Alt+C)**：用户填入参数后无需先插入编辑器，直接点击「⧉ 复制」或按 `Alt+C` 即可将展开后的最终正文写入剪贴板。
- **条件开关段落（toggle）实时展开与双向状态同步**：模板声明 `{{xlc:ask:发票=请下载专票|toggle}}` 时，变量卡片直接渲染为滑动开关，并在实时展开预览区即时同步回显。

## [0.6.2] — 2026-10-21

同类产品（Raycast / TextExpander）灵感融合与极致体验打磨。

### 新增与优化
- **条件开关段落支持 (`{{xlc:ask:名称=内容|toggle}}`)**：借鉴 TextExpander 的 Optional Text Block，开启时渲染内容，关闭时安全剔除该段落。
- **动作菜单新增「复制模板原文」**：含有动态变量的条目在动作菜单新增 `📄 复制模板原文（不展开变量）`。
- **全仓双语 i18n 完整性与 XSS 安全防御全面加固**：自动化遍历扫描补齐占位符双语词条；重构设置面板 Bento 数据卡片为纯 DOM 原生节点。

## [0.6.1] — 2026-10-21

全矩阵功能交互与体验深度优化。

### 新增与优化
- **同步比对模态框搜索与多态聚焦**：新增实时关键词搜索输入框，五态统计卡片支持点击切换单选/反选。
- **变量候选项单点联动与状态高亮**：变量填参卡片增加可点选快速候选项胶囊行，实时展开预览同步刷新。
- **官方思源 3.8.8+ 核心契约深度对齐**：声明 `settingsWindow: true`；存储层加载时清理内存脏缓存；全库块检索参数修正为官方相关度降序 `orderBy: 7`。

## [0.6.0] — 2026-10-21

全域搜索终端与思源全库块全文检索（Zero-SQL）。

### 新增与核心优化
- **思源全库块级全文检索（Zero-SQL）**：官方端点 `/api/search/fullTextSearchBlock` 深度接入，恪守零 SQL 红线，支持全库百万级块毫秒级全文召回，自动清洗 `<mark>` 标签与 Kramdown 结构保真。
- **搜索前缀穿透与范围限定语法**：输入以 `@`、`/` 或 `sy:` 开头瞬间切换全库模式；支持 `in:路径`、`path:路径` 与 `book:笔记本` 限定目录穿透检索。
- **Headless 纯求值与外部直出 (`recall` / `resolve`)**：开放无 UI 展开计算接口，自动递归展开嵌套片段与动态变量；暴露思源协议命令与窗口桥。
- **Bento Grid 双色便当盒数据看板**：设置面板引入芒果日落暖橙与香芋柔紫双色卡片，数据统计与成就感兼备。

## [0.5.0] — 2026-10-19

强化动态模板与占位符能力（日期算术/中文自然语言/选项标点容错/嵌套诊断），新增 Compact Bundle 紧凑分享与依赖预检，加固写前防御与异常处理硬门禁。

### 新增

- **日期算术与中文自然语言**：动态占位符扩展支持 `{{xlc:date|+3d}}`、`{{xlc:date|-1w}}`、`{{xlc:date|+1y}}`、`{{xlc:date|next_monday}}`，以及中文快捷短语 `{{xlc:date|今天}}`、`{{xlc:date|明天}}`、`{{xlc:date|后天}}`、`{{xlc:date|昨天}}`、`{{xlc:date|下周五}}` 等，月/年进位按日历月末钳制。
- **选项多维标点归一化**：变量下拉选择（`{{xlc:ask:方案|标准版，专业版，旗舰版}}`）与随机占位符（`{{xlc:random|红包、优惠券、感谢信}}`）全面支持中文全角逗号 `，` 与顿号 `、` 切分，彻底消除中文输入法下的格式误判。
- **变量填充卡默认值与预填**：支持等号语法 `{{xlc:ask:币种=CNY}}` 与单选项回退机制，并在唤起填充卡时自动预填默认值，保留修改自由。
- **嵌套片段语法可视化与可观测性**：详情预览窗格直观回显 `{{xlc:snippet:标题}}` 代码芯片；`LibraryService` 新增 `expandSnippetRefsDetailed`，精细跟踪展开标题、缺失项、递归成环熔断与最大层级。
- **模板包依赖预检与策略弹窗分级警示**：Markdown 模板包首部清单聚合声明 `snippets:` 依赖；导入解析器比对缺失依赖并在策略卡片醒目呈现黄色警告徽标与缺失项清单。
- **Compact Bundle 紧凑分享与直接导入**：支持将模板包序列化为单行 `xlc-bundle:...` Base64 文本或 `xlc://import?bundle=...` URL 链接，导入管道直接兼容并执行完整冲突校验。
- **Espanso 语法导入保真度增强**：支持自动推断代码围栏、提取并填充安全 URL 属性，并在纯文本与 Markdown 间安全切换。
- **搜索多关键词与分词标点容错**：除空格外，全面支持中英文逗号、斜杠、反斜杠、加号、分号与竖线作为连接符，并保持跨字段 AND 组合累积分数与高亮对齐。
- **拼音连续音节平滑高亮**：重构音节定位算法，支持末字全拼前缀平滑定位，彻底消除打词过程中高亮闪断闪烁感。
- **搜索时间范围筛选模型**：`SearchQuery` 扩展 `dateRange` 闭区间时间过滤，支持按创建时间与更新时间检索。
- **捕获查重排除自身与全角空格归一化**：编辑条目保存时通过 `excludeId` 避免与自身历史标题/内容自撞误报重复。
- **独立笔记本补偿凭据与进度反馈**：独立笔记本两步编排提供进度回调，补偿删除失败时在设置 UI 显式暴露残留 notebookId 凭据。

### 修复与加固

- **B-006 Kramdown 写前保守防御**：正文写入限制为单行正文或一个完整代码围栏，显式拦截 `>`、列表、表格、超级块等 Markdown 结构标记，避免隐式容器解析失控。
- **静态错误处理硬门禁**：新增 `scripts/check-error-handling.cjs` 静态扫描门禁，禁止直接读取 thrown value 属性，统一走 `toErrorMessage`。
- **标签多维标点修正与井号清洗**：修正历史笔误正则，支持全角逗号、顿号、分号与连续空白，并自动清洗思源原生 `#` 标签前后缀。
- **未来与不可读侧车覆盖防护**：侧车读取失败时拒绝覆写本地设置。

### 验证与已知边界

- 全套质量门禁：单元测试 553/553、类型检查、错误处理静态扫描、密钥扫描、包完整性检查、Chrome 生产 UI 冒烟（80+ 项断言）与交互审计（74/74）全绿通过。
- B-005（操作系统沙箱）未解除前停止真实 Electron 宿主实验；B-006 多块正文更新与 AST 验证继续保持单行/围栏防御。真实 AI 与 Android 触控边界继续保留。集市（bazaar）严禁自行推送，本次发布为独立 GitHub Release。

## [0.4.2] — 2026-10-16

原文留在笔记中，通过标签发现、保存视图和引用入口加入常用，并改进搜索与键盘调用。

### 新增

- 发现面板合并思源原生标签与 `custom-xlc-tags`，支持精确标签筛选、标签计数、当前筛选全选和批量建立引用入口；仍可选择复制正文快照。
- 保存文档、笔记本或文档树的标签视图，从设置 → 常用视图重开并同步引用入口；规则只存范围与标签，重复同步按来源块 ID 跳过已有入口。引用调用读取源块最新正文，并提供“插入源内容”“插入引用”“插入嵌入”和打开来源等独立动作。
- 搜索支持空格分隔的多关键词组合、拼音命中汉字高亮与常见多音词纠正；增加最近查询回溯、点击标签筛选、分类彩色徽标和单条使用次数重置。收藏/最近无结果时可一键扩大到全库并保留查询。
- 补齐数字键快速插入/复制、Tab 导航和编辑/副本/删除/收藏快捷操作；支持向搜索面板拖放文本或链接，以及在非输入区粘贴后打开捕获表单。内置场景模板扩充至 20 项。

### 修复

- 保存视图使用宿主命名表单；修复自动勾选与复选框显示不一致、长标签遮挡、小窗口撤销按钮裁剪和文档树子文档范围误判。
- 笔记本视图固定保存时的目标，入口文档移动后不再切换扫描笔记本；旧规则缺少目标时提示重新保存。同步后关闭提供保留撤销或关闭保留条目的选择，确认切换后继续打开请求的视图。
- 在搜索、异步正文读取、协议查询和排队前固定插入目标；原编辑器关闭或选区失效时明确降级复制，避免误写后来激活的文档。复制失败保持失败回执，执行前提示不再提前声称复制完成。
- 引用来源失效时显示原因，复制或插入源正文失败，不静默使用旧正文。

### 验证与已知边界

- 类型检查、单元测试、生产构建、浏览器 UI smoke、交互审计、密钥扫描和包检查纳入发布门禁；具体结果见 [交付记录](https://github.com/ai68298100/xiaolv-common/blob/v0.4.2/docs/delivery.md)。
- 思源内核核心与发现链路已有独立验收；思源 3.8.7 / Electron 44.7.0 仅保留已覆盖动作的局部功能证据。测试镜像曾额外打开日常工作区并自动云同步，数据影响尚未确定；整体隔离声明已撤回，后续 Electron 实验因 B-005 停止。新增进程检查只提供检测，不代表隔离问题已解决，见 [事故记录](https://github.com/ai68298100/xiaolv-common/blob/v0.4.2/docs/electron-isolation-incident-2026-10-16.md)。
- 真实 AI、Android 触控与图片位图剪贴板仍待验证；连续引用/嵌入后可能因宿主选区失效而降级复制。B-004 设置异常尚未定位，有限压力样本未复现不等于已修复，见 [阻塞清单](https://github.com/ai68298100/xiaolv-common/blob/v0.4.2/BLOCKERS.md)。
- 保存视图目前支持文档、当前笔记本和文档树；指定笔记本/全部笔记本仍可手动发现，暂不能保存为视图。同步由用户触发，不做后台自动收录。

## [0.4.1] — 2026-10-14

整体：收敛全站视觉变量并完成桌面/移动密度、按需发现与懒加载路径的发布前收口。

### 新增

- 当前文档发现服务和发现面板：扫描顶层块、按状态/类型/文本筛选、预览正文、单条或批量收录，并显示来源路径与逐项回执。
- 编辑器右键和命令面板入口，以及发现/预览/收录/关闭会话协议命令。
- 统一的设计变量基座：字号、行高、4px 间距栅格、圆角、阴影、动效和亮暗主题语义色。

### 优化

- 收录前重新校验来源块和正文；同源、同文、索引不完整和会话失效均明确反馈。
- 捕获表单保存触发时的来源类型和文档快照，关闭或卸载时释放发现会话。
- 桌面弹窗、搜索列表、表单和预览区放大；移动端压缩标题与筛选占用并保持触控入口可达。
- 修复思源 stage 中懒加载分块按站点根路径请求的问题，设置与 Espanso 分块从插件目录加载。

### 验证边界

- 浏览器生产 UI smoke、交互审计、单元测试、类型检查、构建、密钥扫描和包检查通过；当前笔记本/指定范围发现及 Electron/Android 现场验收尚未完成。
- 外部参考与明确边界记录于 `docs/research-2026-10-14.md`；变量前后数值见 `docs/design-token-convergence-2026-10-14.md`。

## [0.4.0] — 2026-10-11

### 新增

- 对外窗口桥 `window.xiaolvCommon` v1（只读子集）：兄弟插件可协商后调用 search / get / recent / favorites 与完整能力描述符；方法返回 xiaolv-common/v1 协议信封。写入面留待 v2（桥写开关设计，见 ADR 0013）。

## [0.3.9] — 2026-10-10

围绕首次使用和日常调用体验，统一入口检查、页面反馈、表单布局与跨页面状态刷新。

### 新增

- 新用户首屏增加三步快速开始卡，空库态可重复打开完整使用帮助；帮助补充搜索、插入、复制、变量和模板分类规则。
- 主页面继续提供常驻「新建」和无结果新建入口，命令面板支持「新建条目」快捷操作。

### 优化

- 首次设置默认推荐在现有笔记本中新建专用库文档，笔记本加载、空列表、失败和重试状态提供明确反馈，设置中可随时更改库和模式。
- 主页面快捷键、搜索语法、筛选、排序、空态和保存位置统一为语义化文案；移动端提示与点按、长按操作一致。
- 新建、编辑、首跑、设置、导入等表单统一内边距、滚动边界和按钮可达性；跨页面写入后同步刷新列表、筛选、预览与计数。
- 捕获入口提前检查内容库配置，读取、查重、保存、复制和插入失败均提供可恢复反馈；无活动编辑器时明确显示复制降级语义。

### 修复

- 修复变量填写取消后搜索上下文丢失、定向嵌入误写成引用、外部变化后筛选残留和 Espanso 预览提交旧结果。
- 修复 Markdown 模板包解析时把下一条条目元数据并入当前正文的问题。

### 验证边界

- 独立思源内核 E2E 12/12 通过；类型检查、单元测试、生产构建、交互审计、包检查和密钥扫描通过。
- 思源 Electron 桌面端插件运行时及 Android 真机仍待现场验收，详见 `BLOCKERS.md` 的 B-001/B-002。

## [0.3.8] — 2026-10-10

完善常用内容的新增入口、首次设置和使用引导，并补齐相关状态反馈。

### 新增

- 搜索面板顶栏常驻「＋新建」；搜索无结果时可直接新建，并把普通搜索词作为可编辑标题候选（`?` 语义查询不预填）；命令面板新增「新建条目」（`⌥⇧N`）。
- 增加面板内使用说明和首次设置指引，覆盖新增、搜索、插入及模板变量。
- 内置模板示例扩展至 16 条，包含使用说明、邮箱、地址和联系方式分类；模板由用户在设置中确认导入。

### 优化

- 首次设置默认推荐在现有笔记本中新建专用内容库文档，同时保留已有文档、文档树和按笔记本模式。
- 补齐笔记本读取、空列表、根目录检查、文档搜索的加载/错误/重试反馈；明确分类是条目元数据，保存在当前库文档中。
- 移动端使用说明改为点按和长按操作，避免展示不适用的桌面快捷键。
- 更新 README 的快速开始、系列插件索引、QQ 反馈群和折叠历史版本摘要。

### 修复

- 修复 Markdown 模板包解析时把下一条条目元数据并入当前正文的问题。
- 修复英文界面空结果新建按钮仍显示中文的问题；补齐插入失败、复制失败及条目读取失败时的可见反馈。

### 验证边界

- 类型检查、单元测试、生产构建、包结构、密钥扫描和浏览器 UI 自动化通过；思源 Electron 桌面端及 Android 真机尚未验收，详见 B-001/B-002。

### 维护

- 发布包加入 MIT `LICENSE` 文件，并纳入包结构门禁，确保 README 中的许可链接在解压后可用。

## [0.3.7] — 2026-10-09

### 新增

- **日期算术占位符**：`{{xlc:date|+3d}}`「三天后」、`{{xlc:date|-1w}}`「一周前」、`{{xlc:date|+2m}}`/`{{xlc:date|+1y}}`，以及 `{{xlc:date|next_monday}}` 等取「下一个星期几」。月/年进位按日历钳制（1 月 31 日 +1 月 → 2 月 28 日），日期写坏（如 `+3x`）一律原样保留不吞内容。捕获/编辑弹窗的变量快捷条已加入 `{{xlc:date|+3d}}` 一键插入。
- **随机选择占位符**：`{{xlc:random|选项A,选项B,选项C}}` 插入/复制时随机取一项——问候语、开场白、抽签类内容不用再手动改。无可选项时保留原文。
- **多行文本变量**：`{{xlc:ask:字段|textarea}}`——填充卡片渲染为可纵向拉伸的多行文本框，Enter 换行（插入走按钮或 Tab 到按钮后回车），适合长备注、多行结论类字段。变量快捷条与搜索预览的字段回显同步支持。
- **从 Espanso 迁移**：设置 → 数据 → 「从 Espanso 导入」——粘贴 Espanso match 配置（base.yml）全文即可批量转入：日期/剪贴板/随机变量与表单字段自动映射为本库语法，无等价映射的变量（script/shell 等）原样保留并逐条列出；同一触发词重复导入走冲突策略（跳过/覆盖/改名）。TextExpander 专有格式暂不支持。

### 修复

- **P0 · 全新工作区首跑无法完成**：思源 `lsNotebooks` 返回的数据信封是 `{notebooks:[…]}`（对象）而非裸数组，插件按数组解析恒得空表——首跑引导与「更改库」的笔记本下拉永远为空，「创建新库文档」被输入校验拦死，点创建只弹「条目数据无效」。真机首跑验收（此前所有验收环境都预配了库，该旅程从未被端到端验证）发现并修复。
- 导入按钮表述修正：「导入 JSON」→「导入 JSON / Markdown 包」——该按钮同时接受 .md 模板包，原表述误导。
- **来源失效警告显示滞后**：来源块被删除后，列表中的 ⚠ 失效警告此前要等到「下一次搜索且距上次来源检查超过 30 秒」才出现——与「来源删除必须可见」的承诺不符。现来源检查节流缩短到 5 秒，且检查完成后立即刷新当前列表，最坏滞后一个检查周期（≤5 秒）。
- 变量填充卡在多字段（上限 16 个、多行字段更高）时可能撑出屏幕、「插入」按钮不可达：卡片限高，标题/说明/按钮固定，仅字段区内部滚动；含多行字段时提示行如实说明「多行框内 Enter 换行」。

### 说明

- 带参占位符的分隔符采用 `|` 而非 `:`：真机验收发现思源把 `:date:` 当作 emoji 短代码，`{{xlc:date:+3d}}` 形式落库即损坏成 `{{xlc📅+3d}}`，故该形式永不展开、保留原文，请统一使用 `|` 形式。三项动态特性与首跑/迁移路径均已在真实前端 + 真实内核完整验收。

## [0.3.5] — 2026-10-09

### 修复

- 索引缓存在「重建期间发生数据写入」的时序下，会把不含最新条目的旧索引返回给部分内部检查（如保存时的同文去重），导致去重防护偶发失效。现确保此类调用恒获得新鲜索引。

## [0.3.4] — 2026-10-09

## [0.3.4] — 2026-10-09

### 修复

- **P0 · 每次输入后页面闪一下、设置页疯狂闪烁**：插件未覆盖宿主 `onDataChanged`，每次插件数据写入（搜索输入、筛选变更、开关切换等经 400ms 节流的侧车保存都会触发）后，宿主会重载整个插件——全部 UI 销毁重建。现声明数据变更由插件自行处理（数据变更仅使索引缓存失效，下次打开自动重建），宿主不再重载。
- 设置页频繁闪动的另一根因：设置、首跑引导、标签体检、导入策略、模板包导出五类弹窗高度为 auto，内容增减触发居中重算导致整窗跳位——改为固定高度 + 内部滚动，内容增减不再顶跳弹窗。

## [0.3.3] — 2026-10-09

### 修复

- **P0 · 真实思源前端插件不装载**：webpack 输出从 umd 改为 commonjs2——umd 包装把导出写到 SiYuan 加载器读不到的位置，真实前端报 has-no-export，插件静默不装载（v0.2.0 起所有发布包受影响，R142 真机验收发现）。
- **P0 · 真实前端所有弹窗空壳**：SiYuan v3.8 起弹窗内容容器为 .b3-dialog__body（旧版 .b3-dialog__content 不存在），全部弹窗挂载点双选择器兼容（R142 真机验收发现）。
- **P0 · 生产压缩器丢导出**：esbuild 压缩器会丢弃 commonjs2 的 module.exports 赋值（A/B 实证），压缩器回退 webpack 默认 terser；esbuild-loader 仅承担 TS 转译。

> 以上三项由 R142 全自动真机验收（独立内核 + 真实 web 前端 + CDP 驱动）首次发现——真机验收的价值实证。

### 修复
- 覆盖导入时如果条目类型发生变化（先删后建），删除前会备份旧内容，建新失败时自动恢复旧条目——不再可能「旧的已删、新的没建成」。
- 笔记本模式下批量导入不再为每个条目重复解析写入文档（此前 100 条导入 = 100 次多余内核往返）。
- **协议面**：`item-created / item-updated / item-deleted` 生命周期事件此前从未发出（README 已承诺）——现已在保存/更新/删除成功时广播；`insert` 传入未知 mode 现在明确拒绝（此前静默按 insert 写入文档）；超时/内核错误不再被折叠成 not-found（避免联动插件误删本地引用）；重复注册提供方不再丢失已注册的运行时；条目来源类型按调用方声明透传。
- **索引**：重建期间发生写入时，陈旧索引不再覆盖缓存（此前新条目会"隐形"直到下次写入）；混合排版文档（普通内容与条目混排）不再对每个无关块发起内核请求（大库索引显著提速）；doc 模式库文档 ID 去重（此前重复配置产生重复搜索结果）。
- **中文输入法**：组词期间按 Enter 不再误触发插入/保存/移动选中（搜索弹窗、捕获表单、变量填充卡、编辑弹窗四处守卫）。
- 块引用锚文本以反斜杠结尾时不再产出损坏的引用语法；协议 `copy-content` 作用于非块引用条目时语义为复制内容（此前会清空剪贴板还报成功）；提供方返回超量结果不再吞掉后续提供方的内容；随机源退化时逻辑 ID 仍满足校验。
- 图片/附件条目内核读取失败不再被误报为「资源缺失」；导入时间戳/标签/来源类型的畸形值在模型层被归一。
- 语义找去重：模型返回重复行号不再出现重复结果；日期变量 `|DATE` 大写形式可用。
- 搜索弹窗提供方行激活时，预览窗格的「插入/复制」现在作用于提供方内容，「AI 变换/打开来源/编辑」正确禁用（此前误作用于最后一个库条目）；鼠标悬停库行会正确退出提供方激活态。
- 插入类动作执行期防重入：双击列表行、按住 Enter 或 Alt+数字不再重复插入同一块；变量填充卡打开时不再叠开第二张。
- 连续点击两个 AI 变换时，先返回的旧结果不再覆盖当前视图（结果串台）。
- 移除动作菜单中重复出现的第二个「删除」项。
- 变量填充卡：点「插入」不再误触取消回调；下拉候选高亮时按 Enter 正确采纳选中值（此前采到旧值）。
- AI 整理对超过 4000 字的内容明确拒绝并提示（此前静默截断前 4000 字出域）；「AI 返回无法解析」与「返回为空」分开提示。
- 动作菜单内删除条目/创建副本后，列表即时同步；复制到剪贴板失败时给出可见错误。
- 设置：创建库文档执行期防重入（不再可能并发创建孤儿文档）；删除自定义变换前弹出确认并给出回执；库状态显示本地化（不再出现裸 `notebook id`）。
- 文档树右键「设为常用库」的回执文案修正（此前误报「已创建库文档：N doc(s)」）。
- 右键捕获的来源类型正确标记（块引用/链接/图片不再一律记为「文档片段」）。
- 空内容的块引用捕获不再被「内容为空」拦截（本就锚定目标块）。

### 优化
- 全量文案审校（48 处）：术语统一（「提供方」「内容库」「保存/捕获」）、修正与实际行为不符的描述（重命名策略的「导入后缀」、收藏「置顶」、占位符「插入时」漏「复制」、AI 开关引用名不全）、英文语法与本地化质量（Chinglish、电报体、术语与 SiYuan 官方对齐）、标点与格式一致性。
- 排序 chip 再点一次即关闭菜单；收藏星标点击后焦点回搜索框，键盘导航不断线。
- 空分类下拉不再渲染成空白小框；列表截断 ⚠ 增加悬停说明；加载占位不再误用「AI 处理中」文案；错误态不再显示「共 0 条」。
- 导出/标签体检按钮增加飞行态文案；模板包导出执行期防重入；空库导出明确报错而非产出空文件。
- 键盘快捷键提示条适配英文界面（此前硬编码中文）。

### 维护
- 设置弹窗崩溃（B-004）缓解实验后复测：同序列 250 步压测 3/3 全部干净（此前 3/3 崩溃），缓解有效；根因仍待真机确认。
- 库文档选择器展开后的聚焦延一帧执行（设置弹窗渲染崩溃 B-004 的敏感路径缓解实验）。

## [0.3.2] — 2026-10-08

### 优化

- 插件显示名称统一为「小驴常用（内测版）」；README 增补内测说明与小驴系列插件索引。
- 安装启用后的命令面板、顶栏、工具栏和面包屑入口在侧车设置读取异常时仍保持可用，并给出明确提示。

## [0.3.1] — 2026-10-08

### 修复

- 插件入口不再等待本地侧车设置读取完成；遇到读取悬挂时 3 秒后使用安全默认值继续启动，命令和顶栏入口保持可用。
- 启动初始化失败与侧车读取失败提供可见提示，避免插件显示已启用但没有入口且无错误线索。

## [0.3.0] — 2026-10-08

### 新增

- 搜索命中高亮：行标题中查询词以主色加粗显示，一眼可辨「为什么出这条」（AI 语义找结果不高亮）。
- 空库引导：内容库为空时显示「内容库还是空的」+ 捕获途径提示 + 「＋ 新建条目」按钮，首跑引导完成后可就地创建第一条。
- 预览窗格元数据行：类型徽标 + 分类/标签（点击即筛选，再点清除，与筛选下拉联动）+ 更新日期。
- 排序直选菜单：点击排序 chip 弹出四档菜单（手动/最近/常用/标题），当前档勾选，替代不可见的循环切换。
- 捕获表单显示落点库名（「… · 库：/常用内容库」），doc/notebook 模式均支持。
- 行内必填反馈：捕获/编辑内容为空保存时内容框红描边并聚焦，输入即清除。
- 定向插入模式横幅：从文档树入口进入时筛选行显示「⤓ 插入到：/路径」，落点不再不可见。

### 优化

- 界面全面对齐设计基准（原型 v3.1）：字号阶梯、间距、圆角、徽标与开关层级按规范收敛；变量填充卡收紧为 360px 紧凑卡。
- 动作菜单默认态动作前置（预览盒移至分区之后）、删除项红色可辨、AI 变换未就绪时结果按钮禁用可见。
- 空结果时预览窗格与移动端「插入选中」整体禁用，不再出现「点了没反应」。
- 搜索刷新列表半透明过渡 + `aria-busy`；预览与菜单的占位文案（暂无预览/AI 处理中）灰显降调。
- 菜单关闭（Esc/外点）后焦点回到搜索框；菜单内 Esc 隔离宿主全局关闭。
- 保存异步期间按钮显示「保存中…」；回执 toast 的长标题截断为 48 字（含文档路径回执）。
- 移动端触控：搜索清空 ×与筛选下拉提至 24/32px，搜索输入 16px 防 iOS 聚焦缩放，回车键位提示。
- 搜索占位符展示「? 前缀 = AI 语义找」；行使用计数等宽数字；Mac 平台快捷键提示显示 ⌘。
- 遵循系统「减弱动态效果」偏好时关闭全部动效。
- 可访问性：表单字段标签关联（label[for] / aria-label）；暗色主题全部类型徽标文字提亮至 AA 对比度。
- 变量填充卡取消后焦点回归搜索框；展开「更改内容库」后文档搜索框自动聚焦。
- 触屏设备（pointer: coarse）下表单输入 16px、设置开关放大至 40×24、变量按钮提至可点尺寸。
- 设置数据区异步按钮（导出/模板包/AI 标签体检/重建索引）统一飞行态：执行期禁用，重建索引显示进度文案。
- 「＋ 添加自定义变换」后新行名称输入自动聚焦；展开「更改内容库」后文档搜索框自动聚焦。
- 预览窗格元数据 chip 显示当前筛选激活态（aria-pressed）；插入到指定文档的内联搜索无匹配时给出提示。
- 菜单关闭（Esc/外点）后焦点回到搜索框；菜单内 Esc 隔离宿主全局关闭。
- 搜索框与菜单内联文档搜索输入关闭浏览器自动填充。

### 修复

- 变量填充卡内变量紫标签、Esc 键帽、类型徽标与输入圆角样式失效（Token 作用域缺口）。
- 首跑引导/模板包导出/导入策略的说明文字回落 16px 正文的层级问题。
- 模板包导出内容清单换行失效（`\n` 三行清单塌成一行）。
- 编辑弹窗保存缺防重入与异常回执（连点可能双写块）；标题显示正在编辑的条目名。
- 设置「doc · N doc(s)」英文裸串改本地化文案；导入策略 skip 图标在中文字体下错位。
- 捕获同文确认弹窗缺 i18n 键导致显示裸键名（`duplicateTitle`/`duplicateConfirm`）。
- 暗色主题下变量紫文字（徽标/语法标签/变量按钮）对比度不足，提亮为 `#b49ae0`。
- 动作/提供方/排序菜单的 Esc 关闭与宿主解耦：只关菜单，不再可能连带关闭整个弹窗。
- 带筛选重开弹窗时的状态错位：筛选下拉已显示选中值、结果列表却是未过滤的。
- 定向插入横幅被超长文档路径撑破布局；预览窗格长标签溢出（均改为单行省略）。
- 定向插入横幅被超长文档路径撑破布局；预览窗格长标签溢出（均改为单行省略）。
- 提供方搜索超时后输家 Promise 拒绝悬浮（未处理拒绝）。
- **GitHub Release 安装包结构错误（dist/ 嵌套导致解压后无法被思源识别，安装失败）**——本版本起包内条目为根相对标准结构，并新增构建后包结构门禁。

### 维护

- 清理 8 个失效 i18n 键（`noLibrary`/`confirm`/`settings`/`pin`/`unpin`/`import`/`export`/`groupAll`，均有被替代证据）。

## [0.2.4] — 2026-10-07

### 维护

- 升级 TypeScript 至 7.0.2，移除已废弃的 `baseUrl` 配置并补充 SCSS 模块类型声明；类型检查、测试、构建和 UI smoke 全部通过。

## [0.2.3] — 2026-10-07

### 修复

- 设置页 AI 正文共享开关在总开关关闭时同步禁用，重建索引失败显示错误并防止重复点击。
- 设置库搜索、笔记本加载和创建失败显示明确回执；来源编辑和重建索引链路消费异步异常。
- 搜索列表补充稳定的无障碍列表/焦点语义，长按支持横向移动取消和销毁清理。
- 捕获表单窄窗口改为单列布局，避免固定字段挤压输入框。

### 验证

- 本地 `pnpm run check`、`pnpm test`（209/209）、`pnpm run build`、`pnpm run scan`、`pnpm run test:ui` 通过；真实宿主和 Android 真机验收仍待 B-001/B-002/B-003。

## [0.2.2] — 2026-10-07

### 修复

- 修复索引摘要、导入冲突快照、Markdown 字段往返、来源健康和 URL 安全校验。
- 修复 notebook 写入落点、服务回执语义、侧车保存失败回执和资源二进制探针。
- 修复收藏排序、AI 整理误自动采纳、预览竞态、provider 导航和捕获重复保存。
- 移动端星标与 AI 操作按钮扩大到可用触控尺寸。

### 验证

- 本地 `pnpm run check`、`pnpm test`（209/209）、`pnpm run build`、`pnpm run scan`、`pnpm run test:ui` 通过；真实宿主写入和 Android 真机验收仍由 B-001/B-002/B-003 跟进。

## [0.2.1] — 2026-10-07

### 修复

- 快速捕获（⌥⇧V）加防重入锁：极短间隔连按不再产生同文重复条目。

### 改进

- 搜索弹窗：新增清空按钮（有输入时出现「×」，一键清空并回焦）。
- 搜索弹窗：浏览态列表按「置顶 → 分类 → 无分类」sticky 分组展示（分类 ≥2 时生效）。
- 设置完成后自动打开搜索弹窗（首次引导 → 空态引导 → 立即捕获，消除首次使用断层）。
- AI 变换视图：结果未就绪时禁用「插入/复制/存为」按钮（防空块），焦点在「取消」时 Enter 正确触发取消。
- provider-example 示例补 payload 支持的动态占位符文档。

### 开发

- 消除异步 chunk（9 处动态 import 改静态导入，恢复单文件打包，消除 chunk 加载路径风险）。
- tsconfig 开启 strict 全族 + noUncheckedIndexedAccess + noUnusedLocals/Parameters（0 错误）。
- 新增 GitHub Actions CI（6 步全门禁自动化 + tag 自动 Release）。
- 新增跨功能集成测试 ×6（变量+嵌套叠加/计数+排序共存/模板包往返/exec 全链路）。
- i18n 死键清理（13 个）。
- README 界面速览扩展至 12 张截图，覆盖 v0.2 全部新功能。
- plugin.json 描述与关键词扩展（覆盖 v0.2 新功能，提升集市搜索发现率）。
- 供应链审计：pnpm audit 零漏洞、密钥扫描零命中、生产包零 console/sourcemap。

## [0.2.0] — 2026-10-07（首个集市候选版）

### 新增

- **内容捕获**：选区 / 当前块 / 剪贴板 / 当前文档 / 右键（块引用、链接、图片、设为库文档）/ 编辑器工具栏 / 命令面板，共八类入口；类型自动推断。
- **桌面搜索弹窗**：双栏（列表 + 实时预览）、窄窗单列、移动端底部 sheet；类型/标签/分类筛选、★收藏置顶、🕐最近、⇅ 排序；键盘全链路 `↑↓ / Enter / Ctrl+Enter / Alt+1~9 直达 / Esc`。
- **变量系统**：`{{xlc:ask:字段}}`（文本/下拉/日期）插入前填充卡片；`{{xlc:cursor}}`、`{{xlc:date}}` 等 9 种动态占位符；code 条目内容保持字面。
- **片段嵌套**：`{{xlc:snippet:标题}}` 引用其他条目，插入时展开（深度 ≤3、环检测、不可解析落可见标记）。
- **分类分组**：浏览态列表按「置顶 → 分类 → 无分类」sticky 分组（≥2 个分类时生效），大库组织一目了然。
- **AI 助手**（默认关，使用思源「设置→人工智能」的模型，不保存密钥）：AI 整理、AI 草稿、AI 变换（内置 5 种 + 自定义指令 ≤10 条）、`?` 前缀语义找、AI 标签体检；硬边界——正文出域显式开关、原文永不被改写、失败诚实提示。
- **模板包**：按分类筛选、命名导出 `.md` 包（含变量清单与资源）；导入自动识别 JSON / Markdown 包，策略三选 + 逐项回执。
- **提示词场景包**：内置 10 个模板（客服回复 / AI 提示词 / 研发写作），一键导入当前库。
- **使用计数与常用排序**：插入/复制自动记次（仅本机、可清空），「⇅ 常用」排序档。
- **快速捕获**：命令「快速捕获剪贴板为条目」（默认 ⌥⇧V）：无表单一步入库、类型推断、同文自动跳过并提示。
- **提供方协议 xiaolv-common/v1**：其他小驴插件可注册内容源（搜索结果出现在提供方分区），12 接口 + 稳定命令 ID + 生命周期事件。

### 数据安全

- 条目锚定真实思源块（`custom-xlc-*` 块属性承载元数据），插件不复制正文进私有库；卸载不丢数据。
- 侧车状态（收藏/最近/计数/偏好）版本化、可重建、可迁移；未来版本数据只读保留不降级改写。
- 所有写入/删除/导入有明确回执；来源块/文档/资源失效 → 标注「来源失效」，不静默消失。
- 不使用 SQL 查询作为核心依赖；外部文本一律按纯文本渲染。

### 已知限制（诚实声明）

- 移动端直接插入、图片位图复制：真机验收前自动降级为复制并明示「待验证」。
- AI 功能需在思源配置模型；未配置 / 超时 / 空响应均诚实提示，不拿假结果兜底。
