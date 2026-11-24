// 迷你悬浮重构与 390×844 / 深浅主题走查验证脚本 (20261121-01)
// 包含：390×844移动端双色、迷你悬浮双色、键盘1-9无冲突真实走查
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "design");
const STUB = path.join(__dirname, "harness", "stub-dom.cjs");

let chromium;
try {
    ({chromium} = require(path.join(ROOT, "..", "小驴雷切", "node_modules", "@playwright", "test")));
} catch {
    ({chromium} = require("playwright"));
}

// 1. 打包最新 harness-bundle.js
const bundlePath = path.join(OUT, "harness-bundle.js");
esbuild.buildSync({
    entryPoints: [path.join(__dirname, "harness", "entry.ts")],
    outfile: bundlePath,
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2019",
    logLevel: "silent",
    alias: {siyuan: STUB},
});

// 2. 组装 harness.html
const prodCss = fs.readFileSync(path.join(ROOT, "dist", "index.css"), "utf8");
const b3Vars = `
.b3-scope { font-family: "PingFang SC", "Microsoft YaHei", -apple-system, "Segoe UI", sans-serif; }
.b3-dialog textarea.b3-text-field { min-height: 110px; resize: vertical; font-family: inherit; }
.b3-scope.light, body.light {
  --b3-theme-primary: #3575f0; --b3-theme-primary-light: #7f9ff5; --b3-theme-primary-lighter: #c6d5fa;
  --b3-theme-on-primary: #fff; --b3-theme-background: #fff; --b3-theme-surface: #f7f8fa;
  --b3-theme-on-background: #1f2329; --b3-theme-on-surface: #7d8085; --b3-border-color: #e5e7eb;
  --b3-list-hover: #eef1f6; --b3-menu-background: #fff;
  --b3-dialog-shadow: 0 8px 32px rgba(31,35,41,.14), 0 2px 8px rgba(31,35,41,.08);
}
.b3-scope.dark, body.dark, body.body--dark, :root[data-theme-mode="dark"] {
  --b3-theme-primary: #5a8af2; --b3-theme-primary-light: #3d4a66; --b3-theme-primary-lighter: #2c3a55;
  --b3-theme-on-primary: #fff; --b3-theme-background: #1e1e1f; --b3-theme-surface: #26262a;
  --b3-theme-on-background: #dcdcdc; --b3-theme-on-surface: #8a8a93; --b3-border-color: #36363a;
  --b3-list-hover: #2c2c31; --b3-menu-background: #26262a;
  --b3-dialog-shadow: 0 8px 32px rgba(0,0,0,.5), 0 2px 8px rgba(0,0,0,.35);
}
body { margin: 0; background: #eceef1; }
.b3-dialog__container {
  background: var(--b3-theme-background);
  border: 1px solid var(--b3-border-color);
  border-radius: 12px;
  box-shadow: var(--b3-dialog-shadow);
  overflow: hidden;
}
.b3-dialog__header { padding: 14px 16px 0; font-size: 15px; font-weight: 600; }
.b3-dialog__content { padding: 16px 20px 20px; }
.b3-button { border: 1px solid var(--b3-border-color); background: var(--b3-theme-background); color: var(--b3-theme-on-background); border-radius: 8px; padding: 4px 12px; font-size: 12.5px; cursor: pointer; }
.b3-button--small { padding: 2px 8px; }
.b3-button--text { border-color: transparent; background: transparent; }
.b3-select { border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-background); }
.b3-text-field { border: 1px solid var(--b3-border-color); background: var(--b3-theme-surface); color: var(--b3-theme-on-background); outline: none; font-family: inherit; padding: 4px 8px; border-radius: 4px; box-sizing: border-box; }
.b3-dialog .xlc-search .b3-text-field { border: none; background: transparent; padding: 0; }
`;

const harnessHtml = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${b3Vars}</style><style>${prodCss}</style></head>
<body><div class="b3-scope light" id="stage"></div>
<script src="${path.basename(bundlePath)}"></script></body></html>`;
fs.writeFileSync(path.join(OUT, "harness.html"), harnessHtml);

(async () => {
    // 强制使用 channel: "chrome"（遵循协议红线，禁止裸 chromium.launch）
    const browser = await chromium.launch({channel: "chrome", headless: true});
    const page = await browser.newPage();
    page.on("console", (m) => console.log("[page]", m.text()));
    const HARNESS_FILE = "file:///" + path.join(OUT, "harness.html").replace(/\\/g, "/");

    console.log("=== 开始小驴常用 20261121-01 迷你悬浮重构走查与视觉验证 ===");

    await page.goto(HARNESS_FILE);
    await page.waitForFunction(() => Boolean(window.XlcHarness));

    // -------------------------------------------------------------
    // 测试 1: 390×844 移动端 Light 主题
    // -------------------------------------------------------------
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(() => {
        document.documentElement.removeAttribute("data-theme-mode");
        document.documentElement.setAttribute("data-theme-mode", "light");
        document.body.className = "b3-scope light";
        document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
        const stage = document.getElementById("stage");
        if (stage) {
            stage.className = "b3-scope light";
            stage.innerHTML = "";
        }
        window.XlcHarness.openDialog({mobile: true, theme: "light"});
        const dlg = document.querySelector(".b3-dialog");
        if (dlg && stage) stage.appendChild(dlg);
    });
    await page.waitForTimeout(300);

    const mobileLightAudit = await page.evaluate(() => {
        const dlg = document.querySelector(".xlc-dialog");
        const container = document.querySelector(".b3-dialog__container");
        const input = document.querySelector(".xlc-search-input");
        const topChips = document.querySelector(".xlc-top-chips-row");
        const rows = document.querySelectorAll(".xlc-row");
        return {
            hasDlg: Boolean(dlg),
            isMobileClass: dlg?.classList.contains("xlc-dialog--mobile"),
            hasSheet: container?.classList.contains("xlc-sheet"),
            inputVisible: Boolean(input),
            topChipsVisible: Boolean(topChips),
            rowCount: rows.length,
            scrollWidth: document.body.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            noHorizOverflow: document.body.scrollWidth <= document.documentElement.clientWidth,
        };
    });
    console.log("1. 390×844 移动端 Light 主题走查结果:", mobileLightAudit);
    if (!mobileLightAudit.noHorizOverflow) throw new Error("390×844 移动端出现横向滚动条溢出！");
    const mobileLightPath = path.join(OUT, "verify-mobile-390x844-light.png");
    await page.screenshot({path: mobileLightPath});

    // -------------------------------------------------------------
    // 测试 2: 390×844 移动端 Dark 主题
    // -------------------------------------------------------------
    await page.evaluate(() => {
        document.documentElement.setAttribute("data-theme-mode", "dark");
        document.body.className = "b3-scope dark body--dark";
        document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
        const stage = document.getElementById("stage");
        if (stage) {
            stage.className = "b3-scope dark";
            stage.innerHTML = "";
        }
        window.XlcHarness.openDialog({mobile: true, theme: "dark"});
        const dlg = document.querySelector(".b3-dialog");
        if (dlg && stage) stage.appendChild(dlg);
    });
    await page.waitForTimeout(300);

    const mobileDarkAudit = await page.evaluate(() => {
        const dlg = document.querySelector(".xlc-dialog");
        const bg = dlg ? window.getComputedStyle(dlg).backgroundColor : "";
        return {
            hasDlg: Boolean(dlg),
            bg,
            isDark: bg.includes("30,") || bg.includes("37,") || bg.includes("22,") || bg !== "rgb(255, 255, 255)",
        };
    });
    console.log("2. 390×844 移动端 Dark 主题走查结果:", mobileDarkAudit);
    const mobileDarkPath = path.join(OUT, "verify-mobile-390x844-dark.png");
    await page.screenshot({path: mobileDarkPath});

    // 像素差异比对
    const lightBuf = fs.readFileSync(mobileLightPath);
    const darkBuf = fs.readFileSync(mobileDarkPath);
    const isMobileIdentical = Buffer.compare(lightBuf, darkBuf) === 0;
    console.log("2.1 移动端双色像素级差异校验 (isIdentical):", isMobileIdentical ? "✖ 失败" : "✓ 成功，存在真实像素差异");
    if (isMobileIdentical) {
        throw new Error("390×844 移动端 Light 与 Dark 截图像素完全相同！深浅主题未真正生效！");
    }

    // -------------------------------------------------------------
    // 测试 3: 桌面端 1280×800 下 380px 迷你悬浮工作台 Light 主题
    // -------------------------------------------------------------
    await page.setViewportSize({width: 1280, height: 800});
    await page.evaluate(() => {
        document.documentElement.removeAttribute("data-theme-mode");
        document.documentElement.setAttribute("data-theme-mode", "light");
        document.body.className = "b3-scope light";
        document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
        const stage = document.getElementById("stage");
        if (stage) {
            stage.className = "b3-scope light";
            stage.innerHTML = "";
        }
        window.XlcHarness.openDialog({mobile: false, miniMode: true, theme: "light"});
        const dlg = document.querySelector(".b3-dialog");
        if (dlg && stage) stage.appendChild(dlg);
    });
    await page.waitForTimeout(300);

    const miniLightAudit = await page.evaluate(() => {
        const dlg = document.querySelector(".xlc-dialog");
        const container = document.querySelector(".b3-dialog__container");
        const heroCard = document.querySelector(".xlc-mini-hero-card");
        const catChips = document.querySelector(".xlc-mini-category-chips");
        const catTree = document.querySelector(".xlc-cat-tree");
        const pane = document.querySelector(".xlc-pane");
        const miniNums = document.querySelectorAll(".xlc-mini-row-num");
        const heroInsert = document.querySelector("[data-xlc-control='search.mini.hero-insert']");
        const heroCopy = document.querySelector("[data-xlc-control='search.mini.hero-copy']");
        const heroPromote = document.querySelector("[data-xlc-control='search.mini.hero-promote']");

        const cRect = container ? container.getBoundingClientRect() : null;
        const catTreeStyle = catTree ? window.getComputedStyle(catTree).display : "none";
        const paneStyle = pane ? window.getComputedStyle(pane).display : "none";

        const firstRow = document.querySelector(".xlc-row--active") || document.querySelector(".xlc-row");
        const titleText = firstRow ? firstRow.querySelector(".xlc-row-titletext") : null;
        const metaEl = firstRow ? firstRow.querySelector(".xlc-row-meta") : null;
        const actionWrap = firstRow ? firstRow.querySelector(".xlc-row-action-wrap") : null;
        const b3Dialog = document.querySelector(".b3-dialog");
        const b3Style = b3Dialog ? window.getComputedStyle(b3Dialog) : null;
        const containerStyle = container ? window.getComputedStyle(container) : null;
        const tRect = titleText ? titleText.getBoundingClientRect() : null;
        const mRect = metaEl ? metaEl.getBoundingClientRect() : null;
        const aRect = actionWrap ? actionWrap.getBoundingClientRect() : null;
        const rRect = firstRow ? firstRow.getBoundingClientRect() : null;
        const rectCollides = (r1, r2) => Boolean(r1 && r2 && !(
            r1.right <= r2.left + 0.5 ||
            r1.left >= r2.right - 0.5 ||
            r1.bottom <= r2.top + 0.5 ||
            r1.top >= r2.bottom - 0.5
        ));
        const isColliding = rectCollides(tRect, aRect);
        const isMetaColliding = rectCollides(mRect, aRect);
        const tagColliding = firstRow ? Array.from(firstRow.querySelectorAll(".xlc-tag-pill")).some((tg) => rectCollides(tg.getBoundingClientRect(), aRect)) : false;
        const buttonsClipped = actionWrap && rRect ? Array.from(actionWrap.querySelectorAll("button")).some((btn) => {
            const br = btn.getBoundingClientRect();
            return br.right > rRect.right + 0.5 || br.left < rRect.left - 0.5;
        }) : false;

        return {
            hasMiniClass: dlg?.classList.contains("xlc-dialog--mini"),
            passthroughPointerNone: b3Style ? b3Style.pointerEvents === "none" : false,
            passthroughBackdropNone: b3Style ? (b3Style.backdropFilter === "none" || !b3Style.backdropFilter) : false,
            containerPointerAuto: containerStyle ? containerStyle.pointerEvents === "auto" : false,
            containerWidth: cRect ? Math.round(cRect.width) : 0,
            isWidthCapped: cRect ? cRect.width <= 382 : false,
            heroCardVisible: heroCard && window.getComputedStyle(heroCard).display !== "none",
            hasHeroInsert: Boolean(heroInsert),
            hasHeroCopy: Boolean(heroCopy),
            hasHeroPromote: Boolean(heroPromote),
            catChipsVisible: catChips && window.getComputedStyle(catChips).display !== "none",
            chipButtonsCount: catChips ? catChips.querySelectorAll("button").length : 0,
            catTreeHidden: catTreeStyle === "none",
            paneHidden: paneStyle === "none",
            miniNumsCount: miniNums.length,
            firstNumText: miniNums[0]?.textContent ?? "",
            firstRowTitle: titleText?.textContent ?? "",
            isColliding,
            isMetaColliding,
            tagColliding,
            buttonsClipped,
        };
    });
    console.log("3. 桌面端迷你悬浮 Light 主题走查结果:", miniLightAudit);
    if (!miniLightAudit.passthroughPointerNone) throw new Error("迷你模式 .b3-dialog 未设置 pointer-events: none！");
    if (!miniLightAudit.passthroughBackdropNone) throw new Error("迷你模式 .b3-dialog 仍残留 backdrop-filter 虚化！");
    if (!miniLightAudit.containerPointerAuto) throw new Error("迷你模式 .b3-dialog__container 未设置 pointer-events: auto！");
    if (!miniLightAudit.isWidthCapped) throw new Error("迷你浮窗宽度超出了 380px 限制！");
    if (!miniLightAudit.heroCardVisible) throw new Error("迷你首卡未正常展示！");
    if (!miniLightAudit.catChipsVisible) throw new Error("迷你场景胶囊横滑栏未正常展示！");
    if (!miniLightAudit.catTreeHidden) throw new Error("迷你模式下未隐藏臃肿左侧分类树！");
    if (!miniLightAudit.paneHidden) throw new Error("迷你模式下未隐藏右侧详情面板！");
    if (miniLightAudit.isColliding) throw new Error("首行标题与操作栏浮层发生像素重叠碰撞！");
    if (miniLightAudit.isMetaColliding || miniLightAudit.tagColliding) throw new Error("首行元数据/#标签与操作栏发生像素重叠碰撞！");
    if (miniLightAudit.buttonsClipped) throw new Error("首行操作栏按钮超出容器边界被裁切！");

    // 3.1 状态矩阵走查：active / hover / focus 三态下标题与浮动操作栏零碰撞断言
    // hover 态走查
    await page.hover(".xlc-row:nth-child(2)");
    const hoverColliding = await page.evaluate(() => {
        const row = document.querySelector(".xlc-row:nth-child(2)");
        const t = row?.querySelector(".xlc-row-titletext")?.getBoundingClientRect();
        const a = row?.querySelector(".xlc-row-action-wrap")?.getBoundingClientRect();
        return t && a ? !(t.right <= a.left || t.left >= a.right || t.bottom <= a.top || t.top >= a.bottom) : false;
    });
    if (hoverColliding) throw new Error("Hover 态下行标题与操作栏浮层发生像素重叠碰撞！");

    // focus 态走查
    await page.focus(".xlc-row:nth-child(2) [data-xlc-control='item.copy-common']");
    const focusColliding = await page.evaluate(() => {
        const row = document.querySelector(".xlc-row:nth-child(2)");
        const t = row?.querySelector(".xlc-row-titletext")?.getBoundingClientRect();
        const a = row?.querySelector(".xlc-row-action-wrap")?.getBoundingClientRect();
        return t && a ? !(t.right <= a.left || t.left >= a.right || t.bottom <= a.top || t.top >= a.bottom) : false;
    });
    if (focusColliding) throw new Error("Focus 态下行标题与操作栏浮层发生像素重叠碰撞！");

    const miniLightPath = path.join(OUT, "verify-mini-float-light.png");
    await page.screenshot({path: miniLightPath});

    // -------------------------------------------------------------
    // 测试 4: 桌面端 380px 迷你悬浮工作台 Dark 主题
    // -------------------------------------------------------------
    await page.evaluate(() => {
        document.querySelectorAll(".xlc-mini-preview-popover").forEach((el) => el.remove());
        document.documentElement.setAttribute("data-theme-mode", "dark");
        document.body.className = "b3-scope dark body--dark";
        document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
        const stage = document.getElementById("stage");
        if (stage) {
            stage.className = "b3-scope dark";
            stage.innerHTML = "";
        }
        window.XlcHarness.openDialog({mobile: false, miniMode: true, theme: "dark"});
        const dlg = document.querySelector(".b3-dialog");
        if (dlg && stage) stage.appendChild(dlg);
    });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);

    const miniDarkAudit = await page.evaluate(() => {
        const container = document.querySelector(".b3-dialog__container");
        const heroCard = document.querySelector(".xlc-mini-hero-card");
        const popovers = document.querySelectorAll(".xlc-mini-preview-popover");
        return {
            containerBg: window.getComputedStyle(container).backgroundColor,
            heroCardBg: window.getComputedStyle(heroCard).backgroundColor,
            popoverCount: popovers.length,
        };
    });
    console.log("4. 桌面端迷你悬浮 Dark 主题走查结果:", miniDarkAudit);
    const miniDarkPath = path.join(OUT, "verify-mini-float-dark.png");
    await page.screenshot({path: miniDarkPath});

    const mLightBuf = fs.readFileSync(miniLightPath);
    const mDarkBuf = fs.readFileSync(miniDarkPath);
    const isMiniIdentical = Buffer.compare(mLightBuf, mDarkBuf) === 0;
    console.log("4.1 桌面迷你双色像素级差异校验 (isIdentical):", isMiniIdentical ? "✖ 失败" : "✓ 成功，存在真实像素差异");
    if (isMiniIdentical) {
        throw new Error("桌面迷你 Light 与 Dark 截图像素完全相同！深浅主题未真正生效！");
    }

    // -------------------------------------------------------------
    // 测试 4.5: 桌面端 320px 极限极窄浮窗几何走查
    // -------------------------------------------------------------
    await page.evaluate(() => {
        document.querySelectorAll(".xlc-mini-preview-popover").forEach((el) => el.remove());
        const container = document.querySelector(".b3-dialog__container");
        if (container) {
            container.style.setProperty("width", "320px", "important");
            container.style.setProperty("max-width", "320px", "important");
        }
    });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(200);

    const mini320Audit = await page.evaluate(() => {
        const container = document.querySelector(".b3-dialog__container");
        const dlg = document.querySelector(".xlc-dialog");
        const list = document.querySelector(".xlc-list");
        const firstRow = document.querySelector(".xlc-row--active") || document.querySelector(".xlc-row");
        const titleText = firstRow ? firstRow.querySelector(".xlc-row-titletext") : null;
        const metaEl = firstRow ? firstRow.querySelector(".xlc-row-meta") : null;
        const actionWrap = firstRow ? firstRow.querySelector(".xlc-row-action-wrap") : null;
        const popovers = document.querySelectorAll(".xlc-mini-preview-popover");
        const tRect = titleText ? titleText.getBoundingClientRect() : null;
        const mRect = metaEl ? metaEl.getBoundingClientRect() : null;
        const aRect = actionWrap ? actionWrap.getBoundingClientRect() : null;
        const rRect = firstRow ? firstRow.getBoundingClientRect() : null;
        const rectCollides = (r1, r2) => Boolean(r1 && r2 && !(
            r1.right <= r2.left + 0.5 ||
            r1.left >= r2.right - 0.5 ||
            r1.bottom <= r2.top + 0.5 ||
            r1.top >= r2.bottom - 0.5
        ));
        const isColliding = rectCollides(tRect, aRect) || rectCollides(mRect, aRect);
        const buttonsClipped = actionWrap && rRect ? Array.from(actionWrap.querySelectorAll("button")).some((btn) => {
            const br = btn.getBoundingClientRect();
            return br.right > rRect.right + 0.5 || br.left < rRect.left - 0.5;
        }) : false;

        return {
            containerWidth: container ? Math.round(container.getBoundingClientRect().width) : 0,
            dialogCw: dlg?.clientWidth,
            dialogSw: dlg?.scrollWidth,
            listCw: list?.clientWidth,
            listSw: list?.scrollWidth,
            noDialogOverflow: (dlg?.scrollWidth ?? 0) <= (dlg?.clientWidth ?? 0),
            noListOverflow: (list?.scrollWidth ?? 0) <= (list?.clientWidth ?? 0),
            firstRowTitle: titleText?.textContent,
            isColliding,
            buttonsClipped,
            popoverCount: popovers.length,
        };
    });
    console.log("4.5 桌面端 320px 极限极窄浮窗几何走查结果:", mini320Audit);
    if (!mini320Audit.noDialogOverflow) throw new Error("320px 极窄视口下 dialog 出现水平溢出！");
    if (!mini320Audit.noListOverflow) throw new Error("320px 极窄视口下 list 出现水平溢出！");
    if (mini320Audit.isColliding) throw new Error("320px 下标题/标签与操作栏发生像素重叠碰撞！");
    if (mini320Audit.buttonsClipped) throw new Error("320px 下操作按钮超出容器被裁切！");
    if (mini320Audit.popoverCount !== 0) throw new Error("320px 视口下残留了预览气泡浮层！");
    await page.screenshot({path: path.join(OUT, "verify-mini-float-320px.png")});

    // 恢复默认 380px 宽度供后续测试
    await page.evaluate(() => {
        const container = document.querySelector(".b3-dialog__container");
        if (container) {
            container.style.removeProperty("width");
            container.style.removeProperty("max-width");
        }
    });
    await page.waitForTimeout(100);

    // -------------------------------------------------------------
    // 测试 4.6: 触屏与 Coarse Pointer 模式走查 (P1 专项：真 tap 与多动作覆盖)
    // -------------------------------------------------------------
    const touchContext = await browser.newContext({
        hasTouch: true,
        viewport: {width: 380, height: 600},
    });
    const touchPage = await touchContext.newPage();
    await touchPage.goto(HARNESS_FILE);
    await touchPage.waitForFunction(() => Boolean(window.XlcHarness));

    // 注入真实 touchstart / touchend 探针
    const recordedTouchEvents = [];
    await touchPage.exposeFunction("__recordTouchEvent", (evtType, ctrl, x, y) => {
        recordedTouchEvents.push({ evtType, ctrl, x: Math.round(x), y: Math.round(y) });
    });
    await touchPage.evaluate(() => {
        ["touchstart", "touchend"].forEach((type) => {
            window.addEventListener(type, (e) => {
                const touch = e.touches[0] || e.changedTouches[0];
                const ctrl = e.target.closest("[data-xlc-control]")?.dataset.xlcControl || e.target.className;
                window.__recordTouchEvent(type, ctrl, touch ? touch.clientX : 0, touch ? touch.clientY : 0);
            }, true);
        });
        window.XlcHarness.openDialog({mobile: false, miniMode: true, theme: "light", query: ""});
        const dlg = document.querySelector(".b3-dialog");
        const stage = document.getElementById("stage");
        if (dlg && stage) stage.appendChild(dlg);
    });
    await touchPage.waitForTimeout(300);

    const touchAudit = await touchPage.evaluate(() => {
        const row = document.querySelector(".xlc-row--active") || document.querySelector(".xlc-row");
        const actionWrap = row ? row.querySelector(".xlc-row-action-wrap") : null;
        const titleText = row ? row.querySelector(".xlc-row-titletext") : null;
        const actionsStyle = actionWrap ? window.getComputedStyle(actionWrap) : null;
        const insertBtn = actionWrap ? actionWrap.querySelector("[data-xlc-control='item.insert-common']") : null;
        const copyBtn = actionWrap ? actionWrap.querySelector("[data-xlc-control='item.copy-common']") : null;
        const favBtn = actionWrap ? actionWrap.querySelector("[data-xlc-control='item.favorite']") : null;
        const trayBtn = actionWrap ? actionWrap.querySelector("[data-xlc-control='item.add-tray']") : null;
        const popovers = document.querySelectorAll(".xlc-mini-preview-popover");
        const tRect = titleText ? titleText.getBoundingClientRect() : null;
        const aRect = actionWrap ? actionWrap.getBoundingClientRect() : null;
        const isColliding = tRect && aRect ? !(
            tRect.right <= aRect.left ||
            tRect.left >= aRect.right ||
            tRect.bottom <= aRect.top ||
            tRect.top >= aRect.bottom
        ) : false;
        const insertRect = insertBtn ? insertBtn.getBoundingClientRect() : null;
        const copyRect = copyBtn ? copyBtn.getBoundingClientRect() : null;
        const favRect = favBtn ? favBtn.getBoundingClientRect() : null;
        const trayRect = trayBtn ? trayBtn.getBoundingClientRect() : null;

        return {
            hasRow: Boolean(row),
            actionsVisibleWithoutHover: actionsStyle ? actionsStyle.opacity === "1" : false,
            hasInsertBtn: Boolean(insertBtn),
            hasCopyBtn: Boolean(copyBtn),
            hasFavBtn: Boolean(favBtn),
            hasTrayBtn: Boolean(trayBtn),
            insertBtnHeight: insertRect ? Math.round(insertRect.height) : 0,
            insertBtnWidth: insertRect ? Math.round(insertRect.width) : 0,
            copyBtnHeight: copyRect ? Math.round(copyRect.height) : 0,
            copyBtnWidth: copyRect ? Math.round(copyRect.width) : 0,
            favBtnHeight: favRect ? Math.round(favRect.height) : 0,
            favBtnWidth: favRect ? Math.round(favRect.width) : 0,
            trayBtnHeight: trayRect ? Math.round(trayRect.height) : 0,
            trayBtnWidth: trayRect ? Math.round(trayRect.width) : 0,
            copyRect: copyRect ? { top: copyRect.top, left: copyRect.left, width: copyRect.width, height: copyRect.height } : null,
            isColliding,
            popoverCount: popovers.length,
        };
    });
    console.log("4.6 触屏与 Coarse Pointer 模式走查结果:", touchAudit);
    if (!touchAudit.actionsVisibleWithoutHover) throw new Error("触屏模式下操作按钮未免 hover 显示！");
    if (touchAudit.isColliding) throw new Error("触屏模式下标题与操作栏发生像素重叠碰撞！");
    if (touchAudit.popoverCount !== 0) throw new Error("触屏模式下不应存在悬浮预览气泡 (popoverCount !== 0)！");
    if (touchAudit.insertBtnHeight < 44) throw new Error("触屏模式下插入按钮本体高度小于 44px！");
    if (touchAudit.copyBtnHeight < 44) throw new Error("触屏模式下复制按钮本体高度小于 44px！");
    if (touchAudit.favBtnHeight < 44) throw new Error("触屏模式下收藏按钮本体高度小于 44px！");
    if (touchAudit.favBtnWidth < 44) throw new Error("触屏模式下收藏按钮本体宽度小于 44px！");
    if (touchAudit.trayBtnHeight < 44) throw new Error("触屏模式下托盘按钮本体高度小于 44px！");
    if (touchAudit.trayBtnWidth < 44) throw new Error("触屏模式下托盘按钮本体宽度小于 44px！");

    // 在初始清爽完整状态下截取标准的触屏迷你浮窗视觉证据
    await touchPage.screenshot({path: path.join(OUT, "verify-mini-float-touch.png")});

    // -------------------------------------------------------------
    // P1 专项真实 tap 交互矩阵：逐个真实 tap mini 主要操作
    // -------------------------------------------------------------
    // 1. 验证 44×44 hit target 热区外扩边缘坐标 tap (在本体外沿上方 1px 处真实 tap)
    if (touchAudit.copyRect) {
        const edgeX = touchAudit.copyRect.left + touchAudit.copyRect.width / 2;
        const edgeY = touchAudit.copyRect.top - 1; // 处于 ::before 向上外扩 2px 的热区范围内
        await touchPage.touchscreen.tap(edgeX, edgeY);
        await touchPage.waitForTimeout(100);
        const lastEdgeTouch = recordedTouchEvents[recordedTouchEvents.length - 1];
        console.log("4.6.1 真实触控热区外扩边缘坐标 tap (top - 1px) 命中:", lastEdgeTouch);
        if (!lastEdgeTouch || !lastEdgeTouch.ctrl.includes("item.copy-common")) {
            throw new Error(`44px 触控外扩热区 tap 未命中复制按钮，实际命中: ${lastEdgeTouch?.ctrl}`);
        }
    }

    // 2. 真实 tap 复制动作 [item.copy-common]
    const copyLocator = touchPage.locator("[data-xlc-control='item.copy-common']").first();
    await copyLocator.tap();
    await touchPage.waitForTimeout(100);
    const copyFeedback = await copyLocator.textContent();
    console.log("4.6.2 真实 tap 复制按钮反馈:", copyFeedback);
    if (!copyFeedback.includes("已复制")) throw new Error("触屏真实 tap 复制后未出现「已复制」反馈！");

    // 3. 真实 tap 星标收藏动作 [item.favorite]
    const favLocator = touchPage.locator("[data-xlc-control='item.favorite']").first();
    const favBefore = await favLocator.textContent();
    await favLocator.tap();
    await touchPage.waitForTimeout(150);
    const favAfter = await touchPage.locator("[data-xlc-control='item.favorite']").first().textContent();
    console.log(`4.6.3 真实 tap 星标收藏状态切换: ${favBefore} -> ${favAfter}`);
    if (favBefore === favAfter) throw new Error("触屏真实 tap 收藏按钮后状态未切换！");

    // 4. 真实 tap 加购托盘动作 [item.add-tray]
    const trayLocator = touchPage.locator("[data-xlc-control='item.add-tray']").first();
    await trayLocator.tap();
    await touchPage.waitForTimeout(150);
    const trayCount = await touchPage.evaluate(() => {
        const tray = document.querySelector(".xlc-paste-tray");
        const items = tray ? tray.querySelectorAll(".xlc-paste-item-chip") : [];
        const badge = tray ? tray.querySelector(".xlc-paste-tray-badge") : null;
        return {
            count: items.length,
            badgeText: badge ? badge.textContent : "",
        };
    });
    console.log("4.6.4 真实 tap 加入暂存托盘后托盘状态:", trayCount);
    if (trayCount.count !== 1) throw new Error("触屏真实 tap 加购托盘后托盘条目未增加！");

    // 5. 真实 tap 插入动作 [item.insert-common]（会触发关闭弹窗）
    const insertLocator = touchPage.locator(".xlc-row [data-xlc-control='item.insert-common']").first();
    await insertLocator.tap();
    await touchPage.waitForTimeout(150);
    const lastAction = await touchPage.evaluate(() => {
        const actions = window.__xlcActions || [];
        return actions[actions.length - 1];
    });
    console.log("4.6.5 真实 tap 插入动作回调:", lastAction);
    if (!lastAction || lastAction.mode !== "insert") throw new Error("触屏真实 tap 插入动作未被正确分派！");

    // 6. 验证真实 touch 事件流
    const touchStartEvents = recordedTouchEvents.filter((e) => e.evtType === "touchstart");
    const touchEndEvents = recordedTouchEvents.filter((e) => e.evtType === "touchend");
    console.log(`4.6.6 真实触控事件流统计: touchstart=${touchStartEvents.length}, touchend=${touchEndEvents.length}`);
    if (touchStartEvents.length < 5 || touchEndEvents.length < 5) {
        throw new Error("触屏 tap 未触发真实 touchstart/touchend 触摸事件！");
    }

    await touchContext.close();

    // -------------------------------------------------------------
    // 测试 4.7: 场景胶囊栏边缘平滑渐隐与 Tab 键盘横滑走查 (P2 专项)
    // -------------------------------------------------------------
    const chipsAudit = await page.evaluate(async () => {
        const chipsContainer = document.querySelector(".xlc-mini-category-chips");
        const chips = Array.from(chipsContainer?.querySelectorAll(".xlc-mini-chip") || []);
        const style = chipsContainer ? window.getComputedStyle(chipsContainer) : null;
        const hasMask = style ? Boolean(style.maskImage || style.webkitMaskImage) : false;

        const initialScrollLeft = chipsContainer ? chipsContainer.scrollLeft : 0;
        // 聚焦到靠后的胶囊（如第 4 个），验证 scrollIntoView 横滑
        const lastChip = chips[chips.length - 1];
        if (lastChip) {
            lastChip.focus();
        }
        await new Promise((r) => setTimeout(r, 150));
        const afterScrollLeft = chipsContainer ? chipsContainer.scrollLeft : 0;

        return {
            chipsCount: chips.length,
            hasMask,
            initialScrollLeft,
            afterScrollLeft,
            didScroll: afterScrollLeft > initialScrollLeft,
            activeFocusedText: document.activeElement ? document.activeElement.textContent : "",
        };
    });
    console.log("4.7 场景胶囊栏渐隐与 Tab 横滑走查结果:", chipsAudit);
    if (!chipsAudit.hasMask) throw new Error("场景胶囊栏未配置右边缘平滑渐隐遮罩 (mask-image)！");
    if (!chipsAudit.didScroll) throw new Error("Tab 焦点切换至靠后胶囊时未触发横滑滚动！");

    // -------------------------------------------------------------
    // 测试 5: 折叠贴边胶囊动态跑马灯与唤醒走查
    // -------------------------------------------------------------
    await page.evaluate(() => {
        // 点击折叠把手按钮
        const collapseBtn = document.querySelector("[data-xlc-control='search.mini.collapse']");
        if (collapseBtn) collapseBtn.click();
    });
    await page.waitForTimeout(200);

    const pillAudit = await page.evaluate(() => {
        const pill = document.querySelector(".xlc-mini-collapsed-pill");
        const marquee = document.querySelector(".xlc-pill-marquee");
        const text = document.querySelector(".xlc-pill-text");
        const container = document.querySelector(".b3-dialog__container");
        const isCollapsed = container?.classList.contains("xlc-dialog--collapsed");
        const pillDisplay = pill ? window.getComputedStyle(pill).display : "none";
        return {
            isCollapsed,
            pillVisible: pillDisplay !== "none",
            hasMarquee: Boolean(marquee),
            marqueeText: text ? text.textContent : "",
        };
    });
    console.log("5. 贴边微型灵动胶囊折叠状态走查结果:", pillAudit);
    if (!pillAudit.pillVisible) throw new Error("折叠胶囊未正常显现！");
    await page.screenshot({path: path.join(OUT, "verify-mini-collapsed-pill.png")});

    // 点击胶囊唤醒恢复
    await page.evaluate(() => {
        const pill = document.querySelector(".xlc-mini-collapsed-pill");
        if (pill) pill.click();
    });
    await page.waitForTimeout(150);
    const uncollapsed = await page.evaluate(() => {
        const container = document.querySelector(".b3-dialog__container");
        return !container?.classList.contains("xlc-dialog--collapsed");
    });
    console.log("5.1 点击胶囊唤醒恢复:", uncollapsed ? "✓ 成功秒级还原" : "✖ 还原失败");
    if (!uncollapsed) throw new Error("点击胶囊未能还原浮窗！");

    // -------------------------------------------------------------
    // 测试 6: 键盘 1-9 与搜索输入零冲突真实动作断言走查 (针对 msg#792 完整断言)
    // -------------------------------------------------------------
    await page.evaluate(() => {
        document.documentElement.removeAttribute("data-theme-mode");
        document.body.className = "b3-scope light";
        document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
        const stage = document.getElementById("stage");
        if (stage) {
            stage.className = "b3-scope light";
            stage.innerHTML = "";
        }
        window.XlcHarness.openDialog({mobile: false, miniMode: true, pinWindow: true, promptVariables: false, query: ""});
        const dlg = document.querySelector(".b3-dialog");
        if (dlg && stage) stage.appendChild(dlg);
        window.__xlcActions = [];
    });
    await page.waitForTimeout(250);

    const inputSelector = ".xlc-search-input";

    // 6.1 搜索框聚焦态：键入 "123"，验证值正常输入且无 action
    await page.fill(inputSelector, "");
    await page.focus(inputSelector);
    await page.type(inputSelector, "123");
    await page.waitForTimeout(100);

    const typedVal = await page.evaluate(() => {
        const input = document.querySelector(".xlc-search-input");
        return {
            val: input ? input.value : "",
            actionCount: (window.__xlcActions || []).length,
        };
    });
    console.log("6.1 搜索框聚焦键入 '123' 结果:", typedVal);
    if (typedVal.val !== "123") throw new Error(`搜索框聚焦键入被拦截！实际值为: "${typedVal.val}"`);
    if (typedVal.actionCount !== 0) throw new Error("搜索框聚焦键入数字时误触发了快捷动作！");

    // 清空搜索框，等待 250ms 防抖重置出全量条目供快捷键测试
    await page.fill(inputSelector, "");
    await page.waitForTimeout(250);

    await page.evaluate(() => {
        window.addEventListener("keydown", (e) => {
            console.log("window keydown:", e.key, e.code, "alt:", e.altKey, "shift:", e.shiftKey, "target:", e.target?.className);
        });
    });

    const debugInfo = await page.evaluate(() => {
        const dlg = window.XlcHarness.currentDialog();
        return {
            hasDlg: Boolean(dlg),
            resultsLen: dlg ? dlg.results?.length : -1,
            entries: dlg ? dlg.results?.map(r => r.id) : [],
            activeElement: document.activeElement?.className,
        };
    });
    console.log("debugInfo before Alt+1:", debugInfo);

    const firstEntryId = debugInfo.entries[0];
    const secondEntryId = debugInfo.entries[1];

    // 6.2 搜索框聚焦态：按 Alt+1 触发第 1 条 insert
    await page.focus(inputSelector);
    await page.keyboard.press("Alt+Digit1");
    await page.waitForTimeout(200);
    const alt1Action = await page.evaluate(() => (window.__xlcActions || [])[window.__xlcActions.length - 1]);
    console.log("6.2 搜索框聚焦按 Alt+1 动作断言:", alt1Action);
    if (!alt1Action || alt1Action.mode !== "insert" || alt1Action.id !== firstEntryId) {
        throw new Error(`搜索框聚焦按 Alt+1 未能正确触发第 1 条(${firstEntryId}) insert 动作！`);
    }

    // 6.3 搜索框聚焦态：按 Alt+Shift+2 触发第 2 条 copy
    await page.focus(inputSelector);
    await page.keyboard.press("Alt+Shift+Digit2");
    await page.waitForTimeout(200);
    const altShift2Action = await page.evaluate(() => (window.__xlcActions || [])[window.__xlcActions.length - 1]);
    console.log("6.3 搜索框聚焦按 Alt+Shift+2 动作断言:", altShift2Action);
    if (!altShift2Action || altShift2Action.mode !== "copy" || altShift2Action.id !== secondEntryId) {
        throw new Error(`搜索框聚焦按 Alt+Shift+2 未能正确触发第 2 条(${secondEntryId}) copy 动作！`);
    }

    // 6.4 搜索框失焦，聚焦列表：按单数字 1 触发第 1 条 insert
    await page.evaluate(() => {
        const input = document.querySelector(".xlc-search-input");
        if (input) input.blur();
        const list = document.querySelector(".xlc-list");
        if (list) list.focus();
    });
    await page.keyboard.press("Digit1");
    await page.waitForTimeout(200);
    const list1Action = await page.evaluate(() => (window.__xlcActions || [])[window.__xlcActions.length - 1]);
    console.log("6.4 列表聚焦态单按 '1' 动作断言:", list1Action);
    if (!list1Action || list1Action.mode !== "insert" || list1Action.id !== firstEntryId) {
        throw new Error(`列表聚焦态单按 1 未能正确触发第 1 条(${firstEntryId}) insert 动作！`);
    }

    // 6.5 列表聚焦态：按 Shift+2 触发第 2 条 copy
    await page.keyboard.press("Shift+Digit2");
    await page.waitForTimeout(200);
    const listShift2Action = await page.evaluate(() => (window.__xlcActions || [])[window.__xlcActions.length - 1]);
    console.log("6.5 列表聚焦态按 Shift+2 动作断言:", listShift2Action);
    if (!listShift2Action || listShift2Action.mode !== "copy" || listShift2Action.id !== secondEntryId) {
        throw new Error(`列表聚焦态按 Shift+2 未能正确触发第 2 条(${secondEntryId}) copy 动作！`);
    }

    await browser.close();
    console.log("=== 走查验证全部通过！5 组视觉截图已产出至 docs/design/ ===");
})();
