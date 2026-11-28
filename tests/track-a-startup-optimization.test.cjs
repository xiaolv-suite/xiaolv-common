/* Track A Startup Optimization Tests (小驴常用真实生产类针对性回归单测):
   1. 静态与架构守门：safePerf 工具函数、onload/onLayoutReady 耗时埋点、5s 延迟调度、CaptureDialog 惰性按需创建；
   2. safePerfMark / safePerfMeasure 运行时韧性与度量测试；
   3. 真实生产类 XiaolvCommonPlugin (dist/index.js)：
      - 4999ms 静默期无 copy/cut/focus 后台监听；
      - 静默期内执行真实 quickCapture 快捷命令可正常读取剪贴板，并成功按需实例化且复用 CaptureDialog；
      - 5000ms 定时器触发后三类监听各注册一次；
   4. 真实生产类 XiaolvCommonPlugin (dist/index.js)：
      - 提前卸载后清除定时器且不补注册；
      - 卸载后在途 focus 不入记录；
      - CaptureDialog 彻底释放。 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Module = require("node:module");

const root = path.join(__dirname, "..");
const indexSource = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8");
const perfSource = fs.readFileSync(path.join(root, "src", "model", "perf.ts"), "utf8");

// =========================================================================
// 1. 轨道 A 启动减负静态与架构守门测试
// =========================================================================
test("=== 1. 轨道 A 启动减负静态与架构守门测试 ===", () => {
    // 1.1 safePerf 工具函数导出与签名
    assert.match(
        perfSource,
        /export function safePerfMark\(name: string\): void/,
        "perf.ts 必须导出 safePerfMark(name: string): void"
    );
    assert.match(
        perfSource,
        /export function safePerfMeasure\(name: string,\s*startMark: string,\s*endMark: string\)/,
        "perf.ts 必须导出 safePerfMeasure(name, startMark, endMark)"
    );

    // 1.2 onload 关键路径性能埋点覆盖
    assert.match(
        indexSource,
        /safePerfMark\("xiaolv-common-onload-start"\)/,
        "onload 起点必须埋点 safePerfMark(xiaolv-common-onload-start)"
    );
    assert.match(
        indexSource,
        /safePerfMark\("xiaolv-common-onload-end"\)/,
        "onload 终点必须埋点 safePerfMark(xiaolv-common-onload-end)"
    );
    assert.match(
        indexSource,
        /safePerfMeasure\("xiaolv-common-onload",\s*"xiaolv-common-onload-start",\s*"xiaolv-common-onload-end"\)/,
        "onload 耗时必须记录 safePerfMeasure(xiaolv-common-onload)"
    );

    // 1.3 onLayoutReady 阶段性能埋点覆盖
    assert.match(
        indexSource,
        /safePerfMark\("xiaolv-common-layoutready-start"\)/,
        "onLayoutReady 起点必须埋点 safePerfMark(xiaolv-common-layoutready-start)"
    );
    assert.match(
        indexSource,
        /safePerfMark\("xiaolv-common-layoutready-end"\)/,
        "onLayoutReady 终点必须埋点 safePerfMark(xiaolv-common-layoutready-end)"
    );
    assert.match(
        indexSource,
        /safePerfMeasure\("xiaolv-common-layoutready",\s*"xiaolv-common-layoutready-start",\s*"xiaolv-common-layoutready-end"\)/,
        "onLayoutReady 耗时必须记录 safePerfMeasure(xiaolv-common-layoutready)"
    );
    assert.match(
        indexSource,
        /safePerfMeasure\("xiaolv-common-startup-total",\s*"xiaolv-common-onload-start",\s*"xiaolv-common-layoutready-end"\)/,
        "总启动耗时必须记录 safePerfMeasure(xiaolv-common-startup-total)"
    );

    // 1.4 剪贴板 5s 静默调度与卸载守卫
    const onloadBody = indexSource.split("async onload(): Promise<void> {")[1]?.split("this.sidecarReady = true;")[0] || "";
    const strippedOnload = onloadBody.replace(/setTimeout\([\s\S]*?\);/, "");
    assert.doesNotMatch(
        strippedOnload,
        /this\.setupClipboardTracking\(\)/,
        "onload 主流程严禁同步直接调用 this.setupClipboardTracking()"
    );
    assert.match(
        indexSource,
        /const CLIPBOARD_TRACKING_DELAY_MS = 5000;[\s\S]*?this\.clipboardTrackingTimer = setTimeout\(/,
        "必须配置 5000ms (5s) 定时器延迟调度剪贴板监听"
    );
    assert.match(
        indexSource,
        /if \(this\.unloading\) return;[\s\S]*?this\.setupClipboardTracking\(\);/,
        "5s 定时器回调必须校验 unloading 守卫，卸载后严禁补注册"
    );
    assert.match(
        indexSource,
        /if \(this\.clipboardTrackingTimer\) \{\s*clearTimeout\(this\.clipboardTrackingTimer\);\s*this\.clipboardTrackingTimer = null;\s*\}/,
        "onunload 必须同步 clearTimeout(this.clipboardTrackingTimer) 取消未触发的静默定时器"
    );
    assert.match(
        indexSource,
        /private setupClipboardTracking\(\): void \{\s*if \(this\.unloading\) return;/,
        "setupClipboardTracking 起始必须守卫 if (this.unloading) return;"
    );

    // 1.5 CaptureDialog 按需惰性实例化架构
    assert.doesNotMatch(
        indexSource.split("private bootServices(): void {")[1]?.split("private getCapture(): CaptureDialog")[0] || "",
        /this\.capture = new CaptureDialog\(/,
        "bootServices 热路径严禁同步实例化 new CaptureDialog"
    );
    assert.match(
        indexSource,
        /private getCapture\(\): CaptureDialog \{\s*if \(!this\.capture\) \{\s*this\.capture = new CaptureDialog\(/,
        "必须通过 private getCapture(): CaptureDialog 实现单例惰性按需创建"
    );
    assert.match(
        indexSource,
        /this\.capture\?\.destroy\(\);\s*this\.capture = null;/,
        "onunload 必须使用 this.capture?.destroy() 幂等销毁，未调用过捕获时不触发实例化"
    );
    const openSearchMethod = indexSource.split(/\n\s*openSearch\(/)[1]?.split("let targetRuns = 0;")[0] || "";
    assert.doesNotMatch(
        openSearchMethod,
        /!this\.capture/,
        "openSearch 启动预检严禁将 this.capture 作为同步前提条件"
    );
});

// =========================================================================
// 2. safePerfMark / safePerfMeasure 运行时韧性与度量测试
// =========================================================================
test("=== 2. safePerfMark / safePerfMeasure 运行时韧性与度量测试 ===", () => {
    const {safePerfMark, safePerfMeasure, getPerfMeasureDuration} = require("./.build/entry.cjs").perf;

    // 正常 performance 环境下的打点与度量
    safePerfMark("test-alpha-start");
    safePerfMark("test-alpha-end");
    const m = safePerfMeasure("test-alpha", "test-alpha-start", "test-alpha-end");
    assert.ok(m, "safePerfMeasure 应返回有效 PerformanceMeasure 实例");
    assert.equal(typeof m.duration, "number", "duration 应为数值");

    const dur = getPerfMeasureDuration("test-alpha");
    assert.equal(typeof dur, "number", "getPerfMeasureDuration 应读取到度量数值");

    // 不存在 mark 时的安全容错（不抛出异常）
    assert.doesNotThrow(() => {
        safePerfMeasure("non-existent-measure", "no-such-start", "no-such-end");
    }, "不存在的 mark 时 safePerfMeasure 必须吞掉错误静默返回");
});

// =========================================================================
// 生产类真实装配与测试环境脚手架
// =========================================================================
function setupProductionPluginHarness() {
    // 1. siyuan 宿主模块桩装配
    const stubSiyuan = require("./stub-siyuan.cjs");
    stubSiyuan.Plugin = class Plugin {
        constructor() {
            this.name = "xiaolv-common";
            this.commands = [];
            this.data = {};
            this.i18n = {};
            this.eventBus = { on: () => {}, off: () => {} };
            this.app = { plugins: [] };
        }
        addIcons() {}
        addCommand(cmd) { this.commands.push(cmd); }
        loadData(k) {
            if (k === "config.json") {
                return Promise.resolve({
                    configVersion: 1,
                    mode: "notebook",
                    notebookIds: ["20261122120000"],
                    containerDocIds: [],
                    createdDocIds: [],
                    createdNotebookIds: [],
                    configuredAt: Date.now(),
                });
            }
            if (k === "state.json") {
                return Promise.resolve({
                    version: 2,
                    clipboardHistoryEnabled: true,
                    clipboardHistory: [],
                });
            }
            return Promise.resolve(null);
        }
        saveData() { return Promise.resolve(); }
        updateProtyleToolbar(tb) { return tb; }
    };

    const origResolve = Module._resolveFilename;
    Module._resolveFilename = function(request, parent, isMain, options) {
        if (request === "siyuan") return require.resolve("./stub-siyuan.cjs");
        return origResolve.call(this, request, parent, isMain, options);
    };

    // 2. 模拟 DOM 节点生成器
    function createMockElement(tag) {
        return {
            tagName: (tag || "div").toUpperCase(),
            id: "",
            className: "",
            dataset: {},
            innerHTML: "",
            textContent: "",
            style: {},
            children: [],
            appendChild(child) { this.children.push(child); return child; },
            removeChild() {},
            setAttribute() {},
            getAttribute() { return ""; },
            removeAttribute() {},
            querySelector() { return null; },
            querySelectorAll() { return []; },
            getElementsByTagName() { return []; },
            addEventListener() {},
            removeEventListener() {},
            classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
        };
    }

    // 3. 隔离假时钟 Fake Clock
    let simulatedTime = 0;
    const timers = new Map();
    let nextTimerId = 1;

    const fakeSetTimeout = (fn, delay = 0) => {
        const id = nextTimerId++;
        timers.set(id, { fn, triggerAt: simulatedTime + delay });
        return id;
    };

    const fakeClearTimeout = (id) => {
        timers.delete(id);
    };

    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.setTimeout = fakeSetTimeout;
    globalThis.clearTimeout = fakeClearTimeout;

    const advanceTime = (ms) => {
        simulatedTime += ms;
        const due = [];
        for (const [id, item] of timers.entries()) {
            if (item.triggerAt <= simulatedTime) {
                due.push({ id, fn: item.fn });
            }
        }
        for (const { id, fn } of due) {
            timers.delete(id);
            fn();
        }
    };

    // 4. 隔离窗口与监听跟踪器
    const windowListeners = new Map();
    globalThis.self = globalThis;
    globalThis.Event = class Event {
        constructor(type) {
            this.type = type;
        }
    };
    globalThis.window = {
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        addEventListener: (type, fn) => {
            if (!windowListeners.has(type)) windowListeners.set(type, []);
            windowListeners.get(type).push(fn);
        },
        removeEventListener: (type, fn) => {
            if (!windowListeners.has(type)) return;
            const list = windowListeners.get(type).filter((f) => f !== fn);
            windowListeners.set(type, list);
        },
        dispatchEvent: (event) => {
            const list = windowListeners.get(event.type) || [];
            for (const fn of list) fn(event);
            return true;
        },
        isSecureContext: true,
        getSelection: () => ({ toString: () => "", isCollapsed: true }),
    };

    globalThis.document = {
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementsByTagName: () => [],
        getElementById: () => null,
        createElement: (tag) => createMockElement(tag),
        createTextNode: () => createMockElement("text"),
        addEventListener: () => {},
        removeEventListener: () => {},
        body: createMockElement("body"),
    };

    const teardown = () => {
        Module._resolveFilename = origResolve;
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
    };

    return {
        windowListeners,
        advanceTime,
        timers,
        teardown,
        getListenerCount: (type) => (windowListeners.get(type) || []).length,
    };
}

// =========================================================================
// 3. 真实生产类：4999ms 静默期无自动监听、执行真实 quickCapture 命令保真
//    读取剪贴板并按需实例化/复用 CaptureDialog、5000ms 后三类监听各注册一次
// =========================================================================
test("=== 3. 真实生产类 XiaolvCommonPlugin 5s 静默与主动命令执行契约测试 ===", async () => {
    const harness = setupProductionPluginHarness();

    let clipboardReadCount = 0;
    const syntheticClipboardContent = "Synthetic active clipboard content for Track A test";
    Object.defineProperty(globalThis, "navigator", {
        value: {
            clipboard: {
                readText: async () => {
                    clipboardReadCount++;
                    return syntheticClipboardContent;
                },
            },
        },
        configurable: true,
        writable: true,
    });

    try {
        // 直接加载真实生产打包产物 dist/index.js
        const XiaolvCommonPlugin = require("../dist/index.js").default;
        const plugin = new XiaolvCommonPlugin();

        const loadPromise = plugin.onload();
        harness.advanceTime(0); // 推进 0ms 解决 Promise.all 异步微任务
        await loadPromise;

        // 1. 0 ~ 4999ms 静默期：严禁注册 copy / cut / focus 监听
        assert.equal(harness.getListenerCount("copy"), 0, "启动初 copy 监听数为 0");
        assert.equal(harness.getListenerCount("cut"), 0, "启动初 cut 监听数为 0");
        assert.equal(harness.getListenerCount("focus"), 0, "启动初 focus 监听数为 0");

        harness.advanceTime(4999);
        assert.equal(harness.getListenerCount("copy"), 0, "4999ms 时 copy 监听数依然为 0");
        assert.equal(harness.getListenerCount("cut"), 0, "4999ms 时 cut 监听数依然为 0");
        assert.equal(harness.getListenerCount("focus"), 0, "4999ms 时 focus 监听数依然为 0");

        // 2. 验证 CaptureDialog 在静默期内保持 null（未触发命令前严禁实例化）
        assert.equal(plugin.capture, null, "静默期触发命令前 plugin.capture 必须为 null");

        // 3. 静默期内执行真实生产 quickCapture 命令：验证主动读取剪贴板不受 5s 休眠阻断
        const quickCmd = plugin.commands.find((c) => c.langKey === "quickCapture");
        assert.ok(quickCmd, "生产插件中必须注册 quickCapture 命令");

        quickCmd.callback();
        await new Promise((r) => process.nextTick(r));

        assert.equal(clipboardReadCount, 1, "主动 quickCapture 命令必须直接读取剪贴板 (readCount=1)");
        assert.ok(plugin.capture, "执行 quickCapture 后 CaptureDialog 必须被按需惰性实例化");
        const firstInstance = plugin.capture;

        // 4. 二次执行验证单例复用
        quickCmd.callback();
        await new Promise((r) => process.nextTick(r));

        assert.equal(clipboardReadCount, 2, "二次执行 quickCapture 命令继续读取剪贴板 (readCount=2)");
        assert.strictEqual(plugin.capture, firstInstance, "多次调用必须单例复用同一 CaptureDialog 实例");

        // 此时仍处于 4999ms，后台监听依然为 0
        assert.equal(harness.getListenerCount("copy"), 0, "命令执行完毕后在 4999ms 后台监听依然未挂载");

        // 5. 推进至 5000ms：定时器触发，三类监听各注册一次
        harness.advanceTime(1);
        assert.equal(harness.getListenerCount("copy"), 1, "5000ms 定时器触发后 copy 监听数刚好为 1");
        assert.equal(harness.getListenerCount("cut"), 1, "5000ms 定时器触发后 cut 监听数刚好为 1");
        assert.equal(harness.getListenerCount("focus"), 1, "5000ms 定时器触发后 focus 监听数刚好为 1");

        // 进一步推进时间，严禁重复多次注册
        harness.advanceTime(5000);
        assert.equal(harness.getListenerCount("copy"), 1, "10000ms 时 copy 监听数保持为 1（防重复注册）");
        assert.equal(harness.getListenerCount("cut"), 1, "10000ms 时 cut 监听数保持为 1（防重复注册）");
        assert.equal(harness.getListenerCount("focus"), 1, "10000ms 时 focus 监听数保持为 1（防重复注册）");

        // 6. 正常卸载生命周期清理
        await plugin.onunload();
        assert.equal(harness.getListenerCount("copy"), 0, "卸载后 copy 监听已被清理");
        assert.equal(harness.getListenerCount("cut"), 0, "卸载后 cut 监听已被清理");
        assert.equal(harness.getListenerCount("focus"), 0, "卸载后 focus 监听已被清理");
        assert.equal(plugin.capture, null, "卸载后 plugin.capture 引用置空释放");
    } finally {
        harness.teardown();
    }
});

// =========================================================================
// 4. 真实生产类：提前卸载清除定时器且不补注册、在途 focus 不入记录、CaptureDialog 彻底释放
// =========================================================================
test("=== 4. 真实生产类 XiaolvCommonPlugin 提前卸载与在途守卫契约测试 ===", async () => {
    const harness = setupProductionPluginHarness();

    try {
        const XiaolvCommonPlugin = require("../dist/index.js").default;

        // ---- 4.1 静默期提前卸载：取消未触发的定时器，时钟推过 5s 绝不迟发补注册 ----
        const pluginA = new XiaolvCommonPlugin();
        const loadPromiseA = pluginA.onload();
        harness.advanceTime(0);
        await loadPromiseA;

        // 1. 静默期进行至 2000ms（未到 5000ms）
        harness.advanceTime(2000);
        assert.ok(pluginA.clipboardTrackingTimer, "2000ms 时 clipboardTrackingTimer 句柄必须存在");
        assert.equal(pluginA.capture, null, "未触发命令时 capture 保持 null");
        assert.equal(harness.getListenerCount("copy"), 0, "2000ms 时 copy 监听为 0");

        // 2. 提前发生卸载 (onunload)
        const unloadPromiseA = pluginA.onunload();
        harness.advanceTime(0);
        await unloadPromiseA;

        assert.equal(pluginA.clipboardTrackingTimer, null, "onunload 必须同步清除 clipboardTrackingTimer 句柄");
        assert.equal(pluginA.unloading, true, "plugin.unloading 状态位必须置为 true");
        assert.equal(pluginA.capture, null, "卸载未被命令唤醒过的插件时 capture 绝不反向实例化");

        // 3. 推进时钟跨过 5000ms，验证守卫绝不补注册监听
        harness.advanceTime(10000);
        assert.equal(harness.getListenerCount("copy"), 0, "跨过 5s 周期后 copy 依然为 0，严禁迟发补注册");
        assert.equal(harness.getListenerCount("cut"), 0, "跨过 5s 周期后 cut 依然为 0，严禁迟发补注册");
        assert.equal(harness.getListenerCount("focus"), 0, "跨过 5s 周期后 focus 依然为 0，严禁迟发补注册");

        // ---- 4.2 另起已注册监听的实例：真实触发 focus 挂起读操作，再 onunload，释放延迟读，严格断言在途零写入 ----
        let readStarted = false;
        let resolveDelayedRead = null;
        Object.defineProperty(globalThis, "navigator", {
            value: {
                clipboard: {
                    readText: () => {
                        readStarted = true;
                        return new Promise((resolve) => {
                            resolveDelayedRead = () => resolve("In-flight Delayed Text");
                        });
                    },
                },
            },
            configurable: true,
            writable: true,
        });

        const pluginB = new XiaolvCommonPlugin();
        const loadPromiseB = pluginB.onload();
        harness.advanceTime(0);
        await loadPromiseB;

        // 推进 5000ms 使后台监听成功挂载
        harness.advanceTime(5000);
        assert.equal(harness.getListenerCount("focus"), 1, "5000ms 后后台 focus 监听必须成功注册");

        // 弹窗与 Dock 均未打开时，focus 绝不触发后台剪贴板读取（消除后台权限弹窗）
        window.dispatchEvent(new Event("focus"));
        assert.equal(readStarted, false, "弹窗与 Dock 均不可见时 focus 不应后台读取剪贴板");

        // 模拟搜索弹窗处于打开状态，真实触发 focus 事件，发起剪贴板挂起读取
        pluginB.searchDialog = { isOpen: () => true, destroy() {} };
        window.dispatchEvent(new Event("focus"));
        assert.equal(readStarted, true, "派发 focus 事件后 navigator.clipboard.readText 必须已在途中");
        assert.equal(typeof resolveDelayedRead, "function", "延迟读取 Promise 必须处于挂起状态");

        // 在途读取未完成时，立即执行 onunload 让插件进入 unloading 态
        const unloadPromiseB = pluginB.onunload();
        harness.advanceTime(0);
        await unloadPromiseB;

        assert.equal(pluginB.unloading, true, "插件已成功进入 unloading 状态");
        assert.equal(harness.getListenerCount("focus"), 0, "卸载后 focus 监听已注销移除");

        // 手动 resolve 挂起的在途读取结果
        const historyCountBefore = pluginB.state.clipboardHistory.length;
        resolveDelayedRead();
        await new Promise((r) => process.nextTick(r));

        assert.equal(
            pluginB.state.clipboardHistory.length,
            historyCountBefore,
            "卸载后迟到的 readText 结果严禁写入 clipboardHistory（unloading 守卫拦截生效）"
        );
        const hasDelayedText = pluginB.state.clipboardHistory.some(
            (entry) => (typeof entry === "string" ? entry : entry.text) === "In-flight Delayed Text"
        );
        assert.equal(hasDelayedText, false, "在途文本绝不出现在 clipboardHistory 中（零污染）");
    } finally {
        harness.teardown();
    }
});
