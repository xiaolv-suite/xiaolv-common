"use strict";

/**
 * T-P0-02a（小驴常用）：
 * - StorageManager 写前乐观锁（createLvOptimisticLock / diskFingerprint）与磁盘指纹比对；
 * - sync-end / sync-fail 磁盘指纹热刷新（跨设备修改后绝不拿旧内存覆盖回滚）与监听清理；
 * - 业务 navigator.clipboard.writeText 全量迁到共享 safeCopyText()（含 HTTP 局域网降级）。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const test = require("node:test");
const {buildSync} = require("esbuild");
const bundle = require("./.build/entry.cjs");

const {StorageManager} = bundle.storageManager;
const {normalizeState} = bundle.storage;
const {writeRichClipboard} = bundle.clipboard;

const ROOT = path.resolve(__dirname, "..");

function loadSource(relative) {
    const sourcePath = path.join(ROOT, relative);
    const built = buildSync({
        stdin: {contents: fs.readFileSync(sourcePath, "utf8"), resolveDir: path.dirname(sourcePath), sourcefile: sourcePath, loader: "ts"},
        bundle: true, platform: "node", format: "cjs", write: false,
        external: ["siyuan"], alias: {"@": path.join(ROOT, "src")}, loader: {".scss": "empty"}, logLevel: "silent",
    });
    const loaded = new Module(sourcePath);
    loaded.filename = sourcePath;
    loaded.paths = Module._nodeModulePaths(ROOT);
    const originalRequire = loaded.require.bind(loaded);
    loaded.require = (id) => id === "siyuan" ? {...require("./stub-siyuan.cjs"), Plugin: class {}} : originalRequire(id);
    loaded._compile(built.outputFiles[0].text, sourcePath);
    return loaded.exports;
}

function makeEventBus() {
    const listeners = new Map();
    return {
        listeners,
        on(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        off(type, fn) {
            const set = listeners.get(type);
            if (set) set.delete(fn);
        },
        emit(type, event) {
            for (const fn of [...(listeners.get(type) || [])]) fn(event);
        },
        count(type) {
            return listeners.get(type)?.size || 0;
        },
    };
}

async function startedPlugin(disk) {
    const Plugin = loadSource("src/index.ts").default;
    const plugin = new Plugin();
    const writes = [];
    plugin.name = "xiaolv-common";
    plugin.data = {};
    plugin.app = {};
    plugin.eventBus = makeEventBus();
    plugin.addIcons = () => {};
    plugin.registerEntries = () => {};
    plugin.registerCommands = () => {};
    plugin.applyPinyinAdapter = () => {};
    plugin.updateProtyleSlash = async () => {};
    plugin.syncLaunchpadRegistry = () => {};
    plugin.i18nFn = () => (key) => key;
    plugin.notify = () => {};
    plugin.bootServices = () => {
        plugin.registry = {restore() {}};
        plugin.ai = {updateSettings() {}};
        plugin.library = {setConfig() {}, invalidateIndex() {}};
    };
    plugin.loadData = async (key) => (disk.has(key) ? structuredClone(disk.get(key)) : null);
    plugin.saveData = async (key, value) => {
        writes.push({key, value: structuredClone(value)});
        disk.set(key, structuredClone(value));
        return {code: 0};
    };
    await plugin.onload();
    return {plugin, writes};
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("T-P0-02a StorageManager 写前乐观锁：磁盘指纹一致才写，跨端改写返回 conflict 不覆盖", async () => {
    const disk = new Map([
        ["state.json", {schemaVersion: 2, favorites: ["xlc-base"]}],
        ["config.json", {configVersion: 1, mode: "doc", containerDocIds: ["20260101120000-base001"], configuredAt: 1}],
    ]);
    let saveCalls = 0;
    const conflicts = [];
    const backend = {
        dataCache: {},
        loadData: async (key) => (disk.has(key) ? structuredClone(disk.get(key)) : null),
        saveData: async (key, value) => {
            saveCalls++;
            disk.set(key, structuredClone(value));
            return {code: 0};
        },
    };
    const mgr = new StorageManager({
        backend,
        optimistic: true,
        writable: false,
        onDiskConflict: (c) => conflicts.push(c),
    });
    const loadedState = await mgr.loadState();
    assert.equal(loadedState.ok, true);
    mgr.setStateWritable(true);
    const loadedConfig = await mgr.loadConfig();
    assert.equal(loadedConfig.ok, true);

    let report = await mgr.detectExternalDiskChanges();
    assert.equal(report.changed, false, "刚加载完磁盘指纹与基线一致");
    assert.deepEqual(report.keys, []);

    // 正常保存推进基线
    assert.equal(await mgr.saveStateNow(normalizeState({favorites: ["xlc-local1"]}), false), true);
    assert.equal(saveCalls, 1);
    assert.deepEqual(disk.get("state.json").favorites, ["xlc-local1"]);
    assert.equal((await mgr.detectExternalDiskChanges()).changed, false);

    // 另一端经同步写入新 state/config：磁盘指纹变化可检出
    const remoteState = {schemaVersion: 2, favorites: ["xlc-remote"]};
    const remoteConfig = {configVersion: 1, mode: "doc", containerDocIds: ["20260101120000-remote1"], configuredAt: 2};
    disk.set("state.json", remoteState);
    disk.set("config.json", remoteConfig);
    report = await mgr.detectExternalDiskChanges();
    assert.equal(report.changed, true);
    assert.deepEqual(report.keys.sort(), ["config.json", "state.json"]);
    assert.equal(report.details.length, 2);

    // 旧内存写前乐观锁拦截：绝不覆盖磁盘远端数据
    const conflict = await mgr.saveStateNow(normalizeState({favorites: ["xlc-stale"]}), false);
    assert.equal(conflict, false);
    assert.equal(saveCalls, 1, "冲突时不得调用 saveData");
    assert.deepEqual(disk.get("state.json"), remoteState);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].key, "state.json");
    assert.match(conflicts[0].expectedHash, /^[0-9a-f]{16}$/);
    assert.match(conflicts[0].diskHash, /^[0-9a-f]{16}$/);
    assert.notEqual(conflicts[0].expectedHash, conflicts[0].diskHash);
    assert.match(conflicts[0].incomingHash, /^[0-9a-f]{16}$/);

    // 配置同样受保护
    const cfgConflict = await mgr.saveConfig({configVersion: 1, mode: "doc", containerDocIds: ["20260101120000-stale01"]}, false);
    assert.equal(cfgConflict, false);
    assert.equal(saveCalls, 1);
    assert.deepEqual(disk.get("config.json"), remoteConfig);
    assert.equal(conflicts.length, 2);

    // 热刷新重载后基线推进，允许写入合并后的新值
    const refreshed = await mgr.loadState();
    assert.equal(refreshed.ok, true);
    assert.deepEqual(refreshed.state.favorites, ["xlc-remote"]);
    const refreshedCfg = await mgr.loadConfig();
    assert.deepEqual(refreshedCfg.config.containerDocIds, ["20260101120000-remote1"]);
    assert.equal((await mgr.detectExternalDiskChanges()).changed, false);
    assert.equal(await mgr.saveStateNow(normalizeState({favorites: ["xlc-merged"]}), false), true);
    assert.equal(saveCalls, 2);
    assert.deepEqual(disk.get("state.json").favorites, ["xlc-merged"]);
    mgr.dispose();
});

test("T-P0-02a StorageManager 首次空侧车（null/空串）基线一致允许正常保存", async () => {
    for (const raw of [null, "", "  "]) {
        const disk = new Map([["state.json", raw]]);
        let saves = 0;
        const mgr = new StorageManager({
            optimistic: true,
            writable: true,
            backend: {
                loadData: async (key) => (disk.has(key) ? structuredClone(disk.get(key)) : null),
                saveData: async (key, value) => {
                    saves++;
                    disk.set(key, structuredClone(value));
                    return {code: 0};
                },
            },
        });
        const res = await mgr.loadState();
        assert.equal(res.ok, true);
        assert.equal(await mgr.saveStateNow(normalizeState({favorites: ["xlc-first"]}), false), true, `raw=${JSON.stringify(raw)} 应允许保存`);
        assert.equal(saves, 1);
        assert.deepEqual(disk.get("state.json").favorites, ["xlc-first"]);
        mgr.dispose();
    }
});

test("T-P0-02a 插件 sync-end/sync-fail 磁盘指纹热刷新：跨端修改自动重载且零回写，监听卸载清零", async () => {
    const disk = new Map([
        ["state.json", {schemaVersion: 2, favorites: ["xlc-base"]}],
        ["config.json", {configVersion: 1, mode: "doc", containerDocIds: ["20260101120000-base001"], configuredAt: 1}],
    ]);
    const {plugin, writes} = await startedPlugin(disk);
    // 监听注册（sync-end + sync-fail），onload 加载后基线已记录
    assert.equal(plugin.eventBus.count("sync-end"), 1);
    assert.equal(plugin.eventBus.count("sync-fail"), 1);
    assert.deepEqual(plugin.state.favorites, ["xlc-base"]);

    // 磁盘未变：sync-end 不触发重载/写盘
    plugin.eventBus.emit("sync-end");
    await wait(30);
    assert.equal(writes.length, 0);
    assert.deepEqual(plugin.state.favorites, ["xlc-base"]);

    // 另一端同步写入新数据：sync-end 指纹比对发现变化 -> 热刷新内存为磁盘新值，零写回
    disk.set("state.json", {schemaVersion: 2, favorites: ["xlc-remote-sync"]});
    disk.set("config.json", {configVersion: 1, mode: "doc", containerDocIds: ["20260101120000-remote1"], configuredAt: 2});
    plugin.eventBus.emit("sync-end");
    await wait(120);
    assert.deepEqual(plugin.state.favorites, ["xlc-remote-sync"], "热刷新必须载入跨端同步新状态");
    assert.equal(plugin.config.containerDocIds[0], "20260101120000-remote1", "热刷新必须载入跨端同步新配置");
    assert.equal(writes.length, 0, "热刷新严禁写回旧内存");

    // 旧内存写前乐观锁：外部改盘后阻止保存旧状态，并触发热刷新重载远端
    plugin.state.favorites = ["xlc-stale-local"];
    disk.set("state.json", {schemaVersion: 2, favorites: ["xlc-remote-again"]});
    const saved = await plugin.persistSidecar("state.json", plugin.state, false);
    assert.equal(saved, false, "跨端变更后旧内存保存必须被乐观锁拦截");
    assert.equal(writes.length, 0);
    assert.deepEqual(disk.get("state.json").favorites, ["xlc-remote-again"], "磁盘远端数据必须原样保留");
    await wait(120);
    assert.deepEqual(plugin.state.favorites, ["xlc-remote-again"], "冲突后应热刷新回远端新状态");

    // sync-fail 同样参与恢复检查且热刷新幂等
    disk.set("state.json", {schemaVersion: 2, favorites: ["xlc-remote-after-fail"]});
    plugin.eventBus.emit("sync-fail");
    await wait(120);
    assert.deepEqual(plugin.state.favorites, ["xlc-remote-after-fail"]);
    assert.equal(writes.length, 0);

    // 卸载后监听全部移除
    await plugin.onunload();
    assert.equal(plugin.eventBus.count("sync-end"), 0);
    assert.equal(plugin.eventBus.count("sync-fail"), 0);
});

test("T-P0-02a 剪贴板迁移：业务源码无裸调 navigator.clipboard.writeText，统一走 safeCopyText（非 HTTPS 降级可用）", async () => {
    const sourceFiles = [];
    const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, {withFileTypes: true})) {
            const full = path.join(dir, ent.name);
            const rel = path.relative(ROOT, full).split(path.sep).join("/");
            if (ent.isDirectory()) {
                if (ent.name === "node_modules" || ent.name === "dist") continue;
                if (rel === "src/libs" || rel.startsWith("src/libs/")) continue;
                walk(full);
            } else if (/\.(ts|svelte)$/.test(ent.name) && !/\.(test|spec)\./.test(ent.name)) {
                sourceFiles.push({full, rel});
            }
        }
    };
    walk(path.join(ROOT, "src"));
    const offenders = [];
    for (const {full, rel} of sourceFiles) {
        const src = fs.readFileSync(full, "utf8");
        if (/navigator\s*(?:\?\.|\.)\s*clipboard\s*(?:\?\.|\.)\s*writeText/.test(src)) offenders.push(rel);
    }
    assert.deepEqual(offenders, [], `业务代码不得裸调 navigator.clipboard.writeText: ${offenders.join(", ")}`);

    const lexiconSrc = fs.readFileSync(path.join(ROOT, "src/ui/lexicon-export-dialog.ts"), "utf8");
    assert.match(lexiconSrc, /import \{safeCopyText\} from "\.\.\/libs\/core\/lv-window-bus"/);
    assert.match(lexiconSrc, /await safeCopyText\(text\)/);
    const floatSrc = fs.readFileSync(path.join(ROOT, "src/ui/desktop-float-window.ts"), "utf8");
    assert.equal(/navigator\s*\.\s*clipboard\s*\.\s*writeText/.test(floatSrc), false);
    const modelSrc = fs.readFileSync(path.join(ROOT, "src/model/clipboard.ts"), "utf8");
    assert.match(modelSrc, /import \{safeCopyText\} from "\.\.\/libs\/core\/lv-window-bus"/);
    assert.match(modelSrc, /await safeCopyText\(text\)/);

    // 非 HTTPS/无 navigator.clipboard 环境：writeRichClipboard 默认路径经 safeCopyText 降级 textarea + execCommand
    const prevDoc = global.document;
    const prevWin = global.window;
    const execCalls = [];
    const created = [];
    const body = {
        children: [],
        appendChild(node) { this.children.push(node); node.parentNode = this; return node; },
        removeChild(node) { this.children = this.children.filter((x) => x !== node); node.parentNode = null; return node; },
    };
    const fakeDoc = {
        body,
        documentElement: body,
        defaultView: {navigator: {}},
        createElement(tag) {
            created.push(tag);
            return {
                tagName: String(tag).toUpperCase(), value: "", style: {}, attrs: {}, parentNode: null,
                setAttribute(k, v) { this.attrs[k] = v; },
                focus() {}, select() {}, setSelectionRange() {},
            };
        },
        execCommand(cmd) { execCalls.push(cmd); return cmd === "copy"; },
    };
    global.document = fakeDoc;
    if (!global.window) global.window = {isSecureContext: false};
    else global.window.isSecureContext = false;
    try {
        const ok = await writeRichClipboard("fallback-http-text");
        assert.equal(ok, true, "非 HTTPS 无 clipboard 时 writeRichClipboard 必须经 safeCopyText 降级成功");
        assert.deepEqual(created, ["textarea"]);
        assert.deepEqual(execCalls, ["copy"]);
        assert.equal(body.children.length, 0, "降级临时节点必须清理");
    } finally {
        if (prevDoc === undefined) delete global.document;
        else global.document = prevDoc;
        if (prevWin === undefined) delete global.window;
        else global.window = prevWin;
    }
});
