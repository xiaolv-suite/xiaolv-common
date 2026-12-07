import {exportApple} from "./apple";
import {exportDelta} from "./delta";
import {exportDoubao} from "./doubao";
import {exportRime} from "./rime";
import {exportSogou} from "./sogou";
import {buildLexiconSnapshot} from "./snapshot";
import {exportTypeFreeAndroid, exportTypeFreeMacos} from "./typefree";
import {
    LexiconExportEntry,
    LexiconExportOptions,
    LexiconExportOutput,
    LexiconExportTarget,
} from "./types";

export type {
    LexiconExportBaseline,
    LexiconExportEntry,
    LexiconExportKind,
    LexiconExportOptions,
    LexiconExportOutput,
    LexiconExportStatus,
    LexiconExportTarget,
} from "./types";

export {
    DEFAULT_DOUBAO_LIMIT,
    DEFAULT_DOUBAO_TEXT_LIMIT,
    entryFingerprint,
    escapeXml,
    flattenText,
    isDraftEntry,
    normalizeAliases,
    resolveCode,
    resolveWeight,
    selectExportEntries,
    sha256Hex,
    sortExportEntries,
} from "./types";

export {exportApple, exportDelta, exportDoubao, exportRime, exportSogou, buildLexiconSnapshot};
export {exportTypeFreeAndroid, exportTypeFreeMacos};

const EXPORTERS: Record<LexiconExportTarget, (entries: LexiconExportEntry[], options: LexiconExportOptions) => LexiconExportOutput> = {
    rime: exportRime,
    sogou: exportSogou,
    doubao: exportDoubao,
    apple: exportApple,
    "typefree-android": exportTypeFreeAndroid,
    "typefree-macos": exportTypeFreeMacos,
    delta: exportDelta,
    snapshot: buildLexiconSnapshot,
};

export function exportLexicon(
    target: LexiconExportTarget,
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportOutput {
    const exporter = EXPORTERS[target];
    if (!exporter) throw new Error(`unsupported lexicon export target: ${String(target)}`);
    return exporter(entries, options);
}
