"use strict";
// topic#75 第一批：常用首启手机端尺度（390×844）。
// 目标：快捷行 64→56、表单行 96→44（字段整体约 72）、主行动按钮 44、标题 16→17。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");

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

function fixture(css) {
    const item = (n) => `<div class="xlc-setup-quickstart-item"><span class="xlc-setup-quickstart-dot">${n}</span><div class="xlc-setup-quickstart-copy"><div class="xlc-setup-quickstart-item-title">第 ${n} 步标题</div><div class="xlc-setup-quickstart-item-desc">这里是两行说明文字，用于验证手机端快捷行仍能完整显示且高度压到 56 像素。</div></div></div>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>html,body{margin:0;height:100%}.b3-button{height:44px;padding:0 12px;line-height:1;box-sizing:border-box}.b3-text-field{height:44px;box-sizing:border-box}</style></head>
<body class="b3-theme-light"><div class="b3-dialog__container xlc-mobile-modal"><div class="xlc-form xlc-setup">
<h3 class="xlc-setup-quickstart-title">配置完成后这样开始</h3>
${item(1)}${item(2)}${item(3)}
<div class="xlc-setup-oneclick-card"><button type="button" class="b3-button xlc-btn-primary xlc-setup-oneclick-btn">一键创建并开始使用（全自动）</button></div>
<div class="xlc-form-field"><label class="xlc-form-label">新建库文档</label><div class="xlc-form-row"><input class="b3-text-field" value="个人词库"><button type="button" class="b3-button">创建</button></div></div>
</div></div></body></html>`;
}

test("常用首启在 390×844 使用第一批手机尺度", {timeout: 60_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        // 本机开发允许跳过；CI/发版环境必须真实跑，禁止用跳过掩盖字体或浏览器缺口。
        if (process.env.CI) assert.fail("CI 环境缺少系统 Chrome，无法执行 390 首启尺度用例");
        t.skip("本机未安装系统 Chrome，跳过 390 首启尺度回归");
        return;
    }
    const css = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
    }).css;
    const browser = await chromium.launch({channel: "chrome", headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
        const page = await context.newPage();
        await page.setContent(fixture(css), {waitUntil: "load"});
        await page.waitForTimeout(150);
        const metrics = await page.evaluate(() => {
            const h = (sel) => {
                const el = document.querySelector(sel);
                return el ? Math.round(el.getBoundingClientRect().height) : null;
            };
            const title = document.querySelector(".xlc-setup-quickstart-title");
            return {
                items: [...document.querySelectorAll(".xlc-setup-quickstart-item")].map((el) => Math.round(el.getBoundingClientRect().height)),
                title: title ? getComputedStyle(title).fontSize : null,
                row: h(".xlc-form-row"),
                oneClick: h(".xlc-setup-oneclick-btn"),
                horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            };
        });
        // GH5：先记录真实命中的中文字体，再核对 56/38。缺字体时让断言明确报字体缺口，
        // 而不是只留下一个难以定位的高度差；56px 断言强度保持不变。
        const cdp = await context.newCDPSession(page);
        await cdp.send("DOM.enable");
        await cdp.send("CSS.enable");
        const {root} = await cdp.send("DOM.getDocument");
        const {nodeId} = await cdp.send("DOM.querySelector", {nodeId: root.nodeId, selector: ".xlc-setup-quickstart-item-desc"});
        const {fonts: platformFonts} = await cdp.send("CSS.getPlatformFontsForNode", {nodeId});
        t.diagnostic(`GH5 中文字体命中: ${JSON.stringify(platformFonts)}; 快捷行高度: ${JSON.stringify(metrics.items)}`);
        assert.ok(
            platformFonts.some((font) => font.glyphCount > 0 && /(Noto (Sans|Serif) (CJK|SC|TC|JP|KR)|Source Han|WenQuanYi|YaHei|PingFang|SimSun|SimHei|Heiti|Droid Sans Fallback|Hiragino Sans GB)/i.test(font.familyName)),
            `首启尺度用例缺少真实中文字体命中：${JSON.stringify(platformFonts)}`,
        );
        assert.deepEqual(metrics.items, [56, 56, 56], "首启快捷行应为 56px");
        assert.equal(metrics.title, "17px", "首启标题应为 17px");
        assert.equal(metrics.row, 44, "新建库表单行应为 44px（输入与创建同排）");
        assert.equal(metrics.oneClick, 44, "一键创建主行动按钮热区应为 44px");
        assert.equal(metrics.horizontalOverflow, false, "390 宽度不得出现横向溢出");

        // 320 窄屏兜底：允许换行，但不能横向溢出或压扁控件。
        const narrow = await browser.newContext({viewport: {width: 320, height: 700}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
        const narrowPage = await narrow.newPage();
        await narrowPage.setContent(fixture(css), {waitUntil: "load"});
        await narrowPage.waitForTimeout(150);
        const narrowMetrics = await narrowPage.evaluate(() => {
            const row = document.querySelector(".xlc-form-row");
            const input = row.querySelector(".b3-text-field");
            const button = row.querySelector(".b3-button");
            return {
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
                rowWidth: Math.round(row.getBoundingClientRect().width),
                inputH: Math.round(input.getBoundingClientRect().height),
                buttonH: Math.round(button.getBoundingClientRect().height),
                inputW: Math.round(input.getBoundingClientRect().width),
                buttonW: Math.round(button.getBoundingClientRect().width),
            };
        });
        await narrow.close();
        assert.ok(narrowMetrics.scrollWidth <= narrowMetrics.innerWidth, "320 宽度不得横向溢出");
        assert.ok(narrowMetrics.rowWidth <= 320, "表单行不得超宽");
        assert.ok(narrowMetrics.inputH >= 44 && narrowMetrics.buttonH >= 44, "320 下输入与创建仍保持 44 热区");
        assert.ok(narrowMetrics.inputW > 120 && narrowMetrics.buttonW > 40, "320 下输入框与创建按钮不得被压成不可用宽度");
    } finally {
        await browser.close();
    }
});
