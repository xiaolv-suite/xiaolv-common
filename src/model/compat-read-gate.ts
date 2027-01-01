/**
 * 小驴常用 · 持久化边界兼容读门禁（四原语第二批 · 紧凑等价兼容读链）
 *
 * 统一守住仓内带版本号的高危 JSON 持久化边界：
 * - state.json（storage-load）：STATE_SCHEMA_VERSION=2，兼容 v1（pinnedIds/recentIds/settings）
 *   串行迁移到 v2；未来版本/非法结构 fail-closed。
 * - config.json（storage-load）：LibraryConfig configVersion=1；R16 之前无 configVersion 的
 *   历史配置按 v1 归一；未来版本 fail-closed。
 * - 模板导入导出包 export bundle（import-file）：EXPORT_SCHEMA_VERSION=1；更高/未知版本 fail-closed。
 * - Vault 跨机快照（import-file）：VAULT_SCHEMA_VERSION=1（schemaVersion 与 v 双重校验）；未来版本 fail-closed。
 * - 全生态联合灾备包 data-backup（import-file）：version=1；历史无版本载荷按 v1 口径；
 *   一旦声明非 1 版本一律 fail-closed。
 *
 * 预算约束：为守住 dist/index.js 预算（hard 708640 / baseline 622185），本门禁不把整套
 * kit lv-boundary-schema 打进入口，而是自包含实现等价的版本门禁、串行迁移、fail-closed
 * 与隔离回调；字段级清洗仍由各领域既有归一化函数完成。本文件只依赖常量，不反向依赖
 * storage/transfer/service，避免循环依赖。
 */
import {EXPORT_SCHEMA_VERSION, PROTOCOL_NAME, STATE_SCHEMA_VERSION} from "../constants";

export const STATE_COMPAT_EXPECTED_SCHEMA_VERSION = STATE_SCHEMA_VERSION;
export const LIBRARY_CONFIG_EXPECTED_VERSION = 1;
export const EXPORT_BUNDLE_EXPECTED_SCHEMA_VERSION = EXPORT_SCHEMA_VERSION;
export const VAULT_SNAPSHOT_EXPECTED_SCHEMA_VERSION = 1;
export const DATA_BACKUP_EXPECTED_VERSION = 1;

export type CompatBoundary = "storage-load" | "import-file";
export type CompatCode =
    | "ok"
    | "invalid-json"
    | "not-an-object"
    | "schema-mismatch"
    | "schema-version-mismatch"
    | "migration-failed";

export interface CompatIssue {
    path: string;
    message: string;
}

export interface CompatQuarantineInput {
    boundary: CompatBoundary;
    source: string;
    raw: string;
    code: CompatCode;
    error: string;
    issues: CompatIssue[];
}

export type CompatQuarantine = (input: CompatQuarantineInput) => string | null | undefined | void;

export interface CompatReadOptions {
    source?: string;
    quarantine?: CompatQuarantine;
}

export interface CompatParseResult<T> {
    ok: boolean;
    code: CompatCode;
    value?: T;
    error?: string;
    issues: CompatIssue[];
    quarantined?: boolean;
    quarantinePath?: string;
}

export interface StateCompatOptions extends CompatReadOptions {
    /**
     * 缺少 schemaVersion 字段时的历史口径：
     * - "v1"（默认，state.json）：旧代码把未标版本的状态按 v1 迁移；
     * - "current"（部分旧灾备内嵌 state 片段）：按当前版本校验，避免误当 v1 丢字段。
     */
    missingSchemaVersion?: "v1" | "current";
}

type PlainRecord = Record<string, unknown>;

function isPlainRecord(value: unknown): value is PlainRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeStringify(value: unknown): string {
    try {
        return JSON.stringify(value) ?? "";
    } catch {
        return "";
    }
}

function observePlainRecord(raw: unknown): PlainRecord | null {
    if (isPlainRecord(raw)) return raw;
    if (typeof raw !== "string") return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        return isPlainRecord(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export function observeNumericVersion(raw: unknown, field: string): number | null {
    const record = observePlainRecord(raw);
    if (!record) return null;
    const value = record[field];
    return typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : null;
}

/**
 * state v1 → v2 串行迁移：
 * v1 形状：{schemaVersion:1, pinnedIds, recentIds, settings:{typeFilter, tagFilter}}。
 */
export function migrateStateV1ToV2(fromVersion: number, value: unknown): PlainRecord {
    if (fromVersion !== 1) throw new Error(`unsupported state schema source version v${fromVersion}`);
    if (!isPlainRecord(value)) throw new TypeError("state v1 value must be an object");
    const settings = isPlainRecord(value.settings) ? value.settings : {};
    return {
        schemaVersion: STATE_COMPAT_EXPECTED_SCHEMA_VERSION,
        favorites: Array.isArray(value.pinnedIds) ? value.pinnedIds : value.favorites,
        recents: Array.isArray(value.recentIds)
            ? (value.recentIds as unknown[]).map((id) => ({id, usedAt: Date.now()}))
            : value.recents,
        sort: value.sort,
        uiPrefs: {
            lastTypeFilter: settings.typeFilter,
            lastTagFilter: settings.tagFilter,
        },
        providers: value.providers,
    };
}

interface GateConfig {
    boundary: CompatBoundary;
    source: string;
    field: string;
    expected: number;
    defaultVersion?: number;
    floorVersion?: boolean;
    compat?: Record<number, (value: PlainRecord) => PlainRecord>;
    validate?: (record: PlainRecord) => CompatIssue[];
    quarantine?: CompatQuarantine;
}

function failResult<T>(
    cfg: Pick<GateConfig, "boundary" | "source" | "quarantine">,
    rawText: string,
    code: CompatCode,
    error: string,
    issues: CompatIssue[] = [],
): CompatParseResult<T> {
    const result: CompatParseResult<T> = {ok: false, code, error, issues};
    if (cfg.quarantine) {
        try {
            const path = cfg.quarantine({
                boundary: cfg.boundary,
                source: cfg.source,
                raw: rawText,
                code,
                error,
                issues,
            });
            if (typeof path === "string" && path) {
                result.quarantined = true;
                result.quarantinePath = path;
            }
        } catch {
            // 隔离回调失败不得改变 fail-closed 结论
        }
    }
    return result;
}

function gateParse<T extends PlainRecord>(raw: unknown, cfg: GateConfig): CompatParseResult<T> {
    const fail = (rawText: string, code: CompatCode, error: string, issues: CompatIssue[] = []) =>
        failResult<T>(cfg, rawText, code, error, issues);

    let record: PlainRecord;
    let rawText: string;
    if (typeof raw === "string") {
        rawText = raw;
        if (!raw.trim()) return fail(rawText, "invalid-json", "JSON 为空，fail-closed 拒绝读取");
        try {
            const parsed: unknown = JSON.parse(raw);
            if (!isPlainRecord(parsed)) {
                return fail(rawText, "not-an-object", "顶层必须为 JSON 对象，fail-closed 拒绝读取");
            }
            record = parsed;
        } catch {
            return fail(rawText, "invalid-json", "JSON 解析失败，fail-closed 拒绝读取");
        }
    } else if (isPlainRecord(raw)) {
        record = raw;
        rawText = safeStringify(raw);
    } else if (raw === null || raw === undefined) {
        return fail("", "invalid-json", "JSON 为空，fail-closed 拒绝读取");
    } else {
        return fail(safeStringify(raw), "not-an-object", "顶层必须为 JSON 对象，fail-closed 拒绝读取");
    }

    let current: PlainRecord = record;
    const hasVersion = Object.prototype.hasOwnProperty.call(current, cfg.field) && current[cfg.field] !== undefined;
    if (!hasVersion && cfg.defaultVersion !== undefined) {
        current = {...current, [cfg.field]: cfg.defaultVersion};
    }
    const rawVersion = current[cfg.field];
    if (cfg.floorVersion && typeof rawVersion === "number" && Number.isFinite(rawVersion) && !Number.isInteger(rawVersion)) {
        current = {...current, [cfg.field]: Math.floor(rawVersion)};
    }
    const version = current[cfg.field];
    if (typeof version !== "number" || !Number.isFinite(version) || !Number.isInteger(version)) {
        return fail(rawText, "schema-version-mismatch", `${cfg.field}=${String(version)} 无效，fail-closed 拒绝读取`);
    }
    if (version > cfg.expected) {
        return fail(rawText, "schema-version-mismatch", `${cfg.field}=${version} 为未来版本（期望 v${cfg.expected}），fail-closed 拒绝读取`);
    }
    if (version < cfg.expected) {
        const migrate = cfg.compat && cfg.compat[version];
        if (!migrate) {
            return fail(rawText, "schema-version-mismatch", `${cfg.field}=${version} 为未知/不支持版本，fail-closed 拒绝读取`);
        }
        try {
            const migrated = migrate(current);
            if (!isPlainRecord(migrated) || migrated[cfg.field] !== cfg.expected) {
                throw new Error("migrated result version mismatch");
            }
            current = migrated;
        } catch (err) {
            return fail(rawText, "migration-failed", `v${version} 迁移失败：${String(err)}，fail-closed 拒绝读取`);
        }
    }

    const issues = cfg.validate ? cfg.validate(current) : [];
    if (issues.length > 0) {
        const detail = issues.map((issue) => `${issue.path} ${issue.message}`).join("; ");
        return fail(rawText, "schema-mismatch", `结构校验失败：${detail}，fail-closed 拒绝读取`, issues);
    }
    return {ok: true, code: "ok", value: current as T, issues: []};
}

function checkOptionalType(
    record: PlainRecord,
    issues: CompatIssue[],
    key: string,
    type: "string" | "object" | "array",
    nullable = false,
): void {
    const value = record[key];
    if (value === undefined || (nullable && value === null)) return;
    const ok = type === "object" ? isPlainRecord(value) : type === "array" ? Array.isArray(value) : typeof value === type;
    if (!ok) issues.push({path: `$.${key}`, message: `应为 ${type}${nullable ? " 或 null" : ""}`});
}

// ---- state.json ----

export function parseStateCompat(
    raw: unknown,
    options: StateCompatOptions = {},
): CompatParseResult<PlainRecord> {
    const defaultVersion = options.missingSchemaVersion === "current"
        ? STATE_COMPAT_EXPECTED_SCHEMA_VERSION
        : 1;
    return gateParse<PlainRecord>(raw, {
        boundary: "storage-load",
        source: options.source ?? "state.json",
        field: "schemaVersion",
        expected: STATE_COMPAT_EXPECTED_SCHEMA_VERSION,
        defaultVersion,
        floorVersion: true,
        compat: {1: (value) => migrateStateV1ToV2(1, value)},
        quarantine: options.quarantine,
    });
}

// ---- config.json ----

export function parseLibraryConfigCompat(
    raw: unknown,
    options: CompatReadOptions = {},
): CompatParseResult<PlainRecord> {
    return gateParse<PlainRecord>(raw, {
        boundary: "storage-load",
        source: options.source ?? "config.json",
        field: "configVersion",
        expected: LIBRARY_CONFIG_EXPECTED_VERSION,
        defaultVersion: LIBRARY_CONFIG_EXPECTED_VERSION,
        floorVersion: true,
        quarantine: options.quarantine,
    });
}

// ---- 模板导入导出包 export bundle ----

export function parseExportBundleCompat(
    rawJson: string,
    options: CompatReadOptions = {},
): CompatParseResult<PlainRecord> {
    return gateParse<PlainRecord>(rawJson, {
        boundary: "import-file",
        source: options.source ?? "export-bundle.json",
        field: "schemaVersion",
        expected: EXPORT_BUNDLE_EXPECTED_SCHEMA_VERSION,
        validate: (record) => {
            const issues: CompatIssue[] = [];
            if (record.protocol !== PROTOCOL_NAME) issues.push({path: "$.protocol", message: `应为 ${PROTOCOL_NAME}`});
            if (!Array.isArray(record.items)) issues.push({path: "$.items", message: "应为数组"});
            return issues;
        },
        quarantine: options.quarantine,
    });
}

// ---- Vault 跨机快照 ----

export function parseVaultSnapshotCompat(
    raw: unknown,
    options: CompatReadOptions = {},
): CompatParseResult<PlainRecord> {
    return gateParse<PlainRecord>(raw, {
        boundary: "import-file",
        source: options.source ?? "vault-snapshot.json",
        field: "schemaVersion",
        expected: VAULT_SNAPSHOT_EXPECTED_SCHEMA_VERSION,
        validate: (record) => {
            const issues: CompatIssue[] = [];
            if (record.v !== undefined && record.v !== VAULT_SNAPSHOT_EXPECTED_SCHEMA_VERSION) {
                issues.push({path: "$.v", message: `=v${String(record.v)} 为未来/未知版本，fail-closed 拒绝读取`});
            }
            checkOptionalType(record, issues, "plugin", "string");
            checkOptionalType(record, issues, "exportedAt", "string");
            checkOptionalType(record, issues, "config", "object", true);
            checkOptionalType(record, issues, "state", "object");
            checkOptionalType(record, issues, "itemsBundle", "object", true);
            return issues;
        },
        quarantine: options.quarantine,
    });
}

// ---- 全生态联合灾备包 data-backup ----

export function parseDataBackupCompat(
    raw: unknown,
    options: CompatReadOptions = {},
): CompatParseResult<PlainRecord> {
    // 早于版本字段的历史/局部灾备载荷没有 version：按 v1 兼容口径；
    // 一旦出现 version 且不为 1（未知/未来版本）一律 fail-closed。
    return gateParse<PlainRecord>(raw, {
        boundary: "import-file",
        source: options.source ?? "data-backup.json",
        field: "version",
        expected: DATA_BACKUP_EXPECTED_VERSION,
        defaultVersion: DATA_BACKUP_EXPECTED_VERSION,
        validate: (record) => {
            const issues: CompatIssue[] = [];
            checkOptionalType(record, issues, "plugin", "string");
            checkOptionalType(record, issues, "exportedAt", "string");
            checkOptionalType(record, issues, "config", "object", true);
            checkOptionalType(record, issues, "state", "object");
            checkOptionalType(record, issues, "itemsBundle", "object", true);
            checkOptionalType(record, issues, "items", "array");
            checkOptionalType(record, issues, "privacy", "object");
            return issues;
        },
        quarantine: options.quarantine,
    });
}
