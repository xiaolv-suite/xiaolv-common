"use strict";
// T-W4-08：小驴常用 lv-doctor 只读诊断摘要 + 预填 Bug 模板链接（0-Key / 0-正文 / 白名单字段）
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const bundle = require("./.build/entry.cjs");
const {doctorDiagnostics, lvEnWire} = bundle;
const ROOT = path.resolve(__dirname, "..");

// 运行期拼接，避免仓库密钥扫描把测试夹具误报成真实 Key
const SECRET_SK = ["sk", "supersecretvalue", "1234567890"].join("-");
const SECRET_BEARER = ["Bearer", "abcdefghijklmnop" + "1234567890"].join(" ");

function clearRegistry() {
    delete globalThis.__LV_DOCTOR_CHECKS__;
    delete globalThis.__LV_DOCTOR_BUDGETS__;
    const state = globalThis[Symbol.for("xiaolv.runtime.v2")];
    if (state && state.sharedSlots instanceof Map) {
        state.sharedSlots.delete("runtime.doctor.checks");
        state.sharedSlots.delete("runtime.doctor.budgets");
    }
}

test("T-W4-08 snapshot：只含版本/笔记本/AI 布尔事实，0 Key 0 正文", () => {
    const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({
        siyuanVersion: "3.9.1",
        pluginVersion: "2026.12.61",
        aiBadgeKey: "shared-router",
        config: {mode: "notebook", notebookIds: ["20260101000000-abcdefg"], containerDocIds: [], createdDocIds: [], configuredAt: 1},
        notebooks: [
            {id: "20260101000000-abcdefg", name: "我的私密笔记本", encrypted: false, unlocked: false, state: ""},
            {id: "20260101000000-hijklmn", name: "加密本", encrypted: true, unlocked: false, state: "Locked"},
        ],
    });
    assert.equal(snapshot.versions.kitProtocol, 210);
    assert.equal(snapshot.versions.siyuanVersion, "3.9.1");
    assert.equal(snapshot.versions.pluginVersion, "2026.12.61");
    assert.equal(snapshot.ai.siyuanOnly, false);
    assert.equal(snapshot.ai.channels.length, 2);
    assert.equal(snapshot.ai.channels.every((c) => !("apiKey" in c) && !("key" in c) && !("endpoint" in c)), true);
    assert.deepEqual(snapshot.notebooks.selectedIDs, ["20260101000000-abcdefg"]);
    assert.equal(snapshot.notebooks.list.length, 2);
    const raw = JSON.stringify(snapshot);
    assert.equal(/\b(?:body|content|markdown)\b/.test(raw), false, "快照不得包含正文负载字段");
});

test("T-W4-08 result：只读评估 + 脱敏导出通过自检，0 Key / 0 正文 / 0 笔记本名泄漏", () => {
    clearRegistry();
    try {
        const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({
            siyuanVersion: "3.9.1",
            pluginVersion: "2026.12.61",
            aiBadgeKey: "siyuan-only",
            config: {mode: "doc", notebookIds: [], containerDocIds: ["20260101000000-doc0001"], createdDocIds: [], configuredAt: 1},
            notebooks: [{id: "20260101000000-nb00001", name: "私密笔记本标题", encrypted: false}],
        });
        const result = doctorDiagnostics.buildCommonDoctorResult(snapshot);
        assert.equal(result.audit.ok, true, `脱敏自检应通过：${JSON.stringify(result.audit.violations)}`);
        assert.ok(result.exportJson.length > 0);
        const parsed = JSON.parse(result.exportJson);
        assert.equal(parsed.kind, "lv-doctor-export");
        assert.equal(parsed.schema, 1);
        assert.equal(parsed.redaction.keysIncluded, 0);
        assert.equal(parsed.redaction.bodyTextIncluded, 0);
        assert.equal(parsed.product.siyuanVersion, "3.9.1");
        assert.equal(parsed.product.pluginVersion, "2026.12.61");
        assert.equal(parsed.product.kitProtocol, 210);
        const versionCheck = parsed.checks.find((c) => c.id === "version");
        assert.equal(versionCheck.status, "ok");
        assert.equal(result.exportJson.includes("私密笔记本标题"), false, "笔记本名称不得进入导出");
        assert.equal(result.exportJson.includes("20260101000000-doc0001"), false, "库落点 ID 不得进入导出");
        const issue = doctorDiagnostics.buildCommonDoctorIssue(result.exportObject, true);
        assert.ok(issue.url.startsWith("https://github.com/xiaolv-suite/xiaolv-common/issues/new?template=bug_report.md&title="));
        const url = new URL(issue.url);
        assert.equal(url.searchParams.get("template"), "bug_report.md");
        assert.match(url.searchParams.get("title"), /^\[体检\] 小驴常用 v2026\.12\.61/);
        const body = url.searchParams.get("body");
        assert.match(body, /思源版本：3\.9\.1/);
        assert.match(body, /插件版本：2026\.12\.61/);
        assert.match(body, /lv-kit 协议：210/);
        assert.match(body, /\[ok\] version/);
        assert.equal(body.includes("私密笔记本标题"), false);
        assert.equal(/sk-|Bearer\s+[A-Za-z0-9]/i.test(decodeURIComponent(issue.url)), false);
    } finally {
        clearRegistry();
    }
});

test("T-W4-08 0-泄漏：注册探针摘要含 Key 时导出必须脱敏且 Issue 链接不带原文", () => {
    clearRegistry();
    try {
        lvEnWire.registerDoctorChecks([
            {
                id: "common.leaky",
                title: "泄漏探针",
                run: () => ({
                    id: "common.leaky",
                    title: "泄漏探针",
                    status: "ok",
                    summary: `apiKey=${SECRET_SK}`,
                    details: [`Authorization: ${SECRET_BEARER}`],
                    safeForExport: true,
                }),
            },
        ]);
        const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({siyuanVersion: "3.9.1", aiBadgeKey: "shared-key"});
        const result = doctorDiagnostics.buildCommonDoctorResult(snapshot);
        assert.equal(result.audit.ok, true, `脱敏后自检应通过：${JSON.stringify(result.audit.violations)}`);
        assert.equal(result.exportJson.includes(SECRET_SK), false, "导出 JSON 不得含 sk- 原文");
        assert.equal(result.exportJson.includes("abcdefghijklmnop1234567890"), false, "导出 JSON 不得含 Bearer 原文");
        const decodedUrl = decodeURIComponent(result.issueUrl);
        assert.equal(decodedUrl.includes(SECRET_SK), false, "Issue URL 不得含 Key 原文");
        assert.equal(decodedUrl.includes("abcdefghijklmnop1234567890"), false, "Issue URL 不得含 Bearer 原文");
        assert.match(decodedUrl, /已脱敏/);
    } finally {
        clearRegistry();
    }
});

test("T-W4-08 fail-closed：探针带长正文句式/异常时自检拦截，exportJson 置空且 Issue 链接退化为纯模板", () => {
    clearRegistry();
    try {
        lvEnWire.registerDoctorChecks([
            {
                id: "common.prose",
                title: "正文探针",
                run: () => ({
                    id: "common.prose",
                    title: "正文探针",
                    status: "warn",
                    summary: "这是用户的私密日记正文，包含多个句子；不应被导出。还有更多内容。",
                    safeForExport: true,
                }),
            },
        ]);
        const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({siyuanVersion: "3.9.1", aiBadgeKey: "shared-key"});
        const result = doctorDiagnostics.buildCommonDoctorResult(snapshot);
        assert.equal(result.audit.ok, false);
        assert.ok(result.audit.violations.some((v) => v.startsWith("prose-summary:common.prose")));
        assert.equal(result.exportJson, "", "自检失败时不得给出可复制的摘要");
        assert.equal(result.issueUrl, doctorDiagnostics.COMMON_DOCTOR_BUG_BASE_URL);
        assert.equal(result.issueUrl.includes("template=bug_report.md"), true);
        assert.equal(result.issueUrl.includes("body="), false);
        assert.equal(result.issueUrl.includes("title="), false);
        assert.equal(decodeURIComponent(result.issueUrl).includes("私密日记"), false);
    } finally {
        clearRegistry();
    }
});

test("T-W4-08 负向探针/安全模式自由文本不进入导出（0 正文）", () => {
    clearRegistry();
    try {
        lvEnWire.registerDoctorChecks([
            {
                id: "common.throws",
                title: "异常探针",
                run: () => {
                    throw new Error(`probe crashed ${SECRET_SK}`);
                },
            },
        ]);
        const host = {
            __LV_SAFE_MODE__: new Map([
                ["ecosystem::risky", {module: "risky", disabled: true, lastError: `用户正文泄漏 ${SECRET_SK}`}],
            ]),
        };
        const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({siyuanVersion: "3.9.1", aiBadgeKey: "shared-key", host});
        assert.equal(snapshot.safety.disabledModules.length, 1, "本地快照记录熔断状态");
        const result = doctorDiagnostics.buildCommonDoctorResult(snapshot);
        assert.equal(result.audit.ok, true, `异常探针不应击穿导出：${JSON.stringify(result.audit.violations)}`);
        assert.equal(result.exportJson.includes(SECRET_SK), false);
        assert.equal(result.exportJson.includes("用户正文泄漏"), false);
        assert.equal(result.exportJson.includes("probe crashed"), false);
        const probe = result.exportObject.checks.find((c) => c.id === "common.throws");
        assert.equal(probe.textSafe, false);
        assert.match(probe.summary, /自由文本已省略/);
        const safety = result.exportObject.checks.find((c) => c.id === "safety-mode");
        assert.equal(safety.textSafe, false);
        assert.deepEqual(safety.details, []);
    } finally {
        clearRegistry();
    }
});

test("T-W4-08 AI 通道快照：仅布尔事实，不读取/不输出任何 Key", () => {
    const prev = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (key) => (key === "lv_ai_router_config_v1" ? JSON.stringify({userCustom: {apiKey: SECRET_SK, baseUrl: "https://example.invalid"}}) : null),
        setItem: () => {},
        removeItem: () => {},
    };
    try {
        const snapshot = doctorDiagnostics.buildCommonDoctorSnapshot({siyuanVersion: "3.9.1", aiBadgeKey: "shared-router"});
        const result = doctorDiagnostics.buildCommonDoctorResult(snapshot);
        assert.equal(result.audit.ok, true, JSON.stringify(result.audit.violations));
        assert.equal(result.exportJson.includes(SECRET_SK), false);
        assert.equal(result.exportJson.includes("example.invalid"), false);
        assert.equal(JSON.stringify(snapshot).includes(SECRET_SK), false);
        assert.equal(result.issueUrl.includes(SECRET_SK), false);
    } finally {
        if (prev === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = prev;
    }
});

test("T-W4-08 UI/模板契约：桌面与移动共用设置页入口，含复制/Issue 按钮与无障碍声明", () => {
    const settingsTs = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    const helperTs = fs.readFileSync(path.join(ROOT, "src", "service", "settings-helper.ts"), "utf8");
    const scss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "en.json"), "utf8"));
    const templatePath = path.join(ROOT, ".github", "ISSUE_TEMPLATE", "bug_report.md");

    assert.match(settingsTs, /dataset\.xlcControl = "settings\.health\.doctorCopy"/);
    assert.match(settingsTs, /dataset\.xlcControl = "settings\.health\.doctorIssue"/);
    assert.match(settingsTs, /dataset\.xlcControl = "settings\.health\.doctorStatus"/);
    assert.match(settingsTs, /doctorStatus\.setAttribute\("role", "status"\)/);
    assert.match(settingsTs, /doctorStatus\.setAttribute\("aria-live", "polite"\)/);
    assert.match(settingsTs, /doctorActions\.setAttribute\("role", "toolbar"\)/);
    assert.match(settingsTs, /writeRichClipboard\(result\.exportJson\)/);
    assert.match(settingsTs, /window\.open\(result\.issueUrl, "_blank", "noopener,noreferrer"\)/);
    assert.match(settingsTs, /if \(!result\.audit\.ok\)[\s\S]*?ctx\.notify\("error", t\("doctorBlocked"\)\)/);
    assert.match(helperTs, /collectDoctorSnapshot: \(\) => this\.collectDoctorSnapshot\(\)/);
    assert.match(helperTs, /kernel\.request\("version", \{\}\)/);
    assert.match(helperTs, /kernel\.request\("lsNotebooks", \{\}\)/);
    assert.equal(/apiKey\.trim\(\)/.test(helperTs), false, "采集器不得读取 Key 明文");

    // 手机端与桌面端共用同一设置页（adaptSecondaryDialogForMobile）+ 可点击高度与焦点环
    assert.match(settingsTs, /adaptSecondaryDialogForMobile\(dialog, t\("close"\)\)/);
    assert.match(scss, /\.xlc-health-doctor\s*\{[\s\S]*?\.xlc-health-doctor-actions\s*\{[\s\S]*?min-height:\s*36px;/);
    assert.match(scss, /\.xlc-health-doctor\s*\{[\s\S]*?&:focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--xlc-accent\)/);

    // i18n 双语对齐
    const keys = ["doctorTitle", "doctorDesc", "doctorCollecting", "doctorCopyBtn", "doctorIssueBtn", "doctorCopied", "doctorCopyFailed", "doctorBlocked", "doctorUnavailable", "doctorReady", "doctorIssueFailed"];
    for (const key of keys) {
        assert.equal(typeof zh[key], "string", `zh-CN 缺少 ${key}`);
        assert.equal(typeof en[key], "string", `en 缺少 ${key}`);
    }
    assert.equal(zh.doctorReady.split("%s").length, en.doctorReady.split("%s").length, "占位符数量需一致");

    // Bug 模板文件真实存在且与 ISSUE 链接一致
    assert.equal(fs.existsSync(templatePath), true, "缺少 .github/ISSUE_TEMPLATE/bug_report.md");
    const template = fs.readFileSync(templatePath, "utf8");
    assert.match(template, /^---[\s\S]*name:/);
    assert.match(template, /脱敏诊断摘要/);
    assert.equal(doctorDiagnostics.COMMON_DOCTOR_BUG_TEMPLATE, "bug_report.md");
});
