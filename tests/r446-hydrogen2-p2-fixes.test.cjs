"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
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
                if (!arr) return;
                const idx = arr.indexOf(fn);
                if (idx >= 0) arr.splice(idx, 1);
            },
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
            setSelectionRange: () => {},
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
        dispatchEvent: (ev) => body.dispatchEvent(ev),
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

test("R446-P2-1: 迷你悬浮窗拖到左上角 (0, 0) 松手保留 0px 贴边不弹回原位", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    let savedPos = null;
    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        miniMode: true,
        miniPosition: {x: 740, y: 72},
        onMiniPositionChange: (pos) => { savedPos = pos; },
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 20));

    const container = dlg.dialog.element.querySelector(".b3-dialog__container");
    const dragBar = dlg.dialog.element.querySelector(".xlc-mini-drag-bar");
    assert.ok(container && dragBar);
    container.getBoundingClientRect = () => ({left: 740, top: 72, width: 520, height: 580, right: 1260, bottom: 652});

    // 模拟从 (740, 72) 拖拽到左上角 (0, 0) 后松手
    dragBar.dispatchEvent({
        type: "mousedown",
        button: 0,
        clientX: 760,
        clientY: 84,
        target: dragBar,
        preventDefault: () => {},
        stopPropagation: () => {},
    });
    doc.dispatchEvent({type: "mousemove", clientX: 20, clientY: 12});
    assert.equal(container.style.left, "0px");
    assert.equal(container.style.top, "0px");

    doc.dispatchEvent({type: "mouseup"});
    assert.equal(container.style.left, "0px", "松手后 left 必须停留在 0px 而不是弹回原位 740px");
    assert.equal(container.style.top, "0px", "松手后 top 必须停留在 0px 而不是弹回原位 72px");
    assert.deepEqual(savedPos, {x: 0, y: 0});
    dlg.destroy();
});

test("R446-P2-2: 顶栏图标收敛进罗盘 (0x0) 后 openQuickAccessPopover 回退锚定 #lvLaunchpadDesktopEntry 或视口右上安全区域", async (t) => {
    const {doc, win} = installDom(t);
    const {exports: {openQuickAccessPopover, closeQuickAccessPopover}} = loadTsModule("src/service/search-modal.ts", doc);

    const hiddenTopBar = doc.createElement("div");
    hiddenTopBar.getBoundingClientRect = () => ({left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0});
    doc.body.appendChild(hiddenTopBar);

    const launchpad = doc.createElement("button");
    launchpad.id = "lvLaunchpadDesktopEntry";
    launchpad.getBoundingClientRect = () => ({left: 1180, top: 8, right: 1220, bottom: 40, width: 40, height: 32});
    doc.body.appendChild(launchpad);

    const mockPlugin = {
        topBarElement: hiddenTopBar,
        unloading: false,
        quickAccessPopoverDismiss: null,
        state: {favorites: [], usage: {}},
        library: {ensureIndex: async () => ({entries: []})},
        notify: () => {},
    };

    // 1. 存在可见 #lvLaunchpadDesktopEntry 时，锚定到罗盘下方而非 (8, 14)
    await openQuickAccessPopover(mockPlugin, {currentTarget: hiddenTopBar, clientX: 0, clientY: 0});
    const pop1 = doc.querySelector(".xlc-quick-popover");
    assert.ok(pop1);
    assert.equal(pop1.style.left, "920px", "应锚定到 launchpad.right - 300 = 920px");
    assert.equal(pop1.style.top, "46px", "应锚定到 launchpad.bottom + 6 = 46px");
    closeQuickAccessPopover(mockPlugin);

    // 2. 连 #lvLaunchpadDesktopEntry 也不可见时，回退视口右上安全区域，绝不贴死 (8, 14)
    launchpad.getBoundingClientRect = () => ({left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0});
    win.innerWidth = 1280;
    win.innerHeight = 720;
    await openQuickAccessPopover(mockPlugin);
    const pop2 = doc.querySelector(".xlc-quick-popover");
    assert.ok(pop2);
    const left2 = parseInt(pop2.style.left, 10);
    const top2 = parseInt(pop2.style.top, 10);
    assert.ok(left2 > 100 && top2 >= 40, `无锚点兜底应位于视口右上安全区，实际 (${left2}, ${top2})`);
    assert.notDeepEqual([left2, top2], [8, 14]);
    closeQuickAccessPopover(mockPlugin);
});

test("R446-P2-3: QuickEdit / PromoteClip / VariableBar 在 IME 合成期 (isComposing / keyCode=229) 按 Esc 绝不误关弹窗或抽屉", async (t) => {
    const {doc} = installDom(t);
    const {exports: {openQuickEditDialog}} = loadTsModule("src/ui/quick-edit.ts", doc);
    const {exports: {openPromoteClipDialog}} = loadTsModule("src/ui/promote-clip.ts", doc);
    const {exports: {buildVariableBar}} = loadTsModule("src/ui/variable-form.ts", doc);

    // 1. QuickEdit: textarea 合成期 Esc 不得冒泡触发 container 关闭弹窗
    const qeDlg = openQuickEditDialog({
        t: tZh,
        updateBlock: async () => ({success: true}),
        notify: () => {},
    }, "20261127-block-1", "hello");
    const qeTextarea = qeDlg.element.querySelector("#xlc-quick-edit-textarea");
    const qeContainer = qeDlg.element.querySelector(".xlc-quick-edit-container");
    assert.ok(qeTextarea && qeContainer);

    qeTextarea.dispatchEvent({type: "keydown", key: "Escape", isComposing: true, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(qeDlg.destroyed, false, "QuickEdit textarea isComposing=true 按 Esc 不得关闭弹窗");
    qeContainer.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 229, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(qeDlg.destroyed, false, "QuickEdit container keyCode=229 按 Esc 不得关闭弹窗");
    qeTextarea.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(qeDlg.destroyed, true, "非 IME 态按 Esc 应正常关闭 QuickEdit");

    // 2. PromoteClip: form 合成期 Esc 不得关闭弹窗
    const pcDlg = openPromoteClipDialog({
        t: tZh,
        entry: {id: "clip-1", title: "测试片段", content: "正文", itemType: "snippet", tags: []},
        categories: ["常用"],
        entries: [],
        onPromote: async () => true,
    });
    const pcForm = pcDlg.element.querySelector(".xlc-promote-form");
    assert.ok(pcForm);
    pcForm.dispatchEvent({type: "keydown", key: "Escape", isComposing: true, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(pcDlg.destroyed, false, "PromoteClip isComposing=true 按 Esc 不得关闭弹窗");
    pcForm.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 229, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(pcDlg.destroyed, false, "PromoteClip keyCode=229 按 Esc 不得关闭弹窗");
    pcForm.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(pcDlg.destroyed, true, "非 IME 态按 Esc 应正常关闭 PromoteClip");

    // 3. VariableBar toolsSearch: 合成期 Esc 不得折叠文本工具抽屉
    const hostArea = doc.createElement("textarea");
    const bar = buildVariableBar(tZh, () => hostArea);
    const toggleBtn = bar.querySelector('[data-xlc-control="capture.varbar.tools-toggle"]');
    const panel = bar.querySelector('[data-xlc-control="capture.varbar.tools-panel"]');
    const toolsSearch = bar.querySelector('[data-xlc-control="capture.varbar.tools-search"]');
    assert.ok(toggleBtn && panel && toolsSearch);
    toggleBtn.click();
    assert.equal(panel.hidden, false);

    toolsSearch.dispatchEvent({type: "keydown", key: "Escape", isComposing: true, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(panel.hidden, false, "toolsSearch isComposing=true 按 Esc 不得收起抽屉");
    toolsSearch.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 229, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(panel.hidden, false, "toolsSearch keyCode=229 按 Esc 不得收起抽屉");
    toolsSearch.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 27, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(panel.hidden, true, "非 IME 态按 Esc 应正常收起文本工具抽屉");
});

test("R446-P2-4: CommonSearchDialog 焦点在 button/select/textarea/input/[contenteditable] 按 Space 不抢先打开 QuickLook", async (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);

    const dlg = new CommonSearchDialog(makeBaseDialogDeps({
        search: async () => ({
            entries: [{
                id: "item-1",
                title: "第一条常用语",
                content: "内容详情",
                itemType: "snippet",
                tags: [],
                category: "work",
                updatedAt: 1000,
                matchReason: "title",
            }],
            truncated: false,
            total: 1,
        }),
    }));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const btn = dlg.dialog.element.querySelector("button");
    const sel = doc.createElement("select");
    const editable = doc.createElement("div");
    editable.setAttribute("contenteditable", "true");
    dlg.dialog.element.append(sel, editable);

    for (const target of [btn, sel, editable]) {
        assert.ok(target);
        let prevented = false;
        doc.activeElement = target;
        await dlg.onKeydown({
            key: " ",
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            repeat: false,
            isComposing: false,
            keyCode: 32,
            target,
            preventDefault: () => { prevented = true; },
            stopPropagation: () => {},
        });
        assert.equal(dlg.isQuickLookOpen(), false, `${target.tagName} 聚焦态按 Space 不得抢先打开 QuickLook`);
        assert.equal(prevented, false, `${target.tagName} 聚焦态按 Space 不得调用 preventDefault`);
    }

    // 焦点在非交互列表行时按 Space 应正常打开 QuickLook
    const row = dlg.dialog.element.querySelector(".xlc-row");
    assert.ok(row);
    doc.activeElement = row;
    await dlg.onKeydown({
        key: " ",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
        isComposing: false,
        keyCode: 32,
        target: row,
        preventDefault: () => {},
        stopPropagation: () => {},
    });
    assert.equal(dlg.isQuickLookOpen(), true, "列表行聚焦态按 Space 应正常打开 QuickLook");
    dlg.destroy();
});
