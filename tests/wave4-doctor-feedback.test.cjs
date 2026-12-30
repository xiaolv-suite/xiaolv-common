"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {doctorFeedback} = require("./.build/entry.cjs");
const {buildCommonDoctorFeedback, COMMON_DOCTOR_BUG_TEMPLATE_URL} = doctorFeedback;

const ROOT = path.resolve(__dirname, "..");

test("T-W4-08 doctor feedback：白名单脱敏摘要产出 lv-doctor-export，0-Key / 0-正文 / 不导出配置与用户文本", () => {
    const feedback = buildCommonDoctorFeedback({
        generatedAt: 1700000000000,
        siyuanVersion: "3.9.1",
        chunkProtocols: [
            {name: "lv-kit-compass", protocol: 210},
            {name: "lv-kit-vault", protocol: 210},
        ],
        config: {
            mode: "notebook",
            notebookIds: ["20260101000000-abcdefg"],
            containerDocIds: [],
        },
        notebooks: [
            {id: "20260101000000-abcdefg", encrypted: false},
            {id: "20260101000000-encrypt", encrypted: true},
        ],
        aiEnabled: true,
    });
    assert.equal(feedback.safe, true);
    assert.deepEqual(feedback.violations, []);
    assert.equal(feedback.bugTemplateUrl, COMMON_DOCTOR_BUG_TEMPLATE_URL);
    assert.match(feedback.bugTemplateUrl, /^https:\/\/github\.com\/xiaolv-suite\/xiaolv-common\/issues\/new\?template=bug_report\.yml$/);
    assert.equal(feedback.report.summary.fail, 0);
    assert.equal(feedback.report.summary.verdict, "healthy");
    const parsed = JSON.parse(feedback.json);
    assert.equal(parsed.schema, 1);
    assert.equal(parsed.kind, "lv-doctor-export");
    assert.equal(parsed.product.pluginVersion, "2026.12.61");
    assert.equal(parsed.product.kitProtocol, 210);
    assert.equal(parsed.product.siyuanVersion, "3.9.1");
    assert.equal(parsed.redaction.keysIncluded, 0);
    assert.equal(parsed.redaction.bodyTextIncluded, 0);
    assert.deepEqual(Object.keys(parsed).sort(), ["checks", "generatedAt", "kind", "product", "redaction", "schema", "summary"]);
    assert.deepEqual(Object.keys(parsed.product).sort(), ["kitProtocol", "pluginVersion", "siyuanVersion"]);
    assert.ok(parsed.checks.some((c) => c.id === "version" && c.status === "ok"));
    assert.ok(parsed.checks.some((c) => c.id === "notebook-encrypted" && c.status === "ok"));
    assert.ok(parsed.checks.some((c) => c.id === "common.library" && c.status === "ok"));
    for (const check of parsed.checks) {
        assert.deepEqual(Object.keys(check).sort(), ["details", "id", "status", "summary", "textSafe", "title"]);
        assert.ok(String(check.summary).length <= 160);
    }
    assert.ok(!feedback.json.includes("20260101000000-abcdefg"), "配置/笔记本 ID 不得进入导出");
    assert.ok(!feedback.json.includes("20260101000000-encrypt"));
    assert.ok(!feedback.json.includes("containerDocIds"));
    assert.ok(!feedback.json.includes("notebookIds"));
});

test("T-W4-08 doctor feedback：恶意 Key / Bearer / 正文 / 非法版本与 chunk 名全部脱敏或丢弃，导出恒安全", () => {
    const secretKey = "sk-" + "A".repeat(32);
    const bearer = `Bearer ${"B".repeat(24)}`;
    const body = "这是用户秘密日记正文，绝不能被导出。";
    const feedback = buildCommonDoctorFeedback({
        generatedAt: 1700000000001,
        siyuanVersion: `${secretKey} ${body}`,
        chunkProtocols: [
            {name: `lv-kit-compass ${body} ${secretKey}`, protocol: 200},
            {name: `${body}`, protocol: 200},
            {name: "lv-kit-vault", protocol: 210},
        ],
        config: {
            mode: "notebook",
            notebookIds: ["20260101000000-enc1", `${secretKey}`, body],
            containerDocIds: [`${bearer}`, body],
        },
        notebooks: [
            {id: "20260101000000-enc1", encrypted: true},
            {id: `${secretKey}-${body}`, encrypted: false},
            {id: body, encrypted: false},
        ],
        aiEnabled: false,
    });
    assert.equal(feedback.safe, true);
    assert.deepEqual(feedback.violations, []);
    assert.ok(!feedback.json.includes(secretKey), "API Key 不得泄漏");
    assert.ok(!feedback.json.includes("Bearer"), "Bearer 不得泄漏");
    assert.ok(!feedback.json.includes(body), "用户正文不得泄漏");
    const parsed = JSON.parse(feedback.json);
    assert.equal(parsed.redaction.keysIncluded, 0);
    assert.equal(parsed.redaction.bodyTextIncluded, 0);
    assert.equal(parsed.product.siyuanVersion, "未知", "非法版本自由文本必须拒绝");
    assert.ok(parsed.checks.every((c) => !String(c.summary).includes(body) && c.details.every((d) => !String(d).includes(body))));
    assert.ok(parsed.checks.some((c) => c.id === "version" && c.status === "fail"), "旧 protocol chunk 仅保留安全名并报 fail");
    assert.ok(parsed.checks.some((c) => c.id === "notebook-encrypted" && c.status === "fail"), "选中加密本 fail-closed 报警");
});

test("T-W4-08 doctor feedback：未配置库 / 空输入 0 报错且仍为安全白名单导出", () => {
    const feedback = buildCommonDoctorFeedback({config: null, aiEnabled: false, generatedAt: 1700000000002});
    assert.equal(feedback.safe, true);
    const parsed = JSON.parse(feedback.json);
    assert.equal(parsed.redaction.keysIncluded, 0);
    assert.equal(parsed.redaction.bodyTextIncluded, 0);
    assert.ok(parsed.checks.some((c) => c.id === "common.library" && c.status === "warn"));
    assert.ok(parsed.checks.some((c) => c.id === "ai-channel" && c.status === "ok"));
    assert.equal(parsed.summary.fail, 0);
});

test("T-W4-08 设置/诊断 UI 接线：一键复制脱敏摘要 + GitHub Bug 模板链接 + 中英 i18n", () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.match(src, /buildCommonDoctorFeedback\(/);
    assert.match(src, /COMMON_DOCTOR_BUG_TEMPLATE_URL/);
    assert.match(src, /settings\.doctor\.copy/);
    assert.match(src, /settings\.doctor\.issue/);
    assert.match(src, /writeRichClipboard\(feedback\.json\)/);
    assert.match(src, /feedback\.safe/);
    assert.match(src, /noopener noreferrer/);
    assert.match(src, /doctorCopySuccess/);
    assert.match(src, /doctorCopyFailed/);

    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "en.json"), "utf8"));
    for (const key of [
        "doctorFeedbackTitle",
        "doctorFeedbackHint",
        "doctorCopyBtn",
        "doctorCopySuccess",
        "doctorCopyFailed",
        "doctorIssueBtn",
    ]) {
        assert.equal(typeof zh[key], "string", `zh-CN 缺少 ${key}`);
        assert.equal(typeof en[key], "string", `en 缺少 ${key}`);
    }
});
