"use strict";

// 2027.1.0 四原语首批 · common 宿主只读守卫回归：
// 覆盖领域写入口（library / capture / omni-search）在 isHostReadOnly() 为真时零内核写入并返回结构化只读失败。
const test = require("node:test");
const assert = require("node:assert/strict");

const {library, captureCoordinator, omniSearch} = require("./.build/entry.cjs");
const {LibraryService} = library;
const {CaptureCoordinator} = captureCoordinator;

const DOC = "20240101120001-hijklmn";

function withHostReadOnly(t) {
    const prev = globalThis.siyuan;
    globalThis.siyuan = {isReadOnly: true};
    t.after(() => {
        if (prev === undefined) delete globalThis.siyuan;
        else globalThis.siyuan = prev;
    });
}

function makeKernel() {
    const calls = [];
    const request = async (endpoint, payload = {}) => {
        calls.push({endpoint, payload});
        throw new Error(`readonly test must not call kernel: ${endpoint}`);
    };
    return {calls, request};
}

function makeLibrary() {
    const kernel = makeKernel();
    const service = new LibraryService(kernel, {});
    service.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    return {kernel, service};
}

test("common 只读守卫：LibraryService 写入口全部返回结构化 readonly 回执且零内核调用", async (t) => {
    withHostReadOnly(t);
    const {kernel, service} = makeLibrary();
    const itemInput = {title: "标题", markdown: "正文", itemType: "text"};

    const results = await Promise.all([
        service.createLibraryDoc("20240101120000-nb00001", "库文档"),
        service.createNotebook("常用库"),
        service.removeNotebook("20240101120000-nb00001"),
        service.createItem(itemInput, DOC),
        service.updateItem("xlc-1234567890", {title: "新标题"}),
        service.removeItem("xlc-1234567890"),
    ]);
    for (const res of results) {
        assert.equal(res.ok, false);
        assert.equal(res.reason, "readonly");
        assert.match(res.message, /只读/);
    }
    assert.equal(await service.appendToDoc("追加内容", DOC), false);
    assert.equal(kernel.calls.length, 0, "只读时不得触达任何内核端点");
});

test("common 只读守卫：CaptureCoordinator saveItem/saveSelection 返回只读失败与可见提示", async (t) => {
    withHostReadOnly(t);
    let createItemCalled = 0;
    let dialogCalled = 0;
    const notices = [];
    const coordinator = new CaptureCoordinator({
        library: {
            createItem: async () => {
                createItemCalled += 1;
                return {ok: true, data: {item: {id: "xlc-x"}}};
            },
        },
        host: {getSelectionInfo: () => ({text: "", blockId: null}), getSelectionText: () => ""},
        notify: (kind, message) => notices.push([kind, message]),
        getOrCreateDialog: async () => {
            dialogCalled += 1;
            return {saveSelection: async () => {}};
        },
    });

    const res = await coordinator.saveItem({title: "t", markdown: "m", itemType: "text"});
    assert.equal(res.ok, false);
    assert.equal(res.reason, "readonly");
    assert.match(res.message, /只读/);
    assert.equal(createItemCalled, 0);

    await coordinator.saveSelection();
    assert.equal(dialogCalled, 0, "只读时不得打开捕获对话框");
    assert.equal(notices.length, 1);
    assert.equal(notices[0][0], "error");
    assert.match(notices[0][1], /只读/);
});

test("common 只读守卫：omni-search updateDocBlock/updateBlockContent 返回 fail readonly 且零内核调用", async (t) => {
    withHostReadOnly(t);
    const kernel = makeKernel();
    const blockId = "20240101120000-aaaaaaa";
    const direct = await omniSearch.updateDocBlock(kernel, blockId, "单行正文");
    assert.equal(direct.success, false);
    assert.match(direct.error ?? "", /只读/);

    const service = new omniSearch.OmniSearchService(kernel, () => null);
    const viaService = await service.updateBlockContent(blockId, "单行正文");
    assert.equal(viaService.success, false);
    assert.match(viaService.error ?? "", /只读/);
    assert.equal(kernel.calls.length, 0);
});

test("common 只读守卫：宿主非只读时写入口保持原有行为（不误拦）", async (t) => {
    const prev = globalThis.siyuan;
    delete globalThis.siyuan;
    t.after(() => {
        if (prev !== undefined) globalThis.siyuan = prev;
    });
    const {service} = makeLibrary();
    const bad = await service.createItem({title: "t", markdown: "m", itemType: "text"}, "not-a-doc");
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, "invalid-input", "非只读时维持原有 invalid-input 校验");
});
