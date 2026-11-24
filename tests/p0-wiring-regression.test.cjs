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
        const stub = require("./stub-siyuan.cjs");
        class TestDialog extends stub.Dialog {
            constructor(opts) {
                super(opts);
                this.element.addEventListener = () => {};
                this.element.removeEventListener = () => {};
                this.element.setAttribute = () => {};
                this.element.removeAttribute = () => {};
                this.element.getAttribute = () => null;
                this.element.classList = {add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false};
                const container = this.element.querySelector(".b3-dialog__container");
                if (container && container.classList) {
                    container.classList.toggle = () => {};
                }
            }
        }
        return {...stub, Plugin: class {}, Dialog: TestDialog};
    };
    loaded._compile(built.outputFiles[0].text, sourcePath);
    return loaded.exports;
}

const Plugin = loadSource("src/index.ts").default;
const {createCaptureDeps} = loadSource("src/service/capture-deps.ts");
const {prefetchSourceHealth} = loadSource("src/service/kernel-health.ts");

function createTrackingEventBus() {
    const listeners = new Map();
    return {
        listeners,
        on(eventName, handler) {
            if (!listeners.has(eventName)) listeners.set(eventName, new Set());
            listeners.get(eventName).add(handler);
        },
        off(eventName, handler) {
            const set = listeners.get(eventName);
            if (!set) return;
            set.delete(handler);
            if (set.size === 0) listeners.delete(eventName);
        },
        emit(eventName, detail) {
            const set = listeners.get(eventName);
            if (!set) return;
            for (const fn of Array.from(set)) {
                fn({detail});
            }
        },
    };
}

function createHostPlugin(overrides = {}) {
    const plugin = new Plugin();
    plugin.name = "xiaolv-common";
    plugin.commands = [];
    plugin.data = {};
    plugin.i18n = {
        copyFailed: "复制失败",
        saved: "已保存 %s",
        captureLinkMenu: "捕获链接",
        captureImageMenu: "捕获图片",
        insertToDocMenu: "插入到文档",
        discoveryFromTreeMenu: "从目录树发现",
        setAsLibraryMenu: "设为库文档",
        captureBlock: "捕获当前块",
        captureBlockRefMenu: "存为块引用",
        discoverCurrentDocument: "扫描当前文档",
        surroundSelection: "包裹选区",
        saveSelection: "保存选区",
        insertMenu: "插入常用语",
    };
    plugin.eventBus = createTrackingEventBus();
    plugin.addIcons = () => {};
    plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
    plugin.addDock = () => ({});
    plugin.loadData = overrides.loadData || (async (key) => {
        if (key === "config.json") {
            return {configVersion: 1, mode: "notebook", notebookIds: ["20261124110000"], containerDocIds: [], configuredAt: 1};
        }
        if (key === "state.json") {
            return {schemaVersion: 2, favorites: []};
        }
        return null;
    });
    plugin.saveData = overrides.saveData || (async () => ({code: 0}));
    return plugin;
}

test("P0-1 · EcosystemHandlers.handleQuickAction('复制置顶') 通过真实 this.plugin.host.writeClipboard 写入剪贴板", async () => {
    const plugin = createHostPlugin();
    const notifications = [];
    await plugin.onload();
    plugin.notify = (kind, message) => notifications.push({kind, message});

    // 确保插件上不存在错误的 hostBridge 属性，而是真实 HostBridge 实例 this.host
    assert.equal(plugin.hostBridge, undefined);
    assert.ok(plugin.host && typeof plugin.host.writeClipboard === "function");

    // 为真实 LibraryService 注入索引与正文读回（不 mock EcosystemHandlers 或 HostBridge）
    const item = {
        id: "xlc-top-01",
        blockId: "20261124110000-blk0001",
        libraryDocId: "20261124110000-doc0001",
        itemType: "text",
        title: "置顶问候语",
        alias: "",
        tags: [],
        category: "常用",
        summary: "您好，请问有什么可以帮您？",
        varCount: 0,
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        url: "",
        targetBlockId: "",
        createdAt: 1,
        updatedAt: 1,
        droppedFields: [],
    };
    plugin.state.favorites = [item.id];
    plugin.library.ensureIndex = async () => ({
        entries: [{
            id: item.id,
            blockId: item.blockId,
            libraryDocId: item.libraryDocId,
            itemType: item.itemType,
            title: item.title,
            alias: "",
            tags: [],
            category: "常用",
            summary: item.summary,
            createdAt: 1,
            updatedAt: 1,
        }],
        items: new Map([[item.id, item]]),
        truncated: false,
        docsScanned: 1,
        errors: [],
        builtAt: Date.now(),
    });
    plugin.library.getItem = async () => ({ok: true, data: item});
    plugin.library.getStoredItemKramdown = async () => ({ok: true, data: "置顶真实正文内容"});

    const copiedTexts = [];
    const origNav = global.navigator;
    const origWin = global.window;
    Object.defineProperty(global, "navigator", {
        value: {clipboard: {writeText: async (txt) => { copiedTexts.push(txt); }}},
        configurable: true,
        writable: true,
    });
    global.window = {isSecureContext: true};

    try {
        await plugin.handleQuickAction("复制置顶");
        assert.deepEqual(copiedTexts, ["置顶真实正文内容"]);
        assert.equal(notifications.at(-1)?.kind, "info");
        assert.match(notifications.at(-1)?.message || "", /置顶问候语/);

        // 当剪贴板写入失败时如实提示失败而非假报成功
        Object.defineProperty(global, "navigator", {
            value: {clipboard: {writeText: async () => { throw new Error("denied"); }}},
            configurable: true,
            writable: true,
        });
        await plugin.handleQuickAction("复制置顶");
        assert.equal(notifications.at(-1)?.kind, "error");
        assert.equal(notifications.at(-1)?.message, "复制失败");
    } finally {
        if (origNav !== undefined) Object.defineProperty(global, "navigator", {value: origNav, configurable: true, writable: true});
        else delete global.navigator;
        if (origWin !== undefined) global.window = origWin;
        else delete global.window;
        await plugin.onunload();
    }
});

test("P0-2 · openSearchModal 的 providerSearch 正确传参调用 queryEcosystemItems 返回生态条目", async () => {
    const plugin = createHostPlugin();
    await plugin.onload();

    const origWin = global.window;
    const origDoc = global.document;

    const makeEl = (tag) => {
        const el = {
            tagName: String(tag || "div").toUpperCase(),
            className: "",
            style: {setProperty: () => {}, removeProperty: () => {}},
            children: [],
            dataset: {},
            textContent: "",
            innerHTML: "",
            value: "",
            hidden: false,
            disabled: false,
            options: [],
            get firstChild() { return el.children[0] ?? null; },
            get lastChild() { return el.children[el.children.length - 1] ?? null; },
            setAttribute: () => {},
            getAttribute: () => null,
            hasAttribute: () => false,
            removeAttribute: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => true,
            appendChild: (c) => { el.children.push(c); return c; },
            insertBefore: (c, ref) => {
                const idx = ref ? el.children.indexOf(ref) : -1;
                if (idx >= 0) el.children.splice(idx, 0, c);
                else el.children.push(c);
                return c;
            },
            append: (...cs) => { el.children.push(...cs); },
            prepend: (...cs) => { el.children.unshift(...cs); },
            after: () => {},
            before: () => {},
            replaceChildren: (...cs) => { el.children = cs; },
            insertAdjacentElement: () => {},
            remove: () => {},
            focus: () => {},
            blur: () => {},
            select: () => {},
            click: () => {},
            contains: () => false,
            matches: () => false,
            cloneNode: () => makeEl(tag),
            getBoundingClientRect: () => ({left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30}),
            classList: {add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false},
            querySelector: (sel) => {
                for (const c of el.children) {
                    if (sel.startsWith(".") && typeof c.className === "string" && c.className.split(/\s+/).includes(sel.slice(1))) return c;
                    const nested = c.querySelector?.(sel);
                    if (nested) return nested;
                }
                return null;
            },
            querySelectorAll: () => [],
            closest: () => null,
        };
        return el;
    };

    global.window = {
        siyuanCheckin: {
            getItems: () => [
                {id: "habit-1", name: "每日阅读", archived: false},
                {id: "habit-2", name: "早起打卡", archived: false},
            ],
        },
        innerWidth: 1280,
        innerHeight: 800,
        setTimeout,
        clearTimeout,
        addEventListener: () => {},
        removeEventListener: () => {},
    };
    global.document = {
        activeElement: null,
        createElement: makeEl,
        createTextNode: (t) => ({textContent: t}),
        body: makeEl("body"),
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
    };

    try {
        const errors = [];
        plugin.notify = (kind, msg) => { if (kind === "error") errors.push(msg); };
        const searchModalMod = loadSource("src/service/search-modal.ts");
        searchModalMod.openSearchModal(plugin);
        for (let i = 0; i < 20 && !plugin.searchDialog && errors.length === 0; i++) {
            await new Promise((r) => setTimeout(r, 15));
        }
        assert.deepEqual(errors, [], `openSearchModal 不应报错: ${errors.join("; ")}`);
        const capturedDialog = plugin.searchDialog;
        assert.ok(capturedDialog, "openSearchModal 必须挂载真实 CommonSearchDialog 实例");

        const rows = await capturedDialog.deps.providerSearch("打卡");
        const checkinRows = rows.filter((r) => r.providerName === "小驴打卡");
        assert.equal(checkinRows.length, 1, "providerSearch 必须真实召回小驴打卡生态条目");
        assert.ok(checkinRows[0].title.includes("今日打卡清单"));
        assert.ok(checkinRows[0].payload.includes("每日阅读"));
        assert.ok(checkinRows[0].payload.includes("早起打卡"));
    } finally {
        if (origWin !== undefined) global.window = origWin;
        else delete global.window;
        if (origDoc !== undefined) global.document = origDoc;
        else delete global.document;
        await plugin.onunload();
    }
});

test("P0-3 · createCaptureDeps 正确解包 exportDocContent Receipt 并从 entries 聚合现有标签与分类", async () => {
    const plugin = createHostPlugin();
    await plugin.onload();

    // 替换 kernelClient.request 为真实内核返回形态，测试真实 LibraryService + createCaptureDeps 整条链路
    const docId = "20261124110000-doc0009";
    const blockId1 = "20261124110000-blk0011";
    const blockId2 = "20261124110000-blk0012";

    const kernelHandlers = {
        exportMdContent: async (payload) => {
            assert.equal(payload.id, docId);
            return {hPath: "/测试目录/测试文档", content: "# 测试文档\n\n正文段落"};
        },
        listDocsByPath: async () => ({files: [{id: docId}]}),
        getChildBlocks: async () => [{id: blockId1, type: "p"}, {id: blockId2, type: "p"}],
        batchGetBlockAttrs: async () => ({
            [blockId1]: {
                "custom-xlc-id": "xlc-item00000001",
                "custom-xlc-type": "text",
                "custom-xlc-title": "条目一",
                "custom-xlc-tags": "模板, 工作",
                "custom-xlc-category": "效率/文案",
                "custom-xlc-created": "1000",
                "custom-xlc-updated": "1000",
            },
            [blockId2]: {
                "custom-xlc-id": "xlc-item00000002",
                "custom-xlc-type": "text",
                "custom-xlc-title": "条目二",
                "custom-xlc-tags": "工作, 代码",
                "custom-xlc-category": "研发",
                "custom-xlc-created": "1000",
                "custom-xlc-updated": "1000",
            },
        }),
        getBlockKramdown: async (payload) => ({
            id: payload.id,
            kramdown: payload.id === blockId1 ? "内容一" : "内容二",
        }),
    };
    plugin.library.kernel = {
        request: async (endpoint, payload) => {
            const fn = kernelHandlers[endpoint];
            return fn ? fn(payload) : null;
        },
    };

    try {
        const deps = createCaptureDeps(plugin);

        // 1) exportDocContent 必须解包 Receipt.data
        const exported = await deps.exportDocContent(docId);
        assert.deepEqual(exported, {
            hPath: "/测试目录/测试文档",
            content: "# 测试文档\n\n正文段落",
        });

        // 当文档不存在时返回 null
        kernelHandlers.exportMdContent = async () => ({hPath: "", content: ""});
        const missing = await deps.exportDocContent(docId);
        assert.equal(missing, null);

        // 2) getExistingTags / getExistingCategories 必须通过真实索引 entries 聚合而非读取不存在的 index.tags
        await plugin.library.reindex();
        const tags = deps.getExistingTags();
        const categories = deps.getExistingCategories();
        assert.deepEqual(new Set(tags), new Set(["模板", "工作", "代码"]));
        assert.deepEqual(new Set(categories), new Set(["效率/文案", "研发"]));
    } finally {
        await plugin.onunload();
    }
});

test("P0-4 · setupSecondaryMenuHandlers 绑定的全部 8 个 eventBus 监听在 onunload 后 100% 精确 .off() 清理且热重载不重复", async () => {
    const plugin = createHostPlugin();
    const expectedSecondaryEvents = [
        "open-menu-link",
        "open-menu-image",
        "open-menu-doctree",
        "click-blockicon",
        "click-editortitleicon",
        "switch-protyle",
        "loaded-protyle-static",
        "ws-main",
    ];

    // 第 1 次挂载
    await plugin.onload();
    for (const evt of expectedSecondaryEvents) {
        assert.equal(plugin.eventBus.listeners.get(evt)?.size, 1, `首次挂载后 ${evt} 应有且仅有 1 个监听`);
    }
    assert.equal(plugin.eventBus.listeners.get("open-menu-content")?.size, 1);

    // 卸载：全部 8+1 个事件必须全部精确解绑为 0
    await plugin.onunload();
    for (const evt of [...expectedSecondaryEvents, "open-menu-content"]) {
        assert.equal(plugin.eventBus.listeners.get(evt)?.size ?? 0, 0, `onunload 后 ${evt} 监听残留必须为 0`);
    }
    assert.equal(plugin.linkMenuHandler, null);
    assert.equal(plugin.imageMenuHandler, null);
    assert.equal(plugin.docTreeMenuHandler, null);
    assert.equal(plugin.blockIconMenuHandler, null);
    assert.equal(plugin.editorTitleMenuHandler, null);
    assert.equal(plugin.switchProtyleHandler, null);
    assert.equal(plugin.wsMainHandler, null);

    // 模拟热重载第 2 次挂载并派发事件：菜单项绝不重复
    await plugin.onload();
    for (const evt of expectedSecondaryEvents) {
        assert.equal(plugin.eventBus.listeners.get(evt)?.size, 1, `热重载后 ${evt} 应只有 1 个监听`);
    }
    const addedItems = [];
    plugin.eventBus.emit("open-menu-link", {
        menu: {addItem: (item) => addedItems.push(item)},
        element: {getAttribute: () => "https://example.com", textContent: "示例链接"},
    });
    assert.equal(addedItems.length, 1, "热重载后触发 open-menu-link 只能添加 1 个菜单项");

    await plugin.onunload();
    for (const evt of [...expectedSecondaryEvents, "open-menu-content"]) {
        assert.equal(plugin.eventBus.listeners.get(evt)?.size ?? 0, 0, `二次 onunload 后 ${evt} 监听残留必须为 0`);
    }
});

test("P0-5 · onunload() 必须 await storageManager.flush() 保证防抖与在途状态写入全部落盘后才返回", async () => {
    const persisted = [];
    const plugin = createHostPlugin({
        saveData: async (key, value) => {
            await new Promise((r) => setTimeout(r, 35));
            persisted.push({key, value: structuredClone(value)});
            return {code: 0};
        },
    });
    await plugin.onload();

    // 1) 触发 persistSoon (400ms 防抖)：立即卸载时 flush() 必须取消定时器并等待异步 saveData 完成
    plugin.recordUsage("xlc-flush-item-01");
    assert.equal(persisted.length, 0);

    await plugin.onunload();
    assert.equal(persisted.length, 1, "onunload() 返回时防抖未落盘状态必须已完成写入");
    assert.equal(persisted[0].key, "state.json");
    assert.equal(persisted[0].value.usage["xlc-flush-item-01"].count, 1);

    // 2) 在途写入链路：已调用 saveStateNow 未 await 时立即 onunload，必须等该在途写入彻底完成才返回
    const plugin2 = createHostPlugin({
        saveData: async (key, value) => {
            await new Promise((r) => setTimeout(r, 40));
            persisted.push({key, value: structuredClone(value)});
            return {code: 0};
        },
    });
    await plugin2.onload();
    plugin2.state.favorites = ["xlc-inflight-fav"];
    plugin2.persistSidecar("state.json", plugin2.state, false);
    assert.equal(persisted.length, 1);

    await plugin2.onunload();
    assert.equal(persisted.length, 2, "onunload() 必须等待在途 saveStateNow 完成后才返回");
    assert.deepEqual(persisted[1].value.favorites, ["xlc-inflight-fav"]);
});

test("P0-extra · kernel-health.ts prefetchSourceHealth 使用真实 checkBlocksExist 更新 missingSources", async () => {
    const plugin = createHostPlugin();
    await plugin.onload();

    let notifiedChanges = 0;
    plugin.notifyExternalDataChange = () => { notifiedChanges++; };
    plugin.kernelClient = {
        request: async (endpoint, payload) => {
            assert.equal(endpoint, "checkBlocksExist");
            assert.deepEqual(new Set(payload.ids), new Set(["20261124110000-miss001", "20261124110000-doc0001"]));
            return {
                "20261124110000-miss001": false,
                "20261124110000-doc0001": true,
            };
        },
    };

    try {
        await prefetchSourceHealth(plugin, [{
            id: "xlc-1",
            blockId: "20261124110000-lib0001",
            libraryDocId: "20261124110000-doc0009",
            itemType: "text",
            title: "测试",
            alias: "",
            tags: [],
            category: "",
            summary: "",
            createdAt: 1,
            updatedAt: 1,
            sourceBlockId: "20261124110000-miss001",
            sourceDocId: "20261124110000-doc0001",
        }]);
        assert.equal(plugin.missingSources.has("20261124110000-miss001"), true);
        assert.equal(plugin.missingSources.has("20261124110000-doc0001"), false);
        assert.equal(notifiedChanges, 1);
    } finally {
        await plugin.onunload();
    }
});
