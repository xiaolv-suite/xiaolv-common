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

本版不改用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins、预算阈值与 tracked `package.zip.sha256`（保持 `v2026.12.74` 官方 sidecar）。`.lv-kit.lock.json` 随 12.75 Stage B 投影提交同步哈希。

## 产物

- 本地构建快照（2027-01-01，Windows TZ=UTC）：`dist/index.js` 620,581 B（gzip 193,498 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B（version `2026.12.75`）。
- 本地 `package.zip`：1,383,850 B / SHA-256 `ab3a13c41e2fee298d4c7198bdc4c35d60d8ae14e7827374b099369c2fff087e`。
- 最终发行资产以 `v2026.12.75` tag CI Release 为准；tracked `package.zip.sha256` 保持 `v2026.12.74` 官方 sidecar 不回写。

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2026.12.75`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`（UTC）、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:ui`、`test:a11y` 与 PR CI 复核。
