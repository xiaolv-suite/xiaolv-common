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
    const prevFetch = global.fetch;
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
        createTextNode: () => makeDomNode("#text"),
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
        _listeners: docListeners,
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

function loadSources(entries, siyuanOverrides = {}) {
    const built = buildSync({
        stdin: {
            contents: entries.map(([name, rel]) => `export * as ${name} from ${JSON.stringify(path.join(ROOT, rel))};`).join("\n"),
            resolveDir: ROOT,
            sourcefile: path.join(ROOT, "__round2_test_entry__.ts"),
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
    const shim = new Module(path.join(ROOT, "__round2_test_entry__.ts"));
    shim.filename = path.join(ROOT, "__round2_test_entry__.ts");
    shim.paths = Module._nodeModulePaths(ROOT);
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan"
        ? {...require("./stub-siyuan.cjs"), Plugin: class {}, ...siyuanOverrides}
        : originalRequire(id));
    shim._compile(built.outputFiles[0].text, shim.filename);
    return shim.exports;
}

function makePopoverPluginStub() {
    return {
        unloading: false,
        quickAccessPopoverDismiss: null,
        topBarElement: null,
        state: {
            favorites: [],
            usage: {},
            recents: [],
            sort: "recent",
        },
        library: {
            ensureIndex: async () => ({
                entries: [
                    {id: "item-1", title: "测试常用语", content: "hello", itemType: "text", tags: [], category: ""},
                ],
            }),
            getItem: async () => ({ok: false, message: "not-needed"}),
        },
        executor: {run: async () => ({ok: true, message: "ok"})},
        service: {touchRecent: () => {}},
        recordUsage: () => {},
        notify: () => {},
        notifyExternalDataChange: () => {},
    };
}

test("ROUND2-COMMON-01: 极速常用气泡点击内部与非 Esc 按键不丢失关闭监听，点外部与 Esc 可稳定关闭并清理", async (t) => {
    const {doc} = installGlobalDom(t);
    const {searchModal} = loadSources([["searchModal", "src/service/search-modal.ts"]]);
    const plugin = makePopoverPluginStub();

    await searchModal.openQuickAccessPopover(plugin);
    await new Promise((r) => setTimeout(r, 25));

    const popover = doc.querySelector(".xlc-quick-popover");
    assert.ok(popover, "应成功挂载 .xlc-quick-popover");
    assert.equal(doc._listenerCount("click"), 1);
    assert.equal(doc._listenerCount("keydown"), 1);

    // 1. 点击气泡内部后，气泡保持开启且点击监听不得因 once 被卸载
    const head = popover.querySelector(".xlc-quick-popover-head");
    doc.dispatchEvent({type: "click", target: head, preventDefault: () => {}, stopPropagation: () => {}});
    assert.ok(doc.querySelector(".xlc-quick-popover"), "点击气泡内部不应关闭气泡");
    assert.equal(doc._listenerCount("click"), 1, "点击气泡内部后 click 监听必须保留");

    // 2. 按非 Esc 键后，气泡保持开启且键盘监听不得因 once 被卸载
    doc.dispatchEvent({type: "keydown", key: "ArrowDown", preventDefault: () => {}, stopPropagation: () => {}});
    doc.dispatchEvent({type: "keydown", key: "Tab", preventDefault: () => {}, stopPropagation: () => {}});
    assert.ok(doc.querySelector(".xlc-quick-popover"), "按非 Esc 键不应关闭气泡");
    assert.equal(doc._listenerCount("keydown"), 1, "按非 Esc 键后 keydown 监听必须保留");

    // 3. 随后点击外部区域，气泡必须关闭且监听清理归零
    const outside = doc.createElement("div");
    doc.body.appendChild(outside);
    doc.dispatchEvent({type: "click", target: outside, preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(doc.querySelector(".xlc-quick-popover"), null, "点击气泡外部后必须关闭气泡");
    assert.equal(doc._listenerCount("click"), 0, "关闭后必须移除 document click 监听");
    assert.equal(doc._listenerCount("keydown"), 0, "关闭后必须移除 document keydown 监听");
    assert.equal(plugin.quickAccessPopoverDismiss, null);

    // 4. 再次打开后先点击内部与按非 Esc 键，再按 Esc 必须能关闭并幂等清理
    await searchModal.openQuickAccessPopover(plugin);
    await new Promise((r) => setTimeout(r, 25));
    const popover2 = doc.querySelector(".xlc-quick-popover");
    assert.ok(popover2);
    doc.dispatchEvent({type: "click", target: popover2, preventDefault: () => {}, stopPropagation: () => {}});
    doc.dispatchEvent({type: "keydown", key: "Enter", preventDefault: () => {}, stopPropagation: () => {}});
    doc.dispatchEvent({type: "keydown", key: "Escape", preventDefault: () => {}, stopPropagation: () => {}});
    assert.equal(doc.querySelector(".xlc-quick-popover"), null, "按 Esc 后必须关闭气泡");
    assert.equal(doc._listenerCount("click"), 0);
    assert.equal(doc._listenerCount("keydown"), 0);

    // 5. 10ms 挂载窗口内立即关闭，不得泄漏延迟注册的全局监听，且重复 dismiss 幂等
    await searchModal.openQuickAccessPopover(plugin);
    const dismissFn = plugin.quickAccessPopoverDismiss;
    searchModal.closeQuickAccessPopover(plugin);
    dismissFn?.();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(doc.querySelector(".xlc-quick-popover"), null);
    assert.equal(doc._listenerCount("click"), 0, "提前关闭后延迟定时器不得泄漏 click 监听");
    assert.equal(doc._listenerCount("keydown"), 0, "提前关闭后延迟定时器不得泄漏 keydown 监听");
});

test("ROUND2-COMMON-02: CaptureDialog 主动点击「取消」清空草稿且不误存；Esc 与遮罩/销毁关闭保留草稿保护", (t) => {
    installGlobalDom(t);
    const Dialog = makeDialogClass(t);
    const {captureDialog, captureDraft} = loadSources([
        ["captureDialog", "src/ui/capture-dialog.ts"],
        ["captureDraft", "src/model/capture-draft.ts"],
    ], {Dialog});

    const makeDeps = (notices) => ({
        t: tZh,
        getSelectionText: () => ({text: "", blockId: null}),
        currentDocId: () => null,
        readClipboardText: async () => "",
        createItem: async () => ({ok: true, message: "ok"}),
        notify: (kind, message) => notices.push({kind, message}),
        getBlockKramdown: async () => null,
        exportDocContent: async () => null,
        aiEnabled: () => false,
        findDuplicate: async () => null,
    });

    // 1. 预置遗留草稿后打开捕获窗，编辑新内容并主动点击「取消」：草稿必须彻底清空且 destroyCallback 不回存
    captureDraft.setSessionDraft({content: "遗留草稿", title: "旧标题"});
    const notices1 = [];
    const host1 = {formOpen: false, currentDialog: null, deps: null};
    host1.deps = makeDeps(notices1);
    captureDialog.openCaptureFormDialog(host1, host1.deps, "", "text", null);

    const dlg1 = Dialog.instances[0];
    const content1 = dlg1.element.querySelector('[data-xlc-control="capture.content"]');
    const title1 = dlg1.element.querySelector('[data-xlc-control="capture.title"]');
    content1.value = "用户决定放弃的输入内容";
    title1.value = "废弃标题";
    const cancelBtn = dlg1.element.querySelector('[data-xlc-control="capture.cancel"]');
    assert.ok(cancelBtn, "捕获弹窗必须存在取消按钮");
    cancelBtn.click();

    assert.equal(dlg1.destroyed, true, "点击取消必须销毁弹窗");
    assert.equal(host1.formOpen, false);
    assert.equal(captureDraft.getSessionDraft(), null, "主动点击取消后 sessionDraft 必须为 null");

    // 2. 再次打开捕获弹窗时不得出现未保存草稿恢复条
    const host2 = {formOpen: false, currentDialog: null, deps: null};
    host2.deps = makeDeps([]);
    captureDialog.openCaptureFormDialog(host2, host2.deps, "", "text", null);
    const dlg2 = Dialog.instances[1];
    assert.equal(dlg2.element.querySelector(".xlc-draft-resume-banner"), null, "主动取消后再次打开不得弹出草稿恢复条");

    // 3. 误触遮罩/右上角关闭（直接 destroy）必须继续保留草稿防丢保护
    const content2 = dlg2.element.querySelector('[data-xlc-control="capture.content"]');
    content2.value = "误触关闭前的草稿内容";
    dlg2.destroy();
    assert.deepEqual(captureDraft.getSessionDraft()?.content, "误触关闭前的草稿内容", "非主动取消关闭必须保留草稿");

    // 4. 表单内按 Esc 触发暂存并通知，销毁后草稿保留
    captureDraft.setSessionDraft(null);
    const notices3 = [];
    const host3 = {formOpen: false, currentDialog: null, deps: null};
    host3.deps = makeDeps(notices3);
    captureDialog.openCaptureFormDialog(host3, host3.deps, "", "text", null);
    const dlg3 = Dialog.instances[2];
    const form3 = dlg3.element.querySelector(".xlc-capture");
    const content3 = dlg3.element.querySelector('[data-xlc-control="capture.content"]');
    content3.value = "按Esc前输入的草稿";
    form3.dispatchEvent({
        type: "keydown",
        key: "Escape",
        keyCode: 27,
        isComposing: false,
        repeat: false,
        preventDefault: () => {},
        stopPropagation: () => {},
    });
    dlg3.destroy();
    assert.equal(captureDraft.getSessionDraft()?.content, "按Esc前输入的草稿", "按 Esc 关闭必须保留草稿");
    assert.ok(notices3.some((n) => n.message.includes("暂存未保存草稿")));
});
