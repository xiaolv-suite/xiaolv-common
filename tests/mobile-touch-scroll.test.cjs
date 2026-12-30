"use strict";
// 手机端 GM 面板触摸滚动回归（390×844）。
// 背景：基础 .xlc-list 仍带 overflow-x:auto，移动端只写 overflow-y:visible 会被 CSS
// 计算成 auto，内层“无溢出的滚动容器”吞掉触摸/滚轮手势，表现为首屏滑不动。
// 该测试真实启动 Chromium + 真实触摸事件，修复前必须失败。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");

function buildCss() {
    const result = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
    });
    return result.css;
}

function rows(count, cls) {
    return Array.from({length: count}, (_, i) => `
      <div class="${cls}"><div class="xlc-row-main"><div class="xlc-row-title">示例条目 ${i + 1}</div>
      <div class="xlc-row-meta">用于撑开高度并验证手机端触摸滚动的示例内容 ${i + 1}</div></div></div>`).join("");
}

function lexiconRows(count) {
    return Array.from({length: count}, (_, i) => `
      <div class="xlc-lexicon-row"><span class="xlc-lexicon-row-kind">词条</span>
      <div class="xlc-lexicon-row-main"><span class="xlc-lexicon-row-title">词条示例 ${i + 1}</span>
      <span class="xlc-lexicon-row-meta"><span class="xlc-lexicon-code">gzfp</span><span>· 词库/词条/工作方法</span></span></div></div>`).join("");
}

function fixtureHtml(css) {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}.b3-dialog{position:fixed;inset:0}</style></head>
<body class="b3-theme-light"><div class="b3-dialog">
<div class="b3-dialog__container xlc-sheet xlc-gm-surface"><div class="b3-dialog__body">
<div class="xlc-dialog xlc-gm-surface xlc-dialog--mobile">
  <div class="xlc-gm-phone-topbar"><div class="xlc-gm-phone-topbar-title"><span>个人词库</span></div></div>
  <div class="xlc-gm-workspace">
    <div class="xlc-top"><div class="xlc-top-main"><div class="xlc-search"><input class="xlc-search-input" placeholder="搜索常用语"></div></div></div>
    <div class="xlc-body"><div class="xlc-gm-list-col"><div class="xlc-list">${rows(30, "xlc-row")}</div></div></div>
    <div class="xlc-gm-phone-bottom-nav"><button class="xlc-gm-phone-nav-item is-active" type="button">全部</button><button class="xlc-gm-phone-nav-item" type="button">词库</button></div>
    <div class="xlc-lexicon-host xlc-lexicon" aria-label="个人词库"><div class="xlc-lexicon-shell">
      <div class="xlc-lexicon-head"><div class="xlc-lexicon-title-wrap"><h3 class="xlc-lexicon-title">个人词库</h3></div>
      <div class="xlc-lexicon-actions"><button class="xlc-lexicon-btn" type="button">AI 生词</button></div></div>
      <div class="xlc-lexicon-toolbar"><div class="xlc-lexicon-search"><input class="xlc-lexicon-search-input"></div>
      <div class="xlc-lexicon-chips"><button class="xlc-lexicon-chip" aria-pressed="true">全部</button></div></div>
      <div class="xlc-lexicon-body"><div class="xlc-lexicon-list" role="listbox">${lexiconRows(30)}</div>
      <aside class="xlc-lexicon-detail"><div class="xlc-lexicon-detail-empty">选择一个条目查看详情</div></aside></div>
    </div></div>
  </div>
</div></div></div></div></body></html>`;
}

async function touchSwipeUp(page, context, selector, {startRatio = 0.82, endRatio = 0.16} = {}) {
    const box = await page.locator(selector).first().boundingBox();
    assert.ok(box && box.height > 40, `${selector} 应有可测高度`);
    const cdp = await context.newCDPSession(page);
    const x = Math.round(box.x + box.width / 2);
    const startY = Math.round(box.y + box.height * startRatio);
    const endY = Math.round(box.y + box.height * endRatio);
    await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y: startY}]});
    for (let i = 1; i <= 12; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{x, y: Math.round(startY + (endY - startY) * i / 12)}],
        });
        await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    await page.waitForTimeout(500);
}

test("手机端 GM 列表与个人词库在 390×844 可用真实触摸滚动", {timeout: 60_000}, async (t) => {
    const chromePath = [
        process.env.CHROME_PATH,
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : "",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
    ].filter(Boolean).find((candidate) => fs.existsSync(candidate));
    if (!chromePath) {
        t.skip("本机未安装系统 Chrome，跳过真实触摸滚动回归");
        return;
    }
    const css = buildCss();
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 2,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const page = await context.newPage();
        await page.setContent(fixtureHtml(css), {waitUntil: "load"});
        await page.waitForTimeout(200);

        // 1) 主列表：普通列表不能自己成为滚动容器（两个轴都必须 visible）。
        const mainContract = await page.evaluate(() => {
            const list = document.querySelector(".xlc-list");
            const col = document.querySelector(".xlc-gm-list-col");
            return {
                listOverflow: getComputedStyle(list).overflow,
                listOverflowY: getComputedStyle(list).overflowY,
                colScrollable: col.scrollHeight > col.clientHeight,
                top: col.scrollTop,
            };
        });
        assert.equal(mainContract.listOverflowY, "visible",
            `.xlc-list 在手机端应为 visible，否则会吞掉手势（当前 overflow=${mainContract.listOverflow}）`);
        assert.ok(mainContract.colScrollable, "主列表外层 .xlc-gm-list-col 应可滚动");

        // Topic#116 CM-3/CM-4: 390 手机主列表/词库字号 ≥12px，关键控件 ≥44px 触控。
        const mainTypeTouch = await page.evaluate(() => {
            const rect = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height), fs: parseFloat(getComputedStyle(e).fontSize)}; };
            return {nav: rect(".xlc-gm-phone-nav-item"), searchInput: rect(".xlc-search-input")};
        });
        assert.ok(mainTypeTouch.nav.fs >= 12, `底栏标签字号应 ≥12px，实际 ${mainTypeTouch.nav.fs}`);
        assert.ok(mainTypeTouch.searchInput.h >= 44 && mainTypeTouch.searchInput.fs >= 16, "主搜索框应为 ≥44px 高 / ≥16px 字");
        await page.evaluate(() => document.querySelector(".xlc-gm-workspace").classList.add("xlc-gm-lexicon-active"));
        await page.waitForTimeout(150);
        const lexTypeTouch = await page.evaluate(() => {
            const rect = (sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height), fs: parseFloat(getComputedStyle(e).fontSize), afterH: parseFloat(getComputedStyle(e, "::after").height)}; };
            return {lexSearch: rect(".xlc-lexicon-search-input"), lexChip: rect(".xlc-lexicon-chip"), lexBtn: rect(".xlc-lexicon-btn")};
        });
        assert.ok(lexTypeTouch.lexSearch.h >= 44 && lexTypeTouch.lexSearch.fs >= 16, "词库搜索框应为 ≥44px 高 / ≥16px 字");
        // 孙堃 msg#23143 44px 审计（topic#203）：词库筛选 chip 视觉 30px + 透明 ::after 44px 热区。
        assert.ok(lexTypeTouch.lexChip.h >= 28 && lexTypeTouch.lexChip.h <= 34 && lexTypeTouch.lexChip.afterH >= 44 && lexTypeTouch.lexChip.fs >= 12, "词库筛选 chip 应为 30px 视觉 + ≥44px 透明热区 / ≥12px 字");
        assert.ok(lexTypeTouch.lexBtn.h >= 44, "词库按钮应 ≥44px 高");
        await page.evaluate(() => document.querySelector(".xlc-gm-workspace").classList.remove("xlc-gm-lexicon-active"));
        await page.waitForTimeout(100);

        await touchSwipeUp(page, context, ".xlc-gm-list-col");
        const mainTop = await page.evaluate(() => document.querySelector(".xlc-gm-list-col").scrollTop);
        assert.ok(mainTop > 100, `主列表触摸上滑后 scrollTop 应增加，实际 ${mainTop}`);

        // 2) 个人词库：真实 390 触摸上滑要能滚动到列表底部。
        await page.evaluate(() => document.querySelector(".xlc-gm-workspace").classList.add("xlc-gm-lexicon-active"));
        await page.waitForTimeout(200);
        const lexBefore = await page.evaluate(() => {
            const list = document.querySelector(".xlc-lexicon-list");
            return {top: list.scrollTop, scrollH: list.scrollHeight, clientH: list.clientHeight};
        });
        assert.ok(lexBefore.scrollH > lexBefore.clientH, "个人词库列表内容应超出可视高度");
        await touchSwipeUp(page, context, ".xlc-lexicon-list");
        const lexAfter = await page.evaluate(() => {
            const list = document.querySelector(".xlc-lexicon-list");
            return {top: list.scrollTop, scrollH: list.scrollHeight, clientH: list.clientHeight};
        });
        assert.ok(lexAfter.top > 100, `个人词库触摸上滑后 scrollTop 应增加，实际 ${lexAfter.top}`);
        assert.ok(lexAfter.top + lexAfter.clientH >= lexAfter.scrollH - 4 ||
            lexAfter.top > lexBefore.top + 100, "个人词库应能持续向下滚动");

        // 3) AI 生词/导出共用的弹窗 body：长内容应内部滚动，弹窗本体不整页横溢。
        await page.evaluate(() => {
            const overlay = document.createElement("div");
            overlay.className = "xlc-lexicon-modal xlc-dialog";
            overlay.innerHTML = `<div class="xlc-lexicon-dialog"><div class="xlc-lexicon-modal-head"><h3 class="xlc-lexicon-modal-title">AI 候选</h3></div>
              <div class="xlc-lexicon-modal-body">${Array.from({length: 30}, (_, i) => `<div class="xlc-lexicon-candidate">候选词条 ${i + 1}，用于验证长候选列表内部滚动。</div>`).join("")}</div>
              <div class="xlc-lexicon-modal-foot"><button class="xlc-lexicon-btn" type="button">确认入库</button></div></div>`;
            document.body.appendChild(overlay);
        });
        await page.waitForTimeout(200);
        const modalBefore = await page.evaluate(() => {
            const body = document.querySelector(".xlc-lexicon-modal-body");
            const dialog = document.querySelector(".xlc-lexicon-dialog");
            return {top: body.scrollTop, scrollH: body.scrollHeight, clientH: body.clientHeight,
                dialogH: Math.round(dialog.getBoundingClientRect().height), viewportH: window.innerHeight};
        });
        assert.ok(modalBefore.scrollH > modalBefore.clientH, "长候选列表应让弹窗 body 产生可滚动高度");
        assert.ok(modalBefore.dialogH <= modalBefore.viewportH, "弹窗高度不应超出 390×844 视口");
        await touchSwipeUp(page, context, ".xlc-lexicon-modal-body");
        const modalAfter = await page.evaluate(() => document.querySelector(".xlc-lexicon-modal-body").scrollTop);
        assert.ok(modalAfter > 100, `AI/导出弹窗 body 触摸上滑后 scrollTop 应增加，实际 ${modalAfter}`);
    } finally {
        await browser.close();
    }
});
