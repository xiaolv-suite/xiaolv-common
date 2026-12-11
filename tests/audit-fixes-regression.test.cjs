"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const root = path.resolve(__dirname, "..");

function createDomEnv(options = {}) {
    class FakeClassList {
        constructor(el) {
            this.el = el;
            this.set = new Set();
        }
        syncFromString(str) {
            this.set = new Set(String(str || "").split(/\s+/).filter(Boolean));
        }
        add(...names) {
            for (const n of names) if (n) this.set.add(n);
            this.el._className = Array.from(this.set).join(" ");
        }
        remove(...names) {
            for (const n of names) this.set.delete(n);
            this.el._className = Array.from(this.set).join(" ");
        }
        toggle(name, force) {
            if (force === undefined) {
                if (this.set.has(name)) { this.set.delete(name); this.el._className = Array.from(this.set).join(" "); return false; }
                this.set.add(name); this.el._className = Array.from(this.set).join(" "); return true;
            }
            if (force) this.set.add(name); else this.set.delete(name);
            this.el._className = Array.from(this.set).join(" ");
            return Boolean(force);
        }
        contains(name) {
            return this.set.has(name);
        }
    }

    function camelToKebab(str) {
        return str.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
    }

    function matchesSingleSelector(el, sel) {
        const s = sel.trim();
        if (!s) return false;
        const attrMatch = s.match(/^([a-z0-9_-]+)?\[([a-z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/i);
        if (attrMatch) {
            const [, tag, attr, v1, v2, v3] = attrMatch;
            if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
            const actual = el.getAttribute(attr);
            const expected = v1 ?? v2 ?? v3;
            if (expected !== undefined) return actual === expected;
            return actual !== null && actual !== undefined;
        }
        const classMatch = s.match(/^([a-z0-9_-]+)?\.([a-z0-9_-]+)$/i);
        if (classMatch) {
            const [, tag, cls] = classMatch;
            if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
            return el.classList.contains(cls);
        }
        const idMatch = s.match(/^#([a-z0-9_-]+)$/i);
        if (idMatch) return el.id === idMatch[1];
        if (/^[a-z0-9_-]+$/i.test(s)) return el.tagName.toLowerCase() === s.toLowerCase();
        return false;
    }

    function matchesSelector(el, selector) {
        for (const group of selector.split(",")) {
            const parts = group.trim().split(/\s+/).filter(Boolean);
            if (parts.length === 1 && matchesSingleSelector(el, parts[0])) return true;
            if (parts.length >= 2) {
                const last = parts[parts.length - 1];
                if (!matchesSingleSelector(el, last)) continue;
                let cur = el.parentNode;
                let idx = parts.length - 2;
                while (cur && idx >= 0) {
                    if (matchesSingleSelector(cur, parts[idx])) idx--;
                    cur = cur.parentNode;
                }
                if (idx < 0) return true;
            }
        }
        return false;
    }

    class FakeElement {
        constructor(tagName) {
            this.tagName = String(tagName || "div").toUpperCase();
            this._className = "";
            this.classList = new FakeClassList(this);
            this.attrs = new Map();
            this.children = [];
            this.parentNode = null;
            this.style = {
                setProperty: (k, v) => { this.style[k] = v; },
                removeProperty: (k) => { delete this.style[k]; },
            };
            this.listeners = new Map();
            this.value = "";
            this._textContent = "";
            this.disabled = false;
            this.hidden = false;
            this.checked = false;
            this.isConnected = true;
            const self = this;
            this.dataset = new Proxy({}, {
                get(_, prop) {
                    return self.attrs.get("data-" + camelToKebab(String(prop)));
                },
                set(_, prop, val) {
                    self.attrs.set("data-" + camelToKebab(String(prop)), String(val));
                    return true;
                },
            });
        }
        get textContent() {
            if (this.children.length === 0) return this._textContent || "";
            return this.children.map((c) => c.textContent || "").join("");
        }
        set textContent(v) {
            this._textContent = String(v ?? "");
            this.children = [];
        }
        get className() { return this._className; }
        set className(val) { this._className = String(val || ""); this.classList.syncFromString(this._className); }
        get id() { return this.attrs.get("id") || ""; }
        set id(v) { this.attrs.set("id", String(v)); }
        get innerHTML() { return this._innerHTML || ""; }
        set innerHTML(v) {
            this._innerHTML = String(v || "");
            if (this._innerHTML === "") {
                this.children = [];
                this.textContent = "";
            }
        }
        setAttribute(k, v) { this.attrs.set(String(k).toLowerCase(), String(v)); }
        getAttribute(k) { const key = String(k).toLowerCase(); return this.attrs.has(key) ? this.attrs.get(key) : null; }
        removeAttribute(k) { this.attrs.delete(String(k).toLowerCase()); }
        get firstChild() { return this.children[0] || null; }
        get lastChild() { return this.children[this.children.length - 1] || null; }
        insertBefore(node, ref) {
            if (!node) return node;
            if (node.parentNode && node.parentNode !== this) {
                const idx = node.parentNode.children.indexOf(node);
                if (idx >= 0) node.parentNode.children.splice(idx, 1);
            }
            node.parentNode = this;
            const idx = ref ? this.children.indexOf(ref) : -1;
            if (idx >= 0) this.children.splice(idx, 0, node);
            else this.children.push(node);
            return node;
        }
        prepend(...nodes) {
            for (const n of [...nodes].reverse()) {
                const node = typeof n === "string" ? doc.createTextNode(n) : n;
                if (node) this.insertBefore(node, this.firstChild);
            }
        }
        appendChild(child) {
            if (!child) return child;
            if (child.parentNode && child.parentNode !== this) {
                const idx = child.parentNode.children.indexOf(child);
                if (idx >= 0) child.parentNode.children.splice(idx, 1);
            }
            child.parentNode = this;
            this.children.push(child);
            return child;
        }
        append(...nodes) {
            for (const n of nodes) {
                if (typeof n === "string") this.appendChild(doc.createTextNode(n));
                else if (n) this.appendChild(n);
            }
        }
        after(...nodes) {
            if (!this.parentNode) return;
            const idx = this.parentNode.children.indexOf(this);
            if (idx < 0) return;
            const inserted = nodes.filter(Boolean).map((n) => (typeof n === "string" ? doc.createTextNode(n) : n));
            for (const n of inserted) n.parentNode = this.parentNode;
            this.parentNode.children.splice(idx + 1, 0, ...inserted);
        }
        replaceChildren(...nodes) {
            this.children = [];
            this.append(...nodes);
        }
        remove() {
            if (this.parentNode) {
                const idx = this.parentNode.children.indexOf(this);
                if (idx >= 0) this.parentNode.children.splice(idx, 1);
                this.parentNode = null;
            }
        }
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        }
        removeEventListener(type, fn) {
            const arr = this.listeners.get(type);
            if (!arr) return;
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
        }
        dispatchEvent(ev) {
            const event = ev || {type: ""};
            event.target = event.target || this;
            event.stopPropagation = event.stopPropagation || (() => { event._stopped = true; });
            event.preventDefault = event.preventDefault || (() => {});
            let cur = this;
            while (cur) {
                event.currentTarget = cur;
                for (const fn of [...(cur.listeners?.get(event.type) || [])]) {
                    fn.call(cur, event);
                }
                if (event._stopped) break;
                cur = cur.parentNode;
            }
            return true;
        }
        click() {
            return this.dispatchEvent({type: "click"});
        }
        focus() { doc.activeElement = this; }
        blur() {}
        select() {}
        setSelectionRange() {}
        scrollIntoView() {}
        getBoundingClientRect() { return {top: 10, left: 10, right: 200, bottom: 50, width: 190, height: 40}; }
        closest(sel) {
            let cur = this;
            while (cur) {
                if (matchesSelector(cur, sel)) return cur;
                cur = cur.parentNode;
            }
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const visit = (node) => {
                for (const c of node.children || []) {
                    if (c instanceof FakeElement) {
                        if (matchesSelector(c, sel)) out.push(c);
                        visit(c);
                    }
                }
            };
            visit(this);
            return out;
        }
        querySelector(sel) {
            return this.querySelectorAll(sel)[0] || null;
        }
    }

    const copiedExecCommands = [];
    const body = new FakeElement("body");
    const doc = {
        body,
        documentElement: new FakeElement("html"),
        activeElement: null,
        createElement: (tag) => new FakeElement(tag),
        createTextNode: (text) => ({nodeType: 3, textContent: String(text || ""), parentNode: null}),
        querySelector: (sel) => body.querySelector(sel),
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        addEventListener: () => {},
        removeEventListener: () => {},
        execCommand: (cmd) => {
            if (cmd === "copy") {
                const ta = body.querySelectorAll("textarea").pop();
                copiedExecCommands.push(ta ? ta.value : "");
                return true;
            }
            return false;
        },
    };

    class FakeDialog {
        constructor(opts = {}) {
            this.element = doc.createElement("div");
            this.element.className = "b3-dialog";
            const scrim = doc.createElement("div");
            scrim.className = "b3-dialog__scrim";
            const container = doc.createElement("div");
            container.className = "b3-dialog__container";
            const header = doc.createElement("div");
            header.className = "b3-dialog__header";
            header.textContent = opts.title || "";
            const bodyEl = doc.createElement("div");
            bodyEl.className = "b3-dialog__body";
            container.append(header, bodyEl);
            this.element.append(scrim, container);
            doc.body.appendChild(this.element);
            this._destroyCb = opts.destroyCallback;
        }
        destroy() {
            this._destroyCb?.();
            this.element.remove();
        }
    }

    return {
        doc,
        copiedExecCommands,
        FakeDialog,
        win: {
            innerWidth: options.innerWidth ?? 1280,
            innerHeight: options.innerHeight ?? 800,
            isSecureContext: options.isSecureContext ?? true,
            addEventListener: () => {},
            removeEventListener: () => {},
            getSelection: () => null,
        },
    };
}

function loadCombined(entries, customStub) {
    const code = entries.map(([name, rel]) => `import * as ${name} from "./${rel}";`).join("\n")
        + `\nexport { ${entries.map(([name]) => name).join(", ")} };\n`;
    const built = buildSync({
        stdin: {
            contents: code,
            resolveDir: root,
            sourcefile: path.join(root, "__combined__.ts"),
            loader: "ts",
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(root, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const loaded = new Module(path.join(root, "__combined__.ts"));
    loaded.filename = path.join(root, "__combined__.ts");
    loaded.paths = Module._nodeModulePaths(root);
    const originalRequire = loaded.require.bind(loaded);
    loaded.require = (id) => {
        if (id !== "siyuan") return originalRequire(id);
        const base = require("./stub-siyuan.cjs");
        return {...base, Plugin: class {}, ...(customStub || {})};
    };
    loaded._compile(built.outputFiles[0].text, loaded.filename);
    return loaded.exports;
}

function loadSource(relative, customStub) {
    const sourcePath = path.join(root, relative);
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
        alias: {"@": path.join(root, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const loaded = new Module(sourcePath);
    loaded.filename = sourcePath;
    loaded.paths = Module._nodeModulePaths(root);
    const originalRequire = loaded.require.bind(loaded);
    loaded.require = (id) => {
        if (id !== "siyuan") return originalRequire(id);
        const base = require("./stub-siyuan.cjs");
        return {...base, Plugin: class {}, ...(customStub || {})};
    };
    loaded._compile(built.outputFiles[0].text, sourcePath);
    return loaded.exports;
}

test("Audit P0-1 · XiaolvCommonPlugin.onload() 必须先于 registerEntries() 初始化 host，桌面端真实注册 xiaolv-common-dock", async () => {
    const Plugin = loadSource("src/index.ts").default;
    const dockCalls = [];
    const listeners = new Map();

    const plugin = new Plugin();
    plugin.name = "xiaolv-common";
    plugin.commands = [];
    plugin.data = {};
    plugin.i18n = {pluginName: "小驴常用"};
    plugin.eventBus = {
        on(name, fn) {
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name).add(fn);
        },
        off(name, fn) {
            listeners.get(name)?.delete(fn);
        },
    };
    plugin.addIcons = () => {};
    plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
    plugin.addDock = (opts) => {
        dockCalls.push({type: opts.type, hasHost: Boolean(plugin.host), isMobile: plugin.host?.isMobile?.()});
        return opts;
    };
    plugin.loadData = async (k) => {
        if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261124150000"], containerDocIds: [], configuredAt: 1};
        if (k === "state.json") return {schemaVersion: 2, favorites: [], search: {pinyin: true}};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    try {
        assert.equal(dockCalls.length, 1, "桌面端 onload() 必须精确调用一次 addDock()");
        assert.equal(dockCalls[0].type, "xiaolv-common-dock", "Dock type 必须为 xiaolv-common-dock");
        assert.equal(dockCalls[0].hasHost, true, "调用 addDock() 时 this.host 必须已完成初始化");
        assert.equal(dockCalls[0].isMobile, false);
    } finally {
        await plugin.onunload();
    }
});

test("Audit P0-2 · Electron 渲染进程同时存在 process.versions.node 与 __webpack_require__ 时，拼音适配器走异步加载且 settingsContext 不抛 TypeError", async () => {
    const origWebpackRequire = globalThis.__webpack_require__;
    globalThis.__webpack_require__ = function mockWebpackRequire() {};
    try {
        const mod = loadSource("src/index.ts");
        const Plugin = mod.default;
        const plugin = new Plugin();
        plugin.name = "xiaolv-common";
        plugin.commands = [];
        plugin.data = {};
        plugin.i18n = {};
        plugin.eventBus = {on: () => {}, off: () => {}};
        plugin.addIcons = () => {};
        plugin.addCommand = (cmd) => { plugin.commands.push(cmd); };
        plugin.addDock = () => ({});
        plugin.loadData = async (k) => {
            if (k === "config.json") return {configVersion: 1, mode: "notebook", notebookIds: ["20261124150000"], containerDocIds: [], configuredAt: 1};
            if (k === "state.json") return {schemaVersion: 2, favorites: [], search: {pinyin: true}};
            return null;
        };
        plugin.saveData = async () => ({code: 0});

        await plugin.onload();
        // 等待动态 import("./model/pinyin-tiny") 微任务完成
        await new Promise((r) => setTimeout(r, 30));

        const {pinyin} = require("./.build/entry.cjs");
        // 注意：tests/entry.ts 与 loadSource("src/index.ts") 各有一份 pinyin 模块实例；
        // 因此通过真实的 plugin.library / search 或源码验证双重生效
        assert.doesNotThrow(() => plugin.settingsContext(), "Electron 下调用 settingsContext() 绝不能抛 TypeError: nodeRequire(...) is null");

        const indexSrc = fs.readFileSync(path.join(root, "src", "index.ts"), "utf8");
        assert.match(indexSrc, /typeof __webpack_require__\s*===\s*"undefined"/, "src/index.ts 必须用 typeof __webpack_require__ === 'undefined' 区分非 Webpack Node 环境");
        assert.doesNotMatch(indexSrc, /const isNodeRuntime\s*=\s*typeof process\s*!==\s*"undefined"\s*&&\s*Boolean\(process\.versions\?\.node\)/, "禁止裸用 process.versions.node 判定运行时导致 Electron 误判");

        // 同时验证在无 __webpack_require__ 干扰的同实例 entry.cjs 中，createTinyPinyinAdapter 可注解中文首字母
        const {pinyinTiny} = require("./.build/entry.cjs");
        const adapter = pinyinTiny.createTinyPinyinAdapter();
        const anno = adapter.annotate({title: "真机离线新建条目", alias: ""});
        assert.ok(anno && anno.pyi.includes("zjlxxjtm"), `期望首字母含 zjlxxjtm，实际: ${JSON.stringify(anno)}`);
        assert.ok(anno && anno.py.includes("zhenji"), `期望全拼含 zhenji，实际: ${JSON.stringify(anno)}`);
        assert.ok(pinyin);

        await plugin.onunload();
    } finally {
        if (origWebpackRequire === undefined) delete globalThis.__webpack_require__;
        else globalThis.__webpack_require__ = origWebpackRequire;
    }
});

test("Audit P1-1 · 移动端主按钮/行点击/队列/拼板/合并收录均通过 preview() 拉取完整正文与变量，而非截断 240 字 summary", async () => {
    const {doc, win, FakeDialog} = createDomEnv({innerWidth: 390, innerHeight: 844});
    const origDoc = global.document;
    const origWin = global.window;
    const origNavDesc = Object.getOwnPropertyDescriptor(global, "navigator");
    global.document = doc;
    global.window = win;
    Object.defineProperty(global, "navigator", {
        value: {clipboard: undefined},
        configurable: true,
        writable: true,
    });

    try {
        const combined = loadCombined([["dialog", "src/ui/dialog.ts"], ["pasteQueue", "src/model/paste-queue.ts"]], {Dialog: FakeDialog});
        const {CommonSearchDialog} = combined.dialog;
        const {getActivePasteQueue} = combined.pasteQueue;
        const longMarkdown = "**重要模板**\n\n" + "长文正文".repeat(70) + "\n\n姓名：{{xlc:ask:客户名称}}";
        const truncatedSummary = "长文正文".repeat(60); // 240 字，无 Markdown 和变量
        assert.equal(truncatedSummary.length, 240);
        assert.ok(longMarkdown.length > 280);

        const copiedTexts = [];
        let previewCalls = 0;
        let capturedOmniEntry = null;
        const entry1 = {
            id: "xlc-long-1",
            blockId: "20261124150000-blk0001",
            libraryDocId: "20261124150000-doc0001",
            itemType: "markdown",
            title: "超长含变量模板",
            alias: "",
            tags: [],
            category: "模板",
            summary: truncatedSummary,
            varCount: 1,
            createdAt: 1,
            updatedAt: 1,
        };
        const entry2 = {
            id: "xlc-long-2",
            blockId: "20261124150000-blk0002",
            libraryDocId: "20261124150000-doc0001",
            itemType: "markdown",
            title: "第二条长文",
            alias: "",
            tags: [],
            category: "模板",
            summary: truncatedSummary,
            varCount: 0,
            createdAt: 1,
            updatedAt: 1,
        };
        const fullMap = {
            "xlc-long-1": longMarkdown,
            "xlc-long-2": "## 第二条完整正文\n\n" + "完整内容".repeat(70),
        };

        const dlg = new CommonSearchDialog({
            t: (k) => k,
            notify: () => {},
            search: async () => ({entries: [entry1, entry2], truncated: false, total: 2}),
            searchDocs: async () => [],
            insertToDoc: async () => true,
            duplicateItem: async () => {},
            saveTransformed: async () => {},
            getTags: async () => [],
            getCategories: async () => [],
            preview: async (id) => { previewCalls++; return fullMap[id] || ""; },
            runAction: async () => ({ok: true, message: "ok"}),
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            openSource: async () => ({ok: true, message: "ok"}),
            editItem: async () => {},
            deleteItem: async () => {},
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            toggleFavorite: () => true,
            isFavorite: () => false,
            insertRaw: async () => true,
            copyText: async (text) => { copiedTexts.push(text); return true; },
            getSort: () => "manual",
            setSort: () => {},
            openSetup: () => {},
            providerSearch: async () => [],
            insertProviderPayload: async () => true,
            copyProviderPayload: async () => true,
            getUsage: () => ({}),
            newItem: () => {},
            aiSemantic: async () => ({ok: true, entries: []}),
            aiTransform: async () => ({ok: true, text: ""}),
            listCustomTransforms: () => [],
            aiTransformCustom: async () => ({ok: true, text: ""}),
            aiEnabled: () => false,
            promptVariables: () => true,
            isSourceMissing: () => false,
            close: () => {},
            isMobile: () => true,
            captureOmniWithForm: (e) => { capturedOmniEntry = e; },
        });

        // 直接调用真实 open() 挂载完整移动端 DOM（含 listEl 与 preview.mobile-primary 底栏按钮）
        dlg.open();
        await new Promise((r) => setTimeout(r, 30));

        // 1) 移动端列表行不应渲染重复的第二个「复制」按钮 (item.copy-common)
        const dupCopyBtns = dlg.dialog.element.querySelectorAll("[data-xlc-control='item.copy-common']");
        assert.equal(dupCopyBtns.length, 0, "移动端行内不得出现第二个重复的「复制」按钮");

        // 2) 移动端底栏主按钮 [preview.mobile-primary] 与列表行点击必须走 preview() 复制完整正文+变量
        const mobilePrimaryBtn = dlg.dialog.element.querySelector("[data-xlc-control='preview.mobile-primary']");
        assert.ok(mobilePrimaryBtn, "必须渲染移动端底栏主按钮 preview.mobile-primary");
        mobilePrimaryBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(copiedTexts[copiedTexts.length - 1], longMarkdown, "移动端底栏主按钮必须复制完整 Markdown 与变量");

        const firstRow = dlg.dialog.element.querySelector(".xlc-row");
        assert.ok(firstRow, "必须渲染列表行");
        firstRow.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(copiedTexts[copiedTexts.length - 1], longMarkdown, "移动端行点击必须复制完整 Markdown 与变量");
        assert.ok(previewCalls >= 2);

        // 3) 暂存托盘 + 连环拼板
        const pasteTrayEl = dlg.pasteTrayEl || doc.createElement("div");
        dlg.pasteTrayEl = pasteTrayEl;
        dlg.togglePasteTrayItem(entry1);
        const pinBtn = pasteTrayEl.querySelector("[data-xlc-control='paste-tray.pinboard']");
        assert.ok(pinBtn, "必须渲染连环拼板按钮");
        pinBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        const pinCard = doc.querySelector("[data-xlc-control='pinboard.card.0']");
        assert.ok(pinCard, "点击连环拼板必须打开拼板卡片");
        pinCard.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(copiedTexts[copiedTexts.length - 1], longMarkdown, "连环拼板点击复制必须得到完整 Markdown 与变量");

        // 4) 批量设置连续取用队列 (search.batch.set-queue) 与合并收录 (search.batch.merge-omni)
        const batchBar = dlg.batchBarEl || dlg.buildBatchBar();
        dlg.selectedIds = new Set([entry1.id, entry2.id]);
        const queueBtn = batchBar.querySelector("[data-xlc-control='search.batch.set-queue']");
        queueBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        const qItems = getActivePasteQueue().getItems();
        assert.equal(qItems.length, 2);
        assert.equal(qItems[0].content, longMarkdown, "连续取用队列必须保存完整 Markdown 与变量");
        assert.equal(qItems[1].content, fullMap["xlc-long-2"]);

        const mergeBtn = batchBar.querySelector("[data-xlc-control='search.batch.merge-omni']");
        mergeBtn.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.ok(capturedOmniEntry, "合并收录必须触发 captureOmniWithForm");
        assert.ok(capturedOmniEntry.content.includes("{{xlc:ask:客户名称}}"), "合并收录正文必须保留完整变量");
        assert.ok(capturedOmniEntry.content.includes("## 第二条完整正文"), "合并收录必须包含完整第二条正文");

        dlg.destroy();
    } finally {
        global.document = origDoc;
        global.window = origWin;
        if (origNavDesc) Object.defineProperty(global, "navigator", origNavDesc);
    }
});

test("Audit P1-2 & P1-3 · 设置页非 HTTPS 局域网无 navigator.clipboard 时安全降级复制，且健康体检传递完整 CommonItem 供 blockref/url 校验", async () => {
    const {doc, win, copiedExecCommands, FakeDialog} = createDomEnv({isSecureContext: false});
    const origDoc = global.document;
    const origWin = global.window;
    const origNavDesc = Object.getOwnPropertyDescriptor(global, "navigator");
    const origGetComputedStyle = global.getComputedStyle;
    global.document = doc;
    global.window = win;
    global.getComputedStyle = () => ({overflowY: "auto", overflowX: "hidden"});
    // 真实模拟局域网 HTTP 环境下 navigator.clipboard 为 undefined
    Object.defineProperty(global, "navigator", {
        value: {clipboard: undefined},
        configurable: true,
        writable: true,
    });

    try {
        const {openSettingsDialog} = loadSource("src/ui/settings-dialog.ts", {Dialog: FakeDialog});
        const receivedItems = [];
        const notifications = [];

        const blockrefFullItem = {
            id: "xlc-ref-1",
            blockId: "20261124150000-blkref1",
            libraryDocId: "20261124150000-doc0001",
            itemType: "blockref",
            title: "引用条目",
            alias: "",
            tags: [],
            category: "",
            summary: "",
            varCount: 0,
            source: {sourceDocId: "20261124150000-srcdoc1", sourceBlockId: "20261124150000-srcblk1", sourceType: "block"},
            url: "",
            targetBlockId: "20261124150000-srcblk1",
            createdAt: 1,
            updatedAt: 1,
            droppedFields: [],
        };
        const urlFullItem = {
            id: "xlc-url-1",
            blockId: "20261124150000-blkurl1",
            libraryDocId: "20261124150000-doc0001",
            itemType: "url",
            title: "官网链接",
            alias: "",
            tags: [],
            category: "",
            summary: "https://example.com",
            varCount: 0,
            source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
            url: "https://example.com",
            targetBlockId: "",
            createdAt: 1,
            updatedAt: 1,
            droppedFields: [],
        };

        const ctx = {
            t: (k) => k,
            state: {
                favorites: [],
                recents: [],
                usage: {},
                dailyUsage: {},
                search: {pinyin: true, placeholders: true, fuzzy: true, density: "comfortable", miniMode: false, recentQueries: [], savedDiscoveryViews: []},
                insert: {promptVariables: true, recordUsage: true},
                ai: {enabled: false, shareContent: false, customTransforms: []},
                providers: {},
                uiPrefs: {lastTypeFilter: "", lastTagFilter: "", lastCategoryFilter: ""},
            },
            getConfig: () => ({configVersion: 1, mode: "doc", notebookIds: ["20261124150000"], containerDocIds: ["20261124150000-doc0001"], createdDocIds: [], configuredAt: 1}),
            library: {
                ensureIndex: async () => ({
                    entries: [
                        {id: blockrefFullItem.id, blockId: blockrefFullItem.blockId, libraryDocId: blockrefFullItem.libraryDocId, itemType: "blockref", title: blockrefFullItem.title, alias: "", tags: [], category: "", summary: "", createdAt: 1, updatedAt: 1},
                        {id: urlFullItem.id, blockId: urlFullItem.blockId, libraryDocId: urlFullItem.libraryDocId, itemType: "url", title: urlFullItem.title, alias: "", tags: [], category: "", summary: "https://example.com", createdAt: 1, updatedAt: 1},
                    ],
                    items: new Map([
                        [blockrefFullItem.id, blockrefFullItem],
                        [urlFullItem.id, urlFullItem],
                    ]),
                    truncated: false,
                    docsScanned: 1,
                    errors: [],
                    builtAt: 1,
                }),
                getItemKramdown: async (item) => {
                    receivedItems.push(item);
                    if (item.itemType === "blockref") {
                        assert.ok(item.targetBlockId, "健康体检传给 getItemKramdown 的 blockref 条目必须保留 targetBlockId");
                        return {ok: true, data: "引用的真实正文"};
                    }
                    if (item.itemType === "url") {
                        assert.equal(item.url, "https://example.com", "健康体检传给 getItemKramdown 的 url 条目必须保留 url");
                        return {ok: true, data: "https://example.com"};
                    }
                    return {ok: true, data: ""};
                },
                listNotebooks: async () => ({ok: true, data: []}),
                searchDocs: async () => ({ok: true, data: []}),
                getDocPath: async () => "/常用内容库",
                getIndex: () => null,
            },
            ai: {listCustomTransforms: () => []},
            registry: {list: () => [], listExecutable: () => []},
            notify: (kind, msg) => notifications.push({kind, msg}),
            applyConfig: () => {},
            persistSoon: () => {},
            exportBundle: async () => "{}",
            importBundleText: async () => ({added: 0, skipped: 0, overwritten: 0, renamed: 0, failed: 0, issues: []}),
            importMarkdownItems: async () => ({added: 0, skipped: 0, overwritten: 0, renamed: 0, failed: 0, issues: []}),
            fetchAssetBytes: async () => null,
            aiErrorText: (e) => String(e),
            applyPinyinAdapter: () => {},
            refreshSearch: () => {},
            openLibraryDoc: () => {},
        };

        openSettingsDialog(ctx);
        const dialogEl = doc.querySelector(".b3-dialog");
        assert.ok(dialogEl, "设置弹窗必须渲染");

        // P1-2: 外部调用示例已按孙堃 ruling 1 撤除（3.9：/api/plugin/rpc 只分发给内核插件，
        // 纯客户端插件无法注册）；设置页只保留窗口桥说明，这里同时钉住"示例确实已移除"。
        const allButtons = dialogEl.querySelectorAll("button");
        const externalCopyBtns = allButtons.filter((b) => {
            const txt = b.textContent || "";
            return txt.includes("Quicker") || txt.includes("AutoHotkey") || txt.includes("Raycast") || txt.includes("cURL");
        });
        assert.equal(externalCopyBtns.length, 0, "外部脚本示例按钮必须已撤除（AHK/cURL/Raycast/Quicker）");
        const extSection = dialogEl.querySelector("[data-xlc-control='settings.external-integration']");
        assert.ok(extSection, "外部集成设置分区必须存在");
        const extText = extSection.textContent || "";
        assert.match(extText, /window\.xiaolvCommon/, "分区必须保留窗口桥 window.xiaolvCommon 说明");
        assert.ok(!extText.includes("/api/plugin/rpc"), "不得保留不可用的 /api/plugin/rpc 示例");

        // 仍保留 AV 收集规则说明复制按钮，验证无 TypeError 且走 execCommand 降级成功
        const avCopyBtns = allButtons.filter((b) => (b.textContent || "").includes("复制数据库收集规则说明"));
        assert.equal(avCopyBtns.length, 1, "必须保留 1 个 AV 收集规则复制按钮");
        avCopyBtns[0].click();
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(copiedExecCommands.length, 1, "HTTP 局域网无 navigator.clipboard 时复制按钮须降级 execCommand('copy') 成功");
        assert.ok(copiedExecCommands[0].includes("custom-xlc-id"), "AV 收集规则应写入剪贴板");

        // P1-3: 点击「一键全面体检」，验证传递了完整 CommonItem 且零报错
        const healthBtn = dialogEl.querySelector("[data-xlc-control='settings.health.run']");
        assert.ok(healthBtn, "必须找到健康体检按钮");
        healthBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(receivedItems.length, 2, "必须扫描全部 2 个条目");
        const healthText = dialogEl.querySelector("[data-xlc-control='settings.health.summary']")?.textContent || "";
        assert.match(healthText, /healthClean/, `blockref 与 url 条目应全部健康通过，实际提示: ${healthText}`);
    } finally {
        global.document = origDoc;
        global.window = origWin;
        if (origGetComputedStyle === undefined) delete global.getComputedStyle;
        else global.getComputedStyle = origGetComputedStyle;
        if (origNavDesc) {
            Object.defineProperty(global, "navigator", origNavDesc);
        }
    }
});
