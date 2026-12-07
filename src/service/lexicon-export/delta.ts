import {
    entryFingerprint,
    flattenText,
    normalizeExportCode,
    resolveCode,
    selectExportEntries,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
} from "./types";

export function exportDelta(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const baseline = options.baseline;
    const known = baseline?.fingerprints ?? {};
    const changed = selected.filter((entry) => {
        const previous = known[String(entry.id ?? "")];
        return !previous || previous !== entryFingerprint(entry);
    });
    const summary = changed.map((entry) => {
        const type = entry.kind === "term" ? "词条" : "短语";
        const code = normalizeExportCode(entry.code);
        return `+ ${type}  ${entry.title}${code ? `  ${code}` : ""}`;
    });
    const copyLines = changed.map((entry) => {
        const raw = entry.kind === "phrase" ? String(entry.body ?? "") : String(entry.title ?? "");
        return `${resolveCode(entry, "xlc")},=${flattenText(raw)}`;
    });
    const baselineAt = baseline?.exportedAt || "首次导出";
    return {
        target: "delta",
        text: [
            `# 变更清单 · 自 ${baselineAt} 起`,
            `# 新增/变更 ${changed.length} 条`,
            "",
            summary.join("\n"),
            copyLines.length ? `\n# 可粘贴到微信 / 豆包常用语\n${copyLines.join("\n")}` : "",
        ].join("\n").trimEnd(),
        count: changed.length,
        skippedCount: 0,
        warnings: ["微信与豆包都没有批量导入接口；这份清单用于手动维护或逐条粘贴。"],
        footHint: "不会写入本地词库，也不会读取本地词库。",
        filename: "lexicon-delta.txt",
        mimeType: "text/plain",
    };
}
