/* 常用-10 回归：≤600px 不再用 word-break: break-all 拦腰折断英文单词。
   静态：_sovereign.scss ≤600 媒体块必须 word-break: normal + overflow-wrap: anywhere；
   真实 Chrome（恢复浏览器测试后跑）：390 宽 en 文本只按单词边界折行，长 URL/无空格串不横向溢出。 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");

const ROOT = path.resolve(__dirname, "..");

/* —— 1. 静态守门 —— */
{
    const sovereign = fs.readFileSync(path.join(ROOT, "src", "styles", "_sovereign.scss"), "utf8");
    const blockIndex = sovereign.indexOf("@media (max-width: 600px)");
    assert.ok(blockIndex >= 0, "_sovereign.scss must keep the <=600px media block");
    const block = sovereign.slice(blockIndex, sovereign.indexOf("\n}", blockIndex) + 2);
    assert.match(block, /\.xlc-dialog,\s*\.xlc-form,\s*\.xlc-varform\s*\{/, "<=600px rule targets dialog/form/varform");
    assert.match(block, /word-break:\s*normal;/, "<=600px must not use word-break: break-all/break-word");
    assert.doesNotMatch(block, /word-break:\s*break-all/, "<=600px must not break English words mid-word");
    assert.match(block, /overflow-wrap:\s*anywhere;/, "long unbroken URLs/strings still wrap via overflow-wrap:anywhere");
    const css = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
    const matches = [...css.matchAll(/@media \(max-width: 600px\)\s*\{[\s\S]*?\.xlc-dialog,\s*\.xlc-form,\s*\.xlc-varform\s*\{([^}]*)\}/g)];
    assert.ok(matches.length > 0, "compiled CSS keeps the <=600px dialog/form/varform rule");
    assert.ok(matches.some(match => /word-break:\s*normal;/.test(match[1]) && /overflow-wrap:\s*anywhere;/.test(match[1])),
        "compiled <=600px rule uses normal + overflow-wrap:anywhere");
    assert.doesNotMatch(css, /\.xlc-dialog,\s*\.xlc-form,\s*\.xlc-varform\s*\{[^}]*word-break:\s*break-all/,
        "compiled CSS drops word-break:break-all for dialog/form/varform");
}

/* —— 2. 真实 Chrome（待浏览器测试恢复后复跑） —— */
function systemChrome() {
    return [
        process.env.CHROME_PATH,
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : "",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
    ].filter(Boolean).find(candidate => fs.existsSync(candidate));
}

const test = require("node:test");
test("常用-10 真实计算：390 宽 en 单词不折断、长 URL 不横向溢出、中文正常折行", {timeout: 60000}, async t => {
    const chrome = systemChrome();
    if (!chrome) {
        t.skip("本机未安装系统 Chrome，跳过真实计算回归");
        return;
    }
    const {chromium} = require("playwright");
    const css = sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
    const longUrl = "https://example.test/" + "very-long-unbroken-path-segment-".repeat(8);
    const fixture = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>html,body{margin:0}body{padding:8px}</style></head><body class="b3-theme-light">
<div class="xlc-dialog" style="width:374px;box-sizing:border-box;padding:12px;font-size:14px">
  <p id="en-sentence">The quick brown fox jumped over the lazy document and skipped the preview screen.</p>
  <p id="long-url">${longUrl}</p>
  <p id="zh-sentence">这是一段用于验证中文在移动端正常换行的示例文本，不应该被异常断开或横向溢出。</p>
</div></body></html>`;
    const browser = await chromium.launch({headless: true});
    try {
        const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 3});
        const page = await context.newPage();
        await page.setContent(fixture, {waitUntil: "load"});
        await page.waitForTimeout(100);
        const metrics = await page.evaluate(() => {
            const lineTopsOf = (node, start, end) => {
                const range = document.createRange();
                range.setStart(node, start);
                range.setEnd(node, end);
                const tops = new Set();
                for (const rect of Array.from(range.getClientRects())) {
                    if (rect.width > 0.01 && rect.height > 0.01) tops.add(Math.round(rect.top * 2) / 2);
                }
                return Array.from(tops);
            };
            const measure = id => {
                const el = document.getElementById(id);
                const node = el.firstChild;
                const text = el.textContent;
                // 逐字符取行 top，得到真实视觉行集合（无空格长串也能数出换行数）。
                const charTops = [];
                for (let i = 0; i < text.length; i++) {
                    if (/\s/.test(text[i])) continue;
                    const rect = (() => {
                        const range = document.createRange();
                        range.setStart(node, i);
                        range.setEnd(node, i + 1);
                        return range.getBoundingClientRect();
                    })();
                    charTops.push({i, top: Math.round(rect.top * 2) / 2, left: Math.round(rect.left), right: Math.round(rect.right)});
                }
                return {el, node, text, charTops, style: getComputedStyle(el), box: el.getBoundingClientRect()};
            };
            const en = measure("en-sentence");
            const words = [];
            const re = /\S+/g;
            let m;
            while ((m = re.exec(en.text)) !== null) {
                const tops = lineTopsOf(en.node, m.index, m.index + m[0].length);
                const range = document.createRange();
                range.setStart(en.node, m.index);
                range.setEnd(en.node, m.index + m[0].length);
                const box = range.getBoundingClientRect();
                words.push({text: m[0], tops, left: Math.round(box.left), right: Math.round(box.right)});
            }
            const url = measure("long-url");
            const zh = measure("zh-sentence");
            return {
                containerRight: Math.round(en.box.right) + 1,
                enWords: words,
                enLineCount: new Set(en.charTops.map(c => c.top)).size,
                enWordBreak: en.style.wordBreak,
                enOverflowWrap: en.style.overflowWrap,
                urlLineCount: new Set(url.charTops.map(c => c.top)).size,
                urlFits: url.charTops.every(c => c.right <= Math.round(window.innerWidth) + 1 && c.left >= -1),
                urlMaxRight: Math.max(...url.charTops.map(c => c.right)),
                zhLineCount: new Set(zh.charTops.map(c => c.top)).size,
                docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
        });
        assert.equal(metrics.enWordBreak, "normal", "word-break should be normal at <=600px");
        assert.equal(metrics.enOverflowWrap, "anywhere", "overflow-wrap:anywhere remains as long-string fallback");
        // 英文单词内部绝不拆行：每个单词的所有字符必须落在同一视觉行（tops 只有 1 个）。
        for (const word of metrics.enWords) {
            assert.equal(word.tops.length, 1, `word "${word.text}" was split mid-word across lines: ${JSON.stringify(word.tops)}`);
            assert.ok(word.right <= metrics.containerRight + 1, `word "${word.text}" overflows container right edge (${word.right} > ${metrics.containerRight})`);
        }
        assert.ok(metrics.enLineCount >= 2, `English sentence should wrap across lines at 390px, got ${metrics.enLineCount}`);
        assert.ok(metrics.urlLineCount > 1, `long URL without spaces must still wrap, got ${metrics.urlLineCount} line(s)`);
        assert.equal(metrics.urlFits, true, `wrapped URL must stay inside the 390px viewport (maxRight=${metrics.urlMaxRight})`);
        assert.ok(metrics.zhLineCount > 1, `Chinese sentence still wraps normally, got ${metrics.zhLineCount}`);
        assert.equal(metrics.docOverflow, false, "no horizontal overflow at 390px");
    } finally {
        await browser.close();
    }
});

console.log("en-word-break-mobile static checks passed: <=600px normal + overflow-wrap:anywhere");
