"use strict";
// topic#83 视觉 P1：常用设置 10 个分区标签在 1440 弹窗内完整可见，390 可横向滚动到最后一个。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const LABELS = ["库配置", "个人词库", "AI 模型", "偏好设置", "搜索配置", "常用视图", "健康体检", "外部联动", "其他插件内容", "导入导出"];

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

function fixture(css, width) {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}body{background:var(--xlc-canvas);padding:20px;box-sizing:border-box}.xlc-settings{width:${width}px;max-width:100%;margin:0 auto;background:var(--xlc-surface);border:1px solid var(--xlc-line);border-radius:14px;padding:16px;box-sizing:border-box}</style></head>
<body><div class="xlc-settings"><div class="xlc-settings-nav-bar" role="tablist">${LABELS.map((label, i) => `<button type="button" class="xlc-settings-nav-pill${i === 0 ? " xlc-settings-nav-pill--active" : ""}" role="tab">${label}</button>`).join("")}</div></div></body></html>`;
}

test("常用设置 10 个分区标签在 1440 完整可见、390 可滚到最后", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome，跳过设置标签几何回归");
        return;
    }
    const source = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.match(source, /width:\s*isMobileModal\s*\?\s*"100vw"\s*:\s*"min\(920px, 92vw\)"/);

    const css = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
    }).css;
    const browser = await chromium.launch({channel: "chrome", headless: true});
    try {
        // 920 弹窗内宽约 880：10 个标签必须全部可见。
        const wideContext = await browser.newContext({viewport: {width: 1440, height: 900}});
        const widePage = await wideContext.newPage();
        await widePage.setContent(fixture(css, 880), {waitUntil: "load"});
        await widePage.waitForTimeout(150);
        const wide = await widePage.evaluate(() => {
            const bar = document.querySelector(".xlc-settings-nav-bar");
            const last = bar.querySelectorAll("button")[9]; const br = bar.getBoundingClientRect(); const lr = last.getBoundingClientRect(); return {scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth, lastVisible: lr.right <= br.right + 1 && lr.left >= br.left - 1, rows: Math.round(br.height / 36), overflow: document.documentElement.scrollWidth > window.innerWidth + 1};
        });
        assert.ok(wide.scrollWidth <= wide.clientWidth + 1, `1440 下 10 个标签应全部可见（${wide.scrollWidth}/${wide.clientWidth}）`);
        assert.equal(wide.lastVisible, true, "1440 下最后一个标签应完整可见");
        await wideContext.close();

        // 390：标签条可横向滚动，页面本身不横溢，能滚到最后一个。
        const phoneContext = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
        const phonePage = await phoneContext.newPage();
        await phonePage.setContent(fixture(css, 366), {waitUntil: "load"});
        await phonePage.waitForTimeout(150);
        const phone = await phonePage.evaluate(() => {
            const bar = document.querySelector(".xlc-settings-nav-bar");
            const last = bar.querySelectorAll("button")[9];
            const before = bar.scrollLeft;
            bar.scrollLeft = bar.scrollWidth;
            const pageOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
            const r = last.getBoundingClientRect();
            const br = bar.getBoundingClientRect();
            return {scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth, before, after: bar.scrollLeft,
                pageOverflow, lastVisible: r.right <= br.right + 1 && r.left >= br.left - 1};
        });
        assert.ok(phone.scrollWidth > phone.clientWidth, "390 下标签条应可横向滚动");
        assert.ok(phone.after > phone.before, "390 下应能向右滚动");
        assert.equal(phone.pageOverflow, false, "390 页面不得横向溢出");
        assert.equal(phone.lastVisible, true, "390 下滚到末尾应看到最后一个标签");
        await phoneContext.close();
    } finally {
        await browser.close();
    }
});
