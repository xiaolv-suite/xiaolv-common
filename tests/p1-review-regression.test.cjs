"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");

function loadSource(relative, extra = "") {
    const sourcePath = path.join(root, relative);
    const built = buildSync({
        stdin: {contents: fs.readFileSync(sourcePath, "utf8") + extra, resolveDir: path.dirname(sourcePath), sourcefile: sourcePath, loader: "ts"},
        bundle: true, platform: "node", format: "cjs", write: false,
        external: ["siyuan"], alias: {"@": path.join(root, "src")}, loader: {".scss": "empty"}, logLevel: "silent",
    });
    const loaded = new Module(sourcePath);
    loaded.filename = sourcePath;
    loaded.paths = Module._nodeModulePaths(root);
    const originalRequire = loaded.require.bind(loaded);
    loaded.require = (id) => id === "siyuan" ? {...require("./stub-siyuan.cjs"), Plugin: class {}} : originalRequire(id);
    loaded._compile(built.outputFiles[0].text, sourcePath);
    return loaded.exports;
}

const Plugin = loadSource("src/index.ts").default;

function createTestPlugin() {
    const plugin = new Plugin();
    plugin.name = "xiaolv-common";
    plugin.addIcons = () => {};
    plugin.registerEntries = () => {};
    plugin.registerCommands = () => {};
    plugin.applyPinyinAdapter = () => {};
    plugin.i18nFn = () => (key) => key;
    plugin.data = {};
    return plugin;
}

test("P1 审查回归 1 · CaptureCoordinator 真实接管插件生产入口与落库链路", async () => {
    const plugin = createTestPlugin();
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2, favorites: []};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();

    // 1. 确认 CaptureCoordinator 已由 bootServices 正式创建并就绪
    assert.ok(plugin.captureCoordinator, "plugin.captureCoordinator 必须在真实入口装配");
    assert.equal(typeof plugin.captureCoordinator.saveSelection, "function");
    assert.equal(typeof plugin.captureCoordinator.saveItem, "function");

    // 2. 确认选区校验与类型推断由 Coordinator 提供
    const type = plugin.captureCoordinator.inferItemType("https://example.com");
    assert.equal(type, "url");

    // 3. 确认 Coordinator 草稿生命周期
    plugin.captureCoordinator.setDraft({content: "草稿内容", title: "草稿标题"});
    assert.equal(plugin.captureCoordinator.getDraft()?.title, "草稿标题");
    plugin.captureCoordinator.clearDraft();
    assert.equal(plugin.captureCoordinator.getDraft(), null);

    // 4. 确认 Coordinator.saveItem 真实执行落库并派发使用事件
    let touchedId = "";
    plugin.service.touchRecent = (id) => { touchedId = id; };
    plugin.library.createItem = async (input) => {
        return {ok: true, data: {item: {id: "xlc-new-001", ...input}}};
    };
    const savedRes = await plugin.captureCoordinator.saveItem({
        title: "真实入库测试",
        markdown: "测试内容",
        itemType: "text",
    });
    assert.equal(savedRes.ok, true);
    assert.equal(savedRes.data.item.id, "xlc-new-001");
    assert.equal(touchedId, "xlc-new-001");

    await plugin.onunload();
});

test("P1 审查回归 2 · DiscoveryCoordinator 消除 onunload 双重 shutdown（单次调用契约）", async () => {
    const plugin = createTestPlugin();
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    assert.ok(plugin.discoveryCoordinator, "discoveryCoordinator 必须已挂载");

    // 拦截并计数实际调用底层 DiscoveryService.shutdown 的次数
    let shutdownCount = 0;
    const origShutdown = plugin.discovery.shutdown.bind(plugin.discovery);
    plugin.discovery.shutdown = async (budget) => {
        shutdownCount++;
        return origShutdown(budget);
    };

    // 执行真实 onunload
    await plugin.onunload();

    // 铁律：即使 onunload 中多次触发，底层关机等待必须且仅能执行 1 次！
    assert.equal(shutdownCount, 1, "onunload 期间底层 discovery.shutdown 必须仅被调用 1 次，严禁双重触发");
});

test("P1 审查回归 3 · 挂起读取中卸载绝不覆盖写入（红转绿数据安全保护）", async () => {
    const plugin = createTestPlugin();
    const writes = [];
    let resolveState;
    const suspendedStatePromise = new Promise((resolve) => {
        resolveState = resolve;
    });

    // 模拟磁盘读取挂起未返回
    plugin.loadData = (k) => {
        if (k === "state.json") return suspendedStatePromise;
        return Promise.resolve({configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1});
    };
    plugin.saveData = async (key, val) => {
        writes.push({key, val: structuredClone(val)});
        return {code: 0};
    };

    // 启动 onload，状态读取仍在后台挂起中
    const onloadPromise = plugin.onload();

    // 在读取未完成时立即卸载
    await plugin.onunload();

    // 核心断言：在挂起读取期间卸载，严禁向磁盘写入任何未初始化的 state.json！
    const stateWrites = writes.filter((w) => w.key === "state.json");
    assert.equal(stateWrites.length, 0, "读取未完成时卸载必须保持 0 写入，绝不得覆盖真实数据");

    // 稍后挂起读取返回未来版本数据
    resolveState({schemaVersion: 99, favorites: ["future-item-99"]});
    await onloadPromise;
    await new Promise((r) => setTimeout(r, 50));

    // 校验即便读取返回，卸载后的侧车仍然保持 0 写入且未被破坏
    assert.equal(writes.filter((w) => w.key === "state.json").length, 0);
});
