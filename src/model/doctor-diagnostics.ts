// T-W4-08 · 小驴常用只读 Doctor 诊断摘要与 Bug 反馈链接（0-Key / 0-正文 / 白名单字段）
// 纯模型层：不依赖 UI/内核，翻译/导出/URL 拼装均可直接单测。
//
// 设计口径：
// - 只读：仅消费调用方传入的快照（版本 / 笔记本 / AI 通道布尔事实 / 已注册探针结果），
//   不读笔记正文、不读任何 Key/Token 明文、不写库；
// - 导出前统一走共享 `buildDoctorExport` + `assertDoctorExportSafe`，自检不通过时 fail-closed
//   （返回空 exportJson 且 Issue 链接退化为纯模板，不携带任何诊断文本）；
// - Issue 链接只使用脱敏导出对象（白名单字段）拼装预填 title/body，绝不拼接原始 snapshot。
import {
    assertDoctorExportSafe,
    buildDoctorExport,
    doctorExportJson,
    evaluateDoctor,
    redactDoctorText,
    type LvDoctorReport,
    type LvDoctorSnapshot,
} from "../libs/lv-en-wire";
import { LV_ECOSYSTEM_VERSION } from "../libs/lv-notice-kit";
import { PLUGIN_VERSION } from "../constants";
import type { LibraryConfig } from "./storage";

export type LvDoctorVersionsSnapshot = NonNullable<LvDoctorSnapshot["versions"]>;
export type LvDoctorExportShape = ReturnType<typeof buildDoctorExport>;

export const COMMON_DOCTOR_REPO_SLUG = "xiaolv-suite/xiaolv-common";
export const COMMON_DOCTOR_BUG_TEMPLATE = "bug_report.md";
export const COMMON_DOCTOR_ISSUES_NEW_URL = `https://github.com/${COMMON_DOCTOR_REPO_SLUG}/issues/new`;
export const COMMON_DOCTOR_BUG_BASE_URL = `${COMMON_DOCTOR_ISSUES_NEW_URL}?template=${COMMON_DOCTOR_BUG_TEMPLATE}`;
const ISSUE_BODY_MAX = 1500;

export interface CommonDoctorNotebookLike {
    id?: string;
    name?: string;
    encrypted?: boolean;
    unlocked?: boolean;
    state?: string;
}

export interface CommonDoctorSnapshotInput {
    siyuanVersion?: string;
    pluginVersion?: string;
    config?: LibraryConfig | null;
    notebooks?: CommonDoctorNotebookLike[];
    /** 由 describeCommonAiChannelBadge().key 传入；缺省时实时只读推导（不读 Key 明文）。 */
    aiBadgeKey?: string;
    safety?: LvDoctorSnapshot["safety"];
    host?: any;
}

export interface CommonDoctorResult {
    snapshot: LvDoctorSnapshot;
    versions: LvDoctorVersionsSnapshot;
    report: LvDoctorReport;
    exportObject: LvDoctorExportShape;
    /** 脱敏自检通过时的完整 JSON；未通过时为空串（fail-closed）。 */
    exportJson: string;
    audit: {ok: boolean; violations: string[]};
    /** 面向用户的一行摘要（仅计数）。 */
    summaryLine: string;
    issueUrl: string;
    issueTitle: string;
    issueBody: string;
}

/** 只读取 EN-02 安全模式熔断状态的模块名/原因（不包含正文）；导出投影会省略该条自由文本。 */
export function readCommonSafetySnapshot(host: any = globalThis): NonNullable<LvDoctorSnapshot["safety"]> {
    try {
        const store = host?.__LV_SAFE_MODE__;
        const disabled: Array<{module?: string; reason?: string}> = [];
        if (store && typeof store.values === "function") {
            for (const entry of store.values()) {
                if (entry && entry.disabled === true) {
                    disabled.push({module: String(entry.module || ""), reason: String(entry.lastError || "")});
                }
            }
        }
        return {disabledModules: disabled};
    } catch {
        return {disabledModules: []};
    }
}

function buildCommonAiSnapshot(badgeKey: string | undefined): NonNullable<LvDoctorSnapshot["ai"]> {
    const key = String(badgeKey || "shared-key");
    const siyuanOnly = key === "siyuan-only";
    const router = key === "shared-router";
    // 仅透出布尔/枚举事实：不读取、不保存任何 Key 明文或接口地址。
    return {
        channels: [
            {id: "siyuan", label: "思源内置 AI", kind: "siyuan", enabled: siyuanOnly || router},
            {
                id: "user_custom",
                label: router ? "生态共享路由" : "共享 Key / 自配外部",
                kind: "user_custom",
                enabled: !siyuanOnly,
                hasKey: !siyuanOnly,
                keyStorage: "siyuan-slot",
            },
        ],
        activeChannelId: siyuanOnly ? "siyuan" : "",
        siyuanOnly,
    };
}

/** 构造只读 Doctor 快照：仅版本、笔记本元数据、AI 通道布尔事实与熔断状态。 */
export function buildCommonDoctorSnapshot(input: CommonDoctorSnapshotInput = {}): LvDoctorSnapshot {
    const siyuanVersion = redactDoctorText(String(input.siyuanVersion || ""), 40);
    const pluginVersion = redactDoctorText(String(input.pluginVersion || PLUGIN_VERSION), 40);
    const versions: LvDoctorVersionsSnapshot = {
        kitProtocol: Number(LV_ECOSYSTEM_VERSION) || 0,
        siyuanVersion: siyuanVersion || "未知",
        pluginVersion: pluginVersion || "未知",
        chunkProtocols: [],
    };
    const snapshot: LvDoctorSnapshot = {
        generatedAt: Date.now(),
        versions,
        ai: buildCommonAiSnapshot(input.aiBadgeKey),
        safety: input.safety || readCommonSafetySnapshot(input.host),
    };
    if (Array.isArray(input.notebooks)) {
        const list = input.notebooks
            .filter((nb) => nb && typeof nb === "object")
            .map((nb) => ({
                id: String(nb.id || "").trim(),
                name: redactDoctorText(nb.name || "", 80),
                encrypted: nb.encrypted === true,
                unlocked: nb.unlocked === true,
                state: String(nb.state || ""),
            }))
            .filter((nb) => nb.id.length > 0);
        const cfg = input.config || null;
        const rawSelected = cfg ? (cfg.mode === "notebook" ? cfg.notebookIds : cfg.containerDocIds) : [];
        const selectedIDs = Array.isArray(rawSelected)
            ? rawSelected.map((id) => String(id || "").trim()).filter(Boolean)
            : [];
        snapshot.notebooks = {selectedIDs, list};
    }
    return snapshot;
}

function buildIssueTitle(exportObject: LvDoctorExportShape): string {
    const s = exportObject.summary;
    return redactDoctorText(
        `[体检] 小驴常用 v${exportObject.product.pluginVersion} · 正常${s.ok}/注意${s.warn}/失败${s.fail}`,
        120,
    );
}

function buildIssueBody(exportObject: LvDoctorExportShape): string {
    const s = exportObject.summary;
    const product = exportObject.product;
    const lines: string[] = [
        "### 问题描述 / What happened",
        "<!-- 请补充复现步骤；请勿粘贴 Token、笔记正文、私密截图或完整本地路径 -->",
        "",
        "### 脱敏诊断摘要 / Redacted doctor summary (0 Key / 0 正文)",
        `- 结论：${s.verdict}（正常 ${s.ok} · 注意 ${s.warn} · 失败 ${s.fail} · 未接入 ${s.skipped} · 共 ${s.total}）`,
        `- 思源版本：${product.siyuanVersion}`,
        `- 插件版本：${product.pluginVersion}`,
        `- lv-kit 协议：${product.kitProtocol ?? "未知"}`,
    ];
    for (const check of exportObject.checks) {
        // 仅使用脱敏导出对象中的白名单字段；textSafe=false 的自由文本一律不进入 Issue 正文。
        const summaryText = check.textSafe === true ? `：${check.summary}` : "";
        const line = `- [${check.status}] ${check.id} · ${check.title}${summaryText}`;
        if (lines.join("\n").length + line.length > ISSUE_BODY_MAX) {
            lines.push("- …（其余检查项请粘贴下方复制的完整脱敏 JSON）");
            break;
        }
        lines.push(line);
    }
    lines.push("", "> 完整脱敏 JSON 请粘贴到下方（设置 → 健康体检 → 复制脱敏诊断摘要）。");
    return lines.join("\n").slice(0, ISSUE_BODY_MAX);
}

/** 预填 Issue 模板链接：只由脱敏导出对象拼装；自检失败时退化为纯模板链接。 */
export function buildCommonDoctorIssue(
    exportObject: LvDoctorExportShape,
    auditOk: boolean,
): {title: string; body: string; url: string} {
    if (!auditOk) {
        return {title: "", body: "", url: COMMON_DOCTOR_BUG_BASE_URL};
    }
    const title = buildIssueTitle(exportObject);
    const body = buildIssueBody(exportObject);
    const url = `${COMMON_DOCTOR_BUG_BASE_URL}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    return {title, body, url};
}

/** 评估快照 → 只读报告 → 脱敏导出 → 自检 + 预填 Issue 链接（纯函数，可单测）。 */
export function buildCommonDoctorResult(snapshot: LvDoctorSnapshot | null | undefined): CommonDoctorResult {
    const safeSnapshot: LvDoctorSnapshot = snapshot && typeof snapshot === "object" ? snapshot : {};
    const versions: LvDoctorVersionsSnapshot = safeSnapshot.versions || {
        kitProtocol: Number(LV_ECOSYSTEM_VERSION) || 0,
        siyuanVersion: "未知",
        pluginVersion: PLUGIN_VERSION,
        chunkProtocols: [],
    };
    const report = evaluateDoctor(safeSnapshot);
    const exportObject = buildDoctorExport(report, versions);
    const exportJson = doctorExportJson(report, versions);
    const audit = assertDoctorExportSafe(exportJson);
    const issue = buildCommonDoctorIssue(exportObject, audit.ok);
    const s = report.summary;
    return {
        snapshot: safeSnapshot,
        versions,
        report,
        exportObject,
        exportJson: audit.ok ? exportJson : "",
        audit,
        summaryLine: `正常 ${s.ok} · 注意 ${s.warn} · 失败 ${s.fail} · 未接入 ${s.skipped}`,
        issueUrl: issue.url,
        issueTitle: issue.title,
        issueBody: issue.body,
    };
}
