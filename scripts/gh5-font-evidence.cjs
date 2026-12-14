"use strict";
// GH5：在 CI 与发版任务里记录中文字体的实际命中（fc-list/fc-match + 浏览器 platform font）
// 和 390×844 截图。没有可用 CJK 字体时直接失败，禁止用“跳过”掩盖环境缺口。
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");

const OUT = process.env.GH5_FONT_EVIDENCE_DIR
    || path.join(process.env.RUNNER_TEMP || os.tmpdir(), "gh5-font-evidence");
const CJK_FONT_RE = /(Noto (Sans|Serif) (CJK|SC|TC|JP|KR)|Source Han|WenQuanYi|YaHei|PingFang|SimSun|SimHei|Heiti|Droid Sans Fallback|Hiragino Sans GB)/i;

function readFontconfigEvidence() {
    if (process.platform !== "linux") return {available: false, reason: `platform=${process.platform}`};
    try {
        const families = execFileSync("fc-list", [":lang=zh-cn", "family"], {encoding: "utf8"})
            .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const match = execFileSync("fc-match", ["-f", "%{family}\n%{file}\n", "sans-serif:lang=zh-cn"], {encoding: "utf8"})
            .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        return {
            available: true,
            families: [...new Set(families)],
            matchFamily: match[0] || "",
            matchFile: match[1] || "",
        };
    } catch (error) {
        return {available: false, reason: String(error && error.message || error)};
    }
}

function quickstartFixture(appCss) {
    const item = (n) => `<div class="xlc-setup-quickstart-item"><span class="xlc-setup-quickstart-dot">${n}</span><div class="xlc-setup-quickstart-copy"><div class="xlc-setup-quickstart-item-title">第 ${n} 步标题</div><div class="xlc-setup-quickstart-item-desc">这里是两行说明文字，用于验证手机端快捷行仍能完整显示且高度压到 56 像素。</div></div></div>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${appCss}</style><style>html,body{margin:0;height:100%}.b3-button{height:44px;padding:0 12px;line-height:1;box-sizing:border-box}.b3-text-field{height:44px;box-sizing:border-box}#zh-probe{font-size:12px;line-height:1.6;color:#475569;margin:8px 0}</style></head>
<body class="b3-theme-light"><div class="b3-dialog__container xlc-mobile-modal"><div class="xlc-form xlc-setup">
<h3 class="xlc-setup-quickstart-title">配置完成后这样开始</h3>
<p id="zh-probe">中文命中测试：常用、人脉、管家、雷切。字体必须真实渲染，不能用跳过掩盖。</p>
${item(1)}${item(2)}${item(3)}
<div class="xlc-setup-oneclick-card"><button type="button" class="b3-button xlc-btn-primary xlc-setup-oneclick-btn">一键创建并开始使用（全自动）</button></div>
<div class="xlc-form-field"><label class="xlc-form-label">新建库文档</label><div class="xlc-form-row"><input class="b3-text-field" value="个人词库"><button type="button" class="b3-button">创建</button></div></div>
</div></div></body></html>`;
}

async function readPlatformFonts(page, selector) {
    const client = await page.context().newCDPSession(page);
    await client.send("DOM.enable");
    await client.send("CSS.enable");
    const {root} = await client.send("DOM.getDocument");
    const {nodeId} = await client.send("DOM.querySelector", {nodeId: root.nodeId, selector});
    if (!nodeId) throw new Error(`未找到字体探针节点：${selector}`);
    const {fonts} = await client.send("CSS.getPlatformFontsForNode", {nodeId});
    return fonts || [];
}

(async () => {
    fs.mkdirSync(OUT, {recursive: true});
    const fontconfig = readFontconfigEvidence();

    let browser;
    let launchedWith = "playwright-chromium";
    try {
        browser = await chromium.launch({channel: "chrome", headless: true});
        launchedWith = "chrome";
    } catch (error) {
        console.warn(`系统 Chrome 不可用，改用 Playwright Chromium：${error && error.message}`);
        browser = await chromium.launch({headless: true});
    }

    try {
        const context = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();
        // 用真实首启样式复验 56/38：字体缺失时说明文字只占一行，快捷行会掉到 38px。
        const css = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
            style: "expanded",
            loadPaths: [path.join(ROOT, "src", "styles")],
        }).css;
        await page.setContent(quickstartFixture(css), {waitUntil: "load"});
        await page.waitForTimeout(150);

        const platformFonts = await readPlatformFonts(page, "#zh-probe");
        const metrics = await page.evaluate(() => {
            const height = (selector) => {
                const el = document.querySelector(selector);
                return el ? Math.round(el.getBoundingClientRect().height) : null;
            };
            const probe = document.querySelector("#zh-probe");
            return {
                quickstartItemHeights: [...document.querySelectorAll(".xlc-setup-quickstart-item")].map((el) => Math.round(el.getBoundingClientRect().height)),
                buttonHeight: height(".xlc-setup-oneclick-btn"),
                horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                computedFontFamily: probe ? getComputedStyle(probe).fontFamily : null,
            };
        });

        const screenshot = path.join(OUT, "zh-cn-390x844.png");
        await page.screenshot({path: screenshot, fullPage: true});

        const cjkHits = platformFonts.filter((font) => font.glyphCount > 0 && CJK_FONT_RE.test(font.familyName));
        const fontconfigOk = process.platform !== "linux" || (fontconfig.available && fontconfig.families.length > 0);
        const quickstartOk = metrics.quickstartItemHeights.length === 3
            && metrics.quickstartItemHeights.every((height) => height === 56);
        const ok = cjkHits.length > 0 && fontconfigOk && quickstartOk;
        const evidence = {
            generatedAt: new Date().toISOString(),
            platform: process.platform,
            arch: process.arch,
            launchedWith,
            browserVersion: browser.version(),
            fontconfig,
            computedFontFamily: metrics.computedFontFamily,
            platformFonts,
            cjkHits,
            quickstartItemHeights: metrics.quickstartItemHeights,
            quickstartOk,
            buttonHeight: metrics.buttonHeight,
            horizontalOverflow: metrics.horizontalOverflow,
            screenshot,
            ok,
            failure: ok ? null : `未通过字体/56px 门禁：cjkHits=${JSON.stringify(cjkHits)} quickstart=${JSON.stringify(metrics.quickstartItemHeights)} fc=${fontconfigOk}`,
        };
        fs.writeFileSync(path.join(OUT, "font-evidence.json"), JSON.stringify(evidence, null, 2));
        console.log(JSON.stringify(evidence, null, 2));
        if (!ok) process.exitCode = 1;
    } finally {
        await browser.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
