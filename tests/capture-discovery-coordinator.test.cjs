"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {captureCoordinator, discoveryCoordinator} = require("./.build/entry.cjs");
const {CaptureCoordinator} = captureCoordinator;
const {DiscoveryCoordinator} = discoveryCoordinator;

test("CaptureCoordinator · 选区校验、类型推断与草稿管理", async () => {
    let createdItem = null;
    const mockLibrary = {
        createItem: async (input) => {
            createdItem = {id: "xlc-new-001", ...input};
            return {ok: true, data: {item: createdItem}};
        },
    };

    let selectionText = "";
    let selectionBlockId = null;
    const mockHost = {
        getSelectionInfo: () => ({text: selectionText, blockId: selectionBlockId}),
        getSelectionText: () => selectionText,
    };

    let notifiedKind = "";
    const coordinator = new CaptureCoordinator({
        library: mockLibrary,
        host: mockHost,
        notify: (k) => { notifiedKind = k; },
        onItemCreated: (item) => {
            assert.equal(item.id, "xlc-new-001");
        },
    });

    // 1. 空选区准备返回错误
    selectionText = "   ";
    const res1 = coordinator.prepareSelectionContent();
    assert.equal(res1.ok, false);
    assert.equal(res1.error, "empty-selection");

    // 2. 有效选区准备
    selectionText = "https://example.com/api";
    selectionBlockId = "20261123-block-1";
    const res2 = coordinator.prepareSelectionContent();
    assert.equal(res2.ok, true);
    assert.equal(res2.text, "https://example.com/api");
    assert.equal(res2.blockId, "20261123-block-1");

    // 3. 类型推断纯领域规则
    assert.equal(coordinator.inferItemType("https://example.com"), "url");
    assert.equal(coordinator.inferItemType("```js\nconsole.log(1)\n```"), "code");
    assert.equal(coordinator.inferItemType("# 标题\n段落内容"), "markdown");
    assert.equal(coordinator.inferItemType("普通单行短文本"), "text");

    // 4. 会话级草稿保存与清理
    assert.equal(coordinator.getDraft(), null);
    coordinator.setDraft({content: "草稿内容", title: "草稿标题"});
    assert.equal(coordinator.getDraft()?.title, "草稿标题");
    coordinator.clearDraft();
    assert.equal(coordinator.getDraft(), null);

    // 5. 并发锁控制
    assert.equal(coordinator.isCaptureBusy("sel"), false);
    assert.equal(coordinator.beginCapture("sel"), true);
    assert.equal(coordinator.beginCapture("sel"), false); // 重复操作被锁拦截
    coordinator.finishCapture("sel");
    assert.equal(coordinator.isCaptureBusy("sel"), false);

    // 6. 保存条目
    const saveRes = await coordinator.saveItem({
        title: "测试标题",
        markdown: "测试内容",
        itemType: "text",
    });
    assert.equal(saveRes.ok, true);
    assert.equal(createdItem.title, "测试标题");

    coordinator.dispose();
});

test("DiscoveryCoordinator · 优雅关机与超时补偿逻辑", async () => {
    let shutdownCalledWith = 0;
    const mockDiscovery = {
        shutdown: async (budgetMs) => {
            shutdownCalledWith = budgetMs;
            return {
                unresolved: [],
                compensatedItemIds: ["comp-1"],
            };
        },
    };

    const coordinator = new DiscoveryCoordinator({
        discovery: mockDiscovery,
        library: {},
    });

    assert.equal(coordinator.getService(), mockDiscovery);

    await coordinator.shutdownWithCompensation(2000);
    assert.equal(shutdownCalledWith, 2000);

    // 幂等重复 dispose 无抛错
    coordinator.dispose();
    assert.doesNotThrow(() => {
        coordinator.dispose();
    });
});
