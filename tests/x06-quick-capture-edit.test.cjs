// X-06 一步收藏回执新增「编辑」动作：不破坏查看/撤销与既有回执契约
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");

function loadSource(relative) {
    const sourcePath = path.join(root, relative);
    const built = buildSync({
        stdin: {
            contents: fs.readFileSync(sourcePath, "utf8"),
            resolveDir: path.dirname(sourcePath),
            sourcefile: sourcePath,
            loader: "ts",
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(root, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const loaded = new Module(sourcePath);
    loaded.filename = sourcePath;
    loaded.paths = Module._nodeModulePaths(root);
    const originalRequire = loaded.require.bind(loaded);
    loaded.require = (id) => {
        if (id !== "siyuan") return originalRequire(id);
        return require("./stub-siyuan.cjs");
    };
    loaded._compile(built.outputFiles[0].text, sourcePath);
    return loaded.exports;
}

const {buildQuickCaptureReceiptActions} = loadSource("src/service/capture-deps.ts");

function makeT() {
    const zh = JSON.parse(fs.readFileSync(path.join(root, "src", "i18n", "zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(root, "src", "i18n", "en.json"), "utf8"));
    return {
        zh,
        en,
        t: (key, ...args) => {
            let text = zh[key] ?? key;
            for (const arg of args) text = text.replace("%s", arg);
            return text;
        },
    };
}

function makePlugin(overrides = {}) {
    const calls = {opened: [], edited: [], notified: [], external: 0, removed: []};
    const plugin = {
        calls,
        library: {
            getItem: async (id) => ({ok: true, data: {id, title: "一步收藏标题"}}),
            removeItem: async (id) => {
                calls.removed.push(id);
                return {ok: true};
            },
        },
        openSearch: (target, query) => { calls.opened.push({target, query}); },
        openEditDialog: async (item) => { calls.edited.push(item); },
        notify: (kind, message) => { calls.notified.push({kind, message}); },
        notifyExternalDataChange: () => { calls.external += 1; },
        ...overrides,
    };
    return plugin;
}

test("X-06 回执动作包含 查看/编辑/撤销，且中英文案齐全", () => {
    const {zh, en, t} = makeT();
    for (const key of ["quickCaptureEdit", "quickCaptureEditFailed"]) {
        assert.ok(zh[key], `zh-CN 缺少 ${key}`);
        assert.ok(en[key], `en 缺少 ${key}`);
    }
    const plugin = makePlugin();
    const actions = buildQuickCaptureReceiptActions(plugin, "标题", "xlc-item-1", t);
    assert.deepEqual(actions.map((a) => a.label), ["查看", "编辑", "撤销"]);
    assert.deepEqual(actions.map((a) => Boolean(a.primary)), [true, false, false]);
    const src = fs.readFileSync(path.join(root, "src", "service", "capture-deps.ts"), "utf8");
    assert.match(src, /buildQuickCaptureReceiptActions\(plugin,\s*title,\s*itemId,\s*t\)/);
    assert.match(src, /duration:\s*8000/);
});

test("X-06 编辑动作：读取条目并打开编辑弹窗；查看与撤销语义保持不变", async () => {
    const {t} = makeT();
    const plugin = makePlugin();
    const actions = buildQuickCaptureReceiptActions(plugin, "一步收藏标题", "xlc-item-9", t);

    await actions[0].onClick();
    assert.deepEqual(plugin.calls.opened, [{target: undefined, query: "一步收藏标题"}]);

    await actions[1].onClick();
    assert.deepEqual(plugin.calls.edited.map((i) => i.id), ["xlc-item-9"]);
    assert.equal(plugin.calls.notified.length, 0);

    await actions[2].onClick();
    assert.deepEqual(plugin.calls.removed, ["xlc-item-9"]);
    assert.equal(plugin.calls.external, 1);
    assert.match(plugin.calls.notified[0].message, /已撤销收藏/);
});

test("X-06 编辑动作失败时诚实报错且不打开空编辑框", async () => {
    const {t} = makeT();
    const plugin = makePlugin({
        library: {
            getItem: async () => ({ok: false, reason: "not-found", message: "item gone"}),
            removeItem: async () => ({ok: false, message: "remove denied"}),
        },
    });
    const actions = buildQuickCaptureReceiptActions(plugin, "标题", "xlc-item-gone", t);
    await actions[1].onClick();
    assert.equal(plugin.calls.edited.length, 0, "条目读取失败不得打开编辑弹窗");
    assert.equal(plugin.calls.notified.length, 1);
    assert.equal(plugin.calls.notified[0].kind, "error");
    assert.match(plugin.calls.notified[0].message, /item gone/);

    await actions[2].onClick();
    assert.equal(plugin.calls.notified[1].kind, "error");
    assert.match(plugin.calls.notified[1].message, /remove denied/);
});
