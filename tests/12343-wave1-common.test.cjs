"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const bundle = () => require(path.join(__dirname, ".build", "entry.cjs"));
const outfile = path.join(__dirname, ".build", "12343-wave1-common-browser.js");

function systemChrome() {
    return [
        process.env.CHROME_PATH,
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : "",
    ].filter(Boolean).find((candidate) => fs.existsSync(candidate));
}
function buildBundle() {
    esbuild.buildSync({
        stdin: {
            contents: 'import {CommonSearchDialog} from "../src/ui/dialog"; import zh from "../src/i18n/zh-CN.json"; window.__CommonSearchDialog = CommonSearchDialog; window.__zh = zh;',
            resolveDir: __dirname,
            sourcefile: "12343-wave1-common-browser-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "chrome120",
        alias: {siyuan: path.join(__dirname, "stub-dialog-browser.cjs")},
        logLevel: "error",
    });
    return fs.readFileSync(outfile, "utf8");
}

test("W1-COMMON-01: hierarchy 不再用 ??1 伪造徽标，未提供计数/缺失路径按 0", () => {
    const {hierarchy} = bundle();
    const tree = hierarchy.buildHierarchyTree(["有计数", "空路径", "有计数/子"], new Map([["有计数", 2], ["有计数/子", 1]]));
    const byPath = new Map();
    const walk = (nodes) => { for (const n of nodes) { byPath.set(n.path, n); walk(n.children); } };
    walk(tree);
    assert.equal(byPath.get("有计数").count, 3);
    assert.equal(byPath.get("空路径").count, 0, "countsMap 缺项不得伪造 1");
    const noMap = hierarchy.buildHierarchyTree(["甲"]);
    assert.equal(noMap[0].count, 0, "未传 countsMap 不得伪造 1");
});

test("W1-COMMON-02: collapsedTreeNodes 持久化到 local-ui-prefs 并过滤非法值", (t) => {
    const {localUiPrefs} = bundle();
    const store = new Map();
    const ls = {getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(String(k), String(v)); }};
    const prevWin = globalThis.window;
    const prevLs = globalThis.localStorage;
    globalThis.localStorage = ls;
    globalThis.window = {localStorage: ls};
    t.after(() => { globalThis.window = prevWin; globalThis.localStorage = prevLs; });
    localUiPrefs.saveLocalUiLayoutPrefs({collapsedTreeNodes: ["工作", " 工作 ", "", 123, "生活"]});
    const loaded = localUiPrefs.loadLocalUiLayoutPrefs();
    assert.deepEqual(loaded.collapsedTreeNodes, ["工作", "生活"], "应去重/丢弃空值与非字符串");
    const saved = JSON.parse(store.get(localUiPrefs.LOCAL_UI_LAYOUT_PREFS_STORAGE_KEY));
    assert.deepEqual(saved.collapsedTreeNodes, ["工作", "生活"]);
    localUiPrefs.saveLocalUiLayoutPrefs({collapsedTreeNodes: []});
    assert.deepEqual(localUiPrefs.loadLocalUiLayoutPrefs().collapsedTreeNodes, [], "空数组应可清空持久化");
});

test("W1-COMMON-03: 搜索模型支持未分类过滤与按 limit 放开默认 100 上限", async () => {
    const {search, searchCoordinator} = bundle();
    const ctx = {favorites: new Set(), recents: new Map(), usage: new Map(), sort: "manual", now: 1};
    const entries = [
        {id: "u1", title: "无分类条目", category: "", tags: [], itemType: "text", createdAt: 1, updatedAt: 1},
        {id: "u2", title: "有分类条目", category: "工作", tags: [], itemType: "text", createdAt: 1, updatedAt: 1},
    ];
    const res = search.searchEntriesDetailed(entries, {text: "", scope: "all", uncategorizedOnly: true}, ctx);
    assert.deepEqual(res.results.map((r) => r.entry.id), ["u1"]);
    assert.equal(res.totalMatches, 1);

    const many = Array.from({length: 120}, (_, i) => ({id: `e${i}`, title: `条目 ${i}`, category: "常用", tags: [], itemType: "text", createdAt: i, updatedAt: i}));
    const idx = {entries: many, truncated: false, errors: []};
    const coordinator = new searchCoordinator.SearchCoordinator({
        library: {getIndex: () => idx, ensureIndex: async () => idx},
        omniSearch: {}, previewCache: {}, getSearchContext: () => ctx,
    });
    const defaultRes = await coordinator.search({text: "", scope: "all"});
    assert.equal(defaultRes.entries.length, 100, "默认路径仍保留 100 上限");
    assert.equal(defaultRes.truncated, true);
    const opened = await coordinator.search({text: "", scope: "all", limit: 0});
    assert.equal(opened.entries.length, 120, "limit=0 应在桌面端放开 100 条上限");
    assert.equal(opened.truncated, false);
    assert.equal(opened.totalMatches, 120);
});

test("W1-COMMON-04: 分类树全库真计数/未分类视图/折叠持久化/≥8 分类工具/桌面加载更多", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) { t.skip("本机未安装系统 Chrome"); return; }
    const code = buildBundle();
    const browser = await chromium.launch({headless: true, executablePath: chrome});
    try {
        const page = await browser.newPage();
        await page.route("http://xlc.test/", (route) => route.fulfill({contentType: "text/html", body: "<!doctype html><html><body></body></html>"}));
        await page.goto("http://xlc.test/");
        await page.addScriptTag({content: code});
        const result = await page.evaluate(async () => {
            const waits = (ms = 40) => new Promise((r) => setTimeout(r, ms));
            const fmt = (key, ...args) => {
                let s = window.__zh[key] ?? key;
                for (const a of args) s = s.replace("%s", a);
                return s;
            };
            const mkEntry = (id, title, category) => ({id, title, content: title, summary: title, itemType: "text", category, tags: [], alias: "", varCount: 0, createdAt: 1, updatedAt: 1});
            const allEntries = [
                mkEntry("a1", "甲", "常用"), mkEntry("a2", "乙", "常用"),
                mkEntry("a3", "丙", "工作/客服"), mkEntry("a4", "丁", "工作/研发"),
                mkEntry("a5", "戊", "空分类"), mkEntry("u1", "未分类一", ""), mkEntry("u2", "未分类二", ""),
            ];
            const mkDeps = (state) => ({
                t: fmt, notify: () => {}, search: async (q) => {
                    state.queries.push(q);
                    return state.searchImpl(q);
                },
                searchDocs: async () => [], insertToDoc: async () => true, duplicateItem: async () => {},
                saveTransformed: async () => {}, getTags: async () => ["t1"], getCategories: async () => state.categories,
                preview: async () => "", runAction: async () => ({ok: true, message: ""}), runActionWithFills: async () => ({ok: true, message: ""}),
                openSource: async () => ({ok: true, message: ""}), editItem: async () => {}, deleteItem: async () => {},
                getFilters: () => ({...state.filters}), setFilters: (f) => { Object.assign(state.filters, f); },
                getLastQuery: () => "", setLastQuery: () => {}, toggleFavorite: () => false, isFavorite: () => false,
                insertRaw: async () => true, copyText: async () => true, getSort: () => "manual", setSort: () => {},
                close: () => {}, isMobile: () => false, shouldAutoReadClipboard: () => false,
                getClipboardHistory: () => [], clearClipboardHistory: () => {}, getRecentQueries: () => [], getUsage: () => ({}),
                providerSearch: async () => [], insertProviderPayload: async () => true, copyProviderPayload: async () => true,
                promptVariables: () => false, isSourceMissing: () => false, openSetup: () => {},
                aiSemantic: async () => ({ok: true, entries: []}), aiTransform: async () => ({ok: false, message: ""}),
                listCustomTransforms: () => [], aiTransformCustom: async () => ({ok: false, message: ""}), aiEnabled: () => false, newItem: () => {},
                getAllEntries: () => allEntries,
            });
            const run = async (state) => {
                document.body.innerHTML = "";
                localStorage.clear();
                if (state.prefs) localStorage.setItem("xlc_local_ui_layout_v1", JSON.stringify(state.prefs));
                const dlg = new window.__CommonSearchDialog(mkDeps(state));
                dlg.open();
                await waits(160);
                return dlg;
            };

            // 1) 全库真计数 + 搜索筛选态显示 匹配/总数 + 未分类可点视图
            const state1 = {
                categories: ["常用", "工作/客服", "工作/研发", "空分类", "无条目分类"], filters: {type: "", tag: "", category: ""}, queries: [], pref: null,
                searchImpl: (q) => {
                    const visible = q.uncategorizedOnly ? allEntries.filter((e) => !e.category)
                        : state1.filters.type === "text" ? [allEntries[0]] : allEntries;
                    return {entries: visible, total: allEntries.length, truncated: false};
                },
            };
            let dlg = await run(state1);
            const badge = (p) => document.querySelector(`.xlc-cat-node[data-xlc-cat-path="${p}"] .xlc-cat-node-count`)?.textContent || "";
            const fullCounts = {common: badge("常用"), work: badge("工作"), empty: badge("空分类"), ghost: badge("无条目分类")};
            const uncatNode = document.querySelector('[data-xlc-cat-id="__uncategorized__"]');
            const uncatExists = Boolean(uncatNode);
            uncatNode?.click();
            await waits(120);
            const uncatRows = Array.from(document.querySelectorAll(".xlc-row .xlc-row-title")).map((el) => el.textContent);
            const uncatQuery = state1.queries[state1.queries.length - 1];
            const uncatActive = document.querySelector('[data-xlc-cat-id="__uncategorized__"]')?.classList.contains("xlc-cat-node--active") || false;
            dlg.destroy();

            // 1b) 搜索筛选态（type:text）分类徽标显示 匹配/总数
            const state1b = {...state1, filters: {type: "text", tag: "", category: ""}, queries: [], searchImpl: () => ({entries: [allEntries[0]], total: allEntries.length, truncated: false})};
            dlg = await run(state1b);
            const ratioBadge = badge("常用");
            dlg.destroy();

            // 2) 折叠状态持久化：点击箭头折叠『工作』，重建后仍折叠
            const state2 = {categories: ["工作/客服", "工作/研发"], filters: {type: "", tag: "", category: ""}, queries: [], searchImpl: () => ({entries: allEntries, total: allEntries.length, truncated: false})};
            localStorage.clear();
            dlg = await run(state2);
            const workNode = document.querySelector('.xlc-cat-node[data-xlc-cat-path="工作"]');
            workNode?.querySelector(".xlc-cat-arrow")?.click();
            await waits(80);
            const stored = JSON.parse(localStorage.getItem("xlc_local_ui_layout_v1") || "{}");
            const collapsedStored = stored.collapsedTreeNodes || [];
            const childHidden = !document.querySelector('.xlc-cat-node[data-xlc-cat-path="工作/客服"]');
            dlg.destroy();
            // 重建读取 localStorage（run 不覆盖 prefs）
            const state2b = {...state2, queries: [], prefs: stored};
            dlg = await run(state2b);
            const persistedChildHidden = !document.querySelector('.xlc-cat-node[data-xlc-cat-path="工作/客服"]');
            const persistedArrow = document.querySelector('.xlc-cat-node[data-xlc-cat-path="工作"] .xlc-cat-arrow')?.textContent;
            dlg.destroy();

            // 3) ≥8 分类显示实时筛选框与全展开/全收起
            const eightCats = Array.from({length: 8}, (_, i) => `分类${i + 1}`);
            const manyEntries = eightCats.map((c, i) => mkEntry(`m${i}`, `条目${i}`, c));
            manyEntries.push(mkEntry("m-work", "子条目", "分类1/子级"));
            const state3 = {categories: eightCats.concat(["分类1/子级"]), filters: {type: "", tag: "", category: ""}, queries: [], searchImpl: () => ({entries: manyEntries, total: manyEntries.length, truncated: false})};
            dlg = await run(state3);
            await waits(120);
            const filterInput = document.querySelector(".xlc-cat-filter");
            const toolsExist = Boolean(filterInput) && Boolean(document.querySelector('[data-xlc-control="category-tree.expand-all"]')) && Boolean(document.querySelector('[data-xlc-control="category-tree.collapse-all"]'));
            if (filterInput) { filterInput.value = "分类2"; filterInput.dispatchEvent(new Event("input", {bubbles: true})); await waits(80); }
            const filteredPaths = Array.from(document.querySelectorAll(".xlc-cat-node[data-xlc-cat-path]")).map((el) => el.dataset.xlcCatPath);
            if (filterInput) { filterInput.value = ""; filterInput.dispatchEvent(new Event("input", {bubbles: true})); await waits(80); }
            document.querySelector('[data-xlc-control="category-tree.expand-all"]')?.click();
            await waits(80);
            const childVisibleAfterExpand = Boolean(document.querySelector('.xlc-cat-node[data-xlc-cat-path="分类1/子级"]'));
            document.querySelector('[data-xlc-control="category-tree.collapse-all"]')?.click();
            await waits(80);
            const childHiddenAfterCollapse = !document.querySelector('.xlc-cat-node[data-xlc-cat-path="分类1/子级"]');
            dlg.destroy();

            // 4) 桌面端放开 100 上限 + 加载更多（多分类触发分组非虚拟路径）
            const many = Array.from({length: 130}, (_, i) => mkEntry(`d${i}`, `条目 ${i}`, i % 2 ? "甲类" : "乙类"));
            const state4 = {categories: ["甲类", "乙类"], filters: {type: "", tag: "", category: ""}, queries: [], searchImpl: () => ({entries: many, total: many.length, truncated: false})};
            dlg = await run(state4);
            const firstCount = document.querySelectorAll(".xlc-list .xlc-row").length;
            const queryLimit = state4.queries[state4.queries.length - 1]?.limit;
            const loadMore = document.querySelector('[data-xlc-control="search.desktop.load-more"]');
            const hasLoadMore = Boolean(loadMore);
            loadMore?.click();
            await waits(120);
            const afterCount = document.querySelectorAll(".xlc-list .xlc-row").length;
            dlg.destroy();

            return {fullCounts, uncatExists, uncatRows, uncatActive, uncatOnly: uncatQuery?.uncategorizedOnly === true, ratioBadge, stored, collapsedStored, childHidden, persistedChildHidden, persistedArrow, toolsExist, filteredPaths, childVisibleAfterExpand, childHiddenAfterCollapse, firstCount, queryLimit, hasLoadMore, afterCount};
        });
        assert.deepEqual(result.fullCounts, {common: "2", work: "2", empty: "1", ghost: ""}, "分类树徽标应取全库真计数，缺失计数不得伪造");
        assert.equal(result.uncatExists, true, "应提供可点『未分类』系统视图");
        assert.deepEqual(result.uncatRows, ["未分类一", "未分类二"]);
        assert.equal(result.uncatActive, true, "未分类视图应高亮");
        assert.equal(result.uncatOnly, true, "未分类视图应把 uncategorizedOnly 传给搜索层");
        assert.equal(result.ratioBadge, "1/2", "筛选/搜索态分类徽标应显示 匹配/总数");
        assert.ok(result.collapsedStored.includes("工作"), "折叠节点应持久化到 local-ui-prefs");
        assert.equal(result.childHidden, true);
        assert.equal(result.persistedChildHidden, true, "重建后应恢复折叠状态");
        assert.equal(result.persistedArrow, "▸");
        assert.equal(result.toolsExist, true, "分类≥8 时应出现实时筛选框与全展开/全收起");
        assert.deepEqual(result.filteredPaths, ["分类2"], "实时筛选应只保留匹配分类");
        assert.equal(result.childVisibleAfterExpand, true, "全部展开应显示子分类");
        assert.equal(result.childHiddenAfterCollapse, true, "全部收起应隐藏子分类");
        assert.equal(result.queryLimit, 0, "桌面端搜索应放开 100 条上限（limit=0）");
        assert.equal(result.firstCount, 100, "桌面端首屏先渲染 100 条并支持加载更多");
        assert.equal(result.hasLoadMore, true, "超过首屏应显示桌面加载更多按钮");
        assert.equal(result.afterCount, 130, "点击加载更多应展示全部条目");
    } finally {
        await browser.close();
    }
});