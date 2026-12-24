"use strict";
/* topic#149 常用 doc#195 三项回归（headless shell）：
   1) 常用-2：词库模态关闭后恢复宿主 window.siyuan.zIndex（单向抬升修复；外部继续抬高时不回写）。
   2) 常用-1：粗指针 300/320px 窄停靠栏下 5 个 44px 动作钮不与标题/别名重叠且全部可达；1440 细指针保持 28px 紧凑行。
   3) 常用-3：首次「选择常用内容库」弹窗 1440×900 内容完整容纳、无底边半截按钮；390×844 动作条粘底可滚动可达。 */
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

/* ---------- 1. 词库模态 zIndex 恢复（Node 逻辑） ---------- */
test("常用-2：词库模态关闭恢复宿主 window.siyuan.zIndex；外部抬高时不回写", () => {
    const {applyLexiconModalLayer} = require("./.build/entry.cjs").lexiconModalLayer;
    const prevWindow = global.window;
    const stackBefore = prevWindow && prevWindow.__LV_SURFACE_STACK__;
    const makeOverlay = () => ({style: {}});
    const makeHostWindow = (zIndex) => {
        const host = zIndex === undefined ? {} : {zIndex};
        return {siyuan: host, __LV_SURFACE_STACK__: []};
    };
    try {
        // 常规：打开前 10 → 抬到 1300 → 关闭恢复 10
        global.window = makeHostWindow(10);
        const o1 = makeOverlay();
        const r1 = applyLexiconModalLayer(o1, {idPrefix: "t149", onDismiss: () => {}});
        assert.equal(o1.style.zIndex, "1300");
        assert.equal(global.window.siyuan.zIndex, 1300);
        r1();
        assert.equal(global.window.siyuan.zIndex, 10, "关闭后必须恢复打开前的宿主 zIndex");

        // 宿主原本高于基础层：1305 → 1306 → 关闭恢复 1305
        global.window = makeHostWindow(1305);
        const o2 = makeOverlay();
        const r2 = applyLexiconModalLayer(o2, {idPrefix: "t149", onDismiss: () => {}});
        assert.equal(o2.style.zIndex, "1306");
        assert.equal(global.window.siyuan.zIndex, 1306);
        r2();
        assert.equal(global.window.siyuan.zIndex, 1305, "高宿主层级关闭后恢复 1305");

        // 打开期间外部把宿主继续抬高：关闭时不得向下覆盖外部更高值
        global.window = makeHostWindow(100);
        const o3 = makeOverlay();
        const r3 = applyLexiconModalLayer(o3, {idPrefix: "t149", onDismiss: () => {}});
        assert.equal(global.window.siyuan.zIndex, 1300);
        global.window.siyuan.zIndex = 2000;
        r3();
        assert.equal(global.window.siyuan.zIndex, 2000, "外部已抬高时关闭不得覆盖");
        r3();
        assert.equal(global.window.siyuan.zIndex, 2000, "重复释放幂等");

        // 宿主初始无 zIndex：打开写入 1300，关闭移除属性恢复原状
        global.window = makeHostWindow(undefined);
        const o4 = makeOverlay();
        const r4 = applyLexiconModalLayer(o4, {idPrefix: "t149", onDismiss: () => {}});
        assert.equal(global.window.siyuan.zIndex, 1300);
        r4();
        assert.equal("zIndex" in global.window.siyuan, false, "初始无 zIndex 时关闭应删除该属性");
    } finally {
        if (prevWindow === undefined) delete global.window;
        else {
            global.window = prevWindow;
            if (stackBefore !== undefined) prevWindow.__LV_SURFACE_STACK__ = stackBefore;
        }
    }
});

/* ---------- 2. 常用-1 窄停靠栏粗指针布局 ---------- */
function dockFixture(css, width) {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}.wrap{width:${width}px;height:820px}.xlc-dock{height:100%}</style></head>
<body class="b3-theme-light"><div class="wrap"><div class="xlc-dock">
 <div class="xlc-dock-head"><div class="xlc-dock-title"><strong>小驴常用</strong></div></div>
 <div class="xlc-dock-list">
  <div class="xlc-dock-group-head">工作</div>
  <div class="xlc-dock-row" data-index="0" role="option" aria-selected="false">
   <span class="xlc-badge xlc-badge--text">TXT</span>
   <div class="xlc-dock-row-title-wrap">
    <span class="xlc-dock-row-title">周报撰写通用模板（2026 冬季复盘长标题示例）</span>
    <div class="xlc-dock-row-meta"><span class="xlc-badge xlc-badge--shortcode">:zb</span><span class="xlc-dock-row-alias">周报模板 · 每周五提交的固定格式</span></div>
   </div>
   <div class="xlc-dock-row-actions">
    <button type="button" class="xlc-dock-act-btn" aria-label="插入到当前文档光标处">＋</button>
    <button type="button" class="xlc-dock-act-btn" aria-label="复制纯文本到剪贴板">⧉</button>
    <button type="button" class="xlc-dock-act-btn" aria-label="加入收藏">☆</button>
    <button type="button" class="xlc-dock-act-btn xlc-dock-act-btn--order" data-xlc-control="dock.item.order-up" aria-label="在当前分类内上移">↑</button>
    <button type="button" class="xlc-dock-act-btn xlc-dock-act-btn--order" data-xlc-control="dock.item.order-down" aria-label="在当前分类内下移">↓</button>
   </div>
  </div>
 </div>
</div></div></body></html>`;
}

function measureDock() {
    const R = (el) => {
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height, pos: cs.position, opacity: cs.opacity, pe: cs.pointerEvents, display: cs.display, flexWrap: cs.flexWrap};
    };
    const overlap = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
    const dock = document.querySelector(".xlc-dock");
    const row = document.querySelector(".xlc-dock-row");
    const title = document.querySelector(".xlc-dock-row-title");
    const titleWrap = document.querySelector(".xlc-dock-row-title-wrap");
    const alias = document.querySelector(".xlc-dock-row-alias");
    const actions = document.querySelector(".xlc-dock-row-actions");
    const buttons = Array.from(document.querySelectorAll(".xlc-dock-act-btn"));
    const rects = buttons.map(R);
    const aRect = R(actions);
    return {
        dock: R(dock), row: R(row), title: R(title), titleWrap: R(titleWrap), alias: R(alias), actions: aRect, buttons: rects,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        titleAliasOverlap: rects.some((b) => overlap(b, R(title))),
        aliasOverlap: rects.some((b) => overlap(b, R(alias))),
        actionsOverlapTitleWrap: overlap(aRect, R(titleWrap)),
        actionsBelowTitle: aRect.top >= R(titleWrap).bottom - 1,
        buttonsInsideDock: rects.every((b) => b.left >= R(dock).left - 0.5 && b.right <= R(dock).right + 0.5),
        buttonsDisjoint: rects.every((b, i) => rects.every((c, j) => i === j || !overlap(b, c))),
    };
}

test("常用-1 真实计算：390 粗指针 300/320px 停靠栏 5 个 44px 动作钮不压标题；1440 细指针保持 28px 紧凑行", {timeout: 90_000}, async () => {
    const css = compileCss();
    const browser = await chromium.launch({headless: true});
    try {
        const mobile = await browser.newContext({
            viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        for (const width of [300, 320]) {
            const page = await mobile.newPage();
            await page.setContent(dockFixture(css, width), {waitUntil: "load"});
            await page.waitForTimeout(120);
            const m = await page.evaluate(measureDock);
            await page.close();
            assert.equal(m.buttons.length, 5, "自定义排序模式下应渲染 5 个动作钮");
            assert.equal(m.actions.pos, "static", `粗指针 ${width}px：动作栏应回到独立行（static），不再绝对定位浮在行内`);
            assert.equal(m.row.flexWrap, "wrap", "粗指针行应允许换行成两行布局");
            assert.ok(m.row.h >= 64, `粗指针行高应 ≥64px，实际 ${Math.round(m.row.h)}px`);
            for (const b of m.buttons) {
                assert.ok(b.w >= 44 && b.h >= 44, `粗指针动作钮热区应 ≥44×44，实际 ${b.w}×${b.h}`);
                assert.ok(parseFloat(b.opacity) > 0 && b.pe === "auto", "粗指针动作钮必须可见可点");
            }
            assert.equal(m.actionsBelowTitle, true, "动作行必须位于标题/别名区域下方");
            assert.equal(m.titleAliasOverlap, false, "动作钮不得遮挡行标题");
            assert.equal(m.aliasOverlap, false, "动作钮不得遮挡别名");
            assert.equal(m.actionsOverlapTitleWrap, false, "动作栏不得与标题区域重叠");
            assert.equal(m.buttonsInsideDock, true, "全部动作钮必须在停靠栏宽度内可达");
            assert.equal(m.buttonsDisjoint, true, "5 个动作钮之间不得重叠");
            assert.equal(m.docOverflow, false, "390 页面不得横向溢出");
        }
        await mobile.close();

        const desktop = await browser.newContext({viewport: {width: 1440, height: 900}});
        for (const [dockWidth, expectedBtn] of [[300, 20], [360, 28]]) {
            const dp = await desktop.newPage();
            await dp.setContent(dockFixture(css, dockWidth), {waitUntil: "load"});
            await dp.waitForTimeout(120);
            const d = await dp.evaluate(measureDock);
            await dp.close();
            assert.equal(d.actions.pos, "absolute", `1440 细指针 ${dockWidth}px 动作栏保持原绝对定位悬停浮层`);
            assert.equal(d.row.flexWrap, "nowrap", `1440 细指针 ${dockWidth}px 行保持单行紧凑`);
            for (const b of d.buttons) {
                assert.ok(Math.abs(b.w - expectedBtn) < 0.6 && Math.abs(b.h - expectedBtn) < 0.6,
                    `1440 细指针 ${dockWidth}px 按钮应保持 ${expectedBtn}×${expectedBtn}，实际 ${b.w}×${b.h}`);
            }
            assert.ok(d.row.h < 64, `1440 细指针 ${dockWidth}px 行高应保持紧凑（<64px），实际 ${Math.round(d.row.h)}px`);
            assert.equal(d.docOverflow, false, "1440 页面不得横向溢出");
        }
        await desktop.close();
    } finally {
        await browser.close();
    }
});

/* ---------- 3. 常用-3 首次选择内容库弹窗 ---------- */
function setupFixture(css, {mobile = false} = {}) {
    const quickItems = [
        ["1", "先放一条内容", "在面板点「新建条目」，或从选区、剪贴板和右键菜单保存。"],
        ["2", "再找到它", "输入标题、标签或分类搜索；点选条目即可查看预览。"],
        ["3", "最后使用", "按 Enter 插入，或复制后粘贴；设置中的模板可在使用时填写变量。"],
    ].map(([n, t, d]) => `<div class="xlc-setup-quickstart-item"><span class="xlc-setup-quickstart-dot" aria-hidden="true">${n}</span><span class="xlc-setup-quickstart-copy"><strong class="xlc-setup-quickstart-item-title">${t}</strong><span class="xlc-setup-quickstart-item-desc">${d}</span></span></div>`).join("");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;height:100%}.b3-dialog{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}.b3-dialog__container{background:var(--b3-theme-background)}p,h3{margin:0}</style></head>
<body class="b3-theme-light"><div class="b3-dialog">
<div class="b3-dialog__container xlc-form-host xlc-settings-host xlc-setup-root-host${mobile ? " xlc-mobile-modal" : ""}" style="width:${mobile ? "100vw" : "min(680px, 92vw)"};height:${mobile ? "100dvh" : "min(820px, 92vh)"};">
 <div class="b3-dialog__header xlc-dialog-header--has-close">
  <div class="b3-dialog__title"><div class="lv-dialog-title-wrap" role="heading" aria-level="1"><span class="lv-dialog-title-icon"><svg></svg></span><span class="lv-dialog-title-text">选择常用内容库</span><span class="lv-dialog-title-pill" role="status">2026.12.38</span></div></div>
  <button type="button" class="xlc-dialog-close-btn" aria-label="关闭">×</button>
 </div>
 <div class="b3-dialog__body">
  <div class="xlc-form xlc-setup">
   <div class="xlc-steps"><span class="xlc-step-dot is-active">1</span><span class="xlc-step-line"></span><span class="xlc-step-dot">2</span><span class="xlc-step-cap">第 1 步 · 选择内容库形式</span></div>
   <p class="xlc-form-hint" style="margin-bottom:2px">条目保存在思源文档中，可继续编辑。创建新文档前会请你确认。</p>
   <p class="xlc-form-hint xlc-setup-recommendation">推荐新建一个专用库文档；它会放入你选择的已有笔记本（不会新建笔记本）。分类会保存在每条内容上，模板由你确认后导入到该文档。</p>
   <section class="xlc-setup-quickstart" role="region" aria-labelledby="xlc-setup-quickstart-title"><h3 class="xlc-setup-quickstart-title" id="xlc-setup-quickstart-title">配置完成后这样开始</h3>${quickItems}</section>
   <section class="xlc-setup-oneclick-card" role="region" aria-label="最简极速方案" style="display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1.5px solid var(--b3-theme-primary);border-radius:var(--xlc-radius-sm);background:color-mix(in srgb, var(--b3-theme-primary) 8%, var(--b3-theme-surface));margin-bottom:12px;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><strong>🚀 极速一键方案（最省心 · 推荐）</strong><span class="xlc-form-hint" style="font-size:12px;">自动建库与初始化，一键点击即完成</span></div>
    <button type="button" class="b3-button xlc-btn-primary xlc-setup-oneclick-btn" data-xlc-control="setup.oneclick.create" style="font-size:14px;font-weight:600;justify-content:center;">✨ 一键创建并开始使用（全自动）</button>
   </section>
   <div style="display:flex;align-items:center;gap:8px;margin:4px 0 10px 0;color:var(--b3-theme-on-surface);font-size:12px;"><span style="flex:1;height:1px;background:var(--b3-border-color);"></span><span>或者：手动选择其他方式 ▼</span><span style="flex:1;height:1px;background:var(--b3-border-color);"></span></div>
   <div>
    <div class="xlc-form-field"><label class="xlc-form-label" for="xlc-setup-mode">内容库形式</label><select class="b3-select" id="xlc-setup-mode" data-xlc-control="setup.mode" aria-label="内容库形式"><option>新建专用库文档（推荐）</option></select></div>
    <div class="xlc-form-field"><label class="xlc-form-label" for="xlc-setup-notebook">选择已有笔记本（不会新建笔记本）</label><select class="b3-select" id="xlc-setup-notebook" data-xlc-control="setup.notebook" aria-label="按笔记本"><option>请选择笔记本</option></select><p class="xlc-form-hint xlc-setup-notebook-status">可用笔记本已加载</p></div>
    <div class="xlc-form-field"><label class="xlc-form-label" for="xlc-setup-name">创建新库文档</label><div class="xlc-form-row"><input class="b3-text-field" id="xlc-setup-name" value="常用内容库"><button type="button" class="b3-button" data-xlc-control="setup.create">创建</button></div></div>
    <div class="xlc-form-actions" role="toolbar" aria-label="向导第一步操作"><button type="button" class="b3-button xlc-btn-ghost" data-xlc-control="setup.later">稍后再说</button><button type="button" class="b3-button" data-xlc-control="setup.next" style="display:none">下一步：确认</button></div>
   </div>
   <div style="display:none"><div class="xlc-form-actions"><button type="button" class="b3-button">返回</button><button type="button" class="b3-button xlc-btn-primary">确认</button></div></div>
  </div>
 </div>
</div></div></body></html>`;
}

function measureSetup() {
    const R = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height, pos: cs.position, ov: cs.overflowY, bg: cs.backgroundColor, boxShadow: cs.boxShadow, borderTopWidth: cs.borderTopWidth};
    };
    const container = document.querySelector(".b3-dialog__container");
    const body = document.querySelector(".b3-dialog__body");
    const actions = Array.from(document.querySelectorAll(".xlc-form.xlc-setup .xlc-form-actions")).find((el) => el.getBoundingClientRect().height > 0);
    const buttons = Array.from(document.querySelectorAll(".xlc-form.xlc-setup button, .xlc-form.xlc-setup .b3-button"))
        .filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; })
        .map((el) => ({text: (el.textContent || "").trim().slice(0, 14), ...R(el)}));
    return {
        container: R(container), body: {...R(body), scrollHeight: body.scrollHeight, clientHeight: body.clientHeight, scrollTop: body.scrollTop},
        form: R(document.querySelector(".xlc-form.xlc-setup")), actions: R(actions), buttons,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
}

test("常用-3 真实计算：1440×900 首库弹窗内容完整无底边裁切；390×844 粘底动作条可滚动到达全部动作", {timeout: 90_000}, async () => {
    const css = compileCss();
    const browser = await chromium.launch({headless: true});
    try {
        // 1440×900 桌面：内容完整容纳，不出现圆角底边半截按钮
        const desktop = await browser.newContext({viewport: {width: 1440, height: 900}});
        const dp = await desktop.newPage();
        await dp.setContent(setupFixture(css), {waitUntil: "load"});
        await dp.waitForTimeout(150);
        const d = await dp.evaluate(measureSetup);
        await desktop.close();
        assert.ok(d.body.scrollHeight <= d.body.clientHeight + 1, `1440×900 首库弹窗应完整容纳内容不滚动（scrollHeight ${d.body.scrollHeight} vs clientHeight ${d.body.clientHeight}）`);
        assert.ok(d.buttons.length >= 3, "夹具应包含一键创建/创建/稍后再说等动作按钮");
        for (const label of ["一键创建", "创建", "稍后再说"]) {
            assert.ok(d.buttons.some((b) => b.text.includes(label)), `夹具应包含「${label}」动作按钮`);
        }
        for (const b of d.buttons) {
            assert.ok(b.top >= d.container.top - 0.5 && b.bottom <= d.container.bottom + 0.5, `1440 动作「${b.text}」不得被底边裁切（bottom ${Math.round(b.bottom)} vs 容器 ${Math.round(d.container.bottom)}）`);
            assert.ok(b.h >= 28, `1440 动作「${b.text}」应完整可点（≥28px），实际 ${b.h}`);
        }
        assert.equal(d.actions.pos, "sticky", "首库弹窗底部动作条应为 sticky（修复桌面底边半截）");
        assert.notEqual(d.actions.boxShadow, "none", "粘底动作条应有顶边阴影作为可滚动提示");
        assert.equal(d.docOverflow, false, "1440 页面不得横向溢出");

        // 390×844 移动（粗指针）：动作条粘底、全部动作 ≥44px，滚动到底全部完整可点
        const mobile = await browser.newContext({
            viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const mp = await mobile.newPage();
        await mp.setContent(setupFixture(css, {mobile: true}), {waitUntil: "load"});
        await mp.waitForTimeout(150);
        const topM = await mp.evaluate(measureSetup);
        assert.ok(topM.body.scrollHeight > topM.body.clientHeight, "390 首库弹窗内容较长应可滚动");
        assert.equal(topM.actions.pos, "sticky", "390 底部动作条必须 sticky 粘底");
        assert.ok(topM.actions.top >= topM.body.top - 1 && topM.actions.bottom <= topM.body.bottom + 1, "390 首屏粘底动作条必须完整落在滚动视口内");
        assert.ok(topM.actions.top >= topM.container.top && topM.actions.bottom <= topM.container.bottom + 0.5, "390 粘底动作条不得被弹窗底边裁切");
        for (const b of topM.buttons) {
            assert.ok(b.h >= 44 - 0.5, `390 粗指针动作「${b.text}」热区应 ≥44px，实际 ${b.h}`);
        }
        // 滚动到底：创建/一键创建/稍后再说全部完整可点，且底边无截断
        await mp.evaluate(() => {
            const body = document.querySelector(".b3-dialog__body");
            body.scrollTop = body.scrollHeight;
            return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
        });
        const bottomM = await mp.evaluate(measureSetup);
        await mp.close();
        await mobile.close();
        assert.ok(bottomM.body.scrollTop > 0, "390 应实际滚动到底");
        for (const b of bottomM.buttons) {
            assert.ok(b.top >= bottomM.container.top - 0.5 && b.bottom <= bottomM.container.bottom + 0.5, `390 滚动到底后动作「${b.text}」必须完整可点（top ${Math.round(b.top)} bottom ${Math.round(b.bottom)}）`);
            assert.ok(b.h >= 44 - 0.5, `390 粗指针动作「${b.text}」热区应 ≥44px，实际 ${b.h}`);
        }
        assert.ok(bottomM.container.bottom <= 844 + 0.5, "390 弹窗底边不得超出视口");
        assert.equal(bottomM.docOverflow, false, "390 页面不得横向溢出");
    } finally {
        await browser.close();
    }
});
