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
    plugin.commands = [];
    plugin.addIcons = () => {};
    plugin.registerEntries = () => {};
    plugin.applyPinyinAdapter = () => {};
    plugin.i18nFn = () => (key) => key;
    plugin.data = {};
    plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
    return plugin;
}

test("P1 审查回归 1 · 真实 quickCapture 入口触发落库必须完整透传 WriteOptions.idempotencyKey", async () => {
    const plugin = createTestPlugin();
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2, favorites: []};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    let receivedOptions = null;
    let receivedInput = null;

    await plugin.onload();

    // 拦截底层 library.createItem 记录传入的 options 与 input
    plugin.library.createItem = async (input, _docId, options) => {
        receivedInput = input;
        receivedOptions = options;
        return {ok: true, data: {item: {id: "xlc-quick-001", ...input}}};
    };

    // 模拟系统剪贴板文本
    const origNav = global.navigator;
    Object.defineProperty(global, "navigator", {
        value: {
            clipboard: {
                readText: async () => "快速保存的代码片段\n第二行内容",
            },
        },
        configurable: true,
        writable: true,
    });

    try {
        // 从真实协调器/命令入口触发 quickCapture
        const cmd = plugin.commands.find((c) => c.langKey === "quickCapture");
        assert.ok(cmd, "quickCapture 命令必须已注册");
        await plugin.captureCoordinator.quickCaptureFromClipboard();

        // 核心断言：必须原样透传 WriteOptions，包含以 xlcw-clipboard- 开头的 idempotencyKey 幂等键
        assert.ok(receivedOptions, "底层 library.createItem 必须接收到 WriteOptions");
        assert.ok(receivedOptions.idempotencyKey, "WriteOptions 必须包含 idempotencyKey 幂等键");
        assert.ok(
            receivedOptions.idempotencyKey.startsWith("xlc-clipboard-"),
            `idempotencyKey 格式必须符合剪贴板写入规范，当前为: ${receivedOptions.idempotencyKey}`
        );
        assert.equal(receivedInput.markdown, "快速保存的代码片段\n第二行内容");
    } finally {
        if (origNav) {
            Object.defineProperty(global, "navigator", {value: origNav, configurable: true, writable: true});
        }
        await plugin.onunload();
    }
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

test("P1 审查回归 3A · state.json 挂起读取中卸载绝不覆盖写入（红转绿数据安全保护）", async () => {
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

test("P1 审查回归 3B · config.json 挂起、state.json 提前返回时卸载必须 0 写入（既有收藏安全保护）", async () => {
    const plugin = createTestPlugin();
    const writes = [];
    let resolveConfig;
    const suspendedConfigPromise = new Promise((resolve) => {
        resolveConfig = resolve;
    });

    // 模拟 config 挂起，state 已成功读出含有重要收藏
    plugin.loadData = (k) => {
        if (k === "config.json") return suspendedConfigPromise;
        if (k === "state.json") return Promise.resolve({
            schemaVersion: 2,
            favorites: ["important-favorite-id-01", "important-favorite-id-02"],
        });
        return Promise.resolve(null);
    };
    plugin.saveData = async (key, val) => {
        writes.push({key, val: structuredClone(val)});
        return {code: 0};
    };

    // 启动 onload，config 读取仍在后台挂起中
    const onloadPromise = plugin.onload();

    // 等待微任务轮转使 state.json 读取完成，但 config.json 仍挂起
    await new Promise((r) => setTimeout(r, 20));

    // 在 config 读取未完成（状态尚未应用至 plugin.state）时立即卸载
    await plugin.onunload();

    // 核心断言：严禁向磁盘写入任何 state.json 覆盖既有收藏！
    const stateWrites = writes.filter((w) => w.key === "state.json");
    assert.equal(stateWrites.length, 0, "config 挂起时卸载必须保持 0 写入，绝不得覆盖真实收藏数据");

    // 稍后挂起 config 返回
    resolveConfig({configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"]});
    await onloadPromise;
    await new Promise((r) => setTimeout(r, 50));

    // 校验晚返回后严禁解锁恢复写入，仍保持 0 写入
    assert.equal(writes.filter((w) => w.key === "state.json").length, 0);
});

test("P1 审查回归 4 · 未打开捕获时卸载严禁触发 CaptureDialog 实例化（零开销生命周期）", async () => {
    const plugin = createTestPlugin();
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    assert.equal(plugin.capture, null, "启动时 capture 必须为 null 惰性状态");

    // 卸载
    await plugin.onunload();
    assert.equal(plugin.capture, null, "卸载时严禁反向触发 CaptureDialog 实例化");
});

test("P1 审查回归 5 · 未配置内容库且空选区时触发真实 saveSelection 命令必须优先打开首次设置引导", async () => {
    const plugin = createTestPlugin();
    // 未配置内容库（config: null）
    plugin.loadData = async (k) => {
        if (k === "config.json") return null;
        if (k === "state.json") return {schemaVersion: 2, favorites: []};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    let setupOpened = 0;
    plugin.openSetup = () => { setupOpened++; };

    await plugin.onload();

    // 模拟当前选区完全为空
    plugin.host.getSelectionInfo = () => ({text: "", blockId: null});
    plugin.host.getSelectionText = () => "";

    const cmd = plugin.commands.find((c) => c.langKey === "saveSelection");
    assert.ok(cmd, "saveSelection 命令必须已注册");

    // 从真实入口执行 saveSelection
    await cmd.callback();

    // 核心断言：未设库时必须优先打开首启设置引导（setupOpened === 1），绝不得被空选区预检提前拦截！
    assert.equal(setupOpened, 1, "未设库且空选区时，触发 saveSelection 必须优先打开首次设置引导");

    await plugin.onunload();
});

test("P1 审查回归 6 · 已配置内容库但选区为空时触发 saveSelection 必须使用标准多语言提示且不静默拦截", async () => {
    const plugin = createTestPlugin();
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2, favorites: []};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    let notifiedKind = "";
    let notifiedMsg = "";
    plugin.notify = (k, msg) => {
        notifiedKind = k;
        notifiedMsg = msg;
    };

    await plugin.onload();

    // 模拟选区为空
    plugin.host.getSelectionInfo = () => ({text: "", blockId: null});
    plugin.host.getSelectionText = () => "";

    const cmd = plugin.commands.find((c) => c.langKey === "saveSelection");
    await cmd.callback();

    // 核心断言：必须调用 CaptureDialog 的标准 captureSelectionEmpty 提示（error 级别）
    assert.equal(notifiedKind, "error");
    assert.equal(notifiedMsg, "captureSelectionEmpty");

    await plugin.onunload();
});
