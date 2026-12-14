"use strict";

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

module.exports = {installGlobalDom, makeDialogClass, loadModules, loadModule, tZh, ROOT};
