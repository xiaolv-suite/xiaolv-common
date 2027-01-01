# 小驴常用 v2026.12.75 发布说明

- 版本：`v2026.12.75`
- 日期：2027-01-01
- 承接小驴生态 CalVer（2026.12.x）；上一发布版本为 `v2026.12.74`
- 变更说明：[docs/v2026.12.75-change-log.md](../v2026.12.75-change-log.md)

## 本版说明

`v2026.12.75` 为 12.75 Stage B 共享底座投影同步版本：
- **安全卸载冲刷（B1）**：`lv-sync-safe-persist` 新增 `maxSyncingMs` 看门狗（默认 60s）与 `dispose({flush:true})` / `disposeAsync()`，在 `sync-end` 丢失或插件卸载前冲刷未落盘变更，避免写入滞留内存。
- **批写文案与撤销收口**：`lv-batch-write` 支持调用方注入 i18n 文案（`labels.actionLabel` / `labels.undoLabel`），撤销文案在执行前校验，稳定摘要复用 `stableHash`，撤销/通知失败默认告警。
- **错误体超时收口**：`lv-http` 的 `fetchWithTimeout` 读取错误响应体时与主响应共用同一超时/取消窗口，超时/取消会中断 body 读取。

本版不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；发布后 `package.zip.sha256` 已按 Release 实际资产回写。

## 产物

- 大小：1,383,850 bytes（GitHub Release 实际资产，release id `506317812`，published `2027-01-01T09:32:47Z`）
- SHA-256：`ab3a13c41e2fee298d4c7198bdc4c35d60d8ae14e7827374b099369c2fff087e`（`package.zip.sha256` 已按 Release 实际资产回写）
- `package.zip.sha256`：78 B / asset digest `c554185107883b1a849eedd4faf3859b854fe4383b9bafc96c44d82822d12914`
- `release-provenance.json`：13,139 B / SHA-256 `b8088465ec0b72b60b3886051b6bf9a31f6476b8382310f879a9f6d1efcea901`
- 构建指标：`dist/index.js` 620,581 B（gzip 193,498 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B（version `2026.12.75`）

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2026.12.75`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`（UTC）、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:ui`、`test:a11y` 与 PR CI 复核。
