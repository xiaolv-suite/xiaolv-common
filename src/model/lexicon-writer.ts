// 个人词库受控写入器：只写明确绑定的《个人词库》文档，只做「追加小节」与「改写元信息行」。
// 正文、标题、删除始终归思源；写入前必须预览 + 指纹校验；批次重试按 batchId 幂等。
import {LIMITS} from "../constants";
import {
    IKernelClient,
    parseBatchAttrs,
    parseBatchKramdowns,
    parseChildBlocks,
    parseKramdown,
} from "../kernel/client";
import {calculateChecksum} from "./checksum";
import {toErrorMessage} from "./errors";
import {assertBlockWritable} from "../service/encrypted-notebook";
import {
    DocSectionInputBlock,
    DocSectionSnippet,
    groupDocumentSections,
    parseBlockUpdatedAt,
    parseDocSectionHeading,
    parseDocSectionMetaBlock,
} from "./doc-sections";
import {
    buildLexiconItem,
    buildLexiconItems,
    buildLexiconMetaLine,
    buildLexiconSectionMarkdown,
    hasPendingMarker,
    LexiconAssetKind,
    LexiconDraft,
    LexiconItem,
    LEXICON_MAX_BATCH_ADD,
    normalizeLexiconDraft,
    normalizeLexiconKey,
    parseLexiconAliases,
    parseLexiconCategory,
} from "./lexicon-contract";
import {guardEmbedLines, normalizeKramdownIal, storedKramdownToBody} from "./kramdown";
import {cleanShortcode, cleanTagList} from "./item";

export type LexiconKernelRequester = Pick<IKernelClient, "request">;

export interface LexiconWriterOptions {
    kernel: LexiconKernelRequester;
    /** 唯一允许写入的《个人词库》文档 ID。 */
    boundDocId: string;
    headingLevel?: 2 | 3;
    maxBatch?: number;
    now?: () => number;
}

export interface LexiconDocSnapshot {
    docId: string;
    blocks: DocSectionInputBlock[];
    sections: DocSectionSnippet[];
    fingerprint: string;
    updatedByBlockId: Record<string, string>;
}

/** 只读展示快照：省去逐块 kramdown 转换，仅用于 UI 投影（写入仍必须走 readSnapshot）。 */
export interface LexiconDisplaySnapshot {
    docId: string;
    sections: DocSectionSnippet[];
}

/** 大文档逐块 kramdown 转换很慢：分批并发取回，避免整批请求触发 8s 超时与重试雪崩。 */
const KRAMDOWN_CHUNK_SIZE = 100;
const KRAMDOWN_CONCURRENCY = 8;
const KRAMDOWN_BATCH_TIMEOUT_MS = 30_000;

export interface LexiconWriteIssue {
    title: string;
    kind?: LexiconAssetKind;
    reason: string;
    existingId?: string;
}

export interface LexiconAddPreview {
    ok: boolean;
    docId: string;
    batchId: string;
    fingerprint: string;
    additions: LexiconDraft[];
    skipped: LexiconWriteIssue[];
    conflicts: LexiconWriteIssue[];
    plan?: LexiconAppendPlan;
    reason?: string;
}

export interface LexiconAppendPlan {
    docId: string;
    batchId: string;
    fingerprint: string;
    entries: LexiconDraft[];
}

export interface LexiconAppendResult {
    ok: boolean;
    status: "appended" | "replayed" | "stale" | "rejected" | "partial";
    added: Array<{title: string; kind: LexiconAssetKind; blockId: string}>;
    skipped: LexiconWriteIssue[];
    conflicts: LexiconWriteIssue[];
    reason?: string;
}

export interface LexiconMetaPatch {
    headingBlockId: string;
    expectedUpdated?: string | number;
    shortcode?: string;
    aliases?: string[];
    category?: string;
    tags?: string[];
    status?: "approved" | "pending";
}

export interface LexiconMetaChange {
    headingBlockId: string;
    metaBlockId: string;
    before: string;
    after: string;
    expectedUpdated: string;
}

export interface LexiconMetaPreview {
    ok: boolean;
    docId: string;
    batchId: string;
    fingerprint: string;
    changes: LexiconMetaChange[];
    skipped: LexiconWriteIssue[];
    conflicts: LexiconWriteIssue[];
    plan?: LexiconMetaPlan;
    reason?: string;
}

export interface LexiconMetaPlan {
    docId: string;
    batchId: string;
    fingerprint: string;
    changes: LexiconMetaChange[];
}

export interface LexiconMetaResult {
    ok: boolean;
    status: "updated" | "replayed" | "stale" | "rejected" | "partial";
    updated: string[];
    skipped: LexiconWriteIssue[];
    conflicts: LexiconWriteIssue[];
    reason?: string;
}

let batchCounter = 0;

function nextBatchId(now: number): string {
    batchCounter = (batchCounter + 1) % 1_000_000;
    return `xlc-lex-${now.toString(36)}-${batchCounter.toString(36)}`;
}

function issue(title: string, reason: string, kind?: LexiconAssetKind, existingId?: string): LexiconWriteIssue {
    return {title, reason, ...(kind ? {kind} : {}), ...(existingId ? {existingId} : {})};
}

function normalizeUpdated(value: string | number | undefined): string {
    return value === undefined || value === null ? "" : String(value).trim();
}

function isSameUpdated(expected: string | number | undefined, actual: string | number | undefined): boolean {
    const left = normalizeUpdated(expected);
    if (!left) return true;
    const right = normalizeUpdated(actual);
    if (left === right) return true;
    const leftAt = parseBlockUpdatedAt(left);
    const rightAt = parseBlockUpdatedAt(right);
    return leftAt > 0 && leftAt === rightAt;
}

function extractInsertedBlockId(response: unknown): string {
    if (typeof response === "string" && response) return response;
    if (Array.isArray(response)) {
        for (const group of response) {
            const ops = (group as {doOperations?: unknown})?.doOperations;
            if (!Array.isArray(ops)) continue;
            for (const op of ops) {
                const record = op as {action?: unknown; id?: unknown};
                if (record.action === "insert" && typeof record.id === "string" && record.id) return record.id;
            }
        }
    }
    const direct = (response as {id?: unknown})?.id;
    return typeof direct === "string" ? direct : "";
}

function rawBody(kramdown: string): string {
    return storedKramdownToBody(normalizeKramdownIal(kramdown || "")).trim();
}

/** 个人词库写入器；实例绑定一个文档 ID，所有越界写入直接拒绝。 */
export class LexiconWriter {
    private readonly kernel: LexiconKernelRequester;
    private readonly boundDocId: string;
    private readonly headingLevel: 2 | 3;
    private readonly maxBatch: number;
    private readonly now: () => number;
    private readonly appendReceipts = new Map<string, LexiconAppendResult>();
    private readonly metaReceipts = new Map<string, LexiconMetaResult>();

    constructor(options: LexiconWriterOptions) {
        this.kernel = options.kernel;
        this.boundDocId = String(options.boundDocId || "").trim();
        this.headingLevel = options.headingLevel === 3 ? 3 : 2;
        this.maxBatch = Math.max(1, Math.min(LEXICON_MAX_BATCH_ADD, Math.floor(options.maxBatch ?? LEXICON_MAX_BATCH_ADD)));
        this.now = options.now ?? (() => Date.now());
    }

    public get docId(): string {
        return this.boundDocId;
    }

    /** 读取当前文档快照；只读，不写任何块。 */
    public async readSnapshot(): Promise<LexiconDocSnapshot> {
        const docId = this.boundDocId;
        const rawChildren = await this.kernel.request("getChildBlocks", {id: docId});
        if (!Array.isArray(rawChildren)) {
            throw new Error("lexicon snapshot incomplete: getChildBlocks response is not an array");
        }
        const children = parseChildBlocks(rawChildren);
        // parseChildBlocks 会静默过滤坏项；这里必须与原始数组等长，且每项 id/type 均有效，坏响应一律 fail-closed。
        const invalidChild = children.some((child) => !/^\d{14}-[0-9a-z]{7}$/.test(child.id) || !String(child.type || "").trim());
        if (children.length !== rawChildren.length || invalidChild) {
            throw new Error("lexicon snapshot incomplete: getChildBlocks returned invalid child blocks");
        }
        const ids = children.map((child) => child.id);
        let attrsByBlock: Record<string, Record<string, string>> = {};
        if (ids.length) {
            // 与 kramdown 读取同口径按 100 块分片，避免上千块文档单次 batchGetBlockAttrs 触发超时/失败。
            const rawAttrRecord: Record<string, unknown> = {};
            for (let offset = 0; offset < ids.length; offset += KRAMDOWN_CHUNK_SIZE) {
                const chunkIds = ids.slice(offset, offset + KRAMDOWN_CHUNK_SIZE);
                const rawAttrs = await this.kernel.request("batchGetBlockAttrs", {ids: chunkIds});
                if (!rawAttrs || typeof rawAttrs !== "object" || Array.isArray(rawAttrs)) {
                    throw new Error("lexicon snapshot incomplete: batchGetBlockAttrs response is invalid");
                }
                const chunkRecord = rawAttrs as Record<string, unknown>;
                for (const id of chunkIds) {
                    const entry = chunkRecord[id];
                    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
                        throw new Error(`lexicon snapshot incomplete: invalid attrs for ${id}`);
                    }
                    const proto = Object.getPrototypeOf(entry);
                    if ((proto !== Object.prototype && proto !== null)
                        || Object.values(entry as Record<string, unknown>).some((value) => typeof value !== "string")) {
                        throw new Error(`lexicon snapshot incomplete: invalid attrs for ${id}`);
                    }
                    rawAttrRecord[id] = entry;
                }
            }
            attrsByBlock = parseBatchAttrs(rawAttrRecord);
            const missingAttrs = ids.filter((id) => !(id in attrsByBlock));
            if (missingAttrs.length > 0) {
                throw new Error(`lexicon snapshot incomplete: missing attrs for ${missingAttrs.slice(0, 5).join(", ")}`);
            }
        }
        const kramdownByBlock = ids.length ? await this.fetchKramdowns(ids) : {};
        const blocks: DocSectionInputBlock[] = children.map((child) => ({
            id: child.id,
            type: child.type,
            subtype: child.subtype,
            kramdown: kramdownByBlock[child.id] ?? "",
            attrs: attrsByBlock[child.id] ?? {},
        }));
        const sections = groupDocumentSections(blocks, {docId, headingLevel: this.headingLevel});
        const fingerprint = calculateChecksum(blocks.map((block) => {
            const updated = block.attrs["updated"] ?? "";
            return `${block.id}|${updated}|${block.kramdown}`;
        }).join("\n"));
        const updatedByBlockId: Record<string, string> = {};
        for (const block of blocks) {
            const updated = block.attrs["updated"];
            if (typeof updated === "string" && updated) updatedByBlockId[block.id] = updated;
        }
        return {docId, blocks, sections, fingerprint, updatedByBlockId};
    }

    /**
     * 只读展示快照：优先使用 getChildBlocks 自带的 markdown 字段（一次请求即返回，大文档约百毫秒），
     * 避免对上千块逐块转换 kramdown 的十几秒等待；旧内核缺 markdown 字段时回退完整 readSnapshot。
     */
    public async readDisplaySnapshot(): Promise<LexiconDisplaySnapshot> {
        const docId = this.boundDocId;
        const rawChildren = await this.kernel.request("getChildBlocks", {id: docId});
        if (!Array.isArray(rawChildren)) {
            throw new Error("lexicon snapshot incomplete: getChildBlocks response is not an array");
        }
        const children = parseChildBlocks(rawChildren);
        const invalidChild = children.some((child) => !/^\d{14}-[0-9a-z]{7}$/.test(child.id) || !String(child.type || "").trim());
        if (children.length !== rawChildren.length || invalidChild) {
            throw new Error("lexicon snapshot incomplete: getChildBlocks returned invalid child blocks");
        }
        if (rawChildren.length === 0) return {docId, sections: []};
        const marks: Array<string | null> = rawChildren.map((raw) => {
            const markdown = raw && typeof raw === "object" ? (raw as {markdown?: unknown}).markdown : undefined;
            return typeof markdown === "string" ? markdown : null;
        });
        const presentCount = marks.reduce((count, mark) => count + (mark === null ? 0 : 1), 0);
        if (presentCount === 0) {
            // 旧内核/桩完全不带 markdown 字段时才回退完整 kramdown 快照。
            return {docId, sections: (await this.readSnapshot()).sections};
        }
        const missingIndexes: number[] = [];
        marks.forEach((mark, index) => {
            if (mark === null) missingIndexes.push(index);
        });
        if (missingIndexes.length > 0) {
            // 思源对空块（如空段落）会省略 markdown/content 字段：只逐块补取少量缺失块，
            // 不能因为 1 个空块把整篇 2000 块文档打回十几秒的 getBlockKramdowns 慢路径。
            if (missingIndexes.length > 32) {
                return {docId, sections: (await this.readSnapshot()).sections};
            }
            await Promise.all(missingIndexes.map(async (index) => {
                try {
                    const single = parseKramdown(await this.kernel.request("getBlockKramdown", {id: children[index]!.id}));
                    marks[index] = single ? single.kramdown : "";
                } catch {
                    marks[index] = "";
                }
            }));
        }
        let attrsByBlock: Record<string, Record<string, string>> = {};
        try {
            const rawAttrs = await this.kernel.request("batchGetBlockAttrs", {ids: children.map((child) => child.id)});
            if (rawAttrs && typeof rawAttrs === "object" && !Array.isArray(rawAttrs)) {
                attrsByBlock = parseBatchAttrs(rawAttrs);
            }
        } catch {
            // 展示快照只缺 updated 标签，不影响条目投影；写入路径仍会严格校验 attrs。
            attrsByBlock = {};
        }
        const blocks: DocSectionInputBlock[] = children.map((child, index) => {
            const raw = rawChildren[index] as {subType?: string; subtype?: string};
            return {
                id: child.id,
                type: child.type,
                subtype: raw.subType ?? raw.subtype ?? child.subtype,
                kramdown: marks[index] ?? "",
                attrs: attrsByBlock[child.id] ?? {},
            };
        });
        return {docId, sections: groupDocumentSections(blocks, {docId, headingLevel: this.headingLevel})};
    }

    /** 分批并发读取 kramdown；任何块缺失都会 fail-closed 抛错（供写路径使用）。 */
    private async fetchKramdowns(ids: readonly string[]): Promise<Record<string, string>> {
        const kramdownByBlock: Record<string, string> = {};
        const missing = new Set<string>(ids);
        const chunks: string[][] = [];
        for (let index = 0; index < ids.length; index += KRAMDOWN_CHUNK_SIZE) {
            chunks.push(ids.slice(index, index + KRAMDOWN_CHUNK_SIZE));
        }
        let cursor = 0;
        const worker = async (): Promise<void> => {
            while (cursor < chunks.length) {
                const chunk = chunks[cursor]!;
                cursor += 1;
                try {
                    const batch = parseBatchKramdowns(await this.kernel.request("getBlockKramdowns", {ids: chunk, mode: "md"}, {timeoutMs: KRAMDOWN_BATCH_TIMEOUT_MS}));
                    for (const id of chunk) {
                        if (typeof batch[id] === "string") {
                            kramdownByBlock[id] = batch[id];
                            missing.delete(id);
                        }
                    }
                } catch {
                    // 该批失败时留待逐块重试；任何块仍未取得内容都会在下面 fail-closed。
                }
            }
        };
        await Promise.all(Array.from({length: Math.min(KRAMDOWN_CONCURRENCY, chunks.length)}, () => worker()));
        for (const id of Array.from(missing)) {
            try {
                const single = parseKramdown(await this.kernel.request("getBlockKramdown", {id}));
                if (single && typeof single.kramdown === "string") {
                    kramdownByBlock[id] = single.kramdown;
                    missing.delete(id);
                }
            } catch {
                // 不填充空串；由 missing 集合统一让快照失败。
            }
        }
        if (missing.size > 0) {
            throw new Error(`lexicon snapshot incomplete: ${Array.from(missing).slice(0, 5).join(", ")}`);
        }
        return kramdownByBlock;
    }

    /** 生成新增预览；additions 即用户确认后交给 append 的条目。 */
    public async previewAdd(drafts: readonly LexiconDraft[], options: {docId?: string} = {}): Promise<LexiconAddPreview> {
        const batchId = nextBatchId(this.now());
        const docId = options.docId ?? this.boundDocId;
        if (docId !== this.boundDocId) {
            return {
                ok: false, docId, batchId, fingerprint: "", additions: [], skipped: [],
                conflicts: [issue("", "doc-mismatch")], reason: "doc-mismatch",
            };
        }
        if (drafts.length > this.maxBatch) {
            return {
                ok: false, docId, batchId, fingerprint: "", additions: [], skipped: [],
                conflicts: [issue("", "batch-limit")], reason: "batch-limit",
            };
        }
        const snapshot = await this.readSnapshot();
        const existingItems = buildLexiconItems(snapshot.sections);
        const existingKeys = new Map<string, LexiconItem>();
        for (const item of existingItems) {
            for (const key of [item.title, ...item.aliases]) {
                const normalized = normalizeLexiconKey(key);
                if (normalized && !existingKeys.has(normalized)) existingKeys.set(normalized, item);
            }
        }

        const additions: LexiconDraft[] = [];
        const skipped: LexiconWriteIssue[] = [];
        const conflicts: LexiconWriteIssue[] = [];
        const batchKeys = new Map<string, LexiconDraft>();

        for (const raw of drafts) {
            let draft: LexiconDraft;
            try {
                draft = normalizeLexiconDraft(raw);
            } catch (error) {
                conflicts.push(issue(raw?.title ?? "", toErrorMessage(error), raw?.kind));
                continue;
            }
            const titleKey = normalizeLexiconKey(draft.title);
            const aliasKeys = (draft.aliases ?? []).map(normalizeLexiconKey).filter(Boolean);
            const existing = existingKeys.get(titleKey) ?? aliasKeys.map((key) => existingKeys.get(key)).find(Boolean);
            if (existing) {
                skipped.push(issue(draft.title, "duplicate", draft.kind, existing.logicalId));
                continue;
            }
            const batchDuplicate = batchKeys.get(titleKey) ?? aliasKeys.map((key) => batchKeys.get(key)).find(Boolean);
            if (batchDuplicate) {
                skipped.push(issue(draft.title, "duplicate-in-batch", draft.kind));
                continue;
            }
            additions.push(draft);
            batchKeys.set(titleKey, draft);
            for (const key of aliasKeys) batchKeys.set(key, draft);
        }

        return {
            ok: conflicts.length === 0,
            docId,
            batchId,
            fingerprint: snapshot.fingerprint,
            additions,
            skipped,
            conflicts,
            ...(conflicts.length === 0
                ? {plan: {docId, batchId, fingerprint: snapshot.fingerprint, entries: additions}}
                : {}),
        };
    }

    /** 执行追加；batchId 重试返回 replayed（0 新增），指纹变化返回 stale。 */
    public async append(plan: LexiconAppendPlan): Promise<LexiconAppendResult> {
        const receiptKey = `${plan.docId}:${plan.batchId}`;
        const receipt = this.appendReceipts.get(receiptKey);
        if (receipt) {
            return {
                ok: true,
                status: "replayed",
                added: [],
                skipped: receipt.added.map((entry) => issue(entry.title, "replayed", entry.kind, entry.blockId)),
                conflicts: [],
            };
        }
        const base: LexiconAppendResult = {ok: false, status: "rejected", added: [], skipped: [], conflicts: []};
        if (plan.docId !== this.boundDocId) {
            return {...base, reason: "doc-mismatch", conflicts: [issue("", "doc-mismatch")]};
        }
        if (plan.entries.length > this.maxBatch) {
            return {...base, reason: "batch-limit", conflicts: [issue("", "batch-limit")]};
        }
        try {
            await assertBlockWritable(this.kernel, plan.docId, "写入个人词库");
        } catch (error) {
            return {...base, status: "rejected", conflicts: [issue("", toErrorMessage(error))]};
        }
        const snapshot = await this.readSnapshot();
        if (snapshot.fingerprint !== plan.fingerprint) {
            return {...base, status: "stale", reason: "stale"};
        }
        const existingItems = buildLexiconItems(snapshot.sections);
        const existingKeys = new Set<string>();
        for (const item of existingItems) {
            for (const key of [item.title, ...item.aliases]) {
                const normalized = normalizeLexiconKey(key);
                if (normalized) existingKeys.add(normalized);
            }
        }

        const added: LexiconAppendResult["added"] = [];
        const skipped: LexiconWriteIssue[] = [];
        const conflicts: LexiconWriteIssue[] = [];

        for (const entry of plan.entries) {
            let draft: LexiconDraft;
            try {
                draft = normalizeLexiconDraft(entry);
            } catch (error) {
                conflicts.push(issue(entry?.title ?? "", toErrorMessage(error), entry?.kind));
                continue;
            }
            const keys = [draft.title, ...(draft.aliases ?? [])].map(normalizeLexiconKey).filter(Boolean);
            if (keys.some((key) => existingKeys.has(key))) {
                skipped.push(issue(draft.title, "duplicate", draft.kind));
                continue;
            }
            let markdown: string;
            try {
                markdown = buildLexiconSectionMarkdown(draft, this.headingLevel);
            } catch (error) {
                conflicts.push(issue(draft.title, toErrorMessage(error), draft.kind));
                continue;
            }
            try {
                const response = await this.kernel.request("appendBlock", {
                    // B-006：行首 `{{` 会被内核解析为嵌入查询块；写入前与库条目共用 guardEmbedLines 垫 ZWSP。
                    data: guardEmbedLines(markdown).slice(0, LIMITS.contentChars),
                    dataType: "markdown",
                    parentID: plan.docId,
                }, {maxRetries: 0});
                const blockId = extractInsertedBlockId(response);
                added.push({title: draft.title, kind: draft.kind, blockId});
                for (const key of keys) existingKeys.add(key);
            } catch (error) {
                conflicts.push(issue(draft.title, toErrorMessage(error), draft.kind));
            }
        }

        const ok = conflicts.length === 0;
        const result: LexiconAppendResult = {
            ok,
            status: ok ? "appended" : added.length > 0 ? "partial" : "rejected",
            added,
            skipped,
            conflicts,
        };
        if (ok) this.appendReceipts.set(receiptKey, {...result, added});
        return result;
    }

    /** 生成元信息改写预览；只允许简码 / 别名 / 分类 / 标签，标题与正文不可写。 */
    public async previewMeta(patches: readonly LexiconMetaPatch[], options: {docId?: string} = {}): Promise<LexiconMetaPreview> {
        const batchId = nextBatchId(this.now());
        const docId = options.docId ?? this.boundDocId;
        if (docId !== this.boundDocId) {
            return {
                ok: false, docId, batchId, fingerprint: "", changes: [], skipped: [],
                conflicts: [issue("", "doc-mismatch")], reason: "doc-mismatch",
            };
        }
        const snapshot = await this.readSnapshot();
        const sectionsByHeading = new Map(snapshot.sections.map((section) => [section.headingBlockId, section]));
        const changes: LexiconMetaChange[] = [];
        const skipped: LexiconWriteIssue[] = [];
        const conflicts: LexiconWriteIssue[] = [];

        for (const patch of patches) {
            const section = sectionsByHeading.get(patch.headingBlockId);
            if (!section) {
                conflicts.push(issue("", "heading-not-found", undefined, patch.headingBlockId));
                continue;
            }
            const item = buildLexiconItem(section);
            if (!item) {
                conflicts.push(issue(section.title, "not-lexicon-item", undefined, patch.headingBlockId));
                continue;
            }
            const actualUpdated = snapshot.updatedByBlockId[patch.headingBlockId] ?? "";
            if (!isSameUpdated(patch.expectedUpdated, actualUpdated)) {
                conflicts.push(issue(item.title, "stale", item.kind, patch.headingBlockId));
                continue;
            }

            const headingBlock = snapshot.blocks.find((block) => block.id === patch.headingBlockId);
            const titleShortcode = headingBlock
                ? parseDocSectionHeading(headingBlock.kramdown, headingBlock.subtype).shortcode
                : "";
            if (patch.shortcode !== undefined && titleShortcode && cleanShortcode(patch.shortcode) !== titleShortcode) {
                conflicts.push(issue(item.title, "shortcode-in-title", item.kind, patch.headingBlockId));
                continue;
            }

            const metaBlock = this.findMetaBlock(snapshot.blocks, patch.headingBlockId);
            if (!metaBlock) {
                skipped.push(issue(item.title, "no-meta-line", item.kind, patch.headingBlockId));
                continue;
            }
            const oldMeta = parseDocSectionMetaBlock(metaBlock.kramdown, metaBlock.type);
            const currentCategory = oldMeta.category || item.category;
            let nextCategory = currentCategory;
            if (patch.category !== undefined) {
                const parsedCategory = parseLexiconCategory(patch.category);
                if (!parsedCategory || parsedCategory.kind !== item.kind) {
                    conflicts.push(issue(item.title, "invalid-category", item.kind, patch.headingBlockId));
                    continue;
                }
                nextCategory = patch.category;
            }
            let nextTags = patch.tags !== undefined
                ? cleanTagList(patch.tags)
                : cleanTagList(oldMeta.tags);
            if (patch.status === "pending" && !hasPendingMarker(nextTags)) nextTags = [...nextTags, "待审核"];
            if (patch.status === "approved") nextTags = nextTags.filter((tag) => !hasPendingMarker([tag]));
            const nextLine = buildLexiconMetaLine({
                ...(patch.shortcode !== undefined ? {shortcode: patch.shortcode} : (oldMeta.shortcode ? {shortcode: oldMeta.shortcode} : {})),
                category: nextCategory,
                aliases: patch.aliases !== undefined ? parseLexiconAliases(patch.aliases) : parseLexiconAliases(oldMeta.alias),
                tags: nextTags,
            });
            const before = rawBody(metaBlock.kramdown);
            if (!nextLine || nextLine === before) {
                skipped.push(issue(item.title, "unchanged", item.kind, patch.headingBlockId));
                continue;
            }
            changes.push({
                headingBlockId: patch.headingBlockId,
                metaBlockId: metaBlock.id,
                before,
                after: nextLine,
                expectedUpdated: actualUpdated,
            });
        }

        return {
            ok: conflicts.length === 0,
            docId,
            batchId,
            fingerprint: snapshot.fingerprint,
            changes,
            skipped,
            conflicts,
            ...(conflicts.length === 0
                ? {plan: {docId, batchId, fingerprint: snapshot.fingerprint, changes}}
                : {}),
        };
    }

    /** 执行元信息改写；只 updateBlock 元信息块，绝不触碰标题/正文/小节删除。 */
    public async updateMeta(plan: LexiconMetaPlan): Promise<LexiconMetaResult> {
        const receiptKey = `${plan.docId}:${plan.batchId}`;
        const receipt = this.metaReceipts.get(receiptKey);
        if (receipt) {
            return {ok: true, status: "replayed", updated: [], skipped: receipt.updated.map((id) => issue("", "replayed", undefined, id)), conflicts: []};
        }
        const base: LexiconMetaResult = {ok: false, status: "rejected", updated: [], skipped: [], conflicts: []};
        if (plan.docId !== this.boundDocId) {
            return {...base, reason: "doc-mismatch", conflicts: [issue("", "doc-mismatch")]};
        }
        try {
            await assertBlockWritable(this.kernel, plan.docId, "改写词库元信息");
        } catch (error) {
            return {...base, status: "rejected", conflicts: [issue("", toErrorMessage(error))]};
        }
        const snapshot = await this.readSnapshot();
        if (snapshot.fingerprint !== plan.fingerprint) {
            return {...base, status: "stale", reason: "stale"};
        }
        for (const change of plan.changes) {
            if (!isSameUpdated(change.expectedUpdated, snapshot.updatedByBlockId[change.headingBlockId])) {
                return {...base, status: "stale", reason: "stale"};
            }
            const metaBlock = snapshot.blocks.find((block) => block.id === change.metaBlockId);
            if (!metaBlock) {
                return {...base, conflicts: [issue("", "meta-block-missing", undefined, change.metaBlockId)]};
            }
            if (rawBody(metaBlock.kramdown) !== change.before) {
                return {...base, status: "stale", reason: "meta-changed"};
            }
        }
        const updated: string[] = [];
        const conflicts: LexiconWriteIssue[] = [];
        for (const change of plan.changes) {
            try {
                await this.kernel.request("updateBlock", {
                    id: change.metaBlockId,
                    dataType: "markdown",
                    // B-006：元信息行同样过行首嵌入垫片，读回由 rawBody/storedKramdownToBody 剥离保持一致。
                    data: guardEmbedLines(change.after),
                }, {maxRetries: 0});
                updated.push(change.metaBlockId);
            } catch (error) {
                conflicts.push(issue("", toErrorMessage(error), undefined, change.metaBlockId));
            }
        }
        const ok = conflicts.length === 0;
        const result: LexiconMetaResult = {ok, status: ok ? "updated" : updated.length > 0 ? "partial" : "rejected", updated, skipped: [], conflicts};
        if (ok) this.metaReceipts.set(receiptKey, {...result, updated: [...updated]});
        return result;
    }

    private findMetaBlock(blocks: readonly DocSectionInputBlock[], headingBlockId: string): DocSectionInputBlock | null {
        const index = blocks.findIndex((block) => block.id === headingBlockId);
        if (index < 0 || index + 1 >= blocks.length) return null;
        const candidate = blocks[index + 1];
        if (!candidate || candidate.type !== "p") return null;
        const parsed = parseDocSectionMetaBlock(candidate.kramdown, candidate.type);
        if (!parsed.isMetaOnly) return null;
        // 标题+元信息行本身就结束小节（下一条可能是下一标题/分隔线/文档结尾）也是合法元信息块：
        // topic#116 只有标题+元信息、没有正文的词条必须同样可编辑元信息。
        return candidate;
    }
}

export function createLexiconWriter(options: LexiconWriterOptions): LexiconWriter {
    return new LexiconWriter(options);
}

