"use strict";
/* 常用-11 回归：390×844 移动发现弹窗首屏。
   静态：≤620px 规则把筛选 5 个控件收成 2 行网格（3 下拉 + 2 输入）并收紧头部/提示。
   真实计算（Playwright 自带 headless shell）：390 宽下 5 个筛选控件占 ≤2 行、全部 ≥44px 且可达，
   首屏在粘底操作栏上方完整可见 ≥2 个候选，候选行右侧「加入常用库」在视口内，弹窗根无横向溢出；
   1440 桌面保持原单行筛选与 4 行候选几何。 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");

function compileCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

function row(title, summary, tags) {
    return `<div class="xlc-discovery-row" tabindex="0" role="listitem" aria-label="${title}">
      <label class="xlc-discovery-check"><input type="checkbox" data-xlc-control="discovery.candidate.select" aria-label="加入：${title}"></label>
      <div class="xlc-discovery-row-body">
        <div class="xlc-discovery-row-title">${title}</div>
        <div class="xlc-discovery-row-meta">片段模板 · /工作笔记/周报与复盘模板.md · ${tags}</div>
        <div class="xlc-discovery-row-summary">${summary}</div>
      </div>
      <div class="xlc-discovery-row-side"><span class="xlc-badge">待收录</span><button type="button" class="b3-button xlc-btn-primary" data-xlc-discovery-action="add-one">加入常用库</button></div>
    </div>`;
}

function fixture(css) {
    const rows = [
        row("周报撰写通用模板", "本周完成：1. 需求评审；2. 联调上线；3. 复盘与下周计划。", "工作, 模板"),
        row("项目上线检查清单", "确认回滚方案、监控告警、值班表与发布公告已就绪。", "工作, 清单"),
        row("复盘会议发言框架", "先讲结论与数据，再讲原因与改进项，最后明确负责人和时间点。", "工作"),
        row("Weekly status update template", "Shipped the discovery panel and fixed layout metrics for mobile screens.", "模板"),
    ].join("");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}.b3-dialog{position:fixed;inset:0}</style></head>
<body class="b3-theme-light"><div class="b3-dialog">
<div class="b3-dialog__container xlc-form-host xlc-discovery-host" style="width:100vw;height:100dvh">
 <div class="b3-dialog__header fn__none"><div class="b3-dialog__title">从当前文档发现</div></div>
 <div class="b3-dialog__body">
  <div class="xlc-form xlc-discovery" data-xlc-discovery="dialog">
   <div class="xlc-discovery-head">
    <div class="xlc-discovery-heading">
     <h2 class="xlc-form-title">从当前文档发现</h2>
     <div class="xlc-discovery-scope-row">
      <label class="xlc-form-hint">扫描范围：<select class="b3-select xlc-discovery-scope-select" aria-label="扫描范围"><option>当前文档</option></select></label>
      <div class="xlc-discovery-scope-target"></div>
      <span class="xlc-form-hint xlc-discovery-scope">入口文档：/工作笔记/周报与复盘模板.md</span>
     </div>
    </div>
    <button type="button" class="b3-button xlc-btn-ghost" data-xlc-discovery-action="close">关闭</button>
   </div>
   <div class="xlc-discovery-notice xlc-form-hint" role="note">只读取当前文档的顶层块；收录前可预览，原文不会被修改。</div>
   <div class="xlc-discovery-status-row">
    <div class="xlc-status" role="status">已扫描 42 个块，发现 6 个候选</div>
    <button type="button" class="b3-button xlc-btn-ghost">重新扫描</button>
   </div>
   <div class="xlc-discovery-filters" role="toolbar" aria-label="发现筛选工具栏">
    <span class="xlc-form-label">筛选</span>
    <select class="b3-select" data-xlc-control="discovery.filter.status" aria-label="筛选"><option>全部状态</option></select>
    <select class="b3-select" data-xlc-control="discovery.filter.type" aria-label="类型"><option>全部类型</option></select>
    <select class="b3-select" data-xlc-control="discovery.filter.length" aria-label="字数长度区间筛选"><option>全部字数</option></select>
    <input class="b3-text-field" data-xlc-control="discovery.filter.text" placeholder="筛选标题、摘要或来源" aria-label="筛选标题、摘要或来源">
    <input class="b3-text-field" data-xlc-control="discovery.filter.tag" placeholder="按原生/常用标签筛选" aria-label="按原生/常用标签筛选">
    <div class="xlc-discovery-tag-facets" role="toolbar" aria-label="候选标签">
      <span class="xlc-discovery-tag-facets-label">候选标签</span>
      <button type="button" class="b3-button xlc-tag-facet" aria-pressed="false">工作</button>
      <button type="button" class="b3-button xlc-tag-facet" aria-pressed="false">模板</button>
      <button type="button" class="b3-button xlc-tag-facet" aria-pressed="false">清单</button>
    </div>
    <button type="button" class="b3-button xlc-btn-ghost" data-xlc-discovery-action="save-view">保存视图</button>
    <button type="button" class="b3-button xlc-btn-ghost" data-xlc-discovery-action="select-filtered" aria-pressed="false">选中当前筛选（0）</button>
   </div>
   <label class="xlc-form-label xlc-discovery-mode-row">
    <span>加入方式</span>
    <select class="b3-select" data-xlc-control="discovery.add-mode" aria-label="加入方式"><option>建立引用入口（源块不动）</option></select>
    <span class="xlc-form-hint">引用入口只保存来源块 ID 和元数据，调用时读取源块最新正文。</span>
   </label>
   <div class="xlc-discovery-category-settings">
    <label class="xlc-form-label" for="xlc-discovery-default-category">默认分类</label>
    <input type="text" id="xlc-discovery-default-category" class="b3-text-field" value="待整理">
    <span class="xlc-form-hint">新收录项默认使用此分类；预览中可单独修改当前条目。</span>
   </div>
   <div class="xlc-discovery-content">
    <div class="xlc-discovery-list" role="region" aria-label="从当前文档发现"><div role="list">${rows}</div></div>
    <section class="xlc-discovery-preview">
     <h3>候选预览</h3>
     <div class="xlc-discovery-candidate-category">
      <label class="xlc-form-label" for="xlc-discovery-candidate-category">当前条目分类</label>
      <input type="text" id="xlc-discovery-candidate-category" class="b3-text-field" value="待整理" disabled>
      <button type="button" class="b3-button xlc-btn-ghost" disabled>使用默认分类</button>
     </div>
     <pre class="xlc-discovery-preview-body" tabindex="0" role="region" aria-label="候选预览">选择一条候选后查看正文；收录前会再次校验来源。</pre>
    </section>
   </div>
   <div class="xlc-discovery-footer" role="toolbar" aria-label="发现操作栏">
    <span class="xlc-form-hint xlc-discovery-selected-label" role="status">已选 0 项</span>
    <label class="xlc-discovery-force"><input type="checkbox"><span>允许收录内容相同的条目</span></label>
    <button type="button" class="b3-button xlc-btn-primary" data-xlc-discovery-action="add-selected">加入选中项</button>
   </div>
   <div class="xlc-discovery-receipt" role="status" style="display:none"></div>
  </div>
 </div>
</div></div></body></html>`;
}

function measureInPage() {
    const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {top: r.top, bottom: r.bottom, height: r.height, left: r.left, right: r.right};
    };
    const root = document.querySelector(".xlc-discovery");
    const footer = document.querySelector(".xlc-discovery-footer");
    const filters = document.querySelector(".xlc-discovery-filters");
    const controls = Array.from(filters.querySelectorAll('[data-xlc-control^="discovery.filter."]'));
    const rows = Array.from(document.querySelectorAll(".xlc-discovery-row"));
    const viewportW = window.innerWidth;
    const footerTop = footer.getBoundingClientRect().top;
    return {
        viewportW,
        filterControlRows: [...new Set(controls.map(el => Math.round(el.getBoundingClientRect().top)))].length,
        controls: controls.map(el => ({...rect(el), height: el.getBoundingClientRect().height, fontSize: parseFloat(getComputedStyle(el).fontSize)})),
        filters: rect(filters),
        rows: rows.map(el => rect(el)),
        sideButtons: rows.map(el => rect(el.querySelector('[data-xlc-discovery-action="add-one"]'))),
        footerTop,
        fullRowsAboveFooter: rows.filter(el => el.getBoundingClientRect().bottom <= footerTop + 0.5).length,
        visibleRows: rows.filter(el => {
            const r = el.getBoundingClientRect();
            return r.top < window.innerHeight && r.bottom > 0;
        }).length,
        rootScrollWidth: root.scrollWidth,
        rootClientWidth: root.clientWidth,
        docOverflow: document.documentElement.scrollWidth > viewportW + 1,
    };
}

test("常用-11 静态：≤620px 发现筛选网格与收紧规则存在", () => {
    const css = compileCss();
    const mediaBlocks = [...css.matchAll(/@media \(max-width: 620px\)\s*\{/g)];
    const near = mediaBlocks.map(m => css.slice(m.index, m.index + 4200));
    const mobileBlock = near.find(s => /\.xlc-discovery-filters\s*\{[^}]*display:\s*grid/.test(s));
    assert.ok(mobileBlock, "≤620px 必须存在发现筛选的 grid 规则");
    assert.match(mobileBlock, /grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(mobileBlock, /\.xlc-discovery-filters \.b3-select\s*\{[^}]*grid-column:\s*span 2/);
    assert.match(mobileBlock, /\.xlc-discovery-filters \.b3-text-field\s*\{[^}]*grid-column:\s*span 3/);
    assert.match(mobileBlock, /\.xlc-discovery-content\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test("常用-11 真实计算：390 发现弹窗筛选 5 控件 ≤2 行、首屏完整可见 ≥2 个候选；1440 桌面不回归", {timeout: 90_000}, async () => {
    const css = compileCss();
    const browser = await chromium.launch({headless: true});
    try {
        const mobile = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 3,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const mp = await mobile.newPage();
        await mp.setContent(fixture(css), {waitUntil: "load"});
        await mp.waitForTimeout(150);
        const m = await mp.evaluate(measureInPage);
        await mobile.close();

        assert.equal(m.controls.length, 5, "筛选控件必须是 5 个（状态/类型/字数/文本/标签）");
        assert.ok(m.filterControlRows <= 2, `390 筛选 5 控件必须收在 ≤2 行，实际 ${m.filterControlRows} 行`);
        for (const c of m.controls) {
            assert.ok(c.height >= 44, `筛选控件高度必须 ≥44px，实际 ${c.height}px`);
            assert.ok(c.left >= m.filters.left - 0.5 && c.right <= m.filters.right + 0.5, "筛选控件必须完整落在筛选区内（全部可达）");
            assert.ok(c.fontSize >= 12, `筛选控件字号必须 ≥12px，实际 ${c.fontSize}px`);
        }
        assert.ok(m.fullRowsAboveFooter >= 2, `390 首屏在粘底操作栏上方完整可见候选必须 ≥2 个，实际 ${m.fullRowsAboveFooter} 个`);
        assert.ok(m.rows[0].top <= 560, `首个候选 top 应明显上移（≤560），实际 ${Math.round(m.rows[0].top)}px`);
        for (const side of m.sideButtons) {
            assert.ok(side.left >= 0 && side.right <= m.viewportW, `候选行「加入常用库」按钮必须落在视口内，实际 right=${Math.round(side.right)}`);
        }
        assert.ok(m.rootScrollWidth <= m.rootClientWidth + 1, `390 发现弹窗根不得横向溢出（scrollWidth ${m.rootScrollWidth} vs clientWidth ${m.rootClientWidth}）`);
        assert.equal(m.docOverflow, false, "390 页面不得横向溢出");

        const desktop = await browser.newContext({viewport: {width: 1440, height: 900}});
        const dp = await desktop.newPage();
        await dp.setContent(fixture(css), {waitUntil: "load"});
        await dp.waitForTimeout(150);
        const d = await dp.evaluate(measureInPage);
        await desktop.close();

        assert.equal(d.filterControlRows, 1, `1440 桌面筛选 5 控件应保持单行，实际 ${d.filterControlRows} 行`);
        assert.ok(d.visibleRows >= 4, `1440 桌面首屏应可见 ≥4 个候选，实际 ${d.visibleRows} 个`);
        assert.equal(d.docOverflow, false, "1440 页面不得横向溢出");
    } finally {
        await browser.close();
    }
});
