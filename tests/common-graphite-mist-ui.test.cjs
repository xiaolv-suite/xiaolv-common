"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");
const sass = require("sass");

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
        for (const token of String(val || "").split(/\s+/).filter(Boolean)) cls.add(token);
    };

    const matchSingle = (node, sel) => {
        if (!node || typeof node !== "object") return false;
        const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
        if (mAttr) {
            const attrKey = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            return node.dataset?.[attrKey] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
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
            if (_innerHTML === "") {
                for (const c of children) c.parentElement = null;
                children.length = 0;
                return;
            }
            for (const c of children) c.parentElement = null;
            children.length = 0;
            const classMatches = Array.from(_innerHTML.matchAll(/class="([^"]+)"/g));
            for (const m of classMatches) {
                const child = makeDomNode("span");
                child.className = m[1];
                children.push(child);
                child.parentElement = el;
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
            for (const fn of [...(listeners.get(ev?.type || ev) || [])]) {
                fn(typeof ev === "string" ? {type: ev, target: el, preventDefault: () => {}, stopPropagation: () => {}} : ev);
            }
            return true;
        },
        click: () => {
            for (const fn of [...(listeners.get("click") || [])]) {
                fn({target: el, stopPropagation: () => {}, preventDefault: () => {}});
            }
        },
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
        after: (...cs) => {
            const p = el.parentElement;
            if (!p) return;
            const idx = p.children.indexOf(el);
            cs.forEach((c, i) => {
                if (c && typeof c === "object") {
                    p.children.splice(idx + 1 + i, 0, c);
                    c.parentElement = p;
                }
            });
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
        select: () => {},
        scrollIntoView: () => {},
        closest: () => null,
        contains: (n) => n === el || children.some((c) => c.contains?.(n)),
        getBoundingClientRect: () => ({top: 0, left: 0, right: 120, bottom: 32, width: 120, height: 32}),
        querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
        querySelectorAll: (sel) => {
            const parts = sel.trim().split(/\s+/);
            const targetPart = parts[parts.length - 1];
            const out = [];
            const walk = (node) => {
                for (const c of node.children || []) {
                    if (matchSingle(c, targetPart)) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
    };
    return el;
}

function installGlobalDom(t) {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevNav = global.navigator;
    const prevGetComputedStyle = global.getComputedStyle;
    const docEl = makeDomNode("html");
    const head = makeDomNode("head");
    const body = makeDomNode("body");
    docEl.append(head, body);

    const docListeners = new Map();
    const normCapture = (opts) => (typeof opts === "boolean" ? opts : Boolean(opts?.capture));
    const doc = {
        documentElement: docEl,
        head,
        body,
        activeElement: null,
        createElement: (tag) => makeDomNode(tag),
        createElementNS: (_ns, tag) => makeDomNode(tag),
        createTextNode: (txt) => ({textContent: txt}),
        getElementById: (id) => docEl.querySelector(`#${id}`),
        querySelector: (sel) => docEl.querySelector(sel),
        querySelectorAll: (sel) => docEl.querySelectorAll(sel),
        addEventListener: (ev, fn, opts) => {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push({
                fn,
                capture: normCapture(opts),
                once: typeof opts === "object" && opts !== null ? Boolean(opts.once) : false,
            });
        },
        removeEventListener: (ev, fn, opts) => {
            const arr = docListeners.get(ev);
            if (!arr) return;
            const capture = normCapture(opts);
            const idx = arr.findIndex((item) => item.fn === fn && item.capture === capture);
            if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            const type = ev?.type || ev;
            const list = [...(docListeners.get(type) || [])];
            for (const entry of list) {
                if (entry.once) {
                    const arr = docListeners.get(type);
                    const idx = arr ? arr.indexOf(entry) : -1;
                    if (idx >= 0) arr.splice(idx, 1);
                }
                entry.fn(typeof ev === "string" ? {type: ev, target: body, preventDefault: () => {}, stopPropagation: () => {}} : ev);
            }
            return true;
        },
        _listenerCount: (ev) => (docListeners.get(ev) || []).length,
    };
    const winListeners = new Map();
    const win = {
        document: doc,
        innerWidth: 1280,
        innerHeight: 800,
        localStorage: {
            _map: new Map(),
            getItem(k) { return this._map.get(k) ?? null; },
            setItem(k, v) { this._map.set(k, String(v)); },
            removeItem(k) { this._map.delete(k); },
        },
        getComputedStyle: () => ({overflowY: "auto"}),
        addEventListener: (ev, fn, opts) => {
            if (!winListeners.has(ev)) winListeners.set(ev, []);
            winListeners.get(ev).push({ fn, capture: normCapture(opts) });
        },
        removeEventListener: (ev, fn, opts) => {
            const arr = winListeners.get(ev);
            if (!arr) return;
            const capture = normCapture(opts);
            const idx = arr.findIndex((item) => item.fn === fn && item.capture === capture);
            if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            const type = ev?.type || ev;
            const list = [...(winListeners.get(type) || [])];
            for (const entry of list) {
                entry.fn(typeof ev === "string" ? {type: ev, target: body, preventDefault: () => {}, stopPropagation: () => {}} : ev);
            }
            return true;
        },
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
    };
    global.document = doc;
    global.window = win;
    global.getComputedStyle = win.getComputedStyle;
    Object.defineProperty(global, "navigator", {value: {platform: "Win32"}, configurable: true});
    t.after(() => {
        try { win.__LV_TICKER__?.destroy?.(); } catch {}
        try { if (Array.isArray(win.__LV_SURFACE_STACK__)) win.__LV_SURFACE_STACK__.length = 0; } catch {}
        global.document = prevDoc;
        global.window = prevWin;
        global.getComputedStyle = prevGetComputedStyle;
        if (prevNav !== undefined) Object.defineProperty(global, "navigator", {value: prevNav, configurable: true});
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
            headerTitle.className = "b3-dialog__title";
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

function loadModules(entries, Dialog) {
    const code = entries.map(([name, rel]) => `export * as ${name} from ${JSON.stringify(path.join(ROOT, rel))};`).join("\n");
    const built = buildSync({
        stdin: {
            contents: code,
            resolveDir: ROOT,
            sourcefile: path.join(ROOT, "__gm_test_entry__.ts"),
            loader: "ts",
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(ROOT, "src")},
        loader: {".scss": "empty"},
    });
    const shim = new Module(path.join(ROOT, "__gm_test_entry__.ts"));
    shim.filename = path.join(ROOT, "__gm_test_entry__.ts");
    shim.paths = Module._nodeModulePaths(ROOT);
    const origReq = shim.require.bind(shim);
    shim.require = (id) => {
        if (id === "siyuan") {
            return {
                ...require("./stub-siyuan.cjs"),
                Dialog,
                confirm: (_t, _m, ok) => ok?.(),
            };
        }
        return origReq(id);
    };
    shim._compile(built.outputFiles[0].text, shim.filename);
    return shim.exports;
}

function loadModule(relPath, Dialog) {
    const absPath = path.join(ROOT, relPath);
    const built = buildSync({
        entryPoints: [absPath],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(ROOT, "src")},
        loader: {".scss": "empty"},
    });
    const shim = new Module(absPath);
    shim.filename = absPath;
    shim.paths = Module._nodeModulePaths(path.dirname(absPath));
    const origReq = shim.require.bind(shim);
    shim.require = (id) => {
        if (id === "siyuan") {
            return {
                ...require("./stub-siyuan.cjs"),
                Dialog,
                confirm: (_t, _m, ok) => ok?.(),
            };
        }
        return origReq(id);
    };
    shim._compile(built.outputFiles[0].text, absPath);
    return shim.exports;
}

test("GM-01: 石墨清雾双主题令牌完整且编译零 :has() / 零 >=15px blur / 零硬编码 hex", () => {
    const tokensScss = fs.readFileSync(path.join(ROOT, "src", "styles", "tokens-r187.scss"), "utf8");
    const indexScss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");

    assert.match(tokensScss, /@mixin graphite-mist-light/);
    assert.match(tokensScss, /--xlc-canvas:\s*#F7F8FA;/);
    assert.match(tokensScss, /--xlc-surface:\s*#FFFFFF;/);
    assert.match(tokensScss, /--xlc-rail:\s*#FAFBFD;/);
    assert.match(tokensScss, /--xlc-primary-bg:\s*#1E2430;/);
    assert.match(tokensScss, /--xlc-accent:\s*#5B6AD0;/);
    assert.match(tokensScss, /--xlc-lavender:\s*#EEF0FD;/);

    assert.match(tokensScss, /@mixin graphite-mist-dark/);
    assert.match(tokensScss, /--xlc-canvas:\s*#14161B;/);
    assert.match(tokensScss, /--xlc-surface:\s*#1C1F26;/);
    assert.match(tokensScss, /--xlc-rail:\s*#181B22;/);
    assert.match(tokensScss, /--xlc-primary-bg:\s*#ECEFF4;/);

    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {silenceDeprecations: ["import"]});
    assert.equal((compiled.css.match(/:has\(/g) || []).length, 0, "编译后 CSS 必须零 :has()");
    const blurMatches = Array.from(compiled.css.matchAll(/blur\((\d+(?:\.\d+)?)px\)/g));
    for (const m of blurMatches) {
        assert.ok(Number(m[1]) < 15, `不得包含 >=15px 的重高斯模糊: ${m[0]}`);
    }
    assert.equal(indexScss.includes("linear-gradient"), false);
});

test("GM-02: 常用主面板分层、左侧精简导航、置顶卡片与精简行内操作（告别撞色方块与 5 悬停按钮）", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {CommonSearchDialog} = loadModule("src/ui/dialog.ts", Dialog);

    const entries = [
        {id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-libdoc0", itemType: "text", title: "周报撰写通用模板", alias: "每周汇报", shortcode: ":zb", category: "工作模板", tags: ["汇报"], summary: "本周核心进展", createdAt: 1, updatedAt: 1},
        {id: "i2", blockId: "20261127000002-bbbbbbb", libraryDocId: "20261127000000-libdoc0", itemType: "url", title: "公司内部设计系统网址", alias: "设计规范站", shortcode: ":ds", category: "常用网址与工具", tags: [], summary: "https://design.example.com", createdAt: 1, updatedAt: 1},
    ];
    let filters = {type: "", tag: "", category: ""};
    let sortMode = "frequent";

    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: () => {},
        search: async (q) => {
            let res = entries;
            if (q.scope === "favorites") res = entries.filter((e) => e.id === "i1");
            if (q.category) res = res.filter((e) => e.category === q.category);
            if (q.itemType) res = res.filter((e) => e.itemType === q.itemType);
            return {entries: res, truncated: false, total: res.length};
        },
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => ["汇报"],
        getCategories: async () => ["工作模板", "常用网址与工具"],
        preview: async (id) => entries.find((e) => e.id === id)?.summary || "",
        runAction: async () => ({ok: true, message: "ok"}),
        runActionWithFills: async () => ({ok: true, message: "ok"}),
        openSource: async () => ({ok: true, message: "ok"}),
        editItem: async () => {},
        deleteItem: async () => {},
        toggleFavorite: () => true,
        isFavorite: (id) => id === "i1",
        isSourceMissing: () => false,
        getFilters: () => filters,
        setFilters: (f) => { filters = f; },
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => sortMode,
        setSort: (s) => { sortMode = s; },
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
        getUsage: () => ({i1: {count: 34, lastAt: Date.now()}, i2: {count: 14, lastAt: Date.now()}}),
        getClipboardHistory: () => [{text: "刚刚复制的地址", copiedAt: Date.now()}],
    });

    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const root = dlg.dialog.element;
    assert.ok(root.querySelector(".xlc-gm-surface"), "主弹窗必须挂载 xlc-gm-surface");
    assert.ok(root.querySelector(".xlc-gm-rail"), "桌面端必须渲染精简左侧导航");
    assert.ok(root.querySelector('[data-xlc-control="gm.rail.favorites"]'), "左栏必须包含置顶常用入口");
    assert.ok(root.querySelector('[data-xlc-control="gm.rail.recent"]'), "左栏必须包含最近使用入口");
    assert.ok(root.querySelector('[data-xlc-control="gm.rail.clipboard"]'), "左栏必须包含剪贴板历史按需切换入口");
    assert.ok(root.querySelector('[data-xlc-control="gm.rail.settings"]'), "左栏底部必须包含偏好与维护入口");
    assert.ok(root.querySelector('[data-xlc-control="search.more-menu-toggle"]'), "顶栏必须包含 更多 ▾ 收纳菜单");

    // 置顶常用独立卡片区
    const pinCards = root.querySelectorAll(".xlc-gm-pin-card");
    assert.equal(pinCards.length, 1, "全部视图无筛选时应独立渲染置顶常用卡片");
    assert.ok(pinCards[0].querySelector(".xlc-gm-code-tag"), "置顶卡片应包含 :简码 标签");

    // 行内只保留细线 SVG 图标 + 简码 + 插入/复制/···，绝无撞色方块
    const firstRow = root.querySelector(".xlc-row");
    assert.ok(firstRow);
    assert.ok(firstRow.querySelector(".xlc-gm-type-ic-box"), "行内必须使用细线单色图标容器");
    assert.equal(firstRow.querySelector(".xlc-badge--text"), null, "不得再渲染撞色 TEXT/URL/CODE 方块彩标");
    assert.ok(firstRow.querySelector('[data-xlc-control="item.insert-common"]'));
    assert.ok(firstRow.querySelector('[data-xlc-control="item.copy-common"]'));
    assert.ok(firstRow.querySelector('[data-xlc-control="item.more"]'));

    // 点击左栏剪贴板历史按需切换视图
    root.querySelector('[data-xlc-control="gm.rail.clipboard"]').click();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(dlg.currentScope, "clipboard");

    dlg.destroy();
});

test("GM-03: 极速搜索单列键盘流与 Top-5 石墨清雾气泡 + Round 2 防卡死回归", async (t) => {
    const {doc} = installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {CommonSearchDialog} = loadModule("src/ui/dialog.ts", Dialog);
    const {openQuickAccessPopover, closeQuickAccessPopover} = loadModule("src/service/search-modal.ts", Dialog);

    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: () => {},
        miniMode: true,
        search: async () => ({
            entries: [{id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-libdoc0", itemType: "text", title: "周报模板", alias: "汇报", shortcode: ":zb", category: "工作模板", tags: [], summary: "内容", createdAt: 1, updatedAt: 1}],
            truncated: false,
            total: 1,
        }),
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        preview: async () => "内容",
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
    });
    dlg.open();
    await new Promise((r) => setTimeout(r, 25));

    assert.ok(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.cmd-footer"]'), "极速搜索弹窗必须渲染底部键盘提示脚栏");
    assert.ok(dlg.dialog.element.querySelector(".xlc-gm-cmd-right"), "极速搜索行右侧必须显示类型微标与快捷键帽");
    dlg.destroy();

    // Top-5 极速气泡卡片 + Round 2 点击内部/非 Esc 保持关闭能力
    const plugin = {
        unloading: false,
        quickAccessPopoverDismiss: null,
        state: {favorites: ["i1"], usage: {i1: {count: 9, lastAt: Date.now()}}},
        library: {
            ensureIndex: async () => ({entries: [{id: "i1", itemType: "url", title: "设计规范站", shortcode: ":ds"}]}),
            getItem: async () => ({ok: true, data: {id: "i1", title: "设计规范站"}}),
        },
        executor: {run: async () => ({ok: true, message: "copied"})},
        service: {touchRecent: () => {}},
        recordUsage: () => {},
        notify: () => {},
        notifyExternalDataChange: () => {},
        i18nFn: () => tZh,
        sidecarReady: true,
        config: {mode: "doc", containerDocIds: ["d1"], notebookIds: []},
        host: {captureInsertTarget: () => null, releaseInsertTarget: () => {}},
    };
    await openQuickAccessPopover(plugin);
    await new Promise((r) => setTimeout(r, 25));

    const pop = doc.querySelector(".xlc-quick-popover.xlc-gm-surface");
    assert.ok(pop, "Top-5 气泡必须挂 xlc-gm-surface");
    assert.ok(pop.querySelector(".xlc-gm-type-ic-box"), "Top-5 气泡条目必须带细线类型图标");
    assert.ok(pop.querySelector(".xlc-quick-popover-copy"), "Top-5 气泡条目必须带快捷复制按钮");
    assert.ok(pop.querySelector('[data-xlc-control="host.quick-popover.manage-all"]'), "Top-5 气泡底部必须带管理全部入口");

    doc.dispatchEvent({type: "click", target: pop.querySelector(".xlc-quick-popover-head")});
    doc.dispatchEvent({type: "keydown", key: "a"});
    assert.ok(doc.querySelector(".xlc-quick-popover"), "点内部及非 Esc 键不得丢失关闭监听");
    doc.dispatchEvent({type: "keydown", key: "Escape"});
    assert.equal(doc.querySelector(".xlc-quick-popover"), null, "按 Esc 必须稳定关闭 Top-5 气泡");
    closeQuickAccessPopover(plugin);
});

test("GM-04: 捕获表单主次分层折叠、显式取消清草稿、Esc 护草稿与 Round 3 销毁清定时器", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {captureDialog, captureDraft} = loadModules([
        ["captureDialog", "src/ui/capture-dialog.ts"],
        ["captureDraft", "src/model/capture-draft.ts"],
    ], Dialog);
    const {openCaptureFormDialog} = captureDialog;
    const {getSessionDraft, setSessionDraft} = captureDraft;
    setSessionDraft(null);

    const host = {formOpen: false, currentDialog: null};
    const deps = {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: () => {},
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        aiTidy: async () => ({ok: false, message: "off"}),
        aiDraft: async () => ({ok: false, message: "off"}),
        findDuplicate: async () => null,
        checkAliasConflict: async () => ({conflict: true, itemTitle: "已存在条目"}),
    };

    openCaptureFormDialog(host, deps, "待保存内容", "text", null);
    const dlgEl = Dialog.instances[0].element;
    assert.ok(dlgEl.querySelector(".xlc-capture.xlc-gm-surface"));
    assert.ok(dlgEl.querySelector('[data-xlc-control="capture.type.snippet"]'), "必须渲染分段类型芯片");

    const foldBtn = dlgEl.querySelector('[data-xlc-control="capture.advanced.toggle"]');
    const foldInner = dlgEl.querySelector(".xlc-gm-fold-inner");
    assert.ok(foldBtn && foldInner);
    assert.equal(foldInner.hidden, true, "分组与标签次级区默认必须折叠");
    foldBtn.click();
    assert.equal(foldInner.hidden, false, "点击展开后次级区必须可见");

    // Round 2: Esc 触发草稿保留 + 点取消清空草稿
    const formEl = dlgEl.querySelector(".xlc-capture");
    formEl.dispatchEvent({type: "keydown", key: "Escape", isComposing: false, keyCode: 27, repeat: false});
    assert.equal(getSessionDraft()?.content, "待保存内容");

    dlgEl.querySelector('[data-xlc-control="capture.cancel"]').click();
    assert.equal(getSessionDraft(), null, "点击取消必须清空草稿");

    // Round 3: 销毁时清理 aliasCheckTimer
    openCaptureFormDialog(host, deps, "", "text", null);
    const dlg2 = Dialog.instances[1];
    const aliasInput = dlg2.element.querySelector('[data-xlc-control="capture.alias"]');
    aliasInput.value = "测试";
    aliasInput.dispatchEvent({type: "input", target: aliasInput});
    dlg2.destroy();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(dlg2.element.querySelector(".xlc-alias-hint").style.display, "none", "销毁后不得再修改已卸载 DOM");
});

function relLuminance(hex) {
    const m = String(hex).replace("#", "").match(/.{2}/g);
    const [r, g, b] = m.map((c) => {
        const v = parseInt(c, 16) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
    const la = relLuminance(hexA);
    const lb = relLuminance(hexB);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test("GM-05: 方案 1 首页「最近剪贴板」3 条展示 / 插入 / 复制 / 存为常用预填 / 折叠持久化 / 手机底栏直达", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {CommonSearchDialog} = loadModule("src/ui/dialog.ts", Dialog);
    const {normalizeState} = loadModule("src/model/storage.ts", Dialog);

    // storage 持久化归一化校验
    assert.equal(normalizeState({search: {homeRecentClipCollapsed: true}}).search.homeRecentClipCollapsed, true);
    assert.equal(normalizeState(null).search.homeRecentClipCollapsed, false);

    const now = Date.now();
    let clips = [
        {text: "https://siyuan.example.com/guide", copiedAt: now - 10_000},
        {text: "周报摘要：本周完成 3 项核心接口联调", copiedAt: now - 60_000},
        {text: "发票抬头：小驴科技有限公司", copiedAt: now - 120_000},
        {text: "第四条仅在完整历史展示", copiedAt: now - 300_000},
    ];
    let collapsedState = false;
    const insertedTexts = [];
    const copiedTexts = [];
    const capturedEntries = [];

    const makeDeps = (mobile) => ({
        t: tZh,
        notify: () => {},
        search: async () => ({
            entries: [{id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-libdoc0", itemType: "text", title: "周报模板", shortcode: ":zb", category: "工作", tags: [], summary: "内容", createdAt: 1, updatedAt: 1}],
            truncated: false,
            total: 1,
        }),
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => ["工作"],
        preview: async () => "内容",
        runAction: async () => ({ok: true, message: "ok"}),
        runActionWithFills: async () => ({ok: true, message: "ok"}),
        openSource: async () => ({ok: true, message: "ok"}),
        editItem: async () => {},
        deleteItem: async () => {},
        toggleFavorite: () => true,
        isFavorite: (id) => id === "i1",
        isSourceMissing: () => false,
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => "frequent",
        setSort: () => {},
        promptVariables: () => false,
        newItem: () => {},
        insertRaw: async (md) => { insertedTexts.push(md); return true; },
        copyText: async (txt) => { copiedTexts.push(txt); return true; },
        captureOmniWithForm: (entry) => { capturedEntries.push(entry); },
        insertProviderPayload: async () => true,
        copyProviderPayload: async () => true,
        providerSearch: async () => [],
        openSetup: () => {},
        close: () => {},
        isMobile: () => mobile,
        aiEnabled: () => false,
        aiSemantic: async () => ({ok: false, message: "off"}),
        aiTransform: async () => ({ok: false, message: "off"}),
        aiTransformCustom: async () => ({ok: false, message: "off"}),
        listCustomTransforms: () => [],
        getUsage: () => ({}),
        getClipboardHistory: () => clips,
        homeRecentClipCollapsed: collapsedState,
        onHomeRecentClipCollapsedChange: (c) => { collapsedState = c; },
    });

    // 1. 桌面端首页最近剪贴板（3 条 + 插入/复制/存为常用 + 折叠 + 查看全部）
    const dlg = new CommonSearchDialog(makeDeps(false));
    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const root = dlg.dialog.element;
    const strip = root.querySelector('[data-xlc-control="gm.recent-clip.section"]');
    assert.ok(strip && !strip.hidden, "默认首页必须渲染最近剪贴板区");
    const clipRows = root.querySelectorAll(".xlc-gm-recent-clip-row");
    assert.equal(clipRows.length, 3, "首页最近剪贴板应默认展示最新 3 条");
    assert.match(root.querySelector('[data-xlc-control="gm.recent-clip.view-all"]').textContent, /查看全部 \(4\)/);

    root.querySelector('[data-xlc-control="gm.recent-clip.copy.0"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(copiedTexts[0], clips[0].text);

    root.querySelector('[data-xlc-control="gm.recent-clip.save.1"]').click();
    assert.equal(capturedEntries.length, 1, "点击「存为常用」应立即触发捕获表单预填");
    assert.equal(capturedEntries[0].content, clips[1].text);

    root.querySelector('[data-xlc-control="gm.recent-clip.insert.2"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(insertedTexts[0], clips[2].text);

    // 折叠切换持久化（因 insert 非 pinWindow 会关闭，重开一个测折叠与空态）
    const dlgFold = new CommonSearchDialog(makeDeps(false));
    dlgFold.open();
    await new Promise((r) => setTimeout(r, 30));
    const r2 = dlgFold.dialog.element;
    r2.querySelector('[data-xlc-control="gm.recent-clip.toggle"]').click();
    assert.equal(collapsedState, true, "点击折叠必须回调持久化");
    assert.equal(r2.querySelector(".xlc-gm-recent-clip-card").hidden, true);
    r2.querySelector('[data-xlc-control="gm.recent-clip.toggle"]').click();
    assert.equal(collapsedState, false);

    // 查看全部跳转至剪贴板历史
    r2.querySelector('[data-xlc-control="gm.recent-clip.view-all"]').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(dlgFold.currentScope, "clipboard");
    dlgFold.destroy();

    // 空剪贴板轻提示
    clips = [];
    const dlgEmpty = new CommonSearchDialog(makeDeps(false));
    dlgEmpty.open();
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(dlgEmpty.dialog.element.querySelector('[data-xlc-control="gm.recent-clip.empty"]'), "无记录时应显示极轻单行提示");
    dlgEmpty.destroy();

    // 2. 手机 390×844 底栏 4 格导航（全部常用 / 置顶 / 剪贴板 / 极速搜）+ 顶栏设置入口
    clips = [{text: "手机快捷粘贴内容", copiedAt: now}];
    const dlgMob = new CommonSearchDialog(makeDeps(true));
    dlgMob.open();
    await new Promise((r) => setTimeout(r, 30));
    const rm = dlgMob.dialog.element;
    const navKeys = Array.from(rm.querySelectorAll(".xlc-gm-phone-nav-item")).map((b) => b.dataset.gmPhoneNav);
    assert.deepEqual(navKeys, ["all", "favorites", "clipboard", "search"], "手机底栏必须为 全部常用 / 置顶 / 剪贴板 / 极速搜");
    assert.ok(rm.querySelector('[data-xlc-control="search.mobile.settings"]'), "手机顶栏右上角必须包含设置图标入口");
    assert.ok(rm.querySelectorAll(".xlc-gm-recent-clip-row").length >= 1, "手机首页同样展示最近剪贴板速用区");

    rm.querySelector('[data-gm-phone-nav="clipboard"]').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(dlgMob.currentScope, "clipboard");
    assert.ok(rm.querySelector('[data-gm-phone-nav="clipboard"]').classList.contains("is-active"));
    // Topic#116 CM-5: 极速搜 tab 必须切换视图并进入选中态，而不是只聚焦搜索框。
    const searchNav = rm.querySelector('[data-gm-phone-nav="search"]');
    const clipNav = rm.querySelector('[data-gm-phone-nav="clipboard"]');
    searchNav.click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(dlgMob.currentScope, "all", "极速搜 tab 应切回「全部常用」搜索视图");
    assert.ok(searchNav.classList.contains("is-active"), "极速搜 tab 点击后必须选中");
    assert.equal(searchNav.getAttribute("aria-selected"), "true");
    assert.equal(clipNav.classList.contains("is-active"), false, "旧 tab 必须取消选中");
    assert.equal(clipNav.getAttribute("aria-selected"), "false");
    clipNav.click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(dlgMob.currentScope, "clipboard");
    assert.equal(clipNav.getAttribute("aria-selected"), "true");
    assert.equal(searchNav.classList.contains("is-active"), false, "切回剪贴板后极速搜应取消选中");
    dlgMob.destroy();
});

test("GM-06: Top-5 气泡高度放宽至 312px、Esc 捕获关闭与键盘可达性（P0-1 + P1-3）", async (t) => {
    const {doc, win} = installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {openQuickAccessPopover, closeQuickAccessPopover} = loadModule("src/service/search-modal.ts", Dialog);

    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {silenceDeprecations: ["import"]});
    assert.match(compiled.css, /\.xlc-quick-popover\.xlc-gm-surface\s+\.xlc-quick-popover-list\s*\{[^}]*max-height:\s*min\(312px,\s*(?:calc\()?100dvh - 120px\)?\)/);
    assert.match(compiled.css, /\.xlc-capture-host\.xlc-gm-surface[^{]*\{[^}]*overflow:\s*hidden/);

    const inserted = [];
    const plugin = {
        unloading: false,
        quickAccessPopoverDismiss: null,
        state: {
            favorites: ["i1", "i2"],
            usage: {i1: {count: 34}, i2: {count: 31}, i3: {count: 28}, i4: {count: 22}, i5: {count: 14}},
        },
        library: {
            ensureIndex: async () => ({
                entries: [
                    {id: "i1", itemType: "text", title: "1", shortcode: ":1"},
                    {id: "i2", itemType: "text", title: "2", shortcode: ":2"},
                    {id: "i3", itemType: "text", title: "3", shortcode: ":3"},
                    {id: "i4", itemType: "text", title: "4", shortcode: ":4"},
                    {id: "i5", itemType: "url", title: "5", shortcode: ":5"},
                ],
            }),
            getItem: async (id) => ({ok: true, data: {id, title: `Item ${id}`}}),
        },
        executor: {run: async (item) => { inserted.push(item.id); return {ok: true, message: "inserted"}; }},
        service: {touchRecent: () => {}},
        recordUsage: () => {},
        notify: () => {},
        notifyExternalDataChange: () => {},
        i18nFn: () => tZh,
        sidecarReady: true,
        config: {mode: "doc", containerDocIds: ["d1"], notebookIds: []},
        host: {captureInsertTarget: () => null, releaseInsertTarget: () => {}},
    };

    await openQuickAccessPopover(plugin);
    await new Promise((r) => setTimeout(r, 25));

    const items = doc.querySelectorAll(".xlc-quick-popover-item");
    assert.equal(items.length, 5);
    assert.equal(items[4].tabIndex, 0, "Top-5 气泡行必须可键盘聚焦");
    assert.equal(items[4].getAttribute("role"), "button");

    // 按 Enter 触发第 5 项插入
    items[4].dispatchEvent({type: "keydown", key: "Enter", target: items[4], preventDefault: () => {}, stopPropagation: () => {}});
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(inserted, ["i5"]);

    // 再次打开并用 window 捕获阶段 Escape（模拟聚焦内部关闭按钮时按 Esc）
    await openQuickAccessPopover(plugin);
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(doc.querySelector(".xlc-quick-popover"));
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(doc.querySelector(".xlc-quick-popover"), null, "window 捕获阶段 Esc 必须关闭 Top-5 气泡");
    closeQuickAccessPopover(plugin);
});

test("GM-07: 顶栏 更多 ▾ 与 5 类次级弹窗按 Esc 绝不误杀底层主搜索窗（P0-2）", async (t) => {
    const {doc, win} = installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mods = loadModules([
        ["dialog", "src/ui/dialog.ts"],
        ["starterPacks", "src/ui/starter-packs-dialog.ts"],
        ["dialogDom", "src/ui/dialog-dom.ts"],
        ["varForm", "src/ui/variable-form.ts"],
        ["quickEdit", "src/ui/quick-edit.ts"],
        ["captureDialog", "src/ui/capture-dialog.ts"],
    ], Dialog);

    const dlg = new mods.dialog.CommonSearchDialog({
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
    });
    dlg.open();
    await new Promise((r) => setTimeout(r, 25));

    const mainDlg = dlg.dialog;
    assert.equal(mainDlg.destroyed, false);

    // 1. 顶栏 更多 ▾ 展开后按 Esc：先收起菜单，主窗存活；点遮罩/header 也收起
    const moreToggle = mainDlg.element.querySelector('[data-xlc-control="search.more-menu-toggle"]');
    const moreMenu = mainDlg.element.querySelector(".xlc-gm-more-menu");
    moreToggle.click();
    assert.equal(moreMenu.hidden, false);
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(moreMenu.hidden, true, "Esc 应先收起 更多 ▾ 菜单");
    assert.equal(mainDlg.destroyed, false, "收起 更多 ▾ 时不得关闭主搜索窗");

    moreToggle.click();
    assert.equal(moreMenu.hidden, false);
    doc.dispatchEvent({type: "click", target: mainDlg.element.querySelector(".b3-dialog__header")});
    assert.equal(moreMenu.hidden, true, "点击主窗头部或外部应稳定收起 更多 ▾ 菜单");

    // 2. 5 类次级弹窗依次压栈并按 Esc 关闭：主窗始终存活
    mods.starterPacks.openStarterPacksHubDialog({t: tZh, importStarterPackDirect: async () => ({ok: true, count: 1})});
    const spDlg = Dialog.instances[Dialog.instances.length - 1];
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(spDlg.destroyed, true, "Esc 应关闭套件中心弹窗");
    assert.equal(mainDlg.destroyed, false, "关闭套件中心弹窗不得误杀主搜索窗");

    mods.dialogDom.openTextPromptDialog({title: "新建分组", label: "名称", onConfirm: () => {}});
    const tpDlg = Dialog.instances[Dialog.instances.length - 1];
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(tpDlg.destroyed, true, "Esc 应关闭文本输入弹窗");
    assert.equal(mainDlg.destroyed, false);

    mods.varForm.openVariableFillCard({t: tZh, itemType: "text", title: "测试模板", fields: [{name: "姓名", kind: "text"}], onConfirm: () => {}});
    const vfDlg = Dialog.instances[Dialog.instances.length - 1];
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(vfDlg.destroyed, true, "Esc 应关闭变量填充卡");
    assert.equal(mainDlg.destroyed, false);

    mods.quickEdit.openQuickEditDialog({t: tZh, updateBlock: async () => ({success: true}), notify: () => {}}, "20261127000001-aaaaaaa", "正文");
    const qeDlg = Dialog.instances[Dialog.instances.length - 1];
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(qeDlg.destroyed, true, "Esc 应关闭快编弹窗");
    assert.equal(mainDlg.destroyed, false);

    const capHost = {formOpen: false, currentDialog: null};
    mods.captureDialog.openCaptureFormDialog(capHost, {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: () => {},
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        aiTidy: async () => ({ok: false, message: "off"}),
        aiDraft: async () => ({ok: false, message: "off"}),
        findDuplicate: async () => null,
    }, "草稿", "text", null);
    const capDlg = Dialog.instances[Dialog.instances.length - 1];
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(capDlg.destroyed, true, "Esc 应关闭捕获弹窗");
    assert.equal(mainDlg.destroyed, false, "关闭捕获弹窗不得误杀主搜索窗");

    // 最后按 Esc 才关闭主搜索窗
    win.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(mainDlg.destroyed, true);
});

test("GM-08: WCAG >= 4.5:1 对比度令牌、Alt+M 一致切换、捕获焦点陷阱与预览区无 Emoji（P0-3 + P1/P2）", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const tokensScss = fs.readFileSync(path.join(ROOT, "src", "styles", "tokens-r187.scss"), "utf8");
    const dialogSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "dialog.ts"), "utf8");

    // 1. 对比度校验 >= 4.5:1
    assert.match(tokensScss, /--xlc-muted:\s*#5A6275;/);
    assert.match(tokensScss, /--xlc-faint:\s*#60687B;/);
    assert.match(tokensScss, /--xlc-warm-ink:\s*#855818;/);
    assert.match(tokensScss, /--xlc-faint:\s*#939BAD;/);
    assert.ok(contrastRatio("#5A6275", "#EEF0FD") >= 4.5, "浅色 --xlc-muted 在选中行底色上对比度必须 >= 4.5:1");
    assert.ok(contrastRatio("#60687B", "#F7F8FA") >= 4.5, "浅色 --xlc-faint 在画布上对比度必须 >= 4.5:1");
    assert.ok(contrastRatio("#855818", "#FCF6EB") >= 4.5, "浅色 --xlc-warm-ink 在暖色底上对比度必须 >= 4.5:1");
    assert.ok(contrastRatio("#939BAD", "#14161B") >= 4.5, "深色 --xlc-faint 在暗色画布上对比度必须 >= 4.5:1");

    // 2. 预览区不再含 📦 库内原块 / 🔍 前后文 Emoji
    assert.equal(dialogSrc.includes("📦 库内原块"), false);
    assert.equal(dialogSrc.includes("🔍 前后文 (Alt+J)"), false);

    // 3. Alt+M 在有选中条目时仍直接切换 miniMode，不误触发复制销毁
    const {CommonSearchDialog} = loadModule("src/ui/dialog.ts", Dialog);
    const {openCaptureFormDialog} = loadModule("src/ui/capture-dialog.ts", Dialog);

    let copiedCount = 0;
    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: () => {},
        search: async () => ({
            entries: [{id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-libdoc0", itemType: "text", title: "周报", shortcode: ":zb", category: "工作", tags: [], summary: "内容", createdAt: 1, updatedAt: 1}],
            truncated: false,
            total: 1,
        }),
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        preview: async () => "内容",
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
        copyProviderPayload: async () => { copiedCount++; return true; },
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
    });
    dlg.open();
    await new Promise((r) => setTimeout(r, 25));
    const searchInput = dlg.dialog.element.querySelector(".xlc-search-input");
    searchInput.dispatchEvent({type: "keydown", key: "m", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, keyCode: 77, target: searchInput, preventDefault: () => {}});
    assert.equal(dlg.getMiniMode(), true, "Alt+M 必须切换为极速搜索浮条");
    assert.equal(dlg.dialog.destroyed, false, "Alt+M 不得销毁弹窗");
    assert.equal(copiedCount, 0, "Alt+M 不得误复制");
    dlg.destroy();

    // 4. 捕获弹窗真实类型 select 保持可聚焦可见，且「文档与块」无 targetBlockId 时默认选 structure
    const capHost = {formOpen: false, currentDialog: null};
    openCaptureFormDialog(capHost, {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: () => {},
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        aiTidy: async () => ({ok: false, message: "off"}),
        aiDraft: async () => ({ok: false, message: "off"}),
        findDuplicate: async () => null,
    }, "", "text", null);
    const capEl = Dialog.instances[Dialog.instances.length - 1].element;
    const typeSelect = capEl.querySelector('[data-xlc-control="capture.type"]');
    assert.notEqual(typeSelect.tabIndex, -1);
    assert.notEqual(typeSelect.getAttribute("aria-hidden"), "true");
    assert.equal(typeSelect.querySelectorAll("option").length, 8);
    capEl.querySelector('[data-xlc-control="capture.type.block"]').click();
    assert.equal(typeSelect.value, "structure");
    Dialog.instances[Dialog.instances.length - 1].destroy();
});

test("GM-09: 石墨清雾家族像素对齐、移动端全宽 Sheet 零灰边/零溢出、单顶栏、简码占位与 Dock 单色矢量图标", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const sovereignScss = fs.readFileSync(path.join(ROOT, "src", "styles", "_sovereign.scss"), "utf8");
    const indexScss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    const tokensScss = fs.readFileSync(path.join(ROOT, "src", "styles", "tokens-r187.scss"), "utf8");
    const settingsSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    const dockSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "dock-view.ts"), "utf8");

    // 1. P0 移动端 Sheet 不受 calc(100vw - 20px) 限制，且 resize 手柄不产生 4px 横向溢出
    assert.match(sovereignScss, /\.b3-dialog__container:not\(\.xlc-dialog--fullscreen\):not\(\.xlc-sheet\):not\(\.xlc-mobile-modal\)/);
    assert.match(sovereignScss, />\s*\.resize__r\s*\{\s*right:\s*0\s*!important;\s*\}/);
    // Topic#116 CM-1: 隐藏 resize 手柄时不得连 .b3-dialog__header（带 resize__move）一起隐藏。
    assert.match(sovereignScss, />\s*\[class\^="resize__"\]:not\(\.b3-dialog__header\)/);
    assert.match(indexScss, /\.b3-dialog__container\.xlc-settings-root-host\.xlc-mobile-modal\s*\{[\s\S]*?>\s*\.b3-dialog__header\s*\{[\s\S]*?display:\s*flex\s*!important/);
    assert.match(indexScss, /\.b3-dialog__container\.xlc-mobile-modal\s*\{[\s\S]*?position:\s*fixed\s*!important/);
    assert.match(indexScss, /\.xlc-menu\.xlc-menu--mobile-portal\s*\{[\s\S]*?position:\s*fixed\s*!important/);

    // 2. P1 桌面搜索弹窗隐藏外层 .b3-dialog__header，保留单枚关闭按钮，h3 为 20px / 650，主按钮 36px / 8px，tabular-nums
    assert.match(indexScss, /\.b3-dialog__container\.xlc-dialog-host\.xlc-gm-surface:not\(\.xlc-dialog--mini\):not\(\.xlc-sheet\)\s*\{[\s\S]*?>\s*\.b3-dialog__header/);
    assert.match(indexScss, /\.xlc-gm-view-head-title\s*\{[\s\S]*?h3\s*\{[^}]*font-size:\s*20px;[^}]*font-weight:\s*650;/);
    assert.match(indexScss, /\.xlc-gm-rail-count\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/);
    assert.match(indexScss, /\.xlc-gm-btn-sm\s*\{[^}]*height:\s*36px\s*!important;[^}]*border-radius:\s*8px\s*!important;/);

    // 3. P1 简码 placeholder 精简防截断 & 设置 7 标签去 Emoji 单行
    assert.equal(tZh("shortcodePlaceholder"), "如 :wk、:bug（选填）");
    assert.equal(settingsSrc.includes("📦 库配置"), false);
    assert.equal(settingsSrc.includes("💾 数据导入导出"), false);
    assert.match(tokensScss, /\.xlc-settings-nav-bar\s*\{[^}]*flex-wrap:\s*nowrap;/);

    // 4. P2 Dock 顶栏去彩色 Emoji，全量改用 createGmSvg，且移动端剪贴板行按钮 >= 36px
    assert.equal(dockSrc.includes('"📄"'), false);
    assert.equal(dockSrc.includes('"📁"'), false);
    assert.equal(dockSrc.includes('"🏷️"'), false);
    assert.equal(dockSrc.includes('"🔍"'), false);
    assert.match(dockSrc, /createGmSvg\("block"/);
    assert.match(dockSrc, /createGmSvg\(this\.groupBy === "category" \? "folder" : "tag"/);
    assert.match(indexScss, /@media \(max-width: 600px\)\s*\{[\s\S]*?\.xlc-gm-recent-clip-ops[\s\S]*?min-height:\s*36px\s*!important;/);

    // 5. 编译产物 0 :has( 且桌面搜索弹窗渲染内联关闭按钮
    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {silenceDeprecations: ["import"]});
    assert.equal(/:has\(/.test(compiled.css), false, "编译后 CSS 必须保持 0 :has(");

    const {CommonSearchDialog} = loadModule("src/ui/dialog.ts", Dialog);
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
    });
    dlg.open();
    await new Promise((r) => setTimeout(r, 20));
    const dlgInst = dlg.dialog;
    const closeBtn = dlgInst.element.querySelector('[data-xlc-control="search.desktop.close"]');
    assert.ok(closeBtn, "桌面搜索弹窗内联头栏必须渲染单枚关闭按钮");
    closeBtn.click();
    assert.equal(dlgInst.destroyed, true);
    assert.equal(dlg.dialog, null);
});

test("B8: 剪贴板行推送小驴管家备忘走 callBridgeOutcome（unknown 未确认回执 / 不可用失败 / applied 成功）", async (t) => {
    const {win} = installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const mods = loadModules([
        ["dialog", "src/ui/dialog.ts"],
        ["proof", "src/service/bridge-caller-proof.ts"],
        ["kit", "src/ecosystem-bridge-kit.ts"],
    ], Dialog);
    const {CommonSearchDialog} = mods.dialog;
    const plugin = {name: "xiaolv-common", loadData: async () => null, saveData: async () => {}};
    win.siyuan = {ws: {app: {plugins: [plugin]}}};
    mods.proof.initCommonBridgeCallerProof(plugin);

    const notifications = [];
    const addMemoCalls = [];
    let addMemoImpl = async (title, due) => { addMemoCalls.push({title, due}); };
    win.LvHome = {
        protocol: 1,
        capabilities: ["addMemo"],
        hasCapability: (name) => name === "addMemo",
        whenReady: async () => true,
        addMemo: (title, due) => addMemoImpl(title, due),
    };

    const clipText = "  本周核心进展：完成生态桥 B8 迁移与回归  ";
    const entry = {
        id: "xlc-clip-b8",
        blockId: "",
        libraryDocId: "",
        itemType: "text",
        title: clipText.trim(),
        alias: "",
        category: "剪贴板",
        tags: [],
        summary: clipText,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isOmni: true,
    };
    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: (kind, message) => notifications.push({kind, message}),
        search: async (q) => q.scope === "clipboard"
            ? {entries: [entry], truncated: false, total: 1}
            : {entries: [], truncated: false, total: 0},
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        preview: async () => clipText,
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
        getClipboardHistory: () => [{text: clipText, copiedAt: Date.now()}],
        initialScope: "clipboard",
    });

    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    const memoBtn = dlg.dialog.element.querySelector('[data-xlc-control="item.promote-to-home"]');
    assert.ok(memoBtn, "剪贴板行必须渲染 item.promote-to-home 按钮");

    // 1) 写入抛传输错误 => callBridgeOutcome 返回 unknown，不得宣称成功或静默重置
    addMemoImpl = async () => { throw new Error("transport reset"); };
    memoBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(memoBtn.disabled, false, "unknown 后按钮必须恢复可再试");
    assert.equal(memoBtn.textContent, "📋");
    assert.equal(memoBtn.title, tZh("homeMemoUnconfirmed"));
    assert.equal(notifications.at(-1)?.kind, "error");
    assert.equal(notifications.at(-1)?.message, tZh("homeMemoUnconfirmed"));
    const unknownDiag = mods.kit.getRecentBridgeDiagnostics().filter((d) => d.target === "home" && d.capability === "addMemo").at(-1);
    assert.ok(unknownDiag, "unknown 调用必须写入桥诊断");
    assert.equal(unknownDiag.state, "unknown");
    assert.match(unknownDiag.operationId || "", /^common:home:addMemo:xlc-clip-[^:]+:\d{4}-\d{2}-\d{2}$/);

    // 2) 管家桥不可用 => unavailable 走失败回执（fail-closed）
    const savedBridge = win.LvHome;
    delete win.LvHome;
    memoBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(memoBtn.disabled, false);
    assert.equal(memoBtn.textContent, "📋");
    assert.equal(notifications.at(-1)?.kind, "error");
    assert.equal(notifications.at(-1)?.message, tZh("homeMemoFailed"));
    win.LvHome = savedBridge;

    // 3) applied => 按钮打勾并通知已推送，标题按空白折叠 + 截断
    addMemoImpl = async (title, due) => { addMemoCalls.push({title, due}); };
    memoBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(memoBtn.disabled, true);
    assert.equal(memoBtn.textContent, "✓");
    assert.equal(memoBtn.title, "已推送到管家备忘");
    assert.equal(notifications.at(-1)?.kind, "info");
    assert.equal(notifications.at(-1)?.message, tZh("homeMemoPromoted"));
    assert.equal(addMemoCalls.length, 1);
    assert.equal(addMemoCalls[0].title, clipText.replace(/\s+/g, " ").trim());
    assert.match(addMemoCalls[0].due, /^\d{4}-\d{2}-\d{2}$/);
    dlg.destroy();
});
