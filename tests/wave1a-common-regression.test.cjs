"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const bundle = require("./.build/entry.cjs");
const migrationKit = require("../src/libs/ecosystem-migration-kit.ts");

function loadSource(relPath, mocks = {}, extraExports = "") {
    const absPath = path.resolve(ROOT, relPath);
    const dir = path.dirname(absPath);
    const stubSiyuan = path.resolve(ROOT, "tests/stub-siyuan.cjs");
    const entryCode = fs.readFileSync(absPath, "utf8") + "\n" + extraExports;
    const built = buildSync({
        stdin: {
            contents: entryCode,
            resolveDir: dir,
            loader: "ts",
        },
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan", "@/styles/index.scss"],
    });
    const code = built.outputFiles[0].text;
    const mod = new Module(absPath);
    mod.filename = absPath;
    mod.paths = Module._nodeModulePaths(dir);
    const origRequire = mod.require.bind(mod);
    mod.require = (id) => {
        if (id === "siyuan") {
            return {...origRequire(stubSiyuan), ...mocks};
        }
        if (id === "@/styles/index.scss") {
            return {};
        }
        return origRequire(id);
    };
    const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
    fn(mod.exports, mod.require, mod, absPath, dir);
    return mod.exports;
}

function installDom(t) {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const prevElement = globalThis.Element;
    const prevHTMLElement = globalThis.HTMLElement;
    const prevEvent = globalThis.Event;
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCaf = globalThis.cancelAnimationFrame;
    const prevGetComputedStyle = globalThis.getComputedStyle;

    const docListeners = new Map();
    const winListeners = new Map();
    const bodyChildren = [];
    let rafSeq = 0;
    const activeRafs = new Map();

    const makeEl = (tag = "div") => {
        const attrs = new Map();
        const listeners = new Map();
        const children = [];
        const cls = new Set();
        let _className = "";
        let _innerHTML = "";
        let _textContent = "";

        const syncClass = (val) => {
            cls.clear();
            for (const c of String(val || "").split(/\s+/).filter(Boolean)) cls.add(c);
        };
        const matchSingle = (node, sel) => {
            if (!node || typeof node !== "object") return false;
            const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (mAttr) {
                const key = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                return node.dataset?.[key] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
            }
            if (sel.startsWith("#")) return node.id === sel.slice(1);
            if (sel.startsWith(".")) {
                const parts = sel.slice(1).split(".");
                const nodeClasses = String(node.className || "").split(/\s+/);
                return parts.every((p) => nodeClasses.includes(p) || node.classList?.contains(p));
            }
            return String(node.tagName || "").toLowerCase() === sel.toLowerCase();
        };
        const matchSel = (node, sel) => sel.split(",").map((s) => s.trim()).filter(Boolean).some((s) => matchSingle(node, s));

        const el = {
            tagName: tag.toUpperCase(),
            id: "",
            nodeType: 1,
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
            value: "",
            placeholder: "",
            title: "",
            type: "",
            parentElement: null,
            scrollHeight: 800,
            clientHeight: 200,
            offsetHeight: 40,
            scrollLeft: 0,
            get textContent() {
                if (children.length === 0) return _textContent;
                return _textContent + children.map((c) => c.textContent || "").join("");
            },
            set textContent(v) {
                _textContent = String(v ?? "");
                children.length = 0;
            },
            get className() { return _className; },
            set className(v) { _className = String(v || ""); syncClass(_className); },
            classList: {
                add: (...items) => {
                    for (const it of items) if (it) cls.add(it);
                    _className = Array.from(cls).join(" ");
                },
                remove: (...items) => {
                    for (const it of items) cls.delete(it);
                    _className = Array.from(cls).join(" ");
                },
                toggle: (it, force) => {
                    const next = force === undefined ? !cls.has(it) : Boolean(force);
                    if (next) cls.add(it);
                    else cls.delete(it);
                    _className = Array.from(cls).join(" ");
                    return next;
                },
                contains: (it) => cls.has(it),
            },
            get innerHTML() { return _innerHTML; },
            set innerHTML(v) {
                _innerHTML = String(v || "");
                if (_innerHTML === "") children.length = 0;
            },
            get childElementCount() { return children.length; },
            get options() { return children.filter((c) => c.tagName === "OPTION"); },
            get selectedOptions() { return children.filter((c) => c.tagName === "OPTION" && c.value === el.value); },
            setAttribute: (k, v) => {
                attrs.set(k, String(v));
                if (k === "class") el.className = String(v);
                if (k === "id") el.id = String(v);
            },
            getAttribute: (k) => attrs.get(k) ?? null,
            removeAttribute: (k) => attrs.delete(k),
            appendChild: (c) => {
                if (c && typeof c === "object") {
                    c.parentElement = el;
                    children.push(c);
                }
                return c;
            },
            insertBefore: (c, ref) => {
                if (c && typeof c === "object") {
                    c.parentElement = el;
                    const idx = ref ? children.indexOf(ref) : -1;
                    if (idx >= 0) children.splice(idx, 0, c);
                    else children.push(c);
                }
                return c;
            },
            append: (...items) => {
                for (const c of items) {
                    if (typeof c === "string") _textContent += c;
                    else el.appendChild(c);
                }
            },
            replaceChildren: (...items) => {
                children.length = 0;
                _textContent = "";
                el.append(...items);
            },
            remove: () => {
                el.isConnected = false;
                if (el.parentElement) {
                    const idx = el.parentElement.children.indexOf(el);
                    if (idx >= 0) el.parentElement.children.splice(idx, 1);
                }
            },
            addEventListener: (ev, fn) => {
                if (!listeners.has(ev)) listeners.set(ev, new Set());
                listeners.get(ev).add(fn);
            },
            removeEventListener: (ev, fn) => {
                listeners.get(ev)?.delete(fn);
            },
            dispatchEvent: (ev) => {
                const evt = typeof ev === "string" ? {type: ev} : ev;
                evt.target = evt.target || el;
                evt.preventDefault = evt.preventDefault || (() => {});
                evt.stopPropagation = evt.stopPropagation || (() => {});
                for (const fn of Array.from(listeners.get(evt.type) || [])) fn(evt);
                return true;
            },
            click: () => el.dispatchEvent({type: "click"}),
            focus: () => { documentMock.activeElement = el; },
            select: () => {},
            scrollIntoView: () => {},
            contains: (other) => {
                if (other === el) return true;
                return children.some((c) => c.contains?.(other));
            },
            closest: (sel) => {
                let cur = el;
                while (cur) {
                    if (matchSel(cur, sel)) return cur;
                    cur = cur.parentElement;
                }
                return null;
            },
            matches: (sel) => matchSel(el, sel),
            querySelectorAll: (sel) => {
                const out = [];
                const walk = (n) => {
                    for (const c of n.children || []) {
                        if (matchSel(c, sel)) out.push(c);
                        walk(c);
                    }
                };
                walk(el);
                return out;
            },
            querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
            getBoundingClientRect: () => ({top: 100, left: 0, right: 200, bottom: 140, width: 200, height: 40}),
            get scrollListenersCount() { return listeners.get("scroll")?.size ?? 0; },
        };
        return el;
    };

    const bodyEl = makeEl("body");
    bodyEl.appendChild = (c) => {
        c.parentElement = bodyEl;
        bodyChildren.push(c);
        bodyEl.children.push(c);
        return c;
    };

    const documentMock = {
        body: bodyEl,
        documentElement: {dataset: {}},
        activeElement: null,
        createElement: (tag) => makeEl(tag),
        createTextNode: (text) => ({nodeType: 3, textContent: String(text)}),
        addEventListener: (ev, fn) => {
            if (!docListeners.has(ev)) docListeners.set(ev, new Set());
            docListeners.get(ev).add(fn);
        },
        removeEventListener: (ev, fn) => {
            docListeners.get(ev)?.delete(fn);
        },
        querySelector: (sel) => bodyEl.querySelector(sel),
        querySelectorAll: (sel) => bodyEl.querySelectorAll(sel),
        getElementById: (id) => bodyEl.querySelector(`#${id}`),
    };

    const windowMock = {
        innerWidth: 1280,
        innerHeight: 800,
        isSecureContext: true,
        addEventListener: (ev, fn) => {
            if (!winListeners.has(ev)) winListeners.set(ev, new Set());
            winListeners.get(ev).add(fn);
        },
        removeEventListener: (ev, fn) => {
            winListeners.get(ev)?.delete(fn);
        },
        getSelection: () => null,
    };

    class EventMock {
        constructor(type, init = {}) {
            this.type = type;
            this.bubbles = Boolean(init.bubbles);
        }
    }

    globalThis.Element = function Element() {};
    globalThis.HTMLElement = function HTMLElement() {};
    globalThis.Event = EventMock;
    globalThis.window = windowMock;
    globalThis.document = documentMock;
    globalThis.requestAnimationFrame = (fn) => {
        const id = ++rafSeq;
        activeRafs.set(id, fn);
        return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
        activeRafs.delete(id);
    };
    globalThis.getComputedStyle = () => ({overflowY: "auto"});

    t.after(() => {
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
        if (prevNavigatorDesc) Object.defineProperty(globalThis, "navigator", prevNavigatorDesc);
        globalThis.Element = prevElement;
        globalThis.HTMLElement = prevHTMLElement;
        globalThis.Event = prevEvent;
        globalThis.requestAnimationFrame = prevRaf;
        globalThis.cancelAnimationFrame = prevCaf;
        globalThis.getComputedStyle = prevGetComputedStyle;
    });

    return {documentMock, windowMock, bodyChildren, activeRafs, makeEl};
}

function makeFakeDialogClass() {
    const instances = [];
    class FakeDialog {
        constructor(opts = {}) {
            this.opts = opts;
            this.destroyed = false;
            const root = document.createElement("div");
            root.className = "b3-dialog";
            const container = document.createElement("div");
            container.className = "b3-dialog__container";
            const header = document.createElement("div");
            header.className = "b3-dialog__header";
            header.textContent = opts.title || "";
            const body = document.createElement("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            root.appendChild(container);
            document.body.appendChild(root);
            this.element = root;
            instances.push(this);
        }
        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.element.remove();
            this.opts.destroyCallback?.();
        }
    }
    FakeDialog.instances = instances;
    return FakeDialog;
}

test("Wave1A-P1-1: OmniSearch @关键词 / type:code / scope: 前缀路由不再自相残杀", async (t) => {
    installDom(t);
    const FakeDialog = makeFakeDialogClass();
    const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: FakeDialog});
    const allNotesCalls = [];
    const currentDocCalls = [];

    const dlg = new CommonSearchDialog({
        t: (k) => k,
        search: async () => ({entries: [], truncated: false, total: 0}),
        searchDocs: async () => [],
        searchAllNotes: async (kw) => {
            allNotesCalls.push(kw);
            return [{
                id: "xlc-omni-20260101120000-abcdefg",
                blockId: "20260101120000-abcdefg",
                libraryDocId: "20260101120000-doc0001",
                title: "周报模板",
                summary: kw,
                content: kw,
                isOmni: true,
                itemType: "text",
                category: "全库",
                tags: [],
                alias: "",
                createdAt: 0,
                updatedAt: 0,
            }];
        },
        searchCurrentDoc: async (kw) => {
            currentDocCalls.push(kw);
            return [];
        },
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getSort: () => "frecency",
        setSort: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getRecentQueries: () => [],
        addRecentQuery: () => {},
        removeRecentQuery: () => {},
        getFavorites: () => [],
        toggleFavorite: () => false,
        isFavorite: () => false,
        isSourceMissing: () => false,
        getUsage: () => ({}),
        getClipboardHistory: () => [],
        runAction: async () => ({ok: true, message: "ok"}),
        runActionWithFills: async () => ({ok: true, message: "ok"}),
        copyText: async () => true,
        copyProviderPayload: async () => true,
        insertProviderPayload: async () => true,
        insertRaw: async () => true,
        preview: async () => "",
        newItem: () => {},
        editItem: async () => {},
        deleteItem: async () => {},
        openSource: async () => ({ok: true, message: "ok"}),
        openSetup: () => {},
        aiEnabled: () => false,
        hasActiveEditor: () => true,
        getProviders: () => [],
        getProviderResults: async () => [],
        aiSemantic: async () => ({ok: false, message: ""}),
        aiTransform: async () => ({ok: false, message: ""}),
        aiSuggestTags: async () => [],
        aiCustomTransform: async () => ({ok: false, message: ""}),
        getCustomTransforms: () => [],
        isMobile: () => false,
        close: () => {},
    });
    dlg.open();
    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    assert.ok(input);

    // 1. @周报 自动切到 all-notes 后，buildQuery 不得把 @周报 吃成 categoryFilter=""
    input.value = "@周报";
    input.dispatchEvent({type: "input"});
    const q1 = dlg.buildQuery();
    assert.equal(q1.scope, "all-notes");
    assert.equal(q1.category, "");
    assert.equal(q1.text, "周报");
    await dlg.refresh();
    assert.equal(allNotesCalls[allNotesCalls.length - 1], "周报");

    // 2. all-notes 下 type:code fetch 不得被 parseSearchPrefix 剥离
    dlg.autoSwitchedToAllNotes = false;
    dlg.currentScope = "all-notes";
    input.value = "type:code fetch";
    const q2 = dlg.buildQuery();
    assert.equal(q2.scope, "all-notes");
    assert.equal(q2.itemType, "");
    assert.equal(q2.text, "type:code fetch");
    await dlg.refresh();
    assert.equal(allNotesCalls[allNotesCalls.length - 1], "type:code fetch");

    // 3. all 下输入 scope:clip 应直接路由至 clipboard，即使 this.currentScope 仍为 all
    dlg.currentScope = "all";
    input.value = "scope:clip 密码";
    const q3 = dlg.buildQuery();
    assert.equal(q3.scope, "clipboard");
    assert.equal(q3.text, "密码");
    await dlg.refresh();
    assert.equal(dlg.results.length, 0);

    // 4. current-doc 下输入 @foo 不得被吃成 categoryFilter
    dlg.currentScope = "current-doc";
    input.value = "@foo";
    const q4 = dlg.buildQuery();
    assert.equal(q4.scope, "current-doc");
    assert.equal(q4.text, "@foo");
    await dlg.refresh();
    assert.equal(currentDocCalls[currentDocCalls.length - 1], "@foo");

    dlg.destroy();
});

test("Wave1A-P1-2: searchCurrentDocumentBlocks 与 fetchAdjacentBlocks 传 mode:md 且彻底剥离 IAL", async () => {
    const {searchCurrentDocumentBlocks, fetchAdjacentBlocks, scoreAndFilterBlocks} = bundle.omniSearch;
    const calls = [];
    const mockKernel = {
        request: async (ep, payload) => {
            calls.push({ep, payload});
            if (ep === "getChildBlocks") {
                return [
                    {id: "20260101120000-blk0001", type: "p"},
                    {id: "20260101120000-blk0002", type: "p"},
                    {id: "20260101120000-blk0003", type: "p"},
                ];
            }
            if (ep === "getBlockKramdowns") {
                return {
                    "20260101120000-blk0001": '前一段正文\n{: id="20260101120000-blk0001" updated="20260101120000"}',
                    "20260101120000-blk0002": '真实项目复盘记录\n{: id="20260101120000-blk0002" updated="20260101120000"}',
                    "20260101120000-blk0003": '下一段正文\n{: id="20260101120000-blk0003" updated="20260101120000"}',
                };
            }
            return null;
        },
    };

    const hitUpdated = await searchCurrentDocumentBlocks(mockKernel, "20260101120000-doc0001", "updated");
    assert.equal(hitUpdated.length, 0, "搜索 'updated' 不得误命中块末尾 IAL");
    const batchCall = calls.find((c) => c.ep === "getBlockKramdowns");
    assert.equal(batchCall.payload.mode, "md", "searchCurrentDocumentBlocks 必须传 mode: md");

    const hitReal = await searchCurrentDocumentBlocks(mockKernel, "20260101120000-doc0001", "复盘记录");
    assert.equal(hitReal.length, 1);
    assert.equal(hitReal[0].content.includes("updated="), false, "entry.content 不得泄露原始 IAL");
    assert.equal(hitReal[0].content, "真实项目复盘记录");

    const directFiltered = scoreAndFilterBlocks(
        [{id: "20260101120000-blk0009", type: "p", kramdown: '纯正文\n{: id="20260101120000-blk0009" updated="20261201"}'}],
        "20261201",
        "20260101120000-doc0001",
    );
    assert.equal(directFiltered.length, 0);

    calls.length = 0;
    const adj = await fetchAdjacentBlocks(mockKernel, "20260101120000-blk0002", "20260101120000-doc0001");
    const adjCall = calls.find((c) => c.ep === "getBlockKramdowns");
    assert.equal(adjCall.payload.mode, "md", "fetchAdjacentBlocks 必须传 mode: md");
    assert.equal(adj.current.content, "真实项目复盘记录");
    assert.equal(adj.prev.content.includes("id="), false);
});

test("Wave1A-P1-3: LibraryService.isLibraryDoc 统一覆盖笔记本模式与文档树子文档右键纳管", async () => {
    const {LibraryService} = bundle.library;
    const {setupSecondaryMenuHandlers} = loadSource("src/service/menu-handlers.ts");

    const nbDocId = "20260101120000-nbdoc01";
    const kernel = {
        request: async (ep) => {
            if (ep === "listDocsByPath") return {files: [{id: nbDocId, name: "常用子文档.sy"}]};
            if (ep === "getChildBlocks") return [];
            return null;
        },
    };
    const lib = new LibraryService(kernel);
    lib.setConfig({
        configVersion: 1,
        mode: "notebook",
        notebookIds: ["20260101120000-nb00001"],
        containerDocIds: [],
        configuredAt: Date.now(),
    });
    await lib.buildIndex();
    assert.equal(lib.isLibraryDoc(nbDocId), true, "笔记本模式下已知库文档应判定为 isLibraryDoc");
    assert.equal(lib.isLibraryDoc("20260101120000-other01"), false);

    const busHandlers = new Map();
    const fakePlugin = {
        library: lib,
        config: lib.getConfig(),
        eventBus: {
            on: (ev, fn) => busHandlers.set(ev, fn),
            off: (ev) => busHandlers.delete(ev),
        },
        host: {currentDocId: () => nbDocId, isMobile: () => false},
        notify: () => {},
        notifyExternalDataChange: () => {},
        i18nFn: () => (k) => k,
        captureCoordinator: {captureBlocksById: async () => {}, captureBlockRef: () => {}},
    };
    const cleanup = setupSecondaryMenuHandlers(fakePlugin);

    const blockMenuItems = [];
    busHandlers.get("click-blockicon")({
        detail: {
            menu: {addItem: (item) => blockMenuItems.push(item)},
            blockElements: [{
                getAttribute: (k) => (k === "data-node-id" ? "20260101120000-hand001" : null),
                textContent: "手写块",
                closest: () => ({getAttribute: () => nbDocId}),
            }],
            protyle: {block: {rootID: nbDocId}},
        },
    });
    assert.ok(
        blockMenuItems.some((m) => String(m.label).includes("原地纳管")),
        "笔记本模式库文档右键块菜单必须出现原地纳管"
    );
    assert.equal(
        blockMenuItems.some((m) => String(m.label).includes("复制块正文")),
        false,
        "库内块不得退化为复制块正文"
    );

    const titleMenuItems = [];
    busHandlers.get("click-editortitleicon")({
        detail: {
            menu: {addItem: (item) => titleMenuItems.push(item)},
            data: {id: nbDocId},
            protyle: {block: {rootID: nbDocId}},
        },
    });
    assert.ok(
        titleMenuItems.some((m) => String(m.label).includes("纳管本库文档中手写的新块")),
        "笔记本模式文档标题菜单必须出现纳管新块"
    );
    cleanup();
});

test("Wave1A-P1-4: CSV/TSV 向导恢复 sniffDelimiter 嗅探并支持 typeIndex 与 hasHeaderRow 透传", async (t) => {
    installDom(t);
    const FakeDialog = makeFakeDialogClass();
    const {openCsvTsvImportWizard} = loadSource("src/ui/csv-tsv-wizard.ts", {Dialog: FakeDialog});
    const {parseCsvTsvItems} = bundle.csvTsvImport;

    // 1. parseCsvTsvItems 透传 customMapping.typeIndex
    const tsvWithType = "标题\t正文\t类型\n片段A\tconsole.log(1)\tcode";
    const parsedType = parseCsvTsvItems(tsvWithType, "", Date.now(), {
        titleIndex: 0,
        contentIndex: 1,
        typeIndex: 2,
        hasHeaderRow: true,
    });
    assert.equal(parsedType.items.length, 1);
    assert.equal(parsedType.items[0].itemType, "code");

    // 2. 向导输入 TSV（Tab 分隔）能够自动嗅探为 \t 而非被 "," 短路
    let receivedPayload = null;
    openCsvTsvImportWizard(
        {t: (k) => k, notify: () => {}},
        undefined,
        (_ctx, _bundle, _issues, payload) => { receivedPayload = payload; },
    );
    const dlgEl = FakeDialog.instances[FakeDialog.instances.length - 1].element;
    const ta = dlgEl.querySelector("textarea");
    assert.ok(ta);
    ta.value = "标题\t正文\t类别\n问候语\t您好，请查收\t客服";
    ta.dispatchEvent({type: "input"});
    await new Promise((r) => setTimeout(r, 460));

    const preview = dlgEl.querySelector(".xlc-wizard-preview-box");
    assert.ok(preview.textContent.includes("分隔符「Tab」"), `期望自动嗅探为 Tab，实际: ${preview.textContent}`);
    const typeSelect = dlgEl.querySelector(".xlc-wizard-type-select");
    assert.ok(typeSelect, "向导必须提供类型列映射选择器");

    // 验证重粘分号分隔表格也能重新嗅探并重置旧列映射
    ta.value = "标题;正文;类型\n片段B;npm test;code";
    ta.dispatchEvent({type: "input"});
    await new Promise((r) => setTimeout(r, 460));
    assert.ok(preview.textContent.includes("分隔符「分号」"), `期望重新嗅探为分号，实际: ${preview.textContent}`);

    // 提交后透传 typeIndex = 2
    const nextBtn = dlgEl.querySelectorAll("button").find((b) => b.textContent === "setupNext");
    assert.ok(nextBtn && !nextBtn.disabled);
    nextBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(receivedPayload && receivedPayload.items.length === 1);
    assert.equal(receivedPayload.items[0].itemType, "code");
});

test("Wave1A-P1-5: 变量填充卡预设与恢复默认联动 toggle 开关和 multi 多选胶囊", (t) => {
    installDom(t);
    const FakeDialog = makeFakeDialogClass();
    const {openVariableFillCard} = loadSource("src/ui/variable-form.ts", {Dialog: FakeDialog});

    let confirmedFills = null;
    openVariableFillCard({
        t: (k) => k,
        itemType: "text",
        title: "联动测试卡",
        itemId: "item-var-1",
        templateText: "{{xlc:ask:启用开关|toggle=是}} {{xlc:ask:渠道|multi:微信,邮件,短信=微信}}",
        fields: [
            {name: "启用开关", kind: "toggle", options: [], defaultValue: "是"},
            {name: "渠道", kind: "multi", options: ["微信", "邮件", "短信"], defaultValue: "微信"},
        ],
        presets: {
            全开方案: {启用开关: "", 渠道: "邮件、短信"},
        },
        onConfirm: (fills) => { confirmedFills = fills; },
        onCancel: () => {},
    });

    const dlgEl = FakeDialog.instances[FakeDialog.instances.length - 1].element;
    const toggleSwitch = dlgEl.querySelector(".xlc-varform-toggle");
    const presetSelect = dlgEl.querySelectorAll("select")[0];
    const multiPills = dlgEl.querySelectorAll(".xlc-multi-option-pill");
    const resetBtn = dlgEl.querySelectorAll("button").find((b) => b.dataset.xlcControl === "variable.reset-defaults");

    assert.equal(toggleSwitch.checked, true);
    assert.equal(multiPills[0].classList.contains("xlc-multi-option-pill--selected"), true);

    // 切换预设方案
    presetSelect.value = "全开方案";
    presetSelect.dispatchEvent({type: "change"});
    assert.equal(toggleSwitch.checked, false, "预设应关闭 toggleSwitch UI");
    assert.equal(multiPills[0].classList.contains("xlc-multi-option-pill--selected"), false);
    assert.equal(multiPills[1].classList.contains("xlc-multi-option-pill--selected"), true);
    assert.equal(multiPills[2].classList.contains("xlc-multi-option-pill--selected"), true);

    // 再点微信胶囊：不得反冲抹掉预设里的邮件、短信
    multiPills[0].click();
    assert.equal(multiPills[1].classList.contains("xlc-multi-option-pill--selected"), true);
    assert.equal(multiPills[2].classList.contains("xlc-multi-option-pill--selected"), true);

    // 点击恢复默认：应同步回默认态
    resetBtn.click();
    assert.equal(toggleSwitch.checked, true, "恢复默认必须恢复 toggleSwitch");
    assert.equal(multiPills[0].classList.contains("xlc-multi-option-pill--selected"), true);
    assert.equal(multiPills[1].classList.contains("xlc-multi-option-pill--selected"), false);

    const confirmBtn = dlgEl.querySelectorAll("button").find((b) => b.textContent === "insert");
    confirmBtn.click();
    assert.equal(confirmedFills["启用开关"], "是");
    assert.equal(confirmedFills["渠道"], "微信");
});

test("Wave1A-P1-6: DockAndSlashService 降级复制时调用 restoreToken 且变量路径同步折叠光标到 capturedTarget", async () => {
    const {DockAndSlashService} = bundle.dockAndSlash;
    const {HostBridge} = bundle.commands;

    // 1. 验证 receipt.downgraded === true 时调用 restoreToken（无变量路径 & 含变量路径）
    let restoreCalls = 0;
    let commitCalls = 0;
    let syncedRange = null;
    const fakeCaretRange = {collapsed: true, cloneRange: () => fakeCaretRange};
    const capturedTarget = {editor: {protyle: {}}, handle: {old: true}, docId: "doc-1"};

    let confirmCb = null;
    const fakePlugin = {
        library: {
            getItem: async () => ({
                ok: true,
                data: {id: "item-1", title: "测试", itemType: "text", varCount: 0},
            }),
            getItemKramdown: async () => ({ok: true, data: "你好 {{xlc:ask:姓名}}"}),
            expandSnippetRefs: async (s) => s,
        },
        executor: {
            run: async () => ({ok: true, downgraded: true, message: "no-editor-copied"}),
        },
        state: {insert: {promptVariables: true}, variableMemory: {}},
        host: {
            captureInsertTarget: () => capturedTarget,
            releaseInsertTarget: () => {},
            syncInsertTargetRange: (target, range) => {
                syncedRange = {target, range};
                return target;
            },
        },
        i18nFn: () => (k) => k,
        notify: () => {},
        recordUsage: () => {},
        service: {touchRecent: () => {}},
        receiptText: (m) => m,
        notifyExternalDataChange: () => {},
        persistSoon: () => {},
    };
    const svc = new DockAndSlashService(fakePlugin);
    svc.promptVariableFill = (opts) => { confirmCb = opts.onConfirm; };

    const controls = {
        commitTokenRemoval: () => { commitCalls++; return true; },
        deferTokenRemoval: () => {},
        restoreToken: () => { restoreCalls++; },
        getCollapsedCaretRange: () => fakeCaretRange,
    };

    // 含变量路径：先触发，再确认
    await svc.quickInsertById("item-1", controls);
    assert.ok(confirmCb);
    await confirmCb({姓名: "张三"});
    assert.equal(commitCalls, 1);
    assert.equal(syncedRange.target, capturedTarget);
    assert.equal(syncedRange.range, fakeCaretRange);
    assert.equal(restoreCalls, 1, "变量路径降级复制时必须调用 restoreToken");

    // 无变量路径：直接降级也必须 restoreToken
    fakePlugin.library.getItemKramdown = async () => ({ok: true, data: "纯文本无变量"});
    await svc.quickInsertById("item-1", controls);
    assert.equal(restoreCalls, 2, "无变量路径降级复制时必须调用 restoreToken");

    // 验证 HostBridge.syncInsertTargetRange 在真实 protyle 上替换 __xlcFallbackRange
    const bridge = new HostBridge({}, {name: "xiaolv-common"});
    const newNode = {nodeType: 3};
    const protyleEl = {contains: (n) => n === newNode};
    const t2 = {editor: {protyle: {element: protyleEl}}, handle: {__xlcFallbackRange: {stale: true}}, docId: "doc-1"};
    const cloned = {collapsed: true, commonAncestorContainer: newNode, collapse: () => {}};
    const rawRange = {
        commonAncestorContainer: newNode,
        collapse: () => {},
        cloneRange: () => cloned,
    };
    bridge.syncInsertTargetRange(t2, rawRange);
    assert.equal(t2.handle.__xlcFallbackRange, cloned);
});

test("Wave1A-P1-7: ClipboardMonitor.syncSystemClipboard 在关闭状态绝不读取系统剪贴板", async (t) => {
    installDom(t);
    const {ClipboardMonitor} = bundle.clipboardMonitor;
    let readCalls = 0;
    Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
            clipboard: {
                readText: async () => {
                    readCalls++;
                    return "secret";
                },
            },
        },
    });
    let enabled = false;
    let history = [];
    const monitor = new ClipboardMonitor({
        isEnabled: () => enabled,
        getHistory: () => history,
        setHistory: (h) => { history = h; },
        getLimit: () => 20,
        persistSoon: () => {},
    });
    const resDisabled = await monitor.syncSystemClipboard();
    assert.equal(resDisabled, null);
    assert.equal(readCalls, 0, "剪贴板历史关闭时禁止调用 navigator.clipboard.readText");

    enabled = true;
    const resEnabled = await monitor.syncSystemClipboard();
    assert.equal(resEnabled, "secret");
    assert.equal(readCalls, 1);
    monitor.dispose();
});

test("Wave1A-P1-8: CaptureDialog 防异步重入与卸载孤儿弹窗，captureOmniWithForm 透传 sourceBlockId", async (t) => {
    installDom(t);
    const {CaptureDialog} = bundle.capture;
    const openCalls = [];
    const cap = new CaptureDialog({
        t: (k) => k,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => "doc-1",
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: (kind, msg) => openCalls.push({kind, msg}),
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        aiTidy: async () => ({ok: false, message: ""}),
        aiDraft: async () => ({ok: false, message: ""}),
        findDuplicate: async () => null,
    });

    // 验证 captureOmniWithForm 透传 sourceBlockId || targetBlockId
    let capturedSourceBlockId = "UNSET";
    cap.openForm = (_text, _type, sourceBlockId) => { capturedSourceBlockId = sourceBlockId; };
    cap.captureOmniWithForm({
        id: "xlc-omni-20260101120000-blk1234",
        blockId: "20260101120000-blk1234",
        libraryDocId: "20260101120000-doc1234",
        title: "标题",
        summary: "摘要",
        content: "正文",
        isOmni: true,
        itemType: "text",
        category: "笔记",
        tags: [],
        alias: "",
        createdAt: 0,
        updatedAt: 0,
        sourceDocId: "20260101120000-doc1234",
        sourceBlockId: "20260101120000-blk1234",
        targetBlockId: "20260101120000-blk1234",
    });
    assert.equal(capturedSourceBlockId, "20260101120000-blk1234");

    // 验证 openingForm 与 destroyed 状态门控
    const captureSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "capture.ts"), "utf8");
    assert.match(captureSrc, /public openingForm = false;/);
    assert.match(captureSrc, /public destroyed = false;/);
    assert.match(captureSrc, /if \(this\.formOpen \|\| this\.openingForm\)/);
    assert.match(captureSrc, /if \(this\.destroyed \|\| this\.formOpen\) return;/);
    cap.destroy();
    assert.equal(cap.destroyed, true);
    assert.equal(cap.openingForm, false);
});

test("Wave1A-P1-9: createKernelClient abort 时立即从 inFlight 删除旧 entry，快速退格不再命中已取消 Promise", async () => {
    const {createKernelClient, KernelCancelledError} = bundle.client;
    let callCount = 0;
    const resolvers = [];
    const client = createKernelClient({
        syncPost: async (url, data, ctx) => {
            callCount++;
            const idx = callCount;
            return await new Promise((resolve, reject) => {
                ctx.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), {name: "AbortError"})));
                resolvers.push({idx, data, resolve});
            });
        },
    });

    const p1 = client.request("searchDocs", {k: "a"}, {latest: true, raceKey: "omni.search"});
    const p2 = client.request("searchDocs", {k: "ab"}, {latest: true, raceKey: "omni.search"});
    // 紧接着同步退格回 "a"，此时 microtask finally 尚未运行
    const p3 = client.request("searchDocs", {k: "a"}, {latest: true, raceKey: "omni.search"});

    assert.notEqual(p3, p1, "被 abort 的旧请求不得被新请求复用");
    const p1Check = assert.rejects(p1, (err) => err instanceof KernelCancelledError);
    const p2Check = assert.rejects(p2, (err) => err instanceof KernelCancelledError);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(callCount, 3);

    await p1Check;
    await p2Check;
    resolvers[2].resolve({code: 0, msg: "", data: [{path: "/20260101120000-doc0001.sy", hPath: "/Doc", box: "nb1"}]});
    const res3 = await p3;
    assert.equal(Array.isArray(res3), true);
    assert.equal(res3.length, 1);
});

test("Wave1A-P1-10: 全局极速模式在窗内跳设置/新建/原块时传 destroy(true) 不误最小化主窗", (t) => {
    installDom(t);
    const FakeDialog = makeFakeDialogClass();
    const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: FakeDialog});
    let minimizeCount = 0;
    let setupOpened = 0;
    const dlg = new CommonSearchDialog({
        t: (k) => k,
        autoMinimizeOnDone: true,
        onReturnToBackground: () => { minimizeCount++; },
        search: async () => ({entries: [], truncated: false, total: 0}),
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getSort: () => "frecency",
        setSort: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getRecentQueries: () => [],
        addRecentQuery: () => {},
        removeRecentQuery: () => {},
        getFavorites: () => [],
        toggleFavorite: () => false,
        isFavorite: () => false,
        isSourceMissing: () => false,
        getUsage: () => ({}),
        getClipboardHistory: () => [],
        runAction: async () => ({ok: true, message: "ok"}),
        runActionWithFills: async () => ({ok: true, message: "ok"}),
        copyText: async () => true,
        copyProviderPayload: async () => true,
        insertProviderPayload: async () => true,
        insertRaw: async () => true,
        preview: async () => "",
        newItem: () => {},
        editItem: async () => {},
        deleteItem: async () => {},
        openSource: async () => ({ok: true, message: "ok"}),
        openSetup: () => { setupOpened++; },
        aiEnabled: () => false,
        hasActiveEditor: () => true,
        getProviders: () => [],
        getProviderResults: async () => [],
        aiSemantic: async () => ({ok: false, message: ""}),
        aiTransform: async () => ({ok: false, message: ""}),
        aiSuggestTags: async () => [],
        aiCustomTransform: async () => ({ok: false, message: ""}),
        getCustomTransforms: () => [],
        isMobile: () => false,
        close: () => {},
    });
    dlg.open();
    const gear = dlg.dialog.element.querySelector('[data-xlc-control="footer.settings"]');
    assert.ok(gear);
    gear.click();
    assert.equal(setupOpened, 1);
    assert.equal(minimizeCount, 0, "跳往设置时不得误触发 onReturnToBackground");

    // 正常销毁仍触发最小化
    dlg.open();
    dlg.destroy();
    assert.equal(minimizeCount, 1, "正常关闭极速窗应触发 onReturnToBackground");
});

test("Wave1A-P2-11..15: 悬浮窗/快编Tab/导出转义/变体刷新与tag-projection复制/设置scroll-spy清理", async (t) => {
    const {documentMock, activeRafs} = installDom(t);
    const FakeDialog = makeFakeDialogClass();

    // P2-11: desktop-float-window HTML 生成不包含渲染进程 sync writeText，且失败弹 toast + 保留 HTML
    const floatMod = loadSource("src/ui/desktop-float-window.ts");
    const html = floatMod.buildDesktopFloatHtml({entries: [], clips: [], categories: [], isDark: false});
    assert.equal(html.includes("var fallback = it.content"), false, "渲染进程不得抢写截断摘要");
    const floatSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "desktop-float-window.ts"), "utf8");
    assert.match(floatSrc, /remote\.clipboard\.write\(\{text: res\.text, html: res\.html\}\)/);
    assert.match(floatSrc, /notifyToast\(tr\("floatCopyFailed"\)\)/);

    // P2-12: quick-edit Tab 循环含 previewToggleBtn
    const quickEditSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "quick-edit.ts"), "utf8");
    assert.match(quickEditSrc, /\[textarea,\s*previewToggleBtn,\s*cancelBtn,\s*saveBtn\]/);

    // P2-13: buildMarkdownExport snippetNames 脱敏 + 注释防截断
    const {buildMarkdownExport} = bundle.exportMarkdown;
    const {parseMarkdownPack} = bundle.importMarkdown;
    const items = [{
        id: "xlc-20260101120000abcdef",
        blockId: "20260101120000-blk0001",
        libraryDocId: "20260101120000-doc0001",
        itemType: "markdown",
        title: "测试导出",
        alias: "a-->b",
        shortcode: "",
        tags: ["t1-->t2"],
        category: "cat<!--x",
        summary: "",
        url: "",
        targetBlockId: "",
        source: {},
        createdAt: 1,
        updatedAt: 1,
    }];
    const map = new Map([["xlc-20260101120000abcdef", "电话 13812345678\n<!-- xlc-item\n{{xlc:snippet:手机13812345678}}"]]);
    const exp = await buildMarkdownExport(items, map, async () => null, {
        pack: {name: "包名-->测试"},
        sanitizer: {maskPhone: true},
    });
    assert.equal(exp.snippetNames.some((s) => s.includes("13812345678")), false, "snippetNames 必须基于脱敏后文本提取");
    const mdText = Buffer.from(exp.entries.find((e) => e.name === "items.md").data).toString("utf8");
    const parsedPack = parseMarkdownPack(mdText);
    assert.equal(parsedPack.items.length, 1, "含 --> 与 <!-- xlc-item 的条目往返解析不得截断或误切");

    // P2-14: generateVariantsForItem 刷新 + tag-projection getStoredItemKramdown
    const ecoSrc = fs.readFileSync(path.join(ROOT, "src", "service", "ecosystem-handlers.ts"), "utf8");
    assert.match(ecoSrc, /if \(createdItems\.length > 0\)\s*\{\s*this\.plugin\.notifyExternalDataChange\(\);/);
    const {LibraryService} = bundle.library;
    const lib = new LibraryService({
        request: async (ep) => {
            if (ep === "getBlockKramdown") return {id: "20260101120000-blk0008", kramdown: "嵌套金句 #常用语#"};
            return null;
        },
    });
    const kdProj = await lib.getStoredItemKramdown({
        id: "xlc-tp-1",
        blockId: "20260101120000-blk0008",
        libraryDocId: "20260101120000-doc0008",
        itemType: "blockref",
        origin: "tag-projection",
        targetBlockId: "20260101120000-blk0008",
        title: "金句",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        source: {},
        createdAt: 0,
        updatedAt: 0,
    });
    assert.equal(kdProj.ok, true);
    assert.equal(kdProj.data.includes("#常用语#"), false, "tag-projection 必须剥离 #常用语# 投影标签");

    // P2-15: settings-dialog scroll-spy 销毁时解绑监听并取消 rAF
    const {openSettingsDialog} = loadSource("src/ui/settings-dialog.ts", {Dialog: FakeDialog});
    openSettingsDialog({
        t: (k) => k,
        notify: () => {},
        state: bundle.storage.normalizeState(null),
        getConfig: () => null,
        applyConfig: () => {},
        persistSoon: () => {},
        ai: {
            preflight: () => ({status: "disabled", models: []}),
            getConfig: () => ({enabled: false}),
            updateSettings: () => {},
        },
        registry: {list: () => [], restore: () => {}},
        library: {
            ensureIndex: async () => ({entries: [], truncated: false, stopped: false, errors: [], items: new Map()}),
            listNotebooks: async () => ({ok: true, data: []}),
            searchDocs: async () => ({ok: true, data: []}),
            getDocPath: async () => "",
        },
        exportBundle: async () => "",
        importBundleText: async () => ({}),
        importMarkdownItems: async () => ({}),
        fetchAssetBytes: async () => null,
        aiErrorText: () => "",
        applyPinyinAdapter: () => {},
    });
    const settingsDlg = FakeDialog.instances[FakeDialog.instances.length - 1];
    const scrollerEl = settingsDlg.element.querySelector(".xlc-settings");
    assert.equal(scrollerEl.scrollListenersCount, 1);
    scrollerEl.dispatchEvent({type: "scroll"});
    assert.equal(activeRafs.size, 1);
    settingsDlg.destroy();
    assert.equal(scrollerEl.scrollListenersCount, 0, "设置弹窗销毁后必须移除 scroll-spy 监听");
    assert.equal(activeRafs.size, 0, "设置弹窗销毁后必须 cancelAnimationFrame(spyFrame)");
    documentMock.body.children.length = 0;
});

test("Wave1A-DirectoryAndSync: 统一目录 🐴 小驴生态 + /07-小驴常用（兼容旧路径）与 onDataChanged 零写回同步重载", async () => {
    // 1. ecosystem-migration-kit 对齐 doc#58 v3
    assert.equal(migrationKit.DEFAULT_XIAOLV_NOTEBOOK_NAME, "🐴 小驴生态");
    assert.equal(migrationKit.STANDARD_SUBDIR_MAP["siyuan-checkin"].folder, "/01-小驴打卡");
    assert.equal(migrationKit.STANDARD_SUBDIR_MAP["siyuan-home"].folder, "/02-小驴管家");
    assert.equal(migrationKit.STANDARD_SUBDIR_MAP["siyuan-lv-cards"].folder, "/05-小驴闪卡");
    assert.equal(migrationKit.STANDARD_SUBDIR_MAP["xiaolv-common"].folder, "/07-小驴常用");
    assert.equal(migrationKit.STANDARD_SUBDIR_MAP["siyuan-speed-switch"].folder, "/08-小驴雷切");
    assert.ok(migrationKit.STANDARD_SUBDIR_MAP["xiaolv-common"].aliases.includes("/xiaolv-common"));
    assert.ok(migrationKit.STANDARD_SUBDIR_MAP["xiaolv-common"].aliases.includes("/common"));

    // 2. notebook 模式下兼容 /07-小驴常用 与旧英文路径 /xiaolv-common
    const {LibraryService} = bundle.library;
    const createdPaths = [];
    const kernel = {
        request: async (ep, payload) => {
            if (ep === "createNotebook") return {notebook: {id: "20260101120000"}};
            if (ep === "createDocWithMd") {
                createdPaths.push(payload.path);
                return "20260101120000-newdoc1";
            }
            if (ep === "listDocsByPath") {
                if (payload.path === "/") {
                    return {files: [
                        {id: "20260101120000-dir0001", name: "07-小驴常用", path: "/20260101120000-dir0001", subFileCount: 1},
                        {id: "20260101120000-dir0002", name: "xiaolv-common", path: "/20260101120000-dir0002", subFileCount: 1},
                    ]};
                }
                if (payload.path === "/20260101120000-dir0001") {
                    return {files: [{id: "20260101120000-sub0001", name: "常用库"}]};
                }
                if (payload.path === "/20260101120000-dir0002") {
                    return {files: [{id: "20260101120000-sub0002", name: "legacy"}]};
                }
            }
            if (ep === "getChildBlocks") return [];
            return null;
        },
    };
    const lib = new LibraryService(kernel);
    const created = await lib.createIndependentLibrary("🐴 小驴生态", "我的常用库");
    assert.equal(created.ok, true);
    assert.equal(createdPaths[0], "/07-小驴常用/我的常用库");

    lib.setConfig({
        configVersion: 1,
        mode: "notebook",
        notebookIds: ["20260101120000"],
        containerDocIds: [],
        configuredAt: Date.now(),
    });
    await lib.buildIndex();
    assert.equal(lib.isLibraryDoc("20260101120000-sub0001"), true);
    assert.equal(lib.isLibraryDoc("20260101120000-sub0002"), true);

    // 3. XiaolvCommonPlugin.onDataChanged 零写回并重载配置与状态
    const indexSrc = fs.readFileSync(path.join(ROOT, "src", "index.ts"), "utf8");
    assert.match(indexSrc, /async onDataChanged\(_reason\?: string\): Promise<void>/);
    const {default: XiaolvCommonPlugin} = loadSource("src/index.ts", {
        Plugin: class {
            constructor(opts = {}) {
                this.app = opts.app || {};
                this.id = opts.id || "xiaolv-common";
                this.name = opts.name || "xiaolv-common";
                this.i18n = {};
                this.data = {};
            }
        },
        fetchSyncPost: async () => ({code: 0, msg: "", data: null}),
    });
    const plugin = new XiaolvCommonPlugin({app: {}, id: "xiaolv-common", name: "xiaolv-common"});
    let saveCalls = 0;
    let refreshCalls = 0;
    plugin.unloading = false;
    plugin.config = {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20260101120000-olddoc1"], configuredAt: 1};
    plugin.state = bundle.storage.normalizeState(null);
    plugin.library = {invalidateIndex: () => {}, setConfig: (c) => { plugin._appliedCfg = c; }};
    plugin.searchCoordinator = {invalidatePreview: () => {}};
    plugin.searchDialog = {refreshAfterExternalChange: () => { refreshCalls++; }};
    plugin.dockAndSlash = {updateProtyleSlash: async () => {}, syncLaunchpadRegistry: () => {}};
    plugin.storageManager = new bundle.storageManager.StorageManager({
        writable: true,
        backend: {
            loadData: async (k) => {
                if (k.includes("config")) return {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20260101120000-newdoc2"], configuredAt: 2};
                if (k.includes("state")) return {schemaVersion: 2, favorites: ["xlc-synced-1"], recents: [], usage: {}, providers: {}, ai: {enabled: false}, search: {}, insert: {}};
                return null;
            },
            saveData: async () => { saveCalls++; },
        },
    });
    await plugin.onDataChanged("sync");
    assert.equal(saveCalls, 0, "onDataChanged 必须严格零写回");
    assert.equal(plugin.config.containerDocIds[0], "20260101120000-newdoc2");
    assert.deepEqual(plugin.state.favorites, ["xlc-synced-1"]);
    assert.equal(refreshCalls, 1);
});
