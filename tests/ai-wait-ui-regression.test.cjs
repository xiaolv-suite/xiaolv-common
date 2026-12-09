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
    let _className = "";
    let _innerHTML = "";

    const syncClassSet = (val) => {
        cls.clear();
        for (const token of String(val || "").split(/\s+/).filter(Boolean)) {
            cls.add(token);
        }
    };

    const matchSingle = (node, sel) => {
        if (!node || typeof node !== "object") return false;
        const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
        if (mAttr) {
            const attrKey = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            return node.dataset?.[attrKey] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
        }
        if (sel.startsWith("#")) return node.id === sel.slice(1);
        if (sel.startsWith(".")) return String(node.className || "").split(/\s+/).includes(sel.slice(1)) || node.classList?.contains(sel.slice(1));
        return String(node.tagName || "").toLowerCase() === sel.toLowerCase();
    };
    const matchSelector = (node, sel) => sel.split(/\s+/).every((part, idx, arr) => {
        if (idx === arr.length - 1) return matchSingle(node, part);
        return true;
    });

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
        isConnected: true,
        textContent: "",
        placeholder: "",
        title: "",
        value: "",
        parentElement: null,
        get parentNode() { return el.parentElement; },
        get firstChild() { return children[0] ?? null; },
        get className() { return _className; },
        set className(val) {
            _className = String(val || "");
            syncClassSet(_className);
        },
        get innerHTML() { return _innerHTML; },
        set innerHTML(val) {
            _innerHTML = String(val || "");
            if (_innerHTML === "") {
                for (const c of children) c.parentElement = null;
                children.length = 0;
            }
        },
        classList: {
            add: (...c) => {
                c.forEach((x) => cls.add(x));
                _className = Array.from(cls).join(" ");
            },
            remove: (...c) => {
                c.forEach((x) => cls.delete(x));
                _className = Array.from(cls).join(" ");
            },
            toggle: (c, f) => {
                const on = f === undefined ? !cls.has(c) : Boolean(f);
                if (on) cls.add(c); else cls.delete(c);
                _className = Array.from(cls).join(" ");
                return on;
            },
            contains: (c) => cls.has(c),
        },
        setAttribute: (k, v) => {
            if (k === "id") el.id = String(v);
            attrs.set(k, String(v));
        },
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
            for (const fn of listeners.get(ev?.type || ev) || []) {
                fn(typeof ev === "string" ? {type: ev, target: el} : ev);
            }
            return true;
        },
        click: () => (listeners.get("click") || []).forEach((fn) => fn({target: el, stopPropagation: () => {}, preventDefault: () => {}})),
        appendChild: (c) => {
            if (c && typeof c === "object") {
                if (c.parentElement && c.parentElement !== el) c.remove?.();
                children.push(c);
                c.parentElement = el;
            }
            return c;
        },
        append: (...cs) => cs.forEach((c) => el.appendChild(c)),
        insertBefore: (c, ref) => {
            if (!c || typeof c !== "object") return c;
            const idx = ref ? children.indexOf(ref) : -1;
            if (idx >= 0) children.splice(idx, 0, c);
            else children.unshift(c);
            c.parentElement = el;
            return c;
        },
        replaceChildren: (...cs) => {
            for (const c of children) c.parentElement = null;
            children.length = 0;
            cs.forEach((c) => el.appendChild(c));
        },
        remove: () => {
            const p = el.parentElement;
            if (p && Array.isArray(p.children)) {
                const idx = p.children.indexOf(el);
                if (idx >= 0) p.children.splice(idx, 1);
            }
            el.parentElement = null;
        },
        focus: () => {},
        scrollIntoView: () => {},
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

function createSharedDom() {
    const docEl = makeDomNode("html");
    const head = makeDomNode("head");
    const body = makeDomNode("body");
    docEl.append(head, body);
    const doc = {
        documentElement: docEl,
        head,
        body,
        activeElement: null,
        createElement: (tag) => makeDomNode(tag),
        createTextNode: (txt) => makeDomNode("#text"),
        getElementById: (id) => docEl.querySelector(`#${id}`),
        querySelector: (sel) => docEl.querySelector(sel),
        querySelectorAll: (sel) => docEl.querySelectorAll(sel),
        addEventListener: () => {},
        removeEventListener: () => {},
    };
    return {docEl, head, body, doc};
}

function installGlobalDom(t) {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevFetch = global.fetch;
    const prevGetComputedStyle = global.getComputedStyle;
    // 复用同一份 document：lv-kit 在模块加载时捕获 DOC，换成新对象会让 chunk 永远看不到测试 DOM。
    const {docEl, head, body, doc} = SHARED_DOM;
    head.replaceChildren();
    body.replaceChildren();
    doc.activeElement = null;
    const win = {
        __LV_KIT_CHUNKS__: {
            "lv-kit-ai-hub": require(path.join(ROOT, "public", "lv-kit-ai-hub.js")),
        },
        document: doc,
        localStorage: {
            _map: new Map(),
            getItem(k) { return this._map.get(k) ?? null; },
            setItem(k, v) { this._map.set(k, String(v)); },
            removeItem(k) { this._map.delete(k); },
        },
        getComputedStyle: () => ({overflowY: "auto"}),
        addEventListener: () => {},
        removeEventListener: () => {},
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
    };
    global.document = doc;
    global.window = win;
    global.getComputedStyle = win.getComputedStyle;
    t.after(() => {
        try { win.__LV_TICKER__?.destroy?.(); } catch {}
        global.document = prevDoc;
        global.window = prevWin;
        global.fetch = prevFetch;
        global.getComputedStyle = prevGetComputedStyle;
    });
    return {doc, body, head, win};
}

function makeDialogClass(t) {
    const instances = [];
    class FakeDialog {
        constructor(opts = {}) {
            this._opts = opts;
            this.destroyed = false;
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
            global.document?.body?.appendChild?.(root);
            instances.push(this);
        }
        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.element.remove();
            this._opts.destroyCallback?.();
        }
    }
    FakeDialog.instances = instances;
    t?.after?.(() => {
        for (const inst of instances) {
            try { inst.destroy(); } catch {}
        }
    });
    return FakeDialog;
}

function loadSource(relativePath, siyuanOverrides = {}) {
    const sourcePath = path.join(ROOT, relativePath);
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

// 必须在加载 bundle 前装好 document：lv-kit 在模块顶层捕获 DOC，晚装会让 AI 等待卡/通知宿主永远为空。
const SHARED_DOM = createSharedDom();
global.document = SHARED_DOM.doc;
global.window = {document: SHARED_DOM.doc, setTimeout, clearTimeout, setInterval, clearInterval};
const bundle = require("./.build/entry.cjs");

test("AIWAIT-COMMON-001: AiAssistant 透传 AbortSignal 并映射取消错误", async (t) => {
    installGlobalDom(t);
    const {lvAi} = bundle.lvNoticeKit;
    lvAi.setConfig({apiKey: "sk-test", endpoint: "https://api.example.com/v1", model: "test-model"});
    const captured = [];
    global.fetch = (url, options) => {
        if (String(url).startsWith("/api/")) {
            return Promise.resolve({ok: true, status: 200, async json() { return {code: 0, data: {}}; }});
        }
        captured.push({url, options, signal: options?.signal});
        return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () => {
                const err = new Error("Aborted");
                err.name = "AbortError";
                reject(err);
            }, {once: true});
        });
    };
    const assistant = new bundle.ai.AiAssistant({
        request: async () => [],
    }, {enabled: true, shareContent: true});

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
        () => assistant.transform("polish", "原文", preAborted.signal),
        (err) => err.reason === "cancelled",
    );
    assert.equal(captured.length, 0, "已中止的 signal 不应发起底层传输请求");

    const liveCtrl = new AbortController();
    const pending = assistant.transform("polish", "原文内容", liveCtrl.signal);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(captured.length, 1);
    assert.ok(captured[0].signal, "必须向 lvAi.chat / fetch 透传 AbortSignal");
    liveCtrl.abort();
    await assert.rejects(() => pending, (err) => err.reason === "cancelled");
    assert.equal(bundle.errors.formatAiError(new bundle.ai.AiUnavailableError("cancelled"), tZh), tZh("aiCancelled"));
});

test("AIWAIT-COMMON-002: CaptureDialog AI 整理与 AI 草稿挂载 .lv-ai-thinking 卡片并支持 AbortSignal 取消", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mod = loadSource("src/ui/capture-dialog.ts", {Dialog});
    const tidySignals = [];
    const draftSignals = [];
    const notices = [];
    let resolveTidy;
    let resolveDraft;

    const host = {formOpen: false, currentDialog: null, deps: null};
    const deps = {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: (kind, message) => notices.push({kind, message}),
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => true,
        aiTidy: (_content, opts) => {
            tidySignals.push(opts?.signal);
            return new Promise((r) => { resolveTidy = r; });
        },
        aiDraft: (_desc, opts) => {
            draftSignals.push(opts?.signal);
            return new Promise((r) => { resolveDraft = r; });
        },
        findDuplicate: async () => null,
    };
    host.deps = deps;

    mod.openCaptureFormDialog(host, deps, "这是一段待整理的文本", "text", null);
    const dlgEl = Dialog.instances[0].element;

    // 1. AI 整理
    const tidyBtn = dlgEl.querySelector('[data-xlc-control="capture.ai.tidy"]');
    tidyBtn.click();
    assert.equal(tidySignals.length, 1);
    assert.ok(tidySignals[0] instanceof AbortSignal);
    assert.equal(tidySignals[0].aborted, false);
    const tidyCard = dlgEl.querySelector('[data-xlc-control="capture.ai.tidy.thinking"] .lv-ai-thinking');
    assert.ok(tidyCard, "AI 整理必须挂载设计态 .lv-ai-thinking 卡片");
    const tidyCancel = tidyCard.querySelector(".lv-ai-thinking__cancel");
    assert.ok(tidyCancel, "AI 整理思考卡必须包含取消按钮");
    tidyCancel.click();
    assert.equal(tidySignals[0].aborted, true, "点击取消按钮必须立即中止 AI 整理 AbortSignal");
    assert.equal(dlgEl.querySelector('[data-xlc-control="capture.ai.tidy.thinking"]').hidden, true);
    resolveTidy?.({ok: true, title: "应被忽略"});

    // 2. AI 草稿
    const draftInput = dlgEl.querySelector('[data-xlc-control="capture.ai.draft.description"]');
    draftInput.value = "周报模板";
    draftInput.dispatchEvent({type: "input", target: draftInput});
    const draftBtn = dlgEl.querySelector('[data-xlc-control="capture.ai.draft.generate"]');
    draftBtn.click();
    assert.equal(draftSignals.length, 1);
    assert.ok(draftSignals[0] instanceof AbortSignal);
    const draftCard = dlgEl.querySelector('[data-xlc-control="capture.ai.draft.thinking"] .lv-ai-thinking');
    assert.ok(draftCard, "AI 草稿必须挂载设计态 .lv-ai-thinking 卡片");
    const draftCancel = draftCard.querySelector(".lv-ai-thinking__cancel");
    draftCancel.click();
    assert.equal(draftSignals[0].aborted, true, "点击取消按钮必须立即中止 AI 草稿 AbortSignal");
    resolveDraft?.({ok: true, text: "应被忽略"});

    assert.ok(notices.some((n) => n.message === tZh("aiCancelled")));
    Dialog.instances[0].destroy();
});

test("AIWAIT-COMMON-003: SearchDialog ? 语义搜索与 AI 变换均挂载 .lv-ai-thinking 卡片并支持真取消", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mod = loadSource("src/ui/dialog.ts", {Dialog});
    const semanticSignals = [];
    const transformSignals = [];
    let resolveSemantic;
    let resolveTransform;

    const sampleEntry = {
        id: "xlc-test-1",
        blockId: "20261126000001-aaaaaaa",
        libraryDocId: "20261126000000-bbbbbbb",
        title: "周报模版",
        content: "本周完成事项",
        summary: "本周完成事项",
        itemType: "text",
        category: "工作",
        tags: ["工作"],
        alias: "",
        createdAt: 1,
        updatedAt: 1,
    };

    const dlg = new mod.CommonSearchDialog({
        t: tZh,
        search: async () => ({entries: [sampleEntry], total: 1, truncated: false, loading: false}),
        preview: async () => "本周完成事项",
        runAction: async () => ({ok: true, mode: "copy", message: "ok"}),
        runActionWithFills: async () => ({ok: true, mode: "copy", message: "ok"}),
        execute: async () => ({ok: true, mode: "copy", message: "ok"}),
        copyText: async () => true,
        insertProviderPayload: async () => true,
        copyProviderPayload: async () => true,
        providerSearch: async () => [],
        runProvider: async () => {},
        openSettings: () => {},
        openSetup: () => {},
        getTags: async () => ["工作"],
        getCategories: async () => ["工作"],
        listFilters: async () => ({tags: ["工作"], categories: ["工作"]}),
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => "manual",
        setSort: () => {},
        getUsage: () => ({}),
        listVariables: async () => [],
        insertRaw: async () => true,
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        openSource: async () => ({ok: true, message: "ok"}),
        editItem: async () => {},
        deleteItem: async () => {},
        toggleFavorite: () => false,
        isFavorite: () => false,
        newItem: () => {},
        aiSemantic: (_desc, _filters, opts) => {
            semanticSignals.push(opts?.signal);
            return new Promise((r) => { resolveSemantic = r; });
        },
        aiTransform: (_id, _kind, opts) => {
            transformSignals.push(opts?.signal);
            return new Promise((r) => { resolveTransform = r; });
        },
        listCustomTransforms: () => [],
        aiTransformCustom: async () => ({ok: false, message: "n/a"}),
        aiEnabled: () => true,
        promptVariables: () => false,
        isSourceMissing: () => false,
        close: () => {},
        isMobile: () => false,
    });

    dlg.open();
    await new Promise((r) => setTimeout(r, 10));
    const rootEl = Dialog.instances[0].element;

    // 1. 测试 ? 语义搜索等待卡与取消
    const searchInput = rootEl.querySelector(".xlc-search-input");
    searchInput.value = "?周报总结";
    searchInput.dispatchEvent({type: "input", target: searchInput});
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(semanticSignals.length, 1);
    assert.ok(semanticSignals[0] instanceof AbortSignal);
    const semanticCard = rootEl.querySelector(".xlc-ai-semantic-wait .lv-ai-thinking");
    assert.ok(semanticCard, "? 语义搜索必须挂载 .lv-ai-thinking 卡片");
    semanticCard.querySelector(".lv-ai-thinking__cancel").click();
    assert.equal(semanticSignals[0].aborted, true, "点击取消按钮必须立即中止 ? 语义搜索 AbortSignal");
    resolveSemantic?.({ok: true, entries: [sampleEntry]});
    await new Promise((r) => setTimeout(r, 10));

    // 2. 切回普通搜索，打开动作菜单验证 AI 变换取消按钮
    searchInput.value = "";
    searchInput.dispatchEvent({type: "input", target: searchInput});
    await new Promise((r) => setTimeout(r, 220));
    const openMenuBtn = rootEl.querySelector('[data-xlc-control="preview.ai"]');
    assert.ok(openMenuBtn, "预览区必须有 AI 变换动作菜单按钮");
    openMenuBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    const aiMenuBtn = rootEl.querySelector(".xlc-menu-item--ai");
    assert.ok(aiMenuBtn, "动作菜单必须包含 AI 变换条目");
    aiMenuBtn.click();
    const transformCard = rootEl.querySelector(".xlc-menu-preview .lv-ai-thinking");
    assert.ok(transformCard, "AI 变换预览盒必须挂载 .lv-ai-thinking 卡片");
    const transformCancel = transformCard.querySelector(".lv-ai-thinking__cancel");
    assert.ok(transformCancel, "AI 变换思考卡必须包含取消按钮");
    assert.equal(transformSignals.length, 1);
    transformCancel.click();
    assert.equal(transformSignals[0].aborted, true, "点击取消按钮必须中止 AI 变换 AbortSignal");
    resolveTransform?.({ok: true, text: "应丢弃"});
    await new Promise((r) => setTimeout(r, 10));
    dlg.destroy();
});

test("AIWAIT-COMMON-004: SettingsDialog 标签体检立即弹出结果窗口并渲染 .lv-ai-thinking 卡片与原地替换", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mod = loadSource("src/ui/settings-dialog.ts", {Dialog});
    const auditSignals = [];
    let resolveAudit;

    const ctx = {
        t: tZh,
        state: {
            ...bundle.storage.normalizeState(null),
            ai: {enabled: true, shareContent: false, customTransforms: []},
        },
        getConfig: () => ({mode: "notebook", notebookIds: ["nb1"], containerDocIds: []}),
        library: {
            listNotebooks: async () => ({ok: true, data: [{id: "nb1", name: "Default"}]}),
            getDocPath: async () => "/Default",
            getIndex: () => ({entries: [], items: new Map(), truncated: false}),
            ensureIndex: async () => ({
                entries: [
                    {id: "1", title: "A", tags: ["工作", "汇报"], itemType: "text", category: "工作", summary: "", alias: "", createdAt: 1, updatedAt: 1},
                    {id: "2", title: "B", tags: ["上班", "周报"], itemType: "text", category: "工作", summary: "", alias: "", createdAt: 1, updatedAt: 1},
                ],
                items: new Map(),
                truncated: false,
            }),
        },
        ai: {
            preflight: async () => ({ok: true}),
            tagAudit: (_tags, signal) => {
                auditSignals.push(signal);
                return new Promise((r) => { resolveAudit = r; });
            },
        },
        registry: {list: () => [], listProviders: () => []},
        notify: () => {},
        applyConfig: () => {},
        persistSoon: () => {},
        exportBundle: async () => "{}",
        importBundleText: async () => ({ok: true}),
        importMarkdownItems: async () => ({ok: true}),
        fetchAssetBytes: async () => null,
        aiErrorText: (e) => String(e),
        applyPinyinAdapter: () => {},
    };

    mod.openSettingsDialog(ctx);
    const settingsDlg = Dialog.instances[0];
    const auditBtn = settingsDlg.element.querySelector('[data-xlc-control="settings.data.tagAudit"]');
    assert.ok(auditBtn);
    auditBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(Dialog.instances.length, 2, "点击标签体检后应立即弹出结果弹窗，而不是干等完成后才弹");
    const auditDlg = Dialog.instances[1];
    const thinkingCard = auditDlg.element.querySelector(".lv-ai-thinking");
    assert.ok(thinkingCard, "标签体检结果弹窗在等待期间必须显示 .lv-ai-thinking 卡片");
    assert.equal(auditSignals.length, 1);
    assert.ok(auditSignals[0] instanceof AbortSignal);

    resolveAudit([{type: "merge", tags: ["工作", "上班"], suggestion: "合并为: 工作", reason: "同义"}]);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(auditDlg.element.querySelector(".lv-ai-thinking"), null, "拿到结果后应原地清理思考卡");
    assert.ok(auditDlg.element.querySelector(".xlc-sugrow"), "拿到结果后应原地渲染体检建议条目");
    auditDlg.destroy();
    settingsDlg.destroy();
});

test("AIWAIT-COMMON-005: EcosystemHandlers 智能变体与模板展开 + ActionExecutor smartExpand 使用 withLvAiWait 非阻塞等待卡", async (t) => {
    const {body} = installGlobalDom(t);
    const {lvAi} = bundle.lvNoticeKit;
    lvAi.setConfig({apiKey: "sk-test", endpoint: "https://api.example.com/v1", model: "test-model"});

    global.fetch = (_url, opts) => new Promise((_resolve, reject) => {
        opts?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
        }, {once: true});
    });

    const ecoMod = loadSource("src/service/ecosystem-handlers.ts");
    const fakePlugin = {
        state: {ai: {enabled: true, shareContent: true}, favorites: ["item-1"], recents: []},
        library: {
            ensureIndex: async () => ({
                items: new Map([["item-1", {id: "item-1", title: "客户跟进", itemType: "text", category: "工作", tags: []}]]),
            }),
            getStoredItemKramdown: async () => ({ok: true, data: "请及时跟进客户需求"}),
            createItem: async () => ({ok: true, data: {item: {id: "v1"}}}),
        },
        i18nFn: () => tZh,
        notify: () => {},
        openSearch: () => {},
        host: {writeClipboard: async () => true},
        captureCoordinator: {quickCaptureFromClipboard: async () => {}},
    };
    const handlers = new ecoMod.EcosystemHandlers(fakePlugin);

    // 1. 智能变体生成：挂载 .lv-ai-wait-mask 浮层并支持取消
    const variantsPromise = handlers.generateVariantsForItem("item-1");
    await new Promise((r) => setTimeout(r, 20));
    const mask1 = body.querySelector("#lv-ai-wait-overlay-mask");
    assert.ok(mask1, "generateVariantsForItem 必须挂载 withLvAiWait 非阻塞等待浮层");
    assert.ok(mask1.querySelector(".lv-ai-thinking"), "等待浮层内必须包含 .lv-ai-thinking 卡片");
    mask1.querySelector(".lv-ai-thinking__cancel").click();
    await assert.rejects(() => variantsPromise, (err) => err.reason === "cancelled");
    assert.equal(body.querySelector("#lv-ai-wait-overlay-mask"), null, "取消后必须清理等待浮层");

    // 2. 模板智能展开：挂载 .lv-ai-wait-mask 浮层并支持取消
    const expandPromise = handlers.smartExpandTemplate("你好 {{xlc:ask:name}}", {docTitle: "测试文档"});
    await new Promise((r) => setTimeout(r, 20));
    const mask2 = body.querySelector("#lv-ai-wait-overlay-mask");
    assert.ok(mask2, "smartExpandTemplate 必须挂载 withLvAiWait 非阻塞等待浮层");
    mask2.querySelector(".lv-ai-thinking__cancel").click();
    await assert.rejects(() => expandPromise, (err) => err.reason === "cancelled");
    assert.equal(body.querySelector("#lv-ai-wait-overlay-mask"), null, "取消后必须清理等待浮层");

    // 3. ActionExecutor smartExpand: 取消后安全降级为普通展开并清理浮层
    const exec = new bundle.commands.ActionExecutor(
        {
            getItemKramdown: async () => ({ok: true, data: "你好 {{xlc:ask:name}}"}),
            getStoredItemKramdown: async () => ({ok: true, data: "你好 {{xlc:ask:name}}"}),
            checkSourceHealth: async () => "ok",
            expandSnippetRefs: async (k) => k,
        },
        {
            hasActiveEditor: () => false,
            isMobile: () => false,
            currentDocId: () => null,
            insertMarkdown: async () => true,
            writeClipboard: async () => true,
        },
        () => {},
        undefined,
        undefined,
        () => ({enabled: true, shareContent: true}),
    );
    const runPromise = exec.run({
        id: "xlc-cmd-1",
        blockId: "20261126000001-aaaaaaa",
        libraryDocId: "20261126000000-bbbbbbb",
        itemType: "text",
        title: "智能模版",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        varCount: 1,
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        url: "",
        targetBlockId: "",
        createdAt: 1,
        updatedAt: 1,
        droppedFields: [],
    }, "copy", {smartExpand: true, context: {docTitle: "命令展开"}});
    await new Promise((r) => setTimeout(r, 20));
    const mask3 = body.querySelector("#lv-ai-wait-overlay-mask");
    assert.ok(mask3, "ActionExecutor smartExpand 必须挂载 withLvAiWait 非阻塞等待浮层");
    mask3.querySelector(".lv-ai-thinking__cancel").click();
    const receipt = await runPromise;
    assert.equal(receipt.ok, true);
    assert.equal(body.querySelector("#lv-ai-wait-overlay-mask"), null, "取消后必须清理等待浮层");
});
