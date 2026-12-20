"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");
const sass = require("sass");

const ROOT = path.resolve(__dirname, "..");
const {csvTsvImport} = require("./.build/entry.cjs");
const zhI18n = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8"));
const tZh = (key, ...args) => {
    let text = zhI18n[key] ?? key;
    for (const arg of args) text = text.replace("%s", arg);
    return text;
};

function installDom(t) {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const prevElement = globalThis.Element;
    const prevHTMLElement = globalThis.HTMLElement;
    const prevHTMLButtonElement = globalThis.HTMLButtonElement;
    const prevHTMLInputElement = globalThis.HTMLInputElement;
    const prevEvent = globalThis.Event;
    const prevMouseEvent = globalThis.MouseEvent;
    const prevKeyboardEvent = globalThis.KeyboardEvent;

    function makeNode(tag = "div") {
        const attrs = new Map();
        const listeners = new Map();
        const listenerAddCount = new Map();
        const children = [];
        const cls = new Set();
        let _className = "";
        let _innerHTML = "";
        const syncClassSet = (val) => {
            cls.clear();
            for (const token of String(val || "").split(/\s+/).filter(Boolean)) cls.add(token);
        };
        const matchSingle = (node, sel) => {
            if (!node || typeof node !== "object") return false;
            const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (mAttr) {
                const attrKey = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                return node.dataset?.[attrKey] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
            }
            const mBareAttr = sel.match(/^\[([^=\]]+)\]$/);
            if (mBareAttr) {
                const attrKey = mBareAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                return node.dataset?.[attrKey] !== undefined || node.getAttribute?.(mBareAttr[1]) !== null;
            }
            if (sel.startsWith("#")) return node.id === sel.slice(1);
            if (sel.startsWith(".")) {
                const parts = sel.slice(1).split(".");
                const nodeClasses = String(node.className || "").split(/\s+/);
                return parts.every((p) => nodeClasses.includes(p) || node.classList?.contains(p));
            }
            return String(node.tagName || "").toLowerCase() === sel.toLowerCase();
        };

        const el = {
            tagName: tag.toUpperCase(),
            id: "",
            children,
            style: {
                setProperty(k, v) { this[k] = v; },
                removeProperty(k) { delete this[k]; },
            },
            dataset: {},
            hidden: false,
            disabled: false,
            checked: false,
            selected: false,
            isConnected: true,
            textContent: "",
            placeholder: "",
            title: "",
            value: "",
            parentElement: null,
            get parentNode() { return el.parentElement; },
            get firstChild() { return children[0] ?? null; },
            get childElementCount() { return children.length; },
            get className() { return _className; },
            set className(val) {
                _className = String(val || "");
                syncClassSet(_className);
            },
            get innerHTML() { return _innerHTML; },
            set innerHTML(val) {
                _innerHTML = String(val || "");
                for (const c of children) c.parentElement = null;
                children.length = 0;
                if (_innerHTML.includes("xlc-btn-confirm")) {
                    const toolbar = makeNode("div");
                    toolbar.className = "b3-dialog__action xlc-sync-diff-actions";
                    const cancelBtn = makeNode("button");
                    cancelBtn.className = "b3-button b3-button--cancel";
                    const confirmBtn = makeNode("button");
                    confirmBtn.className = "b3-button xlc-btn-confirm";
                    toolbar.append(cancelBtn, confirmBtn);
                    el.appendChild(toolbar);
                }
            },
            classList: {
                add: (...c) => { c.forEach((x) => cls.add(x)); _className = Array.from(cls).join(" "); },
                remove: (...c) => { c.forEach((x) => cls.delete(x)); _className = Array.from(cls).join(" "); },
                toggle: (c, f) => {
                    const on = f === undefined ? !cls.has(c) : Boolean(f);
                    if (on) cls.add(c); else cls.delete(c);
                    _className = Array.from(cls).join(" ");
                    return on;
                },
                contains: (c) => cls.has(c),
            },
            setAttribute: (k, v) => { if (k === "id") el.id = String(v); attrs.set(k, String(v)); },
            getAttribute: (k) => (k === "id" && el.id ? el.id : attrs.get(k) ?? null),
            removeAttribute: (k) => attrs.delete(k),
            addEventListener: (ev, fn) => {
                if (!listeners.has(ev)) listeners.set(ev, []);
                listeners.get(ev).push(fn);
                listenerAddCount.set(ev, (listenerAddCount.get(ev) || 0) + 1);
            },
            removeEventListener: (ev, fn) => {
                const arr = listeners.get(ev);
                if (!arr) return;
                const idx = arr.indexOf(fn);
                if (idx >= 0) arr.splice(idx, 1);
            },
            getListenerCount: (ev) => (listeners.get(ev) || []).length,
            getListenerAddCount: (ev) => listenerAddCount.get(ev) || 0,
            dispatchEvent: (ev) => {
                let stopped = false;
                const eventObj = typeof ev === "string"
                    ? {type: ev, target: el, preventDefault: () => {}, stopPropagation: () => { stopped = true; }}
                    : ev;
                if (eventObj && !eventObj.target) eventObj.target = el;
                const origStop = eventObj.stopPropagation?.bind(eventObj);
                eventObj.stopPropagation = () => { stopped = true; origStop?.(); };
                let cur = el;
                while (cur && !stopped) {
                    const curListeners = cur._getListeners ? cur._getListeners(eventObj.type) : [];
                    for (const fn of [...curListeners]) {
                        fn(eventObj);
                    }
                    cur = cur.parentElement;
                }
                return true;
            },
            _getListeners: (type) => listeners.get(type) || [],
            click: () => el.dispatchEvent({type: "click", target: el, stopPropagation: () => {}, preventDefault: () => {}}),
            appendChild: (c) => {
                if (c && typeof c === "object") {
                    if (c.parentElement && c.parentElement !== el) c.remove?.();
                    children.push(c);
                    c.parentElement = el;
                }
                return c;
            },
            append: (...items) => { for (const it of items) el.appendChild(it); },
            insertBefore: (c, ref) => {
                if (!c || typeof c !== "object") return c;
                const idx = ref ? children.indexOf(ref) : -1;
                if (idx >= 0) children.splice(idx, 0, c);
                else children.push(c);
                c.parentElement = el;
                return c;
            },
            replaceWith: (next) => {
                const p = el.parentElement;
                if (!p) return;
                const idx = p.children.indexOf(el);
                if (idx >= 0) {
                    p.children.splice(idx, 1, next);
                    next.parentElement = p;
                    el.parentElement = null;
                }
            },
            replaceChildren: (...items) => {
                for (const c of children) c.parentElement = null;
                children.length = 0;
                for (const it of items) el.appendChild(it);
            },
            remove: () => {
                if (el.parentElement) {
                    const idx = el.parentElement.children.indexOf(el);
                    if (idx >= 0) el.parentElement.children.splice(idx, 1);
                    el.parentElement = null;
                }
                el.isConnected = false;
            },
            focus: () => { doc.activeElement = el; },
            select: () => {},
            matches: () => false,
            closest: (sel) => {
                let cur = el;
                while (cur) {
                    const parts = sel.split(",").map((s) => s.trim());
                    if (parts.some((p) => matchSingle(cur, p))) return cur;
                    cur = cur.parentElement;
                }
                return null;
            },
            contains: (other) => {
                let cur = other;
                while (cur) {
                    if (cur === el) return true;
                    cur = cur.parentElement;
                }
                return false;
            },
            querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
            querySelectorAll: (sel) => {
                const res = [];
                const parts = sel.split(",").map((s) => s.trim());
                const walk = (node) => {
                    for (const c of node.children || []) {
                        if (parts.some((p) => matchSingle(c, p))) res.push(c);
                        walk(c);
                    }
                };
                walk(el);
                return res;
            },
            getBoundingClientRect: () => ({left: 100, top: 100, right: 400, bottom: 200, width: 300, height: 100}),
            scrollIntoView: () => {},
        };
        return el;
    }

    const body = makeNode("body");
    const docEl = makeNode("html");
    const windowListeners = new Map();
    const doc = {
        body,
        documentElement: docEl,
        activeElement: null,
        createElement: (tag) => makeNode(tag),
        createTextNode: (text) => ({nodeType: 3, textContent: String(text)}),
        createElementNS: (_ns, tag) => makeNode(tag),
        querySelector: (sel) => body.querySelector(sel),
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        addEventListener: (ev, fn) => body.addEventListener(ev, fn),
        removeEventListener: (ev, fn) => body.removeEventListener(ev, fn),
        getElementById: (id) => body.querySelector(`#${id}`),
    };
    const win = {
        innerWidth: 1280,
        innerHeight: 720,
        isSecureContext: false,
        addEventListener: (ev, fn, capture) => {
            const key = `${ev}:${capture ? "cap" : "bub"}`;
            if (!windowListeners.has(key)) windowListeners.set(key, []);
            windowListeners.get(key).push(fn);
        },
        removeEventListener: (ev, fn, capture) => {
            const key = `${ev}:${capture ? "cap" : "bub"}`;
            const arr = windowListeners.get(key);
            if (!arr) return;
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            for (const key of [`${ev.type}:cap`, `${ev.type}:bub`]) {
                for (const fn of [...(windowListeners.get(key) || [])]) {
                    fn(ev);
                }
            }
            return true;
        },
        setTimeout,
        clearTimeout,
    };

    class DummyNode {}
    class DummyButton extends DummyNode {}
    class DummyInput extends DummyNode {}
    globalThis.window = win;
    globalThis.document = doc;
    Object.defineProperty(globalThis, "navigator", {
        value: {clipboard: {readText: async () => ""}},
        configurable: true,
        writable: true,
    });
    globalThis.Element = DummyNode;
    globalThis.HTMLElement = DummyNode;
    globalThis.HTMLButtonElement = DummyButton;
    globalThis.HTMLInputElement = DummyInput;
    globalThis.Event = class { constructor(type, opts = {}) { this.type = type; Object.assign(this, opts); } preventDefault() {} stopPropagation() {} };
    globalThis.MouseEvent = class extends globalThis.Event {};
    globalThis.KeyboardEvent = class extends globalThis.Event {};

    t.after(() => {
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
        if (prevNavigatorDesc) Object.defineProperty(globalThis, "navigator", prevNavigatorDesc);
        else delete globalThis.navigator;
        globalThis.Element = prevElement;
        globalThis.HTMLElement = prevHTMLElement;
        globalThis.HTMLButtonElement = prevHTMLButtonElement;
        globalThis.HTMLInputElement = prevHTMLInputElement;
        globalThis.Event = prevEvent;
        globalThis.MouseEvent = prevMouseEvent;
        globalThis.KeyboardEvent = prevKeyboardEvent;
    });

    return {doc, win, makeNode};
}

function loadTsModule(relPath, doc) {
    const sourcePath = path.join(ROOT, relPath);
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        write: false,
        platform: "node",
        format: "cjs",
        external: ["siyuan"],
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const origReq = shim.require.bind(shim);
    class MockDialog {
        constructor(opts = {}) {
            this._opts = opts;
            this.destroyed = false;
            const el = doc.createElement("div");
            el.className = "b3-dialog";
            const container = doc.createElement("div");
            container.className = "b3-dialog__container";
            const header = doc.createElement("div");
            header.className = "b3-dialog__header";
            const title = doc.createElement("div");
            title.className = "b3-dialog__title";
            header.appendChild(title);
            const body = doc.createElement("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            el.appendChild(container);
            doc.body.appendChild(el);
            this.element = el;
            MockDialog.instances.push(this);
        }
        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.element.remove();
            this._opts.destroyCallback?.();
        }
    }
    MockDialog.instances = [];
    shim.require = (id) => {
        if (id === "siyuan") {
            return {
                ...require("./stub-siyuan.cjs"),
                Dialog: MockDialog,
                confirm: () => {},
                showMessage: () => {},
                openTab: () => {},
                fetchSyncPost: async () => ({code: 0, data: null}),
            };
        }
        return origReq(id);
    };
    shim._compile(built.outputFiles[0].text, sourcePath);
    return {exports: shim.exports, MockDialog};
}

function makeBaseDialogDeps(overrides = {}) {
    return {
        t: tZh,
        notify: () => {},
        search: async () => ({entries: [], truncated: false, total: 0}),
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => ["tag1"],
        getCategories: async () => ["work"],
        preview: async () => "",
        runAction: async () => ({ok: true, message: "ok"}),
        runActionWithFills: async () => ({ok: true, message: "ok"}),
        openSource: async () => ({ok: true, message: "ok"}),
        editItem: async () => {},
        deleteItem: async () => {},
        toggleFavorite: () => false,
        isFavorite: () => false,
        isSourceMissing: () => false,
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => "frequent",
        setSort: () => {},
        promptVariables: () => false,
        newItem: () => {},
        insertRaw: async () => true,
        copyText: async () => true,
        insertProviderPayload: async () => true,
        copyProviderPayload: async () => true,
        providerSearch: async () => [],
        openSetup: () => {},
        close: () => {},
        isMobile: () => false,
        aiEnabled: () => false,
        aiSemantic: async () => ({ok: false, message: "off"}),
        aiTransform: async () => ({ok: false, message: "off"}),
        aiTransformCustom: async () => ({ok: false, message: "off"}),
        listCustomTransforms: () => [],
        getUsage: () => ({}),
        ...overrides,
    };
}

test("R445-P0-1: 剪贴板/全域结果按 Alt+Shift+1..9 / Shift+1..9 精准复制目标第 N 项且不再回退 activeIndex=0", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    const copiedPayloads = [];
    const runActionCalls = [];
    const clipHistory = [
        {text: "CLIP_ITEM_00", copiedAt: 3000},
        {text: "CLIP_ITEM_01", copiedAt: 2000},
        {text: "CLIP_ITEM_02", copiedAt: 1000},
    ];

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        initialScope: "clipboard",
        getClipboardHistory: () => clipHistory,
        copyProviderPayload: async (payload) => {
            copiedPayloads.push(payload);
            return true;
        },
        runAction: async (id, mode) => {
            runActionCalls.push({id, mode});
            return {ok: true, message: "ok"};
        },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    assert.ok(input);
    // 焦点在搜索框，activeIndex 默认停在第 1 条，按 Alt+Shift+2 应精准复制第 2 条 CLIP_ITEM_01
    doc.activeElement = input;
    await dlg.onKeydown({
        key: "2",
        code: "Digit2",
        altKey: true,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        repeat: false,
        target: input,
        preventDefault: () => {},
        stopPropagation: () => {},
    });

    assert.deepEqual(copiedPayloads, ["CLIP_ITEM_01"], "Alt+Shift+2 必须复制第 2 条剪贴板记录");
    assert.equal(runActionCalls.length, 0, "剪贴板条目不应落入忽略 itemId 的 runAction 回退");
    assert.equal(dlg.getEntryById(dlg.results[1].id)?.content, "CLIP_ITEM_01");

    // 迷你模式下失焦按 Shift+3 应精准复制第 3 条 CLIP_ITEM_02
    dlg.toggleMiniMode();
    doc.activeElement = dlg.listEl;
    await dlg.onKeydown({
        key: "3",
        code: "Digit3",
        altKey: false,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        repeat: false,
        target: dlg.listEl,
        preventDefault: () => {},
        stopPropagation: () => {},
    });
    assert.deepEqual(copiedPayloads, ["CLIP_ITEM_01", "CLIP_ITEM_02"], "迷你模式 Shift+3 必须复制第 3 条");
    dlg.destroy();
});

test("R445-P0-2: 次级弹窗 (Sanitizer / Pinboard / ShareCard / ConfirmDelete) 接入 lvSurfaceStack，Esc 仅关顶层不穿透父窗", (t) => {
    const {doc, win} = installDom(t);
    const {exports: kit} = loadTsModule("src/libs/lv-notice-kit.ts", doc);
    const disposeKitRuntime = kit.installLvNoticeRuntime("test-r445");
    t.after(() => disposeKitRuntime());
    const {exports: sanitizerMod} = loadTsModule("src/ui/export-sanitizer-modal.ts", doc);
    const {exports: pinboardMod} = loadTsModule("src/ui/pinboard.ts", doc);
    const {exports: shareCardMod} = loadTsModule("src/ui/share-card.ts", doc);
    const {exports: dialogDomMod} = loadTsModule("src/ui/dialog-dom.ts", doc);

    let parentDismissed = 0;
    const unregParent = kit.lvSurfaceStack.push({
        id: "xlc-test-parent",
        type: "dialog",
        dismiss: () => {
            parentDismissed++;
            return true;
        },
    });
    t.after(() => unregParent());

    const dispatchEsc = () => {
        win.dispatchEvent({
            type: "keydown",
            key: "Escape",
            isComposing: false,
            keyCode: 27,
            preventDefault: () => {},
            stopPropagation: () => {},
        });
    };

    const sanDlg = sanitizerMod.openSanitizerOptionsDialog({});
    assert.ok(sanDlg && !sanDlg.destroyed);
    dispatchEsc();
    assert.equal(sanDlg.destroyed, true, "Esc 必须关闭脱敏选项次级弹窗");
    assert.equal(parentDismissed, 0, "Esc 不得穿透关闭父弹窗 (Sanitizer)");

    const pinDlg = pinboardMod.openPinboardDialog({t: tZh, copyText: async () => true}, "拼板", [{id: "1", title: "A", content: "aaa"}]);
    assert.ok(!pinDlg.destroyed);
    dispatchEsc();
    assert.equal(pinDlg.destroyed, true, "Esc 必须关闭 Pinboard 次级弹窗");
    assert.equal(parentDismissed, 0, "Esc 不得穿透关闭父弹窗 (Pinboard)");

    const shareDlg = shareCardMod.openShareCardDialog({t: tZh, copyText: async () => true}, {id: "1", title: "A", itemType: "text"}, "xlc://test");
    assert.ok(!shareDlg.destroyed);
    dispatchEsc();
    assert.equal(shareDlg.destroyed, true, "Esc 必须关闭 ShareCard 次级弹窗");
    assert.equal(parentDismissed, 0, "Esc 不得穿透关闭父弹窗 (ShareCard)");

    let deleted = false;
    dialogDomMod.confirmDelete(tZh, "测试条目", () => { deleted = true; });
    dispatchEsc();
    assert.equal(deleted, false, "Esc 取消删除确认弹窗不得误触发删除");
    assert.equal(parentDismissed, 0, "Esc 不得穿透关闭父弹窗 (confirmDelete)");
});

test("R445-P1-3: 「当前文档智能推荐」行携带真实结果下标且点击触发插入/执行不再静默无反应", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    const acted = [];
    const entries = [
        {id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-lib0000", itemType: "text", title: "发票抬头", alias: "", category: "财务", tags: ["发票"], summary: "发票信息", createdAt: 1, updatedAt: 1},
        {id: "i2", blockId: "20261127000002-bbbbbbb", libraryDocId: "20261127000000-lib0000", itemType: "text", title: "日常问候", alias: "", category: "客服", tags: [], summary: "你好", createdAt: 1, updatedAt: 1},
    ];

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        getSort: () => "title",
        search: async () => ({entries, truncated: false, total: entries.length}),
        getDocumentContext: () => ({title: "财务发票报销单", hPath: "/财务/发票", tags: ["发票"]}),
        runAction: async (id, mode) => {
            acted.push({id, mode});
            return {ok: true, message: "ok"};
        },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const recRow = dlg.listEl.querySelector(".xlc-row--recommend");
    assert.ok(recRow, "应当渲染当前文档智能推荐行");
    assert.notEqual(recRow.dataset.xlcIndex, "-1", "推荐行不得再写入 data-xlc-index='-1'");
    assert.equal(recRow.dataset.xlcItemId, "i1");

    recRow.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(acted.length, 1, "点击推荐行必须触发主动作，不再静默返回");
    assert.equal(acted[0].id, "i1");
    dlg.destroy();
});

test("R445-P1-4: SyncDiffModal 点击确认先 await performApply() 再销毁且不误触发 onCancel", async (t) => {
    const {doc} = installDom(t);
    const {exports: {openSyncDiffModal}, MockDialog} = loadTsModule("src/ui/sync-diff-modal.ts", doc);
    const {syncDiff} = require("./.build/entry.cjs");

    const local = [{id: "1", title: "A", kramdown: "old", itemType: "text", tags: [], category: "c", createdAt: 1, updatedAt: 1}];
    const remote = [{id: "1", title: "A", kramdown: "new", itemType: "text", tags: [], category: "c", createdAt: 1, updatedAt: 2000}];
    const report = syncDiff.diffLibraries(local, remote);

    let destroyedDuringApply = null;
    let cancelCalls = 0;
    let resolveApply;
    const applyGate = new Promise((r) => { resolveApply = r; });

    openSyncDiffModal({
        report,
        localEntries: local,
        onConfirm: async () => {
            const dlg = MockDialog.instances[MockDialog.instances.length - 1];
            destroyedDuringApply = dlg.destroyed;
            await applyGate;
        },
        onCancel: () => {
            cancelCalls++;
        },
    });

    const dlg = MockDialog.instances[MockDialog.instances.length - 1];
    const confirmBtn = dlg.element.querySelector(".xlc-btn-confirm");
    assert.ok(confirmBtn);
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(destroyedDuringApply, false, "异步写入尚未完成前绝不能先销毁弹窗");
    assert.equal(dlg.destroyed, false, "等待异步落库期间弹窗应保持开启");

    resolveApply();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(dlg.destroyed, true, "写入完成后应关闭弹窗");
    assert.equal(cancelCalls, 0, "确认合并关闭后绝不能误触发 onCancel");
});

test("R445-P1-5: 迷你悬浮预览气泡补齐 xlc-gm-surface 与 tokens-r187.scss $roots 作用域", () => {
    const dialogTs = fs.readFileSync(path.join(ROOT, "src", "ui", "dialog.ts"), "utf8");
    const tokensScss = fs.readFileSync(path.join(ROOT, "src", "styles", "tokens-r187.scss"), "utf8");
    assert.ok(dialogTs.includes('popover.className = "xlc-mini-preview-popover xlc-gm-surface";'));
    assert.match(tokensScss, /\$roots:[^\n]*\.xlc-mini-preview-popover/);
    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss")).css;
    assert.ok(compiled.includes(".xlc-mini-preview-popover"), "编译后 CSS 必须包含 .xlc-mini-preview-popover");
});

test("R445-P1-6: Alt+P 固定窗口取消 350ms 自动关闭，historyBar/quickPillsHost 不重复绑 keydown", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        getRecentQueries: () => ["发票", "问候"],
        search: async () => ({
            entries: [{id: "i1", blockId: "", libraryDocId: "", itemType: "text", title: "测试", alias: "", category: "", tags: ["t1"], summary: "body", createdAt: 1, updatedAt: 1}],
            truncated: false,
            total: 1,
        }),
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const historyBar = dlg.dialog.element.querySelector(".xlc-search-history-bar");
    const quickPillsHost = dlg.dialog.element.querySelector(".xlc-quick-filter-pills");
    assert.ok(historyBar && quickPillsHost);
    assert.equal(historyBar.getListenerAddCount("keydown"), 1, "historyBar 仅应绑定一次 keydown");
    assert.equal(quickPillsHost.getListenerAddCount("keydown"), 1, "quickPillsHost 仅应绑定一次 keydown");

    await dlg.refresh();
    await dlg.refresh();
    assert.equal(historyBar.getListenerAddCount("keydown"), 1, "多次刷新后 historyBar 不得重复绑定 keydown");
    assert.equal(quickPillsHost.getListenerAddCount("keydown"), 1, "多次刷新后 quickPillsHost 不得重复绑定 keydown");

    // 触发 Alt+C（排期 350ms 自动关闭）后立刻按 Alt+P 固定窗口，窗口不得被定时关闭
    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    await dlg.onKeydown({
        key: "c",
        altKey: true,
        shiftKey: false,
        ctrlKey: false,
        metaKey: false,
        repeat: false,
        target: input,
        preventDefault: () => {},
        stopPropagation: () => {},
    });
    dlg.togglePinWindow();
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(dlg.dialog !== null, "350ms 内按 Alt+P 固定后，定时器不得误销毁窗口");
    dlg.destroy();
});

test("R445-P1-7: 剪贴板稳定 FNV-1a ID 不随筛选下标串位，且屏蔽库专属快捷键", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    let clipHistory = [
        {text: "alpha-clip-payload", copiedAt: 2000},
        {text: "beta-clip-payload", copiedAt: 1000},
    ];
    let dupCalls = 0;
    let delCalls = 0;
    let favCalls = 0;
    let quickEditCalls = 0;

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        initialScope: "clipboard",
        getClipboardHistory: () => clipHistory,
        duplicateItem: async () => { dupCalls++; },
        deleteItem: async () => { delCalls++; },
        toggleFavorite: () => { favCalls++; return true; },
        quickEditBlock: async () => { quickEditCalls++; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const betaIdBefore = dlg.results[1].id;
    assert.ok(betaIdBefore.startsWith("xlc-clip-") && betaIdBefore !== "xlc-clip-1", "剪贴板 ID 必须为内容稳定哈希而非下标");

    // 新增一条记录导致下标后移，beta 的哈希 ID 必须保持完全不变
    clipHistory = [{text: "gamma-newest", copiedAt: 3000}, ...clipHistory];
    await dlg.refresh();
    const betaEntry = dlg.results.find((r) => r.content === "beta-clip-payload");
    assert.equal(betaEntry?.id, betaIdBefore, "剪贴板新增记录后同文本条目 ID 必须稳定不变");

    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    for (const ev of [
        {key: "d", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false},
        {key: "Delete", ctrlKey: false, altKey: true, shiftKey: false, metaKey: false},
        {key: "f", ctrlKey: false, altKey: true, shiftKey: false, metaKey: false},
        {key: "e", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false},
    ]) {
        await dlg.onKeydown({...ev, repeat: false, target: input, preventDefault: () => {}, stopPropagation: () => {}});
    }
    assert.equal(dupCalls, 0, "剪贴板条目不得触发 duplicateItem");
    assert.equal(delCalls, 0, "剪贴板条目不得触发 deleteItem");
    assert.equal(favCalls, 0, "剪贴板条目不得写入持久化 state.favorites");
    assert.equal(quickEditCalls, 0, "剪贴板条目不得调用 quickEditBlock");
    dlg.destroy();
});

test("R445-P2-8: 5 处边界修复（CSV 全文哈希 / miniPosition 视口钳位 / 浮窗清理 / Launchpad 清理与 registerHostApi / 导入策略卡恢复）", async (t) => {
    // 1. CSV/TSV 逻辑 ID 对前 60 字相同但尾部不同的正文产生不同 ID
    const sharedPrefix = "A".repeat(70);
    const csv = `标题,内容,分类\n同头条目,${sharedPrefix}-TAIL-ONE,工作\n同头条目,${sharedPrefix}-TAIL-TWO,工作`;
    const parsed = csvTsvImport.parseCsvTsvItems(csv, ",", 1700000000000);
    assert.equal(parsed.items.length, 2);
    assert.notEqual(parsed.items[0].id, parsed.items[1].id, "前 60 字相同而尾部不同的条目必须生成不同逻辑 ID");

    // 2. applyMiniMode 恢复越界 miniPosition 钳位至当前视口内，且 destroy() 关闭浮窗
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        miniMode: true,
        miniPosition: {x: 4000, y: 3000},
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 20));
    const container = dlg.dialog.element.querySelector(".b3-dialog__container");
    const leftPx = parseInt(container.style.left, 10);
    const topPx = parseInt(container.style.top, 10);
    assert.ok(leftPx >= 0 && leftPx <= 1280 - 520, `越界 X 应钳位至视口内，实际 left=${leftPx}`);
    assert.ok(topPx >= 0 && topPx <= 720 - 580, `越界 Y 应钳位至视口内，实际 top=${topPx}`);

    let floatClosed = false;
    dlg.desktopFloatHandle = {
        update: () => {},
        focus: () => {},
        close: () => { floatClosed = true; },
        isOpen: () => true,
    };
    dlg.destroy();
    assert.equal(floatClosed, true, "父搜索弹窗 destroy() 必须同步关闭独立悬浮窗");

    // 3. syncLaunchpadRegistry 重注前先调旧 cleaner 且注册 registerHostApi
    const {exports: {DockAndSlashService}} = loadTsModule("src/service/dock-and-slash.ts", doc);
    let oldCleanerCalled = 0;
    const mockPlugin = {
        launchpadCleaner: () => { oldCleanerCalled++; },
        library: {getIndex: () => ({items: new Map()})},
        topBarElement: null,
        openCommonPanel: () => {},
        handleQuickAction: () => {},
        i18nFn: () => tZh,
        app: {appId: "test-app"},
    };
    const svc = new DockAndSlashService(mockPlugin);
    svc.syncLaunchpadRegistry();
    assert.equal(oldCleanerCalled, 1, "syncLaunchpadRegistry 重注前必须先调旧 cleaner");
    assert.ok(globalThis.window.__LV_HOST_API__?.openTab, "syncLaunchpadRegistry 必须通过 lvLaunchpad.registerHostApi 注册宿主 API");
    // 顶栏收敛有 80ms 防抖；用例结束前清掉，避免 teardown 删掉 document 后定时器再访问 DOM。
    const pendingConvergence = globalThis.window?.__LV_TOPBAR_CONVERGENCE_TIMER__;
    if (pendingConvergence) {
        clearTimeout(pendingConvergence);
        globalThis.window.__LV_TOPBAR_CONVERGENCE_TIMER__ = null;
    }

    // 4. settings-dialog.ts 引导步骤条与部分失败恢复策略卡源码契约
    const settingsTs = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.match(settingsTs, /let stepsEl = buildStepsEl\(/);
    assert.match(settingsTs, /stepsEl = nextStepsEl;/);
    assert.match(settingsTs, /if \(receipt\.failed > 0\) \{\s*policyCards\.forEach\(\(card\) => \{\s*card\.disabled = false;/);
});
