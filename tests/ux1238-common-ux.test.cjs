"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const outfile = path.join(__dirname, ".build", "ux1238-common-browser.js");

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
            contents: 'import {CommonSearchDialog} from "../src/ui/dialog"; import {getActivePasteQueue} from "../src/model/paste-queue"; import {LexiconView} from "../src/ui/lexicon-view"; import zh from "../src/i18n/zh-CN.json"; import en from "../src/i18n/en.json"; window.__CommonSearchDialog = CommonSearchDialog; window.__getActivePasteQueue = getActivePasteQueue; window.__LexiconView = LexiconView; window.__zh = zh; window.__en = en;',
            resolveDir: __dirname,
            sourcefile: "ux1238-common-browser-entry.ts",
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

test("CM-UX-04 P0: 清空暂存与清空队列先确认，取消不丢数据（红→绿）", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome");
        return;
    }
    const bundle = buildBundle();
    const browser = await chromium.launch({headless: true, channel: undefined, executablePath: chrome});
    try {
        const page = await browser.newPage();
        await page.route("http://xlc.test/", (route) => route.fulfill({contentType: "text/html", body: "<!doctype html><html><body></body></html>"}));
        await page.goto("http://xlc.test/");
        await page.addScriptTag({content: bundle});
        const result = await page.evaluate(async () => {
            const waits = () => new Promise((r) => setTimeout(r, 40));
            const notices = [];
            const state = {clips: [{id: "c1", text: "第一条"}, {id: "c2", text: "第二条"}], cleared: 0};
            const deps = {
                t: (key) => key,
                notify: (kind, message) => notices.push({kind, message}),
                search: async () => ({entries: [], total: 0, truncated: false}),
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
                getClipboardHistory: () => state.clips.map((clip) => ({...clip})),
                clearClipboardHistory: () => { state.cleared += 1; state.clips = []; },
                getRecentQueries: () => [],
            };
            const dialog = new window.__CommonSearchDialog(deps);
            dialog.open();
            await waits();
            // 1) 剪贴板历史条清空暂存
            const scopeBtn = document.querySelector('button[data-scope="clipboard"]');
            if (scopeBtn) scopeBtn.click();
            await waits();
            const clearBtn = document.querySelector('.xlc-history-clear');
            const clipStatic = {hadScopeBtn: Boolean(scopeBtn), hadClearBtn: Boolean(clearBtn)};
            let clipAfterFirstClick = {cleared: state.cleared, confirmShown: Boolean(document.querySelector('.xlc-confirm-form'))};
            if (clearBtn) {
                clearBtn.click();
                await waits();
                clipAfterFirstClick = {cleared: state.cleared, confirmShown: Boolean(document.querySelector('.xlc-confirm-form'))};
                const cancel = document.querySelector('[data-xlc-control="confirm.cancel"]');
                if (cancel) { cancel.click(); await waits(); }
            }
            const clipAfterCancel = {cleared: state.cleared, dialogGone: !document.querySelector('.xlc-confirm-form'), remaining: state.clips.length};
            // 2) 队列清空
            const queue = window.__getActivePasteQueue();
            queue.setQueue([{id: "q1", title: "a", content: "aa"}, {id: "q2", title: "b", content: "bb"}]);
            const queueChip = document.querySelector('.xlc-queue-chip');
            const queueStatic = {hadChip: Boolean(queueChip), before: queue.size()};
            let queueAfterFirstClick = {remaining: queue.size(), confirmShown: Boolean(document.querySelector('.xlc-confirm-form'))};
            if (queueChip) {
                queueChip.click();
                await waits();
                queueAfterFirstClick = {remaining: queue.size(), confirmShown: Boolean(document.querySelector('.xlc-confirm-form'))};
                const cancel = document.querySelector('[data-xlc-control="confirm.cancel"]');
                if (cancel) { cancel.click(); await waits(); }
            }
            const queueAfterCancel = {remaining: queue.size(), dialogGone: !document.querySelector('.xlc-confirm-form')};
            dialog.destroy();
            return {clipStatic, clipAfterFirstClick, clipAfterCancel, queueStatic, queueAfterFirstClick, queueAfterCancel, notices};
        });
        assert.equal(result.clipStatic.hadScopeBtn, true, "应能切换到剪贴板 scope");
        assert.equal(result.clipStatic.hadClearBtn, true, "剪贴板历史条应有清空暂存按钮");
        assert.equal(result.clipAfterFirstClick.cleared, 0, "点击清空暂存不得立即清空，必须先弹确认");
        assert.equal(result.clipAfterFirstClick.confirmShown, true, "点击清空暂存必须出现确认框");
        assert.equal(result.clipAfterCancel.cleared, 0, "确认框点取消不得清空暂存");
        assert.equal(result.clipAfterCancel.remaining, 2, "取消后暂存应保留 2 条");
        assert.equal(result.queueStatic.hadChip, true, "应显示队列 chip");
        assert.equal(result.queueAfterFirstClick.remaining, 2, "点击队列 chip 不得立即清空，必须先弹确认");
        assert.equal(result.queueAfterFirstClick.confirmShown, true, "点击队列 chip 必须出现确认框");
        assert.equal(result.queueAfterCancel.remaining, 2, "确认框点取消不得清空队列");
    } finally {
        await browser.close();
    }
});

test("CM-UX-02 U: 收藏术语统一（导航/空态/菜单）+ 行内 ☆ 开关 + Alt+F 键帽提示", {timeout: 60_000}, async (t) => {
    const zh = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/i18n/zh-CN.json"), "utf8"));
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/i18n/en.json"), "utf8"));
    assert.equal(zh["gm.pinned"], "收藏");
    assert.equal(zh["gm.favorite"], "新建常用");
    assert.match(zh["gm.mainSubtitle"], /收藏/);
    assert.doesNotMatch(zh["gm.mainSubtitle"], /置顶/);
    assert.equal(en["gm.pinned"], "Favorites");
    assert.match(en["gm.favorite"], /New common/i);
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
        const result = await page.evaluate(async () => {
            const waits = (ms = 60) => new Promise((r) => setTimeout(r, ms));
            const zh = window.__zh;
            const favs = new Set();
            const toggleCalls = [];
            const entries = [
                {id: "lib-a", blockId: "20261224000001-aaaaaaa", libraryDocId: "20261224000000-libdoc0", itemType: "text", title: "周报模板", content: "正文A", summary: "摘要A", alias: "", category: "工作", tags: [], varCount: 0, createdAt: 1, updatedAt: 1},
                {id: "lib-b", blockId: "20261224000002-bbbbbbb", libraryDocId: "20261224000000-libdoc0", itemType: "text", title: "会议纪要", content: "正文B", summary: "摘要B", alias: "", category: "工作", tags: [], varCount: 0, createdAt: 1, updatedAt: 1},
            ];
            const deps = {
                t: (key) => zh[key] ?? key,
                notify: () => {},
                getUsage: () => ({}),
                providerSearch: async () => [],
                promptVariables: () => false,
                isSourceMissing: () => false,
                hasActiveEditor: () => true,
                hasInsertTarget: () => true,
                getAllEntries: () => entries,
                newItem: () => {},
                openSetup: () => {},
                insertProviderPayload: async () => true,
                copyProviderPayload: async () => true,
                aiEnabled: () => false,
                aiSemantic: async () => ({ok: false, message: ""}),
                aiTransform: async () => ({ok: false, message: ""}),
                listCustomTransforms: () => [],
                aiTransformCustom: async () => ({ok: false, message: ""}),
                search: async (q) => {
                    let list = entries.slice();
                    if (q.scope === "favorites") list = list.filter((e) => favs.has(e.id));
                    return {entries: list, total: entries.length, truncated: false};
                },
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
                toggleFavorite: (id) => {
                    toggleCalls.push(id);
                    const next = !favs.has(id);
                    if (next) favs.add(id); else favs.delete(id);
                    return next;
                },
                isFavorite: (id) => favs.has(id),
                insertRaw: async () => true,
                copyText: async () => true,
                getSort: () => "default",
                setSort: () => {},
                close: () => {},
                isMobile: () => false,
                shouldAutoReadClipboard: () => false,
                getClipboardHistory: () => [],
                getRecentQueries: () => [],
            };
            const dialog = new window.__CommonSearchDialog(deps);
            dialog.open();
            await waits(120);
            const rowA = () => document.querySelector('[data-xlc-item-id="lib-a"]');
            const favBtn = () => rowA()?.querySelector('[data-xlc-control="item.favorite"]');
            const initial = {hasFav: Boolean(favBtn()), star: favBtn()?.textContent, pressed: favBtn()?.getAttribute("aria-pressed"), title: favBtn()?.title};
            favBtn()?.click();
            await waits();
            const afterOn = {star: favBtn()?.textContent, pressed: favBtn()?.getAttribute("aria-pressed"), title: favBtn()?.title, rowFav: rowA()?.classList.contains("xlc-row--fav"), favs: [...favs]};
            favBtn()?.click();
            await waits();
            const afterOff = {star: favBtn()?.textContent, pressed: favBtn()?.getAttribute("aria-pressed"), rowFav: rowA()?.classList.contains("xlc-row--fav")};
            const kbdText = (document.querySelector(".xlc-kbdrow")?.textContent || "").replace(/\s+/g, " ");
            const railTexts = [...document.querySelectorAll(".xlc-gm-rail-btn")].map((b) => (b.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean);
            const favChip = document.querySelector('button[data-scope="favorites"]');
            const favChipText = (favChip?.textContent || "").trim();
            favChip?.click();
            await waits(120);
            const emptyText = (document.querySelector(".xlc-empty")?.textContent || "").replace(/\s+/g, " ").trim();
            const emptySolo = document.querySelector(".xlc-body")?.classList.contains("xlc-body--solo") === true;
            favChip?.click();
            await waits(120);
            rowA()?.querySelector('[data-xlc-control="item.more"]')?.click();
            await waits(120);
            const menuFav = [...document.querySelectorAll(".xlc-menu-item")].find((b) => /收藏/.test(b.textContent || ""));
            const menuLabel = menuFav ? (menuFav.textContent || "").trim() : "";
            menuFav?.click();
            await waits(150);
            const afterMenuFav = {favs: [...favs], toggles: toggleCalls.length};
            dialog.destroy();
            return {initial, afterOn, afterOff, kbdText, railTexts, favChipText, emptyText, emptySolo, menuLabel, afterMenuFav};
        });
        assert.equal(result.initial.hasFav, true, "常用行必须有可见 ☆ 收藏开关");
        assert.equal(result.initial.star, "☆");
        assert.equal(result.initial.pressed, "false");
        assert.equal(result.initial.title, "收藏");
        assert.deepEqual(result.afterOn, {star: "★", pressed: "true", title: "取消收藏", rowFav: true, favs: ["lib-a"]});
        assert.deepEqual(result.afterOff, {star: "☆", pressed: "false", rowFav: false});
        assert.match(result.kbdText, /Alt \+ F/);
        assert.match(result.kbdText, /收藏\/取消收藏/);
        assert.ok(result.railTexts.some((text) => text.includes("收藏")), "侧栏收藏入口必须叫收藏");
        assert.equal(result.railTexts.some((text) => text.includes("置顶")), false, "侧栏收藏入口不再出现置顶");
        assert.match(result.favChipText, /只看收藏/);
        assert.match(result.emptyText, /还没有收藏的条目/);
        assert.match(result.emptyText, /☆/);
        assert.equal(result.emptySolo, true, "收藏空态应 solo 隐藏右栏");
        assert.match(result.menuLabel, /收藏/);
        assert.match(result.menuLabel, /Alt\+F/);
        assert.deepEqual(result.afterMenuFav, {favs: ["lib-a"], toggles: 3}, "菜单收藏动作应切换收藏状态");
    } finally {
        await browser.close();
    }
});

test("CM-UX-05/11 U: 零结果空态统一 solo 隐藏死预览/禁用底栏；加载错误态主按钮重试恢复", {timeout: 60_000}, async (t) => {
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
        const result = await page.evaluate(async () => {
            const waits = (ms = 120) => new Promise((r) => setTimeout(r, ms));
            const zh = window.__zh;
            const entries = [
                {id: "lib-a", blockId: "20261224000001-aaaaaaa", libraryDocId: "20261224000000-libdoc0", itemType: "text", title: "周报模板", content: "正文A", summary: "摘要A", alias: "", category: "工作", tags: [], varCount: 0, createdAt: 1, updatedAt: 1},
                {id: "lib-b", blockId: "20261224000002-bbbbbbb", libraryDocId: "20261224000000-libdoc0", itemType: "text", title: "会议纪要", content: "正文B", summary: "摘要B", alias: "", category: "工作", tags: [], varCount: 0, createdAt: 1, updatedAt: 1},
            ];
            let failSearch = false;
            let searchCalls = 0;
            const deps = {
                t: (key) => zh[key] ?? key,
                notify: () => {},
                getUsage: () => ({}),
                providerSearch: async () => [],
                promptVariables: () => false,
                isSourceMissing: () => false,
                hasActiveEditor: () => true,
                hasInsertTarget: () => true,
                getAllEntries: () => entries,
                newItem: () => {},
                openSetup: () => {},
                insertProviderPayload: async () => true,
                copyProviderPayload: async () => true,
                aiSemantic: async () => ({ok: false, message: ""}),
                aiTransform: async () => ({ok: false, message: ""}),
                listCustomTransforms: () => [],
                aiTransformCustom: async () => ({ok: false, message: ""}),
                search: async (q) => {
                    searchCalls += 1;
                    if (failSearch) throw new Error("kernel error on /api/search: code=-1 msg=索引暂不可用");
                    let list = entries.map((e) => ({...e}));
                    if (q && q.scope === "favorites") list = [];
                    if (q && String(q.text || "").includes("完全不存在")) list = [];
                    return {entries: list, total: entries.length, truncated: false};
                },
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
                getRecentQueries: () => [],
                aiEnabled: () => false,
            };
            const dialog = new window.__CommonSearchDialog(deps);
            dialog.open();
            await waits(150);
            const body = () => document.querySelector(".xlc-body");
            const initial = {rows: document.querySelectorAll(".xlc-row").length, solo: body()?.classList.contains("xlc-body--solo") === true};
            // 1) 收藏空态（零结果）
            const favChip = document.querySelector('button[data-scope="favorites"]');
            favChip?.click();
            await waits();
            const favEmpty = {text: (document.querySelector(".xlc-empty")?.textContent || "").trim(), solo: body()?.classList.contains("xlc-body--solo") === true};
            favChip?.click();
            await waits();
            // 2) 搜索无结果
            const input = document.querySelector(".xlc-search-input");
            input.value = "完全不存在的词";
            await dialog.refresh();
            await waits();
            const searchEmpty = {text: (document.querySelector(".xlc-empty")?.textContent || "").trim(), solo: body()?.classList.contains("xlc-body--solo") === true, rows: document.querySelectorAll(".xlc-row").length};
            // 3) 搜索异常（reject）→ 错误态 + 可聚焦重试按钮
            failSearch = true;
            await dialog.refresh();
            await waits();
            const retry = document.querySelector('[data-xlc-control="search.retry"]');
            retry?.focus();
            const errorState = {
                status: (document.querySelector(".xlc-status")?.textContent || "").trim(),
                statusErrorClass: document.querySelector(".xlc-status")?.classList.contains("xlc-status--error") === true,
                emptyText: (document.querySelector(".xlc-empty-text")?.textContent || "").trim(),
                hasRetry: Boolean(retry),
                retryFocused: document.activeElement === retry,
                retryDisabled: retry?.disabled === true,
                solo: body()?.classList.contains("xlc-body--solo") === true,
            };
            // 4) 点击重试恢复并出结果
            failSearch = false;
            input.value = "";
            retry?.click();
            await waits(250);
            const recovered = {
                rows: document.querySelectorAll(".xlc-row").length,
                solo: body()?.classList.contains("xlc-body--solo") === true,
                retryGone: !document.querySelector('[data-xlc-control="search.retry"]'),
                errorClassGone: !(document.querySelector(".xlc-status")?.classList.contains("xlc-status--error") === true),
            };
            dialog.destroy();
            return {initial, favEmpty, searchEmpty, errorState, recovered, searchCalls};
        });
        assert.deepEqual(result.initial, {rows: 2, solo: false}, "有结果时不进入 solo 空态");
        assert.equal(result.favEmpty.solo, true, "收藏空态必须 solo 隐藏预览栏与禁用底栏");
        assert.match(result.favEmpty.text, /还没有收藏的条目/);
        assert.deepEqual({solo: result.searchEmpty.solo, rows: result.searchEmpty.rows}, {solo: true, rows: 0}, "搜索无结果必须 solo");
        assert.match(result.searchEmpty.text, /没有找到|没有匹配/);
        assert.ok(result.errorState.status.length > 0, "错误态状态行必须有说明");
        assert.equal(result.errorState.status.includes("/api/"), false, "错误说明不得泄漏内核接口路径");
        assert.equal(result.errorState.statusErrorClass, true);
        assert.ok(result.errorState.emptyText.length > 0, "错误态空态卡必须有错误说明");
        assert.equal(result.errorState.emptyText, result.errorState.status, "空态错误说明应与状态行一致");
        assert.equal(result.errorState.hasRetry, true, "错误态必须提供重试主按钮");
        assert.equal(result.errorState.retryFocused, true, "重试按钮必须可键盘聚焦");
        assert.equal(result.errorState.retryDisabled, false);
        assert.equal(result.errorState.solo, true);
        assert.equal(result.recovered.rows, 2, "点击重试后必须恢复结果");
        assert.equal(result.recovered.solo, false);
        assert.equal(result.recovered.retryGone, true);
        assert.equal(result.recovered.errorClassGone, true);
        assert.ok(result.searchCalls >= 4, "重试应重新触发检索");
    } finally {
        await browser.close();
    }
});

test("CM-UX-08 U: 词库筛选无命中与整库为空拆两种空态，清除筛选一键恢复列表", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome");
        return;
    }
    const bundle = buildBundle();
    const browser = await chromium.launch({headless: true, executablePath: chrome});
    try {
        const page = await browser.newPage();
        await page.route("http://xlc.test/", (route) => route.fulfill({contentType: "text/html", body: "<!doctype html><html><body><div id=lexicon-host></div><div id=lexicon-host-empty></div></body></html>"}));
        await page.goto("http://xlc.test/");
        await page.addScriptTag({content: bundle});
        const result = await page.evaluate(async () => {
            const zh = window.__zh;
            const entries = [
                {id: "term-1", kind: "term", title: "复盘方法", shortcode: "fpf", alias: "回顾", category: "工作方法", tags: [], status: "approved", usageCount: 0},
                {id: "phrase-1", kind: "phrase", title: "会议开场", shortcode: "", alias: "开场话术", category: "会议", tags: [], status: "approved", usageCount: 0},
            ];
            const makeDeps = (list) => ({
                getEntries: () => list,
                isBound: () => true,
                onInsert: () => {},
                onCopy: () => {},
                onRefresh: async () => {},
                getLoadError: () => "",
                onNotify: () => {},
                t: (key, fallback) => (zh[key] !== undefined ? zh[key] : fallback),
            });
            const host = document.getElementById("lexicon-host");
            const view = new window.__LexiconView(host, makeDeps(entries));
            const rows = () => host.querySelectorAll(".xlc-lexicon-row").length;
            const input = host.querySelector(".xlc-lexicon-search-input");
            input.value = "绝不存在";
            input.dispatchEvent(new Event("input", {bubbles: true}));
            await new Promise((r) => setTimeout(r, 20));
            const emptyBox = host.querySelector(".xlc-lexicon-empty");
            const actions = emptyBox?.querySelector(".xlc-lexicon-empty-actions");
            const filtered = {
                rows: rows(),
                title: (emptyBox?.querySelector("b")?.textContent || "").trim(),
                hint: (emptyBox?.querySelector("span")?.textContent || "").trim(),
                buttons: [...(actions?.querySelectorAll("button") || [])].map((b) => (b.textContent || "").trim()),
            };
            const clearBtn = actions?.querySelector("button");
            clearBtn?.click();
            await new Promise((r) => setTimeout(r, 20));
            const cleared = {
                rows: rows(),
                inputValue: input.value,
                emptyGone: !host.querySelector(".xlc-lexicon-empty"),
            };
            view.destroy();
            const hostEmpty = document.getElementById("lexicon-host-empty");
            const emptyView = new window.__LexiconView(hostEmpty, makeDeps([]));
            const emptyBox2 = hostEmpty.querySelector(".xlc-lexicon-empty");
            const emptyLibrary = {
                title: (emptyBox2?.querySelector("b")?.textContent || "").trim(),
                hint: (emptyBox2?.querySelector("span")?.textContent || "").trim(),
                hasClear: Boolean(emptyBox2?.querySelector(".xlc-lexicon-empty-actions button")),
            };
            emptyView.destroy();
            return {zh: {noMatchTitle: zh.lexiconNoMatchTitle, noMatchHint: zh.lexiconNoMatchHint, emptyTitle: zh.lexiconEmptyTitle, emptyHint: zh.lexiconEmptyHint}, filtered, cleared, emptyLibrary};
        });
        assert.equal(result.filtered.rows, 0);
        assert.equal(result.filtered.title, result.zh.noMatchTitle, "筛选无命中必须显示‘没有匹配’而非整库为空");
        assert.equal(result.filtered.hint, result.zh.noMatchHint);
        assert.ok(result.filtered.buttons.includes("清除筛选"), "筛选无命中必须提供清除筛选按钮");
        assert.equal(result.cleared.rows, 2, "清除筛选后必须恢复全部词条");
        assert.equal(result.cleared.inputValue, "");
        assert.equal(result.cleared.emptyGone, true);
        assert.equal(result.emptyLibrary.title, result.zh.emptyTitle, "整库为空仍用原空库文案");
        assert.equal(result.emptyLibrary.hint, result.zh.emptyHint);
        assert.equal(result.emptyLibrary.hasClear, false, "整库为空不应显示清除筛选");
    } finally {
        await browser.close();
    }
});
