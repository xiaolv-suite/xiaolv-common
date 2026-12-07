"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const outfile = path.join(__dirname, ".build", "export-dialog-browser.js");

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
            contents: 'import {LexiconExportDialog} from "../src/ui/lexicon-export-dialog"; window.__LexiconExportDialog = LexiconExportDialog;',
            resolveDir: __dirname,
            sourcefile: "export-dialog-browser-entry.ts",
            loader: "ts",
        },
        outfile,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "chrome120",
        logLevel: "error",
    });
    return fs.readFileSync(outfile, "utf8");
}

test("ExportDialog：默认当前筛选、简码策略、跳过数显示与导入说明", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome，跳过导出向导运行时测试");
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
            const calls = [];
            const dialog = new window.__LexiconExportDialog({
                build: (target, options) => {
                    calls.push({target, options});
                    return {target, text: "preview", count: 2, skippedCount: 1, warnings: [], filename: "x.txt", mimeType: "text/plain"};
                },
                getEntryCount: () => 3,
                getFilteredEntryIds: () => ["a", "b"],
                onOpen: () => {},
                onClose: () => {},
                t: (_key, fallback) => fallback,
            });
            dialog.open();
            await new Promise((resolve) => setTimeout(resolve, 30));
            const steps = [...document.querySelectorAll(".xlc-lexicon-export-step")].map((node) => node.textContent);
            const count = document.querySelector(".xlc-lexicon-export-count")?.textContent ?? "";
            const details = document.querySelector(".xlc-lexicon-export-import summary")?.textContent ?? "";
            const selects = [...document.querySelectorAll(".xlc-lexicon-export-select select")];
            const scopeBefore = selects[0]?.value;
            const codeBefore = selects[1]?.value;
            if (selects[0]) {
                selects[0].value = "all";
                selects[0].dispatchEvent(new Event("change", {bubbles: true}));
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
            const allOptions = calls[calls.length - 1]?.options;
            const selectsAfter = [...document.querySelectorAll(".xlc-lexicon-export-select select")];
            if (selectsAfter[1]) {
                selectsAfter[1].value = "skip";
                selectsAfter[1].dispatchEvent(new Event("change", {bubbles: true}));
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
            const skipOptions = calls[calls.length - 1]?.options;
            dialog.close();
            return {steps, count, details, scopeBefore, codeBefore, allOptions, skipOptions, closed: document.querySelectorAll(".xlc-lexicon-modal").length === 0};
        });
        assert.deepEqual(result.steps, ["1 目标", "2 范围", "3 简码", "4 预览与导入"]);
        assert.match(result.count, /输出 2 条/);
        assert.match(result.count, /跳过 1 条/);
        assert.match(result.details, /如何导入到 Rime/);
        assert.equal(result.scopeBefore, "filtered");
        assert.equal(result.codeBefore, "keep");
        assert.equal(result.allOptions.entryIds, undefined);
        assert.equal(result.allOptions.shortcodeStrategy, "keep");
        assert.equal(result.skipOptions.shortcodeStrategy, "skip");
        assert.equal(result.closed, true);
    } finally {
        await browser.close();
    }
});
