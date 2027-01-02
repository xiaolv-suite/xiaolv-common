/**
 * 导入安全净化与上限守卫（T-P0-12，对齐思源 v3.9.2-beta.1 安全公告）：
 * - 外部 Markdown 里的 `{{//!js ...}}` 惰性化为行内代码，普通合法查询嵌入（如 `{{select 1}}`）保持原样。
 * - 原始 HTML 标签转义为文本；引用块 callout 标记与超级块围栏转义；围栏代码块原样保留。
 * - 违背上限的输入（超大 / 嵌套过深）在 parse / compose 入口直接拒绝。
 */

import {neutralizeJsQueryEmbeds} from "./js-query-embed";
import {IMPORT_DEPTH_LIMIT, exceedsJsonNestingDepth, exceedsMarkdownNestingDepth} from "./import-depth";

export {neutralizeJsQueryEmbeds, exceedsJsonNestingDepth, exceedsMarkdownNestingDepth};

export const IMPORT_SECURITY_LIMITS = {
    /** 单个导入文件/字段文本上限（8 MiB，对齐内核 BlockDOM 解析上限口径） */
    maxInputChars: 8 * 1024 * 1024,
    /** Markdown / HTML / 括号嵌套深度上限 */
    maxNestingDepth: IMPORT_DEPTH_LIMIT,
} as const;

const INLINE_HTML = /(`+)[\s\S]*?\1|<(?=[A-Za-z/!?])/g;
const CALLOUT = /^([ \t]*(?:>[ \t]*)+)\[!/gm;
const SUPERBLOCK = /^([ \t]*)(\{\{\{|\}\}\})/gm;

const escapeHtmlToken = (m: string): string => (m[0] === "`" ? m : "&lt;");

/** 转义原始 HTML 标签起始，保留普通大小比较文本与行内代码内容。 */
export function escapeImportedInlineHtml(markdown: string): string {
    return markdown ? markdown.replace(INLINE_HTML, escapeHtmlToken) : markdown;
}

/** 转义引用块中的 callout 头标记 `> [!NOTE]` → `> \[!NOTE]`。 */
export function neutralizeCalloutSyntax(markdown: string): string {
    return markdown ? markdown.replace(CALLOUT, "$1\\[!") : markdown;
}

/** 转义外部文本里会破坏段落/注入超级块的围栏行（保留合法 IAL 属性行）。 */
export function neutralizeSuperblockFences(markdown: string): string {
    return markdown ? markdown.replace(SUPERBLOCK, "$1\\$2") : markdown;
}

/** 导入 Markdown 统一净化：围栏代码块原样保留，仅净化块外文本。 */
export function sanitizeImportedMarkdown(markdown: string): string {
    let fence = "";
    return neutralizeJsQueryEmbeds(String(markdown ?? ""))
        .split("\n")
        .map((line) => {
            if (fence) {
                const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
                if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length) fence = "";
                return line;
            }
            const open = line.match(/^ {0,3}(`{3,}|~{3,})/);
            if (open) {
                const head = open[1]!;
                fence = head[0]!.repeat(head.length);
                return line;
            }
            return line
                .replace(INLINE_HTML, escapeHtmlToken)
                .replace(/^([ \t]*(?:>[ \t]*)+)\[!/, "$1\\[!")
                .replace(/^([ \t]*)(\{\{\{|\}\}\})/, "$1\\$2");
        })
        .join("\n");
}

/** 单行短文本：去换行后走同一净化。 */
export function sanitizeImportedText(text: string): string {
    return sanitizeImportedMarkdown(String(text ?? "").replace(/\s+/g, " ").trim());
}

/** 扫描任意值序列化后的结构嵌套深度（用于已解析对象在落盘前补校验）。 */
export function exceedsJsonValueNestingDepth(value: unknown, maxDepth: number = IMPORT_DEPTH_LIMIT): boolean {
    try {
        const raw = JSON.stringify(value);
        return typeof raw === "string" && exceedsJsonNestingDepth(raw, maxDepth);
    } catch {
        return true;
    }
}

/** 校验导入文本大小与嵌套深度；超限直接抛错（调用方展示错误，不进入解析/写库）。 */
export function assertImportTextWithinLimits(
    text: string,
    label = "import",
    limits: { maxChars?: number; maxDepth?: number } = {},
): void {
    const maxChars = limits.maxChars ?? IMPORT_SECURITY_LIMITS.maxInputChars;
    const maxDepth = limits.maxDepth ?? IMPORT_DEPTH_LIMIT;
    const input = String(text ?? "");
    if (input.length > maxChars) throw new Error(`${label} exceeds size limit (max ${maxChars})`);
    if (exceedsMarkdownNestingDepth(input, maxDepth)) throw new Error(`${label} nesting depth exceeds limit (max ${maxDepth})`);
}
