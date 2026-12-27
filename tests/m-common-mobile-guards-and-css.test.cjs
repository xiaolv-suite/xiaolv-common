"use strict";
// M-Common (v2026.12.51): 移动端弹窗禁自动聚焦软键盘 + 词库提示条安全区 + roots 选择器去重。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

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
    assert.match(promote, /if \(isMobileModal\) \{\s*\(dialog\.element\.querySelector<HTMLElement>\("\.xlc-dialog-close-btn"\) \?\? cancelBtn\)\.focus\(\);\s*\} else \{\s*scInput\.focus\(\);\s*\}/);

    const variable = read("src/ui/variable-form.ts");
    assert.match(variable, /const mobileInitialFocus = isMobileModal \? fieldsWrap : null;/);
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
});

test("M-Common roots 去重：嵌套 :is() 保留 15 个根选择器且不再重复 .b3-dialog__container 前缀", () => {
    const tokens = read("src/styles/tokens-r187.scss");
    const rootsLine = /^\$roots:\s*"([^"]+)";/m.exec(tokens);
    assert.ok(rootsLine, "tokens-r187.scss 应定义 $roots");
    assert.match(rootsLine[1], /\.b3-dialog__container:is\(\.xlc-dialog-host,\s*\.xlc-form-host,\s*\.xlc-varform-host,\s*\.xlc-sheet,\s*\.xlc-sync-diff-modal,\s*\.xlc-mobile-modal\)/);
    assert.doesNotMatch(rootsLine[1], /\.b3-dialog__container\.[a-z-]+,/, "根选择器列表不应再逐项重复 .b3-dialog__container 前缀");

    const tokensCss = sass.compile(path.join(ROOT, "src", "styles", "tokens-r187.scss"), {style: "expanded"}).css;
    assert.match(tokensCss, /\.b3-dialog__container:is\(\.xlc-dialog-host,\s*\.xlc-form-host,\s*\.xlc-varform-host,\s*\.xlc-sheet,\s*\.xlc-sync-diff-modal,\s*\.xlc-mobile-modal\)/);
    const nestedRootPrefix = (tokensCss.match(/\.b3-dialog__container:is\(\.xlc-dialog-host/g) ?? []).length;
    assert.equal(nestedRootPrefix, 405, "roots 前缀应在编译产物中一致展开");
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

test("M-Common P2 发现回执：移动单行紧凑可展开/收起，展开后恢复明细与撤销按钮", {timeout: 90_000}, async () => {
    const src = read("src/ui/discovery-dialog.ts");
    assert.match(src, /classList\.remove\("is-expanded", "has-toggle"\)/);
    assert.match(src, /toggle\.dataset\.xlcDiscoveryAction = "toggle-receipt"/);
    assert.match(src, /classList\.toggle\("is-expanded"\)/);
    assert.match(src, /classList\.add\("has-toggle"\)/);
    assert.match(src, /this\.tx\(expanded \? "discoveryReceiptCollapse" : "discoveryReceiptExpand"\)/);
    const zh = JSON.parse(read("src/i18n/zh-CN.json"));
    const en = JSON.parse(read("src/i18n/en.json"));
    assert.equal(typeof zh.discoveryReceiptExpand, "string");
    assert.equal(typeof zh.discoveryReceiptCollapse, "string");
    assert.equal(typeof en.discoveryReceiptExpand, "string");
    assert.equal(typeof en.discoveryReceiptCollapse, "string");

    const css = compileIndexCss();
    const fixture = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${css}</style>
<style>html,body{margin:0;height:100%}</style></head>
<body class="b3-theme-light"><div class="b3-dialog__container xlc-discovery-host"><div class="xlc-form xlc-discovery">
  <div class="xlc-discovery-receipt has-toggle" role="status"><strong>收录回执</strong>
    <div>批量收录完成：新增 2，跳过 1，失败 0；这是一段用于验证移动端单行省略与展开收起的较长回执文本。</div>
    <button type="button" class="xlc-discovery-receipt-toggle" data-xlc-discovery-action="toggle-receipt" aria-expanded="false">展开回执</button>
    <button type="button" class="b3-button xlc-btn-ghost" data-xlc-discovery-action="undo-batch">撤销本批新增</button>
  </div>
</div></div></body></html>`;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}});
        const page = await context.newPage();
        await page.setContent(fixture, {waitUntil: "load"});
        const collapsed = await page.evaluate(() => {
            const receipt = document.querySelector(".xlc-discovery-receipt");
            const body = receipt.querySelector("div");
            const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
            const undo = receipt.querySelector("[data-xlc-discovery-action='undo-batch']");
            const rr = receipt.getBoundingClientRect();
            const br = body.getBoundingClientRect();
            return {
                height: rr.height, width: rr.width, left: rr.left, right: rr.right,
                display: getComputedStyle(receipt).display,
                toggleDisplay: getComputedStyle(toggle).display,
                toggleText: toggle.textContent,
                undoDisplay: getComputedStyle(undo).display,
                bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                bodyOverflow: getComputedStyle(body).overflow,
                bodyTextOverflow: getComputedStyle(body).textOverflow,
                bodyScrollWidth: body.scrollWidth, bodyClientWidth: body.clientWidth,
                bodyLeft: br.left, bodyRight: br.right, toggleLeft: toggle.getBoundingClientRect().left,
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.ok(collapsed.height <= 40, `collapsed receipt should be compact single-line: ${JSON.stringify(collapsed)}`);
        assert.equal(collapsed.display, "flex");
        assert.ok(["flex", "inline-flex"].includes(collapsed.toggleDisplay), `collapsed toggle visible: ${JSON.stringify(collapsed)}`);
        assert.equal(collapsed.toggleText, "展开回执");
        assert.equal(collapsed.undoDisplay, "none");
        assert.equal(collapsed.bodyWhiteSpace, "nowrap");
        assert.equal(collapsed.bodyOverflow, "hidden");
        assert.equal(collapsed.bodyTextOverflow, "ellipsis");
        assert.ok(collapsed.bodyScrollWidth > collapsed.bodyClientWidth, "long receipt body should ellipsize");
        assert.ok(collapsed.left >= -0.5 && collapsed.right <= 390.5 && collapsed.bodyLeft >= collapsed.left - 0.5 && collapsed.bodyRight <= collapsed.toggleLeft + 0.5, JSON.stringify(collapsed));
        assert.equal(collapsed.docOverflow, false);

        const expanded = await page.evaluate(() => {
            const receipt = document.querySelector(".xlc-discovery-receipt");
            receipt.classList.add("is-expanded");
            const body = receipt.querySelector("div");
            const toggle = receipt.querySelector(".xlc-discovery-receipt-toggle");
            const undo = receipt.querySelector("[data-xlc-discovery-action='undo-batch']");
            const rr = receipt.getBoundingClientRect();
            return {
                height: rr.height, display: getComputedStyle(receipt).display,
                overflow: getComputedStyle(receipt).overflow,
                undoDisplay: getComputedStyle(undo).display,
                bodyWhiteSpace: getComputedStyle(body).whiteSpace,
                bodyTextOverflow: getComputedStyle(body).textOverflow,
                toggleDisplay: getComputedStyle(toggle).display,
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.equal(expanded.display, "block");
        assert.equal(expanded.overflow, "auto");
        assert.ok(expanded.height > collapsed.height, `expanded receipt should grow: ${JSON.stringify({collapsed, expanded})}`);
        assert.ok(expanded.height <= 110.5, `expanded receipt max-height: ${JSON.stringify(expanded)}`);
        assert.equal(expanded.undoDisplay, "inline-flex");
        assert.equal(expanded.bodyWhiteSpace, "pre-wrap");
        assert.equal(expanded.bodyTextOverflow, "clip");
        assert.ok(["flex", "inline-flex"].includes(expanded.toggleDisplay), `expanded toggle visible: ${JSON.stringify(expanded)}`);
        assert.equal(expanded.docOverflow, false);
        await context.close();
    } finally {
        await browser.close();
    }
});
