/**
 * 导入安全（T-P0-12）：JS 查询嵌入惰性化的独立小模块。
 * 单独拆分是为了让主入口（kramdown / commands）只打包这份轻量逻辑，
 * 完整导入净化器留给动态导入分包，避免主入口体积门禁超限。
 */

/** 中和 JS 查询嵌入：`{{//!js ...}}` → 惰性行内代码；合法 SQL 查询保持原样。 */
export function neutralizeJsQueryEmbeds(markdown: string): string {
    return markdown.replace(/\{\{\s*\/\/!js\b([\s\S]*?)\}\}/gi, (_m, body: string) => {
        const text = (`//!js${body}`).replace(/\s*\r?\n\s*/g, " ").trim();
        let fence = "`";
        while (text.includes(fence)) fence += "`";
        return fence + (text.endsWith("`") ? ` ${text} ` : text) + fence;
    });
}
