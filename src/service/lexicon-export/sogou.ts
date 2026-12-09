import {
    flattenText,
    formatDateOnly,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    resolveCode,
    selectExportEntries,
} from "./types";

export function exportSogou(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const lines: string[] = [];
    let flattened = 0;
    for (const entry of selected) {
        const raw = entry.kind === "phrase" ? String(entry.body ?? "") : String(entry.title ?? "");
        if (entry.kind === "phrase" && /\r?\n/.test(raw.trim())) flattened += 1;
        const text = flattenText(raw);
        if (!text) continue;
        lines.push(`${resolveCode(entry, "xlc")},1=${text}`);
    }
    const warnings = flattened
        ? [`${flattened} 条多行短语已压成一行；要保留换行请用 Apple 或小驴常用直调。`]
        : [];
    return {
        target: "sogou",
        text: [
            "# 搜狗自定义短语",
            `# 缩写,排序=内容 · ${formatDateOnly(options)}`,
            lines.join("\n"),
        ].join("\n"),
        count: lines.length,
        skippedCount: 0,
        warnings,
        footHint: "属性设置 → 高级 → 自定义短语 → 导入 TXT。",
        filename: "sogou-phrases.txt",
        mimeType: "text/plain",
    };
}
