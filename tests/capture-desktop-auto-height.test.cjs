"use strict";
/* 常用-12 回归：桌面采集弹窗高度由内容驱动（不再写死 min(860px, 92vh) 留底部空白）。
   静态：capture-dialog.ts 桌面 height 必须为 "auto"，且 tokens-r187 保留 .xlc-capture-host 的
   max-height + body 内部滚动兜底。
   真实计算（Playwright 自带 headless shell）：按源码里的桌面 height 字面量渲染镜像 DOM——
   1440×900 内容少时容器高度贴合内容、操作栏下方空白 ≤ 24px；内容多时容器受 max-height 限制、
   body 内部滚动且保存/取消操作栏仍可见；390×844 移动端仍为 100dvh 满高、无横向溢出。 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const CAPTURE_TS = path.join(ROOT, "src", "ui", "capture-dialog.ts");
const TOKENS_SCSS = path.join(ROOT, "src", "styles", "tokens-r187.scss");

function readDesktopHeightLiteral() {
    const src = fs.readFileSync(CAPTURE_TS, "utf8");
    const m = /height:\s*isMobileModal\s*\?\s*"100dvh"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(src);
    return m ? m[1] : null;
}

function compileCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

function captureFixture(css, {width, height, expanded = false, tallTextarea = 0}) {
    const taStyle = `resize: vertical; min-height: 132px; max-height: 50vh;${tallTextarea ? ` height:${tallTextarea}px;` : ""}`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}.b3-dialog{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}*,*::before,*::after{animation:none!important;transition:none!important}</style></head>
<body class="b3-theme-light"><div class="b3-dialog xlc-sovereign-dialog xlc-gm-surface">
<div class="b3-dialog__container xlc-form-host xlc-capture-host xlc-gm-surface" style="width:${width};height:${height};">
 <div class="b3-dialog__header xlc-dialog-header--has-close">
  <div class="b3-dialog__title"><div class="lv-dialog-title-wrap" role="heading" aria-level="1"><span class="lv-dialog-title-icon"><svg><use href="#iconXlcCommon"></use></svg></span><span class="lv-dialog-title-text">新建常用语</span><span class="lv-dialog-title-pill" role="status">2026.12.71</span></div></div>
  <button type="button" class="xlc-dialog-close-btn" aria-label="关闭">×</button>
 </div>
 <div class="b3-dialog__body">
  <div class="xlc-form xlc-capture xlc-gm-surface" data-xlc-layout="graphite-mist-tiered">
   <div class="xlc-gm-cap-two-col xlc-gm-cap-two-col--title">
    <label class="xlc-form-field"><span class="xlc-form-label">标题</span><input class="b3-text-field xlc-form-title" data-xlc-control="capture.title" placeholder="例如：周报撰写通用模板" value="周报撰写通用模板"></label>
    <div class="xlc-form-field xlc-form-field--fixed"><label class="xlc-form-label" for="xlc-capture-field-type">类型</label>
     <div class="xlc-gm-type-chips" role="radiogroup" aria-label="类型">
      <button type="button" class="xlc-gm-type-chip is-active" role="radio" aria-checked="true">片段模板</button>
      <button type="button" class="xlc-gm-type-chip" role="radio" aria-checked="false">文档与块</button>
      <button type="button" class="xlc-gm-type-chip" role="radio" aria-checked="false">常用网址</button>
      <button type="button" class="xlc-gm-type-chip" role="radio" aria-checked="false">快捷命令</button>
     </div>
     <select id="xlc-capture-field-type" class="b3-select xlc-form-type xlc-gm-type-select" aria-label="类型"><option>片段模板</option></select>
    </div>
   </div>
   <label class="xlc-form-field"><span class="xlc-form-label"><span>正文内容</span></span>
    <textarea class="b3-text-field xlc-form-content" data-xlc-control="capture.content" rows="6" style="${taStyle}">本周完成：1. 需求评审；2. 联调上线；3. 复盘与下周计划。</textarea>
    <span class="xlc-form-counter" role="status">28 / 50000</span>
   </label>
   <div class="xlc-gm-cap-two-col">
    <label class="xlc-form-field"><span class="xlc-form-label">快捷简码 (:shortcode)</span><input class="b3-text-field xlc-form-shortcode" data-xlc-control="capture.shortcode" placeholder="如 :wk、:bug（选填）"><div class="xlc-gm-alias-feedback">可填简短字母组合（如 :zb），日后输入即秒搜</div></label>
    <label class="xlc-form-field"><span class="xlc-form-label">检索别名</span><input class="b3-text-field xlc-form-alias" data-xlc-control="capture.alias" placeholder="如：每周汇报、报销单（选填）"><div class="xlc-form-hint xlc-alias-hint" style="margin-top:3px;display:none"></div></label>
   </div>
   <div class="xlc-gm-fold-box"><button type="button" class="xlc-gm-fold-btn" data-xlc-control="capture.advanced.toggle" aria-expanded="${expanded}"><span>分组、标签、变量与补充说明（默认折叠，选填）</span><span class="xlc-gm-fold-arrow">${expanded ? "收起 ▴" : "展开 ▾"}</span></button>
    <div class="xlc-gm-fold-inner"${expanded ? "" : " hidden"}>
     <div class="xlc-form-row"><label class="xlc-form-field"><span class="xlc-form-label">标签</span><input class="b3-text-field xlc-form-tags"><span class="xlc-form-hint">多个标签用分号分隔</span></label><label class="xlc-form-field xlc-form-field--fixed"><span class="xlc-form-label">分类</span><input class="b3-text-field xlc-form-category"></label></div>
     <div class="xlc-form-hint">提示：采集内容仅保存在小驴常用专用库，不会修改原文。</div>
    </div>
   </div>
   <div class="xlc-form-actions xlc-gm-cap-foot" role="toolbar" aria-label="捕获表单操作栏">
    <span class="xlc-gm-cap-foot-note">点「取消」立即清空草稿；误按 Esc 或点遮罩自动保留防丢</span>
    <div class="xlc-gm-cap-foot-btns"><button type="button" class="b3-button" data-xlc-control="capture.cancel">取消</button><button type="button" class="b3-button xlc-btn-primary" data-xlc-control="capture.save">保存</button></div>
   </div>
  </div>
 </div>
</div></div></body></html>`;
}

function measureInPage() {
    const container = document.querySelector(".b3-dialog__container");
    const body = document.querySelector(".b3-dialog__body");
    const form = document.querySelector(".xlc-capture");
    const actions = document.querySelector(".xlc-capture > .xlc-form-actions");
    const cRect = container.getBoundingClientRect();
    const bRect = body.getBoundingClientRect();
    const fRect = form.getBoundingClientRect();
    const aRect = actions ? actions.getBoundingClientRect() : null;
    return {
        viewport: {w: window.innerWidth, h: window.innerHeight},
        container: {top: cRect.top, bottom: cRect.bottom, height: cRect.height, styleHeight: container.style.height, maxHeight: getComputedStyle(container).maxHeight},
        body: {height: bRect.height, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, overflowY: getComputedStyle(body).overflowY},
        formHeight: fRect.height,
        blankBelowActions: aRect ? Math.round((cRect.bottom - aRect.bottom) * 10) / 10 : null,
        actionsVisible: Boolean(aRect && aRect.top >= cRect.top - 0.5 && aRect.bottom <= cRect.bottom + 0.5),
        actionsInViewport: Boolean(aRect && aRect.top >= 0 && aRect.bottom <= window.innerHeight + 0.5),
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
}

test("常用-12 静态：桌面采集弹窗 height 为 auto（不再写死 860px），保留 max-height + 内部滚动兜底", () => {
    const literal = readDesktopHeightLiteral();
    assert.equal(literal, '"auto"', `桌面采集弹窗 height 必须为 "auto"，实际 ${literal}`);
    const captureSrc = fs.readFileSync(CAPTURE_TS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "");
    assert.equal(/min\(860px,\s*92vh\)/.test(captureSrc), false, "capture-dialog.ts 不再写死 min(860px, 92vh)");
    const tokens = fs.readFileSync(TOKENS_SCSS, "utf8");
    assert.match(tokens, /b3-dialog__container\.xlc-form-host\.xlc-capture-host\s*\{[\s\S]*?max-height:\s*calc\(100dvh - 24px\)[\s\S]*?flex-direction:\s*column/);
    assert.match(tokens, /b3-dialog__container\.xlc-form-host\.xlc-capture-host\s*\{[\s\S]*?>\s*:is\(\.b3-dialog__body,\s*\.b3-dialog__content\)\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?overflow-y:\s*auto/);
});

test("常用-12 真实计算：1440×900 采集弹窗内容驱动高度、长内容内部滚动；390 移动保持 100dvh", {timeout: 90_000}, async () => {
    const literal = readDesktopHeightLiteral();
    assert.ok(literal, "必须能从 capture-dialog.ts 读到桌面 height 字面量");
    const desktopHeight = JSON.parse(literal);
    const css = compileCss();
    const browser = await chromium.launch({headless: true});
    try {
        const desktop = await browser.newContext({viewport: {width: 1440, height: 900}});
        // 内容少：容器高度由内容驱动，底部不再留 ~180px 空白。
        const shortPage = await desktop.newPage();
        await shortPage.setContent(captureFixture(css, {width: "min(620px, 92vw)", height: desktopHeight}), {waitUntil: "load"});
        await shortPage.waitForTimeout(100);
        const short = await shortPage.evaluate(measureInPage);
        await shortPage.close();
        assert.ok(short.container.height <= 720, `内容少时容器高度应由内容驱动（≤720px），实际 ${Math.round(short.container.height)}px`);
        assert.ok(short.blankBelowActions <= 24, `操作栏下方空白应收掉（≤24px，仅保留 body 内边距），实际 ${short.blankBelowActions}px`);
        assert.equal(short.actionsVisible, true, "保存/取消操作栏必须在容器内可见");
        assert.equal(short.docOverflow, false, "1440 页面不得横向溢出");

        // 内容多：受 max-height 限制在视口内，body 内部滚动，操作栏仍可见。
        const longPage = await desktop.newPage();
        await longPage.setContent(captureFixture(css, {width: "min(620px, 92vw)", height: desktopHeight, expanded: true, tallTextarea: 620}), {waitUntil: "load"});
        await longPage.waitForTimeout(100);
        const long = await longPage.evaluate(measureInPage);
        await longPage.close();
        await desktop.close();
        assert.ok(long.container.height <= 900 - 20, `内容多时容器高度必须受视口约束（≤880px），实际 ${Math.round(long.container.height)}px`);
        assert.ok(long.body.scrollHeight > long.body.clientHeight + 20, `内容多时 body 必须内部滚动（scrollHeight ${long.body.scrollHeight} vs clientHeight ${long.body.clientHeight}）`);
        assert.equal(long.actionsVisible, true, "长内容时粘底操作栏仍必须在容器内可见");
        assert.equal(long.docOverflow, false, "长内容下 1440 页面不得横向溢出");

        // 390×844 移动采集弹窗：height:100dvh 不受桌面 auto 影响。
        const mobile = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 3,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const mp = await mobile.newPage();
        await mp.setContent(captureFixture(css, {width: "100vw", height: "100dvh"}), {waitUntil: "load"});
        await mp.waitForTimeout(100);
        const m = await mp.evaluate(measureInPage);
        await mobile.close();
        assert.ok(m.container.height >= 840 && m.container.height <= 846, `390 移动采集弹窗应保持满高 100dvh，实际 ${Math.round(m.container.height)}px`);
        assert.equal(m.docOverflow, false, "390 移动采集弹窗不得横向溢出");
    } finally {
        await browser.close();
    }
});

test("v2026.12.51 走查返修：移动采集弹窗底部安全区单一拥有者 + 折叠栏单行不裁切", {timeout: 90_000}, async () => {
    const css = compileCss();
    // 内部粘底操作栏不得再消费 safe-area-inset-bottom，底部安全区只由外层宿主（form-host / mobile-modal）消费。
    const captureActionsRules = [...css.matchAll(/\.xlc-capture\s*>\s*\.xlc-form-actions\s*\{([^}]*)\}/g)];
    assert.ok(captureActionsRules.length >= 2, "应同时存在基础与矮屏两条 .xlc-capture > .xlc-form-actions 规则");
    for (const [, body] of captureActionsRules) {
        assert.doesNotMatch(body, /safe-area-inset-bottom/, "嵌套的 .xlc-capture > .xlc-form-actions 不得再消费底部安全区");
    }
    assert.match(css, /\.b3-dialog__container\.xlc-mobile-modal\s*\{[^}]*padding-bottom:\s*env\(safe-area-inset-bottom,\s*0px\)\s*!important/);

    const browser = await chromium.launch({headless: true});
    try {
        const mobile = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 3,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const withMobileModal = (input) => input.replace(
            'class="b3-dialog__container xlc-form-host xlc-capture-host xlc-gm-surface"',
            'class="b3-dialog__container xlc-mobile-modal xlc-form-host xlc-capture-host xlc-gm-surface"',
        );

        // 1) 默认 390×844：折叠栏单行省略，整块位于粘底操作栏上方，文本不被裁切。
        const page = await mobile.newPage();
        await page.setContent(withMobileModal(captureFixture(css, {width: "100vw", height: "100dvh"})), {waitUntil: "load"});
        await page.waitForTimeout(100);
        const mobileLayout = await page.evaluate(() => {
            const foldBox = document.querySelector(".xlc-gm-fold-box");
            const btn = document.querySelector(".xlc-gm-fold-btn");
            const title = btn.children[0];
            const arrow = btn.children[1];
            const actions = document.querySelector(".xlc-capture > .xlc-form-actions");
            const titleStyle = getComputedStyle(title);
            const arrowStyle = getComputedStyle(arrow);
            const titleRect = title.getBoundingClientRect();
            const btnRect = btn.getBoundingClientRect();
            return {
                foldBoxBottom: foldBox.getBoundingClientRect().bottom,
                actionsTop: actions.getBoundingClientRect().top,
                titleWhiteSpace: titleStyle.whiteSpace,
                titleOverflow: titleStyle.overflow,
                titleTextOverflow: titleStyle.textOverflow,
                titleClientHeight: title.clientHeight,
                titleScrollHeight: title.scrollHeight,
                titleInsideButton: titleRect.top >= btnRect.top && titleRect.bottom <= btnRect.bottom,
                arrowWhiteSpace: arrowStyle.whiteSpace,
                arrowInsideButton: arrow.getBoundingClientRect().right <= btnRect.right + 0.5,
            };
        });
        await page.close();
        assert.ok(mobileLayout.foldBoxBottom <= mobileLayout.actionsTop + 0.5, `折叠栏不得被粘底操作栏遮挡（foldBottom=${mobileLayout.foldBoxBottom}, actionsTop=${mobileLayout.actionsTop}）`);
        assert.equal(mobileLayout.titleWhiteSpace, "nowrap");
        assert.equal(mobileLayout.titleOverflow, "hidden");
        assert.equal(mobileLayout.titleTextOverflow, "ellipsis");
        assert.ok(mobileLayout.titleScrollHeight <= mobileLayout.titleClientHeight + 1, "折叠栏标题必须保持单行，不得纵向裁切");
        assert.equal(mobileLayout.titleInsideButton, true, "折叠栏标题必须完整落在按钮高度内");
        assert.equal(mobileLayout.arrowWhiteSpace, "nowrap");
        assert.equal(mobileLayout.arrowInsideButton, true, "「展开 ▾」箭头不得被挤出按钮");

        // 2) 模拟底部安全区 34px：仅外层宿主获得 34px，内部操作栏保持 0，不叠加。
        const css34 = css.replace(/env\(safe-area-inset-bottom,\s*0px\)/g, "34px");
        const safePage = await mobile.newPage();
        await safePage.setContent(withMobileModal(captureFixture(css34, {width: "100vw", height: "100dvh"})), {waitUntil: "load"});
        await safePage.waitForTimeout(100);
        const safeArea = await safePage.evaluate(() => {
            const host = document.querySelector(".b3-dialog__container");
            const actions = document.querySelector(".xlc-capture > .xlc-form-actions");
            return {hostPaddingBottom: getComputedStyle(host).paddingBottom, actionsPaddingBottom: getComputedStyle(actions).paddingBottom};
        });
        await safePage.close();
        await mobile.close();
        assert.equal(safeArea.hostPaddingBottom, "34px", "底部安全区应由外层宿主唯一消费");
        assert.equal(safeArea.actionsPaddingBottom, "0px", "内部操作栏不得重复消费底部安全区");
    } finally {
        await browser.close();
    }
});
