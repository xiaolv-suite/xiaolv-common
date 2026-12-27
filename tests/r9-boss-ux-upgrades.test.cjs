"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function loadSource(relPath, mocks = {}) {
    const absPath = path.resolve(ROOT, relPath);
    const dir = path.dirname(absPath);
    const stubSiyuan = path.resolve(ROOT, "tests/stub-siyuan.cjs");
    const entryCode = fs.readFileSync(absPath, "utf8");
    const built = buildSync({
        stdin: {contents: entryCode, resolveDir: dir, loader: "ts"},
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan"],
    });
    const mod = new Module(absPath);
    mod.filename = absPath;
    mod.paths = Module._nodeModulePaths(dir);
    const origRequire = mod.require.bind(mod);
    mod.require = (id) => {
        if (id === "siyuan") return {...origRequire(stubSiyuan), ...mocks};
        return origRequire(id);
    };
    const fn = new Function("exports", "require", "module", "__filename", "__dirname", built.outputFiles[0].text);
    fn(mod.exports, mod.require, mod, absPath, dir);
    return mod.exports;
}

function makeFakeDom() {
    const bodyChildren = [];
    const docListeners = new Map();
    const winListeners = new Map();
    const makeEl = (tag = "div") => {
        const attrs = new Map();
        const listeners = new Map();
        const children = [];
        const cls = new Set();
        let _innerHTML = "";
        const el = {
            tagName: tag.toUpperCase(),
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
            scrollTop: 0,
            scrollLeft: 0,
            get innerHTML() { return _innerHTML; },
            set innerHTML(v) {
                _innerHTML = String(v ?? "");
                if (_innerHTML === "") children.length = 0;
            },
            placeholder: "",
            title: "",
            value: "",
            type: "",
            tabIndex: -1,
            get className() { return Array.from(cls).join(" "); },
            set className(v) {
                cls.clear();
                for (const c of String(v || "").split(/\s+/).filter(Boolean)) cls.add(c);
            },
            classList: {
                add: (...cs) => cs.forEach((c) => cls.add(c)),
                remove: (...cs) => cs.forEach((c) => cls.delete(c)),
                toggle: (c, f) => {
                    const on = f === undefined ? !cls.has(c) : Boolean(f);
                    if (on) cls.add(c); else cls.delete(c);
                    return on;
                },
                contains: (c) => cls.has(c),
            },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => attrs.get(k) ?? null,
            removeAttribute: (k) => attrs.delete(k),
            addEventListener: (ev, fn) => {
                if (!listeners.has(ev)) listeners.set(ev, []);
                listeners.get(ev).push(fn);
            },
            removeEventListener: (ev, fn) => {
                const list = listeners.get(ev);
                if (!list) return;
                const idx = list.indexOf(fn);
                if (idx >= 0) list.splice(idx, 1);
            },
            dispatchEvent: (ev) => {
                const evObj = typeof ev === "string"
                    ? {type: ev, target: el, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}}
                    : ev;
                if (!evObj.target) evObj.target = el;
                if (!evObj.preventDefault) evObj.preventDefault = () => { evObj.defaultPrevented = true; };
                if (!evObj.stopPropagation) evObj.stopPropagation = () => {};
                for (const fn of [...(listeners.get(evObj.type) || [])]) fn(evObj);
                return !evObj.defaultPrevented;
            },
            click: () => el.dispatchEvent({type: "click", target: el, preventDefault() {}, stopPropagation() {}}),
            appendChild: (c) => { children.push(c); c.parentElement = el; return c; },
            append: (...cs) => cs.forEach((c) => el.appendChild(c)),
            insertBefore: (c) => { children.unshift(c); c.parentElement = el; return c; },
            replaceChildren: (...cs) => { children.length = 0; cs.forEach((c) => el.appendChild(c)); },
            remove: () => {
                el.isConnected = false;
                if (el.parentElement && Array.isArray(el.parentElement.children)) {
                    const pIdx = el.parentElement.children.indexOf(el);
                    if (pIdx >= 0) el.parentElement.children.splice(pIdx, 1);
                }
                const idx = bodyChildren.indexOf(el);
                if (idx >= 0) bodyChildren.splice(idx, 1);
            },
            focus: () => { doc.activeElement = el; },
            select: () => {},
            scrollIntoView: () => {},
            closest: (sel) => (sel.startsWith(".") && cls.has(sel.slice(1)) ? el : null),
            contains: (n) => n === el || children.some((c) => c.contains?.(n)),
            getBoundingClientRect: () => ({top: 20, left: 20, right: 400, bottom: 580, width: 380, height: 560}),
            querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
            querySelectorAll: (sel) => {
                const out = [];
                const matchSingle = (node, s) => {
                    const attrMatch = s.match(/^\[([^=\]^]+)(?:\^="([^"]+)"|="([^"]+)")?\]$/);
                    if (attrMatch) {
                        const dk = attrMatch[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                        const val = node.dataset?.[dk] ?? node.getAttribute?.(attrMatch[1]);
                        if (attrMatch[2] !== undefined) return typeof val === "string" && val.startsWith(attrMatch[2]);
                        if (attrMatch[3] !== undefined) return val === attrMatch[3];
                        return val !== undefined && val !== null;
                    }
                    if (s.startsWith(".")) return node.classList?.contains(s.slice(1));
                    return node.tagName === s.toUpperCase();
                };
                const parts = sel.split(",").map((p) => p.trim()).filter(Boolean);
                const visit = (node) => {
                    for (const child of node.children || []) {
                        if (parts.some((p) => matchSingle(child, p))) out.push(child);
                        visit(child);
                    }
                };
                visit(el);
                return out;
            },
        };
        return el;
    };

    const body = makeEl("body");
    body.appendChild = (c) => { bodyChildren.push(c); c.parentElement = body; c.isConnected = true; return c; };
    Object.defineProperty(body, "children", {get: () => bodyChildren});

    const doc = {
        activeElement: null,
        body,
        documentElement: {dataset: {}, classList: {remove: () => {}}},
        createElement: (tag) => makeEl(tag),
        createTextNode: (t) => ({nodeType: 3, textContent: String(t), children: []}),
        createDocumentFragment: () => makeEl("fragment"),
        createElementNS: (_ns, tag) => makeEl(tag),
        querySelector: (sel) => body.querySelector(sel),
        querySelectorAll: (sel) => body.querySelectorAll(sel),
        addEventListener: (ev, fn) => {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push(fn);
        },
        removeEventListener: (ev, fn) => {
            const list = docListeners.get(ev);
            if (!list) return;
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
        },
        getElementById: () => null,
    };

    const win = {
        addEventListener: (ev, fn, capture) => {
            const key = `${ev}:${Boolean(capture)}`;
            if (!winListeners.has(key)) winListeners.set(key, []);
            winListeners.get(key).push(fn);
        },
        removeEventListener: (ev, fn, capture) => {
            const key = `${ev}:${Boolean(capture)}`;
            const list = winListeners.get(key);
            if (!list) return;
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
        },
        dispatchEvent: (ev) => {
            for (const capture of [true, false]) {
                for (const fn of [...(winListeners.get(`${ev.type}:${capture}`) || [])]) fn(ev);
            }
        },
        innerWidth: 1280,
        innerHeight: 800,
    };

    class FakeDialog {
        constructor(opts = {}) {
            this.opts = opts;
            this.destroyed = false;
            this.element = makeEl("div");
            this.element.className = "b3-dialog b3-dialog--open";
            const scrim = makeEl("div");
            scrim.className = "b3-dialog__scrim";
            const container = makeEl("div");
            container.className = "b3-dialog__container";
            const header = makeEl("div");
            header.className = "b3-dialog__header";
            const titleEl = makeEl("div");
            titleEl.className = "b3-dialog__title";
            titleEl.textContent = opts.title || "";
            header.appendChild(titleEl);
            const bodyEl = makeEl("div");
            bodyEl.className = "b3-dialog__body";
            bodyEl.innerHTML = opts.content || "";
            container.append(header, bodyEl);
            this.element.append(scrim, container);
            doc.body.appendChild(this.element);
        }
        destroy() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.element.remove();
            this.opts.destroyCallback?.();
        }
    }
    return {doc, win, FakeDialog};
}

test("老板实机升级 1: 全面移除面向用户的「（内测版）」/(Beta) 文案", () => {
    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/en.json"), "utf8"));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));

    assert.equal(zh.pluginName, "小驴常用");
    assert.equal(en.pluginName, "LvCommon");
    assert.equal(manifest.displayName["zh-CN"], "小驴常用");
    assert.equal(manifest.displayName.default, "Lv Common");

    for (const [k, v] of Object.entries(zh)) {
        assert.equal(String(v).includes("内测版"), false, `zh-CN.${k} 不得含「内测版」`);
    }
    for (const [k, v] of Object.entries(en)) {
        assert.equal(String(v).includes("(Beta)"), false, `en.${k} 不得含 (Beta)`);
    }

    for (const rel of ["src/service/bridge-registry.ts", "src/service/export-markdown.ts", "src/service/prompt-pack.ts"]) {
        const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
        assert.equal(src.includes("内测版"), false, `${rel} 不得含「内测版」`);
    }
});

test("老板实机升级 2/3/4/5: 紧凑顶栏、视图页签分离、分类箭头+展开+即时跳转筛选、多条剪贴板+专页分流、完整版默认无遮罩悬浮", async () => {
    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n/zh-CN.json"), "utf8"));
    const {doc, win, FakeDialog} = makeFakeDom();
    const origDoc = global.document;
    const origWin = global.window;
    global.document = doc;
    global.window = win;

    try {
        const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: FakeDialog});
        const allEntries = [
            {id: "e1", title: "安徽金宣合同模板", itemType: "text", category: "安徽金宣", tags: ["合同"], summary: "合同摘要", alias: ""},
            {id: "e2", title: "对公打款账号", itemType: "text", category: "商务财务", tags: ["财务"], summary: "账号摘要", alias: ""},
            {id: "e3", title: "发票抬头", itemType: "text", category: "商务财务", tags: ["发票"], summary: "税号", alias: ""},
            {id: "e4", title: "常用快递地址", itemType: "text", category: "物流地址", tags: ["快递"], summary: "地址", alias: ""},
            {id: "e5", title: "客服标准安抚", itemType: "text", category: "客服话术", tags: ["客服"], summary: "安抚", alias: ""},
        ];
        const clips = [
            {text: "剪贴板最新一条：拍照直传测试", copiedAt: Date.now() - 60_000},
            {text: "剪贴板第二条：银行账号 6222...", copiedAt: Date.now() - 120_000},
            {text: "剪贴板第三条：快递收件地址...", copiedAt: Date.now() - 180_000},
            {text: "剪贴板第四条：完整专页才显示", copiedAt: Date.now() - 240_000},
        ];
        let filters = {type: "", tag: "", category: ""};
        const searchQueries = [];
        const notifications = [];

        const dlg = new CommonSearchDialog({
            t: (k, ...args) => {
                let s = zh[k] || k;
                for (const a of args) s = s.replace("%s", a);
                return s;
            },
            notify: (_kind, m) => notifications.push(m),
            isMobile: () => false,
            miniMode: false,
            search: async (q) => {
                searchQueries.push({...q});
                const entries = allEntries.filter((e) => !q.category || e.category === q.category);
                return {entries, truncated: false, total: entries.length};
            },
            searchDocs: async () => [],
            getTags: async () => [],
            getCategories: async () => ["安徽金宣", "商务财务", "物流地址", "客服话术"],
            preview: async (id) => allEntries.find((e) => e.id === id)?.summary || "",
            runAction: async () => ({ok: true, message: "ok"}),
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            insertToDoc: async () => true,
            insertRaw: async () => true,
            copyText: async () => true,
            copyProviderPayload: async () => true,
            insertProviderPayload: async () => true,
            providerSearch: async () => [],
            openSource: async () => ({ok: true, message: ""}),
            openSetup: () => {},
            editItem: async () => {},
            duplicateItem: async () => {},
            deleteItem: async () => {},
            newItem: () => {},
            toggleFavorite: () => false,
            isFavorite: (id) => id === "e2",
            getFilters: () => filters,
            setFilters: (f) => { filters = f; },
            getLastQuery: () => "",
            setLastQuery: () => {},
            getClipboardHistory: () => clips,
            close: () => {},
            promptVariables: () => false,
            getSort: () => "frecency",
            setSort: () => {},
            getUsage: () => ({}),
            isSourceMissing: () => false,
            saveTransformed: async () => {},
            aiSemantic: async () => ({ok: false, message: "off"}),
            aiTransform: async () => ({ok: false, message: "off"}),
            listCustomTransforms: () => [],
            aiTransformCustom: async () => ({ok: false, message: "off"}),
            aiEnabled: () => false,
            hasActiveEditor: () => true,
        });

        dlg.open();
        await new Promise((r) => setTimeout(r, 20));

        // 5. 完整版打开即默认无遮罩非模态悬浮
        assert.equal(dlg.isNonModalMode(), true, "完整版桌面打开必须默认处于无遮罩非模态悬浮态");
        assert.equal(dlg.dialog.element.classList.contains("xlc-dialog-mask--passthrough"), true);
        const containerEl = dlg.dialog.element.querySelector(".b3-dialog__container");
        assert.equal(containerEl.getAttribute("aria-modal"), "false");

        // 切换为窄版迷你模式
        dlg.toggleMiniMode();
        await new Promise((r) => setTimeout(r, 20));

        // 1. 统一紧凑顶栏包含 ⠿ 小驴常用 与 钉住/独立悬浮窗/切完整版/折叠/关闭
        const dragBar = dlg.dialog.element.querySelector('[data-xlc-control="search.mini.drag-bar"]');
        assert.ok(dragBar);
        assert.equal(dragBar.textContent.includes("内测版"), false);
        assert.ok(dragBar.querySelector('[data-xlc-control="search.mini.pin"]'));
        assert.ok(dragBar.querySelector('[data-xlc-control="search.desktop-float"]'));
        assert.ok(dragBar.querySelector('[data-xlc-control="search.mini.expand"]'));
        assert.ok(dragBar.querySelector('[data-xlc-control="search.mini.collapse"]'));
        assert.ok(dragBar.querySelector('[data-xlc-control="search.mini.close"]'));

        // 4. 首页剪贴板多条紧凑展示（3 条）+ 「全部 4 条 →」直跳剪贴板专页
        const clipRows = dlg.dialog.element.querySelectorAll(".xlc-mini-hero-item");
        assert.equal(clipRows.length, 3, "首页必须紧凑展示最近 3 条剪贴板");
        const allClipsBtn = dlg.dialog.element.querySelector('[data-xlc-control="search.mini.hero-all-clips"]');
        assert.ok(allClipsBtn);
        assert.ok(allClipsBtn.textContent.includes("4"));

        // 2. 分类栏具备左右箭头与全部分类展开切换，点击分类立即筛选并置顶滚动
        assert.ok(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.chips-prev"]'));
        assert.ok(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.chips-next"]'));
        const expandBtn = dlg.dialog.element.querySelector('[data-xlc-control="search.mini.chips-expand"]');
        assert.ok(expandBtn);
        expandBtn.click();
        assert.equal(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.category-chips"]').classList.contains("xlc-mini-category-chips--expanded"), true);

        const listEl = dlg.dialog.element.querySelector(".xlc-list");
        listEl.scrollTop = 240;
        const bizChip = dlg.dialog.element.querySelector('[data-xlc-control="search.mini.chip.cat-商务财务"]');
        assert.ok(bizChip, "必须渲染真实业务分类胶囊");
        bizChip.click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(filters.category, "商务财务");
        assert.equal(searchQueries[searchQueries.length - 1].category, "商务财务", "点击分类后必须立即以该分类刷新检索");
        assert.equal(listEl.scrollTop, 0, "点击分类后列表必须立刻复位滚动到顶部");
        assert.deepEqual(
            dlg.dialog.element.querySelectorAll(".xlc-row").map((r) => r.dataset.xlcItemId),
            ["e2", "e3"],
        );

        // 点击「全部 N 条 →」进入专门的完整剪贴板历史专页（显示全部 4 条剪贴板且隐藏分类栏）
        dlg.dialog.element.querySelector('[data-xlc-control="search.mini.tab.home"]').click();
        await new Promise((r) => setTimeout(r, 20));
        // 先清掉分类筛选再从首页点「全部 4 条 →」
        dlg.dialog.element.querySelector('[data-xlc-control="search.mini.chip.all"]').click();
        await new Promise((r) => setTimeout(r, 20));
        dlg.dialog.element.querySelector('[data-xlc-control="search.mini.hero-all-clips"]').click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(dlg.dialog.element.querySelectorAll(".xlc-row").length, 4, "剪贴板专页必须展示全部 4 条剪贴板历史");
        assert.equal(dlg.dialog.element.querySelector(".xlc-group-head--omni"), null, "剪贴板专页绝不可错误渲染「思源全库匹配内容块」分组头");

        // 切回完整标准版：迷你分类栏与首页剪贴板卡必须同步隐藏，不遗留空工具条
        dlg.toggleMiniMode();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(dlg.getMiniMode(), false);
        assert.equal(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.category-chips-wrap"]').style.display, "none", "切回完整版必须隐藏迷你分类栏");
        assert.equal(dlg.dialog.element.querySelector('[data-xlc-control="search.mini.hero-card"]').style.display, "none", "切回完整版必须隐藏迷你首页剪贴板卡");

        // 切回迷你模式再点「🪟」在无 Electron 环境下平滑降级为思源内悬浮窗且零报错
        dlg.toggleMiniMode();
        await new Promise((r) => setTimeout(r, 20));
        dlg.dialog.element.querySelector('[data-xlc-control="search.desktop-float"]').click();
        assert.ok(notifications.some((m) => m.includes("思源内无遮罩悬浮窗")));

        // 3. CSS 紧凑行高与顶栏隐藏冗余标题栏规则校验
        const scss = fs.readFileSync(path.join(ROOT, "src/styles/index.scss"), "utf8");
        assert.match(scss, /\.xlc-dialog-host\.xlc-dialog--mini[\s\S]*?\.b3-dialog__header\s*\{\s*display:\s*none\s*!important;/);
        assert.match(scss, /\.xlc-dialog\.xlc-dialog--mini[\s\S]*?\.xlc-row\s*\{[\s\S]*?min-height:\s*36px\s*!important;[\s\S]*?flex-direction:\s*row\s*!important;/);
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

test("老板实机升级 6: Electron 独立系统置顶悬浮窗参数 (alwaysOnTop: true, parent: undefined)、系统剪贴板复制与卸载零孤儿清理", async () => {
    const createdWindows = [];
    const copiedTexts = [];
    const executedScripts = [];
    const alwaysOnTopCalls = [];

    class MockBrowserWindow {
        constructor(opts) {
            this.opts = opts;
            this.destroyed = false;
            this.closed = false;
            this.handlers = new Map();
            this.webContents = {
                handlers: new Map(),
                on: (ev, fn) => { this.webContents.handlers.set(ev, fn); },
                executeJavaScript: async (code) => { executedScripts.push(code); },
            };
            createdWindows.push(this);
        }
        on(ev, fn) { this.handlers.set(ev, fn); }
        setAlwaysOnTop(flag, level) { alwaysOnTopCalls.push({flag, level}); }
        loadURL(url) { this.loadedUrl = url; }
        show() {}
        focus() {}
        isDestroyed() { return this.destroyed; }
        close() {
            this.closed = true;
            this.destroyed = true;
            this.handlers.get("closed")?.();
        }
    }

    const origWin = global.window;
    global.window = {
        require: (id) => {
            if (id === "@electron/remote") {
                return {BrowserWindow: MockBrowserWindow};
            }
            if (id === "electron") {
                return {clipboard: {writeText: (t) => copiedTexts.push(t)}};
            }
            return null;
        },
    };

    try {
        const mod = loadSource("src/ui/desktop-float-window.ts");
        assert.equal(mod.isElectronFloatAvailable(), true);

        const handle = mod.openDesktopFloatWindow({
            entries: [{id: "e1", title: "测试条目", summary: "测试正文", category: "工作", tags: [], itemType: "text"}],
            clips: [{text: "剪贴板文本", copiedAt: Date.now()}],
            categories: ["工作"],
            isDark: true,
            resolveAndCopyItem: async (id) => ({ok: true, text: `resolved:${id}`}),
            copyPlainText: async (t) => { copiedTexts.push(`fallback:${t}`); return true; },
            t: (k) => ({floatCopied: "已复制，可直接 Ctrl+V 粘贴到微信等外部窗口", floatCopyFailed: "复制失败，请稍后重试"}[k] ?? k),
        });
        assert.ok(handle);
        assert.equal(createdWindows.length, 1);

        const bw = createdWindows[0];
        assert.equal(bw.opts.parent, undefined, "独立系统悬浮窗严禁绑定 parent，否则思源最小化会连带最小化");
        assert.equal(bw.opts.alwaysOnTop, true, "独立系统悬浮窗必须开启 alwaysOnTop: true");
        assert.equal(bw.opts.webPreferences.nodeIntegration, false);
        assert.equal(bw.opts.webPreferences.contextIsolation, true);
        assert.ok(bw.loadedUrl.startsWith("data:text/html;charset=utf-8,"));
        assert.equal(alwaysOnTopCalls[0].flag, true);

        // 模拟子窗内点击条目 -> 触发 did-navigate-in-page #xlc=... -> 写入系统剪贴板并回显提示
        const navHandler = bw.webContents.handlers.get("did-navigate-in-page");
        assert.ok(navHandler);
        navHandler({}, `data:text/html#xlc=${encodeURIComponent(JSON.stringify({type: "copy-entry", id: "e1"}))}`);
        await new Promise((r) => setTimeout(r, 15));
        assert.ok(copiedTexts.includes("resolved:e1"));
        assert.ok(executedScripts.some((s) => s.includes("已复制，可直接 Ctrl+V 粘贴到微信等外部窗口")));

        // 模拟点击剪贴板条目
        navHandler({}, `data:text/html#xlc=${encodeURIComponent(JSON.stringify({type: "copy-clip", text: "微信粘贴测试"}))}`);
        await new Promise((r) => setTimeout(r, 15));
        assert.ok(copiedTexts.includes("微信粘贴测试"));

        // 模拟插件 onunload 调用 closeAllDesktopFloatWindows，确保无孤儿窗口
        mod.closeAllDesktopFloatWindows();
        assert.equal(bw.closed, true, "插件卸载必须关闭独立系统悬浮窗，绝不留孤儿窗");

        const indexSrc = fs.readFileSync(path.join(ROOT, "src/index.ts"), "utf8");
        assert.ok(indexSrc.includes("closeAllDesktopFloatWindows()"), "src/index.ts onunload 必须调用 closeAllDesktopFloatWindows()");
    } finally {
        if (origWin === undefined) delete global.window;
        else global.window = origWin;
    }
});

test("R10 洁净度收敛: 元数据/文档去内测去外骨骼、死代码清理与 .xlc-quick-popover-title 类名对齐", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const readmeZh = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    const readmeEn = fs.readFileSync(path.join(ROOT, "README.en-US.md"), "utf8");

    assert.equal(manifest.keywords.some((k) => String(k).includes("内测版")), false, "plugin.json keywords 不得含内测版");
    assert.equal(pkg.keywords.some((k) => String(k).includes("内测版")), false, "package.json keywords 不得含内测版");
    assert.equal(readmeZh.includes("内测版"), false, "README.md 不得含内测版");
    assert.equal(readmeZh.includes("思源外骨骼"), false, "README.md 不得含退役外骨骼宣传");
    assert.equal(readmeEn.includes("(Beta)"), false, "README.en-US.md 不得含 (Beta)");
    assert.equal(readmeEn.includes("Exoskeleton"), false, "README.en-US.md 不得含退役外骨骼宣传");

    assert.equal(fs.existsSync(path.join(ROOT, "src/service/exoskeleton-bridge.ts")), false, "死桥接 exoskeleton-bridge.ts 必须已删除");
    const indexSrc = fs.readFileSync(path.join(ROOT, "src/index.ts"), "utf8");
    const iconsSrc = fs.readFileSync(path.join(ROOT, "src/ui/icons.ts"), "utf8");
    assert.equal(indexSrc.includes("exoskeletonCleaner"), false, "src/index.ts 不得残留 exoskeletonCleaner");
    assert.equal(iconsSrc.includes("iconLvExoskeleton"), false, "src/ui/icons.ts 不得残留 iconLvExoskeleton");

    const scssSrc = fs.readFileSync(path.join(ROOT, "src/styles/index.scss"), "utf8");
    const modalSrc = fs.readFileSync(path.join(ROOT, "src/service/search-modal.ts"), "utf8");
    assert.equal(scssSrc.includes(".xlc-popover-title"), false, "不得残留断链类名 .xlc-popover-title");
    assert.match(scssSrc, /\.xlc-quick-popover-title\s*\{[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;/s);
    assert.match(modalSrc, /class="xlc-quick-popover-title"/);
});
