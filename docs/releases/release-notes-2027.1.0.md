# 小驴常用 v2027.1.0 发布说明

- 版本：`v2027.1.0`
- 日期：2027-01-01
- 承接小驴生态 CalVer（2027.1.x）；上一发布版本为 `v2026.12.75`
- 变更说明：[docs/v2027.1.0-change-log.md](../v2027.1.0-change-log.md)

## 本版说明

`v2027.1.0` 为 2027.1.0 统一发版之常用仓，汇总以下变更：

- **四原语首批接入（PR #117）**：`capture-coordinator` / `library` / `omni-search` 等领域写入口统一 `isHostReadOnly()` 守卫，命中只读时返回 `readonly` 结构化回执（`ReceiptReason` / `DiscoveryReason` 新增 `"readonly"`），`capture-coordinator` 同步提示只读消息。
- **B8 未知结果 fail-closed（PR #114）**：推送到小驴管家备忘迁移至 `callBridgeOutcome`（`accessMode: "write"`、稳定 `operationId`、2500ms 超时）；`applied` 成功、`unknown` 提示未确认且不盲目重试/回退，其余失败 fail-closed；同步 kit 投影中的 `LvBridgeCallOutcomeError` 与写类串行单飞约束。
- **SQL no-LIMIT 清理与 O6 默认 strict（PR #115）**：`ecosystem-migration-kit` 休眠迁移属性聚合扫描 SQL 保留原查询语义并显式标注 `sql-limit-ok` 豁免理由，新增 O6 显式豁免理由回归断言。
- **2027.1.0 kit 投影与红线基线**：kit #99/#100 同步 T-W3-13 四原语加固与 B8 bridge fail-closed；kit #102 同步 host-readonly 投影（`lv-ai-router` / `lv-secret-host`）；`!important` 基线同步为 6,697/138（跟根仓 PR #98）。

本版不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；发布后 `package.zip.sha256` 已按 Release 实际资产回写。

## 产物

- 大小：1,385,447 bytes（GitHub Release 实际资产，release id `506656859`，published `2027-01-01T16:21:12Z`）
- SHA-256：`0c48542a3ccdf677e0553ab994bc279715914275cab1bcc7669783b33d68749a`（`package.zip.sha256` 已按 Release 实际资产回写）
- `package.zip.sha256`：78 B / asset digest `1c65496abbc94c7e7c51b41502f571144c270dc721ad7fde59b2ee28cbdcf549`
- `release-provenance.json`：13,135 B / SHA-256 `c16065077de05574d92fc13df90926e2acb3c31980d1798ceb00f658b8a8b2e7`
- 构建指标：`dist/index.js` 622,185 B（gzip 194,291 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,827 B（version `2027.1.0`）

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2027.1.0`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`（UTC）、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:ui`、`test:a11y` 与 PR CI 复核。
