// 从全域思源块/文档收录为常用语条目时的分类/标签/别名治理元数据（轻量纯函数，供主包与 omni 懒分包共用）。
import type {SearchEntry} from "./search";
import {getPinyinAdapter} from "./pinyin";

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
