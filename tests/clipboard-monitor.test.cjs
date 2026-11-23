"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {clipboardMonitor} = require("./.build/entry.cjs");
const {ClipboardMonitor} = clipboardMonitor;

test("ClipboardMonitor · recordClipboard 有界环形栈与长度截断", () => {
    let history = [];
    let persisted = 0;

    const monitor = new ClipboardMonitor({
        isEnabled: () => true,
        getHistory: () => history,
        setHistory: (h) => { history = h; },
        getLimit: () => 5,
        persistSoon: () => { persisted++; },
    });

    // 1. 小于 2 字符拒绝
    assert.equal(monitor.recordClipboard("a"), false);
    assert.equal(history.length, 0);

    // 2. 正常录入
    assert.equal(monitor.recordClipboard("常用代码片段 01"), true);
    assert.equal(history.length, 1);
    assert.equal(history[0].text, "常用代码片段 01");
    assert.equal(persisted, 1);

    // 3. 超过 8000 字符安全截断至 8000
    const longText = "x".repeat(9000);
    assert.equal(monitor.recordClipboard(longText), true);
    assert.equal(history.length, 2);
    assert.equal(history[0].text.length, 8000);

    // 4. 去重保序：重复录入已存在项提升至队首
    monitor.recordClipboard("常用代码片段 01");
    assert.equal(history.length, 2);
    assert.equal(history[0].text, "常用代码片段 01");

    monitor.dispose();
});

test("ClipboardMonitor · 禁用开关状态拦截", () => {
    let history = [];
    let enabled = false;

    const monitor = new ClipboardMonitor({
        isEnabled: () => enabled,
        getHistory: () => history,
        setHistory: (h) => { history = h; },
        getLimit: () => 10,
        persistSoon: () => {},
    });

    assert.equal(monitor.recordClipboard("有效内容"), false);
    assert.equal(history.length, 0);

    enabled = true;
    assert.equal(monitor.recordClipboard("有效内容"), true);
    assert.equal(history.length, 1);

    monitor.dispose();
});

test("ClipboardMonitor · 静默延迟调度与生命周期清理", async () => {
    const originalWindow = global.window;
    try {
        let listenerAdded = 0;
        let listenerRemoved = 0;

        global.window = {
            addEventListener: () => { listenerAdded++; },
            removeEventListener: () => { listenerRemoved++; },
        };

        const monitor = new ClipboardMonitor({
            isEnabled: () => true,
            getHistory: () => [],
            setHistory: () => {},
            getLimit: () => 10,
            persistSoon: () => {},
        });

        // 延迟 40ms 启动
        monitor.start(40);
        assert.equal(listenerAdded, 0);

        await new Promise((r) => setTimeout(r, 60));
        // copy + cut + focus = 3 组监听器
        assert.equal(listenerAdded, 3);

        monitor.dispose();
        assert.equal(listenerRemoved, 3);

        // 重复 dispose 幂等无抛错
        assert.doesNotThrow(() => {
            monitor.dispose();
        });
    } finally {
        global.window = originalWindow;
    }
});

test("ClipboardMonitor · syncSystemClipboard 按需主动同步系统剪贴板", async () => {
    const originalWindow = global.window;
    const originalClipboard = global.navigator?.clipboard;

    try {
        let history = [];
        global.window = {isSecureContext: true};
        Object.defineProperty(global.navigator, "clipboard", {
            value: {
                readText: async () => "系统复制的外部文本",
            },
            configurable: true,
            writable: true,
        });

        const monitor = new ClipboardMonitor({
            isEnabled: () => true,
            getHistory: () => history,
            setHistory: (h) => { history = h; },
            getLimit: () => 10,
            persistSoon: () => {},
        });

        const synced = await monitor.syncSystemClipboard();
        assert.equal(synced, "系统复制的外部文本");
        assert.equal(history.length, 1);
        assert.equal(history[0].text, "系统复制的外部文本");

        monitor.dispose();
    } finally {
        global.window = originalWindow;
        if (originalClipboard !== undefined) {
            Object.defineProperty(global.navigator, "clipboard", {
                value: originalClipboard,
                configurable: true,
                writable: true,
            });
        }
    }
});
