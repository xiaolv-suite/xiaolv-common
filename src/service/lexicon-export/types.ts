// 个人词库中枢 · 导出适配器共享契约（纯函数，无网络 / DOM / 闭源库逆向）
// 输入条目只来自已有的词库索引；下游适配器负责转义、排序、上限与多行策略。

export type LexiconExportKind = "term" | "phrase";

export type LexiconExportTarget =
    | "rime"
    | "sogou"
    | "doubao"
    | "apple"
    | "typefree-android"
    | "typefree-macos"
    | "delta"
    | "snapshot";

export type LexiconExportStatus = "draft" | "approved" | "pending" | string;

export interface LexiconExportEntry {
    id: string;
    kind: LexiconExportKind;
    title: string;
    /** 短语正文；词条通常为空（导出时使用 title） */
    body?: string;
    /** 输入法简码 / 拼音；缺失时由适配器给安全兜底 */
    code?: string;
    aliases?: string[];
    category?: string;
    tags?: string[];
    /** 使用次数（用于计算权重） */
    usage?: number;
    /** 显式权重；缺省按 100 + min(usage, 50) 计算 */
    weight?: number;
    status?: LexiconExportStatus;
    updatedAt?: number;
    /** 条目指纹；缺省由稳定字段生成 */
    fingerprint?: string;
}

export interface LexiconExportBaseline {
    /** 上次导出时间（ISO 字符串，仅用于人类可读摘要） */
    exportedAt?: string;
    /** 上次导出时 id -> 指纹；缺失的 id 视为新增 */
    fingerprints?: Record<string, string>;
}

export interface LexiconExportOptions {
    /** 是否包含快捷短语；默认 true */
    includePhrases?: boolean;
    /** 生成时间；快照与增量摘要使用 */
    now?: Date | string | number;
    /** 增量导出基线 */
    baseline?: LexiconExportBaseline;
    /** 额外目标上限（豆包默认 500） */
    maxEntries?: number;
}

export interface LexiconExportOutput {
    target: LexiconExportTarget;
    text: string;
    count: number;
    skippedCount: number;
    warnings: string[];
    footHint: string;
    filename: string;
    mimeType: string;
}

export const DEFAULT_DOUBAO_LIMIT = 500;
export const DEFAULT_DOUBAO_TEXT_LIMIT = 5000;

export function isDraftEntry(entry: LexiconExportEntry): boolean {
    const status = String(entry.status ?? "").trim().toLowerCase();
    return status === "draft" || status === "pending" || status === "待审核";
}

export function resolveEntryText(entry: LexiconExportEntry): string {
    if (entry.kind === "phrase") return String(entry.body ?? "").trim();
    return String(entry.title ?? "").trim();
}

export function flattenText(value: unknown): string {
    return String(value ?? "").replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
}

export function escapeXml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

export function resolveWeight(entry: LexiconExportEntry): number {
    if (Number.isFinite(entry.weight)) return Math.max(1, Math.trunc(Number(entry.weight)));
    const usage = Number.isFinite(entry.usage) ? Math.max(0, Math.trunc(Number(entry.usage))) : 0;
    return 100 + Math.min(usage, 50);
}

/** 导出用简码：文档真源用 `:gzfp` 前缀，导出到输入法时必须去掉前导冒号。 */
export function normalizeExportCode(value: unknown): string {
    return String(value ?? "").trim().replace(/^:+/, "");
}

export function resolveCode(entry: LexiconExportEntry, fallback = "xlc"): string {
    const code = normalizeExportCode(entry.code);
    if (code) return code;
    return entry.kind === "term" ? String(entry.title ?? "").trim() || fallback : fallback;
}

export function normalizeAliases(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value.map((item) => String(item ?? "").trim()).filter(Boolean);
    }
    return String(value ?? "")
        .split(/[,，、;；]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

/** 稳定排序：权重降序，其次标题、id 升序；保证黄金输出跨环境可复现。 */
export function sortExportEntries(entries: LexiconExportEntry[]): LexiconExportEntry[] {
    return [...entries].sort((a, b) => {
        const weight = resolveWeight(b) - resolveWeight(a);
        if (weight !== 0) return weight;
        const titleA = String(a.title ?? "");
        const titleB = String(b.title ?? "");
        if (titleA !== titleB) return titleA < titleB ? -1 : 1;
        const idA = String(a.id ?? "");
        const idB = String(b.id ?? "");
        return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
}

/**
 * 过滤出可导出条目：默认排除 draft / pending，按 includePhrases 决定是否带短语。
 * 不改动输入数组，返回稳定排序后的新数组。
 */
export function selectExportEntries(
    entries: LexiconExportEntry[],
    options: LexiconExportOptions = {},
): LexiconExportEntry[] {
    const includePhrases = options.includePhrases !== false;
    const selected = (Array.isArray(entries) ? entries : []).filter((entry) => {
        if (!entry || typeof entry !== "object") return false;
        if (isDraftEntry(entry)) return false;
        if (!includePhrases && entry.kind === "phrase") return false;
        if (!resolveEntryText(entry)) return false;
        return true;
    });
    return sortExportEntries(selected);
}

export function entryFingerprint(entry: LexiconExportEntry): string {
    if (entry.fingerprint) return entry.fingerprint;
    const seed = [
        entry.id ?? "",
        entry.kind ?? "",
        entry.title ?? "",
        entry.body ?? "",
        entry.code ?? "",
        normalizeAliases(entry.aliases).join("|"),
        entry.category ?? "",
        Array.isArray(entry.tags) ? entry.tags.join("|") : "",
        String(entry.updatedAt ?? ""),
    ].join("\u0001");
    return crc32Hex(seed);
}

function crc32Hex(text: string): string {
    let crc = 0xffffffff;
    for (let i = 0; i < text.length; i += 1) {
        crc ^= text.charCodeAt(i);
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
    }
    return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

function utf8Bytes(text: string): number[] {
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i += 1) {
        let code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            i += 1;
            code = ((code - 0xd800) << 10) + (text.charCodeAt(i) - 0xdc00) + 0x10000;
        }
        if (code <= 0x7f) bytes.push(code);
        else if (code <= 0x7ff) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        else if (code <= 0xffff) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    return bytes;
}

const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** 同步 SHA-256（浏览器 / Node 通用，无 crypto 导入）。 */
export function sha256Hex(text: string): string {
    const bytes = utf8Bytes(text);
    const bitLength = bytes.length * 8;
    const withPadding = bytes.slice();
    withPadding.push(0x80);
    while (withPadding.length % 64 !== 56) withPadding.push(0);
    const high = Math.floor(bitLength / 0x100000000);
    const low = bitLength >>> 0;
    withPadding.push((high >>> 24) & 0xff, (high >>> 16) & 0xff, (high >>> 8) & 0xff, high & 0xff);
    withPadding.push((low >>> 24) & 0xff, (low >>> 16) & 0xff, (low >>> 8) & 0xff, low & 0xff);

    const hash = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const words = new Uint32Array(64);
    for (let offset = 0; offset < withPadding.length; offset += 64) {
        for (let i = 0; i < 16; i += 1) {
            const at = offset + i * 4;
            words[i] = ((withPadding[at]! << 24) | (withPadding[at + 1]! << 16) | (withPadding[at + 2]! << 8) | withPadding[at + 3]!) >>> 0;
        }
        for (let i = 16; i < 64; i += 1) {
            const w15 = words[i - 15]!;
            const w2 = words[i - 2]!;
            const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
            const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
            words[i] = (words[i - 16]! + s0 + words[i - 7]! + s1) >>> 0;
        }
        let a = hash[0]!, b = hash[1]!, c = hash[2]!, d = hash[3]!;
        let e = hash[4]!, f = hash[5]!, g = hash[6]!, h = hash[7]!;
        for (let i = 0; i < 64; i += 1) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + S1 + ch + SHA256_K[i]! + words[i]!) >>> 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }
        hash[0] = (hash[0]! + a) >>> 0;
        hash[1] = (hash[1]! + b) >>> 0;
        hash[2] = (hash[2]! + c) >>> 0;
        hash[3] = (hash[3]! + d) >>> 0;
        hash[4] = (hash[4]! + e) >>> 0;
        hash[5] = (hash[5]! + f) >>> 0;
        hash[6] = (hash[6]! + g) >>> 0;
        hash[7] = (hash[7]! + h) >>> 0;
    }
    return Array.from(hash).map((value) => value.toString(16).padStart(8, "0")).join("");
}

export function resolveNow(options: LexiconExportOptions): Date {
    const raw = options.now;
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return new Date(raw);
    if (typeof raw === "string" && raw.trim()) {
        const parsed = new Date(raw);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
}

export function formatDateOnly(options: LexiconExportOptions): string {
    const date = resolveNow(options);
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function formatDateTime(options: LexiconExportOptions): string {
    return resolveNow(options).toISOString();
}
