"use strict";
// CY1 采集草稿保护 + CY2 素材库写入回执（doc#168 v5）
const test = require("node:test");
const assert = require("node:assert/strict");
const {installGlobalDom, makeDialogClass, loadModules, tZh} = require("./cy12-ui-harness.cjs");
const {LibraryService} = require("./.build/entry.cjs").library;
const {KernelTimeoutError} = require("./.build/entry.cjs").client;

const DOC = "20240101120001-hijklmn";
const OLD = "20240101120000-aaaaaaa";
const NEW = "20240101120003-ccccccc";

function openForm(t, depsOverride = {}) {
    const env = installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mods = loadModules([
        ["captureDialog", "src/ui/capture-dialog.ts"],
        ["captureDraft", "src/model/capture-draft.ts"],
    ], Dialog);
    mods.captureDraft.setSessionDraft(null);
    const saved = [];
    const keys = [];
    const notified = [];
    const overrideCreate = depsOverride.createItem;
    const deps = {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async (input, options) => {
            saved.push(input);
            keys.push(options?.idempotencyKey);
            return overrideCreate ? overrideCreate(input) : {ok: true, message: "ok"};
        },
        notify: (kind, message) => notified.push({kind, message}),
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        aiTidy: async () => ({ok: false, message: "off"}),
        aiDraft: async () => ({ok: false, message: "off"}),
        findDuplicate: depsOverride.findDuplicate ?? (async () => null),
    };
    mods.captureDialog.openCaptureFormDialog({formOpen: false, currentDialog: null}, deps, "", "text", null);
    const dlg = Dialog.instances[Dialog.instances.length - 1];
    return {
        ...env,
        Dialog,
        mods,
        saved,
        keys,
        notified,
        deps,
        dlg,
        content: dlg.element.querySelector(".xlc-form-content"),
        title: dlg.element.querySelector(".xlc-form-title"),
        save: dlg.element.querySelector('[data-xlc-control="capture.save"]'),
    };
}

test("CY1：查重期间锁定表单，只保存点击时的 A，之后输入的 B 留作新草稿", async (t) => {
    let releaseDup;
    const dupGate = new Promise((resolve) => { releaseDup = resolve; });
    const ui = openForm(t, {findDuplicate: async () => dupGate});
    ui.title.value = "A 标题";
    ui.content.value = "A 正文";
    ui.save.click();
    ui.save.click(); // 双击

    assert.equal(ui.content.disabled, true, "查重期间正文必须锁定");
    assert.equal(ui.title.disabled, true, "查重期间标题必须锁定");
    assert.equal(ui.save.disabled, true, "查重期间提交按钮必须禁用");

    // 模拟脚本/输入法仍改动了表单（真实 UI 已禁用，此处验证快照兜底）。
    ui.content.value = "B 正文";
    ui.title.value = "B 标题";
    ui.content.disabled = false;
    ui.title.disabled = false;
    releaseDup(null);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(ui.saved.length, 1, "双击也只能创建一份");
    assert.equal(ui.saved[0].markdown, "A 正文", "正文来自提交瞬间的 A");
    assert.equal(ui.saved[0].title, "A 标题", "标题来自提交瞬间的 A");
    assert.ok(ui.mods.captureDraft.getSessionDraft(), "B 必须保留为草稿");
    assert.equal(ui.mods.captureDraft.getSessionDraft().content, "B 正文");
    assert.equal(ui.mods.captureDraft.getSessionDraft().title, "B 标题");
});

test("CY1：查重确认框取消后解锁；确认后仍保存 A 并把 B 留作草稿", async (t) => {
    const ui = openForm(t, {findDuplicate: async () => ({id: "xlc-dup", title: "重复条目"})});
    ui.title.value = "A 标题";
    ui.content.value = "A 正文";
    ui.save.click();
    await new Promise((r) => setTimeout(r, 10));

    const confirmDlg = ui.Dialog.instances[ui.Dialog.instances.length - 1];
    const cancel = confirmDlg.element.querySelector('[data-xlc-control="confirm.cancel"]');
    assert.ok(cancel, "必须弹出查重确认框");
    assert.equal(ui.content.disabled, true, "确认框打开时仍锁定，避免混用两次编辑");
    cancel.click();
    assert.equal(ui.content.disabled, false, "取消确认后必须解锁");
    assert.equal(ui.saved.length, 0, "取消查重不能创建条目");

    ui.save.click();
    await new Promise((r) => setTimeout(r, 10));
    const confirmDlg2 = ui.Dialog.instances[ui.Dialog.instances.length - 1];
    ui.content.value = "B 正文";
    ui.title.value = "B 标题";
    confirmDlg2.element.querySelector('[data-xlc-control="confirm.ok"]').click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(ui.saved.length, 1);
    assert.equal(ui.saved[0].markdown, "A 正文");
    assert.equal(ui.saved[0].title, "A 标题");
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "B 正文", "确认期间改成的 B 仍要保留");
});

test("CY1 负向：写入未确认时保留草稿并给出不同提示，不静默关窗", async (t) => {
    const ui = openForm(t, {
        createItem: async () => ({
            ok: false,
            message: "append result was not confirmed; retry first re-checks these blocks",
            recovery: "append-unconfirmed",
            createdBlockIds: [NEW],
        }),
    });
    ui.title.value = "未确认标题";
    ui.content.value = "未确认正文";
    ui.save.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(ui.saved.length, 1);
    assert.equal(ui.dlg.destroyed, false, "未确认时不得关闭表单");
    assert.equal(ui.save.disabled, false, "失败后必须允许用户核对/重试");
    assert.equal(ui.content.disabled, false, "失败后正文必须解锁，不能砖化");
    assert.equal(ui.title.disabled, false, "失败后标题必须解锁，不能砖化");
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "未确认正文", "未确认前立即保留草稿");
    assert.match(ui.notified.at(-1)?.message || "", /not confirmed/i);
    const unresolvedKey = ui.mods.captureDraft.getSessionDraft()?.writeKey;
    assert.equal(unresolvedKey, ui.keys[0], "草稿必须携带本次幂等键，重开再试先回查");
    ui.dlg.destroy();
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "未确认正文", "关窗后重开仍有草稿");
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.writeKey, unresolvedKey, "关窗后草稿仍带未确认键");

    // 重开 → 恢复草稿 → 再试：沿用同一幂等键，避免把已写块再追加一份。
    ui.mods.captureDialog.openCaptureFormDialog({formOpen: false, currentDialog: null}, ui.deps, "", "text", null);
    const reopened = ui.Dialog.instances[ui.Dialog.instances.length - 1];
    const resume = reopened.element.querySelectorAll("button").find((btn) => btn.textContent === "恢复草稿");
    assert.ok(resume, "重开必须提供恢复草稿入口");
    resume.click();
    reopened.element.querySelector('[data-xlc-control="capture.save"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.keys.length, 2);
    assert.equal(ui.keys[1], unresolvedKey, "恢复草稿后的重试必须复用未确认写入的幂等键");
});

test("CY1 负向：未确认后同窗改正文会轮换幂等键，避免永久 conflict", async (t) => {
    const ui = openForm(t, {
        createItem: async () => ({
            ok: false,
            message: "append result was not confirmed; retry first re-checks these blocks",
            recovery: "append-unconfirmed",
        }),
    });
    ui.title.value = "A 标题";
    ui.content.value = "A 正文";
    ui.save.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.keys.length, 1);

    ui.content.value = "B 正文";
    ui.title.value = "B 标题";
    ui.save.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.keys.length, 2);
    assert.notEqual(ui.keys[1], ui.keys[0], "改正文后再保存必须轮换新键，不能拿旧键撞 conflict");
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "B 正文");
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.writeKey, ui.keys[1], "B 的草稿携带新键");

    // 内容不变再次重试：保留新键，交由库端回查，不继续轮换。
    ui.save.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.keys.length, 3);
    assert.equal(ui.keys[2], ui.keys[1], "同一份 B 重试必须复用新键");
});

test("CY1 负向：请求返回前已关窗时，失败分支不得覆盖关窗草稿", async (t) => {
    let resolveCreate;
    const gate = new Promise((resolve) => { resolveCreate = resolve; });
    const ui = openForm(t, {
        createItem: async () => gate,
    });
    ui.title.value = "A 标题";
    ui.content.value = "A 正文";
    ui.save.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.saved.length, 1, "请求已发出");
    ui.dlg.destroy();
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "A 正文", "关窗时先保留 A");
    ui.content.value = "B 正文";
    resolveCreate({
        ok: false,
        message: "append result was not confirmed",
        recovery: "append-unconfirmed",
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(ui.mods.captureDraft.getSessionDraft()?.content, "A 正文", "已关窗的失败回执不得覆盖关窗草稿");
});

function makeKernel(options = {}) {
    const calls = [];
    const children = [{id: OLD, type: "p"}];
    let appends = 0;
    let attrsFail = Boolean(options.attrsFail);
    let rollbackFail = Boolean(options.rollbackFail);
    let attrsFailOnce = Boolean(options.attrsFailOnce);
    let pending = null;
    return {
        calls,
        children,
        get appends() { return appends; },
        commitPending() {
            if (pending) {
                children.push({id: pending, type: "p"});
                pending = null;
            }
        },
        setAttrsFail(value) { attrsFail = Boolean(value); },
        setRollbackFail(value) { rollbackFail = Boolean(value); },
        request(endpoint, payload = {}) {
            calls.push({endpoint, payload});
            if (endpoint === "getChildBlocks") return Promise.resolve([...children]);
            if (endpoint === "getBlockKramdown") return Promise.resolve({id: payload.id, kramdown: "A 正文"});
            if (endpoint === "appendBlock") {
                appends++;
                if (options.misreportOldId) {
                    return Promise.resolve([{doOperations: [{id: OLD, action: "insert", parentID: DOC}]}]);
                }
                if (appends === 1 && options.delayedCommit) {
                    pending = NEW;
                    return Promise.reject(new KernelTimeoutError());
                }
                if (appends === 1 && options.ambiguous) {
                    children.push({id: NEW, type: "p"}, {id: "20240101120003-ddddddd", type: "p"});
                    return Promise.reject(new KernelTimeoutError());
                }
                if (appends === 1 && options.timeoutOnly) {
                    children.push({id: NEW, type: "p"});
                    return Promise.reject(new KernelTimeoutError());
                }
                children.push({id: NEW, type: "p"});
                return Promise.resolve([{doOperations: [{id: NEW, action: "insert", parentID: DOC}]}]);
            }
            if (endpoint === "setBlockAttrs") {
                if (attrsFailOnce) {
                    attrsFailOnce = false;
                    return Promise.reject(new Error("attrs failed once"));
                }
                if (attrsFail) return Promise.reject(new Error("attrs failed"));
                return Promise.resolve(null);
            }
            if (endpoint === "deleteBlock") {
                if (rollbackFail) return Promise.reject(new Error("rollback failed"));
                const index = children.findIndex((child) => child.id === payload.id);
                if (index >= 0) children.splice(index, 1);
                return Promise.resolve(null);
            }
            return Promise.reject(new Error(`no handler: ${endpoint}`));
        },
    };
}

function makeService(kernel) {
    const service = new LibraryService(kernel);
    service.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    return service;
}

test("CY2 正向：追加超时且结果延迟可见时先保留现场，重试核验后完成且只追加一次", async () => {
    const kernel = makeKernel({delayedCommit: true});
    const service = makeService(kernel);
    const input = {itemType: "text", markdown: "A 正文"};
    const options = {idempotencyKey: "cy12-positive-timeout-01"};

    const first = await service.createItem(input, undefined, options);
    assert.equal(first.ok, false);
    assert.equal(first.recovery, "append-unconfirmed");
    assert.equal(kernel.appends, 1);

    kernel.commitPending();
    const second = await service.createItem(input, undefined, options);
    assert.equal(second.ok, true, "重试应定位到已写块并完成属性写入");
    assert.equal(second.data.item.blockId, NEW);
    assert.equal(kernel.appends, 1, "重试不得重复追加");
    assert.equal(kernel.calls.filter((call) => call.endpoint === "setBlockAttrs").at(-1).payload.id, NEW);
});

test("CY2 负向：属性写入失败且回滚失败时保留块，重试只补属性、不再追加", async () => {
    const kernel = makeKernel({attrsFail: true, rollbackFail: true});
    const service = makeService(kernel);
    const input = {itemType: "text", markdown: "A 正文"};
    const options = {idempotencyKey: "cy12-negative-attrs-01"};

    const first = await service.createItem(input, undefined, options);
    assert.equal(first.ok, false);
    assert.equal(first.recovery, "attrs-rollback-failed");
    assert.deepEqual(first.createdBlockIds, [NEW]);
    assert.match(first.message, /rollback failed/i);
    assert.deepEqual(kernel.calls.filter((call) => call.endpoint === "deleteBlock").map((call) => call.payload.id), [NEW]);

    const second = await service.createItem(input, undefined, options);
    assert.equal(second.ok, false);
    assert.equal(kernel.appends, 1, "回滚失败后重试不得再追加");

    kernel.setAttrsFail(false);
    const third = await service.createItem(input, undefined, options);
    assert.equal(third.ok, true, "属性恢复后重试应完成同一块");
    assert.equal(third.data.item.blockId, NEW);
    assert.equal(kernel.appends, 1);
});

test("CY2 正向：属性写失败但回滚成功时提示已撤销，重试只留一份", async () => {
    const kernel = makeKernel({attrsFailOnce: true});
    const service = makeService(kernel);
    const input = {itemType: "text", markdown: "A 正文"};
    const options = {idempotencyKey: "cy12-attrs-rollback-ok-01"};

    const first = await service.createItem(input, undefined, options);
    assert.equal(first.ok, false);
    assert.match(first.message, /rolled back/i, "属性失败已撤销时必须明确告知");
    assert.deepEqual(kernel.calls.filter((call) => call.endpoint === "deleteBlock").map((call) => call.payload.id), [NEW]);

    const second = await service.createItem(input, undefined, options);
    assert.equal(second.ok, true);
    assert.equal(second.data.item.blockId, NEW);
    assert.equal(kernel.children.filter((child) => child.id === NEW).length, 1, "重试后只保留一份");
});

test("CY2 负向：追加返回旧块 ID 时拒绝登记，也绝不删除原块", async () => {
    const kernel = makeKernel({misreportOldId: true});
    const service = makeService(kernel);
    const result = await service.createItem({itemType: "text", markdown: "A 正文"}, undefined, {
        idempotencyKey: "cy12-misreport-old-01",
    });
    assert.equal(result.ok, false);
    assert.match(result.message, /pre-existing block id/i);
    assert.equal(kernel.calls.some((call) => call.endpoint === "deleteBlock"), false);
    assert.equal(kernel.calls.some((call) => call.endpoint === "setBlockAttrs"), false);
});

test("CY2 负向：多个同名新块无法归属时保留候选、不删除、重试不追加", async () => {
    const kernel = makeKernel({ambiguous: true});
    const service = makeService(kernel);
    const input = {itemType: "text", markdown: "A 正文"};
    const options = {idempotencyKey: "cy12-ambiguous-timeout-01"};
    const first = await service.createItem(input, undefined, options);
    assert.equal(first.ok, false);
    assert.equal(first.recovery, "append-unconfirmed");
    assert.equal(first.createdBlockIds.length, 2);
    const second = await service.createItem(input, undefined, options);
    assert.equal(second.ok, false, "无法归属时不得擅自登记其中一块");
    assert.equal(kernel.appends, 1);
    assert.equal(kernel.calls.some((call) => call.endpoint === "deleteBlock"), false);
});
