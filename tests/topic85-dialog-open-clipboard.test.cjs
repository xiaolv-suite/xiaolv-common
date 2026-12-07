"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const outfile = path.join(__dirname, ".build", "dialog-open-browser.js");

function systemChrome() {
    return [
        process.env.CHROME_PATH,
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : "",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
    ].filter(Boolean).find((candidate) => fs.existsSync(candidate));
}

function buildBundle() {
    esbuild.buildSync({
        stdin: {
            contents: 'import {CommonSearchDialog} from "../src/ui/dialog"; window.__CommonSearchDialog = CommonSearchDialog;',
            resolveDir: __dirname,
            sourcefile: "dialog-browser-entry.ts",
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

test("Dialog.open：自动读取 off=0 / on=1，手动按钮各 1 次", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome，跳过 Dialog 运行时计数");
        return;
    }
    const bundle = buildBundle();
    const browser = await chromium.launch({channel: "chrome", headless: true});
    try {
        const page = await browser.newPage();
        await page.route("http://xlc.test/", (route) => route.fulfill({contentType: "text/html", body: "<!doctype html><html><body></body></html>"}));
        await page.goto("http://xlc.test/");
        await page.addScriptTag({content: bundle});
        const result = await page.evaluate(async () => {
            const baseDeps = (auto, counter) => ({
                t: (key) => key,
                notify: () => {},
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
                isMobile: () => true,
                syncSystemClipboard: async () => { counter.calls += 1; return null; },
                shouldAutoReadClipboard: () => auto,
            });
            const run = async (auto) => {
                const counter = {calls: 0};
                const dialog = new window.__CommonSearchDialog(baseDeps(auto, counter));
                dialog.open();
                await new Promise((resolve) => setTimeout(resolve, 30));
                const afterOpen = counter.calls;
                await dialog.syncClipboardFromHeader();
                const afterManual = counter.calls;
                dialog.destroy();
                return {afterOpen, afterManual};
            };
            return {off: await run(false), on: await run(true)};
        });
        assert.deepEqual(result.off, {afterOpen: 0, afterManual: 1}, "off 时 open 不读，手动读 1 次");
        assert.deepEqual(result.on, {afterOpen: 1, afterManual: 2}, "on 时 open 读 1 次，手动再 1 次");
    } finally {
        await browser.close();
    }
});
