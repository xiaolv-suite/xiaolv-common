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
        get className() { return _className; },
        set className(v) {
            _className = String(v || "");
            syncClassSet(_className);
        },
        get innerHTML() { return _innerHTML; },
        set innerHTML(v) {
            _innerHTML = String(v || "");
            if (_innerHTML === "") children.length = 0;
        },
        classList: {
            add: (...names) => {
                for (const n of names) if (n) cls.add(n);
                _className = Array.from(cls).join(" ");
            },
            remove: (...names) => {
                for (const n of names) cls.delete(n);
                _className = Array.from(cls).join(" ");
            },
            toggle: (name, force) => {
                const add = force === undefined ? !cls.has(name) : Boolean(force);
                if (add) cls.add(name);
                else cls.delete(name);
                _className = Array.from(cls).join(" ");
                return add;
            },
            contains: (name) => cls.has(name),
        },
        setAttribute(k, v) {
            const sv = String(v);
            attrs.set(k, sv);
            if (k === "class") {
                _className = sv;
                syncClassSet(sv);
            } else if (k === "id") {
                this.id = sv;
            }
        },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        hasAttribute(k) { return attrs.has(k); },
        appendChild(child) {
            if (!child) return child;
            child.parentElement = this;
            children.push(child);
            return child;
        },
        append(...nodes) { for (const n of nodes) this.appendChild(n); },
        remove() {
            this.isConnected = false;
            if (this.parentElement) {
                const idx = this.parentElement.children.indexOf(this);
                if (idx >= 0) this.parentElement.children.splice(idx, 1);
            }
        },
        addEventListener(ev, fn) {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
            const list = listeners.get(ev);
            if (!list) return;
            const i = list.indexOf(fn);
            if (i >= 0) list.splice(i, 1);
        },
        dispatchEvent(evObj) {
            for (const fn of [...(listeners.get(evObj.type) || [])]) fn(evObj);
            return true;
        },
        click() { this.dispatchEvent({type: "click", preventDefault() {}, stopPropagation() {}}); },
        focus() { this.ownerDocument && (this.ownerDocument.activeElement = this); },
        scrollIntoView() {},
        contains(other) {
            if (other === this) return true;
            return children.some((c) => c.contains?.(other));
        },
        closest(sel) {
            let cur = this;
            while (cur) {
                if (matchSingle(cur, sel)) return cur;
                cur = cur.parentElement;
            }
            return null;
        },
        querySelector(sel) {
            const sels = sel.split(",").map((s) => s.trim()).filter(Boolean);
            for (const c of children) {
                if (sels.some((s) => matchSingle(c, s))) return c;
                const deep = c.querySelector?.(sel);
                if (deep) return deep;
            }
            return null;
        },
        querySelectorAll(sel) {
            const sels = sel.split(",").map((s) => s.trim()).filter(Boolean);
            const out = [];
            const walk = (node) => {
                for (const c of node.children || []) {
                    if (sels.some((s) => matchSingle(c, s))) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        },
    };
    return el;
}

function installDom(t) {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevElement = globalThis.Element;
    const prevHTMLElement = globalThis.HTMLElement;
    const docListeners = new Map();
    const winListeners = new Map();
    const doc = {
        body: makeDomNode("body"),
        activeElement: null,
        createElement(tag) {
            const n = makeDomNode(tag);
            n.ownerDocument = doc;
            return n;
        },
        createElementNS(ns, tag) {
            const n = makeDomNode(tag);
            n.namespaceURI = ns;
            n.ownerDocument = doc;
            return n;
        },
        addEventListener(ev, fn) {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
            const list = docListeners.get(ev);
            if (list) {
                const i = list.indexOf(fn);
                if (i >= 0) list.splice(i, 1);
            }
        },
        querySelector(sel) { return doc.body.querySelector(sel); },
        querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    };
    doc.body.ownerDocument = doc;
    const vvListeners = new Map();
    const vv = {
        height: 844,
        addEventListener(ev, fn) { vvListeners.set(ev, fn); },
        removeEventListener(ev) { vvListeners.delete(ev); },
    };
    const win = {
        innerWidth: 1280,
        innerHeight: 800,
        visualViewport: vv,
        addEventListener(ev, fn) {
            if (!winListeners.has(ev)) winListeners.set(ev, []);
            winListeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
            const list = winListeners.get(ev);
            if (list) {
                const i = list.indexOf(fn);
                if (i >= 0) list.splice(i, 1);
            }
        },
    };
    globalThis.document = doc;
    globalThis.window = win;
    globalThis.Element = function() {};
    globalThis.HTMLElement = function() {};
    t.after(() => {
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
        globalThis.Element = prevElement;
        globalThis.HTMLElement = prevHTMLElement;
    });
    return {doc, win, vv, vvListeners};
}

function loadTsModule(relPath, doc) {
    const abs = path.join(ROOT, relPath);
    const out = buildSync({
        entryPoints: [abs],
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan"],
    });
    class MockDialog {
        constructor(opts = {}) {
            this.destroyed = false;
            this.destroyCallback = opts.destroyCallback;
            const root = doc.createElement("div");
            root.className = "b3-dialog";
            const container = doc.createElement("div");
            container.className = "b3-dialog__container";
            const header = doc.createElement("div");
            header.className = "b3-dialog__header";
            const title = doc.createElement("div");
            title.className = "b3-dialog__title";
            title.textContent = opts.title || "";
            header.appendChild(title);
            const body = doc.createElement("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            root.appendChild(container);
            doc.body.appendChild(root);
            this.element = root;
            MockDialog.instances.push(this);
        }
        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.element.remove();
            this.destroyCallback?.();
        }
    }
    MockDialog.instances = [];
    const origLoad = Module._load;
    Module._load = function(req, parent, isMain) {
        if (req === "siyuan") {
            return {
                Dialog: MockDialog,
                Menu: class { addItem() {} open() {} },
                confirm: () => {},
                getFrontend: () => (globalThis.window?.innerWidth <= 640 ? "mobile" : "desktop"),
            };
        }
        return origLoad.apply(this, arguments);
    };
    const mod = {exports: {}};
    try {
        const fn = new Function("exports", "require", "module", "__filename", "__dirname", out.outputFiles[0].text);
        fn(mod.exports, (id) => Module._load(id, mod, false), mod, abs, path.dirname(abs));
    } finally {
        Module._load = origLoad;
    }
    return {exports: mod.exports, MockDialog};
}

test("UIFIX-COMMON-P0-1: cleanSearchHighlight 彻底剥离 em/strong/span/a/kbd/img/svg/use 等行内标签、IAL 与单遍实体解码", () => {
    const {omniSearch} = require("./.build/entry.cjs");
    assert.equal(
        omniSearch.cleanSearchHighlight('<span data-type="strong">情况介绍</span> &amp; <strong>加粗</strong> <em>斜体</em> <a href="https://a.b">链接</a> {: id="20261202-abc"}'),
        "情况介绍 & 加粗 斜体 链接",
    );
    assert.equal(
        omniSearch.cleanSearchHighlight('图<img src="assets/a.png" alt="pic"/>标<svg viewBox="0 0 24 24"><path d="M0 0"/><use xlink:href="#iconStar"></use></svg><details open><summary>摘要</summary>文本</details>'),
        "图标摘要文本",
    );
    assert.equal(
        omniSearch.cleanSearchHighlight("if a < b and c > d then"),
        "if a < b and c > d then",
        "字面比较符 a < b and c > d 不得被误删",
    );
    assert.equal(
        omniSearch.cleanSearchHighlight("<u>下划线</u> <s>删除</s> <kbd>Enter</kbd> &apos;a&apos; &#39;b&#39; &#x27;c&#x27;"),
        "下划线 删除 Enter 'a' 'b' 'c'",
    );
    assert.equal(
        omniSearch.cleanSearchHighlight("a &lt; b and c &gt; d"),
        "a < b and c > d",
    );
    assert.equal(
        omniSearch.cleanSearchHighlight("&amp;#39; &amp;lt;tag&amp;gt;"),
        "&#39; &lt;tag&gt;",
        "单遍解码不得把双重编码实体 &amp;#39; 二次解成 '",
    );
});

test("UIFIX-COMMON-P0-2: _sovereign.scss 移除 svg:not([fill]) 且 index.ts 注册 ICONS 线性品牌图标", () => {
    const sovereignScss = fs.readFileSync(path.join(ROOT, "src", "styles", "_sovereign.scss"), "utf8");
    const indexTs = fs.readFileSync(path.join(ROOT, "src", "index.ts"), "utf8");
    assert.equal(sovereignScss.includes("svg:not([fill])"), false, "_sovereign.scss 不得包含 svg:not([fill])");
    assert.match(indexTs, /import\s+\{ICONS\}\s+from\s+"\.\/ui\/icons";/);
    assert.match(indexTs, /this\.addIcons\(ICONS\);/);

    const compiled = sass.compile(path.join(ROOT, "src", "styles", "index.scss")).css;
    assert.equal(compiled.includes("svg:not([fill])"), false, "编译产物不得包含 svg:not([fill])");
});

test("UIFIX-COMMON-P0-3: QuickLook / ShareCard / SyncDiffModal 禁止裸露英文 itemType 与内部字段/策略枚举", (t) => {
    const {doc} = installDom(t);
    const {exports: {CommonSearchDialog}} = loadTsModule("src/ui/dialog.ts", doc);
    const {exports: {openShareCardDialog}} = loadTsModule("src/ui/share-card.ts", doc);
    const {exports: {openSyncDiffModal}, MockDialog} = loadTsModule("src/ui/sync-diff-modal.ts", doc);
    const {syncDiff} = require("./.build/entry.cjs");

    // 1. QuickLook 刷新切换不同 itemType 时全部使用本地化类型名
    const entries = [
        {id: "1", blockId: "20261202000001-a1", libraryDocId: "20261202000000-lib", itemType: "url", title: "官网", alias: "", category: "", tags: [], summary: "https://example.com", createdAt: 1, updatedAt: 1},
        {id: "2", blockId: "20261202000002-a2", libraryDocId: "20261202000000-lib", itemType: "image", title: "海报", alias: "", category: "", tags: [], summary: "assets/p.png", createdAt: 1, updatedAt: 1},
        {id: "3", blockId: "20261202000003-a3", libraryDocId: "20261202000000-lib", itemType: "asset", title: "附件", alias: "", category: "", tags: [], summary: "assets/a.pdf", createdAt: 1, updatedAt: 1},
        {id: "4", blockId: "20261202000004-a4", libraryDocId: "20261202000000-lib", itemType: "structure", title: "块结构", alias: "", category: "", tags: [], summary: "结构", createdAt: 1, updatedAt: 1},
    ];
    const dlg = new CommonSearchDialog({
        t: tZh,
        search: async () => ({entries, truncated: false, total: entries.length}),
        preview: async (id) => entries.find((e) => e.id === id)?.summary || "",
        getSort: () => "title",
        setSort: () => {},
        runAction: async () => ({ok: true, message: "ok"}),
        getCategories: () => [],
        getTags: () => [],
    });
    dlg.dialog = new MockDialog({title: "test"});
    dlg.results = entries;
    dlg.activeIndex = 0;
    dlg.openQuickLook();
    const metaEl = dlg.dialog.element.querySelector(".xlc-quicklook-meta");
    assert.ok(metaEl.textContent.startsWith("网址"), `url 类型应显示「网址」，实得: ${metaEl.textContent}`);
    assert.equal(metaEl.getAttribute("aria-label"), "条目元数据：网址");

    dlg.activeIndex = 1;
    dlg.refreshQuickLookContent();
    assert.ok(metaEl.textContent.startsWith("图片"), `image 类型应显示「图片」，实得: ${metaEl.textContent}`);
    dlg.activeIndex = 2;
    dlg.refreshQuickLookContent();
    assert.ok(metaEl.textContent.startsWith("附件"), `asset 类型应显示「附件」，实得: ${metaEl.textContent}`);
    dlg.activeIndex = 3;
    dlg.refreshQuickLookContent();
    assert.ok(metaEl.textContent.startsWith("块结构"), `structure 类型应显示「块结构」，实得: ${metaEl.textContent}`);
    dlg.dialog.destroy();

    // 2. ShareCard 不得裸露 itemType
    const shareDlg = openShareCardDialog(
        {t: tZh, copyText: async () => true},
        {id: "1", title: "链接卡", itemType: "url"},
        "xlc://code",
    );
    const shareBadge = shareDlg.element.querySelector(".xlc-badge");
    assert.equal(shareBadge.textContent, "网址");
    shareDlg.destroy();

    // 3. SyncDiffModal 策略下拉、itemType 与 changedFields（含新增/删除的 id）全部本地化
    const local = [
        {id: "1", title: "A", kramdown: "old", itemType: "url", tags: ["t1"], category: "c", createdAt: 1, updatedAt: 1},
        {id: "2", title: "仅本地", kramdown: "only-local", itemType: "text", tags: [], category: "c", createdAt: 1, updatedAt: 1},
    ];
    const remote = [
        {id: "1", title: "B", kramdown: "new", itemType: "code", tags: ["t2"], category: "c", createdAt: 1, updatedAt: 2000},
        {id: "3", title: "仅远端", kramdown: "only-remote", itemType: "image", tags: [], category: "c", createdAt: 1, updatedAt: 2000},
    ];
    const report = syncDiff.diffLibraries(local, remote);
    const modal = openSyncDiffModal({report, localEntries: local});
    const html = modal.element.innerHTML;
    assert.equal(html.includes("smart-merge:"), false, "策略下拉不得裸露 smart-merge: 前缀");
    assert.equal(html.includes(">code<"), false, "类型列不得裸露 code");
    assert.equal(html.includes(">image<"), false, "类型列不得裸露 image");
    assert.equal(html.includes(">kramdown<"), false, "变动字段不得裸露 kramdown");
    assert.equal(html.includes(">id<"), false, "新增/删除变动字段不得裸露 id");
    assert.ok(html.includes("代码") && html.includes("图片") && html.includes("编号") && html.includes("正文") && html.includes("标题"), "必须展示本地化中文类型与字段名");
    modal.close();
});

test("UIFIX-COMMON-P1: .xlc-mobile-modal 使用 --lv-vv-h 自适应软键盘高度且不再锁死 100dvh", (t) => {
    const indexScss = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    const mobileModalBlock = indexScss.match(/\.b3-dialog__container\.xlc-mobile-modal\s*\{[\s\S]*?box-sizing:\s*border-box;/);
    assert.ok(mobileModalBlock, "必须存在 .xlc-mobile-modal 样式块");
    assert.match(mobileModalBlock[0], /height:\s*var\(--lv-vv-h,\s*var\(--xlc-vv-h,\s*100dvh\)\)\s*!important;/);
    assert.equal(indexScss.includes("--xlc-vv-height"), false, "不得残留拼写错误 --xlc-vv-height");

    const {doc, win, vv, vvListeners} = installDom(t);
    win.innerWidth = 390;
    win.innerHeight = 844;
    const {exports: {adaptSecondaryDialogForMobile}, MockDialog} = loadTsModule("src/ui/dialog-dom.ts", doc);
    const dlg = new MockDialog({title: "输入测试"});
    adaptSecondaryDialogForMobile(dlg, "关闭");
    const container = dlg.element.querySelector(".b3-dialog__container");
    assert.ok(container.classList.contains("xlc-mobile-modal"));
    assert.equal(dlg.element.style["--lv-vv-h"], "844px");

    // 模拟软键盘弹出缩小 visualViewport
    vv.height = 460;
    win.innerHeight = 460;
    vvListeners.get("resize")();
    assert.equal(dlg.element.style["--lv-vv-h"], "460px");
    assert.equal(dlg.element.style["--xlc-vv-h"], "460px");
    assert.equal(dlg.element.classList.contains("lv-keyboard-open"), true);

    dlg.destroy();
    assert.equal(vvListeners.has("resize"), false, "弹窗销毁后必须解绑 visualViewport resize 监听");
});
