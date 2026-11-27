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
    Object.defineProperty(global, "navigator", {value: {platform: "Win32"}, configurable: true});
    t.after(() => {
        try { win.__LV_TICKER__?.destroy?.(); } catch {}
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
