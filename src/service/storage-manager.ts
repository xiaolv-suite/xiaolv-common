// 侧车统一存储调度与版本自愈管理器
// 封装 loadData/saveData 节流防抖、锁竞争重试与未来版本不可逆防护。
import {
    CONFIG_VERSION,
    LibraryConfig,
    normalizeLibraryConfig,
    PluginState,
    normalizeState,
    migrateState,
    stripLocalLayoutPrefsFromState,
} from "../model/storage";
import {STORAGE_KEYS, SIDECAR_LOAD_TIMEOUT_MS} from "../constants";
import {readWithTimeout} from "../model/startup";
import {observeNumericVersion, parseLibraryConfigCompat} from "../model/compat-read-gate";
import {isLvSyncLockError, lvWithSyncRetry} from "../libs/lv-notice-kit";
import {createLvOptimisticLock, diskFingerprint, type LvOptimisticLock} from "../libs/core/lv-sync-safe-persist";

export interface IStorageBackend {
    loadData(key: string): Promise<unknown>;
    saveData(key: string, data: unknown): Promise<unknown>;
    dataCache?: Record<string, unknown>;
}

export interface StorageManagerOptions {
    backend: IStorageBackend;
    onNotify?: (kind: "info" | "error", message: string) => void;
    saveTimeoutMs?: number;
    loadTimeoutMs?: number;
    maxRetries?: number;
    retryDelayMs?: number;
    /** 侧车读取遇到超时/异常时的总尝试次数（含首次）；默认 2，瞬态失败退避重读一次。 */
    loadAttempts?: number;
    writable?: boolean;
    /** T-P0-02a：启用写前乐观锁与磁盘指纹基线（插件入口开启；默认关闭保持旧行为）。 */
    optimistic?: boolean;
    /** 写前乐观锁冲突回调：调用方据此触发热刷新，旧内存绝不覆盖磁盘较新数据。 */
    onDiskConflict?: (conflict: StorageDiskConflict) => void;
}

export interface StorageDiskConflict {
    key: string;
    expectedHash: string | null;
    diskHash: string | null;
    incomingHash: string;
}

export interface StorageDiskChangeReport {
    changed: boolean;
    keys: string[];
    details: Array<{key: string; expectedHash: string | null; diskHash: string | null}>;
}

export interface StateLoadResult {
    ok: boolean;
    state: PluginState;
    writable: boolean;
    futureVersion?: boolean;
    observedVersion?: number;
    readFailed?: boolean;
    failureReason?: "timeout" | "error";
}

export interface ConfigLoadResult {
    ok: boolean;
    config: LibraryConfig | null;
    futureVersion?: boolean;
    observedVersion?: number;
    corrupt?: boolean;
    /** 瞬态读取失败/超时（不等于损坏）：不置只读保护，允许重试或后续正常保存。 */
    readFailed?: boolean;
    failureReason?: "timeout" | "error";
}

export class StorageManager {
    private readonly backend: IStorageBackend;
    private readonly onNotify?: (kind: "info" | "error", message: string) => void;
    private readonly saveTimeoutMs: number;
    private readonly loadTimeoutMs: number;
    private readonly maxRetries: number;
    private readonly retryDelayMs: number;
    private readonly loadAttempts: number;
    private readonly optimistic: boolean;
    private readonly onDiskConflict?: (conflict: StorageDiskConflict) => void;
    private readonly diskLocks = new Map<string, LvOptimisticLock<unknown>>();

    private stateWritable: boolean;
    private configWritable = true;
    private persistStateTimer: ReturnType<typeof setTimeout> | null = null;
    private pendingState: unknown = null;
    private readonly inFlightSaves = new Set<Promise<boolean>>();
    private readonly saveQueues = new Map<string, Promise<boolean>>();

    constructor(options: StorageManagerOptions) {
        this.backend = options.backend;
        this.onNotify = options.onNotify;
        this.saveTimeoutMs = options.saveTimeoutMs ?? 5000;
        this.loadTimeoutMs = options.loadTimeoutMs ?? SIDECAR_LOAD_TIMEOUT_MS;
        this.maxRetries = options.maxRetries ?? 2;
        this.retryDelayMs = options.retryDelayMs ?? 80;
        this.loadAttempts = Math.max(1, Math.floor(options.loadAttempts ?? 2));
        this.optimistic = options.optimistic === true;
        this.onDiskConflict = options.onDiskConflict;
        // 初始状态未读取前必须为只读（防挂起读取中卸载覆盖未加载的侧车）
        this.stateWritable = options.writable ?? false;
    }

    private static normalizeDiskRaw(raw: unknown): unknown {
        if (raw === null || raw === undefined) return null;
        if (typeof raw === "string" && raw.trim() === "") return null;
        return raw;
    }

    private async readDiskSnapshot(key: string): Promise<{ok: true; raw: unknown} | {ok: false; reason: string}> {
        this.clearCache(key);
        const res = await readWithTimeout(
            () => lvWithSyncRetry(() => this.backend.loadData(key), {maxRetries: 0, baseDelayMs: 0}),
            this.loadTimeoutMs,
        );
        if (!res.ok) return {ok: false, reason: res.reason || "error"};
        return {ok: true, raw: StorageManager.normalizeDiskRaw(res.value)};
    }

    private getDiskLock(key: string): LvOptimisticLock<unknown> {
        let lock = this.diskLocks.get(key);
        if (lock) return lock;
        lock = createLvOptimisticLock<unknown>({
            readDisk: async () => {
                const res = await this.readDiskSnapshot(key);
                if (!res.ok) {
                    const err = new Error(`optimistic disk read failed (${key}): ${res.reason}`) as Error & {code?: string};
                    err.code = "LV_OPTIMISTIC_READ_FAILED";
                    throw err;
                }
                return res.raw;
            },
            write: async (value) => { await this.executeSaveWithTimeout(key, value); },
            onConflict: (conflict) => {
                try {
                    this.onDiskConflict?.({
                        key,
                        expectedHash: conflict.expectedHash,
                        diskHash: conflict.diskHash,
                        incomingHash: conflict.incomingHash,
                    });
                } catch { /* ignore */ }
            },
        });
        this.diskLocks.set(key, lock);
        return lock;
    }

    private markDiskBaseline(key: string, raw: unknown): void {
        if (!this.optimistic) return;
        this.getDiskLock(key).markSynced(StorageManager.normalizeDiskRaw(raw));
    }

    /** T-P0-02a：sync-end/sync-fail 后按磁盘指纹检查跨设备变更（不写盘）。 */
    public async detectExternalDiskChanges(keys: readonly string[] = [STORAGE_KEYS.config, STORAGE_KEYS.state]): Promise<StorageDiskChangeReport> {
        const changedKeys: string[] = [];
        const details: StorageDiskChangeReport["details"] = [];
        for (const key of keys) {
            const res = await this.readDiskSnapshot(key);
            if (!res.ok) continue;
            const diskHash = diskFingerprint(res.raw);
            const expectedHash = this.getDiskLock(key).expectedHash();
            if (diskHash !== expectedHash) {
                changedKeys.push(key);
                details.push({key, expectedHash, diskHash});
            }
        }
        return {changed: changedKeys.length > 0, keys: changedKeys, details};
    }

    public isStateWritable(): boolean {
        return this.stateWritable;
    }

    public setStateWritable(writable: boolean): void {
        this.stateWritable = writable;
    }

    public isConfigWritable(): boolean {
        return this.configWritable;
    }

    public setConfigWritable(writable: boolean): void {
        this.configWritable = writable;
    }

    /** 仅由用户显式“重新配置/恢复”动作调用，解除未来版本/损坏配置的只读保护。 */
    public resetConfigProtection(): void {
        this.configWritable = true;
    }

    /**
     * 清除会话内存缓存（对齐 SiYuan Issue #19908）：
     * loadData 读取失败时会回退到宿主 this.data[key]，若其他窗口已删除该文件可能返回陈旧数据。
     */
    public clearCache(key?: string): void {
        try {
            if (this.backend.dataCache && typeof this.backend.dataCache === "object") {
                if (key) {
                    delete this.backend.dataCache[key];
                } else {
                    delete this.backend.dataCache[STORAGE_KEYS.config];
                    delete this.backend.dataCache[STORAGE_KEYS.state];
                }
            }
        } catch {
            // ignore
        }
    }

    /**
     * 有界读取侧车：首次超时/异常时按 retryDelayMs 指数退避重读，避免首启内核繁忙被误判为数据损坏。
     * 仍失败时返回原因，由调用方按“读取失败”处理（不置 futureVersion/corrupt）。
     */
    private async readSidecarWithRetry(key: string): Promise<{ok: true; value: unknown} | {ok: false; reason: "timeout" | "error"}> {
        let last: {ok: false; reason: "timeout" | "error"} = {ok: false, reason: "error"};
        for (let attempt = 1; attempt <= this.loadAttempts; attempt++) {
            this.clearCache(key);
            const res = await readWithTimeout(
                () => lvWithSyncRetry(
                    () => this.backend.loadData(key),
                    {maxRetries: this.maxRetries, baseDelayMs: this.retryDelayMs},
                ),
                this.loadTimeoutMs
            );
            if (res.ok) return res;
            last = res;
            if (attempt < this.loadAttempts) {
                await new Promise((r) => setTimeout(r, this.retryDelayMs * 2 ** (attempt - 1)));
            }
        }
        return last;
    }

    /**
     * 读取配置：带超时保护与未来版本防御。
     */
    public async loadConfig(): Promise<ConfigLoadResult> {
        const res = await this.readSidecarWithRetry(STORAGE_KEYS.config);
        if (!res.ok) {
            // 瞬态读取失败/超时不是数据损坏：不置 corrupt/futureVersion，也不锁死 configWritable，
            // 保留当前写权限并允许重读/重试；仅真正读到未来版本或不可归一化载荷才进入只读保护。
            return {ok: false, config: null, readFailed: true, failureReason: res.reason};
        }
        const raw = res.value;
        this.markDiskBaseline(STORAGE_KEYS.config, raw);
        // SiYuan Plugin.loadData 对不存在的侧车文件返回 ""；空串/纯空白等同于首次无配置，
        // 不应当成损坏配置触发 sidecarReadOnly。非空但非法载荷仍进入只读保护。
        if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
            this.configWritable = true;
            return {ok: true, config: null};
        }
        const gated = parseLibraryConfigCompat(raw, {source: STORAGE_KEYS.config});
        if (!gated.ok) {
            const observedVersion = observeNumericVersion(raw, "configVersion");
            if (observedVersion !== null && observedVersion > CONFIG_VERSION) {
                this.configWritable = false;
                return {ok: true, config: null, futureVersion: true, observedVersion};
            }
            this.configWritable = false;
            return {ok: true, config: null, corrupt: true};
        }
        const config = normalizeLibraryConfig(gated.value);
        if (!config) {
            this.configWritable = false;
            return {ok: true, config: null, corrupt: true};
        }
        this.configWritable = true;
        return {ok: true, config};
    }

    /**
     * 读取状态：带超时保护、版本迁移与未来版本防护。
     * 若检测到未知未来版本（observedVersion > STATE_SCHEMA_VERSION），
     * 自动设置 stateWritable = false 并返回默认空状态，绝不降级覆盖未来数据。
     */
    public async loadState(): Promise<StateLoadResult> {
        const res = await this.readSidecarWithRetry(STORAGE_KEYS.state);
        if (!res.ok) {
            this.stateWritable = false;
            return {
                ok: false,
                state: normalizeState(null),
                writable: false,
                readFailed: true,
                failureReason: res.reason,
            };
        }

        this.markDiskBaseline(STORAGE_KEYS.state, res.value);
        const migrated = migrateState(res.value);
        if ("rejected" in migrated) {
            this.stateWritable = false;
            return {
                ok: false,
                state: normalizeState(null),
                writable: false,
                futureVersion: true,
                observedVersion: migrated.observedVersion,
            };
        }

        // 注意：不在此处直接将 stateWritable 设为 true。
        // 必须等调用方（onload）将读取结果完整应用至内存状态对象后，显式调用 setStateWritable(true) 解锁，
        // 杜绝其他配置读取挂起期间触发卸载时用空默认值覆盖已有侧车数据。
        return {
            ok: true,
            state: migrated.state,
            writable: true,
        };
    }

    /**
     * 节流防抖保存状态：将频繁的偏好更新合并为单次写入，默认 400ms 去抖。
     */
    public persistStateSoon(state: unknown, delayMs = 400): void {
        this.pendingState = state;
        if (this.persistStateTimer) clearTimeout(this.persistStateTimer);
        this.persistStateTimer = setTimeout(() => {
            this.persistStateTimer = null;
            if (this.pendingState) {
                const target = this.pendingState;
                this.pendingState = null;
                void this.saveStateNow(target);
            }
        }, delayMs);
    }

    /**
     * 立即保存状态：支持带超时与锁竞争重试。
     */
    public async saveStateNow(state: unknown, notifyFailure = true): Promise<boolean> {
        if (!this.stateWritable) {
            if (notifyFailure) {
                this.onNotify?.("error", "侧车数据处于未来版本只读保护状态，禁止覆盖改写");
            }
            return false;
        }
        if (this.persistStateTimer) {
            clearTimeout(this.persistStateTimer);
            this.persistStateTimer = null;
        }
        this.pendingState = null;

        const payload = (state && typeof state === "object" && "search" in (state as Record<string, unknown>))
            ? stripLocalLayoutPrefsFromState(state as PluginState)
            : state;
        return this.saveWithRetry(STORAGE_KEYS.state, payload, notifyFailure);
    }

    /**
     * 保存库配置：立即写入并验证结果。
     */
    public async saveConfig(config: unknown, notifyFailure = true): Promise<boolean> {
        if (!this.configWritable) {
            if (notifyFailure) this.onNotify?.("error", "库配置处于未来版本或损坏只读保护状态，请显式重新配置后再保存");
            return false;
        }
        return this.saveWithRetry(STORAGE_KEYS.config, config, notifyFailure);
    }

    /**
     * 底层保存实现：按存储键串行排队（防旧快照并发回写覆盖新排序/状态）+ 超时保护 + 锁冲突重试。
     */
    private saveWithRetry(key: string, value: unknown, notifyFailure: boolean): Promise<boolean> {
        const existing = this.saveQueues.get(key);
        const runSave = async (): Promise<boolean> => {
            let attempt = 0;
            while (attempt <= this.maxRetries) {
                attempt++;
                try {
                    if (this.optimistic) {
                        const result = await this.getDiskLock(key).writeIfUnchanged(value);
                        if (result.conflict) return false;
                        return true;
                    }
                    await this.executeSaveWithTimeout(key, value);
                    return true;
                } catch (err: any) {
                    const isLockConflict = this.isTransientLockError(err);
                    if (isLockConflict && attempt <= this.maxRetries) {
                        await new Promise((r) => setTimeout(r, this.retryDelayMs * 2 ** (attempt - 1)));
                        continue;
                    }

                    if (notifyFailure) {
                        const msg = err instanceof Error ? err.message : String(err || "save failed");
                        this.onNotify?.("error", `侧车持久化失败: ${msg}`);
                    }
                    return false;
                }
            }
            return false;
        };
        const task = existing ? existing.catch(() => false).then(runSave) : runSave();
        const tracked = task.finally(() => {
            if (this.saveQueues.get(key) === tracked) {
                this.saveQueues.delete(key);
            }
            this.inFlightSaves.delete(tracked);
        });
        this.saveQueues.set(key, tracked);
        this.inFlightSaves.add(tracked);
        return tracked;
    }

    private executeSaveWithTimeout(key: string, value: unknown): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                reject(new Error("sidecar save timed out"));
            }, this.saveTimeoutMs);

            Promise.resolve(this.backend.saveData(key, value))
                .then((res: unknown) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    const response = res as {code?: number; msg?: string} | undefined;
                    if (response && typeof response.code === "number" && response.code !== 0) {
                        reject(new Error(response.msg || `saveData failed with code ${response.code}`));
                    } else {
                        resolve();
                    }
                })
                .catch((err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                });
        });
    }

    private isTransientLockError(err: unknown): boolean {
        if (!err) return false;
        if (isLvSyncLockError(err)) return true;
        const msg = String((err as any)?.message || err).toLowerCase();
        return (
            msg.includes("lock") ||
            msg.includes("busy") ||
            msg.includes("conflict") ||
            msg.includes("sync") ||
            msg.includes("eexist") ||
            msg.includes("ebusy")
        );
    }

    /**
     * 刷新并提交任何在途防抖的未保存状态，并等待在途写入完成。
     */
    public async flush(): Promise<void> {
        if (this.persistStateTimer) {
            clearTimeout(this.persistStateTimer);
            this.persistStateTimer = null;
        }
        if (this.pendingState) {
            const target = this.pendingState;
            this.pendingState = null;
            await this.saveStateNow(target, false);
        }
        while (this.inFlightSaves.size > 0) {
            await Promise.allSettled(Array.from(this.inFlightSaves));
        }
    }

    /** 卸载/禁用时的有界 flush：超出预算返回 false，不阻塞宿主卸载。 */
    public async flushWithBudget(timeoutMs = 1500): Promise<boolean> {
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
            const result = await Promise.race([
                this.flush().then(() => true as const),
                new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), Math.max(50, timeoutMs)); }),
            ]);
            return result;
        } catch {
            return false;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /**
     * 释放清理：清理定时器防悬挂内存泄漏。
     */
    public dispose(): void {
        if (this.persistStateTimer) {
            clearTimeout(this.persistStateTimer);
            this.persistStateTimer = null;
        }
        this.pendingState = null;
        this.diskLocks.clear();
    }
}
