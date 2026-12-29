// R159 无障碍诊断 + CI 门禁（axe-core）：
//   - 默认 / --live：连接已运行思源实例（--url 默认 http://127.0.0.1:6812）输出残留违规明细；
//   - --harness：使用生产源码 + dist/index.css 离线装配 harness（与 test:ui 同源），
//     扫描搜索/捕获/设置/发现等生产弹窗在浅色与深色主题下的 axe 违规；critical/serious 必须为 0，
//     任何 critical/serious 违规以非 0 退出，可直接接入 CI。
// 用法：
//   node scripts/diag-axe.cjs --harness [--json] [--update-artifacts]
//   node scripts/diag-axe.cjs [--live] [--url http://127.0.0.1:6812]
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const esbuild = require("esbuild");
const {chromium} = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const HARNESS_MODE = args.includes("--harness");
const JSON_MODE = args.includes("--json");
const urlArgIndex = args.indexOf("--url");
const LIVE_URL = urlArgIndex >= 0 && args[urlArgIndex + 1] ? args[urlArgIndex + 1] : "http://127.0.0.1:6812";
const AXE_PATH = require.resolve("axe-core/axe.min.js");
const SERIOUS_IMPACTS = new Set(["critical", "serious"]);

function serializeViolations(violations) {
    return violations.map((v) => ({
        id: v.id,
        impact: v.impact || "unknown",
        help: v.help,
        helpUrl: v.helpUrl,
        nodes: v.nodes.map((n) => ({
            target: Array.isArray(n.target) ? n.target.join(" ") : String(n.target || ""),
            html: String(n.html || "").slice(0, 240),
            failureSummary: String(n.failureSummary || "").slice(0, 400),
        })),
    }));
}

async function runLiveDiagnostic() {
    const browser = await chromium.launch({headless: true});
    try {
        const page = await browser.newPage({locale: "zh-CN"});
        await page.goto(LIVE_URL, {waitUntil: "domcontentloaded"});
        await page.waitForFunction(() => Boolean(window.siyuan), null, {timeout: 30000});
        await page.waitForTimeout(3000);
        await page.addScriptTag({path: AXE_PATH});
        await page.evaluate(() => {
            const p = window.siyuan.ws.app.plugins.find((x) => x.name === "xiaolv-common");
            void p.protocolCommands["xiaolv.common.open"]();
        });
        await page.waitForTimeout(1000);
        const detail = await page.evaluate(async () => {
            const result = await window.axe.run(document.querySelector(".xlc-dialog"), {resultTypes: ["violations"]});
            return result.violations.map((v) => ({
                id: v.id,
                impact: v.impact || "unknown",
                nodes: v.nodes.map((n) => {
                    const data = n.any && n.any[0] && n.any[0].data ? n.any[0].data : {};
                    return {
                        target: n.target.join(">").slice(0, 100),
                        fg: data.fgColor || "?",
                        bg: data.bgColor || "?",
                        ratio: data.contrastRatio || "?",
                    };
                }),
            }));
        });
        console.log(JSON.stringify(detail, null, 1));
        const blocking = detail.filter((v) => SERIOUS_IMPACTS.has(v.impact));
        if (blocking.length > 0) {
            console.error(`axe live 诊断：存在 ${blocking.length} 类 critical/serious 违规`);
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
}

function writeHarnessPage() {
    const cssPath = path.join(ROOT, "dist", "index.css");
    if (!fs.existsSync(cssPath)) {
        throw new Error("缺少 dist/index.css，请先运行 pnpm build 再执行 axe harness 检查");
    }
    const outDir = path.join(ROOT, ".artifacts", "a11y");
    fs.mkdirSync(outDir, {recursive: true});
    const bundlePath = path.join(outDir, "harness-bundle.js");
    esbuild.buildSync({
        entryPoints: [path.join(__dirname, "harness", "entry.ts")],
        outfile: bundlePath,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2019",
        logLevel: "silent",
        alias: {siyuan: path.join(__dirname, "harness", "stub-dom.cjs")},
    });
    const prodCss = fs.readFileSync(cssPath, "utf8");
    const b3Vars = `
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
    const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<style>${b3Vars}</style><style>${prodCss}</style></head>
<body><div class="b3-scope light" id="stage"></div>
<script src="${path.basename(bundlePath)}"></script></body></html>`;
    const htmlPath = path.join(outDir, "harness.html");
    fs.writeFileSync(htmlPath, html, "utf8");
    return htmlPath;
}

const HARNESS_SCENARIOS = [
    {name: "search-light", theme: "light"},
    {name: "search-dark", theme: "dark"},
    {name: "search-mobile-light", theme: "light", mobile: true},
    {name: "capture-light", theme: "light"},
    {name: "capture-dark", theme: "dark"},
    {name: "settings-light", theme: "light"},
    {name: "settings-dark", theme: "dark"},
    {name: "discovery-light", theme: "light"},
    {name: "discovery-dark", theme: "dark"},
    {name: "import-policy-light", theme: "light"},
];

async function openHarnessScenario(page, scenario) {
    await page.evaluate(({name, theme}) => {
        const stage = document.getElementById("stage");
        stage.className = "b3-scope " + theme;
        document.querySelectorAll(".b3-dialog, .xlc-dialog").forEach((el) => el.remove());
        stage.innerHTML = "";
        const harness = window.XlcHarness;
        if (name === "search-light") harness.openDialog({theme: "light", aiEnabled: true, missing: true});
        else if (name === "search-dark") harness.openDialog({theme: "dark", aiEnabled: true, missing: false});
        else if (name === "search-mobile-light") harness.openDialog({theme: "light", aiEnabled: true, missing: false, mobile: true});
        else if (name.startsWith("capture-")) harness.openCapture(false);
        else if (name.startsWith("settings-")) harness.openSettings("doc");
        else if (name.startsWith("discovery-")) harness.openDiscovery({});
        else if (name === "import-policy-light") harness.openImport();
        for (const dialogRoot of document.querySelectorAll(".b3-dialog")) stage.appendChild(dialogRoot);
        const container = stage.querySelector(".b3-dialog__container");
        if (container) container.style.margin = "20px auto";
    }, {name: scenario.name, theme: scenario.theme});
    await page.waitForTimeout(350);
}

async function runHarnessAudit() {
    const htmlPath = writeHarnessPage();
    const browser = await chromium.launch({headless: true});
    try {
        const page = await browser.newPage({viewport: {width: 1280, height: 720}, deviceScaleFactor: 1, locale: "zh-CN"});
        await page.goto("file:///" + htmlPath.replace(/\\/g, "/"));
        await page.waitForFunction(() => Boolean(window.XlcHarness));
        await page.addScriptTag({path: AXE_PATH});

        const reports = [];
        for (const scenario of HARNESS_SCENARIOS) {
            if (scenario.mobile) await page.setViewportSize({width: 390, height: 844});
            else await page.setViewportSize({width: 1280, height: 720});
            await openHarnessScenario(page, scenario);
            const result = await page.evaluate(async () => {
                const stage = document.getElementById("stage");
                const axeResult = await window.axe.run(stage, {resultTypes: ["violations"]});
                return axeResult.violations.map((v) => ({
                    id: v.id,
                    impact: v.impact || "unknown",
                    help: v.help,
                    helpUrl: v.helpUrl,
                    nodes: v.nodes.map((n) => ({
                        target: Array.isArray(n.target) ? n.target.join(" ") : String(n.target || ""),
                        html: String(n.html || "").slice(0, 240),
                        failureSummary: String(n.failureSummary || "").slice(0, 400),
                    })),
                }));
            });
            const blocking = result.filter((v) => SERIOUS_IMPACTS.has(v.impact));
            reports.push({
                scenario: scenario.name,
                violations: serializeViolations(result),
                blockingCount: blocking.length,
                blocking: serializeViolations(blocking),
            });
            const label = blocking.length > 0 ? "FAIL" : "OK";
            console.log(`[axe-harness] ${label} ${scenario.name}: critical/serious=${blocking.length}, total=${result.length}`);
            for (const v of blocking) {
                console.log(`  - [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`);
                for (const node of v.nodes.slice(0, 4)) {
                    console.log(`      target: ${node.target}`);
                    console.log(`      html: ${node.html.slice(0, 160)}`);
                }
            }
        }

        const totalBlocking = reports.reduce((sum, r) => sum + r.blockingCount, 0);
        if (JSON_MODE) {
            console.log(JSON.stringify({mode: "harness", totalBlocking, reports}, null, 2));
        } else {
            console.log(`[axe-harness] 总计 critical/serious 违规类别: ${totalBlocking}（要求 0）`);
        }
        if (totalBlocking > 0) process.exitCode = 1;
    } finally {
        await browser.close();
    }
}

(async () => {
    try {
        if (HARNESS_MODE) await runHarnessAudit();
        else await runLiveDiagnostic();
    } catch (err) {
        console.error(String(err && err.stack || err));
        process.exit(1);
    }
})();
