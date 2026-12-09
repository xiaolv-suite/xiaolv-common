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

function makeDomNode(tag = "div") {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const cls = new Set();
    const matchSingle = (node, sel) => {
        const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
        if (mAttr) {
            const attrKey = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            return node.dataset?.[attrKey] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
        }
        if (sel.startsWith(".")) return String(node.className || "").split(/\s+/).includes(sel.slice(1)) || node.classList?.contains(sel.slice(1));
        return false;
    };
    const matchSelector = (node, sel) => sel.split(/\s+/).every((part, idx, arr) => {
        if (idx === arr.length - 1) return matchSingle(node, part);
        return true;
    });
    const el = {
        tagName: tag.toUpperCase(),
        children,
        style: {
            setProperty(k, v) { this[k] = v; },
            removeProperty(k) { delete this[k]; },
        },
        dataset: {},
        hidden: false,
        disabled: false,
        checked: false,
        isConnected: true,
        textContent: "",
        innerHTML: "",
        placeholder: "",
        title: "",
        value: "",
        className: "",
        classList: {
            add: (...c) => c.forEach((x) => cls.add(x)),
            remove: (...c) => c.forEach((x) => cls.delete(x)),
            toggle: (c, f) => {
                const on = f === undefined ? !cls.has(c) : Boolean(f);
                if (on) cls.add(c); else cls.delete(c);
                return on;
            },
            contains: (c) => cls.has(c),
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null,
        removeAttribute: (k) => attrs.delete(k),
        addEventListener: (ev, fn) => {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        removeEventListener: () => {},
        dispatchEvent: (ev) => {
            for (const fn of listeners.get(ev?.type || ev) || []) {
                fn(typeof ev === "string" ? {type: ev, target: el} : ev);
            }
            return true;
        },
        click: () => (listeners.get("click") || []).forEach((fn) => fn({target: el, stopPropagation: () => {}, preventDefault: () => {}})),
        appendChild: (c) => { children.push(c); c.parentElement = el; return c; },
        append: (...cs) => cs.forEach((c) => el.appendChild(c)),
        insertBefore: (c) => { children.unshift(c); c.parentElement = el; return c; },
        replaceChildren: (...cs) => { children.length = 0; cs.forEach((c) => el.appendChild(c)); },
        remove: () => {},
        focus: () => {},
        closest: () => null,
        contains: (n) => n === el || children.some((c) => c.contains?.(n)),
        getBoundingClientRect: () => ({top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30}),
        querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
        querySelectorAll: (sel) => {
            const parts = sel.trim().split(/\s+/);
            const targetPart = parts[parts.length - 1];
            const out = [];
            const walk = (node) => {
                for (const c of node.children || []) {
                    if (matchSelector(c, targetPart)) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
    };
    return el;
}

function makeDialogClass() {
    return class {
        constructor() {
            const root = makeDomNode("div");
            root.className = "b3-dialog--open";
            const inner = makeDomNode("div");
            inner.className = "b3-dialog";
            const container = makeDomNode("div");
            container.className = "b3-dialog__container";
            const header = makeDomNode("div");
            header.className = "b3-dialog__header";
            const headerTitle = makeDomNode("div");
            headerTitle.className = "b3-dialog__header-title";
            header.appendChild(headerTitle);
            const body = makeDomNode("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            inner.appendChild(container);
            root.appendChild(inner);
            this.element = root;
        }
        destroy() {}
    };
}

function loadSource(relativePath, siyuanOverrides = {}, extraCode = "") {
    const sourcePath = path.join(ROOT, relativePath);
    const built = buildSync({
        stdin: {
            contents: fs.readFileSync(sourcePath, "utf8") + extraCode,
            resolveDir: path.dirname(sourcePath),
            sourcefile: sourcePath,
            loader: "ts",
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(ROOT, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan"
        ? {...require("./stub-siyuan.cjs"), Plugin: class {}, ...siyuanOverrides}
        : originalRequire(id));
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports;
}

const bundle = require("./.build/entry.cjs");

// ---------------------------------------------------------------------------
// P1-1: 中文库名一键新建独立常用库防崩溃
// ---------------------------------------------------------------------------
test("P1-1: hostSyncPost 不把 SyncPostContext 当 HTTP headers 传给 fetchSyncPost", async () => {
    const fetchCalls = [];
    const mod = loadSource("src/index.ts", {
        fetchSyncPost: async (url, data, headers, processArg, signal) => {
            fetchCalls.push({url, data, headers, processArg, signal});
            if (headers && typeof headers === "object") {
                for (const v of Object.values(headers)) {
                    if (/[^\x00-\xff]/.test(String(v))) {
                        throw new TypeError("Failed to execute 'fetch' on 'Window': String contains non ISO-8859-1 code point.");
                    }
                }
            }
            return {code: 0, msg: "", data: {notebook: {id: "20261125000001"}}};
        },
    });
    const ac = new AbortController();
    const res = await mod.hostSyncPost("/api/notebook/createNotebook", {name: "小驴常用"}, {
        signal: ac.signal,
        attempt: 0,
        timeoutMs: 5000,
        idempotencyKey: "independent:小驴常用:常用内容库",
    });
    assert.equal(res.code, 0);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].headers, undefined, "不得将上下文对象作为第 3 参数 headers 传给 fetchSyncPost");
    assert.equal(fetchCalls[0].signal, ac.signal);
});

test("P1-1: createIndependentLibrary 对中文库名生成纯 ASCII 幂等键", async () => {
    const seenKeys = [];
    const kernel = {
        async request(endpoint, _payload, opts = {}) {
            if (opts.idempotencyKey) seenKeys.push(opts.idempotencyKey);
            if (endpoint === "createNotebook") return {notebook: {id: "20261125101010", name: "小驴常用"}};
            if (endpoint === "createDocWithMd") return "20261125101011-aaaaaaa";
            return null;
        },
    };
    const svc = new bundle.library.LibraryService(kernel);
    const res = await svc.createIndependentLibrary("小驴常用", "常用内容库", {seedInitialDoc: true});
    assert.equal(res.ok, true);
    assert.equal(seenKeys.length, 2);
    for (const k of seenKeys) {
        assert.match(k, /^[\x21-\x7e]{8,128}$/, `幂等键必须为纯 ASCII: ${k}`);
    }
    const seenKeys2 = [];
    const svc2 = new bundle.library.LibraryService({
        async request(endpoint, _payload, opts = {}) {
            if (opts.idempotencyKey) seenKeys2.push(opts.idempotencyKey);
            if (endpoint === "createNotebook") return {notebook: {id: "20261125101012", name: "另一个中文库"}};
            if (endpoint === "createDocWithMd") return "20261125101013-bbbbbbb";
            return null;
        },
    });
    await svc2.createIndependentLibrary("另一个中文库", "常用内容库");
    assert.notEqual(seenKeys[0], seenKeys2[0]);
});

// ---------------------------------------------------------------------------
// P1-2: 钉住浮窗在途插入持 A 锁写 B 文档串写防护
// ---------------------------------------------------------------------------
test("P1-2: 钉住浮窗在途插入期间切换文档页签，严禁持 A 锁写入 B 文档", async () => {
    const origDoc = global.document;
    const origWin = global.window;
    try {
        global.document = {
            body: makeDomNode("body"),
            createElement: (tag) => makeDomNode(tag),
            addEventListener: () => {},
            removeEventListener: () => {},
            querySelector: (s) => global.document.body.querySelector(s),
            querySelectorAll: (s) => global.document.body.querySelectorAll(s),
            activeElement: null,
        };
        global.window = {
            siyuan: {zIndex: 200},
            innerWidth: 1280,
            innerHeight: 800,
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => true,
            getSelection: () => null,
        };

        const DOC_A = "20261125000001-docaaaa";
        const DOC_B = "20261125000002-docbbbb";
        let currentDoc = DOC_A;
        let seq = 1;
        const snapA = {editor: {id: "edA"}, handle: {id: "hA"}, docId: DOC_A};
        const snapB = {editor: {id: "edB"}, handle: {id: "hB"}, docId: DOC_B};
        const insertCalls = [];
        const clipboardCalls = [];
        const notifications = [];

        const {openSearchModal} = loadSource("src/service/search-modal.ts", {Dialog: makeDialogClass()});

        let releaseGate;
        const gate = new Promise((r) => { releaseGate = r; });
        const plugin = {
            unloading: false,
            sidecarReady: true,
            searchDialog: null,
            config: {mode: "doc", containerDocIds: [DOC_A], notebookIds: [], createdDocIds: [], configuredAt: 1},
            state: {
                favorites: [], recents: [], usage: {},
                search: {placeholders: false, pinyin: false, lastQuery: "", recentQueries: []},
                uiPrefs: {lastTypeFilter: "", lastTagFilter: "", lastCategoryFilter: ""},
                insert: {promptVariables: false},
                ai: {enabled: false, shareContent: false, customTransforms: []},
                sort: "manual",
                providers: [],
            },
            i18nFn: () => tZh,
            notify: (k, m) => notifications.push({k, m}),
            persistSoon: () => {},
            notifyExternalDataChange: () => {},
            recordUsage: () => {},
            service: {touchRecent: () => {}, toggleFavorite: () => true},
            registry: {listExecutable: () => []},
            missingSources: new Set(),
            searchCoordinator: {search: async () => ({entries: [], truncated: false, total: 0})},
            host: {
                isMobile: () => false,
                currentDocId: () => currentDoc,
                currentDocInfo: () => ({docId: currentDoc, hPath: currentDoc === DOC_A ? "/文档A" : "/文档B"}),
                hasActiveEditor: () => true,
                getSelectionSeq: () => seq,
                recordSelectionFromDOM: () => true,
                captureInsertTarget: () => (currentDoc === DOC_A ? snapA : snapB),
                canInsertAtTarget: (t) => Boolean(t && t.docId === currentDoc),
                releaseInsertTarget: () => {},
                insertMarkdown: (md, t) => { insertCalls.push({md, targetDocId: t?.docId ?? "UNDEFINED"}); return true; },
                writeClipboard: async (txt) => { clipboardCalls.push(txt); return true; },
            },
            executor: {
                renderProviderOutput: async (txt) => { await gate; return txt; },
            },
            library: {
                ensureIndex: async () => ({entries: [], truncated: false, errors: []}),
                getItem: async () => ({ok: false, message: "n/a"}),
            },
        };

        openSearchModal(plugin);
        for (let i = 0; i < 30 && !plugin.searchDialog; i++) {
            await new Promise((r) => setTimeout(r, 15));
        }
        const dlg = plugin.searchDialog;
        assert.ok(dlg, "openSearchModal 必须挂载真实 CommonSearchDialog");
        dlg.togglePinWindow();

        // 1. 用户在 Doc A 上触发插入（在异步 renderProviderOutput 阶段挂起）
        const pendingInsertA = dlg.deps.insertProviderPayload("来自A的片段");

        // 2. 在途期间切换到 Doc B 并刷新浮窗上下文
        currentDoc = DOC_B;
        seq += 1;
        dlg.syncActiveContextAfterTabSwitch();

        // 3. 放行 Doc A 在途插入：绝不能写入 Doc B，必须降级复制到剪贴板！
        releaseGate();
        const resA = await pendingInsertA;
        assert.equal(resA, true);
        assert.equal(insertCalls.length, 0, "切走后原在途插入绝不能串写到文档 B");
        assert.deepEqual(clipboardCalls, ["来自A的片段"]);
        assert.ok(notifications.some((n) => n.m.includes("原插入位置已失效")));

        // 4. 在 Doc B 上重新发起插入：正常写入 Doc B！
        const resB = await dlg.deps.insertProviderPayload("写入B的片段");
        assert.equal(resB, true);
        assert.deepEqual(insertCalls, [{md: "写入B的片段", targetDocId: DOC_B}], JSON.stringify({clipboardCalls, notifications}));
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

// ---------------------------------------------------------------------------
// P1-3: 钉住浮窗直接切换文档页签 & 切出插件页签回溯 & 按钮旁显示当前目标文档名
// ---------------------------------------------------------------------------
test("P1-3: HostBridge 校验可见性/活动编辑器，切页签未点正文可落入末端块，切出插件页签可回溯", () => {
    const origWin = global.window;
    const origDoc = global.document;
    try {
        const DOC_A = "20261125000011-docaaaa";
        const DOC_B = "20261125000012-docbbbb";
        let activeEditorFromHost = null;
        let allEditorsFromHost = [];

        const makeProtyle = (docId, title, hidden) => {
            const textNode = {nodeType: 3, isConnected: true};
            const editable = {
                isConnected: true,
                closest: (sel) => (sel.includes('[contenteditable="true"]') || sel.includes("[data-node-id]")) ? editable : null,
                contains: (n) => n === editable || n === textNode,
            };
            const wysiwygEl = {
                isConnected: true,
                closest: (sel) => (hidden && sel.includes(".fn__none")) ? wysiwygEl : null,
                querySelectorAll: () => [editable],
            };
            const protyleEl = {
                isConnected: true,
                closest: (sel) => (hidden && sel.includes(".fn__none")) ? protyleEl : null,
                contains: (n) => n === protyleEl || n === wysiwygEl || n === editable || n === textNode,
            };
            const handle = {id: `tracked-${docId}`};
            return {
                protyle: {
                    block: {rootID: docId},
                    disabled: false,
                    element: protyleEl,
                    wysiwyg: {element: wysiwygEl},
                    title: {editElement: {textContent: title}},
                    toolbar: {range: null},
                    trackRange: () => handle,
                    resolveTrackedRange: () => ({status: "resolved", range: {commonAncestorContainer: textNode}}),
                    releaseTrackedRange: () => {},
                    insert: () => {},
                },
                _setHidden(val) { hidden = val; },
            };
        };

        const edA = makeProtyle(DOC_A, "文档甲", false);
        const edB = makeProtyle(DOC_B, "文档乙", true);
        activeEditorFromHost = edA;
        allEditorsFromHost = [edA, edB];

        global.window = {getSelection: () => ({rangeCount: 0})};
        global.document = {
            createRange: () => {
                let target = null;
                return {
                    selectNodeContents(n) { target = n; },
                    collapse() {},
                    get commonAncestorContainer() { return target; },
                    get startContainer() { return target; },
                    cloneRange() { return this; },
                };
            },
        };

        const {HostBridge} = loadSource("src/service/commands.ts", {
            getActiveEditor: () => activeEditorFromHost,
            getAllEditor: () => allEditorsFromHost,
        });
        const host = new HostBridge({}, {});
        const snapA = host.captureInsertTarget();
        assert.equal(snapA.docId, DOC_A);
        assert.equal(host.canInsertAtTarget(snapA), true);

        // 1. 直接切换页签到文档 B（未点正文）
        edA._setHidden(true);
        edB._setHidden(false);
        activeEditorFromHost = edB;
        assert.equal(host.canInsertAtTarget(snapA), false, "切走后 A 快照必须判为不可用");
        const snapB = host.captureInsertTarget();
        assert.equal(snapB.docId, DOC_B);
        assert.equal(host.canInsertAtTarget(snapB), true);
        assert.equal(host.currentDocInfo()?.hPath, "文档乙");

        // 2. 切入插件页签（所有 Protyle 均被 .fn__none 隐藏，getActiveEditor 为 null）
        edB._setHidden(true);
        activeEditorFromHost = null;
        assert.equal(host.canInsertAtTarget(snapB), false);
        assert.equal(host.hasActiveEditor(), false);

        // 3. 切出插件页签回到文档 B（回溯最近可见 Protyle）
        edB._setHidden(false);
        assert.equal(host.hasActiveEditor(), true);
        assert.equal(host.currentDocInfo()?.docId, DOC_B);
        const recovered = host.captureInsertTarget();
        assert.equal(recovered.docId, DOC_B);
        assert.equal(host.canInsertAtTarget(recovered), true);
    } finally {
        global.window = origWin;
        global.document = origDoc;
    }
});

test("P1-3: 钉住浮窗在详情插入按钮旁显示当前目标文档名并随页签切换更新", async () => {
    const origDoc = global.document;
    const origWin = global.window;
    try {
        global.document = {
            body: makeDomNode("body"),
            createElement: (tag) => makeDomNode(tag),
            addEventListener: () => {},
            removeEventListener: () => {},
            querySelector: (s) => global.document.body.querySelector(s),
            querySelectorAll: (s) => global.document.body.querySelectorAll(s),
            activeElement: null,
        };
        global.window = {siyuan: {zIndex: 200}, innerWidth: 1280, innerHeight: 800, addEventListener: () => {}, removeEventListener: () => {}, getSelection: () => null};

        let docTitle = "需求说明书";
        let hasTarget = true;
        const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: makeDialogClass()});
        const dlg = new CommonSearchDialog({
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
            runAction: async () => ({ok: true, message: "inserted"}),
            runActionWithFills: async () => ({ok: true, message: "inserted"}),
            openSource: async () => ({ok: true, message: "opened"}),
            editItem: () => {},
            deleteItem: () => {},
            toggleFavorite: () => true,
            isFavorite: () => false,
            isSourceMissing: () => false,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            getSort: () => "manual",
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
            aiSemantic: async () => ({ok: false, message: "disabled"}),
            aiTransform: async () => ({ok: false, message: "disabled"}),
            aiTransformCustom: async () => ({ok: false, message: "disabled"}),
            listCustomTransforms: () => [],
            getUsage: () => ({}),
            hasActiveEditor: () => hasTarget,
            hasInsertTarget: () => hasTarget,
            getDocumentContext: () => (hasTarget ? {docId: "20261125000001-aaaaaaa", title: docTitle, hPath: `/${docTitle}`} : {}),
        });
        dlg.open();
        const badge = dlg.dialog.element.querySelector('[data-xlc-control="preview.target-doc"]');
        assert.ok(badge, "预览区操作栏必须包含目标文档指示标签");
        assert.equal(badge.hidden, true, "未钉住时默认隐藏");

        dlg.togglePinWindow();
        assert.equal(badge.hidden, false);
        assert.equal(badge.textContent, "→ 需求说明书");

        docTitle = "会议纪要";
        dlg.syncActiveContextAfterTabSwitch();
        assert.equal(badge.textContent, "→ 会议纪要");

        hasTarget = false;
        dlg.syncActiveContextAfterTabSwitch();
        assert.equal(badge.textContent, "无目标文档");
        await new Promise((r) => setTimeout(r, 20));
        dlg.destroy();
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

// ---------------------------------------------------------------------------
// P1-4: 剪贴板 $&/$$ 替换损坏 + 变量 fills 宏二次注入防护
// ---------------------------------------------------------------------------
test("P1-4: ActionExecutor 防止剪贴板 $&/$$ 替换损坏及 fills 宏/光标二次注入", async () => {
    const DOC = "20261125000021-doc0001";
    const B1 = "20261125000022-blk0001";
    const template = "日期={{xlc:date}}，选区={{xlc:selection}}，剪贴板={{xlc:clipboard}}，备注={{xlc:ask:备注}}，光标={{xlc:cursor}}END";
    let insertedMd = "";
    let insertedCursorOffset = null;

    const kernel = {
        async request(ep, p) {
            if (ep === "getChildBlocks") return [{id: B1, type: "p"}];
            if (ep === "getBlockKramdown") return {id: p.id, kramdown: template};
            if (ep === "checkBlocksExist") return {[B1]: true, [DOC]: true};
            return null;
        },
    };
    const lib = new bundle.library.LibraryService(kernel);
    const host = {
        hasActiveEditor: () => true,
        isMobile: () => false,
        currentDocId: () => DOC,
        captureInsertTarget: () => ({editor: {id: "ed"}, handle: {id: "h"}, docId: DOC}),
        canInsertAtTarget: () => true,
        releaseInsertTarget: () => {},
        insertMarkdown: (md, _t, offset) => { insertedMd = md; insertedCursorOffset = offset; return true; },
        writeClipboard: async () => true,
    };
    const exec = new bundle.commands.ActionExecutor(lib, host, () => {}, undefined, {
        enabled: () => true,
        now: () => new Date(2026, 10, 25, 10, 0, 0),
        currentDoc: async () => ({title: "T", path: "/T"}),
        clipboard: async () => "特价 $& 优惠 $$ 88 $1 {{xlc:date}}",
        selection: () => "选区{{xlc:clipboard}} $& {{date+1d}}",
    });

    const item = {
        id: "xlc-p140001", blockId: B1, libraryDocId: DOC, itemType: "text",
        title: "P1-4", alias: "", tags: [], category: "", summary: "", varCount: 1,
        source: {sourceDocId: DOC, sourceBlockId: B1, sourceType: "manual"},
        url: "", targetBlockId: "", createdAt: 1, updatedAt: 1, droppedFields: [],
    };
    const receipt = await exec.run(item, "insert", {
        fills: {备注: "禁止展开 {{xlc:date}} {{xlc:clipboard}} {{xlc:ask:子变量}} {{xlc:cursor}} $&"},
    });
    assert.equal(receipt.ok, true);
    const expected = "日期=2026-11-25，选区=选区{{xlc:clipboard}} $& {{date+1d}}，剪贴板=特价 $& 优惠 $$ 88 $1 {{xlc:date}}，备注=禁止展开 {{xlc:date}} {{xlc:clipboard}} {{xlc:ask:子变量}} {{xlc:cursor}} $&，光标=END";
    assert.equal(insertedMd, expected);
    assert.equal(insertedCursorOffset, expected.length - "END".length);

    const rendered = await exec.renderForInsert(template, item, {
        备注: "直插 {{xlc:date}} {{xlc:clipboard}} $&",
    });
    assert.equal(rendered, "日期=2026-11-25，选区=选区{{xlc:clipboard}} $& {{date+1d}}，剪贴板=特价 $& 优惠 $$ 88 $1 {{xlc:date}}，备注=直插 {{xlc:date}} {{xlc:clipboard}} $&，光标=END");
});

// ---------------------------------------------------------------------------
// P1-5: AI 错误中文映射 + lvAi.chat 旁路门禁 + 设置页 AI 标签体检动态显现
// ---------------------------------------------------------------------------
test("P1-5: AiUnavailableError 全部映射为中文引导，且 lvAi.chat 旁路函数严格守门禁", async () => {
    const reasons = [
        ["disabled", zhI18n.aiDisabled],
        ["not-configured", zhI18n.aiNotConfigured],
        ["empty-response", zhI18n.aiEmpty],
        ["parse", zhI18n.aiParseFailed],
        ["timeout", zhI18n.aiTimeout],
        ["content-not-allowed", zhI18n.aiContentNotAllowed],
        ["content-too-long", zhI18n.aiContentTooLong.replace("%s", "4000")],
        ["transport", zhI18n.aiTransport],
    ];
    for (const [reason, expected] of reasons) {
        const err = new bundle.ai.AiUnavailableError(reason);
        assert.equal(bundle.errors.formatAiError(err, tZh), expected);
    }

    const origFetch = global.fetch;
    let fetchCount = 0;
    global.fetch = async () => { fetchCount += 1; throw new Error("must not call fetch"); };
    try {
        await assert.rejects(() => bundle.ai.aiSmartExpandTemplate("hello {{xlc:ask:x}}", {}), (e) => e.reason === "disabled");
        await assert.rejects(() => bundle.ai.aiSmartFillVariables("hello {{xlc:ask:x}}", {}, {enabled: false, shareContent: true}), (e) => e.reason === "disabled");
        await assert.rejects(() => bundle.ai.aiGenerateSnippetVariants("T", "C", {enabled: true, shareContent: false}), (e) => e.reason === "content-not-allowed");
        assert.equal(fetchCount, 0);
    } finally {
        global.fetch = origFetch;
    }
});

test("P1-5 & P2-5: 设置页开启 AI 后标签体检动态显现，且不含「无脑」不当文案", () => {
    const settingsSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.equal(settingsSrc.includes("无脑"), false, "设置页文案不得包含「无脑」");
    assert.match(settingsSrc, /data-xlc-control="settings\.data\.tagAudit"/);
    assert.match(settingsSrc, /auditBtn\.hidden = !aiEnabledBox\.checked;/);
    assert.match(settingsSrc, /auditBtn\.style\.display = aiEnabledBox\.checked \? "" : "none";/);
});

// ---------------------------------------------------------------------------
// P1-6: 清除已退役 siyuan-exoskeleton 活跃注册与启动探测
// ---------------------------------------------------------------------------
test("P1-6: DockAndSlashService 不再向罗盘注册 siyuan-exoskeleton 或触发启动探测", () => {
    const dockSrc = fs.readFileSync(path.join(ROOT, "src", "service", "dock-and-slash.ts"), "utf8");
    assert.equal(dockSrc.includes("siyuan-exoskeleton"), false);
    assert.equal(dockSrc.includes("maybeLaunchExoskeleton"), false);

    const regCalls = [];
    const mod = loadSource("src/service/dock-and-slash.ts", {}, "\nexport {lvLaunchpad} from '../libs/lv-notice-kit';");
    const origRegister = mod.lvLaunchpad.register;
    mod.lvLaunchpad.register = (item) => { regCalls.push(item.id); return () => {}; };
    try {
        const dock = new mod.DockAndSlashService({
            host: {isMobile: () => false},
            library: {getIndex: () => ({items: new Map()})},
            i18nFn: () => tZh,
        });
        dock.syncLaunchpadRegistry();
    } finally {
        mod.lvLaunchpad.register = origRegister;
    }
    assert.deepEqual(regCalls, ["xiaolv-common"]);
});

// ---------------------------------------------------------------------------
// P2-2: frecency / frequent 排序在有关键词搜索时必须优先关键词相关性
// ---------------------------------------------------------------------------
test("P2-2: frecency/frequent 排序在有关键词时保持相关性优先，浏览态按热度/频次排序", () => {
    const mk = (id, title, summary) => ({
        id, blockId: "20261125000031-aaaaaaa", libraryDocId: "20261125000030-ddddddd",
        itemType: "text", title, alias: "", tags: [], category: "", summary,
        createdAt: 1, updatedAt: 1,
    });
    const entries = [
        mk("xlc-summary-hit", "通用工作模板", "包含发票报销说明"),
        mk("xlc-title-hit", "发票报销", "常用报销"),
    ];
    const now = Date.now();
    for (const sort of ["frecency", "frequent"]) {
        const ctx = {
            favorites: new Set(),
            recents: new Map([["xlc-summary-hit", now - 1000], ["xlc-title-hit", now - 86_400_000]]),
            usage: new Map([["xlc-summary-hit", 100], ["xlc-title-hit", 1]]),
            sort,
            now,
        };
        const browse = bundle.search.searchEntries(entries, {text: "", scope: "all"}, ctx);
        assert.equal(browse[0].entry.id, "xlc-summary-hit", `${sort} 浏览态应按频次/热度优先`);
        const query = bundle.search.searchEntries(entries, {text: "发票", scope: "all"}, ctx);
        assert.equal(query[0].entry.id, "xlc-title-hit", `${sort} 关键词搜索必须相关性优先`);
    }
});

// ---------------------------------------------------------------------------
// P2-3: StorageManager saveWithRetry 串行写队列防旧快照覆盖自定义排序
// ---------------------------------------------------------------------------
test("P2-3: StorageManager 并发写入严格串行排队，慢速旧快照绝不覆盖新自定义排序", async () => {
    let releaseFirstSave;
    const firstSaveGate = new Promise((r) => { releaseFirstSave = r; });
    const persisted = [];
    let callIdx = 0;

    const mgr = new bundle.storageManager.StorageManager({
        writable: true,
        backend: {
            loadData: async () => null,
            saveData: async (key, data) => {
                const myIdx = ++callIdx;
                if (myIdx === 1) await firstSaveGate;
                persisted.push({key, order: {...(data.customItemOrder || {})}});
                return {code: 0};
            },
        },
    });

    const oldSnap = bundle.storage.normalizeState({customItemOrder: {"xlc-a": 0, "xlc-b": 1}});
    const newSnap = bundle.storage.normalizeState({customItemOrder: {"xlc-b": 0, "xlc-a": 1}});

    const p1 = mgr.saveStateNow(oldSnap);
    const p2 = mgr.saveStateNow(newSnap);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(callIdx, 1, "同键第二次保存必须等待第一次完成后再启动");

    releaseFirstSave();
    const [ok1, ok2] = await Promise.all([p1, p2]);
    assert.equal(ok1, true);
    assert.equal(ok2, true);
    assert.equal(persisted.length, 2);
    assert.deepEqual(persisted[1].order, {"xlc-b": 0, "xlc-a": 1}, "最终落盘必须保留最新自定义排序");
});

// ---------------------------------------------------------------------------
// P2-1 / P2-4 / P2-5: 详情插入防重入与回执真实性、移动端短 placeholder 与防溢界、开关间距与双复制去重
// ---------------------------------------------------------------------------
test("P2-1 & P2-4 & P2-5: 详情插入防重入/假成功修复、双复制按钮去重、移动短 placeholder 与设置间距", async () => {
    const origDoc = global.document;
    const origWin = global.window;
    try {
        global.document = {
            body: makeDomNode("body"),
            createElement: (tag) => makeDomNode(tag),
            addEventListener: () => {},
            removeEventListener: () => {},
            querySelector: (s) => global.document.body.querySelector(s),
            querySelectorAll: (s) => global.document.body.querySelectorAll(s),
            activeElement: null,
        };
        global.window = {siyuan: {zIndex: 200}, innerWidth: 1280, innerHeight: 800, addEventListener: () => {}, removeEventListener: () => {}, getSelection: () => null};

        let releaseInsert;
        const insertGate = new Promise((r) => { releaseInsert = r; });
        let providerInsertCalls = 0;
        let hasEditor = false;
        const notices = [];

        const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: makeDialogClass()});
        const dlg = new CommonSearchDialog({
            t: tZh,
            notify: (k, m) => notices.push({k, m}),
            search: async () => ({entries: [], truncated: false, total: 0}),
            searchDocs: async () => [],
            insertToDoc: async () => true,
            duplicateItem: async () => {},
            saveTransformed: async () => {},
            getTags: async () => [],
            getCategories: async () => [],
            preview: async () => "",
            runAction: async () => ({ok: true, message: "inserted"}),
            runActionWithFills: async () => ({ok: true, message: "inserted"}),
            openSource: async () => ({ok: true, message: "opened"}),
            editItem: () => {},
            deleteItem: () => {},
            toggleFavorite: () => true,
            isFavorite: () => false,
            isSourceMissing: () => false,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            getSort: () => "manual",
            setSort: () => {},
            promptVariables: () => false,
            newItem: () => {},
            insertRaw: async () => true,
            copyText: async () => true,
            insertProviderPayload: async () => { providerInsertCalls += 1; await insertGate; return false; },
            copyProviderPayload: async () => true,
            providerSearch: async () => [{providerId: "p1", providerName: "P1", title: "行1", payload: "ok"}],
            openSetup: () => {},
            close: () => {},
            isMobile: () => false,
            aiEnabled: () => false,
            aiSemantic: async () => ({ok: false, message: "disabled"}),
            aiTransform: async () => ({ok: false, message: "disabled"}),
            aiTransformCustom: async () => ({ok: false, message: "disabled"}),
            listCustomTransforms: () => [],
            getUsage: () => ({}),
            hasActiveEditor: () => hasEditor,
            hasInsertTarget: () => hasEditor,
        });
        dlg.open();
        await new Promise((r) => setTimeout(r, 20));
        dlg.togglePinWindow();

        // P2-5: 无活动编辑器时主按钮变为「复制」，右侧「复制」按钮隐藏防重复
        const insertBtn = dlg.dialog.element.querySelector('[data-xlc-control="preview.insert"]');
        const copyBtn = dlg.dialog.element.querySelector('[data-xlc-control="preview.copy"]');
        assert.equal(insertBtn.textContent, "复制");
        assert.equal(copyBtn.style.display, "none");

        hasEditor = true;
        dlg.syncActiveContextAfterTabSwitch();
        assert.equal(insertBtn.textContent, "插入");
        assert.equal(copyBtn.style.display, "");

        // P2-1: 提供方行点击详情「插入」防重入锁 + 加载禁用 + false 不误报「已插入」
        dlg.providerRows = [{providerId: "p1", providerName: "P1", title: "行1", payload: "ok"}];
        dlg.activeProvider = 0;
        notices.length = 0;
        insertBtn.click();
        assert.equal(insertBtn.disabled, true, "在途期间插入按钮必须禁用");
        assert.equal(insertBtn.getAttribute("aria-busy"), "true");
        insertBtn.click(); // 连击应被拦截
        assert.equal(providerInsertCalls, 1);

        releaseInsert();
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(insertBtn.disabled, false);
        assert.equal(notices.some((n) => n.m.includes("已插入")), false, "返回 false 绝不能误报已插入");

        // P2-4: 移动端搜索框收短 placeholder
        const mobileDlg = new CommonSearchDialog({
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
            runAction: async () => ({ok: true, message: "copied"}),
            runActionWithFills: async () => ({ok: true, message: "copied"}),
            openSource: async () => ({ok: true, message: "opened"}),
            editItem: () => {},
            deleteItem: () => {},
            toggleFavorite: () => true,
            isFavorite: () => false,
            isSourceMissing: () => false,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            getSort: () => "manual",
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
            isMobile: () => true,
            aiEnabled: () => false,
            aiSemantic: async () => ({ok: false, message: "disabled"}),
            aiTransform: async () => ({ok: false, message: "disabled"}),
            aiTransformCustom: async () => ({ok: false, message: "disabled"}),
            listCustomTransforms: () => [],
            getUsage: () => ({}),
        });
        mobileDlg.open();
        const mobileInput = mobileDlg.dialog.element.querySelector('[data-xlc-control="search.input"]');
        assert.equal(mobileInput.placeholder, zhI18n.searchPlaceholderMobile);
        assert.ok(mobileInput.placeholder.length <= 16, "移动端 placeholder 必须精简不溢界");
        await new Promise((r) => setTimeout(r, 20));
        mobileDlg.destroy();
        dlg.destroy();

        // P2-4 & P2-5: SCSS 样式规则验证
        const indexScss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
        const tokensScss = fs.readFileSync(path.join(ROOT, "src", "styles", "tokens-r187.scss"), "utf8");
        assert.match(indexScss, /\.xlc-setting-sub\s*\{\s*display:\s*block;/);
        assert.match(tokensScss, /\.xlc-setting-sub\s*\{\s*display:\s*block;/);
        assert.match(indexScss, /\.xlc-dialog--mobile\s*\{[\s\S]*?overflow-x:\s*hidden;[\s\S]*?\.xlc-filters\s*\{[\s\S]*?flex-wrap:\s*wrap;/);
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});
