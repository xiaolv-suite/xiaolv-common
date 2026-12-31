# 小驴常用 v2026.12.72 发布说明

- 版本：`v2026.12.72`
- 日期：2027-01-01
- 承接小驴生态 CalVer（2026.12.x）；上一已发布版本为 `v2026.12.71`
- 变更说明：[docs/v2026.12.72-change-log.md](../v2026.12.72-change-log.md)

## 本版说明

`v2026.12.72` 为小驴常用统一发版，汇合本轮共享底座与工程收口：同步 `ecosystem-reliability` 5 分片 + 薄 shim（PR #96）、外链 `noopener,noreferrer` 与共享 `lv-http`/`lv-ial`（PR #97/#101）、WP2 深色卡对比度白名单清理（PR #98）、共享 `lv-pinyin` + `preview.png` 保真量化瘦身及 `kernel-readonly`/`isKernel38Host` 薄壳（PR #99/#103），以及 UTC DOS / repack 双头确定性打包与 `repro:audit` 双构建审计（PR #102）。同波次根仓完成 WP2 嵌套 `&` 硬门禁、oxlint 试点与 T-W4-07 API 契约/离线护栏 PR1–PR3。不改用户 Markdown 与本地存储格式，tracked `package.zip.sha256` 保持 v2026.12.71 官方 sidecar，待 Linux Release 产出后回写。

## 产物（本地候选，正式资产以 GitHub Release 为准）

- 本地 Windows TZ=UTC 候选：`package.zip` 1,383,711 bytes / SHA-256 `4495865b447a0a54971632a5ae3fb4ea4540ce00d620499adc507412be1e06d8`
- `dist/index.js` 620,543 B（gzip 193,885 B）、`dist/index.css` 500,491 B、`dist/kernel.js` 35,679 B

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2026.12.72`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`bazaar-release-preflight`、`bazaar-check` 与 PR CI 复核通过后发版。
