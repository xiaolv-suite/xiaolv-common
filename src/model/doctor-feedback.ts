/**
 * Wave 4 T-W4-08 · 设置/诊断区 lv-doctor 脱敏摘要与 Bug 模板反馈闭环。
 *
 * 0-Key / 0-正文口径：
 * - 只采集白名单字段（版本/协议、配置模式与目标数量、加密本布尔、AI 启用布尔、库配置检查计数）；
 * - 导出统一走 `lv-doctor` 的 `evaluateDoctor` -> `doctorExportJson`（白名单投影 + 逐串脱敏 + 160 字截断）；
 * - 再经 `assertDoctorExportSafe` 负向自检；任何不安全结果 fail-closed 退回仅状态的空白安全摘要；
 * - 绝不把配置原文、条目标题/正文/URL/剪贴板、API Key/Token 写入导出 JSON。
 */
import {
    assertDoctorExportSafe,
    doctorExportJson,
    evaluateDoctor,
    listRegisteredDoctorChecks,
    redactDoctorText,
    type LvDoctorCheckResult,
    type LvDoctorReport,
    type LvDoctorSnapshot,
} from "../libs/lv-en-wire";
import { COMMON_DOCTOR_BUG_TEMPLATE_URL, PLUGIN_VERSION } from "../constants";

export { COMMON_DOCTOR_BUG_TEMPLATE_URL } from "../constants";
export { registerDoctorChecks, withPreMigrationSnapshot } from "../libs/lv-en-wire";
export const COMMON_DOCTOR_KIT_PROTOCOL = 210;

export interface CommonDoctorConfigLike {
    mode?: string;
    notebookIds?: readonly string[];
    containerDocIds?: readonly string[];
}

export interface CommonDoctorNotebookLike {
    id?: string;
    encrypted?: boolean;
    unlocked?: boolean;
    state?: string;
}

export interface CommonDoctorFeedbackInput {
    siyuanVersion?: unknown;
    chunkProtocols?: ReadonlyArray<{ name?: unknown; protocol?: unknown }>;
    config?: CommonDoctorConfigLike | null;
    notebooks?: ReadonlyArray<CommonDoctorNotebookLike>;
    aiEnabled?: boolean;
    generatedAt?: number;
}

export interface CommonDoctorFeedbackResult {
    snapshot: LvDoctorSnapshot;
    report: LvDoctorReport;
    json: string;
    safe: boolean;
    violations: string[];
    bugTemplateUrl: string;
}

function sanitizeVersion(raw: unknown): string {
    if (typeof raw !== "string") return "未知";
    const trimmed = raw.trim();
    // 只接受纯版本号字符，拒绝夹带正文/Key/空白的自由文本。
    return /^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/.test(trimmed) ? redactDoctorText(trimmed, 40) : "未知";
}

function readKernelVersion(): string {
    try {
        const raw = (globalThis as unknown as { siyuan?: { config?: { system?: { kernelVersion?: unknown } } } })
            .siyuan?.config?.system?.kernelVersion;
        return sanitizeVersion(raw);
    } catch {
        return "未知";
    }
}

function readLoadedChunkProtocols(): Array<{ name: string; protocol: number }> {
    try {
        const chunks = (globalThis as unknown as { __LV_KIT_CHUNKS__?: Record<string, unknown> }).__LV_KIT_CHUNKS__;
        if (!chunks || typeof chunks !== "object") return [];
        return Object.keys(chunks)
            .filter((name) => /^lv-kit-[a-z0-9-]+$/i.test(name))
            .sort()
            .map((name) => {
                const entry = chunks[name] as { protocol?: unknown; version?: unknown } | null | undefined;
                const protocol = Number(entry?.protocol ?? entry?.version);
                return Number.isFinite(protocol) ? { name, protocol } : null;
            })
            .filter((item): item is { name: string; protocol: number } => item !== null);
    } catch {
        return [];
    }
}

function sanitizeChunkProtocols(
    input?: ReadonlyArray<{ name?: unknown; protocol?: unknown }>
): Array<{ name: string; protocol: number }> {
    const source = Array.isArray(input) ? input : readLoadedChunkProtocols();
    return source
        .map((item) => {
            const rawName = typeof item?.name === "string" ? item.name.trim() : "";
            const name = /^lv-kit-[a-z0-9-]{1,48}$/i.test(rawName) ? rawName : "chunk";
            const protocol = Number(item?.protocol);
            return Number.isFinite(protocol) ? { name, protocol } : null;
        })
        .filter((item): item is { name: string; protocol: number } => item !== null)
        .slice(0, 32);
}

function modeLabel(mode: unknown): string {
    if (mode === "notebook") return "笔记本";
    if (mode === "tree") return "文档树";
    if (mode === "doc") return "库文档";
    return "未配置";
}

function buildLibraryCheck(config: CommonDoctorConfigLike | null | undefined): LvDoctorCheckResult {
    const title = "常用 · 内容库";
    if (!config) {
        return {
            id: "common.library",
            title,
            status: "warn",
            summary: "内容库未配置",
            details: ["首次使用需在设置里选择库落点"],
            safeForExport: true,
        };
    }
    const mode = modeLabel(config.mode);
    const targets = config.mode === "notebook"
        ? (Array.isArray(config.notebookIds) ? config.notebookIds.length : 0)
        : (Array.isArray(config.containerDocIds) ? config.containerDocIds.length : 0);
    return {
        id: "common.library",
        title,
        status: targets > 0 ? "ok" : "warn",
        summary: `内容库已配置（${mode}）`,
        details: [`落点：${mode}`, `目标数：${targets}`],
        safeForExport: true,
    };
}

function selectedNotebookIds(config: CommonDoctorConfigLike | null | undefined): string[] {
    if (!config) return [];
    const raw = config.mode === "notebook" ? config.notebookIds : config.containerDocIds;
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .slice(0, 64);
}

/** 构造 lv-doctor 快照：仅白名单元数据，不读取/携带用户正文与凭据。 */
export function collectCommonDoctorSnapshot(input: CommonDoctorFeedbackInput = {}): LvDoctorSnapshot {
    const config = input.config ?? null;
    const selectedIDs = selectedNotebookIds(config);
    const encryptedIDs = new Set(
        (Array.isArray(input.notebooks) ? input.notebooks : [])
            .filter((nb) => nb && (nb.encrypted === true || nb.unlocked === true || ["Locked", "Unlocked", "Unlocking", "Locking"].includes(String(nb.state || ""))))
            .map((nb) => String(nb.id || ""))
            .filter(Boolean)
    );
    const notebookList = [
        ...Array.from(encryptedIDs).map((id) => ({ id, encrypted: true })),
        ...selectedIDs.filter((id) => !encryptedIDs.has(id)).map((id) => ({ id, encrypted: false })),
    ];
    let hasRegisteredLibrary = false;
    try {
        hasRegisteredLibrary = listRegisteredDoctorChecks().some((spec) => spec.id === "common.library");
    } catch {
        hasRegisteredLibrary = false;
    }
    const extraChecks: LvDoctorCheckResult[] = hasRegisteredLibrary ? [] : [buildLibraryCheck(config)];
    const versions: NonNullable<LvDoctorSnapshot["versions"]> = {
        kitProtocol: COMMON_DOCTOR_KIT_PROTOCOL,
        pluginVersion: PLUGIN_VERSION,
        siyuanVersion: input.siyuanVersion !== undefined ? sanitizeVersion(input.siyuanVersion) : readKernelVersion(),
        chunkProtocols: sanitizeChunkProtocols(input.chunkProtocols),
    };
    const snapshot: LvDoctorSnapshot = {
        ...(typeof input.generatedAt === "number" && Number.isFinite(input.generatedAt) ? { generatedAt: input.generatedAt } : {}),
        versions,
        notebooks: { selectedIDs, list: notebookList },
        extraChecks,
    };
    if (typeof input.aiEnabled === "boolean") {
        snapshot.ai = {
            channels: [{
                id: "common-local",
                label: "常用 AI",
                kind: "siyuan",
                enabled: input.aiEnabled,
                hasKey: false,
                keyStorage: "none",
            }],
            activeChannelId: input.aiEnabled ? "common-local" : undefined,
            siyuanOnly: true,
        };
    }
    return snapshot;
}

/** 生成脱敏诊断摘要（0-Key / 0-正文）；导出后强制经 assertDoctorExportSafe 负向自检。 */
export function buildCommonDoctorFeedback(input: CommonDoctorFeedbackInput = {}): CommonDoctorFeedbackResult {
    const snapshot = collectCommonDoctorSnapshot(input);
    const report = evaluateDoctor(snapshot);
    let json = doctorExportJson(report, snapshot.versions);
    let safety = assertDoctorExportSafe(json);
    if (!safety.ok) {
        // fail-closed：丢弃所有扩展探针自由文本，仅保留内置状态占位摘要。
        const fallbackSnapshot: LvDoctorSnapshot = {
            versions: snapshot.versions,
            notebooks: { selectedIDs: [], list: [] },
        };
        const fallbackReport = evaluateDoctor(fallbackSnapshot);
        json = doctorExportJson(fallbackReport, snapshot.versions);
        safety = assertDoctorExportSafe(json);
    }
    return {
        snapshot,
        report,
        json,
        safe: safety.ok,
        violations: safety.violations,
        bugTemplateUrl: COMMON_DOCTOR_BUG_TEMPLATE_URL,
    };
}
