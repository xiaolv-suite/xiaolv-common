# 小驴常用 v2026.12.73 发布说明

- 版本：`v2026.12.73`
- 日期：2027-01-01
- 承接小驴生态 CalVer（2026.12.x）；集市当前已上架版本为 `v2026.12.71`（`v2026.12.72` tag 因包布局检查未产出 Release，保留旧 tag 不动、由本版补发）
- 变更说明：[docs/v2026.12.73-change-log.md](../v2026.12.73-change-log.md)

## 本版说明

`v2026.12.73` 为小驴常用补发版本：修复 `.github/workflows/release.yml` 未关闭 `verify-archive-layout` 导致模板拦截 `asset/pinyin-dict.json`（`Unexpected asset/ directory in package.zip`）的问题。参考 `siyuan-home` 口径设为 `verify-archive-layout: false`，同时保留 `bazaar-release-preflight.mjs` 与 `check:package` 对非空 `package.zip`、包根必要文件及禁点前缀条目的强制检查。

本版完整包含 `v2026.12.72` 已合入的全部变更（T-W4-02 可靠性测试 5 分片、T-W2-16 外链安全/`lv-http`/`lv-ial`、T-W3-11 WP2 白名单 A 类清理、T-W2-17 共享 `lv-pinyin` 与 `preview.png` 保真量化及 `kernel-readonly`/`isKernel38Host` 薄壳、T-W3-03 UTC/双头确定性 zip 与 `repro:audit`）。

## 产物

- 正式发行资产与 SHA-256 以 `v2026.12.73` tag CI GitHub Release 及其 `package.zip.sha256` 为准；发布前 tracked `package.zip.sha256` 保持 `v2026.12.71` 官方 sidecar，发布后回写。

## 验证

- 版本一致：`package.json`、`plugin.json`、`src/constants.ts`、2 处测试字面量、双语 README、`CHANGELOG.md`、`docs/CURRENT-STATUS.md` 与发布说明统一 `2026.12.73`。
- 门禁：`pnpm check`、`check:errors`、`scan`、全量 `pnpm test`、`build`、`check:budget`、`check:package`、`check:changelog`、`repro:audit`、`check-redlines`、`test:a11y`、`bazaar-release-preflight`、`bazaar-check` 与 PR CI 复核通过。
