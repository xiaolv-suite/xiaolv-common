import {
    entryFingerprint,
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    normalizeAliases,
    normalizeExportCode,
    resolveWeight,
    selectExportEntries,
    sha256Hex,
} from "./types";

export const LEXICON_SNAPSHOT_SCHEMA = "xlc-lexicon/1";

function snapshotCategory(entry: LexiconExportEntry): string {
    const category = String(entry.category ?? "").trim();
    if (category.startsWith("词库/")) return category;
    const prefix = entry.kind === "term" ? "词库/词条" : "词库/短语";
    return category ? `${prefix}/${category}` : prefix;
}

export function buildLexiconSnapshot(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const selected = selectExportEntries(entries, options);
    const generatedAt = (() => {
        const raw = options.now;
        const date = raw instanceof Date ? raw : (typeof raw === "number" ? new Date(raw) : (typeof raw === "string" ? new Date(raw) : new Date()));
        return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
    })();
    const items = selected.map((entry) => ({
        id: String(entry.id ?? ""),
        fingerprint: entryFingerprint(entry),
        kind: entry.kind,
        text: String(entry.title ?? ""),
        pinyin: normalizeExportCode(entry.code),
        aliases: normalizeAliases(entry.aliases),
        category: snapshotCategory(entry),
        tags: Array.isArray(entry.tags) ? entry.tags.map((tag) => String(tag)) : [],
        weight: resolveWeight(entry),
        status: String(entry.status ?? "approved"),
    }));
    const payload = {schema: LEXICON_SNAPSHOT_SCHEMA, generatedAt, items};
    const checksum = sha256Hex(JSON.stringify(payload));
    const data = {schema: LEXICON_SNAPSHOT_SCHEMA, generatedAt, checksum, items};
    return {
        target: "snapshot",
        text: `${JSON.stringify(data, null, 2)}\n`,
        count: items.length,
        skippedCount: 0,
        warnings: [],
        footHint: "只读快照；托管到 Git / WebDAV 后供其他设备按需拉取，不含账号、Token 或剪贴板历史。",
        filename: "personal-lexicon.snapshot.json",
        mimeType: "application/json",
    };
}
