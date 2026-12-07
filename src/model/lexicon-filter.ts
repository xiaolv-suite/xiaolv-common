// 词库只读筛选：全部 / 词条 / 短语 / 待审核，以及标题、简码、别名、分类、标签搜索。
// 纯函数，不依赖内核；调用方传入 buildLexiconItem 生成的索引。
import type {LexiconAssetKind, LexiconItem, LexiconReviewStatus} from "./lexicon-contract";
import {normalizeLexiconKey} from "./lexicon-contract";

export type LexiconKindFilter = LexiconAssetKind | "all";
export type LexiconStatusFilter = LexiconReviewStatus | "all";

export interface LexiconFilterOptions {
    kind?: LexiconKindFilter;
    status?: LexiconStatusFilter;
    query?: string;
}

export interface LexiconStats {
    total: number;
    terms: number;
    phrases: number;
    approved: number;
    pending: number;
}

export function lexiconMatchesQuery(item: LexiconItem, query: string): boolean {
    const needle = normalizeLexiconKey(query);
    if (!needle) return true;
    const haystack = [
        item.title,
        item.shortcode,
        ...item.aliases,
        item.category,
        item.subcategory,
        ...item.tags,
    ].map(normalizeLexiconKey).filter(Boolean);
    return haystack.some((value) => value.includes(needle));
}

export function filterLexiconItems(items: readonly LexiconItem[], options: LexiconFilterOptions = {}): LexiconItem[] {
    const kind = options.kind ?? "all";
    const status = options.status ?? "all";
    const query = String(options.query ?? "").trim();
    return items.filter((item) => {
        if (kind !== "all" && item.kind !== kind) return false;
        if (status !== "all" && item.status !== status) return false;
        return lexiconMatchesQuery(item, query);
    });
}

export function summarizeLexicon(items: readonly LexiconItem[]): LexiconStats {
    const stats: LexiconStats = {total: 0, terms: 0, phrases: 0, approved: 0, pending: 0};
    for (const item of items) {
        stats.total++;
        if (item.kind === "term") stats.terms++;
        else stats.phrases++;
        if (item.status === "pending") stats.pending++;
        else stats.approved++;
    }
    return stats;
}

export interface LexiconGroup {
    category: string;
    items: LexiconItem[];
}

/** 按一级资产类型 + 子分类分组，供词库视角渲染；组内按标题稳定排序。 */
export function groupLexiconItems(items: readonly LexiconItem[]): LexiconGroup[] {
    const groups = new Map<string, LexiconItem[]>();
    for (const item of items) {
        const key = item.subcategory
            ? `${item.kind}:${item.subcategory}`
            : item.kind;
        const list = groups.get(key) ?? [];
        list.push(item);
        groups.set(key, list);
    }
    return Array.from(groups.entries())
        .sort(([a], [b]) => a.localeCompare(b, "zh-CN"))
        .map(([category, list]) => ({
            category,
            items: [...list].sort((a, b) => a.title.localeCompare(b.title, "zh-CN")),
        }));
}

export type LexiconSortBy = "updated" | "title" | "shortcode";

export function sortLexiconItems(items: readonly LexiconItem[], by: LexiconSortBy = "updated"): LexiconItem[] {
    return [...items].sort((a, b) => {
        if (by === "title") return a.title.localeCompare(b.title, "zh-CN");
        if (by === "shortcode") return a.shortcode.localeCompare(b.shortcode, "zh-CN");
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
}
