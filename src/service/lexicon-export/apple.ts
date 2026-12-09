import {
    escapeXml,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    resolveCode,
    selectExportEntries,
} from "./types";

export function exportApple(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const dicts = selected.map((entry) => {
        const text = entry.kind === "phrase" ? String(entry.body ?? "") : String(entry.title ?? "");
        return [
            "  <dict>",
            "    <key>on</key><integer>1</integer>",
            `    <key>replace</key><string>${escapeXml(resolveCode(entry, "xlc"))}</string>`,
            `    <key>with</key><string>${escapeXml(text)}</string>`,
            "  </dict>",
        ].join("\n");
    }).join("\n");
    return {
        target: "apple",
        text: [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<plist version="1.0">',
            "<array>",
            dicts,
            "</array>",
            "</plist>",
        ].filter((line) => line !== "").join("\n"),
        count: selected.length,
        skippedCount: 0,
        warnings: ["macOS 没有官方文件导入；这是系统偏好里文本替换的结构，需脚本写入或手动添加。"],
        footHint: "iCloud 会把文本替换同步到同一 Apple ID 的其他设备。",
        filename: "personal-lexicon.plist",
        mimeType: "application/xml",
    };
}
