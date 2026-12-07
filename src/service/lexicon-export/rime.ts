import {
    formatDateOnly,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    normalizeExportCode,
    resolveWeight,
    selectExportEntries,
} from "./types";

interface RimeBuildOptions {
    name: string;
    label: string;
    target: "rime" | "typefree-android";
    filename: string;
    footHint: string;
}

/** 供 TypeFree Android（开源 Rime 系）复用的 .dict.yaml 构建器。 */
export function buildRimeDictionary(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions,
    config: RimeBuildOptions,
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const rows: string[] = [];
    const skipped: string[] = [];
    for (const entry of selected) {
        const raw = entry.kind === "phrase" ? String(entry.body ?? "") : String(entry.title ?? "");
        if (entry.kind === "phrase" && /\r?\n/.test(raw.trim())) {
            skipped.push(String(entry.title ?? entry.id));
            continue;
        }
        const text = raw.replace(/\s+/g, " ").trim();
        if (!text) continue;
        const code = normalizeExportCode(entry.code);
        rows.push(`${text}\t${code}\t${resolveWeight(entry)}`);
    }
    const header = [
        `# 个人词库 · ${config.label} 词库`,
        `# 生成于 ${formatDateOnly(options)} · 只含已审核条目`,
        "---",
        `name: ${config.name}`,
        'version: "1"',
        "sort: by_weight",
        "columns:",
        "  - text",
        "  - code",
        "  - weight",
        "...",
    ].join("\n");
    const tail = skipped.length ? `\n# 已跳过 ${skipped.length} 条多行短语：${skipped.join("、")}` : "";
    const warnings = skipped.length
        ? [`${skipped.length} 条多行短语未写入词库；请改用小驴常用直调或单独维护短语文件。`]
        : [];
    return {
        target: config.target,
        text: `${header}\n${rows.join("\n")}${tail}`,
        count: rows.length,
        skippedCount: skipped.length,
        warnings,
        footHint: config.footHint,
        filename: config.filename,
        mimeType: "text/yaml",
    };
}

export function exportRime(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    return buildRimeDictionary(entries, options, {
        name: "personal_lexicon",
        label: "Rime",
        target: "rime",
        filename: "personal_lexicon.dict.yaml",
        footHint: "放入 Rime 用户目录后重新部署。",
    });
}
