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
        closest: (sel) => {
            let cur = el;
            while (cur) {
                if (matchSingle(cur, sel)) return cur;
                cur = cur.parentElement;
            }
            return null;
        },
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

function installDom(t) {
    const body = makeNode("body");
    const doc = {
        body,
        documentElement: makeNode("html"),
        activeElement: null,
        createElement: (tag) => makeNode(tag),
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        querySelector: (sel) => body.querySelector(sel),
        getElementById: (id) => body.querySelector(`#${id}`),
    };
    const win = {
        innerWidth: 1440,
        innerHeight: 900,
        addEventListener: () => {},
        removeEventListener: () => {},
        matchMedia: () => ({matches: false}),
    };
    const prev = {
        document: global.document,
        window: global.window,
        Event: global.Event,
    };
    global.document = doc;
    global.window = win;
    global.Event = class Event { constructor(type) { this.type = type; } };
    t.after(() => {
        global.document = prev.document;
        global.window = prev.window;
        global.Event = prev.Event;
    });
    return doc;
}

function loadDialogModule(doc) {
    class MockDialog {
        constructor(opts = {}) {
            this.element = makeNode("div");
            this.element.className = "b3-dialog";
            const container = makeNode("div");
            container.className = "b3-dialog__container";
            const header = makeNode("div");
            header.className = "b3-dialog__header";
            const body = makeNode("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            this.element.appendChild(container);
            doc.body.appendChild(this.element);
            this.destroy = () => {
                this.destroyed = true;
                this.element.remove();
                opts.destroyCallback?.();
            };
        }
    }
    const sourcePath = path.join(ROOT, "src", "ui", "dialog.ts");
    const built = buildSync({
        entryPoints: [sourcePath],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        loader: {".scss": "empty"},
    });
    const shim = new Module(sourcePath);
    shim.filename = sourcePath;
    shim.paths = Module._nodeModulePaths(path.dirname(sourcePath));
    const origReq = shim.require.bind(shim);
    shim.require = (id) => {
        if (id === "siyuan") {
            return {
                ...require("./stub-siyuan.cjs"),
                Dialog: MockDialog,
                confirm: () => {},
                showMessage: () => {},
            };
        }
        return origReq(id);
    };
    shim._compile(built.outputFiles[0].text, sourcePath);
    return shim.exports;
}

test("R444-1: 石墨清雾中栏 .xlc-list 不得被 setupColumnResizers 注入行内 flex:0 0 340px 锁定高度，且搜索占位符不含多余彩色 Emoji", async (t) => {
    const doc = installDom(t);
    const {CommonSearchDialog} = loadDialogModule(doc);

    const clipHistory = Array.from({length: 30}, (_, i) => ({
        text: `剪贴板记录 ${i + 1}`,
        copiedAt: Date.now() - i * 60_000,
    }));
    const entries = [
        {id: "i1", blockId: "20261127000001-aaaaaaa", libraryDocId: "20261127000000-libdoc0", itemType: "text", title: "常用语 A", alias: "", category: "工作", tags: [], summary: "正文 A", createdAt: 1, updatedAt: 1},
    ];

    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: () => {},
        search: async (q) => {
            if (q.scope === "clipboard") {
                return {
                    entries: clipHistory.map((c, i) => ({
                        id: `xlc-clip-${i}`,
                        blockId: "",
                        libraryDocId: "",
                        itemType: "text",
                        title: c.text,
                        alias: "",
                        category: "剪贴板",
                        tags: [],
                        summary: c.text,
                        createdAt: c.copiedAt,
                        updatedAt: c.copiedAt,
                        isOmni: true,
                    })),
                    truncated: false,
                    total: clipHistory.length,
                };
            }
            return {entries, truncated: false, total: entries.length};
        },
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => ["工作"],
        preview: async (id) => id,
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
        getClipboardHistory: () => clipHistory,
        initialScope: "clipboard",
    });

    dlg.open();
    await new Promise((r) => setTimeout(r, 30));

    const listEl = dlg.dialog.element.querySelector(".xlc-list");
    assert.ok(listEl, "必须存在 .xlc-list");
    assert.ok(listEl.parentElement?.classList.contains("xlc-gm-list-col"), ".xlc-list 必须位于垂直 flex 列 .xlc-gm-list-col 内");
    assert.equal(listEl.style.flex || "", "", "垂直列内的 .xlc-list 严禁写入行内 flex:0 0 340px 锁定高度");
    assert.equal(listEl.style.width || "", "", "垂直列内的 .xlc-list 严禁写入行内固定宽度");

    const input = dlg.dialog.element.querySelector(".xlc-search-input");
    assert.ok(input, "必须存在搜索框");
    assert.equal(input.placeholder.includes("📋"), false, "剪贴板搜索占位符不得包含多余 📋 彩色 emoji");
    assert.equal(input.placeholder.includes("🔍"), false, "搜索占位符不得包含多余 🔍 彩色 emoji");

    dlg.destroy();
});

test("R444-2: SCSS 与编译产物必须保证 .xlc-list 垂直撑满、Dock 与各弹层容器无半截截断，且零 :has( / 零 >=15px blur", () => {
    const indexScss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {silenceDeprecations: ["import"]});

    // 1. GM 桌面端 .xlc-list 强制 flex 垂直撑满且 min-height: 0
    assert.match(
        indexScss,
        /\.xlc-dialog\.xlc-gm-surface:not\(\.xlc-dialog--mobile\):not\(\.xlc-dialog--mini\)[\s\S]*?\.xlc-list\s*\{[^}]*flex:\s*1\s+1\s+(?:0%|auto)\s*!important;[^}]*min-height:\s*0\s*!important;/,
        "GM 桌面端 .xlc-list 必须显式声明 flex 垂直撑满与 min-height: 0 !important"
    );

    // 2. Dock 列表必须具备 min-height: 0 以防 flex 容器内高度溢出/挤压
    assert.match(
        indexScss,
        /\.xlc-dock-list\s*\{[^}]*min-height:\s*0;/,
        ".xlc-dock-list 必须声明 min-height: 0"
    );

    // 3. 行业模板市场与拼板弹窗不得硬死封顶 440px/380px
    assert.equal(/\.xlc-starter-hub-list\s*\{[^}]*max-height:\s*440px;/.test(indexScss), false, ".xlc-starter-hub-list 不得硬封顶 440px");
    assert.equal(/\.xlc-pinboard-grid\s*\{[^}]*max-height:\s*380px;/.test(indexScss), false, ".xlc-pinboard-grid 不得硬封顶 380px");

    // 4. 0 :has( 与 0 blur >= 15px
    assert.equal((compiled.css.match(/:has\(/g) || []).length, 0, "编译后 CSS 必须 0 :has(");
    for (const m of compiled.css.matchAll(/blur\((\d+(?:\.\d+)?)px\)/g)) {
        assert.ok(Number(m[1]) < 15, `不得包含 >=15px 模糊: ${m[0]}`);
    }
});
