const assert = require("node:assert/strict");
const test = require("node:test");
const {exportSanitizer, transfer, pasteGuard} = require("./.build/entry.cjs");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const dummyToken = ["sk", "abcdefghijklmnopqrstuvwxyz123456"].join("-");

test("T-P2-12 Common: 分享脱敏剥离本机路径并保护元数据", () => {
    const raw = "本机备份 C:\\Users\\Admin\\Documents\\病历.md 与 \\\\nas\\private\\a.txt，联系 13800138000，Key " + dummyToken + "";
    const res = exportSanitizer.sanitizeTextForExport(raw, {mode: "mask", stripLocalPaths: true});
    assert.ok(res.text.includes("[本机路径已移除]"));
    assert.equal(res.text.includes("C:\\Users\\Admin"), false);
    assert.equal(res.text.includes("\\\\nas\\private"), false);
    assert.equal(res.text.includes("13800138000"), false);
    assert.equal(res.text.includes(dummyToken), false);
    assert.ok(res.detectedTypes.includes("localPath"));
    assert.equal(exportSanitizer.stripLocalFilePaths("https://example.com/a/b"), "https://example.com/a/b");
    const item = {id: "xlc-ts00000001", itemType: "template", title: "联系 13800138000", alias: "C:\\Users\\Admin\\a.md", tags: ["13800138000"], category: "secret", summary: "", shortcode: "", url: "", source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"}, targetBlockId: "", createdAt: 1, updatedAt: 1};
    const bundle = transfer.buildBundle([item], new Map([[item.id, raw]]), 1, {mode: "mask", stripLocalPaths: true});
    const out = bundle.items[0];
    assert.equal(out.title.includes("13800138000"), false);
    assert.equal(out.alias.includes("C:\\Users\\Admin"), false);
    assert.equal(out.tags[0].includes("13800138000"), false);
    assert.equal(out.kramdown.includes("13800138000"), false);
    assert.equal(out.kramdown.includes("[本机路径已移除]"), true);
    assert.equal(transfer.verifyBundleChecksum(bundle), true);
});

test("T-P2-12 Common: >20KB 与高敏误贴护栏", () => {
    assert.equal(pasteGuard.evaluatePasteGuard("普通常用语").blocked, false);
    const huge = "a".repeat(20 * 1024 + 1);
    assert.deepEqual(pasteGuard.evaluatePasteGuard(huge).reason, "too-large");
    assert.deepEqual(pasteGuard.evaluatePasteGuard("客户手机 13800138000").reason, "sensitive");
    assert.deepEqual(pasteGuard.evaluatePasteGuard(dummyToken).reason, "sensitive");
    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/en.json"), "utf8"));
    assert.ok(zh.pasteGuardTooLarge && zh.pasteGuardSensitive);
    assert.ok(en.pasteGuardTooLarge && en.pasteGuardSensitive);
});