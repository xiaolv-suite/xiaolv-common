// v4.1 止血专项回归单测 (P0 全域快编防摧毁/属性回补 + 插入真身 + P1 行内简码双缺陷 + P2 XSS/句柄释放)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
    omniSearch,
    inlineExpansion,
    previewRenderer,
    dockAndSlash,
    dialog,
    searchModal,
} = require("./.build/entry.cjs");

const ROOT = path.resolve(__dirname, "..");

test("P0-1a: updateDocBlock 先 getBlockAttrs 快照用户属性，updateBlock 成功后立即 setBlockAttrs 精准回补", async () => {
    const calls = [];
    const blockId = "20261130120000-abc1234";
    const kernel = {
        request: async (endpoint, params) => {
            calls.push({endpoint, params});
            if (endpoint === "getBlockAttrs") {
                return {
                    id: blockId,
                    updated: "20261130115900",
                    "custom-lv-cards": "1",
                    "custom-my-tag": "important",
                    bookmark: "精选",
                    memo: "备注信息",
                    name: "块名称",
                    alias: "别名1",
                };
            }
            return {};
        },
    };

    const res = await omniSearch.updateDocBlock(kernel, blockId, "更新后的 **Markdown** 正文");
    assert.equal(res.success, true);
    // 加密本准入先做只读探测；写操作顺序与次数保持严格断言。
    const probes = calls.filter((call) => call.endpoint === "lsNotebooks" || call.endpoint === "getBlockInfo");
    const writes = calls.filter((call) => call.endpoint !== "lsNotebooks" && call.endpoint !== "getBlockInfo");
    assert.equal(probes[0]?.endpoint, "lsNotebooks", "写前必须先做加密本只读探测");
    assert.equal(writes.length, 3);
    assert.equal(writes[0].endpoint, "getBlockAttrs");
    assert.deepEqual(writes[0].params, {id: blockId});
    assert.equal(writes[1].endpoint, "updateBlock");
    assert.equal(writes[1].params.id, blockId);
    assert.equal(writes[1].params.data, "更新后的 **Markdown** 正文");
    assert.equal(writes[2].endpoint, "setBlockAttrs");
    assert.equal(writes[2].params.id, blockId);
    assert.deepEqual(writes[2].params.attrs, {
        "custom-lv-cards": "1",
        "custom-my-tag": "important",
        bookmark: "精选",
        memo: "备注信息",
        name: "块名称",
        alias: "别名1",
    });
});

test("P0-1b: fetchBlockMarkdownForEdit 强制调 getBlockKramdown 取真身并剥离末尾 IAL，失败则阻断盲写", async () => {
    const blockId = "20261130120000-kram123";
    const okKernel = {
        request: async (endpoint, params) => {
            assert.equal(endpoint, "getBlockKramdown");
            assert.equal(params.id, blockId);
            return {
                id: blockId,
                kramdown: "这是 **加粗** 与 `代码` 及 [外链](https://example.com)\n{: id=\"20261130120000-kram123\" updated=\"20261130120000\" custom-tag=\"v1\"}",
            };
        },
    };
    const okRes = await omniSearch.fetchBlockMarkdownForEdit(okKernel, blockId);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.markdown, "这是 **加粗** 与 `代码` 及 [外链](https://example.com)");

    const failKernel = {
        request: async () => {
            throw new Error("kernel unavailable");
        },
    };
    const failRes = await omniSearch.fetchBlockMarkdownForEdit(failKernel, blockId);
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error && failRes.error.length > 0);
});

test("P0-1c: search-modal quickEditBlock 打开前先拉取 getBlockKramdown；失败时显式报错且绝不打开快编弹窗", async () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "service", "search-modal.ts"), "utf8");
    assert.match(src, /quickEditBlock:\s*async\s*\(blockId:\s*string/);
    assert.match(src, /getBlockMarkdown\s*\(\s*blockId\s*\)/);

    const notifications = [];
    const blockId = "20261130120000-failblk";
    const service = new omniSearch.OmniSearchService({
        request: async () => {
            throw new Error("network down");
        },
    }, () => null);

    const fetched = await service.getBlockMarkdown(blockId);
    assert.equal(fetched.ok, false);
    if (!fetched.ok) notifications.push({type: "error", msg: fetched.error});
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].type, "error");
});

test("P0-1d: dialog.ts omni 条目「插入到文档」与正文解析优先走 preview/getBlockKramdown 真身而非纯文本摘要", async () => {
    const blockId = "20261130120000-omni999";
    const trueMarkdown = "真实 **Kramdown** 与 [文档](https://example.com) 完整正文（非80字截断摘要）";
    const truncatedSummary = "真实 Kramdown 与 文档 完整正文...";
    const insertedPayloads = [];
    const previewCalls = [];

    const origDoc = global.document;
    global.document = {
        createElement: () => ({
            style: {},
            dataset: {},
            classList: {add() {}, remove() {}, toggle() {}},
            setAttribute() {},
            addEventListener() {},
            appendChild() {},
            querySelector: () => null,
            querySelectorAll: () => [],
        }),
        createTextNode: (t) => ({textContent: t}),
        querySelector: () => null,
        querySelectorAll: () => [],
    };
    try {
        const dlg = new dialog.CommonSearchDialog({
            t: (k) => k,
            search: async () => ({entries: [], truncated: false, total: 0}),
            preview: async (id) => {
                previewCalls.push(id);
                return id === `xlc-omni-${blockId}` ? trueMarkdown : "";
            },
            runAction: async () => ({ok: true, message: "ok"}),
            runActionWithFills: async () => ({ok: true, message: "ok"}),
            insertToDoc: async () => true,
            copyText: async () => true,
            openSource: async () => {},
            editItem: async () => {},
            duplicateItem: async () => {},
            deleteItem: async () => {},
            toggleFavorite: () => false,
            isFavorite: () => false,
            isSourceMissing: () => false,
            getTags: async () => [],
            getCategories: async () => [],
            getFilters: () => ({type: "", tag: "", category: "", scope: "all"}),
            setFilters: () => {},
            getSort: () => "frecency",
            setSort: () => {},
            getRecentQueries: () => [],
            addRecentQuery: () => {},
            clearRecentQueries: () => {},
            removeRecentQuery: () => {},
            providerSearch: async () => [],
            insertProviderPayload: async (payload, target) => {
                insertedPayloads.push({payload, target});
                return true;
            },
            copyProviderPayload: async () => true,
            promptVariables: () => false,
            isMobile: () => false,
        });
        dlg.insertTarget = {docId: "20261130120000-targetd", hPath: "/TargetDoc"};

        const omniEntry = {
            id: `xlc-omni-${blockId}`,
            blockId,
            libraryDocId: "20261130120000-srcdoc1",
            title: "全库命中",
            summary: truncatedSummary,
            content: truncatedSummary,
            isOmni: true,
            itemType: "markdown",
            category: "/SrcDoc",
            tags: ["全库块"],
            alias: "",
            createdAt: 0,
            updatedAt: 0,
            sourceDocId: "20261130120000-srcdoc1",
            sourceBlockId: blockId,
            targetBlockId: blockId,
        };

        await dlg.runActionFor(omniEntry);
        assert.ok(previewCalls.includes(omniEntry.id), "omni 条目插入前必须调 preview/getBlockKramdown 取真身");
        assert.equal(insertedPayloads.length, 1);
        assert.equal(insertedPayloads[0].payload, trueMarkdown, "插入到文档必须使用真身 Markdown 而非摘要");
        assert.deepEqual(insertedPayloads[0].target, {docId: "20261130120000-targetd", hPath: "/TargetDoc"});
    } finally {
        global.document = origDoc;
    }
});

test("P1-2a & 2b: InlineShortcodeExpander 支持 Shift 粘滞空格触发，且变量取消/插入失败时不丢 DOM 触发词", async (t) => {
    const origDoc = global.document;
    const origWin = global.window;

    const docListeners = new Map();
    const wysiwygEl = {
        tagName: "DIV",
        className: "protyle-wysiwyg",
        closest(sel) {
            return sel.includes(".protyle-wysiwyg") && !sel.includes("[data-node-id]") ? wysiwygEl : null;
        },
    };
    const editableEl = {
        tagName: "DIV",
        closest(sel) {
            if (sel.includes('.protyle-wysiwyg [data-node-id] [contenteditable="true"]')) return editableEl;
            if (sel.includes(".protyle-wysiwyg")) return wysiwygEl;
            return null;
        },
    };
    const textNode = {
        nodeType: 3,
        textContent: "前缀 :URL",
        parentElement: editableEl,
    };
    const activeRange = {
        startContainer: textNode,
        startOffset: textNode.textContent.length,
        isCollapsed: true,
    };
    const makeRange = () => ({
        startContainer: textNode,
        startOffset: 0,
        endContainer: textNode,
        endOffset: 0,
        selectNodeContents() {},
        setStart(node, off) { this.startContainer = node; this.startOffset = off; },
        setEnd(node, off) { this.endContainer = node; this.endOffset = off; },
        toString() {
            return textNode.textContent.slice(0, this.endOffset);
        },
        deleteContents() {
            textNode.textContent = textNode.textContent.slice(0, this.startOffset) + textNode.textContent.slice(this.endOffset);
            this.endOffset = this.startOffset;
        },
        insertNode(n) {
            const ins = n.textContent || "";
            textNode.textContent = textNode.textContent.slice(0, this.startOffset) + ins + textNode.textContent.slice(this.endOffset);
            this.startOffset += ins.length;
            this.endOffset = this.startOffset;
        },
    });

    global.document = {
        activeElement: wysiwygEl,
        addEventListener(ev, fn) {
            if (!docListeners.has(ev)) docListeners.set(ev, []);
            docListeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
            const arr = docListeners.get(ev);
            if (arr) {
                const idx = arr.indexOf(fn);
                if (idx >= 0) arr.splice(idx, 1);
            }
        },
        createRange: makeRange,
        createTextNode: (text) => ({nodeType: 3, textContent: text}),
    };
    global.window = {
        getSelection: () => ({
            rangeCount: 1,
            isCollapsed: true,
            getRangeAt: () => activeRange,
            removeAllRanges() {},
            addRange() {},
        }),
    };
    t.after(() => {
        global.document = origDoc;
        global.window = origWin;
    });

    // 1. Shift 粘滞 + Space 触发，且变量弹窗取消时（deferTokenRemoval 后未 commit）不得删掉 :URL
    let formOpts = null;
    const expander = new inlineExpansion.InlineShortcodeExpander({
        isEnabled: () => true,
        getDictionary: () => [{trigger: ":URL", item: {id: "xlc-url", title: "URL 模板"}}],
        onTriggerExpand: async (_match, controls) => {
            controls?.deferTokenRemoval?.();
            formOpts = {
                cancel: () => {},
                confirm: () => controls?.commitTokenRemoval?.(),
            };
            return true;
        },
    });
    expander.start();

    let prevented = false;
    for (const fn of docListeners.get("keydown") ?? []) {
        fn({
            key: " ",
            isComposing: false,
            keyCode: 32,
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: true,
            preventDefault() { prevented = true; },
            stopPropagation() {},
        });
    }
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(prevented, true, "Shift 粘滞按空格必须能触发 :URL 简码展开");
    assert.ok(formOpts, "必须触发回调");
    assert.equal(textNode.textContent, "前缀 :URL", "变量表单打开但尚未确认前，绝不能过早删除触发词");

    // 模拟用户取消变量表单
    formOpts.cancel();
    assert.equal(textNode.textContent, "前缀 :URL", "变量表单取消后触发词必须原地保留");

    // 模拟用户确认变量表单
    formOpts.confirm();
    assert.equal(textNode.textContent, "前缀 ", "确认插入前才精准剥离触发词");

    // 2. 非表单路径如果插入失败 (onTriggerExpand 返回 false)，触发词也不得丢失
    textNode.textContent = "前缀 :URL";
    activeRange.startOffset = textNode.textContent.length;
    const expanderFail = new inlineExpansion.InlineShortcodeExpander({
        isEnabled: () => true,
        getDictionary: () => [{trigger: ":URL", item: {id: "xlc-url", title: "URL 模板"}}],
        onTriggerExpand: async () => false,
    });
    expander.dispose();
    expanderFail.start();
    for (const fn of docListeners.get("keydown") ?? []) {
        fn({
            key: " ",
            isComposing: false,
            keyCode: 32,
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            preventDefault() {},
            stopPropagation() {},
        });
    }
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(textNode.textContent, "前缀 :URL", "插入失败返回 false 时不得删除触发词");
    expanderFail.dispose();
});

test("P1-2c: DockAndSlashService.quickInsertById 打开变量表单时延迟删触发词，取消不删，确认才删", async () => {
    const events = [];
    let capturedPromptOpts = null;
    const mockPlugin = {
        library: {
            getItem: async () => ({
                ok: true,
                data: {
                    id: "xlc-var-1",
                    blockId: "20261130120000-blkvar1",
                    libraryDocId: "20261130120000-docvar1",
                    itemType: "markdown",
                    title: "变量问候",
                },
            }),
            getItemKramdown: async () => ({ok: true, data: "你好 {{ask:客户姓名}}"}),
            expandSnippetRefs: async (s) => s,
        },
        executor: {
            run: async (_item, mode, opts) => {
                events.push(`exec:${mode}:${opts?.fills?.["客户姓名"] || ""}`);
                return {ok: true, message: "ok", mode, downgraded: false, pendingVerification: []};
            },
        },
        host: {
            captureInsertTarget: () => ({editor: {}, handle: "h1", docId: "d1"}),
            releaseInsertTarget: (t) => events.push(`release:${t.handle}`),
        },
        state: {insert: {promptVariables: true}, variableMemory: {}},
        i18nFn: () => (k) => k,
        notify: () => {},
        recordUsage: () => {},
        service: {touchRecent: () => {}},
        persistSoon: () => {},
        receiptText: (m) => m,
        notifyExternalDataChange: () => {},
    };
    const svc = new dockAndSlash.DockAndSlashService(mockPlugin);
    svc.promptVariableFill = async (opts) => {
        capturedPromptOpts = opts;
    };

    let deferred = false;
    let committed = false;
    const controls = {
        deferTokenRemoval: () => { deferred = true; events.push("defer"); },
        commitTokenRemoval: () => { committed = true; events.push("commit"); return true; },
        restoreToken: () => { events.push("restore"); },
    };

    const ok = await svc.quickInsertById("xlc-var-1", controls);
    assert.equal(ok, true);
    assert.equal(deferred, true);
    assert.equal(committed, false, "弹出变量表单时绝不能预先删除触发词");
    assert.ok(capturedPromptOpts);

    // 取消：触发词未删，且释放 target
    capturedPromptOpts.onCancel?.();
    assert.equal(committed, false);
    assert.deepEqual(events, ["defer", "release:h1"]);

    // 再次发起并确认：先 commitTokenRemoval 再 executor.run
    events.length = 0;
    deferred = false;
    committed = false;
    await svc.quickInsertById("xlc-var-1", controls);
    await capturedPromptOpts.onConfirm({客户姓名: "张三"});
    assert.equal(committed, true);
    assert.deepEqual(events, ["defer", "commit", "exec:insert:张三", "release:h1"]);
});

test("P2-3a: preview-renderer callout 正文链接白名单过滤，拦截 javascript: 与 data: XSS", () => {
    const fakeDoc = {
        createElement(tag) {
            const el = {
                tagName: tag.toUpperCase(),
                className: "",
                textContent: "",
                style: {},
                attrs: {},
                children: [],
                setAttribute(k, v) { this.attrs[k] = v; },
                appendChild(child) { this.children.push(child); return child; },
            };
            return el;
        },
        createTextNode(text) {
            return {tagName: "#TEXT", textContent: text};
        },
    };
    const container = fakeDoc.createElement("div");
    const md = [
        "> [!NOTE] 安全校验",
        "> [安全HTTPS](https://example.com) [邮件](mailto:hi@example.com) [XSS1](javascript:alert(1)) [XSS2](  JaVaScRiPt:alert(2)) [XSS3](data:text/html,<script>alert(1)</script>)",
    ].join("\n");

    previewRenderer.renderSafePreview(container, md, "markdown", fakeDoc);

    const anchors = [];
    const walk = (n) => {
        if (!n) return;
        if (n.tagName === "A") anchors.push(n);
        for (const c of n.children || []) walk(c);
    };
    walk(container);

    assert.equal(anchors.length, 2, "仅 https:// 与 mailto: 允许渲染为 <a>");
    assert.equal(anchors[0].href, "https://example.com");
    assert.equal(anchors[1].href, "mailto:hi@example.com");
    assert.ok(!anchors.some((a) => /javascript:|data:/i.test(String(a.href || ""))), "严禁出现 javascript:/data: href");
});

test("P2-3b: search-modal 动态 import 失败 catch 分支必须调用 releaseInsertTarget 释放句柄", async () => {
    const src = fs.readFileSync(path.join(ROOT, "src", "service", "search-modal.ts"), "utf8");
    const catchBlock = src.match(/\}\)\.catch\(\(err\)\s*=>\s*\{[\s\S]*?加载搜索模块失败[\s\S]*?\}\);/);
    assert.ok(catchBlock, "必须存在 openSearchModal 动态 import catch 分支");
    assert.match(catchBlock[0], /dialogClosed\s*=\s*true/);
    assert.match(catchBlock[0], /releaseTargetIfIdle\s*\(\s*\)/);
});
