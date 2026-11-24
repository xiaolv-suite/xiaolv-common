"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const {dialog} = require("./.build/entry.cjs");
const {CommonSearchDialog} = dialog;

function loadCommandsWithStub() {
    const sourcePath = path.resolve(__dirname, "../src/service/commands.ts");
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.resolve(__dirname, "../src")},
        loader: {".scss": "empty"},
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan" ? require("./stub-siyuan.cjs") : originalRequire(id));
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports;
}

const {HostBridge} = loadCommandsWithStub();

test("R441 / 非模态选区追踪: 持久记录 lastActiveProtyle/lastSelectionRange 且忽略插件弹窗内选区", () => {
    const origWindow = global.window;
    const origDoc = global.document;
    try {
        const DOC_ID = "20261125000001-docaaaa";
        const para1Text = {nodeType: 3, isConnected: true};
        const para2Text = {nodeType: 3, isConnected: true};
        const makeNode = (opts) => ({
            ...opts,
            isConnected: true,
            closest(sel) {
                if (this._matches?.(sel)) return this;
                return this.parentElement ? this.parentElement.closest(sel) : null;
            },
            contains(node) {
                if (node === this) return true;
                return (this._children || []).some((c) => (typeof c.contains === "function" ? c.contains(node) : c === node));
            },
        });

        const protyleEl = makeNode({
            _matches: (s) => s.includes(".protyle") && !s.includes(".fn__none"),
        });
        const wysiwygEl = makeNode({
            parentElement: protyleEl,
            _matches: (s) => s.includes(".protyle-wysiwyg"),
        });
        const block1 = makeNode({
            parentElement: wysiwygEl,
            _matches: (s) => s.includes("[data-node-id]"),
        });
        const edit1 = makeNode({
            parentElement: block1,
            _children: [para1Text],
            focusCalled: 0,
            focus() { this.focusCalled += 1; },
            _matches: (s) => s.includes('[contenteditable="true"]'),
        });
        const block2 = makeNode({
            parentElement: wysiwygEl,
            _matches: (s) => s.includes("[data-node-id]"),
        });
        const edit2 = makeNode({
            parentElement: block2,
            _children: [para2Text],
            focusCalled: 0,
            focus() { this.focusCalled += 1; },
            _matches: (s) => s.includes('[contenteditable="true"]'),
        });
        block1._children = [edit1];
        block2._children = [edit2];
        wysiwygEl._children = [block1, block2];
        protyleEl._children = [wysiwygEl];

        para1Text.parentElement = edit1;
        para2Text.parentElement = edit2;

        const searchInput = makeNode({
            _matches: (s) => s.includes(".xlc-dialog"),
        });

        let currentRange = null;
        const appliedRanges = [];
        const selectionObj = {
            get rangeCount() { return currentRange ? 1 : 0; },
            getRangeAt() { return currentRange; },
            removeAllRanges() { appliedRanges.length = 0; },
            addRange(r) { appliedRanges.push(r); currentRange = r; },
        };

        const makeRange = (node, label) => ({
            label,
            startContainer: node,
            commonAncestorContainer: node,
            cloneRange() { return makeRange(node, label); },
        });

        const listeners = new Map();
        global.document = {
            addEventListener(ev, fn) { listeners.set(ev, fn); },
            removeEventListener(ev) { listeners.delete(ev); },
        };
        global.window = {
            getSelection: () => selectionObj,
        };

        const insertedCalls = [];
        const editor = {
            protyle: {
                block: {rootID: DOC_ID},
                disabled: false,
                element: protyleEl,
                wysiwyg: {element: wysiwygEl},
                toolbar: {range: null},
                insert(md) { insertedCalls.push({md, range: selectionObj.getRangeAt(0)?.label}); },
            },
        };

        const host = new HostBridge({}, {});
        host.recordActiveEditor(editor);
        const stop = host.startSelectionTracking();
        assert.ok(listeners.has("selectionchange"), "必须注册 selectionchange 监听器");

        // 1. 用户在编辑器第 1 段放光标
        currentRange = makeRange(para1Text, "para-1");
        assert.equal(host.recordSelectionFromDOM(), true);
        const seqAfterP1 = host.getSelectionSeq();
        assert.equal(host.getLastSelectionInfo().hasRange, true);
        assert.equal(host.getLastSelectionInfo().docId, DOC_ID);

        // 2. 用户点击右侧窄浮窗搜索框（焦点/选区进入 .xlc-dialog）— 不得覆盖第 1 段光标
        currentRange = makeRange(searchInput, "search-input");
        assert.equal(host.recordSelectionFromDOM(), false);
        assert.equal(host.getSelectionSeq(), seqAfterP1, "点击插件弹窗不得改变 selectionSeq");

        // 3. 用户在左侧编辑器改点第 2 段 — 追踪必须同步更新为第 2 段
        currentRange = makeRange(para2Text, "para-2");
        assert.equal(host.recordSelectionFromDOM(), true);
        assert.ok(host.getSelectionSeq() > seqAfterP1, "点击编辑器第 2 段必须递增 selectionSeq");

        // 4. 焦点再次回到窄浮窗按钮，然后执行捕获与插入 — 必须精准插回第 2 段！
        currentRange = makeRange(searchInput, "insert-btn");
        const snap = host.captureInsertTarget();
        assert.equal(snap.docId, DOC_ID);
        const ok = host.insertMarkdown("测试插入正文", snap);
        assert.equal(ok, true);
        assert.equal(edit2.focusCalled, 1, "插入前必须聚焦目标段落可编辑节点");
        assert.deepEqual(insertedCalls, [{md: "测试插入正文", range: "para-2"}]);

        stop();
        assert.equal(listeners.size, 0, "stopSelectionTracking 必须完整清理所有事件监听");
    } finally {
        global.window = origWindow;
        global.document = origDoc;
    }
});

test("R441 / 非模态弹窗类与 Electron 置顶生命周期契约", () => {
    const origDoc = global.document;
    const origWin = global.window;
    try {
        const alwaysOnTopCalls = [];
        const docClasses = new Set();
        const containerClasses = new Set();

        const makeClassList = (set) => ({
            add: (...cls) => cls.forEach((c) => set.add(c)),
            remove: (...cls) => cls.forEach((c) => set.delete(c)),
            toggle: (c, force) => {
                const next = force === undefined ? !set.has(c) : Boolean(force);
                if (next) set.add(c);
                else set.delete(c);
                return next;
            },
            contains: (c) => set.has(c),
        });

        const containerEl = {
            classList: makeClassList(containerClasses),
            style: {},
            querySelector: () => null,
            querySelectorAll: () => [],
        };
        const dialogWrap = {
            classList: makeClassList(docClasses),
            parentElement: {tagName: "BODY"},
            querySelector: (sel) => (sel === ".b3-dialog__container" ? containerEl : null),
            querySelectorAll: () => [],
        };

        global.document = {
            activeElement: null,
            body: {classList: makeClassList(new Set())},
            documentElement: {classList: makeClassList(new Set())},
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: (tag) => ({
                tagName: tag.toUpperCase(),
                style: {},
                dataset: {},
                children: [],
                classList: makeClassList(new Set()),
                setAttribute: () => {},
                getAttribute: () => null,
                addEventListener: () => {},
                removeEventListener: () => {},
                appendChild: () => {},
                replaceChildren: () => {},
                querySelector: () => null,
                querySelectorAll: () => [],
                closest: () => null,
                remove: () => {},
            }),
        };
        global.window = {innerWidth: 1280, innerHeight: 800};

        const dlg = new CommonSearchDialog({
            t: (k) => k,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            getSort: () => "manual",
            setSort: () => {},
            getTags: async () => [],
            getCategories: async () => [],
            getUsage: () => ({}),
            search: async () => ({entries: [], truncated: false, total: 0}),
            searchDocs: async () => [],
            insertToDoc: async () => true,
            duplicateItem: async () => {},
            saveTransformed: async () => {},
            preview: async () => "",
            runAction: async () => ({ok: true, message: "ok"}),
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            openSource: async () => ({ok: true, message: "ok"}),
            editItem: async () => {},
            deleteItem: async () => {},
            toggleFavorite: () => false,
            isFavorite: () => false,
            insertRaw: async () => true,
            copyText: async () => true,
            openSetup: () => {},
            providerSearch: async () => [],
            insertProviderPayload: async () => true,
            copyProviderPayload: async () => true,
            newItem: () => {},
            aiSemantic: async () => ({ok: false, message: "off"}),
            aiTransform: async () => ({ok: false, message: "off"}),
            listCustomTransforms: () => [],
            aiTransformCustom: async () => ({ok: false, message: "off"}),
            aiEnabled: () => false,
            promptVariables: () => false,
            isSourceMissing: () => false,
            close: () => {},
            isMobile: () => false,
            setAlwaysOnTop: (flag) => {
                alwaysOnTopCalls.push(flag);
                return true;
            },
        });

        dlg["dialog"] = {element: dialogWrap, destroy: () => {}};
        assert.equal(dlg.isNonModalMode(), false);

        // 开启窄模式：必须打通非模态穿透类
        dlg.toggleMiniMode();
        assert.equal(dlg.isNonModalMode(), true);
        assert.equal(docClasses.has("xlc-dialog-mask--passthrough"), true);
        assert.equal(docClasses.has("xlc-dialog--mini"), true);

        // 开启独立置顶：必须调用 setAlwaysOnTop(true) 并标记 xlc-dialog--pinned
        dlg.togglePinWindow();
        assert.equal(docClasses.has("xlc-dialog--pinned"), true);
        assert.equal(containerClasses.has("xlc-dialog--pinned"), true);
        assert.deepEqual(alwaysOnTopCalls, [true]);

        // 销毁弹窗时必须复位 alwaysOnTop(false)
        dlg.destroy();
        assert.deepEqual(alwaysOnTopCalls, [true, false]);
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

test("R441 / SCSS 样式契约: 窄模式零虚化遮罩与行内操作栏流式不重叠排版", () => {
    const sovereignScss = fs.readFileSync(path.resolve(__dirname, "../src/styles/_sovereign.scss"), "utf8");
    const indexScss = fs.readFileSync(path.resolve(__dirname, "../src/styles/index.scss"), "utf8");

    // 1. _sovereign.scss 必须对非模态/窄模式/置顶态放行，取消 backdrop-filter 与 scrim 遮罩
    assert.match(
        sovereignScss,
        /\.b3-dialog\.xlc-dialog-mask--passthrough[\s\S]*?-webkit-backdrop-filter:\s*none\s*!important/,
        "_sovereign.scss 必须在 passthrough 态显式关闭 -webkit-backdrop-filter"
    );
    assert.match(
        sovereignScss,
        /\.b3-dialog\.xlc-dialog--mini[\s\S]*?pointer-events:\s*none\s*!important/,
        "_sovereign.scss 必须在窄模式下允许底层指针穿透"
    );
    assert.match(
        sovereignScss,
        /\.b3-dialog__scrim\s*\{[\s\S]*?display:\s*none\s*!important/,
        "_sovereign.scss 必须在非模态下隐藏 .b3-dialog__scrim"
    );

    // 2. index.scss 窄模式操作栏必须采用流式换行排版（position: static），不得绝对定位压住 #标签，也不得保留 padding-right: 130px 假预留
    const miniBlock = indexScss.slice(indexScss.indexOf(".xlc-dialog.xlc-dialog--mini"));
    assert.match(
        miniBlock,
        /\.xlc-row-action-wrap\s*\{[\s\S]*?position:\s*static\s*!important/,
        "窄模式操作栏必须改为流式排版 (position: static)，严禁绝对定位覆盖 #标签"
    );
    assert.match(
        miniBlock,
        /\.xlc-row-action-wrap\s*\{[\s\S]*?max-width:\s*100%\s*!important/,
        "窄模式操作栏不得被 140px max-width 裁切右侧按钮"
    );
    assert.equal(
        miniBlock.includes("padding-right: 130px"),
        false,
        "不得保留硬编码 padding-right: 130px 挤压 #标签"
    );
});
