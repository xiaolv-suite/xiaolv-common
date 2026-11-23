"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {hostBridge, commands} = require("./.build/entry.cjs");

test("HostBridge · parseDocPath 精准提取文档标题与原始路径", () => {
    assert.deepEqual(hostBridge.parseDocPath("/01-知识库/研发/小驴常用设计"), {
        title: "小驴常用设计",
        path: "/01-知识库/研发/小驴常用设计",
    });
    assert.deepEqual(hostBridge.parseDocPath("单个标题"), {
        title: "单个标题",
        path: "单个标题",
    });
    assert.deepEqual(hostBridge.parseDocPath(""), {
        title: "",
        path: "",
    });
    assert.deepEqual(hostBridge.parseDocPath(null), {
        title: "",
        path: "",
    });
    assert.deepEqual(hostBridge.parseDocPath(undefined), {
        title: "",
        path: "",
    });
});

test("HostBridge · resolveTargetHPath 区分资产中枢与普通笔记本路径", () => {
    assert.equal(
        hostBridge.resolveTargetHPath("商务谈判模板", true),
        "/07-小驴常用/商务谈判模板"
    );
    assert.equal(
        hostBridge.resolveTargetHPath("商务谈判模板", false),
        "/商务谈判模板"
    );
    assert.equal(
        hostBridge.resolveTargetHPath("  带有空格的文档  ", true),
        "/07-小驴常用/带有空格的文档"
    );
});

test("HostBridge · getSelectionInfo 与 getSelectionText 具备无 DOM/SSR 安全降级", () => {
    const originalWindow = global.window;
    try {
        delete global.window;
        assert.deepEqual(hostBridge.getSelectionInfo(), {text: "", blockId: null});
        assert.equal(hostBridge.getSelectionText(), "");
    } finally {
        global.window = originalWindow;
    }
});

test("HostBridge · getSelectionInfo 真实 DOM 模拟下折叠选区仍保留 blockId", () => {
    const originalWindow = global.window;
    const originalDocument = global.document;

    try {
        const mockBlock = {
            getAttribute: (attr) => (attr === "data-node-id" ? "202611231500-fakeblock" : null),
        };
        const mockAnchor = {
            closest: (sel) => (sel === "[data-node-id]" ? mockBlock : null),
        };
        // 模拟 Element 原型判定
        class MockElement {}
        Object.setPrototypeOf(mockAnchor, MockElement.prototype);
        global.Element = MockElement;

        global.window = {
            getSelection: () => ({
                rangeCount: 1,
                isCollapsed: true,
                toString: () => "",
                anchorNode: mockAnchor,
            }),
        };

        const info = hostBridge.getSelectionInfo();
        assert.equal(info.text, "");
        assert.equal(info.blockId, "202611231500-fakeblock");
    } finally {
        global.window = originalWindow;
        global.document = originalDocument;
    }
});

test("HostBridge · detectMobileHost 多端感知与单测环境判定", () => {
    // 默认单测环境应当返回 false
    assert.equal(hostBridge.detectMobileHost(), false);

    const originalWindow = global.window;
    try {
        global.window = {siyuan: {mobile: true}};
        assert.equal(hostBridge.detectMobileHost(), true);
    } finally {
        global.window = originalWindow;
    }
});

test("HostBridge · minimizeToBackground Electron 与浏览器降级", () => {
    const originalWindow = global.window;
    try {
        let minimized = false;
        global.window = {
            require: (module) => {
                if (module === "electron") {
                    return {
                        remote: {
                            getCurrentWindow: () => ({
                                minimize: () => {
                                    minimized = true;
                                },
                            }),
                        },
                    };
                }
                return null;
            },
        };

        const ok = hostBridge.minimizeToBackground();
        assert.equal(ok, true);
        assert.equal(minimized, true);

        // 降级为 blur
        let blurred = false;
        global.window = {
            blur: () => {
                blurred = true;
            },
        };
        const blurOk = hostBridge.minimizeToBackground();
        assert.equal(blurOk, true);
        assert.equal(blurred, true);
    } finally {
        global.window = originalWindow;
    }
});

test("HostBridge · commands.ts 门面导出等价性契约", () => {
    assert.equal(typeof commands.detectMobileHost, "function");
    assert.equal(typeof commands.getSelectionInfo, "function");
    assert.equal(typeof commands.getSelectionText, "function");
    assert.equal(typeof commands.parseDocPath, "function");
    assert.equal(typeof commands.resolveTargetHPath, "function");
    assert.equal(typeof commands.minimizeToBackground, "function");

    // 验证命令外观能直接调用
    assert.deepEqual(commands.parseDocPath("/a/b"), {title: "b", path: "/a/b"});
});
