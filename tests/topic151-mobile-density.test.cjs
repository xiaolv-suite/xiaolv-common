"use strict";
/* topic#151 移动端空间与密度 v1 第二批（常用）：
   1) 静态：覆盖块位于 src/styles/index.scss 末尾 @media (max-width:640px) 内，
      不写 :root、不使用 :has()、不改共享 kit/版本/预算；§3.2 token、§3.4 常用关键选择器齐备；
      热区 44 与视觉高度分离，1px 边框 border-box 补偿（::after 左右 -1px）。
   2) 浏览器：390×844 Android UA 分支验证顶栏 48 / 搜索 44 / 历史单行横滚 / 剪贴板行 48、
      320×568 不横向溢出且横滚内清空按钮可达；elementFromPoint 9 点矩阵（±21.5px 边缘探针）
      逐控件命中本控件，历史点选/删除热区不重叠。 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const SCSS_PATH = path.join(ROOT, "src", "styles", "index.scss");
const rawScss = fs.readFileSync(SCSS_PATH, "utf8").replace(/\r\n/g, "\n");
const MARKER = "topic#151 移动端空间与密度 v1（常用";
const markerIdx = rawScss.indexOf(MARKER);
const block = markerIdx >= 0 ? rawScss.slice(markerIdx) : "";

function compileCss() {
    return sass.compile(SCSS_PATH, {
        style: "compressed",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

test("topic#151 常用移动密度 v1：仅末尾 @media ≤640px 覆盖块，不污染 :root / 无 :has()", () => {
    assert.ok(markerIdx > 0, "src/styles/index.scss 末尾应存在 topic#151 常用移动密度 v1 覆盖块");
    assert.ok(markerIdx > rawScss.slice(0, markerIdx).lastIndexOf("xlc-gm-recent-clip-ops"), "覆盖块应位于旧移动规则之后（源码顺序靠后）");
    assert.match(block, /@media \(max-width: 640px\)\s*\{/, "覆盖块必须限定在 max-width:640px 手机分支");
    assert.ok(!/^\s*:root\s*\{/m.test(block), "覆盖块不得写 :root 全局变量");
    assert.ok(!block.includes(":has("), "覆盖块不得使用 :has(");
    assert.match(block, /\.xlc-dialog--mobile\[class\]\[class\]\s*\{/, "根作用域挂在常用既有移动根选择器");
    assert.ok(!block.includes("border-radius: inherit"), "热区伪元素必须方形角，避免圆角命中空洞");
    const compiled = compileCss();
    assert.ok(!compiled.includes(":has("), "编译产物保持 0 个 :has()");
    assert.match(compiled, /--lv-m-gutter:\s*12px/, "编译产物包含 v1 移动密度 token");
});

test("topic#151 常用移动密度 v1：§3.2 token 齐备且字号 ≥12px", () => {
    for (const [name, value] of Object.entries({
        "--lv-m-gutter": "12px",
        "--lv-m-section": "8px",
        "--lv-m-inner": "6px",
        "--lv-m-inline": "8px",
        "--lv-m-hit": "44px",
        "--lv-m-control": "44px",
        "--lv-m-chip": "34px",
        "--lv-m-fs-meta": "12px",
        "--lv-m-fs-body": "13px",
        "--lv-m-fs-input": "16px",
        "--lv-m-fs-title": "15px",
        "--lv-m-fs-page": "18px",
        "--lv-m-r-card": "12px",
        "--lv-m-r-ctl": "10px",
    })) {
        assert.ok(block.includes(`${name}: ${value};`), `覆盖块缺少 token ${name}: ${value};`);
    }
    const fsTokens = [...block.matchAll(/--lv-m-fs-[\w-]+:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    assert.ok(fsTokens.length >= 5 && fsTokens.every((v) => v >= 12), `移动字号 token 不得低于 12px：${fsTokens.join(", ")}`);
    const literalFonts = [...block.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    assert.ok(literalFonts.every((v) => v >= 12), `覆盖块内不得写 <12px 字号：${literalFonts.join(", ")}`);
});

test("topic#151 常用移动密度 v1：§3.4 常用视觉目标与 44px 热区外扩静态契约", () => {
    // 顶栏 48 / 主按钮视觉 34 / 搜索 44 / 历史 44 单行横滚
    assert.match(block, /\.xlc-gm-phone-topbar\s*\{[^}]*padding:\s*max\(2px,[^}]*1px\s+max\(12px/);
    assert.match(block, /\.xlc-gm-phone-topbar-actions \.xlc-btn-primary\s*\{[^}]*height:\s*34px !important;[^}]*min-height:\s*34px !important;/);
    assert.match(block, /\.xlc-gm-workspace\s*\{[^}]*padding-top:\s*0;/);
    assert.match(block, /\.xlc-search\s*\{[^}]*height:\s*44px;[^}]*min-height:\s*44px;/);
    assert.match(block, /\.xlc-search-history-bar\s*\{[^}]*height:\s*44px;[^}]*min-height:\s*44px;[^}]*overflow-y:\s*hidden;[^}]*overscroll-behavior-x:\s*contain;/);
    assert.match(block, /\.xlc-history-pill\s*\{[^}]*height:\s*32px;[^}]*min-height:\s*32px;/);
    assert.match(block, /\.xlc-history-text-btn\s*\{[^}]*position:\s*relative;[^}]*height:\s*32px;[^}]*min-height:\s*32px;/);
    assert.match(block, /\.xlc-history-del-btn\s*\{[^}]*position:\s*relative;[^}]*width:\s*44px;[^}]*height:\s*32px;[^}]*min-height:\s*32px;/);
    assert.match(block, /\.xlc-history-clear\s*\{[^}]*position:\s*relative;[^}]*width:\s*auto;[^}]*height:\s*32px;[^}]*min-height:\s*32px;/);
    // 剪贴板区：列表头 32（链接视觉 30）、行高 48、操作视觉 32（含 .b3-button 优先级覆盖）
    assert.match(block, /\.xlc-gm-recent-clip-head\s*\{[^}]*height:\s*32px;[^}]*min-height:\s*32px;/);
    assert.match(block, /\.xlc-gm-btn-link\s*\{[^}]*position:\s*relative;[^}]*height:\s*30px;[^}]*min-height:\s*30px;/);
    assert.match(block, /\.xlc-gm-recent-clip-row\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*padding:\s*4px 8px;[^}]*min-height:\s*48px;/);
    assert.match(block, /\.xlc-gm-recent-clip-ops\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*gap:\s*var\(--lv-m-inline, ?8px\);/);
    assert.match(block, /\.xlc-gm-recent-clip-ops button,\s*\.xlc-gm-recent-clip-ops \.b3-button\s*\{[^}]*height:\s*32px !important;[^}]*min-height:\s*32px !important;/);

    // 热区 ::after：top 50% / translateY(-50%) / height 44；带边框按钮左右 -1px 补偿
    const hitRuleBodies = [];
    for (const m of block.matchAll(/^[ \t]*(\.[^{};]*::after[^{};]*)\{([^}]*)\}/gm)) {
        hitRuleBodies.push({sel: m[1], body: m[2]});
    }
    assert.ok(hitRuleBodies.length >= 2, `应存在 ≥2 条热区 ::after 规则，实际 ${hitRuleBodies.length}`);
    for (const rule of hitRuleBodies) {
        assert.match(rule.body, /height:\s*var\(--lv-m-hit, ?44px\)/, `热区规则必须显式 44px 高：${rule.sel.trim()}`);
        assert.match(rule.body, /top:\s*50%/, `热区规则纵向居中：${rule.sel.trim()}`);
        assert.match(rule.body, /transform:\s*translateY\(-50%\)/, `热区规则纵向平移：${rule.sel.trim()}`);
    }
    const borderRule = hitRuleBodies.find((r) => r.sel.includes(".xlc-btn-primary::after"));
    assert.ok(borderRule, "顶栏主按钮需要热区 ::after");
    assert.match(borderRule.body, /left:\s*-1px;[\s\S]*?right:\s*-1px;/, "1px 边框 border-box 补偿：::after 左右 -1px");
    for (const sel of [".xlc-gm-recent-clip-ops button::after", ".xlc-gm-recent-clip-ops .b3-button::after"]) {
        assert.ok(borderRule.sel.includes(sel), `热区规则应覆盖 ${sel}`);
    }
    for (const sel of [".xlc-history-text-btn::after", ".xlc-history-del-btn::after", ".xlc-history-clear::after", ".xlc-gm-btn-link::after"]) {
        assert.ok(block.includes(sel), `热区规则应覆盖 ${sel}`);
    }
    assert.match(block, /\.xlc-gm-phone-topbar-actions \.xlc-mobile-close-btn\s*\{[\s\S]*?&::after\s*\{[^}]*inset:\s*0/, "顶栏图标/关闭按钮需方形覆盖层保障 44×44 圆角外命中");
});

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

function fixtureHtml(css) {
    const row = (text, time) => `<div class="xlc-gm-recent-clip-row">
          <div class="xlc-gm-recent-clip-main"><span class="xlc-gm-recent-clip-text">${text}</span><span class="xlc-gm-recent-clip-time">${time}</span></div>
          <div class="xlc-gm-recent-clip-ops">
            <button type="button" class="b3-button b3-button--small xlc-gm-row-insert">插入</button>
            <button type="button" class="b3-button b3-button--text b3-button--small xlc-gm-row-copy">复制</button>
            <button type="button" class="b3-button b3-button--text b3-button--small xlc-gm-recent-clip-save">存为常用</button>
          </div>
        </div>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{--b3-theme-surface:#fff;--b3-theme-on-surface:#222;--b3-theme-primary:#5e59cb;--b3-theme-on-primary:#fff;--b3-theme-primary-lightest:#eee;--b3-theme-background:#f6f7fb;--b3-theme-surface-light:#f7f7f7;--b3-border-color:#ddd;--b3-border-radius:8px;--b3-theme-error:#c33}html,body{margin:0;width:100%;height:100%}*{box-sizing:border-box}.b3-dialog{position:fixed;inset:0}.b3-dialog__container,.b3-dialog__body{height:100%}</style>
<style>${css}</style></head>
<body class="b3-theme-light"><div class="b3-dialog"><div class="b3-dialog__container xlc-sheet xlc-gm-surface"><div class="b3-dialog__body">
<div class="xlc-dialog xlc-gm-surface xlc-dialog--mobile">
  <div class="xlc-gm-phone-topbar">
    <div class="xlc-gm-phone-topbar-title"><span>全部常用</span></div>
    <div class="xlc-gm-phone-topbar-actions">
      <button type="button" class="xlc-gm-phone-icon-btn" aria-label="读取剪贴板">⎘</button>
      <button type="button" class="b3-button xlc-btn-primary xlc-gm-btn-sm xlc-gm-btn-touch">+ 收藏常用</button>
      <button type="button" class="xlc-gm-phone-icon-btn" aria-label="偏好设置">⚙</button>
      <button type="button" class="xlc-mobile-close-btn" aria-label="关闭">✕</button>
    </div>
  </div>
  <div class="xlc-gm-workspace">
    <div class="xlc-top"><div class="xlc-top-main">
      <div class="xlc-search-block">
        <div class="xlc-search"><input class="xlc-search-input" placeholder="搜索常用语、标签或 @全库"></div>
        <div class="xlc-search-history-bar">
          <span class="xlc-history-label">历史：</span>
          <span class="xlc-history-pill"><button type="button" class="xlc-history-text-btn">发票资料</button><button type="button" class="xlc-history-del-btn" aria-label="删除历史">×</button></span>
          <span class="xlc-history-pill"><button type="button" class="xlc-history-text-btn">延期道歉</button><button type="button" class="xlc-history-del-btn" aria-label="删除历史">×</button></span>
          <button type="button" class="xlc-history-clear">清空</button>
        </div>
      </div>
      <div class="xlc-gm-filter-controls">
        <select class="xlc-gm-select"><option>类型：全部</option></select>
        <select class="xlc-gm-select"><option>默认置顶顺序</option></select>
      </div>
    </div></div>
    <div class="xlc-body"><div class="xlc-gm-list-col">
      <div class="xlc-gm-pinned-section" style="min-height:80px"></div>
      <section class="xlc-gm-recent-clip-section">
        <div class="xlc-gm-section-label-row xlc-gm-recent-clip-head">
          <div class="xlc-gm-recent-clip-title-wrap"><b>最近剪贴板</b><span class="xlc-gm-recent-clip-count">2 / 2</span></div>
          <div class="xlc-gm-recent-clip-head-actions">
            <button type="button" class="xlc-gm-btn-link">折叠 ▴</button>
            <button type="button" class="xlc-gm-btn-link xlc-gm-btn-link--accent">查看全部 (2) →</button>
          </div>
        </div>
        <div class="xlc-gm-recent-clip-card">${row("顺丰速运单号：SF1092837465 收件人张三", "1分钟前")}${row("开票抬头：北京小驴科技有限公司 税号", "1小时前")}</div>
      </section>
      <div class="xlc-gm-section-label-row"><b>全部分组清单</b><span>共 5 项</span></div>
      <div class="xlc-list"><div style="height:760px"></div></div>
    </div></div>
    <div class="xlc-gm-phone-bottom-nav">
      <button type="button" class="xlc-gm-phone-nav-item is-active">全部常用</button>
      <button type="button" class="xlc-gm-phone-nav-item">置顶</button>
      <button type="button" class="xlc-gm-phone-nav-item">剪贴板</button>
      <button type="button" class="xlc-gm-phone-nav-item">极速搜</button>
    </div>
  </div>
</div>
</div></div></div></body></html>`;
}

test("topic#151 常用移动密度 v1 浏览器：390/320 视觉尺寸、无横向溢出、9 点命中矩阵", {timeout: 120_000}, async () => {
    const css = compileCss();
    const html = fixtureHtml(css);
    const browser = await chromium.launch({headless: true});
    try {
        for (const vp of [{width: 390, height: 844}, {width: 320, height: 568}]) {
            const context = await browser.newContext({
                viewport: vp,
                isMobile: true,
                hasTouch: true,
                deviceScaleFactor: 2,
                userAgent: ANDROID_UA,
            });
            const page = await context.newPage();
            await page.setContent(html, {waitUntil: "load"});
            await page.evaluate(() => {
                document.querySelectorAll(".xlc-gm-list-col").forEach((el) => { el.scrollTop = 0; });
                document.querySelectorAll(".xlc-search-history-bar").forEach((el) => { el.scrollLeft = 0; });
            });
            await page.waitForTimeout(80);

            const m = await page.evaluate(() => {
                const box = (sel) => {
                    const el = document.querySelector(sel);
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    const cs = getComputedStyle(el);
                    return {x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), fs: parseFloat(cs.fontSize)};
                };
                const all = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
                    const r = el.getBoundingClientRect();
                    return {w: +r.width.toFixed(1), h: +r.height.toFixed(1), fs: parseFloat(getComputedStyle(el).fontSize)};
                });
                const hbar = document.querySelector(".xlc-search-history-bar");
                const hcs = getComputedStyle(hbar);
                return {
                    docSw: document.documentElement.scrollWidth,
                    iw: window.innerWidth,
                    topbar: box(".xlc-gm-phone-topbar"),
                    cta: box(".xlc-gm-phone-topbar-actions .xlc-btn-primary"),
                    icon: box(".xlc-gm-phone-topbar-actions .xlc-gm-phone-icon-btn"),
                    close: box(".xlc-mobile-close-btn"),
                    workspace: box(".xlc-gm-workspace"),
                    search: box(".xlc-search"),
                    input: box(".xlc-search-input"),
                    historyBar: box(".xlc-search-history-bar"),
                    historyBarOverflowX: hcs.overflowX,
                    historyBarOverflowY: hcs.overflowY,
                    historyBarWrap: hcs.flexWrap,
                    historyBarScrollable: hbar.scrollWidth > hbar.clientWidth + 1,
                    pill: box(".xlc-history-pill"),
                    textBtn: box(".xlc-history-text-btn"),
                    delBtn: box(".xlc-history-del-btn"),
                    clear: box(".xlc-history-clear"),
                    filter: box(".xlc-gm-filter-controls"),
                    select: box(".xlc-gm-select"),
                    recentHead: box(".xlc-gm-recent-clip-head"),
                    recentLink: box(".xlc-gm-recent-clip-head-actions .xlc-gm-btn-link"),
                    recentRow: box(".xlc-gm-recent-clip-row"),
                    recentOps: all(".xlc-gm-recent-clip-ops button"),
                    nav: all(".xlc-gm-phone-nav-item"),
                    textOverflow: getComputedStyle(document.querySelector(".xlc-gm-recent-clip-text")).textOverflow,
                    textWhiteSpace: getComputedStyle(document.querySelector(".xlc-gm-recent-clip-text")).whiteSpace,
                };
            });

            assert.ok(m.docSw <= m.iw + 1, `${vp.width}: 页面不得横向溢出（scrollWidth=${m.docSw}, innerWidth=${m.iw}）`);
            assert.ok(Math.abs(m.topbar.h - 48) <= 0.6, `${vp.width}: 顶栏应为 48px，实际 ${m.topbar.h}`);
            assert.ok(Math.abs(m.cta.h - 34) <= 0.6 && m.cta.w >= 44, `${vp.width}: 顶栏主按钮视觉 34 且宽 ≥44，实际 ${m.cta.w}×${m.cta.h}`);
            for (const [name, b] of [["icon", m.icon], ["close", m.close]]) {
                assert.ok(b.w >= 43.5 && b.h >= 43.5, `${vp.width}: ${name} 应 44×44 触摸目标，实际 ${b.w}×${b.h}`);
            }
            assert.ok(m.search.h >= 44 - 0.5, `${vp.width}: 搜索框应 44px，实际 ${m.search.h}`);
            assert.ok(m.input.h >= 44 - 0.5 && m.input.fs >= 16, `${vp.width}: 搜索输入 ≥44 高 / 16px 字，实际 ${m.input.h}/${m.input.fs}`);
            assert.ok(Math.abs(m.historyBar.h - 44) <= 0.6 && m.historyBarOverflowY === "hidden" && m.historyBarWrap === "nowrap",
                `${vp.width}: 历史条 44px 单行横滚，实际 h=${m.historyBar.h} overflowY=${m.historyBarOverflowY} wrap=${m.historyBarWrap}`);
            assert.equal(m.historyBarOverflowX, "auto", `${vp.width}: 历史条应可横向滚动`);
            if (vp.width <= 320) assert.ok(m.historyBarScrollable, "320px: 历史条应产生横向滚动以容纳清空按钮");
            assert.ok(Math.abs(m.pill.h - 32) <= 0.6 && Math.abs(m.textBtn.h - 32) <= 0.6 && Math.abs(m.delBtn.h - 32) <= 0.6 && Math.abs(m.clear.h - 32) <= 0.6,
                `${vp.width}: 历史胶囊/文字/删除/清空视觉 32px，实际 pill=${m.pill.h} text=${m.textBtn.h} del=${m.delBtn.h} clear=${m.clear.h}`);
            assert.ok(m.textBtn.w >= 44 && m.delBtn.w >= 44 && m.clear.w >= 44, `${vp.width}: 历史文字/删除/清空宽度均 ≥44`);
            assert.ok(m.textBtn.x + m.textBtn.w <= m.delBtn.x + 0.5, `${vp.width}: 历史点选与删除按钮热区不得重叠`);
            assert.ok(Math.abs(m.select.h - 44) <= 0.6, `${vp.width}: 筛选下拉保持 44px，实际 ${m.select.h}`);
            assert.ok(Math.abs(m.recentHead.h - 32) <= 0.6, `${vp.width}: 剪贴板列表头 32px，实际 ${m.recentHead.h}`);
            assert.ok(Math.abs(m.recentLink.h - 30) <= 0.6 && m.recentLink.w >= 44, `${vp.width}: 剪贴板列表头链接视觉 30 宽 ≥44，实际 ${m.recentLink.w}×${m.recentLink.h}`);
            assert.ok(Math.abs(m.recentRow.h - 48) <= 1.2, `${vp.width}: 剪贴板行高应约 48px，实际 ${m.recentRow.h}`);
            for (const ops of m.recentOps) {
                assert.ok(Math.abs(ops.h - 32) <= 0.6 && ops.w >= 44, `${vp.width}: 剪贴板操作按钮视觉 32 宽 ≥44，实际 ${ops.w}×${ops.h}`);
            }
            assert.equal(m.textOverflow, "ellipsis", "剪贴板内容需单行省略");
            assert.equal(m.textWhiteSpace, "nowrap", "剪贴板内容需单行截断");
            for (const nav of m.nav) assert.ok(nav.w >= 43.5 && nav.h >= 43.5, `${vp.width}: 底栏 Tab ≥44×44`);

            // elementFromPoint 9 点矩阵：每控件中心 + 四边/四角 ±21.5px（44px 有效盒内边缘探针）
            const hit = await page.evaluate(() => {
                const selectors = [
                    ".xlc-gm-phone-topbar-actions .xlc-gm-phone-icon-btn",
                    ".xlc-gm-phone-topbar-actions .xlc-btn-primary",
                    ".xlc-mobile-close-btn",
                    ".xlc-history-text-btn",
                    ".xlc-history-del-btn",
                    ".xlc-history-clear",
                    ".xlc-gm-select",
                    ".xlc-gm-recent-clip-head-actions .xlc-gm-btn-link",
                    ".xlc-gm-recent-clip-ops button",
                    ".xlc-gm-phone-nav-item",
                ];
                const seen = new Set();
                const out = [];
                for (const sel of selectors) {
                    for (const el of document.querySelectorAll(sel)) {
                        if (seen.has(el)) continue;
                        seen.add(el);
                        const cs = getComputedStyle(el);
                        if (cs.visibility === "hidden" || cs.display === "none") continue;
                        if (el.getBoundingClientRect().width <= 0 || el.getBoundingClientRect().height <= 0) continue;
                        el.scrollIntoView({block: "center", inline: "center"});
                        const r = el.getBoundingClientRect();
                        const cx = r.left + r.width / 2;
                        const cy = r.top + r.height / 2;
                        const offsets = [-21.5, 0, 21.5];
                        let hits = 0;
                        const misses = [];
                        for (const dy of offsets) {
                            for (const dx of offsets) {
                                const top = document.elementFromPoint(cx + dx, cy + dy);
                                const ok = top === el || Boolean(top && el.contains(top));
                                if (ok) hits++;
                                else misses.push({dx, dy, hit: top ? String(top.className || top.tagName).slice(0, 48) : "null"});
                            }
                        }
                        out.push({
                            cls: String(el.className || "").slice(0, 56),
                            text: (el.textContent || "").trim().slice(0, 14),
                            rect: {x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1)},
                            hits,
                            misses: misses.slice(0, 2),
                        });
                    }
                }
                return out;
            });
            assert.ok(hit.length >= 20, `${vp.width}: 命中矩阵应覆盖 ≥20 个控件，实际 ${hit.length}`);
            const bad = hit.filter((h) => h.hits !== 9);
            assert.deepEqual(bad, [], `${vp.width}: 9 点命中矩阵存在未命中控件：${JSON.stringify(bad, null, 2)}`);
            assert.equal(hit.length, 23, `${vp.width}: 期望覆盖 23 个控件（顶栏 4 + 历史 5 + 下拉 2 + 列表头链接 2 + 操作 6 + 底栏 4）`);
            await context.close();
        }
    } finally {
        await browser.close();
    }
});
