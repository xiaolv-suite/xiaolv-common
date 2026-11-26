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

function installGlobalDom(t) {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevGetComputedStyle = global.getComputedStyle;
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
        createTextNode: () => makeDomNode("#text"),
        getElementById: (id) => docEl.querySelector(`#${id}`),
        querySelector: (sel) => docEl.querySelector(sel),
        querySelectorAll: (sel) => docEl.querySelectorAll(sel),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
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
    t.after(() => {
        global.document = prevDoc;
        global.window = prevWin;
        global.getComputedStyle = prevGetComputedStyle;
    });
    return {doc, body, head, win};
}

function makeDialogClass(t, options = {}) {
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
            container.append(header);
            if (!options.omitBody) {
                const body = makeDomNode("div");
                body.className = "b3-dialog__body";
                container.append(body);
            }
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

function loadCaptureDialog(Dialog) {
    const built = buildSync({
        stdin: {
            contents: `export * as captureDialog from ${JSON.stringify(path.join(ROOT, "src/ui/capture-dialog.ts"))};`,
            resolveDir: ROOT,
            sourcefile: path.join(ROOT, "__round3_test_entry__.ts"),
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
    const shim = new Module(path.join(ROOT, "__round3_test_entry__.ts"));
    shim.filename = path.join(ROOT, "__round3_test_entry__.ts");
    shim.paths = Module._nodeModulePaths(ROOT);
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan"
        ? {...require("./stub-siyuan.cjs"), Plugin: class {}, Dialog}
        : originalRequire(id));
    shim._compile(built.outputFiles[0].text, shim.filename);
    return shim.exports.captureDialog;
}

test("ROUND3-COMMON-03: 销毁 CaptureDialog 时清理挂起的 aliasCheckTimer 且不触发游离 DOM 回调", async (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const captureDialog = loadCaptureDialog(Dialog);

    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const scheduled = [];
    const cleared = [];
    globalThis.setTimeout = (fn, ms, ...args) => {
        const handle = origSetTimeout(fn, ms, ...args);
        scheduled.push({handle, ms});
        return handle;
    };
    globalThis.clearTimeout = (handle) => {
        cleared.push(handle);
        return origClearTimeout(handle);
    };
    t.after(() => {
        globalThis.setTimeout = origSetTimeout;
        globalThis.clearTimeout = origClearTimeout;
    });

    // 1. 输入别名后在 150ms 防抖期结束前销毁弹窗：必须主动 clearTimeout 挂起的 aliasCheckTimer，且后续不调用 checkAliasConflict / 不改写 aliasHint
    let checkCalls1 = 0;
    const host1 = {formOpen: false, currentDialog: null, deps: null};
    host1.deps = {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: () => {},
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        findDuplicate: async () => null,
        checkAliasConflict: async () => {
            checkCalls1 += 1;
            return {conflict: true, itemTitle: "已占用条目"};
        },
    };
    captureDialog.openCaptureFormDialog(host1, host1.deps, "", "text", null);
    const dlg1 = Dialog.instances[0];
    const aliasEl1 = dlg1.element.querySelector('[data-xlc-control="capture.alias"]');
    const aliasHint1 = dlg1.element.querySelector(".xlc-alias-hint");
    assert.ok(aliasEl1 && aliasHint1);

    aliasEl1.value = "my-alias";
    aliasEl1.dispatchEvent("input");

    const debounceTimers = scheduled.filter((item) => item.ms === 150);
    assert.equal(debounceTimers.length, 1, "输入别名后应创建 1 个 150ms 防抖定时器");

    dlg1.destroy();
    assert.ok(cleared.includes(debounceTimers[0].handle), "destroyCallback 必须 clearTimeout 挂起的 aliasCheckTimer");

    // 再次幂等触发 destroyCallback 不应报错或重复异常
    dlg1._opts.destroyCallback?.();

    await new Promise((r) => origSetTimeout(r, 200));
    assert.equal(checkCalls1, 0, "销毁后等待超过防抖时间不得触发 checkAliasConflict");
    assert.equal(aliasHint1.textContent, "", "销毁后不得改写游离 aliasHint 文本");

    // 2. 在途异步 checkAliasConflict 返回前销毁弹窗：resolve 后不得改写已销毁表单的 aliasHint
    let resolveInFlight;
    const host2 = {formOpen: false, currentDialog: null, deps: null};
    host2.deps = {
        ...host1.deps,
        checkAliasConflict: () => new Promise((resolve) => {
            resolveInFlight = resolve;
        }),
    };
    captureDialog.openCaptureFormDialog(host2, host2.deps, "", "text", null);
    const dlg2 = Dialog.instances[1];
    const aliasEl2 = dlg2.element.querySelector('[data-xlc-control="capture.alias"]');
    const aliasHint2 = dlg2.element.querySelector(".xlc-alias-hint");

    aliasEl2.value = "inflight-alias";
    aliasEl2.dispatchEvent("input");
    await new Promise((r) => origSetTimeout(r, 180));
    assert.equal(typeof resolveInFlight, "function", "打开期间防抖应正常发起查重请求");

    dlg2.destroy();
    resolveInFlight({conflict: true, itemTitle: "晚到冲突"});
    await new Promise((r) => origSetTimeout(r, 20));
    assert.equal(aliasHint2.textContent, "", "弹窗关闭后在途异步查重返回不得改写游离 DOM");

    // 3. 弹窗保持打开时别名查重仍正常工作
    const host3 = {formOpen: false, currentDialog: null, deps: null};
    host3.deps = {
        ...host1.deps,
        checkAliasConflict: async () => ({conflict: true, itemTitle: "正常命中条目"}),
    };
    captureDialog.openCaptureFormDialog(host3, host3.deps, "", "text", null);
    const dlg3 = Dialog.instances[2];
    const aliasEl3 = dlg3.element.querySelector('[data-xlc-control="capture.alias"]');
    const aliasHint3 = dlg3.element.querySelector(".xlc-alias-hint");

    aliasEl3.value = "dup-alias";
    aliasEl3.dispatchEvent("input");
    await new Promise((r) => origSetTimeout(r, 200));
    assert.ok(aliasHint3.textContent.includes("正常命中条目"), "未关闭弹窗时查重提示应正常展示");
});

test("ROUND3-COMMON-04: CaptureDialog 缺少 body 提前销毁时不触发 aliasCheckTimer TDZ 异常", (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t, {omitBody: true});
    const captureDialog = loadCaptureDialog(Dialog);

    const host = {formOpen: true, currentDialog: null, deps: null};
    host.deps = {
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: () => {},
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        findDuplicate: async () => null,
    };
    assert.doesNotThrow(() => {
        captureDialog.openCaptureFormDialog(host, host.deps, "", "text", null);
    });
    assert.equal(host.formOpen, false);
    assert.equal(Dialog.instances[0].destroyed, true);
});
