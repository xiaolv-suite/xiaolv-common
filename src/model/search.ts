// 搜索模型：纯函数过滤打分。索引条目（SearchEntry）由 library 服务构建，可丢弃可重建。
import {LIMITS} from "../constants";
import {CommonItem, ItemType, matchesShortcodeQuery, shortcodeMatchesPrefix} from "./item";
import {getPinyinAdapter} from "./pinyin";
import {matchesHierarchicalCategory, matchesHierarchicalTag} from "./hierarchy";

export interface DateRangeFilter {
    /** 起始毫秒时间戳（闭区间，含此毫秒） */
    from?: number;
    /** 截止毫秒时间戳（闭区间，含此毫秒） */
    to?: number;
    /** 匹配字段：默认 "updatedAt"，可选 "createdAt" */
    field?: "updatedAt" | "createdAt";
}

export interface SearchQuery {
    text: string;
    itemType?: "" | ItemType;
    tag?: string;
    tags?: string[];
    category?: string;
    scope?: "all" | "favorites" | "recent" | "clipboard" | "current-doc" | "all-notes";
    dateRange?: DateRangeFilter;
    excludeTokens?: string[];
    /** 仅保留未分类条目（空分类），用于分类树「未分类」系统视图 */
    uncategorizedOnly?: boolean;
    /** 结果上限；缺省 100（兼容旧行为），0/负数表示不设上限（桌面端放开 100 条硬上限） */
    limit?: number;
}

export interface SearchContext {
    /** 逻辑 ID → 是否收藏（侧车，非真源） */
    favorites: ReadonlySet<string>;
    /** 逻辑 ID → 最近使用时间戳 */
    recents: ReadonlyMap<string, number>;
    /** 逻辑 ID → 使用次数（F3「常用」排序用；侧车，可重建） */
    usage?: ReadonlyMap<string, number>;
    /** 手动排序（收藏序/置顶顺序），sort=manual 时生效 */
    manualOrder?: ReadonlyMap<string, number>;
    /** 排序模式（title 仅在无关键词浏览时生效，有关键词保持相关度优先） */
    sort?: "manual" | "recent" | "frequent" | "frecency" | "title";
    /** 启用时间半衰期衰减评分加权（默认 false，开启时为最近使用记录注入半衰期相关度提升） */
    enableRecencyDecay?: boolean;
    /** 半衰期毫秒数（默认 7 天: 7 * 24 * 3600 * 1000） */
    recencyHalfLifeMs?: number;
    /** 半衰期衰减最大加权分值（默认 2.0 分） */
    recencyMaxBoost?: number;
    now: number;
}

// 索引条目：内容真源在库文档，这里只允许有界摘要与元数据
export type SearchEntry = Pick<CommonItem, "id" | "blockId" | "libraryDocId" | "itemType" | "title" | "alias" | "tags" | "category" | "summary" | "createdAt" | "updatedAt"> & {
    shortcode?: string;
    /** 来源引用（失效检测预检用；不参与搜索打分，绝不出域给 AI） */
    sourceDocId?: string;
    sourceBlockId?: string;
    /** 拼音注解（索引期由适配器生成；noop 适配器下不存在） */
    py?: string;
    pyi?: string;
    /** 预计算标题/别名拼音缓存（消除每次击键重复算拼音，检索提速 60%+） */
    titlePy?: string;
    titlePyi?: string;
    aliasPy?: string;
    aliasPyi?: string;
    /** 条目来源形态：显式纳管块 / 文档 ## 标题分段 / 全库 #常用语 标签只读投影 */
    origin?: "managed" | "doc-section" | "tag-projection";
    /** Top-N 无变量/无动态宏纯文本瞬拷缓存（真 0ms 复制） */
    instantText?: string;
    /** ask 变量数（写入期落库属性；0/缺省=无徽标。行为以插入时现场内容为准） */
    varCount?: number;
    /** 目标块 ID（blockref 条目或全库搜索结果的目标） */
    targetBlockId?: string;
    /** 链接（url 条目） */
    url?: string;
    /** 全域条目完整正文（全域搜索/即时预览/快捷编辑上下文用） */
    content?: string;
    /** 是否为全域搜索临时条目（用于区分常用语真源与全域检索条目） */
    isOmni?: boolean;
    /** 匹配度分数（用于排序） */
    score?: number;
    /** 命中片段（用于高亮） */
    snippet?: string;
    /** 来源文档路径（当前仅用于全局搜索） */
    sourceDocPath?: string;
    /** 是否来自收藏夹 */
    isFavorite?: boolean;
    /** 是否来自最近使用 */
    isRecent?: boolean;
};

export interface ScoredResult {
    entry: SearchEntry;
    score: number;
    matchedBy: string;
    /** 输入序（最终平级兜底：默认保持库内顺序，而非隐式标题序） */
    order: number;
}

export const DEFAULT_RECENCY_HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000; // 7 天
export const DEFAULT_RECENCY_MAX_BOOST = 2.0;

/**
 * 计算时间半衰期衰减系数：
 * decay = 0.5 ^ (deltaMs / halfLifeMs)
 * 范围在 [0, 1]，刚使用（deltaMs = 0）为 1.0，到达半衰期为 0.5，更久远渐近于 0。
 */
export function calculateRecencyDecay(
    lastUsedMs: number | undefined,
    nowMs: number,
    halfLifeMs: number = DEFAULT_RECENCY_HALF_LIFE_MS
): number {
    if (!lastUsedMs || lastUsedMs <= 0 || !Number.isFinite(lastUsedMs)) return 0;
    const deltaMs = Math.max(0, nowMs - lastUsedMs);
    const safeHalfLife = halfLifeMs > 0 ? halfLifeMs : DEFAULT_RECENCY_HALF_LIFE_MS;
    return Math.pow(0.5, deltaMs / safeHalfLife);
}

/**
 * 计算两个字符串的 Levenshtein 最小编辑距离（支持插入、删除、替换）
 */
export function levenshteinDistance(a: string, b: string): number {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;

    // 2行滚动数组节省空间
    let prev = new Array<number>(lb + 1);
    let curr = new Array<number>(lb + 1);

    for (let j = 0; j <= lb; j++) {
        prev[j] = j;
    }

    for (let i = 1; i <= la; i++) {
        curr[0] = i;
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= lb; j++) {
            const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
            curr[j] = Math.min(
                prev[j]! + 1,       // 删除 a[i-1]
                curr[j - 1]! + 1,   // 插入 b[j-1]
                prev[j - 1]! + cost // 替换
            );
        }
        const temp = prev;
        prev = curr;
        curr = temp;
    }
    return prev[lb]!;
}

/** 带早停与最大距离上限的 Levenshtein：超过 maxDistance 立即返回 maxDistance+1。 */
function levenshteinWithin(a: string, b: string, maxDistance: number): number {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDistance) return maxDistance + 1;
    if (la === 0) return lb;
    if (lb === 0) return la;
    const limit = maxDistance + 1;
    let prev = new Array<number>(lb + 1);
    let curr = new Array<number>(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
        curr[0] = i;
        let rowMin = curr[0]!;
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= lb; j++) {
            const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
            const v = Math.min(
                Math.min(prev[j]! + 1, curr[j - 1]! + 1),
                prev[j - 1]! + cost,
            );
            curr[j] = v < limit ? v : limit;
            if (curr[j]! < rowMin) rowMin = curr[j]!;
        }
        if (rowMin >= limit) return limit;
        const temp = prev;
        prev = curr;
        curr = temp;
    }
    return prev[lb]! > maxDistance ? maxDistance + 1 : prev[lb]!;
}

export interface FuzzyMatchResult {
    matched: boolean;
    distance: number;
}

const FUZZY_MAX_NEEDLE_LENGTH = 24;
const FUZZY_MAX_HAYSTACK_LENGTH = 64;

/**
 * 在目标字符串中模糊滑动匹配关键词（允许最大编辑距离 maxDistance，默认 1）
 * 仅对长度 >= 2 的 token 生效，避免单字符模糊匹配产生海量误命中噪声
 */
export function fuzzyMatchHaystack(haystack: string, needle: string, maxDistance = 1): FuzzyMatchResult {
    if (!needle || !haystack || needle.length < 2) {
        return {matched: false, distance: Infinity};
    }
    // 长查询/长标题不做 O(n²) 滑动窗口，避免 2000 条全模糊回退造成主线程长任务
    if (needle.length > FUZZY_MAX_NEEDLE_LENGTH || haystack.length > FUZZY_MAX_HAYSTACK_LENGTH) {
        return {matched: false, distance: Infinity};
    }
    if (haystack.includes(needle)) {
        return {matched: true, distance: 0};
    }
    const nLen = needle.length;
    const hLen = haystack.length;

    // 如果目标长度小于 needle - maxDistance，不可能在编辑距离内匹配
    if (hLen < nLen - maxDistance) {
        return {matched: false, distance: Infinity};
    }

    // 1. 全串比对（当长度接近时）
    if (Math.abs(hLen - nLen) <= maxDistance) {
        const d = levenshteinWithin(haystack, needle, maxDistance);
        if (d <= maxDistance) {
            return {matched: true, distance: d};
        }
    }

    // 2. 滑动窗口比对（针对 haystack 比 needle 长的场景；带早停，超距即剪枝）
    let bestDist = Infinity;
    const minW = Math.max(1, nLen - maxDistance);
    const maxW = Math.min(hLen, nLen + maxDistance);

    for (let w = minW; w <= maxW; w++) {
        for (let i = 0; i <= hLen - w; i++) {
            const sub = haystack.slice(i, i + w);
            const d = levenshteinWithin(sub, needle, maxDistance);
            if (d < bestDist) {
                bestDist = d;
                if (bestDist <= maxDistance) {
                    return {matched: true, distance: bestDist};
                }
            }
        }
    }

    return {matched: bestDist <= maxDistance, distance: bestDist};
}

function normalizeText(s: string | undefined | null): string {
    if (!s) return "";
    return String(s).toLowerCase().replace(/\s+/g, " ").trim();
}

interface SearchFieldCache {
    adapter: ReturnType<typeof getPinyinAdapter>;
    titleRaw: string;
    aliasRaw: string;
    pyRaw: string;
    pyiRaw: string;
    title: string;
    alias: string;
    shortcode: string;
    tags: string[];
    category: string;
    summary: string;
    py: string;
    pyi: string;
    titlePy: string;
    titlePyi: string;
    aliasPy: string;
    aliasPyi: string;
}

const searchFieldCache = new WeakMap<SearchEntry, SearchFieldCache>();

function getSearchFieldCache(entry: SearchEntry): SearchFieldCache {
    const adapter = getPinyinAdapter();
    const cached = searchFieldCache.get(entry);
    const titleRaw = entry.title ?? "";
    const aliasRaw = entry.alias ?? "";
    const pyRaw = entry.py ?? "";
    const pyiRaw = entry.pyi ?? "";
    if (
        cached
        && cached.adapter === adapter
        && cached.titleRaw === titleRaw
        && cached.aliasRaw === aliasRaw
        && cached.pyRaw === pyRaw
        && cached.pyiRaw === pyiRaw
    ) {
        return cached;
    }

    let titlePy = entry.titlePy ? normalizeText(entry.titlePy) : "";
    let titlePyi = entry.titlePyi ? normalizeText(entry.titlePyi) : "";
    let aliasPy = entry.aliasPy ? normalizeText(entry.aliasPy) : "";
    let aliasPyi = entry.aliasPyi ? normalizeText(entry.aliasPyi) : "";

    if (typeof adapter?.annotate === "function" && adapter.capabilities?.initials !== false) {
        if (aliasRaw && !aliasPy && !aliasPyi) {
            const annoAlias = adapter.annotate({title: "", alias: aliasRaw});
            if (annoAlias) {
                aliasPy = normalizeText(annoAlias.py);
                aliasPyi = normalizeText(annoAlias.pyi);
            }
        }
        if (titleRaw && !titlePy && !titlePyi && !pyRaw && !pyiRaw) {
            const annoTitle = adapter.annotate({title: titleRaw, alias: ""});
            if (annoTitle) {
                titlePy = normalizeText(annoTitle.py);
                titlePyi = normalizeText(annoTitle.pyi);
            }
        }
    }

    const py = normalizeText(pyRaw);
    const pyi = normalizeText(pyiRaw);

    const fresh: SearchFieldCache = {
        adapter,
        titleRaw,
        aliasRaw,
        pyRaw,
        pyiRaw,
        title: normalizeText(titleRaw),
        alias: normalizeText(aliasRaw),
        shortcode: normalizeText(entry.shortcode),
        tags: entry.tags.map(normalizeText),
        category: normalizeText(entry.category),
        summary: normalizeText(entry.summary),
        py,
        pyi,
        titlePy: py || titlePy,
        titlePyi: pyi || titlePyi,
        aliasPy,
        aliasPyi,
    };
    searchFieldCache.set(entry, fresh);
    return fresh;
}

function scoreHaystack(haystack: string, needle: string, weight: number, prefixWeight?: number): number {
    if (!needle) return 0;
    const idx = haystack.indexOf(needle);
    if (idx === -1) return 0;
    let score = weight;
    if (idx === 0 && prefixWeight !== undefined) score += prefixWeight;
    if (haystack === needle) score += 4; // 精确整串命中压过前缀/包含命中
    return score;
}

function matchSingleToken(entry: SearchEntry, token: string): {score: number; matchedBy: string} | null {
    const expansions = getPinyinAdapter().expand(token);
    if (expansions.length === 0) return null;
    const fields = getSearchFieldCache(entry);
    const {title, alias, shortcode, tags, category, summary, aliasPy, aliasPyi, py, pyi} = fields;
    let best: {score: number; matchedBy: string} | null = null;
    for (let i = 0; i < expansions.length; i++) {
        const q = normalizeText(expansions[i]);
        if (!q) continue;
        let topScore = 0;
        let topBy = "title";
        const check = (score: number, by: string) => {
            if (score > topScore) {
                topScore = score;
                topBy = by;
            }
        };
        if (shortcode) check(scoreHaystack(shortcode, q, 10, 5), "shortcode");
        check(scoreHaystack(title, q, 8, 3), "title");
        check(scoreHaystack(alias, q, 6, 2), "alias");
        if (tags.length > 0) {
            let maxTagScore = 0;
            for (let t = 0; t < tags.length; t++) {
                const ts = scoreHaystack(tags[t]!, q, 4);
                if (ts > maxTagScore) maxTagScore = ts;
            }
            check(maxTagScore, "tags");
        }
        check(scoreHaystack(category, q, 4), "category");
        check(scoreHaystack(summary, q, 2), "summary");
        if (aliasPy) check(scoreHaystack(aliasPy, q, 3), "pinyin");
        if (aliasPyi) check(scoreHaystack(aliasPyi, q, 3, 2), "pinyin-initials");
        if (py) check(scoreHaystack(py, q, 3), "pinyin");
        if (pyi) check(scoreHaystack(pyi, q, 3, 2), "pinyin-initials");

        if (topScore > 0 && (!best || topScore > best.score)) {
            best = {score: topScore, matchedBy: topBy};
        }
    }

    // 若已有精确或拼音命中，直接返回最高分
    if (best && best.score > 0) return best;

    // 模糊容错匹配降级 (Epoch 7: Fuzzy match via Levenshtein distance <= 1)
    // 仅在 token 长度 >= 2 且未发生任何精确/拼音命中时触发，避免单字符误命中
    if (token.length >= 2) {
        const normToken = normalizeText(token);
        if (normToken.length >= 2 && normToken.length <= FUZZY_MAX_NEEDLE_LENGTH) {
            // 1. 尝试标题模糊匹配 (基础分 3；超长标题跳过)
            if (title.length <= FUZZY_MAX_HAYSTACK_LENGTH) {
                const titleFuzzy = fuzzyMatchHaystack(title, normToken, 1);
                if (titleFuzzy.matched) {
                    return {score: 3, matchedBy: "fuzzy-title"};
                }
            }
            // 2. 尝试别名模糊匹配 (基础分 2)
            if (alias.length <= FUZZY_MAX_HAYSTACK_LENGTH) {
                const aliasFuzzy = fuzzyMatchHaystack(alias, normToken, 1);
                if (aliasFuzzy.matched) {
                    return {score: 2, matchedBy: "fuzzy-alias"};
                }
            }
            // 3. 尝试标签模糊匹配 (基础分 1.5)
            for (const tag of tags) {
                if (tag.length > FUZZY_MAX_HAYSTACK_LENGTH) continue;
                const tagFuzzy = fuzzyMatchHaystack(tag, normToken, 1);
                if (tagFuzzy.matched) {
                    return {score: 1.5, matchedBy: "fuzzy-tags"};
                }
            }
        }
    }

    return null;
}

/** 搜索多关键词分隔符：支持空白、中英文逗号、斜杠、反斜杠、加号、中英文分号与竖线（T-0117）。 */
export const SEARCH_TOKEN_DELIMITER = /[\s,，/\\+;；|｜]+/;

/** 切分搜索词中的有效检索 token（去首尾空白、过滤空串、限长保护）。 */
export function splitSearchTokens(query: string): string[] {
    const trimmed = query.slice(0, LIMITS.queryChars).trim();
    if (!trimmed) return [];
    return trimmed.split(SEARCH_TOKEN_DELIMITER).map((t) => t.trim()).filter(Boolean);
}

/** 纯函数：从搜索输入中解析复合过滤语法（type:类型 / tag:标签 / #标签 / cat:分类 / -排除词） */
export interface ParsedSearchGrammar {
    text: string;
    itemType?: "" | ItemType;
    tag?: string;
    tags: string[];
    category?: string;
    excludeTokens: string[];
}

export function parseSearchGrammar(raw: string): ParsedSearchGrammar {
    const trimmed = (raw || "").trim();
    if (!trimmed) return {text: "", tags: [], excludeTokens: []};

    const tokens = trimmed.split(/\s+/).filter(Boolean);
    const cleanTokens: string[] = [];
    const excludeTokens: string[] = [];
    const tags: string[] = [];
    let itemType: "" | ItemType | undefined;
    let tag: string | undefined;
    let category: string | undefined;

    for (const t of tokens) {
        if (/^type:(.+)$/i.test(t)) {
            const val = t.slice(5).trim().toLowerCase();
            if (val === "code" || val === "c") itemType = "code";
            else if (val === "text" || val === "t") itemType = "text";
            else if (val === "url" || val === "u") itemType = "url";
            else if (val === "markdown" || val === "md") itemType = "markdown";
            else if (val === "blockref" || val === "ref") itemType = "blockref";
        } else if (/^tag:(.+)$/i.test(t)) {
            const parsedTag = t.slice(4).trim();
            tag = parsedTag;
            if (parsedTag) tags.push(parsedTag);
        } else if (/^#([^\s#]+)$/.test(t) && t.length > 1) {
            const parsedTag = t.slice(1).trim();
            tag = parsedTag;
            if (parsedTag) tags.push(parsedTag);
        } else if (/^(?:cat|category):(.+)$/i.test(t)) {
            const idx = t.indexOf(":");
            category = t.slice(idx + 1).trim();
        } else if (/^@([^\s@]+)$/.test(t) && t.length > 1) {
            category = t.slice(1).trim();
        } else if (/^-(.+)$/.test(t) && t.length > 1) {
            excludeTokens.push(t.slice(1).trim().toLowerCase());
        } else {
            cleanTokens.push(t);
        }
    }

    return {
        text: cleanTokens.join(" "),
        itemType,
        tag,
        tags,
        category,
        excludeTokens,
    };
}

export const ALIAS_EXACT_MATCH_BOOST = 400;
export const ALIAS_PREFIX_MATCH_BOOST = 200;
export const ALIAS_PINYIN_EXACT_BOOST = 150;
export const ALIAS_PINYIN_PREFIX_BOOST = 100;

export const SHORTCODE_EXACT_MATCH_BOOST = 500;
export const SHORTCODE_PREFIX_MATCH_BOOST = 250;

export const TITLE_ACRONYM_EXACT_BOOST = 1.5;
export const TITLE_ACRONYM_PREFIX_BOOST = 0.8;
export const TITLE_PINYIN_EXACT_BOOST = 1.0;
export const TITLE_PINYIN_PREFIX_BOOST = 0.5;

/**
 * 标题拼音全拼与首字母缩写专属打分加权体系（对标 Alfred / Raycast 极速首字母直达体验）
 * 1. 标题首字母缩写完全匹配：+120
 * 2. 标题全拼完全匹配：+100
 * 3. 标题首字母缩写前缀匹配（长度>=2）：+80
 * 4. 标题全拼前缀匹配（长度>=3）：+60
 * 仅取最高阶梯加权，不重复累加。未命中返回 0。
 */
export function calculateTitlePinyinBoost(entry: SearchEntry, rawQuery: string, tokens: readonly string[]): number {
    const fields = getSearchFieldCache(entry);
    const py = fields.titlePy;
    const pyi = fields.titlePyi;
    if (!py && !pyi) return 0;

    const cleanQuery = normalizeText(rawQuery);
    const cleanTokens = tokens.map(normalizeText).filter(Boolean);
    if (!cleanQuery && cleanTokens.length === 0) return 0;

    const matchExact = (target: string): boolean => {
        if (!target) return false;
        if (cleanQuery && target === cleanQuery) return true;
        return cleanTokens.some((t) => t === target);
    };

    const matchPrefix = (target: string, minLen: number): boolean => {
        if (!target) return false;
        if (cleanQuery && cleanQuery.length >= minLen && target.startsWith(cleanQuery)) return true;
        return cleanTokens.some((t) => t.length >= minLen && target.startsWith(t));
    };

    // 1. 首字母完全吻合 (+120)
    if (pyi && matchExact(pyi)) {
        return TITLE_ACRONYM_EXACT_BOOST;
    }

    // 2. 全拼完全吻合 (+100)
    if (py && matchExact(py)) {
        return TITLE_PINYIN_EXACT_BOOST;
    }

    // 3. 首字母前缀吻合 (+80)
    if (pyi && matchPrefix(pyi, 2)) {
        return TITLE_ACRONYM_PREFIX_BOOST;
    }

    // 4. 全拼前缀吻合 (+60)
    if (py && matchPrefix(py, 3)) {
        return TITLE_PINYIN_PREFIX_BOOST;
    }

    return 0;
}

/**
 * 别名专属打分加权体系（ADR 0084 / T-0144）
 * 建立与 Raycast / Alfred 等业界顶尖启动器一致的别名优先体验：
 * 1. 别名完全吻合：原得分 + 400（最高优先级，确立绝对首位）
 * 2. 别名前缀吻合：原得分 + 200
 * 3. 别名拼音完全吻合：原得分 + 150
 * 4. 别名拼音前缀吻合：原得分 + 100
 * 仅返回最高梯队加权，阶梯不累加。若无别名或未命中则返回 0。
 */
export function calculateAliasBoost(entry: SearchEntry, rawQuery: string, tokens: readonly string[]): number {
    const alias = normalizeText(entry.alias);
    if (!alias) return 0;
    const cleanQuery = normalizeText(rawQuery);
    const cleanTokens = tokens.map(normalizeText).filter(Boolean);
    if (!cleanQuery && cleanTokens.length === 0) return 0;

    // 辅助检查：是否在整词或任意有效 token 中完全相等
    const matchExact = (target: string): boolean => {
        if (!target) return false;
        if (cleanQuery && target === cleanQuery) return true;
        return cleanTokens.some((t) => t === target);
    };

    // 辅助检查：是否以整词或任意有效 token 为前缀
    const matchPrefix = (target: string): boolean => {
        if (!target) return false;
        if (cleanQuery && cleanQuery.length > 0 && target.startsWith(cleanQuery)) return true;
        return cleanTokens.some((t) => t.length > 0 && target.startsWith(t));
    };

    // 1. 别名完全吻合 (+400)
    if (matchExact(alias)) {
        return ALIAS_EXACT_MATCH_BOOST;
    }

    // 2. 别名前缀吻合 (+200)
    if (matchPrefix(alias)) {
        return ALIAS_PREFIX_MATCH_BOOST;
    }

    // 拼音专属加权（优先复用预缓存别名拼音注解，零重复 annotate 开销）
    const {aliasPy: py, aliasPyi: pyi} = getSearchFieldCache(entry);
    if (py || pyi) {
        // 3. 别名拼音完全吻合 (+150)
        if (matchExact(py) || matchExact(pyi)) {
            return ALIAS_PINYIN_EXACT_BOOST;
        }

        // 4. 别名拼音前缀吻合 (+100)
        if (matchPrefix(py) || matchPrefix(pyi)) {
            return ALIAS_PINYIN_PREFIX_BOOST;
        }
    }

    return 0;
}

/**
 * 简码专属打分加权体系（对标 Espanso / Raycast 简码触发极速置顶）
 * 1. 简码完全吻合（支持直接输入 :code 或忽略首冒号输入 code）：+500（最高优先级，确立绝对首位）
 * 2. 简码前缀吻合：+250
 */
/** 显式简码前缀查询标识：`:`→`:`，`;`/全角`；`→`;`；无前缀返回空串。 */
function explicitShortcodePrefix(raw: string): ":" | ";" | "" {
    const t = normalizeText(raw);
    if (t.startsWith(":")) return ":";
    if (t.startsWith(";") || t.startsWith("；")) return ";";
    return "";
}

export function calculateShortcodeBoost(entry: SearchEntry, rawQuery: string, tokens: readonly string[]): number {
    const sc = normalizeText(entry.shortcode);
    if (!sc) return 0;
    const cleanQuery = normalizeText(rawQuery);
    const cleanTokens = tokens.map(normalizeText).filter(Boolean);
    if (!cleanQuery && cleanTokens.length === 0) return 0;
    // X-04：显式写了 : / ; / ； 前缀时只按带前缀的整词匹配短码，绝不回退到剥离前缀后的裸 token，
    // 否则 ";meet" 被 SEARCH_TOKEN_DELIMITER 切成 ["meet"] 会把 ":meet" 也加满 500 分造成串台打平。
    const explicitPrefix = explicitShortcodePrefix(cleanQuery);

    const matchExact = (target: string): boolean => {
        if (!target) return false;
        if (cleanQuery && matchesShortcodeQuery(target, cleanQuery)) return true;
        if (explicitPrefix) return false;
        return cleanTokens.some((t) => matchesShortcodeQuery(target, t));
    };

    const matchPrefix = (target: string): boolean => {
        if (!target) return false;
        if (cleanQuery && shortcodeMatchesPrefix(target, cleanQuery)) return true;
        if (explicitPrefix) return false;
        return cleanTokens.some((t) => shortcodeMatchesPrefix(target, t));
    };

    if (matchExact(sc)) {
        return SHORTCODE_EXACT_MATCH_BOOST;
    }
    if (matchPrefix(sc)) {
        return SHORTCODE_PREFIX_MATCH_BOOST;
    }
    return 0;
}

/**
 * 单词/多词组合评分：标题×8（前缀+3）/ 别名×6（前缀+2）/ 标签×4 / 分类×4 / 摘要×2。
 * 单词走快速路径；空格/多维标点分隔的多词执行跨字段 AND 匹配并累加各词得分（ADR 0036 / T-0063 / T-0117）。
 * 集成别名与拼音全阶梯加权（ADR 0084 / T-0144）。
 */
export function matchEntry(entry: SearchEntry, rawQuery: string): Omit<ScoredResult, "order"> | null {
    const tokens = splitSearchTokens(rawQuery);
    if (tokens.length === 0) return null;
    // X-04：显式简码前缀查询只允许命中同前缀简码条目；避免 `;`/`；` 被分隔符剥离后
    // 用裸 token 串到 `:meet` 或普通标题/正文上，反之亦然。
    const explicitPrefix = explicitShortcodePrefix(rawQuery ?? "");
    if (explicitPrefix) {
        let sc = (entry.shortcode ?? "").trim().toLowerCase();
        if (sc.startsWith("；")) sc = ";" + sc.slice(1);
        if (!sc || sc.charAt(0) !== explicitPrefix) return null;
    }

    let totalScore = 0;
    let matchedBy = "none";

    if (tokens.length === 1) {
        const token = tokens[0];
        if (!token) return null;
        const res = matchSingleToken(entry, token);
        if (!res) return null;
        totalScore = res.score;
        matchedBy = res.matchedBy;
    } else {
        const matchedBys = new Set<string>();
        for (const token of tokens) {
            const res = matchSingleToken(entry, token);
            if (!res || res.score <= 0) {
                // AND 语义：任意一个关键词未命中任何字段，整个条目视为不匹配
                return null;
            }
            totalScore += res.score;
            matchedBys.add(res.matchedBy);
        }
        matchedBy = matchedBys.size === 1 ? (Array.from(matchedBys)[0] ?? "multi") : "multi";
    }

    // 简码专属打分加权体系 (Espanso / Raycast 简码极速置顶)
    const shortcodeBoost = calculateShortcodeBoost(entry, rawQuery, tokens);
    totalScore += shortcodeBoost;
    if (shortcodeBoost >= SHORTCODE_PREFIX_MATCH_BOOST && (matchedBy === "none" || matchedBy === "multi")) {
        matchedBy = "shortcode";
    }

    // ADR 0084 / T-0144: 别名专属打分加权体系 (Raycast / Alfred 别名置顶体验)
    const aliasBoost = calculateAliasBoost(entry, rawQuery, tokens);
    totalScore += aliasBoost;

    // 标题拼音全拼与首字母缩写专属打分加权体系 (Raycast 标题首字母直达)
    const titlePinyinBoost = calculateTitlePinyinBoost(entry, rawQuery, tokens);
    totalScore += titlePinyinBoost;

    return {entry, score: totalScore, matchedBy};
}

export function passesFilters(entry: SearchEntry, query: SearchQuery, ctx: SearchContext): boolean {
    if (query.itemType && entry.itemType !== query.itemType) return false;
    if (query.tag && !matchesHierarchicalTag(entry.tags, query.tag)) return false;
    if (query.tags && query.tags.length > 0) {
        for (const reqTag of query.tags) {
            if (!matchesHierarchicalTag(entry.tags, reqTag)) return false;
        }
    }
    if (query.category && !matchesHierarchicalCategory(entry.category, query.category)) return false;
    if (query.uncategorizedOnly && String(entry.category || "").trim().length > 0) return false;
    if (query.scope === "favorites" && !ctx.favorites.has(entry.id)) return false;
    if (query.scope === "recent" && !ctx.recents.has(entry.id)) return false;
    if (query.excludeTokens && query.excludeTokens.length > 0) {
        const fullHaystack = `${entry.title}\n${entry.alias}\n${entry.shortcode || ""}\n${entry.tags.join(" ")}\n${entry.category}\n${entry.summary}`.toLowerCase();
        for (const ex of query.excludeTokens) {
            if (fullHaystack.includes(ex)) return false;
        }
    }
    if (query.dateRange) {
        const {from, to, field = "updatedAt"} = query.dateRange;
        const targetField = field === "createdAt" ? "createdAt" : "updatedAt";
        const ts = entry[targetField] ?? 0;
        const hasFrom = typeof from === "number" && Number.isFinite(from);
        const hasTo = typeof to === "number" && Number.isFinite(to);
        if (hasFrom && hasTo && from > to) return false;
        if (hasFrom && ts < from) return false;
        if (hasTo && ts > to) return false;
    }
    return true;
}

/** 仅筛选不过滤打分（`?` 语义找的候选预过滤用——语义找忽略文本但必须尊重类型/标签/收藏/时间范围） */
export function applyBasicFilters(entries: readonly SearchEntry[], query: Pick<SearchQuery, "itemType" | "tag" | "category" | "scope" | "dateRange" | "uncategorizedOnly">, ctx: SearchContext): SearchEntry[] {
    return entries.filter((e) => passesFilters(e, {text: "", itemType: query.itemType, tag: query.tag, category: query.category, scope: query.scope, dateRange: query.dateRange, uncategorizedOnly: query.uncategorizedOnly}, ctx));
}

/**
 * 计算基于 Mozilla / Sublime Text 工业标准的 Frecency 智能热度分：
 * 结合使用频次 (Frequency) 与时间半衰期衰减 (Recency)：
 * - 24 小时内：基础权重 100
 * - 7 天内：基础权重 70
 * - 30 天内：基础权重 40
 * - 90 天内：基础权重 20
 * - 超过 90 天或未记录时间：基础权重 5
 */
export function calculateFrecencyScore(count: number, lastUsedAt: number | undefined, now: number): number {
    const validCount = Math.max(0, Number.isFinite(count) ? count : 0);
    if (!lastUsedAt || !Number.isFinite(lastUsedAt) || lastUsedAt <= 0) {
        return validCount * 5;
    }
    const deltaMs = Math.max(0, now - lastUsedAt);
    const deltaDays = deltaMs / (24 * 60 * 60 * 1000);

    let weight = 5;
    if (deltaDays <= 1) {
        weight = 100;
    } else if (deltaDays <= 7) {
        weight = 70;
    } else if (deltaDays <= 30) {
        weight = 40;
    } else if (deltaDays <= 90) {
        weight = 20;
    }

    return validCount * weight;
}

export function scoreFrecency(useCount: number, lastUsedAt: number | undefined, now: number = Date.now()): number {
    return calculateFrecencyScore(useCount, lastUsedAt, now);
}

function compareResults(a: ScoredResult, b: ScoredResult, ctx: SearchContext): number {
    // 标题排序：仅在无关键词浏览（score 全 0）时生效，有关键词保持相关度优先
    if (!ctx.sort || ctx.sort === "manual") {
        const ma = ctx.manualOrder?.get(a.entry.id) ?? Number.MAX_SAFE_INTEGER;
        const mb = ctx.manualOrder?.get(b.entry.id) ?? Number.MAX_SAFE_INTEGER;
        if (ma !== mb) return ma - mb;
    }
    const hasQueryMatch = a.matchedBy !== "none" || b.matchedBy !== "none";
    if (hasQueryMatch && b.score !== a.score) return b.score - a.score;
    // 智能热度排序（Frecency）：无关键词时热度分 > 最近使用；有关键词时仅在相关度同分后决胜
    if (ctx.sort === "frecency") {
        const now = ctx.now || Date.now();
        const fa = calculateFrecencyScore(ctx.usage?.get(a.entry.id) ?? 0, ctx.recents.get(a.entry.id), now);
        const fb = calculateFrecencyScore(ctx.usage?.get(b.entry.id) ?? 0, ctx.recents.get(b.entry.id), now);
        if (fb !== fa) return fb - fa;
        const ra = ctx.recents.get(a.entry.id) ?? 0;
        const rb = ctx.recents.get(b.entry.id) ?? 0;
        if (rb !== ra) return rb - ra;
    }
    // 常用排序（F3）：无关键词时次数 > 最近使用；有关键词时仅在相关度同分后决胜
    if (ctx.sort === "frequent") {
        const ca = ctx.usage?.get(a.entry.id) ?? 0;
        const cb = ctx.usage?.get(b.entry.id) ?? 0;
        if (cb !== ca) return cb - ca;
        const ra = ctx.recents.get(a.entry.id) ?? 0;
        const rb = ctx.recents.get(b.entry.id) ?? 0;
        if (rb !== ra) return rb - ra;
    }
    if (ctx.sort === "recent" && a.score === 0 && b.score === 0) {
        const now = ctx.now || Date.now();
        const fa = calculateFrecencyScore(ctx.usage?.get(a.entry.id) ?? 1, ctx.recents.get(a.entry.id), now);
        const fb = calculateFrecencyScore(ctx.usage?.get(b.entry.id) ?? 1, ctx.recents.get(b.entry.id), now);
        if (fb !== fa) return fb - fa;
        const ra = ctx.recents.get(a.entry.id) ?? 0;
        const rb = ctx.recents.get(b.entry.id) ?? 0;
        if (rb !== ra) return rb - ra;
    }
    if (b.score !== a.score) return b.score - a.score;
    if (ctx.sort === "title" && a.score === 0 && b.score === 0) {
        return a.entry.title.localeCompare(b.entry.title, "zh-Hans-CN");
    }
    // 同分：最近使用 > 更新时间 > 标题稳定序
    const ra = ctx.recents.get(a.entry.id) ?? 0;
    const rb = ctx.recents.get(b.entry.id) ?? 0;
    if (rb !== ra) return rb - ra;
    if (b.entry.updatedAt !== a.entry.updatedAt) return b.entry.updatedAt - a.entry.updatedAt;
    return a.order - b.order;
}

export interface SearchEntriesDetailedResult {
    results: ScoredResult[];
    totalMatches: number;
    capped: boolean;
}

export function searchEntriesDetailed(entries: readonly SearchEntry[], query: SearchQuery, ctx: SearchContext, cap = 100): SearchEntriesDetailedResult {
    const parsedGrammar = parseSearchGrammar(query.text);
    const effectiveQuery: SearchQuery = {
        ...query,
        text: parsedGrammar.text,
        itemType: query.itemType || parsedGrammar.itemType,
        tag: query.tag || parsedGrammar.tag,
        tags: parsedGrammar.tags.length > 0 ? parsedGrammar.tags : (query.tag ? [query.tag] : undefined),
        category: query.category || parsedGrammar.category,
        excludeTokens: [...(query.excludeTokens || []), ...parsedGrammar.excludeTokens],
    };
    const results: ScoredResult[] = [];
    const useDecay = Boolean(ctx.enableRecencyDecay);
    const halfLife = ctx.recencyHalfLifeMs ?? DEFAULT_RECENCY_HALF_LIFE_MS;
    const maxBoost = ctx.recencyMaxBoost ?? DEFAULT_RECENCY_MAX_BOOST;

    for (let order = 0; order < entries.length; order++) {
        const entry = entries[order];
        if (!entry || !passesFilters(entry, effectiveQuery, ctx)) continue;
        const text = effectiveQuery.text.trim();
        let itemResult: ScoredResult;
        if (text) {
            const m = matchEntry(entry, text);
            if (!m) continue;
            itemResult = {...m, order};
        } else {
            itemResult = {entry, score: 0, matchedBy: "none", order};
        }

        if (useDecay) {
            const lastUsed = ctx.recents.get(entry.id);
            const decay = calculateRecencyDecay(lastUsed, ctx.now, halfLife);
            if (decay > 0) {
                const boost = Number((decay * maxBoost).toFixed(2));
                itemResult.score += boost;
            }
        }
        results.push(itemResult);
    }
    results.sort((a, b) => compareResults(a, b, ctx));
    return {
        results: results.slice(0, cap),
        totalMatches: results.length,
        capped: results.length > cap,
    };
}

export function searchEntries(entries: readonly SearchEntry[], query: SearchQuery, ctx: SearchContext, cap = 100): ScoredResult[] {
    return searchEntriesDetailed(entries, query, ctx, cap).results;
}

/** 收藏/最近入口列表（scope 无查询词时使用，同样尊重置顶） */
export function listByScope(entries: readonly SearchEntry[], scope: "favorites" | "recent", ctx: SearchContext, cap = 100): SearchEntry[] {
    if (scope === "favorites") {
        return entries
            .map((entry, order) => ({entry, order}))
            .filter(({entry}) => ctx.favorites.has(entry.id))
            .sort((a, b) => compareResults(
                {entry: a.entry, score: 0, matchedBy: "none", order: a.order},
                {entry: b.entry, score: 0, matchedBy: "none", order: b.order},
                ctx,
            ))
            .slice(0, cap)
            .map(({entry}) => entry);
    }
    const now = ctx.now || Date.now();
    return entries
        .filter((e) => ctx.recents.has(e.id))
        .sort((a, b) => {
            const fa = calculateFrecencyScore(ctx.usage?.get(a.id) ?? 1, ctx.recents.get(a.id), now);
            const fb = calculateFrecencyScore(ctx.usage?.get(b.id) ?? 1, ctx.recents.get(b.id), now);
            if (fb !== fa) return fb - fa;
            return (ctx.recents.get(b.id) ?? 0) - (ctx.recents.get(a.id) ?? 0);
        })
        .slice(0, cap);
}

/** 从条目集合聚合标签面（筛选 chips 用） */
export function collectTags(entries: readonly SearchEntry[]): string[] {
    const tags = new Set<string>();
    for (const e of entries) for (const t of e.tags) tags.add(t);
    return Array.from(tags).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
}

/** 从条目集合聚合分类面（分类筛选下拉用；F4） */
export function collectCategories(entries: readonly SearchEntry[]): string[] {
    const categories = new Set<string>();
    for (const e of entries) if (e.category) categories.add(e.category);
    return Array.from(categories).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
}

/**
 * 唯一别名精确匹配查找（G27 / ADR 0080 / T-0139）
 * 当查询词与某条目的别名（去首尾空白、不区分大小写）完全相同时：
 * 若命中且全局唯一，则返回该条目；若有多条同名别名或无命中，则返回 null（避免歧义误插）。
 */
export function findExactAliasMatch(
    entries: readonly SearchEntry[],
    queryText: string,
): SearchEntry | null {
    const clean = (queryText ?? "").trim().toLowerCase();
    if (!clean) return null;
    let matched: SearchEntry | null = null;
    let matchCount = 0;
    for (const entry of entries) {
        const alias = (entry.alias ?? "").trim().toLowerCase();
        if (alias && alias === clean) {
            matchCount++;
            if (matchCount === 1) {
                matched = entry;
            } else {
                return null; // 存在多条同名别名，产生歧义，放弃直达
            }
        }
    }
    return matched;
}

/**
 * 唯一简码精确匹配查找（Espanso 风格 :shortcode 极速命中）
 * 当查询词与某条目的简码（无论是否带前导冒号、去首尾空白、不区分大小写）完全相同时：
 * 若命中且全局唯一，则返回该条目；若有多条同名简码或无命中，则返回 null（避免歧义误插）。
 */
export function findExactShortcodeMatch(
    entries: readonly SearchEntry[],
    queryText: string,
): SearchEntry | null {
    const raw = (queryText ?? "").trim().toLowerCase();
    if (!raw) return null;
    let matched: SearchEntry | null = null;
    let matchCount = 0;
    for (const entry of entries) {
        if (matchesShortcodeQuery(entry.shortcode, raw)) {
            matchCount++;
            if (matchCount === 1) {
                matched = entry;
            } else {
                return null; // 存在多条同名简码，产生歧义，放弃直达
            }
        }
    }
    return matched;
}

export interface ParsedSearchPrefix {
    cleanQuery: string;
    tagFilter?: string;
    categoryFilter?: string;
    typeFilter?: "" | ItemType;
    scopeFilter?: "all" | "favorites" | "recent" | "clipboard" | "current-doc" | "all-notes";
}

/**
 * 纯函数：解析搜索框中的快捷符号前缀（CAND-015 / TODO-FEAT-014）
 * 支持：
 * - #标签 或 #标签名（含后随空格与关键字）-> tagFilter
 * - @分类 或 @分类名（含后随空格与关键字）-> categoryFilter
 * - type:code / type:text / type:markdown / type:url / type:asset / type:blockref -> typeFilter
 * - scope:clip / scope:fav / scope:recent -> scopeFilter
 */
export function parseSearchPrefix(raw: string): ParsedSearchPrefix {
    let clean = (raw ?? "").trim();
    let tagFilter: string | undefined;
    let categoryFilter: string | undefined;
    let typeFilter: "" | ItemType | undefined;
    let scopeFilter: ParsedSearchPrefix["scopeFilter"] | undefined;

    // 匹配 type:xxx
    const typeMatch = clean.match(/(?:^|\s)type:(text|code|markdown|url|asset|blockref|structure)(?:\s|$)/i);
    if (typeMatch && typeMatch[1]) {
        typeFilter = typeMatch[1].toLowerCase() as ItemType;
        clean = clean.replace(typeMatch[0], " ").trim();
    }

    // 匹配 scope:xxx
    const scopeMatch = clean.match(/(?:^|\s)scope:(all|favorites|fav|recent|clipboard|clip|current-doc|all-notes)(?:\s|$)/i);
    if (scopeMatch && scopeMatch[1]) {
        const sc = scopeMatch[1].toLowerCase();
        if (sc === "fav") scopeFilter = "favorites";
        else if (sc === "clip") scopeFilter = "clipboard";
        else scopeFilter = sc as any;
        clean = clean.replace(scopeMatch[0], " ").trim();
    }

    // 匹配 #标签（支持 #标签名 或 #标签名#，避开单纯单个 #）
    const tagMatch = clean.match(/(?:^|\s)#([\w\u4e00-\u9fa5\-_\/]+)#?(?:\s|$)/);
    if (tagMatch && tagMatch[1]) {
        tagFilter = tagMatch[1];
        clean = clean.replace(tagMatch[0], " ").trim();
    }

    // 匹配 @分类（支持 @分类名 或 @分类/子分类）
    const catMatch = clean.match(/(?:^|\s)@([\w\u4e00-\u9fa5\-_\/]+)(?:\s|$)/);
    if (catMatch && catMatch[1]) {
        categoryFilter = catMatch[1];
        clean = clean.replace(catMatch[0], " ").trim();
    }

    return {
        cleanQuery: clean.replace(/\s+/g, " ").trim(),
        tagFilter,
        categoryFilter,
        typeFilter,
        scopeFilter,
    };
}

/**
 * 剔除 @分类 / type: / scope: / in: / path: / book: / box: / tag: / cat: / category: / #标签 / -排除词
 * 及行首触发符（/、sy:）等过滤操作符，仅保留用户输入的真实搜索关键词，避免命中高亮误染操作符本身。
 */
export function extractHighlightKeywords(rawQuery: string): string {
    let text = (rawQuery ?? "").trim();
    if (!text) return "";
    if (text.startsWith("?")) return "";

    text = text.replace(/^(?:\/|sy:)\s*/i, "").trim();

    const filterOperatorPatterns: readonly RegExp[] = [
        /(?:^|\s)scope:(?:all|favorites|fav|recent|clipboard|clip|current-doc|all-notes)(?=\s|$)/gi,
        /(?:^|\s)type:[^\s]+(?=\s|$)/gi,
        /(?:^|\s)(?:in|path|book|box|tag|cat|category):[^\s]+(?=\s|$)/gi,
        /(?:^|\s)#[\w\u4e00-\u9fa5\-_\/]+#?(?=\s|$)/g,
        /(?:^|\s)@[\w\u4e00-\u9fa5\-_\/]+(?=\s|$)/g,
        /(?:^|\s)-[^\s]+(?=\s|$)/g,
    ];

    for (const re of filterOperatorPatterns) {
        text = text.replace(re, " ");
    }

    return text.replace(/\s+/g, " ").trim();
}

