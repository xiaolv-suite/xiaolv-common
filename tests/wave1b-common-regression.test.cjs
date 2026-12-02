"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const bundle = require("./.build/entry.cjs");

const {
    COLUMN_WIDTHS_STORAGE_KEY,
    LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY,
    loadLocalUiLayoutPrefs,
    saveLocalUiLayoutPrefs,
    migrateLegacyLocalUiLayoutPrefs,
} = bundle.localUiPrefs;

const {
    normalizeState,
    stripLocalLayoutPrefsFromState,
} = bundle.storage;

const {StorageManager} = bundle.storageManager;
const {sanitizeStateForVault, mergeVaultPluginState} = bundle.vaultAdapter;
const {LibraryService} = bundle.library;
const {extractHighlightKeywords} = bundle.search;
const {CommonSearchDialog} = bundle.dialog;

function installLocalStorageMock(t) {
    const prevWin = globalThis.window;
    const prevLs = globalThis.localStorage;
    const store = new Map();
    const lsMock = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(String(k), String(v)); },
        removeItem: (k) => { store.delete(String(k)); },
        clear: () => { store.clear(); },
    };
    globalThis.localStorage = lsMock;
    if (globalThis.window) {
        globalThis.window.localStorage = lsMock;
    } else {
        globalThis.window = {localStorage: lsMock};
    }
    t.after(() => {
        globalThis.window = prevWin;
        globalThis.localStorage = prevLs;
    });
    return {store, lsMock};
}

test("Wave1B-Common-1: SSOT 列宽与纯本机 UI 布局偏好收敛至 localStorage，不再污染同步 state.json 与 Vault 快照", async (t) => {
    const {store} = installLocalStorageMock(t);

    // 1. 写入列宽与纯本机布局偏好仅落 localStorage SSOT
    saveLocalUiLayoutPrefs({
        columnWidths: {clip: 310, cat: 210, list: 420},
        miniPosition: {x: 120, y: 80},
        miniMode: true,
        miniCollapsed: true,
        clipPanelCollapsed: true,
        homeRecentClipCollapsed: true,
    });

    assert.deepEqual(JSON.parse(store.get(COLUMN_WIDTHS_STORAGE_KEY)), {clip: 310, cat: 210, list: 420});
    const layoutJson = JSON.parse(store.get(LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY));
    assert.deepEqual(layoutJson, {
        miniPosition: {x: 120, y: 80},
        miniCollapsed: true,
        miniMode: true,
        clipPanelCollapsed: true,
        homeRecentClipCollapsed: true,
    });

    const loaded = loadLocalUiLayoutPrefs();
    assert.deepEqual(loaded.columnWidths, {clip: 310, cat: 210, list: 420});
    assert.deepEqual(loaded.miniPosition, {x: 120, y: 80});
    assert.equal(loaded.miniMode, true);
    assert.equal(loaded.miniCollapsed, true);
    assert.equal(loaded.clipPanelCollapsed, true);
    assert.equal(loaded.homeRecentClipCollapsed, true);

    // 2. 启动迁移：当 localStorage 已存在本机值时，旧 state.search 中的远端值绝不覆盖本机值，且从 state.search 清除
    const dirtyState = normalizeState({
        search: {
            pinyin: true,
            placeholders: true,
            lastQuery: "日报",
            density: "compact",
            columnWidths: {clip: 160, cat: 140, list: 260},
            miniPosition: {x: 999, y: 999},
            miniMode: false,
            miniCollapsed: false,
            clipPanelCollapsed: false,
            homeRecentClipCollapsed: false,
        },
    });
    const afterMigrate = migrateLegacyLocalUiLayoutPrefs(dirtyState.search);
    assert.deepEqual(afterMigrate.columnWidths, {clip: 310, cat: 210, list: 420}, "已有 localStorage 不得被旧 state.json 覆盖");
    assert.deepEqual(afterMigrate.miniPosition, {x: 120, y: 80});
    assert.equal(dirtyState.search.columnWidths, undefined);
    assert.equal(dirtyState.search.miniPosition, undefined);
    assert.equal(dirtyState.search.clipPanelCollapsed, undefined);

    // 3. 空 localStorage 时一次性从旧 state.json 迁移并清掉内存字段
    store.clear();
    const legacyState = normalizeState({
        search: {
            columnWidths: {clip: 280, cat: 195, list: 380},
            miniPosition: {x: 42, y: 64},
            clipPanelCollapsed: true,
        },
    });
    const migrated = migrateLegacyLocalUiLayoutPrefs(legacyState.search);
    assert.deepEqual(migrated.columnWidths, {clip: 280, cat: 195, list: 380});
    assert.deepEqual(migrated.miniPosition, {x: 42, y: 64});
    assert.equal(migrated.clipPanelCollapsed, true);
    assert.equal(legacyState.search.columnWidths, undefined);

    // 4. StorageManager.saveStateNow 与 Vault 适配器严禁写出纯本机布局偏好
    let savedPayload = null;
    const mgr = new StorageManager({
        writable: true,
        backend: {
            loadData: async () => null,
            saveData: async (_k, data) => {
                savedPayload = data;
                return {code: 0};
            },
        },
    });
    const pollutedState = normalizeState({
        search: {
            lastQuery: "周报",
            columnWidths: {clip: 300, cat: 200, list: 400},
            miniPosition: {x: 50, y: 60},
            miniMode: true,
            miniCollapsed: true,
            clipPanelCollapsed: true,
            homeRecentClipCollapsed: true,
        },
    });
    await mgr.saveStateNow(pollutedState);
    assert.ok(savedPayload && savedPayload.search);
    assert.equal(savedPayload.search.lastQuery, "周报");
    for (const k of ["columnWidths", "miniPosition", "miniMode", "miniCollapsed", "clipPanelCollapsed", "homeRecentClipCollapsed"]) {
        assert.equal(Object.hasOwn(savedPayload.search, k), false, `state.json 不得包含纯本机字段 ${k}`);
    }

    const vaultSanitized = sanitizeStateForVault(pollutedState);
    for (const k of ["columnWidths", "miniPosition", "miniMode", "miniCollapsed", "clipPanelCollapsed", "homeRecentClipCollapsed"]) {
        assert.equal(Object.hasOwn(vaultSanitized.search, k), false, `Vault 导出不得包含纯本机字段 ${k}`);
    }

    const vaultMerged = mergeVaultPluginState(pollutedState, pollutedState);
    for (const k of ["columnWidths", "miniPosition", "miniMode", "miniCollapsed", "clipPanelCollapsed", "homeRecentClipCollapsed"]) {
        assert.equal(Object.hasOwn(vaultMerged.search, k), false, `Vault 合并不得保留纯本机字段 ${k}`);
    }

    // 5. search-modal.ts 源码接线：局部布局回调走 saveLocalUiLayoutPrefs，不再写 plugin.state.search 或 persistSoon
    const searchModalSrc = fs.readFileSync(path.join(ROOT, "src/service/search-modal.ts"), "utf8");
    assert.match(searchModalSrc, /onColumnWidthsChange:\s*\(widths:\s*any\)\s*=>\s*\{\s*saveLocalUiLayoutPrefs\(\{columnWidths:\s*widths\}\);/);
    assert.doesNotMatch(searchModalSrc, /plugin\.state\.search\.columnWidths\s*=/);
    assert.doesNotMatch(searchModalSrc, /plugin\.state\.search\.miniPosition\s*=/);
    assert.doesNotMatch(searchModalSrc, /plugin\.state\.search\.clipPanelCollapsed\s*=/);
    assert.doesNotMatch(searchModalSrc, /plugin\.state\.search\.homeRecentClipCollapsed\s*=/);
});

test("Wave1B-Common-2: LibraryService.buildIndex 按文档批处理拉取 getBlockKramdowns({mode:'md'}) 并保留单块兜底降级", async () => {
    const DOC1 = "20261201120000-doc0001";
    const DOC2 = "20261201120000-doc0002";
    const B1 = "20261201120001-blk0001";
    const B2 = "20261201120002-blk0002";
    const B3 = "20261201120003-blk0003";

    // 1. 批处理路径：每个文档只发起 1 次 getBlockKramdowns({ ids, mode: "md" })，零逐块 getBlockKramdown
    const batchCalls = [];
    const singleCalls = [];
    const batchKernel = {
        async request(endpoint, payload) {
            if (endpoint === "getChildBlocks") {
                return payload.id === DOC1
                    ? [{id: B1, type: "p"}, {id: B2, type: "p"}]
                    : [{id: B3, type: "p"}];
            }
            if (endpoint === "batchGetBlockAttrs") {
                return Object.fromEntries(payload.ids.map((id) => [id, {
                    "custom-xlc-id": `xlc-batch${id.slice(-7)}`,
                    "custom-xlc-title": `标题 ${id.slice(-4)}`,
                }]));
            }
            if (endpoint === "getBlockKramdowns") {
                batchCalls.push(payload);
                assert.equal(payload.mode, "md", "批处理拉取必须传 mode: 'md'");
                return Object.fromEntries(payload.ids.map((id) => [id, `正文内容 ${id.slice(-4)} {{xlc:ask:参数}}`]));
            }
            if (endpoint === "getBlockKramdown") {
                singleCalls.push(payload);
                return {id: payload.id, kramdown: "fallback"};
            }
            return null;
        },
    };
    const batchSvc = new LibraryService(batchKernel);
    batchSvc.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC1, DOC2], createdDocIds: [], configuredAt: 1});
    const idxBatch = await batchSvc.buildIndex();

    assert.equal(batchCalls.length, 2, "2 个库文档应合并为 2 次按文档批处理调用");
    assert.deepEqual(batchCalls[0].ids, [B1, B2]);
    assert.deepEqual(batchCalls[1].ids, [B3]);
    assert.equal(singleCalls.length, 0, "批处理命中全部块时不得退回逐块 getBlockKramdown");
    assert.equal(idxBatch.items.size, 3);
    assert.equal(idxBatch.items.get("xlc-batchblk0001").summary, "正文内容 0001");
    assert.equal(idxBatch.items.get("xlc-batchblk0003").summary, "正文内容 0003");

    // 2. 降级路径：getBlockKramdowns 抛错时自动降级单块 getBlockKramdown，且单块失败按原语义入 errors
    const fallbackSingleCalls = [];
    const fallbackKernel = {
        async request(endpoint, payload) {
            if (endpoint === "getChildBlocks") {
                return [{id: B1, type: "p"}, {id: B2, type: "p"}];
            }
            if (endpoint === "batchGetBlockAttrs") {
                return {
                    [B1]: {"custom-xlc-id": "xlc-fallback001", "custom-xlc-title": "正常块"},
                    [B2]: {"custom-xlc-id": "xlc-fallback002", "custom-xlc-title": "坏块"},
                };
            }
            if (endpoint === "getBlockKramdowns") {
                throw new Error("batch endpoint unsupported");
            }
            if (endpoint === "getBlockKramdown") {
                fallbackSingleCalls.push(payload.id);
                if (payload.id === B2) throw new Error("block B2 missing");
                return {id: B1, kramdown: "单块兜底正文"};
            }
            return null;
        },
    };
    const fallbackSvc = new LibraryService(fallbackKernel);
    fallbackSvc.setConfig({mode: "doc", notebookIds: [], containerDocIds: [DOC1], createdDocIds: [], configuredAt: 1});
    const idxFallback = await fallbackSvc.buildIndex();

    assert.deepEqual(fallbackSingleCalls, [B1, B2], "批处理失败后必须逐块降级兜底");
    assert.equal(idxFallback.items.get("xlc-fallback001").summary, "单块兜底正文");
    assert.ok(idxFallback.items.get("xlc-fallback002"), "单块正文失败时仍保留属性条目");
    assert.ok(idxFallback.errors.some((e) => e.includes(B2)), "单块失败诊断必须沿用原 errors 语义");
});

test("Wave1B-Common-3: 搜索高亮净化剔除 @/type:/scope: 等过滤操作符，仅高亮真实关键词（含真实 DOM 与负向探针）", async (t) => {
    // 1. 纯函数 extractHighlightKeywords 覆盖全量过滤操作符与边界
    assert.equal(extractHighlightKeywords("@工作 周报"), "周报");
    assert.equal(extractHighlightKeywords("type:code fetch"), "fetch");
    assert.equal(extractHighlightKeywords("scope:clip 密码"), "密码");
    assert.equal(extractHighlightKeywords("scope:all-notes type:code in:技术 -草稿 useEffect"), "useEffect");
    assert.equal(extractHighlightKeywords("#重要 #待办 会议纪要"), "会议纪要");
    assert.equal(extractHighlightKeywords("cat:工作 tag:模板 周报"), "周报");
    assert.equal(extractHighlightKeywords("sy:周报"), "周报");
    assert.equal(extractHighlightKeywords("/周报"), "周报");
    assert.equal(extractHighlightKeywords("type:code"), "");
    assert.equal(extractHighlightKeywords("?如何写周报"), "");
    assert.equal(extractHighlightKeywords("user@example.com"), "user@example.com");

    // 2. 挂载轻量 DOM 验证 CommonSearchDialog：过滤词 type:code 与 scope:clip 绝不被 <mark> 误高亮
    const prevWin = globalThis.window;
    const prevDoc = globalThis.document;
    const makeEl = (tag) => {
        const children = [];
        const attrs = new Map();
        const cls = new Set();
        let _text = "";
        let _class = "";
        const el = {
            tagName: tag.toUpperCase(),
            nodeType: 1,
            children,
            dataset: {},
            style: {},
            id: "",
            title: "",
            disabled: false,
            checked: false,
            classList: {
                add: (...items) => { for (const it of items) if (it) cls.add(it); _class = Array.from(cls).join(" "); },
                remove: (...items) => { for (const it of items) cls.delete(it); _class = Array.from(cls).join(" "); },
                toggle: (it, force) => {
                    const next = force === undefined ? !cls.has(it) : Boolean(force);
                    if (next) cls.add(it); else cls.delete(it);
                    _class = Array.from(cls).join(" ");
                    return next;
                },
                contains: (it) => cls.has(it),
            },
            get className() { return _class; },
            set className(v) { _class = String(v || ""); cls.clear(); for (const c of _class.split(/\s+/).filter(Boolean)) cls.add(c); },
            get textContent() {
                if (children.length === 0) return _text;
                return _text + children.map((c) => c.textContent || "").join("");
            },
            set textContent(v) { _text = String(v ?? ""); children.length = 0; },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => attrs.get(k) ?? null,
            addEventListener: () => {},
            appendChild: (c) => { children.push(c); return c; },
            querySelectorAll: (sel) => {
                const out = [];
                const [tagPart, clsPart] = sel.split(".");
                const walk = (node) => {
                    for (const ch of node.children || []) {
                        if (ch.nodeType === 1) {
                            const tagOk = !tagPart || ch.tagName === tagPart.toUpperCase();
                            const clsOk = !clsPart || ch.classList.contains(clsPart);
                            if (tagOk && clsOk) out.push(ch);
                            walk(ch);
                        }
                    }
                };
                walk(el);
                return out;
            },
        };
        return el;
    };
    const docMock = {
        createElement: (tag) => makeEl(tag),
        createElementNS: (_ns, tag) => makeEl(tag),
        createTextNode: (txt) => ({nodeType: 3, textContent: String(txt ?? "")}),
        body: makeEl("body"),
        addEventListener: () => {},
        removeEventListener: () => {},
    };
    globalThis.window = {siyuan: {zIndex: 200}, addEventListener: () => {}, removeEventListener: () => {}};
    globalThis.document = docMock;
    t.after(() => {
        globalThis.window = prevWin;
        globalThis.document = prevDoc;
    });

    const dlg = new CommonSearchDialog({
        t: (k) => k,
        initialScope: "all-notes",
        initialQuery: "type:code fetch",
        searchAllNotes: async () => [
            {
                id: "xlc-omni-1",
                blockId: "20261201120001-blk1111",
                libraryDocId: "20261201120000-doc1111",
                itemType: "code",
                title: "Type-safe fetch wrapper (code)",
                alias: "",
                tags: ["全库块"],
                category: "Tech",
                summary: "type:code example using fetch API",
                content: "type:code example using fetch API",
                isOmni: true,
                createdAt: 1,
                updatedAt: 1,
            },
        ],
        search: () => ({entries: [], total: 0, truncated: false, loading: false}),
        getFilters: () => ({itemType: "", tag: "", category: ""}),
        setFilters: () => {},
        getLastQuery: () => "",
        setLastQuery: () => {},
        getSort: () => "manual",
        setSort: () => {},
        getPinyin: () => false,
        setPinyin: () => {},
        getPlaceholders: () => true,
        setPlaceholders: () => {},
        promptVariables: () => false,
        newItem: () => {},
        insertRaw: async () => true,
        copyText: async () => true,
        isFavorite: () => false,
        toggleFavorite: () => false,
        getFavorites: () => [],
        getRecents: () => [],
        getUsage: () => ({}),
        isSourceMissing: () => false,
        openSetup: () => {},
        close: () => {},
        isMobile: () => false,
        aiEnabled: () => false,
        aiSemantic: async () => ({ok: false, message: "off"}),
        aiTransform: async () => ({ok: false, message: "off"}),
        aiTransformCustom: async () => ({ok: false, message: "off"}),
        listCustomTransforms: () => [],
        notify: () => {},
    });

    dlg.lastQueryText = "type:code fetch";
    dlg.lastHighlightQuery = extractHighlightKeywords(dlg.lastQueryText);
    const row = dlg.createEntryRow({
        id: "xlc-omni-1",
        blockId: "20261201120001-blk1111",
        libraryDocId: "20261201120000-doc1111",
        itemType: "code",
        title: "Type-safe fetch wrapper (code)",
        alias: "",
        tags: ["全库块"],
        category: "",
        summary: "type:code example using fetch API",
        content: "type:code example using fetch API",
        isOmni: true,
        createdAt: 1,
        updatedAt: 1,
    }, 0);

    const marks = Array.from(row.querySelectorAll("mark.xlc-hit")).map((m) => m.textContent);
    assert.ok(marks.length >= 1, "真实关键词 fetch 必须被高亮");
    assert.equal(marks.every((txt) => txt.toLowerCase() === "fetch"), true, `不得误高亮过滤操作符，实际高亮: ${JSON.stringify(marks)}`);

    // 3. 负向探针：若直接将未经净化的 "type:code fetch" 传给 appendHighlighted，则会误高亮 "type:code" 操作符本身
    const rawHost = docMock.createElement("span");
    dlg.appendHighlighted(rawHost, "type:code fetch wrapper", "type:code fetch");
    const rawMarks = Array.from(rawHost.querySelectorAll("mark.xlc-hit")).map((m) => m.textContent.toLowerCase());
    assert.ok(rawMarks.includes("fetch"));
    assert.ok(rawMarks.includes("type:code"), "未净化的查询会误高亮操作符本身");
    // 纯操作符输入（无真实关键词）应零高亮
    dlg.lastQueryText = "type:code @工作";
    dlg.lastHighlightQuery = extractHighlightKeywords(dlg.lastQueryText);
    assert.equal(dlg.lastHighlightQuery, "");
    const opOnlyRow = dlg.createEntryRow({
        id: "xlc-omni-2",
        blockId: "20261201120002-blk2222",
        libraryDocId: "20261201120000-doc1111",
        itemType: "code",
        title: "type code 工作",
        alias: "",
        tags: [],
        category: "",
        summary: "",
        isOmni: true,
        createdAt: 1,
        updatedAt: 1,
    }, 1);
    assert.equal(opOnlyRow.querySelectorAll("mark.xlc-hit").length, 0, "仅有过滤操作符时不得产生任何高亮");
});

test("Wave1B-Common-4: doc#59 通知去双弹 + sync-diff-modal 走 lvNotify 单一出口 + lvLaunchpadMobileEntry ID 对齐", () => {
    const settingsSrc = fs.readFileSync(path.join(ROOT, "src/ui/settings-dialog.ts"), "utf8");
    const syncDiffSrc = fs.readFileSync(path.join(ROOT, "src/ui/sync-diff-modal.ts"), "utf8");
    const searchModalSrc = fs.readFileSync(path.join(ROOT, "src/service/search-modal.ts"), "utf8");

    // 1. settings-dialog.ts 全部失败分支先 throw 后不再提前 ctx.notify("error") 造成双弹
    assert.match(
        settingsSrc,
        /if \(succeeded === 0\) throw new Error\(msg\);\s*ctx\.notify\("error", msg\);/,
        "succeeded === 0 抛错前不得再重复调用 ctx.notify",
    );

    // 2. sync-diff-modal.ts 改走 lvNotify.card（source: "小驴常用"）且不再调原生 showMessage
    assert.match(syncDiffSrc, /lvNotify\.card\(\{\s*source:\s*"小驴常用"/);
    assert.equal(syncDiffSrc.includes("showMessage("), false, "sync-diff-modal 不得再绕过 Hub 调原生 showMessage");

    // 3. search-modal.ts 优先对齐实际 ID lvLaunchpadMobileEntry 并保留旧 ID 兼容
    const mobileCamelIdx = searchModalSrc.indexOf('document.getElementById("lvLaunchpadMobileEntry")');
    const mobileKebabIdx = searchModalSrc.indexOf('document.getElementById("lv-launchpad-mobile-entry")');
    assert.ok(mobileCamelIdx > -1 && mobileKebabIdx > mobileCamelIdx, "必须优先匹配 lvLaunchpadMobileEntry");
    assert.match(searchModalSrc, /bottomSafeOffset\s*=\s*vw\s*<=\s*640\s*\?\s*56\s*:\s*8/);
});

