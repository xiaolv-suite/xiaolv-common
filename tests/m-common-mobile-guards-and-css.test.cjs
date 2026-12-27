"use strict";
// M-Common (v2026.12.51): 移动端弹窗禁自动聚焦软键盘 + 词库提示条安全区 + roots 选择器去重。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");
const {build: esbuildBuild} = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function compileIndexCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

function topLevelBlockBodies(source, selector) {
    const bodies = [];
    const marker = `\n${selector} {`;
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        if (start < 0) break;
        const open = start + marker.length - 1;
        const close = source.indexOf("}", open);
        if (close < 0) break;
        bodies.push(source.slice(open + 1, close));
        from = close + 1;
    }
    return bodies;
}

test("M-Common 7 处 Class A：移动端初始焦点不落在 INPUT/TEXTAREA/SELECT，桌面分支保持原样", () => {
    const capture = read("src/ui/capture-dialog.ts");
    assert.match(capture, /const mobileInitialFocus = isMobileModal\s*\?\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\s*:\s*null;/);
    assert.match(capture, /initialFocus: isMobileModal \? mobileInitialFocus : \(contentEl as HTMLElement\)/);
    assert.match(capture, /if \(!isMobileModal\) \(contentEl as HTMLTextAreaElement\)\.focus\(\);/);

    const dialogDom = read("src/ui/dialog-dom.ts");
    assert.match(dialogDom, /const mobileInitialFocus = isMobile\s*\?\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\s*:\s*null;/);
    assert.match(dialogDom, /initialFocus: isMobile \? mobileInitialFocus : input/);
    assert.match(dialogDom, /if \(!isMobile\) \{\s*setTimeout\(\(\) => \{\s*input\.focus\(\);\s*if \(typeof input\.select === "function"\) input\.select\(\);\s*\}, 0\);\s*\}/);

    const quickEdit = read("src/ui/quick-edit.ts");
    assert.match(quickEdit, /if \(isMobileModal\) \{\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\.focus\(\);\s*\} else \{\s*textarea\.focus\(\);\s*\}/);

    const promote = read("src/ui/promote-clip.ts");
    assert.match(promote, /let closed = false;\s*let focusTimer: ReturnType<typeof setTimeout> \| null = null;/);
    assert.match(promote, /destroyCallback: \(\) => \{\s*closed = true;\s*if \(focusTimer !== null\) \{\s*clearTimeout\(focusTimer\);\s*focusTimer = null;\s*\}/);
    assert.match(promote, /focusTimer = setTimeout\(\(\) => \{\s*focusTimer = null;\s*if \(closed \|\| !dialog\.element\?\.isConnected\) return;\s*if \(isMobileModal\) \{\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\.focus\(\);\s*\} else \{\s*scInput\.focus\(\);\s*\}\s*\}, 60\);/);

    const variable = read("src/ui/variable-form.ts");
    assert.match(variable, /const mobileInitialFocus = isMobileModal \? \(headCloseBtn \?\? cancelBtn\) : null;/);
    assert.match(variable, /initialFocus: isMobileModal \? mobileInitialFocus : \(inputs\[0\] \?\? root\)/);
    assert.match(variable, /if \(!isMobileModal\) inputs\[0\]\?\.focus\(\);/);

    const csv = read("src/ui/csv-tsv-wizard.ts");
    assert.match(csv, /if \(isMobileModal\) \{\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\.focus\(\);\s*\} else \{\s*ta\.focus\(\);\s*\}/);

    const discovery = read("src/ui/discovery-dialog.ts");
    assert.match(discovery, /const isMobileSaveView = isMobileDialogViewport\(\);/);
    assert.match(discovery, /if \(isMobileSaveView\) \{\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancel\)\.focus\(\);\s*return;\s*\}\s*input\.focus\(\);\s*input\.select\(\);/);
});

test("M-Common 词库提示条：移动端底部安全区 + 单行省略，父容器不重复叠加 safe-area", () => {
    const scss = read("src/styles/_lexicon.scss");
    assert.match(scss, /\.xlc-lexicon-inline-toast\s*\{[\s\S]*?bottom:\s*max\(14px,\s*calc\(10px \+ env\(safe-area-inset-bottom,\s*0px\)\)\);[\s\S]*?white-space:\s*nowrap;[\s\S]*?overflow:\s*hidden;[\s\S]*?text-overflow:\s*ellipsis;/);
    for (const selector of [".xlc-lexicon", ".xlc-lexicon-shell", ".xlc-lexicon-host"]) {
        const bodies = topLevelBlockBodies(scss, selector);
        assert.ok(bodies.length > 0, `应存在 ${selector} 规则`);
        for (const body of bodies) {
            assert.doesNotMatch(body, /safe-area-inset-bottom/, `${selector} 不应叠加 safe-area-inset-bottom`);
        }
    }
    const css = compileIndexCss();
    const rule = /\.xlc-lexicon-inline-toast\s*\{([^}]*)\}/.exec(css);
    assert.ok(rule, "编译产物应包含 .xlc-lexicon-inline-toast 规则");
    assert.match(rule[1], /bottom:\s*max\(14px,\s*(?:calc\()?10px \+ env\(safe-area-inset-bottom,\s*0px\)\)\)?/);
    assert.match(rule[1], /white-space:\s*nowrap/);
    assert.match(rule[1], /text-overflow:\s*ellipsis/);
    assert.match(scss, /\.xlc-lexicon-inline-toast\.is-error:is\(\[data-theme-mode="dark"\],\s*\.b3-theme-dark,\s*\[data-theme="dark"\]\)\s*\{\s*color:\s*#240b10;/);
});

test("M-Common 深色错误词库提示条对比度 ≥ 4.5:1", {timeout: 90_000}, async () => {
    const css = compileIndexCss();
    const html = `<!doctype html><html data-theme-mode="dark"><head><meta charset="utf-8"><style>${css}</style></head>
<body class="b3-theme-dark body--dark"><div class="xlc-dialog" data-theme-mode="dark"><div class="xlc-lexicon"><div class="xlc-lexicon-shell">
  <div class="xlc-lexicon-inline-toast is-visible is-error" role="status">写入未完成，请重试。</div>
</div></div></div></body></html>`;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}});
        const page = await context.newPage();
        await page.setContent(html, {waitUntil: "load"});
        const colors = await page.evaluate(() => {
            const el = document.querySelector(".xlc-lexicon-inline-toast");
            const cs = getComputedStyle(el);
            return {color: cs.color, bg: cs.backgroundColor};
        });
        const parse = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = (rgb) => {
            const c = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        const L1 = lum(parse(colors.color));
        const L2 = lum(parse(colors.bg));
        const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        assert.ok(ratio >= 4.5, `dark error toast contrast ${ratio.toFixed(2)} < 4.5 (${JSON.stringify(colors)})`);
        await context.close();
    } finally {
        await browser.close();
    }
});

test("M-Common roots 去重：嵌套 :is() 保留 15 个根选择器且不再重复 .b3-dialog__container 前缀", () => {
    const tokens = read("src/styles/tokens-r187.scss");
    const rootsLine = /^\$roots:\s*"([^"]+)";/m.exec(tokens);
    assert.ok(rootsLine, "tokens-r187.scss 应定义 $roots");
    assert.match(rootsLine[1], /\.b3-dialog__container:is\(\.xlc-dialog-host,\s*\.xlc-form-host,\s*\.xlc-varform-host,\s*\.xlc-sheet,\s*\.xlc-sync-diff-modal,\s*\.xlc-mobile-modal\)/);
    assert.doesNotMatch(rootsLine[1], /\.b3-dialog__container\.[a-z-]+,/, "根选择器列表不应再逐项重复 .b3-dialog__container 前缀");

    const tokensCss = sass.compile(path.join(ROOT, "src", "styles", "tokens-r187.scss"), {style: "expanded"}).css;
    assert.match(tokensCss, /\.b3-dialog__container:is\(\.xlc-dialog-host,\s*\.xlc-form-host,\s*\.xlc-varform-host,\s*\.xlc-sheet,\s*\.xlc-sync-diff-modal,\s*\.xlc-mobile-modal\)/);
    // 结构/等价性断言：不再绑定具体展开次数；来源选择器本身不得残留逐项前缀。
    const nestedHosts = /\.b3-dialog__container:is\(([^)]+)\)/.exec(rootsLine[1])?.[1]
        .split(",").map((part) => part.trim()).filter(Boolean) ?? [];
    assert.deepEqual(nestedHosts, ["xlc-dialog-host", "xlc-form-host", "xlc-varform-host", "xlc-sheet", "xlc-sync-diff-modal", "xlc-mobile-modal"].map((c) => `.${c}`));
    const flatRoots = rootsLine[1].replace(/\.b3-dialog__container:is\([^)]+\)/, "").split(",").map((part) => part.trim()).filter(Boolean);
    assert.equal(flatRoots.length, 9, "嵌套宿主组之外应保留 9 个独立根选择器");
    assert.doesNotMatch(rootsLine[1], /\.b3-dialog__container\.[a-z-]+/);
    const nestedRootPrefix = (tokensCss.match(/\.b3-dialog__container:is\(\.xlc-dialog-host/g) ?? []).length;
    assert.ok(nestedRootPrefix > 0, "编译产物应使用嵌套 :is() 根前缀");
});

test("M-Common CSS 实际匹配：15 个根命中设计令牌、普通容器不命中；390 提示条不横向溢出", {timeout: 90_000}, async () => {
    const css = compileIndexCss();
    const rootClasses = [
        "xlc-dialog", "xlc-form", "xlc-varform", "xlc-dock", "xlc-dock-menu",
        "xlc-quick-popover", "xlc-menu", "xlc-copy-format-menu", "xlc-mini-preview-popover",
    ];
    const hostClasses = [
        "xlc-dialog-host", "xlc-form-host", "xlc-varform-host", "xlc-sheet",
        "xlc-sync-diff-modal", "xlc-mobile-modal",
    ];
    const rootHtml = rootClasses.map((cls) => `<div class="${cls}" data-root="${cls}"></div>`).join("")
        + hostClasses.map((cls) => `<div class="b3-dialog__container ${cls}" data-root="${cls}"></div>`).join("")
        + `<div class="b3-dialog__container" data-root="plain-container"></div><div class="unrelated" data-root="unrelated"></div>`;
    const fixture = `<!doctype html><html class="b3-theme-light"><head><meta charset="utf-8"><style>${css}</style>
<style>html,body{margin:0;height:100%}[data-root]{height:0;overflow:hidden}.xlc-lexicon{position:fixed;inset:0}</style></head>
<body class="b3-theme-light">${rootHtml}
<div class="xlc-lexicon"><div class="xlc-lexicon-shell">
  <div class="xlc-lexicon-inline-toast is-visible" role="status">词库保存成功：已更新 1 个词条，并同步到个人词库与简码索引</div>
</div></div>
</body></html>`;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}});
        const page = await context.newPage();
        await page.setContent(fixture, {waitUntil: "load"});
        const result = await page.evaluate(({rootClasses, hostClasses}) => {
            const tokenValue = (el) => getComputedStyle(el).getPropertyValue("--xlc-canvas").trim();
            const matched = [];
            const missed = [];
            for (const el of document.querySelectorAll("[data-root]")) {
                const key = el.dataset.root;
                const shouldMatch = rootClasses.includes(key) || hostClasses.includes(key);
                if (shouldMatch) (tokenValue(el) ? matched : missed).push(key);
            }
            const plainMatched = ["plain-container", "unrelated"].filter((key) => tokenValue(document.querySelector(`[data-root="${key}"]`)));
            const toast = document.querySelector(".xlc-lexicon-inline-toast");
            const rect = toast.getBoundingClientRect();
            const style = getComputedStyle(toast);
            return {
                matchedCount: matched.length,
                missed,
                plainMatched,
                toast: {
                    left: rect.left, right: rect.right, bottom: rect.bottom,
                    width: rect.width, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
                    whiteSpace: style.whiteSpace, overflow: style.overflow,
                    textOverflow: style.textOverflow, textAlign: style.textAlign,
                    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
                },
            };
        }, {rootClasses, hostClasses});
        assert.equal(result.missed.length, 0, `未命中令牌的根：${result.missed.join(", ")}`);
        assert.equal(result.matchedCount, 15);
        assert.deepEqual(result.plainMatched, []);
        assert.ok(result.toast.left >= 0 && result.toast.right <= result.toast.viewportWidth + 1, JSON.stringify(result.toast));
        assert.ok(result.toast.bottom <= result.toast.viewportHeight + 1, JSON.stringify(result.toast));
        assert.equal(result.toast.whiteSpace, "nowrap");
        assert.equal(result.toast.overflow, "hidden");
        assert.equal(result.toast.textOverflow, "ellipsis");
        assert.equal(result.toast.overflowX, false);
        await context.close();
    } finally {
        await browser.close();
    }
});

test("M-Common P2 发现回执：移动单行紧凑可展开/收起（44×44 热区、无裁切、无嵌套滚动、纯文本回执正常换行、桌面不变）", {timeout: 90_000}, async () => {
    const src = read("src/ui/discovery-dialog.ts");
    assert.match(src, /classList\.remove\("is-expanded", "has-toggle"\)/);
    assert.match(src, /toggle\.dataset\.xlcDiscoveryAction = "toggle-receipt"/);
    assert.match(src, /classList\.toggle\("is-expanded"\)/);
    assert.match(src, /classList\.add\("has-toggle"\)/);
    assert.match(src, /this\.syncReceiptToggle\(\)/);
    assert.match(src, /this\.tx\(expanded \? "discoveryReceiptCollapse" : "discoveryReceiptExpand"\)/);
    assert.match(src, /discoveryReceiptExpand: "Expand receipt"/);
    assert.match(src, /discoveryReceiptCollapse: "Collapse receipt"/);
    assert.match(src, /this\.receipt\.classList\.add\("is-expanded"\)/);
    assert.match(src, /this\.expandReceipt\(\);/);
    assert.match(src, /querySelectorAll<HTMLButtonElement>\("button:not\(\[data-xlc-discovery-action='toggle-receipt'\]\)"\)/);
    assert.match(src, /this\.receipt\.appendChild\(toggle\);\s*this\.receipt\.appendChild\(body\);/);
    const zh = JSON.parse(read("src/i18n/zh-CN.json"));
    const en = JSON.parse(read("src/i18n/en.json"));
    assert.equal(typeof zh.discoveryReceiptExpand, "string");
    assert.equal(typeof zh.discoveryReceiptCollapse, "string");
    assert.equal(typeof en.discoveryReceiptExpand, "string");
    assert.equal(typeof en.discoveryReceiptCollapse, "string");

    const css = compileIndexCss();
    const longMessage = Array.from({length: 8}, (_, i) => `第 ${i + 1} 行：已加入常用库；原笔记未修改，候选内容已同步。`).join("\n");
    const mobileFixture = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${css}</style>
<style>html,body{margin:0;height:100%}</style></head>
<body class="b3-theme-light"><div class="b3-dialog__container xlc-discovery-host"><div class="xlc-form xlc-discovery">
  <div class="xlc-discovery-receipt has-toggle" role="status"><strong>收录回执</strong>
    <button type="button" class="xlc-discovery-receipt-toggle" data-xlc-discovery-action="toggle-receipt" aria-expanded="false">展开回执</button>
    <div>${longMessage}</div>
    <button type="button" class="b3-button xlc-btn-ghost" data-xlc-discovery-action="undo-batch">撤销本批新增</button>
  </div>
  <div class="xlc-discovery-receipt" id="retry-receipt" role="status"><span>Add failed: the discovery session has expired and candidate content was released. Rescan the current document to continue.</span></div>
</div></div></body></html>`;
    const desktopFixture = mobileFixture;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}});
        const page = await context.newPage();
        await page.setContent(mobileFixture, {waitUntil: "load"});
        const collapsed = await page.evaluate(() => {
            const receipt = document.querySelector(".xlc-discovery-receipt.has-toggle");
            const body = receipt.querySelector("div");
            const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
            const undo = receipt.querySelector("[data-xlc-discovery-action='undo-batch']");
            const rr = receipt.getBoundingClientRect();
            const br = body.getBoundingClientRect();
            const tr = toggle.getBoundingClientRect();
            return {
                height: rr.height, width: rr.width, left: rr.left, right: rr.right,
                display: getComputedStyle(receipt).display,
                overflow: getComputedStyle(receipt).overflow,
                toggleDisplay: getComputedStyle(toggle).display,
                toggleText: toggle.textContent,
                toggleRect: {left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom, width: tr.width, height: tr.height},
                toggleScrollWidth: toggle.scrollWidth,
                receiptRect: {left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom},
                undoDisplay: getComputedStyle(undo).display,
                bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                bodyOverflow: getComputedStyle(body).overflow,
                bodyTextOverflow: getComputedStyle(body).textOverflow,
                bodyScrollWidth: body.scrollWidth, bodyClientWidth: body.clientWidth,
                bodyLeft: br.left, bodyRight: br.right, toggleLeft: tr.left,
                retry: (() => {
                    const r = document.querySelector("#retry-receipt");
                    const rect = r.getBoundingClientRect();
                    const cs = getComputedStyle(r);
                    return {height: rect.height, left: rect.left, right: rect.right, whiteSpace: cs.whiteSpace, overflow: cs.overflow, scrollWidth: r.scrollWidth, clientWidth: r.clientWidth};
                })(),
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.ok(collapsed.height >= 44 && collapsed.height <= 52, `collapsed receipt should keep 44px touch height: ${JSON.stringify(collapsed)}`);
        assert.equal(collapsed.display, "flex");
        assert.equal(collapsed.overflow, "visible");
        assert.ok(["flex", "inline-flex"].includes(collapsed.toggleDisplay), `collapsed toggle visible: ${JSON.stringify(collapsed)}`);
        assert.ok(collapsed.toggleRect.width >= 44 && collapsed.toggleRect.height >= 44, `toggle must be >=44x44: ${JSON.stringify(collapsed.toggleRect)}`);
        assert.ok(collapsed.toggleRect.width >= collapsed.toggleScrollWidth - 0.5, `toggle label must fit inside its hit box: ${JSON.stringify({rect: collapsed.toggleRect, scrollWidth: collapsed.toggleScrollWidth})}`);
        assert.ok(collapsed.toggleRect.left >= collapsed.receiptRect.left - 0.5 && collapsed.toggleRect.right <= collapsed.receiptRect.right + 0.5 && collapsed.toggleRect.top >= collapsed.receiptRect.top - 0.5 && collapsed.toggleRect.bottom <= collapsed.receiptRect.bottom + 0.5, `toggle must not be clipped: ${JSON.stringify(collapsed)}`);
        assert.equal(collapsed.toggleText, "展开回执");
        assert.equal(collapsed.undoDisplay, "none");
        assert.equal(collapsed.bodyWhiteSpace, "nowrap");
        assert.equal(collapsed.bodyOverflow, "hidden");
        assert.equal(collapsed.bodyTextOverflow, "ellipsis");
        assert.ok(collapsed.bodyScrollWidth > collapsed.bodyClientWidth, "long receipt body should ellipsize");
        assert.ok(collapsed.bodyLeft >= collapsed.receiptRect.left - 0.5 && collapsed.bodyRight <= collapsed.toggleLeft + 0.5, JSON.stringify(collapsed));
        assert.ok(collapsed.retry.height > 40, `retry receipt should wrap instead of single-line clipping: ${JSON.stringify(collapsed.retry)}`);
        assert.ok(collapsed.retry.whiteSpace !== "nowrap", `retry receipt must not be forced nowrap: ${JSON.stringify(collapsed.retry)}`);
        assert.ok(collapsed.retry.scrollWidth <= collapsed.retry.clientWidth + 1, `retry receipt should not clip horizontally: ${JSON.stringify(collapsed.retry)}`);
        assert.equal(collapsed.docOverflow, false);

        const expanded = await page.evaluate(() => {
            const receipt = document.querySelector(".xlc-discovery-receipt.has-toggle");
            receipt.classList.add("is-expanded");
            const body = receipt.querySelector("div");
            const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
            const undo = receipt.querySelector("[data-xlc-discovery-action='undo-batch']");
            const rr = receipt.getBoundingClientRect();
            const tr = toggle.getBoundingClientRect();
            return {
                height: rr.height, display: getComputedStyle(receipt).display,
                overflow: getComputedStyle(receipt).overflow,
                maxHeight: getComputedStyle(receipt).maxHeight,
                scrollHeight: receipt.scrollHeight, clientHeight: receipt.clientHeight,
                undoDisplay: getComputedStyle(undo).display,
                bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                bodyTextOverflow: getComputedStyle(body).textOverflow,
                toggleDisplay: getComputedStyle(toggle).display,
                toggleRect: {left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom, width: tr.width, height: tr.height},
                toggleScrollWidth: toggle.scrollWidth,
                receiptRect: {left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom},
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.equal(expanded.display, "block");
        assert.equal(expanded.overflow, "visible");
        assert.equal(expanded.maxHeight, "none");
        assert.ok(expanded.height > 110, `expanded receipt should not be capped at 110px: ${JSON.stringify({collapsed, expanded})}`);
        assert.ok(expanded.scrollHeight <= expanded.clientHeight + 1, `expanded receipt should not create nested scroll: ${JSON.stringify(expanded)}`);
        assert.equal(expanded.undoDisplay, "inline-flex");
        assert.equal(expanded.bodyWhiteSpace, "pre-wrap");
        assert.equal(expanded.bodyTextOverflow, "clip");
        assert.ok(["flex", "inline-flex"].includes(expanded.toggleDisplay), `expanded toggle visible: ${JSON.stringify(expanded)}`);
        assert.ok(expanded.toggleRect.width >= 44 && expanded.toggleRect.height >= 44 && expanded.toggleRect.width >= expanded.toggleScrollWidth - 0.5, `expanded toggle label fit: ${JSON.stringify(expanded)}`);
        assert.ok(expanded.toggleRect.left >= expanded.receiptRect.left - 0.5 && expanded.toggleRect.right <= expanded.receiptRect.right + 0.5, JSON.stringify(expanded));
        assert.equal(expanded.docOverflow, false);
        await context.close();

        const desktopContext = await browser.newContext({viewport: {width: 1440, height: 900}});
        const desktopPage = await desktopContext.newPage();
        await desktopPage.setContent(desktopFixture, {waitUntil: "load"});
        const desktop = await desktopPage.evaluate(() => {
            const receipt = document.querySelector(".xlc-discovery-receipt.has-toggle");
            const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
            return {
                receiptDisplay: getComputedStyle(receipt).display,
                toggleDisplay: getComputedStyle(toggle).display,
                receiptOverflow: getComputedStyle(receipt).overflow,
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.equal(desktop.receiptDisplay, "block");
        assert.equal(desktop.toggleDisplay, "none");
        assert.equal(desktop.docOverflow, false);
        await desktopContext.close();
    } finally {
        await browser.close();
    }
});

test("M-Common 真实 DOM：promote 移动聚焦/60ms 快关不聚焦、variable 移动聚焦关闭钮、发现回执点击切换与 showRetryReceipt 换行", {timeout: 120_000}, async () => {
    const css = compileIndexCss();
    const stub = `
export const getFrontend = () => (window.__xlcFrontend || "desktop");
export const Dialog = window.__MockDialog;
export const confirm = () => true;
export const showMessage = () => {};
export const openTab = () => {};
export const fetchSyncPost = async () => ({code:0,data:null});
export const Menu = class {};
`;
    const built = await esbuildBuild({
        stdin: {
            contents: `import * as promote from "./src/ui/promote-clip.ts";
import * as variable from "./src/ui/variable-form.ts";
import * as discovery from "./src/ui/discovery-dialog.ts";
window.__xlcMods = {promote, variable, discovery};`,
            resolveDir: ROOT,
            loader: "ts",
            sourcefile: "xlc-mobile-dom-entry.ts",
        },
        bundle: true,
        write: false,
        format: "iife",
        platform: "browser",
        target: "es2020",
        minify: false,
        define: {"process.env.NODE_ENV": '"production"'},
        plugins: [{
            name: "siyuan-stub",
            setup(b) {
                b.onResolve({filter: /^siyuan$/}, () => ({path: "siyuan", namespace: "stub"}));
                b.onLoad({filter: /.*/, namespace: "stub"}, () => ({contents: stub, loader: "js"}));
            },
        }],
    });
    const bundleCode = built.outputFiles[0].text;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));
        await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>${css}</style></head><body class="b3-theme-light"></body></html>`, {waitUntil: "load"});
        await page.evaluate(() => {
            window.__MockDialog = class {
                constructor(opts = {}) {
                    this._opts = opts;
                    this.destroyed = false;
                    const el = document.createElement("div");
                    el.className = "b3-dialog";
                    const c = document.createElement("div");
                    c.className = "b3-dialog__container";
                    const h = document.createElement("div");
                    h.className = "b3-dialog__header";
                    const t = document.createElement("div");
                    t.className = "b3-dialog__title";
                    h.appendChild(t);
                    const b = document.createElement("div");
                    b.className = "b3-dialog__body";
                    c.append(h, b);
                    el.appendChild(c);
                    document.body.appendChild(el);
                    this.element = el;
                }
                destroy() {
                    if (this.destroyed) return;
                    this.destroyed = true;
                    this.element.remove();
                    this._opts.destroyCallback?.();
                }
            };
        });
        await page.addScriptTag({content: bundleCode});
        const result = await page.evaluate(async () => {
            const mods = window.__xlcMods;
            const t = (key, ...args) => {
                let text = String(key);
                for (const arg of args) text = text.replace("%s", arg);
                return text;
            };
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const focusCalls = [];
            const origFocus = HTMLElement.prototype.focus;
            HTMLElement.prototype.focus = function () {
                focusCalls.push({cls: String(this.className || ""), connected: this.isConnected});
                return origFocus.call(this);
            };
            try {
                const promoteOpts = {
                    t,
                    entry: {id: "clip-1", title: "测试片段", content: "正文", itemType: "snippet", tags: []},
                    categories: ["常用"],
                    entries: [],
                    onPromote: async () => true,
                };
                const promoteDlg = mods.promote.openPromoteClipDialog(promoteOpts);
                await wait(110);
                const promoteFocus = {
                    tag: document.activeElement?.tagName || "",
                    cls: String(document.activeElement?.className || ""),
                    mobile: Boolean(promoteDlg.element.querySelector(".b3-dialog__container")?.classList.contains("xlc-mobile-modal")),
                };
                promoteDlg.destroy();
                await wait(30);

                focusCalls.length = 0;
                const quick = mods.promote.openPromoteClipDialog(promoteOpts);
                quick.destroy();
                await wait(110);
                const quickClose = {focusCalls: [...focusCalls], dialogsLeft: document.querySelectorAll(".b3-dialog").length};

                mods.variable.openVariableFillCard({
                    t,
                    itemType: "markdown",
                    title: "测试变量",
                    fields: [{name: "主题", kind: "text"}, {name: "结论", kind: "text"}],
                    templateText: "会议主题：{{xlc:ask:主题}}\n参会结论：{{xlc:ask:结论}}",
                    onConfirm: () => {},
                });
                await wait(110);
                const varActive = document.activeElement;
                const variableFocus = {
                    tag: varActive?.tagName || "",
                    cls: String(varActive?.className || ""),
                    isFields: Boolean(varActive?.classList?.contains("xlc-varform-fields")),
                };
                document.querySelector(".xlc-varform-close")?.click();
                await wait(40);

                const noop = async () => ({ok: false, reason: "not-configured", message: "x"});
                const service = {
                    discoverCurrentDocument: noop,
                    discoverCurrentNotebook: noop,
                    discoverTree: noop,
                    discoverNotebook: noop,
                    discoverAllNotebooks: noop,
                    previewCandidate: noop,
                    addCandidate: noop,
                    closeSession: async () => ({ok: true}),
                    beginAddBatch: () => ({add: noop, finish: async () => ({ok: true})}),
                    finishAddBatch: async () => ({ok: true}),
                    requestScanStop: () => {},
                    undoBatch: noop,
                };
                const ctl = mods.discovery.openDiscoveryDialog(
                    {t, service, notify: () => {}, listNotebooks: async () => [], searchDocs: async () => []},
                    {docId: "20260101000000-abcdefg", scope: "document"},
                );
                await wait(100);
                ctl.setReceipt("已加入常用库：第一段真机验收正文，可用于就地快编测试。已加入常用库：第二段辅助内容，确认文档结构正常；原笔记未修改。", false, []);
                await wait(60);
                const receipt = document.querySelector(".xlc-discovery-receipt");
                const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
                const body = receipt.querySelector("div");
                const rr = receipt.getBoundingClientRect();
                const tr = toggle.getBoundingClientRect();
                const br = body.getBoundingClientRect();
                const collapsedUndo = receipt.querySelector("[data-xlc-discovery-action='undo-batch']");
                const collapsed = {
                    height: rr.height,
                    left: rr.left, right: rr.right,
                    overflow: getComputedStyle(receipt).overflow,
                    display: getComputedStyle(receipt).display,
                    toggleW: tr.width, toggleH: tr.height, toggleScrollW: toggle.scrollWidth,
                    toggleLeft: tr.left, toggleRight: tr.right, toggleTop: tr.top, toggleBottom: tr.bottom,
                    receiptTop: rr.top, receiptBottom: rr.bottom,
                    toggleAria: toggle.getAttribute("aria-expanded"),
                    toggleText: toggle.textContent,
                    bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                    bodyOverflow: getComputedStyle(body).overflow,
                    bodyTextOverflow: getComputedStyle(body).textOverflow,
                    bodyScrollWidth: body.scrollWidth, bodyClientWidth: body.clientWidth,
                    bodyLeft: br.left, bodyRight: br.right,
                    undoPresent: Boolean(collapsedUndo),
                    undoDisplay: collapsedUndo ? getComputedStyle(collapsedUndo).display : "missing",
                    docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                };
                toggle.click();
                await wait(30);
                const expandedToggleRect = toggle.getBoundingClientRect();
                const expanded = {
                    expanded: receipt.classList.contains("is-expanded"),
                    aria: toggle.getAttribute("aria-expanded"),
                    text: toggle.textContent,
                    toggleW: expandedToggleRect.width, toggleH: expandedToggleRect.height, toggleScrollW: toggle.scrollWidth,
                    height: receipt.getBoundingClientRect().height,
                    overflow: getComputedStyle(receipt).overflow,
                    maxHeight: getComputedStyle(receipt).maxHeight,
                    scrollHeight: receipt.scrollHeight, clientHeight: receipt.clientHeight,
                    bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                };
                toggle.click();
                await wait(30);
                const collapsedAgain = {
                    expanded: receipt.classList.contains("is-expanded"),
                    aria: toggle.getAttribute("aria-expanded"),
                    text: toggle.textContent,
                };

                ctl.setReceipt("内容相同，未自动收录；如仍要收录，请明确确认。", true, ["batch-1"]);
                await wait(40);
                const actionReceipt = document.querySelector(".xlc-discovery-receipt");
                const actionToggle = actionReceipt.querySelector(".xlc-discovery-receipt-toggle");
                const actionUndo = actionReceipt.querySelector("[data-xlc-discovery-action='undo-batch']");
                const actionState = {
                    expanded: actionReceipt.classList.contains("is-expanded"),
                    aria: actionToggle.getAttribute("aria-expanded"),
                    text: actionToggle.textContent,
                    undoDisplay: actionUndo ? getComputedStyle(actionUndo).display : "missing",
                    undoDisabled: actionUndo?.disabled,
                };

                ctl.setReceipt("内容相同，未自动收录；如仍要收录，请明确确认。", true);
                ctl.renderForceAction("candidate-a", "示例条目");
                const forceReceipt = document.querySelector(".xlc-discovery-receipt");
                const forceBtn = forceReceipt.querySelector("[data-xlc-discovery-action='force-same-content']");
                const forceState = {
                    expanded: forceReceipt.classList.contains("is-expanded"),
                    text: forceReceipt.querySelector(".xlc-discovery-receipt-toggle")?.textContent || "",
                    forceDisplay: forceBtn ? getComputedStyle(forceBtn).display : "missing",
                };

                ctl.handleFailure({ok: false, reason: "source-changed", message: "source changed"}, "candidate-a");
                const retryPreviewReceipt = document.querySelector(".xlc-discovery-receipt");
                const retryPreviewBtn = retryPreviewReceipt.querySelector("[data-xlc-discovery-action='retry-preview']");
                const retryPreviewState = {
                    expanded: retryPreviewReceipt.classList.contains("is-expanded"),
                    text: retryPreviewReceipt.querySelector(".xlc-discovery-receipt-toggle")?.textContent || "",
                    retryDisplay: retryPreviewBtn ? getComputedStyle(retryPreviewBtn).display : "missing",
                };

                ctl.showRetryReceipt("Add failed: the discovery session has expired and candidate content was released. Rescan the current document to continue.");
                await wait(40);
                const retry = document.querySelector(".xlc-discovery-receipt");
                const retryRect = retry.getBoundingClientRect();
                const retryInfo = {
                    cls: retry.className,
                    hasToggle: Boolean(retry.querySelector(".xlc-discovery-receipt-toggle")),
                    height: retryRect.height,
                    whiteSpace: getComputedStyle(retry).whiteSpace,
                    overflow: getComputedStyle(retry).overflow,
                    scrollWidth: retry.scrollWidth, clientWidth: retry.clientWidth,
                    text: retry.textContent,
                };
                ctl.close(true);
                return {promoteFocus, quickClose, variableFocus, collapsed, expanded, collapsedAgain, actionState, forceState, retryPreviewState, retryInfo};
            } finally {
                HTMLElement.prototype.focus = origFocus;
            }
        });
        assert.deepEqual(pageErrors, [], `page errors: ${JSON.stringify(pageErrors)}`);
        assert.equal(result.promoteFocus.mobile, true);
        assert.equal(result.promoteFocus.tag, "BUTTON");
        assert.match(result.promoteFocus.cls, /xlc-dialog-close-btn/);
        assert.deepEqual(result.quickClose.focusCalls, [], "promote quick-close must clear the 60ms focus timer");
        assert.equal(result.quickClose.dialogsLeft, 0);
        assert.equal(result.variableFocus.tag, "BUTTON");
        assert.match(result.variableFocus.cls, /xlc-dialog-close-btn/);
        assert.equal(result.variableFocus.isFields, false, "variable-form must focus headCloseBtn rather than fieldsWrap");
        assert.ok(result.collapsed.height >= 44 && result.collapsed.height <= 52, `collapsed receipt height: ${JSON.stringify(result.collapsed)}`);
        assert.equal(result.collapsed.overflow, "visible");
        assert.equal(result.collapsed.display, "flex");
        assert.ok(result.collapsed.toggleW >= 44 && result.collapsed.toggleH >= 44, `toggle touch target: ${JSON.stringify(result.collapsed)}`);
        assert.ok(result.collapsed.toggleW >= result.collapsed.toggleScrollW - 0.5, `toggle label must fit inside background box: ${JSON.stringify(result.collapsed)}`);
        assert.ok(result.collapsed.toggleLeft >= result.collapsed.left - 0.5 && result.collapsed.toggleRight <= result.collapsed.right + 0.5 && result.collapsed.toggleTop >= result.collapsed.receiptTop - 0.5 && result.collapsed.toggleBottom <= result.collapsed.receiptBottom + 0.5, `toggle clipped: ${JSON.stringify(result.collapsed)}`);
        assert.equal(result.collapsed.toggleAria, "false");
        assert.equal(result.collapsed.toggleText, "Expand receipt");
        assert.equal(result.collapsed.bodyWhiteSpace, "nowrap");
        assert.equal(result.collapsed.bodyOverflow, "hidden");
        assert.equal(result.collapsed.bodyTextOverflow, "ellipsis");
        assert.ok(result.collapsed.bodyScrollWidth > result.collapsed.bodyClientWidth, "long receipt should ellipsize");
        assert.ok(result.collapsed.bodyLeft >= result.collapsed.left - 0.5 && result.collapsed.bodyRight <= result.collapsed.toggleLeft + 0.5, JSON.stringify(result.collapsed));
        assert.equal(result.collapsed.undoPresent, false, "message without undo batch should not render undo action");
        assert.equal(result.collapsed.docOverflow, false);
        assert.equal(result.expanded.expanded, true);
        assert.equal(result.expanded.aria, "true");
        assert.equal(result.expanded.text, "Collapse receipt");
        assert.ok(result.expanded.toggleW >= 44 && result.expanded.toggleH >= 44 && result.expanded.toggleW >= result.expanded.toggleScrollW - 0.5, `expanded toggle label fit: ${JSON.stringify(result.expanded)}`);
        assert.equal(result.expanded.overflow, "visible");
        assert.equal(result.expanded.maxHeight, "none");
        assert.ok(result.expanded.height > 110 && result.expanded.scrollHeight <= result.expanded.clientHeight + 1, `expanded receipt must not nest scroll: ${JSON.stringify(result.expanded)}`);
        assert.equal(result.collapsedAgain.expanded, false);
        assert.equal(result.collapsedAgain.aria, "false");
        assert.equal(result.collapsedAgain.text, "Expand receipt");
        assert.equal(result.actionState.expanded, true, "receipt with actions must default expanded");
        assert.equal(result.actionState.aria, "true");
        assert.equal(result.actionState.text, "Collapse receipt");
        assert.equal(result.actionState.undoDisplay, "inline-flex");
        assert.equal(result.actionState.undoDisabled, false);
        assert.equal(result.forceState.expanded, true, "force-same-content receipt must default expanded");
        assert.equal(result.forceState.text, "Collapse receipt");
        assert.equal(result.forceState.forceDisplay, "inline-flex");
        assert.equal(result.retryPreviewState.expanded, true, "retry-preview receipt must default expanded");
        assert.equal(result.retryPreviewState.text, "Collapse receipt");
        assert.equal(result.retryPreviewState.retryDisplay, "inline-flex");
        assert.equal(result.retryInfo.hasToggle, false);
        assert.ok(!result.retryInfo.cls.includes("has-toggle"));
        assert.ok(result.retryInfo.height > 40, `retry receipt should wrap: ${JSON.stringify(result.retryInfo)}`);
        assert.ok(result.retryInfo.scrollWidth <= result.retryInfo.clientWidth + 1, `retry receipt should not clip: ${JSON.stringify(result.retryInfo)}`);
        assert.match(result.retryInfo.text, /discovery session has expired/);
        await context.close();
    } finally {
        await browser.close();
    }
});
