// 统一 3.9 加密笔记本准入（本仓薄适配 · doc#139 v2 契约 A）
// 只做三件事：把内核 lsNotebooks / getBlockInfo 注入共享 gate、统一抛出文案、按内核实例缓存。
// 读/搜索路径不受影响；只有写入口调用 assert*Writable，命中加密本一律 fail-closed。
// 取不到笔记本清单或块归属时由 gate 放行（3.8 与旧行为兼容），不缓存坏结果。
import type {IKernelClient} from "../kernel/client";
import {
    createEncryptedNotebookGate,
    EncryptedNotebookError,
    formatEncryptedNotebookBlocked,
    getWorkspaceWriteBanner,
    type EncryptedCheckResult,
    type EncryptedNotebookGate,
    type NotebookAccessLike,
    type WorkspaceWriteBanner,
    type WorkspaceWriteBannerInput,
} from "../libs/lv-encrypted-notebook";

export {EncryptedNotebookError, isEncryptedNotebookError} from "../libs/lv-encrypted-notebook";

/* ---------- GH6：3.8 宿主能力受限提示 ---------- */

/**
 * GH6：3.8 内核的 `lsNotebooks` 不带 `encrypted` / `unlocked` / `state`，
 * 写入口按契约 A fail-open 放行，加密本识别与只读判断都不可用。
 * 只读宿主版本，不发起任何内核调用；3.9 及以上返回 false。
 */
export function isKernel38Host(): boolean {
    const version = (globalThis as unknown as {siyuan?: {config?: {system?: {kernelVersion?: unknown}}}})
        .siyuan?.config?.system?.kernelVersion;
    return typeof version === "string" && /^3\.8(?:\.|$)/.test(version.trim());
}

/**
 * GH6：工作区写入横幅 + 3.8 降级提示。
 * `degradedText` 由调用方从 i18n 取；只在「降级」是唯一原因时替换共享实现的中文兜底文案，
 * 其余原因（加密本 / 只读 / 发布态）原样返回，3.9 及以上不显示。
 */
export function kernel38WriteBanner(
    input: Omit<WorkspaceWriteBannerInput, "degraded38">,
    degradedText: string,
): WorkspaceWriteBanner {
    const banner = getWorkspaceWriteBanner({...input, degraded38: isKernel38Host()});
    return banner.reasons.length === 1 && banner.reasons[0] === "degraded_3_8" ? {...banner, text: degradedText} : banner;
}

interface RawNotebook {
    id?: unknown;
    name?: unknown;
    encrypted?: unknown;
    unlocked?: unknown;
    closed?: unknown;
    state?: unknown;
}

interface RawBlockInfo {
    box?: unknown;
}

const BLOCK_CACHE_LIMIT = 2_000;
const BLOCK_LOOKUP_CONCURRENCY = 4;

function toNotebookAccess(raw: RawNotebook): NotebookAccessLike | null {
    const id = String(raw?.id ?? "").trim();
    if (!id) return null;
    return {
        id,
        name: String(raw?.name ?? ""),
        encrypted: raw?.encrypted === true,
        unlocked: raw?.unlocked === true,
        closed: raw?.closed === true,
        state: typeof raw?.state === "string" ? raw.state : undefined,
    };
}

/** lsNotebooks 信封兼容：3.9 为 `{notebooks:[...]}`，旧版/测试也可能给裸数组。 */
async function listAllNotebooks(kernel: IKernelClient): Promise<NotebookAccessLike[]> {
    const data = await kernel.request<{notebooks?: unknown} | RawNotebook[]>("lsNotebooks", {});
    const rows: RawNotebook[] = Array.isArray(data)
        ? data
        : Array.isArray((data as {notebooks?: unknown} | null)?.notebooks)
            ? ((data as {notebooks: RawNotebook[]}).notebooks)
            : [];
    return rows.map(toNotebookAccess).filter((notebook): notebook is NotebookAccessLike => Boolean(notebook));
}

export interface CommonEncryptedNotebookGuard {
    /** 共享 gate（需要手动失效时使用）。 */
    gate: EncryptedNotebookGate;
    /** 文档落点 / 导入目标：直接按笔记本 ID 判定。 */
    assertNotebook(notebookID: string, action?: string): Promise<void>;
    /** 单个块 / 文档：按块归属笔记本判定。 */
    assertBlock(blockID: string, action?: string): Promise<void>;
    /** 批量块（批量删除 / 回写来源块）。 */
    assertBlocks(blockIDs: readonly string[], action?: string): Promise<void>;
    /** 切换工作空间 / 用户解锁加密本后调用。 */
    invalidate(): void;
}

function throwIfBlocked(result: EncryptedCheckResult, action?: string): void {
    if (result.ok) return;
    const name = result.names[0] ?? "";
    const message = formatEncryptedNotebookBlocked(name, {
        action,
        extraCount: Math.max(0, result.names.length - 1),
    });
    throw new EncryptedNotebookError(name, message, result.notebookIDs);
}

function createGuard(kernel: IKernelClient): CommonEncryptedNotebookGuard {
    const blockCache = new Map<string, string>();

    const rememberBlock = (blockID: string, notebookID: string): void => {
        if (!blockID || !notebookID) return;
        if (blockCache.size >= BLOCK_CACHE_LIMIT) blockCache.clear();
        blockCache.set(blockID, notebookID);
    };

    const gate = createEncryptedNotebookGate({
        listNotebooks: () => listAllNotebooks(kernel),
        blockNotebooks: async (blockIDs) => {
            const out = new Map<string, string>();
            const missing: string[] = [];
            for (const raw of blockIDs) {
                const id = String(raw ?? "").trim();
                if (!id) continue;
                const cached = blockCache.get(id);
                if (cached) out.set(id, cached);
                else if (!missing.includes(id)) missing.push(id);
            }
            const queue = [...missing];
            const worker = async (): Promise<void> => {
                for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
                    try {
                        const info = await kernel.request<RawBlockInfo>("getBlockInfo", {id});
                        const box = String(info?.box ?? "").trim();
                        if (!box) continue;
                        out.set(id, box);
                        rememberBlock(id, box);
                    } catch {
                        // 查不到归属交由 gate 放行（与旧行为一致），下一次入口重试。
                    }
                }
            };
            const workers = Math.min(BLOCK_LOOKUP_CONCURRENCY, queue.length);
            await Promise.all(Array.from({length: workers}, () => worker()));
            return out;
        },
    });

    return {
        gate,
        async assertNotebook(notebookID, action) {
            throwIfBlocked(await gate.checkNotebook(notebookID), action);
        },
        async assertBlock(blockID, action) {
            throwIfBlocked(await gate.checkBlocks([blockID]), action);
        },
        async assertBlocks(blockIDs, action) {
            throwIfBlocked(await gate.checkBlocks(blockIDs), action);
        },
        invalidate() {
            gate.invalidate();
            blockCache.clear();
        },
    };
}

const guards = new WeakMap<IKernelClient, CommonEncryptedNotebookGuard>();

/** 按内核实例复用 gate（30s TTL + 块归属缓存），避免每次写入都重拉笔记本清单。 */
export function getEncryptedNotebookGuard(kernel: IKernelClient): CommonEncryptedNotebookGuard {
    const existing = guards.get(kernel);
    if (existing) return existing;
    const created = createGuard(kernel);
    guards.set(kernel, created);
    return created;
}

/** 文档落点 / 导入目标准入。命中加密本抛 EncryptedNotebookError。 */
export async function assertNotebookWritable(kernel: IKernelClient, notebookID: string, action = "写入"): Promise<void> {
    if (!String(notebookID ?? "").trim()) return;
    await getEncryptedNotebookGuard(kernel).assertNotebook(notebookID, action);
}

/** 单个块 / 文档准入。命中加密本抛 EncryptedNotebookError。 */
export async function assertBlockWritable(kernel: IKernelClient, blockID: string, action = "写入"): Promise<void> {
    if (!String(blockID ?? "").trim()) return;
    await getEncryptedNotebookGuard(kernel).assertBlock(blockID, action);
}

/** 批量块准入。命中加密本抛 EncryptedNotebookError。 */
export async function assertBlocksWritable(kernel: IKernelClient, blockIDs: readonly string[], action = "写入"): Promise<void> {
    const ids = (blockIDs ?? []).map((id) => String(id ?? "").trim()).filter(Boolean);
    if (ids.length === 0) return;
    await getEncryptedNotebookGuard(kernel).assertBlocks(ids, action);
}
