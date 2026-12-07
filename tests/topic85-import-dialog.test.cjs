"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const outfile = path.join(__dirname, ".build", "import-dialog-browser.js");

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
            contents: 'import {LexiconImportDialog} from "../src/ui/lexicon-import-dialog"; window.__LexiconImportDialog = LexiconImportDialog;',
            resolveDir: __dirname,
            sourcefile: "import-dialog-browser-entry.ts",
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

test("ImportDialog：解析→改标题→重新检查→失败留草稿→再次确认成功", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome，跳过批量导入运行时测试");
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
            let saveOk = false;
            const saved = [];
            const preview = async (drafts) => {
                const skipped = drafts.filter((draft) => draft.title === "已有词").map((draft) => ({title: draft.title, reason: "重复"}));
                return {ok: true, additions: drafts.filter((draft) => draft.title !== "已有词"), skipped, conflicts: []};
            };
            const dialog = new window.__LexiconImportDialog({
                preview,
                save: async (drafts) => {
                    saved.push(drafts.map((draft) => draft.title));
                    if (!saveOk) return {ok: false, added: 0, skipped: 0, message: "模拟写入失败"};
                    return {ok: true, added: drafts.length, skipped: 0};
                },
                t: (_key, fallback) => fallback,
            });
            dialog.open();
            const area = document.querySelector(".xlc-lexicon-import-text");
            area.value = "新词A :a1 | | 词库/词条/工作 | 正文A\n新词B :b1 | | 词库/词条/工作 | 正文B";
            area.dispatchEvent(new Event("input", {bubbles: true}));
            [...document.querySelectorAll("button")].find((node) => node.textContent === "解析预览")?.click();
            await new Promise((resolve) => setTimeout(resolve, 30));
            const rows = document.querySelectorAll(".xlc-lexicon-import-row:not(.is-head)").length;
            const firstTitle = document.querySelector(".xlc-lexicon-import-row:not(.is-head) input");
            firstTitle.value = "已有词";
            firstTitle.dispatchEvent(new Event("input", {bubbles: true}));
            [...document.querySelectorAll("button")].find((node) => node.textContent === "重新检查")?.click();
            await new Promise((resolve) => setTimeout(resolve, 30));
            const skippedText = [...document.querySelectorAll(".xlc-lexicon-import-state")].map((node) => node.textContent).join("|");
            const confirm = [...document.querySelectorAll("button")].find((node) => node.textContent.includes("仅导入新增"));
            confirm.click();
            await new Promise((resolve) => setTimeout(resolve, 40));
            const error = document.querySelector(".xlc-lexicon-modal-error")?.textContent ?? "";
            const stillOpenAfterFail = document.querySelectorAll(".xlc-lexicon-import-dialog").length === 1;
            const titleAfterFail = document.querySelector(".xlc-lexicon-import-row:not(.is-head) input")?.value ?? "";
            saveOk = true;
            const confirmAgain = [...document.querySelectorAll("button")].find((node) => node.textContent.includes("仅导入新增"));
            confirmAgain.click();
            await new Promise((resolve) => setTimeout(resolve, 40));
            return {rows, skippedText, error, stillOpenAfterFail, titleAfterFail, saved, closed: document.querySelectorAll(".xlc-lexicon-import-dialog").length === 0};
        });
        assert.equal(result.rows, 2);
        assert.match(result.skippedText, /跳过：重复/);
        assert.match(result.error, /模拟写入失败/);
        assert.equal(result.stillOpenAfterFail, true, "失败后弹窗应保留");
        assert.equal(result.titleAfterFail, "已有词", "草稿编辑应保留");
        assert.deepEqual(result.saved[0], ["新词B"], "只提交新增行");
        assert.equal(result.closed, true, "第二次成功后关闭");
    } finally {
        await browser.close();
    }
});

