/**
 * 导入深度守卫（T-P0-12）：Markdown / JSON 嵌套深度上限扫描，独立小模块供主入口校验器复用，
 * 避免完整导入净化器（仅异步导入分包使用）进入主入口包。
 */

export const IMPORT_DEPTH_LIMIT = 64;

/** 扫描 Markdown 的括号 / 引用块嵌套深度是否超限。 */
export function exceedsMarkdownNestingDepth(markdown: string, maxDepth: number = IMPORT_DEPTH_LIMIT): boolean {
    const s = String(markdown ?? "");
    let d = 0;
    for (const c of s) {
        if ("([{".includes(c)) {
            if (++d > maxDepth) return true;
        } else if (")]}".includes(c) && d) d--;
    }
    return new RegExp(`^[ \\t]*(?:>[ \\t]*){${maxDepth + 1}}`, "m").test(s);
}

/** 扫描 JSON 文本的结构嵌套深度（字符串内的括号不计），用于 JSON.parse 之前。 */
export function exceedsJsonNestingDepth(raw: string, maxDepth: number = IMPORT_DEPTH_LIMIT): boolean {
    let d = 0;
    for (const c of raw.replace(/"(?:\\.|[^"\\])*"/g, "")) {
        if ("[{".includes(c) && ++d > maxDepth) return true;
        if ("}]".includes(c) && d) d--;
    }
    return false;
}
