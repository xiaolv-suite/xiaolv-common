import {
    DEFAULT_DOUBAO_LIMIT,
    DEFAULT_DOUBAO_TEXT_LIMIT,
    flattenText,
    formatDateOnly,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    resolveCode,
    selectExportEntries,
} from "./types";

export function exportDoubao(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const limit = Number.isFinite(options.maxEntries) ? Math.max(1, Math.trunc(Number(options.maxEntries))) : DEFAULT_DOUBAO_LIMIT;
    const lines: string[] = [];
    const warnings: string[] = [];
    let flattened = 0;
    let tooLong = 0;
    for (const entry of selected) {
        const raw = entry.kind === "phrase" ? String(entry.body ?? "") : String(entry.title ?? "");
        if (entry.kind === "phrase" && /\r?\n/.test(raw.trim())) flattened += 1;
        const text = flattenText(raw);
        if (!text) continue;
        if (text.length > DEFAULT_DOUBAO_TEXT_LIMIT) tooLong += 1;
        lines.push(`${resolveCode(entry, "xlc")},=${text}`);
    }
    if (lines.length > limit) warnings.push(`超过官方常用语约 ${limit} 条上限（当前 ${lines.length} 条）。`);
    if (flattened) warnings.push(`${flattened} 条多行短语已压平。`);
    if (tooLong) warnings.push(`${tooLong} 条超过单条 ${DEFAULT_DOUBAO_TEXT_LIMIT} 字上限。`);
    return {
        target: "doubao",
        text: [
            "# 豆包常用语模板（匹配码,=短语）",
            `# 生成于 ${formatDateOnly(options)} · 当前 ${lines.length} 条`,
            lines.join("\n"),
        ].join("\n"),
        count: lines.length,
        skippedCount: 0,
        warnings,
        footHint: `豆包 → 常用语 → 模板导入；当前 ${lines.length} / 约 ${limit} 条。`,
        filename: "doubao-phrases.txt",
        mimeType: "text/plain",
    };
}
