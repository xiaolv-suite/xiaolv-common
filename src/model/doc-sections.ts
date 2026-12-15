// 思源文档原生常用语解析器：
// 1. 主力范式：指定常用语库文档按 ## / ### 标题分段自动聚合（纯内存索引，绝不回写源文档）
// 2. 补充范式：全库 #常用语# / #常用语/分类# 原生标签只读投影解析与标签剥离
import {ATTR, LIMITS} from "../constants";
import {
    cleanShortcode,
    cleanTagList,
    deriveSummary,
    extractKramdownNativeTags,
    inferItemType,
    ItemType,
    parseSnippetAnnotations,
} from "./item";
import {normalizeKramdownIal, storedKramdownToBody} from "./kramdown";
import {countAskFields} from "./variables";

export interface DocSectionInputBlock {
    id: string;
    type: string;
    subtype?: string;
    kramdown: string;
    attrs: Record<string, string>;
}

export interface ParsedHeadingInfo {
    level: number;
    title: string;
    shortcode: string;
    tags: string[];
    ignored: boolean;
}

export interface ParsedMetaBlock {
    isMetaOnly: boolean;
    shortcode: string;
    alias: string;
    category: string;
    tags: string[];
}

export interface DocSectionSnippet {
    logicalId: string;
    headingBlockId: string;
    sectionBlockIds: string[];
    libraryDocId: string;
    title: string;
    alias: string;
    shortcode: string;
    tags: string[];
    category: string;
    itemType: ItemType;
    bodyMarkdown: string;
    summary: string;
    varCount: number;
    /** 标题 + 元信息、没有真正正文的空壳；仅词库投影过滤，不改变普通片段索引。 */
    metaOnly?: boolean;
    /** 标题块 `updated` 属性的毫秒时间戳；缺失或无法解析时为 0（只读展示，不参与写入判断）。 */
    updatedAt: number;
}

/**
 * 兼容思源常见的两种 `updated` 值：
 * - `YYYYMMDDHHmmss`（本地时间，14 位）
 * - ISO / epoch 时间串
 * 无法解析时返回 0，由调用方显示“未知”，绝不猜测。
 */
export function parseBlockUpdatedAt(value: unknown): number {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    if (typeof value !== "string") return 0;
    const raw = value.trim();
    if (!raw) return 0;
    const compact = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
    if (compact) {
        const [, y, mo, d, h, mi, s] = compact;
        const parsed = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)).getTime();
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    if (/^\d+$/.test(raw)) {
        const num = Number(raw);
        if (!Number.isFinite(num) || num <= 0) return 0;
        return raw.length <= 10 ? num * 1000 : num;
    }
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export interface CommonTagProjectionParse {
    matched: boolean;
    category: string;
    cleanText: string;
    extraTags: string[];
}

const IGNORE_TAG_SET = new Set(["忽略", "草稿", "ignore", "draft"]);
const DOC_TITLE_SKIP_RE = /^(?:小驴)?常用(?:内容|语)?(?:示例|示范)?库$/;
const THEMATIC_BREAK_RE = /^\s*(?:---+|___+|\*\*\*+)\s*$/;
const COMMON_TAG_MD_RE = /(?:^|(?<=[\s,，。；;、()（）[\]【】]))#常用语(?:\/([^\s#`]{1,32}))?#(?=$|[\s,，。；;、()（）[\]【】.#])/g;
const COMMON_TAG_SPAN_RE = /<span\b(?=[^>]*\bdata-type=["']tag["'])[^>]*>常用语(?:\/([^<]{1,32}))?<\/span>/gi;

export function getHeadingLevel(block: Pick<DocSectionInputBlock, "type" | "subtype" | "kramdown">): number {
    if (block.type !== "h") return 0;
    const sub = typeof block.subtype === "string" ? block.subtype.toLowerCase() : "";
    const subMatch = sub.match(/^h([1-6])$/);
    if (subMatch) return Number(subMatch[1]);
    const clean = storedKramdownToBody(normalizeKramdownIal(block.kramdown)).trimStart();
    const mdMatch = clean.match(/^(#{1,6})\s+/);
    return mdMatch ? mdMatch[1]!.length : 0;
}

export function parseDocSectionHeading(kramdown: string, subtype?: string): ParsedHeadingInfo {
    const cleanBody = storedKramdownToBody(normalizeKramdownIal(kramdown || "")).trim();
    const mdMatch = cleanBody.match(/^(#{1,6})\s+([\s\S]*)$/);
    let level = mdMatch ? mdMatch[1]!.length : 0;
    if (!level && typeof subtype === "string") {
        const subMatch = subtype.toLowerCase().match(/^h([1-6])$/);
        if (subMatch) level = Number(subMatch[1]);
    }
    let rest = (mdMatch ? mdMatch[2] : cleanBody) ?? "";

    // 提取 #标签#
    const nativeTags = extractKramdownNativeTags(rest);
    const ignored = nativeTags.some((t) => IGNORE_TAG_SET.has(t.toLowerCase()));
    const tags = nativeTags.filter((t) => !IGNORE_TAG_SET.has(t.toLowerCase()));
    rest = rest
        .replace(/<span\b(?=[^>]*\bdata-type=["']tag["'])[^>]*>[^<]*<\/span>/gi, " ")
        .replace(/(?:^|\s)#([^\s#`\n]{1,32})#(?=\s|$)/g, " ")
        .trim();

    // 提取行内 :shortcode（须前导空白或行首，且不破坏时间如 12:30）
    let shortcode = "";
    rest = rest.replace(/(?:^|\s)(:[a-zA-Z0-9_-]{1,32})(?=\s|$)/g, (_m, code: string) => {
        if (!shortcode) shortcode = cleanShortcode(code);
        return " ";
    });

    const title = rest.replace(/\s+/g, " ").trim().slice(0, LIMITS.title);
    return {
        level,
        title,
        shortcode,
        tags,
        ignored,
    };
}

/**
 * 识别标题下方紧邻的轻量元信息行（仅当整块由受支持的元信息令牌构成时返回 isMetaOnly=true，
 * 绝不误吞用户正常正文段落/代码块/表格）。
 * 示例：
 * - `:mail #工作/邮件#`
 * - `触发词: :mail · 分类: 商务 · 别名: email · 标签: #工作#`
 * - `简码: :fp | 分类: 财务`
 * - `#客服# #售后#`
 */
export function parseDocSectionMetaBlock(kramdown: string, blockType = "p"): ParsedMetaBlock {
    const empty: ParsedMetaBlock = {isMetaOnly: false, shortcode: "", alias: "", category: "", tags: []};
    if (blockType !== "p" && blockType !== "") return empty;
    const raw = storedKramdownToBody(normalizeKramdownIal(kramdown || "")).trim();
    if (!raw || raw.length > 320 || raw.startsWith("```") || raw.startsWith("{{{") || raw.startsWith(">")) {
        return empty;
    }

    let shortcode = "";
    let alias = "";
    let category = "";
    const tags: string[] = [];

    // 拆分为轻量分段（支持换行、·、|、；）
    const segments = raw
        .split(/(?:\r?\n|\s*[·|｜;；]\s*)+/)
        .map((s) => s.trim())
        .filter(Boolean);
    if (segments.length === 0) return empty;

    let recognizedCount = 0;
    for (const seg of segments) {
        // 1. 键值型元信息：触发词:/简码:/shortcode:/别名:/alias:/分类:/cat:/category:/标签:/tags:
        const kv = seg.match(/^(触发词|简码|shortcode|别名|alias|分类|cat|category|标签|tags)\s*[:：]\s*(.+)$/i);
        if (kv) {
            const key = kv[1]!.toLowerCase();
            const val = kv[2]!.trim();
            if (!val) return empty;
            if (key === "触发词" || key === "简码" || key === "shortcode") {
                const sc = cleanShortcode(val.replace(/^\/+/, ":"));
                if (!sc) return empty;
                if (!shortcode) shortcode = sc;
                recognizedCount++;
                continue;
            }
            if (key === "别名" || key === "alias") {
                alias = val.slice(0, LIMITS.alias);
                recognizedCount++;
                continue;
            }
            if (key === "分类" || key === "cat" || key === "category") {
                category = val.slice(0, LIMITS.category);
                recognizedCount++;
                continue;
            }
            if (key === "标签" || key === "tags") {
                const parsedTags = cleanTagList(val);
                if (parsedTags.length === 0) return empty;
                for (const t of parsedTags) {
                    if (!tags.includes(t)) tags.push(t);
                }
                recognizedCount++;
                continue;
            }
        }

        // 2. 纯令牌组合行：如 `:mail #工作# #客服#`
        const tokens = seg.split(/\s+/).filter(Boolean);
        let segRecognized = 0;
        for (const tok of tokens) {
            if (/^:[a-zA-Z0-9_-]{1,32}$/.test(tok)) {
                if (!shortcode) shortcode = cleanShortcode(tok);
                segRecognized++;
            } else if (/^#([^\s#`]{1,32})#$/.test(tok)) {
                const inner = tok.slice(1, -1).trim();
                if (inner && !tags.includes(inner)) tags.push(inner);
                segRecognized++;
            } else if (/^<span\b[^>]*data-type=["']tag["'][^>]*>([^<]{1,32})<\/span>$/i.test(tok)) {
                const inner = tok.replace(/<[^>]+>/g, "").trim();
                if (inner && !tags.includes(inner)) tags.push(inner);
                segRecognized++;
            } else {
                // 存在非元信息普通文字，立刻判定为普通正文块，绝不吞掉正文
                return empty;
            }
        }
        if (segRecognized === 0) return empty;
        recognizedCount += segRecognized;
    }

    if (recognizedCount === 0) return empty;
    return {
        isMetaOnly: true,
        shortcode,
        alias,
        category,
        tags: cleanTagList(tags),
    };
}

export interface GroupDocSectionsOptions {
    docId: string;
    /** 触发条目的标题层级（默认 2 即 ## 标题；支持 2 或 3） */
    headingLevel?: 2 | 3;
    /** 已被 custom-xlc-parts 占用的从属块 ID（不可再聚合成文档片段） */
    managedPartIds?: ReadonlySet<string>;
}

/**
 * 将库文档顶层块按指定标题层级（默认 H2 `##`）自动聚合为常用语条目列表（纯内存只读索引）。
 */
export function groupDocumentSections(
    blocks: readonly DocSectionInputBlock[],
    options: GroupDocSectionsOptions,
): DocSectionSnippet[] {
    const triggerLevel = options.headingLevel === 3 ? 3 : 2;
    const managedPartIds = options.managedPartIds ?? new Set<string>();
    const results: DocSectionSnippet[] = [];

    let currentCategoryStack: Record<number, string> = {};
    let activeHeading: {
        block: DocSectionInputBlock;
        info: ParsedHeadingInfo;
        category: string;
        bodyBlocks: DocSectionInputBlock[];
    } | null = null;

    const flushActive = () => {
        if (!activeHeading) return;
        const heading = activeHeading;
        activeHeading = null;

        if (heading.info.ignored || !heading.info.title) return;
        if (heading.bodyBlocks.length === 0) return;

        let contentBlocks = [...heading.bodyBlocks];
        let shortcode = heading.info.shortcode;
        let alias = "";
        let category = heading.category;
        const mergedTags = [...heading.info.tags];
        let metaOnly = false;

        // 若标题后紧跟一行纯元信息块，提取元信息后剥离该元信息行。
        // 向后兼容：只有「标题 + 元信息」的普通小节继续把元信息段作为正文；
        // metaOnly 标记保留给普通片段索引与词库投影区分；词库投影是否接纳由 lexicon-contract 按分类判断。
        if (contentBlocks.length >= 2 && contentBlocks[0]!.type === "p") {
            const meta = parseDocSectionMetaBlock(contentBlocks[0]!.kramdown, contentBlocks[0]!.type);
            if (meta.isMetaOnly) {
                if (!shortcode && meta.shortcode) shortcode = meta.shortcode;
                if (meta.alias) alias = meta.alias;
                if (meta.category) category = meta.category;
                for (const t of meta.tags) {
                    if (!mergedTags.includes(t)) mergedTags.push(t);
                }
                contentBlocks = contentBlocks.slice(1);
            }
        } else if (contentBlocks.length === 1 && contentBlocks[0]!.type === "p") {
            const meta = parseDocSectionMetaBlock(contentBlocks[0]!.kramdown, contentBlocks[0]!.type);
            metaOnly = meta.isMetaOnly;
            if (meta.isMetaOnly) {
                // 词条/短语条目允许只写「标题 + 元信息行」而不写正文：单段元信息同样承载分类、简码、别名与标签。
                if (!shortcode && meta.shortcode) shortcode = meta.shortcode;
                if (meta.alias) alias = meta.alias;
                if (meta.category) category = meta.category;
                for (const t of meta.tags) {
                    if (!mergedTags.includes(t)) mergedTags.push(t);
                }
            }
        }

        const nonEmptyBodies: string[] = [];
        const sectionBlockIds: string[] = [];
        for (const b of contentBlocks) {
            const body = storedKramdownToBody(normalizeKramdownIal(b.kramdown || "")).trim();
            if (!body) continue;
            nonEmptyBodies.push(body);
            sectionBlockIds.push(b.id);
        }
        if (nonEmptyBodies.length === 0) return;

        let fullBody = nonEmptyBodies.join("\n\n").slice(0, LIMITS.contentChars);
        const firstContentBlock = contentBlocks.find((b) => storedKramdownToBody(normalizeKramdownIal(b.kramdown || "")).trim().length > 0)!;
        const itemType: ItemType = nonEmptyBodies.length === 1
            ? inferItemType(firstContentBlock.type, firstContentBlock.subtype ?? "", fullBody)
            : "markdown";

        // 对非代码块正文运行多行/单行注解提取（提取尾部 @标签 / // 备注 等，剥离干净）
        if (itemType !== "code") {
            const anno = parseSnippetAnnotations(fullBody);
            if (anno.tags.length > 0) {
                for (const t of anno.tags) {
                    if (!mergedTags.includes(t)) mergedTags.push(t);
                }
            }
            if (anno.cleanText && anno.cleanText !== fullBody) {
                fullBody = anno.cleanText;
            }
            const nativeBodyTags = extractKramdownNativeTags(fullBody);
            for (const t of nativeBodyTags) {
                if (!mergedTags.includes(t)) mergedTags.push(t);
            }
        }

        const logicalId = `xlc-sec${heading.block.id.replace(/-/g, "")}`;
        const varCount = itemType === "code" ? 0 : countAskFields(fullBody);

        results.push({
            logicalId,
            headingBlockId: heading.block.id,
            sectionBlockIds,
            libraryDocId: options.docId,
            title: heading.info.title,
            alias,
            shortcode,
            tags: cleanTagList(mergedTags),
            category: category.slice(0, LIMITS.category),
            itemType,
            bodyMarkdown: fullBody,
            summary: deriveSummary(fullBody),
            varCount: Math.min(varCount, LIMITS.maxAskFields),
            metaOnly,
            updatedAt: parseBlockUpdatedAt(heading.block.attrs?.["updated"]),
        });
    };

    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i]!;
        const isManaged = Boolean(block.attrs?.[ATTR.id]) || managedPartIds.has(block.id);

        // 分割线（---）显式结束当前小节
        const cleanRaw = storedKramdownToBody(normalizeKramdownIal(block.kramdown || "")).trim();
        if (block.type === "tb" || THEMATIC_BREAK_RE.test(cleanRaw)) {
            flushActive();
            continue;
        }

        const headingLevel = getHeadingLevel(block);
        if (headingLevel > 0) {
            if (headingLevel < triggerLevel) {
                flushActive();
                const parsed = parseDocSectionHeading(block.kramdown, block.subtype);
                // 跳过库文档首行默认根标题（如 # 小驴常用内容库）作为分类继承
                const isRootPlaceholderTitle = i === 0 && headingLevel === 1 && DOC_TITLE_SKIP_RE.test(parsed.title);
                // 清除同级及更深层旧分类
                for (const k of Object.keys(currentCategoryStack)) {
                    if (Number(k) >= headingLevel) delete currentCategoryStack[Number(k)];
                }
                if (!isRootPlaceholderTitle && !parsed.ignored && parsed.title) {
                    currentCategoryStack[headingLevel] = parsed.title;
                }
                continue;
            }

            if (headingLevel === triggerLevel) {
                flushActive();
                // 已经被 custom-xlc-id 显式纳管的标题块不重复生成虚拟段落条目
                if (isManaged) continue;
                const parsed = parseDocSectionHeading(block.kramdown, block.subtype);
                const inheritedParts = Object.keys(currentCategoryStack)
                    .map(Number)
                    .sort((a, b) => a - b)
                    .map((lvl) => currentCategoryStack[lvl])
                    .filter(Boolean);
                activeHeading = {
                    block,
                    info: parsed,
                    category: inheritedParts.join("/"),
                    bodyBlocks: [],
                };
                continue;
            }
            // 更深层级的子标题（如 triggerLevel=2 时遇到 ###）直接作为本条常用语正文的组成部分！
        }

        if (activeHeading) {
            // 已被显式纳管为独立条目的块跳过聚合，防止与老条目重复
            if (isManaged) continue;
            activeHeading.bodyBlocks.push(block);
        }
    }

    flushActive();
    return results;
}

/**
 * 解析全库任意笔记块中携带的 `#常用语#` 或 `#常用语/<分类>#` 原生标签，
 * 并返回剥离该收集标签后的纯净正文（100% 只读，绝不回写原笔记）。
 */
export function parseCommonTagProjection(kramdown: string): CommonTagProjectionParse {
    const body = storedKramdownToBody(normalizeKramdownIal(kramdown || ""));
    if (!body.trim()) {
        return {matched: false, category: "", cleanText: body, extraTags: []};
    }

    let matched = false;
    let category = "";

    let cleaned = body.replace(COMMON_TAG_SPAN_RE, (_full, subCat?: string) => {
        matched = true;
        if (!category && typeof subCat === "string" && subCat.trim()) {
            category = subCat.trim().slice(0, LIMITS.category);
        }
        return "";
    });

    cleaned = cleaned.replace(COMMON_TAG_MD_RE, (_full, subCat?: string) => {
        matched = true;
        if (!category && typeof subCat === "string" && subCat.trim()) {
            category = subCat.trim().slice(0, LIMITS.category);
        }
        return "";
    });

    if (!matched) {
        return {matched: false, category: "", cleanText: body, extraTags: []};
    }

    const cleanText = cleaned
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+(\r?\n)/g, "$1")
        .trim();

    const extraTags = extractKramdownNativeTags(cleanText).filter(
        (t) => t !== "常用语" && !t.startsWith("常用语/"),
    );

    return {
        matched: true,
        category,
        cleanText,
        extraTags: cleanTagList(extraTags),
    };
}

export function stripCommonProjectionTags(kramdown: string): string {
    const parsed = parseCommonTagProjection(kramdown);
    return parsed.matched ? parsed.cleanText : storedKramdownToBody(normalizeKramdownIal(kramdown || "")).trim();
}
