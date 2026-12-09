import {buildRimeDictionary} from "./rime";
import {
    formatDateOnly,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    selectExportEntries,
} from "./types";

/** TypeFree Android（开源 Rime 系）与 Rime 共用 .dict.yaml，仅词库名不同。 */
export function exportTypeFreeAndroid(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    return buildRimeDictionary(entries, options, {
        name: "typefree_lexicon",
        label: "TypeFree Android",
        target: "typefree-android",
        filename: "typefree_lexicon.dict.yaml",
        footHint: "Android 版与 Rime 共用同一份词库；macOS 版请选 TypeFree（macOS）。",
    });
}

/** Typefree macOS 是 AI 语音输入，只输出热词文本，不含简码与短语。 */
export function exportTypeFreeMacos(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, {...options, includePhrases: false})
        .filter((entry) => entry.kind === "term");
    const texts = selected
        .map((entry) => String(entry.title ?? "").trim())
        .filter(Boolean);
    return {
        target: "typefree-macos",
        text: [
            "# Typefree（macOS）热词清单",
            `# 生成于 ${formatDateOnly(options)} · 只含词条，不含简码与短语`,
            texts.join("\n"),
        ].join("\n"),
        count: texts.length,
        skippedCount: 0,
        warnings: ["macOS 版是 AI 语音输入，个人词库为自有格式；具体入口随版本变化。"],
        footHint: "在应用的热词 / 上下文入口导入；不要当作 Rime 词库使用。",
        filename: "typefree-hotwords.txt",
        mimeType: "text/plain",
    };
}
