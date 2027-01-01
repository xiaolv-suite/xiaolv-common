# 小驴常用 v2026.12.74 发布说明

- 版本：`v2026.12.74`
- 日期：2027-01-01
- 承接小驴生态 CalVer（2026.12.x）；集市当前已上架版本为 `v2026.12.73`
- 变更说明：[docs/v2026.12.74-change-log.md](../v2026.12.74-change-log.md)

## 本版说明

`v2026.12.74` 为小驴常用 WP2 Stage B 共享底座同步版本：同步根仓 lv-ui 浅色 muted 文本对比度加深（`#26262ea3` → `#26262eb0`）与 lv-notice-kit 通知小字号统一 12px（提升浅色主题下次要文本与通知文案可读性）；同口径下根仓 `wp2-whitelist` 清零至剩余 4 条已批准例外，无新增豁免。

本版不改业务逻辑、用户 Markdown、本地存储格式、lv-kit 托管文件本身、pins 与预算阈值；`.lv-kit.lock.json` 随同步提交更新哈希。

## 产物

- 大小：1,383,412 bytes（GitHub Release 实际资产，release id `506138368`，published `2027-01-01T04:51:46Z`）
- SHA-256：`0b14404841176f953d42832d6b837ee5a6e516a09658971d5d9b79ab3683812f`（`package.zip.sha256` 已按 Release 实际资产回写）
- `package.zip.sha256`：78 B / asset digest `c30bad0e547546b746fbb25d15a369f0b60eee902da08037900f15b531e09a9e`
- `release-provenance.json`：13,139 B / SHA-256 `f0d664e428f4dbf9a1a9a3b9d14101b200d93bb214192211150aea7d03583435`
- 构建指标：`dist/index.js` 620,539 B（gzip 193,873 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B、`dist/plugin.json` 3,829 B（version `2026.12.74`）

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2026.12.74`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:ui`、`test:a11y`、`bazaar-release-preflight`、`bazaar-check` 与 PR CI 复核通过。
