"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const bundle = require("./.build/entry.cjs");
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
    let _textContent = "";

    const syncClassSet = (val) => {
        cls.clear();
        for (const token of String(val || "").split(/\s+/).filter(Boolean)) cls.add(token);
    };
    const matchSingle = (node, sel) => {
        if (!node || typeof node !== "object") return false;
        let base = sel;
        if (base.includes(":not(")) {
            if (base.includes(":not([disabled])") && node.disabled) return false;
            if (base.includes(':not([type="hidden"])') && node.type === "hidden") return false;
            base = base.replace(/:not\([^)]+\)/g, "");
        }
        const mAttr = base.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
        if (mAttr) {
            const attrKey = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            if (mAttr[2] === undefined) return node.getAttribute?.(mAttr[1]) !== null || node.dataset?.[attrKey] !== undefined;
            return node.dataset?.[attrKey] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
        }
        if (base.startsWith("#")) return node.id === base.slice(1);
        if (base.startsWith(".")) return String(node.className || "").split(/\s+/).includes(base.slice(1)) || node.classList?.contains(base.slice(1));
        return base ? String(node.tagName || "").toLowerCase() === base.toLowerCase() : false;
    };
    const matchSelector = (node, sel) => sel.split(/\s+/).every((part, idx, arr) => (idx === arr.length - 1 ? matchSingle(node, part) : true));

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
        offsetParent: {},
        placeholder: "",
        title: "",
        value: "",
        parentElement: null,
        get parentNode() { return el.parentElement; },
        get firstChild() { return children[0] ?? null; },
        get lastChild() { return children[children.length - 1] ?? null; },
        get className() { return _className; },
        set className(val) {
            _className = String(val || "");
            syncClassSet(_className);
        },
        get textContent() {
            if (children.length === 0) return _textContent;
            return children.map((c) => c.textContent || "").join("");
        },
        set textContent(v) {
            _textContent = String(v ?? "");
            for (const c of children) c.parentElement = null;
            children.length = 0;
        },
        get innerHTML() { return _innerHTML; },
        set innerHTML(val) {
            _innerHTML = String(val || "");
            if (_innerHTML === "") {
                for (const c of children) c.parentElement = null;
                children.length = 0;
                _textContent = "";
            }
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
        setAttribute: (k, v) => {
            if (k === "id") el.id = String(v);
            attrs.set(k, String(v));
        },
        getAttribute: (k) => (k === "id" && el.id ? el.id : attrs.get(k) ?? null),
        hasAttribute: (k) => (k === "disabled" ? Boolean(el.disabled) : attrs.has(k)),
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
            const evt = typeof ev === "string" ? {type: ev, target: el, preventDefault() {}, stopPropagation() {}} : ev;
            for (const fn of [...(listeners.get(evt.type) || [])]) fn(evt);
            return true;
        },
        click: () => el.dispatchEvent({type: "click", target: el, stopPropagation: () => {}, preventDefault: () => {}}),
        appendChild: (c) => {
            if (c && typeof c === "object") {
                if (c.parentElement && c.parentElement !== el) c.remove?.();
                children.push(c);
                c.parentElement = el;
            }
            return c;
        },
        insertBefore: (c, ref) => {
            if (!c || typeof c !== "object") return c;
            if (c.parentElement && c.parentElement !== el) c.remove?.();
            const idx = ref ? children.indexOf(ref) : -1;
            if (idx >= 0) children.splice(idx, 0, c);
            else children.push(c);
            c.parentElement = el;
            return c;
        },
        append: (...cs) => cs.forEach((c) => el.appendChild(typeof c === "string" ? makeTextNode(c) : c)),
        after: (...cs) => {
            if (!el.parentElement) return;
            const idx = el.parentElement.children.indexOf(el);
            for (let i = 0; i < cs.length; i++) {
                const node = typeof cs[i] === "string" ? makeTextNode(cs[i]) : cs[i];
                node.parentElement = el.parentElement;
                el.parentElement.children.splice(idx + 1 + i, 0, node);
            }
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
        focus: () => {
            if (global.document) global.document.activeElement = el;
        },
        select: () => {},
        scrollIntoView: () => {},
        closest: (sel) => {
            let cur = el;
            while (cur) {
                for (const part of sel.split(",").map((s) => s.trim())) {
                    if (matchSingle(cur, part)) return cur;
                }
                cur = cur.parentElement;
            }
            return null;
        },
        contains: (n) => n === el || children.some((c) => c.contains?.(n)),
        getBoundingClientRect: () => ({top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30}),
        querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
        querySelectorAll: (sel) => {
            const out = [];
            const groups = sel.split(",").map((g) => g.trim()).filter(Boolean);
            const walk = (node) => {
                for (const c of node.children || []) {
                    if (groups.some((g) => matchSelector(c, g))) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
    };
    return el;
}

function makeTextNode(txt) {
    return {
        tagName: "#TEXT",
        textContent: String(txt ?? ""),
        parentElement: null,
        children: [],
        contains: () => false,
    };
}

function installFakeDom(t) {
    const prevDoc = global.document;
    const prevWin = global.window;
    const prevGetComputedStyle = global.getComputedStyle;
    const docEl = makeDomNode("html");
    const head = makeDomNode("head");
    const body = makeDomNode("body");
    docEl.append(head, body);
    const docListeners = new Map();
    const doc = {
        documentElement: docEl,
        head,
        body,
        activeElement: null,
        createElement: (tag) => makeDomNode(tag),
        createTextNode: (txt) => makeTextNode(txt),
        getElementById: (id) => docEl.querySelector(`#${id}`),
        querySelector: (sel) => docEl.querySelector(sel),
        querySelectorAll: (sel) => docEl.querySelectorAll(sel),
        addEventListener: (ev, fn) => {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push(fn);
        },
        removeEventListener: (ev, fn) => {
            const arr = docListeners.get(ev);
            if (!arr) return;
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            for (const fn of [...(docListeners.get(ev?.type || ev) || [])]) fn(ev);
            return true;
        },
    };
    const lsMap = new Map();
    const winListeners = new Map();
    const win = {
        __LV_KIT_CHUNKS__: {
            "lv-kit-ai-hub": require(path.join(ROOT, "public", "lv-kit-ai-hub.js")),
            "lv-kit-compass": require(path.join(ROOT, "public", "lv-kit-compass.js")),
            "lv-kit-vault": require(path.join(ROOT, "public", "lv-kit-vault.js")),
        },
        document: doc,
        localStorage: {
            getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
            setItem: (k, v) => lsMap.set(k, String(v)),
            removeItem: (k) => lsMap.delete(k),
            clear: () => lsMap.clear(),
        },
        getComputedStyle: () => ({overflowY: "auto"}),
        addEventListener: (ev, fn) => {
            if (!winListeners.has(ev)) winListeners.set(ev, []);
            winListeners.get(ev).push(fn);
        },
        removeEventListener: (ev, fn) => {
            const arr = winListeners.get(ev);
            if (!arr) return;
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            for (const fn of [...(winListeners.get(ev?.type || ev) || [])]) fn(ev);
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
    t.after(() => {
        try { win.__LV_TICKER__?.destroy?.(); } catch {}
        global.document = prevDoc;
        global.window = prevWin;
        global.getComputedStyle = prevGetComputedStyle;
    });
    return {doc, body, head, win, lsMap};
}

function makeFakeDialogClass(t) {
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

function loadSourceModule(relativePath, siyuanOverrides = {}) {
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

function makeMockPlugin(opts = {}) {
    const sidecar = new Map();
    const itemsMap = new Map();
    const kramdownMap = new Map();

    if (opts.config) sidecar.set("config.json", opts.config);
    if (opts.state) sidecar.set("state.json", opts.state);
    for (const it of opts.items || []) {
        itemsMap.set(it.item.id, it.item);
        kramdownMap.set(it.item.id, it.kramdown);
    }

    const state = bundle.storage.normalizeState(opts.state ?? null);
    let config = opts.config ? bundle.storage.normalizeLibraryConfig(opts.config) : null;
    const savedCalls = [];
    const notices = [];
    let reindexCount = 0;

    const library = {
        setConfig(cfg) { config = cfg; },
        async ensureIndex() {
            const entries = Array.from(itemsMap.values()).map((it) => ({
                ...it,
                summary: (kramdownMap.get(it.id) || "").slice(0, 60),
            }));
            return {
                items: itemsMap,
                entries,
                truncated: false,
                stopped: false,
                errors: [],
            };
        },
        invalidateIndex() { reindexCount++; },
        async getStoredItemKramdown(item) {
            const kd = kramdownMap.get(item.id);
            return kd !== undefined ? {ok: true, data: kd} : {ok: false, message: "missing"};
        },
        async createItem(input) {
            const id = input.logicalId || `xlc-${Date.now().toString(36)}`;
            const item = {
                id,
                blockId: "20261128000001-blk0001",
                libraryDocId: config?.containerDocIds?.[0] || "20261128000000-doc0001",
                itemType: input.itemType || "text",
                title: input.title || "未命名",
                alias: input.alias || "",
                ...(input.shortcode ? {shortcode: input.shortcode} : {}),
                tags: input.tags || [],
                category: input.category || "",
                source: input.source || {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                url: input.url || "",
                targetBlockId: input.targetBlockId || "",
                summary: (input.markdown || "").slice(0, 60),
                createdAt: 1000,
                updatedAt: 2000,
            };
            itemsMap.set(id, item);
            kramdownMap.set(id, input.markdown || "");
            return {ok: true, data: {item}};
        },
        async getItem(id) {
            const it = itemsMap.get(id);
            return it ? {ok: true, data: it} : {ok: false, message: "not-found"};
        },
        async updateItem(id, patch) {
            const existing = itemsMap.get(id);
            if (!existing) return {ok: false, message: "not-found"};
            const updated = {...existing, ...patch, updatedAt: Date.now()};
            itemsMap.set(id, updated);
            if (typeof patch.markdown === "string") kramdownMap.set(id, patch.markdown);
            return {ok: true, data: {item: updated}};
        },
        async removeItem(id) {
            itemsMap.delete(id);
            kramdownMap.delete(id);
            return {ok: true};
        },
    };

    const storageManager = {
        async saveConfig(cfg) {
            sidecar.set("config.json", cfg);
            savedCalls.push({key: "config.json", value: cfg});
            return true;
        },
        async saveStateNow(st) {
            sidecar.set("state.json", JSON.parse(JSON.stringify(st)));
            savedCalls.push({key: "state.json", value: st});
            return true;
        },
        async flush() {},
    };

    const plugin = {
        name: "xiaolv-common",
        get config() { return config; },
        set config(v) { config = v; },
        state,
        library,
        storageManager,
        ai: {updateSettings() {}},
        registry: {restore() {}},
        applyPinyinAdapter() {},
        invalidatePreviewCache() {},
        notifyExternalDataChange() {},
        notify: (k, m) => notices.push({k, m}),
        persistSidecar: async (k, v) => {
            sidecar.set(k, v);
            return true;
        },
        async importBundleText(jsonText, policy) {
            const val = bundle.transfer.validateImport(jsonText);
            if (!val.ok || !val.parsed) throw new Error(val.reason || "invalid");
            return bundle.importer.importBundle(library, val.parsed, policy);
        },
        _internal: {sidecar, itemsMap, kramdownMap, savedCalls, notices, getReindexCount: () => reindexCount},
    };
    return plugin;
}

test("VAULT-01: 空库 countRecords 返回 0；有条目/触发词/规则时精确统计并输出可读 diff", async () => {
    const emptyPlugin = makeMockPlugin();
    const emptyAdapter = bundle.vaultAdapter.createXiaolvCommonVaultAdapter(emptyPlugin);
    assert.equal(emptyAdapter.pluginId, "xiaolv-common");
    assert.equal(emptyAdapter.label, "小驴常用");
    assert.equal(emptyAdapter.schemaVersion, 1);

    const emptySnap = await emptyAdapter.exportSnapshot();
    assert.equal(emptyAdapter.countRecords(emptySnap), 0, "空库快照 countRecords 必须为 0");

    const fullPlugin = makeMockPlugin({
        config: {
            configVersion: 1,
            mode: "doc",
            notebookIds: [],
            containerDocIds: ["20261128000000-doc0001"],
            createdDocIds: ["20261128000000-doc0001"],
            configuredAt: 1700000000000,
        },
        state: {
            favorites: ["xlc-item00000001"],
            pinnedTopChips: ["xlc-item00000001", "xlc-item00000002"],
            ai: {
                enabled: false,
                shareContent: false,
                customTransforms: [{id: "xltf-abc123", name: "精简", prompt: "精简文案"}],
            },
            search: {
                savedDiscoveryViews: [{
                    id: "xlc-view-abc123",
                    name: "工作视图",
                    tag: "工作",
                    scope: "document",
                    targetDocId: "20261128000000-doc0001",
                    targetNotebookId: "",
                    pathLabel: "/工作",
                    defaultCategory: "工作",
                }],
            },
        },
        items: [
            {
                item: {
                    id: "xlc-item00000001",
                    blockId: "20261128000001-blk0001",
                    libraryDocId: "20261128000000-doc0001",
                    itemType: "text",
                    title: "周报问候",
                    alias: "zbh",
                    shortcode: ":wk",
                    tags: ["工作"],
                    category: "办公",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    summary: "各位好",
                    createdAt: 1000,
                    updatedAt: 2000,
                },
                kramdown: "各位好，本周进展如下：{{xlc:ask:进展}}",
            },
            {
                item: {
                    id: "xlc-item00000002",
                    blockId: "20261128000002-blk0002",
                    libraryDocId: "20261128000000-doc0001",
                    itemType: "text",
                    title: "开票信息",
                    alias: "fp",
                    tags: ["财务"],
                    category: "财务",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    summary: "税号123",
                    createdAt: 1000,
                    updatedAt: 2000,
                },
                kramdown: "公司抬头：测试科技有限公司",
            },
        ],
    });
    const fullAdapter = bundle.vaultAdapter.createXiaolvCommonVaultAdapter(fullPlugin);
    const fullSnap = await fullAdapter.exportSnapshot();
    // 2 items + 1 savedDiscoveryView + 1 customTransform = 4
    assert.equal(fullAdapter.countRecords(fullSnap), 4);

    const diff = await emptyAdapter.previewDiff(fullSnap);
    assert.equal(diff.currentCount, 0);
    assert.equal(diff.incomingCount, 4);
    assert.match(diff.summary, /当前 0 条常用（触发词 0 \/ 置顶 0） vs 快照 2 条常用（触发词 1 \/ 置顶 2）/);
});

test("VAULT-02: exportSnapshot 仅保留显式剪贴板隐私边界，其余普通字段/文本无损", async () => {
    const vaultChunk = require(path.join(ROOT, "public", "lv-kit-vault.js"));
    const plugin = makeMockPlugin({
        state: {
            clipboardHistory: [
                {text: "MySuperBankPassword!123", copiedAt: 1700000001000},
                {text: "sk-live-secret9876543210", copiedAt: 1700000002000},
                {text: "Bearer ghp_abcdefghij1234567890", copiedAt: 1700000003000},
            ],
            variableMemory: {
                enabled: true,
                values: {
                    "客户姓名": {value: "张三", lastAt: 1000},
                    "password": {value: "p@ssw0rd!", lastAt: 1000},
                    "apiKey": {value: "sk-secretkey12345678", lastAt: 1000},
                    "账号令牌": {value: "Bearer tok_123456789", lastAt: 1000},
                },
            },
            variablePresets: {
                "xlc-item00000001": {
                    "默认方案": {
                        "客户姓名": "李四",
                        "secret": "my-secret-val",
                        "token": "ghp_1234567890abcdef",
                    },
                },
            },
            profilePresets: {
                "姓名": "王五",
                "密码": "topsecretpassword",
                "api_key": "sk-proj-abcdefghijkl",
            },
            search: {
                lastQuery: "sk-querysecret12345",
                recentQueries: ["周报", "Bearer mytoken123456"],
            },
        },
        items: [
            {
                item: {
                    id: "xlc-item00000001",
                    blockId: "20261128000001-blk0001",
                    libraryDocId: "20261128000000-doc0001",
                    itemType: "text",
                    title: "普通模板",
                    alias: "",
                    tags: [],
                    category: "常用",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    summary: "hi",
                    createdAt: 1000,
                    updatedAt: 2000,
                },
                kramdown: "您好 {{xlc:ask:客户姓名}} task-list-template",
            },
        ],
    });
    const adapter = bundle.vaultAdapter.createXiaolvCommonVaultAdapter(plugin);
    const snap = await adapter.exportSnapshot();
    const json = JSON.stringify(snap);

    assert.deepEqual(snap.state.clipboardHistory, [], "快照中剪贴板历史必须恒为空数组");
    assert.ok(!json.includes("MySuperBankPassword"), "剪贴板密码仍不随快照导出");
    assert.ok(!json.includes("sk-live-secret9876543210"), "剪贴板中的 sk- 文本不随快照导出");
    assert.ok(!json.includes("ghp_abcdefghij1234567890"), "剪贴板中的 GitHub token 不随快照导出");

    // KIT-02 无损：变量记忆/预设/名片/搜索词/模板正文中的普通字段与文本原样保留
    assert.equal(snap.state.variableMemory.values["客户姓名"].value, "张三");
    assert.equal(snap.state.variableMemory.values.password.value, "p@ssw0rd!");
    assert.equal(snap.state.variableMemory.values.apikey.value, "sk-secretkey12345678");
    assert.equal(snap.state.variableMemory.values["账号令牌"].value, "Bearer tok_123456789");
    assert.equal(snap.state.variablePresets["xlc-item00000001"]["默认方案"].secret, "my-secret-val");
    assert.equal(snap.state.variablePresets["xlc-item00000001"]["默认方案"].token, "ghp_1234567890abcdef");
    assert.equal(snap.state.profilePresets["姓名"], "王五");
    assert.equal(snap.state.profilePresets["密码"], "topsecretpassword");
    assert.equal(snap.state.profilePresets["api_key"], "sk-proj-abcdefghijkl");
    // 注：search 查询词在模型层 normalizeState→sanitizeQueryText 已按既有隐私边界过滤，不属于快照清洗器
    assert.equal(snap.state.search.lastQuery, "");
    assert.deepEqual(snap.state.search.recentQueries, ["周报", "Bearer mytoken123456"]);
    assert.ok(json.includes("task-list-template"), "模板正文普通文本原样保留");
    assert.ok(json.includes("p@ssw0rd!") && json.includes("my-secret-val") && json.includes("sk-secretkey"));

    const vaultKit = vaultChunk.init(global.window);
    const detected = vaultKit.scanVaultForPlaintextSecrets(json);
    assert.ok(detected.length > 0, "lv-kit-vault 扫描器仅作诊断，应能识别保留的明文模式");
    assert.deepEqual(
        vaultKit.scanVaultForPlaintextSecrets(JSON.stringify({note: "task-list-template / risk-assessment-2025"})),
        [],
        "普通文本不得被 sk- 扫描误报",
    );
});

test("VAULT-03: importMerge 幂等合并恢复、保留本机剪贴板历史并刷新缓存", async () => {
    const targetPlugin = makeMockPlugin({
        state: {
            clipboardHistory: [{text: "本机刚复制的验证码 8842", copiedAt: 9999}],
            favorites: ["xlc-local00000001"],
            usage: {"xlc-shared0000001": {count: 3, lastAt: 5000}},
        },
        items: [
            {
                item: {
                    id: "xlc-shared0000001",
                    blockId: "20261128000001-blk0001",
                    libraryDocId: "20261128000000-doc0001",
                    itemType: "text",
                    title: "旧标题",
                    alias: "",
                    tags: [],
                    category: "常用",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    summary: "旧正文",
                    createdAt: 1000,
                    updatedAt: 1500,
                },
                kramdown: "旧正文",
            },
        ],
    });
    const adapter = bundle.vaultAdapter.createXiaolvCommonVaultAdapter(targetPlugin);

    const incoming = {
        v: 1,
        plugin: "xiaolv-common",
        schemaVersion: 1,
        config: {
            configVersion: 1,
            mode: "doc",
            notebookIds: [],
            containerDocIds: ["20261128000000-doc0001"],
            createdDocIds: ["20261128000000-doc0001"],
            configuredAt: 1700000000000,
        },
        state: {
            favorites: ["xlc-remote0000002"],
            pinnedTopChips: ["xlc-remote0000002"],
            usage: {"xlc-shared0000001": {count: 7, lastAt: 8000}},
            clipboardHistory: [],
            variableMemory: {enabled: true, values: {"部门": {value: "研发部", lastAt: 7000}, "password": {value: "p@ss-remote", lastAt: 7000}}},
            profilePresets: {"邮箱": "team@example.com", "api_key": "sk-remote-keep"},
        },
        itemsBundle: {
            protocol: "xiaolv-common",
            schemaVersion: 1,
            exportedAt: 9000,
            items: [
                {
                    id: "xlc-shared0000001",
                    itemType: "text",
                    title: "更新后标题",
                    alias: "gxh",
                    shortcode: ":gx",
                    tags: ["工作"],
                    category: "办公",
                    kramdown: "更新后正文",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    createdAt: 1000,
                    updatedAt: 3000,
                },
                {
                    id: "xlc-remote0000002",
                    itemType: "text",
                    title: "跨机新增条目",
                    alias: "xz",
                    shortcode: ":xz",
                    tags: ["常用"],
                    category: "常用",
                    kramdown: "跨机新增内容",
                    source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
                    url: "",
                    targetBlockId: "",
                    createdAt: 1000,
                    updatedAt: 3000,
                },
            ],
        },
    };

    const ok1 = await adapter.importMerge(incoming);
    assert.equal(ok1, true);
    assert.equal(targetPlugin._internal.itemsMap.size, 2, "缺失条目应补建，共有条目不重复建");
    assert.equal(targetPlugin._internal.kramdownMap.get("xlc-shared0000001"), "更新后正文", "快照 updatedAt 更新时应合并更新");
    assert.equal(targetPlugin._internal.kramdownMap.get("xlc-remote0000002"), "跨机新增内容");
    assert.deepEqual(targetPlugin.state.clipboardHistory, [{text: "本机刚复制的验证码 8842", copiedAt: 9999}], "本机剪贴板历史绝不可被快照清空");
    assert.ok(targetPlugin.state.favorites.includes("xlc-local00000001") && targetPlugin.state.favorites.includes("xlc-remote0000002"));
    assert.equal(targetPlugin.state.usage["xlc-shared0000001"].count, 7);
    assert.equal(targetPlugin.state.profilePresets["邮箱"], "team@example.com");
    assert.equal(targetPlugin.state.profilePresets["api_key"], "sk-remote-keep", "KIT-02：恢复不静默丢弃普通字段名/文本");
    assert.equal(targetPlugin.state.variableMemory.values["password"].value, "p@ss-remote", "KIT-02：变量记忆含 password 字段原样并回");
    assert.ok(targetPlugin._internal.getReindexCount() >= 1, "importMerge 后必须刷新索引缓存");

    // 幂等二次执行：计数与条目数量不得翻倍
    const ok2 = await adapter.importMerge(incoming);
    assert.equal(ok2, true);
    assert.equal(targetPlugin._internal.itemsMap.size, 2);
    assert.equal(targetPlugin.state.usage["xlc-shared0000001"].count, 7);
});

function loadCombinedModules(entries, siyuanOverrides = {}) {
    const code = entries.map(([name, rel]) => `import * as ${name} from ${JSON.stringify(path.join(ROOT, rel))};`).join("\n")
        + `\nexport { ${entries.map(([name]) => name).join(", ")} };\n`;
    const virtualPath = path.join(ROOT, "tests", "__virtual_wave2_combined.ts");
    const built = buildSync({
        stdin: {contents: code, resolveDir: ROOT, sourcefile: virtualPath, loader: "ts"},
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        external: ["siyuan"],
        alias: {"@": path.join(ROOT, "src")},
        loader: {".scss": "empty"},
        logLevel: "silent",
    });
    const shim = new Module(virtualPath);
    shim.filename = virtualPath;
    shim.paths = Module._nodeModulePaths(ROOT);
    const originalRequire = shim.require.bind(shim);
    shim.require = (id) => (id === "siyuan"
        ? {...require("./stub-siyuan.cjs"), Plugin: class {}, ...siyuanOverrides}
        : originalRequire(id));
    shim._compile(built.outputFiles[0].text, virtualPath);
    return shim.exports;
}

test("VAULT-04: 真实 XiaolvCommonPlugin 注册 lvSnapshotVault、变更节流调度、onunload 注销清理", async (t) => {
    installFakeDom(t);
    const combined = loadCombinedModules(
        [["entry", "src/index.ts"], ["kit", "src/libs/lv-notice-kit.ts"]],
        {fetchSyncPost: async () => ({code: 0, msg: "", data: []})},
    );
    const {lvSnapshotVault} = combined.kit;
    lvSnapshotVault.unregister("xiaolv-common");

    const XiaolvCommonPlugin = combined.entry.default;
    const plugin = new XiaolvCommonPlugin();
    plugin.name = "xiaolv-common";
    plugin.i18n = zhI18n;
    plugin.app = {plugins: []};
    plugin.data = {};
    plugin.eventBus = {on() {}, off() {}};
    plugin.addIcons = () => {};
    plugin.addCommand = () => {};
    plugin.addDock = () => {};
    plugin.addTopBar = () => makeDomNode("div");
    plugin.loadData = async (key) => {
        if (key === "state.json") return {schemaVersion: 2};
        return null;
    };
    plugin.saveData = async () => ({code: 0});

    await plugin.onload();
    const adapters = lvSnapshotVault.getAdapters();
    assert.ok(adapters.some((a) => a.pluginId === "xiaolv-common"), "onload 后必须已注册 xiaolv-common 容灾适配器");

    // 触发 core change 调度节流备份
    let scheduledId = null;
    const origSchedule = lvSnapshotVault.scheduleAutoBackup;
    lvSnapshotVault.scheduleAutoBackup = (pid) => { scheduledId = pid; };
    try {
        plugin.notifyExternalDataChange();
        assert.equal(scheduledId, "xiaolv-common", "数据变更后必须节流触发 scheduleAutoBackup('xiaolv-common')");
    } finally {
        lvSnapshotVault.scheduleAutoBackup = origSchedule;
        await plugin.onunload();
    }

    const afterUnload = lvSnapshotVault.getAdapters();
    assert.equal(afterUnload.some((a) => a.pluginId === "xiaolv-common"), false, "onunload 必须注销 xiaolv-common 容灾适配器");
});

test("VAULT-05: 设置页数据管理区挂载「立即备份到容灾中心」与「全生态跨机恢复向导」", async (t) => {
    installFakeDom(t);
    const FakeDialog = makeFakeDialogClass(t);
    const combined = loadCombinedModules(
        [["settings", "src/ui/settings-dialog.ts"], ["kit", "src/libs/lv-notice-kit.ts"]],
        {Dialog: FakeDialog},
    );
    const settingsMod = combined.settings;
    const {lvSnapshotVault} = combined.kit;

    let backupCalled = 0;
    let wizardCalled = 0;
    const origBackup = lvSnapshotVault.runBackupNow;
    const origWizard = lvSnapshotVault.openRestoreWizardDialog;
    lvSnapshotVault.runBackupNow = async (pid) => {
        backupCalled++;
        assert.equal(pid, "xiaolv-common");
        return {ok: true, pluginId: pid, recordCount: 5, snapshotRevision: 2};
    };
    lvSnapshotVault.openRestoreWizardDialog = async () => {
        wizardCalled++;
    };
    t.after(() => {
        lvSnapshotVault.runBackupNow = origBackup;
        lvSnapshotVault.openRestoreWizardDialog = origWizard;
    });

    const ctx = {
        t: tZh,
        state: bundle.storage.normalizeState(null),
        getConfig: () => null,
        library: {
            ensureIndex: async () => ({entries: [], items: new Map(), truncated: false, stopped: false, errors: []}),
            listNotebooks: async () => ({ok: true, data: []}),
            reindex: async () => ({entries: [], truncated: false}),
        },
        ai: {updateSettings() {}},
        registry: {list: () => []},
        notify: () => {},
        applyConfig: () => {},
        persistSoon: () => {},
        exportBundle: async () => "{}",
        importBundleText: async () => ({}),
        importMarkdownItems: async () => ({}),
        fetchAssetBytes: async () => null,
        aiErrorText: (e) => String(e),
        applyPinyinAdapter: () => {},
    };

    settingsMod.openSettingsDialog(ctx);
    const dlgEl = FakeDialog.instances[0].element;
    const backupBtn = dlgEl.querySelector('[data-xlc-control="settings.data.vaultBackupNow"]');
    const wizardBtn = dlgEl.querySelector('[data-xlc-control="settings.data.vaultRestoreWizard"]');
    assert.ok(backupBtn, "必须渲染「立即备份到容灾中心」按钮");
    assert.ok(wizardBtn, "必须渲染「全生态跨机恢复向导」按钮");

    backupBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    wizardBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(backupCalled, 1);
    assert.equal(wizardCalled, 1);
});

test("AI-GATE-01: aiSiyuanOnly=true 与未授权共享 Key 时 100% 硬拦截外部 AI，且去向标签准确", async (t) => {
    const {lsMap} = installFakeDom(t);
    const {lvAi, setLvEcosystemToggles, resetLvEcosystemToggles, resolveLvAiDestinationLabel} = bundle.lvNoticeKit;
    const prevFetch = global.fetch;
    const fetchUrls = [];
    global.fetch = async (url) => {
        fetchUrls.push(String(url));
        return {ok: true, status: 200, async json() { return {choices: [{message: {content: "{}"}}]}; }};
    };
    t.after(() => {
        global.fetch = prevFetch;
        try { resetLvEcosystemToggles(); } catch {}
        lsMap.clear();
    });

    lvAi.setConfig({
        apiKey: "sk-test-shared-key",
        endpoint: "https://api.siliconflow.cn/v1",
        model: "Qwen/Qwen2.5-7B-Instruct",
    });
    fetchUrls.length = 0;

    // 去向标签核验
    assert.equal(resolveLvAiDestinationLabel({channel: "siyuan", endpoint: "/api/ai/chatGPT"}).label, "思源内置 AI");
    assert.equal(resolveLvAiDestinationLabel({channel: "user_custom", endpoint: "https://api.siliconflow.cn/v1"}).label, "用户自配 api.siliconflow.cn");
    assert.equal(resolveLvAiDestinationLabel({channel: "ollama"}).label, "本地 Ollama");

    // 1. 开启仅思源本体 AI -> 全部外部 AI 调用必须硬拦截（不回退、不发请求）
    setLvEcosystemToggles({aiSiyuanOnly: true});
    await assert.rejects(
        () => bundle.ai.aiSmartExpandTemplate("您好 {{xlc:ask:姓名}}", {docTitle: "测试"}, {enabled: true, shareContent: true}),
        (err) => err?.code === "LV_AI_POLICY_BLOCKED" || err?.name === "LvAiPolicyBlockedError",
    );
    await assert.rejects(
        () => bundle.ai.aiSmartFillVariables("您好 {{xlc:ask:姓名}}", {docTitle: "测试"}, {enabled: true, shareContent: true}),
        (err) => err?.code === "LV_AI_POLICY_BLOCKED" || err?.name === "LvAiPolicyBlockedError",
    );
    await assert.rejects(
        () => bundle.ai.aiGenerateSnippetVariants("问候", "您好", {enabled: true, shareContent: true}),
        (err) => err?.code === "LV_AI_POLICY_BLOCKED" || err?.name === "LvAiPolicyBlockedError",
    );
    assert.deepEqual(fetchUrls.filter((u) => /^https?:\/\//i.test(u)), [], "aiSiyuanOnly=true 时绝不能发出任何外部 AI 请求");

    // AiAssistant 已迁至 lvAi.chat()，开启 aiSiyuanOnly 时同样受门禁拦截
    const assistantUnderTest = new bundle.ai.AiAssistant({
        request: async () => [],
    }, {enabled: true, shareContent: true});
    await assert.rejects(
        () => assistantUnderTest.transform("polish", "原文"),
        (err) => err?.code === "LV_AI_POLICY_BLOCKED" || err?.name === "LvAiPolicyBlockedError",
    );

    // 2. 关闭 aiSiyuanOnly，但撤销 xiaolv-common 共享 Key 授权 -> 仍硬拦截
    setLvEcosystemToggles({
        aiSiyuanOnly: false,
        aiSharedKeyAllowedPlugins: {"xiaolv-common": false},
    });
    lvAi.setConfig({
        endpoint: "https://api.siliconflow.cn/v1",
        model: "Qwen/Qwen2.5-7B-Instruct",
    });
    fetchUrls.length = 0;
    await assert.rejects(
        () => bundle.ai.aiGenerateSnippetVariants("问候", "您好", {enabled: true, shareContent: true}),
        (err) => err?.code === "LV_AI_POLICY_BLOCKED" || err?.name === "LvAiPolicyBlockedError",
    );
    assert.deepEqual(fetchUrls.filter((u) => /^https?:\/\//i.test(u)), [], "未授权共享 Key 时绝不能发出外部 AI 请求");
});

test("IME-FOCUS-01: 变量填写弹层与快选气泡在 IME 合成期保护 Enter/Esc，且接入 FocusTrap 闭环", async (t) => {
    const {doc} = installFakeDom(t);
    const FakeDialog = makeFakeDialogClass(t);
    const varMod = loadSourceModule("src/ui/variable-form.ts", {Dialog: FakeDialog});

    const triggerBtn = makeDomNode("button");
    doc.body.appendChild(triggerBtn);
    triggerBtn.focus();

    let confirmCount = 0;
    let cancelCount = 0;
    varMod.openVariableFillCard({
        t: tZh,
        itemType: "text",
        title: "变量测试",
        fields: [
            {name: "姓名", kind: "text", defaultValue: ""},
            {name: "备注", kind: "text", defaultValue: ""},
        ],
        onConfirm: () => { confirmCount++; },
        onCancel: () => { cancelCount++; },
    });

    assert.equal(FakeDialog.instances.length, 1);
    const dlg = FakeDialog.instances[0];
    const rootEl = dlg.element.querySelector(".xlc-varform");
    const inputs = dlg.element.querySelectorAll("input");
    assert.equal(inputs.length, 2);

    // 1. IME 合成期（isComposing: true / keyCode: 229）按下 Enter / Escape 不得确认或关闭
    let stopped1 = false;
    rootEl.dispatchEvent({
        type: "keydown",
        key: "Enter",
        isComposing: true,
        target: inputs[0],
        preventDefault() {},
        stopPropagation() { stopped1 = true; },
    });
    let stopped2 = false;
    rootEl.dispatchEvent({
        type: "keydown",
        key: "Escape",
        keyCode: 229,
        target: inputs[0],
        preventDefault() {},
        stopPropagation() { stopped2 = true; },
    });
    assert.equal(stopped1, true);
    assert.equal(stopped2, true);
    assert.equal(confirmCount, 0, "IME 合成期 Enter 不得触发插入");
    assert.equal(cancelCount, 0, "IME 合成期 Escape 不得关闭变量表单");
    assert.equal(dlg.destroyed, false);

    // 2. 非合成期按 Escape 正常关闭并归还焦点给原触发按钮
    rootEl.dispatchEvent({
        type: "keydown",
        key: "Escape",
        isComposing: false,
        keyCode: 27,
        target: inputs[0],
        preventDefault() {},
        stopPropagation() {},
    });
    assert.equal(cancelCount, 1);
    assert.equal(dlg.destroyed, true);
    assert.equal(doc.activeElement, triggerBtn, "变量表单关闭后 FocusTrap 应将焦点归还给原触发按钮");
});

test("ERGONOMICS-01: 快敲 :简码 + Tab 在 200ms 防抖期直达、极速复制计数、剪贴板 focus 按可见态门控", async (t) => {
    installFakeDom(t);
    const FakeDialog = makeFakeDialogClass(t);
    const dialogMod = loadSourceModule("src/ui/dialog.ts", {Dialog: FakeDialog});
    const {CommonSearchDialog} = dialogMod;

    const copied = [];
    const usageRecorded = [];
    const inserted = [];
    const entryPlain = {
        id: "xlc-plain-1",
        blockId: "20261128000001-blk0001",
        libraryDocId: "20261128000000-doc0001",
        itemType: "text",
        title: "周报模板",
        alias: "zb",
        shortcode: ":wk",
        tags: [],
        category: "工作",
        content: "本周工作顺利推进。",
        summary: "本周工作顺利推进。",
        varCount: 0,
        createdAt: 1,
        updatedAt: 1,
    };
    const entryMacro = {
        id: "xlc-macro-1",
        blockId: "20261128000002-blk0002",
        libraryDocId: "20261128000000-doc0001",
        itemType: "text",
        title: "日报日期头",
        alias: "rb",
        shortcode: ":rb",
        tags: [],
        category: "工作",
        content: "日期：{{xlc:date}}",
        summary: "日期：{{xlc:date}}",
        varCount: 0,
        createdAt: 1,
        updatedAt: 1,
    };

    const dlg = new CommonSearchDialog({
        t: tZh,
        notify: () => {},
        search: async (q) => {
            const kw = (q.text || "").trim().toLowerCase();
            const all = [entryPlain, entryMacro];
            const hits = kw ? all.filter((e) => e.shortcode === kw || e.title.includes(kw)) : all;
            return {entries: hits, truncated: false, total: hits.length};
        },
        searchDocs: async () => [],
        insertToDoc: async () => true,
        duplicateItem: async () => {},
        saveTransformed: async () => {},
        getTags: async () => [],
        getCategories: async () => [],
        preview: async (id) => (id === entryPlain.id ? entryPlain.content : entryMacro.content),
        runAction: async (id, mode) => { inserted.push({id, mode}); return {ok: true, message: "ok"}; },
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
        copyText: async (txt) => { copied.push(txt); return true; },
        recordUsage: (id) => { usageRecorded.push(id); },
        placeholdersEnabled: () => true,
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
        isMobile: () => false,
    });

    dlg.open();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(dlg.isOpen(), true);

    // 1. 行内复制按钮：零宏直走极速复制 + 计数；含宏静默展开 + 计数
    const copyBtns = dlg.dialog.element.querySelectorAll('[data-xlc-control="item.copy-common"]');
    assert.equal(copyBtns.length, 2);
    copyBtns[0].click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(copied[0], "本周工作顺利推进。");
    assert.equal(usageRecorded[0], entryPlain.id);

    copyBtns[1].click();
    await new Promise((r) => setTimeout(r, 15));
    assert.match(copied[1], /^日期：\d{4}-\d{2}-\d{2}$/, "含宏条目点击复制必须静默展开日期宏");
    assert.equal(usageRecorded[1], entryMacro.id);

    // 2. 快敲 :wk + 立即按 Tab（处于 200ms 防抖期内）必须即时匹配插入
    const searchInput = dlg.dialog.element.querySelector(".xlc-search-input");
    searchInput.focus();
    searchInput.value = ":wk";
    searchInput.dispatchEvent({type: "input", target: searchInput});
    searchInput.dispatchEvent({
        type: "keydown",
        key: "Tab",
        shiftKey: false,
        target: searchInput,
        preventDefault() {},
        stopPropagation() {},
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(inserted.some((x) => x.id === entryPlain.id && x.mode === "insert"), "防抖期内快敲 :简码 + Tab 必须成功直达插入");
    dlg.destroy();

    // 3. ClipboardMonitor 仅在弹窗或 Dock 可见时读取剪贴板
    let uiVisible = false;
    let readCalls = 0;
    const prevNavDesc = Object.getOwnPropertyDescriptor(global, "navigator");
    Object.defineProperty(global, "navigator", {
        value: {
            clipboard: {
                readText: async () => { readCalls++; return "copied-secret-check"; },
            },
        },
        configurable: true,
        writable: true,
    });
    global.window.isSecureContext = true;
    t.after(() => {
        if (prevNavDesc) Object.defineProperty(global, "navigator", prevNavDesc);
    });

    const monitor = new bundle.clipboardMonitor.ClipboardMonitor({
        isEnabled: () => true,
        getHistory: () => [],
        setHistory: () => {},
        getLimit: () => 30,
        persistSoon: () => {},
        shouldReadOnFocus: () => uiVisible,
    });
    monitor.start(0);
    global.window.dispatchEvent({type: "focus"});
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(readCalls, 0, "弹窗与 Dock 均不可见时 focus 绝不能自动读取系统剪贴板");

    uiVisible = true;
    monitor.lastFocusReadAt = 0;
    global.window.dispatchEvent({type: "focus"});
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(readCalls, 1, "弹窗或 Dock 可见时允许按需同步系统剪贴板");
    monitor.dispose();
});
