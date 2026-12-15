// 个人词库契约：把「小驴常用」既有 doc-section 字段映射为词条 / 短语两类资产。
// 只做纯解析与规范化，不读写思源文档；写入边界见 lexicon-writer.ts。
import {LIMITS} from "../constants";
import type {DocSectionSnippet} from "./doc-sections";
import {cleanShortcode, cleanTagList} from "./item";

export const LEXICON_ROOT = "词库";
export const LEXICON_KIND_SEGMENT: Record<LexiconAssetKind, string> = {
    term: "词条",
    phrase: "短语",
};
export const LEXICON_MAX_BATCH_ADD = 50;

export type LexiconAssetKind = "term" | "phrase";
export type LexiconReviewStatus = "approved" | "pending";

/** 两类资产共用同一套 doc-section 字段；kind 只由分类前缀推导。 */
export interface LexiconItem {
    logicalId: string;
    docId: string;
    headingBlockId: string;
    title: string;
    shortcode: string;
    aliases: string[];
    /** 完整的分类路径，如 `词库/词条/行业/储能`。 */
    category: string;
    /** 前缀之后的部分，如 `行业/储能`。 */
    subcategory: string;
    tags: string[];
    kind: LexiconAssetKind;
    status: LexiconReviewStatus;
    itemType: string;
    bodyMarkdown: string;
    summary: string;
    /** 标题块 updated 的毫秒时间戳；0 表示未知。 */
    updatedAt: number;
    sectionBlockIds: string[];
}

export interface LexiconDraft {
    title: string;
    kind: LexiconAssetKind;
    body: string;
    shortcode?: string;
    aliases?: string[];
    /** 完整分类路径；缺省时按 kind 生成 `词库/词条` 或 `词库/短语`。 */
    category?: string;
    tags?: string[];
    status?: LexiconReviewStatus;
}

export interface LexiconDuplicate {
    field: "title" | "alias";
    key: string;
    item: LexiconItem;
}

const PENDING_TAGS = new Set(["待审核", "pending", "draft", "草稿"]);
const PUNCTUATION_RE = /[\s\u3000.,，。;；:：!！?？'"“”‘’()[\]（）【】{}<>《》·\-_/\\|~`@#$%^&*+=]+/g;

/** 把全角斜杠、首尾空白统一掉，再切成分类段。 */
export function normalizeCategorySegments(category: string): string[] {
    return String(category ?? "")
        .replace(/／/g, "/")
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean);
}

export interface LexiconCategoryInfo {
    kind: LexiconAssetKind;
    /** 前缀之后的子分类路径，可能为空串。 */
    subcategory: string;
    segments: string[];
}

/** 只认 `词库/词条[...]` 与 `词库/短语[...]`；其他普通分类返回 null（不进入词库视角）。 */
export function parseLexiconCategory(category: string): LexiconCategoryInfo | null {
    const segments = normalizeCategorySegments(category);
    if (segments.length < 2 || segments[0] !== LEXICON_ROOT) return null;
    const second = segments[1];
    const kind: LexiconAssetKind | null = second === LEXICON_KIND_SEGMENT.term
        ? "term"
        : second === LEXICON_KIND_SEGMENT.phrase
            ? "phrase"
            : null;
    if (!kind) return null;
    return {
        kind,
        subcategory: segments.slice(2).join("/"),
        segments,
    };
}

export function isLexiconCategory(category: string): boolean {
    return parseLexiconCategory(category) !== null;
}

export function buildLexiconCategory(kind: LexiconAssetKind, subcategory = ""): string {
    const cleanSub = normalizeCategorySegments(subcategory).join("/");
    return cleanSub ? `${LEXICON_ROOT}/${LEXICON_KIND_SEGMENT[kind]}/${cleanSub}` : `${LEXICON_ROOT}/${LEXICON_KIND_SEGMENT[kind]}`;
}

/** 别名按中英文逗号、顿号、分号、竖线拆分；去重且保留首个写法。 */
export function parseLexiconAliases(raw: unknown): string[] {
    const source = Array.isArray(raw)
        ? raw.filter((v): v is string => typeof v === "string")
        : typeof raw === "string"
            ? raw.split(/[,，、;；|]+/)
            : [];
    const out: string[] = [];
    const seen = new Set<string>();
    let total = 0;
    for (const value of source) {
        const alias = value.trim().replace(/^#+/, "").replace(/#+$/, "");
        if (!alias) continue;
        const key = normalizeLexiconKey(alias);
        if (!key || seen.has(key)) continue;
        if (total + alias.length > LIMITS.alias) break;
        seen.add(key);
        out.push(alias);
        total += alias.length + 2;
    }
    return out;
}

export function hasPendingMarker(tags: readonly string[]): boolean {
    return tags.some((tag) => PENDING_TAGS.has(String(tag).trim().toLowerCase()));
}

export function deriveLexiconStatus(tags: readonly string[]): LexiconReviewStatus {
    return hasPendingMarker(tags) ? "pending" : "approved";
}

/** 展示/导出投影：文档真源简码允许 `:gzfp` 前缀，离开真源后统一去掉。 */
export function stripShortcodePrefix(value: unknown): string {
    return String(value ?? "").trim().replace(/^:+/, "");
}

/** 查重键：忽略大小写、空白与常见中英文标点，避免“复盘 / 复 盘 / 复盘！”重复入库。 */
export function normalizeLexiconKey(value: string): string {
    return String(value ?? "")
        .normalize("NFKC")
        .toLowerCase()
        .replace(PUNCTUATION_RE, "");
}

export function lexiconDedupeKeys(item: Pick<LexiconItem, "title" | "aliases">): string[] {
    const keys: string[] = [];
    for (const value of [item.title, ...item.aliases]) {
        const key = normalizeLexiconKey(value);
        if (key && !keys.includes(key)) keys.push(key);
    }
    return keys;
}

/**
 * 从 doc-section 小节生成词库资产；非 `词库/` 前缀或没有正文时返回 null。
 * 「标题 + 元信息行」而没有正文的小节也是合法词条（词条正文可为空；短语正文为空时由界面/导出回退标题），
 * 但 metaOnly 仍只接纳显式 `词库/...` 分类，普通片段不受影响。
 */
export function buildLexiconItem(section: DocSectionSnippet): LexiconItem | null {
    const category = parseLexiconCategory(section.category);
    if (!category) return null;
    const body = section.metaOnly ? "" : String(section.bodyMarkdown ?? "").trim();
    if (!section.metaOnly && !body) return null;
    const title = section.title.trim();
    if (!title) return null;
    return {
        logicalId: section.logicalId,
        docId: section.libraryDocId,
        headingBlockId: section.headingBlockId,
        title,
        shortcode: cleanShortcode(section.shortcode),
        aliases: parseLexiconAliases(section.alias),
        category: section.category,
        subcategory: category.subcategory,
        tags: cleanTagList(section.tags),
        kind: category.kind,
        status: deriveLexiconStatus(section.tags),
        itemType: section.itemType,
        bodyMarkdown: body,
        summary: section.metaOnly ? "" : section.summary,
        updatedAt: section.updatedAt,
        sectionBlockIds: [...section.sectionBlockIds],
    };
}

/** 批量把 doc-section 小节转成词库索引，自动跳过普通片段与空壳。 */
export function buildLexiconItems(sections: readonly DocSectionSnippet[]): LexiconItem[] {
    const items: LexiconItem[] = [];
    for (const section of sections) {
        const item = buildLexiconItem(section);
        if (item) items.push(item);
    }
    return items;
}

export function findLexiconDuplicate(candidate: Pick<LexiconItem, "title" | "aliases">, existing: readonly LexiconItem[]): LexiconDuplicate | null {
    const wantedTitle = normalizeLexiconKey(candidate.title);
    const wantedAliases = new Set(candidate.aliases.map(normalizeLexiconKey).filter(Boolean));
    for (const item of existing) {
        if (wantedTitle && normalizeLexiconKey(item.title) === wantedTitle) {
            return {field: "title", key: wantedTitle, item};
        }
        for (const alias of item.aliases) {
            const key = normalizeLexiconKey(alias);
            if (!key) continue;
            if (key === wantedTitle || wantedAliases.has(key)) return {field: "alias", key, item};
        }
    }
    return null;
}

export interface LexiconMetaFields {
    shortcode?: string;
    aliases?: string[];
    category?: string;
    tags?: string[];
}

/** 生成 doc-sections 可识别的轻量元信息行；全空时返回空串。 */
export function buildLexiconMetaLine(meta: LexiconMetaFields): string {
    const parts: string[] = [];
    const shortcode = cleanShortcode(meta.shortcode ?? "");
    if (shortcode) parts.push(`简码: ${shortcode}`);
    const category = String(meta.category ?? "").trim();
    if (category) parts.push(`分类: ${category}`);
    const aliases = parseLexiconAliases(meta.aliases ?? []);
    if (aliases.length) parts.push(`别名: ${aliases.join(", ")}`);
    const tags = cleanTagList(meta.tags ?? []);
    if (tags.length) parts.push(`标签: ${tags.map((tag) => `#${tag}#`).join(" ")}`);
    return parts.join(" · ");
}

/**
 * 生成可追加到《个人词库》的 Markdown 小节。
 * 标题携带简码，元信息行紧随其后，正文至少一块；标签按原生 `#标签#` 输出。
 */
export function buildLexiconSectionMarkdown(draft: LexiconDraft, headingLevel: 2 | 3 = 2): string {
    const kindCategory = draft.category?.trim() || buildLexiconCategory(draft.kind);
    const category = parseLexiconCategory(kindCategory);
    if (!category || category.kind !== draft.kind) {
        throw new Error(`词库分类与资产类型不匹配: ${kindCategory}`);
    }
    const title = String(draft.title ?? "").replace(/\s+/g, " ").trim();
    const body = String(draft.body ?? "").replace(/\r\n/g, "\n").trim();
    if (!title) throw new Error("词条标题不能为空");
    if (!body) throw new Error("词条正文不能为空");

    const shortcode = cleanShortcode(draft.shortcode ?? "");
    const hashes = "#".repeat(headingLevel === 3 ? 3 : 2);
    const heading = shortcode ? `${hashes} ${title} ${shortcode}` : `${hashes} ${title}`;
    const tags = cleanTagList(draft.tags ?? []);
    if (draft.status === "pending" && !hasPendingMarker(tags)) tags.push("待审核");
    const metaLine = buildLexiconMetaLine({
        category: kindCategory,
        aliases: draft.aliases ?? [],
        tags,
    });
    return [heading, metaLine, "", body, ""].filter((line, index) => line !== "" || index > 0).join("\n").trimEnd();
}

/** 供 Batch 2 写入前校验：统一清洗用户/AI 传入的草稿。 */
export function normalizeLexiconDraft(input: LexiconDraft): LexiconDraft {
    const kindCategory = input.category?.trim() || buildLexiconCategory(input.kind);
    const category = parseLexiconCategory(kindCategory);
    if (!category || category.kind !== input.kind) {
        throw new Error(`词库分类与资产类型不匹配: ${kindCategory}`);
    }
    const title = String(input.title ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.title);
    const body = String(input.body ?? "").replace(/\r\n/g, "\n").trim().slice(0, LIMITS.contentChars);
    if (!title) throw new Error("词条标题不能为空");
    if (!body) throw new Error("词条正文不能为空");
    const tags = cleanTagList(input.tags ?? []);
    if (input.status === "pending" && !hasPendingMarker(tags)) tags.push("待审核");
    return {
        title,
        kind: input.kind,
        body,
        shortcode: cleanShortcode(input.shortcode ?? ""),
        aliases: parseLexiconAliases(input.aliases ?? []),
        category: kindCategory,
        tags,
        status: input.status ?? deriveLexiconStatus(tags),
    };
}
