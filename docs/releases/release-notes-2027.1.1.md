# 小驴常用 v2027.1.1 发布说明

- 版本：`v2027.1.1`
- 日期：2027-01-02
- 承接小驴生态 CalVer（2027.1.x）；上一发布版本为 `v2027.1.0`
- 变更说明：[docs/v2027.1.1-change-log.md](../v2027.1.1-change-log.md)

## 本版说明

`v2027.1.1` 为 2027.1.1 收尾版之常用仓，汇总以下变更：

- **持久化边界兼容读门禁（PR #124）**：新增 `src/model/compat-read-gate.ts`（自包含轻量等价兼容读链，不打包 kit 校验器），统一覆盖 `state.json`（v1→v2 串行迁移）、`config.json`、模板导出包、Vault 跨机快照与全生态联合灾备包五个边界；未来/未知版本 fail-closed，支持隔离回调，各加载器失败零副作用；新增 6 份真实快照 fixtures 与回归测试。
- **T-W4-07 PR4 共享内核端点契约（PR #121）**：接入 `scripts/kernel-contract-probe.cjs`、`tests/kernel-endpoint-contract.test.cjs` 与共享契约 fixture（39 端点 / 4 nonKernel，3.9 全量零 diff、4.0 七类字段级 diff）。
- **CSS 瘦身与预算收紧（PR #122）**：无损去重重复 CSS（`dist/index.css` 500,491 → 499,714 B，-777 B），按实测下调 `dist/index.js` / `dist/index.css` 基线，`hardBytes` 保留 >80KB 余量契约。
- **kit 投影同步（PR #123）**：同步根仓 #109 T-W3-13 PR2（`lv-notice-kit` 只读判定统一到 `isHostReadOnly`，`lv-kernel-mcp` / `lv-secret-host` / `ecosystem-bridge-kit` 诊断与审计日志迁至 `trimBoundedLogEntries` 有界裁剪）。
- **依赖与测试修正（PR #100 / #120）**：补齐 `postcss` 测试依赖并按包名解析；同步 npm-minor-patch 依赖更新（playwright / sass-loader / typescript / webpack / webpack-cli / js-yaml）。
- **v2027.1.0 收口（PR #119）**：回写 `v2027.1.0` Release 实际 sidecar 与发布说明。

本版不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins、预算阈值与 tag；发布后 `package.zip.sha256` 已按 Release 实际资产回写。

## 产物

- 大小：1,387,748 bytes（GitHub Release 实际资产，release id `507093457`，published `2027-01-02T01:04:06Z`）
- SHA-256：`4afc8067080909b7f90bdf9575aadd04d4b310743f1f36d911f2ecd8c70fa1bc`（`package.zip.sha256` 已按 Release 实际资产回写）
- `package.zip.sha256`：78 B / asset digest `c5476a3bd2a3bca6b7672eee2fb68a2cc271563f75c5543496f7fd530c062096`
- `release-provenance.json`：13,135 B / SHA-256 `69d9c98b6419b2e7c77c36a266f55d87a24e841b4bbf5e9d9a463490ba366608`
- 构建指标：`dist/index.js` 626,397 B（gzip 196,155 B）、`dist/index.css` 499,714 B、`dist/kernel.js` 39,792 B、`dist/plugin.json` 3,827 B（version `2027.1.1`）

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2027.1.1`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`（UTC）、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:ui`、`test:a11y` 与 PR CI 复核。
