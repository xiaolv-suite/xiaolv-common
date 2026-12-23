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
            contents: 'import {CommonSearchDialog} from "../src/ui/dialog"; import {getActivePasteQueue} from "../src/model/paste-queue"; window.__CommonSearchDialog = CommonSearchDialog; window.__getActivePasteQueue = getActivePasteQueue;',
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
