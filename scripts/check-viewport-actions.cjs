// 弹窗主操作按钮视口可见性门禁（T-0753）：
// 在 100%（1280×720）、125% 等效（1024×576）、150% 等效（853×480）三档视口下，
// 逐一打开「主搜索」「新建/捕获」「首跑引导」「发现」四个核心弹窗，
// 核验每个弹窗的主操作按钮完全位于视口内，且中心点经 document.elementFromPoint 实测未被遮挡或裁切。
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "design");
const STUB = path.join(__dirname, "harness", "stub-dom.cjs");
const BUNDLE_PATH = path.join(OUT, "harness-bundle.js");
const DIST_CSS_PATH = path.join(ROOT, "dist", "index.css");
const STATIC_HARNESS_PATH = path.join(OUT, "harness.html");

const B3_VARS = `
.b3-scope { font-family: "PingFang SC", "Microsoft YaHei", -apple-system, "Segoe UI", sans-serif; }
.b3-dialog textarea.b3-text-field { min-height: 110px; resize: vertical; font-family: inherit; }
.b3-scope.light {
  --b3-theme-primary: #3575f0; --b3-theme-primary-light: #7f9ff5; --b3-theme-primary-lighter: #c6d5fa;
  --b3-theme-on-primary: #fff; --b3-theme-background: #fff; --b3-theme-surface: #f7f8fa;
  --b3-theme-on-background: #1f2329; --b3-theme-on-surface: #7d8085; --b3-border-color: #e5e7eb;
  --b3-list-hover: #eef1f6; --b3-menu-background: #fff;
  --b3-dialog-shadow: 0 8px 32px rgba(31,35,41,.14), 0 2px 8px rgba(31,35,41,.08);
}
.b3-scope.dark {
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

function prepareHarnessPage() {
    esbuild.buildSync({
        entryPoints: [path.join(__dirname, "harness", "entry.ts")],
        outfile: BUNDLE_PATH,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2019",
        logLevel: "silent",
        alias: {siyuan: STUB},
    });
    if (!fs.existsSync(DIST_CSS_PATH)) {
        return {
            url: "file:///" + STATIC_HARNESS_PATH.replace(/\\/g, "/"),
            cleanup: () => {},
        };
    }
    const prodCss = fs.readFileSync(DIST_CSS_PATH, "utf8");
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${B3_VARS}</style><style>${prodCss}</style></head>
<body><div class="b3-scope light" id="stage"></div>
<script src="${path.basename(BUNDLE_PATH)}"></script></body></html>`;
    const tmpHtmlPath = path.join(OUT, `.viewport-harness-${process.pid}.tmp.html`);
    fs.writeFileSync(tmpHtmlPath, html);
    return {
        url: "file:///" + tmpHtmlPath.replace(/\\/g, "/"),
        cleanup: () => {
            try {
                fs.unlinkSync(tmpHtmlPath);
            } catch {
                // ignore cleanup failure
            }
        },
    };
}

let chromium;
try {
    ({chromium} = require(path.join(ROOT, "..", "小驴雷切", "node_modules", "@playwright", "test")));
} catch {
    ({chromium} = require("playwright"));
}

const VIEWPORTS = [
    {label: "100% (1280x720)", width: 1280, height: 720},
    {label: "125% (1024x576)", width: 1024, height: 576},
    {label: "150% (853x480)", width: 853, height: 480},
];

const DIALOGS = [
    {
        name: "search",
        open: () => window.XlcHarness.openDialog({}),
        selector: ".xlc-pane-foot .xlc-btn-primary",
    },
    {
        name: "capture",
        open: () => window.XlcHarness.openCapture(false),
        selector: "[data-xlc-control='capture.save']",
    },
    {
        name: "setup",
        open: () => window.XlcHarness.openSetup(),
        selector: "[data-xlc-control='setup.oneclick.create']",
    },
    {
        name: "discovery",
        open: () => window.XlcHarness.openDiscovery(),
        selector: ".xlc-discovery-footer .xlc-btn-primary",
    },
];

async function runViewportCheck(injectFault = false) {
    const harness = prepareHarnessPage();
    const browser = await chromium.launch({channel: "chrome"});
    const failures = [];
    const results = [];

    try {
        const page = await browser.newPage();
        await page.goto(harness.url);

        if (injectFault) {
            await page.addStyleTag({
                content: ".xlc-pane-body { min-height: 900px !important; } .xlc-varbar-tools-panel[hidden] { display: block !important; height: 2200px !important; }",
            });
        }

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({width: vp.width, height: vp.height});
            for (const dlg of DIALOGS) {
                await page.evaluate(() => {
                    document.querySelectorAll(".b3-dialog").forEach((el) => el.remove());
                    const stage = document.getElementById("stage");
                    if (stage) stage.innerHTML = "";
                });
                await page.evaluate(dlg.open);
                await page.waitForTimeout(50);
                const res = await page.evaluate(({sel, vw, vh}) => {
                    const btn = document.querySelector(sel);
                    if (!btn) return {found: false, inViewport: false, clickable: false};
                    const r = btn.getBoundingClientRect();
                    const inViewport = r.width >= 20 && r.height >= 20 && r.top >= 0 && r.left >= 0 && r.bottom <= vh && r.right <= vw;
                    const cx = Math.floor(r.left + r.width / 2);
                    const cy = Math.floor(r.top + r.height / 2);
                    const hitEl = (cx >= 0 && cy >= 0 && cx < vw && cy < vh) ? document.elementFromPoint(cx, cy) : null;
                    const clickable = !!hitEl && (hitEl === btn || btn.contains(hitEl));
                    return {
                        found: true,
                        rect: {top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height)},
                        inViewport,
                        clickable,
                        hitTag: hitEl ? `${hitEl.tagName.toLowerCase()}.${hitEl.className}` : null,
                    };
                }, {sel: dlg.selector, vw: vp.width, vh: vp.height});
                const ok = res.found && res.inViewport && res.clickable;
                results.push({viewport: vp.label, dialog: dlg.name, ok, ...res});
                if (!ok) {
                    failures.push(`${vp.label} [${dlg.name}] (${dlg.selector}): inViewport=${res.inViewport} clickable=${res.clickable} rect=${JSON.stringify(res.rect)} hit=${res.hitTag}`);
                }
            }
        }
    } finally {
        await browser.close();
        harness.cleanup();
    }

    return {ok: failures.length === 0, failures, results};
}

if (require.main === module) {
    const injectFault = process.argv.includes("--inject-fault");
    runViewportCheck(injectFault).then(({ok, failures, results}) => {
        for (const r of results) {
            console.log(`${r.ok ? "✔" : "✖"} ${r.viewport} | ${r.dialog} | rect=${JSON.stringify(r.rect)} hit=${r.hitTag}`);
        }
        if (!ok) {
            console.error(`✖ check-viewport-actions 失败（${failures.length} 项超出视口或被遮挡）`);
            process.exit(1);
        }
        console.log(`✔ check-viewport-actions 全部通过（${results.length}/${results.length} 项在 100%/125%/150% 视口内且可点中）`);
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = {runViewportCheck};
