"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const outfile = path.join(__dirname, ".build", "ux1239-common-browser.js");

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
            sourcefile: "ux1239-common-browser-entry.ts",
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

async function withPage(t, fn) {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome");
        return;
    }
    const bundle = buildBundle();
    const browser = await chromium.launch({headless: true, executablePath: chrome});
    try {
        const page = await browser.newPage();
        await page.route("http://xlc.test/", (route) => route.fulfill({contentType: "text/html", body: "<!doctype html><html><body></body></html>"}));
        await page.goto("http://xlc.test/");
        await page.addScriptTag({content: bundle});
        await fn(page);
    } finally {
        await browser.close();
    }
}

test("CM-UX-03: 本地命中先出，外部来源加载态/≤1s 超时静默收尾与 seq 取消", {timeout: 60_000}, async (t) => {
    await withPage(t, async (page) => {
        const result = await page.evaluate(async () => {
            const waits = (ms = 30) => new Promise((r) => setTimeout(r, ms));
            const fmt = (key, ...args) => {
                let s = window.__zh[key] ?? key;
                for (const a of args) s = s.replace("%s", a);
                return s;
            };
            const entries = [{id: "local-1", title: "本地命中", content: "local body", summary: "local", itemType: "text", category: "常用", tags: [], alias: "", varCount: 0, createdAt: 1, updatedAt: 1}];
            const makeDeps = (providerImpl) => ({
                t: fmt,
                notify: () => {},
                search: async () => ({entries, total: entries.length, truncated: false}),
                searchDocs: async () => [],
                insertToDoc: async () => true,
                duplicateItem: async () => {},
                saveTransformed: async () => {},
                getTags: async () => [],
                getCategories: async () => [],
                preview: async () => "",
                runAction: async () => ({ok: true, message: ""}),
                runActionWithFills: async () => ({ok: true, message: ""}),
                openSource: async () => ({ok: true, message: ""}),
                editItem: async () => {},
                deleteItem: async () => {},
                getFilters: () => ({type: "", tag: "", category: ""}),
                setFilters: () => {},
                getLastQuery: () => "",
                setLastQuery: () => {},
                toggleFavorite: () => false,
                isFavorite: () => false,
                insertRaw: async () => true,
                copyText: async () => true,
                getSort: () => "default",
                setSort: () => {},
                close: () => {},
                isMobile: () => false,
                shouldAutoReadClipboard: () => false,
                getClipboardHistory: () => [],
                clearClipboardHistory: () => {},
                getRecentQueries: () => [],
                getUsage: () => ({}),
                providerSearch: providerImpl,
                insertProviderPayload: async () => true,
                copyProviderPayload: async () => true,
                promptVariables: () => false,
                isSourceMissing: () => false,
                openSetup: () => {},
                aiSemantic: async () => ({ok: true, entries: []}),
                aiTransform: async () => ({ok: false, message: ""}),
                listCustomTransforms: () => [],
                aiTransformCustom: async () => ({ok: false, message: ""}),
                aiEnabled: () => false,
                newItem: () => {},
            });
            // 1) 外部源慢返回 >1s：本地结果先出现，loaded 状态显示 searchingProviders，≤1s 后超时收尾且无外部行
            let providerStarted = 0;
            const dlgSlow = new window.__CommonSearchDialog(makeDeps(() => {
                providerStarted += 1;
                return new Promise((resolve) => setTimeout(() => resolve([{virtualId: "pv-1", providerId: "p", providerName: "迟到插件", title: "迟到", payload: "late"}]), 1500));
            }));
            dlgSlow.open();
            await waits(50);
            const input = document.querySelector("input.xlc-search") || document.querySelector("input");
            input.value = "关键词";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            const t0 = performance.now();
            // 等待防抖(200ms)+本地刷新，但尚未到外部 1s 超时
            let localSeenAt = -1;
            let statusDuring = "";
            for (let i = 0; i < 60; i++) {
                await waits(25);
                const listText = document.querySelector(".xlc-list")?.textContent || "";
                const statusText = document.querySelector(".xlc-status")?.textContent || "";
                if (localSeenAt < 0 && listText.includes("本地命中")) localSeenAt = performance.now() - t0;
                if (statusText) statusDuring = statusText;
                if (localSeenAt >= 0 && statusDuring) break;
            }
            const earlyProviderRows = document.querySelectorAll(".xlc-row--provider").length;
            const midListText = document.querySelectorAll(".xlc-row").length;
            // 等到超过 1s 预算 + 少量缓冲
            await waits(1050);
            const lateProviderRows = document.querySelectorAll(".xlc-row--provider").length;
            const lateStatus = document.querySelector(".xlc-status")?.textContent || "";
            const slowElapsed = performance.now() - t0;
            dlgSlow.destroy();

            // 2) 快 provider 正常补入；连续两次输入旧请求回包不得覆盖新结果
            let seqResolvers = [];
            const dlgSeq = new window.__CommonSearchDialog(makeDeps((q) => new Promise((resolve) => {
                seqResolvers.push({q, resolve});
            })));
            dlgSeq.open();
            await waits(50);
            const input2 = document.querySelector("input.xlc-search") || document.querySelector("input");
            input2.value = "first";
            input2.dispatchEvent(new Event("input", {bubbles: true}));
            await waits(260);
            input2.value = "second";
            input2.dispatchEvent(new Event("input", {bubbles: true}));
            await waits(260);
            // resolve the older first query late and the second query now
            for (const item of seqResolvers.filter((s) => s.q === "second")) item.resolve([{virtualId: "pv-new", providerId: "p", providerName: "新插件", title: "新结果", payload: "new"}]);
            await waits(40);
            for (const item of seqResolvers.filter((s) => s.q === "first")) item.resolve([{virtualId: "pv-old", providerId: "p", providerName: "旧插件", title: "旧结果", payload: "old"}]);
            await waits(60);
            const seqText = document.querySelector(".xlc-list")?.textContent || "";
            dlgSeq.destroy();

            // 3) 搜索 provider 本身并行 + 900ms 预算（service/search-modal 内部）由 build 单测覆盖；此处校验 dialog 请求数/状态
            return {
                providerStarted,
                localSeenAt,
                earlyProviderRows,
                midListText,
                lateProviderRows,
                lateStatus,
                slowElapsed,
                searchingLabel: fmt("gm.searchingProviders"),
                statusDuring,
                seqHasNew: seqText.includes("新结果"),
                seqHasOld: seqText.includes("旧结果"),
                seqCalls: seqResolvers.map((s) => s.q),
            };
        });
        assert.equal(result.providerStarted, 1, "应发起一次外部来源检索");
        assert.ok(result.localSeenAt >= 0, "本地命中应先渲染出来");
        assert.equal(result.statusDuring, result.searchingLabel, "外部来源检索中应有轻量状态提示");
        assert.equal(result.earlyProviderRows, 0, "慢 provider 未返回前不应出现外部行");
        assert.ok(result.midListText >= 1, "本地结果应先显示");
        assert.equal(result.lateProviderRows, 0, "超过 1s 预算的超时外部回包应静默收尾不补入");
        assert.equal(result.lateStatus, "", "超时后状态文案应收起");
        assert.ok(result.slowElapsed <= 1500, "总等待不应被 1500ms 外部响应拖住");
        assert.equal(result.seqHasNew, true, "最新请求的外部结果应补入");
        assert.equal(result.seqHasOld, false, "旧请求迟到的外部结果不得覆盖最新结果");
    });
});

test("CM-UX-09: 筛选态侧栏徽标保持全库总数，列表头显示匹配 N / 共 M", {timeout: 60_000}, async (t) => {
    await withPage(t, async (page) => {
        const result = await page.evaluate(async () => {
            const waits = (ms = 40) => new Promise((r) => setTimeout(r, ms));
            const fmt = (key, ...args) => {
                let s = window.__zh[key] ?? key;
                for (const a of args) s = s.replace("%s", a);
                return s;
            };
            const allEntries = [
                {id: "a1", title: "甲", content: "a", summary: "a", itemType: "text", category: "常用", tags: ["t1"], alias: "", varCount: 0, createdAt: 1, updatedAt: 1},
                {id: "a2", title: "乙", content: "b", summary: "b", itemType: "markdown", category: "常用", tags: [], alias: "", varCount: 0, createdAt: 2, updatedAt: 2},
                {id: "a3", title: "丙", content: "c", summary: "c", itemType: "text", category: "工作", tags: [], alias: "", varCount: 0, createdAt: 3, updatedAt: 3},
                {id: "a4", title: "丁", content: "d", summary: "d", itemType: "url", category: "常用", tags: [], alias: "", varCount: 0, createdAt: 4, updatedAt: 4},
                {id: "a5", title: "戊", content: "e", summary: "e", itemType: "text", category: "工作", tags: [], alias: "", varCount: 0, createdAt: 5, updatedAt: 5},
            ];
            const favorites = new Set(["a1", "a3"]);
            const deps = {
                t: fmt,
                notify: () => {},
                search: async () => ({entries: [allEntries[0]], total: 1, truncated: false}),
                searchDocs: async () => [],
                insertToDoc: async () => true,
                duplicateItem: async () => {},
                saveTransformed: async () => {},
                getTags: async () => ["t1"],
                getCategories: async () => ["常用", "工作"],
                preview: async () => "",
                runAction: async () => ({ok: true, message: ""}),
                runActionWithFills: async () => ({ok: true, message: ""}),
                openSource: async () => ({ok: true, message: ""}),
                editItem: async () => {},
                deleteItem: async () => {},
                getFilters: () => ({type: "text", tag: "", category: ""}),
                setFilters: () => {},
                getLastQuery: () => "",
                setLastQuery: () => {},
                toggleFavorite: () => false,
                isFavorite: (id) => favorites.has(id),
                insertRaw: async () => true,
                copyText: async () => true,
                getSort: () => "default",
                setSort: () => {},
                close: () => {},
                isMobile: () => false,
                shouldAutoReadClipboard: () => false,
                getClipboardHistory: () => [],
                clearClipboardHistory: () => {},
                getRecentQueries: () => [],
                getUsage: () => ({}),
                providerSearch: async () => [],
                insertProviderPayload: async () => true,
                copyProviderPayload: async () => true,
                promptVariables: () => false,
                isSourceMissing: () => false,
                openSetup: () => {},
                aiSemantic: async () => ({ok: true, entries: []}),
                aiTransform: async () => ({ok: false, message: ""}),
                listCustomTransforms: () => [],
                aiTransformCustom: async () => ({ok: false, message: ""}),
                aiEnabled: () => false,
                newItem: () => {},
                getAllEntries: () => allEntries,
            };
            const dlg = new window.__CommonSearchDialog(deps);
            dlg.open();
            await waits(120);
            const countText = document.querySelector(".xlc-gm-section-count")?.textContent || "";
            const allBadge = document.querySelector('[data-gm-count-for="all"]')?.textContent || "";
            const favBadge = document.querySelector('[data-gm-count-for="favorites"]')?.textContent || "";
            const resultRows = document.querySelectorAll(".xlc-row").length;
            dlg.destroy();
            return {countText, allBadge, favBadge, resultRows, expectedCount: fmt("gm.matchCount", "1", "5"), expectedAll: "5", expectedFav: "2"};
        });
        assert.equal(result.countText, result.expectedCount, "列表头应显示 匹配 N / 共 M");
        assert.equal(result.allBadge, result.expectedAll, "筛选态侧栏全部常用徽标应保持全库总数 5，不得归零");
        assert.equal(result.favBadge, result.expectedFav, "筛选态侧栏收藏徽标应保持全库收藏总数 2");
        assert.equal(result.resultRows, 1, "筛选结果仍应只展示匹配条目");
    });
});
