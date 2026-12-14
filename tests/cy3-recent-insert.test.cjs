"use strict";
// CY3（topic#116）：最近搜索 → 插入路径回归。
// 覆盖：IME 选词不误提交、插入后焦点/光标不被抢回文首、手机「插入选中」与桌面 Enter 同链路、
//       最近查询清理/重开、敏感与空查询不入历史、390×844 软键盘视口。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const {storage} = require("./.build/entry.cjs");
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
        const children = [];
        const cls = new Set();
        let _className = "";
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
            if (mBareAttr) return node.dataset?.[mBareAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] !== undefined
                || node.getAttribute?.(mBareAttr[1]) !== null;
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
            set className(val) { _className = String(val || ""); syncClassSet(_className); },
            set innerHTML(val) {
                this.textContent = "";
                for (const c of children) c.parentElement = null;
                children.length = 0;
                if (String(val || "").includes("xlc-btn-confirm")) {
                    const toolbar = makeNode("div");
                    toolbar.className = "b3-dialog__action xlc-sync-diff-actions";
                    toolbar.append(makeNode("button"), makeNode("button"));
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
            },
            removeEventListener: (ev, fn) => {
                const arr = listeners.get(ev);
                const idx = arr ? arr.indexOf(fn) : -1;
                if (idx >= 0) arr.splice(idx, 1);
            },
            dispatchEvent: (ev) => {
                let stopped = false;
                const eventObj = typeof ev === "string" ? {type: ev, target: el} : ev;
                if (eventObj && !eventObj.target) eventObj.target = el;
                if (!eventObj.preventDefault) eventObj.preventDefault = () => {};
                const origStop = eventObj.stopPropagation?.bind(eventObj);
                eventObj.stopPropagation = () => { stopped = true; origStop?.(); };
                let cur = el;
                while (cur && !stopped) {
                    for (const fn of [...(cur._getListeners ? cur._getListeners(eventObj.type) : [])]) fn(eventObj);
                    cur = cur.parentElement;
                }
                return true;
            },
            _getListeners: (type) => listeners.get(type) || [],
            click: () => el.dispatchEvent({type: "click", target: el}),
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
                const idx = ref ? children.indexOf(ref) : -1;
                if (idx >= 0) children.splice(idx, 0, c); else children.push(c);
                c.parentElement = el;
                return c;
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
    const vvListeners = new Map();
    const vv = {
        height: 844,
        addEventListener: (ev, fn) => { if (!vvListeners.has(ev)) vvListeners.set(ev, []); vvListeners.get(ev).push(fn); },
        removeEventListener: (ev, fn) => {
            const list = vvListeners.get(ev);
            const idx = list ? list.indexOf(fn) : -1;
            if (idx >= 0) list.splice(idx, 1);
        },
    };
    const win = {
        innerWidth: 1280,
        innerHeight: 720,
        visualViewport: vv,
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout,
        clearTimeout,
    };
    class DummyNode {}
    globalThis.window = win;
    globalThis.document = doc;
    Object.defineProperty(globalThis, "navigator", {
        value: {clipboard: {readText: async () => ""}, platform: "Win32", vibrate: () => true},
        configurable: true,
        writable: true,
    });
    globalThis.Element = DummyNode;
    globalThis.HTMLElement = DummyNode;
    globalThis.HTMLButtonElement = DummyNode;
    globalThis.HTMLInputElement = DummyNode;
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
    return {doc, win, vv, vvListeners};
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
            this.destroyed = false;
            const el = doc.createElement("div");
            el.className = "b3-dialog";
            const container = doc.createElement("div");
            container.className = "b3-dialog__container";
            const header = doc.createElement("div");
            header.className = "b3-dialog__header";
            header.appendChild(doc.createElement("div"));
            const body = doc.createElement("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            el.appendChild(container);
            doc.body.appendChild(el);
            this.element = el;
            this._opts = opts;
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
            return {...require("./stub-siyuan.cjs"), Dialog: MockDialog, confirm: () => {}, showMessage: () => {}, openTab: () => {}, fetchSyncPost: async () => ({code: 0, data: null})};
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
        getTags: async () => [],
        getCategories: async () => [],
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
        getRecentQueries: () => [],
        addRecentQuery: () => {},
        removeRecentQuery: () => {},
        clearRecentQueries: () => {},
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
        hasActiveEditor: () => true,
        hasInsertTarget: () => true,
        aiEnabled: () => false,
        aiSemantic: async () => ({ok: false, message: "off"}),
        aiTransform: async () => ({ok: false, message: "off"}),
        aiTransformCustom: async () => ({ok: false, message: "off"}),
        listCustomTransforms: () => [],
        getUsage: () => ({}),
        ...overrides,
    };
}

const ENTRY = {
    id: "i1", blockId: "20261214000001-aaaaaaa", libraryDocId: "20261214000000-lib0000",
    itemType: "text", title: "发票抬头", alias: "", category: "财务", tags: ["发票"],
    summary: "发票信息", content: "发票信息", createdAt: 1, updatedAt: 1,
};

function keyEvent(overrides = {}) {
    return {
        key: "Enter",
        code: "Enter",
        isComposing: false,
        keyCode: 13,
        repeat: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault: () => {},
        stopPropagation: () => {},
        ...overrides,
    };
}

test("CY3-R1: compositionend 后紧接的 Enter（手机输入法）不得误插入", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const actions = [];
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { actions.push({id, mode}); return {ok: true, message: "ok"}; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    assert.ok(input);
    input.dispatchEvent({type: "compositionstart", target: input});
    input.value = "发票";
    input.dispatchEvent({type: "compositionend", target: input});
    let prevented = 0;
    await dlg.onKeydown(keyEvent({target: input, preventDefault: () => { prevented++; }}));

    assert.equal(actions.length, 0, "选词结束瞬间的 Enter 只用于确认候选，不得触发插入");
    assert.equal(prevented, 1, "该次 Enter 必须被组合态守卫吞掉");
    dlg.destroy();
});

test("CY3-R2: 手机插入后不得把光标拉回旧编辑器节点（文首）", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const editor = doc.createElement("div");
    editor.className = "protyle-wysiwyg";
    editor.caret = "before";
    let focusCalls = 0;
    editor.focus = () => { focusCalls++; editor.caret = "start"; doc.activeElement = editor; };
    doc.activeElement = editor;

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async () => {
            doc.activeElement = editor;
            editor.caret = "inserted";
            return {ok: true, message: "ok"};
        },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const input = dlg.dialog.element.querySelector(".xlc-search-input");

    await dlg.onKeydown(keyEvent({shiftKey: true, target: input}));
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(focusCalls, 0, "手机插入完成后 destroy 不得再 focus 旧编辑器节点");
    assert.equal(editor.caret, "inserted", "插入后的光标必须留在新位置，不能被拉回文首");
    assert.equal(doc.activeElement, editor, "焦点应留在编辑器内");
    dlg.destroy();
});

test("CY3-R2b: 桌面从非编辑器入口打开时，插入后焦点仍回到编辑器", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const editor = doc.createElement("div");
    editor.className = "protyle-wysiwyg";
    editor.caret = "before";
    doc.activeElement = doc.body;
    let bodyFocusCalls = 0;
    doc.body.focus = () => { bodyFocusCalls++; doc.activeElement = doc.body; };

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async () => {
            doc.activeElement = editor;
            editor.caret = "inserted";
            return {ok: true, message: "ok"};
        },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const input = dlg.dialog.element.querySelector(".xlc-search-input");

    await dlg.onKeydown(keyEvent({shiftKey: true, target: input}));
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(bodyFocusCalls, 0, "插入后不得把焦点还给 body");
    assert.equal(doc.activeElement, editor, "插入后焦点必须留在编辑器");
    dlg.destroy();
});

test("CY3-R3: 手机底栏「插入选中」与桌面 Enter 走同一条插入链路", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const actions = [];
    let copies = 0;
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        hasActiveEditor: () => true,
        hasInsertTarget: () => true,
        getSort: () => "title",
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { actions.push({id, mode}); return {ok: true, message: "ok"}; },
        copyText: async () => { copies++; return true; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const btn = dlg.dialog.element.querySelector('[data-xlc-control="preview.mobile-primary"]');
    assert.ok(btn, "手机底栏主按钮必须存在");
    assert.equal(btn.textContent, tZh("quickInsertSelected"), "有插入目标时按钮必须显示「插入选中」");
    btn.click();
    await new Promise((r) => setTimeout(r, 30));

    assert.deepEqual(actions, [{id: ENTRY.id, mode: "insert"}], "点按「插入选中」必须调用 runAction(insert)");
    assert.equal(copies, 0, "有插入目标时不得退化成复制");
    dlg.destroy();
});

test("CY3-R4: 手机无插入目标时底栏仍安全降级为复制", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const actions = [];
    let copies = 0;
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        hasActiveEditor: () => false,
        hasInsertTarget: () => false,
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { actions.push({id, mode}); return {ok: true, message: "ok"}; },
        copyText: async () => { copies++; return true; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const btn = dlg.dialog.element.querySelector('[data-xlc-control="preview.mobile-primary"]');
    assert.equal(btn.textContent, tZh("copy"), "无插入目标时必须显示「复制」");
    btn.click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(copies, 1, "无插入目标时点按必须复制");
    assert.equal(actions.length, 0, "无插入目标时不得调用插入");
    dlg.destroy();
});

test("CY3-R5: 最近查询可复用、可单删、可清空，重开后保持用户选择", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    let history = ["发票", "问候"];
    const searches = [];
    const deps = makeBaseDialogDeps({
        getRecentQueries: () => history.slice(),
        removeRecentQuery: (word) => { history = history.filter((q) => q !== word); },
        clearRecentQueries: () => { history = []; },
        search: async (query) => {
            searches.push(typeof query === "string" ? query : query?.text);
            return {entries: [ENTRY], truncated: false, total: 1};
        },
    });
    const dlg = new CommonSearchDialog(deps);
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const bar = dlg.dialog.element.querySelector(".xlc-search-history-bar");
    assert.notEqual(bar.style.display, "none");
    assert.equal(bar.querySelectorAll(".xlc-history-pill").length, 2, "两条历史必须都可复用");

    bar.querySelectorAll(".xlc-history-text-btn")[0].click();
    await new Promise((r) => setTimeout(r, 40));
    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    assert.equal(input.value, "发票", "点历史胶囊必须回填查询词");
    assert.ok(searches.includes("发票"), "回填后必须立即检索，不再要求用户重复输入");

    dlg.dialog.element.querySelector(".xlc-search-clear").click();
    await new Promise((r) => setTimeout(r, 20));
    bar.querySelectorAll(".xlc-history-del-btn")[1].click();
    assert.deepEqual(history, ["发票"], "单删必须只移除该条历史");
    assert.equal(bar.querySelectorAll(".xlc-history-pill").length, 1);

    bar.querySelector(".xlc-history-clear").click();
    assert.deepEqual(history, [], "清空必须清掉全部历史");
    assert.equal(bar.style.display, "none", "清空后历史条必须立即消失");
    dlg.destroy();

    const reopened = new CommonSearchDialog(deps);
    reopened.open();
    await new Promise((r) => setTimeout(r, 30));
    const bar2 = reopened.dialog.element.querySelector(".xlc-search-history-bar");
    assert.equal(bar2.style.display, "none", "重开后不得恢复用户已清空的历史");
    reopened.destroy();
});

test("CY3-R6: 空查询与敏感明文不进入最近查询（写入与重开双向）", () => {
    assert.deepEqual(storage.pushRecentQuery(["发票"], "   "), ["发票"]);
    assert.deepEqual(storage.pushRecentQuery(["发票"], ""), ["发票"]);
    assert.deepEqual(storage.pushRecentQuery(["发票"], "sk-1234567890abcdef"), ["发票"], "API Key 不得入历史");
    assert.deepEqual(storage.pushRecentQuery(["发票"], "Bearer abcdefghijklmnop123456"), ["发票"], "Bearer Token 不得入历史");
    assert.deepEqual(storage.pushRecentQuery(["发票"], "周报"), ["周报", "发票"]);
    assert.equal(storage.sanitizeQueryText(" sk-1234567890abcdef "), "", "敏感查询的持久化 lastQuery 也必须清空");

    const state = storage.normalizeState({
        schemaVersion: 2,
        search: {lastQuery: "sk-1234567890abcdef", recentQueries: ["周报", "", "sk-1234567890abcdef", "周报", "问候"]},
    });
    assert.equal(state.search.lastQuery, "", "重开时不得恢复敏感 lastQuery");
    assert.deepEqual(state.search.recentQueries, ["周报", "问候"], "重开时过滤空值、敏感值与重复项");
});

test("CY3-R7: 桌面 ↑↓ 选中与 Enter 插入始终是同一条", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const second = {...ENTRY, id: "i2", blockId: "20261214000002-bbbbbbb", title: "第二个条目"};
    const actions = [];
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        getSort: () => "title",
        search: async () => ({entries: [ENTRY, second], truncated: false, total: 2}),
        runAction: async (id, mode) => { actions.push({id, mode}); return {ok: true, message: "ok"}; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const input = dlg.dialog.element.querySelector(".xlc-search-input");

    await dlg.onKeydown(keyEvent({key: "ArrowDown", code: "ArrowDown", keyCode: 40, target: input}));
    assert.equal(dlg.activeIndex, 1, "↓ 必须把选中态移到第 2 条");
    assert.equal(dlg.listEl.querySelector(".xlc-row--active")?.dataset.xlcIndex, "1", "高亮行必须与 activeIndex 一致");

    await dlg.onKeydown(keyEvent({target: input}));
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(actions, [{id: "i2", mode: "insert"}], "Enter 插入的必须是当前高亮的那一条");
    dlg.destroy();
});

test("CY3-R8: 390×844 软键盘弹起时同步视口高度并收起挤占列表的横条", async (t) => {
    const {doc, win, vv, vvListeners} = installDom(t);
    win.innerWidth = 390;
    win.innerHeight = 844;
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        hasActiveEditor: () => true,
        hasInsertTarget: () => true,
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 20));
    const container = dlg.dialog.element.querySelector(".b3-dialog__container");
    const root = dlg.dialog.element.querySelector(".xlc-dialog");
    assert.ok(container.classList.contains("xlc-sheet"));
    assert.equal(container.style["--xlc-vv-h"], "844px", "初始必须使用完整视口高度");

    vv.height = 460;
    win.innerHeight = 460;
    for (const fn of vvListeners.get("resize") || []) fn();
    assert.equal(container.style["--xlc-vv-h"], "460px", "键盘弹起后必须缩到可视视口高度");
    assert.equal(root.dataset.keyboardOpen, "true", "键盘弹起态必须可被样式感知");
    assert.ok(dlg.listEl.classList.contains("xlc-list"));

    dlg.destroy();
    assert.equal((vvListeners.get("resize") || []).length, 0, "销毁后必须解绑 visualViewport 监听");

    const scss = fs.readFileSync(path.join(ROOT, "src/styles/index.scss"), "utf8");
    assert.match(scss, /\.b3-dialog__container\.xlc-sheet[\s\S]{0,400}height:\s*var\(--xlc-vv-h,\s*100dvh\)\s*!important/);
    assert.match(scss, /\.xlc-list\s*\{[^}]*overflow-y:\s*auto\s*!important/);
    // 软键盘弹起仍可看到/点击历史条与清空；只收起页脚等非核心辅助条
    const kbBlock = extractScssBlock(scss, "&[data-keyboard-open=\"true\"]");
    assert.ok(kbBlock, "必须存在 data-keyboard-open 规则块");
    assert.ok(kbBlock.includes(".xlc-footer") && kbBlock.includes(".xlc-mobile-foot"), "软键盘弹起必须继续隐藏底栏");
    assert.ok(!kbBlock.includes(".xlc-search-history-bar"), "软键盘弹起不得隐藏最近搜索历史条");
});

function extractScssBlock(scss, marker) {
    const start = scss.indexOf(marker);
    if (start < 0) return "";
    const open = scss.indexOf("{", start);
    if (open < 0) return "";
    let depth = 0;
    for (let i = open; i < scss.length; i++) {
        if (scss[i] === "{") depth++;
        else if (scss[i] === "}") {
            depth--;
            if (depth === 0) return scss.slice(open, i + 1);
        }
    }
    return "";
}

test("CY3-R9: 历史条在桌面/手机默认表面不被 display:none !important 隐藏，且清空可重开不复现", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    let history = ["发票", "问候", "周会"];
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        getRecentQueries: () => history.slice(),
        clearRecentQueries: () => { history = []; },
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const bar = dlg.dialog.element.querySelector(".xlc-search-history-bar");
    assert.ok(bar.classList.contains("lv-cy3-history"), "历史条必须带稳定的 lv-cy3-history 标记类");
    assert.equal(bar.style.display, "flex", "空输入有历史时历史条必须显示");
    const clearBtn = bar.querySelector(".xlc-history-clear");
    assert.ok(clearBtn, "历史条必须渲染可点击的清空按钮");
    assert.equal(clearBtn.textContent, "清空");
    clearBtn.click();
    assert.match(bar.style.display, /none/, "清空后历史条立即收起");
    assert.deepEqual(history, []);
    dlg.destroy();

    const scss = fs.readFileSync(path.join(ROOT, "src/styles/index.scss"), "utf8");
    const desktopBlock = extractScssBlock(scss, "&:not(.xlc-dialog--mobile):not(.xlc-dialog--mini)");
    assert.ok(desktopBlock.length > 0, "必须存在桌面大工作台规则块");
    assert.ok(!/\.xlc-search-history-bar\s*\{[^}]*display:\s*none\s*!important/.test(desktopBlock), "桌面大工作台不得隐藏历史条");
    assert.ok(!scss.includes(".xlc-search-block:not(:focus-within) .xlc-search-history-bar"), "手机未聚焦输入框时不得隐藏历史条");
    assert.match(scss, /@media \(max-width: 620px\)[\s\S]{0,600}\.xlc-search-history-bar\s*\{[\s\S]{0,160}flex-wrap:\s*nowrap\s*!important/, "窄屏必须保留历史条单行横滑样式");
    // 迷你模式保持精简设计，仍隐藏历史条
    const miniBlock = extractScssBlock(scss, ".xlc-dialog.xlc-dialog--mini");
    assert.ok(miniBlock.length > 0 && miniBlock.includes(".xlc-search-history-bar") && /display:\s*none\s*!important/.test(miniBlock), "迷你模式保持隐藏历史条的精简设计");
});

test("CY3-R10: 手机点选结果与桌面键盘 Enter 走同一条插入链路", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const desktopActions = [];
    const mobileActions = [];
    let mobileCopies = 0;
    const desktopDlg = new CommonSearchDialog(makeBaseDialogDeps({
        getSort: () => "title",
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { desktopActions.push({id, mode}); return {ok: true, message: "ok"}; },
    }));
    desktopDlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const desktopInput = desktopDlg.dialog.element.querySelector(".xlc-search-input");
    await desktopDlg.onKeydown(keyEvent({target: desktopInput}));
    await new Promise((r) => setTimeout(r, 30));
    desktopDlg.destroy();

    const mobileDlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        hasActiveEditor: () => true,
        hasInsertTarget: () => true,
        getSort: () => "title",
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { mobileActions.push({id, mode}); return {ok: true, message: "ok"}; },
        copyText: async () => { mobileCopies++; return true; },
    }));
    mobileDlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const row = mobileDlg.listEl.querySelector(".xlc-row");
    assert.ok(row, "手机结果列表必须渲染可点选行");
    row.click();
    await new Promise((r) => setTimeout(r, 30));

    assert.deepEqual(mobileActions, [{id: ENTRY.id, mode: "insert"}], "手机点选必须调用 runAction(insert)");
    assert.deepEqual(mobileActions, desktopActions, "手机点选插入的条目/动作必须与桌面 Enter 完全相同");
    assert.equal(mobileCopies, 0, "有插入目标时手机点选不得退化为 quickCopy");
    mobileDlg.destroy();
});

test("CY3-R10b: 手机无插入目标时点选结果仍安全降级为复制", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const actions = [];
    let copies = 0;
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        isMobile: () => true,
        hasActiveEditor: () => false,
        hasInsertTarget: () => false,
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
        runAction: async (id, mode) => { actions.push({id, mode}); return {ok: true, message: "ok"}; },
        copyText: async () => { copies++; return true; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const row = dlg.listEl.querySelector(".xlc-row");
    assert.ok(row);
    row.click();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(copies, 1, "无插入目标时手机点选应复制");
    assert.equal(actions.length, 0, "无插入目标时不得调用插入");
    dlg.destroy();
});

test("CY3-R11: 插入后空占位文本节点归一到插入内容末尾，焦点留在可编辑根", async () => {
    const {commands} = require("./.build/entry.cjs");
    const inserted = {nodeType: 3, nodeValue: "浙江省杭州市西湖区文三路 100 号", previousSibling: null, nextSibling: null};
    const placeholder = {nodeType: 3, nodeValue: "", previousSibling: inserted, nextSibling: null};
    const tail = {nodeType: 3, nodeValue: "结尾", previousSibling: placeholder, nextSibling: null};
    placeholder.nextSibling = tail;
    inserted.nextSibling = placeholder;

    assert.deepEqual(commands.resolveInsertedCaretPosition(placeholder, 0), {container: inserted, offset: 18}, "空占位节点必须归一到前一个非空文本节点末尾");
    assert.equal(commands.resolveInsertedCaretPosition(inserted, 0), null, "非空文本节点保持用户原位置不动");
    assert.equal(commands.resolveInsertedCaretPosition(tail, 1), null, "正常文本偏移不误改");
    assert.equal(commands.resolveInsertedCaretPosition({nodeType: 1}, 0), null, "元素节点不误改");
    const onlyNext = {nodeType: 3, nodeValue: "后文", previousSibling: null, nextSibling: null};
    const leadingEmpty = {nodeType: 3, nodeValue: "", previousSibling: null, nextSibling: onlyNext};
    onlyNext.previousSibling = leadingEmpty;
    assert.deepEqual(commands.resolveInsertedCaretPosition(leadingEmpty, 0), {container: onlyNext, offset: 0}, "前面无非空文本时落到后一文本节点开头");

    // 负向/集成：HostBridge.insertMarkdown 不得把选区留在空占位节点
    const {HostBridge} = commands;
    const bridge = new HostBridge({});
    let currentRange = null;
    let activeElement = null;
    const focusCalls = [];
    const root = {
        nodeType: 1,
        isContentEditable: true,
        isConnected: true,
        closest: () => null,
        getAttribute: (k) => (k === "contenteditable" ? "true" : null),
        contains: () => true,
        focus: (opts) => { focusCalls.push(opts); activeElement = root; },
    };
    const protyleEl = {nodeType: 1, isConnected: true, contains: () => true, querySelector: () => root};
    const rangeToRestore = {
        commonAncestorContainer: inserted,
        startContainer: inserted,
        startOffset: 0,
        collapsed: true,
        cloneRange() { return {...this}; },
    };
    const win = {
        getSelection: () => ({
            get rangeCount() { return currentRange ? 1 : 0; },
            getRangeAt: () => currentRange,
            removeAllRanges: () => { currentRange = null; },
            addRange: (r) => { currentRange = r; },
        }),
    };
    const doc = {
        activeElement: null,
        createRange: () => ({
            startContainer: null,
            startOffset: 0,
            collapsed: false,
            setStart(n, o) { this.startContainer = n; this.startOffset = o; },
            collapse() { this.collapsed = true; },
            cloneRange() { return {...this}; },
        }),
    };
    const prevWin = global.window;
    const prevDoc = global.document;
    global.window = win;
    global.document = doc;
    try {
        const editor = {
            protyle: {
                block: {rootID: "doc-1"},
                element: protyleEl,
                wysiwyg: {element: root},
                toolbar: {},
                resolveTrackedRange: () => ({status: "resolved", range: rangeToRestore}),
            },
            focus: () => { activeElement = root; doc.activeElement = root; },
            insert: () => {
                // 模拟思源 3.9：插入后把选区折叠到文本间 0 长度占位文本节点
                currentRange = {startContainer: placeholder, startOffset: 0, collapsed: true, commonAncestorContainer: placeholder};
            },
        };
        doc.activeElement = root;
        const ok = bridge.insertMarkdown("测试", {editor, handle: {}, docId: "doc-1"});
        assert.equal(ok, true);
        assert.ok(currentRange, "插入后必须恢复选区");
        assert.equal(currentRange.startContainer, inserted, "选区必须归一落到插入的真实文本节点");
        assert.equal(currentRange.startOffset, 18, "光标必须位于插入内容末尾");
        assert.equal(doc.activeElement, root, "焦点必须留在可编辑编辑器根节点");
    } finally {
        global.window = prevWin;
        global.document = prevDoc;
    }
});

test("CY3-R12: 普通 Esc 关闭（未插入）仍按原逻辑归还焦点；非模态编辑器不被旧节点抢回", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    // 1) 原触发元素（非编辑器）在普通关闭时必须重新获得焦点
    const trigger = doc.createElement("button");
    trigger.className = "trigger-btn";
    let focused = 0;
    trigger.focus = () => { focused++; doc.activeElement = trigger; };
    doc.activeElement = trigger;
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    assert.notEqual(doc.activeElement, trigger, "弹窗打开后焦点在弹窗内");
    dlg.destroy();
    assert.equal(focused, 1, "普通关闭必须调用原焦点 focus 一次");
    assert.equal(doc.activeElement, trigger, "普通 Esc 关闭后焦点必须回到原触发元素");

    // 2) 非模态桌面从编辑器打开：普通关闭不重新 focus 旧节点（既有光标保护语义不变）
    const editor = doc.createElement("div");
    editor.className = "protyle-wysiwyg";
    editor.caret = "kept";
    let editorFocusCalls = 0;
    editor.focus = () => { editorFocusCalls++; editor.caret = "reset"; doc.activeElement = editor; };
    doc.activeElement = editor;
    const dlg2 = new CommonSearchDialog(makeBaseDialogDeps({
        search: async () => ({entries: [ENTRY], truncated: false, total: 1}),
    }));
    dlg2.open();
    await new Promise((r) => setTimeout(r, 30));
    dlg2.destroy();
    assert.equal(editorFocusCalls, 0, "非模态编辑器原节点不得在普通关闭时被重新 focus 重置光标");
    assert.equal(editor.caret, "kept");
});
