"use strict";
// topic#149 第二轮 UI 只读审计修复回归（常用）：
// 1) P2-2 英文硬编码中文 key 化：发现字数筛选 / 捕获草稿与占位 / 示范横幅 / 相邻块语境 / 预览截断提示；
// 2) 低 · 字号：检索关键字 .xlc-form-hint 11px→12px token（1440/390 浅/深无换行溢出）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const zh = JSON.parse(read("src/i18n/zh-CN.json"));
const en = JSON.parse(read("src/i18n/en.json"));

const NEW_I18N = {
    discoveryFilterLengthAria: ["字数长度区间筛选", "Filter by content length"],
    discoveryFilterLengthAll: ["全部字数", "All lengths"],
    discoveryFilterLengthShort: ["短语 (<50字)", "Short (<50 chars)"],
    discoveryFilterLengthMedium: ["精炼段 (50~200字)", "Medium (50–200 chars)"],
    discoveryFilterLengthLong: ["长篇 (>200字)", "Long (>200 chars)"],
    captureTitlePlaceholder: ["例如：周报撰写通用模板", "e.g. Weekly report template"],
    captureAliasPlaceholder: ["如：每周汇报、报销单（选填）", "e.g. Weekly report, expense claim (optional)"],
    captureAliasRecommendLabel: ["推荐别名：", "Suggested alias: "],
    captureAliasRecommendFill: ["点击填入推荐别名「%s」", "Click to fill suggested alias \"%s\""],
    captureDraftAutoSaved: ["已自动暂存未保存草稿，下次新建可一键恢复", "Unsaved draft auto-saved; restore it next time you create an item"],
    captureDraftBannerAria: ["未保存草稿提示", "Unsaved draft notice"],
    captureDraftProtected: ["已保护上次未保存草稿（%s 字符），可一键恢复或放弃", "Protected your last unsaved draft (%s chars); restore or discard it"],
    captureDraftActionsAria: ["草稿操作栏", "Draft actions"],
    captureDraftResume: ["恢复草稿", "Restore draft"],
    captureDraftResumeAria: ["恢复上次未保存的内容草稿", "Restore the last unsaved content draft"],
    captureDraftResumed: ["已恢复未保存草稿", "Restored the unsaved draft"],
    captureDraftDiscard: ["放弃", "Discard"],
    captureDraftDiscardAria: ["放弃草稿", "Discard draft"],
    sampleBannerTitleLead: ["开箱示范常用语已就绪", "Starter sample phrases are ready"],
    sampleBannerTitleHint: ["（包含 10 项高频业务模板，点击右侧可直接替换为您的资料）：", " (10 common business templates included; click the button to replace them with your own):"],
    sampleBannerInstall: ["🚀 一键装入到我的常用库", "🚀 Install all into my library"],
    sampleBannerInstalling: ["⏳ 正在装入...", "⏳ Installing..."],
    sampleBannerInstalled: ["✓ 已成功装入 %s 项常用语！您可以在思源正文直接编辑或在右侧替换为自己的内容。", "✓ Installed %s phrases! You can edit them directly in SiYuan or replace them from the preview."],
    sampleBannerInstallFailed: ["装入失败：%s", "Install failed: %s"],
    sampleBannerRetryLater: ["请稍后重试", "Please try again later"],
    previewAnnotHint: ["🏷️ 检索关键字：%s（插入/复制时自动剥离，仅输出有效数据）", "🏷️ Search keywords: %s (stripped automatically on insert/copy; only valid data is output)"],
    previewAnnotHintShort: ["🏷️ 检索关键字：%s", "🏷️ Search keywords: %s"],
    previewTruncatedNotice: ["… (内容较长，已截取前 20,000 字符展示，复制与插入仍保留完整内容)", "… (Long content: showing the first 20,000 characters; copy and insert still use the full content)"],
    adjacentLoadingTitle: ["🔍 上下文语境探针 (前后相邻块 · Alt+J 收起)：", "🔍 Context probe (adjacent blocks · Alt+J to collapse):"],
    adjacentLoadingBody: ["正在调取前后文…", "Loading adjacent context…"],
    adjacentEmpty: ["未检索到相邻上下文块或源文档无其它子块", "No adjacent context blocks found, or the source document has no other child blocks"],
    adjacentTitle: ["🔍 源文档前后相邻块语境 (Alt+J 收起)", "🔍 Adjacent blocks around the source (Alt+J to collapse)"],
    adjacentSource: ["来源：%s", "Source: %s"],
    adjacentSourceFallback: ["源文档", "Source document"],
    adjacentPrevLabel: ["[上文]", "[Previous]"],
    adjacentCurrentLabel: ["[当前]", "[Current]"],
    adjacentNextLabel: ["[下文]", "[Next]"],
    adjacentEmptyBlock: ["(空)", "(empty)"],
    adjacentCurrentFallback: ["(当前块内容)", "(current block content)"],
    adjacentError: ["调取相邻上下文失败", "Failed to load adjacent context"],
};

test("topic#149 审计修复：新增 i18n key 在 zh-CN/en 双字典齐全且英文无中文", () => {
    for (const [key, [zhText, enText]] of Object.entries(NEW_I18N)) {
        assert.equal(zh[key], zhText, `zh-CN.json 缺失或值不符: ${key}`);
        assert.equal(en[key], enText, `en.json 缺失或值不符: ${key}`);
        assert.ok(!/[\u3400-\u9fff]/.test(en[key]), `en.json 不得含中文: ${key} => ${en[key]}`);
    }
});

test("topic#149 审计修复：发现字数筛选 / 捕获对话框主流程文案改走 i18n key", () => {
    const discovery = read("src/ui/discovery-dialog.ts");
    for (const key of ["discoveryFilterLengthAria", "discoveryFilterLengthAll", "discoveryFilterLengthShort", "discoveryFilterLengthMedium", "discoveryFilterLengthLong"]) {
        assert.ok(discovery.includes(`this.tx("${key}")`), `discovery-dialog.ts 必须使用 ${key}`);
    }
    assert.ok(!discovery.includes('lenAll.textContent = "全部字数"'), "字数筛选不得再硬编码中文 option");
    assert.ok(!discovery.includes('lenShort.textContent = "短语 (<50字)"'));
    assert.ok(!discovery.includes('lenMed.textContent = "精炼段 (50~200字)"'));
    assert.ok(!discovery.includes('lenLong.textContent = "长篇 (>200字)"'));

    const capture = read("src/ui/capture-dialog.ts");
    for (const needle of [
        't("captureTitlePlaceholder")', 't("captureAliasPlaceholder")', 't("captureAliasRecommendLabel")',
        't("captureAliasRecommendFill", rec)', 't("captureDraftAutoSaved")', 't("captureDraftBannerAria")',
        't("captureDraftProtected", String(draft.content.length))', 't("captureDraftActionsAria")',
        't("captureDraftResume")', 't("captureDraftResumeAria")', 't("captureDraftResumed")',
        't("captureDraftDiscard")', 't("captureDraftDiscardAria")',
    ]) {
        assert.ok(capture.includes(needle), `capture-dialog.ts 必须使用 ${needle}`);
    }
    for (const legacy of [
        'placeholder = "例如：周报撰写通用模板"', 'placeholder = "如：每周汇报、报销单（选填）"',
        'tipLabel.textContent = "推荐别名："', 'resumeBtn.textContent = "恢复草稿"', 'discardBtn.textContent = "放弃"',
        'deps.notify("info", "已自动暂存未保存草稿，下次新建可一键恢复")', 'deps.notify("info", "已恢复未保存草稿")',
    ]) {
        assert.ok(!capture.includes(legacy), `capture-dialog.ts 不得保留硬编码中文: ${legacy}`);
    }
});

test("topic#149 审计修复：示范横幅 / 相邻块语境 / 预览截断提示 key 化，检索关键字 hint 不再内联 11px", () => {
    const dialog = read("src/ui/dialog.ts");
    for (const key of [
        "sampleBannerTitleLead", "sampleBannerTitleHint", "sampleBannerInstall", "sampleBannerInstalling",
        "sampleBannerInstalled", "sampleBannerInstallFailed", "sampleBannerRetryLater",
        "previewAnnotHint", "previewAnnotHintShort", "previewTruncatedNotice",
        "adjacentLoadingTitle", "adjacentLoadingBody", "adjacentEmpty", "adjacentTitle", "adjacentSource",
        "adjacentSourceFallback", "adjacentPrevLabel", "adjacentCurrentLabel", "adjacentNextLabel",
        "adjacentEmptyBlock", "adjacentCurrentFallback", "adjacentError",
    ]) {
        assert.ok(dialog.includes(`"${key}"`), `dialog.ts 必须消费 ${key}`);
    }
    for (const legacy of [
        "开箱示范常用语已就绪", "🚀 一键装入到我的常用库", "⏳ 正在装入...",
        "源文档前后相邻块语境", "未检索到相邻上下文块或源文档无其它子块", "调取相邻上下文失败",
        'annotHint.style.fontSize = "11px"', "检索关键字：${",
    ]) {
        assert.ok(!dialog.includes(legacy), `dialog.ts 不得保留旧硬编码/11px 内联: ${legacy}`);
    }
    assert.ok(!/fontSize\s*=\s*["']11px["']/.test(dialog), "dialog.ts 不得残留内联 11px fontSize");
    assert.ok(dialog.includes('annotHint.style.fontSize = "var(--xlc-font-xs, 12px)"'), "检索关键字 hint 必须用 12px token");

    const preview = read("src/ui/preview-renderer.ts");
    assert.ok(preview.includes("options.truncateNotice"), "renderSafePreview 必须接受可翻译的 truncateNotice");
    assert.ok(preview.includes("font-size:var(--xlc-font-xs, 12px)"), "预览截断提示字号必须 ≥12px token");
    assert.ok(!preview.includes("font-size:11px"), "preview-renderer.ts 不得残留内联 11px 字号");
    assert.ok(!dialog.includes("font-size: 11px"), "dialog.ts 触及区域不得残留内联 11px 字号");
});

function compileCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

test("topic#149 审计修复浏览器：1440/390 浅/深 检索关键字 hint ≥12px 且不横向溢出", {timeout: 90_000}, async () => {
    const css = compileCss();
    const browser = await chromium.launch({headless: true});
    try {
        for (const [theme, bodyClass] of [["light", "b3-theme-light"], ["dark", "b3-theme-dark body--dark"]]) {
            for (const vp of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
                const context = await browser.newContext({viewport: vp});
                const page = await context.newPage();
                const hintText = zh.previewAnnotHint.replace("%s", "@公司税号 @纳税人识别号");
                await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%}*{box-sizing:border-box}${css}</style></head><body class="${bodyClass}">
<div class="b3-dialog__container xlc-form-host xlc-dialog-host" style="width:100%;height:100vh;box-sizing:border-box">
  <div class="xlc-pane-body" style="width:100%;box-sizing:border-box">
    <div id="hint" class="xlc-form-hint" style="margin-top:8px;font-size:var(--xlc-font-xs, 12px);color:var(--b3-theme-primary);">🏷️ ${hintText}</div>
    <div id="hintClass" class="xlc-form-hint">${hintText}</div>
  </div>
</div></body></html>`, {waitUntil: "load"});
                await page.waitForTimeout(60);
                const m = await page.evaluate(() => {
                    const readEl = (id) => {
                        const el = document.getElementById(id);
                        const cs = getComputedStyle(el);
                        const r = el.getBoundingClientRect();
                        return {fs: parseFloat(cs.fontSize), sw: el.scrollWidth, cw: el.clientWidth, left: r.left, right: r.right};
                    };
                    return {hint: readEl("hint"), hintClass: readEl("hintClass"), docSw: document.documentElement.scrollWidth, iw: window.innerWidth};
                });
                for (const key of ["hint", "hintClass"]) {
                    const item = m[key];
                    assert.ok(item.fs >= 11.99, `${theme} ${vp.width} ${key}: 检索关键字提示计算字号必须 ≥12px，实际 ${item.fs}px`);
                    assert.ok(item.sw <= item.cw + 1, `${theme} ${vp.width} ${key}: 提示不得横向溢出`);
                    assert.ok(item.left >= -0.5 && item.right <= vp.width + 0.5, `${theme} ${vp.width} ${key}: 提示必须在视口内`);
                }
                assert.ok(m.docSw <= m.iw + 1, `${theme} ${vp.width}: 页面不得横向溢出`);
                await context.close();
            }
        }
    } finally {
        await browser.close();
    }
});
