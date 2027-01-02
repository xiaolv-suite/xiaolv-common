// 模板包导入导出与全生态统一灾备服务（DataBackupService · S10）
import {ConflictPolicy, ExportBundle, ExportedItem, ImportReceipt, buildBundle, validateImport} from "../model/transfer";
import {CommonItem} from "../model/item";
import {ExportIntegrityError} from "./export-markdown";
import {normalizeLibraryConfig, normalizeState, replacePluginStateInPlace, stripLocalLayoutPrefsFromState} from "../model/storage";
import {EXPORT_SCHEMA_VERSION, PROTOCOL_NAME, STORAGE_KEYS} from "../constants";
import {toErrorMessage} from "../model/errors";
import {parseDataBackupCompat, parseLibraryConfigCompat, parseStateCompat} from "../model/compat-read-gate";
import {pushDiagError} from "../libs/lv-notice-kit";
import {resolveTargetHPath} from "./commands";
import {assertNotebookWritable, getEncryptedNotebookGuard} from "./encrypted-notebook";
import type {StarterPackMeta} from "./prompt-pack";
import type {XiaolvCommonPluginContext} from "./plugin-context";
import {sanitizeStateForVault} from "./vault-adapter";

export class DataBackupService {
    constructor(private readonly plugin: XiaolvCommonPluginContext) {}

    async exportBundle(): Promise<string> {
        const library = this.plugin.library;
        if (!library) throw new Error("library unavailable");
        const idx = await library.ensureIndex();
        if (idx.truncated || idx.stopped || idx.errors.length > 0) {
            throw new ExportIntegrityError("index-incomplete");
        }
        const items: CommonItem[] = [];
        const kramdownById = new Map<string, string>();
        for (const item of idx.items.values()) {
            const kd = await library.getStoredItemKramdown(item);
            if (!kd.ok) throw new ExportIntegrityError("item-unreadable", item.title || item.id, kd.message);
            items.push(item);
            kramdownById.set(item.id, kd.data);
        }
        return JSON.stringify(buildBundle(items, kramdownById, Date.now()), null, 2);
    }

    async importBundleText(jsonText: string, policy: ConflictPolicy): Promise<ImportReceipt> {
        const library = this.plugin.library;
        if (!library) throw new Error("library unavailable");
        const validation = validateImport(jsonText);
        if (!validation.ok || !validation.parsed) {
            throw new Error(validation.reason ?? "invalid");
        }
        const {importBundle: importBundleCore} = await import(/* webpackChunkName: "importer" */ "./importer");
        return importBundleCore(library, validation.parsed, policy);
    }

    async importMarkdownItems(items: ReadonlyArray<ExportedItem>, policy: ConflictPolicy): Promise<ImportReceipt> {
        const library = this.plugin.library;
        if (!library) throw new Error("library unavailable");
        const {importMarkdownBundle} = await import(/* webpackChunkName: "import-markdown" */ "./import-markdown");
        return importMarkdownBundle(library, items, policy);
    }

    async undoImportBatch(ids: string[]): Promise<{ok: boolean; removed: number; failed: number}> {
        const library = this.plugin.library;
        const unique = Array.from(new Set((ids || []).filter((id) => typeof id === "string" && id.length > 0)));
        if (!library || unique.length === 0) return {ok: unique.length === 0, removed: 0, failed: unique.length};
        let removed = 0;
        let failed = 0;
        for (const id of unique) {
            try {
                const res = await library.removeItem(id);
                if (res.ok) { removed += 1; this.plugin.invalidatePreviewCache?.([id]); }
                else failed += 1;
            } catch { failed += 1; }
        }
        if (removed > 0) {
            try { await library.reindex(); } catch {}
            this.plugin.notifyExternalDataChange();
        }
        return {ok: failed === 0, removed, failed};
    }

    async importStarterPackDirect(markdown: string): Promise<{ok: boolean; count: number; message?: string; createdIds?: string[]}> {
        const library = this.plugin.library;
        if (!library) return {ok: false, count: 0, message: "library unavailable"};
        try {
            const {parseMarkdownPack} = await import(/* webpackChunkName: "import-markdown" */ "./import-markdown");
            const parsed = parseMarkdownPack(markdown);
            if (parsed.items.length === 0) return {ok: false, count: 0, message: "empty pack"};
            const receipt = await this.importMarkdownItems(parsed.items, "skip");
            if (receipt.created > 0 || receipt.skipped > 0 || receipt.failed === 0) {
                await library.ensureIndex(0);
                this.plugin.notifyExternalDataChange();
                return {ok: true, count: receipt.created || receipt.total, createdIds: receipt.createdIds ?? []};
            }
            return {ok: false, count: 0, message: `import failed: ${receipt.failed}/${receipt.total}`};
        } catch (err) {
            // 透传真实原因（加密本拒绝 / 解析失败 / 内核错误），不再统一吞成「稍后重试」。
            pushDiagError({source: "xiaolv-common.data-backup", message: `模板包装入失败：${toErrorMessage(err)}`});
            return {ok: false, count: 0, message: toErrorMessage(err)};
        }
    }

    async createStarterPackDedicatedDoc(pack: StarterPackMeta): Promise<{ok: boolean; count: number; docId?: string; hPath?: string; message?: string}> {
        const library = this.plugin.library;
        const kernelClient = this.plugin.kernelClient;
        if (!library || !kernelClient) return {ok: false, count: 0, message: "library unavailable"};
        try {
            const nbReceipt = await library.listNotebooks();
            if (!nbReceipt.ok || nbReceipt.data.length === 0) {
                return {ok: false, count: 0, message: "no notebook"};
            }
            // 配置期加密本准入：目标笔记本在写入前就排掉，避免用户看到「文档创建失败，请检查笔记本状态」。
            let writable = nbReceipt.data;
            try {
                const guard = getEncryptedNotebookGuard(kernelClient);
                const check = await guard.gate.checkNotebooks(nbReceipt.data.map((n) => n.id));
                if (!check.ok) {
                    const blocked = new Set(check.notebookIDs);
                    writable = nbReceipt.data.filter((n) => !blocked.has(n.id));
                }
            } catch {
                // 取不到清单/归属时维持 fail-open（与写入 gate 一致）。
            }
            if (writable.length === 0) {
                return {ok: false, count: 0, message: `${nbReceipt.data[0]?.name ?? ""}：加密本不可写入`};
            }
            const hubNb = writable.find((n: any) => /^(🐴\s*)?小驴(生态|空间|笔记本)/.test(n.name || ""));
            const cfg = this.plugin.config;
            const configuredNbId = cfg?.mode === "notebook" ? cfg.notebookIds?.[0] : undefined;
            const validConfiguredNb = configuredNbId && writable.some((n: any) => n.id === configuredNbId) ? configuredNbId : undefined;
            const targetNotebookId = validConfiguredNb || hubNb?.id || writable[0]!.id;
            const targetNbMeta = writable.find((n: any) => n.id === targetNotebookId);
            const isHubNb = Boolean(targetNbMeta && /^(🐴\s*)?小驴(生态|空间|笔记本)/.test(targetNbMeta.name || ""));
            const docTitle = `常用资产 · ${pack.name}`;
            const targetHPath = resolveTargetHPath(docTitle, isHubNb);
            const {buildDedicatedDocMarkdown} = await import(/* webpackChunkName: "prompt-pack" */ "./prompt-pack");
            const docMd = buildDedicatedDocMarkdown(pack);
            await assertNotebookWritable(kernelClient, targetNotebookId, "导入常用资产");
            const res = await kernelClient.request<string>("createDocWithMd", {
                notebook: targetNotebookId,
                path: targetHPath,
                markdown: docMd,
            });
            if (res) {
                await library.ensureIndex(0);
                this.plugin.notifyExternalDataChange();
                return {ok: true, count: pack.itemCount, docId: res, hPath: targetHPath};
            }
            return {ok: false, count: 0, message: "createDocWithMd returned empty"};
        } catch (err) {
            // 透传真实原因（加密本拒绝含库名 / 内核权限 / 路径冲突），让 UI 能给出可行动提示。
            pushDiagError({source: "xiaolv-common.data-backup", message: toErrorMessage(err)});
            return {ok: false, count: 0, message: toErrorMessage(err)};
        }
    }

    async dumpData(): Promise<Record<string, unknown>> {
        let itemsBundle: ExportBundle | null = null;
        const library = this.plugin.library;
        if (library && this.plugin.config) {
            let idx: Awaited<ReturnType<typeof library.ensureIndex>>;
            try {
                idx = await library.ensureIndex();
            } catch (err) {
                throw new ExportIntegrityError("index-incomplete", undefined, toErrorMessage(err));
            }
            if (!idx || !idx.items || idx.truncated || idx.stopped || (Array.isArray(idx.errors) && idx.errors.length > 0)) {
                throw new ExportIntegrityError("index-incomplete");
            }
            const items: CommonItem[] = [];
            const kramdownById = new Map<string, string>();
            for (const item of idx.items.values()) {
                const kd = await library.getStoredItemKramdown(item);
                if (!kd.ok) throw new ExportIntegrityError("item-unreadable", item.title || item.id, kd.message);
                items.push(item);
                kramdownById.set(item.id, kd.data);
            }
            itemsBundle = buildBundle(items, kramdownById, Date.now());
        }

        // 联合灾备默认剔除本机敏感桶（剪贴板历史/画像/变量记忆/变量预设），其余字段脱敏；
        // 被剔除的键不写入包内，恢复时保留本机现值，避免跨机同步或恢复把敏感数据带出入。
        const omittedSensitiveBuckets = ["clipboardHistory", "profilePresets", "variableMemory", "variablePresets"];
        let safeState: Record<string, unknown> | null = null;
        if (this.plugin.state) {
            const sanitized = sanitizeStateForVault(stripLocalLayoutPrefsFromState(this.plugin.state));
            for (const key of omittedSensitiveBuckets) delete sanitized[key];
            safeState = sanitized;
        }

        return {
            version: 1,
            plugin: "xiaolv-common",
            exportedAt: new Date().toISOString(),
            config: this.plugin.config ?? null,
            state: safeState,
            itemsBundle: itemsBundle ?? null,
            privacy: {
                omittedSensitiveBuckets,
                policy: "clipboard-history-profile-variable-memory-excluded",
            },
        };
    }

    async restoreData(data: Record<string, unknown>): Promise<boolean> {
        if (!data || typeof data !== "object") return false;
        const library = this.plugin.library;
        const storageManager = this.plugin.storageManager;
        // 灾备包兼容读门禁（version=1，未来/未知版本 fail-closed）+ 内嵌 config/state 版本门禁，
        // 全部在触碰内存/磁盘前完成校验，失败零副作用。
        const gatedBackup = parseDataBackupCompat(data, {source: "data-backup.json"});
        if (!gatedBackup.ok || !gatedBackup.value) return false;
        const backup = gatedBackup.value;
        const rawConfig = backup.config && typeof backup.config === "object" && !Array.isArray(backup.config)
            ? backup.config as Record<string, unknown>
            : null;
        let rawState = backup.state && typeof backup.state === "object" && !Array.isArray(backup.state)
            ? backup.state as Record<string, unknown>
            : null;
        if (rawConfig) {
            const gatedConfig = parseLibraryConfigCompat(rawConfig, {source: "data-backup.json#config"});
            if (!gatedConfig.ok || !gatedConfig.value) return false;
        }
        if (rawState) {
            const gatedState = parseStateCompat(rawState, {
                source: "data-backup.json#state",
                missingSchemaVersion: "current",
            });
            if (!gatedState.ok || !gatedState.value) return false;
            rawState = gatedState.value;
        }
        try {
            const prevConfig = this.plugin.config ? {...this.plugin.config} : (this.plugin.config ?? null);
            const prevStateRaw = this.plugin.state ? JSON.parse(JSON.stringify(this.plugin.state)) : normalizeState(null);
            const prevState = normalizeState(prevStateRaw);
            const configWasWritable = storageManager?.isConfigWritable?.() ?? true;
            let restoreFailed = false;
            let configApplied = false;
            let stateApplied = false;
            let configRestored = false;
            let itemsRestored = false;

            if (rawConfig) {
                const normalizedConfig = normalizeLibraryConfig(rawConfig);
                if (normalizedConfig) {
                    this.plugin.config = normalizedConfig;
                    library?.setConfig(normalizedConfig);
                    configApplied = true;
                    configRestored = true;
                    // 当前 config 可能处于未来版本/损坏只读保护；有效备份恢复属于用户显式恢复动作，先解锁再写盘。
                    storageManager?.resetConfigProtection?.();
                    const cfgSaved = storageManager
                        ? await storageManager.saveConfig(normalizedConfig, true)
                        : await Promise.resolve(this.plugin.persistSidecar(STORAGE_KEYS.config, normalizedConfig));
                    if (cfgSaved === false) restoreFailed = true;
                } else {
                    restoreFailed = true;
                }
            }
            if (rawState) {
                const normalizedState = normalizeState(rawState);
                // 新联合灾备默认不含敏感桶；未随包的键保留本机当前值，避免恢复把本机数据清空。
                const preservedBuckets = ["clipboardHistory", "profilePresets", "variableMemory", "variablePresets"] as const;
                for (const bucket of preservedBuckets) {
                    if (!Object.prototype.hasOwnProperty.call(rawState, bucket)) {
                        try {
                            (normalizedState as unknown as Record<string, unknown>)[bucket] =
                                JSON.parse(JSON.stringify((prevState as unknown as Record<string, unknown>)[bucket]));
                        } catch {
                            // 极端不可克隆值忽略，保持归一化默认值
                        }
                    }
                }
                // 保留 service/registry 等持有的旧 state 对象引用（原地替换，不换对象）
                replacePluginStateInPlace(this.plugin.state, normalizedState);
                stateApplied = true;
                const stateSaved = storageManager
                    ? await storageManager.saveStateNow(this.plugin.state, true)
                    : await Promise.resolve(this.plugin.persistSidecar(STORAGE_KEYS.state, this.plugin.state));
                if (stateSaved === false) restoreFailed = true;
                try {
                    this.plugin.ai?.updateSettings?.(normalizedState.ai);
                    this.plugin.registry?.restore?.(normalizedState.providers);
                    this.plugin.applyPinyinAdapter?.();
                } catch {
                    // 侧栏/子系统同步失败不阻断数据落盘
                }
            }
            if (backup.itemsBundle && typeof backup.itemsBundle === "object") {
                try {
                    await this.importBundleText(JSON.stringify(backup.itemsBundle), "overwrite");
                    itemsRestored = true;
                } catch (err) {
                    console.warn("[xiaolv-common] restoreData importBundle error:", err);
                    restoreFailed = true;
                    pushDiagError({ source: "小驴常用", message: `灾备恢复条目包失败：${toErrorMessage(err)}` });
                }
            } else if (Array.isArray(backup.items)) {
                try {
                    const fallbackBundle = {
                        protocol: PROTOCOL_NAME,
                        schemaVersion: EXPORT_SCHEMA_VERSION,
                        exportedAt: Date.now(),
                        items: backup.items,
                    };
                    await this.importBundleText(JSON.stringify(fallbackBundle), "overwrite");
                    itemsRestored = true;
                } catch (err) {
                    console.warn("[xiaolv-common] restoreData items array error:", err);
                    restoreFailed = true;
                    pushDiagError({ source: "小驴常用", message: `灾备恢复条目数组失败：${toErrorMessage(err)}` });
                }
            }
            if (restoreFailed) {
                // 部分失败回滚：内存回到恢复前状态，并尽力把原值补写回磁盘
                if (configApplied) {
                    this.plugin.config = prevConfig;
                    library?.setConfig(prevConfig as any);
                    let rollbackSaved = false;
                    if (prevConfig) {
                        let rollbackError: string | null = null;
                        try {
                            if (storageManager) {
                                storageManager.resetConfigProtection?.();
                                rollbackSaved = await storageManager.saveConfig(prevConfig, false);
                            } else {
                                await Promise.resolve(this.plugin.persistSidecar(STORAGE_KEYS.config, prevConfig, false));
                                rollbackSaved = true;
                            }
                        } catch (err) {
                            rollbackError = toErrorMessage(err);
                            pushDiagError({source: "小驴常用", message: `灾备恢复配置回滚写回失败：${rollbackError}`});
                        }
                        if (!rollbackSaved && rollbackError === null) {
                            pushDiagError({source: "小驴常用", message: "灾备恢复配置回滚写回未成功，磁盘可能保留恢复后的配置"});
                        }
                    }
                    // 此前处于只读保护且没有可回写的旧配置（或旧配置回写失败）时，恢复保护状态，避免失败后意外解锁。
                    if (storageManager && !configWasWritable && !rollbackSaved) {
                        storageManager.setConfigWritable?.(false);
                    }
                }
                if (stateApplied) {
                    replacePluginStateInPlace(this.plugin.state, prevState);
                    try {
                        this.plugin.ai?.updateSettings?.(prevState.ai);
                        this.plugin.registry?.restore?.(prevState.providers);
                        this.plugin.applyPinyinAdapter?.();
                    } catch (err) {
                        pushDiagError({source: "小驴常用", message: `灾备恢复状态回滚同步失败：${toErrorMessage(err)}`});
                    }
                    try {
                        const rollbackStateSaved = storageManager
                            ? await storageManager.saveStateNow(this.plugin.state, false)
                            : await Promise.resolve(this.plugin.persistSidecar(STORAGE_KEYS.state, this.plugin.state, false));
                        if (rollbackStateSaved === false) {
                            pushDiagError({source: "小驴常用", message: "灾备恢复状态回滚写回未成功，磁盘可能保留恢复后的状态"});
                        }
                    } catch (err) {
                        pushDiagError({source: "小驴常用", message: `灾备恢复状态回滚写回失败：${toErrorMessage(err)}`});
                    }
                }
                if (storageManager && typeof storageManager.flush === "function") await storageManager.flush().catch(() => undefined);
                this.plugin.notifyExternalDataChange?.();
                return false;
            }
            if (storageManager && typeof storageManager.flush === "function") {
                await storageManager.flush();
            }
            if (library && (configRestored || itemsRestored)) {
                library.invalidateIndex();
                await library.ensureIndex(0);
            }
            this.plugin.invalidatePreviewCache?.();
            this.plugin.notifyExternalDataChange?.();
            return true;
        } catch (err) {
            console.error("[xiaolv-common] restoreData failed:", err);
            return false;
        }
    }
}
