"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");

function loadSource(relative) {
    const sourcePath = path.join(root, relative);
    const built = buildSync({
        stdin: {contents: fs.readFileSync(sourcePath, "utf8"), resolveDir: path.dirname(sourcePath), sourcefile: sourcePath, loader: "ts"},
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
const {setupPluginCommands} = loadSource("src/service/commands-setup.ts");

test("Commands: setupPluginCommands 必须精确注册 'open' 命令并绑定 openSearch 回调", () => {
    const registered = [];
    let openSearchCalled = false;
    const fakePlugin = {
        addCommand: (cmd) => registered.push(cmd),
        openSearch: () => { openSearchCalled = true; },
        handleGlobalQuickMini: () => {},
        openDiscoveryForCurrentDocument: () => {},
        openLibraryDocument: () => {},
        captureCoordinator: {},
        host: { isMobile: () => false },
        notify: () => {},
        i18nFn: () => (k) => k,
    };
    setupPluginCommands(fakePlugin);

    const openCmd = registered.find((c) => c.langKey === "open");
    assert.ok(openCmd, "必须精确注册 langKey 为 'open' 的公开命令（供外部跨仓如雷切调用）");
    assert.equal(openCmd.hotkey, "⌥⇧A", "快捷键必须保持 ⌥⇧A");
    openCmd.callback();
    assert.equal(openSearchCalled, true, "open 命令回调必须调用 openSearch");

    assert.ok(registered.find((c) => c.langKey === "quickCapture"), "必须包含 quickCapture 命令");
    assert.ok(registered.find((c) => c.langKey === "saveSelection"), "必须包含 saveSelection 命令");
    assert.ok(registered.find((c) => c.langKey === "insertCmd"), "必须包含 insertCmd 独立模式命令");
    assert.ok(registered.find((c) => c.langKey === "copyCmd"), "必须包含 copyCmd 独立模式命令");
    assert.ok(registered.find((c) => c.langKey === "openSourceCmd"), "必须包含 openSourceCmd 独立模式命令");

    // T-W2-11：默认 ⌥⇧* 热键只保留 2–3 个高频键，其余命令仍注册但不占用默认热键。
    const bound = registered.filter((c) => typeof c.hotkey === "string" && c.hotkey.trim());
    assert.equal(bound.length, 3, "默认热键必须收敛到 3 个高频键");
    assert.deepEqual(bound.map((c) => c.langKey).sort(), ["captureBlock", "open", "quickCapture"]);
    assert.equal(new Set(bound.map((c) => c.hotkey)).size, 3, "默认热键不得重复");
    assert.ok(registered.find((c) => c.langKey === "newItem"), "newItem 命令必须保留注册");
    assert.equal(registered.find((c) => c.langKey === "pasteQueueNext").hotkey, undefined, "队列命令不得继续占用 ⌥⇧Q");
    assert.match(registered.find((c) => c.langKey === "quickCapture").langText, /\(Alt \+ Shift \+ V\)$/, "命令标签热键提示应来自真实绑定");
});

test("T-W2-11: 热键提示动态读取真实注册结果，未绑定命令不显示过期键帽", () => {
    const hotkeys = loadSource("src/model/command-hotkeys.ts");
    const registered = [];
    const fakePlugin = {
        addCommand: (cmd) => registered.push(cmd),
        openSearch: () => {},
        handleGlobalQuickMini: () => {},
        openDiscoveryForCurrentDocument: () => {},
        openLibraryDocument: () => {},
        captureCoordinator: {},
        host: {isMobile: () => false},
        notify: () => {},
        i18nFn: () => (k) => k,
    };
    setupPluginCommands(fakePlugin);
    assert.equal(hotkeys.getCommandHotkeyLabel("open"), "Alt + Shift + A");
    assert.equal(hotkeys.getCommandHotkeyLabel("quickCapture"), "Alt + Shift + V");
    assert.equal(hotkeys.getCommandHotkeyLabel("captureBlock"), "Alt + Shift + Ctrl + S");
    assert.equal(hotkeys.getCommandHotkeyLabel("pasteQueueNext"), "", "未绑定命令不得返回旧热键");
    assert.equal(hotkeys.appendCommandHotkeyHint("一步收藏剪贴板", "quickCapture"), "一步收藏剪贴板 (Alt + Shift + V)");
    assert.equal(hotkeys.appendCommandHotkeyHint("加入连续取用队列", "pasteQueueNext"), "加入连续取用队列", "未绑定时省略热键后缀");

    hotkeys.syncRegisteredCommandHotkeys([{langKey: "open", hotkey: "⌥⇧K"}]);
    assert.equal(hotkeys.getCommandHotkeyLabel("open"), "Alt + Shift + K", "提示必须跟随真实绑定变化");
    assert.equal(hotkeys.getCommandHotkeyLabel("quickCapture"), "", "本次未注册的命令视为未绑定");
});

test("Capabilities: 真实插件类 onload 后 getCapabilities 必须返回 17 项公开能力且零异常", async () => {
    const plugin = new Plugin();
    plugin.name = "xiaolv-common";
    plugin.commands = [];
    plugin.addIcons = () => {};
    plugin.registerEntries = () => {};
    plugin.applyPinyinAdapter = () => {};
    plugin.i18nFn = () => (key) => key;
    plugin.data = {};
    plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261123150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2, favorites: []};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    assert.equal(plugin.sidecarReady, true, "sidecarReady 必须置为 true");

    // 核心回归：不能抛出 TypeError reading getSettings，必须返回 17 项
    const caps = plugin.getCapabilities();
    assert.ok(Array.isArray(caps), "getCapabilities 必须返回数组");
    assert.equal(caps.length, 17, "小驴常用必须暴露完整的 17 项标准协议能力");
    const aiCap = caps.find((c) => c.name === "ai");
    assert.ok(aiCap, "能力列表必须包含 ai 能力");
    assert.ok(aiCap.ai, "ai 能力必须携带配置字段");

    // 测试 Provider 注册与注销
    plugin.registerProvider({
        protocol: "xiaolv-common",
        protocolVersion: 1,
        pluginId: "test-speed",
        displayName: "小驴雷切",
        provides: ["text"],
    });
    assert.equal(plugin.registry.get("test-speed")?.record.displayName, "小驴雷切");

    plugin.unregisterProvider("test-speed");
    assert.equal(plugin.registry.get("test-speed"), null);

    await plugin.onunload();
});

test("StorageManager · 新装 onload 读到空串侧车不得触发 sidecarReadOnly（12.60 回归）", async () => {
    const plugin = new Plugin();
    plugin.name = "xiaolv-common";
    plugin.commands = [];
    plugin.addIcons = () => {};
    plugin.registerEntries = () => {};
    plugin.applyPinyinAdapter = () => {};
    plugin.i18nFn = () => (key) => key;
    plugin.data = {};
    plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
    const notifications = [];
    plugin.notify = (kind, message) => { notifications.push({kind, message}); };
    plugin.loadData = async () => "";
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    assert.equal(plugin.sidecarReady, true);
    assert.equal(plugin.config, null, "空串配置应视为首次无配置");
    assert.equal(plugin.storageManager?.isConfigWritable(), true, "空串配置必须可写");
    assert.equal(
        notifications.some((n) => n.message === "sidecarReadOnly"),
        false,
        "首次安装不得弹出 sidecarReadOnly 只读保护告警",
    );

    await plugin.onunload();
});
