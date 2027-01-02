"use strict";
// T-P1-09 小驴常用 · 30 秒可逆体验沙盒（5 模板、纯内存、零残留）
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const bundle = require("./.build/entry.cjs");
const sandbox = bundle.sandboxMode;
const ROOT = path.resolve(__dirname, "..");

test("T-P1-09 常用沙盒：空库一键进入 5 模板且幂等", () => {
    const first = sandbox.enterCommonSandbox(sandbox.createCleanCommonSandboxState(), 1000);
    assert.equal(first.active, true);
    assert.equal(first.templates.length, 5);
    assert.equal(sandbox.COMMON_SANDBOX_TEMPLATE_COUNT, 5);
    assert.deepEqual(first.templates.map((t) => t.id), [
        "sandbox-meeting",
        "sandbox-weekly",
        "sandbox-email",
        "sandbox-plan",
        "sandbox-reading",
    ]);
    assert.equal(first.selectedId, "sandbox-meeting");
    assert.deepEqual(first.usedIds, []);
    assert.equal(sandbox.enterCommonSandbox(first, 2000), first);
});

test("T-P1-09 常用沙盒：选择模板、填变量、预览与模拟使用均只在内存", () => {
    let s = sandbox.enterCommonSandbox(null, 1000);
    s = sandbox.selectCommonSandboxTemplate(s, "sandbox-email");
    assert.equal(s.selectedId, "sandbox-email");
    s = sandbox.fillCommonSandboxVariable(s, "sandbox-email", "收件人", "张经理");
    s = sandbox.fillCommonSandboxVariable(s, "sandbox-email", "来件事项", "合同盖章");
    const preview = sandbox.renderCommonSandboxTemplate(s, "sandbox-email");
    assert.match(preview, /张经理，您好/);
    assert.match(preview, /关于合同盖章/);
    assert.match(preview, /\{\{回复人\}\}/);
    s = sandbox.fillCommonSandboxVariable(s, "sandbox-email", "不存在变量", "x");
    assert.equal(s.fills["sandbox-email"]["不存在变量"], undefined);
    s = sandbox.useCommonSandboxTemplate(s, "sandbox-email");
    assert.deepEqual(s.usedIds, ["sandbox-email"]);
    assert.equal(s.lastUsedId, "sandbox-email");
    assert.equal(sandbox.useCommonSandboxTemplate(s, "sandbox-email"), s);
    s = sandbox.selectCommonSandboxTemplate(s, "sandbox-unknown");
    assert.equal(s.selectedId, "sandbox-email");
});

test("T-P1-09 常用沙盒：一键清空零残留且重复清空幂等", () => {
    let s = sandbox.enterCommonSandbox(null, 1000);
    s = sandbox.fillCommonSandboxVariable(s, "sandbox-meeting", "会议主题", "周会");
    s = sandbox.useCommonSandboxTemplate(s, "sandbox-meeting");
    const clean = sandbox.clearCommonSandbox();
    assert.equal(sandbox.isCommonSandboxClean(clean), true);
    assert.deepEqual(clean, sandbox.createCleanCommonSandboxState());
    assert.equal(clean.active, false);
    assert.deepEqual(clean.templates, []);
    assert.equal(clean.selectedId, null);
    assert.deepEqual(clean.fills, {});
    assert.deepEqual(clean.usedIds, []);
    assert.equal(clean.lastUsedId, null);
    assert.equal(clean.openedAt, null);
    assert.equal(sandbox.isCommonSandboxClean(s), false);
    assert.equal(sandbox.isCommonSandboxClean(null), true);
    assert.deepEqual(sandbox.clearCommonSandbox(), clean);
});

test("T-P1-09 常用沙盒：模型与弹窗源码不引用持久化/写库接口", () => {
    const model = fs.readFileSync(path.join(ROOT, "src/model/sandbox-mode.ts"), "utf8");
    assert.doesNotMatch(model, /localStorage|sessionStorage|storageManager|persistSoon|saveState/i);
    const dialog = fs.readFileSync(path.join(ROOT, "src/ui/sandbox-dialog.ts"), "utf8");
    assert.doesNotMatch(dialog, /persistSoon|saveState|appendBlock|insertBlock|createDocWithMd|storageManager/i);
    const dock = fs.readFileSync(path.join(ROOT, "src/ui/dock-view.ts"), "utf8");
    assert.match(dock, /sandboxBtn\.dataset\.xlcDockAct = "sandbox-open"/);
    assert.match(dock, /sandboxClearBtn\.dataset\.xlcDockAct = "sandbox-clear"/);
    assert.match(dock, /syncSandboxState/);
});
