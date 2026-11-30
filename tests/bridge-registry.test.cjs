"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {bridgeRegistry} = require("./.build/entry.cjs");
const {BridgeRegistry} = bridgeRegistry;

test("BridgeRegistry · 窗口桥挂载与生命周期管理", () => {
    const originalWindow = global.window;
    try {
        global.window = {};

        const mockService = {
            getRecent: async () => ({ok: true, data: []}),
            getFavorites: async () => ({ok: true, data: []}),
            search: async () => ({ok: true, data: []}),
            get: async () => ({ok: true, data: null}),
            resolve: async () => ({ok: true, data: null}),
            recall: async () => ({ok: true, data: null}),
            insert: async () => ({ok: true}),
            copy: async () => ({ok: true}),
            openSource: async () => ({ok: true}),
            getClipboardHistory: async () => ({ok: true, data: []}),
            captureQuote: async () => ({ok: true, data: null}),
            searchForAgent: async () => ({items: []}),
        };

        let agentRegistered = null;
        const registry = new BridgeRegistry({
            service: mockService,
            host: {},
            version: "2026.11.1",
            addAgentCapability: (cap) => { agentRegistered = cap; },
            openSearch: () => {},
            saveSelection: async () => {},
            discoverCurrentDocument: async () => ({ok: true}),
            discoverCurrentNotebook: async () => ({ok: true}),
            notifyExternalDataChange: () => {},
        });

        registry.mount();

        // 1. window.xiaolvCommon 挂载校验
        assert.ok(global.window.xiaolvCommon);
        assert.equal(global.window.xiaolvCommon.protocol, 1);
        assert.equal(global.window.xiaolvCommon.protocolName, "xiaolv-common");

        // 2. 智能体能力注册校验
        assert.ok(agentRegistered);
        assert.equal(agentRegistered.name, "xiaolv_common_search");

        // 3. 协议命令字典完整性校验
        const cmds = registry.getCommands();
        assert.equal(typeof cmds["xiaolv.common.open"], "function");
        assert.equal(typeof cmds["xiaolv.common.insert"], "function");
        assert.equal(typeof cmds["xiaolv.common.copy"], "function");
        assert.equal(typeof cmds["xiaolv.common.search"], "function");
        assert.equal(typeof cmds["xiaolv.common.discoverCurrentDocument"], "function");

        // 4. 释放清理校验
        registry.dispose();
        assert.equal(global.window.xiaolvCommon, undefined);
        assert.deepEqual(registry.getCommands(), {});

        // 幂等多次 dispose 无抛错
        assert.doesNotThrow(() => {
            registry.dispose();
        });
    } finally {
        global.window = originalWindow;
    }
});

test("BridgeRegistry · 协议命令执行与参数分发", async () => {
    let searchCalledWith = "";
    let insertCalledWith = "";

    const mockService = {
        search: async (opts) => {
            searchCalledWith = opts.text;
            return {ok: true, data: []};
        },
        insert: async (id, opts) => {
            insertCalledWith = `${id}:${opts.mode}`;
            return {ok: true};
        },
    };

    const registry = new BridgeRegistry({
        service: mockService,
        host: {},
        version: "0.10.93",
        openSearch: () => {},
        saveSelection: async () => {},
        discoverCurrentDocument: async () => ({ok: true}),
        discoverCurrentNotebook: async () => ({ok: true}),
        notifyExternalDataChange: () => {},
    });

    registry.mount();
    const cmds = registry.getCommands();

    await cmds["xiaolv.common.search"]({text: "会议记录"});
    assert.equal(searchCalledWith, "会议记录");

    await cmds["xiaolv.common.insert"]({itemId: "xlc-item-99", mode: "copy"});
    assert.equal(insertCalledWith, "xlc-item-99:copy");

    registry.dispose();
});
