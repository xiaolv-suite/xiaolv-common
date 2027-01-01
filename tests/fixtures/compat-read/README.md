# 小驴常用 · 持久化边界兼容读快照夹具（四原语第二批）

本目录保存 `src/model/compat-read-gate.ts` 兼容读门禁回归使用的真实快照夹具。
每个夹具都由对应持久化边界的真实生产者（或仓内历史版本事实）产出，文件名带边界名与版本号。

| 文件 | 边界 / 期望版本 | 来源 |
|---|---|---|
| `common-state-v2.json` | `state.json` · `schemaVersion: 2` | 当前 `storage.serializeState(normalizeState(...))` 真实写入载荷（含收藏/最近/使用计数/搜索/自定义变换/变量记忆等） |
| `common-state-v1.json` | `state.json` · `schemaVersion: 1` | 历史 v1 形状 `{schemaVersion:1, pinnedIds, recentIds, settings:{typeFilter, tagFilter}, providers}`；自初始提交（`6c53066`）起 `migrateState` 旧实现即按该形状迁移，仓内历史从未写出 v0 或更高版本 |
| `common-config-v1.json` | `config.json` · `configVersion: 1` | 当前 `storage.serializeLibraryConfig(...)` 真实写入载荷；R16 之前无 `configVersion` 的历史配置由门禁按 v1 归一后校验 |
| `common-export-bundle-v1.json` | 模板导出包 · `schemaVersion: 1` | 当前 `transfer.buildBundle(...)` 真实产出（含 `protocol` / `checksum`） |
| `common-vault-snapshot-v1.json` | Vault 跨机快照 · `schemaVersion: 1` | 当前 `vaultAdapter.createXiaolvCommonVaultAdapter(...).exportSnapshot()` 真实产出 |
| `common-data-backup-v1.json` | 联合灾备包 · `version: 1` | 当前 `dataBackup.DataBackupService.dumpData()` 真实产出（含隐私剔除清单） |

## 版本事实

- `STATE_SCHEMA_VERSION = 2`（`src/constants.ts`）：v1 是仓内唯一历史旧版本，兼容链 `compatVersions=[1]` 串行迁移到 v2；v3+ 视为未来版本 fail-closed。
- `CONFIG_VERSION = 1`（`src/model/storage.ts`）：仅存在 v1；缺少 `configVersion` 的历史配置视作 v1，v2+ fail-closed。
- `EXPORT_SCHEMA_VERSION = 1`（`src/constants.ts`）：模板包自首版起即 v1，无历史 v0；更高版本拒绝降级导入。
- `VAULT_SCHEMA_VERSION = 1`（`src/service/vault-adapter.ts`）：Vault 快照自接入起同时写 `v` 与 `schemaVersion: 1`。
- 联合灾备 `version: 1`（`src/service/data-backup.ts`）：`restoreData` 仍兼容早于版本字段的局部载荷（缺省按 v1 口径进入门禁），一旦声明非 1 版本即 fail-closed。

## 夹具生成方式

夹具通过当前源码真实生产者一次性生成后提交（测试直接读取，不依赖测试运行时重写）。
生成脚本逻辑：用 esbuild 打包 `src/model/storage.ts`、`src/model/transfer.ts`、
`src/service/vault-adapter.ts`、`src/service/data-backup.ts`（`siyuan` alias 指向 `tests/stub-siyuan.cjs`），
调用 `serializeState` / `serializeLibraryConfig` / `buildBundle` / `exportSnapshot` / `dumpData`
写入本目录；`common-state-v1.json` 按初始提交历史 v1 形状固定构造。
