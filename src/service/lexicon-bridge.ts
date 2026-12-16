// 个人词库 · Batch 2 桥接层
// 把 Line A+B 的契约/写入器、Line C 的导出器、Line D 的 AI 服务与 Line E 的 UI 接在一起。
// 本文件只做编排：读取绑定文档、映射 UI 数据、生成差异/写入计划、调用导出；不直接改思源原文。
import type {IKernelClient} from "../kernel/client";
import {isBlockId} from "../model/item";
import type {LexiconItem, LexiconDraft} from "../model/lexicon-contract";
import {
    buildLexiconCategory,
    buildLexiconItems,
    buildLexiconSectionMarkdown,
    parseLexiconCategory,
    parseLexiconAliases,
    stripShortcodePrefix,
} from "../model/lexicon-contract";
import {createLexiconWriter, LexiconWriter, type LexiconMetaPatch as WriterMetaPatch, type LexiconMetaPlan} from "../model/lexicon-writer";
import type {LibraryService} from "./library";
import {exportLexicon, entryFingerprint, selectExportEntries, type LexiconExportEntry, type LexiconExportOptions, type LexiconExportTarget} from "./lexicon-export";
import {LexiconAiError, LexiconAiService, type LexiconAiCandidate, type LexiconAiSettings} from "./lexicon-ai";
import {
    AiUnavailableError,
    assertCommonAiDestinationAllowed,
    isAiPolicyBlockedError,
    requestCommonAiCompletion,
} from "./ai";
import {assertNotebookWritable} from "./encrypted-notebook";
import {toErrorMessage} from "../model/errors";
import {formatLexiconDocPath} from "../model/lexicon-path";
import {findLexiconDuplicate} from "../model/lexicon-contract";
import type {
    LexiconEntry,
    LexiconExportResult,
    LexiconMetaDiff,
    LexiconMetaDiffRow,
    LexiconMetaPatch,
    LexiconWriteResult,
} from "../ui/lexicon-types";

export interface LexiconBridgeDeps {
    kernel: IKernelClient;
    library: LibraryService;
    getDocId: () => string | undefined;
    setDocId: (docId: string | undefined) => void;
    persist: () => void;
    getUsage?: (logicalId: string) => number;
    getActiveDocId?: () => string | undefined;
    getBaseline?: () => {exportedAt: string; fingerprints: Record<string, string>} | undefined;
    setBaseline?: (baseline: {exportedAt: string; fingerprints: Record<string, string>}) => void;
    openDoc?: (docId: string, blockId?: string) => boolean;
    notify?: (kind: "info" | "error", message: string) => void;
    now?: () => number;
}

export interface LexiconBindResult {
    ok: boolean;
    docId?: string;
    message?: string;
}

const BIND_RETRY_DELAY_MS = 120;
const BIND_RETRY_COUNT = 3;
const waitForBindRetry = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, BIND_RETRY_DELAY_MS));
const CREATE_RETRY_DELAY_MS = 200;
const CREATE_RETRY_COUNT = 3;
const waitForCreateRetry = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, CREATE_RETRY_DELAY_MS));
const ECOSYSTEM_NOTEBOOK_NAME = "小驴生态";
const normalizeNotebookName = (name: unknown): string =>
    String(name ?? "").replace(/[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").trim();

const TEMPLATE_TERM: LexiconDraft = {
    kind: "term",
    title: "工作复盘",
    shortcode: "gzfp",
    aliases: ["复盘", "GZFP"],
    category: "词库/词条/工作方法",
    tags: ["术语", "工作"],
    body: "对阶段目标、关键推进和后续改进做一次结构化梳理。",
    status: "approved",
};

const TEMPLATE_PHRASE: LexiconDraft = {
    kind: "phrase",
    title: "会议纪要开头",
    shortcode: "hyjy",
    aliases: ["会议模板"],
    category: "词库/短语/会议",
    tags: ["常用语"],
    body: "会议主题：\n时间：\n参会人：\n结论与待办：",
    status: "approved",
};

function formatDate(value: number | undefined): string {
    if (!value || !Number.isFinite(value)) return "未知";
    try {
        return new Date(value).toLocaleDateString(undefined, {year: "numeric", month: "2-digit", day: "2-digit"});
    } catch {
        return "未知";
    }
}

function toUiEntry(item: LexiconItem, usage: number): LexiconEntry {
    return {
        id: item.logicalId,
        kind: item.kind,
        title: item.title,
        shortcode: stripShortcodePrefix(item.shortcode),
        alias: item.aliases.join(", "),
        category: item.subcategory || "未分类",
        tags: [...item.tags],
        status: item.status === "pending" ? "pending" : "approved",
        usageCount: usage,
        updatedLabel: formatDate(item.updatedAt),
        updatedAt: item.updatedAt,
        sourceLabel: "个人词库",
        bodyPreview: item.bodyMarkdown,
        blockId: item.headingBlockId,
    };
}

function composeCategory(kind: "term" | "phrase", raw: string | undefined): string | undefined {
    const value = String(raw ?? "").trim();
    if (!value) return undefined;
    if (parseLexiconCategory(value)) return value;
    return buildLexiconCategory(kind, value);
}

/** 元信息编辑专用：空串/“未分类”表示回到根分类，不能把展示占位符写成真实子分类。 */
function resolveMetaCategory(kind: "term" | "phrase", raw: string | undefined): string {
    const value = String(raw ?? "").trim();
    if (!value || value === "未分类") return buildLexiconCategory(kind);
    if (parseLexiconCategory(value)) return value;
    return buildLexiconCategory(kind, value);
}

function readErrorText(err: unknown): string {
    const message = toErrorMessage(err);
    return /snapshot incomplete|getBlockKramdown/i.test(message)
        ? "词库读取不完整，请稍后重试。"
        : message;
}

function reasonText(reason: string | undefined): string {
    switch (reason) {
        case "stale":
            return "文档已更新，请刷新后重试。";
        case "no-meta-line":
            return "这条缺少元信息行，请在思源中补一行后再试。";
        case "invalid-category":
            return "分类与资产类型不匹配。";
        case "shortcode-in-title":
            return "简码写在标题里，需要到思源中修改。";
        case "heading-not-found":
            return "找不到对应的标题块，请刷新后重试。";
        case "not-lexicon-item":
            return "这个条目不在词库分类下。";
        case "duplicate":
        case "duplicate-in-batch":
            return "标题或别名已在词库中，已跳过。";
        case "batch-limit":
            return "单次最多新增 50 条，请分批处理。";
        case "doc-mismatch":
            return "词库文档不匹配，已拒绝写入。";
        case "meta-changed":
            return "元信息行已被改动，请刷新后重试。";
        case "meta-block-missing":
            return "找不到元信息块，请刷新后重试。";
        case "unchanged":
            return "没有需要写入的变化。";
        default:
            return "写入未完成，请重试。";
    }
}

export class LexiconBridge {
    private writer: LexiconWriter | null = null;
    private writerDocId = "";
    private items: LexiconItem[] = [];
    private entries: LexiconEntry[] = [];
    private lastError = "";
    private bound = false;
    private loadedDocId = "";
    private docPath = "";
    private docPathDocId = "";
    private readonly metaPlans = new Map<string, {plan: LexiconMetaPlan; entryId: string}>();
    /** 每次导出的基线作用域：只包含真正进入本次输出的条目，避免把未导出的条目盖章为“已同步”。 */
    private readonly exportScopes = new WeakMap<LexiconExportResult, {fingerprints: Record<string, string>}>();

    constructor(private readonly deps: LexiconBridgeDeps) {}

    get docId(): string {
        return String(this.deps.getDocId?.() ?? "").trim();
    }

    isBound(): boolean {
        return this.bound && isBlockId(this.docId);
    }

    getEntries(): readonly LexiconEntry[] {
        return this.entries;
    }

    /** 使用计数变化后刷新 UI 投影，不重新读取文档。 */
    refreshUsage(): void {
        this.entries = this.items.map((item) => toUiEntry(item, this.deps.getUsage?.(item.logicalId) ?? 0));
    }

    getLastError(): string {
        return this.lastError;
    }

    getItems(): readonly LexiconItem[] {
        return this.items;
    }

    getDocPath(): Promise<string> {
        const docId = this.docId;
        if (!isBlockId(docId)) return Promise.resolve("");
        return this.deps.library.getDocPath(docId);
    }

    /** 绑定文档的最近一次 HPath，供词库头部显示当前位置。 */
    getDocPathLabel(): string {
        return formatLexiconDocPath(this.docPath);
    }

    openDoc(blockId?: string): boolean {
        const docId = this.docId;
        if (!isBlockId(docId)) return false;
        return this.deps.openDoc?.(docId, blockId) ?? false;
    }

    /** 读取绑定文档并刷新 UI 投影；失败时保留上一份缓存，只在 getLastError 中报告。 */
    async refresh(): Promise<void> {
        this.lastError = "";
        const docId = this.docId;
        if (!isBlockId(docId)) {
            this.writer = null;
            this.writerDocId = "";
            this.docPath = "";
            this.docPathDocId = "";
            this.items = [];
            this.entries = [];
            this.bound = false;
            this.loadedDocId = "";
            return;
        }
        if (this.docPathDocId !== docId) {
            this.docPath = await this.deps.library.getDocPath(docId).catch(() => "");
            this.docPathDocId = docId;
        }
        try {
            const writer = this.ensureWriter(docId);
            const snapshot = await writer.readDisplaySnapshot();
            this.items = buildLexiconItems(snapshot.sections);
            this.entries = this.items.map((item) => toUiEntry(item, this.deps.getUsage?.(item.logicalId) ?? 0));
            this.bound = true;
            this.loadedDocId = docId;
        } catch (err) {
            // 同一文档的瞬时失败保留 last-good 投影与绑定状态，只在 lastError 报告以便 UI 提供重试；
            // 从未成功读取或切换了文档时才保持空白，避免把旧文档数据错当新文档。
            this.lastError = toErrorMessage(err);
            if (this.loadedDocId !== docId) {
                this.bound = false;
                this.items = [];
                this.entries = [];
            }
        }
    }

    async bindDoc(docId: string): Promise<LexiconBindResult> {
        const id = String(docId ?? "").trim();
        if (!isBlockId(id)) return {ok: false, message: "请选择一个有效的思源文档。"};
        const path = await this.deps.library.getDocPath(id);
        if (!path) return {ok: false, message: "没有找到这个文档，请重新选择。"};
        this.docPath = path;
        this.docPathDocId = id;
        this.deps.setDocId(id);
        this.deps.persist();
        this.writer = null;
        this.writerDocId = "";
        await this.refresh();
        // 刚创建/追加的文档，内核索引可能还没就绪；短暂重试后再判定失败，避免首击空态按钮看似无响应。
        for (let attempt = 0; attempt < BIND_RETRY_COUNT && !this.isBound(); attempt += 1) {
            await waitForBindRetry();
            await this.refresh();
        }
        if (!this.isBound()) return {ok: false, docId: id, message: this.lastError || "绑定后无法读取文档。"};
        this.deps.notify?.("info", `已绑定个人词库：${path}`);
        return {ok: true, docId: id, message: path};
    }

    async bindCurrentDoc(): Promise<LexiconBindResult> {
        const active = this.deps.getActiveDocId?.();
        if (!active || !isBlockId(active)) return {ok: false, message: "当前没有打开的思源文档。"};
        return this.bindDoc(active);
    }

    async unbind(): Promise<void> {
        this.deps.setDocId(undefined);
        this.deps.persist();
        this.writer = null;
        this.writerDocId = "";
        this.docPath = "";
        this.docPathDocId = "";
        this.items = [];
        this.entries = [];
        this.bound = false;
        this.loadedDocId = "";
        this.lastError = "";
    }

    /**
     * 新建独立《个人词库》文档：优先复用名为「小驴个人词库」的笔记本，否则创建；
     * 文档写入模板后立即绑定。只调用 LibraryService，不直接碰其他文档。
     *
     * 内核刚启动时 createNotebook 可能瞬时失败；每次重试前先重新列出笔记本，
     * 已存在同名笔记本时不再创建，避免重复建库。
     */
    async createDefaultDoc(): Promise<LexiconBindResult> {
        let lastMessage = "";
        for (let attempt = 0; attempt <= CREATE_RETRY_COUNT; attempt += 1) {
            if (attempt > 0) await waitForCreateRetry();
            const result = await this.createDefaultDocOnce();
            if (result.ok) return result;
            lastMessage = result.message || lastMessage;
            // 文档已经建出来（只差模板或绑定）时不再重复创建，直接返回真实失败。
            if (result.docId) return result;
        }
        return {ok: false, message: lastMessage || "新建个人词库失败。"};
    }

    private async createDefaultDocOnce(): Promise<LexiconBindResult> {
        try {
            // 已有绑定优先：只要文档仍可读，绝不新建第二份。
            const boundId = String(this.deps.getDocId?.() ?? "").trim();
            if (isBlockId(boundId)) {
                const boundPath = await this.deps.library.getDocPath(boundId);
                if (boundPath) {
                    const bound = await this.bindDoc(boundId);
                    return bound.ok
                        ? {ok: true, docId: boundId, message: `已使用现有《个人词库》：${formatLexiconDocPath(boundPath)}`}
                        : bound;
                }
                // 绑定仍存在但路径暂时读不到：绝不因此新建第二份词库。
                return {ok: false, message: "现有词库暂时不可读，请稍后重试；如确认已删除，请在设置中重新绑定。"};
            }
            const notebooks = await this.deps.library.listNotebooks();
            if (!notebooks.ok) return {ok: false, message: notebooks.message || "无法读取笔记本列表。"};
            const ecosystem = notebooks.data.find((nb) => normalizeNotebookName(nb.name) === ECOSYSTEM_NOTEBOOK_NAME);
            let notebookId = "";
            let docId = "";
            let createdDoc = false;
            if (ecosystem) {
                // 生态本存在：只在其根目录复用/新建《个人词库》，不再建独立库。
                notebookId = ecosystem.id;
                docId = await this.findPersonalLexiconDoc(notebookId);
                if (!docId) {
                    await assertNotebookWritable(this.deps.kernel, notebookId, "新建个人词库文档");
                    const created = await this.deps.library.createLibraryDoc(notebookId, "个人词库", {seedInitialDoc: false});
                    if (!created.ok) return {ok: false, message: created.message || "在「🐴 小驴生态」中新建个人词库失败。"};
                    docId = created.data.docId;
                    createdDoc = true;
                }
            } else {
                // 生态本不存在才回退旧独立库，并在提示里引导用户建生态本。
                notebookId = notebooks.data.find((nb) => normalizeNotebookName(nb.name) === "小驴个人词库")?.id ?? "";
                if (!notebookId) {
                    const created = await this.deps.library.createIndependentLibrary("小驴个人词库", "个人词库", {seedInitialDoc: false});
                    if (!created.ok) return {ok: false, message: created.message || "新建个人词库失败。"};
                    notebookId = created.data.notebookId;
                    docId = created.data.docId;
                    createdDoc = true;
                } else {
                    docId = await this.findPersonalLexiconDoc(notebookId);
                    if (!docId) {
                        await assertNotebookWritable(this.deps.kernel, notebookId, "新建个人词库文档");
                        const created = await this.deps.library.createLibraryDoc(notebookId, "个人词库", {seedInitialDoc: false});
                        if (!created.ok) return {ok: false, message: created.message || "新建个人词库失败。"};
                        docId = created.data.docId;
                        createdDoc = true;
                    }
                }
            }
            const fallbackHint = ecosystem ? "" : " 当前未找到「🐴 小驴生态」笔记本，建议新建后再使用。";
            if (!createdDoc) {
                const bound = await this.bindDoc(docId);
                return bound.ok ? {ok: true, docId, message: `已绑定《个人词库》。${fallbackHint}`.trim()} : bound;
            }
            const template = [
                "> 这是「小驴常用 · 个人词库」的唯一真源；小驴常用只读索引，正文仍在这里编辑。",
                "",
                "## 词条怎么写",
                "分类填 `词库/词条/你的分类`，标题即规范写法，简码放在标题末尾（如 `:gzfp`）。",
                "",
                "## 短语怎么写",
                "分类填 `词库/短语/你的场景`，正文就是实际要插入的话术。",
                "",
                buildLexiconSectionMarkdown(TEMPLATE_TERM),
                "",
                buildLexiconSectionMarkdown(TEMPLATE_PHRASE),
                "",
            ].join("\n");
            const appended = await this.deps.library.appendToDoc(template, docId);
            const bound = await this.bindDoc(docId);
            if (!bound.ok) return bound;
            if (!appended) return {ok: false, docId, message: "文档已创建但模板写入失败，请打开文档补充示例。"};
            return {
                ok: true,
                docId,
                message: ecosystem
                    ? "已在「🐴 小驴生态」创建并绑定《个人词库》。"
                    : "已创建并绑定《个人词库》。建议新建「🐴 小驴生态」笔记本后再使用。",
            };
        } catch (err) {
            return {ok: false, message: toErrorMessage(err)};
        }
    }

    /** 在笔记本中查找既有《个人词库》/《小驴个人词库》，避免重试时重复建文档。 */
    private async findPersonalLexiconDoc(notebookId: string): Promise<string> {
        try {
            const docs = await this.deps.library.listNotebookDocs(notebookId);
            if (!docs.ok) return "";
            const names = new Set(["个人词库", "小驴个人词库"]);
            const matched = docs.data.find((doc) => names.has(doc.name.replace(/\.sy$/i, "").trim()));
            return matched?.id ?? "";
        } catch {
            return "";
        }
    }

    async previewMetaEdit(entry: LexiconEntry, patch: LexiconMetaPatch): Promise<LexiconMetaDiff> {
        const writer = this.ensureWriterOrThrow();
        if (!entry.blockId) throw new Error("缺少标题块，无法定位条目。");
        const writerPatch: WriterMetaPatch = {
            headingBlockId: entry.blockId,
            ...(entry.updatedAt ? {expectedUpdated: entry.updatedAt} : {}),
            ...(patch.shortcode !== undefined ? {shortcode: patch.shortcode} : {}),
            ...(patch.alias !== undefined ? {aliases: parseLexiconAliases(patch.alias)} : {}),
            ...(patch.category !== undefined ? {category: resolveMetaCategory(entry.kind, patch.category)} : {}),
            ...(patch.tags !== undefined ? {tags: [...patch.tags]} : {}),
        };
        const preview = await writer.previewMeta([writerPatch]).catch((err: unknown) => {
            throw new Error(readErrorText(err));
        });
        if (!preview.ok || !preview.plan) {
            const issue = preview.conflicts[0] || preview.skipped[0];
            throw new Error(reasonText(issue?.reason));
        }
        const skipped = preview.skipped[0];
        if (skipped && preview.changes.length === 0 && skipped.reason !== "unchanged") {
            // 不能在写入器已跳过时只凭本地字段拼出“确认改动”假差异（否则确认后会静默不写入）。
            throw new Error(reasonText(skipped.reason));
        }
        const token = preview.plan.batchId;
        this.metaPlans.set(token, {plan: preview.plan, entryId: entry.id});
        const rows: LexiconMetaDiffRow[] = [];
        const add = (field: LexiconMetaDiffRow["field"], before: string, after: string): void => {
            if (before !== after) rows.push({field, before, after});
        };
        add("简码", entry.shortcode || "", patch.shortcode ?? entry.shortcode ?? "");
        add("别名", entry.alias || "", patch.alias ?? entry.alias ?? "");
        const beforeCategory = entry.category || "未分类";
        const afterCategory = patch.category === undefined
            ? beforeCategory
            : (parseLexiconCategory(resolveMetaCategory(entry.kind, patch.category))?.subcategory || "未分类");
        add("分类", beforeCategory, afterCategory);
        add("标签", (entry.tags || []).join(", "), (patch.tags ?? entry.tags ?? []).join(", "));
        return {
            token,
            rows,
            targetLabel: `将更新《个人词库》中「${entry.title}」的元信息行`,
        };
    }

    async applyMetaEdit(entry: LexiconEntry, _patch: LexiconMetaPatch, token: string): Promise<LexiconWriteResult> {
        const stored = this.metaPlans.get(token);
        if (!stored || stored.entryId !== entry.id) return {ok: false, code: "conflict", message: "差异预览已失效，请重新预览。"};
        try {
            const result = await this.ensureWriterOrThrow().updateMeta(stored.plan);
            this.metaPlans.delete(token);
            if (!result.ok) {
                return {
                    ok: false,
                    code: result.status === "stale" ? "conflict" : "failed",
                    message: reasonText(result.reason),
                };
            }
            await this.refresh();
            return {ok: true, code: "updated", message: "已更新元信息。"};
        } catch (err) {
            return {ok: false, code: "failed", message: readErrorText(err)};
        }
    }

    dedupeCandidate(candidate: {title: string; aliases?: string[]}): {status: "new" | "existing" | "alias"; existingTitle?: string} {
        const duplicate = findLexiconDuplicate(
            {title: candidate.title, aliases: candidate.aliases ?? []},
            this.items,
        );
        if (!duplicate) return {status: "new"};
        return {
            status: duplicate.field === "title" ? "existing" : "alias",
            existingTitle: duplicate.item.title,
        };
    }

    async addCandidates(candidates: readonly LexiconAiCandidate[]): Promise<{ok: boolean; added: number; skipped: number; message?: string}> {
        const drafts: LexiconDraft[] = candidates.map((candidate) => ({
            title: candidate.text,
            kind: candidate.kind,
            body: candidate.body.trim() || "（待补充一句话释义）",
            shortcode: candidate.shortcode,
            aliases: candidate.aliases,
            category: composeCategory(candidate.kind, candidate.category),
            tags: candidate.tags,
            status: "approved",
        }));
        return this.addDrafts(drafts);
    }

    /** 批量导入预览：只读，不写入。 */
    async previewDrafts(drafts: readonly LexiconDraft[]): Promise<{ok: boolean; additions: readonly LexiconDraft[]; skipped: Array<{title: string; reason: string}>; conflicts: Array<{title: string; reason: string}>; message?: string}> {
        try {
            const writer = this.ensureWriterOrThrow();
            const preview = await writer.previewAdd(drafts);
            const first = preview.conflicts[0] || preview.skipped[0];
            return {
                ok: preview.ok,
                additions: preview.additions,
                skipped: preview.skipped.map((item) => ({title: item.title, reason: item.reason})),
                conflicts: preview.conflicts.map((item) => ({title: item.title, reason: item.reason})),
                message: first ? reasonText(first.reason) : undefined,
            };
        } catch (err) {
            return {ok: false, additions: [], skipped: [], conflicts: [], message: readErrorText(err)};
        }
    }

    /** 手动新建/批量导入共用：只追加，失败不落盘。 */
    async addDrafts(drafts: readonly LexiconDraft[]): Promise<{ok: boolean; added: number; skipped: number; message?: string}> {
        if (drafts.length === 0) return {ok: true, added: 0, skipped: 0};
        try {
            const writer = this.ensureWriterOrThrow();
            const preview = await writer.previewAdd(drafts);
            if (!preview.ok || !preview.plan) {
                const issue = preview.conflicts[0] || preview.skipped[0];
                return {ok: false, added: 0, skipped: preview.skipped.length, message: reasonText(issue?.reason)};
            }
            if (preview.additions.length === 0) {
                return {ok: false, added: 0, skipped: preview.skipped.length, message: reasonText(preview.skipped[0]?.reason)};
            }
            const result = await writer.append(preview.plan);
            if (!result.ok) return {ok: false, added: result.added.length, skipped: result.skipped.length, message: reasonText(result.reason)};
            await this.refresh();
            return {ok: true, added: result.added.length, skipped: result.skipped.length};
        } catch (err) {
            return {ok: false, added: 0, skipped: 0, message: readErrorText(err)};
        }
    }

    buildExport(target: LexiconExportTarget, options: {includePhrases: boolean; baseline?: {exportedAt: string; fingerprints: Record<string, string>}; entryIds?: readonly string[]; shortcodeStrategy?: "keep" | "skip" | "title"}): LexiconExportResult {
        const allowed = options.entryIds ? new Set(options.entryIds) : null;
        const sourceItems = allowed ? this.items.filter((item) => allowed.has(item.logicalId)) : this.items;
        const entries: LexiconExportEntry[] = sourceItems.map((item) => {
            let code = stripShortcodePrefix(item.shortcode);
            if (!code && options.shortcodeStrategy === "title") {
                code = item.title.replace(/\s+/g, "").slice(0, 16);
            }
            return {
                id: item.logicalId,
                kind: item.kind,
                title: item.title,
                body: item.bodyMarkdown,
                code,
                aliases: [...item.aliases],
                category: item.category,
                tags: [...item.tags],
                usage: this.deps.getUsage?.(item.logicalId) ?? 0,
                status: item.status,
                updatedAt: item.updatedAt,
            };
        }).filter((entry) => options.shortcodeStrategy !== "skip" || Boolean(entry.code));
        const exportOptions: LexiconExportOptions = {
            includePhrases: options.includePhrases,
            ...(options.baseline || (target === "delta" && this.deps.getBaseline?.())
                ? {baseline: options.baseline ?? this.deps.getBaseline?.()}
                : {}),
        };
        const skippedByShortcode = options.shortcodeStrategy === "skip"
            ? sourceItems.filter((item) => !stripShortcodePrefix(item.shortcode)).length
            : 0;
        // 基线与导出必须同口径：用 exporter 相同的筛选（排除待审核/空正文/不导短语），
        // 且 code 已由 stripShortcodePrefix 归一；不能拿原始 item.shortcode 另算一份指纹。
        const exportable = selectExportEntries(entries, {includePhrases: options.includePhrases});
        const output = exportLexicon(target, entries, exportOptions);
        this.exportScopes.set(output, {
            fingerprints: Object.fromEntries(exportable.map((entry) => [entry.id, entryFingerprint(entry)])),
        });
        if (skippedByShortcode > 0) output.skippedCount = (output.skippedCount ?? 0) + skippedByShortcode;
        return output;
    }

    recordExportBaseline(output: LexiconExportResult): void {
        if (output.target !== "delta") return;
        const scope = this.exportScopes.get(output);
        if (!scope) return;
        this.deps.setBaseline?.({
            exportedAt: new Date().toISOString(),
            // 整体替换而非合并：本次未进入作用域的条目保持“未同步”，下次增量仍会被列出。
            fingerprints: {...scope.fingerprints},
        });
        this.deps.persist?.();
    }

    private ensureWriter(docId: string): LexiconWriter {
        if (!this.writer || this.writerDocId !== docId) {
            this.writer = createLexiconWriter({kernel: this.deps.kernel, boundDocId: docId, headingLevel: 2});
            this.writerDocId = docId;
        }
        return this.writer;
    }

    private ensureWriterOrThrow(): LexiconWriter {
        const docId = this.docId;
        if (!isBlockId(docId)) throw new Error("尚未绑定《个人词库》文档。");
        return this.ensureWriter(docId);
    }
}

/** 把统一 AI 补全错误映射为词库自己的错误分类（保留可展示原因，绝不把离线草稿当成功）。 */
export function toLexiconAiError(err: unknown): LexiconAiError {
    if (err instanceof LexiconAiError) return err;
    if (isAiPolicyBlockedError(err)) {
        return new LexiconAiError("blocked", err instanceof Error ? err.message : undefined);
    }
    if (err instanceof AiUnavailableError) {
        switch (err.reason) {
            case "disabled":
                return new LexiconAiError("disabled", err.message);
            case "content-not-allowed":
                return new LexiconAiError("content-not-allowed", err.message);
            case "content-too-long":
                return new LexiconAiError("content-too-long", err.message);
            case "empty-response":
                return new LexiconAiError("empty-response", err.message);
            case "parse":
                return new LexiconAiError("parse", err.message);
            case "cancelled":
                return new LexiconAiError("cancelled", err.message);
            default:
                return new LexiconAiError("transport", err.message);
        }
    }
    return new LexiconAiError("transport", err instanceof Error ? err.message : undefined);
}

/**
 * 词库 AI 服务：与正文 AI 共用唯一出网口 requestCommonAiCompletion，
 * 因而同样遵守 ADR-0169 去向门禁、aiSiyuanOnly 与本机 Ollama 回退；
 * 不再绕行 lvAi.chat，也不在词库侧另起一套通道判断。
 */
export function createLexiconAiService(settings: LexiconAiSettings): LexiconAiService {
    return new LexiconAiService(
        settings,
        async (prompt, signal) => {
            try {
                return await requestCommonAiCompletion({
                    messages: [{role: "user", content: prompt}],
                    signal,
                    taskType: "lexicon-candidates",
                });
            } catch (err) {
                throw toLexiconAiError(err);
            }
        },
        () => assertCommonAiDestinationAllowed(),
    );
}
