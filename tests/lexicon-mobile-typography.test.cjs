"use strict";
// topic#116 RC 2026.12.19：手机端个人词库关键文字 ≥12px（徽章/简码/标签/计数）回归。
// 背景：Mobile-A 规则曾把 .xlc-lexicon-kind/code/tag/chip-count/group-count 压到 11px，
// 390 走查 lexicon_text_12px 浅/深均 FAIL。这里锁定编译后 CSS 契约 + 390 真实 Chromium 计算字号与布局。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const BADGE_SELECTORS = [
    "xlc-lexicon-kind",
    "xlc-lexicon-code",
    "xlc-lexicon-tag",
    "xlc-lexicon-chip-count",
    "xlc-lexicon-group-count",
];

function buildCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

test("词库移动端 CSS 契约：徽章/计数五类文字 ≥12px，不再回退 11px", () => {
    const css = buildCss();
    const covered = new Set();
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    for (const match of css.matchAll(ruleRe)) {
        const selectors = match[1].split(",").map((part) => part.trim());
        const body = match[2];
        if (!/font-size\s*:\s*12px/.test(body)) continue;
        for (const cls of BADGE_SELECTORS) {
            if (selectors.includes(`.xlc-lexicon .${cls}`)) covered.add(cls);
        }
    }
    for (const cls of BADGE_SELECTORS) {
        assert.ok(covered.has(cls), `.xlc-lexicon .${cls} 在移动端应命中 font-size: 12px 规则`);
    }
    const scss = fs.readFileSync(path.join(ROOT, "src", "styles", "_lexicon.scss"), "utf8");
    assert.doesNotMatch(
        scss,
        /\.xlc-lexicon-(?:kind|code|tag|chip-count|group-count)[^{}]*\{\s*font-size:\s*11px/,
        "_lexicon.scss 不应再把词库徽章/计数写回 11px",
    );
});

function fixtureHtml(css) {
    const rows = Array.from({length: 4}, (_, i) => `
      <div class="xlc-lexicon-row${i === 0 ? " is-selected" : ""}">
        <span class="xlc-lexicon-kind is-term" aria-hidden="true">词</span>
        <div class="xlc-lexicon-row-main">
          <span class="xlc-lexicon-row-title">词条标题 ${i + 1}</span>
          <div class="xlc-lexicon-row-meta">
            <span class="xlc-lexicon-code">gzfp</span>
            <span class="xlc-lexicon-alias">工作方法</span>
            <span>· 词库/词条/工作方法</span>
            <span class="xlc-lexicon-tag is-warn">待审核</span>
          </div>
        </div>
        <div class="xlc-lexicon-row-side">
          <button class="xlc-lexicon-row-act" type="button">插入</button>
          <button class="xlc-lexicon-row-act" type="button">复制</button>
        </div>
      </div>`).join("");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}</style></head>
<body class="b3-theme-light">
<div class="xlc-lexicon" aria-label="个人词库"><div class="xlc-lexicon-shell">
  <div class="xlc-lexicon-toolbar">
    <div class="xlc-lexicon-search"><input class="xlc-lexicon-search-input" placeholder="搜索词条"></div>
    <div class="xlc-lexicon-chips">
      <button class="xlc-lexicon-chip" aria-pressed="true" type="button"><span>全部</span><span class="xlc-lexicon-chip-count">123</span></button>
      <button class="xlc-lexicon-chip" type="button"><span>词条</span><span class="xlc-lexicon-chip-count">99</span></button>
      <button class="xlc-lexicon-chip" type="button"><span>短语</span><span class="xlc-lexicon-chip-count">24</span></button>
      <button class="xlc-lexicon-chip" type="button"><span>待审核</span><span class="xlc-lexicon-chip-count">0</span></button>
    </div>
  </div>
  <div class="xlc-lexicon-body">
    <div class="xlc-lexicon-list" role="listbox">
      <div class="xlc-lexicon-count-bar" role="status">已显示 4 / 共 123 条</div>
      <div class="xlc-lexicon-group"><span>词条</span><span class="xlc-lexicon-group-count">99</span></div>
      ${rows}
    </div>
    <aside class="xlc-lexicon-detail">
      <div class="xlc-lexicon-detail-top">
        <span class="xlc-lexicon-kind is-term">词条</span>
        <span class="xlc-lexicon-tag is-ok">已审核</span>
      </div>
      <h4 class="xlc-lexicon-detail-title">工作方法</h4>
      <p class="xlc-lexicon-detail-sub">词库/词条/工作方法 · 用过 3 次</p>
      <div class="xlc-lexicon-source"><span>来源：个人词库</span><button class="xlc-lexicon-link" type="button">打开原文</button></div>
    </aside>
  </div>
</div></div></body></html>`;
}

test("390 手机词库徽章/计数/简码/标签计算字号均 ≥12px 且不溢出", {timeout: 60_000}, async (t) => {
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
        t.skip("本机未安装系统 Chrome，跳过 390 词库字号回归");
        return;
    }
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
        await page.setContent(fixtureHtml(buildCss()), {waitUntil: "load"});
        const result = await page.evaluate((selectors) => {
            const measure = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
                const cs = getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return {
                    fs: parseFloat(cs.fontSize),
                    w: rect.width,
                    h: rect.height,
                    sw: el.scrollWidth,
                    cw: el.clientWidth,
                    sh: el.scrollHeight,
                    ch: el.clientHeight,
                };
            });
            const badges = {};
            for (const cls of selectors) badges[cls] = measure(`.xlc-lexicon .${cls}`);
            const small = [];
            for (const el of document.querySelectorAll(".xlc-lexicon *")) {
                if (el.closest('[aria-hidden="true"]')) continue;
                const direct = Array.from(el.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim().length > 0);
                if (!direct && !["BUTTON", "INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) continue;
                const rect = el.getBoundingClientRect();
                if (rect.width <= 0.5 || rect.height <= 0.5) continue;
                const fs = parseFloat(getComputedStyle(el).fontSize);
                if (fs < 12) small.push({cls: String(el.className || el.tagName), fs});
            }
            const chipEls = Array.from(document.querySelectorAll(".xlc-lexicon .xlc-lexicon-chip"));
            const chips = chipEls.map((el) => {
                const rect = el.getBoundingClientRect();
                return {w: rect.width, h: rect.height, fs: parseFloat(getComputedStyle(el).fontSize), afterH: parseFloat(getComputedStyle(el, "::after").height)};
            });
            const chipRows = new Set(chipEls.map((el) => Math.round(el.getBoundingClientRect().top)));
            const chipsBox = document.querySelector(".xlc-lexicon .xlc-lexicon-chips");
            const detailTop = document.querySelector(".xlc-lexicon .xlc-lexicon-detail-top");
            return {
                badges,
                small,
                chips,
                chipRows: chipRows.size,
                chipOverflow: chipsBox.scrollWidth > chipsBox.clientWidth + 1,
                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
                detailTop: detailTop ? {
                    sw: detailTop.scrollWidth,
                    cw: detailTop.clientWidth,
                    sh: detailTop.scrollHeight,
                    ch: detailTop.clientHeight,
                } : null,
            };
        }, BADGE_SELECTORS);

        for (const cls of BADGE_SELECTORS) {
            const items = result.badges[cls];
            assert.ok(items.length > 0, `夹具应包含 .${cls}`);
            for (const item of items) {
                assert.ok(item.fs >= 12, `.${cls} 移动端字号应 ≥12px，实际 ${item.fs}px`);
            }
        }
        assert.deepEqual(result.small, [], "词库内不应再有 <12px 的可见文字");
        assert.equal(result.docOverflow, false, "390 词库不应产生横向溢出");
        assert.equal(result.chipOverflow, false, "筛选 chip 容器不应横向溢出");
        assert.equal(result.chipRows, 1, "四个筛选 chip 在 390 宽应保持单行排布");
        // 孙堃 msg#23143 44px 审计（topic#203）：chip 视觉 30px + 透明 ::after 44px 热区。
        for (const chip of result.chips) {
            assert.ok(chip.h >= 28 && chip.h <= 34, `chip 视觉高度应为 30px 档，实际 ${chip.h}`);
            assert.ok(chip.afterH >= 44, `chip 透明热区高度应 ≥44px，实际 ${chip.afterH}`);
        }
        if (result.detailTop) {
            assert.ok(result.detailTop.sw <= result.detailTop.cw + 1, "详情徽章行不应横向溢出");
            assert.ok(result.detailTop.sh <= result.detailTop.ch + 1, "详情徽章行不应纵向溢出");
        }
    } finally {
        await browser.close();
    }
});
