"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const {buildSync} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const bundle = require("./.build/entry.cjs");

function loadSource(relPath, mocks = {}, extraExports = "") {
    const absPath = path.resolve(ROOT, relPath);
    const dir = path.dirname(absPath);
    const stubSiyuan = path.resolve(ROOT, "tests/stub-siyuan.cjs");
    const entryCode = fs.readFileSync(absPath, "utf8") + "\n" + extraExports;
    const built = buildSync({
        stdin: {
            contents: entryCode,
            resolveDir: dir,
            loader: "ts",
        },
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan"],
    });
    const code = built.outputFiles[0].text;
    const mod = new Module(absPath);
    mod.filename = absPath;
    mod.paths = Module._nodeModulePaths(dir);
    const origRequire = mod.require.bind(mod);
    mod.require = (id) => {
        if (id === "siyuan") {
            return {...origRequire(stubSiyuan), ...mocks};
        }
        return origRequire(id);
    };
    const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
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
            get innerHTML() {
                return _innerHTML;
            },
            set innerHTML(v) {
                _innerHTML = String(v ?? "");
                if (_innerHTML === "") children.length = 0;
            },
            placeholder: "",
            title: "",
            value: "",
            type: "",
            tabIndex: -1,
            draggable: false,
            get className() {
                return Array.from(cls).join(" ");
            },
            set className(v) {
                cls.clear();
                for (const c of String(v || "").split(/\s+/).filter(Boolean)) cls.add(c);
            },
            classList: {
                add: (...cs) => cs.forEach((c) => cls.add(c)),
                remove: (...cs) => cs.forEach((c) => cls.delete(c)),
                toggle: (c, f) => {
                    const on = f === undefined ? !cls.has(c) : Boolean(f);
                    if (on) cls.add(c);
                    else cls.delete(c);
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
            click: () => {
                el.dispatchEvent({type: "click", target: el, preventDefault() {}, stopPropagation() {}});
            },
            appendChild: (c) => {
                children.push(c);
                c.parentElement = el;
                return c;
            },
            append: (...cs) => cs.forEach((c) => el.appendChild(c)),
            insertBefore: (c) => {
                children.unshift(c);
                c.parentElement = el;
                return c;
            },
            replaceChildren: (...cs) => {
                children.length = 0;
                cs.forEach((c) => el.appendChild(c));
            },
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
            getBoundingClientRect: () => ({top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30}),
            querySelector: (sel) => el.querySelectorAll(sel)[0] ?? null,
            querySelectorAll: (sel) => {
                const out = [];
                const matchSingle = (node, s) => {
                    const attrMatch = s.match(/^\[([^=\]]+)="([^"]+)"\]$/);
                    if (attrMatch) {
                        const dk = attrMatch[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                        return node.dataset?.[dk] === attrMatch[2] || node.getAttribute?.(attrMatch[1]) === attrMatch[2];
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
    body.appendChild = (c) => {
        bodyChildren.push(c);
        c.parentElement = body;
        c.isConnected = true;
        return c;
    };
    Object.defineProperty(body, "children", {get: () => bodyChildren});

    const doc = {
        activeElement: null,
        body,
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
        execCommand: () => true,
    };

    const win = {
        __LV_SURFACE_STACK__: undefined,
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
                const key = `${ev.type}:${capture}`;
                for (const fn of [...(winListeners.get(key) || [])]) {
                    fn(ev);
                }
            }
        },
        dispatchEventRaw: (ev) => win.dispatchEvent(ev),
        requestAnimationFrame: (fn) => setTimeout(fn, 0),
        getComputedStyle: () => ({overflowY: "auto", overflowX: "hidden"}),
        innerWidth: 1280,
        innerHeight: 800,
        open: () => ({}),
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

    return {doc, win, FakeDialog, makeEl};
}

test("P1-R9-COMMON-1a: ask 嵌入 case/url/reverse/calc/mask 不破坏 LiteralVault 哨兵且零 PUA 泄出", async () => {
    const {ActionExecutor} = bundle.commands;
    const inserted = [];
    const item = {
        id: "xlc-r9macro001",
        blockId: "20261125150001-aaaaaaa",
        libraryDocId: "20261125150000-ddddddd",
        itemType: "text",
        title: "组合变换",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        url: "",
        targetBlockId: "",
        createdAt: 1,
        updatedAt: 1,
        droppedFields: [],
    };
    const template = [
        "CASE={{xlc:case|upper|{{xlc:ask:name}}}}",
        "URL={{xlc:url|encode|{{xlc:ask:query}}}}",
        "REV={{xlc:reverse|{{xlc:ask:word}}}}",
        "CALC={{xlc:calc|{{xlc:ask:qty}}*2}}",
        "MASK={{xlc:mask|phone|{{xlc:ask:tel}}}}",
        "BADCALC={{xlc:calc|{{xlc:ask:bad}}}}",
    ].join(" | ");

    const mockLib = {
        checkSourceHealth: async () => ({ok: true, data: {blockMissing: false, docMissing: false, assetMissing: false}}),
        getItemKramdown: async () => ({ok: true, data: template}),
        expandSnippetRefs: async (s) => s,
    };
    const mockHost = {
        isMobile: () => false,
        hasActiveEditor: () => true,
        canInsertAtTarget: () => true,
        currentDocId: () => "20261125150000-doc1111",
        insertMarkdown: (md) => { inserted.push(md); return true; },
        writeClipboard: async () => true,
    };
    const placeholders = {
        enabled: () => true,
        now: () => new Date("2026-11-25T10:00:00"),
        currentDoc: async () => ({title: "测试文档", path: "/测试文档"}),
    };
    const exec = new ActionExecutor(mockLib, mockHost, () => {}, undefined, placeholders);
    const receipt = await exec.run(item, "insert", {
        fills: {
            name: "hello {{xlc:date}}",
            query: "a b",
            word: "abc",
            qty: "21",
            tel: "13812345678",
            bad: "not_num",
        },
    });
    assert.equal(receipt.ok, true);
    assert.equal(inserted.length, 1);
    const out = inserted[0];
    assert.equal(/[\uE000-\uE00F]/.test(out), false, `输出绝不能泄漏 PUA 哨兵: ${out}`);
    assert.ok(out.includes("CASE=HELLO {{XLC:DATE}}"), `case 结果异常: ${out}`);
    assert.ok(out.includes("URL=a%20b"), `url 结果异常: ${out}`);
    assert.ok(out.includes("REV=cba"), `reverse 结果异常: ${out}`);
    assert.ok(out.includes("CALC=42"), `calc 结果异常: ${out}`);
    assert.ok(out.includes("MASK=138****5678"), `mask 结果异常: ${out}`);
    assert.ok(out.includes("BADCALC={{xlc:calc|not_num}}"), `非法表达式应退回可见原文而非哨兵: ${out}`);
});

test("P1-R9-COMMON-1b: 括号深度配对扫描正确解析嵌套 {{xlc:...}} 占位符与异步剪贴板", async () => {
    const {applyPlaceholders, listPlaceholders} = bundle.placeholders;
    const {ActionExecutor} = bundle.commands;
    const now = new Date("2026-11-25T10:00:00");
    const doc = {title: "hello world", path: "/notes/hello"};

    assert.equal(
        applyPlaceholders("{{xlc:case|upper|{{xlc:title}}}}", now, true, doc),
        "HELLO WORLD",
    );
    assert.equal(
        applyPlaceholders("{{xlc:case|lower|{{xlc:case|upper|MixCase}}}}", now, true, doc),
        "mixcase",
    );
    assert.equal(
        applyPlaceholders("{{xlc:regex|extract|\\d{4}|{{xlc:date}}}}", now, true, doc),
        "2026",
    );

    const kinds = listPlaceholders("{{xlc:case|upper|{{xlc:title}}}}");
    assert.ok(kinds.includes("case"));
    assert.ok(kinds.includes("title"));

    const exec = new ActionExecutor(
        {expandSnippetRefs: async (s) => s},
        {isMobile: () => false, hasActiveEditor: () => true},
        () => {},
        undefined,
        {
            enabled: () => true,
            now: () => now,
            currentDoc: async () => doc,
            clipboard: async () => "clip text",
        },
    );
    const rendered = await exec.renderForInsert("{{xlc:url|encode|{{xlc:clipboard}}}}");
    assert.equal(rendered, "clip%20text");
});

test("P1-R9-COMMON-1c: resolvePlaceholder 豁免 cards:/exam: 前缀，真实生态桥接生效", async () => {
    const {resolvePlaceholder, applyPlaceholders} = bundle.placeholders;
    const {ActionExecutor} = bundle.commands;
    const now = new Date("2026-11-25T10:00:00");

    assert.equal(resolvePlaceholder("cards:today", undefined, now), null);
    assert.equal(resolvePlaceholder("exam:today", undefined, now), null);
    assert.equal(resolvePlaceholder("exam:stats", undefined, now), null);
    assert.ok(applyPlaceholders("{{xlc:cards}}", now, true).includes("flashcard-review-summary"));
    assert.ok(applyPlaceholders("{{xlc:exam|数学}}", now, true).includes("exam-scorecard"));

    const origWin = global.window;
    global.window = {
        siyuanCards: {
            getDueSummary: async () => ({unreviewedCount: 7, unreviewedNewCardCount: 2, unreviewedOldCardCount: 5}),
        },
        siyuanExam: {
            statsRead: async () => ({todayAnswered: 18, accuracy: 94, activeWrong: 3, streak: 6}),
        },
    };
    try {
        const exec = new ActionExecutor(
            {expandSnippetRefs: async (s) => s},
            {isMobile: () => false, hasActiveEditor: () => true},
            () => {},
            undefined,
            {enabled: () => true, now: () => now, currentDoc: async () => null},
        );
        const cardsOut = await exec.renderForInsert("{{xlc:cards:today}}");
        const examOut = await exec.renderForInsert("{{xlc:exam:today}}");
        assert.equal(cardsOut, "【闪卡复习】今日待复习: 7 张 (新卡: 2, 待复习: 5)");
        assert.equal(examOut, "【小驴考试】今日刷题: 18 道，正确率: 94%，错题在册: 3 题 (连续 6 天)");
    } finally {
        if (origWin === undefined) delete global.window;
        else global.window = origWin;
    }
});

test("P1-R9-COMMON-2a: DockView 分类/标签/自定义排序 DOM dataset.index 与可见顺序一致，Enter 插入准确条目", async () => {
    const {doc, win} = makeFakeDom();
    const origDoc = global.document;
    const origWin = global.window;
    global.document = doc;
    global.window = win;
    try {
        const {DockView} = bundle.dockView;
        const insertedIds = [];
        const entries = [
            {id: "e1", title: "第一条(工作)", category: "工作", tags: ["t2"], summary: "1", itemType: "text", alias: ""},
            {id: "e2", title: "第二条(生活)", category: "生活", tags: ["t1", "t2"], summary: "2", itemType: "text", alias: ""},
            {id: "e3", title: "第三条(工作)", category: "工作", tags: ["t1"], summary: "3", itemType: "text", alias: ""},
        ];
        const container = doc.createElement("div");
        const dock = new DockView(container, {
            t: (k) => k,
            search: async () => ({entries, truncated: false, total: entries.length}),
            preview: async () => "",
            runAction: async (id) => { insertedIds.push(id); return {ok: true, message: "ok"}; },
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            toggleFavorite: () => true,
            isFavorite: () => false,
            copyText: async () => true,
            copyProviderPayload: async () => true,
            openSource: async () => ({ok: true, message: ""}),
            newItem: () => {},
            isSourceMissing: () => false,
            getCustomOrder: () => ({e3: 1, e1: 2}),
        });
        await dock.refresh();

        // 1. 分类+自定义排序模式下：e3 排在 e1 前面，DOM 第 0 行应为 e3
        const rowsCat = container.querySelectorAll(".xlc-dock-row");
        assert.equal(rowsCat[0].dataset.index, "0");
        assert.ok(rowsCat[0].textContent.includes("第三条(工作)") || rowsCat[0].querySelector(".xlc-dock-row-title").textContent === "第三条(工作)");
        const searchInput = container.querySelector(".xlc-dock-search-input");
        searchInput.dispatchEvent({type: "keydown", key: "ArrowDown"});
        searchInput.dispatchEvent({type: "keydown", key: "Enter"});
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(insertedIds[0], "e3", "分类自定义排序第 0 行按 Enter 必须插入 e3 而非原始 results[0] (e1)");

        // 2. 切换标签聚合模式：t2 组包含 e1、e2，t1 组包含 e2、e3（共 4 行可见），ArrowDown 第 3 次到达第 3 行 (index=2 => e2)
        const toggleBtn = container.querySelector('[data-xlc-control]') || container.querySelectorAll("button").find((b) => b.dataset.xlcDockAct === "toggle-group-mode");
        toggleBtn.click();
        const rowsTag = container.querySelectorAll(".xlc-dock-row");
        assert.equal(rowsTag.length, 4);
        assert.deepEqual(rowsTag.map((r) => r.dataset.index), ["0", "1", "2", "3"]);
        // activeIndex 当前为 0 -> 按两次 ArrowDown 到达 index 2 (t1 组第一项 e2)
        searchInput.dispatchEvent({type: "keydown", key: "ArrowDown"});
        searchInput.dispatchEvent({type: "keydown", key: "ArrowDown"});
        searchInput.dispatchEvent({type: "keydown", key: "Enter"});
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(insertedIds[1], "e2", "标签聚合视图第 3 行(index=2) 按 Enter 必须插入 e2");

        // 3. 折叠第一组 (#t2) 后，仅剩 #t1 组 2 行，index 必须重新从 0..1 连续映射
        const groupHeads = container.querySelectorAll(".xlc-dock-group-head");
        groupHeads[0].click();
        const rowsAfterCollapse = container.querySelectorAll(".xlc-dock-row");
        assert.equal(rowsAfterCollapse.length, 2);
        assert.deepEqual(rowsAfterCollapse.map((r) => r.dataset.index), ["0", "1"]);
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

test("P1-R9-COMMON-2b: notifyExternalDataChange 重建刷新增删改后的 / 动态触发器，quickInsertById 展开片段并尊重 code 与 promptVariables", async () => {
    const {DockAndSlashService} = loadSource("src/service/dock-and-slash.ts");
    let currentEntries = [
        {id: "xlc-s1", title: "旧触发器", shortcode: ":old", alias: ""},
    ];
    let cachedIndex = {entries: currentEntries, items: new Map()};
    const mockPlugin = {
        protyleSlash: [],
        state: {
            usage: {},
            favorites: [],
            variableMemory: {},
            insert: {promptVariables: true},
        },
        i18nFn: () => (k) => k,
        notify: () => {},
        persistSoon: () => {},
        recordUsage: () => {},
        receiptText: (m) => m,
        notifyExternalDataChange() {
            void slashSvc.updateProtyleSlash(true);
        },
        service: {touchRecent: () => {}},
        library: {
            getIndex: () => cachedIndex,
            ensureIndex: async () => {
                cachedIndex = {entries: currentEntries, items: new Map()};
                return cachedIndex;
            },
            getItem: async (id) => ({
                ok: true,
                data: id === "xlc-code"
                    ? {id: "xlc-code", itemType: "code", title: "代码模板"}
                    : {id, itemType: "text", title: "片段模板"},
            }),
            getItemKramdown: async (item) => ({
                ok: true,
                data: item.itemType === "code" ? "const x = '{{xlc:ask:foo}}';" : "引用 {{xlc:snippet:sub}}",
            }),
            expandSnippetRefs: async (kd) => kd.replace("{{xlc:snippet:sub}}", "子变量={{xlc:ask:subVar}}"),
        },
        executor: {
            runCalls: [],
            run: async (item, mode, opts) => {
                mockPlugin.executor.runCalls.push({id: item.id, mode, opts});
                return {ok: true, message: "inserted", pendingVerification: []};
            },
        },
    };
    const slashSvc = new DockAndSlashService(mockPlugin);
    await slashSvc.updateProtyleSlash(false);
    assert.ok(mockPlugin.protyleSlash.some((s) => s.id === "xiaolv-common-slash-xlc-s1"));

    // 模拟增删改后 index 失效（getIndex() === null），allowBuild=false 不应清空已有动态触发器
    cachedIndex = null;
    await slashSvc.updateProtyleSlash(false);
    assert.ok(mockPlugin.protyleSlash.some((s) => s.id === "xiaolv-common-slash-xlc-s1"), "allowBuild=false 且无索引时不得清空已有动态触发器");

    // notifyExternalDataChange 传 allowBuild=true 应主动重建索引并更新为新触发器
    currentEntries = [{id: "xlc-s2", title: "新触发器", shortcode: ":new", alias: ""}];
    mockPlugin.notifyExternalDataChange();
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(mockPlugin.protyleSlash.some((s) => s.id === "xiaolv-common-slash-xlc-s2"), "重建后应包含新条目的 / 触发器");

    // quickInsertById: code 条目不弹窗直接插入
    let promptCalls = 0;
    slashSvc.promptVariableFill = async () => { promptCalls++; };
    await slashSvc.quickInsertById("xlc-code");
    assert.equal(promptCalls, 0);
    assert.equal(mockPlugin.executor.runCalls[0].id, "xlc-code");

    // quickInsertById: promptVariables=false 时不弹窗直接插入
    mockPlugin.state.insert.promptVariables = false;
    await slashSvc.quickInsertById("xlc-txt");
    assert.equal(promptCalls, 0);

    // quickInsertById: promptVariables=true 时先 expandSnippetRefs 再识别子片段里的 ask
    mockPlugin.state.insert.promptVariables = true;
    let capturedFields = [];
    slashSvc.promptVariableFill = async (opts) => {
        promptCalls++;
        capturedFields = opts.fields;
    };
    await slashSvc.quickInsertById("xlc-txt");
    assert.equal(promptCalls, 1);
    assert.deepEqual(capturedFields.map((f) => f.name), ["subVar"]);

    // index.ts源码确认 notifyExternalDataChange 调用 updateProtyleSlash(true)
    const indexSrc = fs.readFileSync(path.join(ROOT, "src", "index.ts"), "utf8");
    assert.ok(indexSrc.includes("this.updateProtyleSlash(true)"));
});

test("P1-R9-COMMON-2c: 建库失败回滚删笔记本时同步清理 notebookReceipts，允许同名重试成功", async () => {
    const {LibraryService} = bundle.library;
    let nbSeq = 0;
    let docAttempts = 0;
    const removedIds = [];
    const kernel = {
        request: async (endpoint, payload) => {
            if (endpoint === "createNotebook") {
                nbSeq++;
                return {notebook: {id: `2026112500000${nbSeq}`, name: payload.name}};
            }
            if (endpoint === "createDocWithMd") {
                docAttempts++;
                if (docAttempts === 1) throw new Error("first doc create failed");
                return "20261125120000-doc0002";
            }
            if (endpoint === "removeNotebook") {
                removedIds.push(payload.notebook);
                return null;
            }
            return null;
        },
    };
    const svc = new LibraryService(kernel);
    const first = await svc.createIndependentLibrary("我的常用库", "常用内容库");
    assert.equal(first.ok, false);
    assert.equal(first.compensation, "succeeded");
    assert.deepEqual(removedIds, ["20261125000001"]);

    // 同名重试：必须新建第二个笔记本而非命中已删除的第一个笔记本缓存
    const second = await svc.createIndependentLibrary("我的常用库", "常用内容库");
    assert.equal(second.ok, true, "回滚后同名重试必须成功");
    assert.equal(second.data.notebookId, "20261125000002");
    assert.equal(second.data.docId, "20261125120000-doc0002");
});

test("P1-R9-COMMON-2d: applyOverwriteImport 尊重空串覆盖清除旧分类/别名/URL", async () => {
    const {applyOverwriteImport} = bundle.importer;
    const {LibraryService} = bundle.library;
    const DOC = "20240101120001-hijklmn";
    const B1 = "20240101120000-aaaaaaa";
    let storedAttrs = {
        "custom-xlc-id": "xlc-over000001",
        "custom-xlc-type": "text",
        "custom-xlc-title": "原标题",
        "custom-xlc-alias": "oldalias",
        "custom-xlc-category": "旧分类",
        "custom-xlc-url": "https://old.example.com",
        "custom-xlc-shortcode": ":old",
    };
    const kernel = {
        request: async (endpoint, payload) => {
            if (endpoint === "getChildBlocks") return [{id: B1, type: "p"}];
            if (endpoint === "batchGetBlockAttrs") return {[B1]: {...storedAttrs}};
            if (endpoint === "getBlockAttrs") return {...storedAttrs};
            if (endpoint === "getBlockKramdown") return {id: B1, kramdown: "旧内容"};
            if (endpoint === "updateBlock") return null;
            if (endpoint === "setBlockAttrs") {
                storedAttrs = {...storedAttrs, ...payload.attrs};
                return null;
            }
            return null;
        },
    };
    const lib = new LibraryService(kernel);
    lib.setConfig({configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});

    const ok = await applyOverwriteImport(lib, {
        id: "xlc-over000001",
        itemType: "text",
        title: "新标题",
        alias: "",
        shortcode: "",
        tags: [],
        category: "",
        url: "",
        targetBlockId: "",
        kramdown: "新内容",
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        createdAt: 1,
        updatedAt: 2,
    }, "xlc-over000001");
    assert.equal(ok, true);
    assert.equal(storedAttrs["custom-xlc-alias"], "", "空串 alias 必须覆盖清除旧值");
    assert.equal(storedAttrs["custom-xlc-category"], "", "空串 category 必须覆盖清除旧值");
    assert.equal(storedAttrs["custom-xlc-url"], "", "空串 url 必须覆盖清除旧值");
    assert.equal(storedAttrs["custom-xlc-shortcode"], "");
});

test("P1-R9-COMMON-2e & P2-R9-COMMON: 钉住浮窗 (pinWindow) 下动作菜单/提供方菜单插入后保持存活，且 Alt+E 不吞 Alt+Shift+E", async () => {
    const dialogSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "dialog.ts"), "utf8");
    assert.match(dialogSrc, /\(e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey\) && !e\.shiftKey && \(e\.key === "e" \|\| e\.key === "E"\)/);

    const {doc, win, FakeDialog} = makeFakeDom();
    const origDoc = global.document;
    const origWin = global.window;
    global.document = doc;
    global.window = win;
    try {
        const {CommonSearchDialog} = loadSource("src/ui/dialog.ts", {Dialog: FakeDialog});
        const providerCalls = [];
        const actionCalls = [];
        const editCalls = [];
        const dlg = new CommonSearchDialog({
            t: (k) => k,
            isMobile: () => false,
            search: async () => ({
                entries: [{id: "xlc-item-1", title: "测试条目", itemType: "text", summary: "内容", alias: "", tags: [], category: ""}],
                truncated: false,
                total: 1,
            }),
            searchDocs: async () => [],
            getTags: async () => [],
            getCategories: async () => [],
            preview: async () => "正文内容",
            runAction: async (id, mode) => { actionCalls.push({id, mode}); return {ok: true, message: "ok"}; },
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            insertToDoc: async () => true,
            insertRaw: async () => true,
            copyText: async () => true,
            copyProviderPayload: async (p) => { providerCalls.push({act: "copy", p}); return true; },
            insertProviderPayload: async (p) => { providerCalls.push({act: "insert", p}); return true; },
            providerSearch: async () => [{providerName: "雷切", title: "提供方条目", summary: "载荷", payload: "provider-payload"}],
            openSource: async () => ({ok: true, message: ""}),
            openSetup: () => {},
            editItem: async (id) => { editCalls.push(id); },
            duplicateItem: async () => {},
            deleteItem: async () => {},
            newItem: () => {},
            toggleFavorite: () => false,
            isFavorite: () => false,
            getFilters: () => ({type: "", tag: "", category: ""}),
            setFilters: () => {},
            getLastQuery: () => "",
            setLastQuery: () => {},
            close: () => {},
            promptVariables: () => false,
            getSort: () => "frecency",
            setSort: () => {},
            getUsage: () => ({}),
            isSourceMissing: () => false,
            saveTransformed: async () => {},
            aiSemantic: async () => ({ok: false, message: "disabled"}),
            aiTransform: async () => ({ok: false, message: "disabled"}),
            listCustomTransforms: () => [],
            aiTransformCustom: async () => ({ok: false, message: "disabled"}),
            aiEnabled: () => false,
            hasActiveEditor: () => true,
            notify: () => {},
        });
        dlg.open();
        await new Promise((r) => setTimeout(r, 20));
        dlg.togglePinWindow();

        // 1. Alt+Shift+E 不应触发 editItem（不吞全局快捷键）
        await dlg.onKeydown({
            altKey: true, shiftKey: true, ctrlKey: false, metaKey: false,
            key: "E", target: doc.createElement("div"),
            preventDefault() {}, stopPropagation() {},
        });
        assert.equal(editCalls.length, 0, "Alt+Shift+E 不得触发编辑并销毁弹窗");

        // 2. 通过提供方菜单插入/复制，pinWindow=true 下弹窗保持存活
        const anchor = doc.createElement("div");
        await dlg.showProviderMenu({providerName: "雷切", title: "提供方条目", summary: "载荷", payload: "hello-prov"}, anchor);
        const provItems = dlg.dialog.element.querySelectorAll(".xlc-menu-item");
        assert.equal(provItems.length, 2);
        provItems[0].click();
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(providerCalls.length, 1);
        assert.ok(dlg.dialog && !dlg.dialog.destroyed, "钉住浮窗下提供方插入后弹窗必须存活");

        // 3. 通过条目 ⋯ 动作菜单插入，pinWindow=true 下弹窗保持存活
        await dlg.showActionMenu({id: "xlc-item-1", title: "测试条目", itemType: "text", summary: "内容", alias: "", tags: [], category: ""}, anchor);
        const menuItems = dlg.dialog.element.querySelectorAll(".xlc-menu-item");
        menuItems[0].click();
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(actionCalls.length, 1);
        assert.ok(dlg.dialog && !dlg.dialog.destroyed, "钉住浮窗下动作菜单插入后弹窗必须存活");
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }
});

test("P1-R9-COMMON-3a & 3b & 3c & 3e: i18n dynamicLoadFailed + 设置弹窗 Esc 关闭 + IME/中文文案 + onunload/uninstall/@media print", () => {
    const zh = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "i18n", "en.json"), "utf8"));
    assert.ok(typeof zh.dynamicLoadFailed === "string" && zh.dynamicLoadFailed.length > 0 && zh.dynamicLoadFailed !== "dynamicLoadFailed");
    assert.ok(typeof en.dynamicLoadFailed === "string" && en.dynamicLoadFailed.length > 0 && en.dynamicLoadFailed !== "dynamicLoadFailed");

    const settingsSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.ok(settingsSrc.includes("closedOnEsc: true"));
    assert.equal((settingsSrc.match(/e\.isComposing \|\| e\.keyCode === 229/g) || []).length >= 2, true);
    assert.equal(settingsSrc.includes("AV 数据库块"), false);
    assert.equal(settingsSrc.includes("复制 AV 收集规则说明"), false);
    assert.equal(settingsSrc.includes("(AV 数据库)"), false);

    const scssSrc = fs.readFileSync(path.join(ROOT, "src", "styles", "index.scss"), "utf8");
    assert.match(scssSrc, /@media print\s*\{[\s\S]*\.xlc-dock[\s\S]*\.xlc-quick-popover[\s\S]*display:\s*none !important;/);

    const {doc, win, FakeDialog} = makeFakeDom();
    const origDoc = global.document;
    const origWin = global.window;
    global.document = doc;
    global.window = win;
    try {
        const {openSettingsDialog, closeAllSettingsDialogs} = loadSource("src/ui/settings-dialog.ts", {Dialog: FakeDialog});
        const ctx = {
            t: (k) => zh[k] || k,
            state: {
                favorites: [], recents: [], usage: {}, dailyUsage: {},
                search: {pinyin: true, placeholders: true, fuzzy: true, density: "comfortable", miniMode: false, recentQueries: [], savedDiscoveryViews: []},
                insert: {promptVariables: true, recordUsage: true},
                ai: {enabled: false, shareContent: false, customTransforms: []},
                providers: {},
                uiPrefs: {lastTypeFilter: "", lastTagFilter: "", lastCategoryFilter: ""},
            },
            getConfig: () => null,
            library: {ensureIndex: async () => ({entries: [], items: new Map()}), listNotebooks: async () => ({ok: true, data: []}), searchDocs: async () => ({ok: true, data: []})},
            ai: {},
            registry: {list: () => []},
            notify: () => {},
            applyConfig: () => {},
            persistSoon: () => {},
            exportBundle: async () => "{}",
            importBundleText: async () => ({total: 0, created: 0, skipped: 0, overwritten: 0, renamed: 0, failed: 0, lines: []}),
            importMarkdownItems: async () => ({total: 0, created: 0, skipped: 0, overwritten: 0, renamed: 0, failed: 0, lines: []}),
            fetchAssetBytes: async () => null,
            aiErrorText: () => "",
            applyPinyinAdapter: () => {},
            refreshSearch: () => {},
        };

        openSettingsDialog(ctx);
        const dialogs1 = doc.querySelectorAll(".b3-dialog");
        assert.equal(dialogs1.length, 1);

        // 按 Esc 必须关闭设置弹窗
        win.dispatchEvent({type: "keydown", key: "Escape", preventDefault() {}, stopPropagation() {}});
        assert.equal(doc.querySelectorAll(".b3-dialog").length, 0, "设置弹窗按 Esc 必须关闭");

        // 重新打开后调用 closeAllSettingsDialogs（模拟 onunload 清理）
        openSettingsDialog(ctx);
        assert.equal(doc.querySelectorAll(".b3-dialog").length, 1);
        closeAllSettingsDialogs();
        assert.equal(doc.querySelectorAll(".b3-dialog").length, 0, "closeAllSettingsDialogs 必须销毁遗留设置弹窗");
    } finally {
        global.document = origDoc;
        global.window = origWin;
    }

    const indexSrc = fs.readFileSync(path.join(ROOT, "src", "index.ts"), "utf8");
    assert.ok(indexSrc.includes("closeAllDialogs"), "onunload 必须关闭遗留 Settings / Edit 弹窗");
    assert.match(indexSrc, /async uninstall\(\): Promise<void>\s*\{\s*await this\.onunload\(\);/, "uninstall 必须先执行 onunload 资源清理");
    assert.doesNotMatch(indexSrc, /async uninstall\(\): Promise<void>[\s\S]*?removeData\(STORAGE_KEYS\.(config|state)\)/, "uninstall 严禁静默删除 config.json / state.json（卸载零丢数）");
});

test("P1-R9-COMMON-3d: DataBackupService.restoreData 真正 await 落盘并重建检索索引后返回", async () => {
    const {DataBackupService} = loadSource("src/service/data-backup.ts");
    const events = [];
    const mockPlugin = {
        config: null,
        state: {},
        library: {
            setConfig: () => events.push("setConfig"),
            invalidateIndex: () => events.push("invalidateIndex"),
            ensureIndex: async (age) => {
                await new Promise((r) => setTimeout(r, 10));
                events.push(`ensureIndex:${age}`);
                return {entries: [], items: new Map()};
            },
        },
        storageManager: {
            saveConfig: async () => {
                await new Promise((r) => setTimeout(r, 10));
                events.push("saveConfig");
                return true;
            },
            saveStateNow: async () => {
                await new Promise((r) => setTimeout(r, 10));
                events.push("saveStateNow");
                return true;
            },
            flush: async () => events.push("flush"),
        },
        persistSidecar: () => {},
        invalidatePreviewCache: () => events.push("invalidatePreviewCache"),
        notifyExternalDataChange: () => events.push("notifyExternalDataChange"),
    };
    const svc = new DataBackupService(mockPlugin);
    const ok = await svc.restoreData({
        config: {configVersion: 1, mode: "doc", notebookIds: [], containerDocIds: ["20240101120001-hijklmn"]},
        state: {favorites: ["xlc-1"]},
    });
    assert.equal(ok, true);
    assert.ok(events.includes("saveConfig"));
    assert.ok(events.includes("saveStateNow"));
    assert.ok(events.includes("flush"));
    assert.ok(events.includes("invalidateIndex"));
    assert.ok(events.includes("ensureIndex:0"));
    assert.ok(events.includes("notifyExternalDataChange"));

    // 磁盘写盘失败时必须诚实返回 false
    mockPlugin.storageManager.saveStateNow = async () => false;
    const failed = await svc.restoreData({
        state: {favorites: ["xlc-2"]},
    });
    assert.equal(failed, false);
});

test("P2-R9-COMMON: variable-form LiteralVault 预览对齐 & transfer checksum-mismatch 拦截 & library 空独立库不死锁", async () => {
    // 1. variable-form LiteralVault
    const {renderLivePreviewText} = bundle.variableForm;
    const preview = renderLivePreviewText(
        "标题={{xlc:case|upper|{{xlc:ask:name}}}} | 备注={{xlc:ask:note}}",
        {name: "hello {{xlc:date}}", note: "keep {{cursor}} and {{xlc:date}}"},
        1000,
        new Date("2026-11-25T10:00:00"),
        true,
    );
    assert.equal(preview, "标题=HELLO {{XLC:DATE}} | 备注=keep {{cursor}} and {{xlc:date}}");

    // 2. transfer checksum-mismatch
    const {buildBundle, validateImport} = bundle.transfer;
    const tampered = buildBundle([{
        id: "xlc-p2chk00001", itemType: "text", title: "原标题", alias: "", tags: [], category: "",
        source: {sourceDocId: "", sourceBlockId: "", sourceType: "manual"},
        url: "", targetBlockId: "", createdAt: 1, updatedAt: 1,
    }], new Map([["xlc-p2chk00001", "正文"]]), 1);
    tampered.items[0].title = "被篡改";
    const validation = validateImport(JSON.stringify(tampered));
    assert.equal(validation.ok, false);
    assert.equal(validation.reason, "checksum-mismatch");

    // 3. library 空独立库不缓存 undefined 死锁
    const {LibraryService} = bundle.library;
    let docs = [];
    const lib = new LibraryService({
        request: async (endpoint, payload) => {
            if (endpoint === "listDocsByPath") return {files: docs};
            if (endpoint === "createDocWithMd") return "20261125120000-newdoc1";
            if (endpoint === "appendBlock") return [{doOperations: [{id: "20261125120001-blk1111", action: "insert", parentID: payload.parentID}]}];
            if (endpoint === "setBlockAttrs") return null;
            return null;
        },
    });
    lib.setConfig({configVersion: 1, mode: "notebook", notebookIds: ["20261125000001"], containerDocIds: [], createdDocIds: [], configuredAt: 1});
    const r1 = await lib.createItem({itemType: "text", markdown: "first"});
    assert.equal(r1.ok, false);
    assert.equal(r1.reason, "invalid-input");

    // 一旦笔记本内创建了文档，即使未手动调用 invalidateIndex，再次 createItem 也不得被陈旧 undefined 缓存死锁
    docs = [{id: "20261125120000-newdoc1", name: "常用内容库"}];
    const r2 = await lib.createItem({itemType: "text", markdown: "second"});
    assert.equal(r2.ok, true, "空独立库补建文档后再次写入不得被 undefined 缓存死锁");
});
