/** 导入内容安装前只读风险审查（T-P1-04 / R-常用-09）：仅标记，不执行任何宏/脚本。 */
export interface ImportRiskFlags {
    variable: boolean;
    clipboard: boolean;
    macro: boolean;
    snippet: boolean;
    script: boolean;
}
export interface ImportRiskItem {
    title: string;
    flags: ImportRiskFlags;
}
export interface ImportRiskReport {
    items: ImportRiskItem[];
    counts: {variable: number; clipboard: number; macro: number; snippet: number; script: number; riskyItems: number};
    hasRisk: boolean;
}
export function analyzeImportRisk(items: ReadonlyArray<{title?: string; kramdown?: string | null}>): ImportRiskReport {
    const out: ImportRiskItem[] = [];
    const counts = {variable: 0, clipboard: 0, macro: 0, snippet: 0, script: 0, riskyItems: 0};
    for (const item of items || []) {
        const text = String(item?.kramdown || "");
        const flags: ImportRiskFlags = {
            variable: /\{\{\s*xlc:ask:/i.test(text),
            clipboard: /\{\{\s*(?:xlc:)?clipboard\b/i.test(text),
            macro: /\{\{\s*(?:xlc:)?(?:date|time|datetime|weekday|title|doc|path|selection|random|uuid|snippet)\b/i.test(text),
            snippet: /\{\{\s*xlc:snippet:/i.test(text),
            script: /<script\b|javascript:|\bon[a-z]+\s*=|data:text\/html\b|\{\{\s*\/\/!js\b|(?:^|\n)[ \t]*>[ \t]*\[![A-Za-z]+\]/i.test(text),
        };
        if (flags.variable) counts.variable += 1;
        if (flags.clipboard) counts.clipboard += 1;
        if (flags.macro) counts.macro += 1;
        if (flags.snippet) counts.snippet += 1;
        if (flags.script) counts.script += 1;
        const risky = flags.variable || flags.clipboard || flags.macro || flags.snippet || flags.script;
        if (risky) counts.riskyItems += 1;
        out.push({title: String(item?.title || ""), flags});
    }
    return {items: out, counts, hasRisk: counts.riskyItems > 0};
}
