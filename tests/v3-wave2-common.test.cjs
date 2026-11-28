"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const esbuild = require("esbuild");

const {
    item,
    docSections,
    clipboardPrivacy,
    clipboardMonitor,
    library,
    search,
    pinyin,
    pinyinTiny,
    expansion,
    inlineExpansion,
    kernelHealth,
    storage,
    commands,
} = require("./.build/entry.cjs");

const ROOT = path.resolve(__dirname, "..");
const DOC = "20261129000100-doclib1";
const H1 = "20261129000101-hd10001";
const H2_A = "20261129000102-hd20001";
const B_A1 = "20261129000103-blk0001";
const B_A2 = "20261129000104-blk0002";
const B_A3 = "20261129000105-blk0003";
const TB = "20261129000106-tbreak1";
const H2_IGN = "20261129000107-hd2ign1";
const B_IGN = "20261129000108-blkign1";
const H2_B = "20261129000109-hd20002";
const B_META = "20261129000110-blkmet1";
const B_B1 = "20261129000111-blk0004";
const B_MGD = "20261129000112-blkmgd1";

function loadDialogModule(doc) {
    class FakeDialog {
        constructor() {
            const el = doc.createElement("div");
            el.className = "b3-dialog";
            const container = doc.createElement("div");
            container.className = "b3-dialog__container";
            const header = doc.createElement("div");
            header.className = "b3-dialog__header";
            const body = doc.createElement("div");
            body.className = "b3-dialog__body";
            container.append(header, body);
            el.appendChild(container);
            doc.body.appendChild(el);
            this.element = el;
            this.destroyed = false;
        }
        destroy() {
            this.destroyed = true;
            this.element.remove();
        }
    }
    const built = esbuild.buildSync({
        entryPoints: [path.join(ROOT, "src/ui/dialog.ts")],
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        target: "node18",
        external: ["siyuan"],
    });
    const code = built.outputFiles[0].text;
    const mod = new Module("dialog-test");
    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        if (request === "siyuan") {
            return {
                Dialog: FakeDialog,
                Menu: class { addItem() {} open() {} },
                getFrontend: () => "mobile",
                getActiveEditor: () => null,
            };
        }
        return origLoad.apply(this, arguments);
    };
    try {
        mod._compile(code, path.join(ROOT, "src/ui/dialog.ts"));
        return mod.exports;
    } finally {
        Module._load = origLoad;
    }
}

function makeMinimalDom(t, isMobileViewport = false) {
    const origDoc = global.document;
    const origWin = global.window;

    function makeEl(tag = "div") {
        const attrs = new Map();
        const listeners = new Map();
        const children = [];
        const cls = new Set();
        let _className = "";
        const matchSingle = (node, sel) => {
            if (!node || typeof node !== "object") return false;
            const mAttr = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
            if (mAttr) {
                const key = mAttr[1].replace(/^data-/, "").replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
                return node.dataset?.[key] === mAttr[2] || node.getAttribute?.(mAttr[1]) === mAttr[2];
            }
            if (sel.startsWith(".")) {
                const parts = sel.slice(1).split(".");
                const nodeCls = String(node.className || "").split(/\s+/);
                return parts.every((p) => nodeCls.includes(p) || node.classList?.contains(p));
            }
            return String(node.tagName || "").toLowerCase() === sel.toLowerCase();
        };
        const el = {
            tagName: tag.toUpperCase(),
            id: "",
            children,
            style: {setProperty() {}, removeProperty() {}},
            dataset: {},
            hidden: false,
            disabled: false,
            value: "",
            type: "",
            placeholder: "",
            title: "",
            isConnected: true,
            textContent: "",
            scrollTop: 0,
            clientHeight: 400,
            scrollHeight: 1200,
            parentElement: null,
            get parentNode() { return el.parentElement; },
            get firstChild() { return children[0] ?? null; },
            get className() { return _className; },
            set className(v) {
                _className = String(v || "");
                cls.clear();
                for (const tk of _className.split(/\s+/).filter(Boolean)) cls.add(tk);
            },
            set innerHTML(_v) { children.length = 0; },
            get innerHTML() { return ""; },
            classList: {
                add: (...xs) => { xs.forEach((x) => cls.add(x)); _className = Array.from(cls).join(" "); },
                remove: (...xs) => { xs.forEach((x) => cls.delete(x)); _className = Array.from(cls).join(" "); },
                toggle: (x, f) => {
                    const on = f === undefined ? !cls.has(x) : Boolean(f);
                    if (on) cls.add(x); else cls.delete(x);
                    _className = Array.from(cls).join(" ");
                    return on;
                },
                contains: (x) => cls.has(x),
            },
            setAttribute(k, v) { if (k === "id") el.id = String(v); attrs.set(k, String(v)); },
            getAttribute(k) { return k === "id" && el.id ? el.id : attrs.get(k) ?? null; },
            removeAttribute(k) { attrs.delete(k); },
            addEventListener(ev, fn) {
                if (!listeners.has(ev)) listeners.set(ev, []);
                listeners.get(ev).push(fn);
            },
            removeEventListener(ev, fn) {
                const arr = listeners.get(ev);
                if (arr) {
                    const idx = arr.indexOf(fn);
                    if (idx >= 0) arr.splice(idx, 1);
                }
            },
            dispatchEvent(ev) {
                ev.target ??= el;
                ev.currentTarget = el;
                for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(ev);
                return true;
            },
            click() { el.dispatchEvent({type: "click", stopPropagation() {}, preventDefault() {}}); },
            focus() { doc.activeElement = el; },
            scrollIntoView() {},
            closest(sel) {
                let cur = el;
                while (cur) {
                    if (matchSingle(cur, sel)) return cur;
                    cur = cur.parentElement;
                }
                return null;
            },
            contains(other) {
                let cur = other;
                while (cur) {
                    if (cur === el) return true;
                    cur = cur.parentElement;
                }
                return false;
            },
            appendChild(ch) {
                if (ch) { ch.parentElement = el; children.push(ch); }
                return ch;
            },
            insertBefore(newNode, refNode) {
                if (!newNode) return newNode;
                newNode.parentElement = el;
                const idx = refNode ? children.indexOf(refNode) : -1;
                if (idx >= 0) children.splice(idx, 0, newNode);
                else children.push(newNode);
                return newNode;
            },
            append(...nodes) { for (const n of nodes) if (n && typeof n === "object") el.appendChild(n); },
            replaceChildren(...nodes) {
                for (const c of children) c.parentElement = null;
                children.length = 0;
                el.append(...nodes);
            },
            remove() {
                if (el.parentElement) {
                    const arr = el.parentElement.children;
                    const i = arr.indexOf(el);
                    if (i >= 0) arr.splice(i, 1);
                    el.parentElement = null;
                }
            },
            querySelector(sel) {
                for (const c of children) {
                    if (matchSingle(c, sel)) return c;
                    const found = c.querySelector?.(sel);
                    if (found) return found;
                }
                return null;
            },
            querySelectorAll(sel) {
                const res = [];
                const walk = (node) => {
                    for (const c of node.children ?? []) {
                        if (matchSingle(c, sel)) res.push(c);
                        walk(c);
                    }
                };
                walk(el);
                return res;
            },
            getBoundingClientRect: () => ({left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400}),
        };
        return el;
    }

    const doc = {
        activeElement: null,
        body: makeEl("body"),
        documentElement: makeEl("html"),
        createElement: (tag) => makeEl(tag),
        createTextNode: (t) => ({nodeType: 3, textContent: String(t), parentElement: null}),
        addEventListener() {},
        removeEventListener() {},
        querySelector: (s) => doc.body.querySelector(s),
        querySelectorAll: (s) => doc.body.querySelectorAll(s),
        getElementById: () => null,
    };
    global.document = doc;
    global.window = {
        innerWidth: isMobileViewport ? 390 : 1440,
        innerHeight: isMobileViewport ? 844 : 900,
        addEventListener() {},
        removeEventListener() {},
        getSelection: () => null,
    };
    t.after(() => {
        global.document = origDoc;
        global.window = origWin;
    });
    return {doc};
}

// ============================================================================
// 1. 指定文档 ## 标题分段自动聚合 + 多行注解修复 + 零回写源文档
// ============================================================================
test("Wave2-1A: ## 标题分段聚合支持多段落/表格/代码块、元信息行、H1 分类继承、#忽略#跳过与零写回", async () => {
    const writes = [];
    const kernel = {
        async request(endpoint, payload = {}) {
            if (endpoint === "setBlockAttrs" || endpoint === "updateBlock" || endpoint === "appendBlock") {
                writes.push({endpoint, payload});
            }
            if (endpoint === "getChildBlocks") {
                return [
                    {id: H1, type: "h", subtype: "h1"},
                    {id: H2_A, type: "h", subtype: "h2"},
                    {id: B_A1, type: "p"},
                    {id: B_A2, type: "t"},
                    {id: B_A3, type: "c", subtype: "ts"},
                    {id: TB, type: "tb"},
                    {id: H2_IGN, type: "h", subtype: "h2"},
                    {id: B_IGN, type: "p"},
                    {id: H2_B, type: "h", subtype: "h2"},
                    {id: B_META, type: "p"},
                    {id: B_B1, type: "p"},
                    {id: B_MGD, type: "p"},
                ];
            }
            if (endpoint === "batchGetBlockAttrs") {
                return {
                    [B_MGD]: {"custom-xlc-id": "xlc-managed0001", "custom-xlc-title": "老纳管条目"},
                };
            }
            if (endpoint === "getBlockKramdown") {
                if (payload.id === B_MGD) return {id: B_MGD, kramdown: "老条目的正文"};
                return {id: payload.id, kramdown: ""};
            }
            if (endpoint === "getBlockKramdowns") {
                return {
                    [H1]: "# 商务话术",
                    [H2_A]: "## 报价单模板 :quote #商务#",
                    [B_A1]: "您好，以下是本次项目报价：",
                    [B_A2]: "| 项目 | 金额 |\n| --- | --- |\n| 定制开发 | 8000 |",
                    [B_A3]: "```ts\nconst fee = 8000;\n```",
                    [TB]: "---",
                    [H2_IGN]: "## 草稿内容 #忽略#",
                    [B_IGN]: "不应进入索引",
                    [H2_B]: "## 售后致谢",
                    [B_META]: "触发词: :thx · 别名: thanks · 分类: 客服/售后 · 标签: #礼貌#",
                    [B_B1]: "感谢您的支持！\n祝商祺。\n@售后 // 售后标准结尾",
                };
            }
            return {};
        },
    };

    const lib = new library.LibraryService(kernel);
    lib.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    const idx = await lib.buildIndex();

    // 绝对零写回源文档
    assert.equal(writes.length, 0, "扫描 ## 标题分段时绝不调用 setBlockAttrs/updateBlock 写回文档");

    // 既有 custom-xlc-id 条目 + 2 条 ## 标题分段条目平滑共存，且 #忽略# 跳过
    assert.equal(idx.entries.length, 3);
    const quoteItem = idx.entries.find((e) => e.title === "报价单模板");
    const thxItem = idx.entries.find((e) => e.title === "售后致谢");
    const mgdItem = idx.entries.find((e) => e.id === "xlc-managed0001");
    assert.ok(quoteItem && thxItem && mgdItem);
    assert.equal(quoteItem.origin, "doc-section");
    assert.equal(quoteItem.shortcode, ":quote");
    assert.equal(quoteItem.category, "商务话术", "应从上方 H1 自动继承分类");
    assert.ok(quoteItem.tags.includes("商务"));
    assert.equal(quoteItem.itemType, "markdown");

    assert.equal(thxItem.shortcode, ":thx");
    assert.equal(thxItem.alias, "thanks");
    assert.equal(thxItem.category, "客服/售后", "显式元信息分类应覆盖继承分类");
    assert.ok(thxItem.tags.includes("礼貌") && thxItem.tags.includes("售后"));

    // 现场读取完整正文（包含多段 + 表格 + 代码块，且剥离纯元信息行和末尾注解）
    const gotQuote = await lib.getItem(quoteItem.id);
    assert.equal(gotQuote.ok, true);
    const kdQuote = await lib.getItemKramdown(gotQuote.data);
    assert.equal(kdQuote.ok, true);
    assert.ok(kdQuote.data.includes("您好，以下是本次项目报价："));
    assert.ok(kdQuote.data.includes("| 定制开发 | 8000 |"));
    assert.ok(kdQuote.data.includes("const fee = 8000;"));

    const gotThx = await lib.getItem(thxItem.id);
    const kdThx = await lib.getItemKramdown(gotThx.data);
    assert.equal(kdThx.ok, true);
    assert.equal(kdThx.data, "感谢您的支持！\n祝商祺。");
});

test("Wave2-1B: item.ts 多行注解解析修复 & 中间行安全保护", () => {
    const multi = item.parseSnippetAnnotations("第一行问候\n第二行正文\n@客服 // 标准结尾");
    assert.equal(multi.cleanText, "第一行问候\n第二行正文");
    assert.ok(multi.tags.includes("客服") && multi.tags.includes("标准结尾"));
    assert.equal(multi.title, "标准结尾");

    // 中间行含 [注释] 不得误删
    const middle = "第一行内容\n第二行内容 [注释]\n第三行内容";
    assert.equal(item.parseSnippetAnnotations(middle).cleanText, middle);
});

// ============================================================================
// 2. 全库 #常用语 / #常用语/分类 标签只读投影
// ============================================================================
test("Wave2-1C: 全库 #常用语/分类 标签只读投影（零写回、跳过库文档、插入剥离标签）", async () => {
    const writes = [];
    const OTHER_DOC = "20261129000200-other01";
    const TAG_BLK_1 = "20261129000201-tagblk1";
    const TAG_BLK_2 = "20261129000202-tagblk2";
    const IN_LIB_BLK = "20261129000203-inlib01";

    const kernel = {
        async request(endpoint, payload = {}) {
            if (endpoint === "setBlockAttrs" || endpoint === "updateBlock" || endpoint === "appendBlock") {
                writes.push({endpoint, payload});
            }
            if (endpoint === "getChildBlocks") return [];
            if (endpoint === "batchGetBlockAttrs") return {};
            if (endpoint === "fullTextSearchBlock") {
                assert.equal(payload.method, 0, "全库标签发现必须走 zero-SQL method=0");
                return {
                    blocks: [
                        {id: TAG_BLK_1, rootID: OTHER_DOC, type: "p", content: "开票抬头：小驴科技 #常用语/财务# #常用#", hPath: "/日常/财务"},
                        {id: TAG_BLK_2, rootID: OTHER_DOC, type: "c", subType: "js", content: "console.log('#常用语#')", hPath: "/日常/代码"},
                        {id: IN_LIB_BLK, rootID: DOC, type: "p", content: "库内自建块 #常用语#", hPath: "/常用库"},
                    ],
                };
            }
            if (endpoint === "getBlockKramdowns") {
                return {
                    [TAG_BLK_1]: "开票抬头：小驴科技 #常用语/财务# #常用#",
                };
            }
            if (endpoint === "getBlockKramdown") {
                return {id: payload.id, kramdown: "开票抬头：小驴科技 #常用语/财务# #常用#"};
            }
            return {};
        },
    };

    const lib = new library.LibraryService(kernel);
    lib.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    const idx = await lib.buildIndex();

    assert.equal(writes.length, 0, "全库 #常用语 投影绝对 100% 只读");
    // 代码块和库文档内的块被排除，仅保留 TAG_BLK_1
    assert.equal(idx.entries.length, 1);
    const proj = idx.entries[0];
    assert.equal(proj.origin, "tag-projection");
    assert.equal(proj.itemType, "blockref");
    assert.equal(proj.category, "财务");
    assert.ok(proj.tags.includes("常用"));
    assert.equal(proj.tags.includes("常用语/财务"), false);

    // 读取正文自动剥离 #常用语/财务# 标签
    const got = await lib.getItem(proj.id);
    assert.equal(got.ok, true);
    const kd = await lib.getItemKramdown(got.data);
    assert.equal(kd.ok, true);
    assert.equal(kd.data, "开票抬头：小驴科技 #常用#");
});

// ============================================================================
// 3. 剪贴板高敏过滤盾 + 暂停记录 15 分钟
// ============================================================================
test("Wave2-2A: 剪贴板高敏过滤盾拦截 API Key/银行卡/身份证/6位验证码/私钥，并支持暂停15分钟", () => {
    const fakeSk = "sk-" + "proj1234567890abcdef123456";
    const fakeGhp = "ghp_" + "AbCdEfGhIjKlMnOpQrStUvWxYz123456";
    const fakeBearer = "Bearer " + "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig";
    const fakePriv = "-----BEGIN RSA " + "PRIVATE " + "KEY-----\nMIIE...\n-----END RSA " + "PRIVATE " + "KEY-----";
    const fakeCard = "6222 0210 0112 3456 789"; // 19位？用真实通过 Luhn 的 16 位测试卡号 4111111111111111
    const luhnValidCard = "4111 1111 1111 1111";
    const fakeId = "110101199001011234";

    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(fakeSk).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(fakeGhp).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(fakeBearer).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(fakePriv).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(luhnValidCard).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent(fakeId).sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent("482910").sensitive, true);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent("【小驴云】您的验证码是 739204，5分钟内有效").sensitive, true);

    // 正常文本放行
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent("您好，请问下午两点开会方便吗？").sensitive, false);
    assert.equal(clipboardPrivacy.detectSensitiveClipboardContent("订单编号 202611290001").sensitive, false);

    let history = [];
    let blockedCount = 0;
    const monitor = new clipboardMonitor.ClipboardMonitor({
        isEnabled: () => true,
        getHistory: () => history,
        setHistory: (h) => { history = h; },
        getLimit: () => 20,
        persistSoon: () => {},
        onSensitiveBlocked: () => { blockedCount++; },
    });

    assert.equal(monitor.recordClipboard(fakeSk), false);
    assert.equal(monitor.recordClipboard(fakeGhp), false);
    assert.equal(monitor.recordClipboard(luhnValidCard), false);
    assert.equal(monitor.recordClipboard(fakeId), false);
    assert.equal(monitor.recordClipboard("839201"), false);
    assert.equal(monitor.recordClipboard(fakePriv), false);
    assert.equal(blockedCount, 6);
    assert.equal(history.length, 0);

    assert.equal(monitor.recordClipboard("正常商务问候语"), true);
    assert.equal(history.length, 1);

    // 暂停 15 分钟开关
    monitor.pauseRecording(15 * 60 * 1000);
    assert.equal(monitor.isPaused(), true);
    assert.ok(monitor.getPausedRemainingMs() > 14 * 60 * 1000);
    assert.equal(monitor.recordClipboard("暂停期间复制的文本"), false);
    assert.equal(history.length, 1);

    monitor.resumeRecording();
    assert.equal(monitor.isPaused(), false);
    assert.equal(monitor.recordClipboard("恢复后复制的文本"), true);
    assert.equal(history.length, 2);
    monitor.dispose();
});

// ============================================================================
// 4. prefetchSourceHealth 幂等不风暴
// ============================================================================
test("Wave2-2B: prefetchSourceHealth 仅在 missingSources 集合真正变化时才通知刷新", async () => {
    let notified = 0;
    let missingSet = new Set(["20261129000301-miss001"]);
    const mockPlugin = {
        lastHealthPrefetch: 0,
        missingSources: new Set(),
        kernelClient: {
            async request() {
                return {
                    "20261129000301-miss001": !missingSet.has("20261129000301-miss001"),
                    "20261129000302-ok00001": true,
                };
            },
        },
        notifyExternalDataChange() { notified++; },
        i18nFn: () => (k) => k,
        notify() {},
    };
    const entries = [{
        id: "xlc-1",
        blockId: B_A1,
        libraryDocId: DOC,
        itemType: "text",
        title: "t",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        createdAt: 1,
        updatedAt: 1,
        sourceBlockId: "20261129000301-miss001",
        sourceDocId: "20261129000302-ok00001",
    }];

    // 第 1 次：空 -> {miss001}，集合变化，触发通知 1 次
    await kernelHealth.prefetchSourceHealth(mockPlugin, entries);
    assert.equal(notified, 1);

    // 模拟 5 秒窗口过期，但缺失集合完全一致：严禁再触发通知！
    mockPlugin.lastHealthPrefetch = Date.now() - 6000;
    await kernelHealth.prefetchSourceHealth(mockPlugin, entries);
    assert.equal(notified, 1, "missingSources 未变化时不得触发 notifyExternalDataChange 风暴");

    // 模拟恢复存在：集合变化，触发通知 1 次
    missingSet = new Set();
    mockPlugin.lastHealthPrefetch = Date.now() - 6000;
    await kernelHealth.prefetchSourceHealth(mockPlugin, entries);
    assert.equal(notified, 2);
});

// ============================================================================
// 5. 拼音预缓存零重复算拼音
// ============================================================================
test("Wave2-2C: 检索期间对已注解/已缓存条目不再重复调用 adapter.annotate", () => {
    let annotateCalls = 0;
    const baseAdapter = pinyinTiny.createTinyPinyinAdapter();
    const spyAdapter = {
        capabilities: baseAdapter.capabilities,
        expand: baseAdapter.expand.bind(baseAdapter),
        annotate(input) {
            annotateCalls++;
            return baseAdapter.annotate(input);
        },
    };
    const prevAdapter = pinyin.getPinyinAdapter();
    pinyin.setPinyinAdapter(spyAdapter);
    try {
        const entry = {
            id: "xlc-py000001",
            blockId: B_A1,
            libraryDocId: DOC,
            itemType: "text",
            title: "常用财务报销",
            alias: "报销单",
            tags: ["财务"],
            category: "办公",
            summary: "报销流程说明",
            createdAt: 1,
            updatedAt: 1,
            py: "changyongcaiwubaoxiao baoxiaodan",
            pyi: "cycwbd bxd",
            titlePy: "changyongcaiwubaoxiao",
            titlePyi: "cycwbd",
            aliasPy: "baoxiaodan",
            aliasPyi: "bxd",
        };
        const ctx = {favorites: new Set(), recents: new Map(), now: Date.now()};
        for (const q of ["b", "bx", "bxd", "baoxiao", "cy"]) {
            const res = search.searchEntries([entry], {text: q}, ctx);
            assert.equal(res.length, 1);
        }
        assert.equal(annotateCalls, 0, "预填了 titlePy/aliasPy 后 5 次击键应 0 次调用 annotate");

        // 即使输入未预填拼音的条目，WeakMap 也应保证多次击键最多仅注解 1 次/字段
        const rawEntry = {
            id: "xlc-py000002",
            blockId: B_A2,
            libraryDocId: DOC,
            itemType: "text",
            title: "开票资料",
            alias: "发票",
            tags: [],
            category: "",
            summary: "",
            createdAt: 1,
            updatedAt: 1,
        };
        search.searchEntries([rawEntry], {text: "f"}, ctx);
        const afterFirst = annotateCalls;
        search.searchEntries([rawEntry], {text: "fp"}, ctx);
        search.searchEntries([rawEntry], {text: "kp"}, ctx);
        assert.equal(annotateCalls, afterFirst, "WeakMap 缓存后后续击键不得重复 annotate");
    } finally {
        pinyin.setPinyinAdapter(prevAdapter);
    }
});

// ============================================================================
// 6. 手机端破除 50 条截断 + 编辑直插 + 断链智能重连 + Top-5 真 0ms 瞬拷
// ============================================================================
test("Wave2-2D & 3B: 手机端分页加载全库(>50条)、编辑态直接插入与 Top-5 真 0ms 瞬拷", async (t) => {
    const {doc} = makeMinimalDom(t, true);
    const {CommonSearchDialog} = loadDialogModule(doc);
    const entries = Array.from({length: 65}, (_, i) => ({
        id: `xlc-mob${String(i).padStart(7, "0")}`,
        blockId: `202611290004${String(i).padStart(2, "0")}-aaaaaaa`,
        libraryDocId: DOC,
        itemType: "text",
        title: `手机条目 ${i + 1}`,
        alias: "",
        tags: [],
        category: "常用",
        summary: `内容 ${i + 1}`,
        instantText: `瞬拷正文 ${i + 1}`,
        varCount: 0,
        createdAt: 1000 + i,
        updatedAt: 1000 + i,
    }));

    let previewCalls = 0;
    const copied = [];
    const dlg = new CommonSearchDialog({
        t: (k) => k,
        search: async () => ({entries, truncated: false, total: entries.length}),
        preview: async () => { previewCalls++; return "异步拉取正文"; },
        getCategories: async () => ["常用"],
        getTags: async () => [],
        getUsage: () => ({}),
        runAction: async () => ({ok: true}),
        runActionWithFills: async () => ({ok: true}),
        insertToDoc: async () => ({ok: true}),
        openSource: async () => true,
        editItem: async () => {},
        deleteItem: async () => {},
        toggleFavorite: () => true,
        isFavorite: () => false,
        getFilters: () => ({type: "", tag: "", category: ""}),
        setFilters: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => "manual",
        setSort: () => {},
        promptVariables: () => true,
        newItem: () => {},
        insertRaw: async () => true,
        copyText: async (txt) => { copied.push(txt); return true; },
        insertProviderPayload: async () => true,
        copyProviderPayload: async (txt) => { copied.push(txt); return true; },
        providerSearch: async () => [],
        openSetup: () => {},
        close: () => {},
        isMobile: () => true,
        hasActiveEditor: () => true,
        hasInsertTarget: () => true,
        aiEnabled: () => false,
        aiSemantic: async () => ({ok: false, message: "off"}),
        aiTransform: async () => ({ok: false, message: "off"}),
        aiTransformCustom: async () => ({ok: false, message: "off"}),
        listCustomTransforms: () => [],
        isSourceMissing: () => false,
    });
    dlg.open();
    await new Promise((r) => setTimeout(r, 40));

    // 1. 手机端编辑态主按钮显示「quickInsertSelected」而非强制复制
    const mobileFoot = dlg.dialog.element.querySelector(".xlc-mobile-foot");
    const mobileInsertBtn = mobileFoot?.querySelector(".xlc-btn-primary");
    assert.ok(mobileInsertBtn);
    assert.equal(mobileInsertBtn.textContent, "quickInsertSelected");

    // 2. 分页加载：初始 50 条 + 点击加载更多展示全部 65 条
    assert.equal(dlg.dialog.element.querySelectorAll(".xlc-row").length, 50);
    const loadMoreBtn = dlg.dialog.element.querySelector('[data-xlc-control="search.mobile.load-more"]');
    assert.ok(loadMoreBtn, "超过 50 条时应显示继续加载更多按钮");
    loadMoreBtn.click();
    assert.equal(dlg.dialog.element.querySelectorAll(".xlc-row").length, 65);

    // 3. Top-5 芯片点击真 0ms 瞬拷：跳过 preview() / getBlockKramdown，直写 instantText
    previewCalls = 0;
    const firstChip = dlg.dialog.element.querySelector(".xlc-top-chip");
    assert.ok(firstChip);
    firstChip.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(copied[0], "瞬拷正文 65", "Top-5 无变量条目应 0ms 瞬拷预缓存纯文本");
    assert.equal(previewCalls, 0, "0ms 瞬拷不应再次发起 preview 网络往返");

    dlg.destroy();
});

test("Wave2-2D-exec: ActionExecutor 在手机端存在已校验编辑器目标时执行直接插入而非降级复制", async () => {
    const target = {editor: {}, handle: {id: "mobile-tracked"}, docId: DOC};
    let inserted = "";
    const lib = new library.LibraryService({
        async request(endpoint, payload = {}) {
            if (endpoint === "getBlockKramdown") return {id: payload.id, kramdown: "手机直插正文"};
            if (endpoint === "getChildBlocks") return [{id: B_A1, type: "p"}];
            return {};
        },
    });
    lib.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    const host = {
        isMobile: () => true,
        hasActiveEditor: () => true,
        canInsertAtTarget: (t) => t === target,
        insertMarkdown: (md) => { inserted = md; return true; },
        writeClipboard: async () => true,
        openDoc: () => true,
        openAsset: () => true,
        openExternal: () => true,
        currentDocId: () => DOC,
    };
    const executor = new commands.ActionExecutor(lib, host, () => {});
    const receipt = await executor.run({
        id: "xlc-mobexec0001",
        blockId: B_A1,
        libraryDocId: DOC,
        itemType: "text",
        title: "手机直插",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        varCount: 0,
        source: {sourceDocId: DOC, sourceBlockId: "", sourceType: "manual"},
        url: "",
        targetBlockId: "",
        createdAt: 0,
        updatedAt: 0,
        droppedFields: [],
    }, "insert", {editorTarget: target});
    assert.equal(receipt.ok, true);
    assert.equal(receipt.downgraded, false);
    assert.equal(receipt.message, "inserted");
    assert.equal(inserted, "手机直插正文");
});

test("Wave2-2E: 断链块智能重连 findRelinkCandidates + relinkSource 同步更新 ATTR.target", async () => {
    const NEW_DOC = "20261129000500-newdoc1";
    const NEW_BLK = "20261129000501-newblk1";
    const setAttrsCalls = [];
    const kernel = {
        async request(endpoint, payload = {}) {
            if (endpoint === "getChildBlocks") return [{id: B_MGD, type: "p"}];
            if (endpoint === "batchGetBlockAttrs") {
                return {
                    [B_MGD]: {
                        "custom-xlc-id": "xlc-broken0001",
                        "custom-xlc-type": "blockref",
                        "custom-xlc-title": "发票邮寄地址",
                        "custom-xlc-target": "20261129000000-gone001",
                        "custom-xlc-src-doc": DOC,
                        "custom-xlc-src-block": "20261129000000-gone001",
                    },
                };
            }
            if (endpoint === "getBlockAttrs") {
                return {
                    "custom-xlc-id": "xlc-broken0001",
                    "custom-xlc-type": "blockref",
                    "custom-xlc-title": "发票邮寄地址",
                    "custom-xlc-target": "20261129000000-gone001",
                };
            }
            if (endpoint === "getBlockKramdown") return {id: B_MGD, kramdown: "((20261129000000-gone001 '发票'))"};
            if (endpoint === "fullTextSearchBlock") {
                return {
                    blocks: [
                        {id: NEW_BLK, rootID: NEW_DOC, type: "p", content: "<mark>发票邮寄地址</mark>：北京市朝阳区", hPath: "/行政/财务"},
                    ],
                };
            }
            if (endpoint === "setBlockAttrs") {
                setAttrsCalls.push(payload);
                return null;
            }
            return {};
        },
    };
    const lib = new library.LibraryService(kernel);
    lib.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC], createdDocIds: [], configuredAt: 1});
    await lib.buildIndex();

    const candsRes = await lib.findRelinkCandidates({id: "xlc-broken0001", title: "发票邮寄地址"});
    assert.equal(candsRes.ok, true);
    assert.equal(candsRes.data.length, 1);
    assert.equal(candsRes.data[0].blockId, NEW_BLK);

    const relinkRes = await lib.relinkSource("xlc-broken0001", {sourceDocId: NEW_DOC, sourceBlockId: NEW_BLK});
    assert.equal(relinkRes.ok, true);
    assert.equal(setAttrsCalls.length, 1);
    assert.equal(setAttrsCalls[0].attrs["custom-xlc-target"], NEW_BLK);
    assert.equal(setAttrsCalls[0].attrs["custom-xlc-src-block"], NEW_BLK);
});

// ============================================================================
// 7. 可选 Protyle 行内 :简码 展开 + IME 防误触 + 代码/公式禁触 + 拆包检查
// ============================================================================
test("Wave2-3A & 3C: 低频文本工具异步分包存在、IME 组合态让路与代码/公式上下文禁触", () => {
    // 1. 构建分包产物核验
    const toolsChunkPath = path.join(ROOT, "dist", "variable-format-tools.js");
    const varFormChunkPath = path.join(ROOT, "dist", "variable-form.js");
    assert.ok(fs.existsSync(toolsChunkPath), "dist/variable-format-tools.js 异步 chunk 必须已拆分生成");
    assert.ok(fs.statSync(varFormChunkPath).size < 45 * 1024, "拆包后 variable-form.js 体积应显著收窄 (<45KB)");

    // 2. 存储默认关闭 inlineShortcodeExpand
    const defaultState = storage.normalizeState(null);
    assert.equal(defaultState.search.inlineShortcodeExpand, false);

    // 3. IME 组合态守卫
    assert.equal(expansion.isImeComposingEvent({isComposing: true, keyCode: 32}), true);
    assert.equal(expansion.isImeComposingEvent({isComposing: false, keyCode: 229}), true);
    assert.equal(expansion.isImeComposingEvent({isComposing: false, keyCode: 32}), false);

    // 4. 代码块/数学公式/行内代码/URL 边界防误触
    const dict = [
        {trigger: ":sjh", item: {id: "xlc-1", title: "手机号"}},
        {trigger: ":mail", item: {id: "xlc-2", title: "邮箱"}},
    ];
    assert.equal(expansion.matchInlineShortcodeAtCaret("联系方式 :sjh", dict)?.item.id, "xlc-1");
    assert.equal(expansion.matchInlineShortcodeAtCaret("https://example.com:sjh", dict), null, "URL 中不得误触发简码");
    assert.equal(expansion.matchInlineShortcodeAtCaret("行内代码 `:sjh", dict), null, "未闭合行内代码内禁触");
    assert.equal(expansion.matchInlineShortcodeAtCaret("公式 $:sjh", dict), null, "未闭合行内数学公式内禁触");

    const fakeCodeTarget = {
        tagName: "DIV",
        closest: (sel) => (sel.includes("NodeCodeBlock") ? {} : null),
    };
    assert.equal(expansion.isInsideRestrictedEditorContext(fakeCodeTarget), true);

    const fakeMathTarget = {
        tagName: "SPAN",
        closest: (sel) => (sel.includes("inline-math") ? {} : null),
    };
    assert.equal(expansion.isInsideRestrictedEditorContext(fakeMathTarget), true);

    const fakeProtyleTarget = {
        tagName: "DIV",
        closest: (sel) => (sel.includes(".protyle-wysiwyg") ? {} : null),
    };
    assert.equal(expansion.isInsideRestrictedEditorContext(fakeProtyleTarget), false);
});
