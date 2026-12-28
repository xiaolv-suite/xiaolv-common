// 全域内容搜索终端服务（Omni-Search Terminal · G12，R270）：
// 将小驴常用提升为全局内容启动器与知识搜索终端；
// 当常用库检索无果或用户主动切域时，支持极速检索「当前打开文档」与「全库思源笔记」；
// 绝不依赖 SQL 端点，100% 走官方结构化端点（getChildBlocks / getBlockKramdowns / searchDocs）；
// 检索结果无缝复用 SearchEntry 模型，支持就地语法高亮预览、快捷插入、复制及一键收录为常用语。

import type {IKernelClient} from "../kernel/client";
import {parseChildBlocks, parseBatchKramdowns, parseDocSearch, parseFullTextSearch, parseAttrs, IBlockSearchHit, IDocSearchHit} from "../kernel/client";
import {SearchEntry, splitSearchTokens} from "../model/search";
import {deriveTitle, deriveSummary, inferItemType, isBlockId, ItemType} from "../model/item";
import {inferTypeFromText} from "../model/item";
import {bodyWriteRestriction, guardEmbedLines, normalizeKramdownIal, storedKramdownToBody} from "../model/kramdown";
import {getPinyinAdapter} from "../model/pinyin";
import {formatKernelErrorForUser} from "../model/errors";
import {safeDocTitleFromHPath} from "../libs/lv-notice-kit";
import {matchesHierarchicalTag} from "../model/hierarchy";
import {assertBlockWritable} from "./encrypted-notebook";

export interface OmniSearchOptions {
    maxCurrentDocBlocks?: number;
    maxAllNotesDocs?: number;
    maxAllNotesBlocks?: number;
}

export interface ParsedOmniQuery {
    keyword: string;
    paths: string[];
    notebook?: string;
    types?: Record<string, boolean>;
    tag?: string;
    category?: string;
    excludeTokens?: string[];
    /** 被识别为范围语法但暂不支持/取值非法的原始 token（已从关键词剥离，UI 明确提示） */
    unsupportedTokens?: string[];
    /** 只有范围语法没有关键词：检索函数直接返回空，UI 提示补关键词 */
    missingKeyword?: boolean;
}

const OMNI_TYPE_KEYS: Record<string, string> = {
    code: "c", c: "c", "代码": "c",
    heading: "h", h: "h", "标题": "h",
    quote: "b", b: "b", "引述": "b", "引用": "b",
    math: "m", m: "m", "公式": "m",
    table: "t", t: "t", "表格": "t",
    list: "l", l: "l", "列表": "l",
    paragraph: "p", p: "p", text: "p", "段落": "p", "正文": "p",
    doc: "d", d: "d", "文档": "d",
};

function stripOmniQuotes(value: string): string {
    return value.trim().replace(/^['"]|['"]$/g, "");
}

function normalizeOmniTagValue(value: string): string {
    return String(value ?? "").trim().replace(/^#+|#+$/g, "").trim();
}

/**
 * 纯函数：从块/文档命中的 tag 字段或正文片段中提取 SiYuan 标签（#标签# 或 tag 字段的无井号 token）。
 * 优先读取内核 blocks.tag 字段；无 tag 字段时回退正文中的成对 #标签#，避免把普通正文里的 # 错当标签。
 */
export function extractOmniHitTags(hit: {tag?: string; content?: string}): string[] {
    const out: string[] = [];
    const push = (raw: string): void => {
        const value = normalizeOmniTagValue(raw);
        if (!value) return;
        if (/^[0-9a-fA-F]{3,8}$/.test(value)) return;
        if (!out.includes(value)) out.push(value);
    };
    const fromPaired = (raw: string | undefined): void => {
        if (!raw) return;
        const text = cleanSearchHighlight(raw);
        for (const m of text.matchAll(/#([^#\s<>]+)#/g)) push(m[1] || "");
    };
    if (hit.tag) {
        fromPaired(hit.tag);
        if (out.length === 0) {
            const text = cleanSearchHighlight(hit.tag);
            for (const token of text.split(/[\s,，、;；]+/)) push(token);
        }
    }
    if (hit.content) fromPaired(hit.content);
    return out;
}

/** 纯函数：全库块命中的标签过滤（层级语义与常用库本地搜索一致：父标签命中子标签）。 */
export function matchesOmniHitTag(hit: {tag?: string; content?: string}, tag: string | undefined): boolean {
    const expected = normalizeOmniTagValue(tag || "");
    if (!expected) return true;
    const tags = extractOmniHitTags(hit);
    if (tags.length === 0) return false;
    return matchesHierarchicalTag(tags, expected);
}

/**
 * 纯函数：全库命中的分类过滤（按 hPath 目录/末级分类匹配）。
 * - 含斜杠的分类值按 hPath 路径边界匹配（如 cat:工作/项目 命中 /工作/项目/预算）；
 * - 单段分类值匹配 hPath 中任一目录段（不含最后的文档标题），不匹配 /工作台 这类前缀污染；
 * - 无目录段的根文档不命中单段分类。
 */
export function matchesOmniCategoryScope(hPath: string, category: string | undefined): boolean {
    const query = String(category ?? "").trim().replace(/^\/+|\/+$/g, "");
    if (!query) return true;
    const hp = normalizeScopePath(hPath || "");
    if (query.includes("/")) return matchesOmniPathScope(hp, `/${query}`);
    const segments = hp.split("/").filter(Boolean);
    const dirs = segments.length > 1 ? segments.slice(0, -1) : [];
    const needle = query.toLowerCase();
    return dirs.some((segment) => segment.toLowerCase() === needle);
}

/**
 * 纯函数：从搜索输入中解析范围限定语法（in:路径 / path:路径 / book:笔记本 / type:块类型 / tag:标签 / #标签 / cat:分类 / -排除词）
 * - in:/path:、book:/box:、type:、tag:/#标签、cat:category/、-排除词 在全库块/文档检索中消费；
 * - tag: 按块 tag 字段（inline #标签#）后过滤；cat: 按 hPath 目录/末级分类匹配；
 * - 非法/空值 token（如 type:image、in:、tag:、cat:）不进入关键词且记入 unsupportedTokens，不再静默失效。
 */
export function parseOmniQueryScope(query: string): ParsedOmniQuery {
    const raw = query.trim();
    if (!raw) return {keyword: "", paths: []};

    const tokens = raw.split(/\s+/);
    const paths: string[] = [];
    let notebook: string | undefined;
    const types: Record<string, boolean> = {};
    let tag: string | undefined;
    let category: string | undefined;
    const excludeTokens: string[] = [];
    const unsupportedTokens: string[] = [];
    const cleanTokens: string[] = [];
    let sawScope = false;

    for (const token of tokens) {
        let m: RegExpMatchArray | null;
        if ((m = token.match(/^(?:in|path):(.*)$/i))) {
            sawScope = true;
            const p = stripOmniQuotes(m[1] || "");
            if (p) paths.push(p.startsWith("/") ? p : `/${p}`);
            else unsupportedTokens.push(token);
        } else if ((m = token.match(/^(?:book|box):(.*)$/i))) {
            sawScope = true;
            const b = stripOmniQuotes(m[1] || "");
            if (b) notebook = b;
            else unsupportedTokens.push(token);
        } else if ((m = token.match(/^tag:(.*)$/i))) {
            sawScope = true;
            const value = normalizeOmniTagValue(stripOmniQuotes(m[1] || ""));
            if (value) tag = value;
            else unsupportedTokens.push(token);
        } else if ((m = token.match(/^#([^\s#]+)#?$/)) && token.length > 1) {
            sawScope = true;
            const value = normalizeOmniTagValue(m[1] || "");
            if (value) tag = value;
            else unsupportedTokens.push(token);
        } else if ((m = token.match(/^(?:cat|category):(.*)$/i))) {
            sawScope = true;
            const value = stripOmniQuotes(m[1] || "").replace(/^\/+|\/+$/g, "");
            if (value) category = value;
            else unsupportedTokens.push(token);
        } else if (/^-(.+)$/.test(token) && token.length > 1) {
            sawScope = true;
            excludeTokens.push(token.slice(1).trim().toLowerCase());
        } else if ((m = token.match(/^type:(.*)$/i))) {
            sawScope = true;
            const rawType = stripOmniQuotes(m[1] || "").toLowerCase();
            const key = rawType ? OMNI_TYPE_KEYS[rawType] : undefined;
            if (key) types[key] = true;
            else unsupportedTokens.push(token);
        } else {
            cleanTokens.push(token);
        }
    }

    const keyword = cleanTokens.join(" ").trim();
    return {
        keyword,
        paths,
        notebook,
        ...(Object.keys(types).length > 0 ? {types} : {}),
        tag,
        category,
        excludeTokens: excludeTokens.length > 0 ? excludeTokens : undefined,
        ...(unsupportedTokens.length > 0 ? {unsupportedTokens} : {}),
        ...(sawScope && !keyword ? {missingKeyword: true} : {}),
    };
}

/** 纯函数：范围语法提示文案（空值：无提示） */
export function buildOmniScopeNotice(parsed: ParsedOmniQuery, t: (key: string, ...args: string[]) => string): string {
    const parts: string[] = [];
    if (parsed.missingKeyword) parts.push(t("omniScopeNeedKeyword"));
    if (parsed.tag || parsed.category) parts.push(t("omniScopeFiltered"));
    const unsupported = parsed.unsupportedTokens || [];
    if (unsupported.length > 0) parts.push(t("omniScopeUnsupported", unsupported.join(" ")));
    return parts.join(" ");
}

function normalizeScopePath(value: string): string {
    let s = value.trim().toLowerCase();
    if (!s.startsWith("/")) s = `/${s}`;
    if (s.length > 1) s = s.replace(/\/+$/, "");
    return s;
}

/** 纯函数：路径范围匹配（目录边界，避免 /工作 命中 /工作台） */
export function matchesOmniPathScope(hPath: string, scopePath: string): boolean {
    const sp = normalizeScopePath(scopePath);
    if (sp === "/") return true;
    const hp = normalizeScopePath(hPath);
    return hp === sp || hp.startsWith(`${sp}/`);
}

/** 纯函数：文档检索结果按 in:/book:/type:/tag:/cat:/排除词 二次过滤（在内核返回后强制生效） */
export function filterDocHitsByScope(hits: IDocSearchHit[], parsed: ParsedOmniQuery, resolvedNotebook?: string): IDocSearchHit[] {
    const hasTypes = Boolean(parsed.types && Object.keys(parsed.types).length > 0);
    if (hasTypes && !parsed.types?.d) return [];
    const notebookNeedle = (resolvedNotebook || parsed.notebook || "").trim().toLowerCase();
    const paths = parsed.paths || [];
    const excludes = parsed.excludeTokens || [];
    return hits.filter((hit) => {
        if (paths.length > 0 && !paths.some((p) => matchesOmniPathScope(hit.hPath, p))) return false;
        if (notebookNeedle && hit.box.trim().toLowerCase() !== notebookNeedle) return false;
        if (parsed.tag && !matchesOmniHitTag({tag: hit.tag}, parsed.tag)) return false;
        if (parsed.category && !matchesOmniCategoryScope(hit.hPath, parsed.category)) return false;
        if (excludes.length > 0) {
            const hay = `${hit.hPath}\n${hit.name}`.toLowerCase();
            if (excludes.some((token) => hay.includes(token))) return false;
        }
        return true;
    });
}

/** 纯函数：块检索结果按 in:/type:/tag:/cat:/排除词 二次过滤（守卫端点忽略范围参数或返回越界命中） */
export function filterBlockHitsByScope(hits: IBlockSearchHit[], parsed: ParsedOmniQuery): IBlockSearchHit[] {
    const types = parsed.types && Object.keys(parsed.types).length > 0 ? parsed.types : null;
    const paths = parsed.paths || [];
    const excludes = parsed.excludeTokens || [];
    return hits.filter((hit) => {
        if (paths.length > 0 && !paths.some((p) => matchesOmniPathScope(hit.hPath, p))) return false;
        if (types && !types[hit.type]) return false;
        if (parsed.tag && !matchesOmniHitTag({tag: hit.tag, content: hit.content}, parsed.tag)) return false;
        if (parsed.category && !matchesOmniCategoryScope(hit.hPath, parsed.category)) return false;
        if (excludes.length > 0) {
            const hay = cleanSearchHighlight(`${hit.content}\n${hit.hPath}`).toLowerCase();
            if (excludes.some((token) => hay.includes(token))) return false;
        }
        return true;
    });
}

async function resolveNotebookIdForScope(kernel: IKernelClient, notebook: string | undefined): Promise<string> {
    const needle = (notebook || "").trim().toLowerCase();
    if (!needle) return "";
    try {
        const raw: any = await kernel.request("lsNotebooks", {}, {latest: true, raceKey: "omni.allNotes.notebooks"});
        const list: any[] = Array.isArray(raw?.notebooks) ? raw.notebooks : (Array.isArray(raw) ? raw : []);
        for (const nb of list) {
            const id = typeof nb?.id === "string" ? nb.id : "";
            const name = typeof nb?.name === "string" ? nb.name : "";
            if ((id && id.toLowerCase() === needle) || (name && name.toLowerCase() === needle)) return id || notebook || "";
        }
    } catch { /* 笔记本列表不可用时退回原始值匹配 */ }
    return notebook || "";
}

/**
 * 智能推导从全域思源块/文档收录为常用语条目时的分类与标签治理元数据
 */
export function deriveOmniItemMetadata(entry: SearchEntry): { category: string; tags: string[]; recommendedAlias: string } {
    const rawPath = (entry.category || "").replace(/^\/+/, "").replace(/\.sy$/, "");
    const segments = rawPath.split("/").map((s) => s.trim()).filter(Boolean);

    // 分类：优先取倒数第二层目录或末级文档名
    let category = "思源收录";
    if (segments.length >= 2) {
        category = segments[segments.length - 1] || "思源收录";
    } else if (segments.length === 1) {
        category = segments[0] || "思源收录";
    }

    const tagsSet = new Set<string>();
    tagsSet.add("思源收录");

    // 将文档短名称作为溯源标签
    if (segments.length > 0) {
        const docName = segments[segments.length - 1];
        if (docName && docName.length <= 20 && docName !== category) {
            tagsSet.add(docName);
        }
    }

    if (entry.tags && Array.isArray(entry.tags)) {
        for (const t of entry.tags) {
            if (t && t !== "全库块" && t !== "全库笔记" && t !== "当前文档") {
                tagsSet.add(t);
            }
        }
    }

    // 智能推导推荐别名：若无别名，根据标题自动提取拼音首字母缩写
    let recommendedAlias = (entry.alias || "").trim();
    if (!recommendedAlias && entry.title) {
        try {
            const adapter = getPinyinAdapter();
            if (typeof adapter?.annotate === "function") {
                const anno = adapter.annotate({title: entry.title, alias: ""});
                if (anno && anno.pyi) {
                    recommendedAlias = anno.pyi.toLowerCase().slice(0, 8);
                }
            }
        } catch {
            recommendedAlias = "";
        }
        if (!recommendedAlias) {
            const words = entry.title.split(/[\s_-]+/).filter(Boolean);
            if (words.length >= 2 && words.every((w) => /^[a-zA-Z]/.test(w))) {
                recommendedAlias = words.map((w) => w[0]?.toLowerCase()).join("").slice(0, 8);
            }
        }
    }

    return {
        category,
        tags: Array.from(tagsSet).slice(0, 8),
        recommendedAlias,
    };
}

const HTML_ENTITY_DECODE_MAP: Record<string, string> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
};

/** 清除思源搜索结果中的高亮 <mark> / <span data-type="search-mark"> / <em> / <strong> / <br> 等行内标签、IAL 与 HTML 转义字符 */
export function cleanSearchHighlight(raw: string): string {
    if (!raw) return "";
    return raw
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<wbr\s*\/?>/gi, "")
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*)?\/?>/g, "")
        .replace(/\{:[^}\n]*\}/g, "")
        .replace(/&(nbsp|amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-fA-F]+);/gi, (full, name, dec, hex) => {
            if (name) return HTML_ENTITY_DECODE_MAP[name.toLowerCase()] ?? full;
            const code = dec ? Number(dec) : parseInt(hex, 16);
            if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
                try {
                    return String.fromCodePoint(code);
                } catch {
                    return full;
                }
            }
            return full;
        })
        .trim();
}

/**
 * 根据思源块类型与子类型规整 Kramdown 正文，保证在预览与插入时结构和语法着色保真
 */
export function normalizeBlockKramdown(type: string, subType: string | undefined, content: string): string {
    const trimmed = content.trim();
    if (!trimmed) return "";

    // 1. 代码块：确保包裹标准语言围栏
    if (type === "c") {
        if (/^```[\w+#.-]*\s*\n[\s\S]*\n```\s*$/.test(trimmed)) {
            return trimmed;
        }
        const lang = (subType || "").toLowerCase().trim();
        return `\`\`\`${lang}\n${trimmed}\n\`\`\``;
    }

    // 2. 标题块：若未带 # 标记，根据 subType (h1~h6) 补齐
    if (type === "h") {
        if (/^#{1,6}\s+/.test(trimmed)) {
            return trimmed;
        }
        const levelMatch = (subType || "").match(/^h([1-6])$/i);
        const level = levelMatch ? Number(levelMatch[1]) : 2;
        return `${"#".repeat(level)} ${trimmed}`;
    }

    // 3. 引述块：若未带 > 标记，自动增加引述前缀
    if (type === "b") {
        if (trimmed.startsWith(">")) return trimmed;
        return trimmed.split("\n").map((line) => `> ${line}`).join("\n");
    }

    // 4. 数学公式块
    if (type === "m") {
        if (trimmed.startsWith("$$") && trimmed.endsWith("$$")) return trimmed;
        return `$$\n${trimmed}\n$$`;
    }

    return trimmed;
}

/** 解析思源 14 位 YYYYMMDDHHmmss 或秒/毫秒时间戳为标准毫秒时间戳 */
export function parseSiYuanTimestamp(raw: string | undefined): number {
    if (!raw) return 0;
    const str = raw.trim();
    if (/^\d{14}$/.test(str)) {
        const year = Number(str.slice(0, 4));
        const month = Number(str.slice(4, 6)) - 1;
        const day = Number(str.slice(6, 8));
        const hour = Number(str.slice(8, 10));
        const min = Number(str.slice(10, 12));
        const sec = Number(str.slice(12, 14));
        const date = new Date(year, month, day, hour, min, sec);
        const time = date.getTime();
        return Number.isFinite(time) ? time : 0;
    }
    const num = Number(str);
    if (Number.isFinite(num) && num > 0) {
        return num > 1e11 ? num : num * 1000;
    }
    return 0;
}

/** 将官方 fullTextSearchBlock 返回的命中块转换为小驴常用统一 SearchEntry 模型 */
export function blockHitToSearchEntry(hit: IBlockSearchHit): SearchEntry {
    const cleanContent = cleanSearchHighlight(hit.content);
    const normalizedKramdown = normalizeBlockKramdown(hit.type, hit.subType, cleanContent);
    const summary = deriveSummary(cleanContent);
    const inferredType: ItemType = inferItemType(hit.type, hit.subType || "", cleanContent);

    // 标题：若块类型为 heading (h)，直接取正文；否则若有文档路径取路径最后一段+正文前缀
    let title = "";
    if (hit.type === "h") {
        title = deriveTitle(cleanContent.replace(/^#{1,6}\s*/, ""), inferredType, {});
    } else {
        const docName = safeDocTitleFromHPath(hit);
        const snippet = cleanContent.slice(0, 30).replace(/\s+/g, " ");
        title = docName ? `${docName}: ${snippet}` : deriveTitle(cleanContent, inferredType, {});
    }

    return {
        id: `xlc-omni-${hit.id}`,
        blockId: hit.id,
        libraryDocId: hit.rootId || hit.id,
        title,
        summary: summary || cleanContent.slice(0, 80),
        content: normalizedKramdown,
        isOmni: true,
        itemType: inferredType,
        category: hit.hPath || "全库内容",
        tags: ["全库块"],
        alias: "",
        createdAt: 0,
        updatedAt: parseSiYuanTimestamp(hit.updated),
        sourceDocId: hit.rootId || hit.id,
        sourceBlockId: hit.id,
        targetBlockId: hit.id,
    };
}

/** 纯函数：在给定块集合中进行关键词检索打分并返回命中的条目列表 */
export function scoreAndFilterBlocks(
    blocks: Array<{id: string; type: string; subtype?: string; kramdown: string}>,
    keyword: string,
    docId: string,
    docPath = "当前文档",
): SearchEntry[] {
    const tokens = splitSearchTokens(keyword);
    if (tokens.length === 0) return [];

    const matchedEntries: Array<{entry: SearchEntry; score: number}> = [];

    for (const b of blocks) {
        const kd = storedKramdownToBody(normalizeKramdownIal(b.kramdown)).trim();
        if (!kd) continue;

        const title = deriveTitle(kd, "text", {});
        const summary = deriveSummary(kd);
        const inferredType: ItemType = inferItemType(b.type, b.subtype || "", kd);

        const haystack = `${title}\n${summary}\n${kd}`.toLowerCase();
        let totalScore = 0;
        let allTokensMatch = true;

        for (const token of tokens) {
            const t = token.toLowerCase();
            const idx = haystack.indexOf(t);
            if (idx === -1) {
                allTokensMatch = false;
                break;
            }
            if (title.toLowerCase().includes(t)) {
                totalScore += 20;
            } else if (summary.toLowerCase().includes(t)) {
                totalScore += 10;
            } else {
                totalScore += 5;
            }
        }

        if (allTokensMatch && totalScore > 0) {
            const entry: SearchEntry = {
                id: `xlc-omni-${b.id}`,
                blockId: b.id,
                libraryDocId: docId,
                title,
                summary,
                content: kd,
                isOmni: true,
                itemType: inferredType,
                category: docPath,
                tags: ["当前文档"],
                alias: "",
                createdAt: 0,
                updatedAt: 0,
                sourceDocId: docId,
                sourceBlockId: b.id,
                targetBlockId: b.id,
            };
            matchedEntries.push({entry, score: totalScore});
        }
    }

    matchedEntries.sort((a, b) => b.score - a.score);
    return matchedEntries.map((m) => m.entry);
}

/** 检索当前打开文档中的块内容 */
export async function searchCurrentDocumentBlocks(
    kernel: IKernelClient,
    docId: string,
    keyword: string,
    options: OmniSearchOptions & {docPath?: string} = {},
): Promise<SearchEntry[]> {
    const k = keyword.trim();
    if (!k || !isBlockId(docId)) return [];

    const rawChildren = await kernel.request("getChildBlocks", {id: docId}, {
        latest: true,
        raceKey: "omni.currentDoc.children",
    });
    const childBlocks = parseChildBlocks(rawChildren);
    if (childBlocks.length === 0) return [];

    const limit = options.maxCurrentDocBlocks ?? 100;
    const targetBlocks = childBlocks.slice(0, limit);
    const blockIds = targetBlocks.map((b) => b.id);

    const rawKds = await kernel.request("getBlockKramdowns", {ids: blockIds, mode: "md"}, {
        latest: true,
        raceKey: "omni.currentDoc.kramdowns",
    });
    const kdsMap = parseBatchKramdowns(rawKds);

    const blockItems = targetBlocks.map((b) => {
        const entry: {id: string; type: string; subtype?: string; kramdown: string} = {
            id: b.id,
            type: b.type,
            kramdown: kdsMap[b.id] ?? "",
        };
        if (b.subtype !== undefined) entry.subtype = b.subtype;
        return entry;
    });

    return scoreAndFilterBlocks(blockItems, k, docId, options.docPath || "当前文档");
}

/** 文档检索核心：按 parsed 范围语法强制过滤（内核 searchDocs 不消费范围参数） */
async function searchDocsByParsed(
    kernel: IKernelClient,
    parsed: ParsedOmniQuery,
    options: OmniSearchOptions,
    resolvedNotebook = "",
): Promise<SearchEntry[]> {
    const actualQuery = parsed.keyword;
    if (!actualQuery) return [];
    if (parsed.types && Object.keys(parsed.types).length > 0 && !parsed.types.d) return [];

    const raw = await kernel.request("searchDocs", {k: actualQuery}, {
        latest: true,
        raceKey: "omni.allNotes.docs",
    });
    const hits = filterDocHitsByScope(parseDocSearch(raw), parsed, resolvedNotebook);
    const limit = options.maxAllNotesDocs ?? 30;

    return hits.slice(0, limit).map((hit) => {
        const title = safeDocTitleFromHPath(hit, hit.hPath);
        const entry: SearchEntry = {
            id: `xlc-omni-${hit.id}`,
            blockId: hit.id,
            libraryDocId: hit.id,
            title,
            summary: hit.hPath,
            content: hit.hPath,
            isOmni: true,
            itemType: inferTypeFromText(hit.hPath),
            category: "全库笔记",
            tags: ["全库笔记"],
            alias: "",
            createdAt: 0,
            updatedAt: 0,
            sourceDocId: hit.id,
            sourceBlockId: hit.id,
            targetBlockId: hit.id,
        };
        return entry;
    });
}

/** 检索全库文档（走官方 searchDocs 端点，并对 hPath / 笔记本 / type / 排除词 强制过滤） */
export async function searchAllNotesDocuments(
    kernel: IKernelClient,
    keyword: string,
    options: OmniSearchOptions = {},
): Promise<SearchEntry[]> {
    const k = keyword.trim();
    if (!k) return [];

    const parsed = parseOmniQueryScope(k);
    const resolvedNotebook = parsed.notebook ? await resolveNotebookIdForScope(kernel, parsed.notebook) : "";
    return searchDocsByParsed(kernel, parsed, options, resolvedNotebook);
}

/**
 * 纯函数：对思源全文本搜索返回的块列表进行多关键词相关度二次重排（Secondary Re-ranking · G42）
 * 标题与大纲块密集匹配优先，多词全部命中间距紧密优先，保持稳定原序。
 */
export function rerankBlockHits(hits: IBlockSearchHit[], query: string): IBlockSearchHit[] {
    const tokens = splitSearchTokens(query).map((t) => t.toLowerCase());
    if (tokens.length === 0 || hits.length <= 1) return hits;

    const scored = hits.map((hit, originalIndex) => {
        const cleanContent = cleanSearchHighlight(hit.content).toLowerCase();
        const docName = safeDocTitleFromHPath(hit.hPath).toLowerCase();
        let score = 0;

        let titleMatchCount = 0;
        let contentMatchCount = 0;

        for (const t of tokens) {
            if (hit.type === "h" && cleanContent.includes(t)) {
                titleMatchCount++;
            } else if (docName.includes(t)) {
                titleMatchCount++;
            }
            if (cleanContent.includes(t)) {
                contentMatchCount++;
            }
        }

        if (titleMatchCount === tokens.length) score += 50;
        else score += titleMatchCount * 20;

        if (contentMatchCount === tokens.length) score += 30;
        else score += contentMatchCount * 10;

        // 标题块本身具有概括性权重
        if (hit.type === "h") score += 10;
        if (hit.type === "c") score += 5;

        return { hit, score, originalIndex };
    });

    scored.sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex);
    return scored.map((s) => s.hit);
}

/** 块检索核心：按 parsed 范围语法构造内核参数并对返回命中做越界守卫过滤 */
async function searchBlocksByParsed(
    kernel: IKernelClient,
    parsed: ParsedOmniQuery,
    options: OmniSearchOptions,
    resolvedNotebook = "",
): Promise<SearchEntry[]> {
    const actualQuery = parsed.keyword;
    if (!actualQuery) return [];
    const limit = options.maxAllNotesBlocks ?? 30;

    const payload: Record<string, unknown> = {
        query: actualQuery,
        method: 0, // 0 = 关键词普通检索（零 SQL）
        orderBy: 7, // 7 = 官方内核原生相关度降序（按 FTS 相关性降序，对齐 SiYuan kernel/model/search.go）
        page: 1,
        pageSize: limit,
    };
    if (parsed.paths.length > 0) {
        payload.paths = parsed.paths;
    }
    const notebookFilter = resolvedNotebook || parsed.notebook;
    if (notebookFilter) {
        payload.notebook = notebookFilter;
    }
    if (parsed.types && Object.keys(parsed.types).length > 0) {
        payload.types = parsed.types;
    }

    const raw = await kernel.request("fullTextSearchBlock", payload, {
        latest: true,
        raceKey: "omni.allNotes.blocks",
    });

    const hits = filterBlockHitsByScope(parseFullTextSearch(raw), parsed);
    const reranked = rerankBlockHits(hits, actualQuery);
    return reranked.map(blockHitToSearchEntry);
}

/** 检索全库思源内容块（走官方 fullTextSearchBlock 端点，零 SQL） */
export async function searchAllNotesBlocks(
    kernel: IKernelClient,
    keyword: string,
    options: OmniSearchOptions = {},
): Promise<SearchEntry[]> {
    const k = keyword.trim();
    if (!k) return [];

    const parsed = parseOmniQueryScope(k);
    const resolvedNotebook = parsed.notebook ? await resolveNotebookIdForScope(kernel, parsed.notebook) : "";
    return searchBlocksByParsed(kernel, parsed, options, resolvedNotebook);
}

/** 全库统一检索：块内容优先，文档为辅 */
export async function searchAllNotesUnified(
    kernel: IKernelClient,
    keyword: string,
    options: OmniSearchOptions = {},
): Promise<SearchEntry[]> {
    const k = keyword.trim();
    if (!k) return [];

    // 解析一次并共享笔记本解析，避免块/文档两条路径重复查询或越界
    const parsed = parseOmniQueryScope(k);
    const resolvedNotebook = parsed.notebook ? await resolveNotebookIdForScope(kernel, parsed.notebook) : "";

    // 并行请求块级检索与文档检索
    const [blockEntries, docEntries] = await Promise.all([
        searchBlocksByParsed(kernel, parsed, options, resolvedNotebook).catch(() => []),
        searchDocsByParsed(kernel, parsed, options, resolvedNotebook).catch(() => []),
    ]);

    // 块结果优先，若块结果不足或有匹配文档，将文档放在块之后（且去重已存在的根文档）
    const seenBlockRoots = new Set(blockEntries.map((b) => b.sourceDocId));
    const supplementalDocs = docEntries.filter((d) => !seenBlockRoots.has(d.sourceDocId));

    return [...blockEntries, ...supplementalDocs];
}

/** 正文写入后需补回的块属性：除宿主维护的 id/updated 外全部保留（含 custom-* / bookmark / memo / name / alias）。 */
function restorableOmniBlockAttrs(attrs: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(attrs)) {
        if (name !== "id" && name !== "updated") out[name] = value;
    }
    return out;
}

/** 强制从内核 getBlockKramdown 拉取块真身 Markdown（剥离末尾宿主 IAL），拉取失败显式报错阻止盲写 */
export async function fetchBlockMarkdownForEdit(
    kernel: IKernelClient,
    blockId: string,
): Promise<{ok: true; markdown: string} | {ok: false; error: string}> {
    if (!isBlockId(blockId)) {
        return {ok: false, error: "invalid block ID"};
    }
    try {
        const res = await kernel.request<{kramdown?: unknown}>("getBlockKramdown", {id: blockId});
        const raw = res && typeof res.kramdown === "string" ? res.kramdown : "";
        if (!raw.trim()) {
            return {ok: false, error: "无法读取原块内容（块可能已被删除或为空）"};
        }
        const clean = storedKramdownToBody(raw).replace(/\n\{:[^{}]*\}\s*$/, "").trim();
        if (!clean.trim()) {
            return {ok: false, error: "无法提取原块正文内容，已阻止盲写"};
        }
        return {ok: true, markdown: clean};
    } catch (e: any) {
        return {ok: false, error: formatKernelErrorForUser(e, "读取原块内容失败，已阻止快编")};
    }
}

/** 校验全域块内容更新（遵循单块写前边界，防止多行结构损坏思源块层级） */
export function validateOmniBlockUpdate(content: string): {valid: boolean; error?: string} {
    const err = bodyWriteRestriction(content);
    if (err) {
        return {valid: false, error: err};
    }
    return {valid: true};
}

/** 纯函数安全调用思源 updateBlock 端点更新块内容（复用 library.ts 模式：写前快照属性，写后精准回补） */
export async function updateDocBlock(
    kernel: IKernelClient,
    blockId: string,
    newKramdown: string,
): Promise<{success: boolean; error?: string}> {
    const validation = validateOmniBlockUpdate(newKramdown);
    if (!validation.valid) {
        return {success: false, error: validation.error};
    }
    if (!isBlockId(blockId)) {
        return {success: false, error: "invalid block ID"};
    }
    // B-006：单行正文若以 `{{` 开头会被内核解析为嵌入查询块并改写块类型；
    // 与库条目写入共用 guardEmbedLines，在行首 `{{` 前垫 ZWSP（读回由 storedKramdownToBody 剥离）。
    const guardedKramdown = guardEmbedLines(newKramdown);
    try {
        await assertBlockWritable(kernel, blockId, "快编更新块");
        const oldAttrs = parseAttrs(await kernel.request("getBlockAttrs", {id: blockId}));
        const attrsToRestore = restorableOmniBlockAttrs(oldAttrs);
        await kernel.request("updateBlock", {
            id: blockId,
            dataType: "markdown",
            data: guardedKramdown,
        }, {
            latest: true,
            raceKey: `omni.updateBlock.${blockId}`,
        });
        // updateBlock 重建块会丢掉块属性（真内核实测），正文写入后原样补回全部用户属性。
        if (Object.keys(attrsToRestore).length > 0) {
            await kernel.request("setBlockAttrs", {
                id: blockId,
                attrs: attrsToRestore,
            }, {
                maxRetries: 0,
            });
        }
        return {success: true};
    } catch (e: any) {
        return {success: false, error: formatKernelErrorForUser(e, "更新块失败，请稍后重试")};
    }
}

/** 全域内容搜索服务包装类 */
export class OmniSearchService {
    constructor(
        private readonly kernel: IKernelClient,
        private readonly getActiveDoc: () => {docId: string; hPath?: string} | null,
    ) {}

    async searchInCurrentDoc(keyword: string): Promise<SearchEntry[]> {
        const active = this.getActiveDoc();
        if (!active || !active.docId) return [];
        try {
            return await searchCurrentDocumentBlocks(this.kernel, active.docId, keyword, {docPath: active.hPath});
        } catch {
            return [];
        }
    }

    async searchInAllNotes(keyword: string): Promise<SearchEntry[]> {
        return searchAllNotesUnified(this.kernel, keyword);
    }

    async searchInAllNotesDocs(keyword: string): Promise<SearchEntry[]> {
        return searchAllNotesDocuments(this.kernel, keyword);
    }

    async searchInAllNotesBlocks(keyword: string): Promise<SearchEntry[]> {
        return searchAllNotesBlocks(this.kernel, keyword);
    }

    async getBlockMarkdown(blockId: string): Promise<{ok: true; markdown: string} | {ok: false; error: string}> {
        return fetchBlockMarkdownForEdit(this.kernel, blockId);
    }

    async updateBlockContent(blockId: string, newContent: string): Promise<{success: boolean; error?: string}> {
        return updateDocBlock(this.kernel, blockId, newContent);
    }

    async getAdjacentBlocks(blockId: string, docId: string): Promise<AdjacentBlocksContext | null> {
        return fetchAdjacentBlocks(this.kernel, blockId, docId);
    }
}

export interface AdjacentBlockItem {
    id: string;
    type: string;
    content: string;
}

export interface AdjacentBlocksContext {
    prev?: AdjacentBlockItem;
    current: AdjacentBlockItem;
    next?: AdjacentBlockItem;
}

/**
 * 纯函数：查询当前思源块在所属源文档中的前后相邻上下文块（前后句子/段落探针）
 */
export async function fetchAdjacentBlocks(
    kernel: IKernelClient,
    blockId: string,
    docId: string,
): Promise<AdjacentBlocksContext | null> {
    if (!isBlockId(blockId) || !isBlockId(docId)) return null;

    try {
        const rawChildren = await kernel.request("getChildBlocks", {id: docId}, {
            latest: true,
            raceKey: `omni.adjacent.${blockId}`,
        });
        const children = parseChildBlocks(rawChildren);
        const idx = children.findIndex((c) => c.id === blockId);
        if (idx === -1) {
            // 若不是直接顶层子块，只读回自身
            const selfKd = await kernel.request<{kramdown?: string}>("getBlockKramdown", {id: blockId});
            return {
                current: {
                    id: blockId,
                    type: "text",
                    content: cleanSearchHighlight(storedKramdownToBody(normalizeKramdownIal(selfKd?.kramdown || ""))),
                },
            };
        }

        const idsToFetch: string[] = [];
        const prevBlock = idx > 0 ? children[idx - 1] : undefined;
        const currentBlock = children[idx]!;
        const nextBlock = idx < children.length - 1 ? children[idx + 1] : undefined;

        if (prevBlock) idsToFetch.push(prevBlock.id);
        idsToFetch.push(currentBlock.id);
        if (nextBlock) idsToFetch.push(nextBlock.id);

        const rawKds = await kernel.request("getBlockKramdowns", {ids: idsToFetch, mode: "md"}, {
            latest: true,
            raceKey: `omni.adjacentKds.${blockId}`,
        });
        const kdsMap = parseBatchKramdowns(rawKds);
        const stripAdjacentKd = (raw: string | undefined): string =>
            cleanSearchHighlight(storedKramdownToBody(normalizeKramdownIal(raw || "")));

        return {
            prev: prevBlock ? {
                id: prevBlock.id,
                type: prevBlock.type,
                content: stripAdjacentKd(kdsMap[prevBlock.id]),
            } : undefined,
            current: {
                id: currentBlock.id,
                type: currentBlock.type,
                content: stripAdjacentKd(kdsMap[currentBlock.id]),
            },
            next: nextBlock ? {
                id: nextBlock.id,
                type: nextBlock.type,
                content: stripAdjacentKd(kdsMap[nextBlock.id]),
            } : undefined,
        };
    } catch {
        return null;
    }
}
