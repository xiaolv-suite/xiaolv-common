// 内容库服务：库配置、有界索引构建（getChildBlocks 有序遍历，无 SQL）、条目 CRUD、失效检测。
// 所有写操作返回回执；失败不产生部分写入（先读后写、逐项确认）。
import {ATTR, ATTR_PREFIX, LIMITS} from "../constants";
import {
    IKernelClient,
    parseAttrs,
    parseBatchAttrs,
    parseBatchKramdowns,
    parseChildBlocks,
    parseDocId,
    parseDocSearch,
    parseExistingMap,
    parseFullTextSearch,
    parseKramdown,
    parseNotebookId,
    parseString,
    parseVoid,
} from "../kernel/client";
import {
    CommonItem,
    cleanShortcode,
    cleanTagList,
    deriveSummary,
    deriveTitle,
    extractCleanPayload,
    extractKramdownNativeTags,
    inferItemType,
    parseSnippetAnnotations,
    ISourceRef,
    ItemType,
    isBlockId,
    isLogicalId,
    isSafeHttpUrl,
    isSourceType,
    newLogicalId,
    normalizeCommonItem,
    resolveBlockRefTarget,
} from "../model/item";
import {
    BatchTagCategoryPatch,
    BatchOperationReceipt,
    applyBatchTagCategoryOps,
} from "../model/batch-ops";
import {LibraryConfig} from "../model/storage";
import {SearchEntry, fuzzyMatchHaystack} from "../model/search";
import {itemBodyRestriction, normalizeKramdownIal, storedKramdownToBody, toItemStorageMarkdown} from "../model/kramdown";
import {getPinyinAdapter} from "../model/pinyin";
import {countAskFields, hasDynamicMacros, SNIPPET_PATTERN} from "../model/variables";
import {getErrorProperty, toErrorMessage} from "../model/errors";
import {pushDiagError} from "../libs/lv-notice-kit";
import {
    DocSectionInputBlock,
    getHeadingLevel,
    groupDocumentSections,
    parseCommonTagProjection,
    stripCommonProjectionTags,
} from "../model/doc-sections";
import {assertBlockWritable, assertBlocksWritable, assertNotebookWritable} from "./encrypted-notebook";
import {hostReadOnlyMessage, isHostReadOnly} from "../libs/core/lv-host-readonly";

export interface IndexBuildResult {
    entries: SearchEntry[];
    /** 逻辑 ID → 条目完整视图（含 blockId 等执行所需字段） */
    items: Map<string, CommonItem>;
    truncated: boolean;
    /** true when an optional cooperative stop interrupted index construction */
    stopped?: boolean;
    docsScanned: number;
    errors: string[];
    /** 构建时间（新鲜度判定用；可丢弃缓存语义的一部分） */
    builtAt: number;
}

export interface IndexBuildOptions {
    /** Checked between kernel requests; in-flight requests are allowed to finish. */
    shouldStop?: () => boolean;
}

export interface SnippetExpansionDetail {
    /** 最终展开后的正文 */
    text: string;
    /** 成功展开的子片段标题清单（去重保序） */
    expandedTitles: string[];
    /** 未找到对应条目的子片段标题清单（去重保序） */
    missingTitles: string[];
    /** 实际展开到达的最大嵌套深度（未嵌套为 0，直接引用为 1，逐层递增） */
    maxDepthReached: number;
    /** 是否检测到递归成环（成环时自动熔断并注入可见标记） */
    hasCycles: boolean;
    /** 是否有超出 maxDepth 的过深嵌套未展开 */
    exceededMaxDepth: boolean;
    /** 是否因深度硬上限 / 字符预算 / 展开工作量上限被截断 */
    truncated: boolean;
}

export const SNIPPET_DEFAULT_MAX_DEPTH = 3;
export const SNIPPET_HARD_MAX_DEPTH = 8;
export const SNIPPET_MAX_EXPANSION_CHARS = LIMITS.contentChars;
export const SNIPPET_MAX_EXPANSION_WORK = LIMITS.contentChars * 4;

export type IndependentLibraryStep = "creating-notebook" | "creating-doc" | "rolling-back";

export interface IndependentLibraryOptions extends WriteOptions {
    onProgress?: (step: IndependentLibraryStep) => void;
}

export type ReceiptReason = "kernel-error" | "timeout" | "invalid-input" | "not-found" | "conflict" | "readonly";

export type ReceiptRecovery = "append-unconfirmed" | "attrs-rollback-failed";

export type Receipt<T = undefined> =
    | {ok: true; data: T}
    | {
        ok: false;
        reason: ReceiptReason;
        message: string;
        /** 失败发生在独立笔记本已创建之后时保留该 ID，供 UI/人工恢复。 */
        notebookId?: string;
        compensation?: "succeeded" | "failed";
        /** 本次尝试可定位、但尚未完成属性写入的块；仅用于核对，不自动删。 */
        createdBlockIds?: string[];
        /** 失败后的恢复路径：重试会先核验而不是直接追加。 */
        recovery?: ReceiptRecovery;
    };

export interface ConditionalDeleteInput {
    item: CommonItem;
    markdown: string;
}

export type ConditionalDeleteOutcome =
    | {status: "deleted"; itemId: string; blockId: string}
    | {status: "skipped"; itemId: string; blockId: string; reason: "not-found" | "identity-changed" | "edited" | "library-unverified"}
    | {status: "failed"; itemId: string; blockId: string; message: string};

function fail<T>(
    reason: ReceiptReason,
    message: string,
    extra?: {notebookId?: string; compensation?: "succeeded" | "failed"; createdBlockIds?: string[]; recovery?: ReceiptRecovery},
): Receipt<T> {
    return {ok: false, reason, message, ...extra};
}

function ok<T>(data: T): Receipt<T> {
    return {ok: true, data};
}

/** 为两步编排派生有界幂等键，避免给基础键追加后超过客户端 128 字符上限。 */
function asciiHash(input: string): string {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
        const code = input.charCodeAt(i);
        h1 ^= code;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= code + i;
        h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function scopedIdempotencyKey(base: string, suffix: string): string {
    const tail = `:${suffix}`;
    const room = Math.max(8, 128 - tail.length);
    return `${base.slice(0, room)}${tail}`;
}

function sameManagedItem(actual: CommonItem, expected: CommonItem): boolean {
    return actual.id === expected.id
        && actual.blockId === expected.blockId
        && actual.libraryDocId === expected.libraryDocId
        && actual.itemType === expected.itemType
        && actual.title === expected.title
        && actual.alias === expected.alias
        && actual.tags.length === expected.tags.length
        && actual.tags.every((tag, index) => tag === expected.tags[index])
        && actual.category === expected.category
        // blockref 的变量数来自源块实时正文，是可重建派生缓存；源块更新不等于用户编辑了库入口。
        && (actual.itemType === "blockref" && expected.itemType === "blockref"
            ? true
            : actual.varCount === expected.varCount)
        && actual.source.sourceDocId === expected.source.sourceDocId
        && actual.source.sourceBlockId === expected.source.sourceBlockId
        && actual.source.sourceType === expected.source.sourceType
        && actual.url === expected.url
        && actual.targetBlockId === expected.targetBlockId
        && actual.createdAt === expected.createdAt
        && actual.updatedAt === expected.updatedAt
        && Boolean(actual.partsCorrupt) === Boolean(expected.partsCorrupt)
        && (actual.partBlockIds ?? [actual.blockId]).length === (expected.partBlockIds ?? [expected.blockId]).length
        && (actual.partBlockIds ?? [actual.blockId]).every((id, index) => id === (expected.partBlockIds ?? [expected.blockId])[index])
        && actual.droppedFields.length === expected.droppedFields.length
        && actual.droppedFields.every((field, index) => field === expected.droppedFields[index]);
}

/** 正文写入后需补回的块属性：除宿主维护的 id/updated 外全部保留（含用户自定义属性）。 */
function restorableAttrs(attrs: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(attrs)) {
        if (name !== "id" && name !== "updated") out[name] = value;
    }
    return out;
}

function normalizeConditionalMarkdown(markdown: string): string {
    return storedKramdownToBody(normalizeKramdownIal(markdown))
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .join("\n");
}

function sameCustomAttrs(actual: Record<string, string>, expected: Record<string, string>): boolean {
    const actualKeys = Object.keys(actual).filter((key) => key.startsWith(ATTR_PREFIX)).sort();
    const expectedKeys = Object.keys(expected).filter((key) => key.startsWith(ATTR_PREFIX)).sort();
    return actualKeys.length === expectedKeys.length
        && actualKeys.every((key, index) => key === expectedKeys[index] && actual[key] === expected[key]);
}

function toFailureReceipt(err: unknown, messagePrefix = ""): Receipt<never> {
    const name = getErrorProperty(err, "name");
    const message = toErrorMessage(err);
    const described = messagePrefix ? `${messagePrefix}: ${message}` : message;
    if (name === "KernelTimeoutError") return fail("timeout", described);
    return fail("kernel-error", described);
}

/** 追加超时回查：内核可能补 IAL/重排行尾空白，只比较可确认的正文骨架。 */
function comparableWrittenBody(kramdown: string): string {
    return storedKramdownToBody(kramdown)
        .split("\n")
        .map((line) => line.replace(/[ \t]+$/, ""))
        .join("\n")
        .trim();
}

function toSearchEntry(item: CommonItem): SearchEntry {
    const entry: SearchEntry = {
        id: item.id,
        blockId: item.blockId,
        libraryDocId: item.libraryDocId,
        itemType: item.itemType,
        title: item.title,
        alias: item.alias,
        shortcode: item.shortcode,
        tags: item.tags,
        category: item.category,
        summary: item.summary,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        sourceDocId: item.source.sourceDocId,
        sourceBlockId: item.source.sourceBlockId,
        varCount: item.varCount,
    };
    if (item.targetBlockId) entry.targetBlockId = item.targetBlockId;
    if (item.origin) entry.origin = item.origin;
    return entry;
}

function populateSearchEntryPinyinAndInstant(
    searchEntry: SearchEntry,
    item: Pick<CommonItem, "itemType" | "title" | "alias" | "varCount">,
    bodyForInstant?: string,
): void {
    const adapter = getPinyinAdapter();
    if (adapter.capabilities.initials) {
        const anno = adapter.annotate({title: item.title, alias: item.alias});
        if (anno) {
            searchEntry.py = anno.py;
            searchEntry.pyi = anno.pyi;
        }
        if (item.title) {
            const titleAnno = adapter.annotate({title: item.title, alias: ""});
            if (titleAnno) {
                searchEntry.titlePy = titleAnno.py;
                searchEntry.titlePyi = titleAnno.pyi;
            }
        }
        if (item.alias) {
            const aliasAnno = adapter.annotate({title: "", alias: item.alias});
            if (aliasAnno) {
                searchEntry.aliasPy = aliasAnno.py;
                searchEntry.aliasPyi = aliasAnno.pyi;
            }
        }
    }
    if (
        typeof bodyForInstant === "string"
        && bodyForInstant
        && bodyForInstant.length <= 4096
        && (item.varCount ?? 0) === 0
        && item.itemType !== "image"
        && item.itemType !== "asset"
        && !hasDynamicMacros(bodyForInstant)
        && !bodyForInstant.includes("{{xlc:snippet:")
    ) {
        searchEntry.instantText = item.itemType === "text" ? extractCleanPayload(bodyForInstant) : bodyForInstant;
    }
}

export interface RelinkCandidate {
    blockId: string;
    docId: string;
    hPath: string;
    title: string;
    content: string;
    score: number;
}

export interface NewItemInput {
    itemType: ItemType;
    /** 块 markdown（将 appendBlock 到库文档）；code 条目传完整 fence */
    markdown: string;
    /** 导入/协议写入时指定的稳定逻辑 ID（缺省生成） */
    logicalId?: string;
    title?: string;
    alias?: string;
    shortcode?: string;
    tags?: string[];
    category?: string;
    url?: string;
    targetBlockId?: string;
    source?: Partial<ISourceRef>;
}

export type SourceHealthStatus = "ok" | "missing" | "unverified";

export interface SourceHealth {
    blockMissing: boolean;
    docMissing: boolean;
    assetMissing: boolean;
    /** 诚实三态：ok=已确认存在；missing=已确认失效；unverified=本次探测失败/无证据，不伪造健康 */
    blockStatus: SourceHealthStatus;
    docStatus: SourceHealthStatus;
    assetStatus: SourceHealthStatus;
    /** 汇总：任一 missing → missing；否则任一 unverified → unverified；全部确认 ok 才 ok */
    status: SourceHealthStatus;
}

export interface LibraryServiceOptions {
    /** 二进制资源探针。/api/file/getFile 不是 fetchSyncPost 信封端点，生产环境必须注入同源 fetch 探针。 */
    probeAsset?: (path: string) => Promise<boolean>;
    /** 写操作成功后通知受影响的逻辑条目；用于精确失效 UI 侧可丢弃缓存。 */
    onItemsChanged?: (itemIds: readonly string[]) => void;
    /** 读取文档原生分段与全库标签投影选项 */
    getDocSectionOptions?: () => {enabled: boolean; headingLevel: 2 | 3; tagProjectionEnabled: boolean};
}

/** 写入操作选项：UI 锁按钮只是第一道防线，服务层用 key 把同一提交去重。 */
export interface WriteOptions {
    batchToken?: string;
    idempotencyKey?: string;
    seedInitialDoc?: boolean;
}

export class LibraryService {
    private config: LibraryConfig | null = null;
    private index: IndexBuildResult | null = null;
    private knownDocIds = new Set<string>();
    /**
     * 写操作按条目/逻辑 ID 串行化。UI 已经锁按钮，但协议调用方、重复快捷键和
     * 两个弹窗仍可能同时写同一块；队列保证失败不会让后一个请求覆盖回滚状态。
     */
    private readonly writeLocks = new Map<string, Promise<void>>();
    /** IDs created during this service lifetime; survives cache invalidation until a config switch. */
    private readonly createdLogicalIds = new Set<string>();
    /** 已完成的幂等写回执；短期保留可防止网络重试/双击在锁释放后再次落块。 */
    private readonly idempotencyReceipts = new Map<string, Receipt<{item: CommonItem}>>();
    /** 追加结果待确认 / 属性回滚失败的幂等键 → 可核验的本次写入现场。重试先据此收敛，不重复追加。 */
    private readonly pendingCreates = new Map<string, {
        targetDoc: string;
        baseline: Set<string>;
        expected: string;
        blockIds: string[];
        stage: "append" | "attrs";
    }>();
    private readonly updateReceipts = new Map<string, Receipt<{item: CommonItem}>>();
    private readonly removeReceipts = new Map<string, Receipt<{blockId: string}>>();
    /** 成功的文档追加回执；仅调用方提供幂等键时启用。 */
    private readonly appendReceipts = new Map<string, boolean>();
    /** 首次设置创建文档的幂等回执，避免确认弹窗/宿主重试产生多个库文档。 */
    private readonly libraryDocReceipts = new Map<string, Receipt<{docId: string}>>();
    /** 独立笔记本创建/补偿删除回执；只保留本服务生命周期内的幂等结果。 */
    private readonly notebookReceipts = new Map<string, Receipt<{notebookId: string; name: string}>>();
    private readonly removeNotebookReceipts = new Map<string, Receipt<{notebookId: string}>>();
    private readonly options: LibraryServiceOptions;
    private readonly conditionalDeleteGrants = new WeakMap<CommonItem, {
        batchToken: string;
        item: CommonItem;
        attrs: Record<string, string>;
        markdown: string;
    }>();

    constructor(private readonly kernel: IKernelClient, options: LibraryServiceOptions = {}) {
        this.options = options;
    }

    private notifyItemsChanged(itemIds: readonly string[]): void {
        if (itemIds.length === 0 || !this.options.onItemsChanged) return;
        try {
            this.options.onItemsChanged([...new Set(itemIds)]);
        } catch {
            // 缓存通知是可丢弃的旁路，不得让已成功的宿主写入变成失败回执。
        }
    }

    private rememberReceipt<T>(cache: Map<string, T>, key: string, receipt: T): void {
        cache.set(key, receipt);
        while (cache.size > 256) {
            const oldest = cache.keys().next().value as string | undefined;
            if (!oldest) break;
            cache.delete(oldest);
        }
    }

    /** 待确认写入现场同样有界；淘汰旧现场只影响超时恢复窗口，不触碰数据。 */
    private rememberPending(key: string, entry: {
        targetDoc: string;
        baseline: Set<string>;
        expected: string;
        blockIds: string[];
        stage: "append" | "attrs";
    }): void {
        this.pendingCreates.set(key, entry);
        while (this.pendingCreates.size > 64) {
            const oldest = this.pendingCreates.keys().next().value as string | undefined;
            if (!oldest) break;
            this.pendingCreates.delete(oldest);
        }
    }

    private withWriteLock<T>(key: string, action: () => Promise<T>): Promise<T> {
        const previous = this.writeLocks.get(key) ?? Promise.resolve();
        const current = previous.then(action);
        const tail = current.then(() => undefined, () => undefined);
        this.writeLocks.set(key, tail);
        return current.finally(() => {
            if (this.writeLocks.get(key) === tail) this.writeLocks.delete(key);
        });
    }

    getConfig(): LibraryConfig | null {
        return this.config ? {...this.config} : null;
    }

    getKnownDocIds(): ReadonlySet<string> {
        return this.knownDocIds;
    }

    isLibraryDoc(docId: string): boolean {
        if (!docId || !isBlockId(docId)) return false;
        if (this.config?.containerDocIds.includes(docId)) return true;
        return this.knownDocIds.has(docId);
    }

    setConfig(config: LibraryConfig): void {
        this.config = {...config};
        this.createdLogicalIds.clear();
        this.idempotencyReceipts.clear();
        this.pendingCreates.clear();
        this.updateReceipts.clear();
        this.removeReceipts.clear();
        this.appendReceipts.clear();
        this.libraryDocReceipts.clear();
        this.notebookReceipts.clear();
        this.removeNotebookReceipts.clear();
        this.invalidateIndex(); // 库配置变化必须重建索引
    }

    /** 索引（可丢弃缓存）。为空或超过 maxAgeMs 时重建（SWR：陈旧索引透明刷新）。 */
    /** 索引（可丢弃缓存）。为空或超过 maxAgeMs 时重建（SWR）。
     *  并发去重：重建进行中时共用同一 Promise（双开弹窗/预热竞争只建一次）。 */
    private buildingPromise: Promise<IndexBuildResult> | null = null;
    private buildingGen = -1;
    /** 索引代数：任一失效（index=null）自增；重建完成时代数已变则丢弃陈旧结果（R139） */
    private indexGen = 0;

    /** 使索引缓存失效（公开供宿主 onDataChanged 使用：外部同步/数据变更后下次打开重建，R148） */
    invalidateIndex(): void {
        this.indexGen++;
        this.index = null;
    }

    async ensureIndex(maxAgeMs?: number): Promise<IndexBuildResult> {
        const gen = this.indexGen;
        if (this.index) {
            const fresh = typeof maxAgeMs !== "number" || Date.now() - this.index.builtAt <= maxAgeMs;
            if (fresh) return this.index;
        }
        if (!this.buildingPromise || this.buildingGen !== gen) {
            const currentGen = gen;
            this.buildingGen = currentGen;
            this.buildingPromise = this.buildIndex().finally(() => {
                if (this.buildingGen === currentGen) {
                    this.buildingPromise = null;
                }
            });
        }
        const result = await this.buildingPromise;
        if (gen === this.indexGen && this.buildingGen === gen) {
            this.index = result;
            return result;
        }
        // 重建期间发生写失效（gen 已变）：陈旧构建不得写入缓存，也**不得返回给调用者**——
        // 否则失效后第一个调用者（如去重检查）拿到的是不含新条目的旧数据（R148 根因修复）。
        // 按当前代数同步重建：期间若无再次失效，本次结果新鲜并写入缓存。
        return this.ensureIndex(maxAgeMs);
    }

    /** 当前缓存索引（可能为 null；调用方据此展示 loading 态） */
    getIndex(): IndexBuildResult | null {
        return this.index;
    }

    async reindex(options: IndexBuildOptions = {}): Promise<IndexBuildResult> {
        const gen = this.indexGen;
        const result = await this.buildIndex(LIMITS.maxItems, options);
        if (result.stopped) {
            this.index = null;
            return result;
        }
        if (gen === this.indexGen) {
            this.index = result;
            return result;
        }
        // 写入/换库发生在扫描期间时，丢弃陈旧快照并按当前代次重建。
        return this.ensureIndex();
    }

    // ---- 库发现与首次设置 ----

    async listNotebooks(): Promise<Receipt<Array<{id: string; name: string}>>> {
        try {
            // 信封形状（R164 真机实证）：data = {notebooks:[...]}（对象非裸数组）；
            // 此前按裸数组解析恒得空表 → 首跑/更改库的笔记本下拉恒空，「创建新库文档」被守卫拦死。
            const data = await this.kernel.request<{notebooks?: unknown} | Array<{id?: unknown; name?: unknown; closed?: unknown}>>("lsNotebooks", {});
            const raw: Array<{id?: unknown; name?: unknown; closed?: unknown}> = Array.isArray(data)
                ? data
                : Array.isArray((data as {notebooks?: unknown})?.notebooks)
                    ? (data as {notebooks: Array<{id?: unknown; name?: unknown; closed?: unknown}>}).notebooks
                    : [];
            const list = raw
                .filter((n): n is {id: string; name: string} => typeof n?.id === "string" && typeof n?.name === "string" && n.closed !== true && !n.name.startsWith("&nbsp;"))
                .map((n) => ({id: n.id, name: n.name}));
            return ok(list);
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    /** 创建库文档（首次引导；UI 层负责先向用户确认）。返回新文档 ID。 */
    async createLibraryDoc(notebookId: string, title: string, options: WriteOptions & { rootPath?: string } = {}): Promise<Receipt<{docId: string}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        if (!notebookId || !title.trim()) return fail("invalid-input", "notebook/title required");
        const normalizedTitle = title.trim();
        const rootPrefix = typeof options.rootPath === "string" && options.rootPath.trim()
            ? "/" + options.rootPath.trim().replace(/^\/+|\/+$/g, "")
            : "";
        const targetDocPath = `${rootPrefix}/${normalizedTitle.replace(/\//g, "-")}`;
        const idempotencyKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? `${notebookId}:${idempotencyKey}` : "";
        const key = `library-doc:${notebookId}:${targetDocPath}`;
        const action = async (): Promise<Receipt<{docId: string}>> => {
            if (receiptKey) {
                const previous = this.libraryDocReceipts.get(receiptKey);
                if (previous) return previous;
            }
            try {
                await assertNotebookWritable(this.kernel, notebookId, "新建库文档");
                const initialMd = (options as {seedInitialDoc?: boolean}).seedInitialDoc
                    ? (await import(/* webpackChunkName: "initial-doc" */ "./initial-doc")).buildInitialLibraryDocMarkdown(normalizedTitle)
                    : `# ${normalizedTitle}\n\n`;
                const docId = parseDocId(await this.kernel.request("createDocWithMd", {
                    notebook: notebookId,
                    path: targetDocPath,
                    markdown: initialMd,
                }, {idempotencyKey: idempotencyKey || undefined, maxRetries: 0}));
                if (!docId) return fail("kernel-error", "createDocWithMd returned no id");
                this.writeDocCache = null;
                const receipt = ok({docId});
                if (receiptKey) this.libraryDocReceipts.set(receiptKey, receipt);
                return receipt;
            } catch (err) {
                return toFailureReceipt(err);
            }
        };
        return this.withWriteLock(key, action);
    }

    /** 创建独立笔记本；写请求不重试，重复提交由幂等键和服务锁保护。 */
    async createNotebook(name: string, options: WriteOptions = {}): Promise<Receipt<{notebookId: string; name: string}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        const normalizedName = typeof name === "string" ? name.trim() : "";
        if (!normalizedName || normalizedName.length > LIMITS.title) return fail("invalid-input", "notebook name required");
        const idempotencyKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? idempotencyKey : normalizedName;
        const key = `create-notebook:${receiptKey}`;
        return this.withWriteLock(key, async () => {
            const previous = this.notebookReceipts.get(receiptKey);
            if (previous) return previous;
            try {
                const data = await this.kernel.request("createNotebook", {name: normalizedName}, {
                    idempotencyKey: idempotencyKey || undefined,
                    maxRetries: 0,
                });
                const notebookId = parseNotebookId(data);
                if (!notebookId) return fail("kernel-error", "createNotebook returned no valid notebook id");
                const receipt = ok({notebookId, name: normalizedName});
                this.rememberReceipt(this.notebookReceipts, receiptKey, receipt);
                return receipt;
            } catch (err) {
                return toFailureReceipt(err);
            }
        });
    }

    /** 删除笔记本只接受官方 null 回包；仅供本次创建失败的空笔记本补偿或明确管理动作使用。 */
    async removeNotebook(notebookId: string, options: WriteOptions = {}): Promise<Receipt<{notebookId: string}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        if (typeof notebookId !== "string" || !/^\d{8,14}$/.test(notebookId)) {
            return fail("invalid-input", "valid notebook id required");
        }
        const idempotencyKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? idempotencyKey : notebookId;
        const key = `remove-notebook:${receiptKey}`;
        return this.withWriteLock(key, async () => {
            const previous = this.removeNotebookReceipts.get(receiptKey);
            if (previous) return previous;
            try {
                const data = await this.kernel.request("removeNotebook", {notebook: notebookId}, {
                    idempotencyKey: idempotencyKey || undefined,
                    maxRetries: 0,
                });
                if (!parseVoid(data)) return fail("kernel-error", "removeNotebook returned an invalid response");
                for (const [nbKey, nbReceipt] of this.notebookReceipts.entries()) {
                    if (nbReceipt.ok && nbReceipt.data.notebookId === notebookId) {
                        this.notebookReceipts.delete(nbKey);
                    }
                }
                const receipt = ok({notebookId});
                this.rememberReceipt(this.removeNotebookReceipts, receiptKey, receipt);
                return receipt;
            } catch (err) {
                return toFailureReceipt(err);
            }
        });
    }

    /** 两步独立库编排：创建笔记本后创建库文档；文档失败时只补偿删除本次新建的笔记本。 */
    async createIndependentLibrary(notebookName: string, title: string, options: IndependentLibraryOptions = {}): Promise<Receipt<{notebookId: string; docId: string}>> {
        const normalizedName = typeof notebookName === "string" ? notebookName.trim() : "";
        const normalizedTitle = typeof title === "string" ? title.trim() : "";
        if (!normalizedName || normalizedName.length > LIMITS.title || !normalizedTitle || normalizedTitle.length > LIMITS.title) {
            return fail("invalid-input", "notebook/title required");
        }
        const rawBaseKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : `independent:${normalizedName}:${normalizedTitle}`;
        const baseKey = /^[\x21-\x7e]{8,128}$/.test(rawBaseKey) ? rawBaseKey : `independent:${asciiHash(rawBaseKey)}`;
        return this.withWriteLock(`independent-library:${baseKey}`, async () => {
            options.onProgress?.("creating-notebook");
            const notebook = await this.createNotebook(normalizedName, {idempotencyKey: scopedIdempotencyKey(baseKey, "nb")});
            if (!notebook.ok) return notebook;
            const createdNotebookId = notebook.data.notebookId;

            options.onProgress?.("creating-doc");
            const isHubNotebook = /^(🐴\s*)?小驴(生态|空间|笔记本)/.test(normalizedName);
            const doc = await this.createLibraryDoc(createdNotebookId, normalizedTitle, {
                idempotencyKey: scopedIdempotencyKey(baseKey, "doc"),
                seedInitialDoc: options.seedInitialDoc,
                ...(isHubNotebook ? {rootPath: "/07-小驴常用"} : {}),
            });
            if (doc.ok) return ok({notebookId: createdNotebookId, docId: doc.data.docId});

            options.onProgress?.("rolling-back");
            const nbReceiptKey = scopedIdempotencyKey(baseKey, "nb");
            const rollbackReceiptKey = scopedIdempotencyKey(baseKey, "rollback");
            const compensation = await this.removeNotebook(createdNotebookId, {idempotencyKey: rollbackReceiptKey});
            if (compensation.ok) {
                this.notebookReceipts.delete(nbReceiptKey);
                this.removeNotebookReceipts.delete(rollbackReceiptKey);
                return {
                    ok: false,
                    reason: doc.reason,
                    message: `${doc.message}; empty notebook ${createdNotebookId} was removed`,
                    notebookId: createdNotebookId,
                    compensation: "succeeded",
                };
            }
            return {
                ok: false,
                reason: doc.reason,
                message: `${doc.message}; notebook ${createdNotebookId} could not be removed: ${compensation.message}`,
                notebookId: createdNotebookId,
                compensation: "failed",
            };
        });
    }

    /** 列出笔记本根下的一级文档，供首跑校验真实可写落点。 */
    async listNotebookDocs(notebookId: string): Promise<Receipt<Array<{id: string; name: string}>>> {
        if (!notebookId) return fail("invalid-input", "notebook required");
        try {
            const data = await this.kernel.request<{files?: unknown}>("listDocsByPath", {notebook: notebookId, path: "/"});
            const files = Array.isArray(data?.files) ? data.files : [];
            const docs = files
                .filter((f): f is {id: string; name?: unknown} => !!f && typeof (f as {id?: unknown}).id === "string" && isBlockId((f as {id: string}).id))
                .map((f) => ({id: f.id, name: typeof f.name === "string" ? f.name : f.id}));
            return ok(docs);
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    /** 按关键词搜文档（文档选择器用；ID 从 .sy path 解析，解析失败条目丢弃） */
    async searchDocs(keyword: string): Promise<Receipt<Array<{id: string; hPath: string; box: string; name: string}>>> {
        const k = keyword.trim().slice(0, 96);
        if (!k) return ok([]);
        try {
            return ok(parseDocSearch(await this.kernel.request("searchDocs", {k}, {
                latest: true,
                raceKey: "library.searchDocs",
            })));
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    /** 当前文档完整路径（{{xlc:path}} 占位符用） */
    async getDocPath(docId: string): Promise<string> {
        if (!isBlockId(docId)) return "";
        try {
            return parseString(await this.kernel.request("getFullHPathByID", {id: docId}));
        } catch {
            return "";
        }
    }

    /** 追加内容到指定文档（「插入到指定文档」用；官方 appendBlock）。
     * 默认允许用户有意重复插入；调用方可传稳定幂等键保护网络重试/双击。
     * 同一文档的写入串行，避免宿主并发追加时顺序和失败反馈不确定。
     */
    async appendToDoc(markdown: string, docId: string, options: WriteOptions = {}): Promise<boolean> {
        if (isHostReadOnly()) return false;
        if (!markdown.trim()) return false;
        if (!isBlockId(docId)) return false;
        const idempotencyKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? `${docId}:${idempotencyKey}` : "";
        if (receiptKey && this.appendReceipts.has(receiptKey)) return true;
        const action = async (): Promise<boolean> => {
            if (receiptKey && this.appendReceipts.has(receiptKey)) return true;
            try {
                await assertBlockWritable(this.kernel, docId, "追加内容");
                await this.kernel.request("appendBlock", {
                    data: markdown.slice(0, LIMITS.contentChars),
                    dataType: "markdown",
                    parentID: docId,
                }, {idempotencyKey: idempotencyKey || undefined, maxRetries: 0});
                if (idempotencyKey) {
                    this.appendReceipts.set(receiptKey, true);
                    while (this.appendReceipts.size > 256) {
                        const oldest = this.appendReceipts.keys().next().value as string | undefined;
                        if (!oldest) break;
                        this.appendReceipts.delete(oldest);
                    }
                }
                return true;
            } catch {
                // Boolean insertion callers render contextual failure states;
                // never leak a rejected host promise into the UI event loop.
                return false;
            }
        };
        return this.withWriteLock(`append:${docId}`, action);
    }

    /** 整文档导出为 Markdown（「捕获当前文档」用） */
    async exportDocContent(docId: string): Promise<Receipt<{hPath: string; content: string}>> {
        if (!isBlockId(docId)) return fail("invalid-input", "docId invalid");
        try {
            const data = await this.kernel.request<{hPath?: unknown; content?: unknown}>("exportMdContent", {id: docId});
            const content = typeof data?.content === "string" ? data.content : "";
            if (!content) return fail("not-found", "doc content unavailable");
            return ok({hPath: typeof data?.hPath === "string" ? data.hPath : "", content: content.slice(0, LIMITS.contentChars)});
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    // ---- 索引构建 ----

    private async resolveDocIds(options: IndexBuildOptions = {}): Promise<{docIds: string[]; errors: string[]; stopped: boolean; truncated?: boolean}> {
        const config = this.config;
        if (!config) return {docIds: [], errors: ["no-library"], stopped: false};
        if (config.mode === "notebook") {
            const docIds: string[] = [];
            const errors: string[] = [];
            let truncated = false;
            for (const notebookId of config.notebookIds.slice(0, 16)) {
                if (options.shouldStop?.()) return {docIds, errors, stopped: true};
                try {
                    const data = await this.kernel.request<{files?: unknown}>("listDocsByPath", {notebook: notebookId, path: "/"});
                    const files = Array.isArray(data?.files) ? data.files : [];
                    const subDirAliases = ["07-小驴常用", "07-常用与模板", "01-小驴常用", "xiaolv-common", "common"];
                    const subPathsToScan: string[] = [];
                    for (const f of files) {
                        const fileObj = f as {id?: unknown; name?: unknown; path?: unknown; subFileCount?: unknown};
                        const id = fileObj.id;
                        if (typeof id === "string" && isBlockId(id)) docIds.push(id);
                        const rawName = typeof fileObj.name === "string" ? fileObj.name.replace(/\.sy$/i, "").trim() : "";
                        const rawPath = typeof fileObj.path === "string" ? fileObj.path : "";
                        const matchedAlias = subDirAliases.some((a) =>
                            rawName.toLowerCase() === a.toLowerCase()
                            || rawName.toLowerCase().startsWith(`${a.toLowerCase()} (`)
                        );
                        if (matchedAlias && rawPath && fileObj.subFileCount !== 0) {
                            subPathsToScan.push(rawPath);
                        }
                    }
                    for (const subPath of subPathsToScan) {
                        if (options.shouldStop?.()) return {docIds, errors, stopped: true};
                        try {
                            const subData = await this.kernel.request<{files?: unknown}>("listDocsByPath", {notebook: notebookId, path: subPath});
                            const subFiles = Array.isArray(subData?.files) ? subData.files : [];
                            for (const sf of subFiles) {
                                const sid = (sf as {id?: unknown}).id;
                                if (typeof sid === "string" && isBlockId(sid)) docIds.push(sid);
                            }
                        } catch (subErr) {
                            errors.push(`notebook ${notebookId}${subPath}: ${toErrorMessage(subErr)}`);
                        }
                    }
                } catch (err) {
                    errors.push(`notebook ${notebookId}: ${toErrorMessage(err)}`);
                }
            }
            const uniqueDocIds = Array.from(new Set(docIds));
            if (uniqueDocIds.length > LIMITS.maxDocs) {
                truncated = true;
                errors.push("notebook truncated: document count reached cap");
            }
            return {docIds: uniqueDocIds.slice(0, LIMITS.maxDocs), errors, stopped: options.shouldStop?.() === true, truncated};
        }
        if (config.mode === "doc") {
            // 去重与 tree 模式口径一致：重复文档 ID 会产生重复条目与双份搜索结果（R139）
            return {docIds: Array.from(new Set(config.containerDocIds)).slice(0, LIMITS.maxDocs), errors: [], stopped: options.shouldStop?.() === true};
        }
        // tree 模式：容器文档 + BFS 展开至多 3 层子文档（有界：总文档数 ≤ maxDocs，超出如实报错）
        const docIds: string[] = [];
        const errors: string[] = [];
        const treeCap = LIMITS.maxDocs;
        const queue: Array<{box: string; path: string}> = [];
        for (const root of config.containerDocIds.slice(0, treeCap)) {
            if (options.shouldStop?.()) return {docIds: Array.from(new Set(docIds)), errors, stopped: true};
            docIds.push(root);
            try {
                const info = await this.kernel.request<{box?: unknown; path?: unknown}>("getBlockInfo", {id: root});
                const box = typeof info?.box === "string" ? info.box : "";
                const path = typeof info?.path === "string" ? info.path : "";
                if (box && path) queue.push({box, path});
            } catch (err) {
                errors.push(`tree ${root}: ${toErrorMessage(err)}`);
            }
        }
        const TREE_MAX_DEPTH = 3;
        let depth = 0;
        while (queue.length > 0 && depth < TREE_MAX_DEPTH && docIds.length < treeCap) {
            const level = queue.splice(0, queue.length);
            for (const node of level) {
                if (options.shouldStop?.()) return {docIds: Array.from(new Set(docIds)), errors, stopped: true};
                if (docIds.length >= treeCap) break;
                try {
                    const data = await this.kernel.request<{files?: unknown}>("listDocsByPath", {notebook: node.box, path: node.path});
                    const files = Array.isArray(data?.files) ? data.files : [];
                    for (const f of files) {
                        if (docIds.length >= treeCap) {
                            errors.push("tree truncated: document count reached cap");
                            break;
                        }
                        const id = (f as {id?: unknown}).id;
                        const childPath = (f as {path?: unknown}).path;
                        if (typeof id === "string" && isBlockId(id)) {
                            docIds.push(id);
                            if (typeof childPath === "string" && childPath) queue.push({box: node.box, path: childPath});
                        }
                    }
                } catch (err) {
                    errors.push(`tree ${node.path}: ${toErrorMessage(err)}`);
                }
            }
            depth++;
        }
        return {docIds: Array.from(new Set(docIds)), errors, stopped: options.shouldStop?.() === true};
    }

    async buildIndex(maxItems: number = LIMITS.maxItems, options: IndexBuildOptions = {}): Promise<IndexBuildResult> {
        const resolved = await this.resolveDocIds(options);
        const {docIds, errors} = resolved;
        this.knownDocIds = new Set(docIds);
        const items = new Map<string, CommonItem>();
        const entries: SearchEntry[] = [];
        const searchEntryById = new Map<string, SearchEntry>();
        const referenceItems: CommonItem[] = [];
        const docSectionOpts = this.options.getDocSectionOptions?.() ?? {
            enabled: true,
            headingLevel: 2 as const,
            tagProjectionEnabled: true,
        };
        let stopped = resolved.stopped;
        let truncated = stopped || resolved.truncated === true;
        let docsScanned = 0;

        // 有界并发扫文档（并发 4，缩短大库索引耗时）；结果按原 doc 顺序落位，保证索引顺序确定
        const perDoc: Array<Array<{child: {id: string; type: string; subtype?: string}; attrs: Record<string, string>}>> = docIds.map(() => []);
        let cursor = 0;
        const workerCount = Math.min(4, Math.max(1, docIds.length));
        const worker = async (): Promise<void> => {
            while (cursor < docIds.length) {
                if (options.shouldStop?.()) { stopped = true; truncated = true; return; }
                const index = cursor++;
                const docId = docIds[index];
                docsScanned++;
                let children;
                try {
                    children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: docId}));
                } catch (err) {
                    errors.push(`doc ${docId}: ${toErrorMessage(err)}`);
                    continue;
                }
                if (options.shouldStop?.()) { stopped = true; truncated = true; return; }
                if (children.length === 0) continue;
                let attrsByBlock: Record<string, Record<string, string>> = {};
                try {
                    attrsByBlock = parseBatchAttrs(await this.kernel.request("batchGetBlockAttrs", {
                        ids: children.map((c) => c.id),
                    }));
                } catch (err) {
                    errors.push(`attrs ${docId}: ${toErrorMessage(err)}`);
                    continue;
                }
                perDoc[index] = children.map((child) => ({child, attrs: attrsByBlock[child.id] ?? {}}));
            }
        };
        if (!stopped) await Promise.all(Array.from({length: workerCount}, () => worker()));

        const managedPartIdsPerDoc: Array<Set<string>> = docIds.map(() => new Set<string>());
        const managedBodiesById = new Map<string, string>();

        // 单遍按原 doc 顺序落位；无 custom-xlc-id 的普通散落块不是条目（混排安全）
        outer: for (let d = 0; d < perDoc.length && !stopped; d++) {
            const docEntries = perDoc[d] ?? [];
            const managedIds = docEntries.filter(({attrs}) => Boolean(attrs[ATTR.id])).map(({child}) => child.id);
            let docKdMap: Record<string, string> | null = null;
            if (managedIds.length > 0 && items.size < maxItems) {
                if (options.shouldStop?.()) { stopped = true; truncated = true; break outer; }
                try {
                    const batchMap: Record<string, string> = {};
                    const BATCH_CHUNK = 100;
                    for (let offset = 0; offset < managedIds.length; offset += BATCH_CHUNK) {
                        if (options.shouldStop?.()) { stopped = true; truncated = true; break outer; }
                        const chunkIds = managedIds.slice(offset, offset + BATCH_CHUNK);
                        const raw = await this.kernel.request("getBlockKramdowns", {ids: chunkIds, mode: "md"});
                        Object.assign(batchMap, parseBatchKramdowns(raw));
                    }
                    docKdMap = batchMap;
                } catch {
                    // 批处理接口异常或测试桩仅实现单块读取时，自动降级为逐块兜底，100% 保持原语义
                    docKdMap = null;
                }
            }
            for (const {child, attrs} of docEntries) {
                if (options.shouldStop?.()) { stopped = true; truncated = true; break outer; }
                if (items.size >= maxItems) {
                    truncated = true;
                    break outer;
                }
                // 无 custom-xlc-id 的块不进入显式属性扫描（后续仅对含 ## 标题的库文档做分段聚合）
                if (!attrs[ATTR.id]) continue;
                let kramdown = "";
                if (docKdMap && typeof docKdMap[child.id] === "string") {
                    kramdown = storedKramdownToBody(normalizeKramdownIal(docKdMap[child.id]!));
                } else {
                    try {
                        const body = parseKramdown(await this.kernel.request("getBlockKramdown", {id: child.id}));
                        kramdown = storedKramdownToBody(body?.kramdown ?? "");
                    } catch (err) {
                        // 属性仍可用于展示；正文失败要进入诊断，而不是伪造完整摘要。
                        errors.push(`block ${child.id}: ${toErrorMessage(err)}`);
                    }
                }
                if (options.shouldStop?.()) { stopped = true; truncated = true; break outer; }
                const item = normalizeCommonItem({
                    blockId: child.id,
                    libraryDocId: docIds[d],
                    attrs,
                    blockType: child.type,
                    subtype: child.subtype,
                    kramdown,
                });
                if (!item) continue;
                item.origin = "managed";
                let bodyForInstant = kramdown;
                if (item.partsCorrupt) {
                    errors.push(`block ${child.id}: custom-xlc-parts is invalid`);
                } else if (item.partBlockIds && item.partBlockIds.length > 1) {
                    for (const pid of item.partBlockIds) managedPartIdsPerDoc[d]!.add(pid);
                    // 多块条目用锚块上的有序 ID 清单恢复完整摘要；旧条目没有清单，不能猜邻接块。
                    const full = await this.readManagedPartKramdown(item);
                    if (full.ok) {
                        item.summary = deriveSummary(full.data);
                        bodyForInstant = full.data;
                    } else {
                        errors.push(`block ${child.id}: ${full.message}`);
                    }
                }
                managedBodiesById.set(item.id, bodyForInstant);
                // 引用入口的库块只保存 marker；稍后批量读取源块，为摘要/变量徽标建立可重建缓存。
                const targetBlockId = resolveBlockRefTarget(item);
                if (item.itemType === "blockref") {
                    item.summary = "";
                    item.varCount = 0;
                    if (targetBlockId && targetBlockId !== child.id) referenceItems.push(item);
                }
                const searchEntry = toSearchEntry(item);
                populateSearchEntryPinyinAndInstant(searchEntry, item, item.itemType === "blockref" ? undefined : bodyForInstant);
                items.set(item.id, item);
                entries.push(searchEntry);
                searchEntryById.set(item.id, searchEntry);
            }
        }

        // 批量读取引用目标，避免大批常用入口把索引构建变成逐条网络往返。
        const referenceTargetIds = Array.from(new Set(referenceItems.map(resolveBlockRefTarget).filter(Boolean)));
        if (referenceTargetIds.length) {
            try {
                const raw = await this.kernel.request("getBlockKramdowns", {ids: referenceTargetIds, mode: "md"});
                const bodies = parseBatchKramdowns(raw);
                let missing = 0;
                for (const item of referenceItems) {
                    const rawBody = bodies[resolveBlockRefTarget(item)];
                    if (typeof rawBody !== "string") { missing++; continue; }
                    const body = storedKramdownToBody(normalizeKramdownIal(rawBody));
                    item.summary = deriveSummary(body);
                    item.varCount = countAskFields(body);
                    const entry = searchEntryById.get(item.id);
                    if (entry) {
                        entry.summary = item.summary;
                        entry.varCount = item.varCount;
                        populateSearchEntryPinyinAndInstant(entry, item, body);
                    }
                }
                if (missing) errors.push(`blockref targets unavailable: ${missing}`);
            } catch (err) {
                // Keep reference records searchable by their title/tags while clearly
                // reporting that source-derived summary metadata could not be refreshed.
                errors.push(`blockref targets: ${toErrorMessage(err)}`);
            }
        }

        // 主力新范式：指定库文档 ## / ### 标题分段自动聚合（纯内存只读索引，绝不回写源文档）
        if (docSectionOpts.enabled && !stopped && items.size < maxItems) {
            const targetLevel = docSectionOpts.headingLevel === 3 ? 3 : 2;
            for (let d = 0; d < perDoc.length && !stopped; d++) {
                if (items.size >= maxItems) { truncated = true; break; }
                const docChildren = perDoc[d] ?? [];
                const docId = docIds[d]!;
                const hasSectionCandidate = docChildren.some(({child, attrs}) => {
                    if (attrs[ATTR.id] || child.type !== "h") return false;
                    if (!child.subtype) return true;
                    return getHeadingLevel({type: child.type, subtype: child.subtype, kramdown: ""}) === targetLevel;
                });
                if (!hasSectionCandidate) continue;

                const unmanagedIds = docChildren
                    .filter(({child, attrs}) => !attrs[ATTR.id] && !managedPartIdsPerDoc[d]!.has(child.id))
                    .map(({child}) => child.id);
                let kdMap: Record<string, string> = {};
                if (unmanagedIds.length > 0) {
                    try {
                        kdMap = parseBatchKramdowns(await this.kernel.request("getBlockKramdowns", {ids: unmanagedIds, mode: "md"}));
                    } catch {
                        // 兼容仅实现了 getBlockKramdown 的内核测试桩
                        for (const bid of unmanagedIds) {
                            if (options.shouldStop?.()) { stopped = true; truncated = true; break; }
                            try {
                                const single = parseKramdown(await this.kernel.request("getBlockKramdown", {id: bid}));
                                if (single?.kramdown) kdMap[bid] = single.kramdown;
                            } catch (err) {
                                pushDiagError({source: "xiaolv-common.library", message: `unmanaged 块 kramdown 回查失败（${bid}）：${toErrorMessage(err)}`});
                            }
                        }
                    }
                }
                if (stopped) break;
                const inputBlocks: DocSectionInputBlock[] = docChildren.map(({child, attrs}) => ({
                    id: child.id,
                    type: child.type,
                    subtype: child.subtype,
                    kramdown: kdMap[child.id] ?? "",
                    attrs,
                }));
                const sections = groupDocumentSections(inputBlocks, {
                    docId,
                    headingLevel: targetLevel,
                    managedPartIds: managedPartIdsPerDoc[d],
                });
                for (const sec of sections) {
                    if (items.size >= maxItems) { truncated = true; break; }
                    if (items.has(sec.logicalId)) continue;
                    const secItem: CommonItem = {
                        id: sec.logicalId,
                        blockId: sec.headingBlockId,
                        libraryDocId: sec.libraryDocId,
                        itemType: sec.itemType,
                        title: sec.title,
                        alias: sec.alias,
                        ...(sec.shortcode ? {shortcode: sec.shortcode} : {}),
                        tags: sec.tags,
                        category: sec.category,
                        summary: sec.summary,
                        varCount: sec.varCount,
                        source: {
                            sourceDocId: sec.libraryDocId,
                            sourceBlockId: sec.headingBlockId,
                            sourceType: "block",
                        },
                        url: "",
                        targetBlockId: "",
                        createdAt: 0,
                        updatedAt: 0,
                        droppedFields: [],
                        origin: "doc-section",
                        sectionBlockIds: sec.sectionBlockIds,
                    };
                    const searchEntry = toSearchEntry(secItem);
                    populateSearchEntryPinyinAndInstant(searchEntry, secItem, sec.bodyMarkdown);
                    items.set(secItem.id, secItem);
                    entries.push(searchEntry);
                    searchEntryById.set(secItem.id, searchEntry);
                }
            }
        }

        // 补充新范式：全库 #常用语# / #常用语/分类# 标签只读投影（零 SQL，绝不改写原笔记）
        if (docSectionOpts.tagProjectionEnabled && !stopped && items.size < maxItems) {
            try {
                const libDocSet = new Set(docIds);
                const existingRefTargets = new Set(
                    Array.from(items.values())
                        .filter((it) => it.itemType === "blockref")
                        .map((it) => resolveBlockRefTarget(it))
                        .filter(Boolean),
                );
                const candidates: ReturnType<typeof parseFullTextSearch> = [];
                const seenHitIds = new Set<string>();
                // parseFullTextSearch 单次最多解析 60 块；页大小与之对齐，分页拉取避免 61+ 条静默缺失。
                const TAG_PAGE_SIZE = 60;
                const MAX_TAG_PAGES = 50;
                for (let page = 1; page <= MAX_TAG_PAGES && items.size + candidates.length < maxItems; page++) {
                    const rawFts = await this.kernel.request("fullTextSearchBlock", {
                        query: "#常用语",
                        method: 0,
                        orderBy: 7,
                        page,
                        pageSize: TAG_PAGE_SIZE,
                    });
                    const ftsHits = parseFullTextSearch(rawFts);
                    if (ftsHits.length === 0) break;
                    let freshOnPage = 0;
                    for (const h of ftsHits) {
                        if (seenHitIds.has(h.id)) continue;
                        seenHitIds.add(h.id);
                        freshOnPage++;
                        if (libDocSet.has(h.rootId)) continue;
                        if (h.type === "c") continue;
                        if (existingRefTargets.has(h.id)) continue;
                        candidates.push(h);
                    }
                    if (ftsHits.length < TAG_PAGE_SIZE || freshOnPage === 0) break;
                    if (page === MAX_TAG_PAGES) truncated = true;
                }
                if (candidates.length > 0) {
                    let kdMap: Record<string, string> = {};
                    try {
                        for (let offset = 0; offset < candidates.length; offset += 100) {
                            const chunk = candidates.slice(offset, offset + 100);
                            const got = parseBatchKramdowns(await this.kernel.request("getBlockKramdowns", {
                                ids: chunk.map((c) => c.id),
                                mode: "md",
                            }));
                            Object.assign(kdMap, got);
                        }
                    } catch (err) {
                        pushDiagError({source: "xiaolv-common.library", message: `标签投影 kramdown 批量回查失败：${toErrorMessage(err)}`});
                    }
                    for (const hit of candidates) {
                        if (items.size >= maxItems) { truncated = true; break; }
                        const rawBody = kdMap[hit.id] ?? hit.content
                            .replace(/<br\s*\/?>/gi, "\n")
                            .replace(/<\/?mark\b[^>]*>/gi, "");
                        const parsed = parseCommonTagProjection(rawBody);
                        if (!parsed.matched || !parsed.cleanText) continue;
                        const logicalId = `xlc-tag${hit.id.replace(/-/g, "")}`;
                        if (items.has(logicalId)) continue;
                        const itemType = inferItemType(hit.type, hit.subType ?? "", parsed.cleanText);
                        const title = deriveTitle(parsed.cleanText, itemType, {});
                        const varCount = itemType === "code" ? 0 : countAskFields(parsed.cleanText);
                        const projItem: CommonItem = {
                            id: logicalId,
                            blockId: hit.id,
                            libraryDocId: hit.rootId,
                            itemType: "blockref",
                            title,
                            alias: "",
                            tags: parsed.extraTags,
                            category: parsed.category,
                            summary: deriveSummary(parsed.cleanText),
                            varCount: Math.min(varCount, LIMITS.maxAskFields),
                            source: {
                                sourceDocId: hit.rootId,
                                sourceBlockId: hit.id,
                                sourceType: "block",
                            },
                            url: "",
                            targetBlockId: hit.id,
                            createdAt: 0,
                            updatedAt: 0,
                            droppedFields: [],
                            origin: "tag-projection",
                        };
                        const searchEntry = toSearchEntry(projItem);
                        populateSearchEntryPinyinAndInstant(searchEntry, projItem, parsed.cleanText);
                        items.set(projItem.id, projItem);
                        entries.push(searchEntry);
                        searchEntryById.set(projItem.id, searchEntry);
                    }
                }
            } catch {
                // FTS 不可用或未实现时静默降级，绝不阻断主库索引
            }
        }

        return {entries, items, truncated, ...(stopped ? {stopped: true} : {}), docsScanned, errors, builtAt: Date.now()};
    }

    // ---- 单条目读取 ----

    async getItem(itemId: string): Promise<Receipt<CommonItem>> {
        const idx = await this.ensureIndex();
        const known = idx.items.get(itemId);
        if (!known) return fail("not-found", `item ${itemId} not in index`);
        if (known.origin === "doc-section" || known.origin === "tag-projection") {
            return ok(known);
        }
        const refreshed = await this.loadItemByBlockId(known.blockId, known.libraryDocId);
        if (!refreshed) return fail("not-found", `block ${known.blockId} no longer carries item attrs`);
        return ok(refreshed);
    }

    async getItemByBlockId(blockId: string, libraryDocId: string): Promise<CommonItem | null> {
        return this.loadItemByBlockId(blockId, libraryDocId);
    }

    private async loadItemByBlockId(blockId: string, libraryDocId: string): Promise<CommonItem | null> {
        let attrs;
        try {
            attrs = parseAttrs(await this.kernel.request("getBlockAttrs", {id: blockId}));
        } catch {
            return null;
        }
        return normalizeCommonItem({blockId, libraryDocId, attrs});
    }

    /** 现场取条目内容（kramdown）。禁止用索引摘要充当正文。 */
    /** F5 片段嵌套：展开 {{xlc:snippet:标题}} 引用（插入语义；ask 变量保留给填充卡）。
     *  深度 ≤3；按条目标题精确匹配（重名取索引首个）；已见条目不重复展开（防环，兄弟引用允许）；
     *  标题缺失 / 成环 / 超深 → 替换为 __片段：标题__（可见可改，不静默丢）。 */
    /** F5 片段嵌套：展开 {{xlc:snippet:标题}} 引用（插入语义；ask 变量保留给填充卡）。
     *  maxDepth = 引用层数上限（默认 3）；按条目标题精确匹配（重名取索引首个）；
     *  已见条目不重复展开（防环，兄弟引用允许）；标题缺失 / 成环 / 超出层数 →
     *  替换为 __片段：标题__（可见可改，不静默丢）。 */
    async expandSnippetRefs(text: string, opts?: {maxDepth?: number}): Promise<string> {
        return (await this.expandSnippetRefsDetailed(text, opts)).text;
    }

    /** 展开片段引用并返回完整展开度量与诊断（可观测性与层级检测用）。 */
    async expandSnippetRefsDetailed(text: string, opts?: {maxDepth?: number}): Promise<SnippetExpansionDetail> {
        const requestedDepth = opts?.maxDepth;
        const maxDepth = typeof requestedDepth === "number" && Number.isFinite(requestedDepth)
            ? Math.max(0, Math.min(SNIPPET_HARD_MAX_DEPTH, Math.floor(requestedDepth)))
            : SNIPPET_DEFAULT_MAX_DEPTH;
        if (!text || !text.includes("{{xlc:snippet:")) {
            return {
                text: text || "",
                expandedTitles: [],
                missingTitles: [],
                maxDepthReached: 0,
                hasCycles: false,
                exceededMaxDepth: false,
                truncated: false,
            };
        }
        const idx = await this.ensureIndex();
        const byTitle = new Map<string, CommonItem>();
        for (const item of idx.items.values()) {
            if (item.title && !byTitle.has(item.title)) byTitle.set(item.title, item);
        }
        const expandedTitles: string[] = [];
        const missingTitles: string[] = [];
        let maxDepthReached = 0;
        let hasCycles = false;
        let exceededMaxDepth = false;
        let truncated = false;
        let workChars = 0;

        const expand = async (input: string, level: number, seen: Set<string>): Promise<string> => {
            if (!input || !input.includes("{{xlc:snippet:")) return input;
            workChars += input.length;
            if (workChars > SNIPPET_MAX_EXPANSION_WORK) {
                truncated = true;
                return "__XLC_SNIPPET_LIMIT__";
            }
            let out = "";
            let lastIndex = 0;
            let stop = false;
            for (const match of input.matchAll(SNIPPET_PATTERN)) {
                const index = match.index ?? 0;
                if (index > lastIndex) {
                    const literal = input.slice(lastIndex, index);
                    if (out.length + literal.length > SNIPPET_MAX_EXPANSION_CHARS) {
                        out += literal.slice(0, Math.max(0, SNIPPET_MAX_EXPANSION_CHARS - out.length));
                        truncated = true;
                        stop = true;
                        break;
                    }
                    out += literal;
                }
                const token = match[0];
                const title = (match[1] ?? "").trim().slice(0, LIMITS.title);
                const marker = `__片段：${title || "?"}__`;
                let replacement = marker;
                if (!title || !byTitle.has(title)) {
                    if (title && !missingTitles.includes(title)) missingTitles.push(title);
                } else if (level > maxDepth) {
                    exceededMaxDepth = true;
                } else {
                    const target = byTitle.get(title)!;
                    if (seen.has(target.id)) {
                        hasCycles = true;
                    } else {
                        seen.add(target.id);
                        if (!expandedTitles.includes(title)) expandedTitles.push(title);
                        if (level > maxDepthReached) maxDepthReached = level;
                        try {
                            const kd = await this.getItemKramdown(target);
                            if (kd.ok) {
                                replacement = await expand(kd.data, level + 1, seen);
                            }
                        } finally {
                            seen.delete(target.id);
                        }
                    }
                }
                if (out.length + replacement.length > SNIPPET_MAX_EXPANSION_CHARS) {
                    out += replacement.slice(0, Math.max(0, SNIPPET_MAX_EXPANSION_CHARS - out.length));
                    truncated = true;
                    stop = true;
                    break;
                }
                out += replacement;
                lastIndex = index + token.length;
            }
            if (!stop && lastIndex < input.length) {
                const tail = input.slice(lastIndex);
                if (out.length + tail.length > SNIPPET_MAX_EXPANSION_CHARS) {
                    out += tail.slice(0, Math.max(0, SNIPPET_MAX_EXPANSION_CHARS - out.length));
                    truncated = true;
                } else {
                    out += tail;
                }
            }
            return out;
        };

        const resultText = await expand(text, 1, new Set());
        return {
            text: resultText,
            expandedTitles,
            missingTitles,
            maxDepthReached,
            hasCycles,
            exceededMaxDepth,
            truncated,
        };
    }

    /** 按锚块 custom-xlc-parts 清单读取完整正文；旧条目只读取锚块，绝不猜相邻块。 */
    private async readManagedPartKramdown(item: CommonItem): Promise<Receipt<string>> {
        if (item.partsCorrupt) return fail("conflict", `item ${item.id} has invalid custom-xlc-parts metadata`);
        const ids = item.partBlockIds ?? [item.blockId];
        if (ids.length < 1 || ids.length > LIMITS.maxItemParts || ids[0] !== item.blockId
            || new Set(ids).size !== ids.length || !ids.every(isBlockId)) {
            return fail("conflict", `item ${item.id} has invalid physical part list`);
        }
        const bodies: string[] = [];
        try {
            const children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: item.libraryDocId}));
            const start = children.findIndex((child) => child.id === item.blockId);
            if (start < 0 || !ids.every((id, index) => children[start + index]?.id === id)) {
                return fail("conflict", "physical parts are not consecutive top-level blocks in the item library document");
            }
            if (ids.length > 1) {
                // Attribute IDs are user-editable; never use them as authority to read other documents.
                const attrs = parseBatchAttrs(await this.kernel.request("batchGetBlockAttrs", {ids}));
                if (attrs[item.blockId]?.[ATTR.id] !== item.id
                    || attrs[item.blockId]?.[ATTR.parts] !== ids.join(",")
                    || ids.slice(1).some((id) => !attrs[id] || attrs[id]![ATTR.id] || attrs[id]![ATTR.parts])) {
                    return fail("conflict", "physical part ownership is unverified or overlaps another managed item");
                }
            }
            for (const id of ids) {
                const data = parseKramdown(await this.kernel.request("getBlockKramdown", {id}));
                if (!data || data.id !== id || typeof data.kramdown !== "string") {
                    return fail("not-found", `block ${id} kramdown unavailable`);
                }
                bodies.push(storedKramdownToBody(data.kramdown));
            }
            return ok(ids.length === 1 ? (bodies[0] ?? "") : bodies.join("\n\n"));
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    /** 读取条目在专用库中的物理正文（编辑、导出、撤销恢复使用）。 */
    async getStoredItemKramdown(item: CommonItem): Promise<Receipt<string>> {
        if (item.origin === "tag-projection") {
            return this.getItemKramdown(item);
        }
        if (item.origin === "doc-section") {
            const ids = (item.sectionBlockIds && item.sectionBlockIds.length > 0)
                ? item.sectionBlockIds
                : [item.blockId];
            try {
                let kdMap: Record<string, string> = {};
                let batchFailed = false;
                let fallbackFailed = 0;
                let fallbackAttempted = 0;
                let lastFallbackError: unknown = null;
                try {
                    kdMap = parseBatchKramdowns(await this.kernel.request("getBlockKramdowns", {ids, mode: "md"}));
                } catch {
                    batchFailed = true;
                    for (const bid of ids) {
                        fallbackAttempted += 1;
                        try {
                            const single = parseKramdown(await this.kernel.request("getBlockKramdown", {id: bid}));
                            if (single?.kramdown) kdMap[bid] = single.kramdown;
                        } catch (err) {
                            fallbackFailed += 1;
                            lastFallbackError = err;
                        }
                    }
                }
                const parts: string[] = [];
                for (const bid of ids) {
                    const raw = kdMap[bid];
                    if (typeof raw !== "string") continue;
                    const body = storedKramdownToBody(normalizeKramdownIal(raw)).trim();
                    if (body) parts.push(body);
                }
                if (parts.length === 0) {
                    // 诚实三态：ok / missing / unverified。批量读取成功且确实为空才确认 missing；
                    // 批量失败后单块回读也失败属于探测失败 unverified，不得伪装成 not-found。
                    if (batchFailed && (fallbackFailed > 0 || fallbackAttempted === 0)) {
                        return toFailureReceipt(lastFallbackError, `doc-section ${item.id} blocks unverified`);
                    }
                    return fail("not-found", `doc-section ${item.id} blocks unavailable`);
                }
                let joined = parts.join("\n\n").slice(0, LIMITS.contentChars);
                if (item.itemType !== "code") {
                    const anno = parseSnippetAnnotations(joined);
                    if (anno.cleanText && anno.cleanText !== joined) joined = anno.cleanText;
                }
                return ok(joined);
            } catch (err) {
                return toFailureReceipt(err);
            }
        }
        return this.readManagedPartKramdown(item);
    }

    /** 读取条目当前有效正文；引用入口永远跟随目标源块，不读取 marker。 */
    async getItemKramdown(item: CommonItem): Promise<Receipt<string>> {
        if (item.itemType !== "blockref") return this.getStoredItemKramdown(item);
        const target = resolveBlockRefTarget(item);
        if (!target) return fail("invalid-input", "blockref target is missing or invalid");
        try {
            const data = parseKramdown(await this.kernel.request("getBlockKramdown", {id: target}));
            if (!data) return fail("not-found", `target block ${target} kramdown unavailable`);
            const body = storedKramdownToBody(normalizeKramdownIal(data.kramdown));
            return ok(item.origin === "tag-projection" ? stripCommonProjectionTags(body) : body);
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    // ---- 失效检测 ----

    /** 来源块 / 来源文档 / 资源诚实三态检测：ok / missing / unverified。探测失败不得伪装为健康。 */
    async checkSourceHealth(item: CommonItem): Promise<Receipt<SourceHealth>> {
        const health: SourceHealth = {
            blockMissing: false,
            docMissing: false,
            assetMissing: false,
            blockStatus: "ok",
            docStatus: "ok",
            assetStatus: "ok",
            status: "ok",
        };
        const finalize = (): SourceHealth => {
            health.status = health.blockMissing || health.docMissing || health.assetMissing
                ? "missing"
                : (health.blockStatus === "unverified" || health.docStatus === "unverified" || health.assetStatus === "unverified")
                    ? "unverified"
                    : "ok";
            return health;
        };
        try {
            const docCandidate = item.source.sourceDocId || "";
            const blockCandidate = item.itemType === "blockref"
                ? resolveBlockRefTarget(item)
                : (item.source.sourceBlockId || "");
            const docId = isBlockId(docCandidate) ? docCandidate : "";
            const blockId = isBlockId(blockCandidate) ? blockCandidate : "";
            const ids = [docId, blockId].filter(Boolean);
            if (ids.length > 0) {
                try {
                    const existMap = parseExistingMap(await this.kernel.request("checkBlocksExist", {ids}));
                    if (docId) {
                        const found = existMap[docId];
                        if (found === true) health.docStatus = "ok";
                        else if (found === false) { health.docMissing = true; health.docStatus = "missing"; }
                        else health.docStatus = "unverified";
                    }
                    if (blockId) {
                        const found = existMap[blockId];
                        if (found === true) health.blockStatus = "ok";
                        else if (found === false) { health.blockMissing = true; health.blockStatus = "missing"; }
                        else health.blockStatus = "unverified";
                    }
                } catch {
                    if (docId) health.docStatus = "unverified";
                    if (blockId) health.blockStatus = "unverified";
                }
            }
            if (item.itemType === "image" || item.itemType === "asset") {
                const kramdown = await this.getItemKramdown(item);
                if (!kramdown.ok) {
                    // 内核读取失败 ≠ 资源缺失：明确记为 unverified，不伪造 ok/missing。
                    health.assetStatus = "unverified";
                } else {
                    const path = kramdown.data.match(/\]\((assets\/[^)\s]+)[^)]*\)/)?.[1] ?? "";
                    if (!path) {
                        health.assetMissing = true;
                        health.assetStatus = "missing";
                    } else if (this.options.probeAsset) {
                        try {
                            const exists = await this.options.probeAsset(path);
                            if (exists) health.assetStatus = "ok";
                            else { health.assetMissing = true; health.assetStatus = "missing"; }
                        } catch {
                            // 探针异常：无法确认，不得当成资源缺失或健康。
                            health.assetStatus = "unverified";
                        }
                    } else {
                        // 没有注入二进制探针时没有存在性证据：unverified，而不是伪造 ok。
                        health.assetStatus = "unverified";
                    }
                }
            }
            return ok(finalize());
        } catch {
            if (isBlockId(item.source.sourceDocId || "")) health.docStatus = "unverified";
            if (isBlockId(item.itemType === "blockref" ? resolveBlockRefTarget(item) : (item.source.sourceBlockId || ""))) {
                health.blockStatus = "unverified";
            }
            if (item.itemType === "image" || item.itemType === "asset") health.assetStatus = "unverified";
            return ok(finalize());
        }
    }

    // ---- CRUD ----

    async createItem(input: NewItemInput, libraryDocId?: string, options: WriteOptions = {}): Promise<Receipt<{item: CommonItem}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        // logicalId 是导入/协议写入使用的幂等键；同一键的并发请求必须共享串行队列。
        // 缺省 logicalId 仍按原语义生成一次性条目，由调用方在重试时传回稳定 ID。
        const logicalKey = typeof input.logicalId === "string" && isLogicalId(input.logicalId)
            ? `item:${input.logicalId}`
            : "";
        const idempotencyKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        if (idempotencyKey) {
            const previous = this.idempotencyReceipts.get(idempotencyKey);
            if (previous) return previous;
        }
        const key = idempotencyKey ? `idempotency:${idempotencyKey}` : logicalKey;
        const action = async (): Promise<Receipt<{item: CommonItem}>> => {
            if (idempotencyKey) {
                const completed = this.idempotencyReceipts.get(idempotencyKey);
                if (completed) return completed;
            }
            const receipt = await this.createItemUnlocked(input, libraryDocId, options);
            if (idempotencyKey && receipt.ok) {
                // 有界保存 256 个最近回执；失败不缓存，用户可修正后重试。
                this.rememberReceipt(this.idempotencyReceipts, idempotencyKey, receipt);
            }
            return receipt;
        };
        return key ? this.withWriteLock(key, action) : action();
    }

    private async createItemUnlocked(input: NewItemInput, libraryDocId?: string, options: WriteOptions = {}): Promise<Receipt<{item: CommonItem}>> {
        const restriction = itemBodyRestriction(input.markdown);
        if (restriction) return fail("conflict", restriction);
        const targetDoc = libraryDocId ?? await this.resolveWriteDoc();
        if (!targetDoc || !isBlockId(targetDoc)) return fail("invalid-input", "no library doc");
        try {
            await assertBlockWritable(this.kernel, targetDoc, "写入条目");
        } catch (err) {
            return toFailureReceipt(err);
        }
        const now = Date.now();
        let logicalId = input.logicalId ?? newLogicalId(now);
        if (!/^xlc-[0-9a-z]{10,40}$/.test(logicalId)) logicalId = newLogicalId(now);
        // 防御：同逻辑 ID 已存在 → 明确冲突（调用方应走 updateItem/先删后建），绝不静默双块
        // index 会在每次写入后失效；同时检查本实例刚创建过的 ID，避免导入重试
        // 因缓存失效而再次 append。外部已有条目仍由已构建索引的冲突检查覆盖。
        if (this.createdLogicalIds.has(logicalId) || this.index?.items.has(logicalId)) {
            return fail("conflict", `logical id already exists: ${logicalId}`);
        }
        const attrs: Record<string, string> = {
            [ATTR.id]: logicalId,
            [ATTR.type]: input.itemType,
            [ATTR.created]: String(now),
            [ATTR.updated]: String(now),
        };
        if (input.title) attrs[ATTR.title] = input.title.slice(0, LIMITS.title);
        if (input.alias) attrs[ATTR.alias] = input.alias.slice(0, LIMITS.alias);
        if (input.shortcode) attrs[ATTR.shortcode] = cleanShortcode(input.shortcode);
        if (input.tags?.length) attrs[ATTR.tags] = input.tags.slice(0, LIMITS.tags).join(",");
        if (input.category) attrs[ATTR.category] = input.category.slice(0, LIMITS.category);
        if (input.url) {
            if (!isSafeHttpUrl(input.url)) return fail("invalid-input", "url must use http or https");
            attrs[ATTR.url] = input.url.trim().slice(0, 2048);
        }
        if (input.targetBlockId && isBlockId(input.targetBlockId)) attrs[ATTR.target] = input.targetBlockId;
        if (input.source?.sourceDocId && isBlockId(input.source.sourceDocId)) attrs[ATTR.srcDoc] = input.source.sourceDocId;
        if (input.source?.sourceBlockId && isBlockId(input.source.sourceBlockId)) attrs[ATTR.srcBlock] = input.source.sourceBlockId;
        if (input.source?.sourceType && isSourceType(input.source.sourceType)) attrs[ATTR.srcType] = input.source.sourceType;
        // ask 变量数徽标（写入期快照；code 条目不处理变量，恒 0）
        const varCount = input.itemType === "code" ? 0 : countAskFields(input.markdown);
        if (varCount > 0) attrs[ATTR.vars] = String(Math.min(varCount, LIMITS.maxAskFields));

        const pendingKey = typeof options.idempotencyKey === "string" && options.idempotencyKey.length >= 8
            && options.idempotencyKey.length <= 128 ? options.idempotencyKey : "";
        const expectedBody = comparableWrittenBody(toItemStorageMarkdown(input.markdown));
        let baseline: Set<string> | null = null;
        let newBlockId: string | undefined;
        let createdBlockIds: string[] = [];
        const pending = pendingKey ? this.pendingCreates.get(pendingKey) : undefined;
        if (pending) {
            if (pending.targetDoc !== targetDoc || pending.expected !== expectedBody) {
                return fail("conflict", `pending write for this key has different content; inspect library document ${targetDoc} before retrying; nothing was written`);
            }
            baseline = pending.baseline;
            if (pending.stage === "attrs") {
                newBlockId = pending.blockIds[0];
                createdBlockIds = [...pending.blockIds];
            } else {
                const located = await this.locateCreatedBlock(pending.targetDoc, pending.baseline, pending.expected);
                if (!located.verified) {
                    return fail("timeout", `append result is still unverified; check library document ${targetDoc} and retry; nothing was appended`, {
                        recovery: "append-unconfirmed",
                    });
                }
                if (located.matches.length === 1) {
                    newBlockId = located.matches[0];
                } else if (located.fresh.length > 0) {
                    return fail("conflict", `append result is unconfirmed; candidate blocks ${located.fresh.join(",")} in ${pending.targetDoc} need review; nothing was appended, written or deleted`, {
                        recovery: "append-unconfirmed",
                        createdBlockIds: located.fresh,
                    });
                } else {
                    // 上次 append 未落库：可以安全地只追加这一次，沿用同一凭证。
                    this.pendingCreates.delete(pendingKey);
                }
            }
        }
        if (!newBlockId) {
            if (pendingKey) {
                try {
                    baseline = await this.listTopLevelChildIds(targetDoc);
                } catch (err) {
                    return toFailureReceipt(err);
                }
            }
            let insertResp;
            try {
                insertResp = await this.kernel.request<Array<unknown> | null>("appendBlock", {
                    // 多段正文装进一个超级块（ADR 0165），内核只回一个顶层插入 ID。
                    data: toItemStorageMarkdown(input.markdown),
                    dataType: "markdown",
                    parentID: targetDoc,
                }, {idempotencyKey: options.idempotencyKey, maxRetries: 0});
            } catch (err) {
                if (!pendingKey || !baseline) return toFailureReceipt(err);
                const located = await this.locateCreatedBlock(targetDoc, baseline, expectedBody);
                if (located.verified && located.matches.length === 1) {
                    newBlockId = located.matches[0];
                } else {
                    // 超时无法证明“没写进去”：保留现场，让重试先回查，绝不立刻再追加。
                    this.rememberPending(pendingKey, {
                        targetDoc, baseline, expected: expectedBody, blockIds: located.fresh, stage: "append",
                    });
                    const candidates = located.fresh.length > 0 ? `candidate blocks ${located.fresh.join(",")} in ${targetDoc}` : `no new block could be confirmed in ${targetDoc}`;
                    return fail("timeout", `append result was not confirmed; ${candidates}; nothing was appended, written or deleted; retry first re-checks these blocks`, {
                        recovery: "append-unconfirmed",
                        ...(located.fresh.length > 0 ? {createdBlockIds: located.fresh} : {}),
                    });
                }
            }
            if (!newBlockId) {
                const ops = Array.isArray(insertResp) ? insertResp as Array<{doOperations?: Array<{id?: unknown; action?: unknown; parentID?: unknown}>}> : [];
                const rawOperations = ops.flatMap((group) => Array.isArray(group?.doOperations) ? group.doOperations : []);
                // setAttrs and other transaction operations are not created blocks. The container write
                // must yield exactly one top-level block; anything else is reported, never auto-deleted.
                const inserts = rawOperations.filter((operation) => operation?.action === "insert");
                if (!inserts.length || inserts.some((operation) => !isBlockId(operation.id) || operation.parentID !== targetDoc)
                    || rawOperations.some((operation) => operation?.action !== "insert" && operation?.action !== "setAttrs")) {
                    return fail("conflict", `appendBlock outcome is unverified; inspect library document ${targetDoc} before retrying; no automatic deletion was attempted`);
                }
                createdBlockIds = Array.from(new Set(inserts
                    .map((operation) => operation?.id)
                    .filter((id): id is string => typeof id === "string" && isBlockId(id))));
                newBlockId = createdBlockIds[0];
                if (!newBlockId) {
                    return fail("kernel-error", "appendBlock returned no block id");
                }
                if (createdBlockIds.length !== 1) {
                    return fail("conflict", `appendBlock returned multiple insert operations for one item container; inspect library document ${targetDoc} before retrying; no automatic deletion was attempted`);
                }
                if (baseline && createdBlockIds.some((id) => baseline!.has(id))) {
                    return fail("conflict", `appendBlock returned a pre-existing block id ${createdBlockIds.join(",")}; no automatic deletion was attempted`);
                }
            }
        }
        if (!createdBlockIds.length && newBlockId) createdBlockIds = [newBlockId];
        try {
            await this.kernel.request("setBlockAttrs", {id: newBlockId, attrs});
        } catch (err) {
            // 属性写入失败：只撤销能确认由本次创建、且正文未被改动的块。
            const rollbackFailed = await this.rollbackCreatedBlocks(createdBlockIds, baseline);
            if (rollbackFailed) {
                if (pendingKey) {
                    this.rememberPending(pendingKey, {
                        targetDoc, baseline: baseline ?? new Set(), expected: expectedBody, blockIds: createdBlockIds, stage: "attrs",
                    });
                }
                return fail("kernel-error", `attrs write failed AND rollback failed; block(s) ${createdBlockIds.join(",")} were created by this attempt; retry re-checks these blocks instead of appending`, {
                    recovery: "attrs-rollback-failed",
                    createdBlockIds: [...createdBlockIds],
                });
            }
            if (pendingKey) this.pendingCreates.delete(pendingKey);
            return toFailureReceipt(err, "attrs write failed after the item body was written; this attempt was rolled back, retry is safe");
        }
        if (pendingKey) this.pendingCreates.delete(pendingKey);
        const item = normalizeCommonItem({
            blockId: newBlockId,
            libraryDocId: targetDoc,
            attrs,
            blockType: input.itemType === "code" ? "c" : input.itemType === "structure" ? "super" : "p",
        });
        if (!item) return fail("kernel-error", "created item failed normalization");
        this.createdLogicalIds.add(logicalId);
        if (typeof options.batchToken === "string" && options.batchToken.length >= 16 && options.batchToken.length <= 128) {
            this.conditionalDeleteGrants.set(item, {
                batchToken: options.batchToken,
                item: {...item, tags: [...item.tags], source: {...item.source}, droppedFields: [...item.droppedFields]},
                attrs: {...attrs},
                markdown: input.markdown.slice(0, LIMITS.contentChars),
            });
        }
        this.invalidateIndex();
        this.notifyItemsChanged([item.id]);
        return ok({item});
    }

    /** 追加前快照：只用于超时后识别本次新增的顶层块。 */
    private async listTopLevelChildIds(docId: string): Promise<Set<string>> {
        const children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: docId}));
        return new Set(children.map((child) => child.id));
    }

    /** 超时后只认“快照之后新增 + 正文完全一致”的块；多候选/读失败一律保留现场。 */
    private async locateCreatedBlock(targetDoc: string, baseline: Set<string>, expected: string): Promise<{
        verified: boolean;
        matches: string[];
        fresh: string[];
    }> {
        try {
            const current = await this.listTopLevelChildIds(targetDoc);
            const fresh = [...current].filter((id) => !baseline.has(id));
            const matches: string[] = [];
            for (const id of fresh) {
                try {
                    const data = parseKramdown(await this.kernel.request("getBlockKramdown", {id}));
                    if (data && comparableWrittenBody(data.kramdown) === expected) matches.push(id);
                } catch {
                    // 候选读不回来时保留在 fresh 里，交给人工/下次重试核对。
                }
            }
            return {verified: true, matches, fresh};
        } catch {
            return {verified: false, matches: [], fresh: []};
        }
    }

    /** 只撤销能确认由本次创建（不在追加前快照里）的块；任何不确定都保留原块。 */
    private async rollbackCreatedBlocks(ids: string[], baseline: Set<string> | null): Promise<boolean> {
        let failed = false;
        for (const id of [...ids].reverse()) {
            if (baseline?.has(id)) {
                failed = true;
                continue;
            }
            try {
                await this.kernel.request("deleteBlock", {id}, {maxRetries: 0});
            } catch {
                failed = true;
            }
        }
        return failed;
    }

    /** doc/tree 直接使用容器根；notebook 模式选择笔记本根下第一个文档作为写入父块。 */
    /** 写入文档解析缓存（按索引代数失效）：批量导入时不再每条一次 listDocsByPath 往返（R140） */
    private writeDocCache: {gen: number; docId: string | undefined} | null = null;

    private async resolveWriteDoc(): Promise<string | undefined> {
        const config = this.config;
        if (!config) return undefined;
        if (config.mode !== "notebook") return config.containerDocIds[0];
        if (this.writeDocCache && this.writeDocCache.gen === this.indexGen && this.writeDocCache.docId) return this.writeDocCache.docId;
        let resolved: string | undefined;
        for (const notebookId of config.notebookIds.slice(0, 16)) {
            try {
                const data = await this.kernel.request<{files?: unknown}>("listDocsByPath", {notebook: notebookId, path: "/"});
                const files = Array.isArray(data?.files) ? data.files : [];
                const first = files.find((f) => typeof (f as {id?: unknown})?.id === "string" && isBlockId((f as {id: string}).id));
                if (first && typeof (first as {id?: unknown}).id === "string") { resolved = (first as {id: string}).id; break; }
            } catch {
                // 尝试下一个配置的笔记本；最终返回明确 invalid-input 回执。
            }
        }
        if (resolved) {
            this.writeDocCache = {gen: this.indexGen, docId: resolved};
        } else {
            this.writeDocCache = null;
        }
        return resolved;
    }

    async updateItem(itemId: string, patch: Partial<Pick<NewItemInput, "title" | "alias" | "shortcode" | "tags" | "category" | "markdown" | "url" | "targetBlockId">>, options: WriteOptions = {}): Promise<Receipt<{item: CommonItem}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        const idempotencyKey = options.idempotencyKey && options.idempotencyKey.length >= 8 && options.idempotencyKey.length <= 128
            ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? `${itemId}:${idempotencyKey}` : "";
        const key = receiptKey ? `idempotency:${receiptKey}` : `item:${itemId}`;
        const action = async (): Promise<Receipt<{item: CommonItem}>> => {
            if (receiptKey) {
                const previous = this.updateReceipts.get(receiptKey);
                if (previous) return previous;
            }
            const receipt = await this.updateItemUnlocked(itemId, patch, options);
            if (receiptKey && receipt.ok) this.rememberReceipt(this.updateReceipts, receiptKey, receipt);
            return receipt;
        };
        return this.withWriteLock(key, action);
    }

    /**
     * 批量追加/移除标签与批量变更所属分类（G30 / ADR 0082 / T-0142）
     * 串行更新、精准原子事务回执、自动失效索引
     */
    async batchUpdateTagsAndCategory(
        itemIds: readonly string[],
        patch: BatchTagCategoryPatch,
    ): Promise<BatchOperationReceipt> {
        const receipt: BatchOperationReceipt = {
            total: itemIds.length,
            updated: 0,
            skipped: 0,
            failed: 0,
            items: [],
        };
        if (itemIds.length === 0) return receipt;

        for (const itemId of itemIds) {
            const got = await this.getItem(itemId);
            if (!got.ok) {
                receipt.failed++;
                receipt.items.push({
                    itemId,
                    title: itemId,
                    status: "failed",
                    error: got.message,
                });
                continue;
            }
            const item = got.data;
            const applied = applyBatchTagCategoryOps(item, patch);
            if (!applied.changed) {
                receipt.skipped++;
                receipt.items.push({
                    itemId,
                    title: item.title,
                    status: "skipped",
                });
                continue;
            }

            const updateRes = await this.updateItem(itemId, {
                tags: applied.tags,
                category: applied.category,
            });
            if (updateRes.ok) {
                receipt.updated++;
                receipt.items.push({
                    itemId,
                    title: item.title,
                    status: "updated",
                });
            } else {
                receipt.failed++;
                receipt.items.push({
                    itemId,
                    title: item.title,
                    status: "failed",
                    error: updateRes.message,
                });
            }
        }

        if (receipt.updated > 0) {
            this.invalidateIndex();
        }
        return receipt;
    }

    private async updateItemUnlocked(itemId: string, patch: Partial<Pick<NewItemInput, "title" | "alias" | "shortcode" | "tags" | "category" | "markdown" | "url" | "targetBlockId">>, options: WriteOptions = {}): Promise<Receipt<{item: CommonItem}>> {
        if (typeof patch.markdown === "string" && patch.markdown.trim()) {
            const restriction = itemBodyRestriction(patch.markdown);
            if (restriction) return fail("conflict", restriction);
        }
        // 注：不含 itemType——类型变化需删旧建新（见 applyOverwriteImport），原地改类型会语义错位
        const got = await this.getItem(itemId);
        if (!got.ok) return {ok: false, reason: got.reason, message: got.message};
        const item = got.data;
        if (item.partsCorrupt) return fail("conflict", `item ${itemId} has invalid physical part metadata`);
        if (typeof patch.markdown === "string" && patch.markdown && (item.partBlockIds?.length ?? 1) > 1) {
            return fail("conflict", "legacy multi-part item bodies are read-only; recreate the item to edit its body");
        }
        const attrs: Record<string, string> = {
            [ATTR.updated]: String(Date.now()),
        };
        if (patch.title !== undefined) attrs[ATTR.title] = patch.title.slice(0, LIMITS.title);
        if (patch.alias !== undefined) attrs[ATTR.alias] = patch.alias.slice(0, LIMITS.alias);
        if (patch.shortcode !== undefined) attrs[ATTR.shortcode] = cleanShortcode(patch.shortcode);
        if (patch.tags !== undefined) attrs[ATTR.tags] = patch.tags.slice(0, LIMITS.tags).join(",");
        if (patch.category !== undefined) attrs[ATTR.category] = patch.category.slice(0, LIMITS.category);
        if (patch.url !== undefined) {
            if (patch.url && !isSafeHttpUrl(patch.url)) return fail("invalid-input", "url must use http or https");
            attrs[ATTR.url] = patch.url.trim().slice(0, 2048);
        }
        if (patch.targetBlockId !== undefined) {
            if (patch.targetBlockId && !isBlockId(patch.targetBlockId)) return fail("invalid-input", "targetBlockId invalid");
            attrs[ATTR.target] = patch.targetBlockId;
        }
        // 内容变更时重算 ask 变量数徽标（code 恒 0；未改内容不写）
        if (typeof patch.markdown === "string" && patch.markdown) {
            const varCount = item.itemType === "code" ? 0 : countAskFields(patch.markdown);
            attrs[ATTR.vars] = varCount > 0 ? String(Math.min(varCount, LIMITS.maxAskFields)) : "";
        }
        let oldAttrs: Record<string, string> | null = null;
        let oldMarkdown: string | undefined;
        let bodyWritten = false;
        let keepContainer = false;
        try {
            await assertBlockWritable(this.kernel, item.blockId, "更新条目");
            const children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: item.libraryDocId}));
            const self = children.find((child) => child.id === item.blockId);
            if (!self) return fail("conflict", "item has moved out of its indexed library document");
            keepContainer = self.type === "s";
            oldAttrs = parseAttrs(await this.kernel.request("getBlockAttrs", {id: item.blockId}));
            if (typeof patch.markdown === "string" && patch.markdown) {
                const old = await this.readManagedPartKramdown(item);
                if (!old.ok) return fail("conflict", `existing body cannot be read for rollback: ${old.message}`);
                oldMarkdown = old.data;
            }
            await this.kernel.request("setBlockAttrs", {id: item.blockId, attrs}, {idempotencyKey: options.idempotencyKey, maxRetries: 0});
            if (typeof patch.markdown === "string" && patch.markdown) {
                bodyWritten = true;
                await this.kernel.request("updateBlock", {
                    // 已是超级块的条目保持容器，避免把单段更新拆成游离段落。
                    data: toItemStorageMarkdown(patch.markdown, keepContainer),
                    dataType: "markdown",
                    id: item.blockId,
                }, {idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}:body` : undefined, maxRetries: 0});
                // updateBlock 重建块会丢掉块属性（真内核实测），正文写入后原样补回全部属性。
                await this.kernel.request("setBlockAttrs", {id: item.blockId, attrs: {...restorableAttrs(oldAttrs), ...attrs}}, {maxRetries: 0});
            }
        } catch (err) {
            // updateBlock 失败时恢复正文和属性，避免出现“新元数据 + 旧正文”的半更新状态。
            let rollbackFailed = false;
            if (oldMarkdown !== undefined && bodyWritten) {
                try {
                    await this.kernel.request("updateBlock", {data: toItemStorageMarkdown(oldMarkdown, keepContainer), dataType: "markdown", id: item.blockId}, {maxRetries: 0});
                } catch { rollbackFailed = true; }
            }
            if (oldAttrs) {
                try { await this.kernel.request("setBlockAttrs", {id: item.blockId, attrs: restorableAttrs(oldAttrs)}, {maxRetries: 0}); } catch { rollbackFailed = true; }
            }
            if (rollbackFailed) {
                return fail("kernel-error", `${toErrorMessage(err)}; rollback failed and item state may be partially updated`);
            }
            return toFailureReceipt(err);
        }
        this.invalidateIndex();
        this.notifyItemsChanged([itemId]);
        const refreshed = await this.getItem(itemId);
        return refreshed.ok ? ok({item: refreshed.data}) : {ok: false, reason: refreshed.reason, message: refreshed.message};
    }

    async removeItem(itemId: string, options: WriteOptions = {}): Promise<Receipt<{blockId: string}>> {
        if (isHostReadOnly()) return fail("readonly", hostReadOnlyMessage());
        const idempotencyKey = options.idempotencyKey && options.idempotencyKey.length >= 8 && options.idempotencyKey.length <= 128
            ? options.idempotencyKey : "";
        const receiptKey = idempotencyKey ? `${itemId}:${idempotencyKey}` : "";
        const key = receiptKey ? `idempotency:${receiptKey}` : `item:${itemId}`;
        const action = async (): Promise<Receipt<{blockId: string}>> => {
            if (receiptKey) {
                const previous = this.removeReceipts.get(receiptKey);
                if (previous) return previous;
            }
            const receipt = await this.removeItemUnlocked(itemId, options);
            if (receiptKey && receipt.ok) this.rememberReceipt(this.removeReceipts, receiptKey, receipt);
            return receipt;
        };
        return this.withWriteLock(key, action);
    }

    private async removeItemUnlocked(itemId: string, options: WriteOptions = {}): Promise<Receipt<{blockId: string}>> {
        const got = await this.getItem(itemId);
        if (!got.ok) return got;
        if (got.data.partsCorrupt) return fail("conflict", `item ${itemId} has invalid physical part metadata`);
        const partIds = got.data.partBlockIds ?? [got.data.blockId];
        if (partIds.length > 1) {
            return fail("conflict", "multi-block item deletion is unavailable until physical ownership is verified; open the library document to inspect it");
        }
        try {
            await assertBlocksWritable(this.kernel, partIds, "删除条目");
            const children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: got.data.libraryDocId}));
            if (!children.some((child) => child.id === got.data.blockId)) return fail("conflict", "item has moved out of its indexed library document");
            for (const id of [...partIds].reverse()) {
                await this.kernel.request("deleteBlock", {id}, {idempotencyKey: options.idempotencyKey, maxRetries: 0});
            }
        } catch (err) {
            return toFailureReceipt(err);
        }
        this.createdLogicalIds.delete(got.data.id);
        this.invalidateIndex();
        this.notifyItemsChanged([got.data.id]);
        return ok({blockId: got.data.blockId});
    }

    /**
     * Undo only blocks that still match the exact item snapshot created by discovery.
     * The fresh index proves the block remains inside the configured library; live attributes
     * and body are read twice immediately before deletion to avoid removing later edits.
     */
    async removeItemsIfUnchanged(batchToken: string, inputs: ConditionalDeleteInput[]): Promise<Receipt<ConditionalDeleteOutcome[]>> {
        return this.withWriteLock(`batch:${batchToken}`, () => this.removeItemsIfUnchangedUnlocked(batchToken, inputs));
    }

    private async removeItemsIfUnchangedUnlocked(batchToken: string, inputs: ConditionalDeleteInput[]): Promise<Receipt<ConditionalDeleteOutcome[]>> {
        if (typeof batchToken !== "string" || batchToken.length < 16 || batchToken.length > 128
            || !Array.isArray(inputs) || inputs.length > LIMITS.maxItems) {
            return fail("invalid-input", "conditional delete batch exceeds the supported limit");
        }
        const unique = new Set<string>();
        for (const input of inputs) {
            if (!input || !input.item || !isLogicalId(input.item.id) || !isBlockId(input.item.blockId)
                || !isBlockId(input.item.libraryDocId) || typeof input.markdown !== "string") {
                return fail("invalid-input", "conditional delete batch contains an invalid item");
            }
            const grant = this.conditionalDeleteGrants.get(input.item);
            if (!grant || grant.batchToken !== batchToken || !sameManagedItem(input.item, grant.item)
                || normalizeConditionalMarkdown(input.markdown) !== normalizeConditionalMarkdown(grant.markdown)) {
                return fail("invalid-input", "conditional delete item was not created in this batch");
            }
            if (unique.has(input.item.id) || unique.has(input.item.blockId)) {
                return fail("invalid-input", "conditional delete batch contains duplicate item identities");
            }
            unique.add(input.item.id);
            unique.add(input.item.blockId);
        }
        if (inputs.length === 0) return ok([]);

        let index: IndexBuildResult;
        try {
            index = await this.reindex();
        } catch (err) {
            return toFailureReceipt(err);
        }
        if (index.truncated || index.errors.length > 0) {
            return ok(inputs.map(({item}) => ({
                status: "skipped" as const,
                itemId: item.id,
                blockId: item.blockId,
                reason: "library-unverified" as const,
            })));
        }

        const outcomes: ConditionalDeleteOutcome[] = [];
        let deletedAny = false;
        for (const input of inputs) {
            const {item, markdown} = input;
            const indexed = index.items.get(item.id);
            if (!indexed) {
                outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "not-found"});
                continue;
            }
            if (indexed.blockId !== item.blockId || indexed.libraryDocId !== item.libraryDocId) {
                outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "identity-changed"});
                continue;
            }

            try {
                await assertBlockWritable(this.kernel, item.blockId, "删除条目");
                const first = await this.readConditionalDeleteState(item);
                if (!first) {
                    outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "identity-changed"});
                    continue;
                }
                if (!sameManagedItem(first.item, item) || !sameCustomAttrs(first.attrs, this.conditionalDeleteGrants.get(item)?.attrs ?? {})
                    || normalizeConditionalMarkdown(first.markdown)
                        !== normalizeConditionalMarkdown(markdown)) {
                    outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "edited"});
                    continue;
                }

                const second = await this.readConditionalDeleteState(item);
                if (!second) {
                    outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "identity-changed"});
                    continue;
                }
                if (!sameManagedItem(second.item, item) || !sameCustomAttrs(second.attrs, this.conditionalDeleteGrants.get(item)?.attrs ?? {})
                    || normalizeConditionalMarkdown(second.markdown)
                        !== normalizeConditionalMarkdown(markdown)) {
                    outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "edited"});
                    continue;
                }
                const partIds = item.partBlockIds ?? [item.blockId];
                if (item.partsCorrupt || partIds.length !== 1 || partIds[0] !== item.blockId
                    || new Set(partIds).size !== partIds.length || !partIds.every(isBlockId)) {
                    outcomes.push({status: "skipped", itemId: item.id, blockId: item.blockId, reason: "identity-changed"});
                    continue;
                }
                for (const id of [...partIds].reverse()) await this.kernel.request("deleteBlock", {id});
                deletedAny = true;
                this.conditionalDeleteGrants.delete(item);
                outcomes.push({status: "deleted", itemId: item.id, blockId: item.blockId});
            } catch (err) {
                outcomes.push({
                    status: "failed",
                    itemId: item.id,
                    blockId: item.blockId,
                    message: toErrorMessage(err),
                });
            }
        }
        if (deletedAny) {
            this.invalidateIndex();
            this.notifyItemsChanged(outcomes.filter((outcome): outcome is Extract<ConditionalDeleteOutcome, {status: "deleted"}> => outcome.status === "deleted").map((outcome) => outcome.itemId));
        }
        return ok(outcomes);
    }

    private async readConditionalDeleteState(expected: CommonItem): Promise<{item: CommonItem; attrs: Record<string, string>; markdown: string} | null> {
        const attrs = parseAttrs(await this.kernel.request("getBlockAttrs", {id: expected.blockId}));
        const item = normalizeCommonItem({
            blockId: expected.blockId,
            libraryDocId: expected.libraryDocId,
            attrs,
        });
        if (!item) return null;
        const body = await this.readManagedPartKramdown(item);
        return body.ok ? {item, attrs, markdown: body.data} : null;
    }

    /** 清除来源引用（用户显式操作；空串删除自定义属性，条目本体不受影响） */
    async clearSource(itemId: string): Promise<Receipt<{item: CommonItem}>> {
        return this.withWriteLock(`item:${itemId}`, () => this.clearSourceUnlocked(itemId));
    }

    private async clearSourceUnlocked(itemId: string): Promise<Receipt<{item: CommonItem}>> {
        const got = await this.getItem(itemId);
        if (!got.ok) return {ok: false, reason: got.reason, message: got.message};
        try {
            await this.kernel.request("setBlockAttrs", {
                id: got.data.blockId,
                attrs: {[ATTR.srcDoc]: "", [ATTR.srcBlock]: ""},
            });
        } catch (err) {
            return toFailureReceipt(err);
        }
        this.invalidateIndex();
        this.notifyItemsChanged([itemId]);
        const refreshed = await this.getItem(itemId);
        return refreshed.ok ? ok({item: refreshed.data}) : {ok: false, reason: refreshed.reason, message: refreshed.message};
    }

    /** 恢复来源：把指定文档/块设为条目新来源（用户显式操作，非自动改写）。
     *  未提供 sourceBlockId 时显式清空旧块引用（防止残留指向旧位置的失效 src-block）。 */
    async relinkSource(itemId: string, source: {sourceDocId: string; sourceBlockId?: string}): Promise<Receipt<{item: CommonItem}>> {
        return this.withWriteLock(`item:${itemId}`, () => this.relinkSourceUnlocked(itemId, source));
    }

    private async relinkSourceUnlocked(itemId: string, source: {sourceDocId: string; sourceBlockId?: string}): Promise<Receipt<{item: CommonItem}>> {
        if (!isBlockId(source.sourceDocId)) return fail("invalid-input", "sourceDocId invalid");
        const got = await this.getItem(itemId);
        if (!got.ok) return {ok: false, reason: got.reason, message: got.message};
        const attrs: Record<string, string> = {
            [ATTR.srcDoc]: source.sourceDocId,
            // 显式置空：思源空串删属性语义；避免旧 src-block 残留指向错误位置
            [ATTR.srcBlock]: source.sourceBlockId && isBlockId(source.sourceBlockId) ? source.sourceBlockId : "",
            [ATTR.updated]: String(Date.now()),
        };
        if (got.data.itemType === "blockref" && source.sourceBlockId && isBlockId(source.sourceBlockId)) {
            attrs[ATTR.target] = source.sourceBlockId;
        }
        try {
            await this.kernel.request("setBlockAttrs", {id: got.data.blockId, attrs});
        } catch (err) {
            return toFailureReceipt(err);
        }
        this.invalidateIndex();
        this.notifyItemsChanged([itemId]);
        const refreshed = await this.getItem(itemId);
        return refreshed.ok ? ok({item: refreshed.data}) : {ok: false, reason: refreshed.reason, message: refreshed.message};
    }

    /**
     * 断链块智能重连候选探测：当来源块被删除或迁移产生新 ID 时，
     * 基于标题/别名/摘要在全库发起只读检索（零 SQL）并按模糊相似度排序返回前 5 个候选块。
     */
    async findRelinkCandidates(item: {id: string; title: string; alias?: string; summary?: string}): Promise<Receipt<RelinkCandidate[]>> {
        const cleanKeyword = (raw: string): string => raw
            .replace(/[`*_#>\[\]()]/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 48);
        const queryTitle = cleanKeyword(item.title || "");
        const queryAlias = cleanKeyword(item.alias || "");
        const querySummary = cleanKeyword((item.summary || "").slice(0, 32));
        const primaryQuery = queryTitle || queryAlias || querySummary;
        if (!primaryQuery) return ok([]);

        const candidates: RelinkCandidate[] = [];
        const seenBlockIds = new Set<string>();
        const libDocs = this.knownDocIds;

        const scoreText = (text: string, hPath: string): number => {
            const normCand = text.toLowerCase().trim();
            const normTarget = queryTitle.toLowerCase();
            if (!normTarget || !normCand) return 10;
            if (normCand === normTarget) return 100;
            if (normCand.startsWith(normTarget) || normTarget.startsWith(normCand)) return 82;
            if (normCand.includes(normTarget)) return 70;
            const docName = (hPath.split("/").pop() || "").toLowerCase();
            if (docName === normTarget) return 85;
            if (docName.includes(normTarget)) return 65;
            const fuzzy = fuzzyMatchHaystack(normCand.slice(0, 80), normTarget.slice(0, 32), 1);
            if (fuzzy.matched) return 55;
            const tokens = normTarget.split(/\s+/).filter(Boolean);
            let hits = 0;
            for (const tok of tokens) {
                if (normCand.includes(tok) || docName.includes(tok)) hits++;
            }
            return tokens.length > 0 ? Math.round((hits / tokens.length) * 50) + 15 : 15;
        };

        try {
            const raw = await this.kernel.request("fullTextSearchBlock", {
                query: primaryQuery,
                method: 0,
                orderBy: 7,
                page: 1,
                pageSize: 20,
            });
            const hits = parseFullTextSearch(raw);
            for (const hit of hits) {
                if (seenBlockIds.has(hit.id) || libDocs.has(hit.rootId)) continue;
                seenBlockIds.add(hit.id);
                const clean = hit.content
                    .replace(/<br\s*\/?>/gi, " ")
                    .replace(/<\/?(?:mark|span)\b[^>]*>/gi, "")
                    .trim();
                if (!clean) continue;
                const candTitle = clean.split("\n")[0]?.slice(0, 64) || hit.hPath.split("/").pop() || hit.id;
                candidates.push({
                    blockId: hit.id,
                    docId: hit.rootId,
                    hPath: hit.hPath || hit.rootId,
                    title: candTitle,
                    content: clean.slice(0, 140),
                    score: scoreText(clean, hit.hPath),
                });
            }
        } catch (err) {
            pushDiagError({source: "xiaolv-common.library", message: `断链重连块检索失败：${toErrorMessage(err)}`});
        }

        // 若块搜索无果，回退文档标题检索
        if (candidates.length === 0) {
            try {
                const docs = parseDocSearch(await this.kernel.request("searchDocs", {k: primaryQuery}));
                for (const d of docs) {
                    if (seenBlockIds.has(d.id) || libDocs.has(d.id)) continue;
                    seenBlockIds.add(d.id);
                    const candTitle = d.name || d.hPath.split("/").pop() || d.id;
                    candidates.push({
                        blockId: d.id,
                        docId: d.id,
                        hPath: d.hPath || candTitle,
                        title: candTitle,
                        content: d.hPath || candTitle,
                        score: scoreText(candTitle, d.hPath),
                    });
                }
            } catch (err) {
                pushDiagError({source: "xiaolv-common.library", message: `断链重连文档检索失败：${toErrorMessage(err)}`});
            }
        }

        candidates.sort((a, b) => b.score - a.score);
        return ok(candidates.slice(0, 5));
    }

    /**
     * 原地纳管思源库文档中用户直接手写/粘贴的未纳管块（不移动、不复制块，直接补齐 custom-xlc-* 属性）。
     * - 未指定 targetBlockIds 时扫描全部库文档顶层无 custom-xlc-id 块，自动跳过库文档首行 # 标题占位块；
     * - 指定 targetBlockIds 时仅纳管库文档中匹配该列表的块。
     */
    async adoptUnmanagedLibraryBlocks(targetBlockIds?: readonly string[]): Promise<Receipt<{adopted: number; items: CommonItem[]}>> {
        return this.withWriteLock("adopt-library-blocks", async () => {
            if (!this.config) return fail("invalid-input", "no library configured");
            const resolved = await this.resolveDocIds();
            if (resolved.docIds.length === 0) return fail("not-found", "no library document available");
            const targetSet = targetBlockIds && targetBlockIds.length > 0
                ? new Set(targetBlockIds.filter((id) => isBlockId(id)))
                : null;
            const adoptedItems: CommonItem[] = [];

            for (const docId of resolved.docIds) {
                let children;
                try {
                    children = parseChildBlocks(await this.kernel.request("getChildBlocks", {id: docId}));
                } catch (err) {
                    return toFailureReceipt(err);
                }
                if (children.length === 0) continue;
                let attrsByBlock: Record<string, Record<string, string>> = {};
                try {
                    attrsByBlock = parseBatchAttrs(await this.kernel.request("batchGetBlockAttrs", {
                        ids: children.map((c) => c.id),
                    }));
                } catch (err) {
                    return toFailureReceipt(err);
                }
                // 已被多块旧条目占用的从属块 ID 集合，不得误纳管为独立新条目
                const managedPartIds = new Set<string>();
                for (const child of children) {
                    const rawParts = attrsByBlock[child.id]?.[ATTR.parts];
                    if (typeof rawParts === "string" && rawParts.trim()) {
                        for (const p of rawParts.split(",").map((s) => s.trim()).filter(isBlockId)) {
                            managedPartIds.add(p);
                        }
                    }
                }

                for (let idx = 0; idx < children.length; idx++) {
                    const child = children[idx]!;
                    const existingAttrs = attrsByBlock[child.id] ?? {};
                    if (existingAttrs[ATTR.id] || managedPartIds.has(child.id)) continue;
                    if (targetSet && !targetSet.has(child.id)) continue;
                    // 全文自动纳管时跳过库文档顶部的首个一级标题占位块（createLibraryDoc 写入的 # 库名）
                    if (!targetSet && idx === 0 && child.type === "h") continue;

                    let kramdown = "";
                    try {
                        const body = parseKramdown(await this.kernel.request("getBlockKramdown", {id: child.id}));
                        kramdown = storedKramdownToBody(normalizeKramdownIal(body?.kramdown ?? "")).trim();
                    } catch {
                        continue;
                    }
                    if (!kramdown) continue;

                    const now = Date.now();
                    let logicalId = newLogicalId(now);
                    while (this.createdLogicalIds.has(logicalId) || this.index?.items.has(logicalId)) {
                        logicalId = newLogicalId(now + Math.floor(Math.random() * 1000));
                    }
                    const itemType = inferItemType(child.type, child.subtype ?? "", kramdown);
                    const parsedAnnotation = parseSnippetAnnotations(kramdown);
                    const title = (existingAttrs[ATTR.title] || parsedAnnotation.title || deriveTitle(kramdown, itemType, existingAttrs)).slice(0, LIMITS.title);
                    const nativeTags = itemType === "code" ? [] : extractKramdownNativeTags(kramdown);
                    const mergedTags = cleanTagList([...cleanTagList(existingAttrs[ATTR.tags]), ...nativeTags, ...parsedAnnotation.tags]);
                    const varCount = itemType === "code" ? 0 : countAskFields(kramdown);

                    const newAttrs: Record<string, string> = {
                        [ATTR.id]: logicalId,
                        [ATTR.type]: itemType,
                        [ATTR.title]: title,
                        [ATTR.created]: String(now),
                        [ATTR.updated]: String(now),
                        [ATTR.srcDoc]: docId,
                        [ATTR.srcBlock]: child.id,
                        [ATTR.srcType]: "manual",
                    };
                    if (mergedTags.length > 0) newAttrs[ATTR.tags] = mergedTags.join(",");
                    if (varCount > 0) newAttrs[ATTR.vars] = String(Math.min(varCount, LIMITS.maxAskFields));

                    try {
                        await this.kernel.request("setBlockAttrs", {id: child.id, attrs: newAttrs}, {maxRetries: 0});
                    } catch (err) {
                        return toFailureReceipt(err);
                    }
                    this.createdLogicalIds.add(logicalId);
                    const item = normalizeCommonItem({
                        blockId: child.id,
                        libraryDocId: docId,
                        attrs: {...existingAttrs, ...newAttrs},
                        blockType: child.type,
                        subtype: child.subtype,
                        kramdown,
                    });
                    if (item) adoptedItems.push(item);
                }
            }

            if (adoptedItems.length > 0) {
                this.invalidateIndex();
                await this.ensureIndex();
                this.notifyItemsChanged(adoptedItems.map((i) => i.id));
            }
            return ok({adopted: adoptedItems.length, items: adoptedItems});
        });
    }

    /**
     * 从条目关联的思源来源块（sourceBlockId / targetBlockId）拉取最新 Kramdown 正文并更新本条目。
     */
    async pullFromSourceBlock(itemId: string): Promise<Receipt<{item: CommonItem; markdown: string}>> {
        const got = await this.getItem(itemId);
        if (!got.ok) return {ok: false, reason: got.reason, message: got.message};
        const item = got.data;
        const sourceBlockId = item.source.sourceBlockId || item.targetBlockId;
        if (!isBlockId(sourceBlockId)) {
            return fail("invalid-input", "该条目未关联有效的思源来源块 ID");
        }
        try {
            const existMap = parseExistingMap(await this.kernel.request("checkBlocksExist", {ids: [sourceBlockId]}));
            if (existMap[sourceBlockId] === false) {
                return fail("not-found", "来源块在思源中已不存在");
            }
            const raw = parseKramdown(await this.kernel.request("getBlockKramdown", {id: sourceBlockId}));
            if (!raw || typeof raw.kramdown !== "string") {
                return fail("not-found", "无法读取思源来源块内容");
            }
            const markdown = storedKramdownToBody(normalizeKramdownIal(raw.kramdown)).trim();
            if (!markdown) {
                return fail("invalid-input", "思源来源块内容为空");
            }
            if (item.itemType === "blockref") {
                this.invalidateIndex();
                await this.ensureIndex();
                this.notifyItemsChanged([itemId]);
                return ok({item, markdown});
            }
            const nativeTags = item.itemType === "code" ? [] : extractKramdownNativeTags(markdown);
            const mergedTags = cleanTagList([...item.tags, ...nativeTags]);
            const updated = await this.updateItem(itemId, {
                markdown,
                tags: mergedTags,
            });
            if (!updated.ok) return {ok: false, reason: updated.reason, message: updated.message};
            return ok({item: updated.data.item, markdown});
        } catch (err) {
            return toFailureReceipt(err);
        }
    }

    /**
     * 将本条目当前正文回写至其关联的思源来源块（sourceBlockId / targetBlockId），并完整保留原块属性。
     */
    async pushToSourceBlock(itemId: string): Promise<Receipt<{sourceBlockId: string}>> {
        return this.withWriteLock(`push-source:${itemId}`, async () => {
            const got = await this.getItem(itemId);
            if (!got.ok) return {ok: false, reason: got.reason, message: got.message};
            const item = got.data;
            const sourceBlockId = item.source.sourceBlockId || item.targetBlockId;
            if (!isBlockId(sourceBlockId)) {
                return fail("invalid-input", "该条目未关联有效的思源来源块 ID");
            }
            const kd = await this.getStoredItemKramdown(item);
            if (!kd.ok) return {ok: false, reason: kd.reason, message: kd.message};
            try {
                const existMap = parseExistingMap(await this.kernel.request("checkBlocksExist", {ids: [sourceBlockId]}));
                if (existMap[sourceBlockId] === false) {
                    return fail("not-found", "来源块在思源中已不存在");
                }
                const oldSourceAttrs = parseAttrs(await this.kernel.request("getBlockAttrs", {id: sourceBlockId}));
                await assertBlockWritable(this.kernel, sourceBlockId, "回写来源块");
                await this.kernel.request("updateBlock", {
                    id: sourceBlockId,
                    dataType: "markdown",
                    data: toItemStorageMarkdown(kd.data),
                });
                const restorable = restorableAttrs(oldSourceAttrs);
                if (Object.keys(restorable).length > 0) {
                    await this.kernel.request("setBlockAttrs", {
                        id: sourceBlockId,
                        attrs: restorable,
                    });
                }
                this.notifyItemsChanged([itemId]);
                return ok({sourceBlockId});
            } catch (err) {
                return toFailureReceipt(err);
            }
        });
    }
}
