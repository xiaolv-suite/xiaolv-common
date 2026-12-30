"use strict";
/* Q-02 移动端 44px 触控热区 / 12px 最小字号回归。
   1) 静态：编译全部 UI SCSS，按媒体/容器上下文断言 —— 移动/窄屏/容器查询内无 <12px 字号；
      粗指针/无 hover 规则内可交互控件不声明 <44px 尺寸；关键控件契约保持 12/44。
   2) 真实计算（有系统 Chrome 时）：390×844 移动宿主下检查设置导航条、开关行、变量表单选项、
      模板删除按钮与窄容器 Dock chips；并复核 1440 桌面不被移动规则膨胀。 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sass = require("sass");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const postcss = require(path.join(ROOT, "node_modules", ".pnpm", "postcss@8.5.28", "node_modules", "postcss"));

function compileCss() {
    return sass.compile(path.join(ROOT, "src", "styles", "index.scss"), {
        style: "expanded",
        loadPaths: [path.join(ROOT, "src", "styles")],
        silenceDeprecations: ["import"],
    }).css;
}

function contextOf(rule) {
    const ctx = [];
    for (let p = rule.parent; p && p.type !== "root"; p = p.parent) {
        if (p.type === "atrule") ctx.unshift(`@${p.name} ${p.params}`);
    }
    return ctx;
}

const css = compileCss();
const ast = postcss.parse(css);

/* 常用-09：字号地板门禁全量版——编译后 CSS 的基线规则/非媒体块/组件 partial 也一律纳入；
   如需保留 10px 角标必须写入显式白名单并写明理由（当前 0 条）。 */
const SUB12_FONT_WHITELIST = new Map([
    // key = `${selector} { font-size: ${decl.value} } @ ${ctx.join(" | ")}` -> reason
]);

test("Q-02 静态：全仓任何位置（含基线/非媒体块）无 <12px 字号声明（显式白名单除外）", () => {
    const hits = [];
    const whitelisted = [];
    ast.walkRules((rule) => {
        const ctx = contextOf(rule);
        rule.walkDecls("font-size", (decl) => {
            const px = /^(\d+(?:\.\d+)?)px$/.exec(decl.value.trim());
            if (!px || Number(px[1]) >= 12) return;
            const hit = `${rule.selector.replace(/\s+/g, " ").trim()} { font-size: ${decl.value} } @ ${ctx.join(" | ")}`;
            if (SUB12_FONT_WHITELIST.has(hit)) {
                whitelisted.push(hit);
                return;
            }
            hits.push(hit);
        });
    });
    assert.deepEqual(hits, [], `全仓仍有未列入白名单的 <12px 字号:\n${hits.join("\n")}`);
    for (const key of SUB12_FONT_WHITELIST.keys()) {
        assert.ok(whitelisted.includes(key), `白名单条目已失效（不再命中），请清理: ${key}`);
    }
});

test("Q-02 静态：SCSS 源文件与字号 token 不再写死 <12px（含 font 简写/--xlc-font-2xs）", () => {
    const stylesDir = path.join(ROOT, "src", "styles");
    const hits = [];
    for (const file of fs.readdirSync(stylesDir).filter((name) => name.endsWith(".scss"))) {
        const raw = fs.readFileSync(path.join(stylesDir, file), "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/\/\/[^\n]*/g, "");
        for (const match of raw.matchAll(/(?:font-size\s*:\s*|font\s*:\s*[^;\n]*?)(\d+(?:\.\d+)?)px/g)) {
            if (Number(match[1]) < 12) hits.push(`${file}: ${match[0].trim().slice(0, 80)}`);
        }
        for (const match of raw.matchAll(/--xlc-font-2xs\s*:\s*(\d+(?:\.\d+)?)px/g)) {
            if (Number(match[1]) < 12) hits.push(`${file}: ${match[0]}`);
        }
    }
    assert.deepEqual(hits, [], `src/styles SCSS 仍有写死的 <12px 字号:\n${hits.join("\n")}`);
    const pillRule = /\.xlc-gm-pill-badge\s*\{[^}]*font-size:\s*12px;[^}]*\}/.exec(fs.readFileSync(path.join(stylesDir, "index.scss"), "utf8"));
    assert.ok(pillRule, "常用-09：.xlc-gm-pill-badge 基线规则字号必须为 12px");
});

test("Q-02 静态：TS 内联样式/模板无 <12px 字号字面量（CM-18：桌面悬浮窗 8 处 11/11.5px 清零）", () => {
    const srcDir = path.join(ROOT, "src");
    const hits = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
            const full = path.join(dir, entry.name);
            const rel = path.relative(ROOT, full).replace(/\\/g, "/");
            if (entry.isDirectory()) {
                // 共享 lv-kit 资产由 kit 源统一治理，不在本仓改（通透性由共享层门禁负责）
                if (rel === "src/libs" || rel.startsWith("src/libs/")) continue;
                walk(full);
                continue;
            }
            if (!/\.(?:ts|js|svelte)$/i.test(entry.name)) continue;
            const raw = fs.readFileSync(full, "utf8")
                .replace(/\/\*[\s\S]*?\*\//g, "")
                .replace(/^[ \t]*\/\/[^\n]*/gm, "");
            for (const match of raw.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) {
                if (Number(match[1]) < 12) hits.push(`${rel}: ${match[0]}`);
            }
            for (const match of raw.matchAll(/fontSize\s*=\s*["'](\d+(?:\.\d+)?)px["']/g)) {
                if (Number(match[1]) < 12) hits.push(`${rel}: ${match[0]}`);
            }
        }
    };
    walk(srcDir);
    assert.deepEqual(hits, [], `src（不含共享 src/libs）仍有内联 <12px 字号字面量:\n${hits.join("\n")}`);

    const floatSrc = fs.readFileSync(path.join(srcDir, "ui", "desktop-float-window.ts"), "utf8");
    const floatSize = (selector) => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const match = new RegExp(`${escaped}\\s*\\{[^}]*font-size:\\s*(\\d+(?:\\.\\d+)?)px;`).exec(floatSrc);
        assert.ok(match, `desktop-float-window 缺少 ${selector} 字号规则`);
        return Number(match[1]);
    };
    for (const selector of [".tab", ".cat-chip", ".arrow-btn", ".sec-head", ".sec-link", ".row-sub", ".copy-btn", ".toast"]) {
        const size = floatSize(selector);
        assert.ok(size >= 12, `CM-18 余留：desktop-float-window ${selector} 字号必须 ≥12px，实际 ${size}px`);
    }
});

test("Q-02 静态：粗指针/无 hover 规则内交互控件 ≥44px", () => {
    const hits = [];
    // 孙堃 msg#23143 44px 审计（topic#203）：以下次级胶囊改为 30px 视觉 + ::after 透明 44px 热区。
    const COMPACT_30_WITH_HIT = new Set([
        ".xlc-row-action--pill", ".xlc-settings-nav-pill", ".xlc-quick-option-pill",
        ".xlc-multi-option-pill", ".xlc-gm-type-chip", ".xlc-lexicon-chip", ".xlc-lexicon-entry-seg-btn",
    ]);
    ast.walkRules((rule) => {
        const ctx = contextOf(rule);
        const isCoarse = ctx.some((entry) => /^@media/.test(entry) && /pointer:\s*coarse|hover:\s*none/.test(entry));
        if (!isCoarse) return;
        const selector = rule.selector.replace(/\s+/g, " ").trim();
        if (/svg|::?before|::?after|\bglyph\b/i.test(selector)) return;
        // .xlc-switch 是 label 内子视觉开关，由整行 label 44px + 伪元素外扩 + 真实浏览器验证承接。
        if (selector === ".xlc-switch") return;
        rule.walkDecls((decl) => {
            if (!["min-height", "height", "min-width", "width"].includes(decl.prop)) return;
            const px = /^(\d+(?:\.\d+)?)px$/.exec(decl.value.trim());
            if (!px || Number(px[1]) >= 44 || Number(px[1]) <= 0) return;
            if (!/(button|btn|chip|tab|summary|select|input|textarea|action|toggle|switch|search|pill|del)/i.test(selector)) return;
            const bareSelector = selector.split(" ").pop() || selector;
            if (Number(px[1]) === 30 && COMPACT_30_WITH_HIT.has(bareSelector) && ["min-height", "height"].includes(decl.prop)) return;
            if (Number(px[1]) === 36 && bareSelector === ".xlc-row-action--pill" && decl.prop === "min-width") return;
            hits.push(`${selector} { ${decl.prop}: ${decl.value} } @ ${ctx.join(" | ")}`);
        });
    });
    assert.deepEqual(hits, [], `粗指针/无 hover 下仍有 <44px 交互控件:\n${hits.join("\n")}`);
});

test("Q-02 静态：关键控件字号 12px / 热区 44px 契约", () => {
    const dockFonts = {};
    let navPillCoarse44 = false;
    let settingRowCoarse44 = false;
    let quickPillCoarse44 = false;
    let ctDelCoarse44 = false;
    let varbtnCoarse44 = false;

    ast.walkRules((rule) => {
        const selector = rule.selector.replace(/\s+/g, " ").trim();
        const ctx = contextOf(rule);
        const ctxText = ctx.join(" | ");
        const inNarrowContainer = ctx.some((entry) => /^@container/.test(entry)
            && /max-width:\s*(\d+)px/.test(entry)
            && Number(/max-width:\s*(\d+)px/.exec(entry)[1]) <= 300);
        if (inNarrowContainer && selector.startsWith(".xlc-dock ")) {
            for (const cls of [".xlc-dock-chip", ".xlc-dock-act-btn", ".xlc-dock-group-head"]) {
                if (selector.endsWith(cls)) {
                    rule.walkDecls("font-size", (decl) => { dockFonts[cls] = decl.value.trim(); });
                }
            }
        }
        if (!/pointer:\s*coarse/.test(ctxText)) return;
        const selectors = selector.split(",").map((part) => part.trim());
        const is44 = (decl) => decl.prop === "min-height" && decl.value.trim() === "44px";
        const is30 = (decl) => decl.prop === "min-height" && decl.value.trim().startsWith("30px");
        const has = (target) => selectors.includes(target);
        if (has(".xlc-settings-nav-bar .xlc-settings-nav-pill")) {
            rule.walkDecls("min-height", (decl) => { if (is30(decl)) navPillCoarse44 = true; });
        }
        if (has(".xlc-setting-row")) {
            rule.walkDecls("min-height", (decl) => { if (is44(decl)) settingRowCoarse44 = true; });
        }
        if (has(".xlc-varform .xlc-varform-quick-options .xlc-quick-option-pill")) {
            rule.walkDecls("min-height", (decl) => { if (is30(decl)) quickPillCoarse44 = true; });
        }
        if (has(".xlc-ct-del")) {
            rule.walkDecls("min-height", (decl) => { if (is44(decl)) ctDelCoarse44 = true; });
        }
        if (has(".xlc-varbtn")) {
            rule.walkDecls("min-height", (decl) => { if (is44(decl)) varbtnCoarse44 = true; });
        }
    });

    for (const cls of [".xlc-dock-chip", ".xlc-dock-act-btn", ".xlc-dock-group-head"]) {
        assert.equal(dockFonts[cls], "12px", `@container ≤300px 下 ${cls} 字号必须为 12px`);
    }
    assert.equal(navPillCoarse44, true, "孙堃 msg#23143：粗指针/窄屏下设置导航胶囊视觉 30px + ::after 44px 热区");
    assert.equal(settingRowCoarse44, true, "粗指针/窄屏下开关行（label 热区）最小高度必须为 44px");
    assert.equal(quickPillCoarse44, true, "孙堃 msg#23143：粗指针下变量选项胶囊视觉 30px + ::after 44px 热区");
    assert.equal(ctDelCoarse44, true, "粗指针下模板删除按钮最小高度必须为 44px");
    assert.equal(varbtnCoarse44, true, "粗指针下变量按钮最小高度必须为 44px");
    assert.ok(!css.includes(":has("), "不得引入 :has(");

    // 开关是 label 包裹的 input，静态扫描允许其视觉尺寸；锁住构造源码，避免以后变成孤立 40×24 点击目标。
    const settingsSrc = fs.readFileSync(path.join(ROOT, "src", "ui", "settings-dialog.ts"), "utf8");
    assert.match(settingsSrc, /function buildSwitchRow[\s\S]*?const row = document\.createElement\("label"\);[\s\S]*?row\.className = "xlc-setting-row";[\s\S]*?box\.className = "xlc-switch";/);
});

test("Q-02 静态：粗指针下 .xlc-switch 用 44×44 伪元素扩展热区，桌面基础 34×20 不变", () => {
    let coarseSwitch = null;
    let coarseBefore = null;
    let baseSwitch = null;
    let baseBefore = false;
    ast.walkRules((rule) => {
        const ctx = contextOf(rule);
        const selector = rule.selector.replace(/\s+/g, " ").trim();
        const isCoarse = ctx.some((entry) => /^@media/.test(entry) && /pointer:\s*coarse/.test(entry));
        const decls = {};
        rule.walkDecls((decl) => { decls[decl.prop] = decl.value.trim(); });
        if (isCoarse && selector === ".xlc-switch") coarseSwitch = decls;
        if (isCoarse && selector === ".xlc-switch::before") coarseBefore = decls;
        if (!isCoarse && ctx.length === 0 && selector === ".xlc-setting-row .xlc-switch") baseSwitch = decls;
        if (!isCoarse && ctx.length === 0 && /\.xlc-switch::before$/.test(selector)) baseBefore = true;
    });
    assert.ok(baseSwitch, "基础层 .xlc-setting-row .xlc-switch 规则必须存在");
    assert.equal(baseSwitch.width, "34px", "桌面基础开关宽度必须保持 34px");
    assert.equal(baseSwitch.height, "20px", "桌面基础开关高度必须保持 20px");
    assert.equal(baseSwitch["min-width"], undefined, "桌面不得用 min-width 撑大开关");
    assert.equal(baseSwitch["min-height"], undefined, "桌面不得用 min-height 撑大开关");
    assert.equal(baseBefore, false, "桌面基础层不得声明 ::before 热区扩展");
    assert.ok(coarseSwitch, "粗指针 .xlc-switch 规则必须存在");
    assert.equal(coarseSwitch.width, "40px", "粗指针块既有宽度声明保持 40px");
    assert.equal(coarseSwitch.height, "24px", "粗指针块既有高度声明保持 24px");
    assert.equal(coarseSwitch["min-width"], undefined, "开关视觉不使用 min-width 撑大");
    assert.equal(coarseSwitch["min-height"], undefined, "开关视觉不使用 min-height 撑大");
    assert.ok(coarseBefore, "粗指针下必须声明 .xlc-switch::before 热区扩展");
    assert.match(coarseBefore.content ?? "", /^(""|'')$/, "::before 必须带空 content 才会生成热区");
    assert.equal(coarseBefore.position, "absolute");
    assert.equal(coarseBefore.width, "44px", "伪元素热区宽度必须为 44px");
    assert.equal(coarseBefore.height, "44px", "伪元素热区高度必须为 44px");
});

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

function fixture() {
    const nav = ["库配置", "个人词库", "AI 模型", "偏好设置", "搜索配置"].map((label) => `<button type="button" class="xlc-settings-nav-pill">${label}</button>`).join("");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
<style>html,body{margin:0;width:100%;background:var(--xlc-canvas)}body{padding:8px;box-sizing:border-box}.q02-wrap{max-width:374px;margin:0 auto}</style></head>
<body class="b3-theme-light"><div class="q02-wrap">
  <div class="xlc-settings">
    <div class="xlc-settings-nav-bar" role="tablist">${nav}</div>
    <label class="xlc-setting-row"><span class="xlc-setting-text">启用剪贴板匹配</span><input type="checkbox" class="xlc-switch" checked></label>
    <div class="xlc-ct-row"><input class="b3-text-field xlc-ct-name" value="缩写"><input class="b3-text-field xlc-ct-prompt" value="提示"><button type="button" class="b3-button xlc-btn-ghost xlc-ct-del">删除</button></div>
    <div class="xlc-varform">
      <div class="xlc-varform-quick-options"><button type="button" class="xlc-quick-option-pill">今天</button><button type="button" class="xlc-quick-option-pill">本周</button></div>
      <div class="xlc-varform-multi-options"><button type="button" class="xlc-multi-option-pill">项目 A</button><button type="button" class="xlc-multi-option-pill">项目 B</button></div>
      <button type="button" class="xlc-varbtn">插入变量</button>
    </div>
  </div>
  <div style="width:280px;height:220px;margin-top:8px"><div class="xlc-dock" style="height:100%">
    <div class="xlc-dock-head"><div class="xlc-dock-title"><strong>小驴常用</strong></div></div>
    <div class="xlc-dock-search"><input class="xlc-dock-search-input" placeholder="搜索常用语"><button type="button" class="xlc-dock-clear" aria-label="清空">×</button></div>
    <div class="xlc-dock-chips"><button type="button" class="xlc-dock-chip xlc-dock-chip--active">全部</button><button type="button" class="xlc-dock-chip">常用</button></div>
    <div class="xlc-dock-list"><div class="xlc-dock-group-head">今天</div>
      <div class="xlc-dock-row"><div class="xlc-dock-row-main"><div class="xlc-dock-row-title">示例条目</div></div>
        <div class="xlc-dock-row-actions"><button type="button" class="xlc-dock-act-btn" aria-label="插入">＋</button></div></div>
    </div>
  </div></div>
</div></body></html>`;
}

test("390×844 真实 Chrome：设置导航胶囊/开关行/变量选项/删除按钮 ≥44px，窄容器 Dock 文字 ≥12px，桌面不膨胀", {timeout: 90_000}, async (t) => {
    const chrome = systemChrome();
    if (!chrome) {
        if (process.env.CI) assert.fail("CI 环境缺少系统 Chrome，无法执行 Q-02 390 触控与字号回归");
        t.skip("本机未安装系统 Chrome，跳过 390 Q-02 回归");
        return;
    }
    const browser = await chromium.launch({headless: true});
    try {
        // 390×844 移动宿主（触控 + isMobile）：校验真实计算尺寸与字号。
        const phoneContext = await browser.newContext({
            viewport: {width: 390, height: 844},
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 2,
            userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
        });
        const phonePage = await phoneContext.newPage();
        await phonePage.setContent(fixture(), {waitUntil: "load"});
        await phonePage.waitForTimeout(150);
        const phone = await phonePage.evaluate(() => {
            const metrics = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
                const cs = getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return {fs: parseFloat(cs.fontSize), w: Math.round(rect.width * 10) / 10, h: Math.round(rect.height * 10) / 10, afterH: parseFloat(getComputedStyle(el, "::after").height)};
            });
            const sw = document.querySelector(".xlc-switch");
            const swRect = sw.getBoundingClientRect();
            const swBefore = getComputedStyle(sw, "::before");
            return {
                coarse: matchMedia("(pointer: coarse)").matches,
                navPills: metrics(".xlc-settings-nav-bar .xlc-settings-nav-pill"),
                settingRow: metrics(".xlc-setting-row"),
                switchInput: metrics(".xlc-switch"),
                switchVisual: {w: Math.round(swRect.width * 10) / 10, h: Math.round(swRect.height * 10) / 10},
                switchBefore: {content: swBefore.content, w: parseFloat(swBefore.width), h: parseFloat(swBefore.height)},
                ctDel: metrics(".xlc-ct-del"),
                quickPills: metrics(".xlc-varform-quick-options .xlc-quick-option-pill"),
                multiPills: metrics(".xlc-varform-multi-options .xlc-multi-option-pill"),
                varbtn: metrics(".xlc-varbtn"),
                dockChips: metrics(".xlc-dock .xlc-dock-chip"),
                dockActBtns: metrics(".xlc-dock .xlc-dock-act-btn"),
                dockGroupHeads: metrics(".xlc-dock .xlc-dock-group-head"),
                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            };
        });
        t.diagnostic(`390 计算：coarse=${phone.coarse} nav=${JSON.stringify(phone.navPills[0])} row=${JSON.stringify(phone.settingRow[0])} ctDel=${JSON.stringify(phone.ctDel[0])} quick=${JSON.stringify(phone.quickPills[0])} dockChip=${JSON.stringify(phone.dockChips[0])}`);
        assert.equal(phone.coarse, true, "390 触控上下文应命中 (pointer: coarse)");
        assert.ok(phone.navPills.length > 0, "夹具应包含设置导航胶囊");
        for (const item of phone.navPills) {
            // 孙堃 msg#23143 44px 审计（topic#203）：设置导航胶囊视觉 30px + 透明 ::after 44px 热区。
            assert.ok(item.h >= 28 && item.h <= 34, `设置导航胶囊视觉高度应为 30px 档，实际 ${item.h}px`);
            assert.ok(item.afterH >= 44, `设置导航胶囊透明热区应 ≥44px，实际 ${item.afterH}px`);
            assert.ok(item.fs >= 12, `设置导航胶囊字号应 ≥12px，实际 ${item.fs}px`);
        }
        assert.ok(phone.settingRow.length === 1 && phone.settingRow[0].h >= 44, `开关行 label 热区高度应 ≥44px，实际 ${JSON.stringify(phone.settingRow)}`);
        assert.equal(phone.switchVisual.w, 34, `390 开关视觉宽度应保持基础 34px，实际 ${phone.switchVisual.w}px`);
        assert.equal(phone.switchVisual.h, 20, `390 开关视觉高度应保持基础 20px，实际 ${phone.switchVisual.h}px`);
        assert.ok(phone.switchBefore.content !== "none", "390 开关 ::before 热区伪元素必须生成");
        assert.ok(phone.switchBefore.w >= 44 && phone.switchBefore.h >= 44, `390 开关伪元素热区应 ≥44×44，实际 ${JSON.stringify(phone.switchBefore)}`);
        for (const [label, items] of [["模块删除按钮", phone.ctDel], ["变量快捷选项", phone.quickPills], ["变量多选选项", phone.multiPills], ["变量按钮", phone.varbtn]]) {
            assert.ok(items.length > 0, `应有${label}`);
            for (const item of items) {
                if (label.includes("选项")) {
                    assert.ok(item.h >= 28 && item.h <= 34, `孙堃 msg#23143：${label}视觉高度应为 30px 档，实际 ${item.h}px`);
                    assert.ok(item.afterH >= 44, `孙堃 msg#23143：${label}透明热区应 ≥44px，实际 ${item.afterH}px`);
                } else {
                    assert.ok(item.h >= 44, `${label}高度应 ≥44px，实际 ${item.h}px`);
                }
            }
        }
        for (const [label, items] of [["Dock 筛选 chip", phone.dockChips], ["Dock 行操作按钮", phone.dockActBtns], ["Dock 分组标题", phone.dockGroupHeads]]) {
            assert.ok(items.length > 0, `夹具应包含${label}`);
            for (const item of items) assert.ok(item.fs >= 12, `${label}在 ≤300px 容器内字号应 ≥12px，实际 ${item.fs}px`);
        }
        assert.equal(phone.docOverflow, false, "390 页面不得横向溢出");
        await phoneContext.close();

        // 1440×900 桌面：移动规则不生效，导航胶囊与 Dock 基础层保持原尺寸（不膨胀）。
        const deskContext = await browser.newContext({viewport: {width: 1440, height: 900}});
        const deskPage = await deskContext.newPage();
        await deskPage.setContent(fixture(), {waitUntil: "load"});
        await deskPage.waitForTimeout(150);
        const desk = await deskPage.evaluate(() => {
            const nav = document.querySelector(".xlc-settings-nav-pill");
            const chip = document.querySelector(".xlc-dock .xlc-dock-chip");
            const sw = document.querySelector(".xlc-switch");
            const swRect = sw.getBoundingClientRect();
            return {
                coarse: matchMedia("(pointer: coarse)").matches,
                navH: Math.round(nav.getBoundingClientRect().height * 10) / 10,
                chipFs: parseFloat(getComputedStyle(chip).fontSize),
                switchW: Math.round(swRect.width * 10) / 10,
                switchH: Math.round(swRect.height * 10) / 10,
                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            };
        });
        t.diagnostic(`1440 计算：coarse=${desk.coarse} navH=${desk.navH} chipFs=${desk.chipFs} switch=${desk.switchW}×${desk.switchH}`);
        assert.equal(desk.coarse, false, "桌面上下文不应命中 coarse");
        assert.ok(desk.navH < 44, `桌面设置导航胶囊不应被移动 44px 规则膨胀，实际 ${desk.navH}px`);
        assert.equal(desk.switchW, 34, `桌面开关宽度应保持 34px，实际 ${desk.switchW}px`);
        assert.equal(desk.switchH, 20, `桌面开关高度应保持 20px，实际 ${desk.switchH}px`);
        assert.equal(desk.docOverflow, false, "1440 页面不得横向溢出");
        await deskContext.close();
    } finally {
        await browser.close();
    }
});
